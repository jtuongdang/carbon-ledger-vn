#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
export PATH="/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"
if ! docker info >/dev/null 2>&1; then
  docker desktop start
fi
if [[ ! -f .env ]] && docker volume inspect carbonledger-vn_db >/dev/null 2>&1; then
  echo "Đã có dữ liệu CarbonLedger VN trên máy. Mở thư mục cài đặt trước đó để giữ đúng khóa và mật khẩu."
  exit 1
fi
python3 init.py
docker compose up --build --wait
echo "Tài khoản quản lý là hse. Xem HSE_PASS trong tệp .env trên máy này khi đăng nhập lần đầu."
open "CarbonLedger VN.app"
