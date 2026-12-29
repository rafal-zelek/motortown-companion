"""Produce SPDX 2.3 and in-toto release provenance from finalized ZIPs."""

from datetime import datetime, timezone
import hashlib
import json
import os
import platform
import subprocess
import tomllib
from zipfile import ZipFile


def checksum(data, algorithm="SHA256"):
    return {"algorithm": algorithm, "checksumValue": hashlib.new(algorithm.lower(), data, usedforsecurity=algorithm != "SHA1").hexdigest()}


def sha256(data):
    return checksum(data)["checksumValue"]


def write_json(path, value):
    path.write_text(json.dumps(value, sort_keys=True, indent=2) + "\n", encoding="utf-8")


def spdx(output, args, names, subjects, created):
    packages, files, relationships = [], [], []
    ids = {}
    pending = []
    for name in sorted(names):
        asset = name + ".zip"
        package_ref = "SPDXRef-Package-" + name
        manifest = tomllib.loads((output / "manifests" / (name + ".toml")).read_text(encoding="utf-8"))
        ids[manifest["id"]] = package_ref
        pending.append((package_ref, manifest.get("dependencies", {})))
        relationships.append({"spdxElementId": "SPDXRef-DOCUMENT", "relationshipType": "DESCRIBES",
                              "relatedSpdxElement": package_ref})
        file_hashes = []
        with ZipFile(output / "packages" / asset) as archive:
            members = sorted(name for name in archive.namelist() if not name.endswith("/"))
            for index, member in enumerate(members):
                data = archive.read(member)
                file_ref = f"SPDXRef-File-{name}-{index}"
                sha1 = checksum(data, "SHA1")
                file_hashes.append(sha1["checksumValue"])
                files.append({
                    "SPDXID": file_ref, "fileName": f"./{asset}!/{member}",
                    "checksums": [sha1, checksum(data)], "licenseConcluded": "NOASSERTION",
                    "licenseInfoInFiles": ["NOASSERTION"], "copyrightText": "NOASSERTION",
                })
                relationships.append({"spdxElementId": package_ref, "relationshipType": "CONTAINS",
                                      "relatedSpdxElement": file_ref})
        verification = checksum("".join(sorted(file_hashes)).encode(), "SHA1")
        packages.append({
            "SPDXID": package_ref, "name": manifest["id"], "versionInfo": manifest["version"],
            "packageFileName": asset, "downloadLocation": "NOASSERTION", "filesAnalyzed": True,
            "packageVerificationCode": {"packageVerificationCodeValue": verification["checksumValue"]},
            "checksums": [{"algorithm": "SHA256", "checksumValue": subjects[asset]}],
            "licenseDeclared": manifest["license"], "licenseConcluded": "NOASSERTION",
            "licenseInfoFromFiles": ["NOASSERTION"], "copyrightText": "NOASSERTION",
        })
    for package_ref, deps in pending:
        for dep in sorted(deps):
            relationships.append({"spdxElementId": package_ref, "relationshipType": "DEPENDS_ON",
                                  "relatedSpdxElement": ids[dep]})
    fingerprint = sha256(json.dumps(subjects, sort_keys=True).encode())
    return {
        "spdxVersion": "SPDX-2.3", "dataLicense": "CC0-1.0", "SPDXID": "SPDXRef-DOCUMENT",
        "name": f"MotorTown Companion {args.tag}",
        "documentNamespace": f"{args.repository}/spdx/{args.commit}/{fingerprint}",
        "creationInfo": {"creators": ["Tool: MotorTown Companion Federation adapter"], "created": created},
        "packages": packages, "files": files, "relationships": relationships,
    }


def mtmod_toolchain(path):
    identity = {"name": "mtmod", "sha256": sha256(path.read_bytes())}
    try:
        # Go embeds the actual tool build version, module and VCS revision.
        text = subprocess.check_output(["go", "version", "-m", path], text=True, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return identity
    first, *settings = text.splitlines()
    identity["go_version"] = first.partition(": ")[2]
    identity["module"] = next((line.split("\t")[2] for line in settings if line.startswith("\tmod\t")), "")
    identity["revision"] = next((line.split("=", 1)[1] for line in settings
                                 if line.startswith("\tbuild\tvcs.revision=")), "")
    return identity


def write_metadata(output, args, names, version, loader_hash, source_epoch, distributions):
    packages = output / "packages"
    subjects = {name + ".zip": sha256((packages / (name + ".zip")).read_bytes()) for name in sorted(names)}
    created = datetime.fromtimestamp(source_epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    sbom = packages / "sbom.spdx.json"
    write_json(sbom, spdx(output, args, names, subjects, created))
    subjects[sbom.name] = sha256(sbom.read_bytes())
    builder = os.environ.get("GITHUB_WORKFLOW_REF")
    provenance = {
        "_type": "https://in-toto.io/Statement/v1",
        "subject": [{"name": name, "digest": {"sha256": digest}} for name, digest in sorted(subjects.items())],
        "predicateType": "https://slsa.dev/provenance/v1",
        "predicate": {
            "buildDefinition": {
                "buildType": f"{args.repository}/blob/{args.commit}/release/federation/prepare.py",
                "externalParameters": {"version": version, "tag": args.tag},
                "internalParameters": {
                    "platform": platform.system(), "architecture": platform.machine(),
                    "python": platform.python_version(), "creatorTool": mtmod_toolchain(args.mtmod),
                },
                "resolvedDependencies": [
                    {"uri": "git+" + args.repository, "digest": {
                        "sha1" if len(args.commit) == 40 else "sha256": args.commit}},
                    {"uri": "file:UE4SS_v4.0.0.zip", "digest": {"sha256": loader_hash}},
                    *({"uri": "file:" + filename, "digest": {"sha256": digest}}
                      for filename, digest in sorted(distributions.items())),
                ],
            },
            "runDetails": {
                "builder": {"id": f"https://github.com/{builder}" if builder else "urn:motortown:local-federation-adapter"},
            },
        },
    }
    write_json(packages / "provenance.json", provenance)
