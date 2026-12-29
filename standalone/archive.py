"""Cold copy of a stopped Windows ledger. Only invoked on an authenticated ZIP."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
mode, location, archive=sys.argv[1:]
home=Path(location)
allowed={"db","files","keys.json","installed"}
if mode=="pack":
    with ZipFile(archive,"x",ZIP_DEFLATED,allowZip64=True) as z:
        for name in allowed:
            root=home/name
            if name=="files" and not root.exists():
                continue
            for f in [root, *root.rglob("*")]:
                if f.is_symlink() or getattr(f,"is_junction",lambda:False)() or not (f.is_file() or f.is_dir()):
                    raise ValueError("Unexpected file")
                z.write(f,f.relative_to(home).as_posix())
elif mode=="unpack":
    with ZipFile(archive) as z:
        for item in z.infolist():
            parts=item.filename.rstrip("/").split("/")
            if parts[0] not in allowed or any(not s or s.endswith((" ",".")) or any(c in s for c in "\\:") for s in parts):
                raise ValueError("Unexpected path")
            if not (home/item.filename).resolve().is_relative_to(home.resolve()):
                raise ValueError("Outside ledger")
            z.extract(item,home)
else:
    raise ValueError("Unknown mode")

