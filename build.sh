#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if (($#)); then echo 'Usage: ./build.sh' >&2; exit 2; fi
mkdir -p dist
bash mod/build.sh
uv run mod/tests/offline.py
python3 mod/package.py
(cd frontend && npm ci --no-fund --no-audit && npm run build)
go test ./cmd/... ./internal/...
export GOOS=windows GOARCH=amd64 CGO_ENABLED=0
go vet -tags phoneintegration ./cmd/companion
version=$(node -p "require('./frontend/package.json').version")
key=$(cat mod/update.pub)
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ && "$key" =~ ^[a-zA-Z0-9+/]{43}=$ ]]
go build -tags phoneintegration -trimpath -ldflags="-H windowsgui -X main.appVersion=v$version" -o dist/MotorTownCompanion.exe ./cmd/companion
cd dist
sha256sum MotorTownCompanion.exe | tee MotorTownCompanion.exe.sha256 > SHA256SUMS
sha256sum --check SHA256SUMS
