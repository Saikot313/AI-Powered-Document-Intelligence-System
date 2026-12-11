import csv
import io
import os
import fitz  
import pandas as pd
import pytesseract
from PIL import Image, ImageFilter, ImageOps, ImageSequence, UnidentifiedImageError
from pytesseract import Output

MIN_TEXT_CHARS = int(os.getenv("MIN_TEXT_CHARS", "30"))
OCR_DPI = int(os.getenv("OCR_DPI", "200"))
OCR_LANG = os.getenv("OCR_LANG", "eng")
LOW_CONF = 60
Image.MAX_IMAGE_PIXELS = 300_000_000


class ProcessingError(Exception):
    """File is corrupted / unreadable / unsupported -> retrying is pointless."""

def _otsu_threshold(gray_img: Image.Image) -> int:
    hist = gray_img.histogram()
    total = sum(hist)
    sum_total = sum(i * h for i, h in enumerate(hist))
    sum_b, w_b, max_var, threshold = 0.0, 0, 0.0, 128
    for i in range(256):
        w_b += hist[i]
        if w_b == 0:
            continue
        w_f = total - w_b
        if w_f == 0:
            break
        sum_b += i * hist[i]
        m_b = sum_b / w_b
        m_f = (sum_total - sum_b) / w_f
        var_between = w_b * w_f * (m_b - m_f) ** 2
        if var_between > max_var:
            max_var = var_between
            threshold = i
    return threshold


def preprocess(img: Image.Image) -> Image.Image:
    img = ImageOps.exif_transpose(img).convert("L")
    if min(img.size) < 1800:
        scale = min(1800 / min(img.size), 3.0)
        img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
    img = img.filter(ImageFilter.MedianFilter(size=3))
    thresh = _otsu_threshold(img)
    return img.point(lambda p: 255 if p > thresh else 0, mode="1").convert("L")


def ocr_image(img: Image.Image):
    data = pytesseract.image_to_data(
        preprocess(img), lang=OCR_LANG, config="--psm 6", output_type=Output.DICT
    )
    lines, confs = {}, []
    for i, word in enumerate(data["text"]):
        word = word.strip()
        if not word:
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        lines.setdefault(key, []).append(word)
        c = float(data["conf"][i])
        if c >= 0:
            confs.append(c)
    text = "\n".join(" ".join(words) for words in lines.values())
    conf = round(sum(confs) / len(confs), 1) if confs else None
    return text, conf


def process_pdf(path):
    try:
        doc = fitz.open(path)
    except Exception as e:
        raise ProcessingError(f"Corrupted or unreadable PDF: {e}")
    if doc.needs_pass:
        raise ProcessingError("PDF is password protected")

    pages, warnings, ocr_pages = [], [], 0
    for i in range(doc.page_count):
        try:
            page = doc[i]
            text = page.get_text("text") or ""
            method, conf = "text", None
            if len(text.strip()) < MIN_TEXT_CHARS:  
                pix = page.get_pixmap(dpi=OCR_DPI)
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                text, conf = ocr_image(img)
                method = "ocr"
                ocr_pages += 1
                if conf is not None and conf < LOW_CONF:
                    warnings.append(f"page {i + 1}: low OCR confidence ({conf})")
            pages.append({"page": i + 1, "text": text, "method": method, "confidence": conf})
        except Exception as e: 
            warnings.append(f"page {i + 1}: could not be read ({e})")
    if not pages:
        raise ProcessingError("No pages could be read from PDF")
    return pages, warnings, {"type": "pdf", "page_count": doc.page_count, "ocr_pages": ocr_pages}


def process_image(path):
    try:
        img = Image.open(path)
    except (UnidentifiedImageError, OSError) as e:
        raise ProcessingError(f"Corrupted or unreadable image: {e}")
    pages, warnings = [], []
    for i, frame in enumerate(ImageSequence.Iterator(img)):  
        try:
            text, conf = ocr_image(frame.copy())
            pages.append({"page": i + 1, "text": text, "method": "ocr", "confidence": conf})
            if conf is not None and conf < LOW_CONF:
                warnings.append(f"page {i + 1}: low OCR confidence ({conf})")
        except Exception as e:
            warnings.append(f"page {i + 1}: could not be read ({e})")
    if not pages:
        raise ProcessingError("No readable image frames")
    return pages, warnings, {"type": "image", "page_count": len(pages), "ocr_pages": len(pages)}


def _read_csv(path):
    rows = None
    for enc in ("utf-8-sig", "latin-1"):
        try:
            with open(path, newline="", encoding=enc) as fh:
                sample = fh.read(4096)
                fh.seek(0)
                try:
                    dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
                except csv.Error:
                    dialect = csv.excel
                rows = list(csv.reader(fh, dialect))
            break
        except UnicodeDecodeError:
            continue
    if rows is None:
        raise ProcessingError("Could not decode CSV")
    width = max((len(r) for r in rows), default=0)
    data = [[(c.strip() or None) for c in r] + [None] * (width - len(r)) for r in rows]
    return {"csv": pd.DataFrame(data, dtype=object)}

def process_spreadsheet(path):
    ext = os.path.splitext(path)[1].lower()
    try:
        if ext == ".csv":
            sheets = _read_csv(path)
        else:
            sheets = pd.read_excel(path, sheet_name=None, dtype=str, header=None,
                                   engine="openpyxl" if ext == ".xlsx" else "xlrd")
    except ProcessingError:
        raise
    except Exception as e:
        raise ProcessingError(f"Corrupted or unreadable spreadsheet: {e}")

    pages, warnings = [], []
    for name, df in sheets.items():
        df = df.dropna(how="all").dropna(axis=1, how="all").fillna("")
        if df.empty:
            warnings.append(f"sheet '{name}' is empty")
            continue
        lines = [" | ".join(str(c).strip() for c in row) for row in df.itertuples(index=False)]
        pages.append({"page": len(pages) + 1, "text": f"Sheet: {name}\n" + "\n".join(lines),
                      "method": "spreadsheet", "confidence": None})
    if not pages:
        raise ProcessingError("Spreadsheet contains no data")
    return pages, warnings, {"type": "spreadsheet", "page_count": len(pages),
                             "sheets": [p["text"].split("\n", 1)[0][7:] for p in pages], "ocr_pages": 0}


HANDLERS = {
    ".pdf": process_pdf,
    ".jpg": process_image, ".jpeg": process_image, ".png": process_image,
    ".tif": process_image, ".tiff": process_image,
    ".xlsx": process_spreadsheet, ".xls": process_spreadsheet, ".csv": process_spreadsheet,
}


def process_file(path: str) -> dict:
    ext = os.path.splitext(path)[1].lower()
    handler = HANDLERS.get(ext)
    if handler is None:
        raise ProcessingError(f"Unsupported file type: {ext or 'unknown'}")
    if not os.path.exists(path) or os.path.getsize(path) == 0:
        raise ProcessingError("File is missing or empty")
    pages, warnings, meta = handler(path)
    return {"pages": pages, "warnings": warnings, "meta": meta}