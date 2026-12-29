#!/usr/bin/env bash
# build.sh already produced the verified UE4SS input and the Windows binary.
set -euo pipefail
(cd frontend && npm run build:static)
git archive --format=tar.gz --mtime=@0 --prefix=market-api/ --output=dist/market-api.tar.gz HEAD:market-api
python3 dedicated/package.py --version "$(jq -er .dedicated release/versions.json)" \
  --output dist/dedicated --loader dist/UE4SS_v4.0.0.zip
cp dist/dedicated/{dedicated-prod,dedicated-dev}.zip dist/
python3 release/manifest.py create dist
python3 release/manifest.py verify dist
