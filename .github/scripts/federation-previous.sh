#!/usr/bin/env bash
# Find and verify the current published Federation baseline before extracting its manifests.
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

previous_dir=$(mktemp -d "$RUNNER_TEMP/federation-previous.XXXXXX")
trap 'rm -rf -- "$previous_dir"' EXIT
gh release download "$previous_tag" --repo "$GITHUB_REPOSITORY" --pattern '*' --dir "$previous_dir"
"$RUNNER_TEMP/mtmod" release verify --directory "$previous_dir" --keyring "$TRUST_KEYRING"

mkdir "$RUNNER_TEMP/previous-manifests"
python3 - "$previous_dir" "$RUNNER_TEMP/previous-manifests" "$RELEASE_REPOSITORY" "$previous_tag" <<'PY'
import json
import re
from pathlib import Path
import sys
import zipfile

release, manifests = map(Path, sys.argv[1:3])
repository, tag = sys.argv[3:]
root = json.loads((release / "release-manifest.json").read_bytes())
if (root["repository"], root["tag"], root["release"]) != (repository, tag, tag.removeprefix("federation-v")):
    raise SystemExit("Signed baseline repository, tag or release version does not match GitHub")

artifacts = root["artifacts"]
paths = {a["packagePath"] for a in artifacts}
if len(artifacts) != len(paths) or not {"dedicated-prod", "dedicated-dev"}.issubset(paths):
    raise SystemExit("Signed baseline must contain distinct package paths for the dedicated prod/dev pair")
for artifact in artifacts:
    package_path = artifact["packagePath"]
    if re.fullmatch(r"[a-z0-9][a-z0-9._-]*", package_path) is None:
        raise SystemExit("Invalid signed baseline package path")
    with zipfile.ZipFile(release / artifact["asset"]) as archive:
        manifest = archive.read(artifact["manifestPath"])
    (manifests / (package_path + ".toml")).write_bytes(manifest)
PY
