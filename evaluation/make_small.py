import json, os, shutil

src, dst, n = "evaluation/dataset", "evaluation/dataset_small", 5
os.makedirs(dst, exist_ok=True)
labels = json.load(open(f"{src}/labels.json", encoding="utf-8"))
small = dict(list(labels.items())[:n])
for name in small:
    shutil.copy(f"{src}/{name}", dst)
json.dump(small, open(f"{dst}/labels.json", "w", encoding="utf-8"), indent=2)
print("done", len(small))