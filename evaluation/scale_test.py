import glob
import sys
import time
from datetime import datetime

import fitz
import requests

API = "http://localhost:4000/api"
mode = sys.argv[1] if len(sys.argv) > 1 else "digital"
TIMEOUT = 4 * 3600


def build_digital(path):
    doc, expected = fitz.open(), {}
    for p in range(1, 1001):
        page = doc.new_page()
        if p % 10 == 0:
            num, price = f"BIG-{p:04d}", 100 + p
            expected[num] = round(price * 2 * 1.1, 2)
            sub = price * 2
            txt = (f"INVOICE\nInvoice No: {num}\nDate: 2024-05-01\nFrom: Scale Test Supplies\nBill To: Scale Test Customer\n"
                   f"Currency: USD\nDescription | Qty | Unit price | Amount\nItem {p} | 2 | {price:.2f} | {sub:.2f}\n"
                   f"Subtotal: {sub:.2f}\nTax: {sub * 0.1:.2f}\nTotal: {expected[num]:.2f}")
        else:
            txt = (f"Internal memo, page {p}. This page is general meeting notes and contains no invoice data. "
                   "The team reviewed the schedule, assigned follow-up work and agreed to meet again next week. "
                   "Nothing on this page needs to be paid or approved. Filing reference only.")
        page.insert_text((60, 70), txt, fontsize=10)
    doc.save(path)
    return expected


def build_scanned(path, n=20):
    jpgs = sorted(glob.glob("evaluation/dataset/*.jpg"))[:n]
    if not jpgs:
        sys.exit("evaluation/dataset/ has no jpg files")
    doc = fitz.open()
    for j in jpgs:
        page = doc.new_page(width=595, height=842)  # A4
        page.insert_image(fitz.Rect(20, 20, 575, 822), filename=j, keep_proportion=True)
    doc.save(path)
    return {}


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


path = f"{mode}-scale-test.pdf"
expected = build_digital(path) if mode == "digital" else build_scanned(path)
with open(path, "rb") as fh:
    r = requests.post(f"{API}/documents", files={"files": (path, fh)})
r.raise_for_status()
doc_id = r.json()[0]["id"]
print("uploaded", path, doc_id)

t0 = time.time()
while time.time() - t0 < TIMEOUT:
    s = requests.get(f"{API}/documents/{doc_id}/status").json()
    print(f"  {int(time.time() - t0):5d}s  {s['status']}", flush=True)
    if s["status"] not in ("queued", "processing"):
        break
    time.sleep(30)
wall = time.time() - t0

d = requests.get(f"{API}/documents/{doc_id}").json()
meta = d.get("metadata") or {}
print("\n=== RESULT ===")
print("status:", d["status"], "| error:", d.get("error"))
print("pages:", meta.get("page_count"), "| OCR pages:", meta.get("ocr_pages"))
print(f"total wall time: {wall:.0f}s | backend processingMs: {d.get('processingMs')}")

ev = {h["event"]: h["at"] for h in d["history"]}
starts = [h["at"] for h in d["history"] if h["event"] == "processing_started"]
if starts and "text_extracted" in ev:
    sec = (ts(ev["text_extracted"]) - ts(starts[-1])).total_seconds()
    pages = meta.get("page_count") or 1
    print(f"text extraction/OCR: {sec:.1f}s ({sec / pages:.2f}s per page)")
    if mode == "scanned":
        print(f"ESTIMATE for 1000 scanned pages (assumes linear scaling): about {sec / pages * 1000 / 60:.0f} minutes of OCR")

print("validation issue codes:", sorted({v["code"] for v in d.get("validationErrors", [])}))
invs = (d.get("result") or {}).get("invoices", [])
print("invoices extracted:", len(invs))
if expected:
    found = {i["invoice_number"]: i for i in invs if i.get("invoice_number")}
    ok_num = sum(1 for n in expected if n in found)
    ok_tot = sum(1 for n, t in expected.items() if n in found and found[n].get("total") is not None
                 and abs(found[n]["total"] - t) < 0.01)
    print(f"expected invoices: {len(expected)} | found by number: {ok_num} | correct total: {ok_tot}")
    print(f"recall by number: {100 * ok_num / len(expected):.1f}% | total correct: {100 * ok_tot / len(expected):.1f}%")