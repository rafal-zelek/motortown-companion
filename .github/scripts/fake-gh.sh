#!/usr/bin/env bash
# "gh attestation verify" for the tests. $ATTESTATIONS has a line "sha256 workflow ref commit" for each attestation.
set -euo pipefail
[[ "$1 $2" == "attestation verify" ]] || exit 1
file=$3
shift 3
repo='' signer='' ref='' commit='' hosted=''
while (($#)); do
  case "$1" in
    --repo) repo=$2; shift ;;
    --signer-workflow) signer=$2; shift ;;
    --source-ref) ref=$2; shift ;;
    --source-digest) commit=$2; shift ;;
    --deny-self-hosted-runners) hosted=yes ;;
    *) echo "unknown flag $1" >&2; exit 1 ;;
  esac
  shift
done
[[ "$repo" == "$GH_REPO" && "$hosted" == yes && "$signer" == "$GH_REPO/.github/workflows/"* ]]
grep -qFx "$(sha256sum "$file" | cut -d' ' -f1) ${signer##*/} $ref $commit" "$ATTESTATIONS"
