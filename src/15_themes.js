(function () {
  const modalId = "twelve-themes-modal";

  function getThemesData() {
    return (window.THEMES_DATA && Array.isArray(window.THEMES_DATA.themes))
      ? window.THEMES_DATA
      : { themes: [], byPage: {} };
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureThemesModal() {
    let modal = document.getElementById(modalId);
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = modalId;
    modal.setAttribute("aria-hidden", "true");
    modal.style.cssText = [
      "display:none", "position:fixed", "inset:0", "z-index:2147483646",
      "background:rgba(8,11,16,0.82)", "backdrop-filter:blur(6px)",
      "align-items:center", "justify-content:center", "padding:16px"
    ].join(";");

    modal.innerHTML = `
      <div style="width:min(860px,96vw);max-height:86vh;display:flex;flex-direction:column;background:#111620;border:1px solid rgba(110,203,184,0.38);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,0.65);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:700;font-size:1.02rem;color:#7ee2ce;">Key Concepts &amp; Recurring Motifs</div>
            <div id="twelve-themes-subtitle" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#9aa6bd;margin-top:2px;"></div>
          </div>
          <button type="button" id="twelve-themes-close" class="btn-card-act">Close (Esc)</button>
        </div>
        <div style="padding:10px 18px;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="twelve-themes-filter" type="search" placeholder="Filter themes, categories, or terms (e.g. Logos, Sophia, Archetype, Grace)..." style="flex:1;min-width:220px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:#eef2fa;font-size:0.88rem;">
          <select id="twelve-themes-vol" style="padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:#171d29;color:#eef2fa;font-size:0.82rem;">
            <option value="">All Volumes</option>
            <option value="I">Volume I</option>
            <option value="II">Volume II</option>
            <option value="III">Volume III</option>
          </select>
        </div>
        <div id="twelve-themes-list" style="padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;"></div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector("#twelve-themes-close").addEventListener("click", closeThemesModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeThemesModal();
    });
    modal.querySelector("#twelve-themes-filter").addEventListener("input", renderThemesList);
    modal.querySelector("#twelve-themes-vol").addEventListener("change", renderThemesList);

    return modal;
  }

  function jumpToThemePage(g, matchedTerm, entityObj, filteredPages) {
    closeThemesModal();
    if (entityObj && window.Twelve && typeof window.Twelve.setActiveEntityStep === "function") {
      const pageList = Array.isArray(filteredPages) && filteredPages.length ? filteredPages : (entityObj.pages || []);
      window.Twelve.setActiveEntityStep("theme", entityObj.name, pageList);
    }
    const qInput = document.getElementById("q");
    if (qInput && matchedTerm) {
      qInput.value = matchedTerm;
      qInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (window.Twelve && typeof window.Twelve.openPeekByGlobal === "function") {
      window.Twelve.openPeekByGlobal(Number(g));
    } else {
      const url = new URL(window.location.href);
      url.searchParams.set("p", String(g));
      window.location.href = url.toString();
    }
  }

  function renderThemesList() {
    const modal = ensureThemesModal();
    const listEl = modal.querySelector("#twelve-themes-list");
    const subEl = modal.querySelector("#twelve-themes-subtitle");
    const q = (modal.querySelector("#twelve-themes-filter").value || "").trim().toLowerCase();
    const vol = modal.querySelector("#twelve-themes-vol").value || "";

    const data = getThemesData();
    const filtered = data.themes.filter((t) => {
      if (vol && (!t.vols || !t.vols[vol])) return false;
      if (!q) return true;
      const hay = `${t.name} ${t.category || ""} ${(t.terms || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });

    const activeCount = data.themes.filter((t) => t.count > 0).length;
    subEl.textContent = `${activeCount} themes indexed across ${(data.totalPagesScanned || 0).toLocaleString()} pages`;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="color:#9aa6bd;font-size:0.88rem;padding:16px 4px;">No matching themes found. Add entries to <code>known_themes.json</code> and run <code>up12</code>.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((t) => {
      const pages = vol ? t.pages.filter((p) => p.v === vol) : t.pages;
      const pills = pages.slice(0, 36).map((p) =>
        `<button type="button" class="btn-card-act twelve-theme-page-btn" data-theme="${escHtml(t.name)}" data-g="${p.g}" data-term="${escHtml(p.m || t.name)}" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:3px 8px;">Vol ${escHtml(p.v)} p.${p.l}${p.d ? ` (${escHtml(p.d)})` : ""}</button>`
      ).join("");
      const extra = pages.length > 36 ? `<span style="font-size:0.74rem;color:#9aa6bd;align-self:center;">+${pages.length - 36} more</span>` : "";
      const termsTag = (t.terms || []).slice(0, 5).map(escHtml).join(" · ");

      return `
        <div style="border:1px solid rgba(255,255,255,0.09);border-radius:10px;padding:12px 14px;background:rgba(255,255,255,0.025);">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:0.96rem;color:#f4f7fc;">${escHtml(t.name)}</strong>
              ${t.category ? `<span style="font-size:0.74rem;color:#7ee2ce;margin-left:8px;">&middot; ${escHtml(t.category)}</span>` : ""}
            </div>
            <div style="display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#7ee2ce;">
              <span>${pages.length} ${pages.length === 1 ? "page" : "pages"} (I:${t.vols?.I || 0} &middot; II:${t.vols?.II || 0} &middot; III:${t.vols?.III || 0})</span>
              ${pages.length ? `<button type="button" class="btn-card-act twelve-theme-preview-btn" data-theme="${escHtml(t.name)}" style="font-size:0.68rem;padding:2px 8px;color:#7ee2ce;border-color:rgba(126,226,206,0.4);">Preview Passages</button>` : ""}
            </div>
          </div>
          ${termsTag ? `<div style="font-size:0.74rem;color:#9aa6bd;margin-top:4px;">Terms: ${termsTag}</div>` : ""}
          ${pages.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;">${pills}${extra}</div>` : `<div style="font-size:0.78rem;color:#7d89a0;margin-top:6px;">0 direct matches yet</div>`}
        </div>
      `;
    }).join("");

    const byName = new Map(filtered.map((item) => [item.name, item]));
    listEl.querySelectorAll(".twelve-theme-page-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.dataset.theme || "") || null;
        const pList = ent ? (vol ? ent.pages.filter((p) => p.v === vol) : ent.pages) : null;
        jumpToThemePage(btn.dataset.g, btn.dataset.term, ent, pList);
      });
    });
    listEl.querySelectorAll(".twelve-theme-preview-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.getAttribute("data-theme") || "") || null;
        if (!ent) return;
        const pList = vol ? ent.pages.filter((p) => p.v === vol) : ent.pages;
        if (window.Twelve && typeof window.Twelve.openPassagePreview === "function") {
          const activeModal = document.getElementById("twelve-themes-modal");
          if (activeModal) {
            if (typeof activeModal.close === "function" && activeModal.open) activeModal.close();
            activeModal.classList.remove("open");
            activeModal.style.display = "none";
          }
          window.Twelve.openPassagePreview({
            onClose: () => {
              if (activeModal) {
                activeModal.style.display = "";
                activeModal.classList.add("open");
                if (typeof activeModal.showModal === "function" && !activeModal.open) activeModal.showModal();
              }
            },
            title: ent.name,
            subtitle: `${pList.length} matching pages${vol ? " in Vol " + vol : " across corpus"}`,
            pages: pList,
            terms: Array.isArray(ent.terms) ? [ent.name, ...ent.terms] : [ent.name],
            onNavigate: (destG, term) => jumpToThemePage(destG, term || ent.name, ent, pList),
          });
        }
      });
    });
  }

  function openThemesModal(prefillQuery) {
    const modal = ensureThemesModal();
    const filterEl = modal.querySelector("#twelve-themes-filter");
    if (typeof prefillQuery === "string") {
      filterEl.value = prefillQuery;
    }
    renderThemesList();
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
    setTimeout(() => filterEl.focus(), 20);
  }

  function closeThemesModal() {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.style.display = "none";
    modal.setAttribute("aria-hidden", "true");
  }

  function renderPageThemeBadges(g) {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;
    let strip = document.getElementById("twelve-page-themes-strip");
    const data = getThemesData();
    const names = (data.byPage && data.byPage[String(g)]) || [];
    if (!names.length) {
      if (strip) strip.remove();
      return;
    }
    if (!strip) {
      strip = document.createElement("div");
      strip.id = "twelve-page-themes-strip";
      strip.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;align-items:center;width:100%;margin-top:4px;";
      subEl.appendChild(strip);
    }
    strip.innerHTML = `<span style="font-size:0.7rem;color:#9aa6bd;">Themes:</span>` + names.map((nm) =>
      `<button type="button" class="btn-card-act twelve-inline-theme-pill" data-theme="${escHtml(nm)}" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(110,203,184,0.42);color:#7ee2ce;">${escHtml(nm)}</button>`
    ).join("");

    strip.querySelectorAll(".twelve-inline-theme-pill").forEach((btn) => {
      btn.addEventListener("click", () => openThemesModal(btn.dataset.theme));
    });
  }

  function ensureThemeButtons() {
    if (window.__twelveConcordanceUnified) return;
    let mainBtn = document.getElementById("main-themes-btn");
    if (!mainBtn) {
      const anchor = document.getElementById("main-dict-btn") || document.getElementById("main-authors-btn");
      if (anchor && anchor.parentNode) {
        mainBtn = document.createElement("button");
        mainBtn.type = "button";
        mainBtn.id = "main-themes-btn";
        mainBtn.className = "btn-card-act";
        mainBtn.title = "Browse Key Concepts & Recurring Motifs (t)";
        mainBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
        mainBtn.textContent = "Themes (t)";
        const grp = document.getElementById("twelve-search-tools-group");
        if (grp) grp.insertBefore(mainBtn, document.getElementById("main-dict-btn") || null);
        else anchor.parentNode.insertBefore(mainBtn, anchor);
      }
    }
    if (mainBtn && !mainBtn.dataset.themesBound) {
      mainBtn.dataset.themesBound = "1";
      mainBtn.addEventListener("click", () => openThemesModal(""));
    }

    let toolsBtn = document.getElementById("peek-themes-btn");
    if (!toolsBtn) {
      const peekAnchor = document.getElementById("peek-dict-btn") || document.getElementById("peek-authors-btn");
      if (peekAnchor && peekAnchor.parentNode) {
        toolsBtn = document.createElement("button");
        toolsBtn.type = "button";
        toolsBtn.id = "peek-themes-btn";
        toolsBtn.className = "btn-card-act";
        toolsBtn.title = "Browse Key Concepts & Recurring Motifs (shortcut: t)";
        toolsBtn.textContent = "Themes (t)";
        peekAnchor.parentNode.insertBefore(toolsBtn, peekAnchor);
      }
    }
    if (toolsBtn && !toolsBtn.dataset.themesBound) {
      toolsBtn.dataset.themesBound = "1";
      toolsBtn.addEventListener("click", () => openThemesModal(""));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    ensureThemeButtons();
    setTimeout(ensureThemeButtons, 300);
  });

  window.addEventListener("twelve:pagechange", (ev) => {
    if (ev && ev.detail && ev.detail.g) {
      renderPageThemeBadges(ev.detail.g);
    }
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById(modalId);
    if (e.key === "Escape" && modal && modal.style.display === "flex") {
      e.preventDefault();
      closeThemesModal();
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      openThemesModal("");
    }
  });

  window.Twelve = window.Twelve || {};
  window.Twelve.openThemesModal = openThemesModal;
})();
