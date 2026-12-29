"""Inspect indexed files without printing secret contents. Run from any repo directory."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def git(*args, **kwargs):
    return subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE, **kwargs).stdout


def check():
    root = Path(os.fsdecode(git("rev-parse", "--show-toplevel")).strip())
    os.chdir(root)
    paths = git("ls-files", "-z").split(b"\0")
    paths = [p for p in paths if p]
    ignored = subprocess.run(
        ["git", "check-ignore", "--no-index", "--stdin", "-z"],
        input=b"\0".join(paths) + b"\0", stdout=subprocess.PIPE, check=False,
    )
    if ignored.returncode not in (0, 1):
        raise RuntimeError("Cannot inspect ignore rules")
    rejected = {os.fsdecode(p): "ignored file is tracked" for p in ignored.stdout.split(b"\0") if p}
    forbidden = re.compile(
        r"(^|/)(?:credentials|connections|secrets|private|ledger|backups?)(?:/|$)|"
        r"(^|/)(?:keys|credentials|service[-_]account)\.json$|"
        r"(^|/)(?:id_rsa|id_ed25519)(?:\.|$)|"
        r"(?:tai[-_ ]khoan|mat[-_ ]khau|passwords)|"
        r"\.(?:pem|key|pfx|p12|keystore|clvn|clbackup|clupdate|clsync(?:\.lock)?|dump|backup|sqlite3?|db|dmg|exe|zip)$",
        re.I,
    )
    private = re.compile(
        rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|"
        rb"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b"
    )
    values = []
    env = root / ".env"
    if env.is_file():
        for line in env.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                value = line.split("=", 1)[1].strip().strip("'\"")
                if len(value) >= 12:
                    values.append(value.encode())
    for raw in paths:
        name = os.fsdecode(raw)
        if forbidden.search(name):
            rejected[name] = "sensitive path"
        entry = git("ls-files", "-s", "--", name).decode().split(" ", 1)[0]
        if entry not in ("100644", "100755"):
            rejected[name] = "symlinks and submodules require review"
            continue
        data = git("show", ":" + name)
        # A connection file can be renamed or moved outside the ignored folder.
        if name.lower().endswith((".json", ".txt", ".conf", ".config")):
            try:
                cfg = json.loads(data.decode("utf-8-sig"))
            except (ValueError, RecursionError):
                cfg = None
            if isinstance(cfg, dict) and (
                "shareKey" in cfg
                or any(isinstance(cfg.get(k), dict) and ("token" in cfg[k] or "url" in cfg[k])
                       for k in ("sap", "invoices", "factors"))
            ):
                rejected[name] = "local connector configuration"
        if private.search(data):
            rejected[name] = "credential signature"
        if any(value in data for value in values):
            rejected[name] = "matches a local environment secret"
        if len(data) > 10 * 1024 * 1024:
            rejected[name] = "large file requires review"
        if name == "desktop/issuer.pub" and not (
            data.startswith(b"-----BEGIN PUBLIC KEY-----\n")
            and data.rstrip().endswith(b"-----END PUBLIC KEY-----")
            and b"PRIVATE" not in data
        ):
            rejected[name] = "invalid public key file"
    if rejected:
        for name, reason in sorted(rejected.items()):
            print("BLOCKED", json.dumps(name, ensure_ascii=True), reason)
        return 1
    print("PASS", len(paths), "indexed files, ignore rules, credential signatures and local secret comparison")
    return 0


if __name__ == "__main__":
    sys.exit(check())

