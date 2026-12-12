# Backend API and Frontend
## 1. REST API

Base URL `http://localhost:4000/api`. Bodies are JSON except uploads (`multipart/form-data`).
Supported types: `.pdf .jpg .jpeg .png .tif .tiff .xlsx .xls .csv`. Limits: 500 MB per file, up to 200 files per request.

| Method | Path | Description |
|---|---|---|
| POST | `/documents` | Upload files (field `files`). Returns `[{id, originalName, status, error}]` at once; processing runs in the background |
| GET | `/documents` | List. Query: `status`, `q`, `page`, `limit` (max 200, default 50). Returns `{items, total, page, limit}` |
| GET | `/documents/:id` | Detail: `result`, `validationErrors`, `history`, `metadata`, `textPreview` (first 5000 characters), `textLength` |
| GET | `/documents/:id/status` | `{id, status, error, processingMs, history}` |
| PATCH | `/documents/:id/corrections` | Body `{invoices: [...], approve?: boolean}`. Re-validates; `approve` sets `completed` |
| POST | `/documents/:id/reprocess` | Requeue one document (400 if it is already queued or processing) |
| POST | `/documents/reprocess-failed` | Requeue all failed documents. Returns `{requeued}` |
| GET | `/search?q=&mode=keyword\|semantic&status=` | `keyword`: PostgreSQL full-text plus file name and result match. `semantic`: Qdrant, returns `score` and `snippet` |
| GET | `/reconcile?only=mismatch` | Groups of the same invoice across documents with conflicting values |
| GET | `/stats` | Counts per status, `successRate`, `failureRate`, `avgProcessingMs` |

Status values: `queued`, `processing`, `completed`, `needs_review`, `failed`.
Errors: `400` (invalid UUID, missing `q` or `invoices`, already processing), `404` (unknown document), `429` (rate limit on upload, reprocess and search; default 600 requests per minute per client and route).
Corrected invoices are normalized, re-validated and stored with `confidence = 1` and no uncertain fields, because a person reviewed them.

### Background processing

Upload returns at once. A BullMQ worker performs text extraction or OCR, LLM extraction, validation and vector indexing, and writes every step to `history`. Clients poll `/documents/:id/status`; the web interface polls every 3 seconds. Retries, failure handling and reprocessing are described in [PIPELINES.md](PIPELINES.md#5-failure-handling).

### Examples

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

### The API in action

<table>
<tr>
<td width="50%"><img src="../screenshots/11-api-upload.png" alt="Upload"><br><sub><b>Upload.</b> Returns immediately with status <code>queued</code>.</sub></td>
<td width="50%"><img src="../screenshots/12-api-status-and-result.png" alt="Status and result"><br><sub><b>Status and structured result.</b></sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/13-api-validation-errors.png" alt="Validation errors"><br><sub><b>Validation errors</b> with code, severity and message.</sub></td>
<td width="50%"><img src="../screenshots/14-api-correction.png" alt="Manual correction"><br><sub><b>Manual correction.</b> A wrong total is caught as <code>TOTAL_MISMATCH</code>.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/15-api-search-keyword.png" alt="Keyword search"><br><sub><b>Keyword search.</b></sub></td>
<td width="50%"><img src="../screenshots/16-api-search-semantic.png" alt="Semantic search"><br><sub><b>Semantic search</b> with score and snippet.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/10-api-stats.png" alt="Stats"><br><sub><b>/stats.</b></sub></td>
<td width="50%"><img src="../screenshots/17-api-failed-corrupted-file.png" alt="Corrupted file"><br><sub><b>Corrupted file</b> fails with a clear error.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/18-api-reprocess.png" alt="Reprocess"><br><sub><b>Reprocess</b> one document and all failed documents.</sub></td>
<td width="50%"><img src="../screenshots/19-api-error-codes.png" alt="Error codes"><br><sub><b>Error codes:</b> 404, 400, 400.</sub></td>
</tr>
</table>

Cross-document verification (`/reconcile`) is shown in the live test: [`07-reconcile-live-test.png`](../screenshots/07-reconcile-live-test.png).

## 2. Frontend

Next.js 14 (App Router), React 18, TypeScript. Files: `app/page.tsx` (main page), `components/DocumentDetail.tsx`, `lib/api.ts`.

| Requirement | Feature |
|---|---|
| Upload multiple documents | Select many files, one click |
| Monitor processing progress | Progress bar with `finished / total`, counts of completed, needs review and failed, per-document status and time; refresh every 3 s |
| Inspect extracted information | Fields, line items, model confidence, file metadata (type, pages, OCR pages), OCR warnings, extracted text preview |
| Review validation errors | Issues listed by severity with their code; affected fields highlighted |
| Correct values | Edit any field or line item, **Save corrections and re-validate**, or **Approve as is** |
| Search previously processed documents | Status filter; keyword and semantic search with snippet and score |
| Recover failures | **Reprocess** one document, **Reprocess all failed** |
| Processing history | Timeline of every step of a document |

### Screens

<table>
<tr>
<td width="50%"><img src="../screenshots/28-ui-upload-progress.png" alt="Upload progress"><br><sub><b>Upload and progress.</b> Queue, live counts and per-document status.</sub></td>
<td width="50%"><img src="../screenshots/21-ui-digital-pdf.png.png" alt="Digital PDF"><br><sub><b>Digital PDF.</b> Text layer, 0 OCR pages, 0 issues, line items and history.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/22-ui-scanned-pdf-ocr.png.png" alt="Scanned PDF"><br><sub><b>Scanned PDF.</b> 1 OCR page; validation catches a line item and a subtotal mismatch caused by OCR noise.</sub></td>
<td width="50%"><img src="../screenshots/23-ui-excel-mismatch-duplicate.png.png" alt="Excel mismatch"><br><sub><b>Excel with 2 sheets.</b> <code>TOTAL_MISMATCH</code> (100 + 10 vs 120) and <code>DUPLICATE_INVOICE</code>.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/29--ui-receipt-validation.png" alt="Receipt validation"><br><sub><b>Receipt photo.</b> Validation issues, <code>needs_review</code> and highlighted fields.</sub></td>
<td width="50%"><img src="../screenshots/24-ui-manual-correction-history.png.png" alt="Manual correction"><br><sub><b>Manual correction.</b> Each save is re-validated and recorded as <code>manual_correction</code>.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/30-ui-search-keyword.png" alt="Keyword search"><br><sub><b>Keyword search</b> (PostgreSQL full-text).</sub></td>
<td width="50%"><img src="../screenshots/31-ui-search-semantic.png" alt="Semantic search"><br><sub><b>Semantic search</b> (Qdrant) with snippet and score.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/25-ui-failed-corrupted-pdf.png.png" alt="Corrupted PDF"><br><sub><b>Corrupted PDF.</b> Clear error, not retried.</sub></td>
<td width="50%"><img src="../screenshots/26-ui-ocr-down-retries-failed.png.png" alt="OCR service down"><br><sub><b>OCR service down.</b> 3 attempts with backoff, then <code>failed</code>.</sub></td>
</tr>
<tr>
<td width="50%"><img src="../screenshots/32-ui-reprocess-success.png" alt="Reprocess success"><br><sub><b>Recovery.</b> After <b>Reprocess all failed</b> the document completes.</sub></td>
<td width="50%"><img src="../screenshots/27-ui-truncation-warning.png.png" alt="Truncation warning"><br><sub><b>Very long document.</b> <code>TRUNCATED_EXTRACTION</code> instead of silent loss.</sub></td>
</tr>
</table>

The web interface was verified manually (no automated UI tests); see [TESTING.md](TESTING.md#6-limits-of-the-test-suite).