"""Local extraction with PDFium and the installed Windows OCR language pack."""
import asyncio
import re
from app.extract import read_page


async def decode_bitmap(data, limit):
    from winrt.windows.graphics.imaging import (
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform,
        ColorManagementMode, ExifOrientationMode,
    )
    from winrt.windows.storage.streams import InMemoryRandomAccessStream
    stream = InMemoryRandomAccessStream()
    try:
        if await stream.write_async(data) != len(data):
            raise ValueError("Incomplete image")
        stream.seek(0)
        decoder = await BitmapDecoder.create_async(stream)
        width, height = decoder.pixel_width, decoder.pixel_height
        if not width or not height or width * height > 30000000:
            raise ValueError("Image size")
        scale = min(1, limit / max(width, height))
        transform = BitmapTransform()
        transform.scaled_width = max(1, int(width * scale))
        transform.scaled_height = max(1, int(height * scale))
        return await decoder.get_software_bitmap_async(
            BitmapPixelFormat.BGRA8, BitmapAlphaMode.IGNORE, transform,
            ExifOrientationMode.RESPECT_EXIF_ORIENTATION,
            ColorManagementMode.DO_NOT_COLOR_MANAGE)
    finally:
        stream.close()


def render_bgra(page):
    from pypdfium2.raw import FPDFBitmap_BGRA
    bitmap = page.render(scale=min(3, 3000 / max(page.get_size())),
                         force_bitmap_format=FPDFBitmap_BGRA)
    try:
        if bitmap.stride != bitmap.width * 4:
            raise ValueError("Unexpected scan layout")
        return bytes(bitmap.buffer), bitmap.width, bitmap.height
    finally:
        bitmap.close()


async def scan(image):
    from winrt.windows.graphics.imaging import SoftwareBitmap, BitmapPixelFormat
    from winrt.windows.media.ocr import OcrEngine
    engine = OcrEngine.try_create_from_user_profile_languages()
    if engine is None:
        raise ValueError("Install a Windows OCR language pack")
    if isinstance(image, tuple):
        pixels, w, h = image
        bitmap = SoftwareBitmap.create_copy_from_buffer(pixels, BitmapPixelFormat.BGRA8, w, h)
    else:
        bitmap = await decode_bitmap(image, min(3200, OcrEngine.max_image_dimension))
    try:
        w, h = bitmap.pixel_width, bitmap.pixel_height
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
                        row = asyncio.run(ocr(render_bgra(page), i+1, "PDF"))
                    if row:
                        rows.append(row)
                finally:
                    page.close()
    else:
        row = asyncio.run(ocr(data, 1, "IMAGE"))
        if row:
            rows.append(row)
    if len(rows) != 1:
        raise ValueError("Ambiguous or missing total")
    return rows

