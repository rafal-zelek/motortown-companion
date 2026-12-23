#!/usr/bin/env bash
# Run from a clean directory after the release job, including on job retries.
set -euo pipefail
version=${TAG#v}
[[ "$version" =~ ^[0-9]+[.][0-9]+[.][0-9]+(-rc[.][1-9][0-9]*)?$ ]]
suffix=
if [[ "$version" == *-rc.* ]]; then
  suffix=-rc
  test "$(gh release list --limit 100 --json tagName,isPrerelease,isDraft --jq '[.[] | select(.isPrerelease and (.isDraft | not))][0].tagName')" = "$TAG"
else
  test "$(gh api "repos/$GH_REPO/releases/latest" --jq .tag_name)" = "$TAG"
fi
gh release download "$TAG" --pattern 'motortown-companion_*.tar.gz' --pattern SHA256SUMS
test "$(sha256sum SHA256SUMS | cut -d' ' -f1)" = "$SUMS_DIGEST"
test "$(grep -c '  motortown-companion_' SHA256SUMS)" -eq 4
grep '  motortown-companion_' SHA256SUMS | sha256sum -c -
python3 "$GITHUB_WORKSPACE/.github/scripts/formula.py" "$version" > formula.rb

export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
jq -n '{auths:{"ghcr.io":{auth:((env.GITHUB_ACTOR + ":" + env.GH_TOKEN) | @base64)}}}' > "$DOCKER_CONFIG/config.json"
"$RUNNER_TEMP/image" "$version" "$SOURCE_COMMIT" "ghcr.io/$GH_REPO"

path="Formula/motortown-companion$suffix.rb"
args=(-f branch=main)
if git -C "$GITHUB_WORKSPACE" cat-file -e "HEAD:$path" 2>/dev/null; then
  args+=(-f "sha=$(git -C "$GITHUB_WORKSPACE" rev-parse "HEAD:$path")")
fi
gh api --silent --method PUT "repos/$GH_REPO/contents/$path" \
  -f "message=Update Homebrew formula for $TAG" -f "content=$(base64 < formula.rb | tr -d '\n')" "${args[@]}"
