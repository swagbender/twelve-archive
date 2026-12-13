(function initCodexWorkstation() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;
  const PREFIX = document.body.dataset.baseUrl || "";
  const qEl = document.getElementById("q");

  // --- 1. Persistent Bookmarks / Favorites (localStorage) ---
  const STORAGE_KEY = "twelve_codex_bookmarks_v1";
  let starredSet = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (Array.isArray(raw)) starredSet = new Set(raw.map(Number).filter(Boolean));
  } catch (_e) {}

  function saveStars() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(starredSet).sort((a, b) => a - b)));
    } catch (_e) {}
  }

  window.isPageStarred = function(g) {
    return starredSet.has(Number(g));
  };

  function syncStarButtons(g) {
    const active = starredSet.has(Number(g));
    document.querySelectorAll(`[data-star-g="${g}"]`).forEach(btn => {
      btn.classList.toggle("is-starred", active);
      btn.innerHTML = active ? "&#9733; Saved" : "&#9734; Save";
    });
    const peekStar = document.getElementById("peek-star-btn");
    if (peekStar && Number(peekStar.dataset.g) === Number(g)) {
      peekStar.classList.toggle("is-starred", active);
      peekStar.innerHTML = active ? "&#9733; Saved" : "&#9734; Save";
    }
  }

  function renderBookmarksDrawer() {
    const drawer = document.getElementById("bookmarks-drawer");
    const summary = document.getElementById("bookmarks-summary");
    const list = document.getElementById("bookmarks-list");
    if (!drawer || !summary || !list) return;
    const items = Array.from(starredSet).map(g => PAGE_BY_G.get(g)).filter(Boolean);
    if (!items.length) {
      drawer.style.display = "none";
      return;
    }
    drawer.style.display = "block";
    summary.textContent = `Saved Passages (${items.length})`;
    list.innerHTML = items.map(p => {
      const preview = (p.x || "").replace(new RegExp("\\s+", "g"), " ").trim().slice(0, 95);
      return `
        <div class="bm-item">
          <div style="min-width:0;">
            <div class="bm-meta">Page ${p.g.toLocaleString()} &bull; Vol ${p.v} (p. ${p.l}) &bull; ${esc(p.d)}</div>
            <div class="bm-snippet">${esc(preview)}${preview.length >= 95 ? "..." : ""}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button type="button" class="btn-card-act" onclick="openPeekDrawer(${p.g})">Peek</button>
            <button type="button" class="btn-card-act is-starred" onclick="toggleStarPage(${p.g})">Remove</button>
          </div>
        </div>
      `;
    }).join("");
  }

  window.toggleStarPage = function(g) {
    const numG = Number(g);
    if (starredSet.has(numG)) starredSet.delete(numG);
    else starredSet.add(numG);
    saveStars();
    syncStarButtons(numG);
    renderBookmarksDrawer();
  };

  renderBookmarksDrawer();

  // --- 2. "Trending in Results" Entity Pulse ---
  const pulseBox = document.getElementById("entity-pulse-box");
  const STOP_WORDS = new Set([
    "The","And","For","That","This","With","From","Have","Were","Been","They","Their","What","When","Where","Which",
    "There","These","Those","Into","About","After","Before","Over","Under","Again","Further","Then","Once","Here",
    "Why","How","All","Any","Both","Each","Few","More","Most","Other","Some","Such","Only","Own","Same","Than",
    "Too","Very","Can","Will","Just","Should","Now","Volume","Page","Book","Remembrance","Monday","Tuesday",
    "Wednesday","Thursday","Friday","Saturday","Sunday","January","February","March","April","May","June","July",
    "August","September","October","November","December"
  ]);

  window.updateEntityPulse = function(hits, activeTerm) {
    if (!pulseBox) return;
    if (!hits || hits.length < 2) {
      pulseBox.style.display = "none";
      pulseBox.innerHTML = "";
      return;
    }
    const counts = new Map();
    const activeLower = (activeTerm || "").toLowerCase();
    const capRe = new RegExp("\\b([A-Z][a-z]{2,}(?:\\s+[A-Z][a-z]{2,})?)\\b", "g");
    const sample = hits.slice(0, 250);
    for (const item of sample) {
      const seenOnPage = new Set();
      const matches = (item.p.x || "").match(capRe) || [];
      for (const raw of matches) {
        const clean = raw.trim();
        if (clean.length < 3 || STOP_WORDS.has(clean)) continue;
        if (activeLower && activeLower.includes(clean.toLowerCase())) continue;
        seenOnPage.add(clean);
      }
      for (const ent of seenOnPage) {
        counts.set(ent, (counts.get(ent) || 0) + 1);
      }
    }
    const top = Array.from(counts.entries())
      .filter(([_k, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    if (!top.length) {
      pulseBox.style.display = "none";
      pulseBox.innerHTML = "";
      return;
    }
    pulseBox.style.display = "flex";
    pulseBox.innerHTML = `<span class="entity-pulse-lbl">Trending in Results:</span>` +
      top.map(([ent, c]) => `<button type="button" class="entity-pill" data-ent="${esc(ent)}">${esc(ent)}<span>${c}</span></button>`).join("");

    pulseBox.querySelectorAll(".entity-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        const ent = btn.dataset.ent || "";
        const cur = qEl.value.trim();
        qEl.value = cur ? `${cur} ${ent}` : ent;
        runSearch();
      });
    });
  };

  // --- 3. Quick-Peek Side Drawer (Prev / Next + Full Text) ---
  const backdrop = document.getElementById("peek-backdrop");
  const drawer = document.getElementById("peek-drawer");
  const peekTitle = document.getElementById("peek-title");
  const peekSub = document.getElementById("peek-sub");
  const peekPre = document.getElementById("peek-pre");
  const peekPos = document.getElementById("peek-pos");
  const prevBtn = document.getElementById("peek-prev-btn");
  const nextBtn = document.getElementById("peek-next-btn");
  const closeBtn = document.getElementById("peek-close-btn");
  const starBtn = document.getElementById("peek-star-btn");
  let currentPeekG = null;
  window.__twelveDrawerMode = "peek"; // "peek" (lightweight preview) | "reader" (full Codex Reader)

  function syncDrawerModeUi() {
    const mode = window.__twelveDrawerMode === "reader" ? "reader" : "peek";
    const isReader = mode === "reader";
    if (drawer) {
      drawer.classList.toggle("is-reader-mode", isReader);
      drawer.classList.toggle("is-quick-peek", !isReader);
      if (isReader) {
        drawer.classList.add("is-fullpage");
      } else {
        drawer.classList.remove("is-fullpage");
        drawer.classList.remove("is-split-wide");
        drawer.classList.remove("is-zen");
      }
    }
    if (document.body) {
      document.body.classList.toggle("has-quick-peek", !isReader);
    }

    const badgeEl = document.getElementById("peek-mode-badge");
    if (badgeEl) badgeEl.textContent = isReader ? "Codex Reader" : "Quick Peek";
    if (closeBtn) {
      closeBtn.innerHTML = isReader ? "&larr; Back to Search" : "&times; Close";
    }
    const notesPanelEl = document.getElementById("page-notes-panel");
    if (!isReader && notesPanelEl) notesPanelEl.classList.remove("open");
    if (typeof window.__twelveOnDrawerModeChange === "function") {
      window.__twelveOnDrawerModeChange();
    }
  }

  window.openCodexReader = function(g, scrollTop = 0) {
    const st = (window.Twelve && typeof window.Twelve.loadReaderState === "function") ? window.Twelve.loadReaderState() : {};
    const targetG = Number(g) || (st.last && st.last.g) || 1;
    window.__twelveDrawerMode = "reader";
    if (typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(targetG);
    }
    const bodyEl = document.getElementById("peek-body");
    if (bodyEl && scrollTop > 0) {
      setTimeout(() => { bodyEl.scrollTop = scrollTop; }, 35);
    }
  };

  window.openPeekDrawer = function(g) {
    const p = PAGE_BY_G.get(Number(g));
    if (!p || !drawer || !backdrop) return;
    window.dispatchEvent(new CustomEvent("twelve:beforepagechange", { detail: { g: p.g, page: p } }));
    currentPeekG = p.g;
    window.Twelve = window.Twelve || {};
    window.Twelve.activePeekPage = p.g;
    if (typeof window.__twelveRenderScriptureForPage === "function") {
      window.__twelveRenderScriptureForPage(currentPeekG);
    }
    const titleVolTot = getVolTotal(p.v);
    peekTitle.textContent = `Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} — Vol ${p.v} (p. ${p.l}${titleVolTot ? ` of ${titleVolTot.toLocaleString()}` : ""})`;
    const splitHref = `${PREFIX}${encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}#page=${p.sp}`;
    const fullHref = p.vf ? `${PREFIX}${encodeURI(p.vf)}#page=${p.l}` : "";
    const backStack = window.__twelveJumpBackStack || (window.__twelveJumpBackStack = []);
    const backG = backStack.length ? backStack[backStack.length - 1] : null;
    const backPage = backG ? PAGE_BY_G.get(Number(backG)) : null;
    const backBtnHtml = backPage
      ? `<button type="button" id="peek-jump-back-btn" class="btn-card-act is-starred" style="padding:1px 8px;font-size:0.68rem;" title="Return to where you jumped from">&larr; Back to Vol ${backPage.v} p. ${backPage.l}</button>`
      : "";

    const relChips = Array.isArray(p.rel) && p.rel.length
      ? p.rel.map(item => {
          const rg = Array.isArray(item) ? item[0] : item;
          const kws = Array.isArray(item) && Array.isArray(item[1]) ? item[1] : [];
          const rp = PAGE_BY_G.get(Number(rg));
          if (!rp) return "";
          const reason = kws.length ? ` &middot; <span style="color:var(--gold-soft);">${esc(kws.join(", "))}</span>` : "";
          return `<button type="button" class="btn-card-act" data-rel-g="${rp.g}" style="padding:1px 7px;font-size:0.68rem;" title="${esc(rp.d)}${kws.length ? " — Shared terms: " + esc(kws.join(", ")) : ""}">Vol ${rp.v} p. ${rp.l}${reason}</button>`;
        }).join("")
      : "";

    const scanNotes = window.__twelveScanNotes || (window.__twelveScanNotes = {
      204: "Bottom-right margin text covered by page stamp: “\u2192 universe”."
    });
    const scanNoteHtml = scanNotes[p.g]
      ? `<div style="width:100%;margin-top:4px;padding:4px 9px;border:1px solid rgba(212,175,55,0.22);border-radius:7px;background:rgba(212,175,55,0.05);font-size:0.72rem;color:var(--gold-soft);"><strong style="font-weight:600;">Scan Note:</strong> <span style="color:var(--muted);">${esc(scanNotes[p.g])}</span></div>`
      : "";

    const earlyBannerHtml = (p.g >= 1 && p.g <= 282 && !window.__twelveDismissEarlyBanner)
      ? `<div id="peek-early-banner" style="width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:5px;padding:5px 9px;border:1px solid rgba(212,175,55,0.25);border-radius:8px;background:rgba(212,175,55,0.06);font-size:0.73rem;color:var(--muted);">
          <span><strong style="color:var(--gold-soft);">Early fragments (pp. 1–282)</strong> &middot; Cohesive writing begins around <button type="button" id="peek-jump-283-btn" style="background:none;border:none;padding:0;color:var(--gold-soft);font:inherit;font-weight:600;text-decoration:underline;text-underline-offset:2px;cursor:pointer;">Page 283 &rarr;</button></span>
          <button type="button" id="peek-dismiss-early-btn" aria-label="Dismiss note" title="Dismiss" style="background:none;border:none;padding:0 4px;color:var(--muted);font-size:0.85rem;line-height:1;cursor:pointer;">&times;</button>
        </div>`
      : "";

    const extraBar = (backBtnHtml || relChips || scanNoteHtml || earlyBannerHtml)
      ? `<div style="width:100%;display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px;padding-top:5px;border-top:1px solid rgba(255,255,255,0.07);">
          ${backBtnHtml}
          ${relChips ? `<span style="color:var(--muted);font-size:0.7rem;">Related:</span>${relChips}` : ""}
          ${scanNoteHtml}
          ${earlyBannerHtml}
        </div>`
      : "";

    peekSub.innerHTML = `
      <span>${esc(p.d)}</span>
      <span>
        <a style="color:#8ab4f8;text-decoration:none;" href="${splitHref}" title="${esc(window.formatSplitPartLabel(p).title)}" target="_blank">${esc(window.formatSplitPartLabel(p).label)}</a>
        ${fullHref ? ` &bull; <a style="color:#81c995;text-decoration:none;" href="${fullHref}" target="_blank">Full Vol ${p.v}</a>` : ""}
      </span>
      ${extraBar}
    `;
    const jump283Btn = document.getElementById("peek-jump-283-btn");
    if (jump283Btn) {
      jump283Btn.addEventListener("click", () => {
        if (typeof window.openPeekDrawer === "function") window.openPeekDrawer(283);
      });
    }
    const dismissEarlyBtn = document.getElementById("peek-dismiss-early-btn");
    if (dismissEarlyBtn) {
      dismissEarlyBtn.addEventListener("click", () => {
        window.__twelveDismissEarlyBanner = true;
        const b = document.getElementById("peek-early-banner");
        if (b) b.remove();
      });
    }
    const jumpBackBtn = document.getElementById("peek-jump-back-btn");
    if (jumpBackBtn) {
      jumpBackBtn.addEventListener("click", () => {
        const prevG = backStack.pop();
        if (prevG && typeof window.openPeekDrawer === "function") {
          window.__twelveSuppressPush = true;
          try { window.openPeekDrawer(prevG); } finally { window.__twelveSuppressPush = false; }
        }
      });
    }
    peekSub.querySelectorAll("[data-rel-g]").forEach(btn => {
      btn.addEventListener("click", () => {
        const targetG = Number(btn.dataset.relG);
        if (targetG && typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(targetG);
        }
      });
    });
    const term = window.__twelveSuppressHighlight ? "" : (qEl.value || "").trim();
    const re = term.length >= 2 ? new RegExp('(' + escRe(term) + ')', 'gi') : null;
  function getVolTotal(v) {
    if (typeof PAGES === "undefined" || !Array.isArray(PAGES)) return null;
    window.Twelve = window.Twelve || {};
    if (!window.Twelve._volTotals) {
      const m = new Map();
      for (const item of PAGES) {
        const key = String(item.v);
        const lNum = Number(item.l) || 0;
        const prev = m.get(key) || 0;
        m.set(key, Math.max(prev + 1, lNum));
      }
      window.Twelve._volTotals = m;
    }
    return window.Twelve._volTotals.get(String(v)) || null;
  }
    const volTot3 = getVolTotal(p.v);
    const volTotStr3 = volTot3 ? ` of ${volTot3.toLocaleString()}` : "";
    const pageHeader = `— Vol ${p.v} p. ${p.l}${volTotStr3} (Global #${p.g.toLocaleString()}) —\n\n`;
    const pageFooter = `\n\n— Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} —`;
    const displayTxt = window.formatOcrForDisplay ? window.formatOcrForDisplay(p.x) : p.x;
    peekPre.innerHTML = esc(pageHeader) + (re ? esc(displayTxt).replace(re, '<mark>$1</mark>') : esc(displayTxt)) + esc(pageFooter);
    peekPos.textContent = `${p.g.toLocaleString()} / ${p.t.toLocaleString()}`;
    if (prevBtn) prevBtn.disabled = !PAGE_BY_G.has(p.g - 1);
    if (nextBtn) nextBtn.disabled = !PAGE_BY_G.has(p.g + 1);
    if (starBtn) {
      starBtn.dataset.g = String(p.g);
      syncStarButtons(p.g);
    }
    syncDrawerModeUi();
    backdrop.classList.add("open");
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
      window.__twelveSyncFloatingToolbarVisibility();
    }
    const bodyEl = document.getElementById("peek-body");
    if (bodyEl) bodyEl.scrollTop = 0;
    window.dispatchEvent(new CustomEvent("twelve:pagechange", { detail: { g: p.g, page: p } }));
  };

  function closePeekDrawer() {
    if (!drawer || !backdrop) return;
    backdrop.classList.remove("open");
    drawer.classList.remove("open");
    drawer.classList.remove("is-fullpage");
    drawer.classList.remove("is-zen");
    drawer.classList.remove("is-quick-peek");
    drawer.classList.remove("is-reader-mode");
    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
      window.__twelveSyncFloatingToolbarVisibility();
    }
    if (document.body) document.body.classList.remove("has-quick-peek");
    drawer.setAttribute("aria-hidden", "true");
    currentPeekG = null;
    if (window.Twelve) window.Twelve.activePeekPage = null;
    window.__twelveDrawerMode = "peek";
    if (typeof window.__twelveOnDrawerModeChange === "function") {
      window.__twelveOnDrawerModeChange();
    }
  }

  const openReaderFromPeekBtn = document.getElementById("peek-open-reader-btn");
  if (openReaderFromPeekBtn) {
    openReaderFromPeekBtn.addEventListener("click", () => {
      const targetG = currentPeekG || (window.Twelve && window.Twelve.activePeekPage) || 1;
      window.openCodexReader(targetG, 0);
    });
  }

  if (backdrop) backdrop.addEventListener("click", closePeekDrawer);

  // Close Quick-Peek when clicking outside #peek-drawer on desktop (while allowing Peek buttons to switch pages)
  document.addEventListener("click", (e) => {
    if (!drawer || !drawer.classList.contains("open")) return;
    if (window.__twelveDrawerMode !== "peek") return;
    const target = e.target;
    if (!target || drawer.contains(target)) return;
    if (target.closest("[onclick*='openPeekDrawer'], [data-peek-g], #twelve-dict-modal, #twelve-scripture-reader, #twelve-shortcut-modal, #twelve-goto-modal, #twelve-enigram-modal")) return;
    closePeekDrawer();
  });
  if (closeBtn) closeBtn.addEventListener("click", closePeekDrawer);
  if (prevBtn) prevBtn.addEventListener("click", () => {
    if (currentPeekG && PAGE_BY_G.has(currentPeekG - 1)) openPeekDrawer(currentPeekG - 1);
  });
  if (nextBtn) nextBtn.addEventListener("click", () => {
    if (currentPeekG && PAGE_BY_G.has(currentPeekG + 1)) openPeekDrawer(currentPeekG + 1);
  });
  if (starBtn) starBtn.addEventListener("click", () => {
    if (currentPeekG) toggleStarPage(currentPeekG);
  });

  // --- Copy Citation helper ---
  function formatCitation(p) {
    const dtText = (typeof window.formatPageDateDisplay === "function" && window.formatPageDateDisplay(p).text) || p.d;
    return `Twelve — Vol ${p.v}, p. ${p.l} (Global p. ${p.g.toLocaleString()}, ${dtText})`;
  }

  window.copyPageCitation = function(g, btnEl) {
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    navigator.clipboard.writeText(formatCitation(p)).then(() => {
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = "Copied!";
        setTimeout(() => { btnEl.textContent = orig; }, 1200);
      }
    });
  };

  const peekCiteBtn = document.getElementById("peek-cite-btn");
  if (peekCiteBtn) peekCiteBtn.addEventListener("click", () => {
    if (currentPeekG) window.copyPageCitation(currentPeekG, peekCiteBtn);
  });

  // --- Bookmarks Export / Import JSON ---
  const bmExportBtn = document.getElementById("bm-export-btn");
  const bmImportBtn = document.getElementById("bm-import-btn");
  const bmImportFile = document.getElementById("bm-import-file");

  if (bmExportBtn) bmExportBtn.addEventListener("click", () => {
    const payload = JSON.stringify({
      archive: "Twelve",
      exported_at: new Date().toISOString(),
      pages: Array.from(starredSet).sort((a, b) => a - b)
    }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "twelve-bookmarks.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  if (bmImportBtn && bmImportFile) {
    bmImportBtn.addEventListener("click", () => bmImportFile.click());
    bmImportFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.pages) ? parsed.pages : []);
          for (const num of arr) {
            const n = Number(num);
            if (PAGE_BY_G.has(n)) starredSet.add(n);
          }
          saveStars();
          renderBookmarksDrawer();
          if (currentPeekG) syncStarButtons(currentPeekG);
        } catch (_err) {
          alert("Invalid bookmarks JSON file.");
        }
      };
      reader.readAsText(file);
      bmImportFile.value = "";
    });
  }

  // --- In-Drawer "Fix OCR" Queue & Rule Generator ---
  const QUEUE_KEY = "twelve_ocr_fix_queue_v1";
  const fixToggleBtn = document.getElementById("peek-fix-toggle-btn");
  const fixPanel = document.getElementById("ocr-fix-panel");
  const fixBadEl = document.getElementById("ocr-fix-bad");
  const fixGoodEl = document.getElementById("ocr-fix-good");
  const fixAddQueueBtn = document.getElementById("ocr-fix-add-queue");
  const fixCopyCmdBtn = document.getElementById("ocr-fix-copy-cmd");
  const fixCopyVlmBtn = document.getElementById("ocr-fix-copy-vlm");
  const fixCopyJsonBtn = document.getElementById("ocr-fix-copy-json");
  const fixStatusEl = document.getElementById("ocr-fix-status");
  const queueBoxEl = document.getElementById("ocr-queue-box");
  const queueCountEl = document.getElementById("ocr-queue-count");
  const queueCopyBatchBtn = document.getElementById("ocr-queue-copy-batch");
  const queueClearBtn = document.getElementById("ocr-queue-clear");
  const queueListEl = document.getElementById("ocr-queue-list");

  let fixQueue = [];
  try {
    const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    if (Array.isArray(saved)) fixQueue = saved;
  } catch (_e) {}

  function saveFixQueue() {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(fixQueue));
    } catch (_e) {}
  }

  function showFixStatus(msg, ms = 2800) {
    if (!fixStatusEl) return;
    fixStatusEl.textContent = msg;
    setTimeout(() => {
      if (fixStatusEl.textContent === msg) fixStatusEl.textContent = "";
    }, ms);
  }

  function renderFixQueue() {
    const n = fixQueue.length;
    if (fixToggleBtn) {
      fixToggleBtn.textContent = n > 0 ? `Fix OCR (${n})` : "Fix OCR";
    }
    if (!queueBoxEl || !queueCountEl || !queueCopyBatchBtn || !queueListEl) return;
    if (n === 0) {
      queueBoxEl.style.display = "none";
      queueListEl.innerHTML = "";
      return;
    }
    queueBoxEl.style.display = "flex";
    queueCountEl.textContent = `Queued Fixes (${n})`;
    queueCopyBatchBtn.textContent = `Copy Batch Command (${n})`;
    queueListEl.innerHTML = fixQueue.map((item, idx) => {
      const shortBad = item.bad.replace(new RegExp("\\s+", "g"), " ");
      const shortGood = item.good.replace(new RegExp("\\s+", "g"), " ");
      const pgTag = item.g ? `p.${item.g}: ` : "";
      return `
        <div class="ocr-queue-item">
          <span class="ocr-queue-text" title="${esc(item.bad)} -> ${esc(item.good)}">${pgTag}"${esc(shortBad)}" &rarr; "${esc(shortGood)}"</span>
          <button type="button" class="btn-card-act" data-rm-qidx="${idx}" style="padding:1px 6px;font-size:0.66rem;">&times;</button>
        </div>
      `;
    }).join("");

    queueListEl.querySelectorAll("[data-rm-qidx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.rmQidx);
        if (!Number.isNaN(i)) {
          fixQueue.splice(i, 1);
          saveFixQueue();
          renderFixQueue();
        }
      });
    });
  }

  renderFixQueue();

  function captureCurrentOcrSelection() {
    const live = (window.getSelection ? window.getSelection().toString() : "").trim();
    if (live) lastOcrSelection = live;
    return live || lastOcrSelection || "";
  }

  function openFixPanelWithSelection(explicitSel = "") {
    if (!fixPanel) return;
    const sel = (explicitSel || captureCurrentOcrSelection()).trim();
    if (sel && fixBadEl && fixGoodEl) {
      fixBadEl.value = sel;
      fixGoodEl.value = sel;
    }
    fixPanel.classList.add("open");
    if (typeof fixPanel.scrollIntoView === "function") {
      fixPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    if (fixGoodEl) {
      fixGoodEl.focus();
      if (sel) fixGoodEl.select();
    }
  }

  if (fixToggleBtn && fixPanel) {
    fixToggleBtn.addEventListener("mousedown", () => {
      captureCurrentOcrSelection();
    });
    fixToggleBtn.addEventListener("click", () => {
      if (fixPanel.classList.contains("open")) {
        fixPanel.classList.remove("open");
      } else {
        openFixPanelWithSelection();
      }
    });
  }

  // Floating 3-action Selection Popover (Fix OCR / Search / Cite)
  const selPill = document.createElement("div");
  selPill.style.cssText = "position:fixed;z-index:2147483647;display:none;gap:5px;align-items:center;padding:4px 6px;border-radius:7px;background:#161b22;border:1px solid #d4af37;box-shadow:0 8px 24px rgba(0,0,0,0.72);";
  selPill.innerHTML = `
    <button type="button" data-sel-act="fix" class="btn-card-act is-starred" style="font-size:0.72rem;padding:3px 8px;">Fix OCR (f)</button>
    <button type="button" data-sel-act="search" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">Search</button>
    <button type="button" data-sel-act="cite" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">Cite</button>
  `;
  document.body.appendChild(selPill);
  let lastOcrSelection = "";

  function hideSelPill() {
    selPill.style.display = "none";
  }

  selPill.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.target.closest("[data-sel-act]");
    if (!btn) return;
    const act = btn.dataset.selAct;
    const sel = lastOcrSelection || (window.getSelection ? window.getSelection().toString().trim() : "");
    if (!sel) {
      hideSelPill();
      return;
    }
    if (act === "fix") {
      if (drawer && drawer.classList.contains("is-zen") && window.toggleZenMode) {
        window.toggleZenMode(false);
      }
      openFixPanelWithSelection(sel);
    } else if (act === "search") {
      if (qEl) {
        qEl.value = sel.length > 80 ? sel.slice(0, 80) : sel;
        if (typeof closePeekDrawer === "function") closePeekDrawer();
        if (typeof runSearch === "function") runSearch();
      }
    } else if (act === "cite") {
      const p = currentPeekG ? PAGE_BY_G.get(Number(currentPeekG)) : null;
      const cleanQuote = sel.replace(/\s+/g, " ").trim();
      const citation = p
        ? `"${cleanQuote}" — Twelve, Vol ${p.v}, p. ${p.l} (Global #${p.g}${p.d ? ", " + p.d : ""})`
        : `"${cleanQuote}"`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(citation).catch(() => {});
      }
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = "Cite"; hideSelPill(); }, 700);
      return;
    }
    hideSelPill();
  });

  function syncSelectionToFixUi() {
    const selection = window.getSelection ? window.getSelection() : null;
    const sel = (selection ? selection.toString() : "").trim();
    const p1 = document.getElementById("peek-pre");
    const p2 = document.getElementById("peek-pre-2");
    const peekBodyEl = document.querySelector("#peek-drawer .peek-body") || document.getElementById("peek-text");
    const anchor = selection && selection.anchorNode;
    const anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
    const inPanel = (fixPanel && anchorEl && fixPanel.contains(anchorEl));
    const inOcr = !inPanel && anchor && (
      (p1 && p1.contains(anchor)) ||
      (p2 && p2.contains(anchor)) ||
      (peekBodyEl && peekBodyEl.contains(anchor)) ||
      Boolean(anchorEl && anchorEl.closest(".scroll-page-pre, .peek-text-content, .ocr-text"))
    );

    if (inOcr && sel && sel.length >= 2 && fixBadEl && fixGoodEl) {
      lastOcrSelection = sel;
      fixBadEl.value = sel;
      fixGoodEl.value = sel;
      const isPanelVisible = Boolean(fixPanel && fixPanel.classList.contains("open") && fixPanel.offsetParent !== null);
      if (fixPanel && !isPanelVisible && selection.rangeCount > 0) {
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          selPill.style.left = `${Math.min(window.innerWidth - 250, Math.max(12, rect.left))}px`;
          selPill.style.top = `${Math.max(12, rect.top - 40)}px`;
          selPill.style.display = "inline-flex";
        }
      } else {
        hideSelPill();
      }
    } else {
      hideSelPill();
    }
  }

  document.addEventListener("selectionchange", syncSelectionToFixUi);
  document.addEventListener("mousedown", (e) => {
    if (!selPill.contains(e.target)) hideSelPill();
  });

  if (fixCopyVlmBtn) fixCopyVlmBtn.addEventListener("click", () => { const bad = (fixBadEl?.value || "").trim(); const good = (fixGoodEl?.value || "").trim(); const gp = currentPeekG ? Number(currentPeekG) : null; if (!bad || !good || !gp) { showFixStatus("Open a page and enter both Original and Corrected text first."); return; } const sq = (s) => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27"; const cmd = `fix-vlm ${gp} ${sq(bad)} ${sq(good)}`; if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(cmd).catch(() => {}); } showFixStatus(`Copied fix-vlm for page #${gp}! Paste into Terminal.`, 3200); });

  if (fixGoodEl && fixCopyVlmBtn) {
    fixGoodEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        fixCopyVlmBtn.click();
      }
    });
  }

  if (fixAddQueueBtn) fixAddQueueBtn.addEventListener("click", () => {
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    if (bad === good) {
      showFixStatus("Edit Corrected Text first so it differs from Original.");
      return;
    }
    const existingIdx = fixQueue.findIndex(x => x.bad === bad);
    const entry = { bad, good, g: currentPeekG || null };
    if (existingIdx >= 0) fixQueue[existingIdx] = entry;
    else fixQueue.push(entry);
    saveFixQueue();
    renderFixQueue();
    if (fixBadEl) fixBadEl.value = "";
    if (fixGoodEl) fixGoodEl.value = "";
    showFixStatus(`Queued! (${fixQueue.length} total ready for batch)`);
  });

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  if (queueCopyBatchBtn) queueCopyBatchBtn.addEventListener("click", () => {
    if (!fixQueue.length) return;
    const pairs = fixQueue.map(x => [x.bad, x.good]);
    const b64 = utf8ToBase64(JSON.stringify(pairs));
    const cmd = `fix-ocr-batch '${b64}'`;
    navigator.clipboard.writeText(cmd).then(() => {
      fixQueue = [];
      saveFixQueue();
      renderFixQueue();
      showFixStatus(`Copied batch command for ${pairs.length} fix(es) & cleared queue! Paste into Terminal.`, 3600);
    });
  });

  if (queueClearBtn) queueClearBtn.addEventListener("click", () => {
    fixQueue = [];
    saveFixQueue();
    renderFixQueue();
    showFixStatus("Cleared fix queue.");
  });

  function sqEscape(s) {
    return "'" + String(s).replace(/'/g, "'\\''") + "'";
  }

  function buildRegexPattern(badStr) {
    const toks = badStr.trim().split(new RegExp("\\s+")).filter(Boolean);
    return toks.map(t => t.replace(new RegExp("([.*+?^${}()|[\\]\\\\])", "g"), "\\\\$1")).join("\\\\s+");
  }

  if (fixCopyCmdBtn) fixCopyCmdBtn.addEventListener("click", () => {
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    const cmd = `fix-ocr ${sqEscape(bad)} ${sqEscape(good)}`;
    navigator.clipboard.writeText(cmd).then(() => {
      showFixStatus("Copied single fix-ocr command! Paste into Terminal.", 3000);
    });
  });

  if (fixCopyJsonBtn) fixCopyJsonBtn.addEventListener("click", () => {
    const bad = (fixBadEl?.value || "").trim();
    const good = (fixGoodEl?.value || "").trim();
    if (!bad || !good) return;
    const jsonSnippet = JSON.stringify([buildRegexPattern(bad), good], null, 2);
    navigator.clipboard.writeText(jsonSnippet).then(() => {
      showFixStatus("Copied JSON [pattern, replacement] pair!", 2500);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (!drawer || !drawer.classList.contains("open")) return;
    const fixOpen = fixPanel && fixPanel.style.display !== "none" && getComputedStyle(fixPanel).display !== "none";
    if (e.key === "Escape" && fixOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (document.activeElement && fixPanel.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      if (fixToggleBtn) fixToggleBtn.click();
      else fixPanel.style.display = "none";
      return;
    }
    const tag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || document.activeElement?.isContentEditable) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        document.activeElement.blur();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closePeekDrawer();
    }
    else if (e.key === "ArrowLeft" && currentPeekG && PAGE_BY_G.has(currentPeekG - 1)) openPeekDrawer(currentPeekG - 1);
    else if (e.key === "ArrowRight" && currentPeekG && PAGE_BY_G.has(currentPeekG + 1)) openPeekDrawer(currentPeekG + 1);
  });
})();

