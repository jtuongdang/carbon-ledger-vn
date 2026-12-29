from pathlib import Path
from importlib.metadata import distributions
import json, sys, shutil

out=Path(".native/runtime/Notices")
out.mkdir(exist_ok=True)
def save(name,source):
    if source.is_file() and source.stat().st_size < 8000000:
        (out/name).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,out/name)
for d in distributions():
    name=d.metadata["Name"]
    for f in d.files or ():
        if Path(f).name.lower().startswith(("licence","license","copying","copyright","notice")):
            save("python/"+name+"/"+Path(f).name,Path(d.locate_file(f)))
for pkg in ("python@3.14","openssl@3","xz","zstd","mpdecimal"):
    for p in (Path("/opt/homebrew/opt")/pkg).glob("*"):
        if p.name.lower().startswith(("copyright","license","copying")):save(pkg+"/"+p.name,p)
for item in ["LICENSE.txt","ThirdPartyNotices.txt"]:
    save("dotnet/"+item,Path("/usr/local/share/dotnet")/item)
save("electron/LICENSE",Path("desktop/node_modules/electron/LICENSE"))
save("electron/LICENSES.chromium.html",Path("desktop/node_modules/electron/dist/LICENSES.chromium.html"))
inventory=[]
for pkg,spec in json.loads(Path("esg-console/package-lock.json").read_text())["packages"].items():
    if not pkg or spec.get("dev"):continue
    inventory.append(pkg+" "+spec.get("version","")+" "+spec.get("license",""))
    for f in (Path("esg-console")/pkg).glob("*"):
        if f.name.lower().startswith(("license","notice","copyright","copying")):
            save("web/"+pkg.replace("node_modules/","")+"/"+f.name,f)
for pkg in json.loads(Path(".native/runtime/api/Carbon.deps.json").read_text())["libraries"]:
    inventory.append(pkg)
    for p in (Path.home()/".nuget/packages"/pkg.lower()).glob("*"):
        if p.name.lower().startswith(("license","notice","copyright","copying")):
            save("dotnet/"+pkg+"/"+p.name,p)
(out/"inventory.txt").write_text("\n".join(inventory)+"\n")
