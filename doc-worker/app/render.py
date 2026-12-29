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

from docx import Document
from docx.shared import Pt, RGBColor, Mm
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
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


def sections(source, report):
    p = source["profile"]
    factors = sorted({e["factor"]["source_citation"] for e in report["entries"]})
    return [
        (
            "I. Thông tin cơ sở",
            [
                ("Tổ chức", source["organization"]),
                ("Cơ sở", source["facility"]),
                ("Lĩnh vực", source["sector"]),
                ("Mã số thuế", p.get("tax", "Dữ liệu thử")),
                ("Địa chỉ", p.get("address", "Chưa khai báo")),
                ("Đại diện", p.get("representative", "Chưa khai báo")),
            ],
        ),
        (
            "II. Hoạt động và ranh giới kiểm kê",
            [
                ("Kỳ kiểm kê", source["start"] + " đến trước " + source["end"]),
                ("Ranh giới", p.get("boundary", source["facility"] + " · dữ liệu hoạt động đã xác nhận")),
                (
                    "Nguồn đã kê khai",
                    ", ".join(sorted({r["category"] for r in source["rows"]})),
                ),
                ("Hạ tầng và bể hấp thụ", p.get("infrastructure", "Cần người phụ trách xác nhận")),
                ("Giới hạn", inventory_label(source)),
                ("Căn cứ hệ số", " / ".join(factors)),
                ("Bộ hệ số", p.get("edition", "Xem từng bút toán")),
                ("Vận tải thuê ngoài", p.get("freightBasis") or "Không áp dụng"),
                ("Căn cứ thay thế điện lưới", p.get("gridReason") or "Không áp dụng"),
            ],
        ),
        (
            "III. Kết quả kiểm kê khí nhà kính",
            [
                (
                    "Phương pháp",
                    "Dữ liệu chứng từ × hệ số theo thời gian · "
                    + source["profile"]["gwp"],
                ),
                (
                    "Chất lượng và độ không chắc chắn",
                    ", ".join(report["warnings"]) or "Xem sổ chi tiết",
                ),
                *[("Phạm vi " + str(s) + " (tCO₂e)", sum(Decimal(str(e["tco2e"])) for e in report["entries"] if e["scope"] == s)) for s in sorted({e["scope"] for e in report["entries"]})],
                *[(k, Decimal(str(v))) for k, v in report["totals"].items()],
                ("Tổng đã tính (tCO₂e)", Decimal(str(report["total"]))),
            ],
        ),
    ]


def word(payload):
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
    text.font.color.rgb = RGBColor.from_string("096853")
    doc.add_heading("Kết quả kiểm kê khí nhà kính năm " + source["start"][:4], 0)
    for heading, rows in sections(source, report):
        doc.add_heading(heading, level=2)
        table = doc.add_table(rows=0, cols=2)
        table.style = "Light Shading Accent 1"
        for label, value in rows:
            a, b = table.add_row().cells
            a.text = label
            b.text = str(value)
    doc.add_paragraph(
        "ĐẠI DIỆN CƠ SỞ                                      (Ký, ghi rõ họ tên)"
    )
    doc.add_page_break()
    doc.add_heading("Phụ lục số liệu hoạt động", 1)
    table = doc.add_table(rows=0, cols=4)
    table.style = "Light Shading Accent 1"
    for row in activities(source):
        for cell, value in zip(table.add_row().cells, row[:4]):
            cell.text = str(value)
    doc.add_page_break()
    doc.add_heading("Đối chiếu theo tháng · tCO₂e", 1)
    doc.add_paragraph("Phân bổ theo ngày trong khoảng hiệu lực của từng bút toán. Các tháng không có bút toán được bỏ trống.")
    months = doc.add_table(rows=0, cols=5)
    months.style = "Light Shading Accent 1"
    for row in monthly(report):
        for cell, v in zip(months.add_row().cells, row):
            cell.text = str(v)
    doc.add_paragraph("Mã lần khóa · " + payload["run"])
    doc.add_paragraph("SHA-256 · " + payload["checksum"])
    output = io.BytesIO()
    doc.save(output)
    return output.getvalue()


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

    def sheet(title, rows):
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append([safe(c) for c in row])
        for idx, col in enumerate(ws.columns, 1):
            ws.column_dimensions[get_column_letter(idx)].width = min(
                58, max(14, max(len(str(c.value)) + 4 for c in col))
            )
            for c in col:
                c.alignment = Alignment(wrap_text=True, vertical="center")
                if c.row == 1 or (
                    isinstance(ws.cell(c.row, 1).value, str)
                    and ws.cell(c.row, 1).value.startswith(("I. ", "II. ", "III. "))
                ):
                    c.fill = PatternFill("solid", fgColor="12574B")
                    c.font = Font(bold=True, color="FFFFFF")
        ws.freeze_panes = "A2"
        ws.sheet_view.showGridLines = False
        ws.print_title_rows = "1:1"
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.orientation = "landscape" if ws.max_column > 5 else "portrait"
        ws.page_setup.paperSize = ws.PAPERSIZE_A4
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.oddFooter.left.text = "CarbonLedger VN · Dự thảo"
        ws.oddFooter.right.text = "Trang &P / &N"
        ws.row_dimensions[1].height = 32
        if title not in ("Mẫu 06", "Thông tin"):
            ws.auto_filter.ref = ws.dimensions
        for row in ws.iter_rows():
            lines = 1
            for c in row:
                width = ws.column_dimensions[c.column_letter].width
                lines = max(lines, 1 + int(len(str(c.value)) * 1.18 / max(width-2,1)))
                if c.row != 1 and not c.font.bold:
                    c.font = Font(name="Arial", size=11, color="18364E")
                if c.data_type == "n" and c.value is not None:
                    c.number_format = '#,##0.############'
            ws.row_dimensions[row[0].row].height = max(26 if row[0].row > 1 else 32, lines*17)

    if cbam:
        rows = [
            [
                "CN",
                "Sản phẩm",
                "Tuyến",
                "Sản lượng (t)",
                "Tỷ lệ",
                "Trực tiếp (tCO₂e)",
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
                ["Lần khóa", payload["run"]],
                ["Checksum", payload["checksum"]],
            ],
        )
    else:
        summary = [["Mẫu 06 · DỰ THẢO", inventory_label(source)]]
        for heading, lines in sections(source, report):
            summary.append([heading, ""])
            summary.extend(lines)
        summary.extend(
            [["Lần khóa", payload["run"]], ["Checksum", payload["checksum"]]]
        )
        sheet("Mẫu 06", summary)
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
    if kind == "VN06_DOCX":
        data = word(payload)
    elif kind in ("VN06_XLSX", "CBAM_XLSX"):
        data = excel(payload, kind == "CBAM_XLSX")
    else:
        data = pack(payload, fetch)
    return {"data": base64.b64encode(data).decode(), "hash": digest(data)}
