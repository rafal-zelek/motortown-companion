"""Activate and confirm operator-provided Lua or a native sampler on a development server."""
import argparse
import fcntl
import hashlib
import json
import re
import shutil
import sys
import tarfile
import tempfile
import time
import uuid
from pathlib import Path


def publish(path, text):
    staged = path.with_suffix(".tmp")
    staged.write_text(text)
    staged.replace(path)


def wait_until(check, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if result := check():
            return result
        time.sleep(0.1)
    return None


def reload_lua(root, timeout):
    state = root / "production-export"
    scripts = root / "server/MotorTown/Binaries/Win64/ue4ss/Mods/ProductionExport/Scripts"
    names = {"Drivers.lua", "CheckpointStore.lua", "Checkpoint.lua", "NativeProduction.lua", "main.lua"}
    beat = int((state / "reload-heartbeat").read_text())
    if not 0 <= time.time() - beat <= 8:
        raise ValueError("watcher offline")

    def activate():
        token = uuid.uuid4().hex
        publish(state / "reload-request", token)
        ack = state / "reload-loaded"
        return wait_until(lambda: ack.exists() and ack.read_text() == token and token, timeout)

    with tempfile.TemporaryDirectory(dir=scripts.parent) as tmp:
        stage = Path(tmp)
        previous = stage / "previous"
        previous.mkdir()
        with tarfile.open(fileobj=sys.stdin.buffer, mode="r|*") as incoming:
            seen = set()
            for item in incoming:
                if item.name not in names - seen or not item.isreg() or not 0 < item.size <= 1024 * 1024:
                    raise ValueError("unexpected Lua input")
                (stage / item.name).write_bytes(incoming.extractfile(item).read())
                seen.add(item.name)
            if seen != names:
                raise ValueError("incomplete Lua package")
        for name in names:
            shutil.copyfile(scripts / name, previous / name)
        try:
            for name in names:
                (stage / name).replace(scripts / name)
            token = activate()
            if token is None:
                raise RuntimeError("exporter did not acknowledge")
            print("ProductionExport loaded", token)
        except BaseException:
            for name in names:
                (previous / name).replace(scripts / name)
            print("restored previous files; reload acknowledgement:", activate(), file=sys.stderr)
            raise


def activate_native(root, timeout, digest, build):
    if not re.fullmatch(r"[a-f0-9]{64}", digest) or not re.fullmatch(r"[a-f0-9]{32}", build):
        raise ValueError("invalid digest or build identity")
    native = root / "production-native"
    selector = native / "active"
    previous = selector.read_text() if selector.exists() else None
    sample = root / "production-export/native-sample.json"

    def stamp():
        try:
            stat = sample.stat()
            return stat.st_ino, stat.st_mtime_ns
        except FileNotFoundError:
            return None

    with tempfile.TemporaryDirectory(dir=native) as tmp:
        upload = Path(tmp) / "upload"
        with upload.open("wb") as target:
            shutil.copyfileobj(sys.stdin.buffer, target)
        with upload.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                raise ValueError("native checksum mismatch")
        upload.chmod(0o444)
        upload.replace(native / (digest + ".dll"))
    before = stamp()

    def confirmed():
        if stamp() in (None, before):
            return None
        try:
            data = json.loads(sample.read_bytes())
        except (FileNotFoundError, ValueError):
            return None
        return data if data.get("build") == build else None

    try:
        publish(selector, digest)
        result = wait_until(confirmed, timeout)
        if result is None:
            raise RuntimeError("candidate did not publish the expected build")
        print(json.dumps(result))
    except BaseException:
        if previous is None:
            selector.unlink(missing_ok=True)
        else:
            publish(selector, previous)
        print("restored previous native selection", file=sys.stderr)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", type=Path, default=Path("/runtime"))
    parser.add_argument("--timeout", type=float, default=30)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("lua", help="read a five-file Lua tarstream from stdin")
    native = sub.add_parser("native", help="read a Windows DLL from stdin")
    native.add_argument("sha256")
    native.add_argument("build")
    args = parser.parse_args()
    state = args.runtime / ("production-native" if args.action == "native" else "production-export")
    if args.action == "native":
        state.mkdir(exist_ok=True)
    try:
        with (state / "activation.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if args.action == "lua":
                reload_lua(args.runtime, args.timeout)
            else:
                activate_native(args.runtime, args.timeout, args.sha256, args.build)
    except (OSError, ValueError, RuntimeError, tarfile.TarError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
