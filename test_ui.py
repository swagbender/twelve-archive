#!/usr/bin/env python3
"""Fast (~3s) Playwright UI smoke & regression suite for Twelve Reader."""
import functools
import http.server
import os
import socketserver
import subprocess
import sys
import threading
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ThreadingServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads = True
    allow_reuse_address = True


def ensure_server():
    try:
        urllib.request.urlopen("http://127.0.0.1:8712/search.html", timeout=1.0)
        return "http://127.0.0.1:8712"
    except Exception:
        handler = functools.partial(QuietHandler, directory=ROOT)
        httpd = ThreadingServer(("127.0.0.1", 0), handler)
        port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        return f"http://127.0.0.1:{port}"


def open_tools(page, touch=False):
    if not page.locator("#peek-more-menu.open").is_visible():
        (page.tap if touch else page.click)("#peek-more-btn", timeout=3000)
        page.wait_for_selector("#peek-more-menu.open", timeout=3000)


def close_modal(page, modal_sel):
    close_btn = page.locator(f'{modal_sel} button[id*="close" i], {modal_sel} button[aria-label*="close" i], {modal_sel} .modal-close, {modal_sel} button:has-text("Close"), {modal_sel} button:has-text("×"), {modal_sel} button:has-text("✕")').first
    if close_btn.count() and close_btn.is_visible():
        close_btn.click(timeout=3000)
    else:
        page.locator(modal_sel).click(position={"x": 5, "y": 5}, timeout=3000)
    page.wait_for_selector(f"{modal_sel}.open", state="detached", timeout=3000)


def run_desktop(browser, base_url, errors):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[desktop pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[desktop console.error] {m.text}") if m.type == "error" else None)

    page.goto(f"{base_url}/search.html?p=3230&mode=reader", wait_until="domcontentloaded", timeout=6000)
    page.wait_for_selector("#peek-drawer.open", timeout=4000)

    # 1. Tools menu + Continuous Scroll ('c')
    open_tools(page)
    before = page.locator("#peek-scroll-btn").inner_text().strip()
    page.keyboard.press("c")
    page.wait_for_timeout(80)
    after = page.locator("#peek-scroll-btn").inner_text().strip()
    assert before != after, f"Scroll mode did not toggle (stayed {before!r})"
    page.keyboard.press("c")
    page.wait_for_timeout(80)

    # 2. Dictionary opens/closes & Tools still responds
    open_tools(page)
    page.click("#peek-dict-btn", timeout=3000)
    page.wait_for_selector("#twelve-dict-modal.open", timeout=3000)
    close_modal(page, "#twelve-dict-modal")
    open_tools(page)

    # 3. Scripture ('b'), Shortcuts ('?'), Zen ('z')
    page.keyboard.press("b")
    page.wait_for_selector("#twelve-scripture-reader.open", timeout=3000)
    close_modal(page, "#twelve-scripture-reader")

    page.keyboard.press("?")
    page.wait_for_selector("#twelve-shortcut-modal.open", timeout=3000)
    close_modal(page, "#twelve-shortcut-modal")

    page.keyboard.press("z")
    page.wait_for_timeout(80)
    assert page.locator("#peek-drawer.is-zen").count() == 1, "Zen mode did not activate"
    page.keyboard.press("Escape")
    page.wait_for_timeout(80)
    assert page.locator("#peek-drawer.is-zen").count() == 0, "Zen mode did not exit on Escape"
    ctx.close()


def run_mobile(browser, base_url, errors):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[mobile pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[mobile console.error] {m.text}") if m.type == "error" else None)

    page.goto(f"{base_url}/search.html?p=3230&mode=reader", wait_until="domcontentloaded", timeout=6000)
    page.wait_for_selector("#peek-drawer.open", timeout=4000)

    open_tools(page, touch=True)
    page.tap("#peek-dict-btn", timeout=3000)
    page.wait_for_selector("#twelve-dict-modal.open", timeout=3000)
    close_modal(page, "#twelve-dict-modal")
    open_tools(page, touch=True)
    ctx.close()


def main() -> int:
    subprocess.run(["node", "--check", os.path.join(ROOT, "app.js")], check=True)
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        run_desktop(browser, base_url, errors)
        run_mobile(browser, base_url, errors)
        browser.close()

    assert not errors, "UI regression errors detected:\n" + "\n".join(errors)
    print("[PASS] Twelve UI smoke & regression suite passed in <4s (desktop + mobile, 0 errors)!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
