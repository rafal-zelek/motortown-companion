"""Build the two dedicated distributions using an already-downloaded pinned loader."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SOURCE = Path(__file__).resolve().parent
LOADER_SHA256 = "251ad0d1381a241750e036f5918cbf2b5d7ec58ebc608cb2dd09d459d0c81e45"
MOD = "Win64/ue4ss/Mods/ProductionExport/"
LOADER_FILES = ("dwmapi.dll", "ue4ss/LICENSE", "ue4ss/UE4SS.dll",
                "ue4ss/UE4SS_SDK_Backends/UE4SS.json")


def settings(text, flavor):
    values = {"EnableHotReloadSystem": int(flavor == "dev"), "EnableAutoReloadingLuaMods": 0,
              "ConsoleEnabled": 0, "GuiConsoleEnabled": 0, "GuiConsoleVisible": 0}
    for key, value in values.items():
        text, changes = re.subn(rf"^{key} = \d+$", f"{key} = {value}", text, flags=re.MULTILINE)
        if changes != 1:
            raise ValueError(f"unrecognized loader setting: {key}")
    return text.encode()


def build(version, output, loader):
    if hashlib.sha256(loader.read_bytes()).hexdigest() != LOADER_SHA256:
        raise ValueError("UE4SS v4.0.0 SHA-256 mismatch")
    native = SOURCE / "mod/ProductionNative"
    build_id = hashlib.sha256(version.encode() + b"\0" + (native / "production.cpp").read_bytes()).hexdigest()[:32]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["bash", native / "build.sh", tmp, build_id], check=True)
        module = (Path(tmp) / (build_id + ".dll")).read_bytes()

    common = {MOD + "native/production.dll": module}
    with ZipFile(loader) as archive:
        for name in LOADER_FILES:
            common["Win64/" + name] = archive.read(name)
        ini = archive.read("ue4ss/UE4SS-settings.ini").decode().replace("\r\n", "\n")
    for path in (SOURCE / "cargo-api").glob("*.py"):
        common["cargo-api/" + path.name] = path.read_bytes()
    for path in (SOURCE / "signatures").glob("*.lua"):
        common["Win64/ue4ss/UE4SS_Signatures/" + path.name] = path.read_bytes()
    for path in (SOURCE / "mod/ProductionExport/Scripts").glob("*.lua"):
        common[MOD + "Scripts/" + path.name] = path.read_bytes()
    for name in ("checkpoint-entrypoint.py", "resume-all.sh", "README.md"):
        common[name] = (SOURCE / name).read_bytes()

    output.mkdir(parents=True, exist_ok=True)
    # The common Federation host supplies UE4SS and registers this mod. Build
    # directly from the same golden domain files as the conventional archives.
    federation = output / "federation"
    if federation.exists():
        shutil.rmtree(federation)
    payload = {name[len(MOD):]: data for name, data in common.items() if name.startswith(MOD)}
    payload["Scripts/NativeProduction.lua"] = (SOURCE / "prod/NativeProduction.lua").read_bytes()
    payload.update({name: data for name, data in common.items()
                    if name.startswith("cargo-api/") or name in ("checkpoint-entrypoint.py", "resume-all.sh")})
    for name, data in sorted(payload.items()):
        path = federation / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        path.chmod(0o755 if name.endswith(".sh") else 0o644)
    for flavor in ("prod", "dev"):
        files = common.copy()
        files[MOD + "Scripts/NativeProduction.lua"] = (SOURCE / flavor / "NativeProduction.lua").read_bytes()
        files["Win64/ue4ss/UE4SS-settings.ini"] = settings(ini, flavor)
        mods = "ProductionExport : 1\n"
        if flavor == "dev":
            mods += "ProductionExportReload : 1\n"
            files["Win64/ue4ss/Mods/ProductionExportReload/Scripts/main.lua"] = (SOURCE / "dev/watcher.lua").read_bytes()
            files[MOD + "Scripts/main.lua"] += (SOURCE / "dev/ack.lua").read_bytes()
            files["dev/reload.py"] = (SOURCE / "dev/reload.py").read_bytes()
        files["Win64/ue4ss/Mods/mods.txt"] = mods.encode()
        files["manifest.json"] = json.dumps({
            "version": version, "flavor": flavor, "cargoProtocol": 1, "nativeBuild": build_id,
            "loaderSha256": LOADER_SHA256,
            "sha256": {name: hashlib.sha256(data).hexdigest() for name, data in sorted(files.items())}
        }, indent=2).encode() + b"\n"
        dest = output / f"dedicated-{flavor}.zip"
        with ZipFile(dest.with_suffix(".tmp"), "w") as archive:
            for name, data in sorted(files.items()):
                entry = ZipInfo(name)
                entry.compress_type = ZIP_DEFLATED
                entry.create_system = 3
                entry.external_attr = (0o100755 if name.endswith(".sh") else 0o100644) << 16
                archive.writestr(entry, data)
        dest.with_suffix(".tmp").replace(dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--output", type=Path, default=Path("dist/dedicated"))
    parser.add_argument("--loader", type=Path, default=Path("dist/UE4SS_v4.0.0.zip"))
    args = parser.parse_args()
    build(args.version, args.output, args.loader)
