(function initReaderSavedMenu() {
  const STORAGE_KEY = "twelve_codex_bookmarks_v1";
  const RANGES_KEY = "twelve_codex_bookmark_ranges_v1";
  const RECENT_KEY = "twelve_recent_pages_v1";
  const PLACES_KEY = "twelve_places_history_v1";

  function getPlaceHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(PLACES_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .map((it) => ({ g: Number(it && it.g), ts: Number(it && it.ts) || Date.now() }))
        .filter((it) => Number.isFinite(it.g) && it.g > 0)
        .slice(0, 5);
    } catch (_) {
      return [];
    }
  }
  const MAX_RECENT = 15;
  const btn = document.getElementById("peek-saved-menu-btn");
  const menu = document.getElementById("peek-saved-menu");
  if (!btn || !menu) return;

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getSavedPages() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return Array.from(new Set(raw.map(Number).filter((n) => n > 0))).sort((a, b) => a - b);
    } catch (_e) {
      return [];
    }
  }

  function getBookmarkRanges() {
    try {
      const raw = JSON.parse(localStorage.getItem(RANGES_KEY) || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch (_e) {
      return {};
    }
  }

  function saveBookmarkRanges(map) {
    try {
      localStorage.setItem(RANGES_KEY, JSON.stringify(map || {}));
      if (typeof window.twelveScheduleSyncPush === "function") window.twelveScheduleSyncPush(2500);
    } catch (_e) {}
  }

  function setBookmarkRange(startG, endG, label) {
    const k = String(Number(startG));
    const end = Number(endG);
    const map = getBookmarkRanges();
    if (!Number.isFinite(end) || end <= Number(startG)) {
      delete map[k];
    } else {
      map[k] = {
        endG: Math.floor(end),
        label: String(label || "").trim().slice(0, 80),
        ts: Date.now(),
      };
    }
    saveBookmarkRanges(map);
  }

  function getRecentPages() {
    try {
      const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      const seen = new Set();
      const out = [];
      for (const item of raw) {
        const g = Number(typeof item === "object" && item !== null ? item.g : item);
        const ts = typeof item === "object" && item !== null ? Number(item.ts || 0) : 0;
        if (g > 0 && !seen.has(g)) {
          seen.add(g);
          out.push({ g, ts });
        }
      }
      return out.slice(0, MAX_RECENT);
    } catch (_e) {
      return [];
    }
  }

  function recordRecentPage(g) {
    const pageNum = Number(g);
    if (!pageNum || pageNum <= 0) return;
    try {
      const existing = getRecentPages().filter((item) => item.g !== pageNum);
      existing.unshift({ g: pageNum, ts: Date.now() });
      localStorage.setItem(RECENT_KEY, JSON.stringify(existing.slice(0, MAX_RECENT)));
    } catch (_e) {}
  }

  function formatAgo(ts) {
    if (!ts) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return "just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return `${Math.floor(diffHr / 24)}d ago`;
  }

  function renderPageRow(g, opts = {}) {
    const activeG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    const p = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(g) : null;
    const rng = opts.removable ? getBookmarkRanges()[String(g)] : null;
    const endG = rng && Number(rng.endG) > g ? Number(rng.endG) : 0;
    const pEnd = endG && typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(endG) : null;
    const meta = p
      ? (endG && pEnd
          ? (p.v === pEnd.v
              ? `Vol ${escHtml(p.v)} (pp. ${escHtml(p.l)}–${escHtml(pEnd.l)}) &bull; ${escHtml(p.d || "")}`
              : `Vol ${escHtml(p.v)} p. ${escHtml(p.l)}–Vol ${escHtml(pEnd.v)} p. ${escHtml(pEnd.l)}`)
          : `Vol ${escHtml(p.v)} (p. ${escHtml(p.l)}) &bull; ${escHtml(p.d || "")}`)
      : "";
    const titleText = endG ? `Pages ${g.toLocaleString()}–${endG.toLocaleString()}` : `Page ${g.toLocaleString()}`;
    const labelText = rng && rng.label ? String(rng.label).trim() : "";
    const snip = labelText || (p ? (p.x || "").replace(/\s+/g, " ").trim().slice(0, 64) : "");
    const inRange = endG ? (activeG >= g && activeG <= endG) : (g === activeG);
    const isCur = inRange ? " is-current" : "";
    const rightSide = opts.removable
      ? `<div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
          <button type="button" class="btn-card-act" data-range-g="${g}" title="${endG ? "Edit or clear page range" : "Extend bookmark into a page range"}" style="padding:2px 6px;font-size:0.68rem;">${endG ? "&#8596; Edit" : "&#8596;"}</button>
          <button type="button" class="btn-card-act" data-unsave-g="${g}" title="Remove bookmark" style="padding:2px 7px;font-size:0.7rem;">&times;</button>
        </div>`
      : opts.ago
        ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.65rem;color:var(--muted);flex-shrink:0;">${escHtml(opts.ago)}</span>`
        : "";
    return `<div class="peek-saved-item${isCur}" data-jump-g="${g}" role="menuitem" tabindex="0">
      <div style="min-width:0;flex:1;">
        <div style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#f3d98b;">${titleText}${meta ? ` <span style="color:var(--muted);">&bull; ${meta}</span>` : ""}</div>
        ${snip ? `<div style="font-size:0.74rem;color:var(--ink);opacity:0.86;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escHtml(snip)}</div>` : ""}
      </div>
      ${rightSide}
    </div>`;
  }

  function renderSavedMenu() {
    const saved = getSavedPages();
    const recent = getRecentPages();
    btn.innerHTML = `Saved (${saved.length}) &#9662;`;
    btn.title = "Saved bookmarks & recent pages (shortcut: y)";
    btn.classList.toggle("is-starred", saved.length > 0);
    if (!menu.classList.contains("open")) return;

    let html = "";

    // Section 1: Recent Pages (jump trail)
    const recentHeader = `<div style="display:flex;justify-content:space-between;align-items:center;padding:2px 4px 4px;border-bottom:1px solid rgba(255,255,255,0.08);font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
      <span id="tsm-sec-recent">RECENT PAGES (${recent.length})</span>
      ${recent.length ? '<button type="button" id="peek-clear-recent-btn" class="btn-card-act" style="padding:1px 6px;font-size:0.64rem;">Clear</button>' : "<span>Trail</span>"}
    </div>`;
    if (recent.length) {
      html += recentHeader + recent.map((item) => renderPageRow(item.g, { ago: formatAgo(item.ts) })).join("");
    } else {
      html += recentHeader + '<div style="padding:6px 8px;font-size:0.74rem;color:var(--muted);">No recent page history yet.</div>';
    }

    // Section 1.5: Set Places (last 5 Set Place pins)
    const places = getPlaceHistory();
    const placesHeader = `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px 4px;margin-top:4px;border-top:1px solid rgba(255,255,255,0.12);border-bottom:1px solid rgba(255,255,255,0.08);font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
      <span id="tsm-sec-places">SET PLACES (${places.length})</span>
      ${places.length ? '<button type="button" id="peek-clear-places-btn" class="btn-card-act" style="padding:1px 6px;font-size:0.64rem;">Clear</button>' : "<span>Last 5</span>"}
    </div>`;
    if (places.length) {
      html += placesHeader + places.map((item) => renderPageRow(item.g, { ago: formatAgo(item.ts) })).join("");
    } else {
      html += placesHeader + '<div style="padding:6px 8px;font-size:0.74rem;color:var(--muted);">Click <strong>Set Place</strong> to pin up to 5 spots here.</div>';
    }

    // Section 2: Saved Bookmarks
    const savedHeader = `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px 4px;margin-top:4px;border-top:1px solid rgba(255,255,255,0.12);border-bottom:1px solid rgba(255,255,255,0.08);font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
      <span id="tsm-sec-saved">SAVED PAGES (${saved.length})</span><button type="button" id="tsm-open-btn" style="background:none;border:none;color:#f5d77f;font-size:0.7rem;cursor:pointer;text-decoration:underline;margin-left:auto;">View Full</button>
      <span>Click to jump</span>
    </div>`;
    if (saved.length) {
      html += savedHeader + saved.map((g) => renderPageRow(g, { removable: true })).join("");
    } else {
      html += savedHeader + '<div style="padding:8px 8px;font-size:0.75rem;color:var(--muted);text-align:center;">Click <strong>&#9734; Save</strong> on any page to bookmark it here.</div>';
    }

    menu.innerHTML = html;
    const clrPlaces = menu.querySelector("#peek-clear-places-btn");
    if (clrPlaces) {
      clrPlaces.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { localStorage.removeItem(PLACES_KEY); } catch (_) {}
        renderSavedMenu();
      });
    }
  }

  function openMenu() {
    const moreMenu = document.getElementById("peek-more-menu");
    const moreBtn = document.getElementById("peek-more-btn");
    if (moreMenu) moreMenu.classList.remove("open");
    if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
    if (window.matchMedia("(max-width: 768px)").matches) {
      const rect = btn.getBoundingClientRect();
      menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    } else {
      menu.style.top = "";
    }
    menu.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    renderSavedMenu();
  }

  function closeMenu() {
    menu.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
  }

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!menu.classList.contains("open")) openMenu();
    else closeMenu();
  });

  menu.addEventListener("click", (e) => {
    e.stopPropagation();
    if (e.target.closest("#peek-clear-recent-btn")) {
      try { localStorage.removeItem(RECENT_KEY); } catch (_e) {}
      renderSavedMenu();
      return;
    }
    const rangeBtn = e.target.closest("[data-range-g]");
    if (rangeBtn) {
      const g = Number(rangeBtn.dataset.rangeG);
      if (promptRangeForPage(g)) {
        renderSavedMenu();
        updateRangeToolbarUI();
      }
      return;
    }
    const unsaveBtn = e.target.closest("[data-unsave-g]");
    if (unsaveBtn) {
      const g = Number(unsaveBtn.dataset.unsaveG);
      if (g) setBookmarkRange(g, 0, "");
      if (g && typeof window.toggleStarPage === "function") {
        window.toggleStarPage(g);
      }
      setTimeout(renderSavedMenu, 0);
      return;
    }
    const row = e.target.closest("[data-jump-g]");
    if (row) {
      const g = Number(row.dataset.jumpG);
      closeMenu();
      window.__twelveDrawerReturnTarget = { kind: "saved" };
      if (g && typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(g);
      }
    }
  });

  document.addEventListener("pointerdown", (e) => {
    if (!menu.classList.contains("open")) return;
    if (menu.contains(e.target) || btn.contains(e.target)) return;
    closeMenu();
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.classList.contains("open")) {
      e.stopPropagation();
      closeMenu();
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key && e.key.toLowerCase() === "y") {
      const drawer = document.getElementById("peek-drawer");
      if (drawer && drawer.classList.contains("open")) {
        e.preventDefault();
        if (menu.classList.contains("open")) closeMenu();
        else openMenu();
      }
    }
  }, true);

  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("#peek-star-btn, [data-star-g]")) {
      setTimeout(renderSavedMenu, 0);
    }
  });

  window.addEventListener("twelve:pagechange", (e) => {
    const g = Number((e && e.detail && e.detail.g) || (window.Twelve && window.Twelve.activePeekPage) || 0);
    if (g > 0) recordRecentPage(g);
    setTimeout(renderSavedMenu, 0);
  });

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY || e.key === RECENT_KEY || e.key === RANGES_KEY) renderSavedMenu();
  });

  const initialG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
  if (initialG > 0) recordRecentPage(initialG);
  function findActiveRange(g) {
    const pageNum = Number(g);
    if (!pageNum || pageNum <= 0) return null;
    const savedSet = new Set(getSavedPages());
    const ranges = getBookmarkRanges();
    let best = null;
    for (const [k, info] of Object.entries(ranges)) {
      const startG = Number(k);
      const endG = Number(info && info.endG);
      if (!savedSet.has(startG) || !Number.isFinite(endG) || endG <= startG) continue;
      if (pageNum >= startG && pageNum <= endG) {
        if (!best || (endG - startG) < (best.endG - best.startG)) {
          best = {
            startG,
            endG,
            label: String((info && info.label) || "").trim(),
          };
        }
      }
    }
    return best;
  }

  function promptRangeForPage(startG) {
    const g = Number(startG);
    if (!g || g <= 0) return false;
    const existing = getBookmarkRanges()[String(g)] || {};
    const curEnd = existing.endG && Number(existing.endG) > g ? String(existing.endG) : "";
    const input = window.prompt(
      `Range end page (global # after ${g}, leave blank to clear):`,
      curEnd
    );
    if (input === null) return false;
    const trimmed = input.trim();
    if (!trimmed) {
      setBookmarkRange(g, 0, "");
      return true;
    }
    const endNum = Number(trimmed.replace(/,/g, ""));
    if (!Number.isFinite(endNum) || endNum <= g) {
      window.alert(`Please enter a page number greater than ${g}.`);
      return false;
    }
    const lbl = window.prompt(
      "Optional label/note for this passage (leave blank for snippet):",
      existing.label || ""
    );
    if (lbl === null) return false;
    if (!getSavedPages().includes(g) && typeof window.toggleStarPage === "function") {
      window.toggleStarPage(g);
    }
    setBookmarkRange(g, endNum, lbl);
    return true;
  }

  function ensureRangeToolbarBtn() {
    const starBtn = document.getElementById("peek-star-btn");
    if (!starBtn || !starBtn.parentNode) return null;

    // Remove legacy standalone range button if present
    const legacy = document.getElementById("peek-range-btn");
    if (legacy) legacy.remove();

    let wrap = document.getElementById("peek-save-split");
    if (!wrap) {
      wrap = document.createElement("span");
      wrap.id = "peek-save-split";
      wrap.style.cssText = "position:relative;display:inline-flex;align-items:stretch;vertical-align:middle;flex-shrink:0;";
      starBtn.parentNode.insertBefore(wrap, starBtn);
      wrap.appendChild(starBtn);
      starBtn.style.borderTopRightRadius = "0";
      starBtn.style.borderBottomRightRadius = "0";
      starBtn.style.marginRight = "0";
    }

    let cBtn = document.getElementById("peek-save-caret");
    if (!cBtn) {
      cBtn = document.createElement("button");
      cBtn.type = "button";
      cBtn.id = "peek-save-caret";
      cBtn.className = "btn-card-act";
      cBtn.setAttribute("aria-haspopup", "true");
      cBtn.setAttribute("aria-expanded", "false");
      cBtn.title = "Save or edit a page range";
      cBtn.style.cssText = "border-top-left-radius:0;border-bottom-left-radius:0;border-left:none;padding:0 6px;margin-left:0;font-size:0.7rem;line-height:1;display:inline-flex;align-items:center;";
      cBtn.textContent = "▾";
      wrap.appendChild(cBtn);
    }

    let pop = document.getElementById("peek-save-range-pop");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "peek-save-range-pop";
      pop.style.cssText = [
        "display:none",
        "position:fixed",
        "z-index:99995",
        "width:248px",
        "background:#121318",
        "border:1px solid rgba(212,175,55,0.4)",
        "border-radius:10px",
        "padding:10px",
        "box-shadow:0 12px 32px rgba(0,0,0,0.65)",
        "color:#e2e8f0",
        "font-size:0.78rem",
      ].join(";");
      document.body.appendChild(pop);

      const closePop = () => {
        pop.style.display = "none";
        cBtn.setAttribute("aria-expanded", "false");
      };

      const renderPop = () => {
        const activeG = Number((window.Twelve && window.Twelve.activePeekPage) || starBtn.dataset.g || 0);
        const activeRng = findActiveRange(activeG);
        const startG = activeRng ? activeRng.startG : activeG;
        const endVal = activeRng ? activeRng.endG : "";
        const labelVal = activeRng ? activeRng.label : "";

        pop.innerHTML = `
          <div style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:#f5d77f;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;">
            <span>${activeRng ? `RANGE: PP. ${startG.toLocaleString()}–${endVal.toLocaleString()}` : `SAVE RANGE FROM P. ${startG.toLocaleString()}`}</span>
            <button type="button" id="psrp-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:0.9rem;line-height:1;padding:0 2px;">&times;</button>
          </div>
          ${activeRng && labelVal ? `<div style="font-size:0.74rem;color:#f3d98b;background:rgba(212,175,55,0.1);border-left:2px solid #f5d77f;padding:4px 7px;border-radius:4px;margin-bottom:8px;">${escHtml(labelVal)}</div>` : ""}
          <label style="display:block;font-size:0.68rem;color:#94a3b8;margin-bottom:3px;">End page (global # after ${startG.toLocaleString()})</label>
          <input id="psrp-end" type="number" min="${startG + 1}" value="${endVal}" placeholder="${startG + 5}"
            style="width:100%;box-sizing:border-box;background:#0b0d12;border:1px solid rgba(148,163,184,0.3);border-radius:6px;padding:5px 7px;color:#f8fafc;font-size:0.78rem;margin-bottom:7px;" />
          <label style="display:block;font-size:0.68rem;color:#94a3b8;margin-bottom:3px;">Note / label (optional)</label>
          <input id="psrp-label" type="text" maxlength="80" value="${escHtml(labelVal)}" placeholder="Short passage label…"
            style="width:100%;box-sizing:border-box;background:#0b0d12;border:1px solid rgba(148,163,184,0.3);border-radius:6px;padding:5px 7px;color:#f8fafc;font-size:0.78rem;margin-bottom:9px;" />
          <div style="display:flex;gap:6px;justify-content:flex-end;">
            ${activeRng ? `<button type="button" id="psrp-clear" class="btn-card-act" style="padding:4px 8px;font-size:0.72rem;color:#fca5a5;border-color:rgba(248,113,113,0.4);">Clear</button>` : ""}
            <button type="button" id="psrp-save" class="btn-card-act is-starred" style="padding:4px 10px;font-size:0.72rem;color:#f5d77f;border-color:rgba(245,215,127,0.6);">Save Range</button>
          </div>
        `;

        pop.querySelector("#psrp-close").addEventListener("click", closePop);
        const endInput = pop.querySelector("#psrp-end");
        const labelInput = pop.querySelector("#psrp-label");

        const commitSave = () => {
          const endNum = Number(String(endInput.value || "").replace(/,/g, "").trim());
          if (!Number.isFinite(endNum) || endNum <= startG) {
            endInput.style.borderColor = "#f87171";
            endInput.focus();
            return;
          }
          if (!getSavedPages().includes(startG) && typeof window.toggleStarPage === "function") {
            window.toggleStarPage(startG);
          }
          setBookmarkRange(startG, endNum, labelInput.value || "");
          renderSavedMenu();
          updateRangeToolbarUI();
          const modal = document.getElementById("twelve-saved-modal");
          if (modal && modal.classList.contains("is-open")) renderSavedModal();
          closePop();
        };

        pop.querySelector("#psrp-save").addEventListener("click", commitSave);
        [endInput, labelInput].forEach((inp) => {
          inp.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") { ev.preventDefault(); commitSave(); }
            if (ev.key === "Escape") { ev.stopPropagation(); closePop(); }
          });
        });

        const clearBtn = pop.querySelector("#psrp-clear");
        if (clearBtn) {
          clearBtn.addEventListener("click", () => {
            setBookmarkRange(startG, 0, "");
            renderSavedMenu();
            updateRangeToolbarUI();
            const modal = document.getElementById("twelve-saved-modal");
            if (modal && modal.classList.contains("is-open")) renderSavedModal();
            closePop();
          });
        }
        setTimeout(() => endInput.focus(), 0);
      };

      cBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pop.style.display === "block") {
          closePop();
          return;
        }
        renderPop();
        const r = wrap.getBoundingClientRect();
        pop.style.display = "block";
        pop.style.top = `${Math.round(r.bottom + 6)}px`;
        pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 256, Math.round(r.right - 248)))}px`;
        cBtn.setAttribute("aria-expanded", "true");
      });

      document.addEventListener("pointerdown", (e) => {
        if (pop.style.display !== "block") return;
        if (pop.contains(e.target) || wrap.contains(e.target)) return;
        closePop();
      }, true);

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && pop.style.display === "block") {
          e.stopPropagation();
          closePop();
        }
      }, true);
    }

    return cBtn;
  }

  function updateRangeToolbarUI() {
    const cBtn = ensureRangeToolbarBtn();
    const starBtn = document.getElementById("peek-star-btn");
    const activeG = Number((window.Twelve && window.Twelve.activePeekPage) || (starBtn && starBtn.dataset.g) || 0);
    const activeRng = findActiveRange(activeG);
    const isDirectSaved = getSavedPages().includes(activeG);

    if (starBtn) {
      starBtn.classList.toggle("is-in-saved-range", Boolean(activeRng));
      if (activeRng) {
        starBtn.classList.add("is-starred");
        starBtn.innerHTML = "&#9733; Saved";
        starBtn.title = `Saved range pp. ${activeRng.startG}–${activeRng.endG}${activeRng.label ? ": " + activeRng.label : ""}`;
      } else {
        starBtn.classList.toggle("is-starred", isDirectSaved);
        starBtn.innerHTML = isDirectSaved ? "&#9733; Saved" : "&#9734; Save";
        starBtn.title = isDirectSaved ? "Bookmarked page (click to remove)" : "Save this page";
      }
      starBtn.style.boxShadow = "";
    }

    if (cBtn) {
      if (activeRng) {
        cBtn.classList.add("is-starred");
        cBtn.innerHTML = "&#8226;&#9662;";
        cBtn.title = `Range pp. ${activeRng.startG}–${activeRng.endG}${activeRng.label ? ": " + activeRng.label : ""} (click to view/edit)`;
      } else {
        cBtn.classList.toggle("is-starred", isDirectSaved);
        cBtn.textContent = "▾";
        cBtn.title = "Save a multi-page range from this page";
      }
    }
  }

  window.addEventListener("twelve:pagechange", () => setTimeout(updateRangeToolbarUI, 0));
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY || e.key === RANGES_KEY) updateRangeToolbarUI();
  });
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("#peek-star-btn, [data-star-g], [data-unsave-g], [data-range-g]")) {
      setTimeout(updateRangeToolbarUI, 0);
    }
  });
  renderSavedMenu();
  updateRangeToolbarUI();

  // --- Full Saved Pages Modal Overlay (works in Search & Reader) ---
  function ensureSavedModalStyles() {
    if (document.getElementById("twelve-saved-modal-css")) return;
    const st = document.createElement("style");
    st.id = "twelve-saved-modal-css";
    st.textContent = `
      #twelve-saved-modal {
        position: fixed; inset: 0; z-index: 99990;
        background: rgba(6, 8, 14, 0.82); backdrop-filter: blur(4px);
        display: none; align-items: center; justify-content: center; padding: 16px;
      }
      #twelve-saved-modal.is-open { display: flex; }
      .tsm-dialog {
        width: min(760px, 100%); max-height: 86vh;
        background: #0f131d; border: 1px solid rgba(212, 175, 55, 0.34);
        border-radius: 12px; display: flex; flex-direction: column; overflow: hidden;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65); color: #e2e8f0;
      }
      .tsm-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 12px 16px; border-bottom: 1px solid rgba(212, 175, 55, 0.2);
        background: rgba(16, 20, 30, 0.95);
      }
      .tsm-title { font-family: 'JetBrains Mono', monospace; font-size: 0.85rem; color: #f5d77f; font-weight: 600; }
      .tsm-body { padding: 12px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
      .tsm-card {
        border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 9px;
        padding: 10px 12px; background: rgba(17, 24, 39, 0.65);
      }
      .tsm-meta { font-family: 'JetBrains Mono', monospace; font-size: 0.74rem; color: #f5d77f; margin-bottom: 6px; }
      .tsm-text { font-size: 0.88rem; line-height: 1.5; color: #e2e8f0; white-space: pre-wrap; }
      .tsm-actions { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
      .tsm-btn {
        background: rgba(212, 175, 55, 0.12); border: 1px solid rgba(212, 175, 55, 0.35);
        color: #f8fafc; border-radius: 6px; padding: 4px 9px; font-size: 0.74rem; cursor: pointer;
      }
      .tsm-btn:hover { background: rgba(212, 175, 55, 0.25); }
      .tsm-btn-danger { border-color: rgba(248, 113, 113, 0.4); color: #fca5a5; background: rgba(127, 29, 29, 0.22); }
    `;
    document.head.appendChild(st);
  }

  function escapeSavedHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const expandedSavedPages = new Set();
  let expandAllSaved = false;

  function renderSavedModal() {
    ensureSavedModalStyles();
    let modal = document.getElementById("twelve-saved-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "twelve-saved-modal";
      modal.innerHTML = `
        <div class="tsm-dialog" role="dialog" aria-modal="true" aria-label="Saved Pages">
          <div class="tsm-head">
            <span class="tsm-title" id="tsm-title">SAVED PAGES (0)</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="tsm-btn" id="tsm-toggle-all">Expand All</button>
              <button type="button" class="tsm-btn" id="tsm-close">Close</button>
            </div>
          </div>
          <div class="tsm-body" id="tsm-body"></div>
        </div>
      `;
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.remove("is-open");
      });
      modal.querySelector("#tsm-close").addEventListener("click", () => {
        modal.classList.remove("is-open");
      });
      modal.querySelector("#tsm-toggle-all").addEventListener("click", () => {
        expandAllSaved = !expandAllSaved;
        expandedSavedPages.clear();
        renderSavedModal();
      });
      document.body.appendChild(modal);
    }

    const pages = getSavedPages()
      .map((item) => {
        if (item && typeof item === 'object' && item.g != null) return item;
        const g = Number(item);
        return (typeof PAGE_BY_G !== 'undefined' && PAGE_BY_G.get) ? PAGE_BY_G.get(g) : null;
      })
      .filter(Boolean);
    modal.querySelector("#tsm-title").textContent = `SAVED PAGES (${pages.length})`;
    modal.querySelector("#tsm-toggle-all").textContent = expandAllSaved ? "Collapse All" : "Expand All";

    const body = modal.querySelector("#tsm-body");
    if (!pages.length) {
      body.innerHTML = `<div style="padding:24px;text-align:center;color:#94a3b8;font-size:0.86rem;">No saved pages yet.</div>`;
      return;
    }

    const allRanges = getBookmarkRanges();
    body.innerHTML = pages.map((p) => {
      const rng = allRanges[String(p.g)];
      const endG = rng && Number(rng.endG) > p.g ? Number(rng.endG) : 0;
      const pEnd = endG && typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(endG) : null;
      const note = rng && rng.label ? String(rng.label).trim() : "";
      const metaText = endG
        ? (pEnd && pEnd.v === p.v
            ? `Pages ${p.g.toLocaleString()}–${endG.toLocaleString()} &bull; Vol ${p.v} (pp. ${p.l}–${pEnd.l}) &bull; ${escapeSavedHtml(p.d)}`
            : `Pages ${p.g.toLocaleString()}–${endG.toLocaleString()} &bull; Vol ${p.v} (p. ${p.l})${pEnd ? `–Vol ${pEnd.v} (p. ${pEnd.l})` : ""} &bull; ${escapeSavedHtml(p.d)}`)
        : `Page ${p.g.toLocaleString()} &bull; Vol ${p.v} (p. ${p.l}) &bull; ${escapeSavedHtml(p.d)}`;
      const fullText = (p.x || "").trim();
      const snippet = fullText.replace(/\s+/g, " ").slice(0, 180);
      const isExpanded = expandAllSaved || expandedSavedPages.has(p.g);
      const display = isExpanded ? fullText : (snippet + (fullText.length > 180 ? "…" : ""));
      return `
        <div class="tsm-card" data-tsm-g="${p.g}">
          <div class="tsm-meta">${metaText}</div>
          ${note ? `<div style="font-size:0.8rem;color:#f5d77f;background:rgba(212,175,55,0.1);border-left:2px solid #f5d77f;padding:4px 8px;border-radius:4px;margin-bottom:6px;">📝 Note: ${escapeSavedHtml(note)}</div>` : ""}
          <div class="tsm-text">${escapeSavedHtml(display)}</div>
          <div class="tsm-actions">
            <button type="button" class="tsm-btn" data-tsm-act="toggle" data-g="${p.g}">${isExpanded ? "Show Snippet" : "Show Full Text"}</button>
            <button type="button" class="tsm-btn" data-tsm-act="range" data-g="${p.g}">${endG ? "↔ Edit Range" : "↔ Set Range"}</button>
            <button type="button" class="tsm-btn" data-tsm-act="open" data-g="${p.g}">Open Page</button>
            <button type="button" class="tsm-btn tsm-btn-danger" data-tsm-act="remove" data-g="${p.g}">Remove</button>
          </div>
        </div>
      `;
    }).join("");

    body.querySelectorAll("[data-tsm-act]").forEach((b) => {
      b.addEventListener("click", () => {
        const g = Number(b.getAttribute("data-g"));
        const act = b.getAttribute("data-tsm-act");
        if (act === "toggle") {
          if (expandAllSaved) {
            expandAllSaved = false;
            pages.forEach((pg) => {
              if (pg.g !== g) expandedSavedPages.add(pg.g);
            });
          } else if (expandedSavedPages.has(g)) {
            expandedSavedPages.delete(g);
          } else {
            expandedSavedPages.add(g);
          }
          renderSavedModal();
        } else if (act === "range") {
          if (promptRangeForPage(g)) {
            renderSavedModal();
            renderSavedMenu();
            updateRangeToolbarUI();
          }
        } else if (act === "open") {
          modal.classList.remove("is-open");
          if (typeof window.openPeekDrawer === "function") window.openPeekDrawer(g);
        } else if (act === "remove") {
          setBookmarkRange(g, 0, "");
          if (typeof window.toggleStarPage === "function") window.toggleStarPage(g);
          renderSavedModal();
          renderSavedMenu();
          updateRangeToolbarUI();
        }
      });
    });
  }

  function openSavedModal() {
    renderSavedModal();
    const modal = document.getElementById("twelve-saved-modal");
    if (modal) modal.classList.add("is-open");
  }

  document.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("#tsm-open-btn") : null;
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    openSavedModal();
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const modal = document.getElementById("twelve-saved-modal");
      if (modal && modal.classList.contains("is-open")) {
        e.stopPropagation();
        modal.classList.remove("is-open");
      }
    }
  }, true);


  // --- Sticky 3-section jump bar (Recent / Set Places / Saved) ---
  function ensureJumpBarStyles() {
    if (document.getElementById("tsm-jump-css")) return;
    const st = document.createElement("style");
    st.id = "tsm-jump-css";
    st.textContent = `
      #tsm-jump-bar {
        position: sticky; top: 0; z-index: 5;
        display: flex; gap: 6px; padding: 6px 8px;
        background: rgba(15, 19, 29, 0.96); backdrop-filter: blur(4px);
        border-bottom: 1px solid rgba(212, 175, 55, 0.22);
      }
      #tsm-jump-bar button {
        flex: 1; background: rgba(212, 175, 55, 0.08);
        border: 1px solid rgba(212, 175, 55, 0.28); border-radius: 5px;
        color: #f5d77f; font-family: 'JetBrains Mono', monospace;
        font-size: 0.65rem; padding: 3px 6px; cursor: pointer;
        white-space: nowrap;
      }
      #tsm-jump-bar button:hover { background: rgba(212, 175, 55, 0.22); }
    `;
    document.head.appendChild(st);
  }

  function injectJumpBar() {
    ensureJumpBarStyles();
    const first = document.getElementById("tsm-sec-recent")
      || document.getElementById("tsm-sec-places")
      || document.getElementById("tsm-sec-saved");
    if (!first) return;
    // Walk up to the scrollable menu container
    let scroller = first.parentElement;
    while (scroller && scroller !== document.body) {
      const oy = getComputedStyle(scroller).overflowY;
      if (oy === "auto" || oy === "scroll") break;
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller === document.body) return;
    if (scroller.querySelector("#tsm-jump-bar")) return;
    const bar = document.createElement("div");
    bar.id = "tsm-jump-bar";
    bar.innerHTML = `
      <button type="button" data-tsm-jump="tsm-sec-recent">Recent</button>
      <button type="button" data-tsm-jump="tsm-sec-places">Set Places</button>
      <button type="button" data-tsm-jump="tsm-sec-saved">Saved</button>
    `;
    scroller.insertBefore(bar, scroller.firstChild);
  }

  document.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("#tsm-jump-bar [data-tsm-jump]") : null;
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const id = btn.getAttribute("data-tsm-jump");
    const target = document.getElementById(id);
    const scroller = btn.closest("#tsm-jump-bar").parentElement;
    if (id === "tsm-sec-recent" && scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (target) {
      const barH = btn.closest("#tsm-jump-bar").offsetHeight || 0;
      const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - barH - 4;
      scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }, true);

  // Re-check whenever the menu re-renders
  const _tsmObs = new MutationObserver(() => injectJumpBar());
  _tsmObs.observe(document.body, { childList: true, subtree: true });
  injectJumpBar();

})();
