// Visual Page, Diagram & Cross-Reference Atlas (standalone IIFE module)
(function initTwelveDiagramAtlas() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;

  const PAGE_BY_G = (window.Twelve && window.Twelve.PAGE_BY_G) || new Map(PAGES.map(p => [Number(p.g), p]));
  const META_OBJ = (typeof window !== "undefined" && window.PAGE_META) ? window.PAGE_META : {};

  const CATEGORIES = [
    { id: "diagrams", label: "Sketches & Diagrams", desc: "Low prose density, directional arrows, or explicit figure/chart markers" },
    { id: "tables", label: "Tables & Taxonomies", desc: "Structured lists, numbered enumerations, and comparative columns" },
    { id: "equations", label: "Logic & Equations", desc: "Symbolic notation, syllogisms, ratios, and formal equivalences" },
    { id: "hubs", label: "Scripture & Synthesis Hubs", desc: "Multi-verse pages with dense cross-volume resonance links" },
  ];

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let cachedIndex = null;
  let activeCategory = "diagrams";
  let activeVol = "all";
  let filterText = "";

  function buildAtlasIndex() {
    if (cachedIndex) return cachedIndex;
    if (typeof PAGES === "undefined" || !Array.isArray(PAGES) || PAGES.length === 0) {
      return { diagrams: [], tables: [], equations: [], outlines: [] };
    }

    const buckets = {
      diagrams: [],
      tables: [],
      equations: [],
      hubs: [],
    };

    const explicitDiagramRe = /(?:\b(?:diagram|sketch|chart|quadrant|flow\s*chart|flowchart)\b|\bfig\.?\s*\d+|\bfigure\s*(?:\d+|[IVX]+|:|-))/i;
    const structuralWordRe = /\b(?:matrix|pyramid|axis|axes|triangle|circle|hierarchy|spectrum|continuum|cycle|tree|map)\b/i;
    const arrowSymRe = /(?:->|=>|<->|←|→|↔|↑|↓|⇒|⇔)/g;
    const eqSymRe = /(?:[=≠≈≡≤≥∴∵∀∃∈∉⊂⊃∧∨¬]|\b(?:iff|ergo|therefore|premise|conclusion)\b)/gi;
    const enumLineRe = /^(?:\s*(?:[0-9]{1,2}[.)]|[IVX]{1,4}[.)]|[-*•])\s+)/gm;

    for (const p of PAGES) {
      const g = Number(p.g);
      if (g <= 2) continue; // skip cover/title pages
      const v = String(p.v || "I");
      const txt = String(p.x || "").trim();
      const lines = txt ? txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
      const charLen = txt.length;
      const meta = META_OBJ[String(g)] || {};
      const dt = meta.dt || p.d || "";
      const scriptures = Array.isArray(meta.sc) ? meta.sc : [];
      const relCount = Array.isArray(p.rel) ? p.rel.length : 0;

      // 1. Sketches & Diagrams (ignore page continuation markers like -> cont. or → cont)
      const diagramScanTxt = txt.replace(/(?:<->|<--|-->|->|=>|<-|<=|←|→|↔|⇒|⇔|>|<)\s*cont(?:\.|inued)?(?=\s|$|[,;:)\]])/gi, " ");
      const arrows = (diagramScanTxt.match(arrowSymRe) || []).length;
      const shortSparse = charLen > 12 && charLen < 210 && lines.length <= 12;
      const hasDiagWord = explicitDiagramRe.test(diagramScanTxt) || (structuralWordRe.test(diagramScanTxt) && (arrows >= 1 || shortSparse));
      if (hasDiagWord || arrows >= 2 || (shortSparse && (arrows >= 1 || /[|/\\+\[\]]/.test(diagramScanTxt)))) {
        const score = (hasDiagWord ? 4 : 0) + arrows * 2 + (shortSparse ? 3 : 0);
        const badges = [];
        if (hasDiagWord) badges.push("Figure / Diagram Cue");
        if (arrows >= 1) badges.push(`${arrows} arrow${arrows > 1 ? "s" : ""}`);
        if (shortSparse) badges.push(`Sparse OCR (${charLen} chars)`);
        buckets.diagrams.push({
          g, v, l: p.l, dt, score, badges,
          preview: lines.slice(0, 4).join(" · ").slice(0, 180) || "(Visual / sparse OCR page)",
        });
      }

      // 2. Tables & Taxonomies
      const isScriptureHub = scriptures.length >= 2 || (scriptures.length >= 1 && relCount >= 4);
      const enumMatches = lines.filter(ln => {
        if (!/^(?:\s*(?:[0-9]{1,2}[.)]|[IVX]{1,4}[.)]|[-*•])\s+)/.test(ln)) return false;
        if (/^\s*[-—–]\s*(?:[1-3]\s+)?[A-Z][a-zA-Z. ]+\s+\d+:\d+/.test(ln)) return false;
        return true;
      }).length;
      const multiColLines = lines.filter(ln => /\s{4,}|\x09|\|/.test(ln)).length;
      if ((enumMatches >= 4 && !isScriptureHub) || multiColLines >= 3) {
        const score = enumMatches * 2 + multiColLines * 3;
        const badges = [];
        if (enumMatches >= 4) badges.push(`${enumMatches} itemized rows`);
        if (multiColLines >= 3) badges.push(`${multiColLines} aligned columns`);
        buckets.tables.push({
          g, v, l: p.l, dt, score, badges,
          preview: lines.slice(0, 4).join(" · ").slice(0, 180),
        });
      }

      // 3. Logic & Equations
      const eqMatches = (txt.match(eqSymRe) || []).length;
      if (eqMatches >= 2) {
        const score = eqMatches * 3;
        buckets.equations.push({
          g, v, l: p.l, dt, score,
          badges: [`${eqMatches} logical/math markers`],
          preview: lines.filter(ln => eqSymRe.test(ln)).slice(0, 3).join(" · ").slice(0, 180) || lines.slice(0, 3).join(" · ").slice(0, 180),
        });
      }

      // 4. Scripture & Synthesis Hubs
      if (scriptures.length >= 2 || (scriptures.length >= 1 && relCount >= 4)) {
        const score = scriptures.length * 4 + relCount;
        const badges = [];
        if (scriptures.length) badges.push(`${scriptures.length} scripture${scriptures.length > 1 ? "s" : ""}`);
        if (relCount) badges.push(`${relCount} cross-links`);
        buckets.hubs.push({
          g, v, l: p.l, dt, score, badges,
          scriptures: scriptures.slice(0, 4),
          preview: lines.slice(0, 3).join(" ").slice(0, 180),
        });
      }
    }

    for (const k of Object.keys(buckets)) {
      buckets[k].sort((a, b) => b.score - a.score || a.g - b.g);
    }

    cachedIndex = buckets;
    return cachedIndex;
  }

  function ensureAtlasModal() {
    let backdrop = document.getElementById("twelve-atlas-modal");
    if (backdrop) return backdrop;

    backdrop = document.createElement("div");
    backdrop.id = "twelve-atlas-modal";
    backdrop.style.cssText = [
      "position:fixed", "inset:0", "z-index:10065", "display:none",
      "background:rgba(10,10,12,0.84)", "backdrop-filter:blur(6px)",
      "align-items:center", "justify-content:center", "padding:14px"
    ].join(";");

    backdrop.innerHTML = `
      <div id="twelve-atlas-card" style="width:min(940px,96vw);height:min(88dvh,840px);max-height:88dvh;display:flex;flex-direction:column;background:#161514;border:1px solid rgba(212,175,55,0.34);border-radius:12px;box-shadow:0 24px 64px rgba(0,0,0,0.75);color:#f3efe6;overflow:hidden;">
        <div style="flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.02);flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:0.96rem;font-weight:600;color:#fde68a;">Visual Page, Diagram &amp; Structure Atlas</span>
            <span style="font-size:0.72rem;color:#a8a29e;">9,610-Page Structural Index</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:210px;max-width:400px;">
            <input id="atlas-filter-input" type="text" placeholder="Filter by keyword, scripture, or date..." style="flex:1;background:#0f0e0d;border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:6px 10px;font-size:16px;outline:none;" />
            <button type="button" id="atlas-close-btn" class="btn-card-act" style="padding:4px 10px;">Close</button>
          </div>
        </div>
        <div id="atlas-tabs-bar" style="flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:9px 16px;border-bottom:1px solid rgba(255,255,255,0.07);background:rgba(0,0,0,0.22);"></div>
        <div id="atlas-body" style="flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px 16px;display:flex;flex-direction:column;gap:10px;"></div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeBtn = document.getElementById("atlas-close-btn");
    const filterInput = document.getElementById("atlas-filter-input");
    const bodyScrollEl = document.getElementById("atlas-body");

    if (bodyScrollEl) {
      bodyScrollEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
      bodyScrollEl.addEventListener("touchmove", (e) => e.stopPropagation(), { passive: true });
    }
    backdrop.addEventListener("wheel", (e) => {
      e.stopPropagation();
      if (bodyScrollEl && !bodyScrollEl.contains(e.target)) {
        bodyScrollEl.scrollTop += e.deltaY;
      }
    }, { passive: true });

    closeBtn.addEventListener("click", () => {
      backdrop.style.display = "none";
    });
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.style.display = "none";
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdrop.style.display !== "none") {
        backdrop.style.display = "none";
      }
    });
    filterInput.addEventListener("input", () => {
      filterText = filterInput.value;
      renderAtlasBody();
    });

    return backdrop;
  }

  function openAtlasTargetPage(g, forceSplit) {
    const modal = document.getElementById("twelve-atlas-modal");
    if (modal) modal.style.display = "none";
    window.__twelveDrawerReturnTarget = {
      kind: "atlas",
      category: activeCategory,
      vol: activeVol,
      query: filterText,
    };
    const targetG = Number(g);
    if (targetG > 0) {
      if (typeof window.openCodexReader === "function") {
        window.openCodexReader(targetG, 0);
      } else if (typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(targetG);
      }
      if (typeof window.__twelveSetViewMode === "function") {
        window.__twelveSetViewMode(forceSplit ? "split" : "ocr");
        setTimeout(() => window.__twelveSetViewMode(forceSplit ? "split" : "ocr"), 60);
      }
    }
  }

  function renderAtlasBody() {
    const tabsBar = document.getElementById("atlas-tabs-bar");
    const bodyEl = document.getElementById("atlas-body");
    const filterInput = document.getElementById("atlas-filter-input");
    if (!tabsBar || !bodyEl) return;

    if (filterInput && filterInput.value !== filterText) {
      filterInput.value = filterText;
    }

    const idx = buildAtlasIndex();
    const catBtns = CATEGORIES.map(c => {
      const count = (idx[c.id] || []).length;
      const isAct = c.id === activeCategory;
      return `<button type="button" data-atlas-cat="${c.id}" class="btn-card-act ${isAct ? "is-starred" : ""}" style="padding:3px 9px;font-size:0.72rem;">${escHtml(c.label)} <span style="opacity:0.75;">(${count.toLocaleString()})</span></button>`;
    }).join("");

    const volBtns = ["all", "I", "II", "III"].map(v => {
      const isAct = activeVol === v;
      return `<button type="button" data-atlas-vol="${v}" class="btn-card-act ${isAct ? "is-starred" : ""}" style="padding:2px 7px;font-size:0.69rem;">${v === "all" ? "All Vols" : "Vol " + v}</button>`;
    }).join("");

    tabsBar.innerHTML = `
      <div style="display:flex;gap:5px;flex-wrap:wrap;">${catBtns}</div>
      <div style="display:flex;gap:4px;align-items:center;">${volBtns}</div>
    `;

    tabsBar.querySelectorAll("[data-atlas-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.atlasCat;
        renderAtlasBody();
      });
    });
    tabsBar.querySelectorAll("[data-atlas-vol]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeVol = btn.dataset.atlasVol;
        renderAtlasBody();
      });
    });

    const catMeta = CATEGORIES.find(c => c.id === activeCategory) || CATEGORIES[0];
    let items = idx[activeCategory] || [];
    if (activeVol !== "all") {
      items = items.filter(it => it.v === activeVol);
    }
    const q = String(filterText || "").trim().toLowerCase();
    if (q) {
      items = items.filter(it =>
        (it.preview && it.preview.toLowerCase().includes(q)) ||
        (it.dt && it.dt.toLowerCase().includes(q)) ||
        (Array.isArray(it.scriptures) && it.scriptures.some(s => s.toLowerCase().includes(q))) ||
        (`vol ${it.v} p.${it.l}`).toLowerCase().includes(q)
      );
    }

    const cardsHtml = items.slice(0, 45).map(it => {
      const badgeHtml = (it.badges || []).map(b =>
        `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.28);color:#fde68a;font-size:0.68rem;">${escHtml(b)}</span>`
      ).join(" ");

      const scHtml = (it.scriptures || []).map(s =>
        `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:rgba(138,180,248,0.12);border:1px solid rgba(138,180,248,0.28);color:#93c5fd;font-size:0.68rem;">${escHtml(s)}</span>`
      ).join(" ");

      return `
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:8px;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <strong style="font-size:0.82rem;color:#f3efe6;">Vol ${escHtml(it.v)} p. ${escHtml(it.l)}</strong>
              ${it.dt ? `<span style="font-size:0.71rem;color:#a8a29e;">&bull; ${escHtml(it.dt)}</span>` : ""}
              ${badgeHtml}
              ${scHtml}
            </div>
            <div style="font-size:0.78rem;color:#d6d3d1;line-height:1.45;">${escHtml(it.preview)}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
            <button type="button" data-atlas-split-g="${it.g}" class="btn-card-act is-starred" style="padding:3px 9px;font-size:0.71rem;" title="Open handwritten scan + OCR side-by-side">Split View &rarr;</button>
            <button type="button" data-atlas-open-g="${it.g}" class="btn-card-act" style="padding:3px 8px;font-size:0.71rem;">Open</button>
          </div>
        </div>
      `;
    }).join("");

    bodyEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.75rem;color:#a8a29e;">
        <span>${escHtml(catMeta.desc)}</span>
        <span style="color:#fde68a;">Showing ${Math.min(45, items.length)} of ${items.length.toLocaleString()} indexed pages</span>
      </div>
      ${cardsHtml || `<div style="padding:16px;text-align:center;color:#78716c;font-size:0.82rem;">No matching pages found in this view.</div>`}
    `;

    bodyEl.querySelectorAll("[data-atlas-split-g]").forEach(btn => {
      btn.addEventListener("click", () => openAtlasTargetPage(Number(btn.dataset.atlasSplitG), true));
    });
    bodyEl.querySelectorAll("[data-atlas-open-g]").forEach(btn => {
      btn.addEventListener("click", () => openAtlasTargetPage(Number(btn.dataset.atlasOpenG), false));
    });
  }

  window.__twelveGetAtlasBadgeForPage = function(g) {
    const targetG = Number(g);
    if (!targetG) return null;
    const idx = buildAtlasIndex();
    for (const c of CATEGORIES) {
      const hit = (idx[c.id] || []).find(item => item.g === targetG);
      if (hit) {
        return { category: c.id, label: c.label, snippet: hit.snippet || "" };
      }
    }
    return null;
  };

  let lastAtlasBadgeG = null;
  function syncPeekSubAtlasBadge() {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;
    const activeG = (window.Twelve && Number(window.Twelve.activePeekPage))
      || Number(new URLSearchParams(window.location.search).get("p") || 0);
    let badge = document.getElementById("peek-atlas-meta-badge");
    if (activeG === lastAtlasBadgeG && (!activeG || badge)) return;
    lastAtlasBadgeG = activeG;

    const hit = activeG ? window.__twelveGetAtlasBadgeForPage(activeG) : null;
    if (!hit) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("button");
      badge.id = "peek-atlas-meta-badge";
      badge.type = "button";
      badge.className = "btn-card-act";
      badge.style.cssText = "padding:1px 7px;font-size:0.68rem;margin-left:auto;flex-shrink:0;border-color:rgba(245,215,127,0.45);color:#fde68a;";
      const relRow = Array.from(subEl.children).find((el) => el.textContent && el.textContent.trim().startsWith("Related:"));
      const backRow = Array.from(subEl.children).find((el) => el.tagName !== "BUTTON" && el.textContent && el.textContent.includes("← Back to"));
      const targetRow = relRow || backRow;
      if (targetRow) {
        targetRow.style.display = "flex";
        targetRow.style.flexWrap = "wrap";
        targetRow.style.alignItems = "center";
        targetRow.style.gap = "5px";
        targetRow.style.width = "100%";
        const resInRow = targetRow.querySelector("[data-open-resonance-btn]");
        if (resInRow) {
          resInRow.style.marginLeft = "auto";
          badge.style.marginLeft = "0";
        }
        targetRow.appendChild(badge);
      } else {
        subEl.appendChild(badge);
      }
    }
    const nextLabel = "Atlas: " + hit.label;
    if (badge.textContent !== nextLabel) badge.textContent = nextLabel;
    badge.title = "Open in Visual Atlas (" + hit.label + ")";
    badge.onclick = function(e) {
      e.stopPropagation();
      if (typeof window.openDiagramAtlasModal === "function") {
        window.openDiagramAtlasModal({ category: hit.category, query: String(activeG) });
      }
    };
  }

  window.addEventListener("twelve:pagechange", () => syncPeekSubAtlasBadge());

  window.openDiagramAtlasModal = function(opts) {
    const modal = ensureAtlasModal();
    if (opts && typeof opts === "object") {
      if (opts.category) activeCategory = opts.category;
      if (opts.vol) activeVol = opts.vol;
      if (typeof opts.query === "string") filterText = opts.query;
    }
    modal.style.display = "flex";
    renderAtlasBody();
  };

  // Mount "Atlas (a)" button in main top search bar and Reader Tools menu
  function mountAtlasButtons() {
    const grp = document.getElementById("twelve-search-tools-group")
      || (document.getElementById("main-dict-btn") && document.getElementById("main-dict-btn").parentNode)
      || (document.getElementById("main-authors-btn") && document.getElementById("main-authors-btn").parentNode);
    if (grp && !document.getElementById("top-atlas-btn")) {
      const topBtn = document.createElement("button");
      topBtn.type = "button";
      topBtn.id = "top-atlas-btn";
      topBtn.className = "btn-card-act";
      topBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
      topBtn.textContent = "Atlas (x)";
      topBtn.title = "Open Visual Page, Diagram & Structure Atlas (x)";
      topBtn.addEventListener("click", (e) => {
        e.preventDefault();
        window.openDiagramAtlasModal();
      });
      const scBtn = document.getElementById("main-shortcuts-btn"); if (scBtn && scBtn.parentNode === grp) grp.insertBefore(topBtn, scBtn); else grp.appendChild(topBtn);
    }

    const lineageMenuBtn = document.getElementById("peek-lineage-btn") || document.getElementById("peek-dict-btn");
    if (lineageMenuBtn && lineageMenuBtn.parentNode && !document.getElementById("peek-atlas-btn")) {
      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.id = "peek-atlas-btn";
      menuBtn.className = "btn-card-act";
      menuBtn.textContent = "Atlas (x)";
      menuBtn.title = "Open Visual Page, Diagram & Structure Atlas (shortcut: x)";
      menuBtn.addEventListener("click", () => {
        const moreMenu = document.getElementById("peek-more-menu");
        if (moreMenu) moreMenu.classList.remove("open");
        window.openDiagramAtlasModal();
      });
      lineageMenuBtn.parentNode.insertBefore(menuBtn, lineageMenuBtn.nextSibling);
    }
  }
  setTimeout(mountAtlasButtons, 180);
  setTimeout(mountAtlasButtons, 750);

  // Press 'x' outside inputs to open Visual Atlas
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key && e.key.toLowerCase() === "x") {
      e.preventDefault();
      window.openDiagramAtlasModal();
    }
  });
})();
