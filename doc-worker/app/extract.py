import io
import re
import zipfile
from datetime import date
from decimal import Decimal, InvalidOperation

import openpyxl
from defusedxml import ElementTree



def proposal(
    line, number, seller, serial, day, quantity, unit, description, locator, score=1
):
    flags = []
    try:
        value = Decimal(str(quantity).replace(",", "."))
        if not value.is_finite() or abs(value) > 10**14:
            raise ValueError
        quantity = format(value, "f")
    except (ValueError, InvalidOperation):
        flags.append("QUANTITY")
        quantity = ""
    unit = str(unit or "").strip()
    category = {
        "kwh": "GRID",
        "mwh": "GRID",
        "l": "DO",
        "lít": "DO",
        "tấn-km": "FREIGHT",
        "tkm": "FREIGHT",
    }.get(unit.lower(), "")
    if category == "DO" and not re.search(r"\bdo\b|diesel", str(description), re.I):
        category = ""
    for gas in ("R22", "R32", "R134A", "R410A"):
        if gas in str(description).upper():
            category = gas
    if not category:
        flags.append("UNKNOWN_UNIT")
    if score < 0.95:
        flags.append("LOW_CONFIDENCE")
    if not all([number, seller, serial, day]):
        flags.append("MISSING_KEY")
    return dict(
        line=str(line),
        number=str(number or ""),
        seller=str(seller or ""),
        serial=str(serial or ""),
        day=str(day or "")[:10],
        quantity=quantity,
        unit=unit,
        description=str(description or ""),
        category=category,
        locator=locator,
        confidence=round(max(0, min(score, 1)), 4),
        flags=flags,
    )


def xml(data):
    root = ElementTree.fromstring(data, forbid_dtd=True)
    for item in root.iter():
        item.tag = item.tag.split("}")[-1]

    def get(key):
        return (root.findtext(".//" + key) or "").strip()

    if root.find(".//TTHDLQuan") is not None:
        raise ValueError("Correction requires reconciliation")
    lines = []
    for index, item in enumerate(root.findall(".//DSHHDVu/HHDVu"), 1):
        locator = {"type": "XML", "xpath": f"//DSHHDVu/HHDVu[{index}]/SLuong"}
        row = proposal(
            index,
            get("SHDon"),
            get("NBan/MST"),
            get("KHHDon"),
            get("NLap"),
            item.findtext("SLuong"),
            item.findtext("DVTinh"),
            item.findtext("THHDVu"),
            locator,
        )
        row["flags"].append("SIGNATURE_UNVERIFIED")
        lines.append(row)
    return lines


def workbook(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if sum(z.file_size for z in archive.infolist()) > 30_000_000 or any(
            "vbaproject" in z.lower() for z in archive.namelist()
        ):
            raise ValueError("Unsafe workbook")
    book = openpyxl.load_workbook(
        io.BytesIO(data), read_only=True, data_only=False, keep_links=False
    )
    rows = []
    for sheet in book:
        if (sheet.max_row or 0) > 2001 or (sheet.max_column or 0) > 30:
            raise ValueError("Sheet size")
        for i, row in enumerate(
            sheet.iter_rows(min_row=2, max_col=7, values_only=True), 2
        ):
            if not any(row):
                continue
            if any(str(cell).startswith("=") for cell in row):
                raise ValueError("Formula")
            rows.append(
                proposal(
                    f"{sheet.title}:{i}",
                    *row,
                    {"type": "XLSX", "sheet": sheet.title, "cell": f"E{i}"},
                )
            )
    return rows


def ocr(image):
    import pytesseract
    result = pytesseract.image_to_data(
        image, lang="vie+eng", output_type=pytesseract.Output.DICT, timeout=25
    )
    words = []
    for i, text in enumerate(result["text"]):
        if text.strip():
            x, y, w, h = [result[k][i] for k in ("left", "top", "width", "height")]
            words.append(
                (
                    x / image.width,
                    y / image.height,
                    (x + w) / image.width,
                    (y + h) / image.height,
                    text,
                    float(result["conf"][i]) / 100,
                )
            )
    return words


def read_page(words, page, kind, rotation):
    text = " ".join(w[4] for w in words)

    def field(pattern):
        m = re.search(pattern, text, re.I)
        return m[1] if m else ""

    number = field(r"(?:Số HĐ|Invoice|Số hóa đơn)\s*:?\s*([\w-]+)")
    seller = field(r"(?:MST|Mã số thuế)\s*:?\s*([\w-]+)")
    serial = field(r"(?:Ký hiệu|Serial)\s*:?\s*([\w-]+)")
    day = field(r"(\d{4}-\d\d-\d\d)")
    if not day:
        day = "-".join(reversed(field(r"(\d\d/\d\d/\d{4})").split("/")))
    matches = []
    for i, word in enumerate(words[:-1]):
        if re.fullmatch(r"[\d.,]+", word[4]) and re.fullmatch(
            r"kwh|mwh|l|lít|kg", words[i + 1][4], re.I
        ):
            matches.append((word, words[i + 1]))
    if not matches:
        return None
    word, unit = matches[-1]
    raw = word[4]
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", raw):
        raw = raw.replace(".", "")
    locator = {
        "type": kind,
        "page": page,
        "rotation": rotation,
        "bounding_box": list(word[:4]),
        "raw": word[4],
    }
    row = proposal(
        1,
        number,
        seller,
        serial,
        day,
        raw,
        unit[4],
        text[:500],
        locator,
        min(word[5], unit[5]),
    )
    if len(matches) > 1:
        row["flags"].append("CHECK_TOTAL")
    return row


def extract(data, media):
    if media == "application/xml":
        rows = xml(data)
    elif "spreadsheet" in media:
        rows = workbook(data)
    elif media == "application/pdf":
        rows = []
        import pymupdf
        from PIL import Image
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            if len(doc) > 30 or doc.needs_pass:
                raise ValueError("Page limit")
            for page in doc:
                box = page.cropbox
                words = [
                    (x / box.width, y / box.height, r / box.width, b / box.height, t, 1)
                    for x, y, r, b, t, *_ in page.get_text("words", sort=True)
                ]
                if not words:
                    if box.width * box.height > 3_000_000:
                        raise ValueError("Page too large")
                    page.set_rotation(0)
                    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
                    words = ocr(
                        Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                    )
                row = read_page(words, page.number + 1, "PDF", page.rotation)
                if row:
                    rows.append(row)
        if len(rows) > 1:
            raise ValueError("Multiple totals require reconciliation")
    else:
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = 18000000
        image = Image.open(io.BytesIO(data))
        rows = [read_page(ocr(image), 1, "IMAGE", 0)]
    if not rows or not all(rows) or len(rows) > 2000:
        raise ValueError("Unsupported template")
    return rows
