#!/usr/bin/env bash
# Requires a disposable Wine prefix, a Windows Lua 5.4 executable and two built ZIPs.
set -euo pipefail
out=$(cd "${1:?ZIP directory}" && pwd)
interpreter=$(cd "$(dirname "${2:?Windows Lua 5.4 executable}")" && pwd)/$(basename "$2")
src=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
export WINEPREFIX="$tmp/prefix" WINEDEBUG=-all WINEDLLOVERRIDES='mscoree,mshtml='
trap 'wineserver -w; rm -rf "$tmp"' EXIT
wineboot -u
wineserver -w
mkdir -p "$tmp/drive/runtime/"{production-export,production-native,server/MotorTown/Binaries}
rm "$WINEPREFIX/dosdevices/z:"
ln -s "$tmp/drive" "$WINEPREFIX/dosdevices/z:"
cp "$interpreter" "$tmp/drive/lua.exe"
cp "$src/tests/wine-native.lua" "$tmp/drive/test.lua"
data="$tmp/drive/runtime"
native="$data/production-native"
next=00000000000000000000000000000002
bash "$src/mod/ProductionNative/build.sh" "$native" "$next"
digest=$(sha256sum "$native/$next.dll" | cut -d' ' -f1)
mv "$native/$next.dll" "$native/$digest.dll"
printf 'time\t1000\nsite\tA\t1\t1\nconfig\tA\t1\nstatus\tA\t1\t0.5\t1\t0\nend\t1\n' > "$data/production-export/production-0.tsv"
for flavor in prod dev; do
    mkdir "$tmp/$flavor"
    unzip -q "$out/dedicated-$flavor.zip" -d "$tmp/$flavor"
    mv "$tmp/$flavor/Win64" "$data/server/MotorTown/Binaries/"
    shipped=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["nativeBuild"])' "$tmp/$flavor/manifest.json")
    wine 'Z:\lua.exe' 'Z:\test.lua' "$flavor" "$shipped" "$digest" "$next"
    rm -rf "$data/server/MotorTown/Binaries/Win64"
done
