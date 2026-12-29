import io
import unittest
from openpyxl import Workbook
import pymupdf
from .extract import extract


class Extraction(unittest.TestCase):
    def test_xml(self):
        data = b'<HDon xmlns="test"><DSHHDVu><HHDVu><SLuong>13.5</SLuong><DVTinh>L</DVTinh><THHDVu>DO</THHDVu></HHDVu></DSHHDVu></HDon>'
        item = extract(data, "application/xml")[0]
        self.assertEqual(item["quantity"], "13.5")
        self.assertTrue(item["locator"]["xpath"].endswith("/SLuong"))
        self.assertRaises(
            ValueError, extract, b"<!DOCTYPE foo><foo/>", "application/xml"
        )

    def test_workbook(self):
        book = Workbook()
        book.active.append(list("abcdefg"))
        book.active.append(["001", "B", "C", "2026-01-01", 100, "tkm", "Truck"])
        data = io.BytesIO()
        book.save(data)
        item = extract(data.getvalue(), "spreadsheet")[0]
        self.assertEqual(item["locator"]["cell"], "E2")
        self.assertEqual(item["category"], "FREIGHT")

    def test_pdf_and_ocr(self):
        with pymupdf.open() as doc:
            page = doc.new_page()
            page.insert_text(
                (50, 100), "Invoice 001 MST TEST01 Serial C26 2026-01-01", fontsize=15
            )
            page.insert_text((50, 180), "TOTAL 3500 kWh", fontsize=26)
            image = page.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes("png")
            page.set_rotation(90)
            pdf = extract(doc.tobytes(), "application/pdf")[0]
            self.assertEqual(pdf["locator"]["rotation"], 90)
            self.assertEqual(pdf["quantity"], "3500")
            x, y, r, b = pdf["locator"]["bounding_box"]
            self.assertTrue(0 < x < r < 1 and 0 < y < b < 1)
            self.assertEqual(extract(image, "image/png")[0]["quantity"], "3500")
