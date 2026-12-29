"""Forward termination to Wine after the game thread flushes player fleet state."""

import json
import os
import re
import signal
import subprocess
import sys
import time
import uuid
from pathlib import Path
from types import FrameType
from urllib.request import ProxyHandler, Request, build_opener


def update_identities(directory: Path) -> None:
    marker = directory / "identity-request"
    if not marker.exists():
        return
    marker.unlink(missing_ok=True)
    config = json.loads(Path("DedicatedServerConfig.json").read_text())
    url = f"http://127.0.0.1:{int(config['HostWebAPIServerPort'])}/player/list"
    request = Request(url, headers={"X-API-Key": config["HostWebAPIServerApiKey"]})
    with build_opener(ProxyHandler({})).open(request, timeout=1.5) as reply:
        data = json.load(reply)
    if not data.get("succeeded"):
        return
    rows = [str(int(time.time()))]
    for player in data["data"].values():
        char = player["character_guid"].replace("-", "").upper()
        account = player["unique_id"]
        if re.fullmatch(r"[A-F0-9]{32}", char) and re.fullmatch(r"[^\s\x00-\x1f]{1,128}", account):
            rows.append(f"{char} {account}")
    staged = directory / "identities.tmp"
    staged.write_text("\n".join(rows) + "\n")
    staged.replace(directory / "identities")


def service_identities(directory: Path) -> None:
    try:
        update_identities(directory)
    except (OSError, ValueError, KeyError, TypeError):
        # The next game tick asks again until the native login window expires.
        return


def checkpoint(directory: Path, process: subprocess.Popen[bytes]) -> None:
    token = uuid.uuid4().hex
    deadline = time.monotonic() + 30
    result = directory / f"shutdown-{token}"
    staged = directory / "shutdown.tmp"
    staged.write_text(f"{token} {int(time.time()) + 31}\n")
    staged.replace(directory / "shutdown-request")
    while process.poll() is None and time.monotonic() < deadline:
        if result.exists():
            subprocess.run(["sync", "-f", directory], check=True)
            result.unlink()
            print("Fleet checkpoint acknowledged", flush=True)
            return
        time.sleep(0.2)
    print("Fleet checkpoint acknowledgement unavailable", file=sys.stderr)


def effective_config(root: Path) -> dict:
    path = root / "mtmod/config/rafal.production-export.json"
    if not path.exists():
        return {"resume": os.getenv("MT_ENABLE_RESUME") == "1"}
    values = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(values, dict):
        raise ValueError("effective config must be an object")
    features = values.get("features")
    if not isinstance(features, dict):
        raise ValueError("features must be an object")
    for key in ("resume", "auto_repair"):
        if type(features.get(key)) is not bool:
            raise ValueError(f"{key} must be a boolean")
    threshold = values.get("config", {}).get("auto_repair", {}).get("threshold", 0.1)
    if type(threshold) not in (int, float) or not 0 <= threshold <= 1:
        raise ValueError("repair_threshold must be between 0 and 1")
    return features


def run(argv: list[str], directory: Path) -> int:
    terminating = False

    def stop(_signal: int, _frame: FrameType | None) -> None:
        nonlocal terminating
        terminating = True

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    resume = effective_config(Path.cwd())["resume"]
    process = subprocess.Popen(argv)
    while process.poll() is None and not terminating:
        if resume:
            service_identities(directory)
        time.sleep(0.25)

    if process.poll() is not None:
        return process.wait()
    try:
        if resume:
            checkpoint(directory, process)
    except OSError as error:
        print(f"Fleet checkpoint failed: {error}", file=sys.stderr)
    process.terminate()
    return process.wait()


if __name__ == "__main__":
    code = run(sys.argv[1:], Path("/runtime/fleet-checkpoints"))
    sys.exit(code if code >= 0 else 128 - code)
