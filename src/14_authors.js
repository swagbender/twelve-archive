(function () {
  const modalId = "twelve-authors-modal";

  function getAuthorsData() {
    return (window.AUTHORS_DATA && Array.isArray(window.AUTHORS_DATA.authors))
      ? window.AUTHORS_DATA
      : { authors: [], byPage: {} };
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function ensureAuthorsModal() {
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
      <div style="width:min(860px,96vw);max-height:86vh;display:flex;flex-direction:column;background:#111620;border:1px solid rgba(212,175,55,0.38);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,0.65);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:700;font-size:1.02rem;color:#f3d98b;">Known Authors &amp; Thinkers</div>
            <div id="twelve-authors-subtitle" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#9aa6bd;margin-top:2px;"></div>
          </div>
          <button type="button" id="twelve-authors-close" class="btn-card-act">Close (Esc)</button>
        </div>
        <div style="padding:10px 18px;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="twelve-authors-filter" type="search" placeholder="Filter authors, eras, or domains (e.g. Kant, Stoic, Literature)..." style="flex:1;min-width:220px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:#eef2fa;font-size:0.88rem;">
          <select id="twelve-authors-vol" style="padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:#171d29;color:#eef2fa;font-size:0.82rem;">
            <option value="">All Volumes</option>
            <option value="I">Volume I</option>
            <option value="II">Volume II</option>
            <option value="III">Volume III</option>
          </select>
        </div>
        <div id="twelve-authors-list" style="padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;"></div>
      </div>
    `;
    document.body.appendChild(modal);

    const closeBtn = modal.querySelector("#twelve-authors-close");
    const filterEl = modal.querySelector("#twelve-authors-filter");
    const volEl = modal.querySelector("#twelve-authors-vol");

    closeBtn.addEventListener("click", closeAuthorsModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeAuthorsModal();
    });
    filterEl.addEventListener("input", renderAuthorsList);
    volEl.addEventListener("change", renderAuthorsList);

    return modal;
  }

  function jumpToAuthorPage(g, matchedTerm, entityObj, filteredPages) {
    closeAuthorsModal();
    if (entityObj && window.Twelve && typeof window.Twelve.setActiveEntityStep === "function") {
      const pageList = Array.isArray(filteredPages) && filteredPages.length ? filteredPages : (entityObj.pages || []);
      window.Twelve.setActiveEntityStep("author", entityObj.name, pageList);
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

  function renderAuthorsList() {
    const modal = ensureAuthorsModal();
    const listEl = modal.querySelector("#twelve-authors-list");
    const subEl = modal.querySelector("#twelve-authors-subtitle");
    const q = (modal.querySelector("#twelve-authors-filter").value || "").trim().toLowerCase();
    const vol = modal.querySelector("#twelve-authors-vol").value || "";

    const data = getAuthorsData();
    const filtered = data.authors.filter((a) => {
      if (vol && (!a.vols || !a.vols[vol])) return false;
      if (!q) return true;
      const hay = `${a.name} ${a.era || ""} ${a.domain || ""} ${(a.aliases || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });

    const activeCount = data.authors.filter((a) => a.count > 0).length;
    subEl.textContent = `${activeCount} cited authors indexed across ${(data.totalPagesScanned || 0).toLocaleString()} pages`;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="color:#9aa6bd;font-size:0.88rem;padding:16px 4px;">No matching authors found. Add entries to <code>known_authors.json</code> and run <code>up12</code> to index more.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((a) => {
      const pages = vol ? a.pages.filter((p) => p.v === vol) : a.pages;
      const pills = pages.slice(0, 36).map((p) =>
        `<button type="button" class="btn-card-act twelve-author-page-btn" data-author="${escHtml(a.name)}" data-g="${p.g}" data-term="${escHtml(p.m || a.name)}" style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:3px 8px;">Vol ${escHtml(p.v)} p.${p.l}${p.d ? ` (${escHtml(p.d)})` : ""}</button>`
      ).join("");
      const extra = pages.length > 36 ? `<span style="font-size:0.74rem;color:#9aa6bd;align-self:center;">+${pages.length - 36} more</span>` : "";

      return `
        <div style="border:1px solid rgba(255,255,255,0.09);border-radius:10px;padding:12px 14px;background:rgba(255,255,255,0.025);">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:0.96rem;color:#f4f7fc;">${escHtml(a.name)}</strong>
              ${a.era ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#9aa6bd;margin-left:8px;">${escHtml(a.era)}</span>` : ""}
              ${a.domain ? `<span style="font-size:0.74rem;color:#8ab4f8;margin-left:8px;">&middot; ${escHtml(a.domain)}</span>` : ""}
            </div>
            <div style="display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#f3d98b;">
              <span>${pages.length} ${pages.length === 1 ? "page" : "pages"} (I:${a.vols?.I || 0} &middot; II:${a.vols?.II || 0} &middot; III:${a.vols?.III || 0})</span>
              ${pages.length ? `<button type="button" class="btn-card-act twelve-author-preview-btn" data-author="${escHtml(a.name)}" style="font-size:0.68rem;padding:2px 8px;color:#f3d98b;border-color:rgba(212,175,55,0.4);">Preview Passages</button>` : ""}
            </div>
          </div>
          ${pages.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;">${pills}${extra}</div>` : `<div style="font-size:0.78rem;color:#7d89a0;margin-top:6px;">0 direct OCR matches yet</div>`}
        </div>
      `;
    }).join("");

    const byName = new Map(filtered.map((item) => [item.name, item]));
    listEl.querySelectorAll(".twelve-author-page-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.dataset.author || "") || null;
        const pList = ent ? (vol ? ent.pages.filter((p) => p.v === vol) : ent.pages) : null;
        jumpToAuthorPage(btn.dataset.g, btn.dataset.term, ent, pList);
      });
    });
    listEl.querySelectorAll(".twelve-author-preview-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ent = byName.get(btn.getAttribute("data-author") || "") || null;
        if (!ent) return;
        const pList = vol ? ent.pages.filter((p) => p.v === vol) : ent.pages;
        if (window.Twelve && typeof window.Twelve.openPassagePreview === "function") {
          const activeModal = document.getElementById("twelve-authors-modal");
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
            onNavigate: (destG, term) => jumpToAuthorPage(destG, term || ent.name, ent, pList),
          });
        }
      });
    });
  }

  function openAuthorsModal(prefillQuery) {
    const modal = ensureAuthorsModal();
    const filterEl = modal.querySelector("#twelve-authors-filter");
    if (typeof prefillQuery === "string") {
      filterEl.value = prefillQuery;
    }
    renderAuthorsList();
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
    setTimeout(() => filterEl.focus(), 20);
  }

  function closeAuthorsModal() {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.style.display = "none";
    modal.setAttribute("aria-hidden", "true");
  }

  function renderPageAuthorBadges(g) {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;
    let strip = document.getElementById("twelve-page-authors-strip");
    const data = getAuthorsData();
    const names = (data.byPage && data.byPage[String(g)]) || [];
    if (!names.length) {
      if (strip) strip.remove();
      return;
    }
    if (!strip) {
      strip = document.createElement("div");
      strip.id = "twelve-page-authors-strip";
      strip.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;align-items:center;width:100%;margin-top:4px;";
      subEl.appendChild(strip);
    }
    strip.innerHTML = `<span style="font-size:0.7rem;color:#9aa6bd;">Authors:</span>` + names.map((nm) =>
      `<button type="button" class="btn-card-act twelve-inline-author-pill" data-author="${escHtml(nm)}" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(212,175,55,0.4);color:#f3d98b;">${escHtml(nm)}</button>`
    ).join("");

    strip.querySelectorAll(".twelve-inline-author-pill").forEach((btn) => {
      btn.addEventListener("click", () => openAuthorsModal(btn.dataset.author));
    });
  }

  function injectSearchBarLayoutFix() {
    if (document.getElementById("twelve-search-wrap-fix")) return;
    const st = document.createElement("style");
    st.id = "twelve-search-wrap-fix";
    st.textContent = `
      .twelve-search-row-wrap {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
      }
      .twelve-search-input-box {
        flex: 1 1 260px !important;
        min-width: 200px !important;
      }
      .twelve-search-tools-group {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      @media (max-width: 680px), (pointer: coarse) {
        .kbd-hint,
        .twelve-mobile-hide-kbd {
          display: none !important;
        }
        .twelve-search-input-box {
          flex: 1 1 100% !important;
          width: 100% !important;
          min-width: 0 !important;
        }
        .twelve-search-input-box #q {
          font-size: 16px !important;
          padding-right: 12px !important;
        }
        .twelve-search-tools-group {
          width: 100%;
          justify-content: flex-start;
        }
        .twelve-search-tools-group > button {
          flex: 1 1 auto;
          text-align: center;
        }
      }
    `;
    document.head.appendChild(st);

    const qInput = document.getElementById("q");
    if (!qInput) return;

    // #q lives inside an inner .search-input-wrap, which sits inside the outer .search-input-wrap row
    const innerBox = qInput.parentElement;
    const outerRow = (innerBox && innerBox.parentElement && innerBox.parentElement.classList.contains("search-input-wrap"))
      ? innerBox.parentElement
      : innerBox;

    if (innerBox && innerBox !== outerRow) {
      innerBox.classList.add("twelve-search-input-box");
    }
    if (outerRow) {
      outerRow.classList.add("twelve-search-row-wrap");
      let grp = document.getElementById("twelve-search-tools-group");
      if (!grp) {
        grp = document.createElement("div");
        grp.id = "twelve-search-tools-group";
        grp.className = "twelve-search-tools-group";
        outerRow.appendChild(grp);
      }
      for (const id of ["main-authors-btn", "main-themes-btn", "main-dict-btn"]) {
        const b = document.getElementById(id);
        if (b && b.parentElement !== grp) {
          grp.appendChild(b);
        }
      }
    }
  }

  function ensureAuthorButtons() {
    if (window.__twelveConcordanceUnified) return;
    let mainBtn = document.getElementById("main-authors-btn");
    if (!mainBtn) {
      const mainDict = document.getElementById("main-dict-btn");
      if (mainDict && mainDict.parentNode) {
        mainBtn = document.createElement("button");
        mainBtn.type = "button";
        mainBtn.id = "main-authors-btn";
        mainBtn.className = "btn-card-act";
        mainBtn.title = "Browse Known Authors & Cited Thinkers (a)";
        mainBtn.style.cssText = "white-space:nowrap;flex-shrink:0;";
        mainBtn.textContent = "Authors (a)";
        mainDict.parentNode.insertBefore(mainBtn, mainDict);
      }
    }
    if (mainBtn && !mainBtn.dataset.authorsBound) {
      mainBtn.dataset.authorsBound = "1";
      mainBtn.addEventListener("click", () => openAuthorsModal(""));
    }

    let toolsBtn = document.getElementById("peek-authors-btn");
    if (!toolsBtn) {
      const peekDict = document.getElementById("peek-dict-btn");
      if (peekDict && peekDict.parentNode) {
        toolsBtn = document.createElement("button");
        toolsBtn.type = "button";
        toolsBtn.id = "peek-authors-btn";
        toolsBtn.className = "btn-card-act";
        toolsBtn.title = "Browse Known Authors & Cited Thinkers (shortcut: a)";
        toolsBtn.textContent = "Authors (a)";
        peekDict.parentNode.insertBefore(toolsBtn, peekDict);
      }
    }
    if (toolsBtn && !toolsBtn.dataset.authorsBound) {
      toolsBtn.dataset.authorsBound = "1";
      toolsBtn.addEventListener("click", () => openAuthorsModal(""));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    ensureAuthorButtons();
    injectSearchBarLayoutFix();
    setTimeout(() => { ensureAuthorButtons(); injectSearchBarLayoutFix(); }, 300);
  });

  window.addEventListener("twelve:pagechange", (ev) => {
    if (ev && ev.detail && ev.detail.g) {
      renderPageAuthorBadges(ev.detail.g);
    }
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById(modalId);
    if (e.key === "Escape" && modal && modal.style.display === "flex") {
      e.preventDefault();
      closeAuthorsModal();
      return;
    }
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      openAuthorsModal("");
    }
  });

  window.Twelve = window.Twelve || {};
  window.Twelve.openAuthorsModal = openAuthorsModal;
})();
