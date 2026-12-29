"""Exercise both shipped dev commands with a running Lua host and actual native shared objects."""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1]


def verify_dev_commands(package, runtime):
    game = runtime / "server/MotorTown/Binaries/Win64"
    shutil.copytree(package / "Win64", game)
    state = runtime / "production-export"
    state.mkdir()
    scripts = game / "ue4ss/Mods/ProductionExport/Scripts"
    native = scripts.parent / "native/production.dll"
    candidate = runtime / "candidate.dll"
    shipped_id, next_id = "1" * 32, "2" * 32
    for target, build in ((native, shipped_id), (candidate, next_id)):
        subprocess.run(["c++", "-std=c++17", "-shared", "-fPIC", "-I", SOURCE / "tests/posix",
                        f'-DBUILD_ID="{build}"', SOURCE / "mod/ProductionNative/production.cpp",
                        "-o", target], check=True)

    (state / "production-0.tsv").write_text("time\t1000\nsite\tA\t1\t1\nstatus\tA\t1\t0.5\t1\t0\nend\t1\n")
    interpreter = shutil.which("lua5.4")
    host_script = SOURCE / "tests/dev-host.lua"
    command = [interpreter, host_script] if interpreter else [
        sys.executable, "-c",
        "from lupa.lua54 import LuaRuntime; import sys; LuaRuntime().execute(open(sys.argv[1]).read())", host_script]
    env = dict(os.environ, MT_TEST_RUNTIME=str(runtime), MT_ENABLE_AUTO_REPAIR="0", MT_ENABLE_RESUME="0")
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env) as host:
        def tick():
            host.stdin.write("tick\n")
            host.stdin.flush()
            assert host.stdout.readline() == "tick\n"
            return json.loads((state / "native-sample.json").read_bytes())

        def activate(args, data, success=True):
            cmd = [sys.executable, package / "dev/reload.py", "--runtime", runtime, "--timeout", "1.5", *args]
            with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as action:
                action.stdin.write(data)
                action.stdin.close()
                deadline = time.monotonic() + 8
                while action.poll() is None and time.monotonic() < deadline:
                    tick()
                    time.sleep(0.03)
                if action.poll() is None:
                    action.kill()
                    raise AssertionError("operator command timed out")
                assert (action.returncode == 0) == success, action.stderr.read().decode()
                return action.stdout.read().decode()

        def bundle(body):
            out = io.BytesIO()
            with tarfile.open(fileobj=out, mode="w") as archive:
                for file in sorted(scripts.glob("*.lua")):
                    data = body if file.name == "main.lua" else file.read_bytes()
                    item = tarfile.TarInfo(file.name)
                    item.size = len(data)
                    archive.addfile(item, io.BytesIO(data))
            return out.getvalue()

        try:
            assert not (runtime / "production-native").exists()
            first = tick()
            assert first["build"] == shipped_id and first["inProgressSlots"] == 1
            lua_file = scripts / "main.lua"
            changed = lua_file.read_bytes() + b'\nlocal mark = assert(io.open("Z:/runtime/production-export/version","w")); mark:write("second"); mark:close()\n'
            reply = activate(["lua"], bundle(changed))
            assert (state / "reload-loaded").read_text() in reply and (state / "version").read_text() == "second"
            activate(["lua"], bundle(b'error("rejected fixture")\n'), success=False)
            assert lua_file.read_bytes() == changed and (state / "reload-request").read_text() == (state / "reload-loaded").read_text()
            blob = candidate.read_bytes()
            digest = hashlib.sha256(blob).hexdigest()
            activate(["native", "f" * 64, next_id], blob, success=False)
            assert not (runtime / "production-native/active").exists()
            # First-ever selection times out, returning to the shipped sampler.
            activate(["native", digest, "3" * 32], blob, success=False)
            assert tick()["build"] == shipped_id
            ack = json.loads(activate(["native", digest, next_id], blob))
            assert ack["processId"] == first["processId"] and ack["build"] == next_id
            # A subsequent failed activation restores the prior confirmed selector.
            original = native.read_bytes()
            activate(["native", hashlib.sha256(original).hexdigest(), "3" * 32], original, success=False)
            restored = tick()
            assert restored["build"] == next_id and restored["processId"] == first["processId"]
        finally:
            host.stdin.close()
            host.wait(timeout=5)
