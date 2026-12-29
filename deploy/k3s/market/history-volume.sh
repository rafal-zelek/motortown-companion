#!/usr/bin/env bash
# The transfer pod is available only in the writer=false chart configuration.
set -euo pipefail
umask 077
if [[ $# != 5 ]]; then
  echo "usage: $0 CONTEXT NAMESPACE RELEASE import|import-legacy|export SNAPSHOT_DIRECTORY" >&2
  exit 2
fi
context=$1 ns=$2 release=$3 operation=$4 dir=$5
k=(kubectl --context "$context" -n "$ns")
pod="$release-transfer"
[[ -n $context && -n $ns && -n $release ]] || exit 2
replicas=$("${k[@]}" get deploy "$release-market" -o 'jsonpath={.spec.replicas}')
[[ $replicas == 0 ]] || { echo "stop the writer before transfer" >&2; exit 1; }
pods=$("${k[@]}" get pods -l "app=$release-market" -o name)
if [[ -n $pods ]]; then
  echo 'Wait for the collector pod to terminate.' >&2
  exit 1
fi
case $operation in
  import|import-legacy)
    (cd "$dir" && shasum -a 256 -c SHA256SUMS)
    id=$("${k[@]}" get deploy "$release-market" -o 'jsonpath={.spec.template.spec.containers[0].env[?(@.name=="MOTORTOWN_SERVER_ID")].value}')
    [[ -n $id ]] || exit 1
    digest=$(shasum -a 256 "$dir/market.sqlite" | cut -d' ' -f1)
    "${k[@]}" exec -i "$pod" -- python -B -c '
import hashlib, os, shutil, sqlite3, sys, tempfile
from pathlib import Path
root = Path("/history")
target = root / "market.sqlite"
if any(root.glob("market.sqlite*")):
    sys.exit("destination already contains history; use a fresh claim")
with tempfile.NamedTemporaryFile(dir=root) as tmp:
    shutil.copyfileobj(sys.stdin.buffer, tmp)
    tmp.flush()
    os.fsync(tmp.fileno())
    tmp.seek(0)
    if hashlib.file_digest(tmp, "sha256").hexdigest() != sys.argv[1]:
        sys.exit("transfer checksum mismatch")
    with sqlite3.connect(f"file:{tmp.name}?immutable=1", uri=True) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            sys.exit("invalid history")
        columns = [(r[1], r[2], r[5]) for r in db.execute("PRAGMA table_info(frames)")]
        expected = [("kind","TEXT",1), ("shard","INTEGER",2), ("at","INTEGER",3), ("source","TEXT",4), ("payload","BLOB",0)]
        if columns != expected or db.execute("PRAGMA user_version").fetchone()[0] != 0:
            sys.exit("unsupported history schema")
        bound = db.execute("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?", ("table","market_identity")).fetchone()
        if bool(bound) != (sys.argv[3] == "import"):
            sys.exit("use import for bound history, import-legacy only for a verified unbound legacy DB")
        if bound:
            key = hashlib.sha256(sys.argv[2].encode()).hexdigest()[:16]
            if db.execute("SELECT server_key FROM market_identity WHERE id=1").fetchone() != (key,):
                sys.exit("snapshot belongs to another world")
    os.link(tmp.name, target)
' "$digest" "$id" "$operation" < "$dir/market.sqlite"
    ;;
  export)
    mkdir "$dir"
    # Produce a standalone copy even if the terminated writer left committed WAL frames.
    "${k[@]}" exec "$pod" -- python -B -c '
import shutil, sqlite3, sys, tempfile
with tempfile.TemporaryDirectory(dir="/history") as work:
    path = work + "/snapshot"
    with sqlite3.connect("file:/history/market.sqlite?mode=ro", uri=True) as db:
        with sqlite3.connect(path) as copy:
            db.backup(copy)
            copy.execute("PRAGMA journal_mode=DELETE")
    with open(path, "rb") as f:
        shutil.copyfileobj(f, sys.stdout.buffer)
' > "$dir/market.sqlite"
    [[ $(sqlite3 -readonly "$dir/market.sqlite" 'PRAGMA integrity_check') == ok ]] || exit 1
    sqlite3 -readonly "$dir/market.sqlite" 'SELECT count(*) FROM frames'
    (cd "$dir" && shasum -a 256 market.sqlite > SHA256SUMS)
    ;;
  *) exit 2 ;;
esac
