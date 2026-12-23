#!/usr/bin/env bash
set -euo pipefail
version=$(jq -er .version frontend/package.json)
for os in darwin linux; do
  for arch in arm64 amd64; do
    name="motortown-companion_${version}_$os-$arch.tar.gz"
    CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath -o dist/motortown-companion ./cmd/companion
    tar -czf "dist/$name" -C dist motortown-companion LICENSE THIRD_PARTY.txt
  done
done
(cd dist && sha256sum MotorTownCompanion.exe motortown-companion_*.tar.gz > SHA256SUMS)
