"""Write or verify the complete split-product release record."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import tarfile
import zipfile

FILES = {
    "companion": "MotorTownCompanion.exe",
    "web": "companion-web.tar.gz",
    "market": "market-api.tar.gz",
    "dedicated-prod": "dedicated-prod.zip",
    "dedicated-dev": "dedicated-dev.zip",
}
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def digest(path):
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"Missing or empty artifact: {path.name}")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def validate(manifest, directory):
    if manifest["schema"] != 1 or not VERSION.fullmatch(manifest["release"]):
        raise ValueError("Invalid manifest version")
    if set(manifest["protocols"]) != {"market", "cargo"} or any(
        type(n) is not int or n < 1 for n in manifest["protocols"].values()
    ):
        raise ValueError("Invalid protocol majors")
    if set(manifest["components"]) != set(FILES):
        raise ValueError("Incomplete component inventory")
    for name, file in FILES.items():
        part = manifest["components"][name]
        if (part["file"] != file or not VERSION.fullmatch(part["version"])
                or part["sha256"] != digest(directory / file)):
            raise ValueError(f"Invalid metadata or digest for {name}")
    for flavor in ("prod", "dev"):
        part = manifest["components"][f"dedicated-{flavor}"]
        with zipfile.ZipFile(directory / part["file"]) as bundle:
            native = json.loads(bundle.read("manifest.json"))
        if (native["version"] != part["version"] or native["flavor"] != flavor
                or native["cargoProtocol"] != manifest["protocols"]["cargo"]):
            raise ValueError(f"Dedicated package metadata mismatch: {flavor}")
    part = manifest["components"]["market"]
    with tarfile.open(directory / part["file"], "r:gz") as bundle:
        member = bundle.getmember("market-api/package.json")
        if not member.isfile() or member.size > 65536:
            raise ValueError("Invalid Market package metadata")
        package = json.load(bundle.extractfile(member))
    if package["version"] != part["version"]:
        raise ValueError("Market package version mismatch")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["create", "verify"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    output = args.directory / "release-manifest.json"
    if args.command == "verify":
        validate(json.loads(output.read_text()), args.directory)
        return
    root = args.root
    versions = json.loads((root / "release/versions.json").read_text())
    client = json.loads((root / "frontend/package.json").read_text())["version"]
    market = json.loads((root / "market-api/package.json").read_text())["version"]
    component_versions = {"companion": client, "web": client, "market": market,
                          "dedicated-prod": versions["dedicated"], "dedicated-dev": versions["dedicated"]}
    manifest = {
        "schema": 1, "release": client, "protocols": versions["protocols"],
        "components": {name: {"version": component_versions[name], "file": file,
                              "sha256": digest(args.directory / file)}
                       for name, file in FILES.items()},
    }
    validate(manifest, args.directory)
    output.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, TypeError, ValueError, tarfile.TarError, zipfile.BadZipFile) as error:
        sys.exit(f"Release manifest: {error}")
