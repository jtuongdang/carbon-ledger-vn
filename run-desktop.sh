#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
bundle="desktop/release/CarbonLedger VN-darwin-arm64/CarbonLedger VN.app"
if [[ ! -d "$bundle" ]]; then
  bash standalone/build.sh
fi
codesign --verify --deep --strict "$bundle"
exec /usr/bin/open "$bundle"
