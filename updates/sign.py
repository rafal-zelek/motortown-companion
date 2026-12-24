"""Sign local policy edits or renew an authenticated policy in Actions."""
import argparse
import base64
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = base64.b64decode((HERE.parent / "internal/release/root.pub").read_text())
POLICY = HERE / "jwks.json"
PROOF = HERE / "jwks.sig"
OPENSSL = os.getenv("OPENSSL", "openssl")


def run(*args):
    return subprocess.check_output([OPENSSL, *map(str, args)])


def sign(mode, tmp):
    key = Path.home() / ".config/motortown-companion/policy.pem"
    if mode != "edit":
        key = tmp / "key"
        key.write_text(os.environ.pop("COMPANION_POLICY_KEY"))
    public = run("pkey", "-in", key, "-pubout", "-outform", "DER")
    if len(ROOT) != 32 or public[-32:] != ROOT:
        raise SystemExit("Incorrect policy signing key")

    raw = POLICY.read_bytes()
    data = json.loads(raw)
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    if mode != "edit":
        (tmp / "public").write_bytes(public)
        (tmp / "old").write_bytes(raw)
        (tmp / "sig").write_bytes(base64.b64decode(PROOF.read_text().strip(), validate=True))
        run("pkeyutl", "-verify", "-pubin", "-inkey", tmp / "public", "-keyform", "DER",
            "-rawin", "-in", tmp / "old", "-sigfile", tmp / "sig")
        expires = dt.datetime.strptime(data["expires"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
        if mode == "scheduled" and expires > now + dt.timedelta(days=60):
            print("No renewal needed", data["revision"], data["expires"])
            return
        if expires >= now + dt.timedelta(days=90):
            raise SystemExit("Renewal would not extend validity")

    data["revision"] += 1
    data["expires"] = (now + dt.timedelta(days=90)).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = (json.dumps(data, indent=2) + "\n").encode()
    (tmp / "new").write_bytes(payload)
    sig = run("pkeyutl", "-sign", "-inkey", key, "-rawin", "-in", tmp / "new")
    POLICY.write_bytes(payload)
    PROOF.write_bytes(base64.b64encode(sig) + b"\n")
    print("Signed policy", data["revision"], "expires", data["expires"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["edit", "scheduled", "manual"], default="edit")
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as directory:
        sign(parser.parse_args().mode, Path(directory))
