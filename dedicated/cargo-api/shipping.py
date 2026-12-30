import math
import time
from pathlib import Path
from typing import Any


def parse(path: Path) -> dict[str, Any]:
    # Split on "\n" only: names may hold other characters that splitlines() treats as breaks.
    rows = path.read_text(encoding="utf-8", errors="replace").removesuffix("\n").split("\n")
    if not rows or not rows[-1].startswith("end\t"):
        raise ValueError("Incomplete shipping sample")
    observed = int(rows[0].removeprefix("time\t"))
    if not 0 <= time.time() - observed <= 40:
        raise ValueError("Expired shipping sample")
    return {"observedAt": observed, **records(rows[1:-1])}


def climb_info(flags: list[str]) -> dict[str, float]:
    for flag in flags:
        if flag.startswith("climbCm="):
            value = float(flag.removeprefix("climbCm="))
            return {"climbCm": value} if math.isfinite(value) and value >= 0 else {}
    return {}


def order_record(fields: list[str]) -> dict[str, Any]:
    _, _, sender, receiver, cargo, distance, registered, expires, *flags = fields
    order = {
        "from": sender.lower(),
        "to": receiver.lower(),
        "cargo": cargo,
        "distanceCm": float(distance),
        "registered": float(registered),
        "expires": float(expires),
        **climb_info(flags),
    }
    if "company-ai-loaded" in flags:
        order["companyAiLoaded"] = True
    return order


def records(rows: list[str]) -> dict[str, Any]:
    orders, companies, receipts = {}, {}, []
    company_count = None
    for line in rows:
        fields = line.split("\t")
        kind = fields[0]
        if kind == "order":
            orders[fields[1]] = order_record(fields)
        elif kind == "companies":
            company_count = int(fields[1])
        elif kind == "company":
            companies[fields[1]] = fields[2]
        elif kind == "delivery":
            _, company, seq, amount = fields
            receipts.append({"company": company, "sequence": seq, "paid": int(amount)})
    return {"orders": orders, "companies": companies, "companyCount": company_count, "receipts": receipts}


def read_rewards(path: Path) -> list[dict[str, Any]]:
    rewards = []
    for line in path.read_bytes().splitlines(keepends=True):
        if line.endswith(b"\n"):
            stamp, amounts = line.rstrip().split(b"\t")
            rewards.append({"at": int(stamp), "amounts": [int(v) for v in amounts.split(b",")]})
    return rewards


def player_rewards(directory: Path) -> list[dict[str, Any]]:
    paths = (directory / "cargo-rewards.tsv.previous", directory / "cargo-rewards.tsv")
    rewards = []
    for path in paths:
        if path.exists():
            rewards.extend(read_rewards(path))
    return rewards[-100:][::-1]


def snapshot(directory: Path) -> dict[str, Any]:
    samples = []
    for path in directory.glob("shipping-[01].tsv"):
        try:
            samples.append(parse(path))
        except (OSError, ValueError, IndexError):
            continue
    if not samples:
        raise ValueError("Shipping telemetry unavailable")
    result = max(samples, key=lambda sample: sample["observedAt"])
    result["playerRewards"] = player_rewards(directory)
    return result
