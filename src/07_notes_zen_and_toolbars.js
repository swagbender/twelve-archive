(function initNotesZenAndToolbars() {
  const qEl = document.getElementById("q");
  const drawer = document.getElementById("peek-drawer");
  const closePeekBtn = document.getElementById("peek-close-btn");
  const peekBodyEl = document.getElementById("peek-body");
  const peekPrevBtn = document.getElementById("peek-prev-btn");
  const peekNextBtn = document.getElementById("peek-next-btn");
  function stepPeekPage(direction) {
    if (!(window.Twelve && window.Twelve.activePeekPage) || typeof PAGES === "undefined" || !PAGES.length) return false;
    const step = (typeof window.__twelveIsSpread === "function" && window.__twelveIsSpread()) ? 2 : 1;
    if (direction < 0) {
      if ((window.Twelve && window.Twelve.activePeekPage) <= 1) return true;
      const target = Math.max(1, (window.Twelve && window.Twelve.activePeekPage) - step);
      window.openPeekDrawer(target);
      return true;
    } else {
      if ((window.Twelve && window.Twelve.activePeekPage) >= PAGES.length) return true;
      const target = Math.min(PAGES.length, (window.Twelve && window.Twelve.activePeekPage) + step);
      window.openPeekDrawer(target);
      return true;
    }
  }

  if (peekPrevBtn) {
    peekPrevBtn.addEventListener("click", (e) => {
      if (typeof window.__twelveIsSpread === "function" && window.__twelveIsSpread() && (window.Twelve && window.Twelve.activePeekPage)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(-1);
      }
    }, true);
  }
  if (peekNextBtn) {
    peekNextBtn.addEventListener("click", (e) => {
      if (typeof window.__twelveIsSpread === "function" && window.__twelveIsSpread() && (window.Twelve && window.Twelve.activePeekPage)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(1);
      }
    }, true);
  }

  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!drawer || !drawer.classList.contains("open")) return;
    if (typeof window.__twelveIsSpread === "function" && window.__twelveIsSpread()) {
      if (e.key === "ArrowLeft") {
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(-1);
      } else if (e.key === "ArrowRight") {
        e.stopImmediatePropagation();
        e.preventDefault();
        stepPeekPage(1);
      }
    }
  }, true);

  // --- F. Direct Jump-to-Page & Mobile Touch Swipe Navigation ---
  const jumpVolEl = document.getElementById("peek-jump-vol");
  const jumpNumEl = document.getElementById("peek-jump-num");
  const jumpGoBtn = document.getElementById("peek-jump-go");

  function syncJumpControls(g) {
    if (!jumpVolEl || !jumpNumEl || typeof PAGE_BY_G === "undefined") return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;
    if (jumpVolEl) jumpVolEl.value = p.v || "I";
    if (jumpNumEl) jumpNumEl.value = String(p.l || p.g);
  }

  function executeJumpToPage() {
    if (!jumpVolEl || !jumpNumEl || typeof PAGES === "undefined" || !PAGES.length) return;
    const rawNum = Number(jumpNumEl.value);
    if (!rawNum || rawNum < 1) return;
    const targetVol = jumpVolEl.value;

    let targetPage = null;
    const num = Math.floor(rawNum);
    if (targetVol === "G") {
      targetPage = PAGE_BY_G.get(Math.min(Math.max(1, num), PAGES.length));
    } else {
      const volPages = PAGES.filter(p => p.v === targetVol);
      if (volPages.length && num > volPages.length && num <= PAGES.length) {
        targetPage = PAGE_BY_G.get(num);
      } else if (volPages.length) {
        const clampedLocal = Math.min(Math.max(1, num), volPages.length);
        targetPage = volPages.find(p => p.l === clampedLocal) || volPages[clampedLocal - 1];
      }
    }
    if (targetPage && typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(targetPage.g);
      jumpNumEl.blur();
    }
  }

  if (jumpGoBtn) jumpGoBtn.addEventListener("click", executeJumpToPage);
  if (jumpNumEl) {
    jumpNumEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        executeJumpToPage();
      }
    });
  }
  if (jumpVolEl) {
    jumpVolEl.addEventListener("change", () => {
      if (!jumpNumEl || typeof PAGES === "undefined") return;
      if (jumpVolEl.value === "G" && (window.Twelve && window.Twelve.activePeekPage)) {
        jumpNumEl.value = String((window.Twelve && window.Twelve.activePeekPage));
      } else {
        jumpNumEl.value = "1";
      }
    });
  }

  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
    syncJumpControls(e.detail && e.detail.g);
  });

  // Touch swipe left/right on #peek-body to turn pages
  if (peekBodyEl) {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    peekBodyEl.addEventListener("touchstart", (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    }, { passive: true });

    peekBodyEl.addEventListener("touchend", (e) => {
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      if (!drawer || !drawer.classList.contains("open")) return;
      const sel = window.getSelection && window.getSelection().toString();
      if (sel && sel.trim().length > 0) return;

      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = Date.now() - touchStartTime;

      if (dt < 650 && Math.abs(dx) >= 65 && Math.abs(dx) > Math.abs(dy) * 1.8) {
        if (dx < 0 && peekNextBtn && !peekNextBtn.disabled) {
          peekNextBtn.click();
        } else if (dx > 0 && peekPrevBtn && !peekPrevBtn.disabled) {
          peekPrevBtn.click();
        }
      }
    }, { passive: true });
  }

  window.Twelve?.applyViewModeLayout?.();
  window.Twelve?.renderResumeBar?.();
  window.Twelve?.applyUrlState?.();
  window.Twelve?.updateInsights?.();

  // --- G. Per-Page Margin Notes (localStorage + Markdown/JSON Export) ---
  const NOTES_KEY = "twelve_page_notes_v1";
  const notesToggleBtn = document.getElementById("peek-notes-toggle-btn");
  const notesPanel = document.getElementById("page-notes-panel");
  const notesLabel = document.getElementById("page-notes-label");
  const notesTextarea = document.getElementById("page-notes-textarea");
  const notesStatus = document.getElementById("page-notes-status");
  const notesCount = document.getElementById("page-notes-count");
  const notesExportMdBtn = document.getElementById("page-notes-export-md");
  const notesExportJsonBtn = document.getElementById("page-notes-export-json");
  const notesClearBtn = document.getElementById("page-notes-clear");

  function loadAllPageNotes() {
    try {
      const raw = JSON.parse(localStorage.getItem(NOTES_KEY) || "{}");
      return (raw && typeof raw === "object") ? raw : {};
    } catch (_e) {
      return {};
    }
  }

  function updateGlobalNotesBadge(allMap) {
    const all = allMap || loadAllPageNotes();
    const totalCount = Object.values(all).filter((it) => it && !it.deleted).length;
    if (notesCount) notesCount.textContent = `${totalCount} noted page${totalCount === 1 ? "" : "s"}`;
    const hdrNotesBtn = document.getElementById("main-notes-index-btn");
    if (hdrNotesBtn) hdrNotesBtn.textContent = `Notes (${totalCount})`;
    if (notesToggleBtn) {
      const hasDot = notesToggleBtn.textContent.includes("•");
      notesToggleBtn.textContent = `Notes (${totalCount})${hasDot ? " •" : ""}`;
    }
  }

  function saveAllPageNotes(map) {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(map));
    } catch (_e) {}
    updateGlobalNotesBadge(map);
    const activeG = window.Twelve && window.Twelve.activePeekPage;
    window.dispatchEvent(new CustomEvent("twelve:noteschange", { detail: { g: activeG } }));
  }

  function syncNotesUiForPage(g) {
    const all = loadAllPageNotes();
    const trashCutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
    let purgedExpired = false;
    for (const gk of Object.keys(all)) {
      const entry = all[gk];
      if (entry && entry.deleted && (Number(entry.ts) || 0) < trashCutoff) {
        delete all[gk];
        purgedExpired = true;
      }
    }
    if (purgedExpired) {
      if (typeof saveAllPageNotes === "function") {
        saveAllPageNotes(all);
      } else {
        localStorage.setItem("twelve_page_notes_v1", JSON.stringify(all));
      }
      if (typeof window.scheduleCloudSync === "function") window.scheduleCloudSync();
    }
    updateGlobalNotesBadge(all);
    if (typeof PAGE_BY_G === "undefined") return;
    const p = PAGE_BY_G.get(Number(g));
    if (!p) return;

    const rawEntry = all[String(p.g)];
    const entry = (rawEntry && !rawEntry.deleted) ? rawEntry : null;
    const hasNote = Boolean(entry && entry.text && entry.text.trim());
    if (notesToggleBtn) {
      const totalCount = Object.values(all).filter((it) => it && !it.deleted).length;
      notesToggleBtn.textContent = `Notes (${totalCount})${hasNote ? " •" : ""}`;
      notesToggleBtn.classList.toggle("is-starred", hasNote || (notesPanel && notesPanel.classList.contains("open")));
    }
    if (notesLabel) notesLabel.textContent = `Vol ${p.v} p. ${p.l} (Global #${p.g})`;
    if (notesTextarea) notesTextarea.value = entry ? (entry.text || "") : "";
    const thSel = document.getElementById("page-notes-thread-select");
    const thBadges = document.getElementById("page-notes-thread-badges");
    const threads = typeof loadCommonplaceThreads === "function" ? loadCommonplaceThreads() : [];
    if (thSel) {
      thSel.innerHTML = `<option value="">+ Add to Thread...</option>` +
        threads.map((t) => `<option value="${escNoteHtml(t.id)}">${escNoteHtml(t.title)}</option>`).join("") +
        `<option value="__new__">+ New Thread...</option>`;
      thSel.value = "";
    }
    if (thBadges) {
      const gNum = Number(p.g);
      const hits = threads.filter((t) => Array.isArray(t.pages) && t.pages.includes(gNum));
      thBadges.innerHTML = hits.map((t) =>
        `<span style="font-size:0.68rem;padding:2px 7px;border-radius:999px;background:rgba(212,175,55,0.16);color:#f3d98b;border:1px solid rgba(212,175,55,0.34);">🧵 ${escNoteHtml(t.title)}</span>`
      ).join("");
    }
  }

  const pageThreadSel = document.getElementById("page-notes-thread-select");
  if (pageThreadSel) {
    pageThreadSel.addEventListener("change", () => {
      const val = pageThreadSel.value;
      const gNum = Number(window.Twelve && window.Twelve.activePeekPage);
      if (!val || !Number.isFinite(gNum) || gNum < 1) {
        pageThreadSel.value = "";
        return;
      }
      if (val === "__new__") {
        const title = window.prompt("New Commonplace Thread name:");
        if (title && title.trim() && typeof saveCommonplaceThreads === "function" && typeof loadCommonplaceThreads === "function") {
          const list = loadCommonplaceThreads();
          const id = `th_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          list.unshift({ id, title: title.trim(), pages: [gNum], updatedAt: Date.now() });
          saveCommonplaceThreads(list);
          if (typeof activeThreadId !== "undefined") activeThreadId = id;
        }
      } else if (typeof assignPageToThread === "function") {
        assignPageToThread(val, gNum);
      }
      syncNotesUiForPage(gNum);
    });
  }

  if (notesTextarea) {
    notesTextarea.style.setProperty("font-size", "16px", "important");
    notesTextarea.style.setProperty("line-height", "1.5");
  }

  function resetMobileViewportZoom() {
    const vp = document.querySelector('meta[name="viewport"]');
    if (!vp) return;
    const orig = vp.getAttribute("content") || "width=device-width, initial-scale=1";
    if (!orig.includes("maximum-scale")) {
      vp.setAttribute("content", orig + ", maximum-scale=1.0");
      setTimeout(() => vp.setAttribute("content", orig), 60);
    }
  }

  function closeNotesPanel() {
    if (!notesPanel || !notesPanel.classList.contains("open")) return;
    if (notesTextarea) notesTextarea.blur();
    notesPanel.classList.remove("open");
    if ((window.Twelve && window.Twelve.activePeekPage)) syncNotesUiForPage((window.Twelve && window.Twelve.activePeekPage));
    resetMobileViewportZoom();
  }

  const closeNotesBtn = document.getElementById("page-notes-close");
  if (closeNotesBtn) {
    let closeHandled = false;
    const handleCloseNotes = (e) => {
      if (e.type === "touchend") {
        closeHandled = true;
        e.preventDefault();
      } else if (e.type === "click" && closeHandled) {
        closeHandled = false;
        return;
      }
      e.stopPropagation();
      closeNotesPanel();
    };
    closeNotesBtn.addEventListener("touchend", handleCloseNotes, { passive: false });
    closeNotesBtn.addEventListener("click", handleCloseNotes);
  }

  if (notesToggleBtn && notesPanel) {
    notesToggleBtn.addEventListener("click", () => {
      const opening = !notesPanel.classList.contains("open");
      if (opening) {
        notesPanel.classList.add("open");
        if ((window.Twelve && window.Twelve.activePeekPage)) syncNotesUiForPage((window.Twelve && window.Twelve.activePeekPage));
        const isTouchMobile = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) || window.innerWidth <= 900;
        if (notesTextarea && !isTouchMobile) notesTextarea.focus();
      } else {
        closeNotesPanel();
      }
    });
  }

  // Tap anywhere outside #page-notes-panel (and outside Tools toggle) to close on mobile/desktop
  document.addEventListener("pointerdown", (e) => {
    if (!notesPanel || !notesPanel.classList.contains("open")) return;
    if (notesPanel.contains(e.target)) return;
    if (notesToggleBtn && notesToggleBtn.contains(e.target)) return;
    const moreBtn = document.getElementById("peek-more-btn");
    const moreMenu = document.getElementById("peek-more-menu");
    if ((moreBtn && moreBtn.contains(e.target)) || (moreMenu && moreMenu.contains(e.target))) return;
    closeNotesPanel();
  }, true);

  if (notesTextarea) {
    let noteSaveTimer = null;
    notesTextarea.addEventListener("input", () => {
      if (!(window.Twelve && window.Twelve.activePeekPage) || typeof PAGE_BY_G === "undefined") return;
      const p = PAGE_BY_G.get(Number((window.Twelve && window.Twelve.activePeekPage)));
      if (!p) return;
      clearTimeout(noteSaveTimer);
      noteSaveTimer = setTimeout(() => {
        const all = loadAllPageNotes();
        const val = notesTextarea.value;
        if (val.trim()) {
          all[String(p.g)] = { g: p.g, v: p.v, l: p.l, d: p.d, text: val, ts: Date.now() };
        } else {
          const prev = all[String(p.g)];
          if (prev && !prev.deleted) {
            all[String(p.g)] = Object.assign({}, prev, { g: p.g, deleted: true, ts: Date.now() });
          }
        }
        saveAllPageNotes(all);
        if (typeof window.refreshPageMetaBar === "function") window.refreshPageMetaBar();
        if (typeof window.scheduleCloudSync === "function") window.scheduleCloudSync();
        syncNotesUiForPage(p.g);
        if (notesStatus) {
          notesStatus.textContent = "Saved";
          setTimeout(() => { if (notesStatus.textContent === "Saved") notesStatus.textContent = ""; }, 1400);
        }
      }, 200);
    });
  }

  if (notesClearBtn) {
    notesClearBtn.addEventListener("click", () => {
      if (!(window.Twelve && window.Twelve.activePeekPage)) return;
      const gKey = String(window.Twelve && window.Twelve.activePeekPage);
      const all = loadAllPageNotes();
      if (gKey in all && !(all[gKey] && all[gKey].deleted)) {
        all[gKey] = Object.assign({}, all[gKey], { g: Number(gKey), deleted: true, ts: Date.now() });
      }
      saveAllPageNotes(all);
      syncNotesUiForPage(Number(gKey));
      if (typeof window.refreshPageMetaBar === "function") window.refreshPageMetaBar();
      if (typeof window.scheduleCloudSync === "function") window.scheduleCloudSync();
      if (notesStatus) {
        notesStatus.textContent = "Cleared";
        setTimeout(() => { if (notesStatus.textContent === "Cleared") notesStatus.textContent = ""; }, 1400);
      }
    });
  }

  function downloadTextFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (notesExportMdBtn) {
    notesExportMdBtn.addEventListener("click", () => {
      const all = loadAllPageNotes();
      const allValues = Object.values(all).filter(Boolean);
    const trashItems = allValues.filter((it) => it.deleted).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const items = allValues.filter((it) => !it.deleted).sort((a, b) => Number(a.g) - Number(b.g));
      if (!items.length) {
        if (notesStatus) notesStatus.textContent = "No notes to export yet.";
        return;
      }
      const md = [
        "# Twelve Archive — Margin Notes",
        "",
        ...items.map(it =>
          `## Vol ${it.v} p. ${it.l} (Global #${it.g})${it.d ? ` — ${it.d}` : ""}\\n\\n${it.text.trim()}\\n`
        )
      ].join("\\n---\\n\\n");
      downloadTextFile("twelve-margin-notes.md", md, "text/markdown;charset=utf-8");
    });
  }

  if (notesExportJsonBtn) {
    notesExportJsonBtn.addEventListener("click", () => {
      const all = loadAllPageNotes();
      downloadTextFile("twelve-margin-notes.json", JSON.stringify(all, null, 2), "application/json;charset=utf-8");
    });
  }

  function escNoteHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const THREADS_KEY = "twelve_commonplace_threads_v1";
  let notesModalTab = "notes";
  let activeThreadId = null;

  function loadCommonplaceThreads() {
    try {
      const raw = JSON.parse(localStorage.getItem(THREADS_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (_e) {
      return [];
    }
  }

  function saveCommonplaceThreads(threads) {
    try {
      localStorage.setItem(THREADS_KEY, JSON.stringify(threads));
    } catch (_e) {}
  }

  function getPageRecordByGlobal(gNum) {
    const g = Number(gNum);
    if (!Number.isFinite(g) || g < 1) return null;
    if (typeof PAGES !== "undefined" && Array.isArray(PAGES)) {
      return PAGES.find((p) => Number(p.g) === g) || null;
    }
    return null;
  }

  function getSavedPassagesForPage(gNum) {
    try {
      const raw = JSON.parse(localStorage.getItem("twelve_saved_passages_v1") || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter((item) => Number(item && item.linkedG) === Number(gNum));
    } catch (_e) {
      return [];
    }
  }

  function formatThreadPageCitation(gNum) {
    const g = Number(gNum);
    const key = String(g);
    const notes = loadAllPageNotes();
    const note = notes[key];
    const rec = getPageRecordByGlobal(g);
    const meta = (window.PAGE_META && window.PAGE_META[key]) || {};
    const v = (note && note.v) || (rec && rec.v) || "?";
    const l = (note && note.l) || (rec && rec.l) || g;
    const metaDt = meta.dt || (note && note.d) || (rec && rec.d) || "";
    const rawAuthors = Array.isArray(meta.au)
      ? meta.au
      : (window.AUTHORS_DATA && window.AUTHORS_DATA.byPage && Array.isArray(window.AUTHORS_DATA.byPage[key]) ? window.AUTHORS_DATA.byPage[key] : []);
    const rawThemes = Array.isArray(meta.th)
      ? meta.th
      : (window.THEMES_DATA && window.THEMES_DATA.byPage && Array.isArray(window.THEMES_DATA.byPage[key]) ? window.THEMES_DATA.byPage[key] : []);
    const authors = rawAuthors.map((a) => String(a || "").replace(/\s*\([^)]*\)/g, "").trim()).filter(Boolean);
    const themes = rawThemes.map((t) => String(t || "").replace(/\s*\([^)]*\)/g, "").trim()).filter(Boolean);
    const scriptures = Array.isArray(meta.sc) ? meta.sc.map((s) => String(s || "").trim()).filter(Boolean) : [];
    const savedPassages = getSavedPassagesForPage(g);
    const snippet = rec && rec.x ? String(rec.x).replace(/\s+/g, " ").trim().slice(0, 420) : "";
    return { g, v, l, metaDt, authors, themes, scriptures, savedPassages, noteText: note ? String(note.text || "").trim() : "", snippet };
  }

  function assignPageToThread(threadId, gNum) {
    const g = Number(gNum);
    if (!threadId || !Number.isFinite(g) || g < 1) return false;
    const threads = loadCommonplaceThreads();
    const th = threads.find((t) => t.id === threadId);
    if (!th) return false;
    if (!Array.isArray(th.pages)) th.pages = [];
    if (!th.pages.includes(g)) {
      th.pages.push(g);
      th.updatedAt = Date.now();
      saveCommonplaceThreads(threads);
    }
    return true;
  }

  function exportThreadMarkdown(thread) {
    if (!thread) return;
    const pages = Array.isArray(thread.pages) ? thread.pages : [];
    const exportedOn = new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    const allAuthors = new Set();
    const allThemes = new Set();
    const allScriptures = new Set();
    const renderedEntries = pages.map((gNum, idx) => {
      const info = formatThreadPageCitation(gNum);
      info.authors.forEach((a) => allAuthors.add(a));
      info.themes.forEach((t) => allThemes.add(t));
      info.scriptures.forEach((s) => allScriptures.add(s));
      const sec = [];
      sec.push(`## ${idx + 1}. Vol ${info.v}, p. ${info.l} (Global #${info.g})${info.metaDt ? ` — ${info.metaDt}` : ""}`);
      sec.push("");
      const metaBullets = [];
      if (info.authors.length) metaBullets.push(`- **Thinkers / Authors:** ${info.authors.join(", ")}`);
      if (info.themes.length) metaBullets.push(`- **Themes:** ${info.themes.join(", ")}`);
      if (info.scriptures.length) metaBullets.push(`- **Citations:** ${info.scriptures.join("; ")}`);
      if (metaBullets.length) {
        sec.push(...metaBullets);
        sec.push("");
      }
      if (info.noteText) {
        sec.push(`**Margin Note:** ${info.noteText}`);
        sec.push("");
      }
      if (info.savedPassages.length) {
        sec.push("**Linked Canonical Passages:**");
        info.savedPassages.forEach((sp) => {
          const quote = sp.text ? ` — _"${String(sp.text).replace(/\s+/g, " ").trim()}"_` : "";
          const userNote = sp.note ? ` (Note: ${String(sp.note).trim()})` : "";
          sec.push(`- **${sp.ref || "Passage"}**${quote}${userNote}`);
        });
        sec.push("");
      }
      if (info.snippet) {
        sec.push(`> ${info.snippet}${info.snippet.length >= 420 ? "…" : ""}`);
        sec.push("");
      }
      sec.push("---");
      sec.push("");
      return sec.join("\n");
    });

    const header = [
      `# ${thread.title || "Commonplace Thread"}`,
      "",
      `_Exported from Twelve Archive on ${exportedOn} (${pages.length} passage${pages.length === 1 ? "" : "s"})_`,
      ""
    ];
    if (allAuthors.size) header.push(`- **Thread Thinkers:** ${Array.from(allAuthors).join(", ")}`);
    if (allThemes.size) header.push(`- **Thread Themes:** ${Array.from(allThemes).join(", ")}`);
    if (allScriptures.size) header.push(`- **Thread Citations:** ${Array.from(allScriptures).join("; ")}`);
    if (allAuthors.size || allThemes.size || allScriptures.size) header.push("");

    const slug = String(thread.title || "commonplace-thread").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "commonplace-thread";
    downloadTextFile(`${slug}.md`, header.concat(renderedEntries).join("\n"), "text/markdown;charset=utf-8");
  }

  function ensureNotesIndexModal() {
    let modal = document.getElementById("twelve-notes-index-modal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "twelve-notes-index-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Margin Notes and Commonplace Threads");
    modal.style.cssText = "display:none;position:fixed;inset:0;z-index:10050;background:rgba(5,7,13,0.78);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;";
    modal.innerHTML = `
      <div style="width:min(780px,96vw);max-height:88vh;display:flex;flex-direction:column;background:#111625;border:1px solid rgba(212,175,55,0.38);border-radius:14px;box-shadow:0 24px 64px rgba(0,0,0,0.65);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.08);flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:1.05rem;">📝</span>
            <strong style="color:#f3d98b;font-size:0.98rem;">Notes &amp; Commonplace Threads</strong>
            <span id="notes-modal-total" style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#94a3b8;"></span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" id="notes-tab-notes" class="btn-card-act is-starred" style="padding:4px 10px;font-size:0.76rem;">Margin Notes</button>
            <button type="button" id="notes-tab-threads" class="btn-card-act" style="padding:4px 10px;font-size:0.76rem;">Commonplace Threads</button>
            <button type="button" id="notes-modal-close" class="btn-card-act" style="padding:4px 10px;">&times; Close</button>
          </div>
        </div>
        <div id="notes-modal-search-bar" style="padding:12px 18px;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;gap:8px;align-items:center;">
          <input id="notes-modal-search" type="search" placeholder="Search notes by keyword, date, volume, or page number..." style="flex:1;background:#0b0e16;border:1px solid rgba(212,175,55,0.35);border-radius:8px;color:#f1f5f9;padding:8px 12px;font-size:0.9rem;outline:none;" />
        </div>
        <div id="notes-modal-list" style="padding:14px 18px;overflow-y:auto;display:grid;gap:10px;flex:1;"></div>
      </div>
    `;
    document.body.appendChild(modal);

    const closeModal = () => {
      modal.style.display = "none";
    };
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) closeModal();
    });
    const closeBtn = document.getElementById("notes-modal-close");
    if (closeBtn) closeBtn.addEventListener("click", closeModal);

    const tabNotes = document.getElementById("notes-tab-notes");
    const tabThreads = document.getElementById("notes-tab-threads");
    if (tabNotes) {
      tabNotes.addEventListener("click", () => {
        notesModalTab = "notes";
        const s = document.getElementById("notes-modal-search");
        renderNotesIndexList(s ? s.value : "");
      });
    }
    if (tabThreads) {
      tabThreads.addEventListener("click", () => {
        notesModalTab = "threads";
        renderNotesIndexList("");
      });
    }

    const searchInput = document.getElementById("notes-modal-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => renderNotesIndexList(searchInput.value));
      searchInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          closeModal();
        }
      });
    }
    return modal;
  }

  function syncNotesModalTabsUi() {
    const tabNotes = document.getElementById("notes-tab-notes");
    const tabThreads = document.getElementById("notes-tab-threads");
    const searchBar = document.getElementById("notes-modal-search-bar");
    const threads = loadCommonplaceThreads();
    if (tabNotes) tabNotes.classList.toggle("is-starred", notesModalTab === "notes");
    if (tabThreads) {
      tabThreads.classList.toggle("is-starred", notesModalTab === "threads");
      tabThreads.textContent = `Commonplace Threads (${threads.length})`;
    }
    if (searchBar) {
      searchBar.style.display = notesModalTab === "notes" ? "flex" : "none";
    }
  }

  function renderCommonplaceThreadsView(listEl, totalEl) {
    const threads = loadCommonplaceThreads();
    if (totalEl) {
      totalEl.textContent = `(${threads.length} thread${threads.length === 1 ? "" : "s"})`;
    }
    if (!activeThreadId || !threads.some((t) => t.id === activeThreadId)) {
      activeThreadId = threads.length ? threads[0].id : null;
    }
    const current = threads.find((t) => t.id === activeThreadId) || null;

    let bookmarks = [];
    try {
      const bmRaw = JSON.parse(localStorage.getItem("twelve_codex_bookmarks_v1") || "[]");
      if (Array.isArray(bmRaw)) bookmarks = bmRaw.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    } catch (_e) {}

    const threadChipsHtml = threads.map((t) => {
      const isSel = current && t.id === current.id;
      const cnt = Array.isArray(t.pages) ? t.pages.length : 0;
      return `<button type="button" class="btn-card-act${isSel ? " is-starred" : ""}" data-select-thread="${escNoteHtml(t.id)}" style="font-size:0.78rem;padding:5px 10px;">${escNoteHtml(t.title)} (${cnt})</button>`;
    }).join("");

    let detailHtml = "";
    if (!current) {
      detailHtml = `<div style="padding:26px 14px;text-align:center;color:#94a3b8;font-size:0.88rem;">Create your first <strong>Commonplace Thread</strong> above (e.g., <em>"Covenant &amp; Memory"</em> or <em>"Melchizedek"</em>) to group related pages and export a cited Markdown folio.</div>`;
    } else {
      const pages = Array.isArray(current.pages) ? current.pages : [];
      const bmOptions = bookmarks
        .filter((g) => !pages.includes(g))
        .map((g) => {
          const info = formatThreadPageCitation(g);
          return `<option value="${g}">Saved: Vol ${info.v}, p. ${info.l} (#${g})</option>`;
        }).join("");

      const entriesHtml = !pages.length
        ? `<div style="padding:18px 12px;text-align:center;color:#94a3b8;font-size:0.84rem;border:1px dashed rgba(212,175,55,0.25);border-radius:10px;">No pages in this thread yet. Add a saved bookmark, enter a Global page # below, or click <strong>+ Thread</strong> on any Margin Note.</div>`
        : pages.map((gNum, idx) => {
            const info = formatThreadPageCitation(gNum);
            return `
              <div style="padding:11px 14px;border:1px solid rgba(212,175,55,0.24);border-radius:10px;background:rgba(255,255,255,0.025);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                  <button type="button" class="thread-jump-page" data-g="${info.g}" style="background:none;border:none;padding:0;color:#f3d98b;font-weight:700;font-size:0.84rem;cursor:pointer;text-align:left;">
                    ${idx + 1}. Vol ${escNoteHtml(info.v)}, p. ${escNoteHtml(info.l)} <span style="color:#94a3b8;font-weight:400;">(Global #${info.g.toLocaleString()})</span> &rarr;
                  </button>
                  <div style="display:flex;align-items:center;gap:4px;">
                    <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#7ee2ce;margin-right:4px;">${escNoteHtml(info.metaDt)}</span>
                    <button type="button" class="btn-card-act" data-thread-move="-1" data-idx="${idx}" ${idx === 0 ? "disabled" : ""} style="padding:2px 6px;font-size:0.7rem;" title="Move up">&uarr;</button>
                    <button type="button" class="btn-card-act" data-thread-move="1" data-idx="${idx}" ${idx === pages.length - 1 ? "disabled" : ""} style="padding:2px 6px;font-size:0.7rem;" title="Move down">&darr;</button>
                    <button type="button" class="btn-card-act" data-thread-remove="${info.g}" style="padding:2px 7px;font-size:0.7rem;color:#fca5a5;" title="Remove from thread">&times;</button>
                  </div>
                </div>
                ${info.noteText ? `<div style="color:#e2e8f0;font-size:0.85rem;line-height:1.45;margin-bottom:5px;white-space:pre-wrap;">${escNoteHtml(info.noteText)}</div>` : ""}
                ${info.snippet ? `<div style="color:#94a3b8;font-family:Georgia,serif;font-size:0.82rem;line-height:1.45;border-left:2px solid rgba(212,175,55,0.35);padding-left:9px;">“${escNoteHtml(info.snippet)}${info.snippet.length >= 260 ? "…" : ""}”</div>` : ""}
              </div>
            `;
          }).join("");

      detailHtml = `
        <div style="padding:12px 14px;border:1px solid rgba(212,175,55,0.32);border-radius:10px;background:rgba(13,17,23,0.65);display:grid;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="color:#f3d98b;font-size:0.95rem;">🧵 ${escNoteHtml(current.title)}</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" id="thread-export-folio-btn" class="btn-card-act is-starred" style="font-size:0.75rem;padding:4px 10px;">Export Folio (.md)</button>
              <button type="button" id="thread-rename-btn" class="btn-card-act" style="font-size:0.75rem;padding:4px 9px;">Rename</button>
              <button type="button" id="thread-delete-btn" class="btn-card-act" style="font-size:0.75rem;padding:4px 9px;color:#fca5a5;">Delete</button>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <input id="thread-add-page-num" type="number" min="1" max="${(Array.isArray(PAGES) && PAGES.length) || 9610}" placeholder="Global page # (e.g. 3206)" style="width:185px;background:#0b0e16;border:1px solid rgba(212,175,55,0.32);border-radius:7px;color:#f1f5f9;padding:6px 10px;font-size:0.82rem;" />
            <button type="button" id="thread-add-page-btn" class="btn-card-act" style="font-size:0.76rem;padding:5px 10px;">+ Add Page</button>
            ${bmOptions ? `<select id="thread-add-bookmark-sel" style="background:#0b0e16;border:1px solid rgba(212,175,55,0.32);border-radius:7px;color:#f1f5f9;padding:6px 8px;font-size:0.8rem;max-width:240px;"><option value="">+ Add from Saved Bookmarks...</option>${bmOptions}</select>` : ""}
          </div>
        </div>
        <div style="display:grid;gap:9px;">${entriesHtml}</div>
      `;
    }

    listEl.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input id="new-thread-title-input" type="text" placeholder="New thread name (e.g., Covenant & Memory)..." style="flex:1;min-width:200px;background:#0b0e16;border:1px solid rgba(212,175,55,0.35);border-radius:8px;color:#f1f5f9;padding:7px 11px;font-size:0.85rem;outline:none;" />
        <button type="button" id="create-thread-btn" class="btn-card-act is-starred" style="padding:7px 12px;font-size:0.8rem;">+ New Thread</button>
      </div>
      ${threads.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">${threadChipsHtml}</div>` : ""}
      ${detailHtml}
    `;

    const createBtn = document.getElementById("create-thread-btn");
    const titleInput = document.getElementById("new-thread-title-input");
    const handleCreateThread = () => {
      const title = titleInput ? titleInput.value.trim() : "";
      if (!title) return;
      const list = loadCommonplaceThreads();
      const id = `th_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      list.unshift({ id, title, pages: [], updatedAt: Date.now() });
      saveCommonplaceThreads(list);
      activeThreadId = id;
      renderNotesIndexList("");
    };
    if (createBtn) createBtn.addEventListener("click", handleCreateThread);
    if (titleInput) {
      titleInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          handleCreateThread();
        }
      });
    }

    listEl.querySelectorAll("[data-select-thread]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeThreadId = btn.dataset.selectThread;
        renderNotesIndexList("");
      });
    });

    if (current) {
      const expBtn = document.getElementById("thread-export-folio-btn");
      if (expBtn) expBtn.addEventListener("click", () => exportThreadMarkdown(current));

      const renBtn = document.getElementById("thread-rename-btn");
      if (renBtn) {
        renBtn.addEventListener("click", () => {
          const next = window.prompt("Rename Commonplace Thread:", current.title);
          if (!next || !next.trim()) return;
          const list = loadCommonplaceThreads();
          const target = list.find((t) => t.id === current.id);
          if (target) {
            target.title = next.trim();
            target.updatedAt = Date.now();
            saveCommonplaceThreads(list);
            renderNotesIndexList("");
          }
        });
      }

      const delBtn = document.getElementById("thread-delete-btn");
      if (delBtn) {
        delBtn.addEventListener("click", () => {
          const list = loadCommonplaceThreads().filter((t) => t.id !== current.id);
          saveCommonplaceThreads(list);
          activeThreadId = list.length ? list[0].id : null;
          renderNotesIndexList("");
        });
      }

      const addPageBtn = document.getElementById("thread-add-page-btn");
      const addPageInput = document.getElementById("thread-add-page-num");
      if (addPageBtn && addPageInput) {
        addPageBtn.addEventListener("click", () => {
          const g = Number(addPageInput.value);
          if (assignPageToThread(current.id, g)) {
            renderNotesIndexList("");
          }
        });
      }

      const addBmSel = document.getElementById("thread-add-bookmark-sel");
      if (addBmSel) {
        addBmSel.addEventListener("change", () => {
          const g = Number(addBmSel.value);
          if (assignPageToThread(current.id, g)) {
            renderNotesIndexList("");
          }
        });
      }

      listEl.querySelectorAll("[data-thread-move]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.idx);
          const dir = Number(btn.dataset.threadMove);
          const list = loadCommonplaceThreads();
          const target = list.find((t) => t.id === current.id);
          if (!target || !Array.isArray(target.pages)) return;
          const swapIdx = idx + dir;
          if (swapIdx < 0 || swapIdx >= target.pages.length) return;
          const tmp = target.pages[idx];
          target.pages[idx] = target.pages[swapIdx];
          target.pages[swapIdx] = tmp;
          target.updatedAt = Date.now();
          saveCommonplaceThreads(list);
          renderNotesIndexList("");
        });
      });

      listEl.querySelectorAll("[data-thread-remove]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const g = Number(btn.dataset.threadRemove);
          const list = loadCommonplaceThreads();
          const target = list.find((t) => t.id === current.id);
          if (!target || !Array.isArray(target.pages)) return;
          target.pages = target.pages.filter((x) => Number(x) !== g);
          target.updatedAt = Date.now();
          saveCommonplaceThreads(list);
          renderNotesIndexList("");
        });
      });

      listEl.querySelectorAll(".thread-jump-page").forEach((btn) => {
        btn.addEventListener("click", () => {
          const g = Number(btn.dataset.g);
          const modal = document.getElementById("twelve-notes-index-modal");
          if (modal) modal.style.display = "none";
          window.__twelveDrawerReturnTarget = { kind: "notes" };
          if (typeof window.openCodexReader === "function") {
            window.openCodexReader(g, 0);
          } else if (typeof window.openPeekDrawer === "function") {
            window.openPeekDrawer(g);
          }
        });
      });
    }
  }

  let notesShowTrash = false;

  function renderNotesIndexList(query) {
    const listEl = document.getElementById("notes-modal-list");
    const totalEl = document.getElementById("notes-modal-total");
    if (!listEl) return;
    syncNotesModalTabsUi();
    if (notesModalTab === "threads") {
      renderCommonplaceThreadsView(listEl, totalEl);
      return;
    }

    const all = loadAllPageNotes();
    const threads = loadCommonplaceThreads();
    const allValues = Object.values(all).filter(Boolean);
    const trashItems = allValues.filter((it) => it.deleted).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const items = allValues.filter((it) => !it.deleted).sort((a, b) => Number(a.g) - Number(b.g));
    const q = String(query || "").trim().toLowerCase();

    const filtered = items.filter((it) => {
      const metaDt = (window.PAGE_META && window.PAGE_META[String(it.g)] && window.PAGE_META[String(it.g)].dt) || it.d || "";
      if (!q) return true;
      const hay = `vol ${it.v} p.${it.l} global #${it.g} ${it.g} ${metaDt} ${it.text}`.toLowerCase();
      return hay.includes(q);
    });

    if (totalEl) {
      totalEl.textContent = q ? `(${filtered.length} of ${items.length})` : `(${items.length} total)`;
    }

    const trashToggleHtml = (trashItems.length || notesShowTrash)
      ? `<div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-bottom:8px;">
           <button type="button" id="notes-trash-toggle-btn" style="background:${notesShowTrash ? "rgba(212,175,55,0.18)" : "rgba(255,255,255,0.04)"};border:1px solid ${notesShowTrash ? "rgba(212,175,55,0.5)" : "rgba(148,163,184,0.3)"};color:${notesShowTrash ? "#f3d98b" : "#94a3b8"};border-radius:6px;padding:3px 9px;font-size:0.74rem;cursor:pointer;">
             ${notesShowTrash ? "← Back to Notes (" + items.length + ")" : "Recently Deleted (" + trashItems.length + ")"}
           </button>
         </div>`
      : "";

    if (notesShowTrash) {
      if (totalEl) totalEl.textContent = `(${trashItems.length} deleted)`;
      if (!trashItems.length) {
        listEl.innerHTML = trashToggleHtml + `<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:0.88rem;">Trash is empty.</div>`;
      } else {
        listEl.innerHTML = trashToggleHtml + trashItems.map((it) => {
          const gNum = Number(it.g);
          const metaDt = (window.PAGE_META && window.PAGE_META[String(gNum)] && window.PAGE_META[String(gNum)].dt) || it.d || "";
          const label = it.v ? `Vol ${escNoteHtml(it.v)}, p. ${escNoteHtml(it.l)} <span style="color:#94a3b8;font-weight:400;">(Global #${gNum.toLocaleString()})</span>` : `Global #${gNum.toLocaleString()}`;
          const preview = String(it.text || "").trim() || "<em style='color:#64748b;'>(No text saved before deletion)</em>";
          return `
            <div class="notes-trash-card" style="padding:11px 14px;border:1px dashed rgba(248,113,113,0.35);border-radius:10px;background:rgba(248,113,113,0.04);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
                <strong style="color:#fca5a5;font-size:0.84rem;">${label}</strong>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#94a3b8;">${Math.max(1, Math.ceil(((30 * 24 * 60 * 60 * 1000) - (Date.now() - (Number(it.ts) || Date.now()))) / 86400000))}d left</span>
                  <span style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#94a3b8;">${escNoteHtml(metaDt)}</span>
                  <button type="button" class="note-restore-btn" data-g="${gNum}" style="background:rgba(126,226,206,0.12);border:1px solid rgba(126,226,206,0.4);color:#7ee2ce;border-radius:6px;padding:2px 8px;font-size:0.74rem;cursor:pointer;">Restore</button>
                </div>
              </div>
              <div style="color:#cbd5e1;font-size:0.84rem;line-height:1.45;white-space:pre-wrap;opacity:0.85;">${it.text ? escNoteHtml(String(it.text).trim()) : preview}</div>
            </div>
          `;
        }).join("");
      }
      const toggleBtn = document.getElementById("notes-trash-toggle-btn");
      if (toggleBtn) toggleBtn.addEventListener("click", () => { notesShowTrash = false; renderNotesIndexList(query); });
      listEl.querySelectorAll(".note-restore-btn").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const gKey = String(btn.dataset.g);
          const notes = loadAllPageNotes();
          if (!(gKey in notes)) return;
          notes[gKey] = Object.assign({}, notes[gKey], { deleted: false, ts: Date.now() });
          if (typeof saveAllPageNotes === "function") {
            saveAllPageNotes(notes);
          } else {
            localStorage.setItem("twelve_page_notes_v1", JSON.stringify(notes));
          }
          if (typeof window.refreshPageMetaBar === "function") window.refreshPageMetaBar();
          if (typeof window.scheduleCloudSync === "function") window.scheduleCloudSync();
          renderNotesIndexList(query);
        });
      });
      return;
    }

    if (!items.length) {
      listEl.innerHTML = trashToggleHtml + `<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:0.88rem;">No margin notes saved yet. Open any page in the Reader and click <strong>Notes</strong> to add one—or switch to <strong>Commonplace Threads</strong> above to group saved pages.</div>`;
      const toggleBtn = document.getElementById("notes-trash-toggle-btn");
      if (toggleBtn) toggleBtn.addEventListener("click", () => { notesShowTrash = true; renderNotesIndexList(query); });
      return;
    }

    if (!filtered.length) {
      listEl.innerHTML = `<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:0.88rem;">No margin notes match <strong>"${escNoteHtml(query)}"</strong>.</div>`;
      return;
    }

    listEl.innerHTML = trashToggleHtml + filtered.map((it) => {
      const gNum = Number(it.g);
      const metaDt = (window.PAGE_META && window.PAGE_META[String(gNum)] && window.PAGE_META[String(gNum)].dt) || it.d || "";
      const memberThreads = threads.filter((t) => Array.isArray(t.pages) && t.pages.includes(gNum));
      const threadBadges = memberThreads.map((t) => `<span style="font-size:0.68rem;padding:1px 6px;border-radius:999px;background:rgba(212,175,55,0.16);color:#f3d98b;border:1px solid rgba(212,175,55,0.32);">🧵 ${escNoteHtml(t.title)}</span>`).join(" ");
      const threadSelect = threads.length
        ? `<select class="note-assign-thread-sel" data-g="${gNum}" style="background:#0b0e16;border:1px solid rgba(212,175,55,0.3);border-radius:6px;color:#f3d98b;padding:2px 6px;font-size:0.72rem;"><option value="">+ Thread...</option>${threads.map((t) => `<option value="${escNoteHtml(t.id)}">${escNoteHtml(t.title)}</option>`).join("")}</select>`
        : "";
      return `
        <div class="notes-index-card" data-g="${gNum}" style="padding:11px 14px;border:1px solid rgba(212,175,55,0.24);border-radius:10px;background:rgba(255,255,255,0.025);cursor:pointer;transition:border-color 0.15s,background 0.15s;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
            <strong style="color:#f3d98b;font-size:0.84rem;">Vol ${escNoteHtml(it.v)}, p. ${escNoteHtml(it.l)} <span style="color:#94a3b8;font-weight:400;">(Global #${gNum.toLocaleString()})</span></strong>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${threadBadges}
              ${threadSelect}
              <span style="font-family:'JetBrains Mono',monospace;font-size:0.74rem;color:#7ee2ce;">${escNoteHtml(metaDt)}</span>
              <button type="button" class="note-delete-btn" data-g="${gNum}" title="Delete note" aria-label="Delete note" style="background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.35);color:#fca5a5;border-radius:6px;padding:1px 7px;font-size:0.78rem;line-height:1.25;cursor:pointer;">×</button>
            </div>
          </div>
          <div style="color:#e2e8f0;font-size:0.86rem;line-height:1.45;white-space:pre-wrap;">${escNoteHtml(String(it.text || "").trim())}</div>
        </div>
      `;
    }).join("");

    const trashToggleBtn = document.getElementById("notes-trash-toggle-btn");
    if (trashToggleBtn) {
      trashToggleBtn.addEventListener("click", () => {
        notesShowTrash = true;
        renderNotesIndexList(query);
      });
    }

    listEl.querySelectorAll(".note-assign-thread-sel").forEach((sel) => {
      sel.addEventListener("click", (ev) => ev.stopPropagation());
      sel.addEventListener("change", (ev) => {
        ev.stopPropagation();
        const tid = sel.value;
        const gNum = Number(sel.dataset.g);
        if (tid && assignPageToThread(tid, gNum)) {
          renderNotesIndexList(query);
        }
      });
    });

    listEl.querySelectorAll(".note-delete-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const gKey = String(btn.dataset.g);
        const notes = loadAllPageNotes();
        if (!(gKey in notes) || (notes[gKey] && notes[gKey].deleted)) return;
        notes[gKey] = Object.assign({}, notes[gKey], { g: Number(gKey), deleted: true, ts: Date.now() });
        if (typeof saveAllPageNotes === "function") {
          saveAllPageNotes(notes);
        } else {
          localStorage.setItem("twelve_page_notes_v1", JSON.stringify(notes));
        }
        if (typeof window.refreshPageMetaBar === "function") window.refreshPageMetaBar();
        if (typeof window.scheduleCloudSync === "function") window.scheduleCloudSync();
        renderNotesIndexList(query);
      });
    });

    listEl.querySelectorAll(".notes-index-card").forEach((card) => {
      card.addEventListener("click", () => {
        const g = Number(card.dataset.g);
        const modal = document.getElementById("twelve-notes-index-modal");
        if (modal) modal.style.display = "none";
        window.__twelveDrawerReturnTarget = { kind: "notes" };
        if (typeof window.openCodexReader === "function") {
          window.openCodexReader(g, 0);
        } else if (typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(g);
        }
      });
    });
  }

  window.openNotesIndexModal = function(initialQuery, initialTab) {
    const modal = ensureNotesIndexModal();
    if (initialTab === "threads" || initialTab === "notes") {
      notesModalTab = initialTab;
    }
    modal.style.display = "flex";
    const searchInput = document.getElementById("notes-modal-search");
    if (searchInput) {
      searchInput.value = typeof initialQuery === "string" ? initialQuery : "";
      renderNotesIndexList(searchInput.value);
      if (notesModalTab === "notes") setTimeout(() => searchInput.focus(), 20);
    } else {
      renderNotesIndexList("");
    }
  };

  const notesSearchAllBtn = document.getElementById("page-notes-search-all");
  if (notesSearchAllBtn) {
    notesSearchAllBtn.addEventListener("click", () => {
      window.openNotesIndexModal("");
    });
  }

  updateGlobalNotesBadge();

  window.addEventListener("twelve:pagechange", (e) => {
    const g = e.detail && e.detail.g;
    syncNotesUiForPage(g);
  });


  // --- I. Smart OCR Paragraph Reflow Toggle ('r') ---
  const REFLOW_KEY = "twelve_ocr_reflow_v1";
  const reflowBtn = document.getElementById("peek-reflow-btn");
  let isReflow = true;
  try {
    const savedReflow = localStorage.getItem(REFLOW_KEY);
    isReflow = savedReflow === null ? true : savedReflow === "1";
  } catch (_e) {}

  function reflowOcrText(raw) {
    if (!raw) return "";
    const blocks = String(raw).replace(/\r\n?/g, "\n").split(/\n{2,}/);
    return blocks.map(block => {
      const lines = block.split("\n").map(l => l.trim()).filter(Boolean);
      if (lines.length <= 1) return lines.join("");
      let out = lines[0];
      for (let i = 1; i < lines.length; i++) {
        const prev = lines[i - 1];
        const cur = lines[i];
        const startsNewItem = /^([•\-*\u2022\u2023\u25E6]|\d+[.)]|\(?[a-zA-Z]\)|[IVXLCDM]+\.|—|–)/.test(cur);
        const prevIsShortCitation = prev.length < 42 && /[.!?:”"']$/.test(prev) && /^[A-Z0-9•\-—–"'(]/.test(cur);
        const curIsAttribution = /^[-–—]\s*[A-Z0-9]/.test(cur);
        if (startsNewItem || prevIsShortCitation || curIsAttribution) {
          out += "\n" + cur;
        } else if (/[a-zA-Z]-$/.test(out) && /^[a-z]/.test(cur)) {
          out = out.slice(0, -1) + cur;
        } else {
          out += " " + cur;
        }
      }
      return out;
    }).join("\n\n");
  }

  window.formatOcrForDisplay = function(raw) {
    return isReflow ? reflowOcrText(raw) : raw;
  };

  function rerenderActivePageForReflow() {
    const activeG = window.Twelve && window.Twelve.activePeekPage;
    const drawerEl = document.getElementById("peek-drawer");
    if (activeG && drawerEl && drawerEl.classList.contains("open") && typeof window.openPeekDrawer === "function") {
      window.__twelveSuppressPush = true;
      try { window.openPeekDrawer(activeG); } finally { window.__twelveSuppressPush = false; }
    }
  }

  function updateReflowBtn() {
    if (!reflowBtn) return;
    reflowBtn.textContent = isReflow ? "Reflow: On" : "Reflow";
    reflowBtn.classList.toggle("is-starred", isReflow);
  }
  updateReflowBtn();
  // Re-apply reflow immediately if a page already opened before 07_notes_zen_and_toolbars.js loaded
  if (isReflow) {
    setTimeout(rerenderActivePageForReflow, 0);
  }

  if (reflowBtn) {
    reflowBtn.addEventListener("click", () => {
      isReflow = !isReflow;
      try { localStorage.setItem(REFLOW_KEY, isReflow ? "1" : "0"); } catch (_e) {}
      updateReflowBtn();
      rerenderActivePageForReflow();
    });
  }


  // --- J. Explicit Zen Mode ('z') & Keyboard Shortcut Cheatsheet ('?') ---
  const ZEN_KEY = "twelve_peek_zen_v1";
  const zenBtn = document.getElementById("peek-zen-btn");
  let isZenMode = false;
  try { isZenMode = localStorage.getItem(ZEN_KEY) === "1"; } catch (_e) {}

  const zenExitPill = document.createElement("button");
  zenExitPill.type = "button";
  zenExitPill.className = "zen-exit-pill";
  zenExitPill.textContent = "Exit Zen (z)";
  zenExitPill.style.transition = "opacity 0.45s ease";
  document.body.appendChild(zenExitPill);

  const zenInfoPill = document.createElement("button");
  zenInfoPill.id = "zen-info-pill";
  zenInfoPill.type = "button";
  zenInfoPill.className = "zen-exit-pill";
  zenInfoPill.textContent = "Info (v)";
  zenInfoPill.title = "Toggle page info & related pages (shortcut: v)";
  zenInfoPill.style.right = "118px";
  zenInfoPill.style.transition = "opacity 0.45s ease, background 0.2s ease, border-color 0.2s ease";
  document.body.appendChild(zenInfoPill);

  let zenPillFadeTimer = null;
  window.__twelveClearZenPillTimer = () => clearTimeout(zenPillFadeTimer);
  function syncZenInfoPillState(active) {
    zenInfoPill.textContent = active ? "Info: On" : "Info (v)";
    zenInfoPill.style.background = active ? "rgba(212, 175, 55, 0.22)" : "rgba(22, 27, 34, 0.88)";
    zenInfoPill.style.borderColor = active ? "rgba(212, 175, 55, 0.85)" : "rgba(212, 175, 55, 0.45)";
  }
  function nudgeZenExitPill() {
    const drawerOpen = drawer && drawer.classList.contains("open");
    if (!isZenMode || !drawerOpen) {
      clearTimeout(zenPillFadeTimer);
      [zenExitPill, zenInfoPill].forEach((pill) => {
        pill.style.display = "none";
        pill.style.opacity = "0";
        pill.style.pointerEvents = "none";
      });
      return;
    }
    [zenExitPill, zenInfoPill].forEach((pill) => {
      pill.style.display = "inline-block";
      pill.style.opacity = "1";
      pill.style.pointerEvents = "auto";
    });
    clearTimeout(zenPillFadeTimer);
    zenPillFadeTimer = setTimeout(() => {
      [zenExitPill, zenInfoPill].forEach((pill) => {
        pill.style.opacity = "0";
        pill.style.pointerEvents = "none";
      });
    }, 2500);
  }

  function handleZenEdgeReveal(clientY, target) {
    if (!isZenMode || !drawer || !drawer.classList.contains("open")) return;
    if (clientY <= 64 || clientY >= (window.innerHeight - 64)) {
      nudgeZenExitPill();
    }
  }
  document.addEventListener("mousemove", (e) => handleZenEdgeReveal(e.clientY, e.target), { passive: true });
  document.addEventListener("touchstart", (e) => {
    const t = e.touches && e.touches[0];
    if (t) handleZenEdgeReveal(t.clientY, e.target);
  }, { passive: true });
  [zenExitPill, zenInfoPill].forEach((pill) => {
    pill.addEventListener("mouseenter", () => clearTimeout(zenPillFadeTimer));
    pill.addEventListener("mouseleave", () => nudgeZenExitPill());
  });
  zenInfoPill.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const subEl = document.getElementById("peek-sub");
    const currentlyShown = Boolean(subEl && (subEl.dataset.zenActive === "1" || zenMetaPinned));
    if (currentlyShown) {
      zenMetaPinned = false;
      setZenMetaPeek(false, false);
    } else {
      setZenMetaPeek(true, true);
    }
    nudgeZenExitPill();
  });

  window.Twelve = window.Twelve || {};
  window.Twelve.syncZenUi = syncZenUi;
  function syncZenUi(showHud) {
    const drawerOpen = drawer && drawer.classList.contains("open");
    if (drawer) drawer.classList.toggle("is-zen", isZenMode);
    if (zenBtn) {
      zenBtn.textContent = isZenMode ? "Zen: On" : "Zen";
      zenBtn.classList.toggle("is-starred", isZenMode);
    }
    if (!isZenMode || !drawerOpen) {
      nudgeZenExitPill();
    } else if (showHud) {
      nudgeZenExitPill();
    }
    if (typeof setZenMetaPeek === "function") setZenMetaPeek(false, false);
    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
      window.__twelveSyncFloatingToolbarVisibility();
    }
  }

  window.toggleZenMode = function(forceVal) {
    isZenMode = typeof forceVal === "boolean" ? forceVal : !isZenMode;
    try { localStorage.setItem(ZEN_KEY, isZenMode ? "1" : "0"); } catch (_e) {}
    syncZenUi(true);
    if ((window.Twelve && window.Twelve.activePeekPage) && typeof renderPdfScanForPage === "function") {
      renderPdfScanForPage((window.Twelve && window.Twelve.activePeekPage));
    }
  };

  if (zenBtn) {
    zenBtn.addEventListener("click", () => window.toggleZenMode());
  }
  zenExitPill.addEventListener("click", () => window.toggleZenMode(false));

  window.addEventListener("twelve:beforepagechange", () => {
    if (document.getElementById("q") && document.activeElement === qEl) {
      qEl.blur();
    }
  });
  window.addEventListener("twelve:pagechange", () => {
    syncZenUi();
  });
  if (document.getElementById("peek-close-btn")) {
    closePeekBtn.addEventListener("click", () => { zenExitPill.style.display = "none"; });
  }
  const peekBackdropEl = document.getElementById("peek-backdrop");
  if (peekBackdropEl) {
    peekBackdropEl.addEventListener("click", () => { zenExitPill.style.display = "none"; });
  }

  const scBackdrop = document.createElement("div");
  scBackdrop.id = "twelve-shortcut-modal";
  scBackdrop.className = "shortcut-modal-backdrop";
  scBackdrop.style.cssText = "align-items:center;overflow-y:auto;padding:14px;";
  scBackdrop.innerHTML = `
    <div class="shortcut-modal" role="dialog" aria-modal="true" aria-label="Keyboard Shortcuts" style="width:min(820px,95vw);max-height:calc(100vh - 28px);overflow-y:auto;padding:12px 16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="font-size:0.92rem;color:#f5d77f;">Twelve Reader Shortcuts</strong>
        <button type="button" id="twelve-sc-close" class="btn-card-act">&times; Close</button>
      </div>
      <div class="shortcut-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:4px 16px;align-items:center;font-size:0.77rem;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">&#8984;K / Ctrl+K</span><span>Open Command Palette (jump to pages &amp; tools)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">0</span><span>Return to home search page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">/</span><span>Focus search box</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">o</span><span>Open / resume Codex Reader</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">g</span><span>Go to page number (jump input)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">y</span><span>Recent pages &amp; saved bookmarks menu</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">.</span><span>Set current volume reading place</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">&larr; / &rarr;</span><span>Previous / next page (steps by 2 in Spread)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">[ / ]</span><span>Previous / next yellow-highlighted page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">{ / }</span><span>Previous / next scripture-cited page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">&lt; / &gt;</span><span>Previous / next active Author, Figure, or Theme page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">z</span><span>Toggle Zen reading mode (hide toolbars)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">v</span><span>Peek metadata &amp; scripture verses in Zen Mode</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">m</span><span>Cycle view mode (OCR / PDF / Split)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">s</span><span>Toggle 1-Page / 2-Page Spread</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">c</span><span>Switch Page Flip vs. Continuous Scroll</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">r</span><span>Reflow ragged OCR line breaks</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">w</span><span>Fit PDF scan width to pane</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">+ / -</span><span>Zoom PDF scan in / out (adjust %)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">Alt+= / Alt+-</span><span>Increase / decrease OCR text size (Alt+0 resets)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">; / &apos;</span><span>Set or clear anchor / jump back to anchored page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">i</span><span>Toggle page Info / metadata bar</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">p</span><span>Cycle scan filter (Normal / Dark / Crisp)</span></div>
        <div class="scribe-only" style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">f</span><span>Fix highlighted OCR text</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">n</span><span>Toggle margin notes for page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">h</span><span>Clear / restore search highlights on page</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">a / t / e</span><span>Open Concordance (Authors, Themes &amp; Figures)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">l</span><span>Open Concept Lineage map</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">x</span><span>Open Visual Atlas (diagrams, tables &amp; outlines)</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">b</span><span>Open Bible &amp; Quran Reader / Verse Lookup</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">d</span><span>Open Dictionary / Double-click any word to define</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">u</span><span>Open Changelog / What&rsquo;s New updates</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">?</span><span>Toggle this shortcut guide</span></div>
        <div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="shortcut-kbd">Esc</span><span>Close modal / exit Zen / close Fix OCR / close reader</span></div>
      </div>
    </div>
  `;
  document.body.appendChild(scBackdrop);

  // --- L. Return to Home Search Page ('0') ---
  window.goToHomeSearchPage = function() {
    if (!(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) && location.hostname === "read.twelvearchive.org") {
      location.href = "https://twelvearchive.org/";
      return;
    }
    if (document.body) {
      document.body.classList.remove("is-zen", "has-quick-peek");
    }
    const backdrop = document.getElementById("peek-backdrop");
    if (backdrop) backdrop.classList.remove("open");

    const drawer = document.getElementById("peek-drawer");
    if (drawer) {
      if (drawer.classList.contains("open")) {
        const closeBtn = document.getElementById("peek-close");
        if (closeBtn) closeBtn.click();
      }
      drawer.classList.remove("open", "is-fullpage", "is-zen", "is-quick-peek", "is-reader-mode");
      drawer.setAttribute("aria-hidden", "true");
    }
    if (backdrop) backdrop.classList.remove("open");

    document.querySelectorAll(".shortcut-modal-backdrop.open").forEach(el => {
      el.classList.remove("open");
    });

    [
      "twelve-figures-modal",
      "twelve-atlas-modal",
      "twelve-lineage-modal",
      "twelve-dict-modal",
      "twelve-scripture-reader",
      "twelve-goto-modal",
      "twelve-enigram-modal",
      "twelve-authors-modal",
      "twelve-themes-modal",
      "twelve-arc-modal",
      "twelve-changelog-modal",
      "twelve-shortcut-modal"
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.classList.remove("open");
        if (el.style && el.style.display && el.style.display !== "none" && !el.classList.contains("shortcut-modal-backdrop")) {
          el.style.display = "none";
        }
      }
    });

    if (typeof window.__twelveSyncFloatingToolbarVisibility === "function") {
      window.__twelveSyncFloatingToolbarVisibility();
    }
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    if (window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (e.key === "0" || e.code === "Digit0") {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.goToHomeSearchPage();
    }
  }, true);

  window.toggleShortcutModal = function(forceVal) {
    const next = typeof forceVal === "boolean" ? forceVal : !scBackdrop.classList.contains("open");
    scBackdrop.classList.toggle("open", next);
  };
  scBackdrop.addEventListener("click", (e) => {
    if (e.target === scBackdrop || e.target.id === "twelve-sc-close") {
      scBackdrop.classList.remove("open");
    }
  });


  // --- K. Highlight Toggle ('h') & Reliable '?' Shortcut Button ---
  window.__twelveSuppressHighlight = false;
  const clearHlBtn = document.getElementById("peek-clear-hl-btn");
  const shortcutsBtn = document.getElementById("peek-shortcuts-btn");

  if (document.getElementById("q")) {
    qEl.addEventListener("input", () => { window.__twelveSuppressHighlight = false; });
    qEl.addEventListener("change", () => { window.__twelveSuppressHighlight = false; });
  }

  function syncClearHlBtn() {
    if (!clearHlBtn) return;
    const urlQ = new URLSearchParams(window.location.search).get("q") || "";
    const activeQ = ((qEl && qEl.value) || urlQ).trim();
    const hasMarks = Boolean(document.querySelector(".peek-body mark"));
    const hasQuery = activeQ.length >= 2 || hasMarks;
    clearHlBtn.style.display = hasQuery ? "inline-block" : "none";
    clearHlBtn.textContent = window.__twelveSuppressHighlight ? "Show Highlights" : "Clear Highlights";
    clearHlBtn.classList.toggle("is-starred", !window.__twelveSuppressHighlight);
  }
  syncClearHlBtn();

  if (clearHlBtn) {
    clearHlBtn.addEventListener("click", () => {
      window.__twelveSuppressHighlight = !window.__twelveSuppressHighlight;
      syncClearHlBtn();
      if ((window.Twelve && window.Twelve.activePeekPage) && typeof window.openPeekDrawer === "function") {
        window.__twelveSuppressPush = true;
        try { window.openPeekDrawer((window.Twelve && window.Twelve.activePeekPage)); } finally { window.__twelveSuppressPush = false; }
      }
    });
  }

  if (shortcutsBtn) {
    shortcutsBtn.addEventListener("click", () => {
      if (window.toggleShortcutModal) window.toggleShortcutModal();
    });
  }

  // Capture-phase listener so '?' works even if an earlier handler checks shiftKey
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "?" || (e.code === "Slash" && e.shiftKey))) {
      if (window.toggleShortcutModal) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.toggleShortcutModal();
      }
    }
  }, true);

  window.addEventListener("twelve:pagechange", () => {
    syncClearHlBtn();
  });


  // --- L. Floating Go-to-Page Modal ('g') ---
  const gotoBackdrop = document.createElement("div");
  gotoBackdrop.id = "twelve-goto-modal";
  gotoBackdrop.className = "shortcut-modal-backdrop";
  gotoBackdrop.innerHTML = `
    <div class="shortcut-modal" role="dialog" aria-modal="true" aria-label="Go to Page" style="max-width:340px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <strong style="font-size:0.92rem;color:#f5d77f;">Go to Page or Date</strong>
        <button type="button" id="twelve-goto-close" class="btn-card-act">&times;</button>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <select id="twelve-goto-vol" style="background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:6px 8px;font-family:'JetBrains Mono',monospace;font-size:0.82rem;">
          <option value="I">Vol I</option>
          <option value="II">Vol II</option>
          <option value="III">Vol III</option>
          <option value="G">Global</option>
          <option value="D">Date</option>
        </select>
        <input type="text" id="twelve-goto-num" placeholder="Page # or Date (2024-03-15, Sep 12 2021)" style="flex:1;min-width:0;background:rgba(255,255,255,0.08);border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:6px 10px;font-family:'JetBrains Mono',monospace;font-size:0.84rem;" />
        <button type="button" id="twelve-goto-submit" class="btn-card-act is-starred" style="padding:6px 12px;">Go</button>
      </div>
      <div id="twelve-goto-preview" style="margin-top:6px;font-family:'JetBrains Mono',monospace;font-size:0.72rem;color:#7ee2ce;min-height:1.1em;"></div>
      <div style="margin-top:4px;font-size:0.72rem;color:#a8a29e;">Enter a page # or date (e.g. 2024-03-15, Sep 12 2021) &bull; Esc to cancel</div>
    </div>
  `;
  document.body.appendChild(gotoBackdrop);

  const gotoVolInput = document.getElementById("twelve-goto-vol");
  const gotoNumInput = document.getElementById("twelve-goto-num");
  const gotoSubmitBtn = document.getElementById("twelve-goto-submit");

  function closeGotoModal() {
    gotoBackdrop.classList.remove("open");
  }

  const gotoPreviewEl = document.getElementById("twelve-goto-preview");

  function resolveGotoInputTarget() {
    if (!gotoVolInput || !gotoNumInput || typeof PAGES === "undefined" || !PAGES.length) return null;
    const rawStr = String(gotoNumInput.value || "").trim();
    if (!rawStr) return null;
    const targetVol = gotoVolInput.value;

    // Explicit Date mode OR non-numeric date input
    if (targetVol === "D" || !/^\d+$/.test(rawStr)) {
      if (window.Twelve && typeof window.Twelve.resolveDateToPage === "function") {
        const dHit = window.Twelve.resolveDateToPage(rawStr);
        if (dHit && dHit.firstG) {
          const pg = PAGE_BY_G.get(dHit.firstG) || null;
          return pg ? { page: pg, note: `${dHit.exactDateMatch ? "" : "Nearest: "}${dHit.display} · Vol ${pg.v} p. ${pg.l} (#${pg.g}, ${dHit.count}p)` } : null;
        }
      }
      return null;
    }

    const rawNum = Number(rawStr);
    if (!rawNum || rawNum < 1) return null;
    let targetPage = null;
    const num = Math.floor(rawNum);
    if (targetVol === "G") {
      targetPage = PAGE_BY_G.get(Math.min(Math.max(1, num), PAGES.length));
    } else {
      const volPages = PAGES.filter(p => (p.v || "I") === targetVol);
      if (volPages.length && num > volPages.length && num <= PAGES.length) {
        targetPage = PAGE_BY_G.get(num);
      } else if (volPages.length) {
        const clampedLocal = Math.min(Math.max(1, num), volPages.length);
        targetPage = volPages.find(p => p.l === clampedLocal) || volPages[clampedLocal - 1];
      }
    }
    if (!targetPage) return null;
    const dt = (window.PAGE_META && window.PAGE_META[String(targetPage.g)] && window.PAGE_META[String(targetPage.g)].dt) || targetPage.d || "";
    return { page: targetPage, note: `Vol ${targetPage.v} p. ${targetPage.l} (#${targetPage.g})${dt ? " · " + dt : ""}` };
  }

  function updateGotoPreview() {
    if (!gotoPreviewEl) return;
    const res = resolveGotoInputTarget();
    gotoPreviewEl.textContent = res ? `→ ${res.note}` : "";
  }

  if (gotoNumInput) gotoNumInput.addEventListener("input", updateGotoPreview);
  if (gotoVolInput) {
    gotoVolInput.addEventListener("change", () => {
      if (gotoVolInput.value === "D") {
        gotoNumInput.type = "date";
        gotoNumInput.min = "2021-05-02";
        gotoNumInput.max = "2026-10-30";
      } else {
        gotoNumInput.type = "text";
        gotoNumInput.removeAttribute("min");
        gotoNumInput.removeAttribute("max");
      }
      updateGotoPreview();
    });
  }

  function submitGotoModal() {
    const res = resolveGotoInputTarget();
    if (!res || !res.page) return;
    closeGotoModal();
    if (typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(res.page.g);
    }
  }

  window.openGotoModal = function() {
    if ((window.Twelve && window.Twelve.PAGE_BY_G) && (window.Twelve && window.Twelve.activePeekPage)) {
      const cur = PAGE_BY_G.get(Number((window.Twelve && window.Twelve.activePeekPage)));
      if (cur && gotoVolInput && gotoNumInput) {
        gotoVolInput.value = cur.v || "I";
        gotoNumInput.value = String(cur.l || cur.g);
      }
    }
    gotoBackdrop.classList.add("open");
    if (gotoNumInput) {
      gotoNumInput.focus();
      gotoNumInput.select();
    }
  };

  gotoBackdrop.addEventListener("click", (e) => {
    if (e.target === gotoBackdrop || e.target.id === "twelve-goto-close") closeGotoModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && gotoBackdrop.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeGotoModal();
    }
  }, true);
  if (gotoSubmitBtn) gotoSubmitBtn.addEventListener("click", submitGotoModal);
  if (gotoNumInput) {
    gotoNumInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitGotoModal();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeGotoModal();
      }
    });
  }




  // Capture Escape globally so topmost modal, menu, or preview card closes one layer at a time
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;

    // 1. Class-toggled overlay modals (Scripture Reader, Dictionary, Shortcuts, Go-To, Notes, Prologue)
    for (const [mid, cls] of [
      ["twelve-scripture-modal", "open"],
      ["twelve-scripture-reader", "open"],
      ["twelve-dict-modal", "open"],
      ["twelve-cmd-palette", "open"],
      ["twelve-changelog-modal", "open"],
      ["twelve-shortcut-modal", "open"],
      ["twelve-goto-modal", "open"],
      ["twelve-notes-modal", "open"],
      ["enigram-prologue-modal", "is-open"],
      ["twelve-cf-sync-modal", "open"],
    ]) {
      const mEl = document.getElementById(mid);
      if (mEl && mEl.classList.contains(cls)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        mEl.classList.remove(cls);
        return;
      }
    }

    // 2. Display-toggled overlay modals (Passage Preview, Atlas, Lineage, Themes, Authors)
    for (const mid of ["twelve-notes-index-modal", "twelve-passage-preview-overlay", "twelve-atlas-modal", "twelve-lineage-modal", "twelve-themes-modal", "twelve-authors-modal", "twelve-figures-modal", "twelve-about-modal"]) {
      const mEl = document.getElementById(mid);
      if (mEl && mEl.style.display && mEl.style.display !== "none") {
        e.preventDefault();
        e.stopImmediatePropagation();
        mEl.style.display = "none";
        return;
      }
    }

    // 2b. Cross-Corpus Resonance panel inside #peek-drawer
    const resPanel = document.getElementById("resonance-panel");
    if (resPanel && resPanel.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      resPanel.classList.remove("open");
      return;
    }

    // 2c. OCR Fix panel inside #peek-drawer
    const fixPanel = document.getElementById("ocr-fix-panel");
    if (fixPanel && fixPanel.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      fixPanel.classList.remove("open");
      return;
    }

    // 2d. Inline Per-Page Margin Notes panel inside #peek-drawer
    const notesPanelEl = document.getElementById("page-notes-panel");
    if (notesPanelEl && notesPanelEl.classList.contains("open")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      notesPanelEl.classList.remove("open");
      return;
    }

    // 2e. Saved Passages <details> drawer
    const bmDrawerEl = document.getElementById("bookmarks-drawer");
    if (bmDrawerEl && bmDrawerEl.open && bmDrawerEl.style.display !== "none") {
      e.preventDefault();
      e.stopImmediatePropagation();
      bmDrawerEl.open = false;
      return;
    }

    // 3. Inline metabar Scripture/Ancient-Text preview card
    const scCard = document.getElementById("peek-scripture-card");
    if (scCard && scCard.style.display && scCard.style.display !== "none") {
      e.preventDefault();
      e.stopImmediatePropagation();
      scCard.style.display = "none";
      const scBar = document.getElementById("peek-scripture-bar");
      if (scBar) scBar.querySelectorAll("button[data-sc-key]").forEach(b => b.classList.remove("is-starred"));
      try {
        if (localStorage.getItem("twelve_peek_meta_open_v1") === "1" && typeof window.togglePeekMeta === "function") {
          window.togglePeekMeta(true);
        }
      } catch (_e) {}
      return;
    }

    // 4. Zen metadata bar & Zen mode
    const subEl = document.getElementById("peek-sub");
    if (typeof isZenMode !== "undefined" && isZenMode && subEl && subEl.dataset.zenActive === "1") {
      e.preventDefault();
      e.stopImmediatePropagation();
      zenMetaPinned = false;
      clearTimeout(zenMetaHideTimer);
      subEl.style.cssText = "";
      return;
    }
    if (typeof isZenMode !== "undefined" && isZenMode && drawer && drawer.classList.contains("open") && typeof window.toggleZenMode === "function") {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.toggleZenMode(false);
    }
  }, true);

  // --- N. Zen Mode Metadata & Scripture Peek Overlay ('v' or top-edge hover) ---
  let zenMetaPinned = false;
  let zenMetaHideTimer = null;

  let zenMetaShowIntentTimer = null;
  let zenMetaCleanupTimer = null;

  function clearZenMetaStyles(subEl) {
    const closeX = document.getElementById("zen-meta-close-btn");
    if (closeX) closeX.remove();
    const pageBadge = document.getElementById("zen-meta-page-badge");
    if (pageBadge) pageBadge.remove();
    if (!subEl) return;
    subEl.style.cssText = "";
    delete subEl.dataset.zenActive;
    if (typeof syncZenInfoPillState === "function") syncZenInfoPillState(false);
  }

  function dismissZenMetaOverlay() {
    const subEl = document.getElementById("peek-sub");
    const scCard = document.getElementById("peek-scripture-card");
    if (scCard) scCard.style.display = "none";
    zenMetaPinned = false;
    clearTimeout(zenMetaHideTimer);
    clearTimeout(zenMetaShowIntentTimer);
    if (subEl && subEl.dataset.zenActive === "1") {
      subEl.style.opacity = "0";
      subEl.style.transform = "translate(-50%, -6px)";
      subEl.style.pointerEvents = "none";
      clearTimeout(zenMetaCleanupTimer);
      zenMetaCleanupTimer = setTimeout(() => clearZenMetaStyles(subEl), 190);
    } else {
      clearZenMetaStyles(subEl);
    }
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.setZenMetaPeek = setZenMetaPeek;
  function setZenMetaPeek(show, pin = false) {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;
    if (!isZenMode || !drawer || !drawer.classList.contains("open")) {
      clearTimeout(zenMetaHideTimer);
      clearTimeout(zenMetaShowIntentTimer);
      clearTimeout(zenMetaCleanupTimer);
      zenMetaPinned = false;
      clearZenMetaStyles(subEl);
      return;
    }
    if (pin) zenMetaPinned = show;
    const scCard = document.getElementById("peek-scripture-card");
    const cardOpen = scCard && scCard.style.display !== "none";

    if (cardOpen) {
      zenMetaPinned = false;
      clearTimeout(zenMetaHideTimer);
      clearTimeout(zenMetaShowIntentTimer);
      if (subEl.dataset.zenActive === "1") {
        subEl.style.opacity = "0";
        subEl.style.transform = "translate(-50%, -6px)";
        subEl.style.pointerEvents = "none";
        clearTimeout(zenMetaCleanupTimer);
        zenMetaCleanupTimer = setTimeout(() => clearZenMetaStyles(subEl), 190);
      } else {
        clearZenMetaStyles(subEl);
      }
      return;
    }

    if (show || zenMetaPinned) {
      clearTimeout(zenMetaHideTimer);
      clearTimeout(zenMetaCleanupTimer);
      const wasActive = subEl.dataset.zenActive === "1";
      subEl.dataset.zenActive = "1";
      if (typeof syncZenInfoPillState === "function") syncZenInfoPillState(true);
      subEl.style.setProperty("display", "flex", "important");
      subEl.style.position = "fixed";
      const minTop = window.innerWidth <= 820 ? 48 : 12;
      const scBar = document.getElementById("peek-scripture-bar");
      const scRect = scBar ? scBar.getBoundingClientRect() : null;
      const topOffset = (scRect && scRect.height > 0 && scRect.bottom > 0)
        ? Math.min(Math.max(Math.round(scRect.bottom + 8), minTop), Math.max(minTop, window.innerHeight - 140))
        : minTop;
      subEl.style.top = `${topOffset}px`;
      subEl.style.left = "50%";
      subEl.style.width = "min(92vw, 860px)";
      subEl.style.zIndex = "10020";
      subEl.style.background = "rgba(15, 23, 42, 0.94)";
      subEl.style.backdropFilter = "blur(10px)";
      subEl.style.border = "1px solid rgba(212, 175, 55, 0.38)";
      subEl.style.borderRadius = "10px";
      subEl.style.padding = "8px 36px 8px 14px";
      subEl.style.boxShadow = "0 12px 32px rgba(0, 0, 0, 0.55)";
      subEl.style.transition = "opacity 180ms cubic-bezier(0.22, 1, 0.36, 1), transform 180ms cubic-bezier(0.22, 1, 0.36, 1), top 160ms ease";

      let closeX = document.getElementById("zen-meta-close-btn");
      if (!closeX) {
        closeX = document.createElement("button");
        closeX.id = "zen-meta-close-btn";
        closeX.type = "button";
        closeX.className = "btn-card-act";
        closeX.title = "Close metadata overlay (Esc)";
        closeX.textContent = "×";
        closeX.style.cssText = "position:absolute;top:6px;right:8px;padding:1px 7px;font-size:0.78rem;line-height:1.3;";
        closeX.addEventListener("click", (ev) => {
          ev.stopPropagation();
          dismissZenMetaOverlay();
        });
      }
      if (closeX.parentNode !== subEl) subEl.appendChild(closeX);

      let pageBadge = document.getElementById("zen-meta-page-badge");
      if (!pageBadge) {
        pageBadge = document.createElement("span");
        pageBadge.id = "zen-meta-page-badge";
        pageBadge.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:0.74rem;font-weight:600;color:#f3d98b;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.34);border-radius:6px;padding:1px 8px;margin-right:4px;";
      }
      const curG = window.Twelve && Number(window.Twelve.activePeekPage);
      const curP = (curG && typeof PAGE_BY_G !== "undefined") ? PAGE_BY_G.get(curG) : null;
      if (curP) {
        const spreadOn = (typeof window.__twelveIsSpread === "function" && window.__twelveIsSpread());
        const nextP = (spreadOn && typeof PAGE_BY_G !== "undefined") ? PAGE_BY_G.get(curP.g + 1) : null;
        if (nextP && nextP.v === curP.v) {
          pageBadge.textContent = `Global #${curP.g.toLocaleString()}–${nextP.g.toLocaleString()} of ${curP.t.toLocaleString()} · Vol ${curP.v} pp. ${curP.l}–${nextP.l}`;
        } else if (nextP) {
          pageBadge.textContent = `Global #${curP.g.toLocaleString()}–${nextP.g.toLocaleString()} of ${curP.t.toLocaleString()} · Vol ${curP.v} p. ${curP.l} / Vol ${nextP.v} p. ${nextP.l}`;
        } else {
          pageBadge.textContent = `Global #${curP.g.toLocaleString()} of ${curP.t.toLocaleString()} · Vol ${curP.v} p. ${curP.l}`;
        }
        if (document.body.classList.contains("is-admin")) {
          pageBadge.textContent += " · SCRIBE";
        }
        if (pageBadge.parentNode !== subEl) subEl.insertBefore(pageBadge, subEl.firstChild);
      } else if (pageBadge.parentNode) {
        pageBadge.remove();
      }

      if (!wasActive) {
        subEl.style.opacity = "0";
        subEl.style.transform = "translate(-50%, -6px)";
        subEl.style.pointerEvents = "none";
        void subEl.offsetWidth;
        requestAnimationFrame(() => {
          if (subEl.dataset.zenActive !== "1") return;
          subEl.style.opacity = "1";
          subEl.style.transform = "translate(-50%, 0)";
          subEl.style.pointerEvents = "auto";
        });
      } else {
        subEl.style.opacity = "1";
        subEl.style.transform = "translate(-50%, 0)";
        subEl.style.pointerEvents = "auto";
      }
    } else if (subEl.dataset.zenActive === "1") {
      subEl.style.opacity = "0";
      subEl.style.transform = "translate(-50%, -6px)";
      subEl.style.pointerEvents = "none";
      clearTimeout(zenMetaCleanupTimer);
      zenMetaCleanupTimer = setTimeout(() => clearZenMetaStyles(subEl), 190);
    }
  }

  ["mousedown", "touchstart"].forEach((evtName) => {
    document.addEventListener(evtName, (e) => {
      if (!isZenMode || !drawer || !drawer.classList.contains("open")) return;
      const subEl = document.getElementById("peek-sub");
      if (subEl && subEl.dataset.zenActive === "1" && !subEl.contains(e.target) && !zenInfoPill.contains(e.target)) {
        dismissZenMetaOverlay();
      }
    }, { capture: true, passive: true });
  });

// --- Auto-fade floating PDF zoom / Fit Width toolbar (mirrors setZenMetaPeek / dismissZenMetaOverlay) ---
(function initPdfToolbarAutoFade() {
  const toolbar = document.querySelector(".pdf-toolbar");
  const drawer = document.getElementById("peek-drawer");
  if (!toolbar || !drawer) return;

  let pdfBarHideTimer = null;
  let barDismissedUntilReenter = false;
  let barVisible = false;

  function isTouchPhone() {
    return Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches && window.innerWidth <= 900);
  }

  function isReaderModeActive() {
    return window.__twelveDrawerMode === "reader"
      || drawer.classList.contains("is-reader-mode")
      || drawer.classList.contains("is-fullpage");
  }

  function isPdfOrSplitView() {
    const mode = typeof window.__twelveGetViewMode === "function" ? window.__twelveGetViewMode() : "ocr";
    return mode === "pdf" || mode === "split";
  }

  function applyBarStyles(show) {
    const drawerOpen = drawer.classList.contains("open") || Boolean(document.getElementById("peek-backdrop")?.classList.contains("open"));
    if (!drawerOpen || !isPdfOrSplitView()) {
      barVisible = false;
      clearTimeout(pdfBarHideTimer);
      toolbar.classList.remove("is-hud-visible");
      toolbar.style.cssText = "display:none !important;opacity:0 !important;visibility:hidden !important;pointer-events:none !important;";
      return;
    }

    if (!isReaderModeActive()) {
      barVisible = true;
      const pdfPane = document.getElementById("peek-pdf-pane");
      if (pdfPane && toolbar.parentElement !== pdfPane) pdfPane.insertBefore(toolbar, pdfPane.firstChild);
      toolbar.classList.remove("is-autohide", "is-hud-visible");
      toolbar.style.cssText = "display:flex;";
      return;
    }

    if (toolbar.parentElement !== document.body) {
      document.body.appendChild(toolbar);
    }

    const touchMob = isTouchPhone();
    const isZen = drawer.classList.contains("is-zen");
    barVisible = touchMob ? true : Boolean(show);

    if (!barVisible) {
      toolbar.classList.remove("is-hud-visible");
      toolbar.classList.add("is-autohide");
      toolbar.style.cssText = "display:none !important;opacity:0 !important;visibility:hidden !important;pointer-events:none !important;";
      return;
    }

    toolbar.classList.remove("is-autohide");
    toolbar.classList.add("is-hud-visible");
    if (touchMob) {
      toolbar.style.cssText = [
        "display:flex !important",
        "position:fixed !important",
        "left:10px !important",
        "right:10px !important",
        `bottom:${isZen ? "16px" : "64px"} !important`,
        "width:auto !important",
        "max-width:none !important",
        "transform:none !important",
        "justify-content:center !important",
        "flex-wrap:wrap !important",
        "z-index:10040 !important",
        "opacity:1 !important",
        "visibility:visible !important",
        "pointer-events:auto !important"
      ].join(";");
    } else {
      toolbar.style.cssText = [
        "display:flex !important",
        "position:fixed !important",
        "left:50% !important",
        "right:auto !important",
        `bottom:${isZen ? "16px" : "66px"} !important`,
        "width:auto !important",
        "max-width:min(92vw, 820px) !important",
        "transform:translateX(-50%) !important",
        "justify-content:center !important",
        "flex-wrap:wrap !important",
        "z-index:10040 !important",
        "opacity:1 !important",
        "visibility:visible !important",
        "pointer-events:auto !important"
      ].join(";");
    }
  }

  function dismissPdfToolbar(lockUntilReenter = false) {
    clearTimeout(pdfBarHideTimer);
    if (lockUntilReenter) barDismissedUntilReenter = true;
    applyBarStyles(false);
  }

  window.__twelveSyncFloatingToolbarVisibility = () => applyBarStyles(isTouchPhone() || barVisible);
  window.__twelveApplyReaderToolbarLayout = (vis) => applyBarStyles(vis);
  window.__twelveRevealPdfToolbar = (ms = 2200) => {
    barDismissedUntilReenter = false;
    applyBarStyles(true);
    if (!isTouchPhone()) {
      clearTimeout(pdfBarHideTimer);
      pdfBarHideTimer = setTimeout(() => dismissPdfToolbar(false), ms);
    }
  };
  window.__twelveSchedulePdfToolbarFade = (ms = 2200) => {
    if (isTouchPhone() || !isReaderModeActive()) return;
    clearTimeout(pdfBarHideTimer);
    pdfBarHideTimer = setTimeout(() => dismissPdfToolbar(false), ms);
  };

  // Click anywhere outside .pdf-toolbar dismisses immediately (matching dismissZenMetaOverlay)
  ["pointerdown", "mousedown", "touchstart"].forEach((evtName) => {
    document.addEventListener(evtName, (e) => {
      if (!drawer.classList.contains("open") || !isReaderModeActive()) return;
      if (isTouchPhone()) return;
      if (!toolbar.contains(e.target)) {
        dismissPdfToolbar(true);
      }
    }, { capture: true, passive: true });
  });

  // Hover bottom 36px edge to reveal; leave bar -> fade after 450ms (matching setZenMetaPeek)
  document.addEventListener("mousemove", (e) => {
    if (!drawer.classList.contains("open") || !isReaderModeActive()) return;
    if (isTouchPhone()) return;
    const inBottomEdge = (window.innerHeight - e.clientY) <= 36;
    const overBar = toolbar.contains(e.target);
    if (!inBottomEdge && !overBar) {
      barDismissedUntilReenter = false;
    }
    if ((inBottomEdge && !barDismissedUntilReenter) || overBar) {
      clearTimeout(pdfBarHideTimer);
      applyBarStyles(true);
    } else if (barVisible) {
      clearTimeout(pdfBarHideTimer);
      pdfBarHideTimer = setTimeout(() => dismissPdfToolbar(false), 450);
    }
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (drawer.classList.contains("open")) {
      applyBarStyles(isTouchPhone() || barVisible);
    }
  }, { passive: true });

  ["pdf-zoom-out", "pdf-zoom-in", "pdf-zoom-reset", "pdf-fit-width"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener("click", () => window.__twelveRevealPdfToolbar(2200));
  });

  document.addEventListener("keydown", (e) => {
    if (!drawer.classList.contains("open")) return;
    if (["+", "=", "-", "_", "w"].includes(e.key)) {
      window.__twelveRevealPdfToolbar(2200);
    }
  });

  applyBarStyles(false);
})();

  // Press 'v' in Zen Mode (or reader) to toggle metadata + scripture bar
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key && e.key.toLowerCase() === "v" && drawer && drawer.classList.contains("open")) {
      e.preventDefault();
      if (!isZenMode) {
        // Scroll top metadata/scripture bar into view in normal mode
        const subEl = document.getElementById("peek-sub");
        if (subEl) subEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      const subEl = document.getElementById("peek-sub");
      const currentlyShown = Boolean(subEl && (subEl.dataset.zenActive === "1" || zenMetaPinned));
      if (currentlyShown) {
        zenMetaPinned = false;
        setZenMetaPeek(false, false);
      } else {
        setZenMetaPeek(true, true);
      }
    }
  });



  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // --- K. Compact Tools Menu & Meta Bar Toggle ('i') ---
  (function initCompactPeekControls() {
    const META_OPEN_KEY = "twelve_peek_meta_open_v1";
    const metaBtn = document.getElementById("peek-meta-toggle-btn");
    const subEl = document.getElementById("peek-sub");
    const moreBtn = document.getElementById("peek-more-btn");
    const moreMenu = document.getElementById("peek-more-menu");

    let isMetaOpen = false;
    try { isMetaOpen = localStorage.getItem(META_OPEN_KEY) === "1"; } catch (_e) {}

    function applyMetaVisibility() {
      if (isMetaOpen) {
        const scCard = document.getElementById("peek-scripture-card");
        if (scCard && scCard.style.display !== "none") {
          scCard.style.display = "none";
        }
      }
      if (subEl) subEl.classList.toggle("is-collapsed", !isMetaOpen);
      if (metaBtn) {
        metaBtn.textContent = isMetaOpen ? "Info: On" : "Info";
        metaBtn.classList.toggle("is-starred", isMetaOpen);
      }
    }
    applyMetaVisibility();

    window.togglePeekMeta = function(forceVal) {
      isMetaOpen = typeof forceVal === "boolean" ? forceVal : !isMetaOpen;
      try { localStorage.setItem(META_OPEN_KEY, isMetaOpen ? "1" : "0"); } catch (_e) {}
      applyMetaVisibility();
    };

    if (metaBtn) {
      metaBtn.addEventListener("click", () => window.togglePeekMeta());
    }

    function closeMoreMenu() {
      if (!moreMenu || !moreBtn) return;
      moreMenu.classList.remove("open");
      moreMenu.style.display = "";
      moreMenu.style.top = "";
      moreBtn.setAttribute("aria-expanded", "false");
    }

    if (moreBtn && moreMenu) {
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const next = !moreMenu.classList.contains("open");
        moreMenu.style.display = "";
        if (next && window.matchMedia("(max-width: 768px)").matches) {
          const rect = moreBtn.getBoundingClientRect();
          moreMenu.style.top = `${Math.round(rect.bottom + 6)}px`;
        } else {
          moreMenu.style.top = "";
        }
        moreMenu.classList.toggle("open", next);
        moreBtn.setAttribute("aria-expanded", next ? "true" : "false");
      });
      moreMenu.addEventListener("click", (e) => {
        if (e.target.closest("button")) {
          setTimeout(closeMoreMenu, 40);
        }
      });
      document.addEventListener("click", (e) => {
        if (!e.target.closest(".peek-more-wrap")) closeMoreMenu();
      });
    }

    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key && e.key.toLowerCase() === "i") {
        const d = document.getElementById("peek-drawer");
        if (d && d.classList.contains("open")) {
          e.preventDefault();
          window.togglePeekMeta();
        }
      } else if (e.key === "Escape" && moreMenu && moreMenu.classList.contains("open")) {
        e.stopImmediatePropagation();
        closeMoreMenu();
      }
    }, true);
  })();


})();


/* === READER TEXT SIZE (A-/A+) === */
(function () {
  const TS_KEY = "twelve_reader_text_scale_v1";
  const MIN = 0.8, MAX = 1.8, STEP = 0.1;

  function loadScale() {
    const raw = parseFloat(localStorage.getItem(TS_KEY));
    if (!Number.isFinite(raw)) return 1;
    return Math.min(MAX, Math.max(MIN, Math.round(raw * 10) / 10));
  }

  function showToast(msg) {
    if (typeof window.showTwelveHudToast === "function") {
      window.showTwelveHudToast(msg);
    }
  }

  function applyScale(scale, notify) {
    const s = Math.min(MAX, Math.max(MIN, Math.round(scale * 10) / 10));
    document.documentElement.style.setProperty("--reader-text-scale", String(s));
    try { localStorage.setItem(TS_KEY, String(s)); } catch (_e) {}
    const valEl = document.getElementById("peek-text-size-val");
    if (valEl) valEl.textContent = Math.round(s * 100) + "%";
    if (notify) showToast("Text " + Math.round(s * 100) + "%");
    return s;
  }

  function injectRow() {
    const menu = document.getElementById("peek-more-menu");
    if (!menu || document.getElementById("peek-text-size-row")) return;
    const row = document.createElement("div");
    row.id = "peek-text-size-row";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Reader text size");
    row.innerHTML = `
      <button type="button" class="ts-btn" id="peek-text-dec" title="Smaller text (Alt+-)">A&minus;</button>
      <button type="button" class="ts-val" id="peek-text-size-val" title="Reset text size (Alt+0)">100%</button>
      <button type="button" class="ts-btn" id="peek-text-inc" title="Larger text (Alt+=)">A+</button>
    `;
    menu.appendChild(row);
    document.getElementById("peek-text-dec").addEventListener("click", (e) => {
      e.stopPropagation();
      applyScale(loadScale() - STEP, true);
    });
    document.getElementById("peek-text-inc").addEventListener("click", (e) => {
      e.stopPropagation();
      applyScale(loadScale() + STEP, true);
    });
    document.getElementById("peek-text-size-val").addEventListener("click", (e) => {
      e.stopPropagation();
      applyScale(1, true);
    });
    applyScale(loadScale(), false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectRow);
  } else {
    injectRow();
  }

  document.addEventListener("keydown", (e) => {
    if (!e.altKey || e.metaKey || e.ctrlKey) return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    const drawer = document.getElementById("peek-drawer");
    if (!drawer || !drawer.classList.contains("open")) return;
    if (e.code === "Minus") {
      e.preventDefault();
      applyScale(loadScale() - STEP, true);
    } else if (e.code === "Equal") {
      e.preventDefault();
      applyScale(loadScale() + STEP, true);
    } else if (e.code === "Digit0") {
      e.preventDefault();
      applyScale(1, true);
    }
  });
})();


/* === VOLUME PROGRESS HAIRLINE === */
(function () {
  function initVolProgress() {
    const drawer = document.getElementById("peek-drawer");
    const titleEl = document.getElementById("peek-title");
    if (!drawer || !titleEl || document.getElementById("peek-vol-progress")) return;

    const track = document.createElement("div");
    track.id = "peek-vol-progress";
    const bar = document.createElement("div");
    bar.id = "peek-vol-progress-bar";
    track.appendChild(bar);
    drawer.appendChild(track);

    function sync() {
      const txt = titleEl.textContent || "";
      const m = txt.match(/\(p\.\s*([\d,]+)\s+of\s+([\d,]+)\)/i)
             || txt.match(/Page\s+([\d,]+)\s+of\s+([\d,]+)/i);
      if (!m) return;
      const cur = parseInt(m[1].replace(/,/g, ""), 10);
      const tot = parseInt(m[2].replace(/,/g, ""), 10);
      if (!cur || !tot) return;
      const pct = Math.max(0, Math.min(100, (cur / tot) * 100));
      bar.style.width = pct.toFixed(2) + "%";
    }

    new MutationObserver(sync).observe(titleEl, { childList: true, characterData: true, subtree: true });
    sync();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initVolProgress);
  } else {
    initVolProgress();
  }
})();


/* === READING COMFORT CONTROLS === */
(function () {
  const K_THEME = "twelve_reader_theme_v1";
  const K_FONT  = "twelve_reader_font_v1";
  const K_WIDTH = "twelve_reader_width_v1";

  function applyPref(key, attr, val, groupAttr) {
    const drawer = document.getElementById("peek-drawer");
    if (drawer) drawer.setAttribute(attr, val);
    try { localStorage.setItem(key, val); } catch (_e) {}
    document.querySelectorAll(`[data-${groupAttr}]`).forEach(btn => {
      btn.classList.toggle("is-active", btn.getAttribute(`data-${groupAttr}`) === val);
    });
  }

  function injectComfort() {
    const menu = document.getElementById("peek-more-menu");
    if (!menu || document.getElementById("peek-comfort-wrap")) return;

    const wrap = document.createElement("div");
    wrap.id = "peek-comfort-wrap";
    wrap.innerHTML = `
      <div class="cf-row" role="group" aria-label="Reading theme">
        <button type="button" class="cf-btn" data-rt="slate">Slate</button>
        <button type="button" class="cf-btn" data-rt="sepia">Sepia</button>
        <button type="button" class="cf-btn" data-rt="oled">OLED</button>
      </div>
      <div class="cf-row" role="group" aria-label="Reading font">
        <button type="button" class="cf-btn" data-rf="sans">Sans</button>
        <button type="button" class="cf-btn" data-rf="serif">Serif</button>
      </div>
      <div class="cf-row" role="group" aria-label="Reading width">
        <button type="button" class="cf-btn" data-rw="narrow">Narrow</button>
        <button type="button" class="cf-btn" data-rw="standard">Std</button>
        <button type="button" class="cf-btn" data-rw="wide">Wide</button>
      </div>
      <div class="cf-row">
        <button type="button" class="cf-btn" id="peek-comfort-reset-btn" style="opacity:0.85;">Reset to defaults</button>
      </div>
    `;
    menu.appendChild(wrap);

    wrap.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      e.stopPropagation();
      const showComfortToast = (msg) => {
        let el = document.getElementById("twelve-hud-toast");
        if (!el) {
          el = document.createElement("div");
          el.id = "twelve-hud-toast";
          el.setAttribute("role", "status");
          el.setAttribute("aria-live", "polite");
          document.body.appendChild(el);
        }
        el.textContent = msg;
        el.classList.remove("is-visible");
        void el.offsetWidth;
        el.classList.add("is-visible");
        clearTimeout(el._comfortTimer);
        el._comfortTimer = setTimeout(() => el.classList.remove("is-visible"), 1400);
      };

      if (btn.dataset.rt) {
        applyPref(K_THEME, "data-reader-theme", btn.dataset.rt, "rt");
        showComfortToast("Theme: " + btn.textContent.trim());
      }
      if (btn.dataset.rf) {
        applyPref(K_FONT,  "data-reader-font",  btn.dataset.rf, "rf");
        showComfortToast("Font: " + btn.textContent.trim());
      }
      if (btn.dataset.rw) {
        applyPref(K_WIDTH, "data-reader-width", btn.dataset.rw, "rw");
        showComfortToast("Width: " + btn.textContent.trim());
      }
      if (btn.id === "peek-comfort-reset-btn") {
        applyPref(K_THEME, "data-reader-theme", "slate", "rt");
        applyPref(K_FONT,  "data-reader-font",  "sans",  "rf");
        applyPref(K_WIDTH, "data-reader-width", "wide",  "rw");
        showComfortToast("Comfort settings reset");
      }
    });

    const t = localStorage.getItem(K_THEME) || "slate";
    const f = localStorage.getItem(K_FONT)  || "sans";
    const w = localStorage.getItem(K_WIDTH) || "wide";
    applyPref(K_THEME, "data-reader-theme", t, "rt");
    applyPref(K_FONT,  "data-reader-font",  f, "rf");
    applyPref(K_WIDTH, "data-reader-width", w, "rw");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectComfort);
  } else {
    injectComfort();
  }
})();


/* === AUTO-HIDE MOBILE CHROME === */
(function () {
  function initAutoHideChrome() {
    const drawer = document.getElementById("peek-drawer");
    if (!drawer) return;
    const head = drawer.querySelector(".peek-head");
    const body = drawer.querySelector(".peek-body");
    if (!head || !body) return;

    let lastY = 0;
    let anchorY = 0;
    let lastUserScrollAt = 0;
    const HIDE_THRESHOLD = 18;
    const SHOW_THRESHOLD = 6;
    const TOP_REVEAL = 48;
    const USER_GESTURE_MS = 1200;
    const markUserScroll = () => { lastUserScrollAt = Date.now(); };
    body.addEventListener("touchmove", markUserScroll, { passive: true });
    body.addEventListener("wheel", markUserScroll, { passive: true });

    function measureHead() {
      if (!drawer.classList.contains("is-chrome-hidden")) {
        const h = head.offsetHeight;
        if (h > 0) drawer.style.setProperty("--peek-head-h", h + "px");
      }
    }

    function showChrome() {
      if (drawer.classList.contains("is-chrome-hidden")) {
        drawer.classList.remove("is-chrome-hidden");
      }
    }

    function onScroll(e) {
      if (window.innerWidth > 768 || !drawer.classList.contains("is-scroll-mode")) {
        showChrome();
        return;
      }
      const moreMenu = document.getElementById("peek-more-menu");
      if (moreMenu && moreMenu.classList.contains("open")) {
        showChrome();
        return;
      }
      if (e.target !== body) return;
      const y = body.scrollTop || 0;
      const step = y - lastY;

      if (y < TOP_REVEAL) {
        showChrome();
        anchorY = y;
        lastY = y;
        return;
      }
      if (Date.now() - lastUserScrollAt > USER_GESTURE_MS) {
        // Ignore programmatic scrollTop jumps (e.g. initial load / Go to page)
        anchorY = y;
        lastY = y;
        return;
      }

      // Reset accumulation anchor on direction change
      if ((step > 0 && lastY < anchorY) || (step < 0 && lastY > anchorY)) {
        anchorY = lastY;
      }
      const totalDelta = y - anchorY;

      if (totalDelta > HIDE_THRESHOLD) {
        measureHead();
        drawer.classList.add("is-chrome-hidden");
        anchorY = y;
      } else if (totalDelta < -SHOW_THRESHOLD) {
        showChrome();
        anchorY = y;
      }
      lastY = y;
    }

    body.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 768) showChrome();
      else measureHead();
    });
    new MutationObserver(() => {
      if (!drawer.classList.contains("is-scroll-mode")) showChrome();
    }).observe(drawer, { attributes: true, attributeFilter: ["class"] });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAutoHideChrome);
  } else {
    initAutoHideChrome();
  }
})();
