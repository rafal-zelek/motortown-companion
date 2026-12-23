#!/usr/bin/env bash
set -euo pipefail
version=$(jq -er .version frontend/package.json)
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
archives=()
for os in darwin linux; do
  for arch in arm64 amd64; do
    name="motortown-companion_${version}_$os-$arch.tar.gz"
    CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build -trimpath -o dist/motortown-companion ./cmd/companion
    tar --format ustar -czf "dist/$name" -C dist motortown-companion LICENSE THIRD_PARTY.txt
    archives+=("$name")
  done
done
cd dist
sha256sum MotorTownCompanion.exe > MotorTownCompanion.exe.sha256
sha256sum MotorTownCompanion.exe "${archives[@]}" > SHA256SUMS
sha256sum -c SHA256SUMS
