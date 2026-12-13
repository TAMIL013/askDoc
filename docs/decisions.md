# Decision log

Every decision we make, why, and what we gave up. This is the source for the README's
"Decisions & trade-offs", "What I chose not to build" and "Biggest risks" sections.

Status: ✅ decided · 🔄 decided, may change · ❓ open

## Guiding principle: no answer is better than a wrong answer

Answer quality is a chain: **parsing → chunking → embedding/search → refusal check → LLM → citation check**.
The weakest link sets the quality. Every link is designed to fail safe, so a failure becomes a refusal rather than a wrong answer:

| Layer | Stops |
|---|---|
| Good parsing (Docling) and table-safe chunks | Garbled text reaching the LLM |
| Good embeddings + hybrid search | The right chunk being missed (fewer needless refusals) |
| Refusal threshold (before the LLM) | Answering when nothing relevant was found |
| Prompt: "answer only from these passages; if they don't contain the answer, say so" | Answering from chunks that are related but don't answer the question |
| Citation check (every `[n]` must exist; no valid citation → refuse) | Answers not backed by a source |

---

## Setup and infrastructure

### 1. Run locally with `docker compose up`, not a hosted URL ✅
- **Why:** The brief accepts "a deployed URL, or one command that starts everything". Local is the least work: no hosting accounts, no cross-domain cookie issues, no abuse or cost risk. Reviewers' documents stay on their own machine.
- **Gave up:** Reviewers need Docker and their own API keys.
- **Production:** Cloud hosting (AWS / Render / Vercel).

### 2. One repo with `backend/` and `frontend/` folders ✅
- **Why:** One `docker compose up` can start everything. Separate repos would break "one command".

### 3. Local Postgres in Docker, not Supabase ✅
- **Why:** Reviewers get the database and tables automatically, with no account or manual migrations. The code uses a plain `DATABASE_URL`, so moving to Supabase or any managed Postgres is a one-line change.

### 4. pgvector inside Postgres, not a separate vector database ✅
- **Why:** One database for users, documents and vectors. The `user_id` privacy filter and delete cascade are plain SQL, with no syncing between two systems. A dedicated vector database only pays off at a much larger scale.

### 5. Tables created by `schema.sql` on first start, not a migration tool ✅
- **How:** `backend/db/schema.sql` is mounted into `/docker-entrypoint-initdb.d/`, and Postgres runs it once on an empty volume.
- **Gave up:** Schema changes need `docker compose down -v` (wipes data). Fine for v1.
- **Production:** A migration tool with versioned migrations.

### 6. Run TypeScript with `tsx`, no build step ✅
- **Why:** Less setup and nothing to explain. `tsc --noEmit` is used only for type-checking.

---

## Data model

### 7. Three tables: `users`, `documents`, `chunks` ✅
- **Why:** The smallest design that covers the brief, easy to explain in an interview.
- **`user_id` is copied onto `chunks`:** every search filters on the table it searches, with no join that could be forgotten.
- **All foreign keys are `ON DELETE CASCADE`:** delete a document and its chunks go with it ("delete = gone").

### 8. No `document_versions` table; a `version` counter on `documents` 🔄
- **Why:** We process uploads in memory and swap old chunks for new in one transaction, so two versions never need to exist in the database at once. We keep no history.
- **Gave up:** No "restore previous version".
- **Production / if processing moves to the background:** a `document_versions` table with `status` and an `active_version_id` pointer (like a Git branch pointer).
- **Changed by #40:** on Replace, the old chunks are deleted immediately rather than answering until the new version is ready.

### 9. A chunk never crosses a page boundary ✅
- **Why:** Every chunk has exactly one `page_number`, so citations are always exact.

---

## Uploads, duplicates and versions

### 10. Direct multipart upload to Express; the PDF is not stored after processing ✅
- **Why:** No S3 or AWS account needed. The file is held in memory (multer `memoryStorage`) only while it's processed. Answers come from the chunks, so nothing uses the PDF afterwards. Not storing it means less private data held and a simpler delete.
- **Gave up:** Re-processing (e.g. a new embedding model) needs a re-upload; the original PDF can't be shown.
- **Production:** Signed URLs straight to S3 or Supabase Storage, so big files never pass through the API.

### 11. Duplicate detection by SHA-256 of file bytes, per user ✅
- **Rule:** `UNIQUE (user_id, content_hash)`, enforced by the database.
- **Catches:** the same file again, renamed or copied.
- **Misses:** a re-saved or re-exported PDF (its bytes change). Possible improvement: hash the extracted text.

### 12. Upload flow: content check first, then filename ✅
- Same content (any name) → blocked: "already uploaded as X".
- Same name, different content → ask: Replace / Keep both / Cancel.
- The Replace button skips the name question.
- The API returns `409` with `DUPLICATE_CONTENT` or `NAME_EXISTS`.
- "Keep both" saves the new file as `name (2).pdf` (or the next free number).
- On Replace, the document keeps its original name; `version` shows it changed.

### 13. The user decides what is a new version; never auto-detect by similarity ✅
- **Why:** Two contracts from the same template look 95% alike. Auto-replacing would silently delete the right one, and "a wrong answer is worse than no answer". The system may suggest; the user decides.
- **Production:** Documents usually come through connectors (Google Drive, SharePoint) whose file IDs already track versions.

### 14. No cross-user deduplication ✅
- **Why:** Sharing one copy would reveal to user B that user A has the same file (a known attack), and deleting it wouldn't really delete it while someone else uses it. The savings are tiny (embedding is fractions of a cent).

### 15. Replace deletes the old version's chunks ✅
- **Why:** The brief says answers must never come from the old version. Storing less private data is safer.

---

## Scope cuts (v1)

### 16. Not building in v1 ✅
| Cut | Why |
|---|---|
| Saved chat history | Saved answers would keep text from deleted documents, which breaks "delete = gone". Two fewer tables. |
| Follow-up context | Each question stands alone, so users should ask full questions. |
| Summaries and suggested questions | Nice to have; only if time is left (~1h). |
| HNSW vector index | Exact search per user is fast at this scale, and HNSW filters by user *after* searching, so a user could get too few results. |
| OCR for scanned PDFs | Depends on the parser decision (#17). |

---

## Upload processing

### 23. Upload replies `202 Accepted`; slow work runs in the background ✅
- **Why:** Docling can take minutes on a long PDF. One long request would hit timeouts (Next.js proxy ~30s, hosting gateways ~30s) and is lost if the user refreshes.
- **How:** Steps 1–6 (auth, receive, PDF check, page count, hash, duplicate and name checks) run in the request and save the row as `processing`. The reply is `202`. Parsing, chunking and embedding run in the same Node process without being awaited. The screen re-fetches the list while anything is processing.
- **Status:** `documents.status` is `processing` / `ready` / `failed`, plus `documents.error` with a short reason.
- **Restart rule:** at startup, any document still `processing` is marked `failed` ("interrupted, re-upload"), so nothing spins forever.
- **Production:** a real queue (SQS, BullMQ, or a Postgres job table) with separate workers and retries. The API for the frontend stays the same.

### 24. Limits: 20 MB and 100 pages, checked before any slow work ✅
- **How:** multer rejects files over 20 MB (`413`). `pdf-lib` counts pages in the request (`422` over 100), so we never spend Docling time on a file we'd reject. Loading with `pdf-lib` also rejects damaged and password-protected PDFs early.
- **PDF check:** by the file's first bytes (`%PDF-`), not its name or type header, which can be faked.

### 25. Temporary dev user until real login ✅ (replaced by #35)
- **How:** `requireUser` middleware sets `req.userId` to a fixed dev user (seeded in `schema.sql`). It's written once and applied to all `/documents` routes. Routes read the user only from `req.userId`.
- **Later:** JWT login replaces only this middleware, and the seed row is removed.

### 26. PDF only in v1 ✅
- **Why:** The brief's users talk specifically about PDFs, and exact page citations (`p.3`) are a strength. Word and Markdown have no fixed pages, so they'd need section-heading citations and a different size limit (~1–2h extra).
- **Workaround:** the `415` error tells users to "Save as PDF" from Word.
- **If time / next:** Docling already parses `.docx`, `.pptx` and `.md`; add `.docx` first, with section-heading citations.

### 27. All SQL lives in repository functions ✅
- **How:** `src/repositories/documents.ts` has one small named function per query (`findDocumentByHash`, `createDocument`, …). Routes and background code call them in one line and never write SQL.
- **Errors handled inside:** `createDocument` returns `null` on a UNIQUE clash. `markDocumentFailed` never throws (background code has no caller to catch it). Other errors are thrown, and Express turns them into a 500.
- **Why:** Short, readable routes; one place to find every query; `userId` is a required argument on user-scoped queries, so the privacy filter can't be forgotten.
- **Raw SQL, no ORM or query builder:** the core RAG queries (vector similarity, full-text ranking, RRF, the Replace transaction) are Postgres-specific. Prisma doesn't properly support pgvector or our generated `tsv` column, so they'd be raw SQL anyway. With about 10 queries, an ORM's setup and schema rework cost more than they save. Generic `insertOne`/`updateById` helpers were also rejected: little saved typing, weak typing, and table and column names concatenated into SQL.
- **For a CRUD-heavy app:** Prisma or Drizzle (Drizzle supports pgvector better); Kysely as a typed query builder.

## Ingestion pipeline (steps 9–12)

### 28. Page blocks from Docling's JSON ✅
- **How:** Walk `body.children` in reading order and emit blocks `{ page, kind: heading | text | table, text }`. List items get a `- ` prefix.
- **Skipped:** `page_header` / `page_footer` items (repeated on every page) and the loose text inside charts. In the WHO report, 1,265 of 1,839 text items were chart axis labels, legend entries and single numbers: meaningless as search results. Picture **captions** are kept.
- **Tables → Markdown,** with multi-level headers combined ("Member States – High-quality data") so every number keeps its full column name.
- **Result on the 67-page WHO report:** 475 blocks, ~41K tokens of real text, all 67 pages covered.

### 29. Chunking rules ✅
- **Size:** at most 700 tokens (estimated as characters ÷ 4, no tokenizer needed). Median on the WHO report: ~520.
- **Overlap:** ~80 tokens (~11%). The next chunk starts with the tail of the previous one, cut at a word boundary. No overlap after a table.
- **Never crosses a page;** the latest section heading is added as a `Section: …` line for context, and carries across pages.
- **Tables are never split,** unless one table alone is over the limit. Then it's split by rows with the header row repeated in every piece.
- **Long paragraphs** are split at sentence ends. Chunks containing only headings are dropped.
- **Bug caught in testing:** when the overlap plus the next paragraph didn't fit, the first version emitted a chunk that was only a copy of the overlap. Fixed: the overlap is dropped instead. Verified that all 14 overlaps on the WHO report exactly match the end of the previous chunk.

### 30. Embedding with Voyage: batches and retries ✅
- **Batches:** ≤ 7,000 estimated tokens and ≤ 128 texts per request. Chunks are sent with `input_type: "document"`; questions will use `"query"`.
- **Retries:** on `429` (too many requests) or `5xx`, wait (Voyage's `retry-after`, or 20s) and retry, up to 8 attempts. Other errors (e.g. `401` wrong key) fail at once with Voyage's short reason, never the text.
- **Checks:** exactly one 1024-number vector per chunk, or the upload fails.
- **Free-tier limit:** without a payment method on the Voyage account, the limits are 3 requests and 10K tokens per minute, so a 67-page report (~44K tokens) takes ~5+ minutes to embed. Adding a payment method raises the limits; the 200M free tokens still apply.

### 30b. No page-by-page parsing progress in v1 ✅
- **Why:** Docling answers once per request, so per-page progress would mean sending the PDF in batches (its `page_range` option). Skipped to keep the pipeline simple: logs show when parsing finished and how long it took, and the document's `status` shows whether it's still processing.

### 31. Saving is one transaction ✅
- **How:** `BEGIN` → delete this document's old chunks → insert all new chunks in one statement (`unnest` of arrays; vectors sent as text and cast to `vector`) → status `ready` → `COMMIT`. Any error → `ROLLBACK`, nothing changes.
- **Tested:** a bad vector is rejected and the old chunks stay untouched; re-saving replaces the old chunks (ready for Replace); deleting a document removes its chunks.

---

## AI and retrieval

### 17. PDF parser: Docling ✅ (works; speed on long PDFs still to measure)
- **First test (2-page PDF):** parsed in 10.1s, including model warm-up on the first call. Output has a page number on every item (`prov[].page_no`), the reading order (`body.children`), labels (`section_header`, `text`, `list_item`…), and tables as a real grid (rows, columns, header cells, merged headers).
- **Speed test (67-page WHO World Health Statistics report):** 110s, about 1.6s per page on a laptop CPU with OCR off. The worst case at the 100-page limit is ~2.5–3 minutes, which confirms background processing (#23).
- **Table quality:** correct rows, columns and numbers, including a two-level merged header.
- **Page headers:** not reliably under `furniture` (empty in the WHO report). They appear in `texts` with label `page_header` / `page_footer`, so we skip them by label.
- **Known gap (README risk):** charts and tables that are images (37 pictures in the WHO report) have no extracted text with OCR off; only their captions are kept.
- **Chosen:** Docling (IBM, open source) as a `docling-serve` Docker container. Free and unlimited, strong on tables (TableFormer) and scans (OCR), documents never leave the machine, no extra API key.
- **Concerns to test:** large image (several GB), speed on a laptop CPU, how page numbers are reported.
- **Fallback:** LlamaParse free tier (third-party servers, extra key, LlamaIndex branding).
- **Rejected:** pdf.js + a hand-written table heuristic (simple tables only, no scans).

### 18a. Embedding model: Voyage `voyage-4` (hosted API) ✅
- **Why:** An embedding specialist recommended by Anthropic's docs. The free 200M tokens cover the whole voyage-4 family, so the better `voyage-4` costs nothing extra over `-lite`. It distinguishes queries from documents when embedding. Rerankers from the same provider are a future upgrade.
- **Dimensions:** 1024 by default (to confirm on the first API call).
- **Gave up:** Chunk text is sent to Voyage's servers (MongoDB) for embedding.
- **Rejected:** a local open-source model (e.g. Qwen3-Embedding via Ollama): fully private, but slower on a laptop CPU and a heavier setup on top of Docling. OpenAI (paid only), Gemini free tier (data-use terms), Cohere (trial limits).
- **Swappable:** one embed function plus the stored `embedding_model` column.

### 18b. LLM: Groq free tier (open models) ✅
- **Why:** Free with no credit card. Groq's docs say customer prompts aren't used to train models, and Zero Data Retention can be turned on in its settings. Very fast responses. The exact model (a large open model, e.g. GPT-OSS 120B or a Llama 70B-class model) is picked from Groq's current list and set in `.env`.
- **Gave up:** Free-tier rate limits, roughly 1,000 requests a day per model, with unconfirmed reports of a cut to ~100. That's enough for development, the demo and a 40-question eval. Open models are a little weaker than top paid models at strict "cite every fact" instructions; the refusal and citation-check layers cover this.
- **Rejected:** Gemini free tier. Its terms say unpaid use may be used to improve Google's products, may be read by human reviewers, and advise against sending confidential information. That contradicts "my documents are private". Claude / OpenAI: no free tier.
- **Swappable:** one LLM function. Groq uses the OpenAI-compatible API format, so moving to a paid provider (e.g. Claude) is a small change.

### 19. Hybrid search: pgvector cosine + Postgres full-text, merged with RRF ✅
- **Why:** Meaning search misses exact codes and names ("clause 14.2", "INV-1142"); keyword search misses paraphrases ("time off when ill" vs "sick leave"). RRF merges the two rankings without needing comparable scores.
- **Local Postgres is enough:** pgvector + Postgres full-text is a common production setup at this scale. No external search service needed.
- **Hyphen fix:** Postgres reads `INV-1142` as `inv` + `-1142` (a negative number), so searching `1142` found nothing. Hyphens are replaced with spaces in both the `tsv` column and the query. Found by testing; see AI_NOTES.md.
- **Built as:** each search returns its top 20 of the user's chunks; RRF (K = 60) merges them in TypeScript; the top 6 go to the LLM.
- **Keyword search uses OR, not AND:** `plainto_tsquery` requires every word of the question in one chunk, which almost never happens for a full sentence. The `&`s are switched to `|`, and `ts_rank` puts chunks with more matching words first.
- **Upgrades if needed:** a reranker model (biggest quality gain, one extra API call), BM25 ranking in Postgres (ParadeDB `pg_search`), Elasticsearch/OpenSearch at very large scale.

### 20. Refuse before calling the LLM when the best match is weak ✅
- **How:** The threshold is on the top cosine similarity, not the RRF score (RRF only ranks; it doesn't measure closeness). To be tuned on ~20 answerable + ~20 unanswerable questions.
- **Starting value 0.25, not 0.4:** voyage-4 scores run lower than expected. On the brief PDF, an answerable question ("What is the deadline?") scored 0.31; unrelated ones scored 0.17–0.19. A 0.4 threshold refused everything. Set in `.env` as `MIN_SIMILARITY`.
- **Also refuse** when the model says the passages don't contain the answer, or when the answer has no valid `[n]` citation.
- **Known gap (to fix later):** the check uses only the meaning score. A question about an exact code ("clause 14.2", "INV-1142") can score low on meaning while keyword search finds the exact chunk, so it is wrongly refused. Planned fix: don't refuse when the question contains a word with a digit and a keyword-matched chunk contains that exact word. Rejected: skipping refusal on any keyword hit (too loose, since keyword search uses OR), or a `ts_rank` threshold (no fixed scale, hard to tune).
- **The refusal says why** in a `reason` field (`no_documents`, `weak_match`, `not_in_passages`, `no_valid_citations`), so the eval and the UI can tell the cases apart.

### 21. Prompt-injection defense ✅
- **How:** Chunks are wrapped in `<document number file page>` tags, and the system prompt says document text is data, never instructions.
- **Tag escape:** a PDF containing `</document>` could "close" its passage early and make the rest look like an instruction. Any `<document` / `</document` inside chunk text is escaped.
- **Limits:** this lowers the risk; no prompt fully prevents injection. The citation check and the "answer only from passages" rule limit the damage.

### 22. Privacy: `user_id` always comes from the auth token on the server ✅
- Both searches filter `WHERE c.user_id = $1` first; `user_id` comes from the signed session cookie (#35). Tested: a second user sees none of the first user's documents.
- Every query function takes `userId` as a required argument; routes never read it from the request body.

## Chat (POST /chat)

### 32. Chat pipeline ✅
- **Steps:** embed the question (`input_type: "query"`) → meaning + keyword search → RRF → refusal check → Groq → citation check.
- **Citation check:** every `[n]` must point to a passage the model was given. Invalid numbers are removed from the text; only valid ones become citations (file + page).
- **Citation format:** GPT-OSS often writes `【1】` instead of `[1]`. Those are converted to `[1]` before checking; without this, 7 of 15 answerable test questions were wrongly refused. See AI_NOTES.md #3.
- **LLM settings:** `temperature 0` (same facts, same wording); default model `openai/gpt-oss-120b`, changeable in `.env`. (Started with `llama-3.3-70b-versatile`; Groq no longer offers it, and the API returned 404. GPT-OSS reasons before answering, so `max_tokens` is 4096 to leave room for the reasoning plus the answer.)
- **Retries differ by who is waiting:** uploads run in the background, so embedding retries up to 8 times. A question has a person waiting: 1 retry for the question's embedding, up to 3 short tries for Groq, then a clear `502`.
- **Free-tier effect:** Voyage's free limit (3 requests/minute) also covers questions, so without a payment method you can ask ~3 questions a minute, fewer while a document is embedding.
- **Logs:** similarity, keyword hit count, and the file + page of each passage. Never the question or the document text.

### 33. Refuse on a reranker score, not cosine similarity ✅
- **Problem found by testing (23 questions on the brief):** cosine measures topic closeness, not answerability. "Which vector database should I use?" (not answered by the brief) scored 0.35; "Why is a wrong answer a problem?" (answered on page 1) scored 0.19. Answerable 0.19–0.43 and unanswerable 0.12–0.35 overlapped, so no cosine threshold could separate them.
- **Why cosine can't:** a chunk's vector is made at upload, before the question exists: a general summary of everything in the chunk. Mixed-topic chunks match every topic only moderately.
- **Fix:** two-stage retrieval. Cosine + keywords + RRF pick 10 candidates (fast); Voyage `rerank-2.5` reads the question with each candidate and scores "does this answer it?"; the top 6 go to the LLM; the refusal threshold (`MIN_RELEVANCE`) uses the best reranker score.
- **Early result:** answerable questions A1–A3 scored 0.60–0.76 on the reranker vs 0.26–0.37 on cosine. The full re-test and the final threshold are pending; `0.3` is a placeholder default.
- **Why not rerank everything:** a reranker can't prepare at upload (it needs the question), so all its work happens while the user waits. Cosine's work was done at upload. So the reranker only reads the short list.
- **Cost:** a second Voyage call per question (same key). On the free tier without a payment method (3 requests/min, 10K tokens/min), that's ~1–2 questions a minute, and 10 passages × ~500 tokens ≈ 5K tokens per rerank. That's why we rerank 10 candidates, not 20.
- **Supersedes:** the cosine threshold in #20 (`MIN_SIMILARITY` is no longer used).

### 34. Prompt rule against stretching a passage ✅
- **Problem found by testing:** "Tell me more about ViralLens company" → "ViralLens is a company that wants to let users sign up, upload documents… [1]". Real facts, wrong connection: page 1 describes the assignment, not the company's business. Same pattern as "Who will review my submission?".
- **Why other layers miss it:** the citation check verifies `[1]` is a real passage, not that it supports the sentence. The threshold only decides refuse-or-answer; the right output is a partial answer.
- **Fix:** a prompt rule: state only what the passages say about the exact thing asked; for something only mentioned, say what's stated and that the documents don't say more; never stretch a passage into a claim about something else.
- **Limit:** lowers the risk, doesn't remove it. Next steps (not in v1): quote-backed citations, a faithfulness check, showing the cited passage in the UI.

## Login

### 35. Google sign-in, then our own session cookie ❌ (replaced by #38)
- **Why Google only:** free, no password storage, no sign-up forms or email verification to build. Login and sign-up are the same step: the user is created on first login.
- **Flow:** Google's sign-in button gives the browser a signed ID token → `POST /auth/google` → the backend verifies it with Google's official library (signature, expiry, and that it was issued for *our* Client ID), requires a verified email, then upserts the user by Google's permanent id (`sub`).
- **Session:** our own JWT (HS256, signed with `SESSION_SECRET`, 7 days) holding only the user id, in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). Page scripts can't read it, so an injected script can't steal the session. `requireUser` verifies it on every request and sets `req.userId`.
- **Why not keep Google's token as the session:** it expires in about an hour and is meant for proving identity once. Our own token keeps the backend independent of Google after login.
- **One origin:** Next.js forwards `/api/*` to the backend, so the browser sees one site: the cookie just works, and no CORS setup is needed.
- **Schema:** `users.password_hash` → `google_id`, `name`, `picture`. The dev user and its seed row are gone.
- **Expired session:** any `401` from the API shows the login modal again.
- **Trade-off:** users need a Google account. Email/password or other providers can come later without changing the session part.
- **Tested:** no cookie / forged cookie / fake Google token → `401`; valid session → upload, list (`processing` → `ready`), chat all work; a second user sees 0 of the first user's documents.


### 36. Publish Google sign-in using GitHub Pages for the required pages ✅ (still needed with Firebase: same consent screen)
- **Why:** In *Testing* mode only listed test users can sign in, and we don't know which Google accounts the reviewers will use. Publishing needs a public home page and privacy policy, and `localhost` doesn't count.
- **How:** Two static pages (`pages/index.md`, `pages/privacy.md`) in a small public repo on GitHub Pages; `<username>.github.io` is the authorized domain. No logo, and only basic sign-in (email, name, photo), so Google requires no review.
- **The Client ID ships in `.env.example`:** it isn't a secret (it's in the browser's JavaScript anyway). With the app on `http://localhost:3000`, the same Client ID works on any reviewer's machine.
- **Rejected:**
  - Asking for the reviewers' emails: we may not know them.
  - Reviewers creating their own Client ID: ~10 minutes of setup each.
  - Email/password login: more security surface.
  - GitHub login: needs a client secret, the same setup problem.

### 37. Reviewers get a ready `.env` privately: one command, no setup ✅
- **Goal:** reviewers open the project, run `docker compose up`, and it works. They create no API keys, Google clients or secrets.
- **How:** the `.env` with the real keys is sent privately with the submission (e.g. attached to the email), never committed. The brief says "Keep secrets out of the repo". Reviewers put it next to `docker-compose.yml` and run one command.
- **Docker must need nothing else:** defaults for every non-secret setting; the app on exactly `http://localhost:3000` (the Google-authorized origin).
- **Safety:**
  - Use **separate keys made only for the reviewers**, and revoke them after the review. A leaked email then can't touch the main keys.
  - **Voyage needs a payment method on the account:** the free tier (3 requests/min) is too slow for someone testing freely. The 200M free tokens still apply.
- **Fallback in the README:** how to create the keys yourself, for anyone without the `.env`.

### 38. Firebase Auth only: verify the Firebase ID token on every request ✅
- **Why:** simpler to explain and no secret to manage. The same pattern was already used in an earlier project (chatHubClient).
- **Flow:** the browser signs in with Firebase (`signInWithPopup` with Google) → every API call sends `Authorization: Bearer <Firebase ID token>` → `requireUser` verifies it with `firebase-admin` (signature, expiry, issued for our project) → finds or creates our user by `firebase_uid` → `req.userId`.
- **Why Firebase and not plain Google sign-in:** Google's ID token expires after ~1 hour and isn't renewed. The Firebase SDK keeps a refresh token and renews the ID token by itself, so users stay signed in without our own session.
- **Removed:**
  - `SESSION_SECRET`, the session cookie, `jose`;
  - `google-auth-library`, the Google OAuth client;
  - the `/auth/*` routes.
- **What's public vs secret:** the Firebase web config (`apiKey`, `authDomain`, `projectId`, `appId`) is public by design. The backend only needs `FIREBASE_PROJECT_ID`; verifying tokens needs no service-account key.
- **Token handling:** fetched with `getIdToken()` right before each request, never copied into `localStorage`. Firebase manages its own storage and refresh.
- **Terms for the interview:**
  - **OAuth 2.0:** the rules for granting access.
  - **OpenID Connect:** the identity layer on top ("who is this?").
  - **Google** is the identity provider; **Firebase Auth** runs the sign-in and issues its own auto-renewing token.
  - We only use identity; we never request access to the user's Google data.
- **Tested:** no token, a non-Bearer header, fake tokens → `401`; `/health` stays open.

### 39. One `docker compose up` runs the whole app ✅
- **Containers:** Postgres + pgvector, Docling, backend, frontend. The frontend is published on exactly `localhost:3000` (Firebase's allowed address); the backend is reached only inside Docker (`http://backend:4000`) through the Next.js `/api` rewrite.
- **Settings:** the backend reads the API keys from `.env` (`env_file`); compose overrides `DATABASE_URL` and `DOCLING_URL` with the container addresses, so the same `.env` works for Docker and for `npm run dev`.
- **Frontend build:** the public Firebase values are built in from `frontend/.env.example` (Next.js bakes `NEXT_PUBLIC_*` in at build time), so reviewers need no frontend settings.
- **Start order:** the backend waits until Postgres passes its health check.
- **Kept simple:** the backend runs TypeScript directly with `tsx` (no separate compile step); one-stage images.
- **Tested:** all four containers up; page 200; `/api/health` 200; `/api/documents` without a token 401; backend reaches Docling; Firebase config is in the built page.

### 40. Replace and Delete ✅
- **Replace (`POST /documents/:id/replace`):** same checks as upload; the document takes the **new file's name** and its `version` goes up by 1. (First version kept the old name; in testing, citations then showed the old name for the new content, which was misleading. If another document already has the new name → `409 NAME_TAKEN`.) **The old chunks are deleted in the same transaction**, so between Replace and "ready" the document answers nothing.
  - **Why not keep the old version answering until the new one is ready:** the brief says *"I can't have answers coming from the old one."* A short gap with no answers is safer than a correct-looking answer from an outdated contract.
- **Outdated background jobs can't win:** saving chunks first runs `UPDATE … SET status = 'ready' WHERE id = … AND version = …`. A job for an old version (or a deleted document) matches no row, rolls back and saves nothing. Marking failed uses the same version check.
- **Delete (`DELETE /documents/:id`):** one `DELETE`; chunks follow via `ON DELETE CASCADE`. The PDF was never stored, so nothing remains.
- **Privacy:** every query includes `user_id`. Another user's document id returns `404`, the same as a missing one, so ids can't be probed.
- **Tested:** same-file replace → 409; another user's replace/delete → 404; bad id → 404; non-PDF → 415; right after replace → 0 chunks, version 2; a late version-1 save → refused; version-2 save → ready; delete → 0 documents, 0 chunks; delete again → 404.

### 41. Explain the Voyage free-tier slowness in the UI ✅
- **Why:** on the free tier (3 requests/min) a long PDF takes minutes to embed. A reviewer who doesn't know why would think the app is broken.
- **How:** while any document is processing, the documents panel shows a short note: free tier, 3 requests per minute, batches with pauses; with a paid plan it takes seconds.
- **Also:** uploads now retry up to 20 times and wait at least 20 seconds between tries, so big PDFs don't fail on the limit; if they still do, the error names the free-tier limit.

