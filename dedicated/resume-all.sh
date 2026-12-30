#!/usr/bin/env bash
# Run locally as the operator with private access to Fleet Resume's data directory.
# Usage: resume-all.sh <game-root>/mtmod/data/rafal.fleet-resume
set -euo pipefail
dir=${1:?usage: resume-all.sh <game-root>/mtmod/data/rafal.fleet-resume}
exec 9>"$dir/admin.lock"
flock -n 9 || { echo "Another resume request is running" >&2; exit 1; }
token=$(python -c "import uuid;print(uuid.uuid4().hex)")
until_time=$(($(date +%s)+35))
printf "%s %s\n" "$token" "$until_time" > "$dir/resume.tmp"
mv "$dir/resume.tmp" "$dir/resume-request"
trap 'rm -f "$dir/resume-$token" "$dir/resume-request" "$dir/resume.tmp"' EXIT
while test "$(date +%s)" -le "$until_time"; do
  if test -s "$dir/resume-$token"; then
    cat "$dir/resume-$token"
    exit 0
  fi
  sleep 1
done
echo "Timed out waiting for the game thread" >&2
exit 1
