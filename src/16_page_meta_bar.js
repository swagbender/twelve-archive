(function () {
  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateMetadataBar(g) {
    const subEl = document.getElementById("peek-sub");
    if (!subEl) return;

    const key = String(g);
    const meta = (window.PAGE_META && window.PAGE_META[key]) || {};
    const authors = (window.AUTHORS_DATA && window.AUTHORS_DATA.byPage && window.AUTHORS_DATA.byPage[key]) || [];
    const themes = (window.THEMES_DATA && window.THEMES_DATA.byPage && window.THEMES_DATA.byPage[key]) || [];
    const scriptures = meta.sc || [];

    // Replace the raw "YYYY-MM-DD to YYYY-MM-DD" text node inside #peek-sub in-place
    if (meta.dt) {
      const walker = document.createTreeWalker(subEl, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const raw = node.nodeValue || "";
        if (/\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/.test(raw)) {
          if (!subEl.dataset.origRange) {
            subEl.dataset.origRange = raw.trim();
          }
          node.nodeValue = raw.replace(/\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/, meta.dt);
          subEl.title = `${meta.ex ? "Resolved page date" : "Inferred entry date"} (File span: ${subEl.dataset.origRange})`;
          break;
        }
      }
    }

    // Consolidate Authors, Themes, and Scripture pills into one clean row
    const oldAuthorStrip = document.getElementById("twelve-page-authors-strip");
    if (oldAuthorStrip) oldAuthorStrip.remove();
    const oldThemeStrip = document.getElementById("twelve-page-themes-strip");
    if (oldThemeStrip) oldThemeStrip.remove();

    let strip = document.getElementById("twelve-unified-meta-strip");
    if (!authors.length && !themes.length && !scriptures.length) {
      if (strip) strip.remove();
      return;
    }

    if (!strip) {
      strip = document.createElement("div");
      strip.id = "twelve-unified-meta-strip";
      strip.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;align-items:center;width:100%;margin-top:4px;";
      subEl.appendChild(strip);
    }

    const authorHtml = authors.map((nm) =>
      `<button type="button" class="btn-card-act twelve-meta-author" data-val="${escHtml(nm)}" title="Cited Author" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(212,175,55,0.45);color:#f3d98b;">✍ ${escHtml(nm)}</button>`
    ).join("");

    const themeHtml = themes.map((nm) =>
      `<button type="button" class="btn-card-act twelve-meta-theme" data-val="${escHtml(nm)}" title="Active Theme" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(110,203,184,0.42);color:#7ee2ce;">◈ ${escHtml(nm)}</button>`
    ).join("");

    const scripHtml = scriptures.map((ref) =>
      `<button type="button" class="btn-card-act twelve-meta-scrip" data-val="${escHtml(ref)}" title="Scripture Reference" style="font-size:0.7rem;padding:2px 7px;border-color:rgba(167,139,250,0.45);color:#c4b5fd;">📖 ${escHtml(ref)}</button>`
    ).join("");

    strip.innerHTML = authorHtml + themeHtml + scripHtml;

    strip.querySelectorAll(".twelve-meta-author").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.Twelve && typeof window.Twelve.openAuthorsModal === "function") {
          window.Twelve.openAuthorsModal(btn.dataset.val);
        }
      });
    });

    strip.querySelectorAll(".twelve-meta-theme").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.Twelve && typeof window.Twelve.openThemesModal === "function") {
          window.Twelve.openThemesModal(btn.dataset.val);
        }
      });
    });

    strip.querySelectorAll(".twelve-meta-scrip").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.Twelve && typeof window.Twelve.openScriptureRef === "function") {
          window.Twelve.openScriptureRef(btn.dataset.val);
        } else {
          const scBtn = document.getElementById("peek-scripture-btn") || document.getElementById("main-scripture-btn");
          if (scBtn) scBtn.click();
        }
      });
    });
  }

  window.addEventListener("twelve:pagechange", (ev) => {
    if (ev && ev.detail && ev.detail.g) {
      setTimeout(() => updateMetadataBar(ev.detail.g), 0);
    }
  });
})();
