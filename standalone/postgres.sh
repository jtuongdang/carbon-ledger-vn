#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .native/runtime
cd .native
prefix="$PWD/runtime/pg"
base=postgresql-16.16
if [[ ! -f "$base.tar.bz2" ]]; then
 curl -fSL --retry 3 https://ftp.postgresql.org/pub/source/v16.16/$base.tar.bz2 -o "$base.tar.bz2"
fi
echo "9d5cd8633043b75740d5d59749c6b7365e6aeb53c47098b1a5e80bb18f87881a  $base.tar.bz2" | shasum -a 256 -c -
if [[ ! -d "$base" ]]; then tar -xjf "$base.tar.bz2"; fi
cd "$base"
unset PKG_CONFIG_PATH CPPFLAGS LDFLAGS
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
export MACOSX_DEPLOYMENT_TARGET=14.0
if [[ ! -f src/Makefile.global ]]; then
 ./configure --prefix="$prefix" --without-icu --without-readline CFLAGS="-O2"
fi
make -j6 -s
make -s install
make -s -C contrib/btree_gist install
cp COPYRIGHT "$prefix/"
cd "$prefix"
for f in bin/* lib/*.dylib lib/postgresql/*.dylib; do
 [[ -f "$f" && ! -L "$f" ]] || continue
 case "$f" in
  bin/*) rel=../lib;;
  lib/postgresql/*) rel=..;;
  *) rel=.;;
 esac
 for dep in $(otool -L "$f" | awk '/^\t.*\/runtime\/pg\/lib\/.*dylib /{print $1}'); do
  install_name_tool -change "$dep" "@loader_path/$rel/$(basename "$dep")" "$f"
 done
 codesign --force -s - "$f"
done
bin/psql -V
