"""Check NSIS extraction against the build tree. This does not execute Windows code."""
from pathlib import Path
import hashlib
import json
import sys
import subprocess
import tempfile
import struct

ver=json.loads(Path("desktop/package.json").read_text())["version"]
setup=Path("desktop/release/CarbonLedger-VN-"+ver+"-win-x64.exe")
staged=Path(".native/pack-win/CarbonLedger VN-win32-x64")
def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()
assert digest(setup)==Path(str(setup)+".sha256").read_text().split()[0]
with tempfile.TemporaryDirectory(dir=".native") as d:
    extracted=Path(d)
    subprocess.run([sys.argv[1],"x","-y","-o"+d,str(setup)],check=True,stdout=subprocess.PIPE)
    root=next(extracted.rglob("CarbonLedger VN.exe")).parent
    total=0
    for source in staged.rglob("*"):
        if source.is_file():
            path=root/source.relative_to(staged)
            assert path.is_file() and digest(path)==digest(source),source
            assert path.name not in {".env","keys.json","issuer.pem","PG_VERSION","postmaster.pid"}
            total+=1
    assert digest(next(extracted.rglob("vc_redist.x64.exe")))==digest(Path(".native/vc_redist.x64.exe"))
    print("PASS NSIS SHA-256, Microsoft runtime and",total,"matching payload files")
    runtime=root/"resources/runtime"
    assert (runtime/"sql/migrations/004-recovery.sql").is_file()
    assert (runtime/"sql/migrations/005-extension.sql").is_file()
    assert not (runtime/"jobs/Lib/site-packages/PIL").exists()
    for exe in [root/"CarbonLedger VN.exe",*(runtime/f for f in ["api/Carbon.exe","pg/bin/psql.exe","pg/bin/initdb.exe","pg/bin/postgres.exe","jobs/python.exe","pg/lib/btree_gist.dll"])]:
        with exe.open("rb") as f:
            assert f.read(2)==b"MZ"
            f.seek(60)
            f.seek(struct.unpack("<I",f.read(4))[0])
            assert f.read(6)==b"PE\0\0d\x86",exe
    assert any((runtime/"api/ui/assets").glob("inter-vietnamese*.woff2"))
    assert "Lib\\site-packages" in (runtime/"jobs/python313._pth").read_text()
    assert b"BEGIN PRIVATE KEY" not in (root/"resources/app.asar").read_bytes()
    assert Path("desktop/issuer.pub").read_bytes() in (root/"resources/app.asar").read_bytes()
    print("PASS x64 binaries, PostgreSQL extension, Vietnamese font, Python path and public issuer key")
sys.path[:0]=["doc-worker","standalone"]
from windows_reader import decode_local
row,=decode_local(Path("fixtures/generated/EVN01001.pdf").read_bytes(),"pdf")
assert row["number"]=="EVN01001" and row["quantity"]=="1212"
print("PASS PDFium reference fixture on macOS. Windows runtime still requires native validation.")


from windows_reader import render_bgra
import pypdfium2
with pypdfium2.PdfDocument("fixtures/generated/EVN01001.pdf") as doc:
    pixels, width, height = render_bgra(doc[0])
    assert len(pixels) == width*height*4 and 0 < max(width, height) <= 3001
print("PASS PDFium BGRA raster layout without Pillow")
