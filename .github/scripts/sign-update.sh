#!/usr/bin/env bash
set -euo pipefail
: "${COMPANION_UPDATE_KEY:?Missing release key}"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '%s\n' "$COMPANION_UPDATE_KEY" > "$tmp/key"
unset COMPANION_UPDATE_KEY
openssl pkey -in "$tmp/key" -pubout -outform DER -out "$tmp/public"
test "$(tail -c 32 "$tmp/public" | openssl base64 -A)" = "$(cat update.pub)"
sha256sum MotorTownCompanion.exe | cmp - SHA256SUMS
{ printf '%s\n' "$TAG"; cat SHA256SUMS; } > "$tmp/manifest"
openssl pkeyutl -sign -inkey "$tmp/key" -rawin -in "$tmp/manifest" -out update.sig
openssl pkeyutl -verify -pubin -inkey "$tmp/public" -keyform DER -rawin -in "$tmp/manifest" -sigfile update.sig
