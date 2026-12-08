import json
import sys

import requests

API = "http://localhost:4000/api"
ds = sys.argv[1] if len(sys.argv) > 1 else "evaluation/dataset_small"
FIELDS = ["invoice_number", "invoice_date", "supplier_name", "customer_name",
          "subtotal", "tax", "total", "currency"]
NUM = {"subtotal", "tax", "total"}

labels = json.load(open(f"{ds}/labels.json", encoding="utf-8"))
docs = requests.get(f"{API}/documents", params={"limit": 200}).json()["items"]
by = {}
for d in docs:  # newest first
    by.setdefault(d["originalName"], d)


def same(f, a, b):
    if a is None or b is None:
        return a is None and b is None
    if f in NUM:
        try:
            return abs(float(a) - float(b)) <= 0.01
        except (TypeError, ValueError):
            return False
    return " ".join(str(a).lower().split()) == " ".join(str(b).lower().split())


for name, lab in labels.items():
    d = by.get(name)
    print(f"\n=== {name}")
    if not d or not d.get("result"):
        print("  no result:", d and d.get("error"))
        continue
    exp = lab["invoices"][0]
    invs = d["result"]["invoices"]
    pred = invs[0] if invs else {}
    for f in FIELDS:
        if not same(f, exp.get(f), pred.get(f)):
            print(f"  {f:15} expected={exp.get(f)!r}  got={pred.get(f)!r}")
    print("  line items expected:", [i.get("amount") for i in exp.get("line_items", [])],
          "got:", [i.get("amount") for i in pred.get("line_items", [])])
    print("  validation:", sorted({v["code"] for v in d.get("validationErrors", [])}))