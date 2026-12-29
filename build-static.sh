#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/frontend"
npm run build -- --mode static --outDir ../dist/companion-web
cp ../internal/routing/maps/jeju.json ../THIRD_PARTY.txt ../dist/companion-web/
tar -czf ../dist/companion-web.tar.gz -C ../dist/companion-web .
