#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
out=../dist/MTNav.dll
mkdir -p ../dist
uv run --no-project --with ziglang==0.17.1 python -m ziglang c++ \
  -target x86_64-windows-gnu -shared -std=c++17 -O2 -s -Wall -Wextra \
  -fno-exceptions -fno-rtti -nostdlib++ src/nav.cpp -o "$out"
test ! -e "$(dirname "$out")/nav.lib" || unlink "$(dirname "$out")/nav.lib"
