#!/usr/bin/env bash
# Make a standalone snapshot, including committed WAL data, on the host that owns the DB.
set -euo pipefail
umask 077
if [[ $# != 2 || ! -f $1 || ! -d $2 ]]; then
  echo "usage: $0 EXISTING_DB OUTPUT_PARENT" >&2
  exit 2
fi
db=$(cd "$(dirname "$1")" && pwd -P)/$(basename "$1")
out=$(mktemp -d "$2/market-snapshot.XXXXXXXX")
cd "$out"
python3 - "$db" <<'PYTHON'
import sqlite3
import sys
from pathlib import Path

with sqlite3.connect(Path(sys.argv[1]).as_uri() + "?mode=ro", uri=True) as source:
    with sqlite3.connect("market.sqlite") as snapshot:
        source.backup(snapshot)
        snapshot.execute("PRAGMA journal_mode=DELETE")
PYTHON
[[ $(sqlite3 -readonly market.sqlite 'PRAGMA integrity_check') == ok ]] || exit 1
sqlite3 -readonly -header -csv market.sqlite \
  'SELECT kind, source, COUNT(*) AS frames, MIN(at) AS oldest, MAX(at) AS newest FROM frames GROUP BY kind,source ORDER BY kind,source' > frames.csv
shasum -a 256 market.sqlite > SHA256SUMS
pwd -P
