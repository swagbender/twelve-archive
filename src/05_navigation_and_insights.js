(function initDeepLinksShortcutsAndInsights() {
  window.Twelve = window.Twelve || {};
  const qEl = document.getElementById("q");
  const volEl = document.getElementById("volFilter");
  const fromEl = document.getElementById("dateFrom");
  const toEl = document.getElementById("dateTo");
  const fuzzyEl = document.getElementById("fuzzy");
  const clearBtn = document.getElementById("clearFilters");
  const resEl = document.getElementById("results");
  const drawer = document.getElementById("peek-drawer");
  const closePeekBtn = document.getElementById("peek-close-btn");
  const copyLinkBtn = document.getElementById("peek-copy-link-btn");
  const fixToggleBtn = document.getElementById("peek-fix-toggle-btn");
  const sparkBox = document.getElementById("sparkline-box");
  const insightsStrip = document.getElementById("insights-strip");
  const volDistGroup = document.getElementById("vol-dist-group");
  const conceptChips = document.getElementById("concept-chips");
  if (!qEl) return;

  let activeCardIdx = -1;
  let activePeekPage = null;
  let suppressUrlWrite = false;

  // --- A. Deep-Link Query Parameters (?q=...&p=...&v=...&from=...&to=...) ---
  function readUrlParams() {
    const raw = location.search && location.search.length > 1
      ? location.search.slice(1)
      : (location.hash.startsWith("#") ? location.hash.slice(1) : "");
    return new URLSearchParams(raw);
  }

  function writeUrlState(pushHistory = false) {
    if (suppressUrlWrite) return;
    const params = new URLSearchParams();
    const isFullReader = Boolean(drawer && drawer.classList.contains("open") && activePeekPage && window.__twelveDrawerMode === "reader");
    if (!isFullReader) {
      if (qEl.value.trim()) params.set("q", qEl.value.trim());
      if (volEl && volEl.value) params.set("v", volEl.value);
      if (fromEl && fromEl.value) params.set("from", fromEl.value);
      if (toEl && toEl.value) params.set("to", toEl.value);
      if (fuzzyEl && !fuzzyEl.checked) params.set("fuzzy", "0");
    }
    if (drawer && drawer.classList.contains("open") && activePeekPage) {
      params.set("p", String(activePeekPage));
      if (isFullReader) {
        params.set("mode", "reader");
      }
    }
    const qs = params.toString();
    const target = qs ? `${location.pathname}?${qs}` : location.pathname;
    if (target === `${location.pathname}${location.search}`) return;
    if (pushHistory) history.pushState(null, "", target);
    else history.replaceState(null, "", target);
  }

  // --- Scribe Mode Toggle (hides OCR Fix workbench from public visitors by default) ---
  const SCRIBE_KEY = "twelve_scribe_mode_v1";
  function applyScribeMode(enabled) {
    const on = Boolean(enabled);
    document.body.classList.toggle("is-admin", on);
    const btn = document.getElementById("twelve-scribe-toggle-btn");
    if (btn) {
      btn.textContent = on ? "On (Scribe Mode)" : "Off (Reader View)";
      btn.classList.toggle("is-starred", on);
    }
    if (!on) {
      const fixPanel = document.getElementById("ocr-fix-panel");
      if (fixPanel) fixPanel.classList.remove("open");
      const syncModal = document.getElementById("twelve-sync-modal");
      if (syncModal) syncModal.style.display = "none";
    }
  }

  window.toggleTwelveScribeMode = function(forceVal) {
    const next = typeof forceVal === "boolean"
      ? forceVal
      : !document.body.classList.contains("is-admin");
    try { localStorage.setItem(SCRIBE_KEY, next ? "1" : "0"); } catch (_e) {}
    applyScribeMode(next);
  };

  try {
    applyScribeMode(localStorage.getItem(SCRIBE_KEY) === "1");
  } catch (_e) {
    applyScribeMode(false);
  }

  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey && (e.key === "S" || e.key === "s")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.toggleTwelveScribeMode();
    }
  }, true);

  function applyUrlState() {
    const params = readUrlParams();
    suppressUrlWrite = true;
    try {
      const scribeParam = params.get("scribe");
      if (scribeParam === "1" || scribeParam === "0") {
        window.toggleTwelveScribeMode?.(scribeParam === "1");
      }

      if (qEl) qEl.value = params.get("q") || "";
      if (volEl) volEl.value = params.get("v") || "";
      if (fromEl) fromEl.value = params.get("from") || "";
      if (toEl) toEl.value = params.get("to") || "";
      if (fuzzyEl) fuzzyEl.checked = params.get("fuzzy") !== "0";
      qEl.dispatchEvent(new Event("input"));

      const gParam = Number(params.get("g") || 0);
      const pParam = Number(params.get("p") || 0);
      const targetPage = gParam || pParam;
      const isReadHost = location.hostname.startsWith("read.");
      const modeParam = params.get("mode") || (gParam > 0 || (isReadHost && !params.get("q")) ? "reader" : "");
      if (modeParam === "reader" && typeof window.openCodexReader === "function") {
        const last = targetPage > 0 ? null : loadReaderState().last;
        const resumeG = targetPage > 0 ? targetPage : (last && Number(last.g) > 0 ? Number(last.g) : 1);
        const resumeScroll = targetPage > 0 ? 0 : (last && Number(last.scroll) > 0 ? Number(last.scroll) : 0);
        window.openCodexReader(resumeG, resumeScroll);
      } else if (targetPage > 0 && typeof window.openPeekDrawer === "function") {
        window.__twelveDrawerMode = "peek";
        window.openPeekDrawer(targetPage);
      } else if (drawer && drawer.classList.contains("open") && closePeekBtn) {
        closePeekBtn.click();
      }
    } finally {
      suppressUrlWrite = false;
    }
  }

  // Subscribe to twelve:pagechange to track activePeekPage + sync ?p= without wrapping openPeekDrawer
  window.addEventListener("twelve:pagechange", (e) => {
    const g = e && e.detail && e.detail.g;
    activePeekPage = Number(g) || null;
    if (window.Twelve) window.Twelve.activePeekPage = activePeekPage;
    highlightCardByPage(activePeekPage);
    writeUrlState(false);
  });

  if (closePeekBtn) {
    closePeekBtn.addEventListener("click", () => {
      activePeekPage = null;
    if (window.Twelve) window.Twelve.activePeekPage = null;
      writeUrlState(false);
    });
  }

  if (copyLinkBtn) {
    copyLinkBtn.addEventListener("click", () => {
      writeUrlState(false);
      navigator.clipboard.writeText(location.href).then(() => {
        const prev = copyLinkBtn.textContent;
        copyLinkBtn.textContent = "Link Copied!";
        setTimeout(() => { copyLinkBtn.textContent = prev; }, 1800);
      });
    });
  }

  [qEl, volEl, fromEl, toEl, fuzzyEl].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", () => writeUrlState(false));
    el.addEventListener("change", () => writeUrlState(false));
  });
  if (clearBtn) clearBtn.addEventListener("click", () => setTimeout(() => writeUrlState(false), 0));
  window.addEventListener("popstate", applyUrlState);
  window.addEventListener("hashchange", applyUrlState);

  // --- B. Vim-Style Result Navigation (j / k / f) ---
  function getResultCards() {
    return resEl ? Array.from(resEl.querySelectorAll(".card")) : [];
  }

  function extractCardPage(card) {
    if (!card) return null;
    if (card.dataset && card.dataset.g) return Number(card.dataset.g);
    const btn = card.querySelector("[data-peek-g], [onclick*='openPeekDrawer']");
    if (btn && btn.dataset && btn.dataset.peekG) return Number(btn.dataset.peekG);
    const m = (btn?.getAttribute("onclick") || card.innerHTML).match(/openPeekDrawer\((\d+)\)/);
    return m ? Number(m[1]) : null;
  }

  function highlightCardByPage(g) {
    const cards = getResultCards();
    cards.forEach((c, i) => {
      const cg = extractCardPage(c);
      if (g && cg === g) {
        c.classList.add("is-active-card");
        activeCardIdx = i;
      } else {
        c.classList.remove("is-active-card");
      }
    });
  }

  function stepResultCard(delta) {
    const cards = getResultCards();
    if (!cards.length) return;
    activeCardIdx = Math.max(0, Math.min(cards.length - 1, activeCardIdx + delta));
    cards.forEach((c, i) => c.classList.toggle("is-active-card", i === activeCardIdx));
    const card = cards[activeCardIdx];
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const g = extractCardPage(card);
    if (g && typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(g);
    }
  }

  function openOrResumeReader() {
    if (!(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "twelvearchive.org") {
      const _last = (typeof loadReaderState === "function" ? loadReaderState().last : null) || {};
      const _qs = new URLSearchParams();
      if (Number(_last.g) > 0) _qs.set("g", String(Number(_last.g)));
      if (Number(_last.scroll) > 0) _qs.set("scroll", String(Math.round(Number(_last.scroll))));
      location.href = "https://read.twelvearchive.org/" + (_qs.toString() ? "?" + _qs.toString() : "");
      return;
    }
    if (typeof window.openCodexReader === "function") {
      window.openCodexReader();
      return;
    }
    if (typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(1);
    }
  }
  window.openOrResumeReader = openOrResumeReader;

  // Mount "Reader (⌥O)" pill in top toolbar
  setTimeout(() => {
    const grp = document.getElementById("twelve-search-tools-group")
      || (document.getElementById("main-dict-btn") && document.getElementById("main-dict-btn").parentNode);
    if (grp && !document.getElementById("top-reader-btn")) {
      const rBtn = document.createElement("button");
      rBtn.type = "button";
      rBtn.id = "top-reader-btn";
      rBtn.className = "btn-card-act is-starred";
      rBtn.style.cssText = "white-space:nowrap;flex-shrink:0;font-weight:700;padding:6px 14px;background:rgba(212,175,55,0.24);border-color:rgba(212,175,55,0.78);color:#fde68a;box-shadow:0 0 14px rgba(212,175,55,0.28);margin-right:4px;";
      if (!document.getElementById("twelve-explore-hierarchy-css")) {
        const st = document.createElement("style");
        st.id = "twelve-explore-hierarchy-css";
        st.textContent = `
          #top-reader-btn {
            position: relative;
            font-weight: 700 !important;
            padding: 6px 15px !important;
            background: #d4af37 !important;
            border-color: #e5c65e !important;
            color: #111318 !important;
            box-shadow: 0 2px 14px rgba(212, 175, 55, 0.32) !important;
            margin-right: 12px !important;
          }
          #top-reader-btn:hover {
            background: #e5c65e !important;
            border-color: #fde68a !important;
            color: #0b0c10 !important;
          }
          #top-reader-btn::after {
            content: "";
            position: absolute;
            right: -9px;
            top: 20%;
            height: 60%;
            width: 1px;
            background: rgba(255, 255, 255, 0.16);
            pointer-events: none;
          }
          .twelve-explore-bar .btn-card-act:not(#top-reader-btn) {
            background: transparent !important;
            border-color: transparent !important;
            box-shadow: none !important;
            color: rgba(235, 232, 224, 0.68) !important;
            font-size: 0.77rem !important;
            padding: 4px 8px !important;
            transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
          }
          .twelve-explore-bar .btn-card-act:not(#top-reader-btn):hover {
            color: #f5f3ee !important;
            background: rgba(255, 255, 255, 0.06) !important;
            border-color: rgba(255, 255, 255, 0.14) !important;
          }
        `;
        document.head.appendChild(st);
      }
      if (grp) grp.classList.add("twelve-explore-bar");
      rBtn.textContent = "Reader (o)";
      rBtn.title = "Open / Resume Codex Reader (o)";
      rBtn.addEventListener("click", (e) => {
        e.preventDefault();
        if (!(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "twelvearchive.org") {
          location.href = "https://read.twelvearchive.org/";
          return;
        }
        openOrResumeReader();
      });
      const afterExplore = grp.querySelector("button") || null; grp.insertBefore(rBtn, afterExplore);
    }
  }, 220);

  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(tag) || Boolean(document.activeElement && document.activeElement.isContentEditable);
    if (!isTyping && e.key && e.key.toLowerCase() === "o" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      const drawerEl = document.getElementById("peek-drawer");
      if (!drawerEl || !drawerEl.classList.contains("open")) {
        e.preventDefault();
        openOrResumeReader();
        return;
      }
    }
    if (isTyping) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === "j") {
      e.preventDefault();
      stepResultCard(1);
    } else if (e.key === "k") {
      e.preventDefault();
      stepResultCard(-1);
    } else if (e.key === "f") {
      if (drawer && drawer.classList.contains("open") && fixToggleBtn) {
        e.preventDefault();
        fixToggleBtn.click();
      }
    } else if (e.key === "s") {
      const spreadBtn = document.getElementById("peek-spread-btn");
      if (drawer && drawer.classList.contains("open") && spreadBtn) {
        e.preventDefault();
        spreadBtn.click();
      }
    } else if (e.key === "n") {
      const notesBtn = document.getElementById("peek-notes-toggle-btn");
      if (drawer && drawer.classList.contains("open") && notesBtn) {
        e.preventDefault();
        notesBtn.click();
      }
    } else if (e.key === "p") {
      const filterBtn = document.getElementById("peek-scan-filter-btn");
      if (drawer && drawer.classList.contains("open") && filterBtn) {
        e.preventDefault();
        filterBtn.click();
      }
    } else if (e.key === "w") {
      const fitBtn = document.getElementById("pdf-fit-width");
      if (drawer && drawer.classList.contains("open") && fitBtn) {
        e.preventDefault();
        fitBtn.click();
      }
    } else if (e.key === "-" || e.key === "_") {
      const zOut = document.getElementById("pdf-zoom-out");
      if (drawer && drawer.classList.contains("open") && zOut) {
        e.preventDefault();
        zOut.click();
      }
    } else if (e.key === "+" || e.key === "=") {
      const zIn = document.getElementById("pdf-zoom-in");
      if (drawer && drawer.classList.contains("open") && zIn) {
        e.preventDefault();
        zIn.click();
      }
    } else if (e.key === "r") {
      const reflowBtn = document.getElementById("peek-reflow-btn");
      if (drawer && drawer.classList.contains("open") && reflowBtn) {
        e.preventDefault();
        reflowBtn.click();
      }
    } else if (e.key && e.key.toLowerCase() === "z") {
      if (drawer && drawer.classList.contains("open") && window.toggleZenMode) {
        e.preventDefault();
        window.toggleZenMode();
      }
    } else if (e.key === "?" || (e.code === "Slash" && e.shiftKey)) {
      if (window.toggleShortcutModal) {
        e.preventDefault();
        window.toggleShortcutModal();
      }
    } else if (e.key === ".") {
      const setPlaceBtnEl = document.getElementById("peek-set-place-btn");
      if (drawer && drawer.classList.contains("open") && setPlaceBtnEl) {
        e.preventDefault();
        setPlaceBtnEl.click();
      }
    } else if (e.key === "<") {
      if (drawer && drawer.classList.contains("open") && window.Twelve && typeof window.Twelve.stepActiveEntity === "function") {
        if (window.Twelve.stepActiveEntity(-1)) {
          e.preventDefault();
          return;
        }
      }
    } else if (e.key === ">") {
      if (drawer && drawer.classList.contains("open") && window.Twelve && typeof window.Twelve.stepActiveEntity === "function") {
        if (window.Twelve.stepActiveEntity(1)) {
          e.preventDefault();
          return;
        }
      }
    } else if (e.key === "h") {
      const hlBtn = document.getElementById("peek-clear-hl-btn");
      if (drawer && drawer.classList.contains("open") && hlBtn && hlBtn.style.display !== "none") {
        e.preventDefault();
        hlBtn.click();
      }
    } else if (e.key && e.key.toLowerCase() === "g") {
      if (window.openGotoModal) {
        e.preventDefault();
        window.openGotoModal();
      }
    } else if (e.key === "Escape") {
      if (e.defaultPrevented) return;
      const scModal = document.getElementById("twelve-shortcut-modal");
      if (scModal && scModal.classList.contains("open")) {
        e.preventDefault();
        scModal.classList.remove("open");
        return;
      }
      const gotoModalEl = document.getElementById("twelve-goto-modal");
      if (gotoModalEl && gotoModalEl.classList.contains("open")) {
        e.preventDefault();
        gotoModalEl.classList.remove("open");
        return;
      }
      const ocrFixPanelEl = document.getElementById("ocr-fix-panel");
      if (ocrFixPanelEl && ocrFixPanelEl.classList.contains("open")) {
        e.preventDefault();
        ocrFixPanelEl.classList.remove("open");
        return;
      }
      if (drawer && drawer.classList.contains("open") && drawer.classList.contains("is-zen") && window.toggleZenMode) {
        e.preventDefault();
        window.toggleZenMode(false);
        return;
      }
      if (drawer && drawer.classList.contains("open") && closePeekBtn) {
        e.preventDefault();
        closePeekBtn.click();
      }
    }
  });

  // --- C. Volume Distribution & Co-Occurring Concept Insights ---
  const STOPWORDS = new Set([
    "the","and","that","have","for","not","with","you","this","but","his","from","they",
    "say","her","she","will","one","all","would","there","their","what","out","about",
    "who","get","which","when","make","can","like","time","just","him","know","take",
    "into","year","your","some","could","them","see","other","than","then","now","look",
    "only","come","its","over","think","also","back","after","use","two","how","our",
    "work","first","well","way","even","new","want","because","any","these","give","most",
    "page","volume","notes","more","very","much","been","were","was","are","has","had","does"
  ]);

  function updateInsights() {
    if (!insightsStrip || !volDistGroup || !conceptChips || typeof PAGES === "undefined") return;
    const rawTerm = qEl.value.trim();
    const curVol = volEl ? volEl.value : "";
    if (!rawTerm && !curVol) {
      insightsStrip.style.display = "none";
      return;
    }

    // Match active query tokens across PAGES to compute Volume breakdown + co-occurring terms
    const cleanTokens = rawTerm
      .toLowerCase()
      .replace(/["()]/g, " ")
      .split(new RegExp("\\s+"))
      .filter(t => t && t !== "or" && t !== "and" && !t.startsWith("-") && t.length >= 2);

    const volCounts = { I: 0, II: 0, III: 0 };
    const freq = new Map();
    let matchedDocs = 0;

    for (let i = 0; i < PAGES.length; i++) {
      const p = PAGES[i];
      const txt = p.x.toLowerCase();
      let hit = true;
      for (let j = 0; j < cleanTokens.length; j++) {
        if (!txt.includes(cleanTokens[j])) { hit = false; break; }
      }
      if (!hit) continue;
      if (volCounts[p.v] !== undefined) volCounts[p.v]++;
      if (curVol && p.v !== curVol) continue;
      matchedDocs++;

      if (matchedDocs <= 400) {
        const words = txt.match(/[a-z]{4,}/g) || [];
        const seen = new Set();
        for (let w = 0; w < words.length; w++) {
          const tok = words[w];
          if (STOPWORDS.has(tok) || cleanTokens.includes(tok) || seen.has(tok)) continue;
          seen.add(tok);
          freq.set(tok, (freq.get(tok) || 0) + 1);
        }
      }
    }

    const totalHits = volCounts.I + volCounts.II + volCounts.III;
    if (!totalHits) {
      insightsStrip.style.display = "none";
      return;
    }

    if (sparkBox) sparkBox.style.display = "block";
    insightsStrip.style.display = "flex";

    volDistGroup.innerHTML = ["I", "II", "III"].map(v => {
      const c = volCounts[v];
      const pct = Math.round((c / totalHits) * 100);
      const isAct = curVol === v ? " active" : "";
      return `<button type="button" class="vol-pill${isAct}" data-insight-vol="${v}">Vol ${v}: ${c} (${pct}%)</button>`;
    }).join("");

    volDistGroup.querySelectorAll("[data-insight-vol]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!volEl) return;
        const v = btn.dataset.insightVol;
        volEl.value = volEl.value === v ? "" : v;
        volEl.dispatchEvent(new Event("change"));
      });
    });

    const topTerms = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    if (topTerms.length) {
      conceptChips.innerHTML = `<span style="color:var(--muted);">Related:</span>` + topTerms.map(([w, cnt]) =>
        `<button type="button" class="concept-chip" data-insight-term="${w}">+ ${w} (${cnt})</button>`
      ).join("");
      conceptChips.querySelectorAll("[data-insight-term]").forEach(btn => {
        btn.addEventListener("click", () => {
          const w = btn.dataset.insightTerm;
          qEl.value = qEl.value.trim() ? `${qEl.value.trim()} ${w}` : w;
          qEl.dispatchEvent(new Event("input"));
        });
      });
    } else {
      conceptChips.innerHTML = "";
    }
  }

  [qEl, volEl, fromEl, toEl].forEach(el => {
    if (!el) return;
    el.addEventListener("input", () => setTimeout(updateInsights, 0));
    el.addEventListener("change", () => setTimeout(updateInsights, 0));
  });
  if (clearBtn) clearBtn.addEventListener("click", () => setTimeout(updateInsights, 0));

  // --- D. Persistent Per-Volume Reader Mode (localStorage) ---
  const READER_KEY = "twelve_reader_progress_v1";
  const resumeBar = document.getElementById("reader-resume-bar");
  const peekBody = document.querySelector("#peek-drawer .peek-body") || document.getElementById("peek-text");

  window.Twelve = window.Twelve || {};
  window.Twelve.loadReaderState = loadReaderState;
  function loadReaderState() {
    try {
      const raw = JSON.parse(localStorage.getItem(READER_KEY) || "{}");
      return (raw && typeof raw === "object") ? raw : {};
    } catch (_e) {
      return {};
    }
  }

  window.__twelveSaveReaderPage = function(g, scrollTop, immediate) { return saveReaderPage(g, scrollTop, immediate); };
  function saveReaderPage(g, scrollTop = 0, force = false) {
    if (!force && window.__twelveDrawerMode !== "reader") return;
    if (typeof PAGE_BY_G === "undefined") return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    const st = loadReaderState();
    st.vols = st.vols || {};
    const prevVolPos = st.vols[p.v];
    // Only advance volume place when reading forward or stepping nearby (<= 2 pages), unless forced
    const isSequentialOrAhead = !prevVolPos || p.g >= prevVolPos.g || Math.abs(p.g - prevVolPos.g) <= 2;
    if (force || isSequentialOrAhead) {
      const entry = { g: p.g, v: p.v, l: p.l, d: p.d, scroll: scrollTop, ts: Date.now() };
      st.vols[p.v] = entry;
      st.last = entry;
      try {
        localStorage.setItem(READER_KEY, JSON.stringify(st));
      } catch (_e) {}
      renderResumeBar();
      pushCloudProgress(st);
    }
  }

  const SYNC_API = "https://api.twelvearchive.org/progress";
  let _syncPushTimer = null;

  function getSyncToken() {
    try { return localStorage.getItem("twelve_sync_token") || ""; } catch (_e) { return ""; }
  }

  function pushCloudProgress(st) {
    const token = getSyncToken();
    if (!token) return;
    if (_syncPushTimer) clearTimeout(_syncPushTimer);
    _syncPushTimer = setTimeout(() => {
      const sync = window.Twelve && window.Twelve.cloudSync;
      if (sync && typeof sync.pushNow === "function") {
        sync.pushNow().catch(() => {});
        return;
      }
      fetch(SYNC_API, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + token,
        },
        body: JSON.stringify(st),
        keepalive: true,
      }).catch(() => {});
    }, 2500);
  }

  function pullCloudProgress() {
    const token = getSyncToken();
    if (!token) return;
    fetch(SYNC_API, {
      headers: { "Authorization": "Bearer " + token },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((remote) => {
        if (!remote || !remote.last || !remote.last.ts) return;
        const local = loadReaderState();
        const localTs = (local && local.last && local.last.ts) || 0;
        if (remote.last.ts > localTs) {
          try {
            localStorage.setItem(READER_KEY, JSON.stringify(remote));
          } catch (_e) {}
          renderResumeBar();
        }
      })
      .catch(() => {});
  }

  (function captureSyncTokenFromHash() {
    try {
      const m = location.hash.match(/sync=([A-Za-z0-9_-]+)/);
      if (m) {
        localStorage.setItem("twelve_sync_token", m[1]);
        history.replaceState(null, "", location.pathname + location.search);
      }
    } catch (_e) {}
  })();

  if (!(window.Twelve && window.Twelve.cloudSync)) {
    pullCloudProgress();
  }

  const setPlaceBtn = document.getElementById("peek-set-place-btn");
  if (setPlaceBtn) {
    setPlaceBtn.addEventListener("click", () => {
      if (!activePeekPage) return;
      saveReaderPage(activePeekPage, peekBody ? (peekBody.scrollTop || 0) : 0, true);
      try {
        const PLACES_KEY = "twelve_places_history_v1";
        const cur = JSON.parse(localStorage.getItem(PLACES_KEY) || "[]");
        const list = (Array.isArray(cur) ? cur : []).filter((it) => Number(it && it.g) !== Number(activePeekPage));
        list.unshift({ g: Number(activePeekPage), ts: Date.now() });
        localStorage.setItem(PLACES_KEY, JSON.stringify(list.slice(0, 5)));
      } catch (_) {}
      const orig = setPlaceBtn.textContent;
      setPlaceBtn.textContent = "Place Set!";
      setPlaceBtn.classList.add("is-starred");
      setTimeout(() => {
        setPlaceBtn.textContent = orig;
        setPlaceBtn.classList.remove("is-starred");
      }, 1600);
    });
  }

  function firstPageOfVolume(vol) {
    if (typeof PAGES === "undefined") return 1;
    const found = PAGES.find(p => p.v === vol);
    return found ? found.g : 1;
  }

  function renderResumeBar() {
    if (!resumeBar || typeof PAGES === "undefined" || !PAGES.length) return;
    const st = loadReaderState();
    const vols = st.vols || {};
    const volOrder = ["I", "II", "III"];

    const fmtDate = (pageObj, fallbackD) => {
      if (pageObj && typeof window.formatPageDateDisplay === "function") {
        const res = window.formatPageDateDisplay(pageObj);
        if (res && res.text) return res.text;
      }
      return fallbackD || "";
    };

    const buttonsHtml = volOrder.map(v => {
      const saved = (vols && vols[v]) || (st.last && st.last.v === v ? st.last : null);
      if (saved && saved.g) {
        const volTotal = PAGES.filter(x => x.v === v).length || 1;
        const pct = Math.min(100, Math.max(1, Math.round((saved.l / volTotal) * 100)));
        const pageObj = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(Number(saved.g)) : null;
        const dt = fmtDate(pageObj, saved.d);
        const dtPart = dt ? ` &middot; ${dt}` : "";
        const barBg = `background-image:linear-gradient(90deg, rgba(212,175,55,0.28) ${pct}%, transparent ${pct}%);`;
        return `<button type="button" class="btn-card-act is-starred" data-resume-g="${saved.g}" data-resume-scroll="${saved.scroll || 0}" style="${barBg}">Vol ${v} &middot; p. ${saved.l}${dtPart} (${pct}%)</button>`;
      }
      const startG = firstPageOfVolume(v);
      return `<button type="button" class="btn-card-act" data-resume-g="${startG}" data-resume-scroll="0">Start Vol ${v}</button>`;
    }).join("");

    const primaryG = (st.last && st.last.g) ? st.last.g : firstPageOfVolume("I");
    const primaryScroll = (st.last && st.last.scroll) ? st.last.scroll : 0;
    const primaryPageObj = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(Number(primaryG)) : null;
    const primaryDate = fmtDate(primaryPageObj, st.last && st.last.d);

    const primaryLabel = st.last && st.last.g
      ? `Continue Reading &mdash; Vol ${st.last.v}, p. ${st.last.l}${primaryDate ? ` (${primaryDate})` : ""}`
      : `Start Reading &mdash; Vol I, p. 1`;

    const rawSnippet = primaryPageObj && primaryPageObj.x
      ? primaryPageObj.x.replace(/\s+/g, " ").trim().slice(0, 72)
      : "";
    const snippetHtml = rawSnippet
      ? `<div style="font-size:0.74rem;opacity:0.72;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;" title="${rawSnippet.replace(/"/g, "&quot;")}">&ldquo;${rawSnippet}${primaryPageObj.x.length > 72 ? "&hellip;" : ""}&rdquo;</div>`
      : `<div style="font-size:0.74rem;opacity:0.72;width:100%;">Full-screen reading with notes &amp; progress</div>`;

    const existingSyncBtn = document.getElementById("home-cloud-sync-btn");

    resumeBar.style.display = "flex";
    resumeBar.style.flexDirection = "column";
    resumeBar.style.alignItems = "stretch";
    resumeBar.style.gap = "6px";
    resumeBar.style.padding = "9px 12px";
    resumeBar.style.boxSizing = "border-box";
    resumeBar.innerHTML = `
      <div class="reader-resume-top" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;width:100%;">
        <button type="button" class="btn-card-act is-starred" data-resume-g="${primaryG}" data-resume-scroll="${primaryScroll}" style="font-weight:600;font-size:0.86rem;padding:5px 13px;white-space:nowrap;box-shadow:0 2px 10px rgba(212,175,55,0.22);">${primaryLabel}</button>
      </div>
      <div class="reader-vol-btns" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;width:100%;">${buttonsHtml}</div>
      ${snippetHtml}
    `;

    if (existingSyncBtn) {
      existingSyncBtn.style.marginLeft = "auto";
      const topRow = resumeBar.querySelector(".reader-resume-top");
      if (topRow) topRow.appendChild(existingSyncBtn);
    }

    resumeBar.querySelectorAll("[data-resume-g]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = Number(btn.dataset.resumeG);
        const sc = Number(btn.dataset.resumeScroll || 0);
        if (typeof window.openCodexReader === "function") {
          window.openCodexReader(g, sc);
        }
      });
    });
  }

  window.addEventListener("twelve:beforepagechange", (e) => {
    const g = e.detail && e.detail.g;
    const fromG = Number(activePeekPage || 0);
    const toG = Number(g || 0);
    if (!window.__twelveSuppressPush && fromG && toG && Math.abs(toG - fromG) > 2) {
      const stack = window.__twelveJumpBackStack || (window.__twelveJumpBackStack = []);
      if (stack[stack.length - 1] !== fromG) stack.push(fromG);
      if (stack.length > 20) stack.shift();
    }
  });
  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
      saveReaderPage(g, 0, false);
  });

  if (peekBody) {
    let scrollTimer = null;
    peekBody.addEventListener("scroll", () => {
      if (!activePeekPage) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        saveReaderPage(activePeekPage, peekBody.scrollTop || 0);
      }, 250);
    });
  }

  if (window.Twelve) {
    window.Twelve.activePeekPage = activePeekPage;
    window.Twelve.applyUrlState = applyUrlState;
    window.Twelve.renderResumeBar = renderResumeBar;
    window.Twelve.updateInsights = updateInsights;
  }
})();
