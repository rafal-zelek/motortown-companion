"""POI markers must stay put on the map while the camera moves.

Needs a running companion and cmd/mock:
  uv run --with playwright tests/poi_stability.py http://127.0.0.1:33341/
Set SHOTS=dir to save a frame sequence of the pan.
"""
import json
import math
import os
import sys

from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:33341/"
shots = os.environ.get("SHOTS")

RECORD = """
window.frames_ = [];
window.mtPins = (pins, project, zoom) => window.frames_.push({
  zoom, w: innerWidth, h: innerHeight,
  pins: pins.map((b) => {
    const p = b.places[0], at = project(p);
    return { id: p.k + '|' + p.x + '|' + p.y + '|' + p.name,
             dx: b.x - at.x, dy: b.y - at.y, x: at.x, y: at.y, n: b.places.length };
  }),
});
"""


def densest():
    places = json.load(open("frontend/src/pois.json"))
    return max(places, key=lambda a: sum(math.hypot(a["x"] - b["x"], a["y"] - b["y"]) < 30000 for b in places))


town = densest()


def drive_through_town(socket):
    """Real frames, but with the vehicle circling the busiest part of the map."""
    server, angle = socket.connect_to_server(), [0.0]

    def move(message):
        frame = json.loads(message)
        angle[0] += 0.015  # 54 km/h on a 100 m circle at 10 frames a second
        yaw = angle[0] + math.pi / 2
        frame.update(position_cm=[town["x"] + 10000 * math.cos(angle[0]), town["y"] + 10000 * math.sin(angle[0]), 0],
                     rotation_xyzw=[0, 0, math.sin(yaw / 2), math.cos(yaw / 2)], speed_kmh=54,
                     target=None, points_cm=None, node_ids=None)
        socket.send(json.dumps(frame))

    server.on_message(move)


def report(name, frames):
    # A marker may come or go only where its place crosses the screen edge.
    edge = 90
    changes, jumps, worst, steps, moving = 0, 0, 0.0, 0, []
    for a, b in zip(frames, frames[1:]):
        steps += 1
        before = {p["id"]: p for p in a["pins"]}
        after = {p["id"]: p for p in b["pins"]}
        for ids, side, frame in ((before.keys() - after.keys(), before, a),
                                 (after.keys() - before.keys(), after, b)):
            for i in ids:
                p = side[i]
                if edge < p["x"] < frame["w"] - edge and edge < p["y"] < frame["h"] - edge:
                    changes += 1
        for i in before.keys() & after.keys():
            d = ((after[i]["dx"] - before[i]["dx"]) ** 2 + (after[i]["dy"] - before[i]["dy"]) ** 2) ** 0.5
            worst = max(worst, d)
            jumps += d >= 0.5
    zooms = [f["zoom"] for f in frames]
    shown = sum(len(f["pins"]) for f in frames) / max(1, len(frames))
    print(f"{name:12} frames {steps:4}  zoom {min(zooms):.2f}-{max(zooms):.2f}  markers/frame {shown:6.1f}  "
          f"appear+disappear {changes:5} ({changes / max(1, steps):.2f}/frame)  jumps {jumps:5}  max deviation {worst:6.1f} px")
    return changes, worst


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.environ.get("CHROME_CHANNEL", "chrome") or None)
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.add_init_script(RECORD)
    page.route_web_socket("**/api/live", drive_through_town)
    page.goto(url)
    page.wait_for_timeout(2500)

    def record(name, action):
        page.evaluate("window.frames_ = []")
        action()
        return report(name, page.evaluate("window.frames_"))

    results = {}
    page.get_by_label("Driving view").click()
    page.wait_for_timeout(1500)
    results["drive"] = record("drive (2.5D)", lambda: page.wait_for_timeout(5000))
    page.get_by_label("Follow car").click()
    page.wait_for_timeout(1000)
    results["follow"] = record("follow", lambda: page.wait_for_timeout(5000))

    def pan():
        page.mouse.move(250, 500)
        page.mouse.down()
        for step in range(1, 61):
            page.mouse.move(250 - step * 3, 500 - step * 2)
            page.wait_for_timeout(40)
            if shots and step % 6 == 0:
                page.screenshot(path=f"{shots}/pan-{step:02}.png")
        page.mouse.up()

    # The first drag leaves follow mode, which is measured apart from the pan.
    pan_start = lambda: (page.mouse.move(250, 500), page.mouse.down(), page.mouse.move(230, 500), page.mouse.up())
    pan_start()
    page.wait_for_timeout(800)
    results["pan"] = record("pan", pan)

    def zoom():
        page.mouse.move(195, 420)
        for delta in [-8] * 25 + [8] * 25:
            page.mouse.wheel(0, delta)
            page.wait_for_timeout(60)

    results["zoom"] = record("zoom", zoom)
    browser.close()

still = ("drive", "follow", "pan")
ok = all(results[n][1] < 0.5 for n in still) and results["pan"][0] == 0
print("PASS markers stay put" if ok else "FAIL markers move on the map")
sys.exit(0 if ok else 1)
