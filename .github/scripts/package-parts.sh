#!/usr/bin/env bash
# build.sh already produced the Windows binary.
set -euo pipefail
(cd frontend && npm run build:static)
git archive --format=tar.gz --mtime=@0 --prefix=market-api/ --output=dist/market-api.tar.gz HEAD:market-api
python3 release/manifest.py create dist
python3 release/manifest.py verify dist
