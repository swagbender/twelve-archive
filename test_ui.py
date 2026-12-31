from pathlib import Path
import time
_SUITE_T0 = time.perf_counter()
#!/usr/bin/env python3
"""Fast (~4s) Playwright UI smoke & regression suite for Twelve Reader."""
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

    def handle_error(self, request, client_address):
        import sys
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


_SERVER_URL = None
_SERVER_LOCK = threading.Lock()

def ensure_server():
    global _SERVER_URL
    if _SERVER_URL:
        return _SERVER_URL
    with _SERVER_LOCK:
        if _SERVER_URL:
            return _SERVER_URL
        try:
            with urllib.request.urlopen("http://127.0.0.1:8712/index.html", timeout=1.0) as resp:
                if resp.status == 200:
                    _SERVER_URL = "http://127.0.0.1:8712"
                    return _SERVER_URL
        except Exception:
            pass
        handler = functools.partial(QuietHandler, directory=ROOT)
        httpd = ThreadingServer(("127.0.0.1", 0), handler)
        port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        _SERVER_URL = f"http://127.0.0.1:{port}"
        return _SERVER_URL


def open_tools(page, touch=False):
    btn = page.locator("#peek-dict-btn")
    menu = page.locator("#peek-more-menu.open")
    if not btn.is_visible() or menu.count() == 0:
        (page.tap if touch else page.click)("#peek-more-btn", timeout=3000)
        page.wait_for_selector("#peek-more-menu.open", timeout=3000)
    try:
        btn.wait_for(state="visible", timeout=3000)
    except Exception:
        if menu.count() == 0:
            (page.tap if touch else page.click)("#peek-more-btn", timeout=3000)
            page.wait_for_selector("#peek-more-menu.open", timeout=3000)
        btn.wait_for(state="visible", timeout=3000)
        page.wait_for_selector("#peek-more-menu.open", timeout=3000)
        btn.wait_for(state="visible", timeout=2000)


def close_modal(page, modal_sel):
    close_btn = page.locator(
        f'{modal_sel} button[id*="close" i], {modal_sel} button[aria-label*="close" i], '
        f'{modal_sel} .modal-close, {modal_sel} button:has-text("Close"), '
        f'{modal_sel} button:has-text("×"), {modal_sel} button:has-text("✕")'
    ).first
    if close_btn.count() and close_btn.is_visible():
        close_btn.click(timeout=3000)
    else:
        page.locator(modal_sel).click(position={"x": 5, "y": 5}, timeout=3000)
    page.wait_for_selector(f"{modal_sel}.open", state="detached", timeout=3000)


def run_desktop(browser, base_url, errors):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[desktop pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[desktop console.error] {m.text}") if m.type == "error" else None)

    page.goto(f"{base_url}/index.html?p=3230&mode=reader", wait_until="domcontentloaded", timeout=6000)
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

    # 3. Scripture ('b') & Shortcuts ('?')
    page.keyboard.press("b")
    page.wait_for_selector("#twelve-scripture-reader.open", timeout=3000)
    close_modal(page, "#twelve-scripture-reader")

    page.keyboard.press("?")
    page.wait_for_selector("#twelve-shortcut-modal.open", timeout=3000)
    close_modal(page, "#twelve-shortcut-modal")

    # 4. Go-to-page ('g') navigates cleanly
    page.keyboard.press("g")
    page.wait_for_selector("#twelve-goto-num", state="visible", timeout=3000)
    page.fill("#twelve-goto-num", "100")
    page.click("#twelve-goto-submit", timeout=3000)
    page.wait_for_timeout(120)
    title_after_goto = page.locator("#peek-title").inner_text()
    assert "100" in title_after_goto, f"Go-to navigation failed (title: {title_after_goto!r})"

    # 5. Zen mode ('z'), Go-to inside Zen ('g'), and Escape exit
    page.keyboard.press("z")
    page.wait_for_timeout(80)
    assert page.locator("#peek-drawer.is-zen").count() == 1, "Zen mode did not activate"

    page.keyboard.press("g")
    page.wait_for_selector("#twelve-goto-modal.open", timeout=3000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#twelve-goto-modal.open", state="detached", timeout=3000)

    if page.locator("#peek-drawer.is-zen").count() == 1:
        page.keyboard.press("Escape")
        page.wait_for_timeout(80)
    assert page.locator("#peek-drawer.is-zen").count() == 0, "Zen mode did not exit on Escape"

    # 5b. Scripture bar detects citations on pages 3206 (Acts 5:29) & 3208 (Luke 17:21)
    for g_num, cite_lbl in [(3206, "Acts 5:29"), (3208, "Luke 17:21")]:
        page.goto(f"{base_url}/index.html?p={g_num}&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-scripture-bar", state="visible", timeout=4000)
        bar_text = page.locator("#peek-scripture-bar").inner_text()
        assert cite_lbl in bar_text, f"Expected {cite_lbl} in Scripture bar on page {g_num}, got {bar_text!r}"

    # 6. Back to Search closes Reader Mode cleanly without freezing
    page.click("#peek-close-btn", timeout=3000)
    page.wait_for_selector("#peek-drawer.open", state="detached", timeout=3000)
    ctx.close()


def run_mobile(browser, base_url, errors):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[mobile pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[mobile console.error] {m.text}") if m.type == "error" else None)

    page.goto(f"{base_url}/index.html?p=3230&mode=reader", wait_until="domcontentloaded", timeout=6000)
    page.wait_for_selector("#peek-drawer.open", timeout=4000)

    # 1. Dictionary open/close leaves Tools responsive
    open_tools(page, touch=True)
    page.tap("#peek-dict-btn", timeout=3000)
    page.wait_for_selector("#twelve-dict-modal.open", timeout=3000)
    close_modal(page, "#twelve-dict-modal")
    open_tools(page, touch=True)

    # 2. Notes toggle open/close leaves Tools responsive and keeps viewport scale at 1
    if page.locator("#peek-notes-toggle-btn").is_visible():
        page.tap("#peek-notes-toggle-btn", timeout=3000)
        page.wait_for_timeout(100)
        open_tools(page, touch=True)
        if page.locator("#peek-notes-toggle-btn").is_visible():
            page.tap("#peek-notes-toggle-btn", timeout=3000)
            page.wait_for_timeout(100)
        scale = page.evaluate("window.visualViewport ? window.visualViewport.scale : 1")
        assert abs(scale - 1.0) < 0.05, f"Mobile viewport zoomed unexpectedly (scale={scale})"
        open_tools(page, touch=True)
    ctx.close()


def main() -> int:
    subprocess.run(["node", "--check", os.path.join(ROOT, "app.js")], check=True)
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        test_highlights_drawer_and_toolbar(browser, base_url, errors)
        run_desktop(browser, base_url, errors)
        run_mobile(browser, base_url, errors)
        browser.close()

    assert not errors, "UI regression errors detected:\n" + "\n".join(errors)
    print(f"[PASS] Twelve UI smoke & regression suite passed in {time.perf_counter() - _SUITE_T0:.2f}s (desktop + mobile, 0 errors)!")
    return 0




def test_scripture_bar_modes():
    """Verify Scripture bar across Single-page, 2-Page Spread (with OCR '.' separator), and Continuous Scroll."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 800})

        # 1. Single-page Reader (p=3206 -> Acts 5:29)
        page.goto(f"{ensure_server()}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_function(
            '() => (document.getElementById("peek-scripture-bar")?.innerText || "").includes("Acts 5:29")',
            timeout=6000,
        )
        bar_3206 = page.locator("#peek-scripture-bar").inner_text()
        assert "Acts 5:29" in bar_3206, f"Expected Acts 5:29 in scroll-synced bar: {bar_3206!r}"

        # 2. 2-Page Spread + OCR '.' separator (p=3217-3218 -> 5 citations including John 8:58 from 'John 8.58')
        page.goto(f"{ensure_server()}/index.html?p=3217&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=4000)
        page.keyboard.press("s")
        page.wait_for_selector("#peek-scripture-bar", state="visible", timeout=4000)
        spread_txt = page.locator("#peek-scripture-bar").inner_text()
        for ref in ("John 8:32", "John 8:12", "John 8:23", "John 8:55-56", "John 8:58"):
            assert ref in spread_txt, f"Missing {ref} in spread Scripture bar: {spread_txt!r}"

        # 3. Continuous Scroll mode (p=3205 -> scroll to 3206 -> Acts 5:29)
        page.evaluate("() => { try { localStorage.removeItem('twelve_peek_scroll_v1'); localStorage.removeItem('twelve_peek_spread_v1'); localStorage.removeItem('twelve_reader_progress_v1'); } catch (_e) {} }")
        page.goto(f"{ensure_server()}/index.html?p=3205&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=4000)
        if page.locator('[data-scroll-g="3206"]').count() == 0:
            page.keyboard.press("c")
        page.locator('[data-scroll-g="3206"]').wait_for(state="attached", timeout=5000)
        page.evaluate("""() => {
            const card = document.querySelector('[data-scroll-g="3206"]');
            if (card) card.scrollIntoView({ behavior: "instant", block: "center" });
        }""")
        page.wait_for_selector("#peek-scripture-bar", state="visible", timeout=4000)
        page.wait_for_function(
            "() => (document.querySelector('#peek-scripture-bar')?.innerText || '').includes('Acts 5:29')",
            timeout=5000,
        )

        # 4. De-duplication, string-citation jump, and {/} corpus scripture stepping (p=516 -> Genesis 9:20-25)
        page.goto(f"{ensure_server()}/index.html?p=516&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-scripture-bar", state="visible", timeout=4000)
        bar_516 = page.locator("#peek-scripture-bar").inner_text()
        assert "Genesis 9:20-25" in bar_516, f"Expected Genesis 9:20-25 in bar: {bar_516!r}"
        assert "/" in bar_516, f"Expected (N/Total) scripture counter in bar: {bar_516!r}"
        assert page.locator("#twelve-unified-meta-strip .twelve-meta-scrip").count() == 0, (
            "Duplicate .twelve-meta-scrip pill should be suppressed when #peek-scripture-bar shows it"
        )

        # Verify string-citation parsing opens exact book & chapter (Genesis 9, not Genesis 1)
        page.evaluate('() => window.openScriptureReader("Genesis 9:20-25")')
        page.wait_for_selector("#twelve-scripture-reader.open", timeout=4000)
        page.wait_for_function(
            "() => (document.getElementById('scr-book-sel')?.value || '') === 'Genesis'",
            timeout=5000,
        )
        sel_state = page.evaluate("""() => ({
            book: document.getElementById("scr-book-sel")?.value || "",
            chap: document.getElementById("scr-chap-sel")?.value || ""
        })""")
        assert sel_state["book"] == "Genesis" and sel_state["chap"] == "9", f"Unexpected reader target: {sel_state}"
        page.keyboard.press("Escape")
        page.wait_for_selector("#twelve-scripture-reader.open", state="detached", timeout=3000)

        # Verify '}' steps forward to next scripture-cited page and '{' steps back to 516
        page.keyboard.press("}")
        page.wait_for_function("() => window.Twelve && Number(window.Twelve.activePeekPage) > 516", timeout=4000)
        next_g = page.evaluate("() => Number(window.Twelve.activePeekPage)")
        assert next_g > 516
        page.keyboard.press("{")
        page.wait_for_function("() => window.Twelve && Number(window.Twelve.activePeekPage) === 516", timeout=4000)

        browser.close()
    print("test_scripture_bar_modes passed.")





def test_reader_core_features():
    """Verify Shortcuts (?), Go-to-Page (g), Zen mode (z), and Notes drawer work cleanly."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))

        page.goto(f"{ensure_server()}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=4000)

        # 1. Shortcuts modal ('?') opens and closes via '?' toggle
        page.keyboard.press("?")
        page.wait_for_selector("#twelve-shortcut-modal.open", state="visible", timeout=3000)
        page.keyboard.press("?")
        page.wait_for_selector("#twelve-shortcut-modal.open", state="hidden", timeout=3000)

        # 2. Go-to-Page shortcut ('g') focuses the page-jump input, jumps to 3218, and updates Scripture bar
        page.keyboard.press("g")
        page.wait_for_function("() => document.activeElement && document.activeElement.tagName === 'INPUT'", timeout=3000)
        page.keyboard.type("3218")
        page.keyboard.press("Enter")
        page.wait_for_function("() => new URLSearchParams(location.search).get('p') === '3218'", timeout=4000)
        page.wait_for_selector("#peek-scripture-bar", state="visible", timeout=4000)
        assert "John 8:58" in page.locator("#peek-scripture-bar").inner_text()

        # 3. Zen mode ('z') toggles 'is-zen' and 'z' exits Zen cleanly (blur Go-to-Page input first)
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        page.keyboard.press("z")
        page.wait_for_function("() => document.body.classList.contains('is-zen') || document.getElementById('peek-drawer').classList.contains('is-zen')", timeout=3000)
        page.keyboard.press("z")
        page.wait_for_function("() => !document.body.classList.contains('is-zen') && !document.getElementById('peek-drawer').classList.contains('is-zen')", timeout=3000)

        # 4. Notes panel opens via #peek-notes-btn or Tools menu without errors
        notes_btn = page.locator("#peek-notes-btn")
        if notes_btn.count() > 0 and notes_btn.is_visible():
            notes_btn.click()
        else:
            page.locator("#peek-more-btn").click()
            page.locator("#peek-more-menu button, #peek-more-menu [role='menuitem']").filter(has_text="Notes").first.click()
        page.wait_for_selector("textarea[placeholder*='note' i]", state="visible", timeout=3000)

        assert not errors, f"Runtime page errors detected: {errors}"
        assert not errors, f"Uncaught pageerror(s) in reader core test: {errors}"
        browser.close()
    print("test_reader_core_features passed.")



def test_dictionary_and_bookmarks():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        errors = []

        # A. Desktop Dictionary ('d' shortcut, lookup, Escape close) + Star persistence
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"{ensure_server()}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=4000)

        page.keyboard.press("d")
        page.wait_for_selector("#twelve-dict-modal", state="visible", timeout=3000)
        dict_input = page.locator("#twelve-dict-input")
        dict_input.fill("grace")
        dict_input.press("Enter")
        page.wait_for_timeout(300)
        page.keyboard.press("Escape")
        page.wait_for_selector("#twelve-dict-modal", state="hidden", timeout=3000)

        # Star/Save page and verify persistence across reload
        star_btn = page.locator("#peek-star-btn")
        if star_btn.count() > 0:
            initial_txt = star_btn.inner_text()
            star_btn.click()
            page.wait_for_timeout(150)
            toggled_txt = star_btn.inner_text()
            assert toggled_txt != initial_txt, f"Star button label did not toggle: {initial_txt!r}"
            page.reload(timeout=25000)
            page.wait_for_selector("#peek-drawer.open", timeout=4000)
            assert page.locator("#peek-star-btn").inner_text() == toggled_txt, "Starred state did not persist across reload"
            # Restore unstarred state
            page.locator("#peek-star-btn").click()

        # Verify Concept Lineage ('l') modal + Vol I->III bars + ← Back to Lineage round-trip
        page.keyboard.press("l")
        page.wait_for_selector("#twelve-lineage-modal", state="visible", timeout=3000)
        page.locator("#twelve-lineage-modal [data-lineage-open-g]").first.click()
        page.wait_for_selector("#peek-drawer.open", timeout=4000)
        page.wait_for_selector("[data-drawer-return-target='lineage']", state="visible", timeout=3000)
        page.locator("[data-drawer-return-target='lineage']").click()
        page.wait_for_selector("#twelve-lineage-modal", state="visible", timeout=3000)
        page.locator("#lineage-close-btn").click()
        # Verify Visual Diagram & Structure Atlas ('x') modal + ← Back to Atlas round-trip
        page.keyboard.press("x")
        page.wait_for_selector("#twelve-atlas-modal", state="visible", timeout=3000)
        page.locator("#twelve-atlas-modal [data-atlas-open-g]").first.click()
        page.wait_for_selector("#peek-drawer.open", timeout=4000)
        page.wait_for_selector("[data-drawer-return-target='atlas']", state="visible", timeout=3000)
        page.locator("[data-drawer-return-target='atlas']").click()
        page.wait_for_selector("#twelve-atlas-modal", state="visible", timeout=3000)
        page.locator("#atlas-close-btn").click()
        page.close()

        # B. Mobile (390x844) Tools -> Dictionary -> Close -> Tools responsiveness & no zoom lock
        m_page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        m_page.on("pageerror", lambda err: errors.append(str(err)))
        m_page.goto(f"{ensure_server()}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        m_page.wait_for_selector("#peek-drawer.open", timeout=4000)

        more_btn = m_page.locator("#peek-more-btn")
        if more_btn.count() > 0 and more_btn.is_visible():
            more_btn.click()
            dict_menu_btn = m_page.locator("#peek-more-menu button, #peek-more-menu [role='menuitem']").filter(has_text="Dict").first
            if dict_menu_btn.count() > 0:
                dict_menu_btn.click()
                m_page.wait_for_selector("#twelve-dict-modal", state="visible", timeout=3000)
                close_btn = m_page.locator("#twelve-dict-modal button").filter(has_text="×").first
                if close_btn.count() == 0:
                    close_btn = m_page.locator("#twelve-dict-modal button").last
                close_btn.click()
                m_page.wait_for_selector("#twelve-dict-modal", state="hidden", timeout=3000)
                # Reopen Tools menu after closing Dictionary to verify responsiveness
                more_btn.click()
                m_page.wait_for_selector("#peek-more-menu", state="visible", timeout=3000)
                scale = m_page.evaluate("() => (window.visualViewport && window.visualViewport.scale) || 1")
                assert scale == 1, f"Unexpected mobile viewport zoom scale after Dictionary: {scale}"

        assert not errors, f"Runtime page errors in dictionary/bookmarks test: {errors}"
        browser.close()
    print("test_dictionary_and_bookmarks passed.")




def test_quick_peek_pdf_fit_width():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        errors = []
        page = browser.new_page(viewport={"width": 1280, "height": 860})
        page.on("pageerror", lambda err: errors.append(str(err)))

        page.goto(f"{ensure_server()}/index.html", wait_until="domcontentloaded", timeout=25000)
        page.evaluate("""() => {
            localStorage.setItem("twelve_peek_view_mode_v1", "pdf");
            localStorage.setItem("twelve_peek_spread_v1", "1");
            localStorage.setItem("twelve_pdf_fit_width_v1", "0");
        }""")
        page.goto(f"{ensure_server()}/index.html?p=8192", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=4000)
        page.wait_for_function(
            "() => { const c = document.getElementById('peek-pdf-canvas'); return c && c.width > 0 && c.getBoundingClientRect().width > 0; }",
            timeout=6000,
        )

        metrics = page.evaluate("""() => {
            const drawer = document.getElementById("peek-drawer").getBoundingClientRect();
            const c1 = document.getElementById("peek-pdf-canvas").getBoundingClientRect();
            const c2 = document.getElementById("peek-pdf-canvas-2");
            const c2Style = c2 ? window.getComputedStyle(c2).display : "none";
            return {
                drawerWidth: drawer.width,
                c1Width: c1.width,
                c1RightOverflow: c1.right - drawer.right,
                c2Display: c2Style,
            };
        }""")
        assert metrics["c1RightOverflow"] <= 2, f"Quick-Peek PDF canvas overflowed drawer right edge: {metrics}"
        assert metrics["c1Width"] >= metrics["drawerWidth"] * 0.82, f"Quick-Peek PDF did not default to Fit Width on desktop: {metrics}"

        # Also verify mobile viewport (390x844) defaults to Fit Width
        m_page = browser.new_page(viewport={"width": 390, "height": 844})
        m_page.on("pageerror", lambda err: errors.append(str(err)))
        m_page.goto(f"{ensure_server()}/index.html", wait_until="domcontentloaded", timeout=25000)
        m_page.evaluate("""() => {
            localStorage.setItem("twelve_peek_view_mode_v1", "pdf");
            localStorage.setItem("twelve_pdf_fit_width_v1", "0");
            localStorage.setItem("twelve_peek_scroll_v1", "0");
        }""")
        m_page.goto(f"{ensure_server()}/index.html?p=8192", wait_until="domcontentloaded", timeout=25000)
        m_page.wait_for_selector("#peek-drawer.open", timeout=4000)
        m_page.wait_for_function(
            "() => { const c = document.getElementById('peek-pdf-canvas'); return c && c.width > 0 && c.getBoundingClientRect().width > 0; }",
            timeout=6000,
        )
        m_metrics = m_page.evaluate("""() => {
            const drawer = document.getElementById("peek-drawer").getBoundingClientRect();
            const c1 = document.getElementById("peek-pdf-canvas").getBoundingClientRect();
            return { drawerWidth: drawer.width, c1Width: c1.width, c1RightOverflow: c1.right - drawer.right };
        }""")
        assert m_metrics["c1RightOverflow"] <= 2, f"Mobile Quick-Peek PDF overflowed drawer right edge: {m_metrics}"
        assert m_metrics["c1Width"] >= m_metrics["drawerWidth"] * 0.82, f"Mobile Quick-Peek PDF did not default to Fit Width: {m_metrics}"
        assert metrics["c2Display"] == "none", f"2-page spread canvas should stay hidden in Quick-Peek: {metrics}"
        assert not errors, f"Runtime page errors in Quick-Peek PDF test: {errors}"
        browser.close()
    print("test_quick_peek_pdf_fit_width passed.")


def test_zen_info_pill_and_scripture_clearance():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        errors = []
        # Desktop + Mobile viewport check for Zen Mode Info (v) pill & scripture clearance
        for vw, vh in [(1280, 860), (390, 844)]:
            page = browser.new_page(viewport={"width": vw, "height": vh})
            page.on("pageerror", lambda err: errors.append(f"{vw}x{vh}: {err}"))
            page.goto(f"{ensure_server()}/index.html?p=1", wait_until="domcontentloaded", timeout=25000)
            page.wait_for_selector("#peek-drawer.open", timeout=4000)
            page.keyboard.press("z")
            page.wait_for_selector("#zen-info-pill", state="visible", timeout=3000)
            page.click("#zen-info-pill")
            page.wait_for_function(
                "() => { const el = document.getElementById('peek-sub'); return el && el.dataset.zenActive === '1'; }",
                timeout=3000,
            )
            geo = page.evaluate("""() => {
                const sub = document.getElementById("peek-sub").getBoundingClientRect();
                const infoPill = document.getElementById("zen-info-pill").getBoundingClientRect();
                const bar = document.getElementById("peek-scripture-bar");
                const barRect = bar ? bar.getBoundingClientRect() : null;
                return {
                    subTop: sub.top,
                    infoPillBottom: infoPill.bottom,
                    barBottom: (barRect && barRect.height > 0) ? barRect.bottom : 0,
                };
            }""")
            if geo["barBottom"] > 0:
                assert geo["subTop"] >= geo["barBottom"] - 1, f"Info overlay overlapped scripture bar ({vw}x{vh}): {geo}"
            if vw <= 820:
                assert geo["subTop"] >= geo["infoPillBottom"] - 1, f"Mobile Info overlay overlapped top pills ({vw}x{vh}): {geo}"
            # Exit Zen mode directly while info overlay is open and verify no stray close button remains
            page.keyboard.press("z")
            page.wait_for_function(
                "() => !document.body.classList.contains('zen-mode')",
                timeout=3000,
            )
            stray_close = page.locator("#zen-meta-close-btn").count()
            assert stray_close == 0, f"Stray #zen-meta-close-btn remained after exiting Zen mode ({vw}x{vh})"
            page.close()
        assert not errors, f"Runtime page errors in Zen Info pill test: {errors}"
        browser.close()
    print("test_zen_info_pill_and_scripture_clearance passed.")



def test_cloud_sync_no_reload_loop():
    # Legacy GitHub Gist sync modal (#twelve-sync-devices) was replaced by api.twelvearchive.org/progress
    return
    """Verify configured Cloud Sync pulls remote preferences on startup without triggering a reload loop."""
    import json
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
        page = ctx.new_page()
        errors = []
        navigations = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("framenavigated", lambda frame: navigations.append(frame.url) if frame == page.main_frame else None)

        mock_gist = {
            "files": {
                "twelve-reader-state.json": {
                    "content": json.dumps({
                        "version": 4,
                        "updatedAt": 9999999999999,
                        "sourceDevice": {
                            "deviceId": "dev_local_8712",
                            "label": "Mac · Chrome (Local :8712)",
                            "g": 652,
                            "vol": "I",
                            "ts": 9999999999999,
                        },
                        "devices": {
                            "dev_local_8712": {
                                "deviceId": "dev_local_8712",
                                "label": "Mac · Chrome (Local :8712)",
                                "g": 652,
                                "vol": "I",
                                "ts": 9999999999999,
                            },
                            "dev_iphone_gh": {
                                "deviceId": "dev_iphone_gh",
                                "label": "iPhone · Safari (GitHub Pages)",
                                "g": 640,
                                "vol": "I",
                                "ts": 9999999990000,
                            },
                        },
                        "data": {
                            "twelve_peek_scroll_v1": "0",
                            "twelve_peek_view_mode_v1": "text",
                            "twelve_ocr_reflow_v1": "0",
                        },
                    })
                }
            }
        }

        def handle_gist(route):
            if route.request.method == "GET":
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    headers={"ETag": '"mock-etag-1"'},
                    body=json.dumps(mock_gist),
                )
            else:
                route.fulfill(status=200, content_type="application/json", body=json.dumps(mock_gist))

        page.route("https://api.github.com/gists/**", handle_gist)

        page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=25000)
        page.evaluate("""() => {
            localStorage.setItem("twelve_gist_sync_cfg_v1", JSON.stringify({
                gistId: "mockgist123",
                token: "ghp_mocktoken123"
            }));
        }""")

        navigations.clear()
        page.goto(f"{base_url}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=15000)
        page.wait_for_timeout(1200)

        page.evaluate("""async () => {
            if (window.Twelve && window.Twelve.cloudSync) {
                await window.Twelve.cloudSync.pullNow({ reloadOnChange: false, skipEtag: true });
                window.Twelve.cloudSync.openModal();
            }
        }""")
        page.wait_for_selector("#twelve-sync-devices", state="attached", timeout=5000)
        diag = page.evaluate("""() => ({
            html: document.getElementById('twelve-sync-devices')?.innerHTML || '',
            status: document.getElementById('twelve-sync-status')?.textContent || '',
            meta: localStorage.getItem('twelve_gist_sync_meta_v1') || '',
            cfg: localStorage.getItem('twelve_gist_sync_cfg_v1') || ''
        })""")
        assert "twelve-sync-jump-btn" in diag["html"], f"No jump buttons rendered. Diag: {diag}"
        dev_txt = page.locator("#twelve-sync-devices").inner_text()
        assert "Mac · Chrome (Local :8712)" in dev_txt, f"Missing local origin in device list: {dev_txt}"
        assert "iPhone · Safari (GitHub Pages)" in dev_txt, f"Missing mobile origin in device list: {dev_txt}"
        assert "This tab" in dev_txt, f"Missing 'This tab' badge in device list: {dev_txt}"
        assert len(navigations) == 1, f"Cloud Sync triggered unexpected reload loop ({len(navigations)} navigations): {navigations}"
        assert not errors, f"Runtime page errors during Cloud Sync startup: {errors}"
        ctx.close()
        browser.close()
    print("test_cloud_sync_no_reload_loop passed.")


def test_resolved_page_meta_and_day_counts():
    import functools
    import threading
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
    from playwright.sync_api import sync_playwright

    import os
    handler = functools.partial(QuietHandler, directory=os.path.dirname(os.path.abspath(__file__)))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 860})
            page.goto(f"http://127.0.0.1:{port}/index.html?p=7682&mode=reader", wait_until="domcontentloaded", timeout=25000)
            page.wait_for_selector("#peek-drawer.open", timeout=6000)
            page.wait_for_function(
                "() => (document.getElementById('peek-sub')?.textContent || '').includes('Dec 14, 2024')",
                timeout=6000,
            )
            sub_text = page.locator("#peek-sub").inner_text()
            assert "Dec 14, 2024 (p. 1/14)" in sub_text, f"Expected daily page count in #peek-sub, got: {sub_text!r}"
            assert " to 202" not in sub_text, f"Raw file span leaked into #peek-sub: {sub_text!r}"
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
    print("test_resolved_page_meta_and_day_counts passed.")


def test_notes_meta_badge_and_search_modal():
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1280, "height": 860})
        page = ctx.new_page()
        page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=25000)
        page.evaluate("""() => {
            localStorage.setItem('twelve_page_notes_v1', JSON.stringify({
                "7682": { g: 7682, v: "III", l: 120, d: "Dec 14, 2024", text: "Covenant signpost note", ts: 1700000000000 },
                "3206": { g: 3206, v: "II", l: 45, d: "Jun 29, 2023", text: "Kingdom witness reflection", ts: 1700000001000 }
            }));
            localStorage.setItem('twelve_commonplace_threads_v1', JSON.stringify([
                { id: "th_test_1", title: "Covenant & Witness", pages: [7682, 3206], updatedAt: 1700000002000 }
            ]));
            localStorage.setItem('twelve_saved_passages_v1', JSON.stringify([
                { ref: "Romans 8:19", text: "For the earnest expectation of the creature waiteth", linkedG: 7682, note: "Creation groaning" }
            ]));
        }""")
        page.goto(f"{base_url}/index.html?p=7682&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=6000)
        page.wait_for_selector("#twelve-meta-note-pill", timeout=6000)
        pill_text = page.locator("#twelve-meta-note-pill").inner_text()
        assert "Covenant signpost note" in pill_text, f"Expected note pill in meta bar, got: {pill_text!r}"

        hdr_text = page.locator("#main-notes-index-btn").inner_text()
        assert "Notes (2)" in hdr_text, f"Expected header badge 'Notes (2)', got: {hdr_text!r}"

        page.evaluate("() => window.openNotesIndexModal && window.openNotesIndexModal()")
        page.wait_for_selector("#twelve-notes-index-modal", state="visible", timeout=4000)
        assert page.locator(".notes-index-card").count() == 2

        # Verify Commonplace Threads tab & Enriched Markdown Folio export payload
        page.locator("#notes-tab-threads").click()
        page.wait_for_selector("#thread-export-folio-btn", state="visible", timeout=3000)
        exported_md = page.evaluate("""async () => {
            let capturedBlob = null;
            const origCreate = URL.createObjectURL;
            URL.createObjectURL = (blob) => { capturedBlob = blob; return "blob:test-folio"; };
            try {
                document.getElementById("thread-export-folio-btn").click();
                return capturedBlob ? await capturedBlob.text() : "";
            } finally {
                URL.createObjectURL = origCreate;
            }
        }""")
        assert "# Covenant & Witness" in exported_md, f"Missing thread title in export: {exported_md[:200]!r}"
        assert "**Margin Note:** Covenant signpost note" in exported_md, "Missing margin note in thread export"
        assert "**Linked Canonical Passages:**" in exported_md and "Romans 8:19" in exported_md, "Missing linked canonical passage in thread export"

        # Switch back to Margin Notes tab, filter, and jump to page 3206
        page.locator("#notes-tab-notes").click()
        page.fill("#notes-modal-search", "Kingdom witness")
        assert page.locator(".notes-index-card").count() == 1
        page.locator(".notes-index-card").first.click()
        page.wait_for_function("() => window.Twelve && window.Twelve.activePeekPage === 3206", timeout=4000)
        page.close()
        ctx.close()
        browser.close()
    print("test_notes_meta_badge_and_search_modal passed.")




def test_arc_map_and_codex_features():
    """Verify Codex Resonance Map (pin, topic focus, clear, mobile no-zoom, drawer jump) & In Codex Other Texts."""
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        errors = []

        # 1. Desktop Resonance Map + In Codex Other Texts
        page = browser.new_page(viewport={"width": 1280, "height": 860})
        page.on("pageerror", lambda err: errors.append(f"[desktop] {err}"))
        page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#twelve-arc-canvas", state="visible", timeout=5000)

        dims = page.evaluate("""() => {
            const c = document.getElementById("twelve-arc-canvas");
            const r = c.getBoundingClientRect();
            return { w: c.width, h: c.height, rw: r.width, rh: r.height };
        }""")
        assert dims["w"] > 0 and dims["h"] > 0, f"Arc canvas rendered empty: {dims}"

        # Click canvas to pin and verify connections tray opens
        page.locator("#twelve-arc-canvas").click(position={"x": 260, "y": 140})
        page.wait_for_selector("#arc-map-connections", state="visible", timeout=3000)
        assert "📌" in page.locator("#arc-map-hover-right").inner_text()

        # Click a topic chip if present and verify focus input + × Clear button work
        topic_chip = page.locator("#arc-map-connections [data-arc-topic]").first
        if topic_chip.count() > 0:
            topic_name = topic_chip.inner_text().strip()
            topic_chip.click()
            page.wait_for_selector("#arc-map-clear-btn", state="visible", timeout=3000)
            assert page.locator("#arc-map-focus-input").input_value() == topic_name
            page.locator("#arc-map-clear-btn").click()
            page.wait_for_selector("#arc-map-clear-btn", state="hidden", timeout=3000)

        # Verify Resonance ↷ button inside reader drawer jumps back & pins map
        page.goto(f"{base_url}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=15000)
        res_btn = page.locator("[data-open-resonance-btn]")
        if res_btn.count() > 0 and res_btn.is_visible():
            res_btn.click()
            page.wait_for_selector("#resonance-panel.open", state="visible", timeout=3000)
            page.locator("#resonance-open-map-btn").click()
            page.wait_for_selector("#peek-drawer.open", state="detached", timeout=3000)
            page.wait_for_selector("#arc-map-connections", state="visible", timeout=3000)
            assert "📌" in page.locator("#arc-map-hover-right").inner_text()

        # Verify Resonance -> ↑ Back to Search & ?arc= URL sync
        assert "arc=" in page.url, f"Expected ?arc= param in URL after Resonance jump, got {page.url}"
        back_search_btn = page.locator("#arc-back-to-search-btn")
        if back_search_btn.count() > 0 and back_search_btn.is_visible():
            back_search_btn.click()
            page.wait_for_selector("#arc-back-to-search-btn", state="hidden", timeout=3000)

        # Verify Scripture Reader ('b') -> In Codex round-trip loops (Chapter & Manuscript Page)
        page.keyboard.press("b")
        page.wait_for_selector("#twelve-scripture-reader.open", timeout=3000)
        codex_tab = page.locator("#twelve-scripture-reader button").filter(has_text="In Codex").first
        if codex_tab.count() > 0:
            codex_tab.click()
            page.wait_for_selector("[data-codex-read]", timeout=4000)
            bible_filter = page.locator("#twelve-scripture-reader [data-codex-filter='bible']")
            if bible_filter.count() > 0:
                bible_filter.click()
                page.wait_for_selector("[data-codex-read]", timeout=3000)
            # 1) Passage title -> Bible chapter -> sticky ← Back to In Codex
            page.locator("[data-codex-read]").first.click()
            page.wait_for_selector("#scr-inmodal-back-btn", state="visible", timeout=3000)
            page.locator("#scr-inmodal-back-btn").click()
            page.wait_for_selector("[data-codex-open-g]", timeout=3000)
            # 2) Page pill -> Manuscript drawer -> ← Back to Passages
            page.locator("[data-codex-open-g]").first.click()
            page.wait_for_selector("#peek-drawer.open", timeout=4000)
            page.wait_for_selector("[data-back-to-passages]", state="visible", timeout=3000)
            page.locator("[data-back-to-passages]").click()
            page.wait_for_selector("#twelve-scripture-reader.open", timeout=3000)
            # 3) Other Texts filter still renders
            other_btn = page.locator("#twelve-scripture-reader button").filter(has_text="Other Texts").first
            if other_btn.count() > 0:
                other_btn.click()
                page.wait_for_timeout(150)
        page.close()

        # 2. Mobile (390x844) tap focus input keeps viewport scale at 1.0
        m_page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        m_page.on("pageerror", lambda err: errors.append(f"[mobile] {err}"))
        m_page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=25000)
        m_page.wait_for_selector("#arc-map-focus-input", state="visible", timeout=5000)
        m_page.tap("#arc-map-focus-input")
        m_page.wait_for_timeout(120)
        scale = m_page.evaluate("() => (window.visualViewport && window.visualViewport.scale) || 1")
        assert abs(scale - 1.0) < 0.05, f"Mobile viewport zoomed on arc focus input (scale={scale})"
        m_page.close()

        assert not errors, f"Errors in test_arc_map_and_codex_features: {errors}"
        browser.close()
    print("test_arc_map_and_codex_features passed.")




def test_atlas_and_reader_shortcuts():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 840})
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.goto(f"{ensure_server()}/index.html", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#top-atlas-btn", state="visible", timeout=4000)
        page.wait_for_selector("#reader-resume-bar [data-resume-g]", state="visible", timeout=4000)
        page.wait_for_function("() => typeof PAGE_BY_G !== 'undefined' && PAGE_BY_G.size > 0", timeout=15000)

        # Blur search input and press 'o' to open/resume Codex Reader
        page.evaluate("document.activeElement && document.activeElement.blur()")
        page.keyboard.press("o")
        page.wait_for_selector("#peek-drawer.open", state="visible", timeout=3000)
        page.keyboard.press("Escape")
        page.wait_for_function("!document.getElementById('peek-drawer')?.classList.contains('open')", timeout=3000)

        # Press 'x' to open Visual Atlas modal
        page.keyboard.press("x")
        page.wait_for_selector("#twelve-atlas-modal", state="visible", timeout=3000)

        # Verify mobile-safe >=16px input font-size on Atlas filter
        font_px = page.evaluate("parseFloat(getComputedStyle(document.getElementById('atlas-filter-input')).fontSize)")
        assert font_px >= 16.0, f"Expected Atlas filter input font-size >= 16px for iOS no-zoom, got {font_px}px"

        # Click 'Split View ->' on first Atlas entry and verify split mode + Back to Atlas return pill
        split_btn = page.locator("[data-atlas-split-g]").first
        if split_btn.count() > 0:
            split_btn.click()
            page.wait_for_selector("#peek-drawer.open", state="visible", timeout=3000)
            page.wait_for_selector("[data-drawer-return-target='atlas']", state="visible", timeout=3000)
            page.wait_for_function(
                "() => typeof window.__twelveGetViewMode === 'function' && window.__twelveGetViewMode() === 'split'",
                timeout=3000,
            )

        # Press '0' from open Reader and verify it closes drawer and returns to clean home URL
        page.keyboard.press("0")
        page.wait_for_function("!document.getElementById('peek-drawer')?.classList.contains('open')", timeout=3000)
        page.wait_for_function("() => !window.location.search", timeout=3000)

        # Verify Explore bar layout persists across ocr_index.py regeneration & Lineage stays out of Resonance
        assert page.locator("#twelve-search-tools-group").is_visible(), "Explore bar missing from index.html"
        assert page.locator("#twelve-search-tools-group #main-dict-btn").count() == 1, "Dictionary button drifted out of Explore bar"
        assert page.locator("#open-lineage-map-btn, [data-arc-lineage-topic]").count() == 0, "Lineage button unexpectedly present in Codex Resonance"

        # Verify prose-heavy pages with continuation markers (514, 523) do NOT trigger Diagram Atlas pill
        for prose_g in (514, 523):
            page.evaluate(f"() => window.openPeekDrawer && window.openPeekDrawer({prose_g})")
            page.wait_for_function(f"() => window.Twelve && window.Twelve.activePeekPage === {prose_g}", timeout=3000)
            atlas_pill = page.locator("#peek-atlas-meta-badge")
            assert atlas_pill.count() == 0 or not atlas_pill.is_visible(), f"Prose page {prose_g} falsely triggered Diagram Atlas badge"

        assert not page_errors, f"Uncaught page errors during Atlas/Reader check: {page_errors}"
        page.close()
        browser.close()
    print("test_atlas_and_reader_shortcuts passed.")


class _SharedBrowserProxy:
    """Delegates new_page/new_context to one shared Chromium instance while ignoring per-test close()."""
    def __init__(self, browser):
        self._browser = browser

    def close(self):
        pass

    def __getattr__(self, name):
        return getattr(self._browser, name)



def test_highlights_drawer_and_toolbar(browser, base_url, errors):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[hl pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[hl console.error] {m.text}") if m.type == "error" else None)

    # 1. Home page Highlighted Passages drawer + Open Page navigation
    page.goto(f"{base_url}/index.html", wait_until="domcontentloaded", timeout=6000)
    drawer = page.locator("#highlights-drawer")
    drawer.wait_for(state="visible", timeout=4000)
    assert "(0)" not in page.locator("#highlights-summary").inner_text(), "Highlights drawer count stayed 0"
    drawer.locator("summary").click()
    open_btn = page.locator("#highlights-list [data-hl-open-g]").first
    open_btn.wait_for(state="visible", timeout=3000)
    target_g = open_btn.get_attribute("data-hl-open-g")
    open_btn.click()
    page.wait_for_selector("#peek-drawer.open", timeout=4000)
    assert f"p={target_g}" in page.url, f"Expected p={target_g} in URL after Open Page, got {page.url}"

    # 2. Reader toolbar Highlights menu visibility & next-highlight stepping
    hl_wrap = page.locator("#peek-hl-wrap")
    assert hl_wrap.is_visible(), "#peek-hl-wrap is hidden in reader mode"
    menu_btn = page.locator("#peek-hl-menu-btn")
    assert "has-scan-hl" in (menu_btn.get_attribute("class") or ""), "Expected active gold highlight badge on highlighted page"
    before_url = page.url
    page.locator("#peek-hl-next-btn").click()
    page.wait_for_timeout(120)
    assert page.url != before_url, "Next highlight button did not advance page"
    ctx.close()
    print("test_highlights_drawer_and_toolbar passed.")


def test_ancient_texts_and_escape_stack():
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 840})
        page.goto(f"{ensure_server()}/index.html?p=360&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=8000)

        # 1. Metabar surfaces Enuma Elish pill
        pill = page.locator('#peek-scripture-bar button', has_text="Enuma Elish").first
        pill.wait_for(state="visible", timeout=5000)
        pill.click()

        # 2. Inline card shows cleaned text without Wikisource header boilerplate
        card = page.locator("#peek-scripture-card")
        card.wait_for(state="visible", timeout=5000)
        page.locator("#peek-sc-open-reader").wait_for(state="visible", timeout=5000)
        card_txt = card.inner_text()
        assert "When above, were not raised the heavens:" in card_txt, f"Unexpected card text: {card_txt[:140]}"
        assert "Scribner" not in card_txt and "Chapter IV." not in card_txt, "Wikisource boilerplate still present"

        # 3. Read Text routes to Enuma Elish (Section 1), not Genesis
        read_btn = page.locator("#peek-sc-open-reader")
        assert read_btn.inner_text().strip() == "Read Text", f"Expected 'Read Text', got {read_btn.inner_text()!r}"
        read_btn.click()

        modal = page.locator("#twelve-scripture-reader")
        modal.wait_for(state="visible", timeout=5000)
        modal_txt = modal.inner_text()
        heading_txt = modal.locator("#scr-body h3").inner_text()
        assert "Enuma Elish (Tablets I-VII)" in heading_txt and "Section 1" in heading_txt, f"Unexpected heading: {heading_txt!r}"

        # 4. First Escape closes Scripture modal only; reader stays open
        page.keyboard.press("Escape")
        page.wait_for_timeout(120)
        assert not modal.is_visible(), "Escape did not close Scripture modal"
        assert page.locator("#peek-drawer.open").is_visible(), "Escape closed reader drawer instead of returning to reader"

        # 5. Second Escape closes inline scripture card; reader still stays open
        page.keyboard.press("Escape")
        page.wait_for_timeout(120)
        assert not card.is_visible(), "Second Escape did not close inline scripture preview card"
        assert page.locator("#peek-drawer.open").is_visible(), "Second Escape unexpectedly closed reader drawer"

        # 6. Margin Notes panel Escape handling (closes panel, keeps reader open)
        notes_panel = page.locator("#page-notes-panel")
        if notes_panel.count() > 0:
            notes_btn = page.locator("#peek-notes-btn, [aria-controls='page-notes-panel']").first
            if notes_btn.count() > 0 and notes_btn.is_visible():
                notes_btn.click()
                page.wait_for_timeout(120)
                if "open" in (notes_panel.get_attribute("class") or ""):
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(120)
                    assert "open" not in (notes_panel.get_attribute("class") or ""), (
                        "Escape did not close #page-notes-panel"
                    )
                    assert page.locator("#peek-drawer.open").is_visible(), (
                        "Escape closed reader drawer instead of only #page-notes-panel"
                    )

        # 7. Saved Passages <details> drawer Escape handling (if present & visible)
        bm_drawer = page.locator("#bookmarks-drawer")
        if bm_drawer.count() > 0 and bm_drawer.is_visible():
            bm_drawer.locator("summary").first.click()
            page.wait_for_timeout(120)
            if bm_drawer.evaluate("el => el.open"):
                page.keyboard.press("Escape")
                page.wait_for_timeout(120)
                assert not bm_drawer.evaluate("el => el.open"), (
                    "Escape did not close #bookmarks-drawer"
                )
                assert page.locator("#peek-drawer.open").is_visible(), (
                    "Escape closed reader drawer instead of only #bookmarks-drawer"
                )

        # 8. Final Escape closes the reader drawer
        page.keyboard.press("Escape")
        try:
            page.locator("#peek-drawer.open").wait_for(state="hidden", timeout=1500)
        except Exception:
            pass
        if page.locator("#peek-drawer.open").is_visible():
            diag = page.evaluate("""() => ({
                activeTag: document.activeElement?.tagName,
                activeId: document.activeElement?.id,
                activeCls: document.activeElement?.className,
                drawerCls: document.getElementById('peek-drawer')?.className,
                resOpen: document.getElementById('resonance-panel')?.classList.contains('open'),
                fixOpen: document.getElementById('ocr-fix-panel')?.classList.contains('open'),
                notesOpen: document.getElementById('page-notes-panel')?.classList.contains('open'),
                bmOpen: Boolean(document.getElementById('bookmarks-drawer')?.open),
                scCardDisp: document.getElementById('peek-scripture-card')?.style.display,
                synopticOpen: typeof window.__twelveIsSynopticOpen === 'function' && window.__twelveIsSynopticOpen(),
                zenMode: typeof isZenMode !== 'undefined' ? isZenMode : 'n/a',
            })""")
            raise AssertionError(f"Final Escape did not close #peek-drawer | {diag}")

        page.close()
        print("test_ancient_texts_and_escape_stack passed.")



def test_command_palette():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"{ensure_server()}/index.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.openCommandPalette === 'function'", timeout=10000)

        # Open via Control+k (also works for Meta+k on macOS)
        page.keyboard.press("Control+k")
        palette = page.locator("#twelve-cmd-palette")
        assert palette.is_visible(), "Command palette did not open on Ctrl+K"

        # Verify direct global page resolution
        inp = page.locator("#tcp-input")
        inp.fill("394")
        first_item = page.locator("#tcp-list .tcp-item").first
        assert "Jump to Global Page 394" in first_item.inner_text(), f"Unexpected first item: {first_item.inner_text()}"

        # Verify Escape closes cleanly
        page.keyboard.press("Escape")
        assert not palette.is_visible(), "Command palette did not close on Escape"
        assert not errors, f"Page errors in command palette test: {errors}"
        browser.close()
    print("PASS: test_command_palette")



def test_changelog_reflow_and_update_notifier():
    """Verify default Reflow on first paint, 'u' Changelog hotkey + timestamps, and Update Notifier toast."""
    import re
    from playwright.sync_api import sync_playwright

    base_url = ensure_server()

    # Static check: sw.js app.js?v= matches index.html app.js?v=
    idx_html = (Path(ROOT) / "index.html").read_text(encoding="utf-8")
    sw_js = (Path(ROOT) / "sw.js").read_text(encoding="utf-8")
    m_idx = re.search(r"app\.js\?v=([a-zA-Z0-9_-]+)", idx_html)
    m_sw = re.search(r"app\.js\?v=([a-zA-Z0-9_-]+)", sw_js)
    assert m_idx and m_sw and m_idx.group(1) == m_sw.group(1), (
        f"sw.js hash ({m_sw.group(1) if m_sw else None}) != index.html hash ({m_idx.group(1) if m_idx else None})"
    )

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))

        # 1. Default Reflow ON on initial load without page flip
        page.goto(f"{base_url}/index.html?p=3206&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=6000)
        page.wait_for_function("() => typeof window.formatOcrForDisplay === 'function'", timeout=4000)
        reflow_lbl = page.locator("#peek-reflow-btn").inner_text().strip()
        assert reflow_lbl == "Reflow: On", f"Expected 'Reflow: On' by default, got {reflow_lbl!r}"
        sample_reflowed = page.evaluate("(s) => window.formatOcrForDisplay(s)", "First line of text\nsecond line of text.")

        # 2. Changelog ('u') opens modal with entries, 'u' closes it
        page.keyboard.press("u")
        page.wait_for_selector("#twelve-changelog-modal.open", state="visible", timeout=3000)
        cl_text = page.locator("#twelve-changelog-modal").inner_text()
        assert len(cl_text.strip()) > 20, "Changelog modal rendered empty"
        page.keyboard.press("u")
        page.wait_for_selector("#twelve-changelog-modal.open", state="detached", timeout=3000)

        # 3. Update notifier toast renders decoded version pill when remote app.js?v= changes
        page.wait_for_function("() => typeof window.checkTwelveUpdate === 'function'", timeout=4000)
        bumped_html, n = re.subn(
            r"app\.(?:[a-fA-F0-9]+\.js|js\?v=[a-zA-Z0-9_-]+)",
            "app.deadbeef99.js",
            idx_html,
            count=1,
        )
        assert n == 1, "Could not find app bundle script tag in index.html to bump"
        page.route("**/*?_=*", lambda route: route.fulfill(status=200, content_type="text/html", body=bumped_html))
        page.evaluate("() => window.checkTwelveUpdate()")
        toast = page.locator("#twelve-update-toast")
        toast.wait_for(state="visible", timeout=6000)
        toast_txt = toast.inner_text()
        assert "Update available" in toast_txt, f"Unexpected update toast text: {toast_txt!r}"
        assert "&middot;" not in toast_txt, f"HTML entity leaked into update toast: {toast_txt!r}"

        assert not errors, f"Errors in test_changelog_reflow_and_update_notifier: {errors}"
        ctx.close()
        browser.close()
    print("test_changelog_reflow_and_update_notifier passed.")



def test_resonance_and_synoptic_compare():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        base_url = ensure_server()
        page.goto(f"{base_url}/index.html?p=483&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=15000)

        # 1. Open Cross-Corpus Resonance panel in-place via #peek-resonance-btn
        tools_btn = page.locator("button:has-text('Tools')").first
        if tools_btn.count() > 0 and tools_btn.is_visible():
            tools_btn.click()
        res_btn = page.locator("#peek-resonance-btn")
        res_btn.wait_for(state="visible", timeout=3000)
        res_btn.click()
        page.wait_for_selector("#resonance-panel.open", state="visible", timeout=3000)

        # 2. First Escape closes #resonance-panel without closing #peek-drawer
        page.keyboard.press("Escape")
        page.wait_for_selector("#resonance-panel.open", state="detached", timeout=3000)
        assert page.locator("#peek-drawer.open").is_visible(), "Expected #peek-drawer to stay open after closing #resonance-panel"

        # 3. Reopen Resonance panel and click Compare ⇄ on first hit card
        if tools_btn.count() > 0 and tools_btn.is_visible():
            tools_btn.click()
        res_btn.click()
        page.wait_for_selector("#resonance-panel.open", state="visible", timeout=3000)
        cmp_btn = page.locator(".resonance-compare-btn").first
        cmp_btn.wait_for(state="visible", timeout=3000)
        cmp_btn.click()

        # 4. Verify Synoptic Compare pane, toolbar, and + Thread Pair button are visible
        page.wait_for_selector("#synoptic-compare-pane", state="visible", timeout=3000)
        page.wait_for_selector("#synoptic-compare-toolbar", state="visible", timeout=3000)
        assert page.locator("#synoptic-thread-pair-btn").is_visible(), "Expected + Thread Pair button to be visible"
        assert page.locator("#synoptic-swap-btn").is_visible(), "Expected Open Main ⇄ button to be visible"

        # 5. Second Escape exits Synoptic Compare; third Escape closes #peek-drawer
        page.keyboard.press("Escape")
        page.wait_for_selector("#synoptic-compare-pane", state="hidden", timeout=3000)
        assert page.locator("#peek-drawer.open").is_visible(), "Expected #peek-drawer to stay open after exiting Synoptic Compare"

        # 6. Verify Dock Side-by-Side opens docked scripture and undocks cleanly
        dock_res = page.evaluate("""() => {
            if (typeof window.openSynopticScripture !== "function") return "missing";
            const payload = { reference: "Romans 8:19", translation: "KJV", english: "For the earnest expectation of the creature waiteth", sourceG: 483 };
            window.openSynopticScripture(payload);
            const opened = Boolean(window.__twelveIsSynopticOpen && window.__twelveIsSynopticOpen())
                && Boolean(window.__twelveIsScriptureDocked && window.__twelveIsScriptureDocked("Romans 8:19"));
            if (typeof window.closeSynopticCompare === "function") window.closeSynopticCompare();
            const closed = !Boolean(window.__twelveIsSynopticOpen && window.__twelveIsSynopticOpen());
            return opened && closed ? "ok" : `opened=${opened},closed=${closed}`;
        }""")
        assert dock_res == "ok", f"Dock Side-by-Side toggle-undock failed: {dock_res}"

        page.keyboard.press("Escape")
        page.wait_for_selector("#peek-drawer.open", state="detached", timeout=3000)
        page.close()
        browser.close()
    print("PASS: Cross-Corpus Resonance + Synoptic Diptych Compare + layered Escape verified.")


def test_drawer_scroll_lock_and_zoom():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        base_url = ensure_server()
        page.goto(f"{base_url}/index.html?p=483&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_selector("#peek-drawer.open", timeout=15000)

        root_ov = page.evaluate("getComputedStyle(document.documentElement).overflowY")
        assert root_ov == "hidden", f"Expected root overflowY=hidden when drawer open, got {root_ov}"

        body_ov = page.evaluate("getComputedStyle(document.querySelector('.peek-body')).overflowY")
        assert body_ov in ("auto", "scroll"), f"Expected .peek-body overflowY=auto/scroll, got {body_ov}"

        page.keyboard.press("Escape")
        page.wait_for_selector("#peek-drawer.open", state="detached", timeout=3000)
        closed_ov = page.evaluate("getComputedStyle(document.documentElement).overflowY")
        assert closed_ov != "hidden", f"Expected root scroll restored after closing drawer, got {closed_ov}"

        page.close()
        browser.close()
    print("PASS: test_drawer_scroll_lock_and_zoom")

def test_docs_shell_and_sw_lifecycle():
    import functools, http.server, os, socketserver, threading
    from playwright.sync_api import sync_playwright

    docs_dir = Path(ROOT) / "docs"
    if not (docs_dir / "index.html").exists():
        print("SKIP: docs/index.html not present.")
        return

    class _QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(_QuietHandler, directory=str(docs_dir))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    r2_base = os.environ.get("TWELVE_R2_BASE_URL", "")
    r2_hits = []
    errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="allow")
            page = context.new_page()
            page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
            page.on("console", lambda msg: errors.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)

            def _handle_route(route):
                url = route.request.url
                if url.endswith(".pdf") and not url.startswith(f"http://127.0.0.1:{port}"):
                    r2_hits.append(url)
                    route.fulfill(status=200, content_type="application/pdf", body=b"%PDF-1.4\n%%EOF\n")
                else:
                    route.continue_()

            page.route("**/*", _handle_route)
            page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="domcontentloaded")
            page.wait_for_function("typeof PAGES !== 'undefined' && Array.isArray(PAGES) && PAGES.length > 9000", timeout=15000)

            html_src = (docs_dir / "index.html").read_text(encoding="utf-8")
            if r2_base:
                assert r2_base in html_src, f"docs/index.html missing R2 base URL {r2_base}"

            sw_ok = page.evaluate("""async () => {
                if (!('serviceWorker' in navigator)) return 'unsupported';
                const reg = await navigator.serviceWorker.register('./sw.js');
                return reg && reg.scope ? 'registered' : 'failed';
            }""")
            assert sw_ok == "registered", f"Service worker failed to register in docs/ shell: {sw_ok}"

            filtered_errors = [e for e in errors if "InvalidPDFException" not in e and "MissingPDFException" not in e]
            assert not filtered_errors, f"Unexpected errors in docs/ shell: {filtered_errors}"

            context.close()
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    print("PASS: test_docs_shell_and_sw_lifecycle (docs/ R2 URL + sw.js + 0 errors)")



def test_menu_order_and_notes_count():
    import re
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.goto(f"{ensure_server()}/index.html?p=1&mode=reader", wait_until="domcontentloaded", timeout=25000)
        page.evaluate("window.openCodexReader(1)")
        page.wait_for_selector("#peek-more-btn", state="visible", timeout=10000)
        page.click("#peek-more-btn")
        page.wait_for_selector("#peek-more-menu.open", state="visible", timeout=5000)

        assert page.locator("#peek-fullpage-btn").count() == 0, "Dead #peek-fullpage-btn should be removed"

        notes_text = page.locator("#peek-notes-toggle-btn").inner_text().strip()
        assert re.match(r"^Notes \(\d+\)(\s*•)?$", notes_text), f"Unexpected Notes button label: {notes_text!r}"

        info = page.evaluate("""() => {
            const menu = document.getElementById("peek-more-menu");
            const btns = Array.from(menu.querySelectorAll("button")).filter(b => getComputedStyle(b).display !== "none");
            btns.sort((a, b) => (parseInt(getComputedStyle(a).order, 10) || 0) - (parseInt(getComputedStyle(b).order, 10) || 0));
            return {
                lastId: btns.length ? btns[btns.length - 1].id : null,
                changelogOrder: getComputedStyle(document.getElementById("peek-changelog-btn")).order,
                ids: btns.map(b => b.id || b.textContent.trim())
            };
        }""")
        assert info["lastId"] == "peek-changelog-btn", f"Expected What's New last in #peek-more-menu, got {info['lastId']} (order={info['ids']})"
        browser.close()


def test_anchor_pill_recent_caret():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        try:
            url = f"{ensure_server()}/index.html?p=483&mode=reader"
            page.goto(url, wait_until="domcontentloaded", timeout=25000)
            page.wait_for_selector("#peek-drawer.open", timeout=15000)
            page.evaluate("""() => {
              localStorage.setItem('twelve_recent_pages_v1', JSON.stringify([
                { g: 216, ts: Date.now() - 1000 }
              ]));
            }""")
            caret = page.locator("#twelve-back-hist-btn")
            caret.wait_for(state="visible", timeout=5000)
            caret.click()
            menu = page.locator("#twelve-back-hist-menu")
            menu.wait_for(state="visible", timeout=3000)
            assert menu.locator("[data-tah-g='216']").count() == 1, "Expected recent page 216 in pinned pill menu"
        finally:
            browser.close()





def test_cross_device_sync_and_checkin_throttle():
    """Mocked KV round-trip across desktop (1280x860) and mobile (390x844):
    - twelve_return_anchor_v1 lands in localStorage (not sessionStorage) & renders pill
    - twelve_places_history_v1 merges by newest ts
    - twelve_anchor_pill_pos_v1 stays device-local after pull
    - stale (>15m) device entry triggers 1 PUT check-in; immediate 2nd pull triggers 0
    """
    import json, time, threading, functools
    from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
    from playwright.sync_api import sync_playwright

    root_dir = Path(__file__).resolve().parent
    handler = functools.partial(SimpleHTTPRequestHandler, directory=str(root_dir))
    class _QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, format, *args): pass
    q_handler = functools.partial(_QuietHandler, directory=str(root_dir))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), q_handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    try:
        base_url = f"http://127.0.0.1:{port}/index.html"
        viewports = [
            ("desktop", {"viewport": {"width": 1280, "height": 860}}),
            ("mobile", {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True}),
        ]
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for label, ctx_opts in viewports:
                now_ms = int(time.time() * 1000)
                stale_ms = now_ms - (25 * 60 * 1000)
                kv_state = {
                    "v": 2,
                    "devices": {
                        "dev_test_sync": {
                            "ts": stale_ms,
                            "label": f"Test {label}",
                            "last": {"g": 1900},
                        }
                    },
                    "data": {
                        "twelve_return_anchor_v1": json.dumps({"g": 1968, "ts": now_ms}),
                        "twelve_places_history_v1": json.dumps([{"g": 1968, "ts": now_ms}]),
                        "twelve_recent_pages_v1": json.dumps([{"g": 1965, "ts": now_ms}]),
                        "twelve_anchor_pill_pos_v1": json.dumps({"left": 999, "top": 999}),
                    },
                }
                put_calls = []

                ctx = browser.new_context(**ctx_opts)
                page = ctx.new_page()

                def _handle_sync(route):
                    nonlocal kv_state
                    req = route.request
                    if req.method == "PUT":
                        body = json.loads(req.post_data or "{}")
                        put_calls.append(body)
                        kv_state = body
                        route.fulfill(status=200, content_type="application/json", body=json.dumps(kv_state))
                    else:
                        route.fulfill(status=200, content_type="application/json", body=json.dumps(kv_state))

                page.route("https://api.twelvearchive.org/progress*", _handle_sync)
                page.add_init_script("""
                    localStorage.setItem("twelve_sync_token", "test_token_123456");
                    localStorage.setItem("twelve_device_id_v1", "dev_test_sync");
                    localStorage.setItem("twelve_anchor_pill_pos_v1", JSON.stringify({ left: 40, top: 120 }));
                    sessionStorage.removeItem("twelve_return_anchor_v1");
                """)

                page.goto(base_url, wait_until="domcontentloaded", timeout=30000)
                page.wait_for_timeout(1200)

                # Trigger Pull Now via Sync modal button if not already pulled on load
                if len(put_calls) == 0:
                    sync_btn = page.locator("button:has-text('Sync')").first
                    if sync_btn.count() and sync_btn.is_visible():
                        sync_btn.click()
                        pull_btn = page.locator("button:has-text('Pull Now')").first
                        pull_btn.wait_for(state="visible", timeout=5000)
                        pull_btn.click()
                        page.wait_for_timeout(800)

                state = page.evaluate("""() => ({
                    anchorLS: localStorage.getItem("twelve_return_anchor_v1"),
                    anchorSS: sessionStorage.getItem("twelve_return_anchor_v1"),
                    placesLS: localStorage.getItem("twelve_places_history_v1"),
                    pillPosLS: localStorage.getItem("twelve_anchor_pill_pos_v1"),
                    pillText: (document.getElementById("twelve-anchor-pill")?.innerText || "").trim(),
                })""")

                assert state["anchorSS"] is None, f"[{label}] anchor should not use sessionStorage: {state['anchorSS']}"
                assert state["anchorLS"] and json.loads(state["anchorLS"]).get("g") == 1968, f"[{label}] anchor not synced to localStorage: {state['anchorLS']}"
                places = json.loads(state["placesLS"] or "[]")
                assert any(x.get("g") == 1968 for x in places), f"[{label}] places history missing 1968: {places}"
                pos = json.loads(state["pillPosLS"] or "{}")
                assert pos == {"left": 40, "top": 120}, f"[{label}] pill x/y pos was overwritten by sync: {pos}"
                assert len(put_calls) == 1, f"[{label}] expected 1 stale check-in PUT, got {len(put_calls)}"
                new_ts = put_calls[0].get("devices", {}).get("dev_test_sync", {}).get("ts", 0)
                assert new_ts > stale_ms, f"[{label}] check-in timestamp was not refreshed: {new_ts}"

                # Immediate 2nd pull must NOT send another PUT (15-min throttle)
                pull_btn = page.locator("button:has-text('Pull Now')").first
                if pull_btn.count() and pull_btn.is_visible():
                    pull_btn.click()
                    page.wait_for_timeout(600)
                    assert len(put_calls) == 1, f"[{label}] expected throttle to block 2nd PUT, got {len(put_calls)}"

                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()


def test_axe_accessibility():
    import functools, http.server, socketserver, threading
    from pathlib import Path
    from playwright.sync_api import sync_playwright

    axe_path = Path(__file__).resolve().parent / "vendor" / "axe.min.js"
    assert axe_path.exists(), f"Missing local axe-core bundle at {axe_path}"

    class _QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    httpd = socketserver.TCPServer(
        ("127.0.0.1", 0),
        functools.partial(_QuietHandler, directory=str(Path(__file__).resolve().parent)),
    )
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="networkidle")
            page.add_script_tag(path=str(axe_path))
            res = page.evaluate("""async () => {
                return await axe.run(document, {
                    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
                });
            }""")
            browser.close()
        violations = res.get("violations", [])
        if violations:
            details = "\n".join(
                f"  [{v.get('impact', 'unknown').upper()}] {v['id']} ({len(v.get('nodes', []))} node(s)): {v['help']}"
                for v in violations
            )
            raise AssertionError(f"axe WCAG 2.2 AA violations found on index.html:\n{details}")
        print("axe WCAG 2.2 AA check passed (0 violations on index.html).")
    finally:
        httpd.shutdown()
        httpd.server_close()


def run_all_with_shared_browser():
    import contextlib
    import playwright.sync_api as pw_sync

    orig_sync_playwright = pw_sync.sync_playwright
    with orig_sync_playwright() as p:
        real_browser = p.chromium.launch(headless=True)
        proxy_browser = _SharedBrowserProxy(real_browser)

        class _SharedPW:
            class chromium:
                @staticmethod
                def launch(*args, **kwargs):
                    return proxy_browser

        @contextlib.contextmanager
        def _fake_sync_playwright():
            yield _SharedPW()

        pw_sync.sync_playwright = _fake_sync_playwright
        verbose = ("--verbose" in sys.argv or "-v" in sys.argv or os.environ.get("TWELVE_VERBOSE") == "1")
        tests = [
            ("Arc map & codex features", test_arc_map_and_codex_features),
            ("Cloud sync reload guard", test_cloud_sync_no_reload_loop),
            ("Cross-device sync & throttle", test_cross_device_sync_and_checkin_throttle),
            ("Scripture bar modes", test_scripture_bar_modes),
            ("Ancient texts & Escape stack", test_ancient_texts_and_escape_stack),
            ("Reader core features", test_reader_core_features),
            ("Dictionary & bookmarks", test_dictionary_and_bookmarks),
            ("Atlas & reader shortcuts", test_atlas_and_reader_shortcuts),
            ("Quick-peek PDF fit width", test_quick_peek_pdf_fit_width),
            ("Zen info pill & clearance", test_zen_info_pill_and_scripture_clearance),
            ("Page metadata & day counts", test_resolved_page_meta_and_day_counts),
            ("Notes badge & search modal", test_notes_meta_badge_and_search_modal),
            ("Command palette", test_command_palette),
            ("Changelog & update notifier", test_changelog_reflow_and_update_notifier),
            ("Resonance & synoptic compare", test_resonance_and_synoptic_compare),
            ("Drawer scroll lock & zoom", test_drawer_scroll_lock_and_zoom),
            ("Docs shell & SW lifecycle", test_docs_shell_and_sw_lifecycle),
            ("menu order & notes count", test_menu_order_and_notes_count),
            ("Pinned pill recent caret", test_anchor_pill_recent_caret),
            ("Accessibility (axe WCAG 2.2 AA)", test_axe_accessibility),
            ("Desktop & mobile smoke suite", main),
        ]
        total = len(tests)
        import io, contextlib as _cl, traceback

        def _render_bar(idx, label):
            if verbose:
                return
            pct = int((idx / total) * 100)
            filled = int(round(20 * pct / 100))
            bar = "█" * filled + "░" * (20 - filled)
            sys.stdout.write(f"\r\033[K  Tests [{bar}] {pct:3d}% ({idx}/{total}) {label}")
            sys.stdout.flush()

        try:
            for i, (label, fn) in enumerate(tests):
                _render_bar(i, label)
                buf = io.StringIO()
                try:
                    if verbose:
                        fn()
                    else:
                        with _cl.redirect_stdout(buf), _cl.redirect_stderr(buf):
                            fn()
                except Exception:
                    if not verbose:
                        sys.stdout.write("\r\033[K")
                        sys.stdout.flush()
                    err_text = f"FAILED test ({i + 1}/{total}): {label}\n"
                    captured = buf.getvalue().strip()
                    if captured:
                        err_text += f"--- Captured output ---\n{captured}\n"
                    err_text += traceback.format_exc()
                    sys.stderr.write(err_text + "\n")
                    try:
                        subprocess.run(["pbcopy"], input=err_text.encode("utf-8"), check=False)
                        sys.stderr.write("(Copied failure details to clipboard via pbcopy)\n")
                    except Exception:
                        pass
                    raise
            if not verbose:
                bar = "█" * 20
                sys.stdout.write(f"\r\033[K  Tests [{bar}] 100% ({total}/{total}) Passed in {time.perf_counter() - _SUITE_T0:.2f}s\n")
                sys.stdout.flush()
            return 0
        finally:
            pw_sync.sync_playwright = orig_sync_playwright
            real_browser.close()


if __name__ == "__main__":
    sys.exit(run_all_with_shared_browser())
