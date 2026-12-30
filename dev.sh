#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p dist
(cd frontend && npm ci --no-fund --no-audit && npm run build)
go build -o dist/dev ./cmd/companion
go build -o dist/mock ./cmd/mock
COMPANION_CONFIG=dist/settings.json dist/dev -http 127.0.0.1:33341 -control 127.0.0.1:33343 -port 33340 -bind 127.0.0.1 -source '' -open=false >dist/dev.log 2>&1 &
server=$!
dist/mock &
driver=$!
trap 'kill "$server" "$driver" 2>/dev/null || true' EXIT
sleep 1
sed -n 's|^Settings: http://[^/]*|Launcher: http://127.0.0.1:5180|p' dist/dev.log
cd frontend
npm run dev
