#!/usr/bin/env bash
# Exercise the real tag and hash checks in an isolated repo with a fake release.
set -euo pipefail
script="$PWD/.github/scripts/candidate.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir frontend files
echo '{"version":"1.0.0"}' > frontend/package.json
touch RELEASE_NOTES.md THIRD_PARTY.txt LICENSE
git add .
git -c user.name=Test -c user.email=test@example.org commit -qm test
export RC=v1.0.0-rc.1 GITHUB_OUTPUT="$tmp/out" GITHUB_STEP_SUMMARY="$tmp/summary"
export PATH="$tmp:$PATH"
cat > gh <<'MOCK'
#!/usr/bin/env bash
case "$2" in
  view) echo true ;;
  download) cp ../files/* . ;;
  *) exit 1 ;;
esac
MOCK
chmod +x gh
cd files
for f in MotorTownCompanion.exe motortown-companion_1.0.0_{darwin,linux}-{arm64,amd64}.tar.gz; do
  echo "$f" > "$f"
done
sha256sum MotorTownCompanion.exe motortown-companion_*.tar.gz > SHA256SUMS
hash=$(sha256sum SHA256SUMS | cut -d' ' -f1)
cd ..
git -c user.name=Test -c user.email=test@example.org tag -a "$RC" -m "SHA256SUMS:$hash"
bash "$script"
grep -Fx "source=$(git rev-parse HEAD)" out
grep -Fx "tag=v1.0.0" out
reject() {
  if bash "$script" > /dev/null 2>&1; then echo "Unexpected promotion: $1"; exit 1; fi
  echo "Rejected $1"
}
RC=v1.0.0-rc.1.1 reject 'invalid version'
echo changed >> files/MotorTownCompanion.exe
reject 'modified executable'
(cd files && sha256sum MotorTownCompanion.exe motortown-companion_*.tar.gz > SHA256SUMS)
reject 'replaced manifest'
