(function () {
  const MODAL_ID = "twelve-changelog-modal";
  let activeFilter = "All";

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureStyles() {
    if (document.getElementById("twelve-changelog-style")) return;
    const style = document.createElement("style");
    style.id = "twelve-changelog-style";
    style.textContent = `
      #${MODAL_ID} {
        position: fixed; inset: 0; z-index: 12050;
        display: none; align-items: center; justify-content: center;
        background: rgba(12, 10, 9, 0.62); backdrop-filter: blur(3px);
        padding: 16px;
      }
      #${MODAL_ID}.open { display: flex; }
      #${MODAL_ID} .tcl-card {
        width: min(720px, 96vw); max-height: 84vh;
        display: flex; flex-direction: column;
        background: var(--bg-card, #fbf8f1); color: var(--fg, #1f1b16);
        border: 1px solid var(--border, #d6ccb8); border-radius: 12px;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35); overflow: hidden;
        font-family: inherit;
      }
      body.dark-mode #${MODAL_ID} .tcl-card {
        background: #1b1916; color: #ece6da; border-color: #3a342c;
      }
      #${MODAL_ID} .tcl-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 18px; border-bottom: 1px solid var(--border, #d6ccb8);
        gap: 12px;
      }
      body.dark-mode #${MODAL_ID} .tcl-head { border-color: #3a342c; }
      #${MODAL_ID} .tcl-title { font-size: 16px; font-weight: 700; margin: 0; }
      #${MODAL_ID} .tcl-sub { font-size: 12px; opacity: 0.72; margin-top: 2px; }
      #${MODAL_ID} .tcl-filters {
        display: flex; flex-wrap: wrap; gap: 6px;
        padding: 10px 18px; border-bottom: 1px solid var(--border, #e5dccb);
      }
      body.dark-mode #${MODAL_ID} .tcl-filters { border-color: #2d2821; }
      #${MODAL_ID} .tcl-chip {
        padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;
        border: 1px solid var(--border, #cfc3ae); background: transparent; color: inherit;
        cursor: pointer;
      }
      #${MODAL_ID} .tcl-chip.active {
        background: #7c4d25; color: #fff; border-color: #7c4d25;
      }
      #${MODAL_ID} .tcl-body {
        padding: 14px 18px 20px; overflow-y: auto; flex: 1;
      }
      #${MODAL_ID} .tcl-date-group { margin-bottom: 18px; }
      #${MODAL_ID} .tcl-date-hdr {
        font-size: 12px; font-weight: 700; text-transform: uppercase;
        letter-spacing: 0.06em; opacity: 0.7; margin-bottom: 8px;
        padding-bottom: 4px; border-bottom: 1px dashed rgba(128,128,128,0.28);
      }
      #${MODAL_ID} .tcl-item {
        display: flex; flex-direction: column; gap: 5px;
        padding: 8px 10px; border-radius: 8px; margin-bottom: 6px;
        background: rgba(128, 115, 95, 0.07);
      }
      #${MODAL_ID} .tcl-item-top {
        display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;
      }
      #${MODAL_ID} .tcl-badge {
        font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 4px;
        background: rgba(124, 77, 37, 0.16); color: #7c4d25; white-space: nowrap;
      }
      body.dark-mode #${MODAL_ID} .tcl-badge {
        background: rgba(217, 155, 92, 0.2); color: #e5a96b;
      }
      #${MODAL_ID} .tcl-time {
        font-size: 11px; font-variant-numeric: tabular-nums;
        opacity: 0.65; white-space: nowrap;
      }
      #${MODAL_ID} .tcl-summary { font-size: 13.5px; line-height: 1.4; }
      #${MODAL_ID} .tcl-pages { display: flex; flex-wrap: wrap; gap: 6px; padding-left: 2px; }
      #${MODAL_ID} .tcl-page-btn {
        font-size: 11.5px; padding: 2px 8px; border-radius: 5px;
        border: 1px solid rgba(124, 77, 37, 0.35);
        background: rgba(124, 77, 37, 0.08); color: inherit; cursor: pointer;
      }
      #${MODAL_ID} .tcl-page-btn:hover { background: #7c4d25; color: #fff; }
      #${MODAL_ID} .tcl-close {
        border: 1px solid var(--border, #cfc3ae); background: transparent; color: inherit;
        border-radius: 6px; padding: 4px 10px; font-size: 13px; cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  function renderEntries() {
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    const body = modal.querySelector(".tcl-body");
    const list = Array.isArray(window.TWELVE_CHANGELOG) ? window.TWELVE_CHANGELOG : [];
    const filtered = activeFilter === "All"
      ? list
      : list.filter((it) => String(it.category || "").toLowerCase() === activeFilter.toLowerCase());

    if (!filtered.length) {
      body.innerHTML = `<p style="opacity:0.7;font-size:13px;">No changelog entries match "${escapeHtml(activeFilter)}".</p>`;
      return;
    }

    const groups = new Map();
    for (const item of filtered) {
      const d = item.date || "Undated";
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(item);
    }

    let html = "";
    for (const [clDateKey, items] of groups.entries()) {
      html += `<div class="tcl-date-group"><div class="tcl-date-hdr">${escapeHtml(clDateKey)}</div>`;
      for (const it of items) {
        const pages = Array.isArray(it.pages) ? it.pages : [];
        const pageBtns = pages.map((p) => {
          const label = typeof p === "object" ? p.label : String(p);
          const g = typeof p === "object" && p.g ? Number(p.g) : 0;
          if (g > 0) {
            return `<button type="button" class="tcl-page-btn" data-tcl-g="${g}">${escapeHtml(label)} &rarr;</button>`;
          }
          return `<span class="tcl-page-btn" style="cursor:default;">${escapeHtml(label)}</span>`;
        }).join("");

        const timeBadge = it.time
          ? `<span class="tcl-time">${escapeHtml(it.time)}</span>`
          : "";

        html += `
          <div class="tcl-item">
            <div class="tcl-item-top">
              <span class="tcl-badge">${escapeHtml(it.category || "Update")}</span>
              ${timeBadge}
              <span class="tcl-summary">${escapeHtml(it.summary || "")}</span>
            </div>
            ${pageBtns ? `<div class="tcl-pages">${pageBtns}</div>` : ""}
          </div>
        `;
      }
      html += `</div>`;
    }
    body.innerHTML = html;
  }

  function ensureModal() {
    ensureStyles();
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = MODAL_ID;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Twelve Archive Changelog");

    const cats = ["All", "Archive", "OCR Fix", "UI", "Index", "Infra"];
    const chipsHtml = cats.map((c) =>
      `<button type="button" class="tcl-chip${c === activeFilter ? " active" : ""}" data-tcl-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
    ).join("");

    modal.innerHTML = `
      <div class="tcl-card">
        <div class="tcl-head">
          <div>
            <h2 class="tcl-title">Changelog &amp; Recent Updates</h2>
            <div class="tcl-sub">Site improvements, index builds, and page-level OCR fixes</div>
          </div>
          <button type="button" class="tcl-close" id="tcl-close-btn">Esc</button>
        </div>
        <div class="tcl-filters">${chipsHtml}</div>
        <div class="tcl-body"></div>
      </div>
    `;

    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest("#tcl-close-btn")) {
        closeChangelogModal();
        return;
      }
      const catBtn = e.target.closest("[data-tcl-cat]");
      if (catBtn) {
        activeFilter = catBtn.dataset.tclCat || "All";
        modal.querySelectorAll(".tcl-chip").forEach((b) => {
          b.classList.toggle("active", b.dataset.tclCat === activeFilter);
        });
        renderEntries();
        return;
      }
      const pageBtn = e.target.closest("[data-tcl-g]");
      if (pageBtn) {
        const g = Number(pageBtn.dataset.tclG);
        closeChangelogModal();
        if (g > 0 && typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(g);
        }
      }
    });

    document.body.appendChild(modal);
    return modal;
  }

  function openChangelogModal() {
    const modal = ensureModal();
    renderEntries();
    modal.classList.add("open");
  }

  function closeChangelogModal() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.remove("open");
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const modal = document.getElementById(MODAL_ID);
      if (modal && modal.classList.contains("open")) {
        e.preventDefault();
        e.stopPropagation();
        closeChangelogModal();
      }
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key && e.key.toLowerCase() === "u") {
      e.preventDefault();
      const modal = document.getElementById(MODAL_ID);
      if (modal && modal.classList.contains("open")) closeChangelogModal();
      else openChangelogModal();
    }
  }, true);


  function wireChangelogTriggers() {
    const list = Array.isArray(window.TWELVE_CHANGELOG) ? window.TWELVE_CHANGELOG : [];
    const latestDate = list.length && list[0].date ? String(list[0].date).slice(5) : "";
    const latestTime = list.length && list[0].time ? String(list[0].time) : "";
    const badgeStamp = [latestDate, latestTime].filter(Boolean).join(" · ");
    const badgeLabel = badgeStamp ? `What's New · ${badgeStamp}` : "What's New";

    ["home-changelog-pill", "peek-changelog-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.textContent = badgeLabel;
      if (!btn.dataset.tclBound) {
        btn.dataset.tclBound = "1";
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const moreMenu = document.getElementById("peek-more-menu");
          if (moreMenu) moreMenu.classList.remove("open");
          openChangelogModal();
        });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wireChangelogTriggers);
  } else {
    wireChangelogTriggers();
  }
  window.addEventListener("twelve:pagechange", wireChangelogTriggers);

  window.openChangelogModal = openChangelogModal;
  window.closeChangelogModal = closeChangelogModal;
})();
