# Chat With Your Documents

Upload PDFs, then ask questions about them. Answers come only from your documents and cite the file and page they came from.

> Work in progress: upload, list, replace, delete, chat and Google sign-in are in place.

> **About the commit history:** I built this alone in a 48-hour window and worked locally without committing as I went, so the first commit holds most of the project. I'd commit per feature in a team setting. The real order of work, including what failed and what I changed, is in [`docs/decisions.md`](docs/decisions.md); AI mistakes and how I caught them are in [`AI_NOTES.md`](AI_NOTES.md).

## Run it (one command)

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/), with at least 8 GB of memory (Settings → Resources).

1. Put the `.env` file you received in this folder (next to `docker-compose.yml`). If it arrived as `askdoc.env`: `cp ~/Downloads/askdoc.env .env`
2. Run:
   ```bash
   docker compose up --build
   ```
3. Open **http://localhost:3000** and continue with Google (any Google account).

This starts everything: Postgres + pgvector, Docling, the backend and the frontend. The first run downloads the Docling image (several GB), so it takes a few minutes. Ports 3000, 5432 and 5001 must be free.

- Stop: `docker compose down` (your data is kept in a Docker volume)
- Stop and delete all data: `docker compose down -v`

The tables are created from `backend/db/schema.sql` the first time Postgres starts with an empty volume.

### No `.env`? Make your own

`cp .env.example .env`, then fill in:
- `GROQ_API_KEY`: from [Groq](https://console.groq.com) (free tier).
- `VOYAGE_API_KEY`: from [Voyage AI](https://dash.voyageai.com) (free tokens). Without a payment method on the account, its rate limit (3 requests/min) makes embedding slow and chat questions may be refused as busy.

Sign-in already works: the Firebase settings in `.env.example` and `frontend/.env.example` are public values. To use your own Firebase project instead:
1. [Firebase console](https://console.firebase.google.com) → **Add project**.
2. **Authentication → Sign-in method → Google → Enable**.
3. **Project settings → Your apps → Web (`</>`)** → copy `apiKey`, `authDomain`, `projectId`, `appId` into `frontend/.env.example`, and `projectId` into `FIREBASE_PROJECT_ID` in `.env`.

### Development (without Docker for the apps)

```bash
docker compose up -d postgres docling       # only the database and Docling
cp frontend/.env.example frontend/.env.local
cd backend && npm install && npm run dev    # API on http://localhost:4000
cd frontend && npm install && npm run dev   # app on http://localhost:3000 (second terminal)
```

## API

Every route except `/health` needs a signed-in user: the request must carry `Authorization: Bearer <Firebase ID token>`. Without a valid token it returns `401 UNAUTHENTICATED`.

### Auth

There are no login routes: sign-in happens in the browser with Firebase (Google). On every request the backend verifies the Firebase ID token and finds or creates the user. The user id always comes from the verified token, never from the request body.

### `GET /documents` — your documents

Returns `[{ id, filename, status, error }]`, newest first. `status` is `processing`, `ready` or `failed`. The frontend re-checks it every few seconds while something is processing.

### `POST /documents` — upload a PDF

```bash
curl -F "file=@leave-policy.pdf" localhost:4000/documents
```

Quick checks run during the request; the rest runs in the background:

1. **Parse** — Docling turns the PDF into structured JSON (text, headings, tables, page numbers).
2. **Page blocks** — reading order, page by page. Page headers/footers and the loose text inside charts are dropped; tables become Markdown.
3. **Chunk** — ≤ 700 tokens, ~11% overlap, never across a page, tables never split.
4. **Embed** — Voyage `voyage-4`, 1024 numbers per chunk.
5. **Save** — all chunks and the `ready` status in one transaction.

The document's `status` goes `processing` → `ready`, or `failed` with a reason in `error`.

v1 accepts PDF only, to keep exact page citations. Docling already parses Word, PowerPoint
and Markdown; adding them means citing section headings instead of pages, because those
formats have no fixed pages.

| Response | Meaning |
|---|---|
| `202` `{ id, filename, status: "processing", pageCount }` | Accepted, processing in the background |
| `400` `NO_FILE` | No file in the `file` field |
| `413` `LIMIT_FILE_SIZE` | Larger than 20 MB |
| `415` `NOT_PDF` | Not a PDF |
| `422` `UNREADABLE_PDF` / `TOO_MANY_PAGES` | Damaged or password-protected, or more than 100 pages |
| `409` `DUPLICATE_CONTENT` | You already uploaded this exact file (under any name) |
| `409` `NAME_EXISTS` | A document with this name exists. Re-send with `-F keepBoth=true` to save it as `name (2).pdf`, or replace it (below). |

### `POST /documents/:id/replace` — upload a new version

Same `file` field and the same checks as upload. The document takes the **new file's name** (the chat says "PDF1.pdf was replaced by resume.pdf"). **The old version's chunks are deleted immediately**, so no answer can come from it; the document shows `processing` until the new version is ready.

If the old version was still processing, its background job finds a newer version number when it tries to save, and saves nothing.

| Status | When |
|---|---|
| `202` | Accepted: `{ id, filename, status: "processing", pageCount }` |
| `404` `NOT_FOUND` | No such document for this user (another user's document looks the same as a missing one) |
| `409` `SAME_VERSION` | The file is identical to the current version |
| `409` `NAME_TAKEN` | Another of your documents already has the new file's name |
| `409` `DUPLICATE_CONTENT` | This exact file is already uploaded as another document |

### `DELETE /documents/:id` — delete a document

Deletes the document and all its chunks in one statement (`ON DELETE CASCADE`). Returns `204`, or `404` if there is no such document for this user. Nothing taken from the document remains: the PDF itself was never stored.

### `POST /chat` — ask a question about your documents

```bash
curl -X POST http://localhost:4000/chat -H "Content-Type: application/json" \
  -d '{"question": "What is the deadline?"}'
```

How it answers:

1. **Embed** the question (Voyage).
2. **Search** your chunks two ways: by meaning (pgvector cosine) and by keywords (Postgres full-text).
3. **Merge** the two rankings with RRF; the top 10 become candidates.
4. **Rerank** the candidates (Voyage `rerank-2.5`): it reads the question together with each passage and scores "does this answer it?". The top 6 become the passages.
5. **Refuse** without calling the LLM if the best reranker score is too low (`MIN_RELEVANCE`).
6. **Answer** with the LLM (Groq), told to use only the passages, cite them as `[n]`, and never stretch a passage beyond what it says.
7. **Check citations:** every `[n]` must point to a real passage. No valid citation → refuse.

### How answer quality evolved

We tested with a 23-question set on the ViralLens brief (15 the brief can answer, 8 it can't) and changed the design twice based on what failed.

**Version 1: refusal based on cosine similarity.** The first design refused a question when the best cosine similarity was too low. Testing showed cosine measures *"is this the same topic?"*, not *"does this passage answer the question?"*:

| Question | Can the brief answer it? | Cosine |
|---|---|---|
| Which vector database should I use? | No (only "everything else is your choice") | **0.35** |
| Why is a wrong answer a problem for users? | Yes, directly on page 1 | **0.19** |

Answerable questions scored 0.19–0.43 and unanswerable ones 0.12–0.35, so the ranges overlapped and no threshold could separate them. Raising it to block weak questions also refused correct ones (at 0.30, five answerable questions would have been refused). The reason: a chunk's vector is made at upload, before any question exists, so it's a general summary of everything in the chunk. A chunk covering six topics matches each of them only moderately.

**Fix 1: a reranker.** Search stays fast (cosine + keywords + RRF pick ~10 candidates), then a reranker reads the question *together with* each candidate and scores whether it answers it. The refusal now uses that score. In the first questions re-tested, clearly answerable questions scored 0.60–0.76 on the reranker versus 0.26–0.37 on cosine. Cost: one extra Voyage call per question (~10 passages of reading). Two-stage retrieval like this (fast search, then a slower reranker on a short list) is the standard production pattern.

**Version 2: answers that stretched a passage.** Asked *"Tell me more about ViralLens company"*, the model answered *"ViralLens is a company that wants to let users sign up, upload documents and ask questions [1]"*. Every fact came from page 1, but page 1 describes the **assignment**, not the **company's business**: the model connected real facts into a claim the document never makes. The citation check couldn't catch it, because it verifies that `[1]` points to a real passage, not that the passage supports the sentence. Raising the threshold wouldn't fix it either; it would only turn the answer into a refusal, while the right response is a partial answer ("the documents don't describe the company; they contain its take-home brief…").

**Fix 2: a stricter prompt rule.** *"Only state what the passages say about the exact thing asked. If the question asks about something the passages only mention (a company, a person, a date, an amount), say what they state, then say clearly the documents don't say more. Never stretch a passage into a claim about something else."*

**What's still a risk:** a prompt rule lowers this risk but can't remove it, since the model can still misread a real passage. Next steps, not built in v1:
- **Quote-backed citations:** the model returns the exact sentence behind each claim, and code checks it appears in the passage.
- **A faithfulness check:** a second pass that marks each sentence supported or not.
- **Showing the cited passage in the UI,** so users can verify in one glance. This matches what the brief's users asked for.

| Response | Meaning |
|---|---|
| `200` `{ answer, citations: [{ number, documentId, filename, page }], refused: false }` | Answered, with sources |
| `200` `{ answer: "I couldn't find this in your documents.", citations: [], refused: true, reason }` | Refused. `reason`: `no_documents`, `weak_match`, `not_in_passages` or `no_valid_citations` |
| `400` `NO_QUESTION` / `QUESTION_TOO_LONG` | Missing question, or over 1,000 characters |
| `502` `UPSTREAM_ERROR` | Voyage or Groq failed (missing key, rate limit, outage); the message says which |

## Project structure

```
.
├── docker-compose.yml          # Postgres + pgvector, Docling
├── .env.example                # settings template (copy to .env)
├── docs/decisions.md           # every decision and trade-off
├── frontend/                   # Next.js + Tailwind app (one screen: chat + documents panel)
└── backend/                    # Express API (TypeScript)
    ├── db/schema.sql           # tables: users, documents, chunks
    └── src/
        ├── server.ts           # app setup, error handler
        ├── db.ts               # Postgres connection
        ├── middleware/auth.ts  # verifies the Firebase ID token on every request → req.userId
        ├── routes/documents.ts # POST /documents: upload checks
        ├── routes/chat.ts      # POST /chat: validate the question, return the answer
        ├── repositories/       # every SQL query, one small function each
        │   ├── users.ts        # find or create the user for a Firebase account
        │   ├── documents.ts
        │   └── chunks.ts       # save chunks + mark ready; meaning and keyword search
        └── ingest/
            ├── process.ts      # background pipeline: parse → blocks → chunks → embed → save
            ├── docling.ts      # calls the Docling container
            ├── blocks.ts       # Docling JSON → page blocks (tables as Markdown)
            ├── chunk.ts        # page blocks → chunks
            └── embed.ts        # chunks → vectors (Voyage), with batching and retries
        └── chat/
            ├── answer.ts       # the chat pipeline, step by step + citation check
            ├── rank.ts         # RRF merge of the two searches + Voyage reranker
            ├── prompt.ts       # rules for the LLM + passages as <document> data
            └── llm.ts          # calls Groq (OpenAI-compatible format)
```
