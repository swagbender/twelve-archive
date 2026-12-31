(function initPdfRenderer() {
  const qEl = document.getElementById("q");
  const drawer = document.getElementById("peek-drawer");
  // --- E. Inline PDF.js Scan Reader (with automatic progress tracking) ---
  const VIEW_MODE_KEY = "twelve_peek_view_mode_v1";
  const SPREAD_KEY = "twelve_peek_spread_v1";
  const viewModeBtn = document.getElementById("peek-view-mode-btn");
  const spreadBtn = document.getElementById("peek-spread-btn");
  const pdfCanvasRow = document.getElementById("pdf-canvas-row");
  const pdfCanvas2El = document.getElementById("peek-pdf-canvas-2");
  const ocrSpreadWrap = document.getElementById("ocr-spread-wrap");
  const peekPre2El = document.getElementById("peek-pre-2");

  let isSpread = false;
  try {
    isSpread = localStorage.getItem(SPREAD_KEY) === "1";
  } catch (_e) {}

  if (spreadBtn) {
    spreadBtn.addEventListener("click", () => {
      isSpread = !isSpread;
      try { localStorage.setItem(SPREAD_KEY, isSpread ? "1" : "0"); } catch (_e) {}
      const activeG = window.Twelve && window.Twelve.activePeekPage;
      if (typeof window.__twelveRenderScriptureForPage === "function" && activeG) {
        window.__twelveRenderScriptureForPage(activeG);
      }
      applyViewModeLayout();
      if (activeG) {
        renderCompanionOcrPage(activeG);
        renderPdfScanForPage(activeG);
      }
    });
  }

  const peekBodyEl = document.getElementById("peek-body");
  const peekPreEl = document.getElementById("peek-pre");
  const pdfPaneEl = document.getElementById("peek-pdf-pane");
  const pdfCanvasEl = document.getElementById("peek-pdf-canvas");
  const pdfStatusEl = document.getElementById("peek-pdf-status");
  const zoomOutBtn = document.getElementById("pdf-zoom-out");
  const zoomResetBtn = document.getElementById("pdf-zoom-reset");
  const fitWidthBtn = document.getElementById("pdf-fit-width");
  const zoomInBtn = document.getElementById("pdf-zoom-in");

  let viewMode = "ocr";
  try {
    const savedMode = localStorage.getItem(VIEW_MODE_KEY);
    if (["ocr", "pdf", "split"].includes(savedMode)) viewMode = savedMode;
  } catch (_e) {}

  const READER_PDF_STATE_KEY = "twelve_reader_pdf_state_v1";
  function isQuickPeekDrawer() {
    return !!(drawer && drawer.classList.contains("is-quick-peek"));
  }
  function loadReaderPdfState() {
    try {
      const raw = localStorage.getItem(READER_PDF_STATE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          fitWidth: typeof parsed.fitWidth === "boolean" ? parsed.fitWidth : true,
          scale: (typeof parsed.scale === "number" && parsed.scale >= 0.35 && parsed.scale <= 3.0) ? parsed.scale : 1.35
        };
      }
    } catch (_e) {}
    return null;
  }
  function saveReaderPdfState() {
    if (isQuickPeekDrawer()) return;
    try {
      localStorage.setItem(READER_PDF_STATE_KEY, JSON.stringify({
        fitWidth: !!fitWidthMode,
        scale: +(Number(pdfScale) || 1.35).toFixed(2)
      }));
      localStorage.setItem("twelve_pdf_fit_width_v1", fitWidthMode ? "1" : "0");
    } catch (_e) {}
  }

  const _initReaderPdf = loadReaderPdfState();
  let pdfScale = _initReaderPdf ? _initReaderPdf.scale : 1.35;
  let fitWidthMode = _initReaderPdf ? _initReaderPdf.fitWidth : true;

  function updateFitWidthBtn() {
    if (!fitWidthBtn) return;
    fitWidthBtn.classList.toggle("is-starred", fitWidthMode);
    if (pdfCanvasEl) pdfCanvasEl.classList.toggle("is-manual-zoom", !fitWidthMode);
    if (pdfCanvas2El) pdfCanvas2El.classList.toggle("is-manual-zoom", !fitWidthMode);
  }
  updateFitWidthBtn();

  let knownBasePageWidth = 612;
  async function computeFitWidthScale(p1, effectiveSpread) {
    if (!pdfPaneEl || !p1) return pdfScale;
    const rawW = pdfPaneEl.clientWidth || (peekBodyEl && peekBodyEl.clientWidth) || Math.min(window.innerWidth || 720, 720);
    const availW = Math.max(220, rawW - (effectiveSpread ? 48 : 24));
    const perPageW = effectiveSpread ? availW / 2 : availW;
    return Math.min(3.0, Math.max(0.35, +(perPageW / knownBasePageWidth).toFixed(2)));
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.resetPdfFitWidth = function () {
    fitWidthMode = true;
    try { localStorage.setItem("twelve_pdf_fit_width_v1", "1"); } catch (_e) {}
    updateFitWidthBtn();
  };
  window.Twelve.renderPdfScanForPage = function (g) {
    return renderPdfScanForPage(g);
  };
  window.Twelve.applyViewModeLayout = function () {
    return applyViewModeLayout();
  };
  let pdfLibPromise = null;
  const pdfDocCache = new Map();
  let renderSeq = 0;
  let renderedCanvasG = null;

  function withPdfVersion(pdfUrl) {
    const v = window.TWELVE_PDF_VERSION || "20261228-2";
    if (!pdfUrl || /[?&]v=/.test(pdfUrl)) return pdfUrl;
    const sep = pdfUrl.includes("?") ? "&" : "?";
    return `${pdfUrl}${sep}v=${encodeURIComponent(v)}`;
  }

  function getOrLoadPdfDoc(pdfjs, pdfUrl, timeoutMs = 90000) {
    const versionedUrl = withPdfVersion(pdfUrl);
    let docPromise = pdfDocCache.get(versionedUrl);
    if (!docPromise) {
      const attemptLoad = () => {
        const loadingTask = pdfjs.getDocument({
          url: versionedUrl,
          rangeChunkSize: 128 * 1024,
          disableAutoFetch: true,
          disableStream: false,
        });
        let timer = null;
        return Promise.race([
          loadingTask.promise,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              try { loadingTask.destroy(); } catch (_e) {}
              reject(new Error("PDF fetch timed out"));
            }, timeoutMs);
          }),
        ]).finally(() => {
          if (timer) clearTimeout(timer);
        });
      };

      docPromise = attemptLoad().catch((err) => {
        if (err && String(err.message || "").includes("timed out")) throw err;
        return new Promise((r) => setTimeout(r, 600)).then(() => attemptLoad());
      });

      docPromise.catch(() => {
        if (pdfDocCache.get(versionedUrl) === docPromise) pdfDocCache.delete(versionedUrl);
      });
      pdfDocCache.set(versionedUrl, docPromise);
    }
    return docPromise;
  }

  function loadScriptSeq(urls, idx = 0) {
    return new Promise((resolve, reject) => {
      if (idx >= urls.length) return reject(new Error("All PDF.js sources failed"));
      const s = document.createElement("script");
      s.src = urls[idx].lib;
      s.onload = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = urls[idx].worker;
          resolve(window.pdfjsLib);
        } else {
          loadScriptSeq(urls, idx + 1).then(resolve, reject);
        }
      };
      s.onerror = () => loadScriptSeq(urls, idx + 1).then(resolve, reject);
      document.head.appendChild(s);
    });
  }

  function ensurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfLibPromise) return pdfLibPromise;
    pdfLibPromise = loadScriptSeq([
      {
        lib: "./vendor/pdfjs/pdf.min.js",
        worker: "./vendor/pdfjs/pdf.worker.min.js"
      },
      {
        lib: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
        worker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
      }
    ]);
    return pdfLibPromise;
  }

  const SPLIT_RATIO_KEY = "twelve_codex_split_ratio_v1";
  const SPLIT_MIN_PCT = 25;
  const SPLIT_MAX_PCT = 75;
  const SPLIT_DEFAULT_PCT = 50;

  function clampSplitPct(val) {
    return Math.min(SPLIT_MAX_PCT, Math.max(SPLIT_MIN_PCT, val));
  }

  let _hudTimer = null;
  window.__twelveShowHud = function(msg) {
    if (!msg) return;
    let el = document.getElementById("twelve-hud-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "twelve-hud-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-visible");
    if (_hudTimer) clearTimeout(_hudTimer);
    _hudTimer = setTimeout(() => el.classList.remove("is-visible"), 1050);
  };

  function calcSmartFitPct() {
    if (!peekBodyEl) return 40;
    const rect = peekBodyEl.getBoundingClientRect();
    const canvas = document.getElementById("peek-pdf-canvas");
    if (!rect.width || !rect.height || !canvas || !canvas.width || !canvas.height) return 40;
    const idealLeftPx = rect.height * (canvas.width / canvas.height) + 16;
    return clampSplitPct(Math.round((idealLeftPx / rect.width) * 100));
  }

  function applySplitPct(pct, save = false) {
    if (!peekBodyEl) return;
    const clamped = clampSplitPct(Math.round(pct * 10) / 10);
    peekBodyEl.style.setProperty("--codex-split-left", `${clamped}%`);
    const divider = document.getElementById("peek-split-divider");
    if (divider) {
      const l = Math.round(clamped);
      divider.setAttribute("aria-valuenow", String(l));
      const tip = document.getElementById("peek-split-ratio-tip");
      if (tip) tip.textContent = `${l}% / ${100 - l}%`;
    }
    if (save) {
      try { localStorage.setItem(SPLIT_RATIO_KEY, String(clamped)); } catch (_) {}
    }
  }

  function ensureSplitDivider() {
    if (!peekBodyEl || !pdfPaneEl || !ocrSpreadWrap) return null;
    let divider = document.getElementById("peek-split-divider");
    if (divider) return divider;

    divider = document.createElement("div");
    divider.id = "peek-split-divider";
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-orientation", "vertical");
    divider.setAttribute("aria-label", "Resize split panes");
    divider.setAttribute("aria-valuemin", String(SPLIT_MIN_PCT));
    divider.setAttribute("aria-valuemax", String(SPLIT_MAX_PCT));
    divider.tabIndex = 0;

    const ratioTip = document.createElement("span");
    ratioTip.id = "peek-split-ratio-tip";
    ratioTip.setAttribute("aria-hidden", "true");
    divider.appendChild(ratioTip);
    peekBodyEl.insertBefore(divider, ocrSpreadWrap);

    let saved = SPLIT_DEFAULT_PCT;
    try {
      const raw = parseFloat(localStorage.getItem(SPLIT_RATIO_KEY));
      if (!Number.isNaN(raw)) saved = raw;
    } catch (_) {}
    applySplitPct(saved, false);

    let dragging = false;
    const pctFromX = (clientX) => {
      const rect = peekBodyEl.getBoundingClientRect();
      if (!rect.width) return SPLIT_DEFAULT_PCT;
      return ((clientX - rect.left) / rect.width) * 100;
    };

    divider.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      dragging = true;
      divider.classList.add("is-dragging");
      document.body.classList.add("codex-is-resizing");
      divider.setPointerCapture(e.pointerId);
    });

    divider.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      applySplitPct(pctFromX(e.clientX), false);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      divider.classList.remove("is-dragging");
      document.body.classList.remove("codex-is-resizing");
      if (e && divider.hasPointerCapture?.(e.pointerId)) {
        divider.releasePointerCapture(e.pointerId);
      }
      const cur = parseFloat(peekBodyEl.style.getPropertyValue("--codex-split-left"));
      if (!Number.isNaN(cur)) applySplitPct(cur, true);
      window.dispatchEvent(new Event("resize"));
    };

    divider.addEventListener("pointerup", endDrag);
    divider.addEventListener("pointercancel", endDrag);

    divider.addEventListener("dblclick", () => {
      const cur = parseFloat(peekBodyEl.style.getPropertyValue("--codex-split-left")) || SPLIT_DEFAULT_PCT;
      const fitPct = calcSmartFitPct();
      const nearDefault = Math.abs(cur - SPLIT_DEFAULT_PCT) < 3;
      const target = nearDefault ? fitPct : SPLIT_DEFAULT_PCT;
      applySplitPct(target, true);
      window.dispatchEvent(new Event("resize"));
      window.__twelveShowHud(nearDefault ? `Fit Scan · ${target}%` : "Split 50 / 50");
    });

    divider.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home") return;
      e.preventDefault();
      if (e.key === "Home") {
        applySplitPct(SPLIT_DEFAULT_PCT, true);
        window.dispatchEvent(new Event("resize"));
        window.__twelveShowHud("Split 50 / 50");
        return;
      }
      const step = e.shiftKey ? 5 : 2;
      const cur = parseFloat(peekBodyEl.style.getPropertyValue("--codex-split-left")) || SPLIT_DEFAULT_PCT;
      applySplitPct(cur + (e.key === "ArrowRight" ? step : -step), true);
      window.dispatchEvent(new Event("resize"));
    });

    return divider;
  }

  function applyViewModeLayout() {
    if (!viewModeBtn || !peekBodyEl || !peekPreEl || !pdfPaneEl) return;
    const labels = { ocr: "View: OCR", pdf: "View: PDF Scan", split: "View: Split" };
    const navSuffix = typeof window.__twelveIsScrollMode === "function"
      ? (window.__twelveIsScrollMode() ? " · Scroll" : " · Flip")
      : "";
    viewModeBtn.textContent = (labels[viewMode] || "View: OCR") + navSuffix + " ▾";
    window.__twelveSyncViewBtnLabel = () => {
      const sfx = typeof window.__twelveIsScrollMode === "function"
        ? (window.__twelveIsScrollMode() ? " · Scroll" : " · Flip")
        : "";
      viewModeBtn.textContent = (labels[viewMode] || "View: OCR") + sfx + " ▾";
    };
    viewModeBtn.classList.toggle("is-starred", viewMode !== "ocr");

    const effectiveSpread = isSpread && !(drawer && drawer.classList.contains("is-quick-peek"));
    if (drawer) {
      drawer.classList.toggle("is-fullpage", window.__twelveDrawerMode === "reader" ? true : false);
      drawer.classList.toggle("is-wide", (viewMode === "split" || effectiveSpread));
    }
    if (spreadBtn) {
      spreadBtn.textContent = isSpread ? "2-Page Spread" : "1-Page";
      spreadBtn.classList.toggle("is-starred", isSpread);
    }
    peekBodyEl.classList.toggle("is-split", viewMode === "split");
    const splitDivider = ensureSplitDivider();
    if (splitDivider) {
      const showDivider = viewMode === "split"
        && !(drawer && drawer.classList.contains("is-quick-peek"))
        && !(drawer && drawer.classList.contains("is-scroll-mode"));
      splitDivider.classList.toggle("is-active", showDivider);
    }
    if (pdfCanvasRow) pdfCanvasRow.classList.toggle("is-spread", effectiveSpread);
    if (ocrSpreadWrap) ocrSpreadWrap.classList.toggle("is-spread", effectiveSpread);

    if (viewMode === "ocr") {
      pdfPaneEl.classList.remove("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "grid";
      peekPreEl.style.display = "block";
      if (peekPre2El) peekPre2El.style.display = effectiveSpread ? "block" : "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = "none";
    } else if (viewMode === "pdf") {
      pdfPaneEl.classList.add("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "none";
      if (peekPre2El) peekPre2El.style.display = "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = effectiveSpread ? "block" : "none";
    } else {
      pdfPaneEl.classList.add("open");
      if (ocrSpreadWrap) ocrSpreadWrap.style.display = "grid";
      peekPreEl.style.display = "block";
      if (peekPre2El) peekPre2El.style.display = effectiveSpread ? "block" : "none";
      if (pdfCanvas2El) pdfCanvas2El.style.display = effectiveSpread ? "block" : "none";
    }
  }

  function renderCompanionOcrPage(g) {
    if (!peekPre2El || typeof PAGE_BY_G === "undefined") return;
    const p2 = PAGE_BY_G.get(Number(g) + 1);
    if (!p2) {
      peekPre2El.textContent = "[End of archive]";
      return;
    }
    const term = window.__twelveSuppressHighlight ? "" : (qEl.value || "").trim();
    const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const volTot6 = (window.Twelve && window.Twelve._volTotals && window.Twelve._volTotals.get(String(p2.v))) || null;
    const volTotStr6 = volTot6 ? ` of ${volTot6.toLocaleString()}` : "";
    const header = `— Vol ${p2.v} p. ${p2.l}${volTotStr6} (Global #${p2.g.toLocaleString()}) —\n\n`;
    const footer = `\n\n— Page ${p2.g.toLocaleString()} of ${p2.t.toLocaleString()} —`;
    const bodyTxt = window.formatOcrForDisplay ? window.formatOcrForDisplay(p2.x) : p2.x;
    if (term.length >= 2) {
      const safeRe = typeof escRe === "function" ? escRe(term) : term.replace(/[.*+?^${}()|[\]\\\\]/g, "\\\\$&");
      const _renderedBody2 = escHtml(bodyTxt).replace(new RegExp("(" + safeRe + ")", "gi"), "<mark>$1</mark>");
      peekPre2El.innerHTML = escHtml(header) + (typeof window.formatAccessibleDates === "function" ? window.formatAccessibleDates(_renderedBody2) : _renderedBody2) + escHtml(footer);
    } else {
      peekPre2El.textContent = header + bodyTxt + footer;
    }
  }

  async function highlightPdfSearchHits(page, viewport, ctx) {
    if (window.__twelveSuppressHighlight) return { hits: 0, firstY: null };
    const rawQuery = (document.getElementById("q") ? qEl.value : new URLSearchParams(location.search).get("q") || "").trim();
    const terms = rawQuery
      .replace(/["']/g, " ")
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !["and", "or", "not"].includes(t));
    if (!terms.length) return { hits: 0, firstY: null };

    const textContent = await page.getTextContent();
    let hits = 0;
    let firstY = null;

    ctx.save();
    ctx.fillStyle = "rgba(255, 214, 10, 0.38)";
    ctx.strokeStyle = "rgba(217, 119, 6, 0.85)";
    ctx.lineWidth = Math.max(1.5, viewport.scale * 0.9);

    for (const item of textContent.items) {
      if (!item.str) continue;
      const str = item.str.toLowerCase();
      if (!terms.some((t) => str.includes(t))) continue;

      const tx = window.pdfjsLib.Util.transform(viewport.transform, item.transform);
      const height = Math.hypot(tx[2], tx[3]) || (item.height * viewport.scale) || 14;
      const width = Math.max(item.width * viewport.scale, 8);
      const x = tx[4];
      const y = tx[5] - height;

      ctx.fillRect(x - 2, y - 2, width + 4, height + 4);
      ctx.strokeRect(x - 2, y - 2, width + 4, height + 4);
      hits++;
      if (firstY === null || y < firstY) firstY = y;
    }
    ctx.restore();
    return { hits, firstY };
  }

  // Lazy-loaded visual scan errata overlays (e.g. missing punctuation on scanned pages)
  let _scanErrataPromise = null;
  let _scanErrataData = null;
  function loadScanErrata() {
    if (_scanErrataData) return Promise.resolve(_scanErrataData);
    if (!_scanErrataPromise) {
      _scanErrataPromise = fetch("data/scan_errata.json")
        .then(r => (r.ok ? r.json() : {}))
        .then(d => { _scanErrataData = d || {}; return _scanErrataData; })
        .catch(() => { _scanErrataData = {}; return _scanErrataData; });
    }
    return _scanErrataPromise;
  }
  function applyScanErrata(ctx, canvas, globalPage) {
    const items = _scanErrataData && _scanErrataData[String(globalPage)];
    if (!items || !items.length) return;
    ctx.save();
    for (const m of items) {
      const px = (m.size || 0.024) * canvas.height;
      ctx.font = `${m.weight || "400"} ${px}px ${m.font || 'Georgia, "Times New Roman", serif'}`;
      ctx.fillStyle = m.color || "#1a1a1a";
      ctx.globalAlpha = m.opacity != null ? m.opacity : 0.88;
      ctx.textBaseline = "middle";
      ctx.fillText(m.text, m.x * canvas.width, m.y * canvas.height);
    }
    ctx.restore();
  }

  // LRU offscreen canvas cache + in-flight deduplication & cancellation
  const pdfPageRenderCache = new Map(); // key -> { canvas, page, viewport, pdfUrl, targetPageNum, numPages, dpr }
  const inFlightPdfRenders = new Map();
  const activeRenderTasks = new Map(); // cacheKey -> PDF.js RenderTask
  const MAX_PDF_PAGE_CACHE = 5;

  function cancelStaleRenderTasks(keepPrefix) {
    for (const [k, task] of activeRenderTasks.entries()) {
      if (!keepPrefix || !k.startsWith(keepPrefix)) {
        try { task.cancel(); } catch (_e) {}
        activeRenderTasks.delete(k);
      }
    }
  }

  function touchPdfRenderCache(key, entry) {
    if (pdfPageRenderCache.has(key)) pdfPageRenderCache.delete(key);
    pdfPageRenderCache.set(key, entry);
    while (pdfPageRenderCache.size > MAX_PDF_PAGE_CACHE) {
      const oldestKey = pdfPageRenderCache.keys().next().value;
      const oldest = pdfPageRenderCache.get(oldestKey);
      if (oldest && oldest.canvas) {
        oldest.canvas.width = 0;
        oldest.canvas.height = 0;
      }
      pdfPageRenderCache.delete(oldestKey);
    }
  }

  async function renderPdfPageToCache(pdfjs, p, scaleVal) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cacheKey = `${p.g}:${scaleVal.toFixed(2)}:${dpr}`;
    if (pdfPageRenderCache.has(cacheKey)) {
      const cached = pdfPageRenderCache.get(cacheKey);
      touchPdfRenderCache(cacheKey, cached);
      return cached;
    }
    if (inFlightPdfRenders.has(cacheKey)) {
      return inFlightPdfRenders.get(cacheKey);
    }

    const job = (async () => {
      const prefix = document.body.dataset.baseUrl || "";
      const relPath = p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
      const pdfUrl = `${prefix}${encodeURI(relPath)}`;
      const targetPageNum = Number(p.sp) || 1;

      const pdfDoc = await getOrLoadPdfDoc(pdfjs, pdfUrl);
      const page = await pdfDoc.getPage(Math.min(Math.max(1, targetPageNum), pdfDoc.numPages));
      const baseVp = page.getViewport({ scale: 1 });
      if (baseVp && baseVp.width > 100) knownBasePageWidth = baseVp.width;
      const viewport = page.getViewport({ scale: scaleVal * dpr });

      const offscreen = document.createElement("canvas");
      offscreen.width = Math.floor(viewport.width);
      offscreen.height = Math.floor(viewport.height);
      const offCtx = offscreen.getContext("2d");

      const renderTask = page.render({ canvasContext: offCtx, viewport });
      activeRenderTasks.set(cacheKey, renderTask);
      try {
        await renderTask.promise;
      } finally {
        if (activeRenderTasks.get(cacheKey) === renderTask) {
          activeRenderTasks.delete(cacheKey);
        }
      }
      await loadScanErrata();
      applyScanErrata(offCtx, offscreen, p.g);
      const entry = { canvas: offscreen, page, viewport, pdfUrl, targetPageNum, numPages: pdfDoc.numPages, dpr };
      touchPdfRenderCache(cacheKey, entry);
      return entry;
    })().finally(() => {
      inFlightPdfRenders.delete(cacheKey);
    });

    inFlightPdfRenders.set(cacheKey, job);
    return job;
  }

  window.__twelveRenderPdfScanToCanvas = async function(p, canvasEl) {
    if (!p || !canvasEl) return false;
    const pdfjs = await ensurePdfJs();
    if (!pdfjs) return false;
    const scaleVal = (typeof pdfScale === "number" && pdfScale > 0) ? pdfScale : 1.15;
    const entry = await renderPdfPageToCache(pdfjs, p, scaleVal);
    if (!entry || !entry.canvas) return false;
    canvasEl.width = entry.canvas.width;
    canvasEl.height = entry.canvas.height;
    const zoomPct = Math.round((scaleVal / 1.35) * 100);
    if ((typeof fitWidthMode !== "undefined" && fitWidthMode) || zoomPct <= 100) {
      canvasEl.style.width = (zoomPct < 100 && !(typeof fitWidthMode !== "undefined" && fitWidthMode)) ? `${zoomPct}%` : "100%";
      canvasEl.style.maxWidth = "100%";
    } else {
      canvasEl.style.width = `${zoomPct}%`;
      canvasEl.style.maxWidth = "none";
    }
    canvasEl.style.height = "auto";
    canvasEl.style.display = "block";
    canvasEl.style.marginLeft = "auto";
    canvasEl.style.marginRight = "auto";
    const ctx = canvasEl.getContext("2d");
    ctx.drawImage(entry.canvas, 0, 0);
    return true;
  };
  window.__twelveCycleViewMode = function() {
    const order = ["ocr", "pdf", "split"];
    const cur = window.__twelveGetViewMode();
    const next = order[(order.indexOf(cur) + 1) % order.length];
    const applyMode = () => {
      window.__twelveSetViewMode(next);
      if (typeof window.__twelveRefreshScrollView === "function") {
        window.__twelveRefreshScrollView();
      }
    };
    if (typeof window.__twelveRunViewTransition === "function") {
      window.__twelveRunViewTransition(applyMode);
    } else {
      applyMode();
    }
    const hudNames = { ocr: "OCR", pdf: "PDF Scan", split: "Split View" };
    window.__twelveShowHud(hudNames[next] || next);
    return next;
  };
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const d = document.getElementById("peek-drawer");
    if (!d || !d.classList.contains("open")) return;
    if (e.key && e.key.toLowerCase() === "m") {
      e.preventDefault();
      e.stopPropagation();
      window.__twelveCycleViewMode();
    }
  }, true);
  window.__twelveGetViewMode = function() { return typeof viewMode === "string" ? viewMode : "ocr"; };
  window.__twelveSetViewMode = function(nextMode) {
    if (!["ocr", "pdf", "split"].includes(nextMode)) return;
    viewMode = nextMode;
    try { localStorage.setItem(VIEW_MODE_KEY, viewMode); } catch (_e) {}
    if (typeof applyViewModeLayout === "function") applyViewModeLayout();
    else if (typeof syncViewModeUi === "function") syncViewModeUi();
    if (viewMode !== "ocr" && typeof renderActivePdf === "function") renderActivePdf();
    if (typeof window.__twelveRefreshScrollView === "function") window.__twelveRefreshScrollView();
  };
  window.__twelveIsSpread = function() { return Boolean(typeof isSpread !== "undefined" && isSpread); };
  window.__twelveGetPdfScale = function() { return typeof pdfScale === "number" ? pdfScale : 1.35; };
  window.__twelveAdjustScrollZoom = async function(action, p, slotWidthPx) {
    if (typeof pdfScale !== "number") return;
    if (action === "in") {
      fitWidthMode = false;
      try { localStorage.setItem("twelve_pdf_fit_width_v1", "0"); } catch (_e) {}
      if (typeof updateFitWidthBtn === "function") updateFitWidthBtn();
      pdfScale = Math.min(3.0, +(pdfScale + 0.2).toFixed(2));
    } else if (action === "out") {
      fitWidthMode = false;
      try { localStorage.setItem("twelve_pdf_fit_width_v1", "0"); } catch (_e) {}
      if (typeof updateFitWidthBtn === "function") updateFitWidthBtn();
      pdfScale = Math.max(0.5, +(pdfScale - 0.2).toFixed(2));
    } else if (action === "reset") {
      fitWidthMode = false;
      try { localStorage.setItem("twelve_pdf_fit_width_v1", "0"); } catch (_e) {}
      if (typeof updateFitWidthBtn === "function") updateFitWidthBtn();
      pdfScale = 1.35;
    } else if (action === "fit") {
      fitWidthMode = true;
      try { localStorage.setItem("twelve_pdf_fit_width_v1", "1"); } catch (_e) {}
      if (typeof updateFitWidthBtn === "function") updateFitWidthBtn();
      if (p && typeof computeFitWidthScale === "function") {
        try {
          const s = await computeFitWidthScale(p, false);
          if (s && s > 0) pdfScale = s;
        } catch (_e) {}
      }
    }
    try { localStorage.setItem(PDF_SCALE_KEY, String(pdfScale)); } catch (_e) {}
    saveReaderPdfState();
    if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round((pdfScale / 1.35) * 100)}%`;
      if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") window.__twelveSyncFloatingToolbarVisibility();
    return pdfScale;
  };

  function prefetchNeighborPdfPages(pdfjs, g, scaleVal, effectiveSpread) {
    if (typeof PAGE_BY_G === "undefined") return;
    const step = effectiveSpread ? 2 : 1;
    const targets = effectiveSpread
      ? [Number(g) + step, Number(g) + step + 1, Number(g) - step, Number(g) - step + 1]
      : [Number(g) + 1, Number(g) - 1];

    setTimeout(() => {
      for (const tg of targets) {
        const np = PAGE_BY_G.get(tg);
        if (np) renderPdfPageToCache(pdfjs, np, scaleVal).catch(() => {});
      }
    }, 80);
  }

  async function drawSinglePdfPage(pdfjs, p, canvasEl, scaleVal, seq) {
    const entry = await renderPdfPageToCache(pdfjs, p, scaleVal);
    if (!entry || seq !== renderSeq) return null;

    const ctx = canvasEl.getContext("2d");
    canvasEl.width = entry.canvas.width;
    canvasEl.height = entry.canvas.height;
    const useFit = fitWidthMode && !(isSpread && viewMode !== "split" && !(drawer && drawer.classList.contains("is-quick-peek")));
    canvasEl.classList.toggle("is-manual-zoom", !useFit);
    if (useFit) {
      canvasEl.style.width = "100%";
      canvasEl.style.maxWidth = "100%";
      canvasEl.style.flex = "0 0 auto";
      canvasEl.style.height = "auto";
    } else {
      const zoomPct = Math.round((scaleVal / 1.35) * 100);
      const isNarrow = window.innerWidth <= 900;
      if (isNarrow && zoomPct <= 100) {
        canvasEl.style.width = `${zoomPct}%`;
        canvasEl.style.maxWidth = "100%";
      } else {
        const cssW = Math.floor(entry.canvas.width / entry.dpr);
        canvasEl.style.width = `${cssW}px`;
        canvasEl.style.maxWidth = "none";
      }
      canvasEl.style.flex = "0 0 auto";
      canvasEl.style.height = "auto";
    }
    ctx.drawImage(entry.canvas, 0, 0);

    const hl = await highlightPdfSearchHits(entry.page, entry.viewport, ctx);
    return {
      pdfUrl: entry.pdfUrl,
      targetPageNum: entry.targetPageNum,
      numPages: entry.numPages,
      dpr: entry.dpr,
      hits: hl.hits,
      firstY: hl.firstY,
    };
  }

  const FLIP_ANIM_KEY = "twelve_peek_flip_anim_v1";
  const flipAnimBtn = document.getElementById("peek-flip-anim-btn");
  let flipAnimEnabled = (() => {
    try {
      const saved = localStorage.getItem(FLIP_ANIM_KEY);
      if (saved === "0") return false;
      if (saved === "1") return true;
    } catch (_) {}
    return !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  })();
  let lastRenderedFlipPage = null;

  function syncFlipAnimBtn() {
    if (!flipAnimBtn) return;
    flipAnimBtn.textContent = flipAnimEnabled ? "Page Flip: On" : "Page Flip: Off";
    flipAnimBtn.classList.toggle("is-starred", flipAnimEnabled);
  }
  syncFlipAnimBtn();
  if (flipAnimBtn) {
    flipAnimBtn.addEventListener("click", () => {
      flipAnimEnabled = !flipAnimEnabled;
      try { localStorage.setItem(FLIP_ANIM_KEY, flipAnimEnabled ? "1" : "0"); } catch (_) {}
      syncFlipAnimBtn();
    });
  }

  function triggerPageTurnOverlay(dir) {
    if (!pdfCanvasRow || !pdfCanvasEl || !pdfCanvasEl.width || !pdfCanvasEl.height) return;
    pdfCanvasRow.querySelectorAll(".twelve-page-turn-leaf, .twelve-page-turn-shadow, .twelve-page-turn-overlay").forEach(el => el.remove());

    const rowRect = pdfCanvasRow.getBoundingClientRect();
    const showSecond = pdfCanvas2El && pdfCanvas2El.style.display !== "none" && pdfCanvas2El.width > 0;

    // In 2-page spread mode, flip only the turning leaf anchored at the center spine.
    const srcCanvas = showSecond ? (dir === "next" ? pdfCanvas2El : pdfCanvasEl) : pdfCanvasEl;
    const srcRect = srcCanvas.getBoundingClientRect();
    const w = Math.round(srcRect.width);
    const h = Math.round(srcRect.height);
    if (w < 20 || h < 20 || rowRect.width < 20) return;

    const leftPx = Math.round(srcRect.left - rowRect.left + pdfCanvasRow.scrollLeft);
    const topPx = Math.round(srcRect.top - rowRect.top + pdfCanvasRow.scrollTop);

    // Cast shadow across the underlying page while the leaf swings away
    const shadow = document.createElement("div");
    shadow.className = `twelve-page-turn-shadow ${dir === "next" ? "is-next" : "is-prev"}`;
    shadow.style.left = `${leftPx}px`;
    shadow.style.top = `${topPx}px`;
    shadow.style.width = `${w}px`;
    shadow.style.height = `${h}px`;

    // Two-sided turning leaf
    const leaf = document.createElement("div");
    leaf.className = `twelve-page-turn-leaf ${dir === "next" ? "is-next" : "is-prev"}`;
    leaf.style.left = `${leftPx}px`;
    leaf.style.top = `${topPx}px`;
    leaf.style.width = `${w}px`;
    leaf.style.height = `${h}px`;

    const front = document.createElement("div");
    front.className = "twelve-page-turn-face twelve-page-turn-front";

    const snap = document.createElement("canvas");
    snap.width = srcCanvas.width;
    snap.height = srcCanvas.height;
    snap.style.width = "100%";
    snap.style.height = "100%";
    snap.style.display = "block";
    snap.getContext("2d").drawImage(srcCanvas, 0, 0);
    front.appendChild(snap);

    const back = document.createElement("div");
    back.className = "twelve-page-turn-face twelve-page-turn-back";

    leaf.appendChild(front);
    leaf.appendChild(back);
    pdfCanvasRow.appendChild(shadow);
    pdfCanvasRow.appendChild(leaf);

    const cleanup = () => {
      leaf.remove();
      shadow.remove();
    };
    leaf.addEventListener("animationend", cleanup, { once: true });
    setTimeout(cleanup, 620);
  }

  async function renderPdfScanForPage(g) {
    if (viewMode === "ocr" || !pdfCanvasEl || !pdfStatusEl || typeof PAGE_BY_G === "undefined") return;
    if (!(drawer && drawer.classList.contains("is-quick-peek")) && localStorage.getItem("twelve_peek_scroll_v1") === "1") return;
    const nextG = Number(g);
    const p1 = PAGE_BY_G.get(nextG);
    if (!p1) return;

    const isScrollMode = document.body.classList.contains("is-scroll-mode") || (typeof scrollMode !== "undefined" && scrollMode);
    if (
      flipAnimEnabled &&
      !isScrollMode &&
      lastRenderedFlipPage !== null &&
      nextG !== lastRenderedFlipPage &&
      Math.abs(nextG - lastRenderedFlipPage) <= 2
    ) {
      triggerPageTurnOverlay(nextG > lastRenderedFlipPage ? "next" : "prev");
    }
    lastRenderedFlipPage = nextG;

    const effectiveSpread = isSpread && !(drawer && drawer.classList.contains("is-quick-peek"));
    const p2 = effectiveSpread ? PAGE_BY_G.get(Number(g) + 1) : null;
    const seq = ++renderSeq;
    const isScrollModeActive = !(drawer && drawer.classList.contains("is-quick-peek")) && localStorage.getItem("twelve_peek_scroll_v1") === "1";
    if (!isScrollModeActive) cancelStaleRenderTasks(`${p1.g}:`);

    if (renderedCanvasG !== p1.g) {
      if (pdfCanvasEl) {
        const c1 = pdfCanvasEl.getContext("2d");
        if (c1) c1.clearRect(0, 0, pdfCanvasEl.width, pdfCanvasEl.height);
        pdfCanvasEl.style.opacity = "0.25";
      }
      if (pdfCanvas2El) {
        const c2 = pdfCanvas2El.getContext("2d");
        if (c2) c2.clearRect(0, 0, pdfCanvas2El.width, pdfCanvas2El.height);
        pdfCanvas2El.style.opacity = "0.25";
      }
    }

    pdfStatusEl.textContent = p2
      ? `Loading Vol ${p1.v} pp. ${p1.l}–${p2.l}...`
      : `Loading Vol ${p1.v} p. ${p1.l}...`;

    const sideBySideSpread = effectiveSpread && viewMode !== "split";
    let effectiveScale = sideBySideSpread ? +(pdfScale * 0.85).toFixed(2) : pdfScale;
    if (fitWidthMode) {
      try {
        effectiveScale = await computeFitWidthScale(p1, sideBySideSpread);
        if (seq !== renderSeq) return;
        pdfScale = sideBySideSpread ? +(effectiveScale / 0.85).toFixed(2) : effectiveScale;
      } catch (_e) {}
    }

    try {
      const pdfjs = await ensurePdfJs();
      if (seq !== renderSeq) return;

      const scrollTarget = pdfPaneEl && pdfPaneEl.scrollHeight > pdfPaneEl.clientHeight ? pdfPaneEl : peekBodyEl;
      const savedScrollTop = scrollTarget ? scrollTarget.scrollTop : 0;
      const pdfToolbarEl = pdfPaneEl ? pdfPaneEl.querySelector(".pdf-toolbar") : null;
      if (pdfToolbarEl && isFullPage && savedScrollTop > 24) {
        pdfToolbarEl.classList.add("is-autohide");
      }

      const [res1, res2] = await Promise.all([
        drawSinglePdfPage(pdfjs, p1, pdfCanvasEl, effectiveScale, seq),
        (p2 && pdfCanvas2El) ? drawSinglePdfPage(pdfjs, p2, pdfCanvas2El, effectiveScale, seq) : Promise.resolve(null),
      ]);
      if (!res1 || seq !== renderSeq) return;
      renderedCanvasG = p1.g;
      if (pdfCanvasEl) pdfCanvasEl.style.opacity = "1";
      if (pdfCanvas2El) pdfCanvas2El.style.opacity = "1";

      if (p2 && pdfCanvas2El) {
        if (viewMode === "split") {
          if (pdfCanvasRow) {
            pdfCanvasRow.style.display = "flex";
            pdfCanvasRow.style.flexDirection = "column";
            pdfCanvasRow.style.alignSelf = "stretch";
            pdfCanvasRow.style.width = "100%";
            pdfCanvasRow.style.gridTemplateColumns = "";
            pdfCanvasRow.style.gap = "16px";
            pdfCanvasRow.style.alignItems = fitWidthMode ? "stretch" : "flex-start";
            pdfCanvasRow.style.justifyContent = "flex-start";
          }
          pdfCanvasEl.style.maxWidth = "100%";
          pdfCanvasEl.style.justifySelf = "";
          pdfCanvas2El.style.maxWidth = "100%";
          pdfCanvas2El.style.justifySelf = "";
        } else {
          if (pdfCanvasRow) {
            pdfCanvasRow.style.display = "grid";
            pdfCanvasRow.style.flexDirection = "";
            pdfCanvasRow.style.gridTemplateColumns = "minmax(0,1fr) minmax(0,1fr)";
            pdfCanvasRow.style.gap = "14px";
            pdfCanvasRow.style.alignItems = "start";
            pdfCanvasRow.style.justifyContent = "center";
          }
          pdfCanvasEl.style.maxWidth = "100%";
          pdfCanvasEl.style.justifySelf = "end";
          pdfCanvas2El.style.maxWidth = "100%";
          pdfCanvas2El.style.justifySelf = "start";
        }
        pdfCanvas2El.style.display = "block";
      } else {
        if (pdfPaneEl) {
          pdfPaneEl.style.alignItems = fitWidthMode ? "stretch" : "center";
          pdfPaneEl.style.width = "100%";
        }
        if (pdfCanvasRow) {
          pdfCanvasRow.style.display = "flex";
          pdfCanvasRow.style.flexDirection = "row";
          pdfCanvasRow.style.alignSelf = "stretch";
          pdfCanvasRow.style.width = "100%";
          pdfCanvasRow.style.gridTemplateColumns = "";
          pdfCanvasRow.style.justifyContent = "center";
        }
        if (pdfCanvasEl) pdfCanvasEl.style.justifySelf = "";
        if (pdfCanvas2El) pdfCanvas2El.style.justifySelf = "";
        if (pdfCanvas2El) pdfCanvas2El.style.display = "none";
      }

      let totalHits = (res1.hits || 0) + ((res2 && res2.hits) || 0);
      const hitTag = totalHits ? ` · ${totalHits} hit${totalHits === 1 ? "" : "s"}` : "";
      if (p2 && pdfCanvas2El) {
        pdfStatusEl.textContent = `Vol ${p1.v} p. ${p1.l} + Vol ${p2.v} p. ${p2.l} (2-Page Spread)${hitTag}`;
      } else {
        const _ptInfo = window.formatSplitPartLabel ? window.formatSplitPartLabel(p1, { mode: "compact" }) : null; const _ptPrefix = (_ptInfo && _ptInfo.ptTag) ? `${_ptInfo.ptTag} \u00b7 ` : ""; pdfStatusEl.textContent = `Vol ${p1.v} p. ${p1.l} (${_ptPrefix}p. ${res1.targetPageNum}/${res1.numPages})${hitTag}`;
      }

      if (res1.firstY !== null && pdfPaneEl) {
        const cssY = (res1.firstY / res1.dpr) + pdfCanvasEl.offsetTop;
        if (scrollTarget) {
          scrollTarget.scrollTo({ top: Math.max(0, cssY - 110), behavior: "smooth" });
        }
      } else if (scrollTarget && savedScrollTop > 0) {
        scrollTarget.scrollTop = savedScrollTop;
      }
      if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round((pdfScale / 1.35) * 100)}%`;
      prefetchNeighborPdfPages(pdfjs, g, effectiveScale, effectiveSpread);
    } catch (err) {
      if (seq !== renderSeq) return;
      const prefix = document.body.dataset.baseUrl || "";
      const relPath = p1.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
      const pdfUrl = `${prefix}${encodeURI(relPath)}`;
      pdfDocCache.delete(withPdfVersion(pdfUrl));
      if (pdfCanvasEl) pdfCanvasEl.style.opacity = "1";
      if (pdfCanvas2El) pdfCanvas2El.style.opacity = "1";
      pdfStatusEl.innerHTML = `PDF load stalled (<button type="button" id="pdf-retry-btn" style="background:none;border:none;padding:0;color:var(--gold-soft);text-decoration:underline;cursor:pointer;font:inherit;">Retry</button> · <a style="color:#8ab4f8;" href="${pdfUrl}#page=${p1.sp || 1}" target="_blank">open PDF</a>)`;
      const retryBtn = document.getElementById("pdf-retry-btn");
      if (retryBtn) retryBtn.addEventListener("click", () => renderPdfScanForPage(p1.g));
    }
  }

  if (viewModeBtn) {
    // Hide standalone Mode: Flip/Scroll button while keeping it in the DOM for 'c' and hooks
    const standaloneScrollBtn = document.getElementById("peek-scroll-btn");
    if (standaloneScrollBtn) standaloneScrollBtn.style.display = "none";

    let viewMenuEl = document.getElementById("peek-view-menu");
    if (!viewMenuEl) {
      viewMenuEl = document.createElement("div");
      viewMenuEl.id = "peek-view-menu";
      viewMenuEl.className = "peek-saved-menu";
      viewMenuEl.setAttribute("role", "menu");
      viewMenuEl.style.cssText = "display:none;position:fixed;right:auto;width:210px;min-width:190px;padding:8px;background:rgba(18,22,29,0.98);border:1px solid rgba(212,175,55,0.38);border-radius:10px;box-shadow:0 14px 34px rgba(0,0,0,0.65);z-index:2147483646;flex-direction:column;gap:5px;";
      document.body.appendChild(viewMenuEl);
    }

    function closeViewMenu() {
      viewMenuEl.style.display = "none";
      viewMenuEl.classList.remove("open");
      viewModeBtn.setAttribute("aria-expanded", "false");
    }

    function renderViewMenu() {
      const isScroll = typeof window.__twelveIsScrollMode === "function" && window.__twelveIsScrollMode();
      const itemBtn = (attr, val, label, active) =>
        `<button type="button" class="btn-card-act${active ? " is-starred" : ""}" data-${attr}="${val}" style="width:100%;text-align:left;padding:5px 9px;font-size:0.78rem;display:flex;justify-content:space-between;align-items:center;"><span>${label}</span><span>${active ? "&#10003;" : ""}</span></button>`;

      viewMenuEl.innerHTML = `
        <div style="font-size:0.68rem;text-transform:uppercase;letter-spacing:0.06em;color:#a8a29e;margin:2px 2px 5px;">Layout</div>
        <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);">
          ${itemBtn("set-view-mode", "ocr", "OCR Text", viewMode === "ocr")}
          ${itemBtn("set-view-mode", "pdf", "PDF Scan", viewMode === "pdf")}
          ${itemBtn("set-view-mode", "split", "Split View", viewMode === "split")}
        </div>
        <div style="font-size:0.68rem;text-transform:uppercase;letter-spacing:0.06em;color:#a8a29e;margin:2px 2px 5px;">Navigation</div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          ${itemBtn("set-nav-mode", "flip", "Flip Pages", !isScroll)}
          ${itemBtn("set-nav-mode", "scroll", "Continuous Scroll", isScroll)}
        </div>
      `;
    }

    viewModeBtn.setAttribute("aria-expanded", "false");
    viewModeBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const isOpen = viewMenuEl.classList.contains("open");
      if (isOpen) {
        closeViewMenu();
        return;
      }
      renderViewMenu();
      const r = viewModeBtn.getBoundingClientRect();
      const menuW = 210;
      const clampedLeft = Math.max(10, Math.min(Math.round(r.left), window.innerWidth - menuW - 10));
      viewMenuEl.style.top = Math.round(r.bottom + 6) + "px";
      viewMenuEl.style.left = clampedLeft + "px";
      viewMenuEl.style.display = "flex";
      viewMenuEl.classList.add("open");
      viewModeBtn.setAttribute("aria-expanded", "true");
    });

    viewMenuEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const vBtn = ev.target && ev.target.closest && ev.target.closest("[data-set-view-mode]");
      if (vBtn) {
        viewMode = vBtn.getAttribute("data-set-view-mode") || "ocr";
        try { localStorage.setItem(VIEW_MODE_KEY, viewMode); } catch (_e) {}
        applyViewModeLayout();
        const inScroll = !(drawer && drawer.classList.contains("is-quick-peek")) && localStorage.getItem("twelve_peek_scroll_v1") === "1";
        if (!inScroll && window.Twelve && window.Twelve.activePeekPage) renderPdfScanForPage(window.Twelve.activePeekPage);
        if (typeof window.__twelveRefreshScrollView === "function") window.__twelveRefreshScrollView();
        closeViewMenu();
        return;
      }
      const nBtn = ev.target && ev.target.closest && ev.target.closest("[data-set-nav-mode]");
      if (nBtn) {
        const wantScroll = nBtn.getAttribute("data-set-nav-mode") === "scroll";
        const isScroll = typeof window.__twelveIsScrollMode === "function" && window.__twelveIsScrollMode();
        if (wantScroll !== isScroll) {
          const src = document.getElementById("peek-scroll-btn");
          if (src) src.click();
        }
        closeViewMenu();
      }
    });

    document.addEventListener("click", (ev) => {
      if (!viewMenuEl.classList.contains("open")) return;
      if (viewMenuEl.contains(ev.target) || viewModeBtn.contains(ev.target)) return;
      closeViewMenu();
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && viewMenuEl.classList.contains("open")) closeViewMenu();
    });
  }

  if (zoomInBtn) zoomInBtn.addEventListener("click", () => {
    fitWidthMode = false;
    pdfScale = Math.min(3.0, +(pdfScale + 0.2).toFixed(2));
    saveReaderPdfState();
    updateFitWidthBtn();
    if ((window.Twelve && window.Twelve.activePeekPage)) renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage));
  });
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => {
    fitWidthMode = false;
    pdfScale = Math.max(0.6, +(pdfScale - 0.2).toFixed(2));
    saveReaderPdfState();
    updateFitWidthBtn();
    if ((window.Twelve && window.Twelve.activePeekPage)) renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage));
  });
  if (zoomResetBtn) zoomResetBtn.addEventListener("click", () => {
    fitWidthMode = false;
    pdfScale = 1.35;
    saveReaderPdfState();
    updateFitWidthBtn();
    if ((window.Twelve && window.Twelve.activePeekPage)) renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage));
  });
  if (fitWidthBtn) fitWidthBtn.addEventListener("click", () => {
    fitWidthMode = !fitWidthMode;
    saveReaderPdfState();
    updateFitWidthBtn();
    if ((window.Twelve && window.Twelve.activePeekPage)) renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage));
  });
  let fitResizeTimer = null;
  window.addEventListener("resize", () => {
    if (!fitWidthMode || !(window.Twelve && window.Twelve.activePeekPage) || viewMode === "ocr") return;
    clearTimeout(fitResizeTimer);
    fitResizeTimer = setTimeout(() => renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage)), 140);
  });

  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
    if (isQuickPeekDrawer()) {
      if (!fitWidthMode) {
        fitWidthMode = true;
        updateFitWidthBtn();
      }
    } else {
      const savedReader = loadReaderPdfState();
      if (savedReader) {
        fitWidthMode = savedReader.fitWidth;
        if (!fitWidthMode) pdfScale = savedReader.scale;
        updateFitWidthBtn();
      }
    }
    applyViewModeLayout();
    renderCompanionOcrPage(g);
    renderPdfScanForPage(g);
    if (drawer && drawer.classList.contains("is-quick-peek") && fitWidthMode && viewMode !== "ocr") {
      setTimeout(() => {
        if (drawer && drawer.classList.contains("is-quick-peek") && fitWidthMode && (window.Twelve && window.Twelve.activePeekPage) === g) {
          renderPdfScanForPage(g);
        }
      }, 240);
    }
  });

  const peekPrevBtn = document.getElementById("peek-prev-btn");
  const peekNextBtn = document.getElementById("peek-next-btn");


  // --- H. Scan Dark-Mode Inversion & High-Contrast Filter ('i') ---
  const SCAN_FILTER_KEY = "twelve_scan_filter_v1";
  const scanFilterBtn = document.getElementById("peek-scan-filter-btn");
  const SCAN_MODES = [
    { id: "paper", label: "Scan: Paper", css: "brightness(0.93) sepia(0.11) contrast(0.97)" },
    { id: "normal", label: "Scan: Normal", css: "none" },
    { id: "dark", label: "Scan: Dark", css: "invert(0.92) hue-rotate(180deg) contrast(1.18) brightness(0.96)" },
    { id: "contrast", label: "Scan: Crisp", css: "contrast(1.32) brightness(0.98)" }
  ];
  let scanModeIdx = 0;
  try {
    const savedId = localStorage.getItem(SCAN_FILTER_KEY);
    const foundIdx = SCAN_MODES.findIndex(m => m.id === savedId);
    if (foundIdx >= 0) scanModeIdx = foundIdx;
  } catch (_e) {}

  function applyScanFilter() {
    const mode = SCAN_MODES[scanModeIdx] || SCAN_MODES[0];
    ["peek-pdf-canvas", "peek-pdf-canvas-2"].forEach(cid => {
      const c = document.getElementById(cid);
      if (c) c.style.filter = mode.css;
    });
    window.__twelveCurrentScanFilterCss = mode.css;
    document.querySelectorAll("#twelve-scroll-stream .scroll-pdf-slot canvas").forEach((c) => {
      c.style.filter = mode.css;
    });
    if (scanFilterBtn) {
      scanFilterBtn.textContent = mode.label;
      scanFilterBtn.classList.toggle("is-starred", mode.id !== "normal");
    }
  }
  applyScanFilter();

  if (scanFilterBtn) {
    scanFilterBtn.addEventListener("click", () => {
      scanModeIdx = (scanModeIdx + 1) % SCAN_MODES.length;
      try { localStorage.setItem(SCAN_FILTER_KEY, SCAN_MODES[scanModeIdx].id); } catch (_e) {}
      applyScanFilter();
    });
  }

  if (window.Twelve) {
    window.Twelve.applyViewModeLayout = applyViewModeLayout;
  }
})();
