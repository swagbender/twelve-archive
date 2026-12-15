(function initCrossCorpusResonance() {
  const panel = document.getElementById("resonance-panel");
  const listEl = document.getElementById("resonance-list");
  const statusEl = document.getElementById("resonance-status");
  const closeBtn = document.getElementById("resonance-close");
  const drawer = document.getElementById("peek-drawer");

  if (!panel || !listEl) return;

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function makeSnippet(rawText) {
    const clean = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    return clean.length > 180 ? clean.slice(0, 180).trim() + "…" : clean;
  }

  function renderResonanceForPage(gNum) {
    const g = Number(gNum);
    const map = window.TWELVE_RESONANCE || {};
    const neighbors = Array.isArray(map[String(g)]) ? map[String(g)] : [];

    if (!neighbors.length) {
      if (statusEl) statusEl.textContent = "No resonant matches indexed";
      listEl.innerHTML = `<div style="padding:12px;color:var(--muted);font-size:0.8rem;">No cross-corpus resonance neighbors available for Global #${escHtml(g)}.</div>`;
      return;
    }

    if (statusEl) statusEl.textContent = `${neighbors.length} echoes across corpus`;

    listEl.innerHTML = neighbors.map(([targetG, pct, motifs]) => {
      const targetPage = (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.get(Number(targetG)))
        || (typeof PAGES !== "undefined" && Array.isArray(PAGES) ? PAGES.find((p) => Number(p.g) === Number(targetG)) : null);
      const v = targetPage ? targetPage.v : "?";
      const l = targetPage ? targetPage.l : targetG;
      const dt = (window.PAGE_META && window.PAGE_META[String(targetG)] && window.PAGE_META[String(targetG)].dt)
        || (targetPage && targetPage.d) || "";
      const snip = targetPage ? makeSnippet(targetPage.x) : "";
      const motifPills = Array.isArray(motifs) && motifs.length
        ? motifs.map((m) => `<span style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 6px;border-radius:999px;background:rgba(212,175,55,0.14);color:#f3d98b;border:1px solid rgba(212,175,55,0.28);">${escHtml(m)}</span>`).join(" ")
        : "";

      return `
        <button type="button" class="resonance-hit-card" data-target-g="${Number(targetG)}" style="display:block;width:100%;text-align:left;padding:9px 11px;border:1px solid rgba(212,175,55,0.25);border-radius:8px;background:rgba(255,255,255,0.025);cursor:pointer;color:inherit;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
            <strong style="color:#f3d98b;font-size:0.78rem;">Vol ${escHtml(v)}, p. ${escHtml(l)} <span style="color:var(--muted);font-weight:400;">(#${Number(targetG).toLocaleString()})</span></strong>
            <span style="display:inline-flex;align-items:center;gap:6px;"><span style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#7ee2ce;">${Number(pct)}% resonance${dt ? ` · ${escHtml(dt)}` : ""}</span><span role="button" tabindex="0" class="resonance-compare-btn" data-compare-g="${Number(targetG)}" style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 6px;border-radius:6px;background:rgba(126,226,206,0.14);color:#7ee2ce;border:1px solid rgba(126,226,206,0.38);">Compare &#8644;</span></span>
          </div>
          ${motifPills ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px;">${motifPills}</div>` : ""}
          ${snip ? `<div style="font-family:Georgia,serif;font-size:0.78rem;line-height:1.42;color:#cbd5e1;">“${escHtml(snip)}”</div>` : ""}
        </button>
      `;
    }).join("");

    listEl.querySelectorAll(".resonance-compare-btn").forEach((cmpBtn) => {
      cmpBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const destG = Number(cmpBtn.dataset.compareG);
        if (!Number.isFinite(destG) || destG < 1) return;
        panel.classList.remove("open");
        if (typeof window.openSynopticCompare === "function") {
          window.openSynopticCompare(destG);
        }
      });
    });

    listEl.querySelectorAll(".resonance-hit-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        const destG = Number(btn.dataset.targetG);
        if (!Number.isFinite(destG) || destG < 1) return;
        panel.classList.remove("open");
        if (typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(destG);
        } else if (typeof window.openCodexReader === "function") {
          window.openCodexReader(destG, 0);
        }
      });
    });
  }

  function ensureResonanceTriggerButton() {
    if (document.getElementById("peek-resonance-btn")) return;
    const notesBtn = document.getElementById("peek-notes-toggle-btn");
    if (!notesBtn || !notesBtn.parentElement) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-resonance-btn";
    btn.className = "btn-card-act";
    btn.style.cssText = "padding:4px 9px;font-size:0.74rem;";
    btn.textContent = "Resonance";
    btn.title = "Find conceptually resonant pages across 2021–2026";
    btn.addEventListener("click", () => {
      const opening = !panel.classList.contains("open");
      if (opening) {
        panel.classList.add("open");
        const curG = Number(window.Twelve && window.Twelve.activePeekPage);
        if (curG) renderResonanceForPage(curG);
      } else {
        panel.classList.remove("open");
      }
    });
    notesBtn.insertAdjacentElement("afterend", btn);
  }

  window.__twelveRenderResonanceForPage = renderResonanceForPage;
  ensureResonanceTriggerButton();

  const mapBtn = document.getElementById("resonance-open-map-btn");
  if (mapBtn && !mapBtn.dataset.bound) {
    mapBtn.dataset.bound = "1";
    mapBtn.addEventListener("click", () => {
      const curG = Number(window.Twelve && window.Twelve.activePeekPage);
      panel.classList.remove("open");
      if (curG >= 1 && typeof window.__twelveOpenResonanceAtPage === "function") {
        window.__twelveOpenResonanceAtPage(curG);
      }
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener("click", () => panel.classList.remove("open"));
  }

  window.addEventListener("twelve:pagechange", (ev) => {
    const g = ev && ev.detail && ev.detail.g;
    if (g && panel.classList.contains("open")) {
      renderResonanceForPage(g);
    }
  });

  if (drawer) {
    const obs = new MutationObserver(() => {
      if (!drawer.classList.contains("open")) {
        panel.classList.remove("open");
      }
    });
    obs.observe(drawer, { attributes: true, attributeFilter: ["class"] });
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !panel.classList.contains("open")) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    panel.classList.remove("open");
  }, true);
})();
