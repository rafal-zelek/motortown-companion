#!/bin/sh
set -eu
test "${#1}" = 64 && test "${#2}" = 32 || exit 2
case "$1$2" in *[!0-9a-f]*) exit 2;; esac
dir=/runtime/production-native
mkdir -p "$dir"
exec 9>"$dir/activation.lock"
flock -n 9 || exit 1
previous=""
if test -f "$dir/active"; then previous=$(cat "$dir/active"); fi
if test -f /runtime/production-export/native-sample.json; then
    before=$(stat -c %y /runtime/production-export/native-sample.json)
else
    before=
fi
stage=$(mktemp "$dir/.upload.XXXXXX")
trap 'rm -f "$stage"' EXIT
cat > "$stage"
echo "$1  $stage" | sha256sum -c - >&2
chmod 0444 "$stage"
mv -f "$stage" "$dir/$1.dll"
printf %s "$1" > "$dir/.next"
mv "$dir/.next" "$dir/active"
i=0
while test "$i" -lt 30; do
    if test -f /runtime/production-export/native-sample.json &&
       test "$(stat -c %y /runtime/production-export/native-sample.json)" != "$before" &&
       grep -q "\"build\":\"$2\"" /runtime/production-export/native-sample.json; then
        cat /runtime/production-export/native-sample.json
        exit 0
    fi
    sleep 1
    i=$((i+1))
done
if test -n "$previous"; then
    printf %s "$previous" > "$dir/.next"
    mv "$dir/.next" "$dir/active"
else
    rm -f "$dir/active"
fi
echo "No sample from selected build $2; restored previous selection" >&2
exit 1
