# AI-Powered Document Intelligence System

An end-to-end system that ingests business documents (PDF, JPG, PNG, TIFF, XLSX, XLS, CSV), extracts text with
a text layer, OCR or spreadsheet parsing, converts it into structured invoice data with an LLM, validates the result with
deterministic rules, flags records that need human review, and makes everything searchable (keyword and semantic)
through a REST API and a web interface.

## Highlights

- **All required formats**: digital and scanned PDFs, JPG/PNG/TIFF (multi-page), XLSX/XLS (multiple sheets), CSV.
- **No invented values**: the LLM must return `null` when unsure; a grounding check flags any amount, invoice number or
  supplier that does not appear in the source text.
- **Deterministic validation**: missing fields, numeric errors, line item arithmetic, subtotal + tax = total, duplicates
  and cross-document conflicts. Anything doubtful goes to `needs_review`.
- **Cross-verification** (PDF vs PDF, PDF vs Excel) through `GET /api/reconcile`.
- **Background processing** with BullMQ/Redis, retries with backoff, failed-job reprocessing, full processing history.
- **Search**: PostgreSQL full-text (keyword) and Qdrant vector search (semantic).
- **Human in the loop**: every extracted value can be corrected in the UI and is re-validated.
- **Measured**: 47 real receipts, a synthetic PDF/XLSX/XLS/CSV set, a 1000-page PDF and a scanned-PDF timing test.

## Quick start

Requirements: Docker Desktop, and a Gemini API key (a free key from Google AI Studio is enough).

```bash
git clone <repository-url>
cd document-intelligence
cp .env.example .env          # Windows PowerShell: copy .env.example .env
# edit .env and set GEMINI_API_KEY
docker compose up --build
```

The first build takes 5-15 minutes (PyTorch CPU build and the embedding model are downloaded).

| Service | URL |
|---|---|
| Web UI | http://localhost:3000 |
| REST API | http://localhost:4000/api |
| OCR service docs (FastAPI) | http://localhost:8000/docs |

Stop with `docker compose down` (add `-v` to also delete the database and uploads).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | LLM API key (required) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model used for extraction |
| `MAX_LLM_CHUNKS` | `60` | Maximum 12,000-character text sections analysed per document |
| `LLM_CONCURRENCY` | `1` | Parallel LLM calls per document |
| `WORKER_CONCURRENCY` | `1` (`.env.example`) | Documents processed in parallel |
| `RATE_LIMIT_PER_MIN` | `600` | Per client and route limit on upload, reprocess and search |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed browser origin(s), comma separated |
| `OCR_DPI`, `OCR_LANG`, `MIN_TEXT_CHARS` | `200`, `eng`, `30` | OCR rendering resolution, language, text-layer threshold |

## Documentation (deliverables)

| # | Deliverable | Where |
|---|---|---|
| 1 | Source code | this repository |
| 2 | README and setup | this file |
| 3 | Architecture diagram and database schema | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| 4 | Working backend API and frontend | [docs/API_AND_FRONTEND.md](docs/API_AND_FRONTEND.md) |
| 5 | PDF, image, Excel and CSV pipelines | [docs/PIPELINES.md](docs/PIPELINES.md) |
| 6 | Automated tests and test results | [docs/TESTING.md](docs/TESTING.md) |
| 7 | Evaluation report with measured metrics | [docs/EVALUATION_REPORT.md](docs/EVALUATION_REPORT.md) |
| 8 | Recorded walkthrough | linked in the submission |
| 9 | AI prompts and disclosure | [docs/AI_DISCLOSURE.md](docs/AI_DISCLOSURE.md) |

Screenshots of every test, API call and UI screen are in [`screenshots/`](screenshots/).

## Assignment tasks and where they are implemented

| Task | Implementation |
|---|---|
| 1. Document processing | `ocr-service/app/processors.py` (PyMuPDF, Tesseract, pandas, openpyxl, xlrd) |
| 2. AI information extraction | `backend/src/extraction.service.ts`, `normalize.ts`, `grounding.ts` |
| 3. Data validation | `backend/src/rules.ts`, `validation.service.ts`, `reconcile.ts` |
| 4. Backend API | `backend/src/documents.*.ts`, BullMQ worker in `documents.processor.ts` |
| 5. Database and search | `document.entity.ts` (PostgreSQL), `vector.service.ts` (Qdrant) |
| 6. Frontend | `frontend/` (Next.js) |
| 7. Testing and evaluation | `backend/test/`, `ocr-service/tests/`, `evaluation/` |

## API summary

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/documents` | Upload one or many files (multipart field `files`) |
| GET | `/api/documents` | List and filter (`status`, `q`, `page`, `limit`) |
| GET | `/api/documents/:id` | Full detail: result, validation issues, history, text preview |
| GET | `/api/documents/:id/status` | Processing status and history |
| PATCH | `/api/documents/:id/corrections` | Manual correction and approval |
| POST | `/api/documents/:id/reprocess` | Reprocess one document |
| POST | `/api/documents/reprocess-failed` | Requeue all failed documents |
| GET | `/api/search?q=&mode=keyword\|semantic` | Keyword or semantic search |
| GET | `/api/reconcile?only=mismatch` | Cross-document verification |
| GET | `/api/stats` | Success rate, failure rate, average processing time |

Full reference: [docs/API_AND_FRONTEND.md](docs/API_AND_FRONTEND.md).

## Running the tests

```bash
# OCR / parsing service (12 tests)
docker compose exec ocr-service rm -rf /srv/tests
docker compose cp ocr-service/tests ocr-service:/srv/tests
docker compose exec ocr-service python -m pytest tests -v

# Backend unit tests (28 tests)
cd backend && npm install && npm run test:unit

# API end-to-end tests (8 tests; stack must be running, valid Gemini key needed)
cd backend && npm run test:e2e
```

Evaluation and scale tests:

```bash
pip install requests pymupdf openpyxl xlwt
python evaluation/evaluate.py --dataset evaluation/dataset --out evaluation/results/report.json   # receipts
python evaluation/gen_synthetic.py                                                                  # build synthetic set
python evaluation/evaluate.py --dataset evaluation/synthetic --out evaluation/results/report_synthetic.json
python evaluation/test_reconcile_live.py                                                            # PDF vs PDF / PDF vs Excel
python evaluation/scale_test.py digital                                                             # 1000-page PDF
python evaluation/scale_test.py scanned                                                             # 20-page scanned PDF
```

## Results at a glance

| Test | Result |
|---|---|
| OCR/parsing tests | 12 passed |
| Backend unit tests | 28 passed (6 suites) |
| API end-to-end tests | 8 passed |
| 47 real receipts (JPG) | 100% processed, 0% failed, median 6.4 s, overall field accuracy 85.6%, exact invoice match 34.0% |
| 43 synthetic PDF/XLSX/XLS/CSV files (49 invoices) | 100% on every field, median 1.5 s |
| 1000-page digital PDF with 100 invoices | 120 s, 100/100 invoices and totals correct |
| 20-page scanned PDF | OCR 0.73 s per page (about 12 min per 1000 pages, extrapolated) |
| Live cross-verification | 2/2 pass (PDF vs PDF and PDF vs Excel) |

Details, methodology and caveats: [docs/EVALUATION_REPORT.md](docs/EVALUATION_REPORT.md).

## Repository layout

```
.
├── docker-compose.yml, .env.example
├── backend/            NestJS API, BullMQ worker, validation, search (src/, test/)
├── frontend/           Next.js UI (app/, components/, lib/)
├── ocr-service/        FastAPI service: text layer, OCR, spreadsheet parsing, embeddings (app/, tests/)
├── evaluation/         evaluate.py, gen_synthetic.py, scale_test.py, test_reconcile_live.py, labels, results/
├── docs/               architecture, API, pipelines, testing, evaluation, AI disclosure
└── screenshots/        test, API and UI evidence
```

## Known limitations

- Receipt accuracy is limited mainly by OCR quality (Tesseract; no deskew or denoise). `invoice_number` is the weakest field (59.6%).
- A real scanned 1000-page PDF was not run; the figure is an extrapolation from 20 pages. Real company invoices (PDF/Excel) were not
  available, so PDF/Excel accuracy was measured on synthetic documents only.
- When the model marks a field as uncertain the document is always sent to review, even if the value is correct, so `needs_review` is
  conservative (97.9% on the receipt set).
- Service charges and discounts can cause a `TOTAL_MISMATCH`; Excel formula cells without a cached value read as empty.
- An invoice split across two LLM text sections appears as two partial invoices (validation flags them; no merge).
- OCR is English only; semantic search has no relevance cut-off; reprocessing discards manual corrections.
- No authentication or authorization; file type is checked by extension, not content; HTTPS must be terminated by a reverse proxy.
- OCR preprocessing was tuned on the first 20 receipts and not validated on held-out data. Evaluation labels were generated with AI
  and checked manually, so label errors are possible.
- The free Gemini tier is rate limited and may use submitted data to improve Google products; do not process confidential documents with a free key.

## AI disclosure

This project was built with substantial AI assistance. See [docs/AI_DISCLOSURE.md](docs/AI_DISCLOSURE.md).