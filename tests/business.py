import io,json,os,hashlib
from zipfile import ZipFile
from xml.etree import ElementTree as ET
with ZipFile(os.environ["OUT"]+"/business.zip") as z:
    data=json.loads(z.read("snapshot.json"))
    assert data["engine"]=="vn-2.0.0"
    assert data["input"]["profile"]["mode"]=="BUSINESS"
    for f in data["input"]["factors"]:
        assert f["edition"]=="VN-2626-AR5-v2"
    for file in ("VN06.docx","VN06.xlsx"):
        with ZipFile(io.BytesIO(z.read(file))) as artifact:
            text="".join("".join(ET.fromstring(artifact.read(p)).itertext()) for p in artifact.namelist() if p.endswith(".xml"))
            for s in ("GP QA 123","QA manufacturing","QA digital meters","QA woodland","QA Company","QA Plant","QA director","9999999999","QA reference estimate","HỆ SỐ ĐIỆN THAY THẾ NĂM 2024","11232/BNNMT","2626/QĐ","8.87226916"):
                assert s in text,s
            assert "DỮ LIỆU THỬ" not in text
    print("PASS business Office files: four new profile fields, boundaries, proxy, official references and totals")
