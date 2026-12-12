# Document Processing Pipelines

Every file goes through the same stages; only the text extraction stage depends on the file type.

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
| Digital PDF | PyMuPDF reads the text layer of each page. A page whose text is shorter than 30 characters is treated as scanned |
| Scanned PDF | Such pages are rendered at 200 DPI and sent to Tesseract. One document can mix text pages and OCR pages |
| JPG, PNG, TIFF | Preprocessing then Tesseract (`eng`, page segmentation mode 6). Multi-page TIFF is read frame by frame |
| XLSX, XLS | pandas reads **every sheet** (openpyxl for `.xlsx`, xlrd for `.xls`). Empty rows, columns and sheets are dropped; each sheet becomes one "page" with cells joined by ` | ` |
| CSV | Python `csv` module with delimiter detection (`, ; tab |`), UTF-8 with BOM then Latin-1. Rows with different column counts are all kept |

**Image preprocessing** (poor quality images): EXIF rotation, grayscale, upscale so the short side is 1800 px (upscale factor capped at 3x),
median filter, Otsu binarization. OCR confidence is the mean word confidence; pages below 60 produce a warning that is shown in the UI.

**Large files**: each page is processed in its own `try` block, so an unreadable page becomes a warning instead of failing a
1000-page file. The text of all pages is stored with page markers (`[page N]`).

## 2. Extraction (Task 2, `backend/src/extraction.service.ts`)

- Text is split into sections of at most 12,000 characters (whole pages are kept together); at most `MAX_LLM_CHUNKS` (60) sections are analysed.
- Gemini is called with temperature 0 and a JSON response type. The prompt (see [AI_DISCLOSURE.md](AI_DISCLOSURE.md)) requires `null` for
  anything missing or uncertain, ISO dates, plain numbers and a list of uncertain fields.
- `normalize.ts` converts formats (`$1,234.50`, `1.234,50`, `(12.00)`), turns the string `"null"` and unreadable values into `null` and upper-cases the currency.
- Rate-limit errors (429/503) are retried with waiting; empty, non-JSON or wrongly shaped answers are retried once.

## 3. Validation and verification (Task 3)

Rules, grounding check, duplicate detection and cross-document reconciliation are described in
[ARCHITECTURE.md](ARCHITECTURE.md#7-validation-rules). A document with any error-level issue becomes `needs_review`.

## 4. Failure handling

| Scenario | Behaviour | Test |
|---|---|---|
| Corrupted PDF | Rejected with "Corrupted or unreadable PDF", not retried | OCR test, e2e test, UI screenshot |
| Corrupted XLSX, corrupted image | Rejected with a clear message, not retried | OCR tests |
| Empty file | Rejected | OCR test |
| Unsupported extension | Rejected at upload (`failed`, never queued) | OCR test, e2e test |
| Password-protected PDF | Rejected with a clear message | code path |
| One unreadable page | Warning; other pages are processed | code path |
| Low OCR confidence | Warning on the document | code path |
| OCR service unavailable | 3 attempts with backoff, then `failed`; recovered by **Reprocess all failed** | live test, UI screenshots 26 and 32 |
| LLM rate limit or invalid JSON | Waiting and retries; then `failed` with the error | unit tests (mocked LLM) |
| Document longer than the analysis limit | `TRUNCATED_EXTRACTION` error, status `needs_review` | unit tests, live test, UI screenshot 27 |
| Scanned image that cannot be read at all | `No readable text found`, `failed` | code path |

"code path" means the behaviour is implemented but has no dedicated automated test.

## 5. Measured behaviour per pipeline

| Pipeline | Evidence | Result |
|---|---|---|
| Digital PDF, multi-page | Pytest; 1000-page PDF with 100 invoices | 0 OCR pages; text extraction 0.2 s; 120 s in total; 100/100 invoices and totals correct |
| Scanned PDF | Pytest; 20-page scanned PDF | 20 OCR pages in 14.5 s (0.73 s per page); 20 invoices extracted |
| JPG receipts | 47 real receipts | 100% processed, median 6.4 s per document, 85.6% field accuracy |
| PNG, multi-page TIFF | Pytest | Text recognised on every frame |
| XLSX with several sheets, XLS | Pytest; synthetic set (10 XLSX, 6 XLS) | Both sheets read; 100% field accuracy on the synthetic files |
| CSV | Pytest (including uneven columns); synthetic set (10 files); e2e test | 100% field accuracy on the synthetic files |

Full numbers and caveats: [EVALUATION_REPORT.md](EVALUATION_REPORT.md).

## 6. Tuning knobs

`OCR_DPI`, `OCR_LANG` (needs the matching Tesseract language pack), `MIN_TEXT_CHARS`, `MAX_LLM_CHUNKS`, `LLM_CONCURRENCY`,
`WORKER_CONCURRENCY`, `MAX_EMBED_CHUNKS`, `EMBED_MODEL`.