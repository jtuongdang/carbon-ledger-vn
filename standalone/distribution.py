"""Build a Developer ID image from a locally tested bundle. No upload without --submit."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
RELEASE=ROOT/"desktop/release"
SOURCE=RELEASE/"CarbonLedger VN-darwin-arm64/CarbonLedger VN.app"
IDENTITY=os.getenv("CL_SIGN_IDENTITY","")
PROFILE=os.getenv("CL_NOTARY_PROFILE","")
VERSION=json.loads((ROOT/"desktop/package.json").read_text())["version"]


def call(*args):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,text=True).stdout


def inventory(app):
    binaries=[]
    containers=[]
    for path in app.rglob("*"):
        if path.is_symlink():
            if not path.exists() or not path.resolve().is_relative_to(app.resolve()):
                raise ValueError("External or broken symlink")
            continue
        if path.name in (".env","keys.json","PG_VERSION","postmaster.pid") or path.suffix in (".dump",".log"):
            raise ValueError("Private data in app bundle")
        if path.is_dir():
            if path.suffix in (".app",".framework",".xpc"):
                containers.append(path)
        else:
            with path.open("rb") as f:
                head=f.read(4)
            if head in (b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"):
                if "Mach-O" in call("/usr/bin/file","-b",path):
                    binaries.append(path)
    contents=app/"Contents"
    runtime=contents/"Resources/runtime"
    for target in [contents/"MacOS/CarbonLedger VN",*(runtime/p for p in ["Read","pg/bin/postgres","api/Carbon","jobs/jobs","pg/bin/initdb"])]:
        if target not in binaries:
            raise ValueError("Missing executable "+target.name)
    return binaries+sorted(containers,key=lambda p:len(p.parts),reverse=True)+[app]


def preflight():
    for tool in ("notarytool","stapler"):
        call("xcrun","--find",tool)
    identities=call("security","find-identity","-v","-p","codesigning")
    matches=re.findall(r'([0-9A-F]{40}) "(Developer ID Application: [^"]+)"',identities)
    if not any(IDENTITY in (fingerprint,name) for fingerprint,name in matches):
        raise SystemExit("BLOCKED: CL_SIGN_IDENTITY must select an available Developer ID Application identity")
    if not PROFILE:
        raise SystemExit("BLOCKED: set CL_NOTARY_PROFILE to a notarytool keychain profile")


def authorize_image(image):
    result=json.loads(call("xcrun","notarytool","submit",image,"--keychain-profile",PROFILE,"--wait","--output-format","json"))
    if result.get("status")!="Accepted":
        raise SystemExit("Not accepted: "+str(result.get("id")))
    call("xcrun","stapler","staple",image)
    call("xcrun","stapler","validate",image)


def main():
    parser=argparse.ArgumentParser()
    mode=parser.add_mutually_exclusive_group()
    for option in ("audit","preflight","submit"):
        mode.add_argument("--"+option,action="store_true")
    args=parser.parse_args()
    if not args.audit:preflight()
    if args.preflight:return
    call("codesign","--verify","--deep","--strict",SOURCE)
    if plistlib.loads((SOURCE/"Contents/Info.plist").read_bytes())["CFBundleShortVersionString"]!=VERSION:
        raise ValueError("Version mismatch")
    targets=inventory(SOURCE)
    print("PASS distribution inventory",len(targets),"signing targets")
    if args.audit:return
    if not args.submit:
        raise SystemExit("No files submitted. Use --submit only for an approved release.")
    final=RELEASE/f"CarbonLedger-VN-{VERSION}-arm64-notarized.dmg"
    if final.exists():raise FileExistsError(final)
    with tempfile.TemporaryDirectory(dir=RELEASE) as work:
        tmp=Path(work)
        staging=tmp/"image"
        staging.mkdir()
        bundle=staging/SOURCE.name
        call("ditto",SOURCE,bundle)
        jit=tmp/"jit.plist"
        jit.write_bytes(plistlib.dumps({"com.apple.security.cs.allow-jit":True}))
        for original in targets:
            path=bundle/original.relative_to(SOURCE)
            options=["--force","--timestamp","--options","runtime","--sign",IDENTITY]
            if path.suffix==".app" or "/Contents/MacOS/" in str(path) or str(path).endswith("/api/Carbon"):
                options.extend(["--entitlements",jit])
            call("codesign",*options,path)
        call("codesign","--verify","--deep","--strict",bundle)
        archive=tmp/"app.zip"
        call("ditto","-c","-k","--keepParent",bundle,archive)
        authorize_image_zip=json.loads(call("xcrun","notarytool","submit",archive,"--keychain-profile",PROFILE,"--wait","--output-format","json"))
        if authorize_image_zip.get("status")!="Accepted":raise SystemExit("App rejected: "+str(authorize_image_zip.get("id")))
        call("xcrun","stapler","staple",bundle)
        call("xcrun","stapler","validate",bundle)
        call("spctl","--assess","--type","execute",bundle)
        (staging/"Applications").symlink_to("/Applications")
        instructions=(ROOT/"docs/desktop/CAI-DAT.txt").read_text().splitlines()
        (staging/"HƯỚNG DẪN.txt").write_text("\n".join("2. Mở ứng dụng từ Applications và kiểm tra nhà phát hành." if s.startswith("2. Bản này") else s for s in instructions))
        image=tmp/final.name
        call("hdiutil","create","-quiet","-format","UDZO","-volname","CarbonLedger VN","-srcfolder",staging,image)
        call("codesign","--timestamp","--sign",IDENTITY,image)
        authorize_image(image)
        call("hdiutil","verify","-quiet",image)
        call("spctl","--assess","--type","open","--context","context:primary-signature",image)
        image.rename(final)
        with final.open("rb") as f:
            digest=hashlib.file_digest(f,"sha256").hexdigest()
        Path(str(final)+".sha256").write_text(digest+"  "+final.name+"\n")
        print(final)


if __name__=="__main__":
    main()
