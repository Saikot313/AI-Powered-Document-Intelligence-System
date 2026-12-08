import json
import re
import sys

import requests

API = "http://localhost:4000/api"
ds = sys.argv[1] if len(sys.argv) > 1 else "evaluation/dataset_small"
labels = json.load(open(f"{ds}/labels.json", encoding="utf-8"))
docs = requests.get(f"{API}/documents", params={"limit": 200}).json()["items"]
by = {}
for d in docs:
    by.setdefault(d["originalName"], d)


def numbers(text):
    out = set()
    for m in re.findall(r"\d[\d,]*\.?\d*", text):
        try:
            out.add(round(float(m.replace(",", "")), 2))
        except ValueError:
            pass
    return out


def alnum(s):
    return re.sub(r"[^A-Z0-9]", "", str(s).upper())


for name, lab in labels.items():
    d = by.get(name)
    if not d:
        continue
    full = requests.get(f"{API}/documents/{d['id']}").json()
    text = full.get("textPreview") or ""
    nums, flat = numbers(text), alnum(text)
    exp = lab["invoices"][0]
    print(f"\n=== {name}  (OCR text length: {full.get('textLength')})")
    for f in ["invoice_number", "supplier_name"]:
        if exp.get(f) is not None:
            print(f"  {f:15} {exp[f]!r:35} in OCR text: {'YES' if alnum(exp[f]) in flat else 'NO'}")
    for f in ["subtotal", "tax", "total"]:
        if exp.get(f) is not None:
            print(f"  {f:15} {exp[f]!r:35} in OCR text: {'YES' if round(float(exp[f]), 2) in nums else 'NO'}")
    miss = [i.get("amount") for i in exp.get("line_items", [])
            if i.get("amount") is not None and round(float(i["amount"]), 2) not in nums]
    print("  line item amounts NOT in OCR text:", miss)
    print("  currency words in text:", sorted(set(re.findall(r"\b(RM|MYR)\b", text.upper()))))