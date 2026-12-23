#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
case "$*" in
  ""|--all) ;;
  *) echo "Usage: ./build.sh [--all]" >&2; exit 2 ;;
esac
(cd frontend && npm ci --no-fund --no-audit && npm run build)
go test ./...
mkdir -p dist
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o dist/MotorTownCompanion.exe ./cmd/companion
if [[ ${1:-} == --all ]]; then
  cp LICENSE THIRD_PARTY.txt RELEASE_NOTES.md dist/
  bash .github/scripts/ports.sh
  go build -o dist/mock ./cmd/mock
fi
