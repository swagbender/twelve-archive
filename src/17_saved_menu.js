(function initReaderSavedMenu() {
  const STORAGE_KEY = "twelve_codex_bookmarks_v1";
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
    const meta = p ? `Vol ${escHtml(p.v)} (p. ${escHtml(p.l)}) &bull; ${escHtml(p.d || "")}` : "";
    const snip = p ? (p.x || "").replace(/\s+/g, " ").trim().slice(0, 64) : "";
    const isCur = g === activeG ? " is-current" : "";
    const rightSide = opts.removable
      ? `<button type="button" class="btn-card-act" data-unsave-g="${g}" title="Remove bookmark" style="padding:2px 7px;font-size:0.7rem;flex-shrink:0;">&times;</button>`
      : opts.ago
        ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.65rem;color:var(--muted);flex-shrink:0;">${escHtml(opts.ago)}</span>`
        : "";
    return `<div class="peek-saved-item${isCur}" data-jump-g="${g}" role="menuitem" tabindex="0">
      <div style="min-width:0;flex:1;">
        <div style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#f3d98b;">Page ${g.toLocaleString()}${meta ? ` <span style="color:var(--muted);">&bull; ${meta}</span>` : ""}</div>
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
      <span>RECENT PAGES (${recent.length})</span>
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
      <span>SET PLACES (${places.length})</span>
      ${places.length ? '<button type="button" id="peek-clear-places-btn" class="btn-card-act" style="padding:1px 6px;font-size:0.64rem;">Clear</button>' : "<span>Last 5</span>"}
    </div>`;
    if (places.length) {
      html += placesHeader + places.map((item) => renderPageRow(item.g, { ago: formatAgo(item.ts) })).join("");
    } else {
      html += placesHeader + '<div style="padding:6px 8px;font-size:0.74rem;color:var(--muted);">Click <strong>Set Place</strong> to pin up to 5 spots here.</div>';
    }

    // Section 2: Saved Bookmarks
    const savedHeader = `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px 4px;margin-top:4px;border-top:1px solid rgba(255,255,255,0.12);border-bottom:1px solid rgba(255,255,255,0.08);font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
      <span>SAVED PAGES (${saved.length})</span>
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
    const unsaveBtn = e.target.closest("[data-unsave-g]");
    if (unsaveBtn) {
      const g = Number(unsaveBtn.dataset.unsaveG);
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
    if (e.key === STORAGE_KEY || e.key === RECENT_KEY) renderSavedMenu();
  });

  const initialG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
  if (initialG > 0) recordRecentPage(initialG);
  renderSavedMenu();
})();
