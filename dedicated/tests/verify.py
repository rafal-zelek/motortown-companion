"""Offline checks of the mod and Cargo service sources. Use Lua 5.4 or the lupa.lua54 binding."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import tomllib
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SOURCE = Path(__file__).resolve().parents[1]


def lua(script, *args):
    interpreter = shutil.which("lua5.4")
    if interpreter:
        subprocess.run([interpreter, script, *args], check=True)
    else:
        from lupa.lua54 import LuaRuntime

        runtime = LuaRuntime()
        runtime.globals().arg = runtime.table_from([str(a) for a in args])
        runtime.execute(script.read_text())


def stage(out):
    """The mods as mod/build.sh stages them, each complete without the others."""
    subprocess.run([SOURCE / "mod/stage.sh", out], check=True)
    recipe = tomllib.loads((SOURCE.parent / "creator-release.toml").read_text(encoding="utf-8"))
    mods = {m["id"]: m for m in recipe["mods"] if m["target"] == "dedicated"}
    assert {p.name for p in out.iterdir()} == set(mods)
    for mod_id, mod in mods.items():
        files = {p.relative_to(out / mod_id).as_posix(): p for p in (out / mod_id).rglob("*") if p.is_file()}
        needed = {mod["entrypoints"]["lua"]}
        for path in files.values():
            needed |= {f"Scripts/{name}.lua" for name in re.findall(r'require\("(\w+)"\)', path.read_text(encoding="utf-8"))}
        assert set(files) == needed, f"{mod_id}: {set(files) ^ needed}"
    return out


def cargo(cargo_dir, temp):
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(cargo_dir))
    import cargo_http

    data = temp / "drivers-0.tsv"
    now = int(time.time())
    rows = []
    for c, income in (("A", 111), ("B", 222)):
        actor = "ai:" + c * 32 + ":5"
        rows += [f"actor\t{actor}\tai\tTest\t0\t0\t0\t0\tTruck\tknown",
                 f"day\t{actor}\t0\t{income}\t10\t2\t0"]
    # A name with characters str.splitlines() would break a row on.
    rows[0] = rows[0].replace("Test", "Te\u2028s\x85t")
    data.write_text(f"time\t{now}\n" + "\n".join(rows) + "\nend\t4\n", encoding="utf-8")
    with cargo_http.CargoServer(("127.0.0.1", 0), temp) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}"
        try:
            with urlopen(url + "/cargo/drivers", timeout=3) as reply:
                actors = json.load(reply)["drivers"]
            assert len({a["id"] for a in actors}) == 2
            assert actors[0]["name"] == "Te\u2028s\x85t"
            assert [a["days"][0]["income"] for a in actors] == [111, 222]
            data.write_text(data.read_text(encoding="utf-8").replace(str(now), str(now - 60), 1), encoding="utf-8")
            for route, method, status in (("/cargo/drivers", "GET", 503), ("/mods/reload", "GET", 404),
                                          ("/cargo/native", "GET", 404),
                                          ("/cargo/resume", "POST", 501)):
                try:
                    urlopen(Request(url + route, method=method), timeout=3)
                except HTTPError as err:
                    assert err.code == status
                else:
                    raise AssertionError(f"unexpected HTTP success: {route}")
        finally:
            server.shutdown()
            thread.join()


def bad_encoding(temp):
    """One name that is not UTF-8 must not blank a feed."""
    import drivers
    import production
    import shipping

    now, guid = int(time.time()), "A" * 32
    (temp / "drivers-0.tsv").write_bytes(b"time\t%d\nactor\tp\tplayer\tA\xffB\t0\t0\t0\t0\t\t\nend\t1\n" % now)
    (temp / "shipping-0.tsv").write_bytes(b"time\t%d\ncompany\tc\tA\xffB\nend\t1\n" % now)
    (temp / "production-0.tsv").write_bytes(b"time\t%d\nsite\t%s\t0\nconfig\t%s\t0\t60\tA\xffB=1\t\t\t\nend\t2\n" % (now, guid.encode(), guid.encode()))
    assert drivers.snapshot(temp)["drivers"][0]["name"] == "A\ufffdB"
    assert shipping.snapshot(temp)["companies"] == {"c": "A\ufffdB"}
    assert production.snapshot(temp)["sites"][guid]["configs"][0]["inputs"] == {"A\ufffdB": 1}


def cargo_settings(cargo_dir):
    """The export directory has no default."""
    env = {k: v for k, v in os.environ.items() if k != "MT_CARGO_DATA_DIR"}
    run = subprocess.run([sys.executable, "-B", cargo_dir / "cargo_http.py"],
                         env=env, capture_output=True, text=True, timeout=10)
    assert run.returncode != 0 and "MT_CARGO_DATA_DIR is required" in run.stderr, run.stderr


def resume_request(temp):
    """resume-all.sh against stand-ins for the game and, where missing, for flock and python."""
    tools, data, victim = temp / "tools", temp / "data", temp / "victim"
    tools.mkdir()
    data.mkdir()
    (tools / "python").symlink_to(sys.executable)
    if not shutil.which("flock"):
        (tools / "flock").write_text("#!/bin/sh\n")
        (tools / "flock").chmod(0o755)

    def run(folder):
        env = {**os.environ, "PATH": f"{tools}:{os.environ['PATH']}"}
        return subprocess.Popen(["bash", SOURCE / "resume-all.sh", folder], env=env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    (data / "admin.lock").write_text("kept")
    script = run(data)
    request = data / "resume-request"
    while not request.exists():
        assert script.poll() is None, script.stderr.read()
        time.sleep(0.05)
    (data / f"resume-{request.read_text().split()[0]}").write_text("2 players\n")
    assert script.communicate(timeout=10)[0] == "2 players\n" and script.returncode == 0
    assert [(p.name, p.read_text()) for p in data.iterdir()] == [("admin.lock", "kept")]

    (temp / "link").symlink_to(data)
    refused = [temp / "link", f"{temp / 'link'}/"]
    if os.getuid() != 0:
        refused.append("/usr")
    for name in ("admin.lock", "resume.tmp", "resume-request"):
        folder = temp / f"with-{name}"
        folder.mkdir()
        (folder / name).symlink_to(victim)
        refused.append(folder)
    victim.write_text("important")
    for folder in refused:
        script = run(folder)
        try:
            script.communicate(timeout=3)
        except subprocess.TimeoutExpired:
            script.kill()
            raise AssertionError(f"accepted {folder}") from None
        assert script.returncode == 1 and victim.read_text() == "important", folder


def verify():
    os.chdir(SOURCE)
    with tempfile.TemporaryDirectory() as tmp:
        def fresh(name):
            path = Path(tmp) / name
            path.mkdir()
            return path

        mods = stage(fresh("mods"))
        resume = mods / "rafal.fleet-resume"
        cargo(SOURCE / "cargo-api", fresh("state"))
        bad_encoding(fresh("encoding"))
        cargo_settings(SOURCE / "cargo-api")
        resume_request(fresh("resume"))
        lua(SOURCE / "tests/mod.lua", mods, fresh("mod"))
        lua(SOURCE / "tests/stuck.lua", mods / "rafal.stuck-log", fresh("stuck"))
        lua(SOURCE / "tests/checkpoint.lua", fresh("fleet"), resume)
        lua(SOURCE / "tests/checkpoint-durability.lua", fresh("durable"), resume)
        lua(SOURCE / "tests/checkpoint-recovery.lua", fresh("recovery"), resume)


if __name__ == "__main__":
    verify()
    print("Cargo HTTP and mod fixtures passed")
