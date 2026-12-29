import json
import re
import time
from pathlib import Path
from typing import Any


def native_summary(data: dict[str, Any]) -> dict[str, Any]:
    stamp = data["observedAt"]
    valid = (data["schema"] == 1, re.fullmatch(r"[a-f0-9]{32}", data["build"]), 0 <= time.time() - stamp <= 40)
    if not all(valid):
        raise ValueError("Invalid native sample")
    counts = {key: data[key] for key in ("siteCount", "recipeCount", "reportedSlots", "inProgressSlots")}
    if not all(type(value) is int and value >= 0 for value in counts.values()):
        raise ValueError("Invalid native count")
    return {"source": "native-production", "build": data["build"], "observedAt": stamp, **counts}


def snapshot() -> dict[str, Any]:
    try:
        return native_summary(json.loads(Path("/production/native-sample.json").read_bytes()))
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ValueError("Native telemetry unavailable") from error
