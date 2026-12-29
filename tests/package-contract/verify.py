"""Verify the Federation adapter with real legacy dedicated ZIPs, offline."""

import argparse
import base64
import configparser
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
REPO = "https://github.com/rafal-zelek/motortown-companion"
WIN64 = "MotorTown/Binaries/Win64/"
MOD = "Win64/ue4ss/Mods/ProductionExport/"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def keyring(directory):
    seed = directory / "seed"
    # This transient PKCS#8 key never enters the release output.
    subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", seed], check=True)
    public = subprocess.check_output(["openssl", "pkey", "-in", seed, "-pubout", "-outform", "DER"])
    prefix = bytes.fromhex("302a300506032b6570032100")
    assert public.startswith(prefix) and len(public) == len(prefix) + 32
    raw = public[len(prefix):]
    ring = directory / "keyring.json"
    ring.write_text(json.dumps({"revision": 1, "keys": [{
        "id": digest(raw), "repository": REPO, "publicKey": base64.b64encode(raw).decode(),
        "status": "active", "introducedRevision": 1,
    }]}))
    return seed, ring


def compare_binary(zip_path, mapping, legacy):
    source, target = mapping["source"], mapping["target"]
    with ZipFile(zip_path) as package:
        if mapping["strategy"] == "file":
            assert package.read(source) == legacy.read(source), source
        else:
            actual = {name for name in package.namelist() if name.startswith(source + "/") and not name.endswith("/")}
            expected = {name for name in legacy.namelist() if name.startswith(source + "/")}
            assert actual == expected
            for name in sorted(actual):
                assert package.read(name) == legacy.read(name), name
    assert target == (WIN64 + source.removeprefix("Win64/") if source.startswith("Win64/") else source)


def verify_packages(bundled, distributions, version):
    root = json.loads((bundled / "release-manifest.json").read_bytes())
    topology = json.loads((ROOT / "release/federation/packages.json").read_bytes())
    expected_paths = {*topology["common"], *topology["dev"], "launcher", "dedicated-prod", "dedicated-dev"}
    assert {item["packagePath"] for item in root["artifacts"]} == expected_paths
    packages = {}
    for item in root["artifacts"]:
        name = item["packagePath"]
        path = bundled / item["asset"]
        with ZipFile(path) as archive:
            embedded = archive.read(item["manifestPath"])
            manifest = tomllib.loads(embedded.decode())
            assert digest(embedded) == item["packageManifestSha256"]
            assert manifest["version"] == item["version"] == version
            assert len([p for p in manifest["managed_paths"] if p["strategy"] in ("file", "directory")]) == 1
        packages[name] = (path, manifest)

    for flavor in ("prod", "dev"):
        path, manifest = packages[f"dedicated-{flavor}"]
        dependencies = {*topology["common"], "launcher", *(topology["dev"] if flavor == "dev" else ())}
        assert manifest["dependencies"] == {packages[name][1]["id"]: version for name in dependencies}
        legacy_name = distributions / f"dedicated-{flavor}.zip"
        with ZipFile(legacy_name) as legacy:
            compare_binary(path, manifest["managed_paths"][0], legacy)
            for name in sorted(dependencies - {"launcher"}):
                child, child_manifest = packages[name]
                compare_binary(child, child_manifest["managed_paths"][0], legacy)
            with ZipFile(path) as variant:
                ini = configparser.ConfigParser(interpolation=None)
                ini.read_string(variant.read("Win64/ue4ss/UE4SS-settings.ini").decode())
                assert ini.getboolean("General", "EnableHotReloadSystem") == (flavor == "dev")
                assert not ini.getboolean("General", "EnableAutoReloadingLuaMods")
                assert variant.read("Win64/ue4ss/Mods/mods.txt") == legacy.read("Win64/ue4ss/Mods/mods.txt")
            assert set(manifest["features"]) == {"resume", "auto_repair"}
            render = manifest["config"]["render"][0]
            assert render["path"] == "mtpm-production-export.json"
            assert render["keys"] == {"resume": "feature.resume", "auto_repair": "feature.auto_repair"}
    assert packages["dedicated-prod"][1]["id"] != packages["dedicated-dev"][1]["id"]
    return packages["launcher"][0]


def verify_metadata(bundled, distributions, commit):
    root = json.loads((bundled / "release-manifest.json").read_bytes())
    sbom = bundled / root["security"]["sbom"]["asset"]
    provenance = bundled / root["security"]["provenance"]["asset"]
    for field, asset in (("sbom", sbom), ("provenance", provenance)):
        binding = root["security"][field]
        assert binding["sha256"] == digest(asset.read_bytes()) and binding["size"] == asset.stat().st_size
    sbom_document = json.loads(sbom.read_bytes())
    assert sbom_document["spdxVersion"] == "SPDX-2.3"
    archive_digests = {item["asset"]: item["archiveSha256"] for item in root["artifacts"]}
    assert archive_digests == {
        package["packageFileName"]: package["checksums"][0]["checksumValue"]
        for package in sbom_document["packages"]
    }
    for file in sbom_document["files"]:
        asset, member = file["fileName"].removeprefix("./").split("!/", 1)
        with ZipFile(bundled / asset) as archive:
            checksums = {checksum["algorithm"]: checksum["checksumValue"] for checksum in file["checksums"]}
            assert checksums["SHA256"] == digest(archive.read(member))
    statement = json.loads(provenance.read_bytes())
    assert statement["predicateType"] == "https://slsa.dev/provenance/v1"
    assert {item["name"]: item["digest"]["sha256"] for item in statement["subject"]} == {
        **archive_digests, sbom.name: digest(sbom.read_bytes()),
    }
    dependencies = {
        x["uri"]: x["digest"] for x in statement["predicate"]["buildDefinition"]["resolvedDependencies"]
    }
    assert commit in dependencies["git+" + REPO].values()
    for name in ("dedicated-prod.zip", "dedicated-dev.zip"):
        assert dependencies["file:" + name]["sha256"] == digest((distributions / name).read_bytes())


def verify_launcher(archive, directory):
    launcher = directory / "mtpm-launch.py"
    with ZipFile(archive) as package:
        launcher.write_bytes(package.read("mtpm-launch.py"))
    # Substitute only the checkpoint entrypoint in this synthetic target.
    # This exercises exec and argument/env transfer without opening a game runtime.
    stub = directory / "checkpoint-entrypoint.py"
    stub.write_text(
        'import json, os, sys\n'
        'print(json.dumps([os.getcwd(), os.getenv("MT_ENABLE_RESUME"), '
        'os.getenv("MT_ENABLE_AUTO_REPAIR"), sys.argv[1:]]))\n',
    )
    settings = directory / "mtpm-production-export.json"
    env = dict(os.environ, MT_ENABLE_RESUME="0", MT_ENABLE_AUTO_REPAIR="1")
    for resume, repair in ((True, False), (False, True)):
        settings.write_text(json.dumps({"resume": resume, "auto_repair": repair, "unrelated": 42}))
        out = subprocess.check_output([sys.executable, launcher, "fake game command", "--arg"], env=env)
        assert json.loads(out) == [str(directory), str(int(resume)), str(int(repair)), ["fake game command", "--arg"]]
    settings.write_text('{"resume":"true","auto_repair":false}')
    invalid = subprocess.run([sys.executable, launcher, "unused"], capture_output=True)
    assert invalid.returncode != 0 and b"resume must be a boolean" in invalid.stderr


def verify_reproducibility(cmd, out, directory, mtmod):
    rebuilt = directory / "rebuilt"
    repeated = cmd.copy()
    repeated[repeated.index("--output") + 1] = rebuilt
    repeated.extend(["--previous-dir", out / "manifests"])
    subprocess.run(repeated, check=True, stdout=subprocess.DEVNULL)
    original = {file.name: digest(file.read_bytes()) for file in (out / "packages").iterdir()}
    assert original == {file.name: digest(file.read_bytes()) for file in (rebuilt / "packages").iterdir()}
    spec = rebuilt / "creator-release.toml"
    previous = tomllib.loads(spec.read_text())["artifacts"]
    assert all(Path(artifact["previous"]).is_file() for artifact in previous)
    subprocess.run([mtmod, "release", "validate", "--file", spec], check=True)


def verify_mutation_rejected(mtmod, bundled, ring):
    archive = bundled / "dedicated-prod.zip"
    with archive.open("r+b") as output:
        first = output.read(1)
        output.seek(0)
        output.write(bytes([first[0] ^ 1]))
    checked = subprocess.run(
        [mtmod, "release", "verify", "--directory", bundled, "--keyring", ring],
        capture_output=True,
    )
    assert checked.returncode != 0 and b"dedicated-prod.zip" in checked.stderr


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--mtmod", type=Path, required=True)
    args = parser.parse_args()
    args.mtmod = args.mtmod.resolve()
    args.input = args.input.resolve()
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    with ZipFile(args.input / "dedicated-prod.zip") as archive:
        version = json.loads(archive.read("manifest.json"))["version"]
    with tempfile.TemporaryDirectory(prefix="companion-package-contract-") as work:
        directory = Path(work).resolve()
        seed, ring = keyring(directory)
        out = directory / "prepared"
        cmd = [
            sys.executable, ROOT / "release/federation/prepare.py", "--input", args.input,
            "--mtmod", args.mtmod, "--output", out, "--repository", REPO,
            "--commit", head, "--tag", f"federation-v{version}", "--keyring", ring,
        ]
        subprocess.run(cmd, check=True)
        verify_reproducibility(cmd, out, directory, args.mtmod)
        spec = out / "creator-release.toml"
        bundled = out / "release"
        subprocess.run([
            args.mtmod, "bundle", out / "packages", "--file", spec, "--output", bundled,
            "--key-file", seed,
        ], check=True)
        subprocess.run([args.mtmod, "release", "verify", "--directory", bundled, "--keyring", ring], check=True)
        for line in (bundled / "SHA256SUMS").read_text().splitlines():
            sha256, filename = line.split("  ", 1)
            assert digest((bundled / filename).read_bytes()) == sha256
        verify_metadata(bundled, args.input, head)
        launcher = verify_packages(bundled, args.input, version)
        verify_launcher(launcher, directory)
        verify_mutation_rejected(args.mtmod, bundled, ring)
    print("Both signed dedicated variants, provenance, SPDX, legacy binary layout and runtime feature consumption passed")


if __name__ == "__main__":
    main()
