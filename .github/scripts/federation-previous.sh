#!/usr/bin/env bash
# Select the latest published Federation tag. mtmod verifies its signed contents.
set -euo pipefail

tag_pattern='^federation-v(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$'
[[ "$CANDIDATE_TAG" =~ $tag_pattern ]]

release_tags=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq '.[] | select(.draft == false and (.tag_name | startswith("federation-"))) | .tag_name')
if [[ -z "$release_tags" ]]; then
  if [[ "$BOOTSTRAP" != true ]]; then
    echo "::error::No Federation baseline. Enable bootstrap only for the initial release."
    exit 1
  fi
  echo "No previous Federation release."
  exit 0
fi
if [[ "$BOOTSTRAP" == true ]]; then
  echo "::error::Federation release history already exists. Disable bootstrap."
  exit 1
fi

while IFS= read -r tag; do
  if [[ ! "$tag" =~ $tag_pattern ]]; then
    echo "::error::Unexpected tag in the Federation release namespace."
    exit 1
  fi
done <<< "$release_tags"
previous_tag=$(sort -V <<< "$release_tags" | tail -n 1)
if [[ "$(printf '%s\n' "$previous_tag" "$CANDIDATE_TAG" | sort -V | tail -n 1)" != "$CANDIDATE_TAG" ]]; then
  echo "::error::Candidate version predates the current signed Federation release."
  exit 1
fi

previous_dir=dist/federation/previous
mkdir -p "$previous_dir"
gh release download "$previous_tag" --repo "$GITHUB_REPOSITORY" --pattern '*' --dir "$previous_dir"
jq -e --arg tag "$previous_tag" --arg version "${previous_tag#federation-v}" \
  '.tag == $tag and .release == $version' "$previous_dir/release-manifest.json" >/dev/null
