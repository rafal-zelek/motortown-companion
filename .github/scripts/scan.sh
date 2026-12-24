#!/usr/bin/env bash
set -euo pipefail
: "${VT_API_KEY:?Missing VT_API_KEY}"
file=MotorTownCompanion.exe
sha256sum --check "$file.sha256"
sha=$(sha256sum "$file" | cut -d' ' -f1)
api=https://www.virustotal.com/api/v3
vt() {
  curl --silent --show-error --fail --max-time 120 --connect-timeout 15 \
    --header "x-apikey: $VT_API_KEY" "$@"
}
id=$(vt --form "file=@$file" "$api/files" | jq -er '.data.id | strings | select(length > 0) | @uri')
echo "Submitted SHA-256 $sha"
for attempt in {1..36}; do
  sleep 20
  report=$(vt --retry 2 "$api/analyses/$id")
  status=$(jq -er '.data.attributes.status' <<<"$report")
  echo "VirusTotal poll $attempt: $status"
  case "$status" in
    queued|in-progress) continue ;;
    completed) break ;;
    *) exit 1 ;;
  esac
done
[[ "$status" == completed ]] || { echo "VirusTotal timed out"; exit 1; }
jq '.data.attributes | .stats, (.results[] | select(.category == "malicious" or .category == "suspicious") | {engine_name, category, result})' <<<"$report"
verdict=$(jq -er --arg sha "$sha" --arg allow "${ALLOW_KNOWN_ISSUE:-false}" \
  -f "$(dirname "$0")/verdict.jq" <<<"$report")
test "$(sha256sum "$file" | cut -d' ' -f1)" = "$sha"
if [[ "$sha" == "6301d01d98cd0d63304c6174ef2a046c127cc9436eb17c422712a2823ffb4cb0" ]]; then
  warning="VirusTotal flagged this EXE on 24 December 2026. Bkav reported W32.Malware.B29D261D and Symantec reported ML.Attribute.HighConfidence. The maintainer reviewed the source and believes these are false positives. Neither vendor has confirmed that assessment."
  echo "::warning::$warning"
  printf '> **%s**\n> SHA-256: %s\n\n' "$warning" "$sha" > warning.md
  cat RELEASE_NOTES.md >> warning.md
  mv warning.md RELEASE_NOTES.md
  echo "$warning" >> "$GITHUB_STEP_SUMMARY"
else
  test "$verdict" = clean
fi
echo "digest=$sha" >> "$GITHUB_OUTPUT"
echo "VirusTotal: $verdict for SHA-256 $sha." >> "$GITHUB_STEP_SUMMARY"
