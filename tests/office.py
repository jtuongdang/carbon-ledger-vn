import json,io,sys
from pathlib import Path
from decimal import Decimal
from zipfile import ZipFile
from openpyxl import load_workbook
sys.path.insert(0,"doc-worker")
from app.render import word,excel,monthly,safe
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

allocation=load_workbook(io.BytesIO(excel(p,True)))["Cường độ tham khảo"]
rows=list(allocation.values)[1:]
assert all(str(r[1])[:6]==r[2] for r in rows)
assert sum(Decimal(str(r[4])) for r in rows)==sum(Decimal(str(e["tco2e"])) for e in snapshot["report"]["entries"] if e["scope"]==2)
print("PASS phase 10: HS/CN and separate indirect allocations")
