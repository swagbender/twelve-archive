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

      const fullTxt = targetPage && targetPage.x ? String(targetPage.x).trim() : "";
      const hasMore = fullTxt.length > 0;
      return `
        <div class="resonance-hit-card" data-target-g="${Number(targetG)}" style="display:block;width:100%;text-align:left;padding:9px 11px;border:1px solid rgba(212,175,55,0.25);border-radius:8px;background:rgba(255,255,255,0.025);color:inherit;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
            <strong style="color:#f3d98b;font-size:0.78rem;">Vol ${escHtml(v)}, p. ${escHtml(l)} <span style="color:var(--muted);font-weight:400;">(#${Number(targetG).toLocaleString()})</span></strong>
            <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;color:#7ee2ce;">${Number(pct)}%${dt ? ` · ${escHtml(dt)}` : ""}</span>
              ${hasMore ? `<button type="button" class="resonance-fulltext-btn" data-expanded="0" style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 6px;border-radius:6px;background:rgba(255,255,255,0.07);color:#e2e8f0;border:1px solid rgba(255,255,255,0.2);cursor:pointer;">Full Text</button>` : ""}
              <button type="button" class="resonance-compare-btn" data-compare-g="${Number(targetG)}" style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 6px;border-radius:6px;background:rgba(126,226,206,0.14);color:#7ee2ce;border:1px solid rgba(126,226,206,0.38);cursor:pointer;">Compare &#8644;</button>
              <button type="button" class="resonance-open-btn" data-open-g="${Number(targetG)}" style="font-family:'JetBrains Mono',monospace;font-size:0.66rem;padding:1px 7px;border-radius:6px;background:rgba(212,175,55,0.16);color:#f3d98b;border:1px solid rgba(212,175,55,0.38);cursor:pointer;">Open Page &rarr;</button>
            </span>
          </div>
          ${motifPills ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px;">${motifPills}</div>` : ""}
          ${snip ? `<div class="resonance-snip-body" style="font-family:Georgia,serif;font-size:0.78rem;line-height:1.42;color:#cbd5e1;">“${escHtml(snip)}”</div>` : ""}
          ${hasMore ? `<div class="resonance-full-body" style="display:none;margin-top:6px;padding:8px 10px;border-radius:6px;background:rgba(15,23,42,0.72);border:1px solid rgba(212,175,55,0.18);font-family:Georgia,serif;font-size:0.8rem;line-height:1.55;color:#f1f5f9;white-space:pre-wrap;max-height:260px;overflow-y:auto;">${escHtml(fullTxt)}</div>` : ""}
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".resonance-fulltext-btn").forEach((ftBtn) => {
      ftBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const card = ftBtn.closest(".resonance-hit-card");
        if (!card) return;
        const fullEl = card.querySelector(".resonance-full-body");
        const snipEl = card.querySelector(".resonance-snip-body");
        const expanded = ftBtn.dataset.expanded === "1";
        if (fullEl) fullEl.style.display = expanded ? "none" : "block";
        if (snipEl) snipEl.style.display = expanded ? "block" : "none";
        ftBtn.dataset.expanded = expanded ? "0" : "1";
        ftBtn.textContent = expanded ? "Full Text" : "Snippet";
      });
    });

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

    listEl.querySelectorAll(".resonance-open-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const destG = Number(btn.dataset.openG);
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

  function highlightTermsHtml(rawText, terms) {
    let html = escHtml(rawText);
    const uniq = Array.from(new Set((terms || []).map((t) => String(t || "").trim()).filter((t) => t.length >= 2)));
    uniq.sort((a, b) => b.length - a.length);
    for (const term of uniq.slice(0, 8)) {
      const safe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      html = html.replace(new RegExp(`(${safe})`, "gi"), '<mark style="background:rgba(212,175,55,0.28);color:#fef08a;padding:0 2px;border-radius:3px;">$1</mark>');
    }
    return html;
  }

  function buildExcerptAroundTerms(fullTxt, terms) {
    const clean = String(fullTxt || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    const lower = clean.toLowerCase();
    let bestIdx = -1;
    for (const t of (terms || [])) {
      const idx = lower.indexOf(String(t || "").toLowerCase());
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) bestIdx = idx;
    }
    if (bestIdx <= 60) {
      return clean.length > 260 ? clean.slice(0, 260).trim() + "…" : clean;
    }
    const start = Math.max(0, bestIdx - 80);
    const end = Math.min(clean.length, start + 260);
    return (start > 0 ? "…" : "") + clean.slice(start, end).trim() + (end < clean.length ? "…" : "");
  }

  function openPassagePreview(opts) {
    const title = String((opts && opts.title) || "Passages");
    const subtitle = String((opts && opts.subtitle) || "");
    const pages = Array.isArray(opts && opts.pages) ? opts.pages : [];
    const defaultTerms = Array.isArray(opts && opts.terms) ? opts.terms : [];
    const onNavigate = typeof (opts && opts.onNavigate) === "function" ? opts.onNavigate : null;
    const onClose = typeof (opts && opts.onClose) === "function" ? opts.onClose : null;

    let ov = document.getElementById("twelve-passage-preview-overlay");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "twelve-passage-preview-overlay";
      ov.style.cssText = "position:fixed;inset:0;z-index:100050;background:rgba(6,10,18,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:18px;";
      ov.innerHTML = `
        <div role="dialog" aria-modal="true" style="width:min(860px,96vw);max-height:88vh;display:flex;flex-direction:column;background:#0f172a;border:1px solid rgba(212,175,55,0.38);border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,0.65);overflow:hidden;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.02);">
            <div style="min-width:0;">
              <div id="twelve-pp-title" style="font-size:1.02rem;font-weight:700;color:#f3d98b;"></div>
              <div id="twelve-pp-sub" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#94a3b8;margin-top:2px;"></div>
            </div>
            <button type="button" id="twelve-pp-close" class="btn-card-act" style="padding:4px 10px;font-size:0.76rem;">Close (Esc)</button>
          </div>
          <div style="padding:10px 18px;border-bottom:1px solid rgba(255,255,255,0.07);display:flex;gap:8px;align-items:center;">
            <input type="search" id="twelve-pp-filter" placeholder="Filter passages by text, date, or page..." style="flex:1;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);border-radius:8px;padding:6px 10px;color:#f8fafc;font-size:0.82rem;" />
            <span id="twelve-pp-count" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#7ee2ce;white-space:nowrap;"></span>
          </div>
          <div id="twelve-pp-list" style="padding:14px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;"></div>
        </div>
      `;
      document.body.appendChild(ov);
      const closeOv = () => {
        ov.style.display = "none";
        if (typeof ov._onClose === "function") {
          const cb = ov._onClose;
          ov._onClose = null;
          cb();
        }
      };
      ov.querySelector("#twelve-pp-close").addEventListener("click", closeOv);
      ov.addEventListener("click", (e) => { if (e.target === ov) closeOv(); });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && ov.style.display !== "none") {
          e.preventDefault();
          e.stopPropagation();
          closeOv();
        }
      }, true);
    }

    ov.querySelector("#twelve-pp-title").textContent = title;
    ov.querySelector("#twelve-pp-sub").textContent = subtitle;
    const filterInput = ov.querySelector("#twelve-pp-filter");
    const countEl = ov.querySelector("#twelve-pp-count");
    const listBox = ov.querySelector("#twelve-pp-list");
    filterInput.value = "";

    const inReader = Boolean(drawer && drawer.classList.contains("open"));

    function renderRows(qStr) {
      const q = String(qStr || "").trim().toLowerCase();
      const rows = pages.filter((item) => {
        if (!q) return true;
        const gNum = Number(item.g);
        const rec = (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.get(gNum)) || null;
        const hay = `${item.v || ""} p.${item.l || ""} #${gNum} ${item.d || ""} ${item.m || ""} ${rec && rec.x ? rec.x : ""}`.toLowerCase();
        return hay.includes(q);
      });
      countEl.textContent = `${rows.length} ${rows.length === 1 ? "passage" : "passages"}`;
      if (!rows.length) {
        listBox.innerHTML = `<div style="padding:16px;color:#94a3b8;font-size:0.84rem;">No matching passages found.</div>`;
        return;
      }
      listBox.innerHTML = rows.slice(0, 120).map((item) => {
        const gNum = Number(item.g);
        const rec = (typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.get(gNum))
          || (typeof PAGES !== "undefined" && Array.isArray(PAGES) ? PAGES.find((p) => Number(p.g) === gNum) : null);
        const v = item.v || (rec && rec.v) || "?";
        const l = item.l || (rec && rec.l) || gNum;
        const dt = item.d || (rec && rec.d) || "";
        const terms = item.m ? [item.m, ...defaultTerms] : defaultTerms;
        const fullTxt = rec && rec.x ? String(rec.x).trim() : "";
        const excerpt = buildExcerptAroundTerms(fullTxt, terms);
        const hasMore = fullTxt.length > 0;
        return `
          <div class="twelve-pp-card" data-g="${gNum}" style="border:1px solid rgba(212,175,55,0.24);border-radius:10px;padding:10px 12px;background:rgba(255,255,255,0.025);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="color:#f3d98b;font-size:0.84rem;">Vol ${escHtml(v)}, p. ${escHtml(l)} <span style="color:#94a3b8;font-weight:400;">(#${gNum.toLocaleString()})</span></strong>
                ${dt ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#7ee2ce;">${escHtml(dt)}</span>` : ""}
                ${item.m ? `<span style="font-family:'JetBrains Mono',monospace;font-size:0.68rem;padding:1px 6px;border-radius:999px;background:rgba(212,175,55,0.14);color:#f3d98b;">${escHtml(item.m)}</span>` : ""}
              </div>
              <div style="display:inline-flex;align-items:center;gap:6px;">
                ${hasMore ? `<button type="button" class="twelve-pp-ft-btn" data-expanded="0" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;padding:2px 8px;border-radius:6px;background:rgba(255,255,255,0.07);color:#e2e8f0;border:1px solid rgba(255,255,255,0.2);cursor:pointer;">Full Text</button>` : ""}
                ${inReader ? `<button type="button" class="twelve-pp-cmp-btn" data-g="${gNum}" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;padding:2px 8px;border-radius:6px;background:rgba(126,226,206,0.14);color:#7ee2ce;border:1px solid rgba(126,226,206,0.38);cursor:pointer;">Compare &#8644;</button>` : ""}
                <button type="button" class="twelve-pp-open-btn" data-g="${gNum}" data-term="${escHtml(item.m || "")}" style="font-family:'JetBrains Mono',monospace;font-size:0.7rem;padding:2px 9px;border-radius:6px;background:rgba(212,175,55,0.18);color:#f3d98b;border:1px solid rgba(212,175,55,0.42);cursor:pointer;">Open Page &rarr;</button>
              </div>
            </div>
            ${excerpt ? `<div class="twelve-pp-snip" style="font-family:Georgia,serif;font-size:0.84rem;line-height:1.5;color:#cbd5e1;">${highlightTermsHtml(excerpt, terms)}</div>` : ""}
            ${hasMore ? `<div class="twelve-pp-full" style="display:none;padding:9px 11px;border-radius:7px;background:rgba(2,6,23,0.65);border:1px solid rgba(212,175,55,0.18);font-family:Georgia,serif;font-size:0.84rem;line-height:1.6;color:#f1f5f9;white-space:pre-wrap;max-height:320px;overflow-y:auto;">${highlightTermsHtml(fullTxt, terms)}</div>` : ""}
          </div>
        `;
      }).join("");

      listBox.querySelectorAll(".twelve-pp-ft-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const card = btn.closest(".twelve-pp-card");
          if (!card) return;
          const fullEl = card.querySelector(".twelve-pp-full");
          const snipEl = card.querySelector(".twelve-pp-snip");
          const expanded = btn.dataset.expanded === "1";
          if (fullEl) fullEl.style.display = expanded ? "none" : "block";
          if (snipEl) snipEl.style.display = expanded ? "block" : "none";
          btn.dataset.expanded = expanded ? "0" : "1";
          btn.textContent = expanded ? "Full Text" : "Snippet";
        });
      });

      listBox.querySelectorAll(".twelve-pp-cmp-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const destG = Number(btn.dataset.g);
          ov.style.display = "none";
          document.querySelectorAll(".modal-backdrop.open, [role='dialog']").forEach((el) => {
            if (!ov.contains(el)) el.classList.remove("open");
          });
          if (typeof window.openSynopticCompare === "function") {
            window.openSynopticCompare(destG);
          }
        });
      });

      listBox.querySelectorAll(".twelve-pp-open-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const destG = Number(btn.dataset.g);
          const term = btn.dataset.term || "";
          ov.style.display = "none";
          if (onNavigate) {
            onNavigate(destG, term);
          } else if (typeof window.openPeekDrawer === "function") {
            window.openPeekDrawer(destG);
          }
        });
      });
    }

    filterInput.oninput = () => renderRows(filterInput.value);
    renderRows("");
    ov._onClose = onClose;
    // Always move overlay to the very end of <body> so it stacks above non-dialog modals
    document.body.appendChild(ov);
    ov.style.display = "flex";
    setTimeout(() => filterInput.focus(), 30);
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.openPassagePreview = openPassagePreview;
})();
