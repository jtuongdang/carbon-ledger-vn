"""Cold copy. The authenticated container also protects the internal file manifest."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import json
import sys

mode, location, archive = sys.argv[1:]
home = Path(location)
allowed = {"db", "files", "keys.json", "installed"}
manifest = "integrity-v1.json"


def fingerprint(path):
    with path.open("rb") as stream:
        return [path.stat().st_size, hashlib.file_digest(stream, "sha256").hexdigest()]


def inventory():
    result = {}
    for name in sorted(allowed):
        root = home / name
        if name == "files" and not root.exists():
            continue
        for f in [root, *root.rglob("*")]:
            if f.is_symlink() or getattr(f, "is_junction", lambda: False)() or not (f.is_file() or f.is_dir()):
                raise ValueError("Unexpected file")
            if f.is_file():
                result[f.relative_to(home).as_posix()] = fingerprint(f)
    return result


if mode == "pack":
    portable = sys.stdin.buffer.read(65536)
    files = inventory()
    with ZipFile(archive, "x", ZIP_DEFLATED, allowZip64=True) as z:
        for folder in ("db", "files"):
            root = home / folder
            if root.exists():
                for directory in [root, *root.rglob("*")]:
                    if directory.is_dir():
                        z.write(directory, directory.relative_to(home).as_posix())
        for name in files:
            if name == "keys.json" and portable:
                z.writestr(name, portable)
                files[name] = [len(portable), hashlib.sha256(portable).hexdigest()]
            else:
                z.write(home / name, name)
        z.writestr(manifest, json.dumps({"platform": sys.platform, "files": files}))
elif mode == "verify":
    with ZipFile(archive) as z:
        expected = json.loads(z.read(manifest))
        if expected["platform"] != sys.platform:
            raise ValueError("Incompatible backup")
        for name, (size, digest) in expected["files"].items():
            with z.open(name) as f:
                if z.getinfo(name).file_size != size or hashlib.file_digest(f, "sha256").hexdigest() != digest:
                    raise ValueError("Backup verification failed")
elif mode == "unpack":
    with ZipFile(archive) as z:
        for item in z.infolist():
            if item.filename == manifest:
                continue
            parts = item.filename.rstrip("/").split("/")
            if parts[0] not in allowed or any(not s or s.endswith((" ", ".")) or any(c in s for c in "\\:") for s in parts):
                raise ValueError("Unexpected path")
            if not (home / item.filename).resolve().is_relative_to(home.resolve()):
                raise ValueError("Outside ledger")
            z.extract(item, home)
        if manifest in z.namelist():
            expected = json.loads(z.read(manifest))
            if expected["platform"] != sys.platform or inventory() != expected["files"]:
                raise ValueError("Incompatible platform or invalid backup contents")
        elif sys.platform != "win32":
            raise ValueError("Legacy Windows ledger requires Windows")
else:
    raise ValueError("Unknown mode")
