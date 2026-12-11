import io
import json
import sys
import time

import fitz
import requests
from openpyxl import Workbook

API = "http://localhost:4000/api"
RUN = int(time.time()) % 100000
N1, N2 = f"REC-{RUN}-A", f"REC-{RUN}-B"
SUP = "Reconcile Test Co"


def pdf(num, total):
    sub = total - 10
    txt = (f"INVOICE\nInvoice No: {num}\nDate: 2024-04-01\nFrom: {SUP}\nBill To: Verify Ltd\nCurrency: USD\n"
           f"Description | Qty | Unit price | Amount\nService | 1 | {sub:.2f} | {sub:.2f}\n"
           f"Subtotal: {sub:.2f}\nTax: 10.00\nTotal: {total:.2f}")
    d = fitz.open()
    d.new_page().insert_text((60, 70), txt, fontsize=11)
    return d.tobytes()


def xlsx(num, total):
    sub = total - 10
    wb = Workbook()
    ws = wb.active
    for r in [["Invoice Number", num], ["Invoice Date", "2024-04-01"], ["Supplier", SUP], ["Customer", "Verify Ltd"],
              ["Currency", "USD"], [], ["Description", "Qty", "Unit Price", "Amount"], ["Service", 1, sub, sub],
              ["Subtotal", None, None, sub], ["Tax", None, None, 10], ["Total", None, None, total]]:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


files = [
    (f"{N1}-1.pdf", pdf(N1, 200)),     
    (f"{N1}-2.pdf", pdf(N1, 250)),      
    (f"{N1}-3.xlsx", xlsx(N1, 200)),    
    (f"{N2}-1.pdf", pdf(N2, 300)),      
    (f"{N2}-2.xlsx", xlsx(N2, 300)),
]
ids = []
for name, data in files:
    r = requests.post(f"{API}/documents", files={"files": (name, data)})
    r.raise_for_status()
    ids.append(r.json()[0]["id"])
    print("uploaded", name)
    time.sleep(8)  
end = time.time() + 600
while time.time() < end:
    st = [requests.get(f"{API}/documents/{i}/status").json()["status"] for i in ids]
    print(st)
    if all(s not in ("queued", "processing") for s in st):
        break
    time.sleep(5)

groups = requests.get(f"{API}/reconcile").json()
mine = [g for g in groups if str(g["invoice_number"]) in (N1, N2)]
print(json.dumps(mine, indent=2))

ok = True
for num, want in ((N1, "mismatch"), (N2, "match")):
    g = next((g for g in mine if g["invoice_number"] == num), None)
    if not g:
        print(f"FAIL {num}: group not found (extraction may have read the invoice number/supplier differently)")
        ok = False
        continue
    fields = [m["field"] for m in g["mismatches"]]
    good = g["status"] == want and (("total" in fields) if want == "mismatch" else not fields)
    print(("PASS" if good else "FAIL"), num, "status =", g["status"], "| mismatching fields:", fields, "| documents:", len(g["documents"]))
    ok &= good
sys.exit(0 if ok else 1)