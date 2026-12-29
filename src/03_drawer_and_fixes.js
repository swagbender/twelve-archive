if (typeof window.__twelveRunViewTransition !== "function") {
  let _activeVt = null;
  window.__twelveRunViewTransition = function (fn) {
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof document.startViewTransition === "function" && !reduce) {
      if (_activeVt && typeof _activeVt.skipTransition === "function") {
        try { _activeVt.skipTransition(); } catch (_e) {}
      }
      const vt = document.startViewTransition(fn);
      _activeVt = vt || null;
      if (vt) {
        vt.ready && vt.ready.catch(() => {});
        vt.updateCallbackDone && vt.updateCallbackDone.catch(() => {});
        vt.finished && vt.finished.catch(() => {}).finally(() => {
          if (_activeVt === vt) _activeVt = null;
        });
      }
    } else {
      fn();
    }
  };
}

if (typeof window.formatAccessibleDates !== "function") {
  const _MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  window.formatAccessibleDates = function (html) {
    return String(html).replace(/(^|[\s(])(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?=$|[\s,.;:!?)\]])/gm, (full, pre, mm, dd, yy) => {
      const m = parseInt(mm, 10), d = parseInt(dd, 10);
      if (m < 1 || m > 12 || d < 1 || d > 31) return full;
      let y = parseInt(yy, 10);
      if (yy.length === 2) y = y >= 50 ? 1900 + y : 2000 + y;
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return full;
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const label = `${_MONTHS[m - 1]} ${d}, ${y}`;
      return `${pre}<time datetime="${iso}">${label}</time>`;
    });
  };
}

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
      closeBtn.innerHTML = isReader ? "&larr; Home" : "&times; Close";
    }
    const notesPanelEl = document.getElementById("page-notes-panel");
    if (!isReader && notesPanelEl) notesPanelEl.classList.remove("open");
    if (typeof window.__twelveOnDrawerModeChange === "function") {
      window.__twelveOnDrawerModeChange();
    }
  }

  window.openCodexReader = function(g, scrollTop = 0) {
    if (!(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "twelvearchive.org") {
      const qs = (g && Number(g) > 0) ? `?g=${Number(g)}` : '';
      location.href = "https://read.twelvearchive.org/" + qs;
      return;
    }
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
    window.Twelve.openPeekByGlobal = window.openPeekDrawer;
    if (typeof window.__twelveRenderScriptureForPage === "function") {
      window.__twelveRenderScriptureForPage(currentPeekG);
    }
    const titleVolTot = getVolTotal(p.v);
    peekTitle.textContent = `Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} — Vol ${p.v} (p. ${p.l}${titleVolTot ? ` of ${titleVolTot.toLocaleString()}` : ""})`;
    peekTitle.title = peekTitle.textContent;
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
    const _renderedBody = re ? esc(displayTxt).replace(re, '<mark>$1</mark>') : esc(displayTxt);
    peekPre.innerHTML = esc(pageHeader) + window.formatAccessibleDates(_renderedBody) + esc(pageFooter);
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
    drawer.removeAttribute("inert");
    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
      window.__twelveSyncFloatingToolbarVisibility();
    }
    const bodyEl = document.getElementById("peek-body");
    if (bodyEl) bodyEl.scrollTop = 0;
    window.dispatchEvent(new CustomEvent("twelve:pagechange", { detail: { g: p.g, page: p } }));
  };

  function closePeekDrawer() {
    if (window.__twelveDrawerMode === "reader" && !(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "read.twelvearchive.org") {
      location.href = "https://twelvearchive.org/";
      return;
    }
    if (!drawer || !backdrop) return;
    currentPeekG = null;
    if (window.Twelve) window.Twelve.activePeekPage = null;
    window.__twelveDrawerMode = "peek";
    const applyClose = () => {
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
      drawer.setAttribute("inert", "");
      if (typeof window.__twelveOnDrawerModeChange === "function") {
        window.__twelveOnDrawerModeChange();
      }
    };
    if (typeof window.__twelveRunViewTransition === "function") {
      window.__twelveRunViewTransition(applyClose);
    } else {
      applyClose();
    }
  }

  const openReaderFromPeekBtn = document.getElementById("peek-open-reader-btn");
  if (openReaderFromPeekBtn) {
    openReaderFromPeekBtn.addEventListener("click", () => {
      const targetG = currentPeekG || (window.Twelve && window.Twelve.activePeekPage) || 1;
      if (!(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "twelvearchive.org") {
        location.href = `https://read.twelvearchive.org/?g=${targetG}`;
        return;
      }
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
    if (target.closest("[onclick*='openPeekDrawer'], [data-peek-g], [data-conc-g], #twelve-concordance-modal, #twelve-dict-modal, #twelve-scripture-reader, #twelve-cmd-palette, #twelve-shortcut-modal, #twelve-changelog-modal, #twelve-goto-modal, #twelve-enigram-modal")) return;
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
    const text = formatCitation(p);
    const flash = (label) => {
      if (!btnEl) return;
      if (!btnEl.dataset.origLabel) btnEl.dataset.origLabel = btnEl.textContent;
      btnEl.textContent = label;
      clearTimeout(btnEl._citeTimer);
      btnEl._citeTimer = setTimeout(() => { btnEl.textContent = btnEl.dataset.origLabel; }, 1400);
    };
    const showToast = (msg) => {
      let t = document.getElementById("twelve-cite-toast");
      if (!t) {
        t = document.createElement("div");
        t.id = "twelve-cite-toast";
        t.style.cssText = "position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:92vw;padding:8px 12px;border-radius:8px;background:#161b22;border:1px solid rgba(212,175,55,0.55);color:#f3efe6;font-family:'JetBrains Mono',monospace;font-size:0.72rem;box-shadow:0 8px 24px rgba(0,0,0,0.65);text-align:center;pointer-events:none;";
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.style.display = "block";
      clearTimeout(t._hideTimer);
      t._hideTimer = setTimeout(() => { t.style.display = "none"; }, 2200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        flash("Copied!");
        showToast("Copied citation: " + text);
      }).catch(() => {
        flash("Copy failed");
        showToast(text);
      });
    } else {
      flash("Copy failed");
      showToast(text);
    }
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
  const QUEUE_DELETED_KEY = "twelve_ocr_fix_queue_deleted_v1";
  const fixToggleBtn = document.getElementById("peek-fix-toggle-btn");
  const fixPanel = document.getElementById("ocr-fix-panel");
  const fixCloseBtn = document.getElementById("ocr-fix-close-btn");
  if (fixCloseBtn && fixPanel) {
    fixCloseBtn.addEventListener("click", () => {
      fixPanel.classList.remove("open");
    });
  }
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

  window.addEventListener("twelve-sync-queue-updated", () => {
    try {
      const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
      if (Array.isArray(saved)) fixQueue = saved;
      if (typeof renderFixQueue === "function") renderFixQueue();
      else if (typeof updateQueueUI === "function") updateQueueUI();
      else if (typeof renderQueueUI === "function") renderQueueUI();
    } catch (_e) {}
  });

  } catch (_e) {}

  function markFixQueueCleared(items) {
    const now = Date.now();
    try {
      const map = JSON.parse(localStorage.getItem(QUEUE_DELETED_KEY) || "{}") || {};
      const sources = [];
      if (Array.isArray(items)) sources.push(...items);
      if (Array.isArray(fixQueue)) sources.push(...fixQueue);
      try {
        const stored = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
        if (Array.isArray(stored)) sources.push(...stored);
      } catch (_e) {}
      for (const x of sources) {
        if (x && x.bad) map[x.bad] = now;
      }
      localStorage.setItem(QUEUE_DELETED_KEY, JSON.stringify(map));
    } catch (_e) {}
    try { localStorage.setItem("twelve_ocr_fix_queue_cleared_at_v1", String(now)); } catch (_e) {}
    try {
      const sync = window.Twelve && window.Twelve.cloudSync;
      if (sync && typeof sync.pushNow === "function") sync.pushNow().catch(() => {});
    } catch (_e) {}
  }

  function markFixQueueDeleted(bad) {
    if (!bad) return;
    try {
      const map = JSON.parse(localStorage.getItem(QUEUE_DELETED_KEY) || "{}") || {};
      map[bad] = Date.now();
      localStorage.setItem(QUEUE_DELETED_KEY, JSON.stringify(map));
    } catch (_e) {}
    try {
      const sync = window.Twelve && window.Twelve.cloudSync;
      if (sync && typeof sync.pushNow === "function") sync.pushNow().catch(() => {});
    } catch (_e) {}
  }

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
    if (typeof syncRestoreBatchBtn === 'function') syncRestoreBatchBtn();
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
      const escAttr = (v) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      return `
        <div class="ocr-queue-item">
          <span class="ocr-queue-text" title="${escAttr(item.bad)} -> ${escAttr(item.good)}">${pgTag}"${esc(shortBad)}" &rarr; "${esc(shortGood)}"</span>
          <button type="button" class="btn-card-act" data-rm-qidx="${idx}" style="padding:1px 6px;font-size:0.66rem;">&times;</button>
        </div>
      `;
    }).join("");

    queueListEl.querySelectorAll("[data-rm-qidx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.rmQidx);
        if (!Number.isNaN(i)) {
          const removed = fixQueue[i];
          fixQueue.splice(i, 1);
          saveFixQueue();
          if (removed && removed.bad) markFixQueueDeleted(removed.bad);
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
      renderSynopticFixDiff();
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
    <button type="button" data-sel-act="search" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">Search</button>
    <button type="button" data-sel-act="fix" class="btn-card-act is-starred" style="font-size:0.72rem;padding:3px 8px;">Fix OCR (f)</button>
    <button type="button" data-sel-act="cite" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">Cite</button>
    <button type="button" data-sel-act="dict" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">Dict</button>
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
      if (!document.body.classList.contains("is-admin")) return;
      if (drawer && drawer.classList.contains("is-zen") && window.toggleZenMode) {
        window.toggleZenMode(false);
      }
      openFixPanelWithSelection(sel);
    } else if (act === "search") {
      const cleanSel = sel
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
        .replace(/['’]s$/i, "");
      const query = (cleanSel || sel).slice(0, 80);
      if (typeof window.__twelveOpenInReaderSearch === "function") {
        window.__twelveOpenInReaderSearch(query);
      } else {
        const panel = document.getElementById("twelve-inreader-search-panel");
        const inp = document.getElementById("twelve-inreader-q");
        if (panel) panel.style.display = "flex";
        if (inp) {
          inp.value = query;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          inp.focus();
          inp.select();
        }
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
    } else if (act === "dict") {
      const word = sel.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, "");
      if (typeof window.openDictionaryModal === "function") {
        window.openDictionaryModal(word || sel);
      }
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
          const isMobileOrTouch = window.innerWidth <= 720 || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
          const pillTop = isMobileOrTouch
            ? Math.min(window.innerHeight - 115, Math.max(12, rect.bottom + 22))
            : Math.max(12, rect.top - 40);
          selPill.style.left = `${Math.min(window.innerWidth - 295, Math.max(12, rect.left))}px`;
          selPill.style.top = `${pillTop}px`;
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


  // --- Live Word-Level Synoptic Diff inside Fix OCR Panel ---
  const fixDiffWrap = document.getElementById("ocr-fix-diff-wrap");
  const fixDiffBox = document.getElementById("ocr-fix-diff-box");
  const fixDiffStats = document.getElementById("ocr-fix-diff-stats");
  const fixResetBtn = document.getElementById("ocr-fix-reset-btn");

  function escapeDiffHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderSynopticFixDiff() {
    if (!fixDiffWrap || !fixDiffBox || !fixBadEl || !fixGoodEl) return;
    const bad = fixBadEl.value || "";
    const good = fixGoodEl.value || "";
    if (!bad.trim() || bad === good) {
      fixDiffWrap.style.display = "none";
      fixDiffBox.innerHTML = "";
      if (fixDiffStats) fixDiffStats.textContent = "";
      return;
    }

    const a = bad.match(/\S+|\s+/g) || [];
    const b = good.match(/\S+|\s+/g) || [];
    // Guard against huge selections causing O(N*M) lag
    if (a.length * b.length > 90000) {
      fixDiffWrap.style.display = "block";
      fixDiffBox.innerHTML = `<del style="background:rgba(248,81,73,0.2);color:#ffa198;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(bad)}</del> <ins style="background:rgba(63,185,80,0.22);color:#7ee787;text-decoration:none;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(good)}</ins>`;
      if (fixDiffStats) fixDiffStats.textContent = `(${good.length - bad.length >= 0 ? "+" : ""}${good.length - bad.length} chars)`;
      return;
    }

    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const parts = [];
    let i = 0;
    let j = 0;
    let changedWords = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        parts.push(escapeDiffHtml(a[i]));
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        if (/\S/.test(a[i])) changedWords++;
        parts.push(`<del style="background:rgba(248,81,73,0.22);color:#ffa198;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(a[i])}</del>`);
        i++;
      } else {
        if (/\S/.test(b[j])) changedWords++;
        parts.push(`<ins style="background:rgba(63,185,80,0.24);color:#7ee787;text-decoration:none;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(b[j])}</ins>`);
        j++;
      }
    }
    while (i < m) {
      if (/\S/.test(a[i])) changedWords++;
      parts.push(`<del style="background:rgba(248,81,73,0.22);color:#ffa198;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(a[i])}</del>`);
      i++;
    }
    while (j < n) {
      if (/\S/.test(b[j])) changedWords++;
      parts.push(`<ins style="background:rgba(63,185,80,0.24);color:#7ee787;text-decoration:none;padding:1px 3px;border-radius:3px;">${escapeDiffHtml(b[j])}</ins>`);
      j++;
    }

    const charDelta = good.length - bad.length;
    const sign = charDelta >= 0 ? "+" : "";
    if (fixDiffStats) {
      fixDiffStats.textContent = `(${changedWords} token${changedWords === 1 ? "" : "s"} · ${sign}${charDelta} chars)`;
    }
    fixDiffBox.innerHTML = parts.join("");
    fixDiffWrap.style.display = "block";
  }

  window.renderSynopticFixDiff = renderSynopticFixDiff;
  if (fixBadEl) fixBadEl.addEventListener("input", renderSynopticFixDiff);
  if (fixGoodEl) fixGoodEl.addEventListener("input", renderSynopticFixDiff);
  if (fixResetBtn && fixBadEl && fixGoodEl) {
    fixResetBtn.addEventListener("click", () => {
      fixGoodEl.value = fixBadEl.value;
      renderSynopticFixDiff();
      fixGoodEl.focus();
    });
  }

  if (fixCopyVlmBtn) fixCopyVlmBtn.addEventListener("click", () => { const bad = (fixBadEl?.value || "").trim(); const good = (fixGoodEl?.value || "").trim(); const gp = currentPeekG ? Number(currentPeekG) : null; if (!bad || !good || !gp) { showFixStatus("Open a page and enter both Original and Corrected text first."); return; } const sq = (s) => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27"; const cmd = `fix-vlm ${gp} ${sq(bad)} ${sq(good)}`; if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(cmd).catch(() => {}); } showFixStatus(`Copied fix-vlm for page #${gp}! Paste into Terminal.`, 3200); });

  if (fixGoodEl && fixCopyVlmBtn) {
    fixGoodEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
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
    let resolvedG = currentPeekG || null;
    try {
      let matched = false;
      const sel = window.getSelection && window.getSelection();
      const node = sel && (sel.anchorNode || sel.focusNode);
      const el = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
      const card = el && typeof el.closest === "function" ? el.closest("[data-scroll-g]") : null;
      const sg = card ? parseInt(card.getAttribute("data-scroll-g"), 10) : NaN;
      if (Number.isFinite(sg) && sg > 0) {
        resolvedG = sg;
        matched = true;
      }
      if (!matched) {
        const needle = bad.replace(/\s+/g, " ").trim();
        const cards = document.querySelectorAll("[data-scroll-g]");
        for (const c of cards) {
          const hay = (c.innerText || c.textContent || "").replace(/\s+/g, " ");
          if (needle && hay.includes(needle)) {
            const cg = parseInt(c.getAttribute("data-scroll-g"), 10);
            if (Number.isFinite(cg) && cg > 0) {
              resolvedG = cg;
              matched = true;
              break;
            }
          }
        }
      }
    } catch (_e) {}
    const entry = { bad, good, g: resolvedG };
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


  window.restoreLastOcrBatch = function() {
    try {
      const raw = JSON.parse(localStorage.getItem("twelve_ocr_last_batch_v1") || "null");
      if (!raw || !Array.isArray(raw.items) || !raw.items.length) {
        showFixStatus("No saved batch to restore.", 2500);
        return null;
      }
      fixQueue = raw.items;
      saveFixQueue();
      renderFixQueue();
      showFixStatus(`Restored ${fixQueue.length} fix(es) from last copied batch.`, 3200);
      return raw.cmd || null;
    } catch (_e) {
      showFixStatus("Could not restore last batch.", 2500);
      return null;
    }
  };

  // --- Restore Last Copied Batch Button (visible even when active queue is empty) ---
  var restoreBatchBtn = document.getElementById("ocr-restore-last-batch");
  if (!restoreBatchBtn && queueBoxEl && queueBoxEl.parentNode) {
    restoreBatchBtn = document.createElement("button");
    restoreBatchBtn.type = "button";
    restoreBatchBtn.id = "ocr-restore-last-batch";
    restoreBatchBtn.className = "btn-card-act";
    restoreBatchBtn.style.cssText = "display:none;align-self:flex-start;margin-top:6px;font-size:0.72rem;";
    restoreBatchBtn.title = "Restore the last copied OCR batch back into the queue";
    restoreBatchBtn.addEventListener("click", () => {
      if (typeof window.restoreLastOcrBatch === "function") {
        window.restoreLastOcrBatch();
        syncRestoreBatchBtn();
      }
    });
    queueBoxEl.parentNode.insertBefore(restoreBatchBtn, queueBoxEl.nextSibling);
  }

  function syncRestoreBatchBtn() {
    if (!restoreBatchBtn) return;
    try {
      const raw = JSON.parse(localStorage.getItem("twelve_ocr_last_batch_v1") || "null");
      const count = raw && Array.isArray(raw.items) ? raw.items.length : 0;
      if (count > 0 && fixQueue.length === 0) {
        restoreBatchBtn.textContent = `Restore Last Batch (${count})`;
        restoreBatchBtn.style.display = "inline-flex";
      } else {
        restoreBatchBtn.style.display = "none";
      }
    } catch (_e) {
      restoreBatchBtn.style.display = "none";
    }
  }
  syncRestoreBatchBtn();

  if (queueCopyBatchBtn) queueCopyBatchBtn.addEventListener("click", () => {
    if (!fixQueue.length) return;
    const pairs = fixQueue.map(x => [x.bad, x.good, x.g || null]);
    const b64 = utf8ToBase64(JSON.stringify(pairs));
    const preview = pairs.map(([b, g, pg], i) => `  ${i + 1}. ${pg ? "[p." + pg + "] " : ""}${JSON.stringify(b)} -> ${JSON.stringify(g)}`).join("\n");
    const shSingle = str => `'${String(str).replace(/'/g, `'\\''`)}'`;
    const cmd = `printf '%s\n' ${shSingle("Queued OCR fixes:\n" + preview)} && printf "Apply these fixes? [y/N] " && read -r ans && [[ "$ans" == [yY] ]] && fix-ocr-batch '${b64}' || echo "Cancelled."`;
    navigator.clipboard.writeText(cmd).then(() => {
      try {
        localStorage.setItem("twelve_ocr_last_batch_v1", JSON.stringify({
          savedAt: new Date().toISOString(),
          items: fixQueue,
          cmd
        }));
      } catch (_e) {}
      markFixQueueCleared(fixQueue);
      fixQueue = [];
      saveFixQueue();
      renderFixQueue();
      syncRestoreBatchBtn();
      showFixStatus(`Copied batch command for ${pairs.length} fix(es) & cleared queue! Paste into Terminal.`, 3600);
    });
  });

  if (queueClearBtn) queueClearBtn.addEventListener("click", () => {
    markFixQueueCleared(fixQueue);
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
    const fixOpen = fixPanel && fixPanel.classList.contains("open");
    if (e.key === "Escape" && fixOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (document.activeElement && fixPanel.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      if (fixToggleBtn) fixToggleBtn.click();
      else fixPanel.classList.remove("open");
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
      const resPanel = document.getElementById("resonance-panel");
      if (resPanel && resPanel.classList.contains("open")) {
        resPanel.classList.remove("open");
        return;
      }
      if (typeof window.__twelveIsSynopticOpen === "function" && window.__twelveIsSynopticOpen()) {
        if (typeof window.closeSynopticCompare === "function") window.closeSynopticCompare();
        return;
      }
      closePeekDrawer();
    }
    else if (e.key === "ArrowLeft" && currentPeekG && PAGE_BY_G.has(currentPeekG - 1)) openPeekDrawer(currentPeekG - 1);
    else if (e.key === "ArrowRight" && currentPeekG && PAGE_BY_G.has(currentPeekG + 1)) openPeekDrawer(currentPeekG + 1);
  });
})();



// Highlighted Passages Drawer (auto-detected yellow highlighter passages)
(() => {
  const raw = Array.isArray(window.TWELVE_HIGHLIGHTS) ? window.TWELVE_HIGHLIGHTS : [];
  let drawer = document.getElementById("highlights-drawer");
  if (!drawer && raw.length) {
    const bmDrawer = document.getElementById("bookmarks-drawer");
    if (bmDrawer && bmDrawer.parentNode) {
      if (!document.getElementById("twelve-hl-dynamic-css")) {
        const st = document.createElement("style");
        st.id = "twelve-hl-dynamic-css";
        st.textContent = `
          #highlights-drawer {
            margin: 0 0 0.9rem;
            padding: 0.65rem 0.9rem;
            background: rgba(16, 19, 28, 0.78);
            border: 1px solid rgba(234, 179, 8, 0.28);
            border-radius: 10px;
          }
          #highlights-drawer summary {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.8rem;
            color: #fde047;
            cursor: pointer;
            user-select: none;
          }
          #peek-hl-menu-btn.has-scan-hl {
            border-color: rgba(250, 204, 21, 0.65) !important;
            color: #fde047 !important;
          }
          .peek-drawer.is-reader-mode .peek-actions #peek-hl-wrap {
            display: inline-flex !important;
          }
        `;
        document.head.appendChild(st);
      }
      drawer = document.createElement("details");
      drawer.id = "highlights-drawer";
      drawer.innerHTML = `
        <summary id="highlights-summary">Highlighted Passages (${raw.length.toLocaleString()})</summary>
        <div class="bm-toolbar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
          <select id="hl-vol-filter" class="btn-card-act" style="padding:4px 8px;">
            <option value="">All Volumes</option>
            <option value="I">Volume I</option>
            <option value="II">Volume II</option>
            <option value="III">Volume III</option>
          </select>
          <input type="search" id="hl-search-input" placeholder="Filter highlighted passages, page #, or date..." style="flex:1;min-width:180px;padding:5px 9px;border-radius:6px;border:1px solid var(--border,#2a3142);background:var(--bg-card,#141822);color:inherit;font-size:16px;" />
          <span id="hl-match-count" style="font-size:0.75rem;color:var(--muted);"></span>
        </div>
        <div id="highlights-list" style="margin-top:10px;display:grid;gap:8px;"></div>
        <div style="margin-top:10px;text-align:center;">
          <button type="button" id="hl-load-more-btn" class="btn-card-act" style="display:none;">Load more highlighted pages</button>
        </div>
      `;
      bmDrawer.insertAdjacentElement("afterend", drawer);
    }
  }
  const summary = document.getElementById("highlights-summary");
  const listEl = document.getElementById("highlights-list");
  const volSel = document.getElementById("hl-vol-filter");
  const searchInp = document.getElementById("hl-search-input");
  const countEl = document.getElementById("hl-match-count");
  const moreBtn = document.getElementById("hl-load-more-btn");
  if (!drawer || !summary || !listEl || !raw.length) return;

  drawer.style.display = "";
  summary.textContent = `Highlighted Passages (${raw.length.toLocaleString()})`;

  let filtered = raw;
  let shown = 0;
  const PAGE_STEP = 60;

  function hlEsc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderSlice(reset) {
    if (reset) {
      listEl.innerHTML = "";
      shown = 0;
    }
    const nextEnd = Math.min(filtered.length, shown + PAGE_STEP);
    const frag = document.createDocumentFragment();
    for (let i = shown; i < nextEnd; i++) {
      const item = filtered[i];
      const meta = (typeof PAGE_META !== "undefined" && PAGE_META && PAGE_META[item.g]) ? PAGE_META[item.g] : null;
      const dateStr = meta?.d ? ` &bull; ${hlEsc(meta.d)}` : "";
      const quotes = Array.isArray(item.q) && item.q.length
        ? item.q.map((q) => `<div style="border-left:3px solid #eab308;padding-left:9px;margin-top:5px;line-height:1.45;">${hlEsc(q)}</div>`).join("")
        : `<div style="opacity:0.65;font-style:italic;margin-top:4px;">(Highlighted scan region — open page to view handwriting)</div>`;

      const card = document.createElement("div");
      card.style.cssText = "padding:9px 12px;border:1px solid var(--border,#2a3142);border-radius:8px;background:var(--bg-card,#141822);";
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;">Vol ${hlEsc(item.v)} p. ${item.p} <span style="opacity:0.7;font-weight:normal;">(Global #${item.g}${dateStr})</span></strong>
          <button type="button" class="btn-card-act" data-hl-open-g="${item.g}" onclick="if(window.openCodexReader){window.openCodexReader(${item.g},0);}else if(window.openPeekDrawer){window.openPeekDrawer(${item.g});}">Open Page</button>
        </div>
        <div style="font-size:0.88rem;margin-top:4px;">${quotes}</div>
      `;
      frag.appendChild(card);
    }
    listEl.appendChild(frag);
    shown = nextEnd;
    if (countEl) countEl.textContent = `${filtered.length.toLocaleString()} matching page${filtered.length === 1 ? "" : "s"}`;
    if (moreBtn) moreBtn.style.display = shown < filtered.length ? "" : "none";
  }

  function applyFilter() {
    const v = volSel ? volSel.value : "";
    const q = (searchInp ? searchInp.value : "").trim().toLowerCase();
    filtered = raw.filter((item) => {
      if (v && item.v !== v) return false;
      if (!q) return true;
      if (String(item.g) === q || String(item.p) === q) return true;
      const joined = Array.isArray(item.q) ? item.q.join(" ").toLowerCase() : "";
      if (joined.includes(q)) return true;
      const meta = (typeof PAGE_META !== "undefined" && PAGE_META && PAGE_META[item.g]) ? PAGE_META[item.g] : null;
      return Boolean(meta?.d && meta.d.toLowerCase().includes(q));
    });
    renderSlice(true);
  }

  let initialized = false;
  drawer.addEventListener("toggle", () => {
    if (drawer.open && !initialized) {
      initialized = true;
      applyFilter();
    }
  });
  if (volSel) volSel.addEventListener("change", applyFilter);
  if (searchInp) searchInp.addEventListener("input", applyFilter);
  if (moreBtn) moreBtn.addEventListener("click", () => renderSlice(false));
  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-hl-open-g]");
    if (!btn) return;
    const g = Number(btn.getAttribute("data-hl-open-g"));
    if (!g) return;
    if (typeof window.openCodexReader === "function") window.openCodexReader(g, 0);
    else if (typeof window.openPeekDrawer === "function") window.openPeekDrawer(g);
  });
})();


// Reader Toolbar Highlights Menu, OCR Sync & [/] Navigation
(() => {
  const raw = Array.isArray(window.TWELVE_HIGHLIGHTS) ? window.TWELVE_HIGHLIGHTS : [];
  const byG = new Map();
  for (const item of raw) byG.set(Number(item.g), item);
  window.__twelveHighlightByG = byG;

  let wrap = document.getElementById("peek-hl-wrap");
  if (!wrap && raw.length) {
    const savedWrap = document.getElementById("peek-saved-wrap");
    if (savedWrap && savedWrap.parentNode) {
      wrap = document.createElement("div");
      wrap.id = "peek-hl-wrap";
      wrap.style.cssText = "position:relative;display:inline-flex;align-items:center;gap:3px;";
      wrap.innerHTML = `
        <button type="button" id="peek-hl-prev-btn" class="btn-card-act" title="Previous highlighted page (shortcut: [)" aria-label="Previous highlighted page">&lsaquo;</button>
        <button type="button" id="peek-hl-menu-btn" class="btn-card-act" aria-expanded="false" title="Browse & jump to yellow-highlighted pages">Highlights (0) &#9662;</button>
        <button type="button" id="peek-hl-next-btn" class="btn-card-act" title="Next highlighted page (shortcut: ])" aria-label="Next highlighted page">&rsaquo;</button>
        <div id="peek-hl-menu" class="peek-saved-menu" role="menu" style="min-width:300px;max-width:min(420px,92vw);padding:8px;"></div>
      `;
      savedWrap.insertAdjacentElement("afterend", wrap);
      const standaloneSavedBtn = document.getElementById("peek-saved-menu-btn");
      if (standaloneSavedBtn) standaloneSavedBtn.style.setProperty("display", "none", "important");
      savedWrap.style.setProperty("display", "contents", "important");
    }
  }
  const menuBtn = document.getElementById("peek-hl-menu-btn");
  const menuEl = document.getElementById("peek-hl-menu");
  const prevHlBtn = document.getElementById("peek-hl-prev-btn");
  const nextHlBtn = document.getElementById("peek-hl-next-btn");
  if (!wrap || !menuBtn || !menuEl || !raw.length) {
    if (wrap) wrap.style.display = "none";
    return;
  }

  menuBtn.innerHTML = `Highlights (${raw.length.toLocaleString()}) &#9662;`;
  function syncHlSavedBtn() {
    const src = document.getElementById("peek-saved-menu-btn");
    const dst = document.getElementById("peek-hl-open-saved");
    if (src && dst) {
      dst.innerHTML = "&#9733; " + src.textContent.trim();
    }
  }
  menuBtn.addEventListener("click", () => { setTimeout(syncHlSavedBtn, 0); });
  menuEl.addEventListener("click", (ev) => {
    const trigger = ev.target && ev.target.closest && ev.target.closest("#peek-hl-open-saved");
    if (!trigger) return;
    ev.stopPropagation();
    menuEl.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
    const src = document.getElementById("peek-saved-menu-btn");
    const savedMenu = document.getElementById("peek-saved-menu");
    if (src) src.click();
    if (savedMenu) {
      const r = menuBtn.getBoundingClientRect();
      savedMenu.style.position = "fixed";
      savedMenu.style.top = Math.round(r.bottom + 6) + "px";
      savedMenu.style.right = Math.max(10, Math.round(window.innerWidth - r.right)) + "px";
      savedMenu.style.left = "auto";
      savedMenu.style.bottom = "auto";
      savedMenu.style.maxHeight = Math.max(220, Math.round(window.innerHeight - r.bottom - 18)) + "px";
      savedMenu.style.overflowY = "auto";
      savedMenu.style.zIndex = "9999";
      savedMenu.style.background = "#121318";
      savedMenu.style.boxShadow = "0 12px 32px rgba(0,0,0,0.65)";
    }
  });

  function hlReaderEsc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function stepHighlight(dir) {
    const curG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    if (!raw.length) return;
    let target = null;
    if (dir > 0) {
      target = raw.find((item) => Number(item.g) > curG) || raw[0];
    } else {
      for (let i = raw.length - 1; i >= 0; i--) {
        if (Number(raw[i].g) < curG) { target = raw[i]; break; }
      }
      if (!target) target = raw[raw.length - 1];
    }
    if (target && typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(target.g);
    }
  }

  function syncReaderHlBadge(g) {
    const numG = Number(g || (window.Twelve && window.Twelve.activePeekPage) || 0);
    const hit = byG.get(numG);
    menuBtn.classList.toggle("has-scan-hl", Boolean(hit));
    if (hit) {
      const idx = raw.indexOf(hit) + 1;
      menuBtn.innerHTML = `&#9733; Highlight ${idx.toLocaleString()}/${raw.length.toLocaleString()} &#9662;`;
    } else {
      menuBtn.innerHTML = `Highlights (${raw.length.toLocaleString()}) &#9662;`;
    }
  }

  let hlMenuBuilt = false;
  function buildHlMenu() {
    if (hlMenuBuilt) return;
    hlMenuBuilt = true;
    menuEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <span style="font-size:0.74rem;color:#d6d3d1;font-weight:600;">Highlights</span>
        <button type="button" id="peek-hl-open-saved" class="btn-card-act" style="padding:2px 8px;font-size:0.73rem;color:#f5d77f;">★ Saved &#9662;</button>
      </div>
      <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;">
        <select id="peek-hl-vol" class="btn-card-act" style="padding:3px 6px;font-size:0.75rem;">
          <option value="">All Vols</option>
          <option value="I">Vol I</option>
          <option value="II">Vol II</option>
          <option value="III">Vol III</option>
        </select>
        <input type="search" id="peek-hl-q" placeholder="Filter highlights..." style="flex:1;min-width:110px;padding:4px 7px;border-radius:5px;border:1px solid var(--border,#2c3344);background:var(--bg-card,#151923);color:inherit;font-size:0.78rem;" />
      </div>
      <div id="peek-hl-items" style="max-height:300px;overflow-y:auto;display:grid;gap:4px;"></div>
    `;
    const volEl = document.getElementById("peek-hl-vol");
    const qInp = document.getElementById("peek-hl-q");
    const itemsEl = document.getElementById("peek-hl-items");

    function renderMenuItems() {
      const v = volEl ? volEl.value : "";
      const q = (qInp ? qInp.value : "").trim().toLowerCase();
      const matches = [];
      for (const item of raw) {
        if (v && item.v !== v) continue;
        const joined = Array.isArray(item.q) ? item.q.join(" ") : "";
        if (q && String(item.g) !== q && String(item.p) !== q && !joined.toLowerCase().includes(q)) continue;
        matches.push(item);
        if (matches.length >= 80) break;
      }
      if (!matches.length) {
        itemsEl.innerHTML = `<div style="padding:8px;opacity:0.7;font-size:0.78rem;">No matching highlighted pages.</div>`;
        return;
      }
      itemsEl.innerHTML = matches.map((item) => {
        const snippet = (Array.isArray(item.q) && item.q.length ? item.q.join(" / ") : "(Scanned highlight)").slice(0, 88);
        return `
          <button type="button" data-reader-hl-g="${item.g}" style="text-align:left;padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.06);background:rgba(255,255,255,0.02);color:inherit;cursor:pointer;display:block;width:100%;">
            <div style="font-size:0.74rem;color:#fde047;font-weight:600;">Vol ${hlReaderEsc(item.v)} p. ${item.p} <span style="opacity:0.7;font-weight:normal;color:var(--muted);">(Global #${item.g})</span></div>
            <div style="font-size:0.76rem;opacity:0.88;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${hlReaderEsc(snippet)}</div>
          </button>
        `;
      }).join("");
    }

    volEl.addEventListener("change", renderMenuItems);
    qInp.addEventListener("input", renderMenuItems);
    itemsEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-reader-hl-g]");
      if (!btn) return;
      const targetG = Number(btn.getAttribute("data-reader-hl-g"));
      menuEl.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
      if (targetG && typeof window.openPeekDrawer === "function") window.openPeekDrawer(targetG);
    });
    renderMenuItems();
  }

  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    buildHlMenu();
    if (!menuEl.classList.contains("open") && window.matchMedia("(max-width: 768px)").matches) {
      const rect = menuBtn.getBoundingClientRect();
      menuEl.style.top = `${Math.round(rect.bottom + 6)}px`;
    } else if (menuEl.classList.contains("open")) {
      menuEl.style.top = "";
    }
    const isOpen = menuEl.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) {
      const savedMenu = document.getElementById("peek-saved-menu");
      if (savedMenu) savedMenu.classList.remove("open");
      const qInp = document.getElementById("peek-hl-q");
      if (qInp) setTimeout(() => qInp.focus(), 20);
    }
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) {
      menuEl.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
    }
  });

  if (prevHlBtn) prevHlBtn.addEventListener("click", () => stepHighlight(-1));
  if (nextHlBtn) nextHlBtn.addEventListener("click", () => stepHighlight(1));

  window.addEventListener("twelve:pagechange", (e) => {
    syncReaderHlBadge(e.detail && e.detail.g);
  });

  document.addEventListener("keydown", (e) => {
    const drawerEl = document.getElementById("peek-drawer");
    if (!drawerEl || !drawerEl.classList.contains("open")) return;
    const tag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || document.activeElement?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "[") {
      e.preventDefault();
      stepHighlight(-1);
    } else if (e.key === "]") {
      e.preventDefault();
      stepHighlight(1);
    }
  });
})();


/* === TWELVE_NAV_ANCHOR_AND_HISTORY === */
(function () {
  const ANCHOR_KEY = "twelve_return_anchor_v1";
  const HIST_KEY = "twelve_places_history_v1";

  function getAnchor() {
    try {
      const raw = localStorage.getItem(ANCHOR_KEY) || sessionStorage.getItem(ANCHOR_KEY) || "";
      if (!raw) return null;
      if (raw.startsWith("{")) {
        const obj = JSON.parse(raw);
        const v = Number(obj && obj.g);
        return Number.isFinite(v) && v > 0 ? v : null;
      }
      const v = parseInt(raw, 10);
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch (_) {
      return null;
    }
  }

  function setAnchor(g) {
    if (g && window.Twelve && typeof window.Twelve.saveReaderPage === "function") {
      window.Twelve.saveReaderPage(Number(g), 0, true);
    }
    try {
      const val = (g && Number.isFinite(g) && g > 0) ? Number(g) : null;
      localStorage.setItem(ANCHOR_KEY, JSON.stringify({ g: val, ts: Date.now() }));
      sessionStorage.removeItem(ANCHOR_KEY);
      if (typeof window.twelveScheduleSyncPush === "function") window.twelveScheduleSyncPush(2500);
    } catch (_) {}
    renderAnchorPill();
  }

  window.twelveRenderAnchorPill = () => {
    try { renderAnchorPill(); } catch (_) {}
  };

  function getCurG() {
    try {
      if (typeof currentPeekG !== "undefined" && currentPeekG) return Number(currentPeekG);
      if (window.currentPeekG) return Number(window.currentPeekG);
      const qP = parseInt(new URLSearchParams(location.search).get("p") || "", 10);
      if (Number.isFinite(qP) && qP > 0) return qP;
      const drawer = document.getElementById("peek-drawer");
      if (drawer) {
        const m = (drawer.innerText || "").match(/Page\s+([\d,]+)\s+of\s+[\d,]+/i);
        if (m) {
          const n = parseInt(m[1].replace(/,/g, ""), 10);
          if (Number.isFinite(n) && n > 0) return n;
        }
      }
    } catch (_) {}
    return null;
  }

  function formatPageLabel(g) {
    try {
      if (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.has(g)) {
        const info = PAGE_BY_G.get(g);
        if (info && info.v && info.l != null) return `Vol ${info.v} p. ${info.l}`;
      }
    } catch (_) {}
    return `p. ${g}`;
  }

  function getHistoryItems(excludeG) {
    const combined = [];
    for (const key of ["twelve_recent_pages_v1", HIST_KEY]) {
      try {
        const arr = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(arr)) {
          arr.forEach((item, idx) => {
            const g = typeof item === "number" ? item : Number(item && (item.g ?? item.page ?? item.global));
            if (!Number.isFinite(g) || g <= 0) return;
            const ts = (item && typeof item === "object" && Number(item.ts)) ? Number(item.ts) : (arr.length - idx);
            const snip = (item && typeof item === "object" && (item.q || item.title || item.snippet))
              ? String(item.q || item.title || item.snippet).slice(0, 42)
              : "";
            combined.push({ g, ts, snip });
          });
        }
      } catch (_) {}
    }
    combined.sort((a, b) => b.ts - a.ts);
    const seen = new Set();
    const out = [];
    for (const entry of combined) {
      if (entry.g === excludeG || seen.has(entry.g)) continue;
      seen.add(entry.g);
      out.push({ g: entry.g, label: formatPageLabel(entry.g), snip: entry.snip, ts: entry.ts > 1e11 ? entry.ts : 0 });
      if (out.length >= 8) break;
    }
    return out;
  }

  function ensureStyles() {
    if (document.getElementById("twelve-anchor-style")) return;
    const st = document.createElement("style");
    st.id = "twelve-anchor-style";
    st.textContent = `
      #twelve-anchor-pill {
        -webkit-backdrop-filter: blur(12px);
        backdrop-filter: blur(12px);
        position: fixed; bottom: 64px; left: 18px; z-index: 10020;
        display: none; align-items: center; gap: 6px;
        background: rgba(18, 22, 30, 0.92); color: #e7c96b;
        border: 1px solid rgba(212, 175, 55, 0.42); border-radius: 999px;
        padding: 5px 10px; font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 0.72rem; box-shadow: 0 6px 18px rgba(0,0,0,0.45);
        backdrop-filter: blur(8px);
      }
      #twelve-anchor-pill.visible { display: inline-flex; }
      #twelve-anchor-pill.is-on-pin {
        background: rgba(42, 34, 16, 0.94);
        border-color: rgba(231, 201, 107, 0.78);
        color: #f8e5a0;
        box-shadow: 0 6px 18px rgba(0,0,0,0.45), 0 0 0 1px rgba(231, 201, 107, 0.18);
      }
      @media (max-width: 720px) {
        #twelve-anchor-pill {
          bottom: calc(74px + env(safe-area-inset-bottom, 0px));
          left: 12px;
        }
      }
      #twelve-anchor-pill button {
        background: transparent; border: none; color: inherit; cursor: pointer;
        font: inherit; padding: 0 2px; line-height: 1.2;
      }
      #twelve-anchor-pill button:hover { color: #fff; }
      #twelve-back-hist-wrap { position: relative; display: inline-flex; align-items: center; margin-left: 2px; }
      #twelve-back-hist-menu {
        position: absolute; top: 100%; left: 0; margin-top: 4px; z-index: 10025;
        min-width: 220px; max-width: 300px;
        background: #141821; border: 1px solid rgba(212,175,55,0.32);
        border-radius: 8px; padding: 4px; box-shadow: 0 10px 26px rgba(0,0,0,0.55);
      }
      #twelve-back-hist-menu button {
        display: block; width: 100%; text-align: left;
        background: transparent; border: none; color: #e5e7eb;
        padding: 5px 8px; border-radius: 5px; cursor: pointer;
        font-size: 0.73rem; line-height: 1.3;
      }
      #twelve-back-hist-menu button:hover { background: rgba(212,175,55,0.16); color: #fde68a; }
      #twelve-back-hist-menu .tah-snip { display: block; font-size: 0.66rem; color: #9ca3af; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #twelve-anchor-pill #twelve-back-hist-wrap { margin-left: 2px; border-left: 1px solid rgba(212,175,55,0.28); padding-left: 5px; }
      #twelve-anchor-pill #twelve-back-hist-menu { top: auto; bottom: 100%; left: 0; margin-top: 0; margin-bottom: 6px; }
      #twelve-anchor-pill #twelve-back-hist-btn { padding: 0 3px; font-size: 0.72rem; color: inherit; background: transparent; border: none; }
      #twelve-anchor-pill { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
      #twelve-anchor-pill.is-dragging { cursor: grabbing; opacity: 0.92; transition: none !important; }
      #twelve-anchor-pill button { cursor: inherit; }
    `;
    document.head.appendChild(st);
  }

  const ANCHOR_PILL_POS_KEY = "twelve_anchor_pill_pos_v1";
  function makeAnchorPillDraggable(pill) {
    if (!pill || pill.dataset.dragBound) return;
    pill.dataset.dragBound = "1";
    pill.title = "Drag to move · Double-click to reset position";

    function clampPos(left, top) {
      const pad = 8;
      const r = pill.getBoundingClientRect();
      const maxL = Math.max(pad, window.innerWidth - r.width - pad);
      const maxT = Math.max(pad, window.innerHeight - r.height - pad);
      return {
        left: Math.min(Math.max(pad, left), maxL),
        top: Math.min(Math.max(pad, top), maxT),
      };
    }

    function applyPos(left, top) {
      const pos = clampPos(left, top);
      pill.style.left = `${Math.round(pos.left)}px`;
      pill.style.top = `${Math.round(pos.top)}px`;
      pill.style.right = "auto";
      pill.style.bottom = "auto";
      return pos;
    }

    try {
      const saved = JSON.parse(localStorage.getItem(ANCHOR_PILL_POS_KEY) || "null");
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        requestAnimationFrame(() => applyPos(saved.left, saved.top));
      }
    } catch (_e) {}

    let pointerId = null;
    let startX = 0, startY = 0, origLeft = 0, origTop = 0;
    let moved = false;
    let suppressClick = false;

    pill.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target.closest("#twelve-back-hist-menu")) return;
      pointerId = e.pointerId;
      const rect = pill.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      moved = false;
    });

    pill.addEventListener("pointermove", (e) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) {
        moved = true;
        pill.classList.add("is-dragging");
        try { pill.setPointerCapture?.(pointerId); } catch (_e) {}
      }
      e.preventDefault();
      applyPos(origLeft + dx, origTop + dy);
    });

    function endDrag(e) {
      if (pointerId === null || (e && e.pointerId !== pointerId)) return;
      try { pill.releasePointerCapture?.(pointerId); } catch (_e) {}
      pointerId = null;
      if (moved) {
        pill.classList.remove("is-dragging");
        suppressClick = true;
        const rect = pill.getBoundingClientRect();
        try {
          localStorage.setItem(ANCHOR_PILL_POS_KEY, JSON.stringify({ left: rect.left, top: rect.top }));
        } catch (_e) {}
        setTimeout(() => { suppressClick = false; }, 120);
      }
    }

    pill.addEventListener("pointerup", endDrag);
    pill.addEventListener("pointercancel", endDrag);

    // Prevent a drag release from triggering click on the anchor/clear/caret buttons
    pill.addEventListener("click", (e) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    }, true);

    // Double-click resets back to default CSS corner
    pill.addEventListener("dblclick", (e) => {
      if (e.target.closest("#twelve-back-hist-menu")) return;
      pill.style.left = "";
      pill.style.top = "";
      pill.style.right = "";
      pill.style.bottom = "";
      try { localStorage.removeItem(ANCHOR_PILL_POS_KEY); } catch (_e) {}
    });

    window.addEventListener("resize", () => {
      if (pill.style.left && pill.style.top) {
        applyPos(parseFloat(pill.style.left), parseFloat(pill.style.top));
      }
    });
  }

  let _lastPillState = "";
  function renderAnchorPill() {
    ensureStyles();
    let pill = document.getElementById("twelve-anchor-pill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "twelve-anchor-pill";
      document.body.appendChild(pill);
      makeAnchorPillDraggable(pill);
    }
    const drawer = document.getElementById("peek-drawer");
    const peekOpen = !!(drawer && drawer.classList.contains("open"));
    const anchorG = getAnchor();
    const curG = getCurG();
    const stateKey = `${peekOpen}|${anchorG || ""}|${curG || ""}`;
    if (stateKey === _lastPillState) return;
    _lastPillState = stateKey;

    if (!peekOpen && !anchorG) {
      if (pill.classList.contains("visible")) pill.classList.remove("visible");
      return;
    }
    if (!pill.classList.contains("visible")) pill.classList.add("visible");
    pill.classList.toggle("is-on-pin", Boolean(anchorG && anchorG === curG));

    if (anchorG && anchorG !== curG) {
      pill.innerHTML = `<button type="button" id="twelve-anchor-go" title="Return to anchored page (hotkey: ')">&#8617; ${formatPageLabel(anchorG)}</button><button type="button" id="twelve-anchor-clear" title="Clear anchor">&times;</button>`;
      document.getElementById("twelve-anchor-go")?.addEventListener("click", () => {
        if (typeof openPeekDrawer === "function") openPeekDrawer(anchorG);
      });
      document.getElementById("twelve-anchor-clear")?.addEventListener("click", () => setAnchor(null));
    } else if (anchorG && anchorG === curG) {
      pill.innerHTML = `<button type="button" id="twelve-anchor-clear" title="Anchored here — click or press ';' to unpin">&#9875; Pinned here &times;</button>`;
      document.getElementById("twelve-anchor-clear")?.addEventListener("click", () => setAnchor(null));
    } else {
      pill.innerHTML = `<button type="button" id="twelve-anchor-set" title="Drop a temporary return anchor here (hotkey: ';')">&#9875; Pin page</button>`;
      document.getElementById("twelve-anchor-set")?.addEventListener("click", () => {
        const g = getCurG();
        if (g) setAnchor(g);
      });
    }
    attachHistoryCaret();
  }

  function attachHistoryCaret() {
    const pill = document.getElementById("twelve-anchor-pill");
    if (!pill) return;
    const existing = document.getElementById("twelve-back-hist-wrap");
    if (existing) {
      if (existing.parentElement === pill) return;
      existing.remove();
    }

    const wrap = document.createElement("span");
    wrap.id = "twelve-back-hist-wrap";

    const caret = document.createElement("button");
    caret.type = "button";
    caret.id = "twelve-back-hist-btn";
    caret.className = "btn-card-act";
    caret.style.cssText = "padding:1px 6px;font-size:0.68rem;";
    caret.title = "Jump back to a recent page";
    caret.innerHTML = "&#9662;";

    caret.addEventListener("click", (e) => {
      e.stopPropagation();
      const existing = document.getElementById("twelve-back-hist-menu");
      if (existing) { existing.remove(); return; }
      const items = getHistoryItems(getCurG());
      const menu = document.createElement("div");
      menu.id = "twelve-back-hist-menu";
      if (!items.length) {
        menu.innerHTML = `<div style="padding:6px 8px;font-size:0.71rem;color:#9ca3af;">No recent pages yet.</div>`;
      } else {
        const fmtAgo = (ts) => {
          if (!ts) return "";
          const s = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
          if (s < 60) return "just now";
          const m = Math.floor(s / 60);
          if (m < 60) return `${m}m ago`;
          const h = Math.floor(m / 60);
          if (h < 24) return `${h}h ago`;
          const d = Math.floor(h / 24);
          return d < 7 ? `${d}d ago` : new Date(Number(ts)).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        };
        menu.innerHTML = items.map(it => {
          const ago = fmtAgo(it.ts);
          return `<button type="button" data-tah-g="${it.g}"><strong>${it.label}</strong> <span style="opacity:0.65;">(#${it.g})</span>${ago ? ` <span style="opacity:0.5;font-size:0.64rem;margin-left:auto;">${ago}</span>` : ""}${it.snip ? `<span class="tah-snip">${it.snip.replace(/</g, "&lt;")}</span>` : ""}</button>`;
        }).join("");
        menu.querySelectorAll("[data-tah-g]").forEach(btn => {
          btn.addEventListener("click", () => {
            menu.remove();
            if (typeof openPeekDrawer === "function") openPeekDrawer(Number(btn.dataset.tahG));
          });
        });
      }
      wrap.appendChild(menu);
    });

    wrap.appendChild(caret);
    pill.appendChild(wrap);
  }

  document.addEventListener("click", (e) => {
    const menu = document.getElementById("twelve-back-hist-menu");
    if (menu && !e.target.closest("#twelve-back-hist-wrap")) menu.remove();
  });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(tag) || document.activeElement?.isContentEditable) return;
    const drawer = document.getElementById("peek-drawer");
    if (!drawer || !drawer.classList.contains("open")) return;

    if (e.key === ";") {
      const curG = getCurG();
      if (!curG) return;
      setAnchor(getAnchor() === curG ? null : curG);
    } else if (e.key === "'") {
      const anchorG = getAnchor();
      if (anchorG && typeof openPeekDrawer === "function") openPeekDrawer(anchorG);
    }
  });

  let _moTimer = null;
  const mo = new MutationObserver((mutations) => {
    const relevant = mutations.some((m) => {
      const t = m.target;
      if (!t || !t.closest) return true;
      return !t.closest("#twelve-anchor-pill") && !t.closest("#twelve-back-hist-wrap");
    });
    if (!relevant || _moTimer) return;
    _moTimer = setTimeout(() => {
      _moTimer = null;
      attachHistoryCaret();
      renderAnchorPill();
    }, 80);
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  setTimeout(() => { attachHistoryCaret(); renderAnchorPill(); }, 200);
})();
