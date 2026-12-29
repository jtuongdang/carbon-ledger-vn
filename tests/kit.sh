#!/bin/bash
set -euo pipefail
umask 077
root="$PWD"
temp=$(mktemp -d)
zip="$root/desktop/release/CarbonLedger-VN-1.1.0-rc.1-arm64.zip"
ditto -x -k "$zip" "$temp"
cd "$temp/CarbonLedger-VN-1.1.0-rc.1-arm64"
codesign --verify --deep --strict "CarbonLedger VN.app"
test -x Cai-dat.command
test ! -e .env
python3 init.py
project="carbon-kit-test-$$-$(date +%s)"
export UI_PORT=15176 API_PORT=15186
export API=http://127.0.0.1:15186
cleanup() {
 docker compose -p "$project" down --volumes
 cd "$root"
 rm -rf "$temp"
}
trap cleanup EXIT
docker compose -p "$project" up --build --wait
curl -fsS --retry 10 --retry-delay 1 --retry-all-errors http://127.0.0.1:15176/api/health
node --input-type=module - "$root" <<'NODE'
import assert from "node:assert/strict"
const {session}=await import(process.argv[2]+"/tests/client.mjs")
const h=await session("hse")
assert.equal((await h.call("/references")).items.length,11)
assert.equal(h.clients.length,2)
console.log("PASS kit: signature, fresh setup, 2 sample organizations, independent credentials, 11 records")
NODE
