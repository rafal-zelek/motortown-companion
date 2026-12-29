#!/usr/bin/env bash
# Exercise the real tag and hash checks in an isolated repo with a fake release.
set -euo pipefail
script="$PWD/.github/scripts/candidate.sh"
manifest_tool="$PWD/release/manifest.py"
versions="$PWD/release/versions.json"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir frontend files release market-api
cp "$manifest_tool" "$versions" release/
echo '{"version":"1.0.0"}' > frontend/package.json
cp frontend/package.json market-api/package.json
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
echo 'test executable' > MotorTownCompanion.exe
sha256sum MotorTownCompanion.exe > SHA256SUMS
echo test-web > companion-web.tar.gz
tar -czf market-api.tar.gz -C .. market-api/package.json
python3 - <<'PYZIP'
import json
from zipfile import ZipFile
for flavor in ("prod", "dev"):
    with ZipFile(f"dedicated-{flavor}.zip", "w") as archive:
        archive.writestr("manifest.json", json.dumps({"version": "1.0.0", "flavor": flavor, "cargoProtocol": 1}))
PYZIP
python3 ../release/manifest.py create .
manifest=$(sha256sum release-manifest.json | cut -d' ' -f1)
hash=$(sha256sum SHA256SUMS | cut -d' ' -f1)
cd ..
git -c user.name=Test -c user.email=test@example.org tag -a "$RC" -m "SHA256SUMS:$hash MANIFEST:$manifest"
bash "$script"
grep -Fx "source=$(git rev-parse HEAD)" out
grep -Fx "tag=v1.0.0" out
reject() {
  if bash "$script" > /dev/null 2>&1; then echo "Unexpected promotion: $1"; exit 1; fi
  echo "Rejected $1"
}
RC=v1.0.0-rc.1.1 reject 'invalid version'
git -c user.name=Test -c user.email=test@example.org tag -a v1.0.0-rc.2 -m "SHA256SUMS:$hash"
RC=v1.0.0-rc.2 reject 'legacy single-artifact tag'
cp files/dedicated-prod.zip original.zip
echo changed >> files/dedicated-prod.zip
reject 'modified prod distribution'
cp original.zip files/dedicated-prod.zip
cp files/release-manifest.json original.json
echo ' ' >> files/release-manifest.json
reject 'replaced split manifest'
cp original.json files/release-manifest.json
echo changed >> files/MotorTownCompanion.exe
reject 'modified executable'
(cd files && sha256sum MotorTownCompanion.exe > SHA256SUMS)
reject 'replaced manifest'
