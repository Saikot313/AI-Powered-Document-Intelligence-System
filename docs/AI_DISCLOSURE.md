# AI Usage Disclosure

## 1. Summary

I used AI assistants to speed up implementation, so that I could spend more of my effort on integration, testing and reliability.

**What I did:**

- Turned the assignment into technical constraints and directed the build.
- Integrated the components and ran the full system in my environment.
- Found failures and gaps against the requirements, including silent data loss in CSV parsing and missing security controls (section 2).
- Chose the runtime provider and evaluation dataset, and corrected the evaluation labels by hand.
- Verified the fixes and checked the reported results.

**What AI did:** generated a substantial portion of the initial source code, tests, evaluation scripts, synthetic data generator and documentation, and suggested fixes. It did not run or validate the project in my environment.

I take responsibility for the submitted code and the reported results.

## 2. Problems Found and Resolved

The first implementation was not complete or fully correct. These issues came up through execution and review; fixes were developed with AI assistance, then applied and checked.

| Issue | How it surfaced | Resolution |
|---|---|---|
| CSV parser silently dropped rows with more columns than the first row, losing totals | Live API check | Parser corrected |
| Documents marked `failed` before the queue retried them, inflating the failure rate | Evaluation run | Retry status corrected |
| 6x upscaling with binarization made OCR misread a character | OCR test | Upscaling capped at 3x |
| Long documents silently cut at the analysis limit | Review of first implementation | Truncation warning added |
| Security controls treated as out of scope | Re-reading the assignment | Helmet, restricted CORS, rate limiting and localhost-only OCR port added |
| Qdrant client method unavailable in installed version | Compiler | Compatibility fix |
| Type error in e2e test helper | Compiler | Helper corrected |

Review also led to grounding checks, JSON retry, reconciliation improvements, `.xls` handling, PDF/Excel evaluation and a 1,000-page scale test.

## 3. My Decisions

- Used Gemini instead of Claude as the runtime provider, to avoid depending on paid API credit.
- Chose a public Kaggle receipt dataset for evaluation.
- Manually reviewed and corrected the AI-generated evaluation labels.
- Required the implementation to follow the assignment's technology stack.
- Documented limitations and unverified claims openly.

The separation of the Python OCR service from the NestJS backend, the use of PostgreSQL with Qdrant, and manual review for uncertain fields were AI recommendations that I accepted after review.

## 4. Verification

- Built and ran the services with Docker, and checked live API responses.
- Ran 28 unit tests, end-to-end tests and a live reconciliation test.
- Ran the evaluation on the selected dataset and checked reported figures against the result files.
- Reviewed relevant OCR changes with `git diff` and re-ran affected checks after corrections.

## 5. Tools Used

| Tool | Used for |
|---|---|
| Claude (chat) | Architecture suggestions, initial code, validation logic, tests, evaluation scripts, data generator, debugging, documentation |
| Gemini (chat) | Selected bug fixes and OCR preprocessing improvements |
| Gemini API (`gemini-2.5-flash`) | Runtime invoice extraction |
| sentence-transformers (`all-MiniLM-L6-v2`) | Runtime local embeddings, stored in Qdrant |

Development assistants received assignment requirements, code excerpts, error and test output, screenshots, and receipt images used for label preparation.

## 6. Prompts

### 6.1 Runtime extraction prompt

File: `backend/src/extraction.service.ts` (temperature `0`, response format `application/json`, input preceded by `Document text:`)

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

The LLM output is not trusted on its own:

- Documents are split into sections of at most 12,000 characters.
- `normalize.ts` converts number formats and turns unreadable values into `null`.
- `grounding.ts` flags amounts, invoice numbers and suppliers not found in the source text.
- `rules.ts`, `validation.service.ts` and `reconcile.ts` apply deterministic validation.
- Uncertain or low-confidence fields go to manual review in the web interface.
- Rate limits are retried with waiting. Invalid JSON is retried once, then the queue handles the retry.

### 6.2 Development prompts (summarized, not verbatim)



1. Checked the assignment's feasibility and set the stack and folder structure.
2. Directed the initial implementation.
3. Repeatedly checked it against the requirements and asked what was still missing or unverified.
4. Supplied compiler, Docker, test and API output to debug failures.
5. Ran evaluation and investigated label-format issues and OCR-related errors.
6. Requested reliability and security improvements, then re-verified.


## 7. Data Handling

- Only extracted text is sent to the Gemini API, not original images or files. Embeddings are computed locally.
- On a free API key, Google may use submitted data to improve its products, so confidential documents should not be processed with one.
- The API key is used server-side and read from `.env`, which is excluded through `.gitignore`.

## 8. Limitations

- Evaluation labels were AI-generated and manually corrected; they may still contain errors and are not independently verified ground truth.
- The tests and evaluation are not an independent external audit.
- Exact model versions of the development chat assistants were not recorded.
- The runtime model is configurable through `GEMINI_MODEL`; results apply to the model configured during those runs.
