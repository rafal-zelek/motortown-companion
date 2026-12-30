import time
from pathlib import Path
from typing import Any


def cargo(values: str) -> dict[str, int]:
    return {key: int(count) for key, count in (entry.rsplit("=", 1) for entry in values.split(",") if entry)}


def read_sample(path: Path) -> tuple[int, dict[str, Any]]:
    rows = path.read_text(encoding="utf-8", errors="replace").splitlines()
    if len(rows) < 3 or not rows[-1].startswith("end\t"):
        raise ValueError("Incomplete production sample")
    observed = int(rows[0].removeprefix("time\t"))
    if not 0 <= time.time() - observed <= 40:
        raise ValueError("Expired production sample")
    return observed, parse_sites(rows[1:-1])


def config_record(index: str, values: list[str]) -> dict[str, Any]:
    sec, inputs, input_types, outputs, output_types, *speed = values
    config: dict[str, Any] = {
        "slot": int(index),
        "seconds": float(sec),
        "inputs": cargo(inputs),
        "inputTypes": cargo(input_types),
        "outputs": cargo(outputs),
        "outputTypes": cargo(output_types),
    }
    if speed and speed[0]:
        config["speedMultiplier"] = float(speed[0])
    return config


def site_record(values: list[str]) -> dict[str, Any]:
    site: dict[str, Any] = {"configs": [], "statuses": []}
    if "tight=1" in values or "tight=0" in values:
        site["tightSpace"] = "tight=1" in values
    return site


def parse_sites(rows: list[str]) -> dict[str, Any]:
    sites: dict[str, Any] = {}
    for row in rows:
        kind, guid, index, *values = row.split("\t")
        if kind == "site":
            sites[guid] = site_record(values)
        elif kind == "config":
            sites[guid]["configs"].append(config_record(index, values))
        elif kind == "status":
            progress, rate, flags = values
            sites[guid]["statuses"].append({"slot": int(index), "progress": float(progress), "speed": float(rate), "flags": int(flags)})
    if not sites:
        raise ValueError("World not initialized")
    return sites


def snapshot(directory: Path) -> dict[str, Any]:
    samples: list[tuple[int, dict[str, Any]]] = []
    for path in directory.glob("production-[01].tsv"):
        try:
            samples.append(read_sample(path))
        except (OSError, ValueError, KeyError):
            continue
    if not samples:
        raise ValueError("No current production sample")
    observed, sites = max(samples, key=lambda pair: pair[0])
    return {"observedAt": observed, "source": "dedicated-entity", "sites": sites}
