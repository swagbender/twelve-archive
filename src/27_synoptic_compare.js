(function initSynopticCompare() {
  const drawer = document.getElementById("peek-drawer");
  const peekBody = document.getElementById("peek-body");
  const pdfPane = document.getElementById("peek-pdf-pane");
  if (!drawer || !peekBody || !pdfPane) return;

  let synopticActive = false;
  let compareG = null;
  let dockedScripture = null;
  let savedPdfDisplay = "";

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function findPageObj(gNum) {
    const g = Number(gNum);
    if (!Number.isFinite(g) || g < 1) return null;
    if (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.has(g)) return PAGE_BY_G.get(g);
    if (typeof PAGES !== "undefined" && Array.isArray(PAGES)) {
      return PAGES.find((item) => Number(item.g) === g) || null;
    }
    return null;
  }

  function ensureComparePane() {
    let pane = document.getElementById("synoptic-compare-pane");
    if (pane) return pane;

    pane = document.createElement("div");
    pane.id = "synoptic-compare-pane";
    pane.style.cssText = [
      "display:none",
      "flex:1 1 50%",
      "min-width:0",
      "flex-direction:column",
      "border-right:1px solid rgba(212,175,55,0.28)",
      "background:rgba(12,16,26,0.92)",
      "overflow:hidden"
    ].join(";");

    pane.innerHTML = `
      <div id="synoptic-compare-toolbar" style="display:flex !important;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:7px 12px;border-bottom:1px solid rgba(212,175,55,0.28);background:rgba(20,26,40,0.98);flex-shrink:0;min-height:34px;z-index:2;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;">
          <span style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;letter-spacing:0.06em;text-transform:uppercase;color:#7ee2ce;font-weight:600;">Synoptic Echo</span>
          <span id="synoptic-compare-meta" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#f3d98b;"></span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
          <button type="button" id="synoptic-prev-btn" class="btn-card-act" style="padding:2px 7px;font-size:0.72rem;" title="Previous comparison page">&larr;</button>
          <input type="number" id="synoptic-jump-input" min="1" max="9610" placeholder="#" aria-label="Compare Global page number" style="width:62px;padding:2px 6px;font-size:0.72rem;border-radius:6px;border:1px solid rgba(212,175,55,0.32);background:rgba(15,23,42,0.9);color:#f3efe6;font-family:'JetBrains Mono',monospace;" />
          <button type="button" id="synoptic-next-btn" class="btn-card-act" style="padding:2px 7px;font-size:0.72rem;" title="Next comparison page">&rarr;</button>
          <button type="button" id="synoptic-swap-btn" class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;color:#fde68a;" title="Load this comparison page as the main reader page">Open Main &#8644;</button>
          <button type="button" id="synoptic-thread-pair-btn" class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;color:#7ee2ce;border-color:rgba(126,226,206,0.38);" title="Save both pages together into a Commonplace Thread">+ Thread Pair</button>
          <button type="button" id="synoptic-close-btn" class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;" title="Exit Synoptic Compare (Esc)">&times; Exit</button>
        </div>
      </div>
      <div id="synoptic-compare-motifs" style="display:none;padding:5px 12px;gap:5px;flex-wrap:wrap;border-bottom:1px solid rgba(212,175,55,0.16);background:rgba(255,255,255,0.02);"></div>
      <div id="synoptic-compare-scroll" style="flex:1 1 auto;overflow-y:auto;padding:14px 16px;">
        <pre id="synoptic-compare-pre" style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:Georgia,'Times New Roman',serif;font-size:0.96rem;line-height:1.68;color:#eceef4;"></pre>
      </div>
    `;

    peekBody.insertBefore(pane, pdfPane);

    pane.querySelector("#synoptic-prev-btn").addEventListener("click", () => {
      if (compareG && findPageObj(compareG - 1)) renderComparePage(compareG - 1);
    });
    pane.querySelector("#synoptic-next-btn").addEventListener("click", () => {
      if (compareG && findPageObj(compareG + 1)) renderComparePage(compareG + 1);
    });
    const jumpIn = pane.querySelector("#synoptic-jump-input");
    jumpIn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        const val = Number(jumpIn.value);
        if (findPageObj(val)) renderComparePage(val);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        closeSynopticCompare();
      }
    });
    pane.querySelector("#synoptic-swap-btn").addEventListener("click", () => {
      const dest = compareG;
      if (!dest) return;
      closeSynopticCompare();
      if (typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(dest);
      }
    });
    pane.querySelector("#synoptic-thread-pair-btn").addEventListener("click", () => {
      addPairToCommonplaceThread();
    });
    pane.querySelector("#synoptic-close-btn").addEventListener("click", () => {
      closeSynopticCompare();
    });

    return pane;
  }

  function addPairToCommonplaceThread() {
    const anchorG = Number(window.Twelve && window.Twelve.activePeekPage);
    const pairG = Number(compareG);
    if (!anchorG || !pairG) return;

    const STORAGE_KEY = "twelve_commonplace_threads_v1";
    let threads = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) threads = parsed;
      }
    } catch (_) {}

    const defaultName = `Synoptic Pair #${anchorG} ↔ #${pairG}`;
    const chosenName = window.prompt(
      "Add both pages to Commonplace Thread (enter existing or new thread name):",
      threads.length ? threads[0].title || defaultName : defaultName
    );
    if (!chosenName || !chosenName.trim()) return;
    const cleanTitle = chosenName.trim();

    let target = threads.find((t) => String(t.title || "").toLowerCase() === cleanTitle.toLowerCase());
    if (!target) {
      target = {
        id: "thr_" + Date.now().toString(36),
        title: cleanTitle,
        createdAt: new Date().toISOString(),
        pages: []
      };
      threads.unshift(target);
    }
    if (!Array.isArray(target.pages)) target.pages = [];
    for (const g of [anchorG, pairG]) {
      if (!target.pages.map(Number).includes(g)) {
        target.pages.push(g);
      }
    }
    target.updatedAt = new Date().toISOString();

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
      window.dispatchEvent(new CustomEvent("twelve:threadschange", { detail: { threads } }));
    } catch (_) {}

    const btn = document.getElementById("synoptic-thread-pair-btn");
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = "✓ Paired in Thread";
      setTimeout(() => { btn.textContent = orig; }, 2200);
    }
  }

  function renderComparePage(gNum) {
    const p = findPageObj(gNum);
    if (!p) return;
    dockedScripture = null;
    compareG = Number(p.g);
    const swapBtn = document.getElementById("synoptic-swap-btn");
    const prevBtn = document.getElementById("synoptic-prev-btn");
    const nextBtn = document.getElementById("synoptic-next-btn");
    const jumpIn = document.getElementById("synoptic-jump-input");
    if (swapBtn) swapBtn.style.display = "";
    if (prevBtn) prevBtn.style.display = "";
    if (nextBtn) nextBtn.style.display = "";
    if (jumpIn) jumpIn.style.display = "";

    const pane = ensureComparePane();
    const metaEl = pane.querySelector("#synoptic-compare-meta");
    const motifsEl = pane.querySelector("#synoptic-compare-motifs");
    const preEl = pane.querySelector("#synoptic-compare-pre");
    const prevB = pane.querySelector("#synoptic-prev-btn");
    const nextB = pane.querySelector("#synoptic-next-btn");

    const dt = (window.PAGE_META && window.PAGE_META[String(p.g)] && window.PAGE_META[String(p.g)].dt) || p.d || "";
    if (metaEl) {
      metaEl.textContent = `Vol ${p.v}, p. ${p.l} (#${Number(p.g).toLocaleString()})${dt ? " · " + dt : ""}`;
    }
    if (jumpIn) jumpIn.value = String(p.g);
    if (prevB) prevB.disabled = !findPageObj(compareG - 1);
    if (nextB) nextB.disabled = !findPageObj(compareG + 1);

    const themes = (window.THEMES_DATA && window.THEMES_DATA.byPage && window.THEMES_DATA.byPage[String(p.g)]) || [];
    const figures = (window.FIGURES_DATA && window.FIGURES_DATA.byPage && window.FIGURES_DATA.byPage[String(p.g)]) || [];
    const pills = [
      ...themes.slice(0, 3).map((t) => String(t).replace(/\s*\([^)]*\)/g, "").trim()),
      ...figures.slice(0, 3).map((f) => String(f).trim())
    ].filter(Boolean);

    if (motifsEl) {
      if (pills.length) {
        motifsEl.style.display = "flex";
        motifsEl.innerHTML = pills
          .map((m) => `<span style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 7px;border-radius:999px;background:rgba(212,175,55,0.14);color:#f3d98b;border:1px solid rgba(212,175,55,0.28);">${escHtml(m)}</span>`)
          .join("");
      } else {
        motifsEl.style.display = "none";
        motifsEl.innerHTML = "";
      }
    }

    const displayTxt = window.formatOcrForDisplay ? window.formatOcrForDisplay(p.x) : (p.x || "");
    if (preEl) {
      preEl.textContent = `— Vol ${p.v} p. ${p.l} (Global #${Number(p.g).toLocaleString()}) —\n\n${displayTxt}`;
    }
    const scroller = pane.querySelector("#synoptic-compare-scroll");
    if (scroller) scroller.scrollTop = 0;
  }

  function openSynopticCompare(targetG) {
    const curG = Number(window.Twelve && window.Twelve.activePeekPage);
    let destG = Number(targetG);
    if (!Number.isFinite(destG) || destG < 1) {
      const neighbors = (window.TWELVE_RESONANCE && curG && window.TWELVE_RESONANCE[String(curG)]) || [];
      destG = neighbors.length ? Number(neighbors[0][0]) : (curG ? curG + 1 : 1);
    }
    if (!findPageObj(destG)) return;

    const pane = ensureComparePane();
    if (!synopticActive) {
      savedPdfDisplay = pdfPane.style.display || "";
      pdfPane.style.display = "none";
      pane.style.display = "flex";
      drawer.classList.add("is-synoptic-compare");
      synopticActive = true;
    }
    renderComparePage(destG);
  }

  function openSynopticScripture(payload) {
    if (!payload || (!payload.english && !payload.arabic)) return;
    const anchorG = Number(payload.sourceG) || Number(window.Twelve && window.Twelve.activePeekPage) || 1;
    if (!drawer.classList.contains("open")) {
      if (window.Twelve && typeof window.Twelve.openPeekByGlobal === "function") {
        window.Twelve.openPeekByGlobal(anchorG);
      } else if (typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(anchorG);
      }
    }

    const pane = ensureComparePane();
    if (!synopticActive) {
      savedPdfDisplay = pdfPane.style.display || "";
      pdfPane.style.display = "none";
      pane.style.display = "flex";
      drawer.classList.add("is-synoptic-compare");
      synopticActive = true;
    }

    dockedScripture = {
      reference: String(payload.reference || "Scripture Passage"),
      translation: String(payload.translation || ""),
      arabic: String(payload.arabic || ""),
      english: String(payload.english || ""),
      sourceG: anchorG
    };
    compareG = null;

    const metaEl = pane.querySelector("#synoptic-compare-meta");
    const motifsEl = pane.querySelector("#synoptic-compare-motifs");
    const scrollEl = pane.querySelector("#synoptic-compare-scroll");
    const swapBtn = pane.querySelector("#synoptic-swap-btn");
    const prevBtn = pane.querySelector("#synoptic-prev-btn");
    const nextBtn = pane.querySelector("#synoptic-next-btn");
    const jumpIn = pane.querySelector("#synoptic-jump-input");

    if (metaEl) {
      metaEl.textContent = `${dockedScripture.reference}${dockedScripture.translation ? " · " + dockedScripture.translation : ""}`;
    }
    if (swapBtn) swapBtn.style.display = "none";
    if (prevBtn) prevBtn.style.display = "none";
    if (nextBtn) nextBtn.style.display = "none";
    if (jumpIn) jumpIn.style.display = "none";

    if (motifsEl) {
      motifsEl.style.display = "flex";
      motifsEl.innerHTML = `<span style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 7px;border-radius:999px;background:rgba(212,175,55,0.16);color:#fde68a;border:1px solid rgba(212,175,55,0.34);">Docked Scripture · Scan p. #${anchorG}</span>`;
    }

    if (scrollEl) {
      const arBlock = dockedScripture.arabic
        ? `<div dir="rtl" lang="ar" style="font-size:1.18rem;line-height:1.95;color:#fde68a;margin-bottom:12px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(212,175,55,0.22);">${escHtml(dockedScripture.arabic)}</div>`
        : "";
      scrollEl.innerHTML = `
        <div style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid rgba(212,175,55,0.22);">
          <div style="font-size:1rem;font-weight:700;color:#f5d77f;">${escHtml(dockedScripture.reference)}</div>
          ${dockedScripture.translation ? `<div style="font-size:0.74rem;color:#a8a29e;margin-top:2px;">${escHtml(dockedScripture.translation)}</div>` : ""}
        </div>
        ${arBlock}
        <div style="white-space:pre-wrap;word-break:break-word;font-family:Georgia,'Times New Roman',serif;font-size:0.98rem;line-height:1.72;color:#eceef4;">${escHtml(dockedScripture.english)}</div>
      `;
      scrollEl.scrollTop = 0;
    }
  }

  function closeSynopticCompare() {
    const pane = document.getElementById("synoptic-compare-pane");
    if (pane) pane.style.display = "none";
    if (synopticActive) {
      pdfPane.style.display = savedPdfDisplay;
      drawer.classList.remove("is-synoptic-compare");
      synopticActive = false;
    }
    compareG = null;
    dockedScripture = null;
  }

  window.openSynopticCompare = openSynopticCompare;
  window.openSynopticScripture = openSynopticScripture;
  window.closeSynopticCompare = closeSynopticCompare;
  window.__twelveIsSynopticOpen = () => synopticActive;
  window.__twelveIsScriptureDocked = (ref) => {
    if (!synopticActive || !dockedScripture) return false;
    if (!ref) return true;
    const norm = (s) => String(s || "").trim().toLowerCase();
    return norm(dockedScripture.reference) === norm(ref);
  };

  // Mount "Synoptic Compare" button in Tools menu beside Resonance
  function ensureSynopticToolsButton() {
    if (document.getElementById("peek-synoptic-btn")) return;
    const resBtn = document.getElementById("peek-resonance-btn") || document.getElementById("peek-notes-toggle-btn");
    if (!resBtn || !resBtn.parentElement) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-synoptic-btn";
    btn.className = "btn-card-act";
    btn.style.cssText = "padding:4px 9px;font-size:0.74rem;color:#7ee2ce;border-color:rgba(126,226,206,0.38);";
    btn.textContent = "Synoptic ⇄";
    btn.title = "Compare current page side-by-side with a resonant echo";
    btn.addEventListener("click", () => {
      if (synopticActive) closeSynopticCompare();
      else openSynopticCompare();
    });
    resBtn.insertAdjacentElement("afterend", btn);
  }

  ensureSynopticToolsButton();

  const obs = new MutationObserver(() => {
    if (!drawer.classList.contains("open") && synopticActive) {
      closeSynopticCompare();
    }
  });
  obs.observe(drawer, { attributes: true, attributeFilter: ["class"] });

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !synopticActive) return;
    const resPanel = document.getElementById("resonance-panel");
    if (resPanel && resPanel.classList.contains("open")) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    closeSynopticCompare();
  }, true);
})();
