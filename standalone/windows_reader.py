"""Local extraction with PDFium and the installed Windows OCR language pack."""
import asyncio
import io
import re
from app.extract import read_page


async def scan(image):
    from winrt.windows.graphics.imaging import SoftwareBitmap, BitmapPixelFormat
    from winrt.windows.media.ocr import OcrEngine
    engine = OcrEngine.try_create_from_user_profile_languages()
    if engine is None:
        raise ValueError("Install a Windows OCR language pack")
    image.thumbnail((3200, 3200))
    w, h = image.size
    bitmap = SoftwareBitmap.create_copy_from_buffer(
        image.convert("RGBA").tobytes("raw", "BGRA"), BitmapPixelFormat.BGRA8, w, h)
    try:
        result = await engine.recognize_async(bitmap)
        for line in result.lines:
            for word in line.words:
                r = word.bounding_rect
                yield (r.x/w, r.y/h, (r.x+r.width)/w, (r.y+r.height)/h, word.text, 0.7)
    finally:
        bitmap.close()


async def ocr(image, page, kind):
    words = [word async for word in scan(image)]
    row = read_page(words, page, kind, 0)
    if row:
        row["flags"].append("OCR_CHECK")
    return row


def text_words(page):
    width, height = page.get_size()
    text = page.get_textpage()
    try:
        if text.count_chars() > 100000:
            raise ValueError("Too many characters")
        for match in re.finditer(r"\S+", text.get_text_range()):
            boxes = [text.get_charbox(i) for i in range(match.start(), match.end())]
            left, bottom, right, top = zip(*boxes)
            yield (min(left)/width, 1-max(top)/height, max(right)/width,
                   1-min(bottom)/height, match[0], 1)
    finally:
        text.close()


def decode_local(data, kind):
    rows = []
    if kind == "pdf":
        import pypdfium2
        with pypdfium2.PdfDocument(data) as doc:
            if len(doc) > 30:
                raise ValueError("Page limit")
            for i in range(len(doc)):
                page = doc[i]
                try:
                    words = list(text_words(page))
                    row = read_page(words, i+1, "PDF", page.get_rotation())
                    if not words:
                        bitmap = page.render(scale=min(3, 3000/max(page.get_size())))
                        row = asyncio.run(ocr(bitmap.to_pil(), i+1, "PDF"))
                        bitmap.close()
                    if row:
                        rows.append(row)
                finally:
                    page.close()
    else:
        from PIL import Image, ImageOps
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > 30000000:
                raise ValueError("Image size")
            row = asyncio.run(ocr(ImageOps.exif_transpose(image), 1, "IMAGE"))
            if row:
                rows.append(row)
    if len(rows) != 1:
        raise ValueError("Ambiguous or missing total")
    return rows

