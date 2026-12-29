"""Cross-version browser test. Run after building the split static app and installing Playwright."""
from contextlib import ExitStack
from functools import partial
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
# Last published main before Market became a separate service.
PREVIOUS = "55f33c53dce96daccf1c3c29bea78f3d23821a72"


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        sites = {
            "A": {"guid": "A", "name": "Fixture depot", "location": "X=1000 Y=1000",
                  "Deliveries": {"order": {"id": 7, "sender_point": "A", "receiver_point": "B",
                                           "num_cargos": "2/3", "cargo_type": "Pallet"}}},
            "B": {"guid": "B", "name": "Fixture port", "location": "X=3000 Y=3000"},
        }
        paths = {"/delivery/sites": sites, "/player/list": {}, "/company/list": {"companies": []},
                 "/town/list": {"towns": []}}
        data = paths.get(urlsplit(self.path).path)
        if data is None or self.headers.get("X-API-Key") != "fixture":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"succeeded": True, "data": data}).encode())

    def log_message(self, *_):
        pass


def serve(stack, handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    stack.callback(server.server_close)
    stack.callback(server.shutdown)
    return f"http://127.0.0.1:{server.server_port}"


def start(stack, args, cwd, tmp, label, env):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    args = [s.replace("{port}", str(port)) for s in args]
    log = tmp / f"{label}.log"
    proc = subprocess.Popen(args, cwd=cwd, stdout=stack.enter_context(log.open("w")),
                            stderr=subprocess.STDOUT, env={**env, "MARKET_PORT": str(port),
                                                          "MOTORTOWN_HISTORY_DB": str(tmp / f"{label}.db")})

    def stop():
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
    stack.callback(stop)
    base = f"http://127.0.0.1:{port}"
    for _ in range(160):
        if proc.poll() is not None:
            break
        try:
            with urlopen(base + "/api/market/dedicated", timeout=1) as response:
                if json.load(response)["PointCount"] == 2:
                    return base
        except (OSError, ValueError):
            time.sleep(0.1)
    raise RuntimeError(f"{label} failed to start: {log.read_text()}")


def cross(browser, title, ui, api):
    page = browser.new_page()
    try:
        # A local reverse proxy selects the opposite API generation. The browser
        # and both servers use the same paths as a real same-origin installation.
        def proxy(route):
            request = route.request
            parts = urlsplit(request.url)
            if parts.hostname != "127.0.0.1":
                route.abort()
            elif parts.path.startswith("/api/market/"):
                response = route.fetch(url=api + parts.path + ("?" + parts.query if parts.query else ""))
                route.fulfill(response=response)
                response.dispose()
            else:
                route.continue_()
        page.route("**/*", proxy)
        page.goto(ui + "/?market&dedicated")
        expect(page.locator(".head .live")).to_contain_text("Live", timeout=30000)
        expect(page.get_by_text(re.compile(r"2 sites\s*·\s*1 records"))).to_have_count(1)
        print(title + ": rendered two sites and one contract", flush=True)
    finally:
        page.close()


def main():
    client = Path(os.environ.get("COMPAT_CLIENT_ROOT", ROOT))
    market = Path(os.environ.get("COMPAT_MARKET_ROOT", ROOT))
    with tempfile.TemporaryDirectory() as work, ExitStack() as stack:
        tmp = Path(work)
        with (tmp / "previous.tar").open("wb") as stream:
            subprocess.run(["git", "archive", PREVIOUS, "frontend", "internal/routing/maps/jeju.json"],
                           cwd=ROOT, check=True, stdout=stream)
        subprocess.run(["tar", "-xf", str(tmp / "previous.tar"), "-C", str(tmp)], check=True)
        old = tmp / "frontend"
        historical_lock = (old / "package-lock.json").read_bytes()
        if historical_lock == (client / "frontend/package-lock.json").read_bytes():
            (old / "node_modules").symlink_to(client / "frontend/node_modules", target_is_directory=True)
        else:
            subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=old, check=True)
        # Keep the actual old API handlers and UI. Disable the developer's
        # unrelated proxy targets and keep temporary Vite files in the sandbox.
        (old / "compat.config.mjs").write_text("""
import vue from '@vitejs/plugin-vue';
import {dedicatedFeed} from './market-dedicated.ts';
export default {cacheDir: '../vite-cache', plugins:[vue(), dedicatedFeed()]};
""")
        static = client / "dist/companion-web"
        assert (static / "index.html").is_file(), "Build the static frontend first"
        ui = serve(stack, partial(SimpleHTTPRequestHandler, directory=static))
        game = serve(stack, Fixture)
        env = {**os.environ, "MOTORTOWN_API_URL": game, "MOTORTOWN_API_KEY": "fixture",
               "MOTORTOWN_PRODUCTION_URL": game + "/cargo/production", "MARKET_HOST": "127.0.0.1",
               "MOTORTOWN_SERVER_ID": "compat-test"}
        new_api = start(stack, ["node", "server.ts"], market / "market-api", tmp, "market", env)
        with urlopen(new_api + "/api/market/status", timeout=3) as response:
            status = json.load(response)
        protocols = json.loads((ROOT / "release/versions.json").read_text())["protocols"]
        assert status["protocolVersion"] == protocols["market"], "Manifest and service protocol differ"
        assert status["serverId"] == env["MOTORTOWN_SERVER_ID"]
        old_ui = start(stack, ["node", "node_modules/vite/bin/vite.js", "--config", "compat.config.mjs",
                               "--port", "{port}", "--strictPort", "--host", "127.0.0.1"], old, tmp, "vite", env)
        pw = stack.enter_context(sync_playwright())
        browser = pw.chromium.launch(channel=os.environ.get("CHROME_CHANNEL") or None)
        stack.callback(browser.close)
        cross(browser, "Previous client / current Market", old_ui, new_api)
        cross(browser, "Current client / previous Vite API", ui, old_ui)


if __name__ == "__main__":
    main()
