"""Exercise a preview without sending any live navigation commands."""

import json
import math
import sys
from playwright.sync_api import sync_playwright, expect


def check(browser, url):
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True
    )
    sockets = []
    page.route_web_socket("**/api/live", lambda ws: sockets.append(ws))
    page.add_init_script("""window.dots = []
    const ctx = CanvasRenderingContext2D.prototype
    const draw = ctx.drawImage,clear=ctx.clearRect
    ctx.clearRect=function(...args){if(this.canvas.id==='map') dots=[];return clear.apply(this,args)}
    ctx.drawImage = function(img,x,y,w,h){
      if(this.canvas.id==='map') dots.push([x+w/2,y+h/2])
      return draw.apply(this,arguments)
    }""")
    page.goto(url)
    nodes = page.request.get(url.rstrip("/") + "/jeju.json").json()["nodes"]
    page.wait_for_function("dots.length>10")
    page.wait_for_timeout(600)
    button = page.get_by_label("Connection", exact=True)
    assert button.evaluate(
        """button=>{const a=button.getBoundingClientRect(),b=button.querySelector('svg').getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1 && Math.abs(a.y+a.height/2-b.y-b.height/2)<1}"""
    )
    button.tap()
    expect(page.get_by_label("Scan to open the map")).to_be_visible()
    page.get_by_label("Close settings").tap()
    page.screenshot(path="dist/clusters.png")
    x, y = page.evaluate(
        """dots.find(([x,y],i)=>x<300&&y>180&&y<600&&i&&Math.hypot(dots[i-1][0]-x,dots[i-1][1]-y)<16)"""
    )
    page.touchscreen.tap(x, y)
    expect(page.locator(".cluster")).to_be_visible()
    page.touchscreen.tap(155, 675)
    expect(page.locator(".cluster")).to_have_count(0)
    expect(page.locator(".selected-pin")).to_be_hidden()
    page.touchscreen.tap(x, y)
    group = page.locator(".cluster details").first
    group.wait_for()
    if group.get_attribute("open") is None:
        group.locator("summary").tap()
    group.locator(".result").first.tap()
    expect(page.locator(".selected-pin")).to_be_visible()
    page.get_by_text("Cancel", exact=True).tap()
    page.get_by_role("button", name="Points of interest").tap()
    page.get_by_text("Cargo filters", exact=True).tap()
    page.get_by_label("Required storage").select_option("Box")
    assert "Fuel" not in page.get_by_label("Exports").inner_text()
    page.get_by_label("Exports").select_option("Cheese Box")
    page.get_by_label("Close places").tap()
    page.get_by_placeholder("Where to?").fill(" ")
    expect(page.locator(".result").first).to_be_visible()
    page.reload()
    page.wait_for_timeout(500)

    def send(ids, distance, rev, offset=0):
        pts = [nodes[i]["xyz"] for i in ids]
        a, b = pts[:2]
        yaw = math.atan2(b[1] - a[1], b[0] - a[0])
        pos = [
            b[0] - 100 * distance * math.cos(yaw),
            b[1] - 100 * distance * math.sin(yaw),
            b[2],
        ]
        sockets[-1].send(
            json.dumps(
                dict(
                    node_ids=ids,
                    points_cm=pts,
                    rotation_xyzw=[
                        0,
                        0,
                        math.sin((yaw + offset) / 2),
                        math.cos((yaw + offset) / 2),
                    ],
                    position_cm=pos,
                    target=pts[-1],
                    meters=500,
                    minutes=1,
                    revision=rev,
                    speed_kmh=54,
                )
            )
        )
        page.wait_for_timeout(1100)

    guide = page.locator(".approach")
    send([1743, 1744, 15747], 250, 1)
    expect(guide).to_have_count(0)
    send([1743, 1744, 15747], 80, 2)
    expect(guide).to_contain_text("Turn right")
    expect(guide.locator(".chosen")).to_have_attribute("aria-label", "Lane 2 on route")
    page.screenshot(path="dist/right.png")
    page.set_viewport_size(dict(width=844, height=390))
    send([1740, 1741, 15746], 65, 3)
    expect(guide.locator(".chosen")).to_have_attribute("aria-label", "Lane 1 on route")
    page.screenshot(path="dist/left.png")
    send([1740, 1741], 25, 4)
    expect(guide).to_have_count(0)
    send([123, 124, 125, 126], 60, 5)
    expect(guide).to_contain_text("Turn around")
    expect(guide).to_contain_text("60 m")
    send([1238, 15144], 30, 6, math.pi)
    expect(guide).to_contain_text("Turn around")
    expect(guide).to_contain_text("Now")
    send([1238, 15144], 30, 6)
    expect(guide).to_have_count(0)
    print(
        browser.browser_type.name, "PASS settings, groups, cargo, left/right guidance"
    )
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        check(pw.chromium.launch(channel="chrome"), sys.argv[1])
        check(pw.webkit.launch(), sys.argv[1])
