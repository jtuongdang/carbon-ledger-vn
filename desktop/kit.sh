#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./desktop/package.json').version")
archive="$PWD/desktop/release/CarbonLedger-VN-$version-arm64.dmg"
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
bundle="CarbonLedger VN.app"
ditto "desktop/release/CarbonLedger VN-darwin-arm64/$bundle" "$folder/$bundle"
codesign --verify --deep --strict "$folder/$bundle"
if find "$folder" \( -name .env -o -name keys.json -o -name PG_VERSION -o -name '*.dump' -o -name '*.log' -o -name fixtures -o -name backups -o -name postmaster.pid \) | grep -q .; then exit 1; fi
cp docs/desktop/CAI-DAT.txt "$folder/HƯỚNG DẪN.txt"
ln -s /Applications "$folder/Applications"
hdiutil create -quiet -ov -format UDZO -volname "CarbonLedger VN" -srcfolder "$folder" "$archive"
hdiutil verify -quiet "$archive"
cd desktop/release
shasum -a 256 "$(basename "$archive")" | tee "$(basename "$archive").sha256"
