import glob
import os
import fitz 

from openpyxl import Workbook

OUT = "testfiles"
os.makedirs(OUT, exist_ok=True)


def invoice_lines(number, total):
    return [
        ("Invoice Number", number),
        ("Invoice Date", "2024-03-05"),
        ("Supplier", "Acme Ltd"),
        ("Customer", "Globex Inc"),
        ("Currency", "USD"),
    ], [
        ("Widget", 2, 25.00, 50.00),
        ("Gadget", 1, 50.00, 50.00),
    ], [("Subtotal", 100.00), ("Tax", 10.00), ("Total", total)]


def csv_text(number, total):
    head, items, foot = invoice_lines(number, total)
    lines = [f"{k},{v}" for k, v in head]
    lines.append("Description,Qty,Unit Price,Amount")
    lines += [f"{d},{q},{p:.2f},{a:.2f}" for d, q, p, a in items]
    lines += [f"{k},,,{v:.2f}" for k, v in foot]
    return "\n".join(lines) + "\n"



for name in ("invoice-A.csv", "invoice-A-copy.csv"):
    open(os.path.join(OUT, name), "w", encoding="utf-8").write(csv_text("INV-2001", 110.00))


head, items, foot = invoice_lines("INV-5001", 110.00)
text = ["INVOICE", ""]
text += [f"{k}: {v}" for k, v in head]
text += ["", "Description    Qty    Unit Price    Amount"]
text += [f"{d}    {q}    {p:.2f}    {a:.2f}" for d, q, p, a in items]
text += [""] + [f"{k}: {v:.2f}" for k, v in foot]
doc = fitz.open()
doc.new_page().insert_text((72, 72), "\n".join(text), fontsize=12)
doc.save(os.path.join(OUT, "invoice-digital.pdf"))


head, items, foot = invoice_lines("INV-5001", 120.00)
wb = Workbook()
ws = wb.active
ws.title = "Sheet1"
for k, v in head:
    ws.append([k, v])
ws.append(["Description", "Qty", "Unit Price", "Amount"])
for row in items:
    ws.append(list(row))
for k, v in foot:
    ws.append([k, None, None, v])
ws2 = wb.create_sheet("Notes")
ws2.append(["Prepared by", "test script"])
wb.save(os.path.join(OUT, "invoice-sheet.xlsx"))


jpgs = sorted(glob.glob("evaluation/dataset/*.jpg"))
if jpgs:
    d = fitz.open()
    p = d.new_page()
    p.insert_image(p.rect, filename=jpgs[0])
    d.save(os.path.join(OUT, "scanned.pdf"))
else:
    print("evaluation/dataset e jpg nei, scanned.pdf banano hoyni")


open(os.path.join(OUT, "not-a-real.pdf"), "w").write("this is not a pdf")

print("Done:", sorted(os.listdir(OUT)))