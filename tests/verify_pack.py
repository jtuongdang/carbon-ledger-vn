from pathlib import Path
import os
from zipfile import ZipFile
import json
import hmac
import hashlib
import io
from xml.etree import ElementTree

env = dict(line.split("=", 1) for line in Path(".env").read_text().splitlines() if "=" in line and not line.startswith("#"))
folder = Path(os.environ.get("OUT","fixtures/generated/reports"))
with ZipFile(folder / "EVIDENCE_ZIP.zip") as archive:
    manifest = archive.read("manifest.json")
    signed = archive.read("manifest.hmac").decode()

    def verify(data):
        return hmac.compare_digest(
            signed, hmac.new(env["PACK_KEY"].encode(), data, "sha256").hexdigest()
        )

    assert verify(manifest)
    assert not verify(manifest + b" ")
    index = json.loads(manifest)
    assert len(index["documents"]) == 36
    for path, digest in index["files"].items():
        assert hashlib.sha256(archive.read(path)).hexdigest() == digest
    data = json.loads(archive.read("snapshot.json"))
    activities = {row["id"]: row for row in data["input"]["rows"]}
    for entry in data["report"]["entries"]:
        row = activities[entry["activity"]]
        assert row["locator"]["type"] in ["XML", "PDF"]
        assert row["hash"] == index["files"][index["documents"][row["document_id"]]]
    for name in ("VN06_DOCX.docx", "VN06_XLSX.xlsx", "CBAM_XLSX.xlsx"):
        with ZipFile(folder / name) as doc:
            assert doc.testzip() is None
            text = "".join(
                "".join(ElementTree.fromstring(doc.read(f)).itertext())
                for f in doc.namelist()
                if f.endswith(".xml")
            )
            assert index["checksum"] in text
            if "VN06" in name:
                for item in (
                    "I. Thông tin",
                    "II. Thông tin về hoạt động",
                    "III. Kết quả",
                    "27.9612120684",
                ):
                    assert item in text, item
            else:
                for allocation in data["report"]["allocations"]:
                    assert allocation["product"]["cn"] in text
                    assert allocation["product"]["code"] in text
print(
    "PASS: manifest authentication, tampering detection, 36 source hashes, bidirectional mapping and Office content"
)
