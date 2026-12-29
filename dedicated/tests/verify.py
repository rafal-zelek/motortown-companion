"""Offline checks for already-built ZIPs. Use Lua 5.4 or the lupa.lua54 binding."""
import argparse
import configparser
import hashlib
import json
import os
import runpy
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile

from dev_management import verify_dev_commands

SOURCE = Path(__file__).resolve().parents[1]
MOD = "Win64/ue4ss/Mods/ProductionExport/"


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
    sys.path.insert(0, str(cargo_dir))
    import cargo_http
    import drivers

    data = temp / "drivers-0.tsv"
    now = int(time.time())
    rows = []
    for c, income in (("A", 111), ("B", 222)):
        actor = "ai:" + c * 32 + ":5"
        rows += [f"actor\t{actor}\tai\tTest\t0\t0\t0\t0\tTruck\tknown",
                 f"day\t{actor}\t0\t{income}\t10\t2\t0"]
    data.write_text(f"time\t{now}\n" + "\n".join(rows) + "\nend\t4\n")
    with patch.object(drivers, "Path", return_value=temp), ThreadingHTTPServer(("127.0.0.1", 0), cargo_http.CargoAPI) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}"
        try:
            with urlopen(url + "/cargo/drivers", timeout=3) as reply:
                actors = json.load(reply)["drivers"]
            assert len({a["id"] for a in actors}) == 2
            assert [a["days"][0]["income"] for a in actors] == [111, 222]
            data.write_text(data.read_text().replace(str(now), str(now - 60), 1))
            for route, method, status in (("/cargo/drivers", "GET", 503), ("/mods/reload", "GET", 404),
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


def verify(output):
    os.chdir(SOURCE)
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        expected_loader = runpy.run_path(str(SOURCE / "package.py"))["LOADER_SHA256"]
        native_builds = []
        for flavor in ("prod", "dev"):
            root = base / flavor
            temp = base / ("state-" + flavor)
            temp.mkdir()
            with ZipFile(output / f"dedicated-{flavor}.zip") as archive:
                manifest = json.loads(archive.read("manifest.json"))
                assert manifest["flavor"] == flavor and manifest["cargoProtocol"] == 1
                assert manifest["loaderSha256"] == expected_loader
                native_builds.append((manifest["version"], manifest["nativeBuild"]))
                assert sorted(archive.namelist()) == sorted(["manifest.json", *manifest["sha256"]])
                for name, digest in manifest["sha256"].items():
                    assert hashlib.sha256(archive.read(name)).hexdigest() == digest
                assert archive.read(MOD + "native/production.dll").startswith(b"MZ")
                archive.extractall(root)
            mods = root / "Win64/ue4ss/Mods"
            expected = {"mods.txt", "ProductionExport"}
            if flavor == "dev":
                expected.add("ProductionExportReload")
            assert {p.name for p in mods.iterdir()} == expected
            assert (mods / "mods.txt").read_text().splitlines() == [m + " : 1" for m in sorted(expected - {"mods.txt"})]
            ini = configparser.ConfigParser(interpolation=None)
            ini.read(root / "Win64/ue4ss/UE4SS-settings.ini")
            assert ini.getboolean("General", "EnableHotReloadSystem") == (flavor == "dev")
            assert not ini.getboolean("General", "EnableAutoReloadingLuaMods")
            assert all(not ini.getboolean("Debug", k) for k in ("GuiConsoleEnabled", "GuiConsoleVisible", "ConsoleEnabled"))
            assert (root / "dev").exists() == (flavor == "dev")
            if flavor == "prod":
                for script in mods.rglob("*.lua"):
                    assert all(token not in script.read_text() for token in ("RestartMod", "reload-request", "production-native/"))
            lua(SOURCE / "tests/package.lua", root, flavor, temp)
            if flavor == "prod":
                cargo(root / "cargo-api", temp)
            else:
                verify_dev_commands(root, base / "dev-runtime")
        assert native_builds[0] == native_builds[1], "the variants have different source builds"
        federation = output / "federation"
        assert (federation / "Scripts/main.lua").is_file()
        assert (federation / "native/production.dll").read_bytes() == (base / "prod" / MOD / "native/production.dll").read_bytes()
        assert not any((federation / name).exists() for name in ("Win64", "dev", "manifest.json", "README.md"))
        lua(SOURCE / "tests/effective-config.lua", federation)
        fleet = base / "fleet"
        fleet.mkdir()
        lua(SOURCE / "tests/checkpoint.lua", fleet)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    verify(parser.parse_args().output.resolve())
    print("Both packaged flavors, Cargo HTTP and fleet fixtures passed")
