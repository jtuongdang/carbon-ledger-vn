"""Generate synthetic, non-fiscal fixtures under a mounted output directory."""

import calendar
import json
import sys
from pathlib import Path
from datetime import date, timedelta

import pymupdf
from openpyxl import Workbook


def generate(folder):
    folder.mkdir(exist_ok=True, parents=True)
    expected = []
    for month in range(1, 13):
        start = date(2026, month, 1)
        end = start + timedelta(days=calendar.monthrange(2026, month)[1])
        for meter, quantity in [
            ("EVN01", 1200 + month * 12),
            ("EVN02", 870 + month * 10),
            ("DO", 300 + month * 5),
        ]:
            number = f"{meter}{month:03}"
            unit = "L" if meter == "DO" else "kWh"
            name = "DO diesel" if unit == "L" else "Dien nang"
            xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<HDon xmlns="urn:synthetic:v{month % 2 + 1}">
  <!-- DỮ LIỆU THỬ -->
  <DLHDon>
    <TTChung><KHHDon>TEST26</KHHDon><SHDon>{number}</SHDon><NLap>{start}</NLap></TTChung>
    <NDHDon>
      <NBan><MST>TEST001</MST></NBan>
      <DSHHDVu><HHDVu><THHDVu>{name}</THHDVu><SLuong>{quantity}</SLuong><DVTinh>{unit}</DVTinh></HHDVu></DSHHDVu>
    </NDHDon>
  </DLHDon>
</HDon>"""
            (folder / f"{number}.xml").write_text(xml)
            with pymupdf.open() as doc:
                page = doc.new_page()
                page.draw_rect((40, 40, 555, 136), fill=(0.04, 0.27, 0.23))
                page.insert_text(
                    (64, 82),
                    "CARBONLEDGER    /    " + meter,
                    fontsize=20,
                    color=(1, 1, 1),
                )
                page.insert_text(
                    (64, 113), "DU LIEU THU  -  SAMPLE", fontsize=13, color=(1, 1, 1)
                )
                for n, line in enumerate(
                    [
                        f"Invoice {number}",
                        "MST TEST001",
                        "Serial TEST26",
                        str(start),
                        name,
                        f"TOTAL {quantity} {unit}",
                        "VAT 10%",
                    ]
                ):
                    page.insert_text((64, 192 + n * 45), line, fontsize=18)
                if month == 4:
                    page.set_rotation(90)
                doc.save(folder / f"{number}.pdf")
            expected.append(
                dict(
                    number=number,
                    quantity=str(quantity),
                    unit=unit,
                    start=str(start),
                    end=str(end),
                )
            )
    for category, unit in [("FREIGHT", "tkm"), ("DO", "L")]:
        b = Workbook()
        b.active.append(
            ["number", "seller", "serial", "date", "quantity", "unit", "description"]
        )
        for month in range(1, 13):
            b.active.append(
                [
                    f"LOG{month:02}",
                    "TEST002",
                    category,
                    date(2026, month, 1),
                    month * 100,
                    unit,
                    category,
                ]
            )
        b.save(folder / f"{category}.xlsx")
    (folder / "expected.json").write_text(json.dumps(expected, indent=2))


if __name__ == "__main__":
    generate(Path(sys.argv[1]))
