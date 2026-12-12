# Automated Tests and Test Results

## 1. Summary

| Layer | Tool | Tests | Result | Evidence |
|---|---|---|---|---|
| OCR and parsing service | pytest | 12 | **12 passed** | `screenshots/02-ocr-pytest.png` |
| Backend unit tests (6 suites) | Jest | 28 | **28 passed** | `screenshots/03-backend-unit-tests.png` |
| API end-to-end (real stack, real LLM) | Jest | 8 | **8 passed** | `screenshots/04-backend-e2e.png` |
| Live cross-verification (PDF vs PDF, PDF vs Excel) | Python script | 2 groups | **2/2 pass** | `screenshots/07-reconcile-live-test.png` |
| Scale tests (1000-page PDF, 20-page scanned PDF) | Python script | 2 | completed | `screenshots/08-...`, `09-...` |
| Evaluation on labeled data | `evaluate.py` | 47 + 43 files | see the evaluation report | `screenshots/05-...`, `06-...` |

Raw outputs, when saved, are in `docs/test-results/`.

## 2. What is tested

**OCR service (`ocr-service/tests/test_processors.py`, 12 tests)**
digital multi-page PDF uses the text layer; scanned PDF falls back to OCR; PNG OCR; multi-page TIFF; CSV; CSV with uneven column counts keeps all rows;
XLSX with several sheets; corrupted PDF; corrupted XLSX; corrupted image; empty file; unsupported type.

**Backend unit tests (`backend/test/`)**

| Suite | Tests | Covers |
|---|---|---|
| `validation.spec.ts` | 8 | Consistent invoice, missing fields, total mismatch, subtotal vs line items, line item arithmetic, negative value, invalid date and currency, low confidence and uncertain fields, rounding tolerance |
| `normalize.spec.ts` | 4 | Number formats, `null` instead of invented values, string `"null"`, garbage input |
| `grounding.spec.ts` | 4 | Values present in the text, invented amount (error), unknown supplier (warning), null and zero ignored |
| `reconcile.spec.ts` | 4 | PDF vs spreadsheet mismatch, match with different case and spacing, missing value is not a conflict, single-document invoices ignored |
| `extraction.spec.ts` | 6 | Truncation flag, no truncation for a small document, retry on invalid JSON, wrong shape, empty answer, failure after the second bad answer (LLM mocked) |
| `rate-limit.spec.ts` | 2 | Blocking with 429 after the limit, clients and routes counted separately |

**API end-to-end (`backend/test/api.e2e.spec.ts`, 8 tests, real stack and real Gemini calls)**
unsupported file type rejected; corrupted PDF fails with a clear error; 404 for an unknown id and 400 for a bad id; 400 when the search query is missing;
failed-job requeue; CSV invoice processed with correct structured data; keyword search finds it; manual correction re-validates.

**Live scripts (`evaluation/`)**
`test_reconcile_live.py` uploads two PDFs and one XLSX with the same invoice number but different totals plus a matching PDF/XLSX pair and checks
that the first group is reported as `mismatch` (total and subtotal differ) and the second as `match`. `scale_test.py` builds a 1000-page PDF
(100 invoices) or a 20-page scanned PDF, runs it through the whole pipeline and reports time and correctness.

## 3. Failure scenarios covered

Corrupted PDF, XLSX and image; empty file; unsupported type; unknown and malformed ids; missing parameters; invalid, empty and wrongly shaped LLM output;
document longer than the analysis limit; rate limiting; duplicate invoices; subtotal, tax, total and line item inconsistencies; OCR service down
(retries, `failed`, recovery with **Reprocess all failed**; UI screenshots 26 and 32).

## 4. How to run

```bash
docker compose exec ocr-service rm -rf /srv/tests
docker compose cp ocr-service/tests ocr-service:/srv/tests
docker compose exec ocr-service python -m pytest tests -v

cd backend && npm install && npm run test:unit
cd backend && npm run test:e2e        # stack must be running, valid GEMINI_API_KEY
```

## 5. Defects found by testing (and fixed)

| Defect | Found by | Fix |
|---|---|---|
| CSV rows with more columns than the first row were silently dropped, so totals were missing | Live API check | CSV read with the `csv` module; regression test added |
| A document was marked `failed` before the queue retried it, inflating the failure rate | Evaluation run | Status stays `queued` between attempts |
| 6x upscaling of a tiny image made binarization misread a character | OCR test `test_png_ocr` | Upscale factor capped at 3x (does not affect the receipt set: smallest short side is 757 px) |
| Very long documents were silently cut at the analysis limit | Review of the extraction flow | `TRUNCATED_EXTRACTION` flag; unit and live tests |
| Qdrant client API (`search`) and version mismatch | Type check and startup log | `query` API and compatibility check disabled |

## 6. Limits of the test suite

- The tests were written with AI assistance (see [AI_DISCLOSURE.md](AI_DISCLOSURE.md)); they were executed by the author against the real stack but are not an independent audit.
- Unit tests mock the LLM; only the e2e tests and the evaluation call the real API.
- The OCR tests use generated images with clean text; real-world OCR quality is measured by the evaluation on receipts.
- The password-protected PDF, unreadable-page and low-confidence paths have no dedicated automated test.
- No load or concurrency stress test and no automated UI test (the UI was verified manually, screenshots in `screenshots/`).