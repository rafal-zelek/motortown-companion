"""Test map dismissal without touching the live route."""

import sys
from playwright.sync_api import sync_playwright, expect


def check(browser, url, touch):
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, has_touch=touch, is_mobile=touch
    )
    page.route_web_socket("**/api/live", lambda ws: None)
    posts = []
    page.on("request", lambda r: posts.append(r.url) if r.method == "POST" else None)
    page.goto(url)
    poi = page.get_by_role("button", name="Points of interest")
    search = page.get_by_placeholder("Where to?")
    settings = page.get_by_label("Connection", exact=True)
    tap = page.touchscreen.tap if touch else page.mouse.click

    def press(button):
        button.tap() if touch else button.click()

    def closed():
        page.wait_for_timeout(480)
        assert not page.locator(
            "aside,.popup,.selected-pin:visible,nav button.active[aria-label='Points of interest']"
        ).count(), page.locator("body").inner_text()

    press(poi)
    expect(page.locator(".pois")).to_be_visible()
    tap(140, 746)
    closed()
    press(poi)
    press(page.get_by_text("Cargo filters", exact=True))
    page.get_by_label("Required storage").select_option("Box")
    tap(140, 746)
    closed()
    press(poi)
    expect(page.get_by_label("Required storage")).to_have_value("Box")
    press(page.get_by_text("Reset cargo filters"))
    press(settings)
    expect(page.locator("form")).to_be_visible()
    tap(140, 670)
    closed()
    search.fill("BurgerJoint Jeju")
    tap(140, 670)
    closed()
    press(search)
    press(page.locator(".result").first)
    expect(page.locator(".selected-pin")).to_be_visible()
    tap(140, 180)
    closed()
    tap(140, 180)
    expect(page.locator(".selected-pin")).to_be_visible()
    press(poi)
    tap(140, 746)
    closed()
    tap(140, 180)
    press(poi)
    page.wait_for_timeout(480)
    expect(page.locator(".pois")).to_be_visible()
    press(poi)
    closed()
    if not touch:
        press(poi)
        page.mouse.click(140, 746, button="right")
        closed()
    assert not posts, posts
    print(browser.browser_type.name, "touch" if touch else "mouse", "PASS dismiss")
    page.close()


with sync_playwright() as pw:
    chrome = pw.chromium.launch(channel="chrome")
    check(chrome, sys.argv[1], False)
    check(chrome, sys.argv[1], True)
    check(pw.webkit.launch(), sys.argv[1], True)
