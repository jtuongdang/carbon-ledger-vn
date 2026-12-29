"""Word giữ đúng chuỗi decimal của bản khóa; Excel giữ trong 15 chữ số có nghĩa của Excel."""
import json
import os
from decimal import Decimal

import openpyxl
from docx import Document

out = os.environ["OUT"]
with open(out + "/totals.json", encoding="utf-8") as f:
    display = json.load(f)
expected = {"Tổng đã tính (tCO₂e)": display["total"], **display["lines"]}

document = Document(out + "/totals.docx")
word = {
    row.cells[0].text: row.cells[1].text
    for table in document.tables
    for row in table.rows
    if len(row.cells) == 2
}
for paragraph in document.paragraphs:
    label, separator, value = paragraph.text.partition(": ")
    if separator and label in expected:
        assert label not in word, f"Duplicate Word total {label}"
        word[label] = value
for label, value in expected.items():
    assert Decimal(word[label]) == Decimal(value), (label, word[label], value)

sheet = openpyxl.load_workbook(out + "/totals.xlsx", data_only=True)["Mẫu 06"]
excel = {row[0].value: row[1].value for row in sheet.iter_rows(max_col=2)}
for label, value in expected.items():
    exact = Decimal(value)
    gap = abs(Decimal(repr(excel[label])) - exact)
    assert gap <= exact * Decimal("1e-15"), (label, excel[label], value)
print("PASS totals: Word matches to the last digit, Excel within its own precision")
