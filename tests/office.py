import json,io,sys
from pathlib import Path
from decimal import Decimal
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from openpyxl import load_workbook
sys.path.insert(0,"doc-worker")
from app.render import word,excel,monthly,notes,safe
with ZipFile("fixtures/generated/qa/EVIDENCE_ZIP.zip") as z:
    snapshot=json.loads(z.read("snapshot.json"),parse_float=str)
p={"snapshot":snapshot,"run":"QA-01","checksum":"QA-HASH"}
rows=list(monthly(snapshot["report"]))[1:]
assert len(rows)==12 and sum(r[4] for r in rows)==Decimal(snapshot["report"]["total"])
assert safe("=TEST")=="'=TEST"
book=load_workbook(io.BytesIO(excel(p)))
assert {"Theo tháng","Kiểm soát","Phạm vi"}.issubset(book.sheetnames)
assert all(s.page_setup.fitToWidth==1 for s in book)
with ZipFile(io.BytesIO(word(p))) as z:
    assert "Đối chiếu theo tháng" in z.read("word/document.xml").decode()
print("PASS phase 9: 12 period totals, A4 workbook, Word reconciliation, safe text")

with ZipFile(io.BytesIO(word(p))) as z:
    text="".join(ET.fromstring(z.read("word/document.xml")).itertext())
# Đề mục của Mẫu số 06, Phụ lục II, Nghị định 06/2022/NĐ-CP.
for s in ("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM","BÁO CÁO","cho năm 2026",
    "1. Tên cơ sở","2. Người đại diện theo pháp luật","3. Lĩnh vực hoạt động sản xuất, kinh doanh",
    "1. Ranh giới và phạm vi hoạt động","2. Cơ sở hạ tầng, công nghệ và hoạt động","3. Nguồn phát thải","4. Hệ thống thông tin, dữ liệu",
    "1. Phương pháp kiểm kê","2. Số liệu hoạt động trong kỳ","3. Kết quả kiểm kê","4. Độ tin cậy, tính đầy đủ","ĐẠI DIỆN CỦA CƠ SỞ"):
    assert s in text,s
codes=["GRID_PROXY","ESTIMATED HD-1","SPIKE_DO 2026-04","UNCERTAINTY_UNKNOWN"]
plain=" ".join(notes({"warnings":codes}))
assert not any(c.split()[0] in plain for c in codes) and "HD-1" in plain and "DO tháng 2026-04" in plain
assert snapshot["report"]["warnings"] and not any(c in text for c in snapshot["report"]["warnings"])
info=load_workbook(io.BytesIO(excel(p,True)))["Thông tin"]
assert {"Không phải báo cáo CBAM","Khí trong phần trực tiếp","Phát thải gián tiếp"}.issubset(r[0] for r in info.values)
print("PASS Mẫu 06 headings, warnings written as sentences, CBAM limits stated")
from docx import Document
draft = Document(io.BytesIO(word({**p, "template": "vn2"})))
assert draft.paragraphs[0].text == "Mẫu số 06"
assert len(draft.tables[0].columns) == 2
assert "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM" in draft.tables[0].cell(0, 1).text
assert any("CHƯA PHÊ DUYỆT ĐỂ NỘP" in x.text for x in draft.sections[0].footer.paragraphs)
assert draft.styles["Normal"].font.name == "Times New Roman"
assert str(draft.styles["Normal"].font.color.rgb) == "000000"
normal_fields = [x for x in draft.paragraphs if x.text.startswith(("1. Tên cơ sở:", "Tổng đã tính", "Căn cứ hệ số:"))]
assert len(normal_fields) == 3 and all(not r.bold for x in normal_fields for r in x.runs)
assert book["Mẫu 06"]["A1"].font.color.rgb[-6:] == "000000"
for sheet in book:
    assert sheet.firstFooter.center.text == sheet.oddFooter.center.text
    assert "DỮ LIỆU THỬ" in sheet.oddFooter.center.text
    assert all(cell.fill.patternType is None for row in sheet for cell in row)
assert draft.sections[0].different_first_page_header_footer
assert draft.sections[0].left_margin.mm >= 30
assert any("112/2026/VBHN-NĐ-BNNMT" in str(cell) for row in book["Mẫu 06"].values for cell in row)
print("PASS form draft masthead, A4 Word, black text, regular fields, unshaded Excel cells and official reference")


allocation=load_workbook(io.BytesIO(excel(p,True)))["Cường độ tham khảo"]
rows=list(allocation.values)[1:]
assert all(str(r[1])[:6]==r[2] for r in rows)
assert sum(Decimal(str(r[4])) for r in rows)==sum(Decimal(str(e["tco2e"])) for e in snapshot["report"]["entries"] if e["scope"]==2)
print("PASS phase 10: HS/CN and separate indirect allocations")

snapshot["report"]["warnings"] = [f"ESTIMATED QA{i:05}" for i in range(1000)] + ["UNCERTAINTY_UNKNOWN"]
profile = snapshot["input"]["profile"]
profile.update(registration="GP-01", industry="Sản xuất QA", dataSystem="Đồng hồ QA", sinks="Rừng QA")
book = load_workbook(io.BytesIO(excel(p)))
assert [row[1] for row in list(book["Cảnh báo"].values)[1:]] == notes(snapshot["report"])
summary = str(list(book["Mẫu 06"].values))
for field in ("registration", "industry", "dataSystem", "sinks"):
    assert profile[field] in summary
print("PASS Mẫu 06 profile and all 1,001 warnings preserved")
