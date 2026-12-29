#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(uname -m)" = arm64
test "$(uname)" = Darwin
mkdir -p .native/runtime/sql
npm ci --prefix desktop
npm ci --prefix esg-console
bash standalone/postgres.sh
python3.14 -m venv .native/venv
.native/venv/bin/pip install -r standalone/requirements.txt
bash standalone/worker.sh
swiftc -O -target arm64-apple-macosx14.0 standalone/Read.swift -o .native/runtime/Read
dotnet publish carbon-core-api -r osx-arm64 --self-contained true -c Release -o .native/runtime/api
npm run build --prefix esg-console
mkdir -p .native/runtime/api/ui
rsync -a --delete esg-console/dist/ .native/runtime/api/ui/
cp phase-0-schema.sql infra/upgrade.sql .native/runtime/sql/
rsync -a --delete --include='*.sql' --exclude='*' infra/migrations/ .native/runtime/sql/migrations/
sed '/^INSERT INTO tenants VALUES/,$d' infra/seed.sql >.native/runtime/sql/base.sql
grep -q 'CREATE FUNCTION due_orgs' .native/runtime/sql/base.sql
echo 'COMMIT;' >>.native/runtime/sql/base.sql
.native/venv/bin/python standalone/notices.py
npm run package --prefix desktop
bash desktop/kit.sh
