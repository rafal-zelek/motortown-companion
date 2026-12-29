#!/usr/bin/env bash
# Stage a release on the operator's disk; the target must not already exist.
set -euo pipefail
umask 077
if [[ $# != 4 || ! $2 =~ ^[0-9a-f]{64}$ || ! $3 =~ ^(prod|dev)$ ]]; then
  echo "usage: $0 RELEASE_DIRECTORY EXPECTED_MANIFEST_SHA256 prod|dev NEW_STAGING_DIRECTORY" >&2
  exit 2
fi
bundle=$(cd "$1" && pwd -P)
manifest="$bundle/release-manifest.json"
[[ $(shasum -a 256 "$manifest" | cut -d' ' -f1) == "$2" ]] || { echo "incorrect release manifest digest" >&2; exit 1; }
flavor=$3
name="dedicated-$flavor"
file="$name.zip"
expected=$(jq -er --arg name "$name" --arg file "$file" \
  '.components[$name] | select(.file == $file) | .sha256' "$manifest")
protocol=$(jq -er '.protocols.cargo | select(type == "number" and . > 0 and . == floor)' "$manifest")
version=$(jq -er --arg name "$name" '.components[$name].version' "$manifest")
[[ $(shasum -a 256 "$bundle/$file" | cut -d' ' -f1) == "$expected" ]] || { echo "incorrect dedicated package digest" >&2; exit 1; }
mkdir "$4"
cd "$4"
unzip -q "$bundle/$file"
jq -e --arg v "$version" --arg f "$flavor" --argjson protocol "$protocol" '.flavor == $f and .version == $v and .cargoProtocol == $protocol' manifest.json >/dev/null
jq -r '.sha256 | to_entries[] | "\(.value)  \(.key)"' manifest.json | shasum -a 256 -c - >/dev/null
printf 'staged %s %s %s\n' "$name" "$version" "$expected"
