#!/usr/bin/env bash
# Run on the server host as the user that runs the game.
# Usage: resume-all.sh <game-root>/mtmod/data/rafal.fleet-resume
set -euo pipefail
dir=${1:?usage: resume-all.sh <game-root>/mtmod/data/rafal.fleet-resume}
dir=${dir%/}
# The game process can write here, so it could aim these names at other files of the operator.
[[ -O "$dir" ]] || { echo "Run this as the user that runs the game and owns $dir" >&2; exit 1; }
for path in "$dir" "$dir/admin.lock" "$dir/resume.tmp" "$dir/resume-request"; do
  if [[ -L "$path" ]]; then echo "Refusing the symbolic link $path" >&2; exit 1; fi
done
exec 9>>"$dir/admin.lock"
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
