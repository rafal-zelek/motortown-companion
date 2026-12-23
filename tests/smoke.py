"""Run after building dist/companion and dist/mock on the host."""
import os
import socket
import subprocess
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(("127.0.0.1",0))
        return sock.getsockname()[1]

port = free_port()
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    server = subprocess.Popen(["dist/companion","-http","127.0.0.1:0","-bind","127.0.0.1","-port",str(port),"-open=false"],stdout=subprocess.PIPE,text=True,env=dict(os.environ,COMPANION_CONFIG=tmp+"/settings.json"))
    driver = None
    try:
        server.stdout.readline()
        url=server.stdout.readline().strip()
        browser=pw.chromium.launch(channel="chrome")
        phone=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
        desktop=browser.new_page()
        assert desktop.request.get(url.split("#")[0]+"api/graph").status==401
        for page in [desktop,phone]:
            page.goto(url)
            expect(page.get_by_text("Waiting for telemetry")).to_be_visible()
        driver=subprocess.Popen(["dist/mock","-target",f"127.0.0.1:{port}"])
        expect(phone.get_by_text("54",exact=True)).to_be_visible()
        phone.get_by_placeholder("Where to?").fill("BurgerJoint Jeju")
        phone.locator(".result").first.tap()
        expect(phone.locator(".popup")).to_contain_text("Produces")
        phone.get_by_text("Set destination").tap()
        for page in [desktop,phone]:
            expect(page.locator(".drive")).to_contain_text("left ·")
        print(phone.locator(".drive").inner_text())
        desktop.get_by_label("Full route").click()
        phone.screenshot(path="dist/mobile.png")
        desktop.get_by_label("End navigation").click()
        expect(phone.locator(".drive")).to_contain_text("Choose a destination")
        desktop.get_by_label("Connection",exact=True).click()
        desktop.get_by_label("Listen address").fill("0.0.0.0")
        desktop.get_by_text("Save settings").click()
        expect(desktop.locator("form")).to_have_count(0)
        expect(phone.get_by_text("54",exact=True)).to_be_visible()
        driver.terminate()
        expect(phone.get_by_text("Waiting for telemetry")).to_be_visible(timeout=6000)
        browser.close()
        print("PASS session, telemetry, POI, shared route, cancellation, rebind, stale fix")
    finally:
        if driver: driver.terminate()
        server.terminate()
