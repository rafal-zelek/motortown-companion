#!/usr/bin/env bash
# Resolve a published RC and verify the original Windows executable and the complete distribution against their annotated tag.
set -euo pipefail
version=$(jq -er .version frontend/package.json)
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
[[ "$RC" == "v$version-rc.${RC##*.}" && "${RC##*.}" =~ ^[1-9][0-9]*$ ]]
[[ "$(gh release view "$RC" --json isDraft,isPrerelease --jq '.isPrerelease and (.isDraft | not)')" == true ]]
# Federation promotes the RC's signed mod only after the application is published.
if [[ "$(gh release view "$RC" --json assets --jq 'any(.assets[]; .name == "mtmod-federation.zip" and .state == "uploaded")')" != true ]]; then
  echo "::error::$RC has no uploaded mtmod-federation.zip asset (the signed dedicated mod). Nothing was published. Re-run the failed federation job of the $RC Pre-release run, or test a new RC."
  exit 1
fi
source=$(git rev-parse "refs/tags/$RC^{commit}")
marker=$(git for-each-ref --format='%(contents:subject)' "refs/tags/$RC")
if [[ "$marker" =~ ^SHA256SUMS:[a-f0-9]{64}$ ]]; then
  echo "::error::This candidate covers only the Windows EXE. Test and promote the next complete RC for v$version."
  exit 1
fi
[[ "$marker" =~ ^SHA256SUMS:([a-f0-9]{64})[[:space:]]MANIFEST:([a-f0-9]{64})$ ]]
expected=${BASH_REMATCH[1]}
manifest=${BASH_REMATCH[2]}
mkdir -p dist
cd dist
gh release download "$RC" --pattern SHA256SUMS --pattern MotorTownCompanion.exe \
  --pattern release-manifest.json --pattern companion-web.tar.gz --pattern market-api.tar.gz
test "$(sha256sum release-manifest.json | cut -d' ' -f1)" = "$manifest"
python3 ../release/manifest.py verify .
test "$(jq -er .release release-manifest.json)" = "$version"
test "$(sha256sum SHA256SUMS | cut -d' ' -f1)" = "$expected"
sha256sum MotorTownCompanion.exe > actual
cmp SHA256SUMS actual
sha256sum MotorTownCompanion.exe > MotorTownCompanion.exe.sha256
git show "$source:RELEASE_NOTES.md" > RELEASE_NOTES.md
git show "$source:THIRD_PARTY.txt" > THIRD_PARTY.txt
cp ../LICENSE .
echo "source=$source" >> "$GITHUB_OUTPUT"
echo "tag=v$version" >> "$GITHUB_OUTPUT"
echo "Promoting $RC from $source with SHA256SUMS $expected" >> "$GITHUB_STEP_SUMMARY"
