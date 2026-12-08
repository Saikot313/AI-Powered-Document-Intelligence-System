import json, os, sys

folder = sys.argv[1] if len(sys.argv) > 1 else "evaluation/dataset"
src = os.path.join(folder, "labels_raw.json")
dst = os.path.join(folder, "labels.json")

KEEP = ["invoice_number", "invoice_date", "supplier_name", "customer_name",
        "subtotal", "tax", "total", "currency", "line_items"]

raw = json.load(open(src, encoding="utf-8"))
out, missing = {}, []
for r in raw:
    name = r["file_name"]
    if not os.path.exists(os.path.join(folder, name)):
        missing.append(name)
        continue 
    out[name] = {"invoices": [{k: r.get(k) for k in KEEP}]}

json.dump(out, open(dst, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print(f"{len(out)} labels written to {dst}")
if missing:
    print(f"WARNING: {len(missing)} image folder e nei:", missing)