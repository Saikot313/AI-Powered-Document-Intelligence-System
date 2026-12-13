<h1 align="center">📄 AI-Powered Document Intelligence System</h1>

<p align="center">
  <b>Upload invoices, receipts, scans and spreadsheets → get validated, searchable, structured data.</b><br>
  <sub>Text layer + OCR + spreadsheet parsing → LLM extraction → deterministic validation → human review → keyword & semantic search</sub>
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
  <a href="#-project-overview">Overview</a> ·
  <a href="#-key-features">Features</a> ·
  <a href="#-technology-stack">Stack</a> ·
  <a href="#-architecture-overview">Architecture</a> ·
  <a href="#-setup-instructions">Setup</a> ·
  <a href="#-how-to-run">Run</a> ·
  <a href="#-api-overview">API</a> ·
  <a href="#-evaluation-summary">Evaluation</a> ·
  <a href="#-documentation-links">Docs</a>
</p>

<p align="center">
  <img src="screenshots/28-ui-upload-progress.png" alt="Web interface: upload and live processing progress" width="92%">
</p>

---

## 📌 Project Overview

This system turns messy business documents into **clean, validated, searchable data**.

You upload PDFs (digital or scanned), images, Excel files or CSVs. The system reads the text (using OCR when needed), asks an LLM to extract invoice fields, and then checks the result with **deterministic code** instead of trusting the model blindly. Doubtful records are sent to a human for review.

**The core idea:** the LLM is allowed to *extract*, but never to *invent*. When it is unsure it must return `null`, and a grounding check flags any value that does not exist in the source text.

| | |
|---|---|
| **Input** | PDF (digital and scanned, up to ~1000 pages), JPG, PNG, multi-page TIFF, XLSX, XLS, CSV |
| **Output** | Structured invoices (number, date, supplier, customer, subtotal, tax, total, currency, line items) |
| **Result** | Validated records + searchable archive + full processing history |

---

## ✨ Key Features

- 📂 **All required formats**: digital PDF, scanned PDF, images, multi-sheet Excel, CSV
- 🧠 **Never invents values**: LLM returns `null` when unsure; grounding check flags values missing from the source
- ✅ **Deterministic validation**: missing fields, line-item math, `subtotal + tax = total`, duplicates
- 🔁 **Cross verification**: finds conflicts for the same invoice across PDF and Excel files (`GET /api/reconcile`)
- ⚙️ **Background processing**: BullMQ + Redis with retries, backoff and one-click reprocessing of failed jobs
- 🔎 **Two search modes**: PostgreSQL full-text (keyword) and Qdrant vectors (semantic)
- 🧑‍💻 **Human in the loop**: edit any extracted value in the UI, it is re-validated instantly
- 🔒 **Hardened**: security headers, restricted CORS, rate limiting, path-traversal guard, internal services not exposed
- 📊 **Measured, not claimed**: evaluated on 47 real receipts, a labeled synthetic set and a 1000-page PDF

---

## 🧰 Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Frontend | Next.js 14, React 18, TypeScript | Upload, progress, inspection, correction, search |
| Backend | NestJS 10, TypeORM, BullMQ | REST API, job queue, LLM orchestration, validation |
| OCR service | FastAPI, PyMuPDF, Tesseract, pandas, openpyxl, xlrd | Text layer, OCR, spreadsheet parsing |
| Embeddings | sentence-transformers (`all-MiniLM-L6-v2`) | Local embeddings, no external API |
| LLM | Gemini API (`gemini-2.5-flash`, configurable) | Text → structured invoice JSON |
| Database | PostgreSQL 16 | Metadata, text, results, errors, history |
| Vector DB | Qdrant | Semantic search |
| Queue | Redis 7 | Job queue |
| Infra | Docker Compose | One-command startup |

---

## 🏗️ Architecture Overview

```mermaid
flowchart LR
    U["Browser"] --> FE["Next.js :3000"]
    FE -->|REST /api| API["NestJS API :4000"]
    API -->|enqueue| Q[("Redis / BullMQ")]
    Q --> W["Worker"]
    W -->|/extract, /embed| OCR["FastAPI OCR service<br/>PyMuPDF · Tesseract · pandas"]
    W -->|text sections| LLM["Gemini API"]
    W --> VAL["Validation<br/>rules · grounding · duplicates"]
    W --> QD[("Qdrant")]
    API --> PG[("PostgreSQL")]
    W --> PG
```

**How a document flows:**

1. Upload → saved as `queued` → job pushed to Redis
2. Worker asks the OCR service for text (text layer first, OCR only for scanned pages)
3. Text is split into 12,000-character sections → Gemini returns invoice JSON
4. Code normalizes and validates the result → `completed` or `needs_review`
5. Text is embedded and indexed in Qdrant → document becomes searchable

**Document status:** `queued` → `processing` → `completed` / `needs_review` / `failed`

**Key design decisions**

| Decision | Reason |
|---|---|
| LLM only extracts, code validates | Rules are auditable, testable and cannot hallucinate |
| Python only for OCR/parsing/embeddings | Best tooling for PDF, OCR and spreadsheets |
| Queue with retries | OCR and LLM calls are slow and can fail; the API never blocks |
| Page-level failure isolation | One bad page must not fail a 1000-page file |

---

## 🛠️ Setup Instructions

Everything runs in Docker. Nothing else needs to be installed on your machine.

### 1. Prerequisites

| Requirement | Notes |
|---|---|
| Docker Desktop (or Docker Engine + Compose v2) | Must be running. Check: `docker --version` and `docker compose version` |
| Disk and memory | ~8 GB free disk, at least 4 GB RAM available to Docker |
| Gemini API key | Free key from [Google AI Studio](https://aistudio.google.com) → **Get API key** → **Create API key** |
| Free ports | `3000` (UI), `4000` (API), `8000` (OCR service) |
| *Optional (tests outside Docker)* | Node.js 20+, Python 3.11+ |

### 2. Clone the repository

```bash
git clone <REPOSITORY_URL>
cd document-intelligence
```

### 3. Configure environment variables

```bash
cp .env.example .env          # Windows PowerShell: copy .env.example .env
```

Open `.env` and set your key (no quotes, no spaces around `=`):

```dotenv
GEMINI_API_KEY=your-gemini-api-key-here
GEMINI_MODEL=gemini-2.5-flash
MAX_LLM_CHUNKS=60
LLM_CONCURRENCY=1
WORKER_CONCURRENCY=1
```

> `.env` is git-ignored. Never commit it. If the model name is rejected (HTTP 404), copy the exact model id from Google AI Studio into `GEMINI_MODEL`.

<details>
<summary><b>All configuration variables</b> (click to expand)</summary>
<br>

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | LLM API key (**required**) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model used for extraction |
| `MAX_LLM_CHUNKS` | `60` | Max 12,000-character sections analysed per document |
| `LLM_CONCURRENCY` | `1` | Parallel LLM calls per document |
| `WORKER_CONCURRENCY` | `1` | Documents processed in parallel |
| `RATE_LIMIT_PER_MIN` | `600` | Per client and route limit |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed browser origin(s), comma separated |
| `OCR_DPI`, `OCR_LANG`, `MIN_TEXT_CHARS` | `200`, `eng`, `30` | OCR resolution, language, text-layer threshold |
| `MAX_EMBED_CHUNKS`, `EMBED_MODEL` | `2000`, `all-MiniLM-L6-v2` | Semantic index size and model |

</details>

### 4. Build and start

```bash
docker compose up --build
```

The first build takes **5–15 minutes** (PyTorch CPU build and the embedding model are downloaded once). Later starts take seconds. Add `-d` to run in the background.

The system is ready when the backend log shows `API running on http://localhost:4000/api` and `docker compose ps` lists six running services:

<p align="center">
  <img src="screenshots/01-Docker-service.png" alt="All containers running" width="85%">
</p>

---

## ▶️ How to Run

### Open the application

| Service | URL |
|---|---|
| 🌐 Web UI | http://localhost:3000 (use `localhost`, not `127.0.0.1`, because of CORS) |
| 🔌 REST API | http://localhost:4000/api (try `/api/stats`) |
| 📘 OCR service docs | http://localhost:8000/docs |

### First use (2 minutes)

1. Open http://localhost:3000
2. Click **Choose Files**, select invoices, receipts, scans, spreadsheets or CSVs, then **Upload**
3. Watch the status move `queued` → `processing` → `completed` / `needs_review`
4. Click a row to inspect fields, validation issues and history. Edit a value and press **Save corrections and re-validate**, or **Approve as is**
5. Use the search box: **Keyword** (full-text) or **Semantic** (meaning-based)

<table>
<tr>
<td width="50%"><img src="screenshots/21-ui-digital-pdf.png.png" alt="Digital PDF result"><br><sub><b>Digital PDF</b>: structured result and history</sub></td>
<td width="50%"><img src="screenshots/31-ui-search-semantic.png" alt="Semantic search"><br><sub><b>Semantic search</b>: snippet and score</sub></td>
</tr>
</table>

### Run the tests

```bash
# OCR and parsing service (12 tests)
docker compose exec ocr-service rm -rf /srv/tests
docker compose cp ocr-service/tests ocr-service:/srv/tests
docker compose exec ocr-service python -m pytest tests -v

# Backend unit tests (28 tests, no Docker needed)
cd backend && npm install && npm run test:unit

# API end-to-end tests (8 tests; stack must be running, valid GEMINI_API_KEY)
cd backend && npm run test:e2e
```

### Run the evaluation scripts

```bash
pip install requests pymupdf openpyxl xlwt
python evaluation/gen_synthetic.py                    # build the labeled synthetic set
python evaluation/evaluate.py --dataset evaluation/synthetic --out evaluation/results/report_synthetic.json
python evaluation/test_reconcile_live.py              # PDF vs PDF, PDF vs Excel
python evaluation/scale_test.py digital               # 1000-page PDF
python evaluation/scale_test.py scanned               # 20-page scanned PDF
```

> The 47 receipt images are third-party data and are not in the repository. To reproduce, place them in `evaluation/dataset/` (names must match `labels.json`) and run `python evaluation/evaluate.py --dataset evaluation/dataset`.

### Stop, restart, reset

| Goal | Command |
|---|---|
| Stop, keep data | `docker compose down` |
| Stop and delete DB + uploads | `docker compose down -v` |
| Apply `.env` changes | `docker compose up -d --force-recreate backend` |
| Rebuild after code change | `docker compose up -d --build backend` (or `ocr-service`, `frontend`) |
| View logs | `docker compose logs backend --tail 50` |

<details>
<summary><b>🩺 Troubleshooting</b> (click to expand)</summary>
<br>

| Symptom | Cause and fix |
|---|---|
| `Gemini API error 400/403` | API key missing or wrong in `.env`. Fix it and recreate the backend |
| `Gemini API error 404` | Model not available. Set `GEMINI_MODEL` to an id from Google AI Studio |
| `Gemini API error 429` | Free-tier limit. The backend retries; click **Reprocess all failed** later or keep concurrency at `1` |
| UI shows `Failed to fetch` | Backend still starting (wait ~30 s), or UI opened as `127.0.0.1` instead of `localhost` |
| `port is already allocated` | Another program uses 3000, 4000 or 8000. Stop it or change the port in `docker-compose.yml` |
| `ECONNREFUSED` right after start | PostgreSQL/Redis still starting. Wait, or `docker compose restart backend` |
| `semantic_indexing_failed` in history | Embedding model was still loading. Reprocess the document (keyword search is unaffected) |
| `pytest` "file mismatch" error | Run the `rm -rf /srv/tests` command above, then copy the tests again |
| Build fails installing packages | Check internet connection and run `docker compose up --build` again |

</details>

🎬 **Walkthrough video:** <https://youtu.be/hQn9CQ50xgk>

---

## 🔌 API Overview

Base URL: `http://localhost:4000/api` · Supported: `.pdf .jpg .jpeg .png .tif .tiff .xlsx .xls .csv` · Limits: 500 MB per file, 200 files per request.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/documents` | Upload files (field `files`). Returns immediately; processing runs in background |
| `GET` | `/documents` | List documents (`status`, `q`, `page`, `limit`) |
| `GET` | `/documents/:id` | Full detail: result, validation errors, history, metadata |
| `GET` | `/documents/:id/status` | Lightweight status for polling |
| `PATCH` | `/documents/:id/corrections` | Manual correction + re-validation (`approve` optional) |
| `POST` | `/documents/:id/reprocess` | Requeue one document |
| `POST` | `/documents/reprocess-failed` | Requeue all failed documents |
| `GET` | `/search?q=&mode=keyword\|semantic` | Full-text or vector search |
| `GET` | `/reconcile?only=mismatch` | Same invoice with conflicting values across documents |
| `GET` | `/stats` | Counts per status, success/failure rate, average time |

```bash
# upload
curl -F "files=@invoice.pdf" http://localhost:4000/api/documents

# get result
curl http://localhost:4000/api/documents/<id>

# semantic search
curl "http://localhost:4000/api/search?q=restaurant&mode=semantic"
```

**Error codes:** `400` invalid input · `404` unknown document · `429` rate limit exceeded.

---

## 📊 Evaluation Summary

All numbers were measured on the running system (Docker Compose, one Windows machine, CPU only, Gemini free tier).

### Test results

| Layer | Tests | Result |
|---|---|---|
| OCR and parsing (pytest) | 12 | ✅ 12 passed |
| Backend unit (Jest) | 28 | ✅ 28 passed |
| API end-to-end (real stack, real LLM) | 8 | ✅ 8 passed |
| Cross verification (live) | 2 groups | ✅ 2/2 correct |

### Extraction performance

| Test | Data | Success | Time per document | Accuracy |
|---|---|---|---|---|
| **Real receipts** | 47 JPG | 100% | median 6.4 s | **85.6%** of fields correct, 34.0% fully exact |
| **Synthetic files** | 43 PDF/XLSX/XLS/CSV (49 invoices) | 100% | median 1.5 s | **100%** on every field |
| **1000-page PDF** | 100 invoices | completed | **120 s** total | 100/100 invoices and totals correct |
| **20-page scanned PDF** | image-only pages | completed | OCR **0.73 s/page** | 20 invoices extracted |

### Read this before trusting the numbers

- *Success rate* means "the pipeline finished", not "the extraction is correct". **Field accuracy** is the real quality measure.
- Receipt errors come mainly from **OCR quality**, not the LLM. Wrong values are mostly caught and sent to review.
- Receipt labels were AI-generated and manually checked, so label errors are possible. OCR tuning used the first 20 receipts without a held-out set.
- Synthetic data is clean, so the 100% result does **not** predict accuracy on real-world invoices.
- Scanned 1000-page time (~12 min OCR) is an **extrapolation**, not a measurement.

---

## 📚 Documentation Links

| Topic | Link |
|---|---|
| 🏛️ Detailed architecture and design decisions | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| 🗄️ Database schema (PostgreSQL + Qdrant + Redis) | [`docs/DATABASE.md`](docs/DATABASE.md) |
| ✅ Validation rules and cross verification | [`docs/VALIDATION.md`](docs/VALIDATION.md) |
| 🔐 Security and known limitations | [`docs/SECURITY.md`](docs/SECURITY.md) |
| 🧪 Full test coverage and defects found | [`docs/TESTING.md`](docs/TESTING.md) |
| 📈 Full evaluation report and method | [`docs/EVALUATION.md`](docs/EVALUATION.md) · raw data in [`evaluation/results/`](evaluation/results/) |
| 🤖 AI prompts and disclosure of AI-assisted development | [`docs/AI_DISCLOSURE.md`](docs/AI_DISCLOSURE.md) |
| 🖼️ Screenshots (UI, API, tests, evaluation) | [`screenshots/`](screenshots/) |
| 📘 OCR service interactive docs | http://localhost:8000/docs (after startup) |
| 🎬 Walkthrough video | <WALKTHROUGH_VIDEO_LINK> |

---

## 📁 Repository Layout

```
.
├── docker-compose.yml, .env.example
├── backend/          NestJS API, BullMQ worker, validation, search
├── frontend/         Next.js UI
├── ocr-service/      FastAPI: text layer, OCR, spreadsheet parsing, embeddings
├── evaluation/       evaluation scripts, labels, results
├── docs/             detailed documentation
└── screenshots/      test, API and UI evidence
```