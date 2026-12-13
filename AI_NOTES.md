# AI notes

A running log of places where the AI (Claude Code) was wrong, and how I caught it.

---

## 1. "Keyword search finds exact codes like order numbers"

- **What the AI said:** Postgres full-text search would find exact codes and numbers that meaning search misses.
- **What was wrong:** For hyphenated codes it didn't. Postgres splits `INV-1142` into `inv` and `-1142`, reading `-1142` as a negative number. A search for just `1142` found nothing.
- **How I caught it:** Before building search, I asked whether our setup really solves the code-search problem. We ran `to_tsvector` / `websearch_to_tsquery` on sample text in the database instead of trusting the explanation.
- **Fix:** Replace hyphens with spaces before indexing (in the `tsv` generated column) and before searching. Now `1142`, `INV-1142` and `invoice 1142` all match.
- **Lesson:** Check claims about library behaviour with a quick real test, especially for the exact cases the brief cares about.

---

## 2. "Docling keeps page headers and footers separate"

- **What the AI said:** Docling stores page headers and footers apart from the body (under `furniture`), so they won't pollute the chunks.
- **What was wrong:** On a 67-page WHO report, `furniture` was empty. All 101 repeated page headers were in the normal `texts` list, only marked with the label `page_header`.
- **How I caught it:** After the first real long-PDF upload, we summarised Docling's saved JSON output (counts per label and section) instead of assuming its structure.
- **Fix:** The page-block step skips items by label (`page_header`, `page_footer`), not by where they're stored.
- **Lesson:** Inspect real output from the actual tool before writing code that depends on its shape.

---

## 3. "The model will cite sources as [1]"

- **What the AI said:** Telling the model to cite with `[1]` is enough; the citation check only needs to look for `[n]`.
- **What was wrong:** GPT-OSS 120B often writes citations as `【1】` (special brackets), even when told to use `[1]`. The check found no valid citation and refused 7 of 15 answerable questions, though every one of those answers was correct.
- **How I caught it:** We ran a 23-question test set and read the refusal `reason` for each question. All 7 wrong refusals were `no_valid_citations`, so we printed the model's raw output for two of them and saw `【1】`.
- **Fix:** The citation check converts `【n】` (and `【n†source】`) to `[n]` before verifying, and the prompt now says to use plain square brackets only. On a re-run, all 7 were answered with the correct page.
- **Lesson:** Don't trust a model to follow a format exactly. Normalise its output, and test with the real model, not just the prompt.
