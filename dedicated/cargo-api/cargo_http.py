import json
import os
import re
import sys
import threading
import time
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.request import HTTPRedirectHandler, Request, build_opener

import drivers
import production
import shipping

Snapshot = tuple[str, dict[str, dict[str, Any]]]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args: Any) -> None:
        return None


def inventory(rows: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "cargoKey": row["cargo"]["cargo_key"],
            "name": row["cargo"]["name"],
            "cargoType": row["cargo"]["type"],
            "amount": row["amount"],
            "capacity": row["max_amount"],
        }
        for row in rows.values()
    ]


def sample() -> Snapshot:
    config = json.loads(Path("/config/DedicatedServerConfig.json").read_bytes())
    base = os.getenv("MT_WEB_API_URL", "http://motortown-api:8080").rstrip("/")
    request = Request(base + "/delivery/sites", headers={"X-API-Key": config["HostWebAPIServerApiKey"]})
    with build_opener(NoRedirect()).open(request, timeout=15) as response:
        reply = json.load(response)
    if not reply["succeeded"]:
        raise ValueError("unsuccessful upstream response")
    points: dict[str, dict[str, Any]] = {}
    jobs: dict[int, dict[str, Any]] = {}
    for site in reply["data"].values():
        guid = site["guid"].upper()
        points[guid] = {
            "guid": guid,
            "name": site["name"],
            "location": site["location"],
            "inputInventory": inventory(site.get("InputInventory", {})),
            "outputInventory": inventory(site.get("OutputInventory", {})),
            "incoming": [],
            "outgoing": [],
            "acceptanceRules": None,
        }
        jobs.update((job["id"], job) for job in site.get("Deliveries", {}).values())
    for job in jobs.values():
        sender, receiver = job["sender_point"].upper(), job["receiver_point"].upper()
        row = {"id": job["id"], "sender": sender, "receiver": receiver, "cargoType": job["cargo_type"], "numCargos": job["num_cargos"]}
        if sender in points:
            points[sender]["outgoing"].append(row)
        if receiver in points:
            points[receiver]["incoming"].append(row)
    return datetime.now(UTC).isoformat(), points


lock = threading.Lock()
snapshot: Snapshot | None = None
expires = 0.0


def current() -> Snapshot:
    global snapshot, expires
    with lock:
        if snapshot is None or time.monotonic() >= expires:
            snapshot = sample()
            expires = time.monotonic() + 5
        return snapshot


class CargoServer(ThreadingHTTPServer):
    def __init__(self, address: tuple[str, int], data_dir: Path) -> None:
        super().__init__(address, CargoAPI)
        self.data_dir = data_dir


class CargoAPI(BaseHTTPRequestHandler):
    server: CargoServer

    def do_GET(self) -> None:
        telemetry = {
            "/cargo/drivers": drivers.snapshot,
            "/cargo/production": production.snapshot,
            "/cargo/shipping": shipping.snapshot,
        }.get(self.path)
        if telemetry:
            try:
                self.write_json(telemetry(self.server.data_dir))
            except ValueError:
                self.send_error(503, "Game telemetry unavailable")
            return
        self.site_response()

    def site_response(self) -> None:
        route = re.fullmatch(r"/cargo/sites(?:/([0-9a-fA-F]{32}))?", self.path)
        if route is None:
            self.send_error(404)
            return
        try:
            observed, points = current()
        except (OSError, ValueError, KeyError, TypeError):
            self.send_error(502, "MotorTown Web API unavailable")
            return
        result: dict[str, Any]
        if guid := route.group(1):
            if guid.upper() not in points:
                self.send_error(404, "Unknown delivery site")
                return
            result = {"observedAt": observed, "site": points[guid.upper()]}
        else:
            result = {"observedAt": observed, "sites": [{"guid": p["guid"], "name": p["name"], "location": p["location"]} for p in points.values()]}
        self.write_json(result)

    def write_json(self, result: dict[str, Any]) -> None:
        body = json.dumps(result, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    # The mod's data directory: <game-root>/mtmod/data/<mod-id>.
    data_dir = os.getenv("MT_CARGO_DATA_DIR")
    if not data_dir:
        sys.exit("MT_CARGO_DATA_DIR is required: the mod's data directory <game-root>/mtmod/data/<mod-id>")
    CargoServer((os.getenv("MT_CARGO_BIND", "127.0.0.1"), 8000), Path(data_dir)).serve_forever()
