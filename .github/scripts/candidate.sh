#!/usr/bin/env bash
# Resolve a published RC and verify the original five files against its annotated tag.
set -euo pipefail
version=$(jq -er .version frontend/package.json)
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
[[ "$RC" == "v$version-rc.${RC##*.}" && "${RC##*.}" =~ ^[1-9][0-9]*$ ]]
[[ "$(gh release view "$RC" --json isDraft,isPrerelease --jq '.isPrerelease and (.isDraft | not)')" == true ]]
source=$(git rev-parse "refs/tags/$RC^{commit}")
marker=$(git for-each-ref --format='%(contents:subject)' "refs/tags/$RC")
[[ "$marker" =~ ^SHA256SUMS:([a-f0-9]{64})$ ]]
expected=${BASH_REMATCH[1]}
mkdir -p dist
cd dist
gh release download "$RC" --pattern SHA256SUMS --pattern MotorTownCompanion.exe --pattern 'motortown-companion_*.tar.gz'
test "$(sha256sum SHA256SUMS | cut -d' ' -f1)" = "$expected"
sha256sum MotorTownCompanion.exe motortown-companion_*.tar.gz | LC_ALL=C sort > actual
test "$(wc -l < actual)" -eq 5
LC_ALL=C sort SHA256SUMS | cmp - actual
sha256sum MotorTownCompanion.exe > MotorTownCompanion.exe.sha256
git show "$source:RELEASE_NOTES.md" > RELEASE_NOTES.md
git show "$source:THIRD_PARTY.txt" > THIRD_PARTY.txt
cp ../LICENSE .
echo "source=$source" >> "$GITHUB_OUTPUT"
echo "tag=v$version" >> "$GITHUB_OUTPUT"
echo "Promoting $RC from $source with SHA256SUMS $expected" >> "$GITHUB_STEP_SUMMARY"
