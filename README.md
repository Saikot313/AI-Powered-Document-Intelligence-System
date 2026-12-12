<h1 align="center">AI-Powered Document Intelligence System</h1>

<p align="center">
  <b>Upload invoices, receipts, scans and spreadsheets. Get validated, searchable, structured data.</b><br>
  Text layer, OCR and spreadsheet parsing &rarr; LLM extraction &rarr; deterministic validation &rarr; human review &rarr; keyword and semantic search
</p>

<p align="center">
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-10-E0234E?logo=nestjs&logoColor=white">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-14-000000?logo=nextdotjs&logoColor=white">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-OCR_service-009688?logo=fastapi&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white">
  <img alt="Redis" src="https://img.shields.io/badge/Redis-BullMQ-DC382D?logo=redis&logoColor=white">
  <img alt="Qdrant" src="https://img.shields.io/badge/Qdrant-vector_search-DC244C">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white">
</p>

<p align="center">
  <img alt="OCR tests" src="https://img.shields.io/badge/OCR_tests-12_passed-brightgreen">
  <img alt="Unit tests" src="https://img.shields.io/badge/backend_unit-28_passed-brightgreen">
  <img alt="E2E tests" src="https://img.shields.io/badge/API_e2e-8_passed-brightgreen">
  <img alt="Receipts" src="https://img.shields.io/badge/47_receipts-85.6%25_field_accuracy-blue">
  <img alt="1000 pages" src="https://img.shields.io/badge/1000--page_PDF-120_s-blue">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#web-interface">Web interface</a> &middot;
  <a href="#rest-api">API</a> &middot;
  <a href="#testing">Tests</a> &middot;
  <a href="#evaluation-report">Evaluation</a> &middot;
  <a href="#ai-prompts-and-disclosure">AI disclosure</a>
</p>

<p align="center">
  <img src="screenshots/28-ui-upload-progress.png" alt="Web interface: upload and live processing progress" width="92%">
</p>

---

## Table of contents

1. [Highlights](#highlights)
2. [Results at a glance](#results-at-a-glance)
3. [Architecture](#architecture)
4. [Quick start](#quick-start)
5. [Configuration](#configuration)
6. [Web interface](#web-interface)
7. [REST API](#rest-api)
8. [Processing pipelines](#processing-pipelines)
9. [Validation and verification](#validation-and-verification)
10. [Database schema](#database-schema)
11. [Security](#security)
12. [Performance, scalability and reliability](#performance-scalability-and-reliability)
13. [Testing](#testing)
14. [Evaluation report](#evaluation-report)
15. [Known limitations](#known-limitations)
16. [AI prompts and disclosure](#ai-prompts-and-disclosure)
17. [Deliverables checklist](#deliverables-checklist)
18. [Repository layout](#repository-layout)

---

## Highlights

| | |
|---|---|
| **Every required format** | Digital and scanned PDF (up to ~1000 pages), JPG, PNG, multi-page TIFF, XLSX and XLS with several sheets, CSV |
| **Never invents values** | The LLM must return `null` when unsure; a grounding check flags any amount, invoice number or supplier that is not in the source text |
| **Deterministic validation** | Missing fields, numeric errors, line item arithmetic, subtotal + tax = total, duplicates, cross-document conflicts. Doubtful records go to `needs_review` |
| **Cross verification** | PDF vs PDF and PDF vs Excel conflicts through `GET /api/reconcile` |
| **Background processing** | BullMQ and Redis: retries with backoff, failed-job reprocessing, full processing history per document |
| **Two kinds of search** | PostgreSQL full-text (keyword) and Qdrant vector search (semantic) |
| **Human in the loop** | Every extracted value can be corrected in the UI and is re-validated |
| **Measured, not claimed** | 47 real receipts, a labeled synthetic PDF/XLSX/XLS/CSV set, a 1000-page PDF and a scanned-PDF timing test |
| **Hardened** | Security headers, restricted CORS, rate limiting, path-traversal guard, internal services not exposed |

---

## Results at a glance

| Test | Data | Result |
|---|---|---|
| OCR and parsing tests | 12 tests | **12 passed** |
| Backend unit tests | 6 suites, 28 tests | **28 passed** |
| API end-to-end tests (real stack, real LLM) | 8 tests | **8 passed** |
| Real receipts | 47 JPG | 100% processed, 0% failed, median **6.4 s**, **85.6%** of fields correct, 34.0% of invoices fully exact |
| Synthetic documents | 43 PDF/XLSX/XLS/CSV files, 49 invoices | 100% processed, **100%** on every field, median 1.5 s |
| 1000-page digital PDF | 100 invoices | **120 s** in total, **100/100** invoices and totals correct |
| 20-page scanned PDF | image-only pages | OCR **0.73 s per page**, 20 invoices extracted |
| Cross verification | PDF vs PDF, PDF vs Excel | **2/2** groups correct |

Success rate means "the pipeline finished", not "the extraction is correct". Extraction quality is the field accuracy.
Details, method and caveats: [Evaluation report](#evaluation-report).

---

## Architecture

### System overview

```mermaid
flowchart LR
    U["User browser"] --> FE["Next.js frontend :3000"]
    FE -->|"REST /api"| API["NestJS API :4000"]
    API -->|"enqueue job"| Q[("Redis / BullMQ queue")]
    Q --> W["NestJS worker<br/>concurrency N"]
    W -->|"POST /extract"| OCR["Python service FastAPI<br/>PyMuPDF, Tesseract, pandas, openpyxl"]
    W -->|"text sections"| LLM["Gemini API"]
    W --> VAL["Validation<br/>rules, grounding, duplicates"]
    W -->|"POST /embed"| OCR
    W --> QD[("Qdrant vectors")]
    API --> PG[("PostgreSQL documents table")]
    W --> PG
    API -->|"semantic search"| QD
    API --> FS[("Upload volume")]
    OCR --> FS
```

### Processing flow

```mermaid
sequenceDiagram
    participant U as Browser
    participant A as NestJS API
    participant R as Redis BullMQ
    participant W as Worker
    participant O as Python OCR service
    participant L as Gemini API
    participant P as PostgreSQL
    participant Q as Qdrant
    U->>A: POST /api/documents (files)
    A->>P: insert row, status queued
    A->>R: enqueue job
    A-->>U: ids, status queued
    R->>W: job
    W->>P: status processing
    W->>O: POST /extract (file path)
    O-->>W: pages, warnings, metadata
    W->>L: text sections
    L-->>W: invoices as JSON
    W->>W: validate (rules, grounding, duplicates)
    W->>O: POST /embed
    W->>Q: upsert vectors
    W->>P: save text, result, errors, history, final status
    U->>A: GET document by id (polling)
```

### Document lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued: upload
    queued --> processing: worker takes the job
    processing --> completed: no error level issue
    processing --> needs_review: at least one error level issue
    processing --> queued: transient error, retry
    processing --> failed: corrupted file or retries exhausted
    needs_review --> completed: manual correction or approval
    failed --> queued: reprocess
```

An unsupported extension is rejected at upload (status `failed`, never queued). A document is `completed` only when no issue has severity `error`; warnings alone do not block it.

### Components and design decisions

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js 14, React 18, TypeScript | Upload, progress, inspection, correction, search |
| API and worker | NestJS 10, TypeORM, BullMQ | REST API, background jobs, LLM orchestration, validation, reconciliation |
| OCR and parsing service | FastAPI, PyMuPDF, Tesseract, pandas, openpyxl, xlrd, sentence-transformers | Text layer, OCR, spreadsheet parsing, embeddings (all-MiniLM-L6-v2) |
| LLM | Gemini API | Text to structured invoice JSON |
| Queue | Redis 7 | Job queue |
| Database | PostgreSQL 16 | Metadata, text, results, errors, history |
| Vector database | Qdrant | Semantic search |

| Decision | Reason |
|---|---|
| Python only for OCR, parsing and embeddings | Best tooling for PDF, OCR and spreadsheets; NestJS stays focused on API, queue and rules |
| One `documents` table with `jsonb` columns | Results, errors and history are nested, evolve with the schema and are always read with the document; SQL and full-text search still work |
| LLM only for extraction, validation in code | Rules are auditable and testable and cannot hallucinate |
| "Never invent" enforced twice | The prompt demands `null`; code normalizes unreadable values to `null` and flags values missing from the source text |
| BullMQ with retries and backoff | OCR and LLM calls are slow and can fail transiently; the API never blocks on them |
| Local embeddings plus Qdrant | Dedicated vector search with no extra API key; text is not sent anywhere for indexing |
| LLM behind one class | Only `extraction.service.ts` knows the provider; switching LLMs touches one file |
| Page-level failure isolation | One unreadable page must not fail a 1000-page file |

The OCR service has its own interactive docs (FastAPI, port 8000):

<p align="center">
  <img src="screenshots/33-fast-api.png" alt="FastAPI docs of the OCR and embedding service" width="70%">
</p>

---

## Quick start

Requirements: Docker Desktop and a Gemini API key (a free key from Google AI Studio is enough).

```bash
git clone <REPOSITORY_URL>
cd document-intelligence
cp .env.example .env          # Windows PowerShell: copy .env.example .env
# edit .env and set GEMINI_API_KEY
docker compose up --build
```

The first build takes 5 to 15 minutes (PyTorch CPU build and the embedding model are downloaded).

| Service | URL |
|---|---|
| Web UI | http://localhost:3000 (open it with `localhost`, not `127.0.0.1`; CORS allows that origin) |
| REST API | http://localhost:4000/api |
| OCR service docs | http://localhost:8000/docs |

Stop with `docker compose down` (add `-v` to also delete the database and uploads).

<p align="center">
  <img src="screenshots/01-Docker-service.png" alt="All containers running" width="85%">
</p>

**Walkthrough video:** <WALKTHROUGH_VIDEO_LINK>

---

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | LLM API key (required) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model used for extraction |
| `MAX_LLM_CHUNKS` | `60` | Maximum 12,000-character text sections analysed per document; longer documents are flagged |
| `LLM_CONCURRENCY` | `1` | Parallel LLM calls per document |
| `WORKER_CONCURRENCY` | `1` (`.env.example`) | Documents processed in parallel |
| `RATE_LIMIT_PER_MIN` | `600` | Per client and route limit on upload, reprocess and search |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed browser origin(s), comma separated |
| `OCR_DPI`, `OCR_LANG`, `MIN_TEXT_CHARS` | `200`, `eng`, `30` | OCR render resolution, language, text-layer threshold |
| `MAX_EMBED_CHUNKS`, `EMBED_MODEL` | `2000`, all-MiniLM-L6-v2 | Semantic index size and model |

---

## Web interface

Next.js 14 (App Router). Upload many files, watch progress, inspect results, review validation errors, correct values, search, and reprocess.

| Feature | What it does |
|---|---|
| Multi-file upload | Select many files, one click |
| Progress monitoring | Progress bar with `finished / total`, counts of completed, needs review and failed, per-document status and time (refresh every 3 s) |
| Filter and search | Status filter; keyword and semantic search with snippet and score |
| Inspection | Extracted fields, line items, model confidence, file metadata, OCR warnings, extracted text preview |
| Validation review | Issues grouped by severity with their code; affected fields are highlighted |
| Correction | Edit any field or line item, **Save corrections and re-validate**, or **Approve as is** |
| Reprocessing | **Reprocess** one document or **Reprocess all failed** |
| Processing history | Timeline of every step of a document |

### Inspecting results

<table>
<tr>
<td width="50%"><img src="screenshots/21-ui-digital-pdf.png.png" alt="Digital PDF: structured result, 0 OCR pages"><br><sub><b>Digital PDF.</b> Text layer, no OCR pages, 0 issues, line items and processing history.</sub></td>
<td width="50%"><img src="screenshots/22-ui-scanned-pdf-ocr.png.png" alt="Scanned PDF processed with OCR"><br><sub><b>Scanned PDF.</b> 1 OCR page; validation catches a line item and a subtotal mismatch caused by OCR noise.</sub></td>
</tr>
<tr>
<td width="50%"><img src="screenshots/23-ui-excel-mismatch-duplicate.png.png" alt="Excel file with total mismatch and duplicate invoice"><br><sub><b>Excel with 2 sheets.</b> <code>TOTAL_MISMATCH</code> (100 + 10 vs 120) and <code>DUPLICATE_INVOICE</code> against the PDF with the same invoice number.</sub></td>
<td width="50%"><img src="screenshots/29--ui-receipt-validation.png" alt="Receipt with validation issues"><br><sub><b>Receipt photo.</b> Validation issues, <code>needs_review</code> status and highlighted fields.</sub></td>
</tr>
</table>

### Correcting, searching and recovering

<table>
<tr>
<td width="50%"><img src="screenshots/24-ui-manual-correction-history.png.png" alt="Manual correction and history"><br><sub><b>Manual correction.</b> Each save is re-validated and recorded as a <code>manual_correction</code> event.</sub></td>
<td width="50%"><img src="screenshots/32-ui-reprocess-success.png" alt="Reprocess success"><br><sub><b>Failed job recovered.</b> After <b>Reprocess all failed</b> the document completes; the history shows the retry.</sub></td>
</tr>
<tr>
<td width="50%"><img src="screenshots/30-ui-search-keyword.png" alt="Keyword search"><br><sub><b>Keyword search</b> (PostgreSQL full-text).</sub></td>
<td width="50%"><img src="screenshots/31-ui-search-semantic.png" alt="Semantic search"><br><sub><b>Semantic search</b> (Qdrant). Snippet and score are shown.</sub></td>
</tr>
</table>

<details>
<summary><b>Failure scenarios in the UI</b> (click to expand)</summary>
<br>
<table>
<tr>
<td width="33%"><img src="screenshots/25-ui-failed-corrupted-pdf.png.png" alt="Corrupted PDF failed"><br><sub><b>Corrupted PDF.</b> Clear error, not retried.</sub></td>
<td width="33%"><img src="screenshots/26-ui-ocr-down-retries-failed.png.png" alt="OCR service down, retries then failed"><br><sub><b>OCR service down.</b> 3 attempts with backoff, then <code>failed</code>.</sub></td>
<td width="33%"><img src="screenshots/27-ui-truncation-warning.png.png" alt="Truncation warning"><br><sub><b>Very long document.</b> <code>TRUNCATED_EXTRACTION</code> instead of silent loss.</sub></td>
</tr>
</table>
</details>

---

## REST API

Base URL `http://localhost:4000/api`. Bodies are JSON except uploads (`multipart/form-data`).
Supported types: `.pdf .jpg .jpeg .png .tif .tiff .xlsx .xls .csv`. Limits: 500 MB per file, up to 200 files per request.

| Method | Path | Description |
|---|---|---|
| POST | `/documents` | Upload files (field `files`). Returns `[{id, originalName, status, error}]` at once; processing runs in the background |
| GET | `/documents` | List. Query: `status`, `q`, `page`, `limit` (max 200, default 50). Returns `{items, total, page, limit}` |
| GET | `/documents/:id` | Detail: `result`, `validationErrors`, `history`, `metadata`, `textPreview` (first 5000 characters), `textLength` |
| GET | `/documents/:id/status` | `{id, status, error, processingMs, history}` |
| PATCH | `/documents/:id/corrections` | Body `{invoices: [...], approve?: boolean}`. Re-validates; `approve` sets `completed` |
| POST | `/documents/:id/reprocess` | Requeue one document (400 if already queued or processing) |
| POST | `/documents/reprocess-failed` | Requeue all failed documents. Returns `{requeued}` |
| GET | `/search?q=&mode=keyword\|semantic&status=` | `keyword`: PostgreSQL full-text plus file name and result match. `semantic`: Qdrant, returns `score` and `snippet` |
| GET | `/reconcile?only=mismatch` | Groups of the same invoice across documents with conflicting values |
| GET | `/stats` | Counts per status, `successRate`, `failureRate`, `avgProcessingMs` |

Status values: `queued`, `processing`, `completed`, `needs_review`, `failed`.
Errors: `400` (invalid UUID, missing `q` or `invoices`, already processing), `404` (unknown document), `429` (rate limit).
Corrected invoices are normalized, re-validated and stored with `confidence = 1` and no uncertain fields, because a person reviewed them.

```bash
# upload several files at once
curl -F "files=@invoice.pdf" -F "files=@receipt.jpg" http://localhost:4000/api/documents

# status and structured result
curl http://localhost:4000/api/documents/<id>/status
curl http://localhost:4000/api/documents/<id>

# search
curl "http://localhost:4000/api/search?q=restaurant&mode=semantic"

# cross-document conflicts (PDF vs PDF, PDF vs Excel)
curl "http://localhost:4000/api/reconcile?only=mismatch"

# manual correction
curl -X PATCH -H "Content-Type: application/json" \
  -d '{"invoices":[{"invoice_number":"INV-1","invoice_date":"2024-03-05","supplier_name":"Acme","customer_name":"Globex","subtotal":100,"tax":10,"total":110,"currency":"USD","line_items":[]}],"approve":false}' \
  http://localhost:4000/api/documents/<id>/corrections
```

### API in action

<table>
<tr>
<td width="50%"><img src="screenshots/11-api-upload.png" alt="API upload"><br><sub><b>Upload.</b> Returns immediately with status <code>queued</code>.</sub></td>
<td width="50%"><img src="screenshots/12-api-status-and-result.png" alt="API status and result"><br><sub><b>Status and structured result.</b></sub></td>
</tr>
<tr>
<td width="50%"><img src="screenshots/13-api-validation-errors.png" alt="API validation errors"><br><sub><b>Validation errors</b> with code, severity and message.</sub></td>
<td width="50%"><img src="screenshots/14-api-correction.png" alt="API manual correction"><br><sub><b>Manual correction.</b> A wrong total is caught: <code>TOTAL_MISMATCH</code>.</sub></td>
</tr>
<tr>
<td width="50%"><img src="screenshots/15-api-search-keyword.png" alt="API keyword search"><br><sub><b>Keyword search.</b></sub></td>
<td width="50%"><img src="screenshots/16-api-search-semantic.png" alt="API semantic search"><br><sub><b>Semantic search</b> with score and snippet.</sub></td>
</tr>
</table>

<details>
<summary><b>More API evidence</b>: stats, failures, reprocessing, error codes (click to expand)</summary>
<br>
<table>
<tr>
<td width="50%"><img src="screenshots/10-api-stats.png" alt="API stats"><br><sub><b>/stats</b></sub></td>
<td width="50%"><img src="screenshots/17-api-failed-corrupted-file.png" alt="Corrupted file fails with a clear error"><br><sub><b>Corrupted file</b> fails with a clear error.</sub></td>
</tr>
<tr>
<td width="50%"><img src="screenshots/18-api-reprocess.png" alt="Reprocess endpoints"><br><sub><b>Reprocess</b> one document and all failed documents.</sub></td>
<td width="50%"><img src="screenshots/19-api-error-codes.png" alt="HTTP error codes"><br><sub><b>Error codes:</b> 404, 400, 400.</sub></td>
</tr>
</table>
</details>

---

## Processing pipelines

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

### Text extraction (`ocr-service/app/processors.py`)

| Input | Method |
|---|---|
| Digital PDF | PyMuPDF reads the text layer of each page. A page with fewer than 30 characters is treated as scanned |
| Scanned PDF | Such pages are rendered at 200 DPI and sent to Tesseract. One document can mix text pages and OCR pages |
| JPG, PNG, TIFF | Preprocessing, then Tesseract (`eng`, page segmentation mode 6). Multi-page TIFF is read frame by frame |
| XLSX, XLS | pandas reads **every sheet** (openpyxl for `.xlsx`, xlrd for `.xls`). Empty rows, columns and sheets are dropped; each sheet becomes one "page" |
| CSV | `csv` module with delimiter detection, UTF-8 (with BOM) then Latin-1. Rows with different column counts are all kept |

**Poor image quality:** EXIF rotation, grayscale, upscale so the short side reaches 1800 px (factor capped at 3x), median filter, Otsu binarization. OCR confidence is the mean word confidence; pages below 60 produce a warning shown in the UI.
**Large files:** every page runs in its own `try` block, so an unreadable page becomes a warning instead of failing a 1000-page file.

### AI extraction (`backend/src/extraction.service.ts`)

- Text is split into sections of at most 12,000 characters (whole pages stay together); at most `MAX_LLM_CHUNKS` sections are analysed, and a longer document is flagged `TRUNCATED_EXTRACTION`.
- Gemini runs with temperature 0 and a JSON response type. The prompt demands `null` for anything missing or uncertain, ISO dates, plain numbers and a list of uncertain fields (full prompt in [AI prompts and disclosure](#ai-prompts-and-disclosure)).
- `normalize.ts` converts formats (`$1,234.50`, `1.234,50`, `(12.00)`), turns the string `"null"` and unreadable values into `null`, and upper-cases the currency.
- Rate-limit errors (429/503) are retried with waiting; an empty, non-JSON or wrongly shaped answer is retried once.

### Failure handling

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

---

## Validation and verification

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

**Cross-document verification** (`GET /api/reconcile`): invoices with the same number and supplier in two or more documents (PDF vs PDF, PDF vs Excel) are compared on date, customer, currency, subtotal, tax and total. A missing value is not a conflict.
Live test result: invoice A in two PDFs and one XLSX (totals 200, 250, 200) is reported as `mismatch`; invoice B in one PDF and one XLSX (both 300) as `match`.

<p align="center">
  <img src="screenshots/07-reconcile-live-test.png" alt="Live cross-verification test: PASS for the mismatch group and the match group" width="85%">
</p>

---

## Database schema

PostgreSQL table `documents` (TypeORM entity `backend/src/document.entity.ts`). Results, errors and history are `jsonb` because they are nested and always read with the document.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid, PK | |
| `originalName` | varchar | |
| `storedPath` | varchar | Random UUID file name on the upload volume |
| `mimeType` | varchar, null | |
| `size` | bigint | Bytes |
| `status` | varchar, indexed | `queued`, `processing`, `completed`, `needs_review`, `failed` |
| `extractedText` | text, null | Not selected by default (can be very large) |
| `metadata` | jsonb | File type, page count, OCR pages, sheet names, warnings |
| `result` | jsonb, null | `{ "invoices": [Invoice] }` |
| `validationErrors` | jsonb | List of `{invoiceIndex, field, code, severity, message}` |
| `history` | jsonb | List of `{at, event, detail}`: the processing history |
| `error` | text, null | Last failure message |
| `processingMs` | int, null | Total backend processing time |
| `createdAt`, `updatedAt` | timestamp | |

Indexes: B-tree on `status`; GIN full-text index `idx_documents_fts` on `to_tsvector('simple', extractedText)`.

```json
{
  "invoices": [{
    "invoice_number": "INV-2001", "invoice_date": "2024-03-05",
    "supplier_name": "Acme Ltd", "customer_name": "Globex Inc",
    "subtotal": 100, "tax": 10, "total": 110, "currency": "USD",
    "line_items": [
      {"description": "Widget", "quantity": 2, "unit_price": 25, "amount": 50},
      {"description": "Gadget", "quantity": 1, "unit_price": 50, "amount": 50}
    ],
    "confidence": 1, "uncertain_fields": []
  }]
}
```

History events: `uploaded`, `processing_started`, `text_extracted`, `extracted_and_validated`, `attempt_failed_will_retry`, `failed`, `manual_correction`, `reprocess_requested`, `semantic_indexing_failed`.
**Qdrant:** collection `documents`, 384-dimensional vectors, cosine distance, one point per 1000-character chunk (150 overlap), payload `{documentId, chunk, text}`; a search returns the best chunk per document.
**Redis / BullMQ:** queue `documents`, job payload `{id}`, 3 attempts with exponential backoff (5 s base); corrupted files raise `UnrecoverableError` and are not retried.

---

## Security

| Implemented | Not implemented (needed for production) |
|---|---|
| Extension allow-list and 500 MB upload limit; random UUID file names (no user-controlled paths) | Authentication and authorization (no users or roles). Planned design: JWT or OIDC login with per-user document ownership |
| The OCR service reads only files inside the upload directory (path-traversal check) | Content-based file type checks (magic bytes) and malware scanning |
| Document ids validated as UUIDs; parameterized SQL | HTTPS (terminate TLS at a reverse proxy), audit log |
| Secrets in `.env` (git-ignored); the LLM key is used server-side only | Database migrations (`synchronize` is on for the assessment) |
| PostgreSQL, Redis and Qdrant are not published to the host; the OCR service is bound to `127.0.0.1` | |
| Security headers (helmet), CORS restricted to the frontend origin | |
| Rate limiting on upload, reprocess and search (429) | |

<p align="center">
  <img src="screenshots/20-security-headers.png" alt="Security headers returned by the API" width="85%">
</p>

---

## Performance, scalability and reliability

**Measured:** 1000-page digital PDF with 100 invoices in 120 s; 47 receipts with a median of 6.4 s per document; scanned pages OCR at 0.73 s per page.

- **Scalability.** The API is stateless. Throughput grows by adding backend containers (each runs a worker) on the same Redis and PostgreSQL; `WORKER_CONCURRENCY` and `LLM_CONCURRENCY` control parallelism inside one container. Several nodes would need the upload volume replaced by shared object storage (for example S3).
- **Speed.** OCR and LLM calls never run inside a request; large text columns are not selected unless needed; text goes to the LLM in bounded sections.
- **Reliability.** Per-page failure isolation; queue retries with backoff; the status returns to `queued` between attempts and becomes `failed` only after the last one; LLM rate limits are waited out; failed documents can be requeued one by one or all at once; every step is recorded in `history`; a semantic-indexing failure never fails the document; truncation is flagged instead of ignored.
- **Known bottlenecks.** Tesseract is CPU bound and runs page by page; the free Gemini tier is rate limited and adds latency under load.

---

## Testing

| Layer | Tool | Tests | Result |
|---|---|---|---|
| OCR and parsing service | pytest | 12 | **12 passed** |
| Backend unit tests (6 suites) | Jest | 28 | **28 passed** |
| API end-to-end (real stack and real LLM) | Jest | 8 | **8 passed** |
| Live cross-verification | Python script | 2 groups | **2/2 pass** |
| Scale tests | Python script | 2 | completed (see [evaluation](#evaluation-report)) |

<table>
<tr>
<td width="33%"><img src="screenshots/02-ocr-pytest.png" alt="OCR pytest: 12 passed"><br><sub><b>OCR service:</b> 12 passed</sub></td>
<td width="33%"><img src="screenshots/03-backend-unit-tests.png" alt="Backend unit tests: 28 passed"><br><sub><b>Backend unit:</b> 28 passed</sub></td>
<td width="33%"><img src="screenshots/04-backend-e2e.png" alt="API end-to-end tests: 8 passed"><br><sub><b>API end-to-end:</b> 8 passed</sub></td>
</tr>
</table>

**What is covered**

| Suite | Tests | Covers |
|---|---|---|
| `ocr-service/tests/test_processors.py` | 12 | Digital multi-page PDF uses the text layer; scanned PDF falls back to OCR; PNG OCR; multi-page TIFF; CSV; CSV with uneven columns; XLSX with several sheets; corrupted PDF, XLSX and image; empty file; unsupported type |
| `validation.spec.ts` | 8 | Consistent invoice, missing fields, total mismatch, subtotal vs line items, line item arithmetic, negative value, invalid date and currency, low confidence and uncertain fields, rounding tolerance |
| `normalize.spec.ts` | 4 | Number formats, `null` instead of invented values, string `"null"`, garbage input |
| `grounding.spec.ts` | 4 | Values present in the text, invented amount (error), unknown supplier (warning), null and zero ignored |
| `reconcile.spec.ts` | 4 | PDF vs spreadsheet mismatch, match despite case and spacing, missing value is not a conflict, single-document invoices ignored |
| `extraction.spec.ts` | 6 | Truncation flag; no truncation for a small document; retry on invalid JSON, wrong shape and empty answer; failure after the second bad answer (LLM mocked) |
| `rate-limit.spec.ts` | 2 | 429 after the limit; clients and routes counted separately |
| `api.e2e.spec.ts` | 8 | Unsupported type rejected; corrupted PDF fails clearly; 404 and 400 for bad ids; 400 for a missing query; failed-job requeue; CSV invoice extracted correctly; keyword search finds it; manual correction re-validates |

**Run them**

```bash
docker compose exec ocr-service rm -rf /srv/tests
docker compose cp ocr-service/tests ocr-service:/srv/tests
docker compose exec ocr-service python -m pytest tests -v

cd backend && npm install && npm run test:unit
cd backend && npm run test:e2e        # stack must be running, valid GEMINI_API_KEY
```

**Defects found by testing and fixed**

| Defect | Found by | Fix |
|---|---|---|
| CSV rows with more columns than the first row were silently dropped, so totals were missing | Live API check | CSV read with the `csv` module; regression test added |
| A document was marked `failed` before the queue retried it, inflating the failure rate | Evaluation run | The status stays `queued` between attempts |
| 6x upscaling of a tiny image made binarization misread a character | OCR test `test_png_ocr` | Upscale factor capped at 3x (the receipt set is unaffected: its smallest short side is 757 px) |
| Very long documents were silently cut at the analysis limit | Review of the extraction flow | `TRUNCATED_EXTRACTION` flag; unit and live tests |
| Qdrant client API (`search`) and version mismatch | Type check and startup log | Switched to `query`; compatibility check disabled |

**Limits of the test suite.** The tests were written with AI assistance and executed by the author against the real stack; they are not an independent audit. Unit tests mock the LLM; only the e2e tests and the evaluation call the real API. OCR tests use generated images with clean text. The password-protected PDF, unreadable-page and low-confidence paths have no dedicated test. There is no load test and no automated UI test (the UI was verified manually, see the screenshots).

---

## Evaluation report

All numbers were measured on the running system (Docker Compose on one Windows machine, CPU only, Gemini free tier). Raw results: `evaluation/results/`.

| Test | Data | Success rate | Failure rate | Time per document | Extraction accuracy |
|---|---|---|---|---|---|
| **A. Real receipts** | 47 JPG | 100% (47/47) | 0% | avg 7.6 s, median 6.4 s, p95 16.1 s | 85.6% of fields, 34.0% of invoices exact |
| **B. Synthetic documents** | 43 PDF/XLSX/XLS/CSV (49 invoices) | 100% (43/43) | 0% | avg 3.3 s, median 1.5 s, p95 12.0 s | 100% of fields, 100% of invoices exact |
| **C. 1000-page PDF** | 1 digital PDF, 100 invoices | completed | 0% | 120 s (text extraction 0.2 s) | 100/100 invoices and totals correct |
| **D. Scanned PDF** | 20 image pages | completed | 0% | OCR 14.5 s (0.73 s per page), 60 s in total | 20 invoices extracted (not labeled) |
| **E. Cross verification** | 5 PDF/XLSX files | n/a | n/a | n/a | 2/2 groups correct |

### Method

- **Receipts:** 47 receipt images (thermal and scanned quality, English and Malay) downloaded by the author from Kaggle (dataset title: "invoice"). This is third-party data; to reproduce, place the images in `evaluation/dataset/` (names must match `labels.json`). `labels.json` was generated with Claude from the images and checked manually by the author. Receipts have no customer name, so that label is `null` everywhere; some have no invoice number or subtotal (`null`).
- **Synthetic:** `evaluation/gen_synthetic.py` (fixed seed): 14 single-invoice PDFs, 3 multi-invoice PDFs (3 invoices each), 10 XLSX with two sheets, 6 XLS, 10 CSV; varied suppliers, date formats, currencies and tax rates; about 20% without customer name. Labels come from the generator, so they are exact.
- **Scale:** a generated 1000-page PDF (an invoice on every 10th page, memo pages in between) and a 20-page PDF made of receipt images on A4 pages.
- **Procedure** (`evaluation/evaluate.py`): upload every file through the REST API, wait until each document is `completed`, `needs_review` or `failed`, read the structured result, compare with the label.
- **Metrics:** *success rate* = finished documents / all documents (success is not accuracy); *failure rate* = `failed` or timed out; *field accuracy* = share of invoices where a field equals the label, over 8 fields (text: case and whitespace insensitive; numbers: within 0.01; `null` equals `null`); *exact invoice match* = all 8 fields correct at once; *line item recall* = labeled line item amounts found; *hallucinated values* = label is `null` but the system returned a value; *processing time* = backend time from job start to final save.

### A. Real receipts: before and after the OCR change

| Metric | Baseline | Final |
|---|---|---|
| Processed without failure | 100% | 100% |
| Processing time (median / p95) | 3.9 s / 14.7 s | 6.4 s / 16.1 s |
| Total wall time (47 documents) | 280 s | 359 s |
| **Overall field accuracy** | 79.5% | **85.6%** (84.5% without `customer_name`) |
| Exact invoice match | 36.2% | 34.0% |
| invoice_number | 57.5% | 59.6% |
| invoice_date | 87.2% | 85.1% |
| supplier_name | 74.5% | 83.0% |
| customer_name (always `null` in labels) | 95.7% | 93.6% |
| subtotal | 72.3% | 89.4% |
| tax | 80.9% | 95.7% |
| total | 85.1% | 93.6% |
| currency | 83.0% | 85.1% |
| Line item amount recall | 81.8% | 89.1% |
| Values returned where the label is `null` | 6 | 7 |
| Documents sent to review | 100% | 97.9% |

<table>
<tr>
<td width="50%"><img src="screenshots/05-eval-receipts-final.png" alt="Evaluation report for 47 real receipts"><br><sub><b>47 real receipts</b> (final run)</sub></td>
<td width="50%"><img src="screenshots/06-eval-synthetic.png" alt="Evaluation report for the synthetic set"><br><sub><b>43 synthetic PDF, XLSX, XLS and CSV files</b></sub></td>
</tr>
</table>

Between the two runs the OCR preprocessing changed (upscale to 1800 px with a 3x cap, median filter, Otsu binarization) and a missing customer name became a warning. The gains in subtotal, tax, total, supplier and line items are consistent with better OCR input; processing time grew because of the heavier preprocessing. Exact match and hallucinations did not improve, so the change did not help every document. The extraction logic was not changed, but the LLM is not fully deterministic.

**Error analysis.** In a five-receipt diagnostic made before the OCR change, the expected invoice number or supplier did not appear in the OCR text at all for most wrong fields, so OCR is the main error source, not the LLM. Wrong values are mostly caught: totals that do not add up, low confidence or values missing from the source text send the document to review instead of passing silently.
**Why 97.9% need review.** Any error-level issue sends a document to review. On receipts this is mostly `UNCERTAIN_FIELDS` (the model marks a field as uncertain), a missing currency or invoice number, and service charges that do not fit the subtotal + tax = total rule. One receipt with a correct total (152.90) is still flagged because the model marked the total as uncertain. The review flag is deliberately conservative.

### B. Synthetic PDF, XLSX, XLS, CSV

43 files, 49 invoices: success 100%, failure 0%, exact invoice match 100%, all eight fields 100%, line item recall 100%, 0 hallucinated values, 0% sent to review; time avg 3.3 s, median 1.5 s, p95 12.0 s, 143 s in total. This shows that every format (multi-sheet Excel, legacy XLS and multi-invoice PDFs included) is read and extracted correctly on clean input. It does **not** predict accuracy on real-world invoices.

### C and D. Scale

<table>
<tr>
<td width="50%"><img src="screenshots/08-scale-digital-1000-pages.png" alt="1000-page PDF scale test result"><br><sub><b>1000-page digital PDF:</b> 120 s, 100/100 invoices and totals correct, 0 OCR pages.</sub></td>
<td width="50%"><img src="screenshots/09-scale-scanned-20-pages.png" alt="Scanned PDF timing result"><br><sub><b>20-page scanned PDF:</b> 20 OCR pages in 14.5 s (0.73 s per page).</sub></td>
</tr>
</table>

| Test | Result |
|---|---|
| 1000-page digital PDF (100 invoices) | 120 s end to end (backend 119.4 s); text extraction 0.2 s; 100/100 invoice numbers and 100/100 totals correct. The only flag was `DUPLICATE_INVOICE` (the test invoices have fixed numbers, so repeated runs create duplicates) |
| 20-page scanned PDF | 20 OCR pages in 14.5 s (0.73 s per page); backend 38.1 s; 20 invoices extracted; flagged for review by the validation rules |
| 1000 scanned pages | **Extrapolated, not measured:** about 12 minutes of OCR (linear scaling of the 20-page run) plus LLM time |

### Caveats

- **Labels:** the receipt labels were produced by an AI and checked manually by the author. Accuracy means agreement with these labels; label errors are possible.
- **Tuning:** the OCR change was adjusted using the first 20 receipts and not validated on held-out receipts, so accuracy on unseen receipts may be lower.
- **Variation:** the LLM is not fully deterministic; about 1 to 2 documents (one document is 2.1 points) can change between runs.
- **Strict matching:** a one-character OCR error makes a text field wrong; `RM` printed on a receipt is not converted to `MYR` unless the model does it.
- **Overall accuracy** includes `customer_name`, which is always `null` for receipts and therefore easy; the 7-field figure (84.5%) is the fairer headline.
- **Synthetic data** is clean and uniform; real invoices (PDF, Excel) were not available for a labeled measurement.
- **Time** includes waiting caused by free-tier LLM rate limits and was measured on one machine.

### Reproduce

```bash
pip install requests pymupdf openpyxl xlwt
python evaluation/evaluate.py --dataset evaluation/dataset --out evaluation/results/report.json          # receipts
python evaluation/gen_synthetic.py                                                                         # build the synthetic set
python evaluation/evaluate.py --dataset evaluation/synthetic --out evaluation/results/report_synthetic.json
python evaluation/test_reconcile_live.py                                                                   # PDF vs PDF, PDF vs Excel
python evaluation/scale_test.py digital                                                                    # 1000-page PDF
python evaluation/scale_test.py scanned                                                                    # 20-page scanned PDF
```

---

## Known limitations

- Receipt accuracy is limited mainly by OCR quality (Tesseract, no deskew or denoise). `invoice_number` is the weakest field (59.6%).
- A real scanned 1000-page PDF was not run; the figure is an extrapolation from 20 pages. Real company invoices (PDF/Excel) were not available, so PDF/Excel accuracy was measured on synthetic documents only.
- When the model marks a field as uncertain the document always goes to review, even if the value is correct, so `needs_review` is conservative (97.9% on the receipt set).
- Service charges and discounts can cause a `TOTAL_MISMATCH`; Excel formula cells without a cached value read as empty.
- An invoice split across two LLM text sections appears as two partial invoices (validation flags them; no merge).
- OCR is English only; semantic search has no relevance cut-off; reprocessing discards manual corrections.
- No authentication or authorization; file type is checked by extension, not content; HTTPS must be terminated by a reverse proxy.
- OCR preprocessing was tuned on the first 20 receipts without held-out validation. Evaluation labels were generated with AI and checked manually, so label errors are possible.
- The free Gemini tier is rate limited and may use submitted data to improve Google products; do not process confidential documents with a free key.

---

## AI prompts and disclosure

This project was developed with substantial AI assistance. This section states what the AI did and what the author did.

| Area | AI tool | What the AI did | What the author did |
|---|---|---|---|
| Architecture and source code (NestJS backend, Python OCR service, Next.js frontend, Docker setup) | Claude (Anthropic), chat | Proposed the design and generated the code in chat, following the assignment's technology requirements | Set the requirements, placed the code in the repository, ran everything, reported each compiler, test and runtime error back and applied the fixes |
| Automated tests, evaluation script, synthetic dataset generator, scale test, live reconciliation test | Claude | Wrote them | Ran all of them against the real stack (Docker, PostgreSQL, Redis, Qdrant, Gemini API) and reported the real output |
| Documentation (this README) | Claude | Drafted the text from the project's code, test output and measured results | Supplied the real outputs, numbers and screenshots and reviewed the text |
| Evaluation labels (`labels.json`) | Claude | Produced the labels from the receipt images (separate session) | Checked them manually, corrected them and converted the file to the project schema |
| Bug fixes and the OCR preprocessing change | Gemini (Google, chat) | Suggested fixes and produced the OCR preprocessing change | Reviewed it with `git diff`, ran the tests, and capped the upscale factor after a failing test |
| Invoice extraction at runtime | Gemini API (an LLM API, as the assignment allows); key from Google AI Studio (free tier) | Converts OCR text into structured JSON | Designed around it: prompt rules, normalization, grounding check, validation |
| Semantic search | `sentence-transformers/all-MiniLM-L6-v2`, run locally | Creates the embeddings stored in Qdrant | none |

**Verification.** The AI did not run the system in the author's environment; every figure in this README (test counts, accuracy, timings) comes from runs executed by the author. Claude only ran small helper scripts in its own sandbox (for example to check that generated files were well formed and to reproduce one failing OCR test); no reported result comes from there. The tests were also written with AI assistance: they found real defects (see [Testing](#testing)) but are not an independent audit. The author is responsible for the submission.

### Runtime prompt

System prompt sent to the Gemini API for every text section (`backend/src/extraction.service.ts`), temperature 0, response type `application/json`. The user message is `Document text:` followed by the section.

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

### Development prompts

The conversation was held in romanized Bengali and is summarized here in English (paraphrases, not verbatim quotes). The complete conversation can be provided on request.

| Stage | Prompt intent |
|---|---|
| 1. Scoping | The assignment PDF was provided with the request to build the whole project, following its technology requirements strictly, folder structure first and then the code |
| 2. Honesty checks | The author repeatedly asked whether the implementation fully matched the assignment and which parts were weak or unproven |
| 3. Debugging | Compiler errors, Docker build output, failing tests and API outputs were pasted with the request to fix them |
| 4. Evaluation | How to build a labeled dataset, convert labels to the project schema and compute accuracy, success rate and processing time |
| 5. Gap closing | Cross-document verification (PDF vs PDF, PDF vs Excel), grounding check, JSON retry, truncation warning, and a test for each |
| 6. Evidence | Synthetic PDF/XLSX/XLS/CSV dataset, 1000-page scale test, live reconciliation test, label verification page |
| 7. Hardening and documentation | Security headers, CORS, rate limiting, screenshots, and this README |

### How AI output was controlled

- **No invented values.** The prompt requires `null`; `normalize.ts` turns unreadable values into `null`; the grounding check (`NOT_IN_SOURCE`) flags any amount, invoice number or supplier missing from the source text.
- **Validation is deterministic code, not AI.** Totals, line items, dates, currency, duplicates and cross-document conflicts are checked by `rules.ts`, `validation.service.ts` and `reconcile.ts`; doubtful records go to `needs_review`.
- **Human correction.** Every value can be edited in the UI and is re-validated.
- **Honest reporting.** Receipt accuracy is 85.6% overall and 34.0% exact match. The synthetic 100% applies to clean generated documents only. The limitations above include that the labels were AI-generated and manually checked.

---

## Deliverables checklist

| # | Deliverable | Where |
|---|---|---|
| 1 | Git repository with the source code | this repository |
| 2 | README and setup instructions | [Quick start](#quick-start), [Configuration](#configuration) |
| 3 | Architecture diagram and database schema | [Architecture](#architecture), [Database schema](#database-schema) |
| 4 | Working backend API and frontend | [REST API](#rest-api), [Web interface](#web-interface) |
| 5 | PDF, image, Excel and CSV processing pipelines | [Processing pipelines](#processing-pipelines) |
| 6 | Automated tests and test results | [Testing](#testing) |
| 7 | Evaluation report with actual measured metrics | [Evaluation report](#evaluation-report) |
| 8 | Recorded walkthrough of the working application | <WALKTHROUGH_VIDEO_LINK> |
| 9 | AI prompts and disclosure of AI-assisted development | [AI prompts and disclosure](#ai-prompts-and-disclosure) |

The brief also asks for smooth performance, speed, scalability, reliability and strong security:
see [Performance, scalability and reliability](#performance-scalability-and-reliability) and [Security](#security).

---

## Repository layout

```
.
├── docker-compose.yml, .env.example
├── backend/              NestJS API, BullMQ worker, validation, search
│   ├── src/              controllers, services, rules, grounding, reconcile, extraction
│   └── test/             unit tests and API end-to-end tests
├── frontend/             Next.js UI (app/, components/, lib/)
├── ocr-service/          FastAPI: text layer, OCR, spreadsheet parsing, embeddings
│   ├── app/
│   └── tests/
├── evaluation/           evaluate.py, gen_synthetic.py, scale_test.py, test_reconcile_live.py,
│                         labels, results/
└── screenshots/          test, API and UI evidence used in this README
```
