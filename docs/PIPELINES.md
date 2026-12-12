# Document Processing Pipelines

Every file passes through the same stages. Only text extraction depends on the file type.

```mermaid
flowchart LR
    F["Uploaded file"] --> T{"File type"}
    T -->|"PDF"| P["Text layer per page<br/>OCR fallback if empty"]
    T -->|"JPG, PNG, TIFF"| I["Image preprocessing<br/>Tesseract OCR per frame"]
    T -->|"XLSX, XLS"| X["pandas: every sheet"]
    T -->|"CSV"| C["csv module: all rows"]
    P --> TX["Pages with text, method, confidence"]
    I --> TX
    X --> TX
    C --> TX
    TX --> CH["Split into 12,000 character sections"]
    CH --> L["Gemini extraction (JSON, null if unsure)"]
    L --> N["Normalization"]
    N --> V["Validation, grounding, duplicates"]
    V --> S["PostgreSQL + Qdrant index"]
```

## 1. Text extraction (Task 1, `ocr-service/app/processors.py`)

| Input | Method |
|---|---|
| Digital PDF | PyMuPDF reads the text layer of each page. A page with fewer than 30 characters is treated as scanned |
| Scanned PDF | Such pages are rendered at 200 DPI and sent to Tesseract. One document can mix text pages and OCR pages |
| JPG, PNG, TIFF | Preprocessing, then Tesseract (`eng`, page segmentation mode 6). Multi-page TIFF is read frame by frame |
| XLSX, XLS | pandas reads **every sheet** (openpyxl for `.xlsx`, xlrd for `.xls`). Empty rows, columns and sheets are dropped; each sheet becomes one "page" with cells joined by ` | ` |
| CSV | `csv` module with delimiter detection (`, ; tab |`), UTF-8 with BOM then Latin-1. Rows with different column counts are all kept |

**Poor image quality.** EXIF rotation, grayscale, upscale so the short side reaches 1800 px (factor capped at 3x), median filter, Otsu binarization. OCR confidence is the mean word confidence; pages below 60 produce a warning that is shown in the UI.
**Large files.** Every page runs in its own `try` block, so an unreadable page becomes a warning instead of failing a 1000-page file. The text of all pages is stored with page markers (`[page N]`).

## 2. AI information extraction (Task 2, `backend/src/extraction.service.ts`)

- Text is split into sections of at most 12,000 characters (whole pages stay together). At most `MAX_LLM_CHUNKS` (60) sections are analysed; a longer document is flagged `TRUNCATED_EXTRACTION`.
- Gemini runs with temperature 0 and a JSON response type. The prompt demands `null` for anything missing or uncertain, ISO dates, plain numbers and a list of uncertain fields (full text in [AI_DISCLOSURE.md](AI_DISCLOSURE.md#51-runtime-prompt)).
- `normalize.ts` converts formats (`$1,234.50`, `1.234,50`, `(12.00)`), turns the string `"null"` and unreadable values into `null` and upper-cases the currency.
- Rate-limit errors (429/503) are retried with waiting; an empty, non-JSON or wrongly shaped answer is retried once.
- Output per invoice: invoice number, date, supplier, customer, subtotal, tax, total, currency, line items, `confidence`, `uncertain_fields`.

## 3. Validation (Task 3)

Validation is deterministic code (`rules.ts`, `validation.service.ts`, `grounding.ts`, `reconcile.ts`). Numeric comparisons tolerate rounding: the larger of 0.02 and 0.5% of the value.

| Code | Severity | Rule |
|---|---|---|
| `MISSING_FIELD` | error: invoice number, date, supplier, total, currency. warning: subtotal, tax, customer | Required value missing |
| `NEGATIVE_VALUE`, `INVALID_DATE`, `INVALID_CURRENCY` | error | Numeric, date (`YYYY-MM-DD`) and ISO currency checks |
| `FUTURE_DATE`, `NO_LINE_ITEMS` | warning | |
| `LINE_ITEM_MISMATCH` | error | quantity x unit price differs from amount |
| `SUBTOTAL_MISMATCH` | error | Sum of line items differs from subtotal |
| `TOTAL_MISMATCH` | error | subtotal + tax differs from total |
| `TAX_TOO_HIGH` | error | tax is greater than subtotal |
| `LOW_CONFIDENCE`, `UNCERTAIN_FIELDS` | error | Model confidence below 0.7, or the model listed uncertain fields |
| `NOT_IN_SOURCE` | error for amounts, warning for invoice number and supplier | Value not found in the extracted text |
| `DUPLICATE_IN_DOCUMENT`, `DUPLICATE_INVOICE` | error | Same invoice number and supplier in the document or in another document |
| `NO_INVOICE_FOUND` | error | Nothing extracted |
| `TRUNCATED_EXTRACTION` | error | More text sections than `MAX_LLM_CHUNKS`; the rest was not analysed |

A document with any error-level issue becomes `needs_review`; warnings alone do not block it.

## 4. Cross-document verification

`GET /api/reconcile` groups invoices with the same number and supplier that appear in two or more documents (PDF vs PDF, PDF vs Excel) and compares date, customer, currency, subtotal, tax and total. A missing value is not a conflict. In the live test, invoice A in two PDFs and one XLSX (totals 200, 250, 200) is reported as `mismatch`, and invoice B in one PDF and one XLSX (both 300) as `match`.

<p align="center"><img src="../screenshots/07-reconcile-live-test.png" alt="Live cross-verification test" width="85%"></p>

## 5. Failure handling

| Scenario | Behaviour | Evidence |
|---|---|---|
| Corrupted PDF, XLSX or image | Rejected with a clear message, not retried | OCR tests, e2e test, UI and API screenshots |
| Empty file | Rejected | OCR test |
| Unsupported extension | Rejected at upload (`failed`, never queued) | OCR test, e2e test |
| Password-protected PDF | Rejected with a clear message | code path |
| One unreadable page | Warning; the other pages are processed | code path |
| Low OCR confidence | Warning on the document | code path |
| OCR service unavailable | 3 attempts with backoff, then `failed`; recovered with **Reprocess all failed** | live test, UI screenshots |
| LLM rate limit or invalid JSON | Waiting and retries; then `failed` with the error | unit tests (mocked LLM) |
| Document longer than the analysis limit | `TRUNCATED_EXTRACTION`, status `needs_review` | unit tests, live test, UI screenshot |

"Code path" means the behaviour is implemented but has no dedicated automated test.

## 6. Measured behaviour per pipeline

| Pipeline | Evidence | Result |
|---|---|---|
| Digital PDF, multi-page | Pytest; 1000-page PDF with 100 invoices | 0 OCR pages; text extraction 0.2 s; 120 s in total; 100/100 invoices and totals correct |
| Scanned PDF | Pytest; 20-page scanned PDF | 20 OCR pages in 14.5 s (0.73 s per page); 20 invoices extracted |
| JPG receipts | 47 real receipts | 100% processed, median 6.4 s, 85.6% field accuracy |
| PNG, multi-page TIFF | Pytest | Text recognised on every frame |
| XLSX with several sheets, XLS | Pytest; synthetic set (10 XLSX, 6 XLS) | Both sheets read; 100% field accuracy on the synthetic files |
| CSV | Pytest (including uneven columns); synthetic set (10 files); e2e test | 100% field accuracy on the synthetic files |

<table>
<tr>
<td width="50%"><img src="../screenshots/08-scale-digital-1000-pages.png" alt="1000-page PDF"><br><sub><b>1000-page digital PDF.</b></sub></td>
<td width="50%"><img src="../screenshots/09-scale-scanned-20-pages.png" alt="Scanned PDF timing"><br><sub><b>20-page scanned PDF.</b></sub></td>
</tr>
</table>

Full numbers and caveats: [EVALUATION_REPORT.md](EVALUATION_REPORT.md).

## 7. Tuning knobs

`OCR_DPI`, `OCR_LANG` (needs the matching Tesseract language pack), `MIN_TEXT_CHARS`, `MAX_LLM_CHUNKS`, `LLM_CONCURRENCY`, `WORKER_CONCURRENCY`, `MAX_EMBED_CHUNKS`, `EMBED_MODEL`.