import html
import json
import random
import sys

N = int(sys.argv[1]) if len(sys.argv) > 1 else 10
labels = json.load(open("evaluation/dataset/labels.json", encoding="utf-8"))
names = random.Random(1).sample(sorted(labels), min(N, len(labels)))
F = ["invoice_number", "invoice_date", "supplier_name", "customer_name", "subtotal", "tax", "total", "currency"]
out = ["<html><meta charset='utf-8'><body style='font-family:sans-serif'><h2>Label check</h2>"]
for n in names:
    inv = labels[n]["invoices"][0]
    rows = "".join(f"<tr><td>{f}</td><td><b>{html.escape(str(inv.get(f)))}</b></td></tr>" for f in F)
    items = ", ".join(str(i.get("amount")) for i in inv.get("line_items", []))
    out.append(f"<div style='display:flex;gap:24px;border-bottom:2px solid #999;padding:12px'>"
               f"<img src='dataset/{n}' style='max-height:900px;max-width:560px'>"
               f"<div><h3>{n}</h3><table border=1 cellpadding=4>{rows}</table><p>line item amounts: {items}</p></div></div>")
open("evaluation/verify.html", "w", encoding="utf-8").write("".join(out))
print(f"evaluation/verify.html written ({len(names)} receipts):", *names, sep="\n  ")