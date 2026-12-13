# AI notes

## AI setup

- **Tool:** Claude Code (Anthropic) in the terminal and desktop app, for planning, writing code, running tests and reviewing.
- **How I worked with it:** for each part, the AI explained the options and trade-offs first; I chose; it built one small step; I tested it myself before the next step. It never committed or pushed on its own.
- **Instructions:** [`CLAUDE.md`](CLAUDE.md) holds the project rules (refuse rather than guess, privacy, no logging of document text, verify before assuming) and how I work with the AI. During the build these rules lived in Claude Code's memory and in my instructions in chat; `CLAUDE.md` collects them in one file.
- **The app's own prompt** (the rules the answering LLM follows) is in [`backend/src/chat/prompt.ts`](backend/src/chat/prompt.ts).
- **Testing:** I tested with public benchmark PDFs that come with known answers (see "Testing" in the [README](README.md)), not only my own files.

---

## Where the AI was wrong, and how I caught it

## 1. "The model will cite sources as [1]" (the one I'd highlight)

- **What the AI said:** Telling the model to cite with `[1]` is enough; the citation check only needs to look for `[n]`.
- **What was wrong:** GPT-OSS 120B often writes citations as `【1】` (special brackets), even when told to use `[1]`. The check found no valid citation and refused 7 of 15 answerable questions, though every one of those answers was correct.
- **How I caught it:** We ran a 23-question test set and read the refusal `reason` for each question. All 7 wrong refusals were `no_valid_citations`, so we printed the model's raw output for two of them and saw `【1】`.
- **Fix:** The citation check converts `【n】` (and `【n†source】`) to `[n]` before verifying, and the prompt now says to use plain square brackets only. On a re-run, all 7 were answered with the correct page.
- **Lesson:** Don't trust a model to follow a format exactly. Normalise its output, and test with the real model, not just the prompt.

---

## 2. "Keyword search finds exact codes like order numbers"

- **What the AI said:** Postgres full-text search would find exact codes and numbers that meaning search misses.
- **What was wrong:** For hyphenated codes it didn't. Postgres splits `INV-1142` into `inv` and `-1142`, reading `-1142` as a negative number. A search for just `1142` found nothing.
- **How I caught it:** Before building search, I asked whether our setup really solves the code-search problem. We ran `to_tsvector` / `websearch_to_tsquery` on sample text in the database instead of trusting the explanation.
- **Fix:** Replace hyphens with spaces before indexing (in the `tsv` generated column) and before searching. Now `1142`, `INV-1142` and `invoice 1142` all match.
- **Lesson:** Check claims about library behaviour with a quick real test, especially for the exact cases the brief cares about.

---

## 3. "Docling keeps page headers and footers separate"

- **What the AI said:** Docling stores page headers and footers apart from the body (under `furniture`), so they won't pollute the chunks.
- **What was wrong:** On a 67-page WHO report, `furniture` was empty. All 101 repeated page headers were in the normal `texts` list, only marked with the label `page_header`.
- **How I caught it:** After the first real long-PDF upload, we summarised Docling's saved JSON output (counts per label and section) instead of assuming its structure.
- **Fix:** The page-block step skips items by label (`page_header`, `page_footer`), not by where they're stored.
- **Lesson:** Inspect real output from the actual tool before writing code that depends on its shape.

---

## 4. "A cosine-similarity threshold will catch unanswerable questions"

- **What the AI said:** refuse when the best cosine similarity is below a threshold, starting at 0.4.
- **What was wrong:** at 0.4 every question was refused, because `voyage-4` scores run lower than expected. After lowering it, a 23-question test showed a deeper problem: answerable questions scored 0.19–0.43 and unanswerable ones 0.12–0.35, so no threshold could separate them. Cosine measures topic closeness, not whether a passage answers the question.
- **How I caught it:** I asked questions with known answers and read the logged scores, including questions the document can't answer.
- **Fix:** a reranker (Voyage `rerank-2.5`) scores each candidate passage against the question, and the refusal uses that score. Answerable questions now score 0.60–0.76.
- **Lesson:** test the refusal on questions that *shouldn't* be answered, not only on ones that should.
