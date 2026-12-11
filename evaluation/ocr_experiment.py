import io
import json
import os
import re
import sys

import pytesseract
from PIL import Image, ImageFilter, ImageOps
from pytesseract import Output

ds = sys.argv[1]
N = int(sys.argv[2]) if len(sys.argv) > 2 else 20
labels = json.load(open(os.path.join(ds, "labels.json"), encoding="utf-8"))
items = list(labels.items())[:N]


def otsu(img):
    h = img.histogram()[:256]
    total, s_all = sum(h), sum(i * c for i, c in enumerate(h))
    wb = sb = 0
    best, thr = 0, 127
    for t in range(256):
        wb += h[t]
        if wb == 0:
            continue
        wf = total - wb
        if wf == 0:
            break
        sb += t * h[t]
        var = wb * wf * (sb / wb - (s_all - sb) / wf) ** 2
        if var > best:
            best, thr = var, t
    return thr


def prep(path, min_side, mode):
    img = ImageOps.exif_transpose(Image.open(path)).convert("L")
    if min(img.size) < min_side:
        s = min_side / min(img.size)
        img = img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)
    img = ImageOps.autocontrast(img, cutoff=1)
    if mode == "base":
        return img.filter(ImageFilter.SHARPEN)
    if mode == "median_otsu":
        img = img.filter(ImageFilter.MedianFilter(3))
    t = otsu(img)
    return img.point(lambda p: 255 if p > t else 0)


def ocr(img, psm):
    data = pytesseract.image_to_data(img, lang="eng", config=f"--psm {psm}", output_type=Output.DICT)
    lines = {}
    for i, w in enumerate(data["text"]):
        w = w.strip()
        if w:
            lines.setdefault((data["block_num"][i], data["par_num"][i], data["line_num"][i]), []).append(w)
    return "\n".join(" ".join(v) for v in lines.values())


def alnum(s):
    return re.sub(r"[^A-Z0-9]", "", str(s).upper())


def numbers(t):
    out = set()
    for m in re.findall(r"\d[\d,]*\.?\d*", t):
        try:
            out.add(round(float(m.replace(",", "")), 2))
        except ValueError:
            pass
    return out


def score(text, exp, acc):
    flat, nums = alnum(text), numbers(text)
    for f in ("invoice_number", "supplier_name"):
        if exp.get(f):
            acc["s"][1] += 1
            acc["s"][0] += alnum(exp[f]) in flat
    vals = [exp.get(f) for f in ("subtotal", "tax", "total")] + [li.get("amount") for li in exp.get("line_items", [])]
    for v in vals:
        if v:
            acc["n"][1] += 1
            acc["n"][0] += round(float(v), 2) in nums


CONFIGS = [
    ("base-1200-psm6 (current)", 1200, "base", 6),
    ("base-1200-psm4", 1200, "base", 4),
    ("base-1800-psm6", 1800, "base", 6),
    ("base-1800-psm4", 1800, "base", 4),
    ("otsu-1800-psm6", 1800, "otsu", 6),
    ("otsu-1800-psm4", 1800, "otsu", 4),
    ("median_otsu-1800-psm6", 1800, "median_otsu", 6),
]

print(f"{len(items)} images, this takes a few minutes...\n")
print(f"{'config':28} {'text fields':>12} {'numbers':>10} {'overall':>9}")
for name, side, mode, psm in CONFIGS:
    acc = {"s": [0, 0], "n": [0, 0]}
    for fname, lab in items:
        text = ocr(prep(os.path.join(ds, fname), side, mode), psm)
        score(text, lab["invoices"][0], acc)
    s, n = acc["s"], acc["n"]
    tot = (s[0] + n[0]) / max(1, s[1] + n[1]) * 100
    print(f"{name:28} {100 * s[0] / max(1, s[1]):11.1f}% {100 * n[0] / max(1, n[1]):9.1f}% {tot:8.1f}%")