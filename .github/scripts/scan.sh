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
jq -e --arg sha "$sha" '
  .meta.file_info.sha256 == $sha and
  (.data.attributes.stats | .malicious == 0 and .suspicious == 0 and
    ((.undetected + .harmless) > 0))
' <<<"$report" >/dev/null || { echo "VirusTotal check failed"; exit 1; }
sha256sum --check "$file.sha256"
echo "digest=$sha" >> "$GITHUB_OUTPUT"
echo "VirusTotal passed for SHA-256 $sha." >> "$GITHUB_STEP_SUMMARY"
