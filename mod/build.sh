#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
out=../dist/MTNav.dll
mkdir -p ../dist
uv run --no-project --with ziglang==0.17.1 python -m ziglang c++ \
  -target x86_64-windows-gnu -shared -std=c++17 -O2 -s -Wall -Wextra \
  -fno-exceptions -fno-rtti -nostdlib++ src/nav.cpp -o "$out"
test ! -e "$(dirname "$out")/nav.lib" || unlink "$(dirname "$out")/nav.lib"
# The release input: one folder per mod of creator-release.toml, named by its id.
stage=../dist/mods
client=$stage/rafal.gps-integration
server=$stage/rafal.companion-server
rm -rf "$stage"
mkdir -p "$client/Scripts" "$client/native" "$server/Scripts"
cp main.lua "$client/Scripts/main.lua"
cp "$out" "$client/native/MTNav.dll"
cp ../dedicated/mod/CompanionServer/Scripts/*.lua "$server/Scripts/"
