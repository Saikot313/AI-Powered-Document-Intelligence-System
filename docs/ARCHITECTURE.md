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

Docker Compose runs six containers (`postgres`, `redis`, `qdrant`, `ocr-service`, `backend`, `frontend`) with the volumes `pgdata`, `qdrant` and `uploads` (shared by the backend and the OCR service). PostgreSQL, Redis and Qdrant are not published to the host.

<p align="center"><img src="../screenshots/01-Docker-service.png" alt="All containers running" width="85%"></p>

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

An unsupported extension is rejected at upload (status `failed`, never queued). A document is `completed` only when no issue has severity `error`; warnings alone do not block it.

## 4. Components

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js 14, React 18, TypeScript | Upload, progress, inspection, correction, search |
| API and worker | NestJS 10, TypeORM, BullMQ | REST API, background jobs, LLM orchestration, validation, reconciliation |
| OCR and parsing service | FastAPI, PyMuPDF, Tesseract, pandas, openpyxl, xlrd, sentence-transformers | Text layer, OCR, spreadsheet parsing, embeddings (all-MiniLM-L6-v2) |
| LLM | Gemini API | Text to structured invoice JSON |
| Queue | Redis 7 | Job queue |
| Database | PostgreSQL 16 | Metadata, text, results, errors, history |
| Vector database | Qdrant | Semantic search |

The OCR service is internal; its interactive documentation (port 8000, bound to localhost) is shown below.

<p align="center"><img src="../screenshots/33-fast-api.png" alt="FastAPI docs of the OCR and embedding service" width="70%"></p>

## 5. Design decisions

| Decision | Reason |
|---|---|
| Python only for OCR, parsing and embeddings | Best tooling for PDF, OCR and spreadsheets; NestJS stays focused on API, queue and rules |
| One `documents` table with `jsonb` columns | Results, errors and history are nested, evolve with the schema and are always read with the document; SQL and full-text search still work |
| LLM only for extraction; validation in code | Rules are auditable and testable and cannot hallucinate |
| "Never invent" enforced twice | The prompt demands `null`; code normalizes unreadable values to `null` and flags values that are not in the source text |
| BullMQ with retries and backoff | OCR and LLM calls are slow and can fail transiently; the API never blocks on them |
| Local embeddings plus Qdrant | Dedicated vector search without an extra API key; text is not sent anywhere for indexing |
| LLM behind one class | Only `extraction.service.ts` knows the provider; switching LLMs touches one file |
| Page-level failure isolation | One unreadable page must not fail a 1000-page file |
| Review flag is conservative | Anything uncertain goes to a person instead of being accepted silently |

## 6. Database schema

PostgreSQL table `documents` (TypeORM entity `backend/src/document.entity.ts`).

```mermaid
erDiagram
    DOCUMENTS {
        uuid id PK
        varchar originalName
        varchar storedPath
        varchar mimeType
        bigint size
        varchar status "indexed"
        text extractedText "not selected by default"
        jsonb metadata
        jsonb result
        jsonb validationErrors
        jsonb history
        text error
        int processingMs
        timestamp createdAt
        timestamp updatedAt
    }
```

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

Indexes: B-tree on `status`; GIN full-text index `idx_documents_fts` on `to_tsvector('simple', extractedText)` for keyword search.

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

History events: `uploaded`, `processing_started`, `text_extracted`, `extracted_and_validated`, `attempt_failed_will_retry`, `failed`, `manual_correction`, `reprocess_requested`, `semantic_indexing_failed`.

**Qdrant.** Collection `documents`, 384-dimensional vectors, cosine distance. One point per 1000-character chunk (150 overlap), payload `{documentId, chunk, text}`. A search returns the best chunk per document.

**Redis / BullMQ.** Queue `documents`, job payload `{id}`, 3 attempts with exponential backoff (5 s base). Corrupted files raise `UnrecoverableError` and are not retried.

## 7. Performance, scalability and reliability

Measured (see the [evaluation report](EVALUATION_REPORT.md)): a 1000-page digital PDF with 100 invoices in 120 s; 47 receipts with a median of 6.4 s per document; scanned pages OCR at 0.73 s per page.

- **Scalability.** The API is stateless. Throughput grows by adding backend containers (each runs a worker) on the same Redis and PostgreSQL; `WORKER_CONCURRENCY` and `LLM_CONCURRENCY` control parallelism inside one container. Several nodes would need the upload volume replaced by shared object storage (for example S3).
- **Speed.** OCR and LLM calls never run inside a request; large text columns are not selected unless needed; text goes to the LLM in bounded sections of 12,000 characters.
- **Reliability.** Per-page failure isolation in PDFs and TIFFs; queue retries with backoff, and the status returns to `queued` between attempts and becomes `failed` only after the last one; LLM rate limits (429/503) are waited out and an empty or malformed answer is retried once; failed documents can be requeued one by one or all at once; every step is recorded in `history`; a semantic-indexing failure never fails the document; truncation of very long documents is flagged.
- **Known bottlenecks.** Tesseract is CPU bound and runs page by page; the free Gemini tier is rate limited and adds latency under load.

## 8. Security

| Implemented | Not implemented (needed for production) |
|---|---|
| Extension allow-list and 500 MB upload limit; random UUID file names (no user-controlled paths) | Authentication and authorization (no users or roles). Planned: JWT or OIDC login with per-user document ownership |
| The OCR service reads only files inside the upload directory (path-traversal check) | Content-based file type checks (magic bytes) and malware scanning |
| Document ids validated as UUIDs; parameterized SQL | HTTPS (terminate TLS at a reverse proxy) and an audit log |
| Secrets in `.env` (git-ignored); the LLM key is used server-side only | Database migrations (`synchronize` is on for the assessment) |
| PostgreSQL, Redis and Qdrant not published to the host; OCR service bound to `127.0.0.1` | |
| Security headers (helmet), CORS restricted to the frontend origin | |
| Rate limiting on upload, reprocess and search (HTTP 429, default 600 per minute per client and route) | |

<p align="center"><img src="../screenshots/20-security-headers.png" alt="Security headers returned by the API" width="85%"></p>

Documents are sent to the Gemini API as text. With a free key Google may use submitted data to improve its products, so confidential documents should not be processed with a free key.

## 9. Deployment

`docker compose up --build` builds and starts everything (see the [README](../README.md#quick-start)). Configuration is entirely through environment variables (`.env`).