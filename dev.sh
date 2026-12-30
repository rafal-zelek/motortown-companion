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
# A new build can take a few seconds to start.
launcher=
for ((i = 0; i < 150; i++)); do
  launcher=$(sed -n 's|^Settings: http://[^/]*|Launcher: http://127.0.0.1:5180|p' dist/dev.log)
  if [[ -n "$launcher" ]] || ! kill -0 "$server" 2>/dev/null; then break; fi
  sleep 0.2
done
if [[ -z "$launcher" ]]; then
  echo 'Companion did not start:' >&2
  cat dist/dev.log >&2
  exit 1
fi
echo "$launcher"
cd frontend
npm run dev
