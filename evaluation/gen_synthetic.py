import json
import os
import random
from datetime import date, timedelta
import fitz
from openpyxl import Workbook

OUT = "evaluation/synthetic"
os.makedirs(OUT, exist_ok=True)
random.seed(42)

SUPPLIERS = ["Northwind Traders", "Blue Harbor Supplies", "Apex Industrial Ltd", "Greenfield Foods", "Orbit Tech Solutions",
             "Sunrise Stationery", "Delta Logistics", "Maple Leaf Trading", "Summit Hardware", "Lotus Office Mart"]
CUSTOMERS = ["Globex Inc", "Initech LLC", "Umbrella Corp", "Stark Retail", "Wayne Enterprises", "Hooli Group", "Soylent Co"]
ITEMS = ["Office chair", "Laptop stand", "Printer paper", "USB cable", "Desk lamp", "Network switch", "Toner cartridge",
         "Whiteboard", "Keyboard", "Monitor", "Packing tape", "Shipping fee", "Consulting hour", "Maintenance plan"]
CURRENCIES = ["USD", "EUR", "GBP", "BDT"]
DATE_FORMATS = ["%Y-%m-%d", "%d %B %Y", "%B %d, %Y"]
counter = [0]


def make_invoice(with_customer=None):
    counter[0] += 1
    n = random.randint(2, 4)
    items = []
    for d in random.sample(ITEMS, n):
        q, p = random.randint(1, 10), round(random.uniform(5, 500), 2)
        items.append({"description": d, "quantity": q, "unit_price": p, "amount": round(q * p, 2)})
    sub = round(sum(i["amount"] for i in items), 2)
    tax = round(sub * random.choice([0, 0.05, 0.10, 0.15]), 2)
    has_c = (random.random() > 0.2) if with_customer is None else with_customer
    return {
        "invoice_number": f"SYN-{counter[0]:04d}",
        "date": date(2024, 1, 1) + timedelta(days=random.randint(0, 360)),
        "supplier_name": random.choice(SUPPLIERS),
        "customer_name": random.choice(CUSTOMERS) if has_c else None,
        "subtotal": sub, "tax": tax, "total": round(sub + tax, 2),
        "currency": random.choice(CURRENCIES), "line_items": items,
    }


def label(inv):
    return {
        "invoice_number": inv["invoice_number"], "invoice_date": inv["date"].isoformat(),
        "supplier_name": inv["supplier_name"], "customer_name": inv["customer_name"],
        "subtotal": inv["subtotal"], "tax": inv["tax"], "total": inv["total"], "currency": inv["currency"],
        "line_items": [{"amount": i["amount"]} for i in inv["line_items"]],
    }


def pdf_page_text(inv):
    fmt = random.choice(DATE_FORMATS)
    L = ["INVOICE", "", f"Invoice No: {inv['invoice_number']}", f"Date: {inv['date'].strftime(fmt)}",
         f"From: {inv['supplier_name']}"]
    if inv["customer_name"]:
        L.append(f"Bill To: {inv['customer_name']}")
    L += [f"Currency: {inv['currency']}", "", "Description | Qty | Unit price | Amount"]
    L += [f"{i['description']} | {i['quantity']} | {i['unit_price']:,.2f} | {i['amount']:,.2f}" for i in inv["line_items"]]
    L += ["", f"Subtotal: {inv['subtotal']:,.2f}", f"Tax: {inv['tax']:,.2f}", f"Total: {inv['total']:,.2f}"]
    return "\n".join(L)


def rows(inv):
    r = [["Invoice Number", inv["invoice_number"]], ["Invoice Date", inv["date"].isoformat()], ["Supplier", inv["supplier_name"]]]
    if inv["customer_name"]:
        r.append(["Customer", inv["customer_name"]])
    r += [["Currency", inv["currency"]], [], ["Description", "Qty", "Unit Price", "Amount"]]
    r += [[i["description"], i["quantity"], i["unit_price"], i["amount"]] for i in inv["line_items"]]
    r += [["Subtotal", None, None, inv["subtotal"]], ["Tax", None, None, inv["tax"]], ["Total", None, None, inv["total"]]]
    return r


labels = {}


def save_pdf(name, invs):
    doc = fitz.open()
    for inv in invs:
        doc.new_page().insert_text((60, 70), pdf_page_text(inv), fontsize=11)
    doc.save(os.path.join(OUT, name))
    labels[name] = {"invoices": [label(i) for i in invs]}


def save_xlsx(name):
    inv = make_invoice()
    wb = Workbook()
    ws = wb.active
    ws.title = "Invoice"
    for r in rows(inv):
        ws.append(r)
    wb.create_sheet("Notes").append(["Generated", "synthetic"])
    wb.save(os.path.join(OUT, name))
    labels[name] = {"invoices": [label(inv)]}


def save_xls(name):
    import xlwt
    inv = make_invoice()
    wb = xlwt.Workbook()
    ws = wb.add_sheet("Invoice")
    for ri, r in enumerate(rows(inv)):
        for ci, v in enumerate(r):
            if v is not None:
                ws.write(ri, ci, v)
    wb.save(os.path.join(OUT, name))
    labels[name] = {"invoices": [label(inv)]}


def save_csv(name):
    inv = make_invoice()
    lines = [",".join("" if v is None else str(v) for v in r) for r in rows(inv)]
    open(os.path.join(OUT, name), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    labels[name] = {"invoices": [label(inv)]}


for k in range(1, 15):
    save_pdf(f"syn-pdf-{k:02d}.pdf", [make_invoice()])
for k in range(1, 4):  # multi-invoice PDFs: 3 invoices, one per page
    save_pdf(f"syn-multi-{k:02d}.pdf", [make_invoice(with_customer=True) for _ in range(3)])
for k in range(1, 11):
    save_xlsx(f"syn-xlsx-{k:02d}.xlsx")
for k in range(1, 7):
    try:
        save_xls(f"syn-xls-{k:02d}.xls")
    except ImportError:
        print("xlwt not installed -> .xls files skipped (pip install xlwt)")
        break
for k in range(1, 11):
    save_csv(f"syn-csv-{k:02d}.csv")

json.dump(labels, open(os.path.join(OUT, "labels.json"), "w", encoding="utf-8"), indent=2)
print(f"{len(labels)} files, {sum(len(v['invoices']) for v in labels.values())} invoices -> {OUT}")