#!/bin/sh
# Accept a tar containing exactly the five packaged Lua filenames, as regular files.
set -eu
dir=/runtime/production-export
mods=/runtime/server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/Scripts
exec 9>"$dir/reload.lock"
flock -n 9 || { echo "Another exporter reload is in progress" >&2; exit 1; }
python3 -c '
from pathlib import Path
import shutil, sys, tarfile, tempfile, time, uuid
state, mods = map(Path, sys.argv[1:])
beat = int((state / "reload-heartbeat").read_text())
if not 0 <= time.time() - beat <= 8:
    sys.exit("watcher offline")
names = {"Drivers.lua", "CheckpointStore.lua", "Checkpoint.lua", "NativeProduction.lua", "main.lua"}
with tempfile.TemporaryDirectory(dir=mods.parent) as tmp:
    stage = Path(tmp)
    previous = stage / "previous"
    previous.mkdir()
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|*") as incoming:
        seen = set()
        for item in incoming:
            if item.name not in names - seen or not item.isreg() or not 0 < item.size <= 1024 * 1024:
                sys.exit("unexpected Lua input")
            (stage / item.name).write_bytes(incoming.extractfile(item).read())
            seen.add(item.name)
        if seen != names:
            sys.exit("incomplete Lua package")
    def activate():
        token = uuid.uuid4().hex
        request = state / "reload-request.tmp"
        request.write_text(token)
        request.replace(state / "reload-request")
        ack = state / "reload-loaded"
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if ack.exists() and ack.read_text() == token:
                return token
            time.sleep(0.25)
        return None
    for name in names:
        shutil.copyfile(mods / name, previous / name)
    try:
        for name in names:
            (stage / name).replace(mods / name)
        token = activate()
        if not token:
            raise RuntimeError("exporter did not acknowledge")
        print("ProductionExport loaded", token)
    except BaseException:
        for name in names:
            (previous / name).replace(mods / name)
        print("restored previous files; reload acknowledgement:", activate(), file=sys.stderr)
        raise
' "$dir" "$mods"
