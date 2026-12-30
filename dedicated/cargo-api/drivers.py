import math
import time
from pathlib import Path
from typing import Any


def finite(s: str) -> float:
    value = float(s)
    if not math.isfinite(value):
        raise ValueError("Invalid actor sample")
    return value


def actor_fields(fields: list[str]) -> dict[str, Any]:
    _, aid, kind, name, x, y, yaw, speed, vehicle, known = fields
    actor: dict[str, Any] = {
        "id": aid,
        "kind": kind,
        "name": name,
        "x": finite(x),
        "y": finite(y),
        "heading": finite(yaw),
        "speedKmh": finite(speed),
    }
    if vehicle:
        actor["vehicle"] = vehicle
    if known == "known":
        actor["cargo"] = []
    return actor


def parse(path: Path) -> dict[str, Any]:
    # Split on "\n" only: names may hold other characters that splitlines() treats as breaks.
    rows = path.read_text(encoding="utf-8", errors="replace").removesuffix("\n").split("\n")
    stamp = int(rows[0].removeprefix("time\t"))
    if rows[-1] != f"end\t{len(rows) - 2}" or not 0 <= time.time() - stamp <= 15:
        raise ValueError("Stale or incomplete driver sample")
    actors: dict[str, Any] = {}
    for row in rows[1:-1]:
        fields = row.split("\t")
        if fields[0] == "cargo":
            _, aid, key, qty = fields
            actors[aid]["cargo"].append({"key": key, "qty": finite(qty)})
        elif fields[0] == "day":
            _, aid, ago, income, cost, delivered, passengers = fields
            actors[aid].setdefault("days", []).append({
                "ago": int(ago), "income": finite(income), "cost": finite(cost),
                "delivered": int(delivered), "passengers": int(passengers),
            })
        else:
            actor = actor_fields(fields)
            actors[actor["id"]] = actor
    return {"observedAt": stamp, "drivers": list(actors.values())}


def snapshot(directory: Path) -> dict[str, Any]:
    frames = []
    for path in directory.glob("drivers-[01].tsv"):
        try:
            frames.append(parse(path))
        except (OSError, ValueError, IndexError, KeyError):
            continue
    if not frames:
        raise ValueError("Driver telemetry unavailable")
    return max(frames, key=lambda frame: frame["observedAt"])
