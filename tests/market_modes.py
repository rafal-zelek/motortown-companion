"""Exercise the hosted production bundle with loopback-only Market fixtures.

Run after npm run build:static with uv run --with playwright tests/market_modes.py.
"""

import contextlib
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
import time

from playwright.sync_api import expect, sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def exercise(browser, origin, width):
    page = browser.new_page(viewport={"width": width, "height": 900}, has_touch=width < 700)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    phase = "offline"
    world = "world-a"
    reads = []

    def fixture(route):
        path = route.request.url.split("/api/market/", 1)[1]
        reads.append(path)
        now = int(time.time())
        if phase == "offline":
            return route.fulfill(status=503)
        if path == "status":
            data = {
                "protocolVersion": 1, "serverId": world, "observedAt": now,
                "capabilities": {
                    name: {"available": name in ("official", "players", "history") or phase == "extended",
                           "observedAt": now}
                    for name in ("official", "production", "shipping", "players", "companyFleet", "history")
                },
            }
        elif path == "dedicated":
            point = {"X": 0, "Y": 0, "Class": "Resident", "Share": None, "In": {},
                     "Out": {}, "InputCap": {}, "OutputCap": {}, "Production": None}
            data = {"timestamp": int(time.time() * 1000), "State": "ok", "PointCount": 2, "OrderCount": 1,
                    "Points": {"a": {**point, "Name": world + " Pickup"},
                               "b": {**point, "Name": world + " Dropoff", "X": 12000}},
                    "Orders": [{"ID": 3, "Key": "Cargo type · Pallet", "From": "a", "To": "b",
                                "Qty": 3, "Distance": 0, "Flags": 0, "Contract": {"available": 3, "total": 4}}]}
        elif path == "drivers":
            data = {"observedAt": now, "coverage": "all", "drivers": [
                {"id": "p", "kind": "player", "name": "Player", "x": 0, "y": 0},
                {"id": "company:17", "kind": "ai", "name": "FL1", "x": 900, "y": 900},
            ]}
        else:
            return route.fulfill(status=404)
        return route.fulfill(json=data, headers={"X-Market-Server-Id": world})

    page.route("**/api/market/**", fixture)
    page.goto(origin)
    expect(page.get_by_label("Jeju road map")).to_be_visible()
    page.get_by_role("button", name="Points of interest").click()
    expect(page.get_by_role("button", name="Points of interest")).to_have_attribute("aria-expanded", "true")
    page.get_by_role("button", name="Points of interest").click()
    assert not reads
    page.get_by_label("Cargo market").click()
    expect(page.get_by_text("Market unavailable", exact=True)).to_be_visible()
    if width < 700:
        expand = page.get_by_label("Expand panel")
        if expand.is_visible():
            expand.click()
    page.get_by_text("Potential cargo connections").click()
    expect(page.locator(".potential li").first).to_contain_text("→")
    phase = "official"
    expect(page.get_by_text("1 players · Company AI unavailable")).to_be_visible(timeout=16000)
    expect(page.locator(".orders summary")).to_have_text("Delivery orders · 1")
    page.locator(".orders summary").click()
    expect(page.locator(".orders article").first).to_contain_text("#3 · Cargo type · Pallet")
    expect(page.locator(".orders article").first).to_contain_text("3 available of 4")
    phase = "extended"
    expect(page.get_by_text("1 players · 1 company AI")).to_be_visible(timeout=16000)
    page.get_by_label("Search network").fill("remember this")
    phase = "official"
    expect(page.get_by_text("1 players · Company AI unavailable")).to_be_visible(timeout=16000)
    expect(page.get_by_label("Search network")).to_have_value("remember this")
    page.get_by_label("Search network").fill("")
    expect(page.locator(".orders summary")).to_have_text("Delivery orders · 1")
    page.get_by_label("Search network").fill("old server selection")
    world = "world-b"
    expect(page.get_by_text("world-b · protocol 1")).to_be_visible(timeout=16000)
    expect(page.get_by_label("Search network")).to_have_value("")
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "dist" / "companion-web"
    assert (root / "jeju.json").is_file()
    handler = functools.partial(StaticHandler, directory=root)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw, contextlib.closing(pw.chromium.launch(channel="chrome")) as browser:
            for width in (1280, 390):
                exercise(browser, f"http://127.0.0.1:{server.server_port}", width)
                print(f"{width}px: static, official, extended, cargo outage and server switch passed", flush=True)
        server.shutdown()
