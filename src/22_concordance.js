/* Unified Concordance Modal: merges Authors (a), Themes (t), and Figures (e) into one calm drawer */
window.__twelveConcordanceUnified = true;

(function () {
  if (window.__twelveConcordanceLoaded) return;
  window.__twelveConcordanceLoaded = true;

  const MODAL_ID = "twelve-concordance-modal";
  let activeTab = "all"; // "all" | "author" | "figure" | "theme"
  let searchQuery = "";
  let coFilter = null;
  let cachedItems = null;

  function buildUnifiedIndex() {
    if (cachedItems) return cachedItems;
    const items = [];

    (window.AUTHORS_DATA?.authors || []).forEach((a) => {
      const pSet = new Set((a.pages || []).map((p) => p.g));
      items.push({
        key: "author:" + a.name,
        type: "author",
        badge: "✍",
        name: a.name,
        sub: [a.era, a.domain].filter(Boolean).join(" · "),
        desc: a.bio || "",
        count: a.count || pSet.size,
        pages: a.pages || [],
        pagesSet: pSet,
      });
    });

    (window.FIGURES_DATA?.figures || []).forEach((f) => {
      const pSet = new Set((f.pages || []).map((p) => p.g));
      items.push({
        key: "figure:" + f.name,
        type: "figure",
        badge: "✦",
        name: f.name,
        sub: [f.tradition, f.epithet].filter(Boolean).join(" · "),
        desc: f.bio || "",
        count: f.count || pSet.size,
        pages: f.pages || [],
        pagesSet: pSet,
      });
    });

    (window.THEMES_DATA?.themes || []).forEach((t) => {
      const pSet = new Set((t.pages || []).map((p) => p.g));
      items.push({
        key: "theme:" + t.name,
        type: "theme",
        badge: "◈",
        name: t.name,
        sub: (t.terms || []).slice(0, 6).join(", "),
        desc: t.description || "",
        count: t.count || pSet.size,
        pages: t.pages || [],
        pagesSet: pSet,
      });
    });

    items.sort((x, y) => (y.count - x.count) || x.name.localeCompare(y.name));
    cachedItems = items;
    return items;
  }

  function getTopCoOccurrences(item, limit = 4) {
    const all = buildUnifiedIndex();
    const scores = [];
    for (const other of all) {
      if (other.key === item.key || other.count === 0) continue;
      let shared = 0;
      for (const g of item.pagesSet) {
        if (other.pagesSet.has(g)) shared++;
      }
      if (shared > 0) scores.push({ item: other, shared });
    }
    scores.sort((a, b) => b.shared - a.shared || a.item.name.localeCompare(b.item.name));
    return scores.slice(0, limit);
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = MODAL_ID;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Concordance");
    modal.style.cssText =
      "display:none;position:fixed;inset:0;z-index:10045;background:rgba(5,7,11,0.76);backdrop-filter:blur(6px);align-items:center;justify-content:center;padding:14px;";

    modal.innerHTML = `
      <div style="width:min(860px,95vw);max-height:86vh;display:flex;flex-direction:column;background:#10141d;border:1px solid rgba(245,215,127,0.22);border-radius:12px;box-shadow:0 22px 60px rgba(0,0,0,0.65);color:#e7ecf5;overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <strong style="font-size:0.95rem;color:#f5d77f;letter-spacing:0.02em;">Twelve Concordance</strong>
            <span id="twelve-conc-summary" style="font-size:0.75rem;color:#93a1b8;"></span>
          </div>
          <button type="button" id="twelve-conc-close" class="btn-card-act" style="padding:4px 10px;">&times; Close</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid rgba(255,255,255,0.06);background:rgba(255,255,255,0.015);">
          <div id="twelve-conc-tabs" style="display:flex;gap:5px;flex-wrap:wrap;"></div>
          <input id="twelve-conc-search" type="search" placeholder="Filter authors, figures, themes..." autocomplete="off"
            style="flex:1;min-width:190px;padding:6px 10px;border-radius:7px;border:1px solid rgba(255,255,255,0.14);background:#0a0d14;color:#eef3fc;font-size:0.8rem;outline:none;" />
        </div>
        <div id="twelve-conc-cofilt" style="display:none;padding:7px 16px;background:rgba(245,215,127,0.08);border-bottom:1px solid rgba(245,215,127,0.2);font-size:0.76rem;align-items:center;justify-content:space-between;gap:8px;"></div>
        <div id="twelve-conc-list" style="flex:1;overflow-y:auto;padding:10px 16px;display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    `;

    document.body.appendChild(modal);
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) closeConcordance();
    });
    modal.querySelector("#twelve-conc-close").addEventListener("click", closeConcordance);
    const searchInput = modal.querySelector("#twelve-conc-search");
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim();
      renderList();
    });
    return modal;
  }

  function renderTabs() {
    const modal = ensureModal();
    const all = buildUnifiedIndex();
    const counts = {
      all: all.length,
      author: all.filter((x) => x.type === "author").length,
      figure: all.filter((x) => x.type === "figure").length,
      theme: all.filter((x) => x.type === "theme").length,
    };
    const tabs = [
      { id: "all", label: `All (${counts.all})` },
      { id: "author", label: `✍ Authors (${counts.author})` },
      { id: "figure", label: `✦ Figures (${counts.figure})` },
      { id: "theme", label: `◈ Themes (${counts.theme})` },
    ];
    const host = modal.querySelector("#twelve-conc-tabs");
    host.innerHTML = tabs
      .map((t) => {
        const active = activeTab === t.id;
        return `<button type="button" data-conc-tab="${t.id}" style="padding:4px 10px;border-radius:999px;font-size:0.75rem;cursor:pointer;border:1px solid ${
          active ? "rgba(245,215,127,0.65)" : "rgba(255,255,255,0.12)"
        };background:${active ? "rgba(245,215,127,0.16)" : "transparent"};color:${
          active ? "#f5d77f" : "#b8c4d9"
        };font-weight:${active ? "600" : "400"};">${t.label}</button>`;
      })
      .join("");
    host.querySelectorAll("button[data-conc-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.concTab;
        renderTabs();
        renderList();
      });
    });
  }

  function jumpToPage(g) {
    const pageNum = Number(g);
    closeConcordance();
    setTimeout(() => {
      if (typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(pageNum);
      } else if (typeof window.openCodexReader === "function") {
        window.openCodexReader(pageNum, 0);
      } else if (window.Twelve && typeof window.Twelve.openPeekByGlobal === "function") {
        window.Twelve.openPeekByGlobal(pageNum);
      }
    }, 0);
  }

  function renderList() {
    const modal = ensureModal();
    const all = buildUnifiedIndex();
    const q = searchQuery.toLowerCase();
    const coBar = modal.querySelector("#twelve-conc-cofilt");
    const summary = modal.querySelector("#twelve-conc-summary");

    if (coFilter) {
      coBar.style.display = "flex";
      coBar.innerHTML = `
        <span>Intersecting with <strong style="color:#f5d77f;">${escapeHtml(coFilter.badge)} ${escapeHtml(coFilter.name)}</strong> (${coFilter.pagesSet.size} pages)</span>
        <button type="button" id="twelve-conc-clear-co" class="btn-card-act" style="padding:2px 8px;font-size:0.72rem;">Clear intersection</button>
      `;
      coBar.querySelector("#twelve-conc-clear-co").addEventListener("click", () => {
        coFilter = null;
        renderList();
      });
    } else {
      coBar.style.display = "none";
    }

    let filtered = all.filter((item) => {
      if (activeTab !== "all" && item.type !== activeTab) return false;
      if (q && !`${item.name} ${item.sub} ${item.desc}`.toLowerCase().includes(q)) return false;
      if (coFilter && item.key !== coFilter.key) {
        for (const g of item.pagesSet) {
          if (coFilter.pagesSet.has(g)) return true;
        }
        return false;
      }
      return true;
    });

    if (q) {
      filtered.sort((a, b) => {
        const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2;
        const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2;
        return aExact - bExact || b.count - a.count || a.name.localeCompare(b.name);
      });
    }

    summary.textContent = `${filtered.length} entries across 9,610 pages`;
    const listEl = modal.querySelector("#twelve-conc-list");
    if (!filtered.length) {
      listEl.innerHTML = `<div style="padding:24px;text-align:center;color:#8a98b0;font-size:0.84rem;">No matching entries found.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((item) => {
        const displayPages =
          coFilter && item.key !== coFilter.key ? item.pages.filter((p) => coFilter.pagesSet.has(p.g)) : item.pages;
        const countLabel =
          coFilter && item.key !== coFilter.key
            ? `${displayPages.length} shared / ${item.count} total`
            : `${item.count} page${item.count === 1 ? "" : "s"}`;

        const chips = displayPages
          .slice(0, 14)
          .map(
            (p) =>
              `<button type="button" data-conc-g="${p.g}" data-conc-term="${escapeHtml(item.name)}" style="padding:2px 7px;border-radius:5px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:#d7e1f2;font-size:0.71rem;cursor:pointer;">${escapeHtml(
                p.v
              )}:${p.l}</button>`
          )
          .join("");
        const moreCount =
          displayPages.length > 14 ? ` <span style="font-size:0.7rem;color:#8896ae;">+${displayPages.length - 14} more</span>` : "";

        const coItems = !coFilter ? getTopCoOccurrences(item, 4) : [];
        const coHtml = coItems.length
          ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;align-items:center;gap:5px;font-size:0.71rem;color:#8f9db5;">
              <span>Intersects:</span>
              ${coItems
                .map(
                  (c) =>
                    `<button type="button" data-conc-intersect="${escapeHtml(c.item.key)}" style="padding:1px 6px;border-radius:999px;border:1px solid rgba(245,215,127,0.22);background:rgba(245,215,127,0.06);color:#e8d396;font-size:0.7rem;cursor:pointer;">${escapeHtml(
                      c.item.badge
                    )} ${escapeHtml(c.item.name)} (${c.shared})</button>`
                )
                .join("")}
            </div>`
          : "";

        return `
          <div style="padding:10px 12px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.025);">
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;">
              <div>
                <span style="font-size:0.78rem;color:#f5d77f;margin-right:4px;">${escapeHtml(item.badge)}</span>
                <strong style="font-size:0.88rem;color:#f3f6fc;">${escapeHtml(item.name)}</strong>
                ${item.sub ? `<span style="font-size:0.74rem;color:#93a2ba;margin-left:6px;">${escapeHtml(item.sub)}</span>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" data-conc-pin="${escapeHtml(item.key)}" style="padding:2px 7px;border-radius:5px;border:1px solid rgba(245,215,127,0.25);background:transparent;color:#d9c484;font-size:0.7rem;cursor:pointer;">Intersect</button>
                <span style="font-size:0.73rem;color:#9eb0cc;font-weight:600;">${countLabel}</span>
              </div>
            </div>
            ${item.desc ? `<div style="margin-top:4px;font-size:0.76rem;color:#b8c3d6;line-height:1.42;">${escapeHtml(item.desc)}</div>` : ""}
            <div style="margin-top:7px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;">${chips}${moreCount}</div>
            ${coHtml}
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("button[data-conc-g]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToPage(Number(btn.dataset.concG), btn.dataset.concTerm));
    });
    listEl.querySelectorAll("button[data-conc-pin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = all.find((x) => x.key === btn.dataset.concPin);
        if (target) {
          coFilter = target;
          activeTab = "all";
          renderTabs();
          renderList();
        }
      });
    });
    listEl.querySelectorAll("button[data-conc-intersect]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = all.find((x) => x.key === btn.dataset.concIntersect);
        if (target) {
          coFilter = target;
          activeTab = "all";
          renderTabs();
          renderList();
        }
      });
    });
  }

  function openConcordance(opts = {}) {
    const modal = ensureModal();
    if (opts.tab) activeTab = opts.tab;
    coFilter = null;
    searchQuery = opts.query || "";
    const input = modal.querySelector("#twelve-conc-search");
    input.value = searchQuery;

    ["twelve-authors-modal", "twelve-themes-modal", "twelve-figures-modal"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = "none";
    });

    renderTabs();
    renderList();
    modal.style.display = "flex";
    setTimeout(() => input.focus(), 20);
  }

  function closeConcordance() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.style.display = "none";
  }

  window.openTwelveConcordance = openConcordance;
  window.closeTwelveConcordance = closeConcordance;

  function mountConcordanceButtons() {
    const toolsGroup = document.getElementById("twelve-search-tools-group");
    if (toolsGroup && !document.getElementById("main-concordance-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "main-concordance-btn";
      btn.className = "btn-card-act";
      btn.textContent = "Concordance (e)";
      btn.title = "Open unified Concordance: Authors (a), Themes (t), Figures (e)";
      btn.style.cssText = "white-space:nowrap;flex-shrink:0;";
      btn.addEventListener("click", () => openConcordance({ tab: "all" }));
      const dictBtn = document.getElementById("main-dict-btn");
      if (dictBtn) toolsGroup.insertBefore(btn, dictBtn);
      else toolsGroup.appendChild(btn);
    }

    const moreMenu = document.getElementById("peek-more-menu");
    if (moreMenu && !document.getElementById("peek-concordance-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "peek-concordance-btn";
      btn.className = "btn-card-act";
      btn.textContent = "Concordance (e)";
      btn.title = "Open unified Concordance: Authors (a), Themes (t), Figures (e)";
      btn.style.cssText = "width:100%;justify-content:flex-start;";
      btn.addEventListener("click", () => {
        moreMenu.style.display = "none";
        openConcordance({ tab: "all" });
      });
      moreMenu.appendChild(btn);
    }
  }

  document.addEventListener(
    "keydown",
    (ev) => {
      const modal = document.getElementById(MODAL_ID);
      if (ev.key === "Escape" && modal && modal.style.display === "flex") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        closeConcordance();
        return;
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const tag = document.activeElement?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

      const k = (ev.key || "").toLowerCase();
      if (k === "a" || k === "t" || k === "e") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        const tabMap = { a: "author", t: "theme", e: "figure" };
        openConcordance({ tab: tabMap[k] });
      }
    },
    true
  );

  document.addEventListener(
    "click",
    (ev) => {
      const pill = ev.target.closest("[data-author-name], [data-theme-name], [data-figure-name]");
      if (!pill) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (pill.dataset.authorName) openConcordance({ tab: "author", query: pill.dataset.authorName });
      else if (pill.dataset.themeName) openConcordance({ tab: "theme", query: pill.dataset.themeName });
      else if (pill.dataset.figureName) openConcordance({ tab: "figure", query: pill.dataset.figureName });
    },
    true
  );

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountConcordanceButtons);
  } else {
    mountConcordanceButtons();
  }
})();
