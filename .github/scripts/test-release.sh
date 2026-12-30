#!/usr/bin/env bash
# Run the shell steps of manual.yml's release job and of publish.yml against a fake GitHub.
set -euo pipefail
repo=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
step() { # workflow, job, name of the step
  ruby -ryaml -e 'puts YAML.load_file(ARGV[0])["jobs"][ARGV[1]]["steps"].find { |s| s["name"] == ARGV[2] }.fetch("run")' \
    "$repo/.github/workflows/$1" "$2" "$3"
}
step manual.yml release 'Download and check the scanned files' > "$tmp/check.sh"
step manual.yml release 'Tag the files and create a draft release' > "$tmp/draft.sh"
step publish.yml publish 'Download the draft and compare it with its tag and its build' > "$tmp/publish.sh"

export GH_REPO=owner/app GITHUB_SHA=1111111111111111111111111111111111111111 TAG=v1.0.0-rc.1 ARTIFACT=7 GITHUB_RUN_ID=5
export SOURCE_COMMIT=$GITHUB_SHA ATTESTATIONS=$tmp/attestations STORE=$tmp/store GITHUB_STEP_SUMMARY=$tmp/summary
export FAKE_ATTESTATION=$repo/.github/scripts/fake-gh.sh PATH="$tmp/bin:$PATH"
mkdir "$tmp/bin" "$STORE"
cat > "$tmp/bin/gh" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  attestation*) exec bash "$FAKE_ATTESTATION" "$@" ;;
  *actions/artifacts/7/zip) cat "$STORE/../package.zip" ;;
  *actions/runs/5/jobs*) jq -nc --argjson group "$RUNNER_GROUP" '{name: "build", runner_group_id: $group, runner_group_name: "GitHub Actions"}' ;;
  *commits/main*) echo "$GITHUB_SHA" ;;
  *matching-refs*) echo 0 ;;
  *git/tags\ -f*)
    for arg; do case "$arg" in message=*) message=${arg#*=} ;; object=*) object=${arg#*=} ;; esac; done
    jq -n --arg m "$message" --arg o "$object" '{message: $m, object: {sha: $o}}' > "$STORE/../tag.json"
    echo tagsha ;;
  *git/refs\ -f*) ;;
  *git/ref/tags/*) echo tagsha ;;
  *git/tags/tagsha*) jq -r "${@: -1}" "$STORE/../tag.json" ;;
  release\ create*) for arg; do if [[ -f "$arg" ]]; then cp "$arg" "$STORE/"; fi; done ;;
  release\ view*) echo true ;;
  release\ download*) cp "$STORE"/* . ;;
  workflow\ run\ publish.yml\ --ref\ *) ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$tmp/bin/gh"
if ! sha256sum --version 2> /dev/null | grep -q GNU; then # The one of macOS has no --strict.
  # shellcheck disable=SC2016
  printf '#!/bin/bash\nexec shasum -a 256 "$@"\n' > "$tmp/bin/sha256sum"
  chmod +x "$tmp/bin/sha256sum"
fi

mkdir "$tmp/files" "$tmp/release"
cd "$tmp/files"
for file in MotorTownCompanion.exe companion-web.tar.gz market-api.tar.gz LICENSE THIRD_PARTY.txt RELEASE_NOTES.md; do echo "$file" > "$file"; done
sha256sum MotorTownCompanion.exe | tee SHA256SUMS > MotorTownCompanion.exe.sha256
for file in MotorTownCompanion.exe companion-web.tar.gz market-api.tar.gz; do
  jq -n --arg file "$file" --arg sha "$(sha256sum "$file" | cut -d' ' -f1)" '{key: $file, value: {file: $file, sha256: $sha}}'
done | jq -s '{components: from_entries}' > release-manifest.json
python3 -c 'import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as z: [z.write(f) for f in sys.argv[2:]]' "$tmp/package.zip" ./*
DIGEST=$(sha256sum MotorTownCompanion.exe | cut -d' ' -f1)
export DIGEST
cd "$tmp/release"
if RUNNER_GROUP=1 bash "$tmp/check.sh" > /dev/null 2>&1; then echo 'Unexpected release: built on a self-hosted runner'; exit 1; fi
echo 'Rejected a build on a self-hosted runner'
export RUNNER_GROUP=0
bash "$tmp/check.sh"
bash "$tmp/draft.sh"

attest() { # workflow, ref, commit
  (cd "$STORE" && for file in MotorTownCompanion.exe companion-web.tar.gz market-api.tar.gz release-manifest.json; do
    echo "$(sha256sum "$file" | cut -d' ' -f1) $1 $2 $3"
  done) > "$ATTESTATIONS"
}
publish() { (d=$(mktemp -d "$tmp/run.XXXX") && cd "$d" && RUNNER_TEMP=$d bash "$tmp/publish.sh"); }
reject() {
  if publish > /dev/null 2>&1; then echo "Unexpected publication: $1"; exit 1; fi
  echo "Rejected $1"
}
attest manual.yml refs/heads/main "$SOURCE_COMMIT"
publish
: > "$ATTESTATIONS"
reject 'files without a build attestation'
attest manual.yml refs/heads/other "$SOURCE_COMMIT"
reject 'a build from another branch'
attest manual.yml refs/heads/main 2222222222222222222222222222222222222222
reject 'a build of another commit'
attest other.yml refs/heads/main "$SOURCE_COMMIT"
reject 'a build by another workflow'
attest manual.yml refs/heads/main "$SOURCE_COMMIT"
grep -v "^$(sha256sum "$STORE/market-api.tar.gz" | cut -d' ' -f1)" "$ATTESTATIONS" > "$tmp/fewer"
mv "$tmp/fewer" "$ATTESTATIONS"
reject 'one file without a build attestation'
if grep -rn 'vars.CI_RUNNER\|runs-on:.*self-hosted' "$repo/.github/workflows"; then echo 'A workflow uses a self-hosted runner'; exit 1; fi
