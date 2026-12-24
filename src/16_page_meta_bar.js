(function () {
  window.Twelve = window.Twelve || {};
  let _activeEntity = null;
  let _steppingEntity = false;

  function findEntityRecord(kind, name) {
    if (!name) return null;
    if (kind === "author" && window.AUTHORS_DATA && Array.isArray(window.AUTHORS_DATA.authors)) {
      return window.AUTHORS_DATA.authors.find((x) => x.name === name) || null;
    }
    if (kind === "figure" && window.FIGURES_DATA && Array.isArray(window.FIGURES_DATA.figures)) {
      return window.FIGURES_DATA.figures.find((x) => x.name === name) || null;
    }
    if (kind === "theme" && window.THEMES_DATA && Array.isArray(window.THEMES_DATA.themes)) {
      return window.THEMES_DATA.themes.find((x) => x.name === name) || null;
    }
    return null;
  }

  function setActiveEntityStep(kind, name, pages) {
    const rec = findEntityRecord(kind, name);
    const rawPages = Array.isArray(pages) && pages.length ? pages : (rec && Array.isArray(rec.pages) ? rec.pages : []);
    const entries = rawPages
      .map((p) => ({
        g: Number(p && p.g),
        v: p && p.v ? String(p.v) : "",
        l: p && p.l !== undefined ? String(p.l) : "",
        m: p && p.m ? String(p.m) : name
      }))
      .filter((p) => Number.isFinite(p.g) && p.g > 0)
      .sort((a, b) => a.g - b.g);

    if (!name || !entries.length) {
      _activeEntity = null;
    } else {
      _activeEntity = { kind, name, pages: entries };
    }
    renderEntityStepBar();
  }

  function stepActiveEntity(dir) {
    if (!_activeEntity || !_activeEntity.pages.length) return false;
    const list = _activeEntity.pages;
    const cur = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    let idx = list.findIndex((p) => p.g === cur);
    let targetEntry = null;
    if (idx >= 0) {
      const nextIdx = (idx + (dir > 0 ? 1 : -1) + list.length) % list.length;
      targetEntry = list[nextIdx];
    } else if (dir > 0) {
      targetEntry = list.find((p) => p.g > cur) || list[0];
    } else {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].g < cur) { targetEntry = list[i]; break; }
      }
      if (!targetEntry) targetEntry = list[list.length - 1];
    }
    if (!targetEntry || !targetEntry.g) return false;

    const qInput = document.getElementById("q");
    if (qInput && targetEntry.m) {
      qInput.value = targetEntry.m;
      qInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    _steppingEntity = true;
    try {
      if (window.Twelve && typeof window.Twelve.openPeekByGlobal === "function") {
        window.Twelve.openPeekByGlobal(targetEntry.g);
      } else if (typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(targetEntry.g);
      }
    } finally {
      setTimeout(() => { _steppingEntity = false; }, 60);
    }
    return true;
  }

  function renderEntityStepBar() {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;
    let bar = document.getElementById("twelve-entity-step-bar");
    if (!_activeEntity || !_activeEntity.pages.length) {
      if (bar) bar.remove();
      return;
    }
    const list = _activeEntity.pages;
    const cur = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    const idx = list.findIndex((p) => p.g === cur);
    const posLabel = idx >= 0 ? `(${idx + 1}/${list.length})` : `(0/${list.length})`;
    const kindLabel = _activeEntity.kind === "author"
      ? "Author"
      : _activeEntity.kind === "figure"
        ? "Figure"
        : "Theme";

    if (!bar) {
      bar = document.createElement("div");
      bar.id = "twelve-entity-step-bar";
      bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;width:100%;margin-bottom:4px;padding:4px 8px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);font-size:0.72rem;";
      subEl.insertBefore(bar, subEl.firstChild);
    }

    bar.innerHTML = `
      <span style="color:#f5d77f;font-weight:600;">${escHtml(kindLabel)}:</span>
      <strong style="color:#f4f7fc;">${escHtml(_activeEntity.name)}</strong>
      <button type="button" id="twelve-entity-prev-btn" class="btn-card-act" title="Previous ${escHtml(kindLabel.toLowerCase())} page (<)" style="padding:1px 6px;font-size:0.7rem;">◀</button>
      <span id="twelve-entity-pos" style="font-family:'JetBrains Mono',monospace;font-size:0.69rem;color:#cbd5e1;">${posLabel}</span>
      <button type="button" id="twelve-entity-next-btn" class="btn-card-act" title="Next ${escHtml(kindLabel.toLowerCase())} page (>)" style="padding:1px 6px;font-size:0.7rem;">▶</button>
      <button type="button" id="twelve-entity-clear-btn" class="btn-card-act" title="Exit entity step mode" style="padding:1px 6px;font-size:0.68rem;margin-left:auto;">&times;</button>
    `;

    const prevBtn = bar.querySelector("#twelve-entity-prev-btn");
    const nextBtn = bar.querySelector("#twelve-entity-next-btn");
    const clearBtn = bar.querySelector("#twelve-entity-clear-btn");
    if (prevBtn) prevBtn.addEventListener("click", (ev) => { ev.stopPropagation(); stepActiveEntity(-1); });
    if (nextBtn) nextBtn.addEventListener("click", (ev) => { ev.stopPropagation(); stepActiveEntity(1); });
    if (clearBtn) {
      clearBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        _activeEntity = null;
        renderEntityStepBar();
      });
    }
  }

  window.Twelve.setActiveEntityStep = setActiveEntityStep;
  window.Twelve.stepActiveEntity = stepActiveEntity;
  window.Twelve.getActiveEntityStep = () => _activeEntity;

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let _dayCountsCache = null;

  function normalizeDateKey(dt) {
    return String(dt || "")
      .replace(/^~\s*/, "")
      .replace(/\s*\(cont\.\)\s*$/i, "")
      .trim();
  }

  function getDayPageInfo(key, dt) {
    if (!dt || /\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/.test(dt)) return null;
    if (!_dayCountsCache && window.PAGE_META) {
      const map = new Map();
      const keys = Object.keys(window.PAGE_META).sort((a, b) => Number(a) - Number(b));
      for (const k of keys) {
        const rawDt = window.PAGE_META[k] && window.PAGE_META[k].dt;
        const norm = normalizeDateKey(rawDt);
        if (!norm || /\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/.test(norm)) continue;
        if (!map.has(norm)) map.set(norm, []);
        map.get(norm).push(k);
      }
      _dayCountsCache = map;
    }
    const norm = normalizeDateKey(dt);
    const list = (_dayCountsCache && _dayCountsCache.get(norm)) || [];
    if (!list.length) return null;
    const pos = list.indexOf(String(key)) + 1;
    return { pos, total: list.length, norm };
  }

  function formatDateWithCount(key, dt) {
    const info = getDayPageInfo(key, dt);
    if (!info) return dt;
    const suffix = info.total === 1 ? "1 page" : `p. ${info.pos}/${info.total}`;
    if (/\(cont\.\)\s*$/i.test(dt)) {
      return dt.replace(/\(cont\.\)\s*$/i, `(cont. \u00b7 ${suffix})`);
    }
    return `${dt} (${suffix})`;
  }
  window.formatDateWithCount = formatDateWithCount;

  function updateMetadataBar(g) {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;

    const key = String(g);
    const meta = (window.PAGE_META && window.PAGE_META[key]) || {};
    const authors = (window.AUTHORS_DATA && window.AUTHORS_DATA.byPage && window.AUTHORS_DATA.byPage[key]) || [];
    const figures = (window.FIGURES_DATA && window.FIGURES_DATA.byPage && window.FIGURES_DATA.byPage[key]) || [];
    const themes = (window.THEMES_DATA && window.THEMES_DATA.byPage && window.THEMES_DATA.byPage[key]) || [];
    const scriptures = meta.sc || [];
    let noteEntry = null;
    try {
      const notesMap = JSON.parse(localStorage.getItem("twelve_page_notes_v1") || "{}");
      if (notesMap && notesMap[key] && !notesMap[key].deleted && String(notesMap[key].text || "").trim()) {
        noteEntry = notesMap[key];
      }
    } catch (_e) {}

    // Replace the raw "YYYY-MM-DD to YYYY-MM-DD" text node inside #peek-sub in-place
    if (meta.dt) {
      const baseDt = formatDateWithCount(key, meta.dt);
      const extraDates = Array.isArray(meta.dts) ? meta.dts.slice(1) : [];
      const displayDt = extraDates.length ? `${baseDt} / ${extraDates.join(" / ")}` : baseDt;
      const dayInfo = getDayPageInfo(key, meta.dt);
      const countNote = dayInfo ? ` \u00b7 ${dayInfo.total} ${dayInfo.total === 1 ? "page" : "pages"} on ${dayInfo.norm}` : "";
      const walker = document.createTreeWalker(subEl, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const raw = node.nodeValue || "";
        if (/\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/.test(raw)) {
          if (!subEl.dataset.origRange) {
            subEl.dataset.origRange = raw.trim();
          }
          node.nodeValue = raw.replace(/\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/, displayDt);
          subEl.title = `${meta.ex ? "Resolved page date" : "Inferred entry date"}${countNote} (File span: ${subEl.dataset.origRange})`;
          break;
        }
      }
    }

    // Consolidate Authors, Themes, and Scripture pills into one clean row
    const oldAuthorStrip = document.getElementById("twelve-page-authors-strip");
    if (oldAuthorStrip) oldAuthorStrip.remove();
    const oldThemeStrip = document.getElementById("twelve-page-themes-strip");
    if (oldThemeStrip) oldThemeStrip.remove();

    const scBarEl = document.getElementById("peek-scripture-bar");
    const normScBar = scBarEl ? scBarEl.textContent.replace(/[\u2013\u2014]/g, "-").toLowerCase() : "";
    const visibleScriptures = normScBar
      ? scriptures.filter((ref) => !normScBar.includes(String(ref).replace(/[\u2013\u2014]/g, "-").toLowerCase()))
      : scriptures;

    let strip = document.getElementById("twelve-unified-meta-strip");
    if (!authors.length && !figures.length && !themes.length && !visibleScriptures.length && !noteEntry) {
      if (strip) strip.remove();
      return;
    }

    const inlineRow = Array.from(subEl.children).find((el) =>
      el.tagName !== "BUTTON" && el.textContent &&
      (el.textContent.trim().startsWith("Related:") || el.textContent.includes("← Back to"))
    );
    if (!strip) {
      strip = document.createElement("div");
      strip.id = "twelve-unified-meta-strip";
      strip.style.cssText = "display:inline-flex;flex-wrap:wrap;gap:5px;align-items:center;width:auto;margin-top:0;vertical-align:middle;";
    }
    if (inlineRow) {
      inlineRow.style.display = "flex";
      inlineRow.style.flexWrap = "wrap";
      inlineRow.style.alignItems = "center";
      inlineRow.style.gap = "5px";
      inlineRow.style.width = "100%";
      const rightAnchor = inlineRow.querySelector("[data-open-resonance-btn]") || inlineRow.querySelector("#peek-atlas-meta-badge");
      if (rightAnchor) {
        inlineRow.insertBefore(strip, rightAnchor);
      } else {
        inlineRow.appendChild(strip);
      }
    } else if (strip.parentElement !== subEl) {
      subEl.appendChild(strip);
    }

    const authorHtml = authors.map((nm) =>
      `<button type="button" class="btn-card-act twelve-meta-author" data-val="${escHtml(nm)}" title="Cited Author" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(212,175,55,0.45);color:#f3d98b;">✍ ${escHtml(nm)}</button>`
    ).join("");

    const visibleFigures = normScBar
      ? figures.filter((nm) => !new RegExp("\\b" + String(nm).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(normScBar))
      : figures;
    const figureHtml = visibleFigures.map((nm) => {
      const figObj = (window.FIGURES_DATA && Array.isArray(window.FIGURES_DATA.figures)) ? window.FIGURES_DATA.figures.find(x => x.name === nm) : null;
      const tip = figObj ? `${figObj.name} (${figObj.tradition}): ${figObj.epithet}` : "Mythological / Archetypal Figure";
      return `<button type="button" class="btn-card-act twelve-meta-figure" data-val="${escHtml(nm)}" title="${escHtml(tip)}" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(244,114,182,0.45);color:#f9a8d4;">✦ ${escHtml(nm)}</button>`;
    }).join("");

    const themeHtml = themes.map((nm) =>
      `<button type="button" class="btn-card-act twelve-meta-theme" data-val="${escHtml(nm)}" title="Active Theme" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(110,203,184,0.42);color:#7ee2ce;">◈ ${escHtml(nm)}</button>`
    ).join("");

    const scripHtml = visibleScriptures.map((ref) =>
      `<button type="button" class="btn-card-act twelve-meta-scrip" data-val="${escHtml(ref)}" title="Scripture Reference" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(167,139,250,0.45);color:#c4b5fd;">📖 ${escHtml(ref)}</button>`
    ).join("");

    const notePreview = noteEntry ? String(noteEntry.text || "").trim().replace(/\s+/g, " ").slice(0, 44) : "";
    const noteHtml = noteEntry
      ? `<button type="button" id="twelve-meta-note-pill" class="btn-card-act twelve-meta-note" title="${escHtml(String(noteEntry.text || "").trim())}" style="font-size:0.7rem;padding:2px 8px;border-color:rgba(250,204,21,0.55);background:rgba(250,204,21,0.12);color:#fde047;">📝 Note: ${escHtml(notePreview)}${String(noteEntry.text || "").trim().length > 44 ? "&hellip;" : ""}</button>`
      : "";

    if (noteEntry) {
      if (typeof window.togglePeekMeta === "function") {
        window.togglePeekMeta(true);
      } else {
        subEl.classList.remove("is-collapsed");
      }
    }

    strip.innerHTML = noteHtml + authorHtml + figureHtml + themeHtml + scripHtml;

    const notePillBtn = strip.querySelector(".twelve-meta-note");
    if (notePillBtn) {
      notePillBtn.addEventListener("click", () => {
        const panel = document.getElementById("page-notes-panel");
        const toggleBtn = document.getElementById("peek-notes-toggle-btn");
        if (panel && !panel.classList.contains("open") && toggleBtn) {
          toggleBtn.click();
        } else if (panel) {
          panel.classList.add("open");
          const ta = document.getElementById("page-notes-textarea");
          if (ta) ta.focus();
        }
      });
    }

    strip.querySelectorAll(".twelve-meta-figure").forEach((btn) => {
      btn.addEventListener("click", () => {
        setActiveEntityStep("figure", btn.dataset.val);
        if (window.Twelve && typeof window.Twelve.openFiguresModal === "function") {
          window.Twelve.openFiguresModal(btn.dataset.val);
        }
      });
    });

    strip.querySelectorAll(".twelve-meta-author").forEach((btn) => {
      btn.addEventListener("click", () => {
        setActiveEntityStep("author", btn.dataset.val);
        if (window.Twelve && typeof window.Twelve.openAuthorsModal === "function") {
          window.Twelve.openAuthorsModal(btn.dataset.val);
        }
      });
    });

    strip.querySelectorAll(".twelve-meta-theme").forEach((btn) => {
      btn.addEventListener("click", () => {
        setActiveEntityStep("theme", btn.dataset.val);
        if (window.Twelve && typeof window.Twelve.openThemesModal === "function") {
          window.Twelve.openThemesModal(btn.dataset.val);
        }
      });
    });

    strip.querySelectorAll(".twelve-meta-scrip").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof window.openScriptureReader === "function") {
          window.openScriptureReader(btn.dataset.val);
        }
      });
    });
  }

  window.__twelveUpdateMetadataBar = updateMetadataBar;

  window.addEventListener("twelve:pagechange", (ev) => {
    if (ev && ev.detail && ev.detail.g) {
      const pageG = Number(ev.detail.g);
      if (_activeEntity && !_steppingEntity) {
        const hasG = _activeEntity.pages.some((p) => p.g === pageG);
        if (!hasG) _activeEntity = null;
      }
      setTimeout(() => {
        updateMetadataBar(pageG);
        renderEntityStepBar();
      }, 0);
    }
  });

  window.addEventListener("twelve:noteschange", (ev) => {
    const g = (ev && ev.detail && ev.detail.g) || (window.Twelve && window.Twelve.activePeekPage);
    if (g) setTimeout(() => updateMetadataBar(g), 0);
  });

  const initP = Number(new URLSearchParams(window.location.search).get("p"));
  if (initP > 0) {
    setTimeout(() => updateMetadataBar(initP), 0);
  }
})();
