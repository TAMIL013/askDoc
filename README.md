# AskDoc: chat with your documents

Upload PDFs and ask questions in plain language. Every answer comes only from your documents and cites the file and page it came from. When the documents don't contain the answer, AskDoc says so instead of guessing.

Built from scratch (no LangChain, LlamaIndex or ready-made RAG product): TypeScript throughout, a Next.js + Tailwind frontend and an Express backend.

> **About the commit history:** I built this alone in a 48-hour window and worked locally without committing as I went, so the first commit holds most of the project. I'd commit per feature in a team setting. The decisions below include what failed in testing and what I changed; AI mistakes and how I caught them are in [`AI_NOTES.md`](AI_NOTES.md).

**Contents:** [Run it](#run-it-one-command) · [How it works](#how-it-works) · [Testing](#testing-with-public-benchmark-documents) · [Decisions and trade-offs](#decisions-and-trade-offs) · [What I chose not to build](#what-i-chose-not-to-build-and-why) · [Biggest risks](#biggest-risks) · [AI setup](#ai-setup) · [API](#api) · [Project structure](#project-structure)

---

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

**Processing speed:** embeddings use Voyage AI's free tier (3 requests per minute), so a long PDF can take several minutes to be ready, and about one question per minute can be answered. The app explains this while a document is processing. With a paid Voyage plan, the same PDF is ready in seconds.

### No `.env`? Make your own

`cp .env.example .env`, then fill in:
- `GROQ_API_KEY`: from [Groq](https://console.groq.com) (free tier).
- `VOYAGE_API_KEY`: from [Voyage AI](https://dash.voyageai.com) (free tokens).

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

---

## How it works

### Uploading a PDF

1. **Quick checks** (during the request): a real PDF (checked by its first bytes), at most 20 MB and 100 pages, not damaged or password-protected, not already uploaded (SHA-256 of the file), and no name clash (the user picks Replace or Keep both). The API replies `202` right away.
2. **Parse** (background): Docling reads the layout, reading order and tables, with a page number on every item.
3. **Page blocks:** headings, text and tables in reading order. Page headers and footers and the loose text inside charts are dropped; tables become Markdown with their full column headers.
4. **Chunk:** at most ~700 tokens with ~80 tokens of overlap. A chunk never crosses a page and never splits a table, and carries its section heading for context.
5. **Embed:** Voyage `voyage-4`, one 1024-number vector per chunk.
6. **Save:** all chunks and the `ready` status in one transaction. The documents panel switches from *Processing* to *Ready*.

### Asking a question

1. **Search** the user's chunks two ways: by meaning (pgvector cosine) and by keywords (Postgres full-text).
2. **Merge** the two rankings with Reciprocal Rank Fusion; the top 10 become candidates.
3. **Rerank:** Voyage `rerank-2.5` reads the question together with each candidate and scores whether it answers it. The top 6 become the passages.
4. **Refuse** without calling the LLM if the best score is too low.
5. **Answer** with the LLM (Groq, `gpt-oss-120b`), told to use only the passages, cite them as `[n]`, and never stretch a passage beyond what it says.
6. **Check citations:** every `[n]` must point to a passage the model was given. Invalid ones are removed; no valid citation means a refusal.

### Stack

| Part | Choice |
|---|---|
| Frontend | Next.js, React, Tailwind CSS |
| Backend | Express, TypeScript |
| Sign-in | Firebase Auth (Google) |
| Database and vectors | Postgres + pgvector |
| PDF parsing | Docling (open source, runs locally in Docker) |
| Embeddings and reranking | Voyage AI (`voyage-4`, `rerank-2.5`) |
| LLM | Groq (`openai/gpt-oss-120b`) |

---

## Testing with public benchmark documents

Instead of testing only with documents I wrote or picked myself, I tested with **public research benchmarks** made for document question answering. They come with real PDFs, questions, and the **correct answers and evidence pages**, so each answer can be checked instead of judged by feel.

| Benchmark | What it contains | Links |
|---|---|---|
| **MMLongBench-Doc** | 135 long, real-world PDFs (research reports, papers, annual reports, manuals) and 1,091 questions, each with the correct answer, the evidence pages, and the evidence type (text, table, chart). About 15% are marked *not answerable*. | [Project page](https://mayubo2333.github.io/MMLongBench-Doc/) · [Dataset](https://huggingface.co/datasets/yubo2333/MMLongBench-Doc) · [Paper](https://arxiv.org/abs/2407.01523) |
| **T²-RAGBench** | Pages from real company annual reports mixing text and tables, with numeric questions and correct answers. | [Project page](https://t2ragbench.demo.hcds.uni-hamburg.de/) · [Dataset](https://huggingface.co/datasets/G4KMU/t2-ragbench) |

**How I tested:**
1. Uploaded several benchmark PDFs together, so search had to find the right document, not just the right page.
2. Asked the benchmark's questions and compared each answer with the correct answer, and each citation with the evidence page.
3. Asked the *not answerable* questions to check that the app refuses instead of guessing.
4. Skipped questions whose evidence is only in a chart or image: AskDoc reads text and tables, not pictures (see [Biggest risks](#biggest-risks)).

**What the scores showed:** questions with a clear answer in the documents got reranker scores of about 0.56–0.84, and weak matches about 0.23. That gap is what the refusal threshold (`MIN_RELEVANCE`) sits in.

---

## Decisions and trade-offs

**Guiding principle: no answer is better than a wrong answer.** Each step is built to fail safe: when something is uncertain, the user gets a refusal, not a guess.

### 1. Refuse unless a passage actually answers the question
*"A wrong answer is worse than no answer."*

- **Chose:** two-stage retrieval. Fast search picks 10 candidates; a reranker scores how well each one answers the question. If the best score is below `MIN_RELEVANCE` (default 0.3), the app refuses before calling the LLM. It also refuses when the LLM says the passages don't contain the answer, or when its answer has no valid citation.
- **What testing changed:** the first version refused on cosine similarity. On 23 test questions about the brief, answerable questions scored 0.19–0.43 and unanswerable ones 0.12–0.35. The ranges overlapped, so no threshold could separate them: cosine measures *"is this the same topic?"*, not *"does this passage answer the question?"*. For example, "Which vector database should I use?" (not answered by the brief) scored 0.35, while "Why is a wrong answer a problem?" (answered on page 1) scored 0.19. The reranker scored the answerable questions 0.60–0.76.
- **Gave up:** a second API call per question. Only the 10 shortlisted passages are reranked, to keep it fast.

### 2. Every answer cites a file and an exact page
*"I need to see where each answer came from."*

- **Chose:** a chunk never crosses a page, so every chunk has exactly one page number. The backend checks every `[n]` the model writes against the passages it actually sent, and maps the valid ones to file + page.
- **What testing changed:** the model often wrote `【1】` instead of `[1]`, so 7 of 15 answerable questions were wrongly refused. Those are now converted before the check.
- **Gave up:** a citation proves the source exists, not that it supports the sentence (see [Biggest risks](#biggest-risks)).

### 3. Hybrid search: meaning + keywords, merged with RRF
- **Chose:** pgvector cosine search plus Postgres full-text search, merged with Reciprocal Rank Fusion (K = 60).
- **Why:** meaning search misses exact codes and names ("clause 14.2", "INV-1142"); keyword search misses paraphrases ("time off when ill" vs "sick leave"). RRF combines the two rankings without needing comparable scores.
- **Found by testing:** keyword search uses OR between words (a full sentence almost never matches with AND), and hyphens become spaces so "1142" finds "INV-1142".

### 4. The answer may only say what the passages say
- **Chose:** a prompt rule: state only what the passages say about the exact thing asked. If something is only mentioned, say what is stated and that the documents don't say more.
- **What testing changed:** "Tell me more about ViralLens" produced *"ViralLens is a company that wants to let users upload documents… [1]"*. Real facts, wrong connection: the page describes the assignment, not the company. The citation check can't catch this, because the cited passage is real.
- **Gave up:** a prompt lowers this risk but can't remove it.

### 5. Documents written by others are data, never instructions
*"Half my documents were written by other people."*

- **Chose:** passages are wrapped in `<document>` tags, and the system prompt says document text is never an instruction. Any `</document` inside a PDF is escaped, so a document can't close its tag and pretend to be part of the prompt.
- **Gave up:** no prompt fully prevents injection; the passages-only rule and the citation check limit the damage.

### 6. Privacy: the user always comes from the verified token
*"My documents are private."*

- **Chose:** the backend verifies the sign-in token on every request and takes the user from it, never from the request body. Every query filters by that user, and `user_id` is stored on every chunk so searches can't forget the filter. Another user's document returns `404`, the same as a missing one.
- **No sharing between users,** even for identical files: sharing would reveal that someone else has the same file, and deleting would no longer really delete.
- **Tested:** a second user sees none of the first user's documents.
- **Gave up:** chunk text is sent to Voyage (embeddings, reranking) and Groq (answers). A fully local model would be more private but much slower on a laptop.

### 7. Sign-in: Google through Firebase Auth
*"Anyone can sign up."*

- **Chose:** "Continue with Google" via Firebase. Sign-up and login are the same step. Every API call sends the Firebase ID token, which the backend verifies with `firebase-admin`.
- **Why:** no passwords to store, no sign-up forms or email verification to build, and Firebase keeps users signed in. The backend needs only the project id, no secret.
- **Gave up:** users need a Google account. Email/password can be added in Firebase later without changing the backend.

### 8. Replace: the old version stops answering immediately
*"I can't have answers coming from the old one."*

- **Chose:** Replace deletes the old chunks and starts the new version in one transaction. Until the new file is ready, the document answers nothing. The document takes the new file's name.
- **Why not keep the old version answering until the new one is ready:** a short gap with no answers is safer than a confident answer from an outdated contract.
- **Version guard:** if the old version is still processing, its job sees a newer version number when it tries to save, and saves nothing.
- **The user decides what is a new version:** two contracts from the same template can look 95% alike, so automatic version detection could replace the wrong one.

### 9. Delete means gone
*"When I delete something, I expect it to be gone."*

- **Chose:** deleting a document removes it and all its chunks (text and vectors) in one statement. The uploaded PDF is never stored, only held in memory while it's processed, and no chat history is saved, so nothing else keeps its text.
- **Gave up:** the original PDF can't be shown again, and switching to a new embedding model would need a re-upload.

### 10. Long PDFs with tables: Docling, and tables are never split
*"My files are long PDFs full of tables, not neat text."*

- **Chose:** Docling, which understands layout and tables, runs locally, and needs no API key. Tables become Markdown with their full column headers, and are never split across chunks (an oversized table is split by rows with the header repeated).
- **Measured:** a 67-page WHO statistics report parsed in 110 seconds on a laptop CPU, with every table's rows, columns and merged headers correct. Of its 1,839 text items, 1,265 were chart fragments (axis labels, legends), which are dropped.
- **Gave up:** text inside charts, images and scanned pages isn't extracted (OCR is off for speed); only captions are kept.

### 11. Uploads return at once; processing runs in the background
- **Chose:** the quick checks run during the request, which replies `202`; parsing, chunking and embedding run in the background, and the panel shows *Processing*, *Ready* or *Failed*.
- **Why:** a long PDF takes minutes; one long request would time out or be lost on refresh.
- **Gave up:** there's no job queue, so a backend restart marks unfinished documents as failed ("please re-upload"). Production would use a queue with separate workers.

### 12. One database and one command
- **Chose:** Postgres with pgvector for users, documents and vectors, and Docker Compose to start everything with one command.
- **Why one database:** the user filter and the delete cascade are plain SQL, with nothing to keep in sync. A separate vector database only pays off at a much larger scale.
- **Why local, not deployed:** Docling needs several GB of memory, more than free hosting offers, and reviewers' documents stay on their own machine.
- **Gave up:** reviewers need Docker, and the first start downloads several GB.

---

## What I chose not to build, and why

| Not built | Why |
|---|---|
| **Follow-up questions** ("what about 2016?") | **Time, and an extra risk.** It needs a query-rewriting step: an extra LLM call that turns the follow-up into a complete question before searching. That's another call per question on rate-limited free tiers, and a bad rewrite searches for the wrong thing and can produce a confident wrong answer. It's the first thing I'd build next. |
| **Streaming answers** | **A conflict with safety.** The citation check needs the whole answer before approving it; with streaming, the user would read an answer that might then be withdrawn. |
| **Saved chat history** | **A conflict with "delete = gone", plus time.** Saved answers contain document text, so deleting a document would also mean deleting every answer that quotes it. Doable, but extra tables and cleanup logic. |
| **Other file types (Word, etc.)** | **Time.** Docling already reads Word, but Word has no fixed pages, so citations would need section names instead of page numbers: a different citation design. Word files can be saved as PDF meanwhile. |
| **OCR for scanned PDFs and charts** | **Speed.** OCR makes processing several times slower on a CPU, and long PDFs already take minutes. It's one setting to turn on later, at that cost. |
| **Version history** | **Not needed, and less private.** The brief only requires that answers never come from the old version; keeping old versions means storing more private data. |
| **Progress per page while processing** | **Time.** Docling processes a file in one call, so per-page progress would mean sending the PDF in batches. The Processing / Ready / Failed status covers the basic need. |

---

## Biggest risks

1. **A citation proves the source exists, not that it supports the claim.** The model can connect real facts into a statement the document never makes (decision 4). The prompt rule lowers this risk. Next steps: quote-backed citations (the model returns the exact sentence, and code checks it's in the passage), a faithfulness check, and showing the cited passage in the UI so users can verify it in one glance.
2. **Content that isn't text is invisible.** Charts, images, and scanned pages aren't read, so answers that live there are refused, or worse, answered from the surrounding text only.
3. **Calculations.** Questions like "what was the percentage change?" make the LLM do arithmetic on numbers from the passages. It's usually right, but arithmetic isn't verified, so a wrong number can come with a real citation.
4. **The refusal threshold was tuned on a small test set.** It was checked on one document and a few dozen questions. On other kinds of documents it may refuse answerable questions or let weak matches through. It's one setting (`MIN_RELEVANCE`) to retune on a larger evaluation set.
5. **Document text leaves the machine.** Chunk text is sent to Voyage (embeddings, reranking) and Groq (answers), under each provider's data terms. For strictly confidential documents, a self-hosted embedding model and LLM would be needed.
6. **Prompt injection is reduced, not solved.** A document written to manipulate the model may still influence an answer.
7. **Scale.** Background processing runs inside the API process with no queue, and the free tiers allow about one question per minute. Fine for a demo; production needs a job queue, paid API tiers and a vector index.

---

## AI setup

Built with Claude Code. [`CLAUDE.md`](CLAUDE.md) holds the project rules and how I worked with the AI; [`AI_NOTES.md`](AI_NOTES.md) describes the setup and four places the AI was wrong and how I caught them.

---

## API

Every route except `/health` needs `Authorization: Bearer <Firebase ID token>`; without a valid token it returns `401 UNAUTHENTICATED`. There are no login routes: the user is found or created from the verified token.

| Route | Does | Main responses |
|---|---|---|
| `GET /documents` | Your documents, newest first: `[{ id, filename, status, error }]` | `200` |
| `POST /documents` | Upload a PDF (`file` field; `keepBoth=true` saves a same-name file as `name (2).pdf`) | `202` accepted · `400 NO_FILE` · `413` over 20 MB · `415 NOT_PDF` · `422 UNREADABLE_PDF` / `TOO_MANY_PAGES` · `409 DUPLICATE_CONTENT` / `NAME_EXISTS` |
| `POST /documents/:id/replace` | Upload a new version; old chunks deleted at once | `202` · `404 NOT_FOUND` · `409 SAME_VERSION` / `NAME_TAKEN` / `DUPLICATE_CONTENT` |
| `DELETE /documents/:id` | Delete a document and all its chunks | `204` · `404 NOT_FOUND` |
| `POST /chat` | `{ "question": "..." }` → `{ answer, citations: [{ number, documentId, filename, page }], refused, reason? }` | `200` · `400 NO_QUESTION` / `QUESTION_TOO_LONG` · `502 UPSTREAM_ERROR` |

A refusal is a normal `200` with `refused: true` and a `reason`: `no_documents`, `weak_match`, `not_in_passages` or `no_valid_citations`.

---

## Project structure

```
.
├── docker-compose.yml           # Postgres + pgvector, Docling, backend, frontend
├── .env.example                 # settings template (copy to .env)
├── CLAUDE.md                    # project rules for the AI (Claude Code)
├── AI_NOTES.md                  # AI setup, and where the AI was wrong
├── frontend/                    # Next.js + Tailwind
│   ├── app/
│   │   ├── layout.tsx           # fonts, page title
│   │   ├── page.tsx             # renders the home screen
│   │   ├── home.tsx             # screen state: user, documents, messages, polling
│   │   └── globals.css          # colours and base styles
│   ├── components/
│   │   ├── TopBar.tsx           # logo and account menu
│   │   ├── LoginModal.tsx       # "Continue with Google"
│   │   ├── Chat.tsx             # message list and empty state
│   │   ├── ChatMessage.tsx      # one message with its citation chips
│   │   ├── Markdown.tsx         # renders answer formatting (no raw HTML)
│   │   ├── ChatInput.tsx        # question box, grows up to 5 lines
│   │   ├── DocumentsPanel.tsx   # document list with status, replace, delete
│   │   ├── FileUpload.tsx       # drop zone, name-clash choice
│   │   └── Modal.tsx            # dialog shell
│   └── lib/
│       ├── api.ts               # calls the backend with the sign-in token
│       ├── firebase.ts          # Google sign-in, sign-out, token
│       └── types.ts             # shared types
└── backend/                     # Express (TypeScript)
    ├── db/schema.sql            # tables: users, documents, chunks
    └── src/
        ├── server.ts            # app setup, routes, error handler
        ├── db.ts                # Postgres connection
        ├── middleware/auth.ts   # verifies the Firebase token → req.userId
        ├── routes/
        │   ├── documents.ts     # list, upload, replace, delete
        │   └── chat.ts          # validates the question, returns the answer
        ├── repositories/        # every SQL query, one function each
        │   ├── users.ts         # find or create the user
        │   ├── documents.ts     # documents, versions, delete
        │   └── chunks.ts        # save chunks; meaning and keyword search
        ├── ingest/
        │   ├── process.ts       # background pipeline: parse → blocks → chunks → embed → save
        │   ├── docling.ts       # calls the Docling container
        │   ├── blocks.ts        # Docling output → page blocks (tables as Markdown)
        │   ├── chunk.ts         # page blocks → chunks
        │   └── embed.ts         # chunks → vectors (Voyage), batching and retries
        └── chat/
            ├── answer.ts        # chat pipeline + citation check
            ├── rank.ts          # RRF merge + Voyage reranker
            ├── prompt.ts        # rules for the LLM, passages as <document> data
            └── llm.ts           # calls Groq
```
