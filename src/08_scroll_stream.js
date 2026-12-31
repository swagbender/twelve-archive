
  // --- Continuous Scroll Mode ('c' / Mode: Flip <-> Mode: Scroll) ---
(function initTwelveContinuousScroll() {
  const SCROLL_KEY = "twelve_peek_scroll_v1";
  const drawer = document.getElementById("peek-drawer");
  const peekBodyEl = document.getElementById("peek-body");
  const peekPreEl = document.getElementById("peek-pre");
  const peekPre2El = document.getElementById("peek-pre-2");
  const ocrSpreadWrap = document.getElementById("peek-ocr-spread");
  const pdfPaneEl = document.getElementById("peek-pdf-pane");
  const peekTitle = document.getElementById("peek-title");
  const peekPos = document.getElementById("peek-pos");
  const viewModeBtn = document.getElementById("peek-view-mode-btn");
  const spreadBtn = document.getElementById("peek-spread-btn");
  const scrollModeBtn = document.getElementById("peek-scroll-btn");

  if (!drawer || !peekBodyEl || typeof PAGE_BY_G === "undefined" || typeof PAGES === "undefined") return;

  let isScrollMode = false;
  try {
    const savedScroll = localStorage.getItem(SCROLL_KEY);
    if (savedScroll === "1" || savedScroll === "0") {
      isScrollMode = savedScroll === "1";
    } else {
      isScrollMode = window.matchMedia && window.matchMedia("(max-width: 768px)").matches;
    }
  } catch (_e) {}

  let streamEl = null;
  let windowStart = 1;
  let windowEnd = 1;
  let scrollSyncTimer = null;
  let currentScrollG = null;

  const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));

  function getActiveViewMode() {
    return typeof window.__twelveGetViewMode === "function" ? window.__twelveGetViewMode() : "ocr";
  }

  function isEffectiveSpread(mode) {
    const spreadOn = typeof window.__twelveIsSpread === "function" ? window.__twelveIsSpread() : false;
    return spreadOn && mode !== "split";
  }

  function updateScrollBtnUi() {
    const btn = scrollModeBtn || document.getElementById("peek-scroll-btn");
    if (btn) {
      btn.textContent = isScrollMode ? "Mode: Scroll" : "Mode: Flip";
      btn.classList.toggle("is-starred", isScrollMode);
    }
    if (typeof window.__twelveSyncViewBtnLabel === "function") {
      window.__twelveSyncViewBtnLabel();
    }
  }
  window.__twelveIsScrollMode = () => isScrollMode;

  function ensureStreamEl() {
    if (streamEl) return streamEl;
    streamEl = document.createElement("div");
    streamEl.id = "twelve-scroll-stream";
    streamEl.style.cssText = "display:none;flex-direction:column;gap:18px;padding:8px 4px 32px;width:100%;max-width:1360px;margin:0 auto;";
    peekBodyEl.appendChild(streamEl);

    peekBodyEl.addEventListener("scroll", () => {
      if (!isScrollMode || !streamEl || streamEl.style.display === "none") return;
      if (Date.now() < suppressScrollSyncUntil) return;
      if (scrollSyncTimer) clearTimeout(scrollSyncTimer);
      scrollSyncTimer = setTimeout(() => {
        const bodyRect = peekBodyEl.getBoundingClientRect();
        const midY = bodyRect.top + bodyRect.height * 0.35;
        const cards = streamEl.querySelectorAll("[data-scroll-g]");
        let bestG = null;
        let bestDist = Infinity;
        cards.forEach((card) => {
          const r = card.getBoundingClientRect();
          const dist = Math.abs(r.top - midY);
          if (dist < bestDist) {
            bestDist = dist;
            bestG = Number(card.getAttribute("data-scroll-g"));
          }
        });
        if (bestG && bestG !== currentScrollG) {
          const p = PAGE_BY_G.get(bestG);
          if (p) {
            currentScrollG = p.g;
            const spreadActive = isEffectiveSpread(getActiveViewMode());
            const p2 = spreadActive ? PAGE_BY_G.get(p.g + 1) : null;
            if (peekTitle) {
              peekTitle.textContent = p2
                ? `Pages ${p.g.toLocaleString()}–${p2.g.toLocaleString()} of ${p.t.toLocaleString()} — Vol ${p.v} (pp. ${p.l}–${p2.l})`
                : `Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} — Vol ${p.v} (p. ${p.l})`;
              peekTitle.title = peekTitle.textContent;
            }
            if (peekPos) {
              peekPos.textContent = p2
                ? `${p.g.toLocaleString()}–${p2.g.toLocaleString()} / ${p.t.toLocaleString()}`
                : `${p.g.toLocaleString()} / ${p.t.toLocaleString()}`;
            }
            const jumpInp = document.getElementById("peek-jump-input");
            if (jumpInp && document.activeElement !== jumpInp) jumpInp.value = String(p.g);
            if (typeof window.__twelveSaveReaderPage === "function") {
              window.__twelveSaveReaderPage(p.g, peekBodyEl.scrollTop || 0, false);
            }
            if (typeof window.__twelveRenderScriptureForPage === "function") {
              window.__twelveRenderScriptureForPage(p.g);
            }
            try {
              const u = new URL(window.location.href);
              u.searchParams.set("p", String(p.g));
              history.replaceState(null, "", u.toString());
            } catch (_e) {}
          }
        }
        const step = isEffectiveSpread(getActiveViewMode()) ? 8 : 6;
        if (peekBodyEl.scrollTop < 240 && windowStart > 1) {
          const prevH = streamEl.scrollHeight;
          windowStart = Math.max(1, windowStart - step);
          renderStreamWindow(null, false);
          peekBodyEl.scrollTop += (streamEl.scrollHeight - prevH);
        } else if (peekBodyEl.scrollTop + peekBodyEl.clientHeight > peekBodyEl.scrollHeight - 300 && windowEnd < PAGES.length) {
          windowEnd = Math.min(PAGES.length, windowEnd + step);
          renderStreamWindow(null, false);
        }
      }, 90);
    }, { passive: true });

    return streamEl;
  }

  function buildSinglePageCard(p, mode) {
    const card = document.createElement("section");
    card.setAttribute("data-scroll-g", String(p.g));
    card.style.cssText = "background:rgba(18,21,30,0.9);border:1px solid rgba(212,175,55,0.22);border-radius:10px;padding:14px 16px;min-width:0;";

    const showPdf = (mode === "pdf" || mode === "split");
    const showOcr = (mode === "ocr" || mode === "split");
    const basePrefix = document.body.dataset.baseUrl || "";
    const splitHref = `${basePrefix}${encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}#page=${p.sp}`;
    const rawTxt = typeof window.formatOcrForDisplay === "function" ? window.formatOcrForDisplay(p.x || "") : (p.x || "");
    const qInp = document.getElementById("q");
    const term = (!window.__twelveSuppressHighlight && qInp) ? (qInp.value || "").trim() : "";
    let renderedOcrHtml = escHtml(rawTxt);
    if (term.length >= 2) {
      const safeRe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      renderedOcrHtml = renderedOcrHtml.replace(new RegExp("(" + safeRe + ")", "gi"), "<mark>$1</mark>");
    }

    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:8px;margin-bottom:10px;">
        <div style="font-family:'JetBrains Mono',monospace;font-size:0.78rem;color:#f5d77f;">
          Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} &bull; Vol ${escHtml(p.v)} (p. ${p.l}) &bull; <span style="color:#a8a29e;" title="${escHtml(window.formatPageDateDisplay ? window.formatPageDateDisplay(p).title : (p.d || ""))}">${escHtml((() => { const base = window.formatPageDateDisplay ? window.formatPageDateDisplay(p).text : (p.d || ""); return (base && typeof window.formatDateWithCount === "function") ? window.formatDateWithCount(p.g, base) : base; })())}</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;" onclick="copyPageCitation(${p.g}, this)">Cite</button>
          <a class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;text-decoration:none;" href="${splitHref}" title="${escHtml(window.formatSplitPartLabel ? window.formatSplitPartLabel(p).title : "")}" target="_blank">${escHtml(window.formatSplitPartLabel ? window.formatSplitPartLabel(p, { mode: "compact" }).label : `PDF p.${p.sp}`)}</a>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:${mode === "split" ? "var(--codex-split-left, 50%) minmax(0, 1fr)" : "1fr"};gap:14px;align-items:start;">
        ${showPdf ? `<div class="scroll-pdf-slot" style="min-height:280px;background:#0b0d13;border:1px solid rgba(255,255,255,0.07);border-radius:6px;display:flex;align-items:center;justify-content:center;overflow:auto;padding:6px;"><span style="color:#a8a29e;font-size:0.76rem;">Loading scan p. ${p.g}...</span></div>` : ""}
        ${showOcr ? `<pre class="scroll-ocr-pre" style="margin:0;white-space:pre-wrap;word-break:break-word;line-height:1.65;">${typeof window.formatAccessibleDates === "function" ? window.formatAccessibleDates(renderedOcrHtml) : renderedOcrHtml}</pre>` : ""}
      </div>
    `;

    if (showPdf) {
      const slot = card.querySelector(".scroll-pdf-slot");
      const canvas = document.createElement("canvas");
      if (typeof window.__twelveRenderPdfScanToCanvas === "function") {
        const renderWithRetry = (attempt) => {
          window.__twelveRenderPdfScanToCanvas(p, canvas).then((ok) => {
            if (!slot) return;
            if (ok) {
              if (window.__twelveCurrentScanFilterCss) {
                canvas.style.filter = window.__twelveCurrentScanFilterCss;
              }
              slot.innerHTML = "";
              slot.appendChild(canvas);
              const statusEl = document.getElementById("peek-pdf-status");
              if (statusEl && /Loading PDF scan|PDF load stalled/i.test(statusEl.textContent || "")) {
                const partLabel = window.formatSplitPartLabel
                  ? window.formatSplitPartLabel(p, { mode: "compact" }).label
                  : `PDF p.${p.sp}`;
                statusEl.textContent = `Vol ${p.v} p. ${p.l} (${partLabel})`;
              }
            } else if (attempt < 1) {
              setTimeout(() => renderWithRetry(attempt + 1), 350);
            } else {
              slot.innerHTML = `<span style="color:#a8a29e;font-size:0.76rem;">Scan unavailable (open PDF link above)</span>`;
            }
          }).catch((err) => {
            console.warn("[scroll-pdf]", p.g, "attempt", attempt, err);
            if (!slot) return;
            if (attempt < 1) {
              setTimeout(() => renderWithRetry(attempt + 1), 350);
            } else {
              slot.innerHTML = `<span style="color:#a8a29e;font-size:0.76rem;">Scan unavailable (open PDF link above)</span>`;
            }
          });
        };
        renderWithRetry(0);
      }
    }
    return card;
  }

  function buildSpreadRow(p1, p2, mode) {
    if (!p2) return buildSinglePageCard(p1, mode);
    const row = document.createElement("div");
    row.setAttribute("data-scroll-g", String(p1.g));
    const isNarrowMobile = window.innerWidth <= 768;
    row.style.cssText = `display:grid;grid-template-columns:${isNarrowMobile ? "1fr" : "minmax(0,1fr) minmax(0,1fr)"};gap:14px;align-items:start;width:100%;`;
    const leftCard = buildSinglePageCard(p1, mode);
    const rightCard = buildSinglePageCard(p2, mode);
    rightCard.removeAttribute("data-scroll-g");
    row.appendChild(leftCard);
    row.appendChild(rightCard);
    return row;
  }

  function applyScrollVisibility() {
    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") window.__twelveSyncFloatingToolbarVisibility();
    if (drawer) drawer.classList.toggle("is-scroll-mode", Boolean(isScrollMode));
    const s = ensureStreamEl();
    if (!s) return;
    if (isScrollMode) {
      if (pdfPaneEl) pdfPaneEl.style.display = "none";
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "none";
      if (peekPreEl) peekPreEl.style.display = "none";
      if (peekPre2El) peekPre2El.style.display = "none";
      s.style.display = "flex";
    } else {
      s.style.display = "none";
      if (pdfPaneEl) pdfPaneEl.style.display = "";
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "";
      if (peekPreEl) peekPreEl.style.display = "";
      if (peekPre2El) peekPre2El.style.display = "";
      if (window.Twelve && typeof window.Twelve.applyViewModeLayout === "function") {
        window.Twelve.applyViewModeLayout();
      }
    }
  }

  function renderStreamWindow(focusG, resetWindow = true) {
    const s = ensureStreamEl();
    if (!s) return;
    const mode = getActiveViewMode();
    const spreadActive = isEffectiveSpread(mode);
    const step = spreadActive ? 2 : 1;

    s.dataset.renderedViewMode = mode;
    s.dataset.renderedSpread = spreadActive ? "1" : "0";
    const targetG = Number(focusG || currentScrollG || 1);
    if (resetWindow) {
      windowStart = Math.max(1, targetG - (spreadActive ? 4 : 4));
      windowEnd = Math.min(PAGES.length, targetG + (spreadActive ? 7 : 6));
    }
    s.innerHTML = "";

    if (windowStart > 1) {
      const topBtn = document.createElement("button");
      topBtn.type = "button";
      topBtn.className = "btn-card-act";
      topBtn.style.alignSelf = "center";
      topBtn.textContent = `Load earlier pages (${Math.max(1, windowStart - 8)}–${windowStart - 1})`;
      topBtn.onclick = () => {
        const prevH = s.scrollHeight;
        windowStart = Math.max(1, windowStart - 8);
        renderStreamWindow(null, false);
        peekBodyEl.scrollTop += (s.scrollHeight - prevH);
      };
      s.appendChild(topBtn);
    }

    for (let g = windowStart; g <= windowEnd; g += step) {
      const p1 = PAGE_BY_G.get(g);
      if (!p1) continue;
      if (spreadActive) {
        const p2 = g + 1 <= windowEnd ? PAGE_BY_G.get(g + 1) : null;
        s.appendChild(buildSpreadRow(p1, p2, mode));
      } else {
        s.appendChild(buildSinglePageCard(p1, mode));
      }
    }

    if (windowEnd < PAGES.length) {
      const botBtn = document.createElement("button");
      botBtn.type = "button";
      botBtn.className = "btn-card-act";
      botBtn.style.alignSelf = "center";
      botBtn.textContent = `Load next pages (${windowEnd + 1}–${Math.min(PAGES.length, windowEnd + 8)})`;
      botBtn.onclick = () => {
        windowEnd = Math.min(PAGES.length, windowEnd + 8);
        renderStreamWindow(null, false);
      };
      s.appendChild(botBtn);
    }

    if (focusG) {
      requestAnimationFrame(() => {
        const targetCard = s.querySelector(`[data-scroll-g="${focusG}"]`) || s.querySelector(`[data-scroll-g="${Number(focusG) - 1}"]`);
        if (targetCard) targetCard.scrollIntoView({ block: "start", behavior: "auto" });
      });
    }
  }

  function handleDrawerModeChangeForScroll() {
    const isReader = window.__twelveDrawerMode === "reader";
    const streamEl = document.getElementById("twelve-scroll-stream");
    const bodyEl = document.getElementById("peek-body");
    if (!isReader) {
      if (drawer) drawer.classList.remove("is-scroll-mode");
      if (streamEl) streamEl.style.display = "none";
      if (bodyEl) bodyEl.style.display = "";
    } else {
      applyScrollVisibility();
      if (window.Twelve && typeof window.Twelve.syncZenUi === "function") window.Twelve.syncZenUi(false);
      const isTouchMobile = window.matchMedia && window.matchMedia("(pointer: coarse)").matches && window.innerWidth <= 900;
      const tbReader = document.querySelector(".pdf-toolbar");
      if (tbReader && !isTouchMobile) {
        tbReader.classList.remove("is-hud-visible");
        tbReader.classList.add("is-autohide");
      }
      if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
        window.__twelveSyncFloatingToolbarVisibility();
      }
    }
  }
  window.__twelveOnDrawerModeChange = handleDrawerModeChangeForScroll;

  window.toggleTwelveScrollMode = function(forceState) {
    isScrollMode = typeof forceState === "boolean" ? forceState : !isScrollMode;
    console.info("[Twelve Scroll] toggled ->", isScrollMode);
    try { localStorage.setItem(SCROLL_KEY, isScrollMode ? "1" : "0"); } catch (_e) {}
    updateScrollBtnUi();
    const swap = () => {
      applyScrollVisibility();
      if (isScrollMode) {
        const u = new URL(window.location.href);
        const activeG = Number(u.searchParams.get("p") || currentScrollG || 1);
        renderStreamWindow(activeG, true);
      } else if (typeof window.openPeekDrawer === "function") {
        const u = new URL(window.location.href);
        const activeG = Number(u.searchParams.get("p") || currentScrollG || 1);
        window.__twelveSuppressPush = true;
        try { window.openPeekDrawer(activeG); } finally { window.__twelveSuppressPush = false; }
      }
    };
    if (typeof window.__twelveRunViewTransition === "function") {
      window.__twelveRunViewTransition(swap);
    } else {
      swap();
    }
  };

  let lastScrollBtnTouch = 0;
  document.addEventListener("touchend", (e) => {
    const btn = e.target && e.target.closest && e.target.closest("#peek-scroll-btn");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    lastScrollBtnTouch = Date.now();
    window.toggleTwelveScrollMode();
    const menu = document.getElementById("peek-more-menu");
    const moreBtn = document.getElementById("peek-more-btn");
    if (menu) { menu.classList.remove("open"); menu.style.display = ""; }
    if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
  }, { capture: true, passive: false });

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest && e.target.closest("#peek-scroll-btn");
    if (!btn) return;
    if (Date.now() - lastScrollBtnTouch < 500) return;
    window.toggleTwelveScrollMode();
  }, true);

  function refreshScrollIfActive() {
    if (!isScrollMode) return;
    setTimeout(() => {
      applyScrollVisibility();
      renderStreamWindow(currentScrollG || 1, false);
    }, 20);
  }

  const floatingToolbar = document.querySelector(".pdf-toolbar");
  if (floatingToolbar && drawer && floatingToolbar.parentElement !== drawer) {
    drawer.appendChild(floatingToolbar);
  }

  function isTouchMobileViewport() {
    return (("ontouchstart" in window) || (navigator.maxTouchPoints > 0)) && window.innerWidth <= 820;
  }

  function syncFloatingToolbarVisibility() {
    if (!floatingToolbar) return;
    const mode = getActiveViewMode();
    const isTouchMobReader = window.__twelveDrawerMode === "reader" && isTouchMobileViewport();
    if (window.__twelveDrawerMode === "reader") {
      if (typeof window.__twelveApplyReaderToolbarLayout === "function") {
        window.__twelveApplyReaderToolbarLayout(isTouchMobReader ? true : floatingToolbar.classList.contains("is-hud-visible"));
      }
      return;
    }
    const showBar = (mode === "pdf" || mode === "split");
    floatingToolbar.style.display = showBar ? "flex" : "none";
  }

  let suppressScrollSyncUntil = 0;

  async function applyScrollZoomAction(action) {
    if (!isScrollMode) return;
    const anchorG = Number(currentScrollG || 1);
    const p = PAGE_BY_G.get(anchorG);
    suppressScrollSyncUntil = Date.now() + 450;
    if (typeof window.__twelveAdjustScrollZoom === "function") {
      await window.__twelveAdjustScrollZoom(action, p);
    }
    // Re-render canvases in place on existing cards so page position never jumps or advances
    const s = ensureStreamEl();
    if (s) {
      const cards = s.querySelectorAll("[data-scroll-g]");
      cards.forEach((row) => {
        const g1 = Number(row.getAttribute("data-scroll-g"));
        const slots = row.querySelectorAll(".scroll-pdf-slot");
        slots.forEach((slot, idx) => {
          const pageObj = PAGE_BY_G.get(g1 + idx);
          const canvas = slot.querySelector("canvas");
          if (pageObj && canvas && typeof window.__twelveRenderPdfScanToCanvas === "function") {
            window.__twelveRenderPdfScanToCanvas(pageObj, canvas);
          }
        });
      });
      requestAnimationFrame(() => {
        const target = s.querySelector(`[data-scroll-g="${anchorG}"]`) || s.querySelector(`[data-scroll-g="${anchorG - 1}"]`);
        if (target) target.scrollIntoView({ block: "start", behavior: "auto" });
      });
    }
  }

  window.__twelveRefreshScrollView = function() {
    setTimeout(syncFloatingToolbarVisibility, 20);
    refreshScrollIfActive();
  };
  if (viewModeBtn) viewModeBtn.addEventListener("click", window.__twelveRefreshScrollView);
  if (spreadBtn) spreadBtn.addEventListener("click", refreshScrollIfActive);

  const zOutBtn = document.getElementById("pdf-zoom-out");
  const zInBtn = document.getElementById("pdf-zoom-in");
  const zResetBtn = document.getElementById("pdf-zoom-reset");
  const fWidthBtn = document.getElementById("pdf-fit-width");
  if (zOutBtn) zOutBtn.addEventListener("click", () => applyScrollZoomAction("out"));
  if (zInBtn) zInBtn.addEventListener("click", () => applyScrollZoomAction("in"));
  if (zResetBtn) zResetBtn.addEventListener("click", () => applyScrollZoomAction("reset"));
  if (fWidthBtn) fWidthBtn.addEventListener("click", () => applyScrollZoomAction("fit"));

  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || document.activeElement?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!drawer.classList.contains("open")) return;
    const k = (e.key || "").toLowerCase();

    if (k === "c") {
      e.preventDefault();
      e.stopPropagation();
      window.toggleTwelveScrollMode();
      if (typeof window.__twelveShowHud === "function") {
        window.__twelveShowHud(isScrollMode ? "Continuous Scroll" : "Page Flip");
      }
    } else if ((k === "v" || k === "s" || k === "h") && isScrollMode) {
      refreshScrollIfActive();
    }
  }, true);

  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
    currentScrollG = Number(g) || currentScrollG || 1;
    if (typeof window.__twelveRenderScriptureForPage === "function") window.__twelveRenderScriptureForPage(currentScrollG);
    updateScrollBtnUi();
    applyScrollVisibility();
    if (isScrollMode && window.__twelveDrawerMode === "reader") {
      renderStreamWindow(currentScrollG, true);
    }
  });

  updateScrollBtnUi();
})();
