import sys
if __name__ == "__main__" and sys.argv[1:2] in (["pack"], ["unpack"], ["verify"]):
    import archive
    sys.exit(0)

import json
import os
import subprocess
import time
import httpx
from app.extract import extract, read_page
from app.tasks import process


def decode(data, media):
    if "spreadsheet" in media or media == "application/xml":
        return extract(data, media)
    kind = "pdf" if media == "application/pdf" else "image"
    if os.name == "nt":
        from windows_reader import decode_local
        return decode_local(data, kind)
    proc = subprocess.run([os.environ["READ_TOOL"], kind], input=data,
                          stdout=subprocess.PIPE, timeout=60)
    if proc.returncode:
        raise ValueError("Unsupported document")
    rows = []
    for n, page in enumerate(json.loads(proc.stdout), 1):
        words = [(*w["box"], w["text"], w["score"]) for w in page["words"]]
        row = read_page(words, n, kind.upper(), page["rotation"])
        if row:
            if page["recognized"]:
                row["flags"].append("OCR_CHECK")
            rows.append(row)
    if len(rows) != 1:
        raise ValueError("Ambiguous or missing total")
    return rows


if __name__ == "__main__":
    with httpx.Client(base_url=os.environ["API_URL"], trust_env=False, timeout=90,
                      headers={"X-Worker": os.environ["WORKER_KEY"], "X-Carbon": "1"}) as client:
        while os.getppid() == int(os.environ["OWNER"]):
            response = client.get("/internal/next").raise_for_status()
            if response.status_code == 204:
                time.sleep(.22)
            else:
                process(response.json(), client, decode)
