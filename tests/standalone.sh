#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.native/venv/bin:$PATH"
release=desktop/release
version=$(node -p "require('./desktop/package.json').version")
image="CarbonLedger-VN-$version-arm64.dmg"
(cd "$release" && shasum -a 256 -c "$image.sha256")
folder=$(mktemp -d)
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$folder" "$release/$image"
trap 'hdiutil detach -quiet "$folder" && rmdir "$folder"' EXIT
bundle="$folder/CarbonLedger VN.app"
codesign --verify --deep --strict "$bundle"
export QA_RUNTIME="$bundle/Contents/Resources/runtime" QA_APP="$bundle/Contents/MacOS/CarbonLedger VN"
echo "PASS dmg signature integrity and checksum"
node esg-console/first-use.mjs
if [[ -n "${QA_LEDGER:-}" ]]; then
 test ! -e "$QA_LEDGER/db/postmaster.pid"
 node esg-console/desktop.e2e.mjs
 node tests/upgrade.cjs
fi
node tests/native.cjs
node tests/native.cjs tests/extension.mjs
node tests/native.cjs esg-console/supplement.e2e.mjs
node tests/native.cjs esg-console/supplement-import.e2e.mjs
node tests/native.cjs tests/exchange.mjs
node tests/native.cjs esg-console/overview.e2e.mjs
node tests/native.cjs esg-console/totals.e2e.mjs
node tests/native.cjs tests/manager-recovery.mjs
node tests/native.cjs tests/management.mjs
node tests/native.cjs tests/scopes.mjs
.native/venv/bin/python tests/office.py
node tests/import.mjs
node tests/license.cjs
node tests/archive.cjs
node tests/vault.cjs
node tests/legacy.cjs
node tests/keys.cjs
node tests/emergency.cjs
node tests/recovery.cjs
node tests/migrate.cjs
node tests/failure.cjs
if [[ -e .native/invoice.png ]]; then QA_IMAGE=.native/invoice.png node tests/recovery.cjs; fi
python3 standalone/distribution.py --audit
