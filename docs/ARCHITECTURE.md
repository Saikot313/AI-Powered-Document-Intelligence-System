# Architecture and Database Schema

## 1. System overview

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

## 2. Processing flow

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

## 3. Document lifecycle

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

An unsupported extension is rejected at upload (status `failed`, never queued). A document is `completed` only when no
issue has severity `error`; warnings alone do not block it.

## 4. Components

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js 14, React 18 | Upload, progress, inspection, correction, search |
| API and worker | NestJS 10, TypeORM, BullMQ | REST API, background jobs, LLM orchestration, validation, reconciliation |
| OCR and parsing service | FastAPI, PyMuPDF, Tesseract (pytesseract), pandas, openpyxl, xlrd | Text layer, OCR, spreadsheet parsing, embeddings (sentence-transformers all-MiniLM-L6-v2) |
| LLM | Gemini API | Text to structured invoice JSON |
| Queue | Redis 7 | Job queue |
| Database | PostgreSQL 16 | Metadata, text, results, errors, history |
| Vector database | Qdrant | Semantic search |

Docker Compose runs six containers: `postgres`, `redis`, `qdrant`, `ocr-service`, `backend`, `frontend`; volumes `pgdata`, `qdrant`
and `uploads` (shared by backend and OCR service). PostgreSQL, Redis and Qdrant are not published to the host.

## 5. Design decisions

| Decision | Reason |
|---|---|
| Python only for OCR/parsing and embeddings | Best tooling for PDF, OCR and spreadsheets; NestJS stays focused on API, queue and rules |
| One `documents` table with `jsonb` columns | Results, errors and history are nested, evolve with the schema and are always read together with the document; SQL and full-text search remain available |
| Deterministic validation, LLM only for extraction | Rules are auditable, testable and cannot hallucinate |
| "Never invent" enforced twice | Prompt demands `null`; code normalizes unreadable values to `null` and flags values that are not in the source text |
| BullMQ with retries and backoff | OCR and LLM calls are slow and can fail transiently; the API never blocks on them |
| Qdrant plus local embeddings | Dedicated vector search; embeddings are computed locally, so no extra API key and no text leaves the machine for indexing |
| Gemini behind one service class | Only `extraction.service.ts` knows the provider; switching LLMs touches one file |
| Page-level failure isolation | One unreadable page of a large PDF must not fail the whole file |

## 6. Database schema

PostgreSQL table `documents` (TypeORM entity `backend/src/document.entity.ts`).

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

Example `result`:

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

Example `history` events: `uploaded`, `processing_started`, `text_extracted`, `extracted_and_validated`,
`attempt_failed_will_retry`, `failed`, `manual_correction`, `reprocess_requested`, `semantic_indexing_failed`.

**Qdrant**: collection `documents`, 384-dimensional vectors, cosine distance. One point per 1000-character chunk (150 overlap);
payload `{documentId, chunk, text}`. A search returns the best chunk per document.

**Redis / BullMQ**: queue `documents`, job payload `{id}`, 3 attempts with exponential backoff (5 s base). Corrupted files raise
`UnrecoverableError` and are not retried.

## 7. Validation rules

| Code | Severity | Rule |
|---|---|---|
| `MISSING_FIELD` | error: invoice number, date, supplier, total, currency. warning: subtotal, tax, customer | Required value missing |
| `NEGATIVE_VALUE`, `INVALID_DATE`, `INVALID_CURRENCY` | error | Numeric, date (YYYY-MM-DD) and ISO currency checks |
| `FUTURE_DATE`, `NO_LINE_ITEMS` | warning | |
| `LINE_ITEM_MISMATCH` | error | quantity x unit price differs from amount |
| `SUBTOTAL_MISMATCH` | error | Sum of line items differs from subtotal |
| `TOTAL_MISMATCH` | error | subtotal + tax differs from total |
| `TAX_TOO_HIGH` | error | tax greater than subtotal |
| `LOW_CONFIDENCE`, `UNCERTAIN_FIELDS` | error | Model confidence below 0.7, or the model listed uncertain fields |
| `NOT_IN_SOURCE` | error for amounts, warning for invoice number and supplier | Value not found in the extracted text |
| `DUPLICATE_IN_DOCUMENT`, `DUPLICATE_INVOICE` | error | Same invoice number and supplier in the document or in another document |
| `NO_INVOICE_FOUND` | error | Nothing extracted |
| `TRUNCATED_EXTRACTION` | error | More text sections than `MAX_LLM_CHUNKS`; the rest was not analysed |

Numeric comparisons tolerate rounding: the larger of 0.02 and 0.5% of the value.

**Cross-document verification** (`GET /api/reconcile`): invoices with the same number and supplier in two or more documents
(PDF vs PDF, PDF vs Excel) are compared on date, customer, currency, subtotal, tax and total. A missing value is not a conflict.

## 8. Reliability

- Per-page isolation in PDFs and TIFFs; corrupted, empty, password-protected and unsupported files fail with a clear message.
- Queue retries (3 attempts, exponential backoff). The status goes back to `queued` between attempts and becomes `failed` only after the last one.
- LLM rate-limit errors (429/503) are retried with waiting; an empty, non-JSON or wrongly shaped answer is retried once.
- Failed documents can be requeued one by one or all at once; every step is recorded in `history`.
- A semantic-indexing failure never fails the document.
- Truncation of very long documents is flagged instead of silently ignored.

## 9. Performance and scalability

Measured (see the evaluation report): 1000-page digital PDF with 100 invoices in 120 s; 47 receipts with a median of 6.4 s per
document; scanned pages OCR at 0.73 s per page.

- The API is stateless. Throughput scales by adding backend containers (each runs a worker) on the same Redis and PostgreSQL;
  `WORKER_CONCURRENCY` and `LLM_CONCURRENCY` control parallelism inside one container. Multiple nodes would need the upload
  volume replaced by shared object storage (for example S3).
- OCR and LLM calls never run in a request; large text columns are not selected unless needed; text is sent to the LLM in bounded sections.
- Known bottlenecks: Tesseract is CPU bound and runs page by page; free-tier Gemini limits raise latency under load.

## 10. Security

Implemented:
- Extension allow-list and 500 MB upload limit; stored files get random UUID names (no user-controlled paths).
- The OCR service only reads files inside the upload directory (path traversal check).
- Document ids are validated as UUIDs; SQL is parameterized.
- Secrets live in `.env` (git-ignored); the LLM key is used server-side only.
- PostgreSQL, Redis and Qdrant are not published to the host; the OCR service is bound to `127.0.0.1`.
- Security headers (helmet), CORS restricted to the frontend origin, rate limiting on upload, reprocess and search.

Not implemented (needed for production):
- Authentication and authorization. Planned design: JWT or OIDC login with per-user document ownership.
- Content-based file type checks (magic bytes) and malware scanning; type is checked by extension and parsers reject corrupted files.
- HTTPS (terminate TLS at a reverse proxy), audit log, database migrations (`synchronize` is enabled for the assessment).
- Documents are sent to the Gemini API; with a free key Google may use them to improve its products.