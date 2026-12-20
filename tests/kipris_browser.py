"""Optional Chromium smoke test. No credentials or external traffic required."""
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(browser, origin):
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(8000)
    calls, errors = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    pdf = b"%PDF-1.4\nfixture\n%%EOF"

    def intercept(route):
        url = route.request.url
        if url.startswith(origin + "/"):
            return route.continue_()
        calls.append(url)
        if url.startswith("https://plus.kipris.or.kr/openapi/rest/IntermediateDocumentOPService/pdfInfoV2?"):
            body = "<response><items>" + "".join(
                f"<pdfInfoV2><applicationNumber>1020240000001</applicationNumber>"
                f"<sendNumber>{i}</sendNumber><filePath>https://plus.kipris.or.kr/{i}?signature=fixture</filePath></pdfInfoV2>"
                for i in (1, 2)
            ) + "</items></response>"
            return route.fulfill(body=body, content_type="application/xml",
                                 headers={"Access-Control-Allow-Origin": "*"})
        if url == "https://plus.kipris.or.kr/2?signature=fixture":
            return route.fulfill(body=pdf, content_type="application/pdf",
                                 headers={"Access-Control-Allow-Origin": "*"})
        route.abort()

    page.route("**/*", intercept)
    page.goto(origin + "/index.html")
    page.click("#designsBtn")
    page.click("[data-recipe=kp_pdf]")
    page.click("#runBtn")
    page.fill("#kpKey", "fixture-key")
    assert page.get_attribute("#kpKey", "type") == "password"
    page.click("#kpReveal")
    assert page.get_attribute("#kpKey", "type") == "text"
    page.check("#kpRemember")
    page.click("#saveSettings")
    page.reload()
    page.click("#runBtn")
    page.fill("#cfg_text", "10-2024-0000001")
    page.click("#continueRun")
    page.get_by_role("button", name="실행 취소", exact=True).click()
    page.wait_for_selector("#runBtn:enabled")
    assert not calls
    page.click("#runBtn")
    page.click("#continueRun")
    modal = page.locator("dialog[open]").last
    modal.locator("select").select_option("op")
    assert modal.locator("input[type=password]").count() == 0
    page.get_by_role("button", name="조회 승인").click()
    page.get_by_role("button", name="선택한 PDF 요청").wait_for()
    modal.locator("select").select_option("1")
    page.get_by_role("button", name="선택한 PDF 요청").click()
    with page.expect_download() as event:
        page.click("#downloadStep")
    assert event.value.path().read_bytes() == pdf
    assert len(calls) == 2 and "accessKey=fixture-key" in calls[0]
    assert page.evaluate("Object.values(localStorage).filter(s=>s.includes('fixture-key')).length") == 1
    page.reload()
    page.click("#menuBtn")
    page.click("#settingsBtn")
    assert page.input_value("#kpKey") == "fixture-key"
    assert not page.input_value("#setting_apiKey")
    page.click("#kpDelete")
    page.click("#saveSettings")
    page.reload()
    state = page.content() + page.evaluate("JSON.stringify(localStorage)")
    assert "fixture-key" not in state and "signature=fixture" not in state
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    os.chdir(Path(__file__).resolve().parents[1])
    with ThreadingHTTPServer(("127.0.0.1", 0), Static) as httpd, sync_playwright() as p:
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            chromium = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            run(chromium, f"http://127.0.0.1:{httpd.server_port}")
            chromium.close()
            print("KIPRIS browser smoke test passed")
        finally:
            httpd.shutdown()
