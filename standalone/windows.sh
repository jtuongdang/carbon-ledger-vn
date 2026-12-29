#!/bin/bash
# Cross-package Windows x64 on the Mac builder. Run the installed EXE on Windows before distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./desktop/package.json").version')
out="CarbonLedger-VN-$version-win-x64.exe"
mkdir -p .native/win/{pg,sql,jobs,api,Notices} desktop/release
download() {
 if [[ ! -f .native/$1 ]]; then curl -fLsS --retry 3 -o ".native/$1.part" "$2"; mv ".native/$1.part" ".native/$1"; fi
 echo "$3  .native/$1" | shasum -a 256 -c -
}
download pgwin.zip https://get.enterprisedb.com/postgresql/postgresql-16.16-1-windows-x64-binaries.zip 5c0d06f3d26a929ecb36dd931409f1e51a4181355794a259b90aae8bffc57a9f
download pywin.zip https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip 76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0
download vc_redist.x64.exe https://aka.ms/vs/17/release/vc_redist.x64.exe cc0ff0eb1dc3f5188ae6300faef32bf5beeba4bdd6e8e445a9184072096b713b
unzip -qo .native/pgwin.zip 'pgsql/bin/*.dll' 'pgsql/bin/postgres.exe' 'pgsql/bin/initdb.exe' 'pgsql/bin/psql.exe' 'pgsql/bin/pg_ctl.exe' 'pgsql/bin/createdb.exe' 'pgsql/share/*' 'pgsql/lib/*.dll' 'pgsql/server_license.txt' 'pgsql/commandlinetools_3rd_party_licenses.txt' -d .native/temp-pg
rsync -a --delete --exclude='pgAdmin*' --exclude='StackBuilder*' --exclude='wx*.dll' --exclude='plpython*.dll' .native/temp-pg/pgsql/ .native/win/pg/
unzip -qo .native/pywin.zip -d .native/win/jobs
printf 'python313.zip\r\n.\r\nLib\\site-packages\r\n' >.native/win/jobs/python313._pth
if [[ ! -f .native/win/.deps ]] || ! cmp -s .native/win/.deps standalone/win-requirements.txt;then
 wheels=$(mktemp -d)
 .native/venv/bin/python -m pip install --target "$wheels" --platform win_amd64 --only-binary=:all: --python-version 3.13 --no-compile -r standalone/win-requirements.txt
 rsync -a --delete "$wheels/" .native/win/jobs/Lib/site-packages/
 rm -rf "$wheels"
 cp standalone/win-requirements.txt .native/win/.deps
fi
cp standalone/{jobs,windows_reader,archive}.py .native/win/jobs/
mkdir -p .native/win/jobs/app
cp doc-worker/app/{tasks,extract,render}.py .native/win/jobs/app/
cp phase-0-schema.sql infra/upgrade.sql .native/runtime/sql/base.sql .native/win/sql/
rsync -a --delete --include='*.sql' --exclude='*' infra/migrations/ .native/win/sql/migrations/
dotnet publish carbon-core-api -r win-x64 --self-contained true -c Release -o .native/win/api
npm run build --prefix esg-console
rsync -a --delete esg-console/dist/ .native/win/api/ui/
cp -R .native/runtime/Notices/{web,dotnet,inventory.txt} .native/win/Notices/
sips -s format ico -z 256 256 desktop/icon.icns --out .native/ledger.ico
(cd desktop && node_modules/.bin/electron-packager . 'CarbonLedger VN' --icon=../.native/ledger.ico --out=../.native/pack-win --overwrite --asar --platform=win32 --arch=x64 --ignore='^/(release|kit.sh|install.command|sign.cjs|package-lock.json|icon.icns|node_modules)')
target=".native/pack-win/CarbonLedger VN-win32-x64"
rsync -a --delete --exclude='__pycache__' --exclude='*.pdb' --exclude='.deps' .native/win/ "$target/resources/runtime/"
python3 - <<'PY'
from pathlib import Path
base=Path('.native/pack-win/CarbonLedger VN-win32-x64')
with open('.native/uninstall.nsh','w') as out:
    for f in sorted(base.rglob('*'),key=lambda f:len(f.parts),reverse=True):
        assert not f.is_symlink() and f.name not in ('.env','keys.json','postmaster.pid','issuer.pem','PG_VERSION')
        p=str(f.relative_to(base)).replace('/','\\').replace('$','$$')
        print(('Delete' if f.is_file() else 'RMDir')+' "$INSTDIR\\'+p+'"',file=out)
PY
makensis -V2 -DVERSION="$version" standalone/windows.nsi
(cd desktop/release && shasum -a 256 "$out" | tee "$out.sha256")
