"""Exercise the hosted production bundle with loopback-only Market fixtures.

Run after npm run build:static with uv run --with playwright tests/market_modes.py.
"""

import contextlib
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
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
    expect(page.get_by_role("heading", name="The Market server does not answer")).to_be_visible()
    expect(page.get_by_role("link", name="Try the demo")).to_have_attribute("href", re.compile("demo"))
    expect(page.get_by_role("link", name="Back to map")).to_be_visible()

    # Official API only: jobs stay visible without stock, distance or exact cargo.
    phase = "official"
    jobs = page.locator(".mk-row:visible")
    expect(jobs).to_have_count(1, timeout=16000)
    expect(jobs.first).to_contain_text("Pallet cargo")
    expect(jobs.first).to_contain_text("about 120 m trip")
    expect(jobs.first).to_contain_text("3 units")
    expect(page.get_by_label("Server data: Live")).to_be_visible()
    jobs.first.click()
    expect(page.get_by_text("3 of 4", exact=True)).to_be_visible()
    # This is the hosted build: the link shows the place and does not promise navigation.
    expect(page.get_by_role("link", name="Show pickup on map")).to_have_attribute("href", "/?map&pickup=0,0")
    expect(page.get_by_role("link", name="Back to the GPS map")).to_have_attribute("href", "/?map")
    page.go_back()
    expect(jobs.first).to_be_focused()

    page.get_by_role("button", name="Drivers", exact=True).click()
    expect(jobs).to_have_count(1)
    expect(page.get_by_text("Company trucks need the server mod.")).to_be_visible()
    phase = "extended"
    expect(jobs).to_have_count(2, timeout=16000)
    page.get_by_role("button", name="Jobs", exact=True).click()

    # A search survives a change of coverage and a lost connection, but not another server.
    search = page.get_by_label("Search jobs")
    search.fill("remember this")
    expect(page.get_by_text("No job matches your search and filters.")).to_be_visible()
    phase = "offline"
    expect(page.get_by_text("Not up to date.")).to_be_visible(timeout=16000)
    expect(search).to_have_value("remember this")
    phase = "official"
    expect(page.get_by_label("Server data: Live")).to_be_visible(timeout=16000)
    page.get_by_role("button", name="Clear filters").click()
    expect(jobs.first).to_contain_text("world-a Pickup")
    search.fill("old server selection")
    world = "world-b"
    expect(search).to_have_value("", timeout=16000)
    expect(jobs.first).to_contain_text("world-b Pickup")

    page.goto(origin + "/?market&demo")
    expect(jobs.nth(20)).to_be_visible(timeout=16000)
    page.get_by_role("button", name="Sites", exact=True).click()
    jobs.first.click()
    expect(page.get_by_role("heading", name="What gets it going")).to_be_visible()
    page.keyboard.press("Escape")
    expect(jobs.first).to_be_focused()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # The hosted build has no launcher, so its address is the normal site.
    page.goto(origin + "/?launcher")
    expect(page.get_by_label("Jeju road map")).to_be_visible()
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
                print(f"{width}px: offline, official, extended, lost connection, server switch and demo passed", flush=True)
        server.shutdown()
