import base64
import csv
import hashlib
import hmac
import io
import json
import os
import zipfile
from datetime import date
from decimal import Decimal, localcontext

from .forms import heading as form_heading, reduction_sections
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Mm
from openpyxl import Workbook
from openpyxl.styles import Font, Border, Side, Alignment
from openpyxl.utils import get_column_letter


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def table_csv(rows):
    buf = io.StringIO()
    writer = csv.writer(buf)
    for row in rows:
        writer.writerow([safe(cell) for cell in row])
    return buf.getvalue().encode("utf-8-sig")


def inventory_label(source):
    if source["profile"].get("mode") != "BUSINESS":
        return "DỮ LIỆU THỬ"
    year = source["profile"].get("gridYear")
    if year and str(year) != source["start"][:4]:
        return f"NỘI BỘ · HỆ SỐ ĐIỆN THAY THẾ NĂM {year} · CHƯA THẨM ĐỊNH"
    return "NỘI BỘ · CHƯA THẨM ĐỊNH"


def breakdown(report):
    rows = {}
    for entry in report["entries"]:
        key = (int(entry["scope"]), entry["factor"]["source_code"], entry["factor"]["gas"])
        rows[key] = rows.get(key, Decimal(0)) + Decimal(str(entry["tco2e"]))
    for (scope, source, gas), total in sorted(rows.items()):
        yield [scope, source, gas, total]


def monthly(report):
    values = {}
    with localcontext() as ctx:
        ctx.prec = 46
        for e in report["entries"]:
            start, end = date.fromisoformat(e["start"]), date.fromisoformat(e["end"])
            value = Decimal(str(e["tco2e"]))
            day, cumulative = start, Decimal(0)
            while day < end:
                boundary = min(date(day.year + day.month // 12, day.month % 12 + 1, 1), end)
                next_total = value if boundary == end else (
                    value * (boundary - start).days / (end - start).days
                ).quantize(Decimal("1e-12"))
                month = day.strftime("%Y-%m")
                amounts = values.setdefault(month, [Decimal(0)]*3)
                amounts[int(e["scope"])-1] += next_total - cumulative
                day, cumulative = boundary, next_total
    yield ["Tháng", "Scope 1", "Scope 2", "Scope 3", "Tổng tCO₂e"]
    for month, amounts in sorted(values.items()):
        yield [month, *amounts, sum(amounts)]


MISSING = "Chưa khai báo · cơ sở bổ sung trước khi nộp"
FORM_SOURCE = "Mẫu số 06, Phụ lục II Nghị định 06/2022/NĐ-CP, đối chiếu Văn bản hợp nhất 112/2026/VBHN-NĐ-BNNMT."
DRAFT = "DỰ THẢO · CHƯA PHÊ DUYỆT ĐỂ NỘP"


def notes(report):
    """Warning codes of a sealed run, as sentences a reader of the report understands."""
    texts = []
    for code in report["warnings"]:
        head, _, rest = code.partition(" ")
        if head == "GRID_PROXY":
            texts.append("Hệ số điện lưới lấy của năm khác năm kiểm kê")
        elif head == "ESTIMATED":
            texts.append("Số liệu ước tính tại hóa đơn " + rest)
        elif head.startswith("SPIKE_"):
            texts.append(
                "Lượng " + head[6:] + " tháng " + rest + " hơn 2,5 lần trung bình ba tháng trước"
            )
        elif head == "UNCERTAINTY_UNKNOWN":
            texts.append("Chưa đánh giá độ không chắc chắn của số liệu hoạt động")
        else:
            texts.append(code)
    return texts


def used_quantities(source, report):
    """Quantity inside the period per source and unit, taken once per activity segment."""
    rows = {r["id"]: r for r in source["rows"]}
    segments = {
        (e["activity"], e["start"], e["end"]): Decimal(str(e["quantity"]))
        for e in report["entries"]
    }
    totals = {}
    with localcontext() as ctx:
        ctx.prec = 46
        for (activity, _, _), quantity in segments.items():
            key = (rows[activity]["category"], rows[activity]["unit"])
            totals[key] = totals.get(key, Decimal(0)) + quantity
        return "; ".join(
            f"{category}: {format(total.normalize(), 'f')} {unit}"
            for (category, unit), total in sorted(totals.items())
        )


def sections(source, report, *, spreadsheet=False, fields=None):
    """Headings and numbering follow Mẫu số 06, Phụ lục II, Nghị định 06/2022/NĐ-CP."""
    fields = fields or {}
    p = dict(source["profile"])
    for key in ("address", "representative", "registration", "industry", "dataSystem", "sinks", "boundary", "infrastructure"):
        if fields.get(key):
            p[key] = fields[key]
    rows = source["rows"]
    known = sum(row.get("uncertainty") is not None for row in rows)
    coverage = f"{known}/{len(rows)} hoạt động có thông tin sai số."
    estimates = sum(row.get("quality") == "ESTIMATED" for row in rows)
    methods = sorted({(e["factor"]["source_code"], e["factor"]["gas"], e["formula"]) for e in report["entries"]})
    factors = sorted({e["factor"]["source_citation"] for e in report["entries"]})
    found = sorted({r["category"] for r in source["rows"]})
    expected = sorted(p.get("expected") or [])
    missing = sorted(set(expected) - set(found))
    remarks = notes(report)
    warnings_text = ("Xem trang Cảnh báo (" + str(len(remarks)) + " dòng)" if spreadsheet and remarks
                     else "; ".join(remarks))
    return [
        (
            "I. Thông tin của cơ sở phải thực hiện kiểm kê khí nhà kính",
            [
                ("1. Tên cơ sở", source["facility"]),
                ("Tổ chức", source["organization"]),
                ("Địa chỉ", p.get("address") or MISSING),
                ("Mã số thuế", p.get("tax") or ("Dữ liệu thử" if p.get("mode") == "TEST_ONLY" else MISSING)),
                ("Giấy phép kinh doanh (số, ngày cấp, nơi cấp)", p.get("registration") or MISSING),
                ("2. Người đại diện theo pháp luật", p.get("representative") or MISSING),
                ("3. Lĩnh vực hoạt động sản xuất, kinh doanh", p.get("industry") or source["sector"]),
            ],
        ),
        (
            "II. Thông tin về hoạt động sản xuất kinh doanh và số liệu hoạt động của cơ sở",
            [
                ("Kỳ kiểm kê", source["start"] + " đến trước " + source["end"]),
                ("1. Ranh giới và phạm vi hoạt động", p.get("boundary") or MISSING),
                ("2. Cơ sở hạ tầng, công nghệ và hoạt động", p.get("infrastructure") or MISSING),
                ("3. Nguồn phát thải", ", ".join(found)),
                ("Bể hấp thụ khí nhà kính", p.get("sinks") or "Phần mềm không tính hấp thụ · cơ sở mô tả nếu có"),
                (
                    "4. Hệ thống thông tin, dữ liệu",
                    "Chứng từ lưu mã hóa trong CarbonLedger VN; từng dòng được người phụ trách xác nhận; "
                    "kỳ khóa kèm mã SHA-256. Hệ thống đo đạc và dữ liệu riêng của cơ sở: " + (p.get("dataSystem") or MISSING.lower()),
                ),
                ("Nguyên nhân hạn chế trong kiểm kê", fields.get("limits") or MISSING),
                ("Đối chiếu nguồn mở rộng và phạm vi 3", fields.get("reconcile") or MISSING),
                ("Cảnh báo của sổ", warnings_text or "Chưa ghi nhận"),
                ("Trạng thái hồ sơ", inventory_label(source)),
            ],
        ),
        (
            "III. Kết quả thực hiện kiểm kê phát thải khí nhà kính",
            [
                (
                    "1. Phương pháp kiểm kê",
                    "Số liệu hoạt động từ chứng từ × hệ số phát thải theo thời gian hiệu lực · GWP "
                    + p["gwp"],
                ),
                ("Thu thập số liệu theo nguồn", fields.get("collection") or MISSING),
                ("Phương pháp và căn cứ lựa chọn hệ số, GWP", fields.get("method") or MISSING),
                *[(f"{category} · {gas}", formula) for category, gas, formula in methods],
                ("Căn cứ hệ số", " / ".join(factors)),
                ("Bộ hệ số", p.get("edition") or "Xem từng bút toán"),
                ("Vận tải thuê ngoài", p.get("freightBasis") or "Không áp dụng"),
                ("Căn cứ thay thế điện lưới", p.get("gridReason") or "Không áp dụng"),
                ("2. Số liệu hoạt động trong kỳ", used_quantities(source, report)),
                ("3. Kết quả kiểm kê", "Đơn vị: tấn CO₂ tương đương"),
                *[("Phạm vi " + str(s) + " (tCO₂e)", sum(Decimal(str(e["tco2e"])) for e in report["entries"] if e["scope"] == s)) for s in sorted({e["scope"] for e in report["entries"]})],
                *[(k, Decimal(str(v))) for k, v in report["totals"].items()],
                ("Tổng đã tính (tCO₂e)", Decimal(str(report["total"]))),
                (
                    "4. Độ tin cậy, tính đầy đủ",
                    "Nguồn cần theo dõi: " + (", ".join(expected) or "chưa khai báo")
                    + ". Nguồn chưa có số liệu: " + (", ".join(missing) or "không có")
                    + ". Chưa được thẩm định độc lập.",
                ),
                ("Kiểm soát chất lượng", fields.get("quality") or MISSING),
                ("Mức bao phủ", coverage + f" Có {estimates} hoạt động ước tính."),
                ("Độ không chắc chắn của kết quả và độ tin cậy", fields.get("assessment") or MISSING),
                ("Thay đổi ranh giới, phương pháp và tính lại kỳ trước", fields.get("changes") or MISSING),
            ],
        ),
    ]


def report_sections(payload, spreadsheet=False):
    form = payload.get("form", {})
    fields = form.get("fields", {})
    code = form.get("code")
    snapshot = payload["snapshot"]
    current = sections(snapshot["input"], snapshot["report"], spreadsheet=spreadsheet, fields=fields)
    if code in ("PLAN", "RESULT"):
        return reduction_sections(payload, current, MISSING)
    if code != "PAIR":
        return current

    prior = payload["prior"]["snapshot"]
    older_fields = {key.removeprefix("prior_"): value for key, value in fields.items() if key.startswith("prior_")}
    older = sections(prior["input"], prior["report"], fields=older_fields)
    output = []
    for data, parts in ((prior, older), (snapshot, current)):
        year = data["input"]["start"][:4]
        output.extend((f"Năm {year} · {name}", values) for name, values in parts)
    return output


def reference(payload):
    number = form_heading(payload)[0]
    if number == "Mẫu số 06":
        return FORM_SOURCE
    return number + " · Nghị định 06/2022/NĐ-CP, đối chiếu Văn bản hợp nhất 112/2026/VBHN-NĐ-BNNMT."


def draft_status(payload):
    form = payload.get("form")
    label = inventory_label(payload["snapshot"]["input"])
    if form:
        label += f" · v{form['revision']}"
        if form.get("missing"):
            label += f" · Còn thiếu {len(form['missing'])} mục"
    return DRAFT + " · " + label


def word(payload):
    if payload.get("template") == "vn1":
        return legacy_word(payload)
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    doc = Document()
    form_number, issuer, caption, subject, sign = form_heading(payload)
    doc.core_properties.title = f"Dự thảo {form_number} — {subject}"
    doc.core_properties.author = "CarbonLedger VN"
    section = doc.sections[0]
    section.page_height, section.page_width = Mm(297), Mm(210)
    section.left_margin, section.right_margin = Mm(31), Mm(18)
    section.top_margin, section.bottom_margin = Mm(21), Mm(21)
    section.header_distance = section.footer_distance = Mm(9)
    for name, size in (("Normal", 13), ("Heading 1", 13), ("Heading 2", 13), ("Footer", 10)):
        style = doc.styles[name]
        style.font.name = "Times New Roman"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(0, 0, 0)
        fonts = style.element.get_or_add_rPr().rFonts
        for attribute in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
            fonts.attrib.pop(qn("w:" + attribute), None)
        style.paragraph_format.space_after = Pt(5)
        style.paragraph_format.space_before = Pt(0)
        style.paragraph_format.line_spacing = 1.14
    section.different_first_page_header_footer = True
    header = section.header.paragraphs[0]
    header.style = "Normal"
    header.alignment = WD_ALIGN_PARAGRAPH.CENTER
    page = OxmlElement("w:fldSimple")
    page.set(qn("w:instr"), "PAGE")
    header._p.append(page)
    badge = "DỮ LIỆU THỬ · " if source["profile"].get("mode") != "BUSINESS" else ""
    for part in (section.footer, section.first_page_footer):
        footer = part.paragraphs[0]
        footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
        footer.add_run(badge + DRAFT)

    number = doc.add_paragraph(form_number)
    number.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    number.runs[0].bold = True
    number.paragraph_format.keep_with_next = True
    identity = doc.add_table(rows=1, cols=2)
    identity.autofit = False
    identity.columns[0].width, identity.columns[1].width = Mm(58), Mm(103)
    identity.cell(0, 0).width, identity.cell(0, 1).width = Mm(58), Mm(103)
    for index, lines in enumerate(((issuer.upper(),), (
        "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
        "Độc lập - Tự do - Hạnh phúc",
    ))):
        cell = identity.cell(0, index)
        for line_number, line in enumerate(lines):
            par = cell.paragraphs[0] if line_number == 0 else cell.add_paragraph()
            par.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = par.add_run(line)
            run.bold = True
            if index == 1 and line_number == 0:
                run.font.size = Pt(12)
        rule = cell.add_paragraph()
        rule.alignment = WD_ALIGN_PARAGRAPH.CENTER
        rule.add_run("────────────")
    title = doc.add_paragraph(caption)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.space_before = Pt(10)
    title.paragraph_format.keep_with_next = True
    title.runs[0].bold = True
    title.runs[0].font.size = Pt(14)
    subtitle = doc.add_paragraph(subject)
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle.paragraph_format.keep_with_next = True
    subtitle.runs[0].bold = True
    note = doc.add_paragraph(draft_status(payload))
    note.alignment = WD_ALIGN_PARAGRAPH.CENTER
    note.runs[0].font.size = Pt(11)

    for heading, fields in report_sections(payload):
        doc.add_heading(heading, level=1)
        for label, value in fields:
            paragraph = doc.add_paragraph()
            paragraph.add_run(label + ": " + str(value))

    doc.paragraphs[-1].paragraph_format.keep_with_next = True
    signature = doc.add_paragraph(sign)
    signature.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    signature.paragraph_format.space_before = Pt(12)
    signature.paragraph_format.space_after = Pt(40)
    signature.paragraph_format.keep_with_next = True
    signature.runs[0].bold = True
    signer = doc.add_paragraph()
    signer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    if "prior" in payload:
        add_word_appendices(doc, payload["prior"])
    add_word_appendices(doc, payload)
    source_note = doc.add_paragraph(reference(payload))
    source_note.runs[0].font.size = Pt(10)
    output = io.BytesIO()
    doc.save(output)
    return output.getvalue()


def legacy_word(payload):
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    doc = Document()
    section = doc.sections[0]
    section.page_height, section.page_width = Mm(297), Mm(210)
    section.left_margin, section.right_margin = Mm(23), Mm(18)
    section.top_margin, section.bottom_margin = Mm(20), Mm(20)
    section.header.paragraphs[0].text = source["organization"] + "    /    " + source["facility"]
    section.footer.paragraphs[0].text = "CarbonLedger VN     •     Dự thảo     •     " + payload["run"]
    for name in ("Title", "Heading 1", "Heading 2"):
        doc.styles[name].font.name = "Arial"
    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal.font.size = Pt(10)
    text = doc.add_paragraph().add_run(
        "MẪU SỐ 06  /  PHỤ LỤC II      •      DỰ THẢO  /  " + inventory_label(source)
    )
    text.bold = True
    text.font.color.rgb = RGBColor.from_string("000000")
    for line in (
        source["facility"].upper(),
        "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
        "Độc lập - Tự do - Hạnh phúc",
    ):
        paragraph = doc.add_paragraph()
        paragraph.alignment = 1
        paragraph.add_run(line).bold = True
    doc.add_heading("BÁO CÁO", 0).alignment = 1
    doc.add_heading("Kết quả kiểm kê khí nhà kính cho năm " + source["start"][:4], 1).alignment = 1
    for heading, rows in sections(source, report):
        doc.add_heading(heading, level=2)
        table = doc.add_table(rows=0, cols=2)
        table.style = "Table Grid"
        for label, value in rows:
            a, b = table.add_row().cells
            a.text = label
            b.text = str(value)
    for line, bold in (("ĐẠI DIỆN CỦA CƠ SỞ", True), ("(Ký, ghi rõ họ tên, đóng dấu)", False)):
        paragraph = doc.add_paragraph()
        paragraph.alignment = 2
        paragraph.add_run(line).bold = bold
    add_word_appendices(doc, payload)
    output = io.BytesIO()
    doc.save(output)
    return output.getvalue()


def add_word_appendices(doc, payload):
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    doc.add_page_break()
    doc.add_heading("Phụ lục số liệu hoạt động · " + source["start"][:4], 1)
    legacy = payload.get("template") == "vn1"

    def annex_table(data, widths, precision_columns=()):
        table = doc.add_table(rows=0, cols=len(widths))
        table.style = "Table Grid"
        if not legacy:
            table.autofit = False
            for col, width in zip(table.columns, widths):
                col.width = Mm(width)
        for index, values in enumerate(data):
            row = table.add_row()
            if not index and not legacy:
                row._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
            for n, (cell, value) in enumerate(zip(row.cells, values)):
                if legacy:
                    cell.text = str(value)
                    continue
                cell.width = Mm(widths[n])
                if index and n in precision_columns and value is not None:
                    value = format(Decimal(str(value)), "f")
                    if "." in value:
                        value = value.rstrip("0").rstrip(".")
                par = cell.paragraphs[0]
                par.paragraph_format.space_before = Pt(1)
                par.paragraph_format.space_after = Pt(1)
                run = par.add_run(str(value))
                run.font.size = Pt(11)
                run.bold = index == 0

    annex_table((row[:4] for row in activities(source)), (48, 32, 55, 26), (2,))
    if legacy:
        doc.add_page_break()
    title = doc.add_heading("Đối chiếu theo tháng · tCO₂e", 1)
    if not legacy:
        title.paragraph_format.space_before = Pt(10)
    desc = doc.add_paragraph("Phân bổ theo ngày trong khoảng hiệu lực của từng bút toán. Các tháng không có bút toán được bỏ trống.")
    desc.paragraph_format.keep_with_next = True
    annex_table(monthly(report), (29, 33, 33, 33, 33), (1, 2, 3, 4))
    doc.add_paragraph("Mã lần khóa · " + payload["run"])
    doc.add_paragraph("SHA-256 · " + payload["checksum"])


def activities(source):
    yield [
        "Hóa đơn",
        "Nguồn",
        "Lượng",
        "Đơn vị",
        "Đầu kỳ",
        "Cuối kỳ loại trừ",
        "Activity ID",
        "Document ID",
        "SHA-256",
        "Vị trí",
        "Phiên bản",
    ]
    for item in source["rows"]:
        yield [
            item["number"],
            item["category"],
            Decimal(str(item["quantity"])),
            item["unit"],
            item["start"],
            item["end"],
            item["id"],
            item["document_id"],
            item["hash"],
            json.dumps(item["locator"]),
            item["revision"],
        ]


def entries(report):
    yield [
        "Chỉ tiêu",
        "Hoạt động",
        "Khí",
        "Hệ số",
        "Đơn vị EF",
        "GWP",
        "tCO₂e",
        "Công thức",
        "Mã hệ số", "Nguồn công bố", "Bộ hệ số", "Dấu vết bản ghi",
        "Đầu đoạn",
        "Cuối đoạn",
    ]
    for entry in report["entries"]:
        f = entry["factor"]
        yield [
            entry["line"],
            entry["activity"],
            f["gas"],
            Decimal(str(f["value"])),
            f["numerator"] + "/" + f["denominator"],
            entry["gwp"],
            Decimal(str(entry["tco2e"])),
            entry["formula"],
            f["id"], f["source_citation"], f["edition"], f["hash"],
            entry["start"],
            entry["end"],
        ]


def excel(payload, cbam=False):
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    wb = Workbook()
    wb.remove(wb.active)
    legacy = payload.get("template") == "vn1"

    def sheet(title, rows):
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append([safe(c) for c in row])
        line = Side(style="thin", color="000000")
        grid = Border(left=line, right=line, top=line, bottom=line)
        for idx, col in enumerate(ws.columns, 1):
            ws.column_dimensions[get_column_letter(idx)].width = min(
                58, max(14, max(len(str(c.value)) + 4 for c in col))
            )
            for c in col:
                c.border = grid
                c.alignment = Alignment(wrap_text=True, vertical="center")
                if c.row == 1 or (
                    isinstance(ws.cell(c.row, 1).value, str)
                    and ws.cell(c.row, 1).value.startswith(("I. ", "II. ", "III. ", "IV. ", "V. ", "VI. ", "Năm "))
                ):
                    c.font = Font(name="Times New Roman", size=12, bold=True, color="000000")
        ws.freeze_panes = "A2"
        ws.sheet_view.showGridLines = False
        ws.print_title_rows = "1:1"
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.orientation = "landscape" if ws.max_column > 5 else "portrait"
        ws.page_setup.paperSize = ws.PAPERSIZE_A4
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        margins = ws.page_margins
        margins.left, margins.right = 31 / 25.4, 18 / 25.4
        margins.top = margins.bottom = 21 / 25.4
        badge = "NỘI BỘ" if source["profile"].get("mode") == "BUSINESS" else "DỮ LIỆU THỬ"
        label = "CBAM · ĐỐI CHIẾU NỘI BỘ" if cbam else "DỰ THẢO"
        ws.HeaderFooter.differentFirst = True
        ws.oddHeader.center.text = "&P"
        ws.oddHeader.center.size = 13
        ws.oddHeader.center.font = "Times New Roman,Regular"
        for footer in (ws.firstFooter, ws.oddFooter):
            footer.center.text = f"{badge} · {label} · &A"
            footer.center.font = "Times New Roman,Regular"
        ws.row_dimensions[1].height = 32
        if not title.startswith("Mẫu ") and title != "Thông tin":
            ws.auto_filter.ref = ws.dimensions
        for row in ws.iter_rows():
            lines = 1
            for c in row:
                width = ws.column_dimensions[c.column_letter].width
                wrapped = sum(1 + int(len(part) * 1.18 / max(width-2,1)) for part in str(c.value).split("\n"))
                lines = max(lines, wrapped)
                if c.row != 1 and not c.font.bold:
                    c.font = Font(name="Times New Roman", size=12, color="000000")
                if c.data_type == "n" and c.value is not None:
                    c.number_format = '#,##0.############'
            ws.row_dimensions[row[0].row].height = max(26 if row[0].row > 1 else 32, min(405, lines*20))

    if cbam:
        rows = [
            [
                "CN",
                "Sản phẩm",
                "Tuyến",
                "Sản lượng (t)",
                "Tỷ lệ",
                "Trực tiếp mọi khí (tCO₂e)",
                "Tiền chất (t)",
                "SEE đầu vào",
                "SEE (tCO₂e/t)",
            ]
        ]
        for a in report["allocations"]:
            p = a["product"]
            rows.append(
                [
                    p["cn"],
                    p["code"],
                    p["route"],
                    *[
                        Decimal(str(v))
                        for v in [
                            p["output"],
                            p["ratio"],
                            a["attributed"],
                            p["precursor_mass"],
                            p["precursor_see"],
                            a["intensity"],
                        ]
                    ],
                ]
            )
        if len(rows) == 1:
            raise ValueError("Missing allocation")
        sheet("CBAM", rows)
        # Keep indirect figures separate from the frozen direct SEE.
        extra = [["Mã", "CN", "HS 6 số", "Trực tiếp (tCO₂e)", "Gián tiếp phân bổ (tCO₂e)", "Tiền chất (tCO₂e)", "Tổng tham khảo (tCO₂e/t)"]]
        indirect = sum((Decimal(str(e["tco2e"])) for e in report["entries"] if int(e["scope"]) == 2),Decimal(0))
        remaining = indirect
        for i,a in enumerate(report["allocations"]):
            p=a["product"]
            share=remaining if i+1==len(report["allocations"]) else (indirect*Decimal(str(p["ratio"]))).quantize(Decimal("1e-12"))
            remaining-=share
            precursor=Decimal(str(p["precursor_mass"]))*Decimal(str(p["precursor_see"]))
            direct=Decimal(str(a["attributed"]))
            extra.append([p["code"],p["cn"],p["cn"][:6],direct,share,precursor,(direct+share+precursor)/Decimal(str(p["output"]))])
        sheet("Cường độ tham khảo",extra)
        sheet(
            "Thông tin",
            [
                [inventory_label(source), "Bảng trao đổi · chỉ phát thải trực tiếp và tiền chất"],
                ["Phân bổ tham khảo", "Phạm vi 2 theo tỷ lệ sản phẩm. Không cộng Scope 3. Cần xác minh tuyến công nghệ và ranh giới trước khi sử dụng."],
                ["Không phải báo cáo CBAM", "Bảng đối chiếu nội bộ. Báo cáo phát thải của người vận hành phải theo Phụ lục IV Quy định thực hiện (EU) 2025/2547; dùng mẫu của Ủy ban châu Âu."],
                ["Khí trong phần trực tiếp", "Gồm mọi khí Phạm vi 1 (CO₂, CH₄, N₂O, môi chất lạnh). CBAM chỉ tính CO₂ với sắt thép, xi măng, hydro; thêm PFC với nhôm và N₂O với một số phân bón."],
                ["Phát thải gián tiếp", "CBAM không tính gián tiếp cho hàng thuộc Phụ lục II Quy định (EU) 2023/956, gồm sắt thép, nhôm và hydro."],
                ["Lần khóa", payload["run"]],
                ["Checksum", payload["checksum"]],
            ],
        )
    else:
        form_number, _, caption, subject, _ = form_heading(payload)
        tab = {"PLAN": "Mẫu 02 IV", "RESULT": "Mẫu 02 III"}.get(payload.get("form", {}).get("code"), "Mẫu 06")
        summary = [[form_number + " · DỰ THẢO", inventory_label(source)], [caption, subject]]
        if not legacy:
            summary.extend([
                ["Mục đích", "Bảng số liệu đối chiếu kèm dự thảo Word."],
                ["Căn cứ biểu mẫu", reference(payload)],
                ["Trạng thái", draft_status(payload)],
            ])
        for heading, lines in report_sections(payload, spreadsheet=True):
            summary.append([heading, ""])
            for label, value in lines:
                if isinstance(value, str):
                    value = " ".join(value.split())
                if isinstance(value, str) and len(value) > 640:
                    for index in range(0, len(value), 640):
                        summary.append([label if not index else "Tiếp theo", value[index:index + 640]])
                else:
                    summary.append([label, value])
        summary.extend(
            [["Lần khóa", payload["run"]], ["Checksum", payload["checksum"]]]
        )
        if "prior" in payload:
            prior = payload["prior"]
            previous = prior["snapshot"]
            year = previous["input"]["start"][:4]
            summary.extend([["Lần khóa " + year, prior["run"]], ["Checksum " + year, prior["checksum"]]])
        sheet(tab, summary)
        if "prior" in payload:
            sheet("Hoạt động " + year, activities(previous["input"]))
            sheet("Bút toán " + year, entries(previous["report"]))
            sheet("Theo tháng " + year, monthly(previous["report"]))
        if report["warnings"]:
            sheet("Cảnh báo", [["STT", "Nội dung cần kiểm tra"],
                  *[[i, text] for i, text in enumerate(notes(report), 1)]])
        sheet("Hoạt động", activities(source))
        sheet("Bút toán", entries(report))
        sheet("Theo tháng",monthly(report))
        sheet("Phạm vi", [["Phạm vi","Nguồn","Khí","tCO₂e"], *breakdown(report)])
        sheet("Kiểm soát", [["Hóa đơn","Chất lượng","Sai số (%)","Căn cứ khai báo","Quyết định","Mã chứng từ"],
            *[[r["number"],r["quality"],r.get("uncertainty"),r["inputs"].get("Basis"),r.get("decision"),r["document_id"]] for r in source["rows"]]])
    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def pack(payload, fetch):
    source = payload["snapshot"]["input"]
    report = payload["snapshot"]["report"]
    output = io.BytesIO()
    files = {}
    documents = {}
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:

        def put(path, data):
            files[path] = digest(data)
            archive.writestr(path, data)

        put("snapshot.json", encode(payload["snapshot"]))
        put("lines.csv", table_csv([["line", "tCO2e"], *report["totals"].items()]))
        put("entries.csv", table_csv(entries(report)))
        put("activities.csv", table_csv(activities(source)))
        put("factors.json", encode(source["factors"]))
        put("locators.json", encode({r["id"]: r["locator"] for r in source["rows"]}))
        put(
            "approvals.json",
            encode(
                [
                    {
                        k: r[k]
                        for k in [
                            "id",
                            "author_id",
                            "reviewer_id",
                            "approved",
                            "reason",
                            "decision",
                        ]
                    }
                    for r in source["rows"]
                    if r["requires_approval"]
                ]
            ),
        )
        put("VN06.docx", word(payload))
        put("VN06.xlsx", excel(payload))
        if report["allocations"]:
            put("CBAM.xlsx", excel(payload, True))
        for row in source["rows"]:
            doc = row["document_id"]
            if doc in documents:
                continue
            data = fetch(doc)
            if digest(data) != row["hash"]:
                raise ValueError("HASH_MISMATCH")
            path = (
                "evidence/" + row["hash"] + "." + row["filename"].split(".")[-1].lower()
            )
            documents[doc] = path
            put(path, data)
            if output.tell() > 64000000:
                raise ValueError("Pack size limit")
        manifest = encode(
            dict(
                run=payload["run"],
                checksum=payload["checksum"],
                documents=documents,
                files=files,
            )
        )
        archive.writestr("manifest.json", manifest)
        signature = hmac.new(
            os.environ["PACK_KEY"].encode(), manifest, "sha256"
        ).hexdigest()
        archive.writestr("manifest.hmac", signature)
    return output.getvalue()


def render(payload, fetch):
    kind = payload["kind"]
    payload = {**payload, "template": payload.get("template", "vn1")}
    if kind in ("VN06_DOCX", "FORM_DOCX"):
        data = word(payload)
    elif kind in ("VN06_XLSX", "FORM_XLSX", "CBAM_XLSX"):
        data = excel(payload, kind == "CBAM_XLSX")
    else:
        data = pack(payload, fetch)
    return {"data": base64.b64encode(data).decode(), "hash": digest(data)}
