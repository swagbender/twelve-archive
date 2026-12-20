(() => {
  if (window.__twelveCommandPaletteLoaded) return;
  window.__twelveCommandPaletteLoaded = true;

  const MODAL_ID = "twelve-cmd-palette";
  let selectedIdx = 0;
  let activeItems = [];
  let lastFocusedEl = null;

  function getPageMeta(g) {
    const num = Number(g);
    if (!Number.isFinite(num) || num < 1) return null;
    if (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G) {
      if (typeof PAGE_BY_G.get === "function") return PAGE_BY_G.get(num) || null;
      if (PAGE_BY_G[num]) return PAGE_BY_G[num];
    }
    if (typeof PAGES !== "undefined" && Array.isArray(PAGES)) {
      return PAGES.find((p) => Number(p.g) === num) || null;
    }
    return null;
  }

  function resolveGlobalPage(num) {
    const g = parseInt(num, 10);
    if (!Number.isFinite(g) || g < 1) return null;
    if (getPageMeta(g)) return g;
    return g <= 9610 ? g : null;
  }

  const VOL_ROMAN = { 1: "I", 2: "II", 3: "III" };

  function matchesVol(rawV, volNum) {
    const s = String(rawV || "").trim().toUpperCase();
    return s === String(volNum) || s === VOL_ROMAN[volNum];
  }

  function getReaderVolEntry(v) {
    try {
      const st = (window.Twelve && typeof window.Twelve.loadReaderState === "function")
        ? window.Twelve.loadReaderState()
        : JSON.parse(localStorage.getItem("twelve_reader_progress_v1") || "{}");
      const vols = (st && st.vols) || {};
      const rom = VOL_ROMAN[v];
      const entry = (rom && vols[rom]) || vols[v] || vols[String(v)];
      return (entry && Number(entry.g) >= 1) ? entry : null;
    } catch (_e) {
      return null;
    }
  }

  function resolveVolumePage(volNum, volPage) {
    const v = parseInt(volNum, 10);
    const vp = parseInt(volPage, 10);
    if (![1, 2, 3].includes(v) || !Number.isFinite(vp) || vp < 1) return null;
    if (typeof PAGES !== "undefined" && Array.isArray(PAGES) && PAGES.length) {
      const hit = PAGES.find((p) => matchesVol(p.v, v) && Number(p.p || p.l || p.vp) === vp);
      if (hit) return Number(hit.g);
      const volPages = PAGES.filter((p) => matchesVol(p.v, v));
      if (volPages[vp - 1]) return Number(volPages[vp - 1].g);
    }
    if (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G && typeof PAGE_BY_G.values === "function") {
      const volPages = [];
      for (const p of PAGE_BY_G.values()) {
        if (matchesVol(p.v, v)) {
          if (Number(p.p || p.l || p.vp) === vp) return Number(p.g);
          volPages.push(p);
        }
      }
      volPages.sort((a, b) => Number(a.g) - Number(b.g));
      if (volPages[vp - 1]) return Number(volPages[vp - 1].g);
    }
    return null;
  }

  window.__twelveJumpToPage = jumpToGlobalPage;
  function jumpToGlobalPage(g, scrollTop = 0) {
    const targetG = resolveGlobalPage(g);
    if (!targetG) return;
    if (typeof window.openCodexReader === "function") {
      window.openCodexReader(targetG, Number(scrollTop) || 0);
    } else if (typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(targetG);
    }
  }

  function clickIfPresent(id) {
    const el = document.getElementById(id);
    if (el && typeof el.click === "function") {
      el.click();
      return true;
    }
    return false;
  }

  function getStaticCommands() {
    return [
      {
        id: "home",
        group: "Navigation",
        label: "Go to Home & Search",
        hint: "Home",
        keywords: "home search start index",
        run: () => { if (typeof window.goToHomeSearchPage === "function") window.goToHomeSearchPage(); }
      },
      {
        id: "resume",
        group: "Navigation",
        label: "Resume Last Reading Session",
        hint: "Reader",
        keywords: "continue resume reading codex",
        run: () => { if (typeof window.openOrResumeReader === "function") window.openOrResumeReader(); }
      },
      {
        id: "goto",
        group: "Navigation",
        label: "Go to Page Number…",
        hint: "g",
        keywords: "jump page number volume",
        run: () => { if (typeof window.openGotoModal === "function") window.openGotoModal(); }
      },
      {
        id: "set-reading-place",
        group: "Reading Places",
        label: "Set Current Page as Volume Reading Place",
        hint: ".",
        keywords: "bookmark place mark save position volume dot",
        run: () => {
          const curG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
          if (curG && typeof window.__twelveSaveReaderPage === "function") {
            const pb = document.querySelector("#peek-drawer .peek-body") || document.getElementById("peek-text");
            window.__twelveSaveReaderPage(curG, pb ? (pb.scrollTop || 0) : 0, true);
          } else {
            clickIfPresent("peek-set-place-btn");
          }
        }
      },
      ...[1, 2, 3].map((v) => {
        const saved = getReaderVolEntry(v);
        const targetG = saved ? Number(saved.g) : resolveVolumePage(v, 1);
        const meta = targetG ? getPageMeta(targetG) : null;
        const posText = saved
          ? `${saved.l ? "p. " + saved.l + " · " : ""}Global p. ${saved.g}`
          : (targetG ? `Start · Global p. ${targetG}` : "Start");
        return {
          id: `vol-jump-${v}`,
          group: "Volumes",
          label: `Jump to Volume ${v}${saved ? " (Last Place)" : " (Start)"}`,
          hint: `${posText}${meta && meta.d ? " · " + meta.d : ""}`,
          keywords: `volume ${v} vol ${v} resume last place start jump`,
          run: () => {
            const latestSaved = getReaderVolEntry(v);
            const g = latestSaved ? Number(latestSaved.g) : resolveVolumePage(v, 1);
            const sc = latestSaved ? (Number(latestSaved.scroll) || 0) : 0;
            if (g) jumpToGlobalPage(g, sc);
          }
        };
      }),
      {
        id: "scroll-mode",
        group: "Reader View",
        label: "Toggle Continuous Scroll / Flip Mode",
        hint: "c",
        keywords: "scroll flip continuous mode reader",
        run: () => { if (typeof window.toggleTwelveScrollMode === "function") window.toggleTwelveScrollMode(); }
      },
      {
        id: "zen-mode",
        group: "Reader View",
        label: "Toggle Zen Mode",
        hint: "z",
        keywords: "zen fullscreen focus distraction free",
        run: () => { if (typeof window.toggleZenMode === "function") window.toggleZenMode(); }
      },
      {
        id: "meta-bar",
        group: "Reader View",
        label: "Toggle Page Metadata & Resonance Bar",
        hint: ".",
        keywords: "metadata bar details info date resonance",
        run: () => { if (typeof window.togglePeekMeta === "function") window.togglePeekMeta(); }
      },
      {
        id: "authors",
        group: "Indexes & Atlases",
        label: "Open Authors Index",
        hint: "Authors",
        keywords: "authors philosophers thinkers writers",
        run: () => { clickIfPresent("peek-authors-btn") || clickIfPresent("main-authors-btn"); }
      },
      {
        id: "themes",
        group: "Indexes & Atlases",
        label: "Open Themes Index",
        hint: "Themes",
        keywords: "themes topics concepts subjects",
        run: () => { clickIfPresent("peek-themes-btn") || clickIfPresent("main-themes-btn"); }
      },
      {
        id: "figures",
        group: "Indexes & Atlases",
        label: "Open Figures Index",
        hint: "Figures",
        keywords: "figures people historical characters",
        run: () => { clickIfPresent("peek-figures-btn") || clickIfPresent("main-figures-btn"); }
      },
      {
        id: "concordance",
        group: "Indexes & Atlases",
        label: "Open Concordance",
        hint: "Concordance",
        keywords: "concordance word frequency index",
        run: () => { if (typeof window.openTwelveConcordance === "function") window.openTwelveConcordance(); }
      },
      {
        id: "diagram-atlas",
        group: "Indexes & Atlases",
        label: "Open Diagram Atlas",
        hint: "Atlas",
        keywords: "diagrams drawings sketches figures atlas",
        run: () => { if (typeof window.openDiagramAtlasModal === "function") window.openDiagramAtlasModal(); }
      },
      {
        id: "etymology",
        group: "Indexes & Atlases",
        label: "Open Concept Lineage & Etymology Tree",
        hint: "Lineage",
        keywords: "etymology tree lineage roots concepts",
        run: () => { if (typeof window.openConceptLineageModal === "function") window.openConceptLineageModal(); }
      },
      {
        id: "dictionary",
        group: "Reference",
        label: "Open Dictionary Lookup",
        hint: "Dict",
        keywords: "dictionary definition word lookup",
        run: () => { if (typeof window.openDictionaryModal === "function") window.openDictionaryModal(""); }
      },
      {
        id: "scripture",
        group: "Reference",
        label: "Open Scripture Lookup (Bible & Quran)",
        hint: "b",
        keywords: "scripture bible quran verse citation",
        run: () => { if (typeof window.openScriptureReader === "function") window.openScriptureReader(); }
      },
      {
        id: "notes",
        group: "Personal",
        label: "Open Margin Notes Index",
        hint: "Notes",
        keywords: "notes annotations marginalia",
        run: () => { if (typeof window.openNotesIndexModal === "function") window.openNotesIndexModal(""); }
      },
      {
        id: "saved",
        group: "Personal",
        label: "Open Saved & Starred Pages",
        hint: "Saved",
        keywords: "saved starred bookmarks favorites",
        run: () => { clickIfPresent("peek-saved-menu-btn"); }
      },
      {
        id: "cloud-sync",
        group: "Personal",
        label: "Open Cloud Sync (Cloudflare)",
        hint: "Sync",
        keywords: "sync gist backup cloud restore",
        run: () => { clickIfPresent("peek-cloud-sync-btn"); }
      },
      {
        label: `About & Version (${(document.getElementById("site-version-pill")?.textContent || "view").trim()})`,
        badge: "Info",
        run: () => {
          const aboutBtn = document.querySelector('#about-btn, [data-modal="about"], a[href="#about"]');
          if (aboutBtn) {
            aboutBtn.click();
          } else {
            const pill = document.getElementById("site-version-pill");
            alert(pill ? pill.textContent.trim() : "Version info not found");
          }
        },
      },
      {
        id: "changelog",
        group: "Help",
        label: "Open Changelog / What's New",
        hint: "u",
        keywords: "changelog updates ocr fixes history recent changes",
        run: () => { if (typeof window.openChangelogModal === "function") window.openChangelogModal(); }
      },
      {
        id: "shortcuts",
        group: "Help",
        label: "Show Keyboard Shortcuts",
        hint: "?",
        keywords: "keyboard shortcuts hotkeys help",
        run: () => { if (typeof window.toggleShortcutModal === "function") window.toggleShortcutModal(true); }
      }
    ];
  }

  function buildFilteredItems(rawQuery) {
    const q = (rawQuery || "").trim();
    const dynamicItems = [];

    // Direct global page match: "394" or "p 394" or "page 394"
    const globalMatch = q.match(/^(?:p(?:age)?\s*)?(\d{1,4})$/i);
    if (globalMatch) {
      const g = resolveGlobalPage(globalMatch[1]);
      if (g) {
        const meta = getPageMeta(g);
        const sub = meta ? `Vol ${meta.v || "?"}${meta.d ? " · " + meta.d : ""}` : "Global page jump";
        dynamicItems.push({
          id: `jump-g-${g}`,
          group: "Direct Jump",
          label: `Jump to Global Page ${g}`,
          hint: sub,
          run: () => jumpToGlobalPage(g)
        });
      }
    }

    // Volume-specific page match: "v2 140" or "vol 2 p 140"
    const volMatch = q.match(/^v(?:ol(?:ume)?)?\s*([123])(?:\s*[:p.\s]\s*(\d{1,4}))?$/i);
    if (volMatch) {
      const v = parseInt(volMatch[1], 10);
      const vp = volMatch[2] ? parseInt(volMatch[2], 10) : 1;
      const g = resolveVolumePage(v, vp);
      if (g) {
        dynamicItems.push({
          id: `jump-v${v}-${vp}`,
          group: "Direct Jump",
          label: `Jump to Volume ${v}, Page ${vp}`,
          hint: `Global p. ${g}`,
          run: () => jumpToGlobalPage(g)
        });
      }
    }

    // Date jump match: "2024-03-15", "Sep 12, 2021", "3/15/2024", "May 2024"
    let dateJumpHit = null;
    if (q.length >= 3 && !globalMatch && !volMatch && window.Twelve && typeof window.Twelve.resolveDateToPage === "function") {
      dateJumpHit = window.Twelve.resolveDateToPage(q);
      if (dateJumpHit && dateJumpHit.firstG) {
        const meta = getPageMeta(dateJumpHit.firstG);
        const prefix = dateJumpHit.exactDateMatch ? "Jump to Date:" : "Jump to Nearest Date:";
        dynamicItems.push({
          id: `jump-date-first-${dateJumpHit.firstG}`,
          group: "Direct Jump",
          label: `${prefix} ${dateJumpHit.display} (${dateJumpHit.matchedIso})`,
          hint: `Vol ${meta ? meta.v : "?"} · Global p. ${dateJumpHit.firstG} (${dateJumpHit.count}p)`,
          run: () => jumpToGlobalPage(dateJumpHit.firstG)
        });
        if (dateJumpHit.lastG && dateJumpHit.lastG !== dateJumpHit.firstG) {
          dynamicItems.push({
            id: `jump-date-last-${dateJumpHit.lastG}`,
            group: "Direct Jump",
            label: `Jump to End of ${dateJumpHit.display}`,
            hint: `Global p. ${dateJumpHit.lastG}`,
            run: () => jumpToGlobalPage(dateJumpHit.lastG)
          });
        }
      }
    }

    // Authors, Figures & Themes index matches (2+ chars, non-page/date)
    if (q.length >= 2 && !globalMatch && !volMatch && !dateJumpHit) {
      const ql = q.toLowerCase();
      const specs = [
        {
          list: (window.AUTHORS_DATA && Array.isArray(window.AUTHORS_DATA.authors)) ? window.AUTHORS_DATA.authors : [],
          group: "Authors",
          prefix: "Author",
          subFn: (x) => `${x.count || 0}p${x.domain ? " · " + x.domain : ""}`,
          openFn: (name) => {
            if (typeof window.Twelve.openAuthorsModal === "function") {
              window.Twelve.openAuthorsModal(name);
            } else if (clickIfPresent("peek-authors-btn") || clickIfPresent("main-authors-btn")) {
              setTimeout(() => {
                const inp = document.getElementById("twelve-authors-filter");
                if (inp) { inp.value = name; inp.dispatchEvent(new Event("input", { bubbles: true })); }
              }, 30);
            }
          }
        },
        {
          list: (window.FIGURES_DATA && Array.isArray(window.FIGURES_DATA.figures)) ? window.FIGURES_DATA.figures : [],
          group: "Figures",
          prefix: "Figure",
          subFn: (x) => `${x.count || 0}p${x.tradition ? " · " + x.tradition : ""}`,
          openFn: (name) => {
            if (typeof window.Twelve.openFiguresModal === "function") {
              window.Twelve.openFiguresModal(name);
            } else if (clickIfPresent("peek-figures-btn") || clickIfPresent("main-figures-btn")) {
              setTimeout(() => {
                const inp = document.getElementById("twelve-figures-filter");
                if (inp) { inp.value = name; inp.dispatchEvent(new Event("input", { bubbles: true })); }
              }, 30);
            }
          }
        },
        {
          list: (window.THEMES_DATA && Array.isArray(window.THEMES_DATA.themes)) ? window.THEMES_DATA.themes : [],
          group: "Themes",
          prefix: "Theme",
          subFn: (x) => `${x.count || 0}p${x.category ? " · " + x.category : ""}`,
          openFn: (name) => {
            if (typeof window.Twelve.openThemesModal === "function") {
              window.Twelve.openThemesModal(name);
            } else if (clickIfPresent("peek-themes-btn") || clickIfPresent("main-themes-btn")) {
              setTimeout(() => {
                const inp = document.getElementById("twelve-themes-filter");
                if (inp) { inp.value = name; inp.dispatchEvent(new Event("input", { bubbles: true })); }
              }, 30);
            }
          }
        }
      ];

      for (const spec of specs) {
        let countForGroup = 0;
        for (const item of spec.list) {
          if (!item || !item.name) continue;
          const hay = [
            item.name,
            ...(Array.isArray(item.aliases) ? item.aliases : []),
            ...(Array.isArray(item.terms) ? item.terms : [])
          ].map(v => String(v).toLowerCase());
          if (!hay.some(h => h.includes(ql))) continue;

          dynamicItems.push({
            id: `ent-${spec.group.toLowerCase()}-${item.name}`,
            group: spec.group,
            label: `${spec.prefix}: ${item.name}`,
            hint: spec.subFn(item),
            run: () => spec.openFn(item.name)
          });

          const firstPg = Array.isArray(item.pages) && item.pages.length ? item.pages[0] : null;
          if (firstPg && firstPg.g) {
            dynamicItems.push({
              id: `ent-jump-${spec.group.toLowerCase()}-${item.name}-${firstPg.g}`,
              group: spec.group,
              label: `Jump to ${item.name} (First Mention)`,
              hint: `Vol ${firstPg.v || "?"} p. ${firstPg.l || firstPg.g} · #${firstPg.g}`,
              run: () => jumpToGlobalPage(firstPg.g)
            });
          }

          countForGroup += 1;
          if (countForGroup >= 4) break;
        }
      }
    }

    // Live full-text search trigger when query has 2+ chars
    if (q.length >= 2 && !globalMatch && !volMatch && !dateJumpHit) {
      const cleanSearch = q.startsWith("?") ? q.slice(1).trim() : q;
      if (cleanSearch) {
        dynamicItems.push({
          id: "run-search",
          group: "Archive Search",
          label: `Search Archive for "${cleanSearch}"`,
          hint: "FTS5",
          run: () => {
            const pd = document.getElementById("peek-drawer");
            if (pd && pd.classList.contains("open") && typeof window.openInReaderSearch === "function") {
              window.openInReaderSearch(cleanSearch);
              return;
            }
            const qInput = document.getElementById("q");
            if (qInput) {
              qInput.value = cleanSearch;
              qInput.dispatchEvent(new Event("input", { bubbles: true }));
              qInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            }
          }
        });
      }
    }

    const allCommands = getStaticCommands();
    if (!q) return [...dynamicItems, ...allCommands];

    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = allCommands.filter((item) => {
      const hay = `${item.label} ${item.group} ${item.keywords || ""}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

    return [...dynamicItems, ...matched];
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal && modal.querySelector("#tcp-input")) return modal;

    const style = document.createElement("style");
    style.textContent = `
      #${MODAL_ID} {
        position: fixed;
        inset: 0;
        z-index: 10050;
        display: none;
        align-items: flex-start;
        justify-content: center;
        padding-top: min(14vh, 110px);
        background: rgba(15, 23, 42, 0.55);
        backdrop-filter: blur(4px);
      }
      #${MODAL_ID}.open { display: flex; }
      #${MODAL_ID} .tcp-card {
        width: min(620px, calc(100vw - 24px));
        background: var(--bg-card, #18181b);
        color: var(--text-main, #f4f4f5);
        border: 1px solid rgba(148, 163, 184, 0.25);
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
        overflow: hidden;
        font-family: inherit;
      }
      #${MODAL_ID} .tcp-input-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 16px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
      }
      #${MODAL_ID} input {
        flex: 1;
        background: transparent;
        border: none;
        outline: none;
        color: inherit;
        font-size: 15px;
      }
      #${MODAL_ID} .tcp-kbd {
        font-size: 11px;
        padding: 2px 6px;
        border-radius: 5px;
        border: 1px solid rgba(148, 163, 184, 0.3);
        opacity: 0.75;
      }
      #${MODAL_ID} .tcp-list {
        max-height: min(56vh, 420px);
        overflow-y: auto;
        padding: 6px;
      }
      #${MODAL_ID} .tcp-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 12px;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
      }
      #${MODAL_ID} .tcp-item.active,
      #${MODAL_ID} .tcp-item:hover {
        background: rgba(99, 102, 241, 0.22);
      }
      #${MODAL_ID} .tcp-group {
        font-size: 11px;
        opacity: 0.6;
        margin-right: 8px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      #${MODAL_ID} .tcp-hint {
        font-size: 12px;
        opacity: 0.7;
        white-space: nowrap;
      }
    `;
    document.head.appendChild(style);

    if (!modal) {
      modal = document.createElement("div");
      modal.id = MODAL_ID;
      document.body.appendChild(modal);
    }
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Command Palette");
    modal.innerHTML = `
      <div class="tcp-card">
        <div class="tcp-input-row">
          <input id="tcp-input" type="text" placeholder="Type a command, page number (e.g. 394 or v2 140), or search…" autocomplete="off" spellcheck="false" />
          <span class="tcp-kbd">ESC</span>
        </div>
        <div id="tcp-list" class="tcp-list" role="listbox"></div>
      </div>
    `;

    modal.addEventListener("mousedown", (e) => {
      if (e.target === modal) closePalette();
    });

    const input = modal.querySelector("#tcp-input");
    input.addEventListener("input", () => {
      selectedIdx = 0;
      renderList(input.value);
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closePalette();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (activeItems.length > 0) {
          selectedIdx = (selectedIdx + 1) % activeItems.length;
          renderList(input.value);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (activeItems.length > 0) {
          selectedIdx = (selectedIdx - 1 + activeItems.length) % activeItems.length;
          renderList(input.value);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        executeSelected();
      }
    });

    return modal;
  }

  function renderList(queryVal) {
    const modal = ensureModal();
    const listEl = modal.querySelector("#tcp-list");
    activeItems = buildFilteredItems(queryVal);
    if (selectedIdx >= activeItems.length) selectedIdx = 0;

    if (activeItems.length === 0) {
      listEl.innerHTML = `<div class="tcp-item" style="opacity:0.65;cursor:default;">No matching commands or pages</div>`;
      return;
    }

    listEl.innerHTML = activeItems
      .map(
        (item, idx) => `
        <div class="tcp-item ${idx === selectedIdx ? "active" : ""}" data-idx="${idx}" role="option" aria-selected="${idx === selectedIdx}">
          <div><span class="tcp-group">${escapeHtml(item.group)}</span><span>${escapeHtml(item.label)}</span></div>
          <span class="tcp-hint">${escapeHtml(item.hint || "")}</span>
        </div>`
      )
      .join("");

    listEl.querySelectorAll(".tcp-item[data-idx]").forEach((row) => {
      row.addEventListener("click", () => {
        selectedIdx = parseInt(row.getAttribute("data-idx"), 10) || 0;
        executeSelected();
      });
    });

    const activeRow = listEl.querySelector(".tcp-item.active");
    if (activeRow && typeof activeRow.scrollIntoView === "function") {
      activeRow.scrollIntoView({ block: "nearest" });
    }
  }

  function executeSelected() {
    const chosen = activeItems[selectedIdx];
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.remove("open");
    if (chosen && typeof chosen.run === "function") {
      chosen.run();
    }
  }

  function openPalette(initialQuery = "") {
    const modal = ensureModal();
    if (!modal.classList.contains("open")) {
      lastFocusedEl = document.activeElement;
    }
    modal.classList.add("open");
    const input = modal.querySelector("#tcp-input");
    input.value = initialQuery;
    selectedIdx = 0;
    renderList(initialQuery);
    requestAnimationFrame(() => input.focus());
  }

  function closePalette() {
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    modal.classList.remove("open");
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
    }
  }

  function togglePalette() {
    const modal = document.getElementById(MODAL_ID);
    if (modal && modal.classList.contains("open")) {
      closePalette();
    } else {
      openPalette("");
    }
  }

  window.addEventListener(
    "keydown",
    (e) => {
      const isCmdK = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && ((e.key && e.key.toLowerCase() === "k") || e.code === "KeyK");
      const isCmdShiftP = (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && ((e.key && e.key.toLowerCase() === "p") || e.code === "KeyP");
      if (isCmdK || isCmdShiftP) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const sc = document.getElementById("twelve-shortcut-modal");
        if (sc) sc.classList.remove("open");
        togglePalette();
      }
    },
    true
  );

  window.openCommandPalette = openPalette;
  window.closeCommandPalette = closePalette;
  window.toggleCommandPalette = togglePalette;
})();
