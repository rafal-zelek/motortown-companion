#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
(cd frontend && npm ci --no-fund --no-audit && npm run build)
go test ./...
mkdir -p dist
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o dist/MotorTownCompanion.exe ./cmd/companion
