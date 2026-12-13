(function initReaderSavedMenu() {
  const STORAGE_KEY = "twelve_codex_bookmarks_v1";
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

  function renderSavedMenu() {
    const saved = getSavedPages();
    btn.innerHTML = `Saved (${saved.length}) &#9662;`;
    btn.classList.toggle("is-starred", saved.length > 0);
    if (!menu.classList.contains("open")) return;

    const activeG = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    if (!saved.length) {
      menu.innerHTML =
        '<div style="padding:10px 8px;font-size:0.78rem;color:var(--muted);text-align:center;">No saved pages yet. Click <strong>&#9734; Save</strong> on any page to bookmark it here.</div>';
      return;
    }

    const header = `<div style="display:flex;justify-content:space-between;align-items:center;padding:2px 4px 4px;border-bottom:1px solid rgba(255,255,255,0.08);font-family:'JetBrains Mono',monospace;font-size:0.68rem;color:var(--muted);">
      <span>${saved.length} SAVED PAGE${saved.length === 1 ? "" : "S"}</span>
      <span>Click to jump</span>
    </div>`;

    const rows = saved.map((g) => {
      const p = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(g) : null;
      const meta = p ? `Vol ${escHtml(p.v)} (p. ${escHtml(p.l)}) &bull; ${escHtml(p.d || "")}` : "";
      const snip = p ? (p.x || "").replace(/\s+/g, " ").trim().slice(0, 64) : "";
      const isCur = g === activeG ? " is-current" : "";
      return `<div class="peek-saved-item${isCur}" data-jump-g="${g}" role="menuitem" tabindex="0">
        <div style="min-width:0;flex:1;">
          <div style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#f3d98b;">Page ${g.toLocaleString()}${meta ? ` <span style="color:var(--muted);">&bull; ${meta}</span>` : ""}</div>
          ${snip ? `<div style="font-size:0.74rem;color:var(--ink);opacity:0.86;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escHtml(snip)}</div>` : ""}
        </div>
        <button type="button" class="btn-card-act" data-unsave-g="${g}" title="Remove bookmark" style="padding:2px 7px;font-size:0.7rem;flex-shrink:0;">&times;</button>
      </div>`;
    }).join("");

    menu.innerHTML = header + rows;
  }

  function closeMenu() {
    menu.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
  }

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = !menu.classList.contains("open");
    const moreMenu = document.getElementById("peek-more-menu");
    const moreBtn = document.getElementById("peek-more-btn");
    if (moreMenu) moreMenu.classList.remove("open");
    if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
    if (opening) {
      menu.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      renderSavedMenu();
    } else {
      closeMenu();
    }
  });

  menu.addEventListener("click", (e) => {
    e.stopPropagation();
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
    }
  }, true);

  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("#peek-star-btn, [data-star-g]")) {
      setTimeout(renderSavedMenu, 0);
    }
  });

  window.addEventListener("twelve:pagechange", () => {
    setTimeout(renderSavedMenu, 0);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) renderSavedMenu();
  });

  renderSavedMenu();
})();
