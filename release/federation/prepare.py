"""Prepare mtmod inputs from the two already-built dedicated-server ZIPs."""

import argparse
import io
import json
from pathlib import Path, PurePosixPath
import re
import runpy
import shutil
import stat
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from metadata import sha256, write_metadata

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WIN64 = "MotorTown/Binaries/Win64/"
MOD = "Win64/ue4ss/Mods/ProductionExport/"
INI = "Win64/ue4ss/UE4SS-settings.ini"
MODS = "Win64/ue4ss/Mods/mods.txt"
RUNTIME_CONFIG = "mtpm-production-export.json"
INI_KEYS = [
    "EnableHotReloadSystem", "EnableAutoReloadingLuaMods", "ConsoleEnabled",
    "GuiConsoleEnabled", "GuiConsoleVisible",
]
MAX_PAYLOAD = 128 << 20


def text(value):
    return json.dumps(value, ensure_ascii=False)


def read_distribution(filename, flavor):
    with filename.open("rb") as source:
        encoded = source.read(MAX_PAYLOAD + 1)
    if len(encoded) > MAX_PAYLOAD:
        raise ValueError(f"{filename.name}: ZIP exceeds size limit")
    archive_digest = sha256(encoded)
    with ZipFile(io.BytesIO(encoded)) as archive:
        entries = archive.infolist()
        if sum(entry.file_size for entry in entries) > MAX_PAYLOAD:
            raise ValueError(f"{filename.name}: distribution exceeds size limit")
        payload = {}
        folded = set()
        for entry in entries:
            name = entry.filename
            parts = name.split("/")
            mode = entry.external_attr >> 16
            key = name.casefold()
            if key in folded or any(part in ("", ".", "..") for part in parts) or any(
                char in name for char in "\\:\x00"
            ) or not stat.S_ISREG(mode):
                raise ValueError(f"{filename.name}: unexpected or unsafe member {name!r}")
            folded.add(key)
            payload[name] = (archive.read(entry), stat.S_IMODE(mode))
    manifest = json.loads(payload.pop("manifest.json")[0])
    if manifest["flavor"] != flavor or manifest["cargoProtocol"] != 1:
        raise ValueError(f"{filename.name}: unexpected flavor or Cargo protocol")
    expected = manifest["sha256"]
    if {name: sha256(value) for name, (value, _) in payload.items()} != expected:
        raise ValueError(f"{filename.name}: member names or checksums differ from manifest")
    payload.pop("README.md")
    return manifest, payload, archive_digest


def select(payload, path, used):
    matches = {
        name: info for name, info in payload.items()
        if (name.startswith(path) if path.endswith("/") else name == path)
    }
    if not matches or used.intersection(matches):
        raise ValueError(f"missing or multiply assigned legacy path {path!r}")
    used.update(matches)
    return matches


def mapping(source, target, strategy, field=None, values=None):
    lines = [
        "[[managed_paths]]", f"source = {text(source)}", f"target = {text(target)}",
        f"strategy = {text(strategy)}",
    ]
    if field:
        lines.append(f"{field} = {text(values)}")
    return "\n".join(lines)


def binary(source, target):
    return mapping(source.rstrip("/"), target, "directory" if source.endswith("/") else "file")


def package_id(path):
    ids = {"dedicated-prod": "rafal.production-export", "dedicated-dev": "rafal.production-export-dev"}
    return ids.get(path, "rafal.dedicated-" + path)


def emit(output, mtmod, name, version, files, mappings, dependencies=(), features=False):
    sections = [
        f'schema = "motortown/package/v1"\nid = {text(package_id(name))}\nversion = {text(version)}\nlicense = "MIT"',
        '[engine]\ngame = "MotorTown"\nloader = "ue4ss"\nloader_version = "4.0.0"\nplatforms = ["linux-wine-x86_64"]',
    ]
    if dependencies:
        sections.append("[dependencies]\n" + "\n".join(
            f"{text(package_id(dep))} = {text(version)}" for dep in sorted(dependencies)
        ))
    if features:
        schema = (HERE / "config-schema.json").read_bytes()
        files["config/schema.json"] = (schema, 0o644)
        files["config/features.json"] = (b'{"resume":false,"auto_repair":false}\n', 0o644)
        sections.extend([
            '[features.resume]\ntype = "boolean"\ndefault = false\nrequires_restart = true',
            '[features.auto_repair]\ntype = "boolean"\ndefault = false\nrequires_restart = true',
            '[config]\nschema = "config/schema.json"\nschema_sha256 = ' + text(sha256(schema)),
            f'[[config.render]]\npath = {text(RUNTIME_CONFIG)}\nformat = "json"\n'
            'keys = { resume = "feature.resume", auto_repair = "feature.auto_repair" }',
        ])
        mappings.append(mapping("config/features.json", RUNTIME_CONFIG, "json-keys",
                                "keys", ["/resume", "/auto_repair"]))
    sections.extend(mappings)
    manifest = output / "manifests" / f"{name}.toml"
    manifest.write_text("\n\n".join(sections) + "\n", encoding="utf-8")
    with TemporaryDirectory(prefix="mtmod-package-") as directory:
        root = Path(directory)
        for relative, (contents, mode) in files.items():
            dest = root.joinpath(*PurePosixPath(relative).parts)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(contents)
            dest.chmod(mode)
        subprocess.run(
            [mtmod, "pack", "--manifest", manifest, "--root", root,
             "--output", output / "packages" / f"{name}.zip"], check=True,
        )


def prepare(args, output):
    prod_name, dev_name = "dedicated-prod.zip", "dedicated-dev.zip"
    prod, prod_data, prod_digest = read_distribution(args.input / prod_name, "prod")
    dev, dev_data, dev_digest = read_distribution(args.input / dev_name, "dev")
    version = prod["version"]
    if not isinstance(version, str) or dev["version"] != version or args.tag != f"federation-v{version}":
        raise ValueError("legacy ZIPs must share the exact federation release version")
    if (prod["loaderSha256"], prod["nativeBuild"]) != (dev["loaderSha256"], dev["nativeBuild"]):
        raise ValueError("legacy ZIPs differ in pinned loader or native build")
    loader = runpy.run_path(str(ROOT / "dedicated/package.py"))["LOADER_SHA256"]
    if prod["loaderSha256"] != loader:
        raise ValueError("legacy ZIPs do not declare the pinned UE4SS loader digest")
    topology = json.loads((HERE / "packages.json").read_bytes())
    common, dev_only = topology["common"], topology["dev"]
    used_prod, used_dev = set(), set()
    names = []
    for name, (source, target) in common.items():
        payload = select(prod_data, source, used_prod)
        if payload != select(dev_data, source, used_dev):
            raise ValueError(f"legacy ZIPs disagree on common payload {source}")
        emit(output, args.mtmod, name, version, payload, [binary(source, target)])
        names.append(name)
    launcher = {"mtpm-launch.py": ((HERE / "launch.py").read_bytes(), 0o644)}
    emit(output, args.mtmod, "launcher", version, launcher,
         [binary("mtpm-launch.py", "mtpm-launch.py")], ["checkpoint-entrypoint"])
    names.append("launcher")

    for name, (source, target) in dev_only.items():
        payload = select(dev_data, source, used_dev)
        mappings = [binary(source, target)]
        if name == "dev-watcher":
            payload[MODS] = dev_data[MODS]
            mappings.append(mapping(MODS, WIN64 + MODS.removeprefix("Win64/"),
                                    "owned-lines", "lines", ["ProductionExportReload : 1"]))
        emit(output, args.mtmod, name, version, payload, mappings)
        names.append(name)

    for flavor, payload, used in (("prod", prod_data, used_prod), ("dev", dev_data, used_dev)):
        name = "dedicated-" + flavor
        selected = select(payload, MOD, used)
        selected.update(select(payload, INI, used))
        selected.update(select(payload, MODS, used))
        if set(payload) != used:
            raise ValueError(f"unassigned {flavor} payload: {sorted(set(payload) - used)}")
        mappings = [
            binary(MOD, WIN64 + MOD.removeprefix("Win64/").rstrip("/")),
            mapping(INI, WIN64 + INI.removeprefix("Win64/"), "ini-keys", "keys", INI_KEYS),
            mapping(MODS, WIN64 + MODS.removeprefix("Win64/"), "owned-lines", "lines",
                    ["ProductionExport : 1"]),
        ]
        dependencies = [*common, "launcher", *(dev_only if flavor == "dev" else ())]
        emit(output, args.mtmod, name, version, selected, mappings, dependencies, features=True)
        names.append(name)

    write_metadata(output, args, names, version, loader, args.source_epoch,
                   {prod_name: prod_digest, dev_name: dev_digest})

    ring = json.loads(args.keyring.read_bytes())
    keys = [key for key in ring["keys"] if key["repository"] == args.repository and key["status"] == "active"]
    if len(keys) != 1:
        raise ValueError("keyring must contain exactly one active release key for the repository")
    sections = [
        'schema = "motortown/release/v1"',
        f'[release]\nversion = {text(version)}\ntag = {text(args.tag)}\n'
        f'commit = {text(args.commit)}\nrepository = {text(args.repository)}\n'
        f'source_snapshot = {text(args.commit)}',
        f'[signing]\nalgorithm = "ed25519"\nkey_id = {text(keys[0]["id"])}\n'
        f'policy_revision = {int(ring["revision"])}',
        '[security]\nsbom = "packages/sbom.spdx.json"\nprovenance = "packages/provenance.json"',
        f'[bundle]\nvt = {text(args.vt_policy)}\nsign = "required"\npublish = "none"',
        '[output]\ndirectory = "release"',
    ]
    for name in sorted(names):
        fields = [
            "[[artifacts]]", f"package_path = {text(name)}", f'archive = "packages/{name}.zip"',
            f'package_manifest = "manifests/{name}.toml"',
        ]
        if args.previous_dir:
            previous = args.previous_dir / f"{name}.toml"
            if previous.is_file():
                fields.append(f"previous = {text(str(previous.resolve()))}")
        sections.append("\n".join(fields))
    (output / "creator-release.toml").write_text("\n\n".join(sections) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--mtmod", default="mtmod")
    parser.add_argument("--keyring", type=Path, default=HERE / "keyring.json")
    parser.add_argument("--previous-dir", type=Path)
    parser.add_argument("--vt-policy", choices=["off", "lookup-only"], default="off")
    args = parser.parse_args()
    output = args.output.resolve()
    try:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        if args.commit != head or not re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", args.commit):
            raise ValueError("release commit must be the full checked-out Companion commit")
        if output.exists():
            raise ValueError("output must be a new directory")
        if args.previous_dir and not args.previous_dir.is_dir():
            raise ValueError("previous manifests directory is unavailable")
        mtmod = shutil.which(args.mtmod)
        if mtmod is None:
            raise ValueError("mtmod executable is unavailable")
        args.mtmod = Path(mtmod).resolve()
        args.source_epoch = int(subprocess.check_output(
            ["git", "show", "-s", "--format=%ct", args.commit], cwd=ROOT, text=True,
        ).strip())
        output.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=output.parent, prefix=".federation-") as staging:
            result = Path(staging) / "prepared"
            (result / "packages").mkdir(parents=True)
            (result / "manifests").mkdir()
            prepare(args, result)
            result.rename(output)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        parser.exit(1, f"prepare: {error}\n")


if __name__ == "__main__":
    main()
