# Backend API and Frontend

Base URL: `http://localhost:4000/api`. All bodies are JSON except uploads (`multipart/form-data`).
Supported file types: `.pdf .jpg .jpeg .png .tif .tiff .xlsx .xls .csv`. Limits: 500 MB per file, up to 200 files per request.

## 1. REST API

| Method | Path | Description |
|---|---|---|
| POST | `/documents` | Upload files (field `files`). Returns `[{id, originalName, status, error}]` immediately; processing runs in the background |
| GET | `/documents` | List. Query: `status`, `q` (keyword), `page`, `limit` (max 200, default 50). Returns `{items, total, page, limit}` |
| GET | `/documents/:id` | Detail: `result`, `validationErrors`, `history`, `metadata`, `textPreview` (first 5000 characters), `textLength` |
| GET | `/documents/:id/status` | `{id, status, error, processingMs, history}` |
| PATCH | `/documents/:id/corrections` | Body `{invoices: [...], approve?: boolean}`. Re-validates; `approve` sets `completed`. Returns the updated document |
| POST | `/documents/:id/reprocess` | Requeue one document (400 if it is already queued or processing) |
| POST | `/documents/reprocess-failed` | Requeue all failed documents. Returns `{requeued}` |
| GET | `/search?q=&mode=keyword\|semantic&status=` | `keyword`: PostgreSQL full-text plus file name and result match. `semantic`: Qdrant, returns `score` and `snippet` |
| GET | `/reconcile?only=mismatch` | Groups of the same invoice across documents with conflicting values |
| GET | `/stats` | Counts per status, `successRate`, `failureRate`, `avgProcessingMs` |

Status values: `queued`, `processing`, `completed`, `needs_review`, `failed`.

Errors: `400` (invalid UUID, missing `q`, missing `invoices`, already processing), `404` (unknown document),
`429` (rate limit: 600 requests per minute per client and route on upload, reprocess and search).

### Examples

```bash
# upload several files
curl -F "files=@invoice.pdf" -F "files=@receipt.jpg" http://localhost:4000/api/documents

# status and result
curl http://localhost:4000/api/documents/<id>/status
curl http://localhost:4000/api/documents/<id>

# search
curl "http://localhost:4000/api/search?q=restaurant&mode=semantic"

# cross-document conflicts
curl "http://localhost:4000/api/reconcile?only=mismatch"

# manual correction and approval
curl -X PATCH -H "Content-Type: application/json" \
  -d '{"invoices":[{"invoice_number":"INV-1","invoice_date":"2024-03-05","supplier_name":"Acme","customer_name":"Globex","subtotal":100,"tax":10,"total":110,"currency":"USD","line_items":[]}],"approve":false}' \
  http://localhost:4000/api/documents/<id>/corrections
```

Corrected invoices are normalized, re-validated and stored with `confidence = 1` and no uncertain fields (a person reviewed them).

### Background processing

Upload returns at once. A BullMQ worker performs text extraction/OCR, LLM extraction, validation and vector indexing, and writes every
step to `history`. Clients poll `/documents/:id/status` (the UI polls every 3 seconds).

### Internal OCR service (not part of the public API)

`GET /health`, `POST /extract {path}` and `POST /embed {texts}` on port 8000 (bound to localhost). Interactive docs at `/docs`.

## 2. Frontend

Next.js 14 (App Router) with React 18, TypeScript. Files: `app/page.tsx` (main page), `components/DocumentDetail.tsx`, `lib/api.ts`.

| Feature | Description |
|---|---|
| Multi-file upload | Select many files, **Upload** |
| Progress monitoring | Progress bar (`finished / total`), counts of completed, needs review and failed, per-document status and time; refreshes every 3 s |
| Filter and search | Status filter; keyword and semantic search with snippet and score |
| Inspection | Extracted fields, line items, confidence, metadata (type, pages, OCR pages), warnings, extracted text preview |
| Validation review | Issues listed by severity with the code; affected fields are highlighted |
| Correction | Edit any field or line item, **Save corrections and re-validate**, or **Approve as is** |
| Reprocessing | **Reprocess** (one document) and **Reprocess all failed** |
| Processing history | Timeline of every event of a document |

## 3. Evidence that the system works

Screenshots in [`../screenshots/`](../screenshots/):

| What | Files |
|---|---|
| Services running | `01-docker-services.png` |
| API: stats, upload, status and result, validation errors, correction | `10-api-stats.png` to `14-api-correction.png` |
| API: keyword and semantic search | `15-api-search-keyword.png`, `16-api-search-semantic.png` |
| API: failed (corrupted) file, reprocess, error codes | `17-api-failed-corrupted-file.png` to `19-api-error-codes.png` |
| API: cross-verification | `34-api-reconcile-mismatch.png` |
| Security headers | `20-security-headers.png` |
| UI: digital PDF, scanned PDF (OCR), Excel mismatch and duplicate | `21-ui-digital-pdf.png`, `22-ui-scanned-pdf-ocr.png`, `23-ui-excel-mismatch-duplicate.png` |
| UI: correction and history, failed file, OCR service down with retries, truncation warning | `24-ui-manual-correction-history.png` to `27-ui-truncation-warning.png` |
| UI: upload progress, receipt validation, keyword and semantic search, reprocess success | `28-ui-upload-progress.png` to `32-ui-reprocess-success.png` |
| OCR service docs (FastAPI) | `33-fast-api.png` |