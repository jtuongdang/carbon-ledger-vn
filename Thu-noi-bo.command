#!/bin/bash
# Dùng hồ sơ riêng, kể cả khi đã cài bản khác trong Applications.
set -euo pipefail
cd "$(dirname "$0")"
bundle="$PWD/desktop/release/CarbonLedger VN-darwin-arm64/CarbonLedger VN.app"
if [[ ! -d "$bundle" ]]; then
  printf 'Không tìm thấy ứng dụng đã đóng gói trong desktop/release.\n' >&2
  exit 1
fi
/usr/bin/codesign --verify --deep --strict "$bundle"
profile="$HOME/Library/Application Support/CarbonLedger VN Test"
if [[ -L "$profile" || -L "$profile/ledger" || -L "$profile/connections" ]]; then
  printf 'Hồ sơ kiểm thử phải là thư mục riêng.\n' >&2
  exit 1
fi
umask 077
mkdir -p "$profile/connections"
template="$profile/connections/CBAM-2026.xlsx"
sourcefile="$PWD/.native/eu150.xlsx"
expected=744194f601befd2cb0f5c086e7301e0d3713d9e315808854bf828a228772fc44
if [[ -f "$sourcefile" && ! -e "$template" && ! -L "$template" ]]; then
  actual=$(/usr/bin/shasum -a 256 "$sourcefile" | /usr/bin/cut -d ' ' -f 1)
  if [[ "$actual" == "$expected" ]]; then
    /bin/cp -n "$sourcefile" "$template"
  fi
fi
printf 'Hồ sơ nội bộ nằm tại %s\n' "$profile"
if [[ "${1:-}" == "--check" ]]; then exit 0; fi
exec /usr/bin/open -n "$bundle" --args "--user-data-dir=$profile"
