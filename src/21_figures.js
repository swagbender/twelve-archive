(function () {
  const modalId = "twelve-figures-modal";

  function getFiguresData() {
    return (window.FIGURES_DATA && Array.isArray(window.FIGURES_DATA.figures))
      ? window.FIGURES_DATA
      : { figures: [], byPage: {} };
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureFiguresModal() {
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
      <div style="width:min(880px,96vw);max-height:86vh;display:flex;flex-direction:column;background:#111620;border:1px solid rgba(244,114,182,0.42);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,0.65);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:700;font-size:1.02rem;color:#f9a8d4;">Figures &amp; Archetypes</div>
            <div id="twelve-figures-subtitle" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#9aa6bd;margin-top:2px;"></div>
          </div>
          <button type="button" id="twelve-figures-close" class="btn-card-act">Close (Esc)</button>
        </div>
        <div style="padding:10px 18px;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="twelve-figures-filter" type="search" placeholder="Filter figures, traditions, or roles (e.g. Osiris, Egyptian, Marduk, Buddha)..." style="flex:1;min-width:220px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:#eef2fa;font-size:0.88rem;">
          <select id="twelve-figures-vol" style="padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:#171d29;color:#eef2fa;font-size:0.82rem;">
            <option value="">All Volumes</option>
            <option value="I">Volume I</option>
            <option value="II">Volume II</option>
            <option value="III">Volume III</option>
          </select>
        </div>
        <div id="twelve-figures-list" style="padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;"></div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector("#twelve-figures-close").addEventListener("click", closeFiguresModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeFiguresModal();
    });
    modal.querySelector("#twelve-figures-filter").addEventListener("input", renderFiguresList);
    modal.querySelector("#twelve-figures-vol").addEventListener("change", renderFiguresList);

    return modal;
  }

  function jumpToFigurePage(g, matchedTerm, entityObj, filteredPages) {
    closeFiguresModal();
    if (entityObj && window.Twelve && typeof window.Twelve.setActiveEntityStep === "function") {
      const pageList = Array.isArray(filteredPages) && filteredPages.length ? filteredPages : (entityObj.pages || []);
      window.Twelve.setActiveEntityStep("figure", entityObj.name, pageList);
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

  function renderFiguresList() {
    const modal = ensureFiguresModal();
    const listEl = modal.querySelector("#twelve-figures-list");
    const subEl = modal.querySelector("#twelve-figures-subtitle");
    const q = (modal.querySelector("#twelve-figures-filter").value || "").trim().toLowerCase();
    const vol = modal.querySelector("#twelve-figures-vol").value || "";

    const data = getFiguresData();
    const filtered = data.figures.filter((f) => {
      if (vol && (!f.vols || !f.vols[vol])) return false;
      if (!q) return true;
      const hay = `${f.name} ${f.tradition || ""} ${f.epithet || ""} ${f.bio || ""} ${(f.aliases || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });

    if (q) {
      filtered.sort((a, b) => {
        const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2;
        const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
        return (b.count || 0) - (a.count || 0);
      });
    }

    const activeCount = data.figures.filter((f) => f.count > 0).length;
    subEl.textContent = `${activeCount} mythic & archetypal figures indexed across ${(data.totalPagesScanned || 0).toLocaleString()} pages`;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="color:#9aa6bd;font-size:0.88rem;padding:16px 4px;">No matching figures found. Add entries to <code>known_figures.json</code> and run <code>up12</code>.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((f) => {
      const pages = vol ? f.pages.filter((p) => p.v === vol) : f.pages;
      const pills = pages.slice(0, 36).map((p) =>
        `<button type="button" class="btn-card-act twelve-figure-page-btn" data-figure="${escHtml(f.name)}" data-g="${p.g}" data-term="${escHtml(p.m || f.name)}" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:3px 8px;">Vol ${escHtml(p.v)} p.${p.l}${p.d ? ` (${escHtml(p.d)})` : ""}</button>`
      ).join("");
      const extra = pages.length > 36 ? `<span style="font-size:0.74rem;color:#9aa6bd;align-self:center;">+${pages.length - 36} more</span>` : "";

      return `
        <div style="border:1px solid rgba(255,255,255,0.09);border-radius:10px;padding:12px 14px;background:rgba(255,255,255,0.025);">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:0.98rem;color:#f4f7fc;">✦ ${escHtml(f.name)}</strong>
              ${f.tradition ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#f9a8d4;margin-left:8px;padding:1px 6px;border:1px solid rgba(244,114,182,0.32);border-radius:5px;">${escHtml(f.tradition)}</span>` : ""}
              ${f.epithet ? `<span style="font-size:0.78rem;color:#cbd5e1;margin-left:8px;">${escHtml(f.epithet)}</span>` : ""}
            </div>
            <div style="display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#f9a8d4;">
              <span>${pages.length} ${pages.length === 1 ? "page" : "pages"} (I:${f.vols?.I || 0} &middot; II:${f.vols?.II || 0} &middot; III:${f.vols?.III || 0})</span>
              ${pages.length ? `<button type="button" class="btn-card-act twelve-figure-preview-btn" data-figure="${escHtml(f.name)}" style="font-size:0.68rem;padding:2px 8px;color:#f9a8d4;border-color:rgba(244,114,182,0.4);">Preview Passages</button>` : ""}
            </div>
          </div>
          ${f.bio ? `<div style="font-size:0.83rem;line-height:1.45;color:#b8c4d9;margin-top:6px;">${escHtml(f.bio)}</div>` : ""}
          ${pages.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;">${pills}${extra}</div>` : `<div style="font-size:0.78rem;color:#7d89a0;margin-top:6px;">0 direct OCR matches yet</div>`}
        </div>
      `;
    }).join("");

    const byName = new Map(filtered.map((item) => [item.name, item]));
    listEl.querySelectorAll(".twelve-figure-page-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.dataset.figure || "") || null;
        const pList = ent ? (vol ? ent.pages.filter((p) => p.v === vol) : ent.pages) : null;
        jumpToFigurePage(btn.dataset.g, btn.dataset.term, ent, pList);
      });
    });
    listEl.querySelectorAll(".twelve-figure-preview-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.getAttribute("data-figure") || "") || null;
        if (!ent) return;
        const pList = vol ? ent.pages.filter((p) => p.v === vol) : ent.pages;
        if (window.Twelve && typeof window.Twelve.openPassagePreview === "function") {
          const activeModal = document.getElementById("twelve-figures-modal");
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
            onNavigate: (destG, term) => jumpToFigurePage(destG, term || ent.name, ent, pList),
          });
        }
      });
    });
  }

  function openFiguresModal(prefillQuery) {
    const modal = ensureFiguresModal();
    const filterEl = modal.querySelector("#twelve-figures-filter");
    if (typeof prefillQuery === "string") {
      filterEl.value = prefillQuery;
    }
    renderFiguresList();
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
    setTimeout(() => filterEl.focus(), 20);
  }

  function closeFiguresModal() {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.style.display = "none";
    modal.setAttribute("aria-hidden", "true");
  }

  function ensureFigureButtons() {
    if (window.__twelveConcordanceUnified) return;
    const grp = document.getElementById("twelve-search-tools-group");
    let mainBtn = document.getElementById("main-figures-btn");
    if (!mainBtn) {
      const mainThemes = document.getElementById("main-themes-btn") || document.getElementById("main-dict-btn");
      const targetParent = grp || (mainThemes && mainThemes.parentNode);
      if (targetParent) {
        mainBtn = document.createElement("button");
        mainBtn.type = "button";
        mainBtn.id = "main-figures-btn";
        mainBtn.className = "btn-card-act";
        mainBtn.title = "Browse Mythological & Archetypal Figures (e)";
        mainBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
        mainBtn.textContent = "Figures (e)";
        if (mainThemes && mainThemes.parentNode === targetParent) {
          targetParent.insertBefore(mainBtn, mainThemes.nextSibling);
        } else {
          targetParent.appendChild(mainBtn);
        }
      }
    }
    if (mainBtn && !mainBtn.dataset.figuresBound) {
      mainBtn.dataset.figuresBound = "1";
      mainBtn.addEventListener("click", () => openFiguresModal(""));
    }

    let toolsBtn = document.getElementById("peek-figures-btn");
    if (!toolsBtn) {
      const peekThemes = document.getElementById("peek-themes-btn") || document.getElementById("peek-dict-btn");
      if (peekThemes && peekThemes.parentNode) {
        toolsBtn = document.createElement("button");
        toolsBtn.type = "button";
        toolsBtn.id = "peek-figures-btn";
        toolsBtn.className = "btn-card-act";
        toolsBtn.title = "Browse Mythological & Archetypal Figures (shortcut: e)";
        toolsBtn.textContent = "Figures (e)";
        peekThemes.parentNode.insertBefore(toolsBtn, peekThemes.nextSibling);
      }
    }
    if (toolsBtn && !toolsBtn.dataset.figuresBound) {
      toolsBtn.dataset.figuresBound = "1";
      toolsBtn.addEventListener("click", () => openFiguresModal(""));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    ensureFigureButtons();
    setTimeout(ensureFigureButtons, 350);
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById(modalId);
    if (e.key === "Escape" && modal && modal.style.display === "flex") {
      e.preventDefault();
      closeFiguresModal();
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "e") {
      e.preventDefault();
      openFiguresModal("");
    }
  });

  window.Twelve = window.Twelve || {};
  window.Twelve.openFiguresModal = openFiguresModal;
})();
