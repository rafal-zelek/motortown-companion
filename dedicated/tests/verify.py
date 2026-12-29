"""Offline checks of the mod and Cargo service sources. Use Lua 5.4 or the lupa.lua54 binding."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SOURCE = Path(__file__).resolve().parents[1]
PAYLOAD = SOURCE / "mod/ProductionExport"


def lua(script, *args):
    interpreter = shutil.which("lua5.4")
    if interpreter:
        subprocess.run([interpreter, script, *args], check=True)
    else:
        from lupa.lua54 import LuaRuntime

        runtime = LuaRuntime()
        runtime.globals().arg = runtime.table_from([str(a) for a in args])
        runtime.execute(script.read_text())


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


def cargo_settings(cargo_dir):
    """The export directory has no default."""
    env = {k: v for k, v in os.environ.items() if k != "MT_CARGO_DATA_DIR"}
    run = subprocess.run([sys.executable, "-B", cargo_dir / "cargo_http.py"],
                         env=env, capture_output=True, text=True, timeout=10)
    assert run.returncode != 0 and "MT_CARGO_DATA_DIR is required" in run.stderr, run.stderr


def verify():
    os.chdir(SOURCE)
    with tempfile.TemporaryDirectory() as tmp:
        def fresh(name):
            path = Path(tmp) / name
            path.mkdir()
            return path

        # Federation bundles every file of this directory.
        assert {p.name for p in PAYLOAD.iterdir()} == {"Scripts"}
        assert all(p.is_file() and p.suffix == ".lua" for p in (PAYLOAD / "Scripts").iterdir())
        cargo(SOURCE / "cargo-api", fresh("state"))
        cargo_settings(SOURCE / "cargo-api")
        lua(SOURCE / "tests/mod.lua", PAYLOAD, fresh("mod"))
        lua(SOURCE / "tests/stuck.lua", PAYLOAD, fresh("stuck"))
        lua(SOURCE / "tests/checkpoint.lua", fresh("fleet"))
        lua(SOURCE / "tests/checkpoint-durability.lua", fresh("durable"))
        lua(SOURCE / "tests/checkpoint-recovery.lua", fresh("recovery"))


if __name__ == "__main__":
    verify()
    print("Cargo HTTP, mod and fleet fixtures passed")
