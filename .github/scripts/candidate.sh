#!/usr/bin/env bash
# Resolve a published RC and verify the original Windows executable and the complete distribution against their annotated tag.
set -euo pipefail
version=$(jq -er .version frontend/package.json)
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
[[ "$RC" == "v$version-rc.${RC##*.}" && "${RC##*.}" =~ ^[1-9][0-9]*$ ]]
[[ "$(gh release view "$RC" --json isDraft,isPrerelease --jq '.isPrerelease and (.isDraft | not)')" == true ]]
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
attested() { # file, workflow, ref
  gh attestation verify "$1" --repo "$GH_REPO" --signer-workflow "$GH_REPO/.github/workflows/$2" \
    --source-ref "$3" --source-digest "$source" --deny-self-hosted-runners
}
# Anyone who can write releases can replace assets and move the tag, but not attest the result.
for file in MotorTownCompanion.exe companion-web.tar.gz market-api.tar.gz release-manifest.json; do
  attested "$file" publish.yml "refs/tags/$RC"
  attested "$file" manual.yml refs/heads/main
done
attested SHA256SUMS publish.yml "refs/tags/$RC"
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
