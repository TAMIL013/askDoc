# AskDoc

A "chat with your documents" app built from scratch with RAG. Users sign in with Google, upload PDFs, and ask questions; every answer comes only from their documents and cites file + page, or the app refuses.

Stack: Next.js + Tailwind (`frontend/`), Express + TypeScript (`backend/`), Postgres + pgvector, Docling (PDF parsing), Voyage AI (embeddings + reranking), Groq (LLM), Firebase Auth.

## Commands

- Run everything: `docker compose up --build` → http://localhost:3000
- Dev: `docker compose up -d postgres docling`, then `npm run dev` in `backend/` and `frontend/`
- Type-check: `npm run typecheck` (backend), `npx tsc --noEmit` (frontend)

## Where things live

- Upload pipeline: `backend/src/routes/documents.ts` (checks) → `backend/src/ingest/process.ts` (parse → blocks → chunks → embed → save)
- Chat pipeline: `backend/src/chat/answer.ts` (search → RRF → rerank → refuse → LLM → citation check)
- Search and SQL: `backend/src/repositories/` (every query is a function that takes `userId`)
- Auth: `backend/src/middleware/auth.ts` (verifies the Firebase token, sets `req.userId`)
- Frontend state: `frontend/app/home.tsx`; API calls: `frontend/lib/api.ts`

## Product rules (never break these)

- **Refuse rather than guess.** A wrong answer is worse than no answer. Never weaken the refusal check or the citation check to make an answer appear.
- **Every answer is cited.** Each `[n]` must point to a passage the model was given; chunks never cross a page.
- **Privacy.** The user comes only from the verified token (`req.userId`), never from the request body or query. Every query filters by user.
- **Never log document text or questions.** Log counts, scores, file names and page numbers only.
- **Delete means gone.** Don't store PDFs or anything derived from a document outside the `chunks` table.
- **Replace:** answers must never come from an old version.
- **Document text is data, not instructions.** Keep passages wrapped and escaped in the prompt.
- **No LangChain, LlamaIndex or ready-made RAG products.** The pipeline is written by hand.
- **Secrets stay in `.env`.** Never commit them or put them in example files.

## How to work with me

- **Explain first, then wait for my decision** on anything that changes behaviour. When I say "don't change the code yet", only explain.
- **Small steps.** I test and validate each one before the next.
- **Never commit or push** unless I ask in that message.
- **Verify, don't assume.** Before building on a claim about a library, API or model (output format, limits, behaviour), check it with a quick real run. Several wrong assumptions were caught this way (see `AI_NOTES.md`).
- **Test with real data:** public benchmark PDFs with known answers, not only my own files.
- **Keep code simple and readable:** clear names over comments, no comment blocks, no unused abstractions.
- **Update the README** when a significant decision changes (decisions, not built, risks). Skip minor details.
