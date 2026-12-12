# AI Prompts and Disclosure of AI-Assisted Development

## 1. Disclosure

This project was developed with substantial AI assistance. This document states what the AI did and what the author did.

| Area | AI tool | What the AI did | What the author did |
|---|---|---|---|
| Architecture, source code (NestJS backend, Python OCR service, Next.js frontend, Docker setup) | Claude (Anthropic), chat | Proposed the design and generated the code in chat, following the technology requirements of the assignment | Set the requirements, placed the code in the repository, ran everything, reported each compiler, test and runtime error back and applied the fixes |
| Automated tests, evaluation script, synthetic dataset generator, scale test, live reconciliation test | Claude | Wrote them | Ran all of them against the real stack (Docker, PostgreSQL, Redis, Qdrant, Gemini API) and reported the real output |
| Documentation (README, architecture, API, pipelines, testing, evaluation, this document) | Claude | Drafted the text from the project's code, test output and measured results | Supplied the real outputs and numbers and reviewed the text |
| Evaluation labels (`labels.json`) | Claude | Produced the labels from the receipt images (separate session) | Checked them manually, corrected them and converted the file to the project schema |
| Bug fixes and the OCR preprocessing change | Gemini (Google, chat) | Suggested fixes and produced the OCR preprocessing change | Reviewed the change with `git diff`, ran the tests, and capped the upscale factor after a failing test |
| Invoice extraction at runtime | Gemini API (an LLM API, as the assignment allows), key from Google AI Studio (free tier) | Converts OCR text into structured JSON | Designed around it: prompt rules, normalization, grounding check, validation |
| Semantic search | `sentence-transformers/all-MiniLM-L6-v2`, run locally | Creates the embeddings stored in Qdrant | none |

Evaluation data: 47 receipt images downloaded by the author from Kaggle (dataset title: "invoice"). They are third-party data.

**Verification.**
- The AI did not run the system in the author's environment. Every figure in the documentation (test counts, accuracy, timings) comes from runs executed by the author.
- Claude only ran small helper scripts in its own sandbox (for example to check that generated files were well formed and to reproduce one failing OCR test). No reported result comes from there.
- The tests were also written with AI assistance. They found real defects during development (section 4) but are not an independent audit.
- The author is responsible for the submission.

## 2. Runtime prompt

System prompt sent to the Gemini API for every text section (`backend/src/extraction.service.ts`). Temperature 0, response type `application/json`.
The user message is `Document text:` followed by the section.

```text
You extract invoice data from raw document text. The text may come from OCR and contain noise, or from spreadsheets (cells separated by " | ").
Return ONLY a JSON object, no markdown, in this exact shape:
{"invoices":[{"invoice_number":string|null,"invoice_date":"YYYY-MM-DD"|null,"supplier_name":string|null,"customer_name":string|null,"subtotal":number|null,"tax":number|null,"total":number|null,"currency":string|null,"line_items":[{"description":string|null,"quantity":number|null,"unit_price":number|null,"amount":number|null}],"confidence":number,"uncertain_fields":[string]}]}
Rules:
- NEVER invent, guess or calculate values that are not in the text. If a value is missing or you are not sure, use null.
- Put the names of fields you are unsure about (blurry OCR, ambiguous) in "uncertain_fields" and lower "confidence" (0 to 1).
- Numbers must be plain numbers: no currency symbols, no thousand separators.
- Dates must be ISO YYYY-MM-DD; if the date is ambiguous or cannot be converted with certainty, use null and add it to uncertain_fields.
- currency must be a 3-letter ISO 4217 code only if clearly stated (e.g. "$" alone is ambiguous -> null unless the document makes it clear).
- Return one object per distinct invoice. If the text contains no invoice, return {"invoices":[]}.
```

An empty, non-JSON or wrongly shaped answer is asked for once more; after a second failure the job fails and the queue retries it.

## 3. Development prompts

The conversation was held in romanized Bengali and is summarized here in English (these are paraphrases, not verbatim quotes).
The complete conversation can be provided on request.

| Stage | Prompt intent |
|---|---|
| 1. Scoping | The assignment PDF was provided with the request to build the whole project, following its technology requirements strictly, folder structure first and then the code |
| 2. Honesty checks | The author asked repeatedly whether the implementation fully matched the assignment and which parts were weak or unproven |
| 3. Debugging | Compiler errors, Docker build output, failing tests and API outputs were pasted with the request to fix them |
| 4. Evaluation | How to build a labeled dataset, convert labels to the project schema and compute accuracy, success rate and processing time |
| 5. Gap closing | Cross-document verification (PDF vs PDF, PDF vs Excel), grounding check, JSON retry, truncation warning, and a test for each |
| 6. Evidence | Synthetic PDF/XLSX/XLS/CSV dataset, 1000-page scale test, live reconciliation test, label verification page |
| 7. Hardening and documentation | Security headers, CORS, rate limiting, screenshots, and the documents of this repository |

## 4. How AI output was controlled

- **No invented values.** The prompt requires `null`. In code, `normalize.ts` turns unreadable values into `null`, and the grounding check (`NOT_IN_SOURCE`) flags any amount, invoice number or supplier missing from the source text.
- **Validation is deterministic code, not AI.** Totals, line items, dates, currency, duplicates and cross-document conflicts are checked by `rules.ts`, `validation.service.ts` and `reconcile.ts`; doubtful records go to `needs_review`.
- **Human correction.** Every value can be edited in the UI and is re-validated.
- **Defects found and fixed during testing:**
  - The CSV parser silently dropped rows with more columns than the first row (a live API check showed missing totals); a regression test covers it now.
  - A document was marked `failed` before the queue retried it, which inflated the failure rate in the evaluation.
  - A binarization change misread a character after a 6x upscale (OCR test failed); the upscale is now capped at 3x.
  - Very long documents were silently cut off; this is now flagged with `TRUNCATED_EXTRACTION`.
- **Honest reporting.** Receipt accuracy is 85.6% overall and 34.0% exact match. Synthetic results are 100% because the documents are clean and generated. The README and the evaluation report list the remaining limitations, including that the labels were AI-generated and manually checked.