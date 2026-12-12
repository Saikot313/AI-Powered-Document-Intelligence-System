# Evaluation Report
All numbers were measured on the running system (Docker Compose on one Windows machine, CPU only, Gemini free tier) and are stored in `evaluation/results/`. Nothing is estimated unless it is labelled "extrapolated".

## 1. Summary

| Test | Data | Success rate | Failure rate | Time per document | Extraction accuracy |
|---|---|---|---|---|---|
| **A. Real receipts** | 47 JPG | 100% (47/47) | 0% | avg 7.6 s, median 6.4 s, p95 16.1 s | 85.6% of fields, 34.0% of invoices exact |
| **B. Synthetic documents** | 43 PDF/XLSX/XLS/CSV (49 invoices) | 100% (43/43) | 0% | avg 3.3 s, median 1.5 s, p95 12.0 s | 100% of fields, 100% of invoices exact |
| **C. 1000-page PDF** | 1 digital PDF, 100 invoices | completed | 0% | 120 s (text extraction 0.2 s) | 100/100 invoices and totals correct |
| **D. Scanned PDF** | 20 image pages | completed | 0% | OCR 14.5 s (0.73 s per page), 60 s in total | 20 invoices extracted (not labeled) |
| **E. Cross verification** | 5 PDF/XLSX files | n/a | n/a | n/a | 2/2 groups correct |

## 2. Method

**Datasets**
- *Receipts.* 47 receipt images (thermal and scanned quality, English and Malay) downloaded by the author from Kaggle (dataset title: "invoice"). This is third-party data; to reproduce, place the images in `evaluation/dataset/` (names must match `labels.json`). `labels.json` was generated with Claude from the images and checked manually by the author. Receipts have no customer name, so that label is `null` everywhere; some have no invoice number or subtotal (`null`).
- *Synthetic.* `evaluation/gen_synthetic.py` (fixed seed): 14 single-invoice PDFs, 3 multi-invoice PDFs (3 invoices each), 10 XLSX with two sheets, 6 XLS, 10 CSV; varied suppliers, date formats, currencies and tax rates; about 20% without customer name. Labels come from the generator, so they are exact.
- *Scale.* A generated 1000-page PDF (an invoice on every 10th page, memo pages in between) and a 20-page PDF made of receipt images on A4 pages.

**Procedure** (`evaluation/evaluate.py`). Upload every file through the REST API, wait until each document is `completed`, `needs_review` or `failed`, read the structured result and compare it with the label.

**Metrics**

| Metric | Definition |
|---|---|
| Document success rate | Documents that finished processing (`completed` or `needs_review`) divided by all documents. **Success is not accuracy** |
| Failure rate | Documents that ended `failed` or timed out, divided by all documents |
| Field accuracy | For each of 8 fields (invoice number, date, supplier, customer, subtotal, tax, total, currency) the share of invoices where the value equals the label. Text: case and whitespace insensitive. Numbers: within 0.01. `null` equals `null` |
| Exact invoice match | All 8 fields correct at once |
| Line item recall | Share of labeled line item amounts found |
| Hallucinated values | The label is `null` but the system returned a value |
| Processing time | Backend time from job start to final save (text extraction or OCR, LLM, validation, embedding) |

## 3. Results A: 47 real receipts

| Metric | Baseline (before OCR change) | Final |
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

Files: `report_receipts_baseline.json` and `report_receipts_final.json`.

<table>
<tr>
<td width="50%"><img src="../screenshots/05-eval-receipts-final.png" alt="Receipt evaluation"><br><sub><b>47 real receipts</b> (final run)</sub></td>
<td width="50%"><img src="../screenshots/06-eval-synthetic.png" alt="Synthetic evaluation"><br><sub><b>43 synthetic PDF, XLSX, XLS and CSV files</b></sub></td>
</tr>
</table>

Between the two runs the OCR preprocessing changed (upscale to 1800 px with a 3x cap, median filter, Otsu binarization) and a missing customer name became a warning. The gains in subtotal, tax, total, supplier and line items are consistent with better OCR input; processing time grew because of the heavier preprocessing. Exact match and hallucinations did not improve, so the change did not help every document. The extraction logic was not changed, but the LLM is not fully deterministic.

**Error analysis.** In a five-receipt diagnostic made before the OCR change, the expected invoice number or supplier did not appear in the OCR text at all for most wrong fields, so OCR is the main error source, not the LLM. Wrong values are mostly caught: totals that do not add up, low confidence or values missing from the source text send the document to review instead of passing silently.

**Why 97.9% need review.** Any error-level issue sends a document to review. On receipts this is mostly `UNCERTAIN_FIELDS` (the model marks a field as uncertain), a missing currency or invoice number, and service charges that do not fit the subtotal + tax = total rule. One receipt with a correct total (152.90) is still flagged because the model marked the total as uncertain. The review flag is deliberately conservative.

## 4. Results B: synthetic PDF, XLSX, XLS, CSV

43 files, 49 invoices: success 100%, failure 0%, exact invoice match 100%, all eight fields 100%, line item recall 100%, 0 hallucinated values, 0% sent to review; time avg 3.3 s, median 1.5 s, p95 12.0 s, 143 s in total. File: `report_synthetic.json`.

This shows that every format (multi-sheet Excel, legacy XLS and multi-invoice PDFs included) is read and extracted correctly on clean input. It does **not** predict accuracy on real-world invoices.

## 5. Results C and D: scale

<table>
<tr>
<td width="50%"><img src="../screenshots/08-scale-digital-1000-pages.png" alt="1000-page PDF"><br><sub><b>1000-page digital PDF:</b> 120 s, 100/100 invoices and totals correct, 0 OCR pages.</sub></td>
<td width="50%"><img src="../screenshots/09-scale-scanned-20-pages.png" alt="Scanned PDF timing"><br><sub><b>20-page scanned PDF:</b> 20 OCR pages in 14.5 s (0.73 s per page).</sub></td>
</tr>
</table>

| Test | Result |
|---|---|
| 1000-page digital PDF (100 invoices) | 120 s end to end (backend 119.4 s); text extraction 0.2 s; 100/100 invoice numbers and 100/100 totals correct. The only flag was `DUPLICATE_INVOICE` (the test invoices have fixed numbers, so repeated runs create duplicates) |
| 20-page scanned PDF | 20 OCR pages in 14.5 s (0.73 s per page); backend 38.1 s; 20 invoices extracted; flagged for review by the validation rules |
| 1000 scanned pages | **Extrapolated, not measured:** about 12 minutes of OCR (linear scaling of the 20-page run) plus LLM time |

## 6. Results E: cross verification

Invoice A in two PDFs and one XLSX (totals 200, 250, 200) is reported as `mismatch` (total and subtotal); invoice B in one PDF and one XLSX (both 300) is reported as `match`. Both checks passed ([screenshot](../screenshots/07-reconcile-live-test.png)).

## 7. Caveats

- **Labels.** The receipt labels were produced by an AI and checked manually by the author. Accuracy means agreement with these labels; label errors are possible.
- **Tuning.** The OCR change was adjusted using the first 20 receipts and not validated on held-out receipts, so accuracy on unseen receipts may be lower.
- **Variation.** The LLM is not fully deterministic; about 1 to 2 documents (one document is 2.1 points) can change between runs.
- **Strict matching.** A one-character OCR error makes a text field wrong; `RM` printed on a receipt is not converted to `MYR` unless the model does it.
- **Overall accuracy** includes `customer_name`, which is always `null` for receipts and therefore easy; the 7-field figure (84.5%) is the fairer headline.
- **Synthetic data** is clean and uniform; real invoices (PDF, Excel) were not available for a labeled measurement.
- **Time** includes waiting caused by free-tier LLM rate limits and was measured on one machine.

## 8. Reproduce

```bash
pip install requests pymupdf openpyxl xlwt
python evaluation/evaluate.py --dataset evaluation/dataset --out evaluation/results/report.json          # receipts
python evaluation/gen_synthetic.py                                                                         # build the synthetic set
python evaluation/evaluate.py --dataset evaluation/synthetic --out evaluation/results/report_synthetic.json
python evaluation/test_reconcile_live.py                                                                   # PDF vs PDF, PDF vs Excel
python evaluation/scale_test.py digital                                                                    # 1000-page PDF
python evaluation/scale_test.py scanned                                                                    # 20-page scanned PDF
```