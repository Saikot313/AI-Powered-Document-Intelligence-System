import shutil

import fitz
import pandas as pd
import pytest
from PIL import Image, ImageDraw, ImageFont

from app.processors import ProcessingError, process_file

needs_tesseract = pytest.mark.skipif(shutil.which("tesseract") is None, reason="tesseract not installed")


def make_pdf(path, texts):
    d = fitz.open()
    for t in texts:
        d.new_page().insert_text((72, 72), t)
    d.save(str(path))


def make_text_png(path, text):
    img = Image.new("RGB", (1400, 300), "white")
    ImageDraw.Draw(img).text((40, 100), text, fill="black", font=ImageFont.load_default(size=56))
    img.save(str(path))


def test_digital_pdf_multipage_uses_text_layer(tmp_path):
    f = tmp_path / "a.pdf"
    make_pdf(f, ["Invoice No: INV-001\nTotal: 100.00 USD", "Invoice No: INV-002\nTotal: 250.00 EUR"])
    r = process_file(str(f))
    assert len(r["pages"]) == 2
    assert all(p["method"] == "text" for p in r["pages"])
    assert "INV-002" in r["pages"][1]["text"]
    assert r["meta"]["ocr_pages"] == 0


@needs_tesseract
def test_scanned_pdf_falls_back_to_ocr(tmp_path):
    png = tmp_path / "scan.png"
    make_text_png(png, "INVOICE 48291 TOTAL 990")
    d = fitz.open()
    page = d.new_page()
    page.insert_image(page.rect, filename=str(png))
    f = tmp_path / "scan.pdf"
    d.save(str(f))
    r = process_file(str(f))
    assert r["pages"][0]["method"] == "ocr"
    assert "48291" in r["pages"][0]["text"]


@needs_tesseract
def test_png_ocr(tmp_path):
    f = tmp_path / "i.png"
    make_text_png(f, "INVOICE 77123")
    assert "77123" in process_file(str(f))["pages"][0]["text"]


@needs_tesseract
def test_multipage_tiff(tmp_path):
    a, b = tmp_path / "a.png", tmp_path / "b.png"
    make_text_png(a, "PAGE ONE 1111")
    make_text_png(b, "PAGE TWO 2222")
    f = tmp_path / "m.tiff"
    Image.open(a).save(f, save_all=True, append_images=[Image.open(b)])
    r = process_file(str(f))
    assert len(r["pages"]) == 2


def test_csv(tmp_path):
    f = tmp_path / "a.csv"
    f.write_text("Invoice,Total\nINV-1,100\nINV-2,200\n")
    r = process_file(str(f))
    assert "INV-2" in r["pages"][0]["text"]


def test_xlsx_multiple_sheets(tmp_path):
    f = tmp_path / "a.xlsx"
    with pd.ExcelWriter(f) as w:
        pd.DataFrame({"Invoice": ["INV-1"], "Total": [100]}).to_excel(w, sheet_name="Jan", index=False)
        pd.DataFrame({"Invoice": ["INV-9"], "Total": [900]}).to_excel(w, sheet_name="Feb", index=False)
    r = process_file(str(f))
    assert len(r["pages"]) == 2
    assert "Sheet: Jan" in r["pages"][0]["text"] and "INV-9" in r["pages"][1]["text"]


def test_corrupted_pdf_raises(tmp_path):
    f = tmp_path / "bad.pdf"
    f.write_bytes(b"this is not a pdf")
    with pytest.raises(ProcessingError):
        process_file(str(f))


def test_corrupted_xlsx_raises(tmp_path):
    f = tmp_path / "bad.xlsx"
    f.write_bytes(b"garbage bytes")
    with pytest.raises(ProcessingError):
        process_file(str(f))


def test_corrupted_image_raises(tmp_path):
    f = tmp_path / "bad.jpg"
    f.write_bytes(b"not an image")
    with pytest.raises(ProcessingError):
        process_file(str(f))


def test_empty_file_raises(tmp_path):
    f = tmp_path / "empty.csv"
    f.write_bytes(b"")
    with pytest.raises(ProcessingError):
        process_file(str(f))


def test_unsupported_type_raises(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("hello")
    with pytest.raises(ProcessingError):
        process_file(str(f))

def test_csv_with_uneven_columns_keeps_all_rows(tmp_path):
    f = tmp_path / "ragged.csv"
    f.write_text("Invoice Number,INV-1\nDescription,Qty,Price,Amount\nWidget,2,25.00,50.00\nTotal,,,50.00\n")
    text = process_file(str(f))["pages"][0]["text"]
    assert "Widget" in text and "50.00" in text