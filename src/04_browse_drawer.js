(function buildBrowseDrawer() {
  const container = document.getElementById("browse-content");
  if (!container || typeof PAGES === "undefined") return;
  const vols = new Map();
  for (const p of PAGES) {
    if (!vols.has(p.v)) vols.set(p.v, { vf: p.vf, parts: new Map(), maxPage: 0 });
    const vObj = vols.get(p.v);
    if (p.vf && !vObj.vf) vObj.vf = p.vf;
    if (p.l > vObj.maxPage) vObj.maxPage = p.l;
    const normF = (p.f || "").replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
    if (normF && !vObj.parts.has(normF)) {
      const meta = window.formatSplitPartLabel ? window.formatSplitPartLabel(p, { mode: "browse" }) : { label: normF.split("/").pop().replace(/\.pdf$/i, ""), title: normF };
      vObj.parts.set(normF, meta);
    }
  }
  const basePrefix = document.body.dataset.baseUrl || "";
  for (const [v, info] of [...vols.entries()].sort((a, b) => a[0] - b[0])) {
    const card = document.createElement("div");
    card.style.cssText = "border-top:1px solid #21262d;padding-top:10px;";
    const fullHref = info.vf ? `${basePrefix}${encodeURI(info.vf)}` : "";
    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="color:#e6edf3;">Volume ${v} <span style="color:#8b949e;font-weight:normal;">(${info.maxPage.toLocaleString()} pages)</span></strong>
      ${fullHref ? `<a href="${fullHref}" target="_blank" style="color:#81c995;text-decoration:none;font-size:0.9rem;">Open Full Volume ${v} PDF &rarr;</a>` : ""}
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:6px;">`;
    for (const [fPath, meta] of info.parts.entries()) {
      const lbl = typeof meta === "string" ? meta : meta.label;
      const ttl = typeof meta === "string" ? meta : meta.title;
      html += `<a href="${basePrefix}${encodeURI(fPath)}" title="${ttl.replace(/"/g, "&quot;")}" target="_blank" style="color:#8ab4f8;text-decoration:none;font-size:0.85rem;padding:4px 8px;background:#0d1117;border:1px solid #21262d;border-radius:5px;">${lbl}</a>`;
    }
    html += `</div>`;
    card.innerHTML = html;
    container.appendChild(card);
  }
})();


document.addEventListener("keydown", (e) => {
  const qEl = document.getElementById("q");
  if (!qEl) return;
  const peekOpen = document.getElementById("peek-drawer")?.classList.contains("open");
  if (peekOpen && document.activeElement === qEl) qEl.blur();
  if (e.key === "/" && !peekOpen && document.activeElement !== qEl && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    qEl.focus();
  } else if (e.key === "Escape" && document.activeElement === qEl && qEl.value) {
    qEl.value = "";
    qEl.dispatchEvent(new Event("input"));
  }
});

