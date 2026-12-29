#!/usr/bin/env bash
# Build the reviewed source only; each operator activation supplies a fresh build identity.
set -euo pipefail
dst=${1:?output directory required}
build=${2:?32 lowercase hex build ID required}
[[ $build =~ ^[0-9a-f]{32}$ ]] || exit 2
mkdir -p "$dst"
dst=$(cd "$dst" && pwd)
cd "$(dirname "$0")"
x86_64-w64-mingw32-g++ -std=c++17 -O2 -Wall -Wextra -Werror -shared -static -s \
  -Wl,--no-insert-timestamp,--image-base,0x180000000 "-DBUILD_ID=\"$build\"" production.cpp -o "$dst/$build.dll"
