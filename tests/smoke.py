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
        settings=server.stdout.readline().removeprefix("Settings: ").strip()
        control,token=settings.split("?launcher#")
        auth={"X-Launcher":token}
        browser=pw.chromium.launch(channel=os.environ.get("CHROME_CHANNEL","chrome") or None)
        phone=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
        desktop=browser.new_page()
        assert desktop.request.get(control+"api/settings",headers=auth).status==200
        assert desktop.request.get(control+"api/settings").status==403
        assert desktop.request.get(url+"api/settings",headers=auth).status==404
        assert desktop.request.get(url+"jeju.json").status==200
        assert desktop.request.get(url+"THIRD_PARTY.txt").body()==open("THIRD_PARTY.txt","rb").read()
        for page in [desktop,phone]:
            page.goto(url)
            expect(page.get_by_text("Waiting for telemetry")).to_be_visible()
        poi=phone.get_by_role("button", name="Points of interest")
        poi.tap()
        phone.get_by_text("Clear all").tap()
        expect(phone.locator(".pois input:checked")).to_have_count(0)
        phone.get_by_label("Fuel",exact=True).check()
        phone.reload()
        poi.tap()
        expect(phone.locator(".pois input:checked")).to_have_count(1)
        phone.get_by_text("Select all").tap()
        expect(phone.locator(".pois input:checked")).to_have_count(12)
        phone.get_by_text("Clear all").tap()
        phone.get_by_label("Close places").tap()
        touch=phone.context.new_cdp_session(phone)
        touch.send("Input.dispatchTouchEvent",dict(type="touchStart",touchPoints=[dict(x=140,y=326,id=0)]))
        expect(phone.locator(".selected-pin")).to_be_visible(timeout=1600)
        expect(phone.locator(".popup")).to_contain_text("Dropped pin · Near")
        pin=phone.locator(".selected-pin").bounding_box()
        assert abs(pin["x"]+pin["width"]/2-140)<2 and abs(pin["y"]+pin["height"]-326)<2
        touch.send("Input.dispatchTouchEvent",dict(type="touchEnd",touchPoints=[]))
        phone.get_by_text("Cancel",exact=True).tap()
        poi.tap()
        phone.get_by_text("Select all").tap()
        phone.get_by_label("Close places").tap()
        driver=subprocess.Popen(["dist/mock","-target",f"127.0.0.1:{port}"])
        expect(phone.get_by_text("54",exact=True)).to_be_visible()
        expect(phone.locator(".limit")).to_be_visible()
        phone.get_by_placeholder("Where to?").fill("BurgerJoint Jeju")
        phone.locator(".result").first.tap()
        expect(phone.locator(".popup")).to_contain_text("Produces")
        phone.get_by_text("Set destination").tap()
        for page in [desktop,phone]:
            expect(page.locator(".drive")).to_contain_text("left ·")
        print(phone.locator(".drive").inner_text())
        desktop.get_by_label("Full route").click()
        drive = phone.get_by_label("Driving view")
        expect(drive).to_have_attribute("aria-pressed", "true")
        # wait_for_function needs eval to poll, which the page's CSP forbids.
        for _ in range(30):
            tilt=phone.evaluate("Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('.ground')).transform).m23 - Math.sin(50*Math.PI/180))")
            if tilt<.001: break
            phone.wait_for_timeout(100)
        assert tilt<.001, tilt
        phone.screenshot(path="dist/mobile.png")
        close = phone.get_by_label("End navigation")
        assert close.evaluate("""button=>{const a=button.getBoundingClientRect(),b=button.querySelector('svg').getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1 && Math.abs(a.y+a.height/2-b.y-b.height/2)<1}""")
        def pinch(event, span):
            points = [dict(x=195+i*span,y=422,id=i+1) for i in [-1,1]] if span else []
            touch.send("Input.dispatchTouchEvent",dict(type=event,touchPoints=points))
        pinch("touchStart",40)
        for span in range(50,121,10):
            pinch("touchMove",span)
        pinch("touchEnd",0)
        expect(drive).to_have_attribute("aria-pressed","false")
        expect(phone.locator(".ground")).to_have_css("transform","none")
        expect(phone.locator(".popup")).to_have_count(0)
        for page in [phone,desktop]:
            if page is phone:
                page.touchscreen.tap(155,350)
                page.touchscreen.tap(155,350)
            else:
                page.mouse.dblclick(155,350)
            page.wait_for_timeout(450)
            expect(page.get_by_text("Set destination")).to_have_count(0)
            page.mouse.click(155,350)
            expect(page.get_by_text("Set destination")).to_be_visible()
            page.get_by_text("Cancel",exact=True).click()
        desktop.get_by_label("End navigation").click()
        # "End navigation" can be undone for a few seconds before it is sent.
        expect(desktop.get_by_role("button", name="Undo")).to_be_visible()
        expect(phone.locator(".drive")).to_contain_text("Choose a destination", timeout=8000)
        for page in [desktop,phone]:
            expect(page.get_by_label("Connection",exact=True)).to_have_count(0)
        launcher=browser.new_page(viewport={"width":456,"height":614})
        launcher.goto(settings)
        launcher.get_by_role("button",name="Settings",exact=True).click()
        launcher.get_by_label("Listen address").fill("0.0.0.0")
        launcher.get_by_role("button",name="Save settings").click()
        expect(launcher.locator("form")).to_have_count(0)
        assert launcher.request.get(control+"api/settings",headers=auth).json()["udp"]["bind"]=="0.0.0.0"
        expect(phone.get_by_text("54",exact=True)).to_be_visible()
        drive.tap()
        expect(drive).to_have_attribute("aria-pressed","true")
        driver.terminate()
        expect(phone.get_by_text("Waiting for telemetry")).to_be_visible(timeout=6000)
        driver=subprocess.Popen(["dist/mock","-target",f"127.0.0.1:{port}"])
        expect(phone.get_by_text("54",exact=True)).to_be_visible()
        expect(phone.get_by_label("Driving view")).to_have_attribute("aria-pressed","true")
        browser.close()
        print("PASS direct LAN access, telemetry, POI, shared route, cancellation, rebind, stale fix")
    finally:
        if driver: driver.terminate()
        server.terminate()
