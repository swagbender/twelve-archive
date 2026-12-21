window.formatPageDateDisplay = function(p) {
  const meta = (typeof window !== "undefined" && window.PAGE_META && p) ? window.PAGE_META[String(p.g)] : null;
  const resolved = meta && meta.dt ? String(meta.dt) : "";
  const span = (p && p.d) ? String(p.d) : "";
  if (resolved) {
    return {
      text: resolved,
      title: span ? `${meta.ex ? "Resolved page date" : "Inferred entry date"} (File span: ${span})` : resolved
    };
  }
  return { text: span, title: span };
};

window.formatSplitPartLabel = function(p, opts) {
  opts = opts || {};
  const mode = opts.mode || "full";
  const normF = (p && p.f ? p.f : "").replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
  const base = normF.split("/").pop().replace(/\.pdf$/i, "");
  if (!window._volPartIndex && typeof PAGES !== "undefined") {
    const idx = new Map();
    for (const pg of PAGES) {
      const nf = (pg.f || "").replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/");
      if (!nf) continue;
      if (!idx.has(pg.v)) idx.set(pg.v, []);
      const arr = idx.get(pg.v);
      if (!arr.includes(nf)) arr.push(nf);
    }
    window._volPartIndex = idx;
  }
  const volParts = (window._volPartIndex && p && window._volPartIndex.get(p.v)) || [];
  const partNum = volParts.indexOf(normF) + 1;
  const totalParts = volParts.length;
  const _partMatch = base.match(/Part\s+(\d+-\d+)\s*\(([^)]+)\)/i);
  const rangeStr = _partMatch ? `pp. ${_partMatch[1].replace("-", "\u2013")}` : base;
  const dateStr = _partMatch ? _partMatch[2] : "";
  const ptTag = partNum > 0
    ? (mode === "browse" ? `Pt ${String(partNum).padStart(2, "0")}/${totalParts}` : `Pt ${partNum}/${totalParts}`)
    : "";
  const title = `${base} \u2014 Split page ${p.sp}`;

  if (mode === "browse") {
    const segs = [ptTag, dateStr ? `${rangeStr} (${dateStr})` : rangeStr].filter(Boolean);
    return { label: segs.join(" \u00b7 "), title: base, ptTag, rangeStr, dateStr };
  }
  if (mode === "compact") {
    const segs = [ptTag, `p. ${p.sp}`].filter(Boolean);
    return { label: segs.join(" \u00b7 "), title, ptTag, rangeStr, dateStr };
  }
  const segs = [`Vol ${p.v}`, ptTag, `${rangeStr} (p. ${p.sp})`].filter(Boolean);
  return { label: segs.join(" \u00b7 "), title, ptTag, rangeStr, dateStr };
};

if ((location.hostname === "127.0.0.1" || location.hostname === "localhost") && "serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
}
window.TWELVE_UI_BUILD = document.getElementById("site-version-pill")?.textContent?.trim() || "dev";
console.info("[Twelve UI]", window.TWELVE_UI_BUILD);
function matchesFilters(p, volVal, dFrom, dTo) {
  if (volVal && p.v !== volVal) return false;
  if (dFrom || dTo) {
    const parts = (p.d || "").split(" to ");
    const pStart = parts[0] || "";
    const pEnd = parts[1] || pStart;
    if (dFrom && pEnd && pEnd < dFrom) return false;
    if (dTo && pStart && pStart > dTo) return false;
  }
  return true;
}

function makeCompactSnippet(text, terms) {
  const lines = (text || "").split(new RegExp("\\r?\\n"));
  if (lines.length <= 6) return { compact: text, truncated: false };
  let hitIdx = 0;
  if (terms && terms.length) {
    const lowerTerms = terms.map(t => t.toLowerCase());
    const found = lines.findIndex(ln => lowerTerms.some(t => ln.toLowerCase().includes(t)));
    if (found >= 0) hitIdx = found;
  }
  const start = Math.max(0, hitIdx - 2);
  const end = Math.min(lines.length, start + 5);
  return { compact: lines.slice(start, end).join(String.fromCharCode(10)), truncated: true };
}

const PAGE_BY_G = new Map();
const LAST_HIGHLIGHT_RE = new Map();

window.toggleFullText = function(btn) {
  const card = btn.closest(".card");
  const pre = card && card.querySelector("pre[data-g]");
  if (!pre) return;
  const g = Number(pre.dataset.g);
  const p = PAGE_BY_G.get(g);
  if (!p) return;
  const re = LAST_HIGHLIGHT_RE.get(g) || null;
  const expanded = btn.dataset.expanded === "1";
  if (expanded) {
    const terms = (qEl.value || "").trim().split(new RegExp("\\s+")).filter(Boolean);
    const snip = makeCompactSnippet(p.x, terms);
    pre.innerHTML = re ? esc(snip.compact).replace(re, '<mark>$1</mark>') : esc(snip.compact);
    btn.dataset.expanded = "0";
    btn.textContent = "Show full page text";
  } else {
    pre.innerHTML = re ? esc(p.x).replace(re, '<mark>$1</mark>') : esc(p.x);
    btn.dataset.expanded = "1";
    btn.textContent = "Collapse text";
  }
};

const qEl = document.getElementById('q');
const fuzzyEl = document.getElementById('fuzzy');
const resEl = document.getElementById('results');
const statsEl = document.getElementById('stats');
function esc(s) { return String(s || "").replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }

function editDist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({length: a.length + 1}, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[a.length];
}

for (const _p of PAGES) PAGE_BY_G.set(_p.g, _p);

function renderPageCard(p, re, idx = 0, terms = []) {
  const delay = Math.min(idx * 18, 220);
  if (re) LAST_HIGHLIGHT_RE.set(p.g, re);
  else LAST_HIGHLIGHT_RE.delete(p.g);
  const snip = makeCompactSnippet(p.x, terms);
  const shownText = snip.truncated ? snip.compact : p.x;
  const shownHtml = re ? esc(shownText).replace(re, '<mark>$1</mark>') : esc(shownText);
  const isStarred = window.isPageStarred ? window.isPageStarred(p.g) : false;
  const starCls = isStarred ? "btn-card-act is-starred" : "btn-card-act";
  const starTxt = isStarred ? "&#9733; Saved" : "&#9734; Save";
  const toggleBtn = snip.truncated
    ? `<button type="button" class="toggle-btn" data-expanded="0" onclick="toggleFullText(this)" style="margin-top:8px;background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.32);color:#e7c96b;font-family:'JetBrains Mono',monospace;font-size:0.72rem;padding:4px 9px;border-radius:6px;cursor:pointer;">Show full page text</button>`
    : "";
  return `
    <div class="card" style="animation-delay:${delay}ms;">
      <div class="card-hdr-row">
        <div class="hdr">Page ${p.g.toLocaleString()} of ${p.t.toLocaleString()} — Volume ${p.v} (Vol. p. ${p.l})</div>
        <div class="card-actions">
          <button type="button" class="btn-card-act" onclick="openPeekDrawer(${p.g})">Peek</button>
          <button type="button" class="btn-card-act" onclick="copyPageCitation(${p.g}, this)">Cite</button>
          <button type="button" class="${starCls}" data-star-g="${p.g}" onclick="toggleStarPage(${p.g})">${starTxt}</button>
        </div>
      </div>
      <div class="sub"><span title="${esc(window.formatPageDateDisplay(p).title)}">${esc(window.formatPageDateDisplay(p).text)}</span> &bull; <a style="color:#8ab4f8" href="{prefix}${encodeURI(p.f.replace("web_ready/numbered_pdfs/", "web_ready/searchable_pdfs/"))}#page=${p.sp}" target="_blank" title="${esc(window.formatSplitPartLabel(p).title)}">${esc(window.formatSplitPartLabel(p).label)}</a>${p.vf ? ` &bull; <a style="color:#81c995" href="{prefix}${encodeURI(p.vf)}#page=${p.l}" target="_blank">Full Vol ${p.v} (p. ${p.l})</a>` : ""}</div>
      <pre data-g="${p.g}">${shownHtml}</pre>
      ${toggleBtn}
    </div>
  `;
}

function escRe(s) {
  return String(s).replace(new RegExp("[^a-zA-Z0-9_]", "g"), "\\$&");
}

function parseDigits(s) {
  if (!s) return NaN;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return NaN;
  }
  return Number(s);
}


// --- Unified Date Index & Predictive Text Engine ---
window.Twelve = window.Twelve || {};
(function initDateAndPredictiveEngine() {
  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };
  const MONTH_NAMES = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  let _dateIndex = null;
  let _vocabCache = null;

  function pad2(n) { return String(n).padStart(2, "0"); }

  function parseHumanDateToIso(raw) {
    const s = String(raw || "").trim().replace(/^~+/, "").replace(/\s*\(cont\.\)\s*$/i, "").trim();
    if (!s) return null;

    // 1. ISO: YYYY-MM-DD or YYYY-MM
    let m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = m[3] ? Number(m[3]) : null;
      if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && (!d || (d >= 1 && d <= 31))) {
        return d ? { iso: `${y}-${pad2(mo)}-${pad2(d)}`, monthOnly: false } : { iso: `${y}-${pad2(mo)}`, monthOnly: true };
      }
    }

    // 2. Slash: M/D/YYYY or M/D/YY
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      const mo = Number(m[1]), d = Number(m[2]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return { iso: `${y}-${pad2(mo)}-${pad2(d)}`, monthOnly: false };
      }
    }

    // 3. Month Day, Year: "May 2, 2021", "Sep 12 2021", "September 12th, 2021"
    m = s.match(/^([a-zA-Z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:[,\s]+(\d{4}))?$/i);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase()];
      const d = Number(m[2]);
      const y = m[3] ? Number(m[3]) : null;
      if (mo && d >= 1 && d <= 31) {
        if (y) return { iso: `${y}-${pad2(mo)}-${pad2(d)}`, monthOnly: false };
        return { partialMonthDay: `-${pad2(mo)}-${pad2(d)}`, label: `${MONTH_NAMES[mo]} ${d}` };
      }
    }

    // 4. Month Year: "May 2021", "September 2024"
    m = s.match(/^([a-zA-Z]+)\.?\s+(\d{4})$/i);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase()];
      const y = Number(m[2]);
      if (mo && y >= 1900 && y <= 2100) {
        return { iso: `${y}-${pad2(mo)}`, monthOnly: true };
      }
    }

    return null;
  }

  function ensureDateIndex() {
    if (_dateIndex) return _dateIndex;
    const byIso = new Map();
    const metaObj = (typeof window !== "undefined" && window.PAGE_META) ? window.PAGE_META : {};
    const total = (typeof PAGES !== "undefined" && Array.isArray(PAGES)) ? PAGES.length : 0;

    const secondaryByIso = new Map();
    for (let g = 1; g <= total; g++) {
      const m = metaObj[String(g)];
      if (!m) continue;
      if (m.dt) {
        const parsed = parseHumanDateToIso(m.dt);
        if (parsed && parsed.iso && !parsed.monthOnly) {
          let rec = byIso.get(parsed.iso);
          if (!rec) {
            rec = {
              iso: parsed.iso,
              display: String(m.dt).replace(/^~+/, "").replace(/\s*\(cont\.\)\s*$/i, ""),
              firstG: g,
              lastG: g,
              count: 1,
              exact: Boolean(m.ex)
            };
            byIso.set(parsed.iso, rec);
          } else {
            rec.lastG = g;
            rec.count += 1;
            if (m.ex) rec.exact = true;
          }
        }
      }
      if (Array.isArray(m.dts)) {
        for (const rawDt of m.dts) {
          const dp = parseHumanDateToIso(rawDt);
          if (!dp || !dp.iso || dp.monthOnly || byIso.has(dp.iso)) continue;
          let srec = secondaryByIso.get(dp.iso);
          if (!srec) {
            secondaryByIso.set(dp.iso, {
              iso: dp.iso,
              display: String(rawDt).replace(/^~+/, "").replace(/\s*\(cont\.\)\s*$/i, ""),
              firstG: g,
              lastG: g,
              count: 1,
              exact: Boolean(m.ex),
              secondary: true
            });
          } else {
            srec.lastG = g;
            srec.count += 1;
          }
        }
      }
    }
    for (const [iso, srec] of secondaryByIso.entries()) {
      if (!byIso.has(iso)) byIso.set(iso, srec);
    }
    const sorted = Array.from(byIso.values()).sort((a, b) => a.iso.localeCompare(b.iso));
    _dateIndex = { byIso, sorted };
    return _dateIndex;
  }

  function resolveDateToPage(raw) {
    const parsed = parseHumanDateToIso(raw);
    if (!parsed) return null;
    const { byIso, sorted } = ensureDateIndex();
    if (!sorted.length) return null;

    if (parsed.partialMonthDay) {
      const hits = sorted.filter(r => r.iso.endsWith(parsed.partialMonthDay));
      if (!hits.length) return null;
      const h = hits[0];
      return { ...h, matchedIso: h.iso, exactDateMatch: true, allYearMatches: hits };
    }

    if (parsed.monthOnly) {
      const hit = sorted.find(r => r.iso.startsWith(parsed.iso));
      if (!hit) return null;
      return { ...hit, matchedIso: hit.iso, exactDateMatch: true };
    }

    if (byIso.has(parsed.iso)) {
      const hit = byIso.get(parsed.iso);
      return { ...hit, matchedIso: hit.iso, exactDateMatch: true };
    }

    // Nearest chronological entry on or after target date (or last available)
    const next = sorted.find(r => r.iso >= parsed.iso) || sorted[sorted.length - 1];
    return { ...next, matchedIso: next.iso, exactDateMatch: false, requestedIso: parsed.iso };
  }

  function ensureVocabCache() {
    if (_vocabCache) return _vocabCache;
    const freq = new Map();
    const entities = [];
    if (typeof window !== "undefined") {
      if (window.AUTHORS_DATA && Array.isArray(window.AUTHORS_DATA.authors)) {
        window.AUTHORS_DATA.authors.forEach(x => x && x.name && entities.push({ text: x.name, kind: "Author", count: x.count || 1 }));
      }
      if (window.FIGURES_DATA && Array.isArray(window.FIGURES_DATA.figures)) {
        window.FIGURES_DATA.figures.forEach(x => x && x.name && entities.push({ text: x.name, kind: "Figure", count: x.count || 1 }));
      }
      if (window.THEMES_DATA && Array.isArray(window.THEMES_DATA.themes)) {
        window.THEMES_DATA.themes.forEach(x => x && x.name && entities.push({ text: x.name, kind: "Theme", count: x.count || 1 }));
      }
    }
    if (typeof PAGES !== "undefined" && Array.isArray(PAGES)) {
      const step = Math.max(1, Math.floor(PAGES.length / 2500));
      for (let i = 0; i < PAGES.length; i += step) {
        const words = String(PAGES[i].x || "").toLowerCase().match(/[a-z]{4,}/g);
        if (!words) continue;
        for (const w of words) {
          freq.set(w, (freq.get(w) || 0) + 1);
        }
      }
    }
    const topWords = Array.from(freq.entries())
      .filter(([, c]) => c >= 3)
      .sort((a, b) => b[1] - a[1])
      .map(([w, c]) => ({ text: w, count: c }));
    _vocabCache = { entities, topWords };
    return _vocabCache;
  }

  function suggestCompletions(rawQuery, limit = 8) {
    const q = String(rawQuery || "").trim();
    if (q.length < 2) return [];
    const ql = q.toLowerCase();
    const out = [];

    // A. Date predictions (prefix on ISO or human date like "Sep 12" or "May 2024")
    const { sorted } = ensureDateIndex();
    const directDate = resolveDateToPage(q);
    if (directDate) {
      const pObj = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(directDate.firstG) : null;
      out.push({
        type: "date",
        value: directDate.matchedIso,
        label: directDate.exactDateMatch ? `${directDate.display} (${directDate.matchedIso})` : `Nearest: ${directDate.display} (${directDate.matchedIso})`,
        hint: `Vol ${pObj ? pObj.v : "?"} p. ${pObj ? pObj.l : directDate.firstG} · #${directDate.firstG} (${directDate.count}p)`,
        g: directDate.firstG
      });
    }
    for (const rec of sorted) {
      if (out.length >= limit) break;
      if (directDate && rec.iso === directDate.matchedIso) continue;
      if (rec.iso.startsWith(ql) || rec.display.toLowerCase().startsWith(ql)) {
        const pObj = typeof PAGE_BY_G !== "undefined" ? PAGE_BY_G.get(rec.firstG) : null;
        out.push({
          type: "date",
          value: rec.iso,
          label: `${rec.display} (${rec.iso})`,
          hint: `Vol ${pObj ? pObj.v : "?"} p. ${pObj ? pObj.l : rec.firstG} · #${rec.firstG} (${rec.count}p)`,
          g: rec.firstG
        });
      }
    }

    // B. Entity & corpus vocabulary predictions on the last token
    const lastTokMatch = q.match(/(?:^|\s)([a-zA-Z]{2,})$/);
    const prefix = lastTokMatch ? lastTokMatch[1].toLowerCase() : "";
    if (prefix.length >= 2) {
      const { entities, topWords } = ensureVocabCache();
      for (const ent of entities) {
        if (out.length >= limit) break;
        if (ent.text.toLowerCase().startsWith(prefix) && ent.text.toLowerCase() !== prefix) {
          const completed = q.slice(0, q.length - prefix.length) + ent.text;
          out.push({ type: "entity", value: completed, label: ent.text, hint: `${ent.kind} · ${ent.count}p` });
        }
      }
      for (const item of topWords) {
        if (out.length >= limit) break;
        if (item.text.startsWith(prefix) && item.text !== prefix) {
          const completed = q.slice(0, q.length - prefix.length) + item.text;
          out.push({ type: "word", value: completed, label: item.text, hint: `Archive term` });
        }
      }
    }
    return out.slice(0, limit);
  }

  window.Twelve.parseHumanDateToIso = parseHumanDateToIso;
  window.Twelve.resolveDateToPage = resolveDateToPage;
  window.Twelve.suggestCompletions = suggestCompletions;
})();

function resolveDirectPage(rawTerm) {
  const t = (rawTerm || "").trim().toLowerCase();
  if (!t) return null;

  // Check volume + local page syntax: "v2 p.615", "vol 2 page 615", "vol ii p 615"
  if (t.startsWith("v")) {
    const cleaned = t.replace("vol.", "v").replace("volume", "v").replace("vol", "v").replace("page", "p").replace("p.", "p");
    const parts = cleaned.slice(1).trim().split("p");
    if (parts.length === 2) {
      const vRaw = parts[0].trim().toUpperCase();
      const vMap = { "1": "I", "2": "II", "3": "III", "I": "I", "II": "II", "III": "III" };
      const vRoman = vMap[vRaw];
      const lNum = parseDigits(parts[1].trim());
      if (vRoman && !Number.isNaN(lNum)) {
        const hit = PAGES.find(p => p.v === vRoman && p.l === lNum) || null;
        return { page: hit, explicit: true };
      }
    }
  }

  // Check global page syntax: "page 2000", "p.2000", "p 2000", "#2000", or bare "2000"
  let explicit = false;
  let numStr = t;
  if (numStr.startsWith("page")) { explicit = true; numStr = numStr.slice(4).trim(); }
  else if (numStr.startsWith("p.")) { explicit = true; numStr = numStr.slice(2).trim(); }
  else if (numStr.startsWith("p ") || (numStr.startsWith("p") && numStr.length > 1 && numStr.charCodeAt(1) >= 48 && numStr.charCodeAt(1) <= 57)) {
    explicit = true;
    numStr = numStr.slice(1).trim();
  }
  else if (numStr.startsWith("#")) { explicit = true; numStr = numStr.slice(1).trim(); }

  const gNum = parseDigits(numStr);
  if (!Number.isNaN(gNum) && gNum >= 1) {
    return { page: PAGE_BY_G.get(gNum) || null, explicit };
  }

  // Check date jump syntax: "2024-03-15", "Sep 12, 2021", "3/15/2024", "May 2024"
  if (window.Twelve && typeof window.Twelve.resolveDateToPage === "function") {
    const dHit = window.Twelve.resolveDateToPage(rawTerm);
    if (dHit && dHit.firstG) {
      return { page: PAGE_BY_G.get(dHit.firstG) || null, explicit: true, dateHit: dHit };
    }
  }
  return null;
}

function parseBooleanQuery(raw) {
  const branches = raw.split(new RegExp("\\s+OR\\s+")).map(b => b.trim()).filter(Boolean);
  const parsedBranches = branches.map(branch => {
    const mustPhrases = [];
    const notPhrases = [];
    const mustTokens = [];
    const notTokens = [];
    let rest = branch;

    // Extract -"excluded phrase" and "exact phrase"
    const quoteRe = new RegExp('(-?)"([^"]+)"', 'g');
    rest = rest.replace(quoteRe, (_m, neg, phrase) => {
      const clean = phrase.trim();
      if (clean) {
        if (neg === "-") notPhrases.push(clean);
        else mustPhrases.push(clean);
      }
      return " ";
    });

    for (const rawTok of rest.split(new RegExp("\\s+")).filter(Boolean)) {
      if (rawTok.startsWith("-") && rawTok.length > 1) {
        notTokens.push(rawTok.slice(1).toLowerCase());
      } else {
        mustTokens.push(rawTok.toLowerCase());
      }
    }
    return { mustPhrases, notPhrases, mustTokens, notTokens };
  });
  return parsedBranches;
}

function runSearch(openDirectPeek = false) {
  const term = qEl.value.trim();
  const _vf = document.getElementById("volFilter")?.value || "";
  const _df = document.getElementById("dateFrom")?.value || "";
  const _dt = document.getElementById("dateTo")?.value || "";
  const hasFilter = Boolean(_vf || _df || _dt);
  const serenBox = document.getElementById("serendipity-box");

  if (!term && !hasFilter) {
    resEl.innerHTML = '';
    statsEl.textContent = `Indexed ${PAGES.length.toLocaleString()} pages. Supports "exact phrase", -exclude, OR, and page jumps (p.4293, v2 p.615).`;
    if (serenBox) serenBox.style.display = 'block';
    if (window.updateSparkline) window.updateSparkline(null);
    if (window.updateEntityPulse) window.updateEntityPulse(null, term);
    return;
  }

  const directInfo = term ? resolveDirectPage(term) : null;
  const directPage = directInfo ? directInfo.page : null;
  const isExplicitPageCmd = Boolean(directInfo && directInfo.explicit);

  if (term.length < 2 && !hasFilter && !directInfo) {
    resEl.innerHTML = '';
    statsEl.textContent = `Indexed ${PAGES.length.toLocaleString()} pages.`;
    if (serenBox) serenBox.style.display = 'block';
    if (window.updateSparkline) window.updateSparkline(null);
    if (window.updateEntityPulse) window.updateEntityPulse(null, term);
    return;
  }
  if (serenBox) serenBox.style.display = 'none';

  const branches = (!isExplicitPageCmd && term.length >= 2) ? parseBooleanQuery(term) : [];
  const useFuzzy = fuzzyEl.checked;
  const highlightSet = new Set();
  for (const b of branches) {
    for (const ph of b.mustPhrases) highlightSet.add(ph);
    for (const tk of b.mustTokens) if (tk.length >= 2) highlightSet.add(tk);
  }

  const exactHits = [];
  const fuzzyHits = [];

  if (directPage) {
    exactHits.push({ p: directPage, re: null, dist: -1 });
    if (openDirectPeek && window.openPeekDrawer) {
      window.openPeekDrawer(directPage.g);
    }
  }

  if (!isExplicitPageCmd) {
    for (const p of PAGES) {
      if (directPage && p.g === directPage.g) continue;
      if (!matchesFilters(p, _vf, _df, _dt)) continue;
      if (!branches.length) {
        exactHits.push({ p, re: null, dist: 0 });
        continue;
      }

      const lowerText = p.x.toLowerCase();
      let matchedExactBranch = false;
      let matchedFuzzyBranch = false;
      let bestFuzzyScore = 999;
      const fuzzyMatchedWords = new Set();

      for (const b of branches) {
        // Check exclusions first
        let excluded = false;
        for (const nph of b.notPhrases) {
          if (lowerText.includes(nph.toLowerCase())) { excluded = true; break; }
        }
        if (excluded) continue;
        for (const ntk of b.notTokens) {
          if (lowerText.includes(ntk)) { excluded = true; break; }
        }
        if (excluded) continue;

        // Check exact phrases and tokens
        let allPhrasesOk = true;
        for (const ph of b.mustPhrases) {
          if (!lowerText.includes(ph.toLowerCase())) { allPhrasesOk = false; break; }
        }
        if (!allPhrasesOk) continue;

        let allTokensExact = true;
        for (const tk of b.mustTokens) {
          if (!lowerText.includes(tk)) { allTokensExact = false; break; }
        }
        if (allTokensExact) {
          matchedExactBranch = true;
          break;
        }

        // Try fuzzy fallback for tokens >= 4 chars in this branch
        if (useFuzzy && b.mustTokens.some(t => t.length >= 4)) {
          const words = lowerText.match(new RegExp("[a-z0-9']{3,}", "g")) || [];
          let branchFuzzyOk = true;
          let branchScore = 0;
          for (const tk of b.mustTokens) {
            if (lowerText.includes(tk)) {
              fuzzyMatchedWords.add(tk);
              continue;
            }
            if (tk.length < 4) { branchFuzzyOk = false; break; }
            const maxD = tk.length >= 8 ? 2 : 1;
            let bestScore = 99;
            for (const w of words) {
              const d = w.startsWith(tk) ? 0 : editDist(tk, w);
              if (d <= maxD) {
                fuzzyMatchedWords.add(w);
                const score = d * 10 + Math.abs(w.length - tk.length);
                if (score < bestScore) bestScore = score;
              }
            }
            if (bestScore >= 99) { branchFuzzyOk = false; break; }
            branchScore += bestScore;
          }
          if (branchFuzzyOk) {
            matchedFuzzyBranch = true;
            if (branchScore < bestFuzzyScore) bestFuzzyScore = branchScore;
          }
        }
      }

      if (matchedExactBranch) {
        const alt = Array.from(highlightSet).map(w => escRe(w)).join('|');
        const re = alt ? new RegExp('(' + alt + ')', 'gi') : null;
        exactHits.push({ p, re, dist: 0 });
      } else if (matchedFuzzyBranch) {
        const allHi = new Set([...highlightSet, ...fuzzyMatchedWords]);
        const alt = Array.from(allHi).map(w => escRe(w)).join('|');
        const re = alt ? new RegExp('(' + alt + ')', 'gi') : null;
        fuzzyHits.push({ p, re, dist: bestFuzzyScore });
      }
    }
  }

  fuzzyHits.sort((a, b) => a.dist - b.dist || a.p.g - b.p.g);
  const hits = exactHits.concat(fuzzyHits);

  if (window.updateSparkline) window.updateSparkline(hits);
  if (window.updateEntityPulse) window.updateEntityPulse(hits, term);
  const fuzzyNote = fuzzyHits.length ? ` (${exactHits.length} exact, ${fuzzyHits.length} fuzzy)` : "";
  statsEl.textContent = `${hits.length.toLocaleString()} matching page(s)${fuzzyNote} out of ${PAGES.length.toLocaleString()} indexed.`;
  const qTerms = Array.from(highlightSet);
  resEl.innerHTML = hits.slice(0, 200).map(({ p, re }, idx) => renderPageCard(p, re, idx, qTerms)).join('');
}
qEl.addEventListener('input', () => runSearch(false));
qEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runSearch(true);
});
fuzzyEl.addEventListener('change', runSearch);

["volFilter", "dateFrom", "dateTo"].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("change", () => { if (typeof runSearch === "function") runSearch(); else if (typeof search === "function") search(); });
});
const clrBtn = document.getElementById("clearFilters");
if (clrBtn) clrBtn.addEventListener("click", () => {
  document.getElementById("volFilter").value = "";
  document.getElementById("dateFrom").value = "";
  document.getElementById("dateTo").value = "";
  if (typeof runSearch === "function") runSearch(); else if (typeof search === "function") search();
});




// --- Predictive Autocomplete Dropdown for Main Search Input (#q) ---
(function initSearchPredictiveDropdown() {
  if (!qEl || !qEl.parentElement) return;
  const wrap = qEl.parentElement;
  if (getComputedStyle(wrap).position === "static") wrap.style.position = "relative";

  const box = document.createElement("div");
  box.id = "twelve-predict-box";
  box.setAttribute("role", "listbox");
  box.style.cssText = "display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:1200;background:#111827;border:1px solid rgba(212,175,55,0.42);border-radius:10px;box-shadow:0 12px 28px rgba(0,0,0,0.55);overflow:hidden;max-height:260px;overflow-y:auto;";
  wrap.appendChild(box);

  let predItems = [];
  let selIdx = -1;

  function hidePredict() {
    box.style.display = "none";
    predItems = [];
    selIdx = -1;
  }

  function applyItem(it) {
    if (!it) return;
    hidePredict();
    if (it.type === "date" && it.g && typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(it.g);
      return;
    }
    qEl.value = it.value;
    runSearch(false);
    qEl.focus();
  }

  function renderPredict() {
    if (!(window.Twelve && typeof window.Twelve.suggestCompletions === "function")) return;
    predItems = window.Twelve.suggestCompletions(qEl.value, 7);
    if (!predItems.length) { hidePredict(); return; }
    selIdx = -1;
    box.innerHTML = predItems.map((it, idx) => {
      const badge = it.type === "date" ? "DATE" : (it.type === "entity" ? "INDEX" : "TERM");
      const badgeCol = it.type === "date" ? "#7ee2ce" : "#f3d98b";
      return `<div data-pred-idx="${idx}" role="option" style="display:flex;justify-content:space-between;align-predItems:center;gap:10px;padding:7px 11px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.06);font-size:0.8rem;">
        <div style="display:flex;align-predItems:center;gap:7px;min-width:0;">
          <span style="font-family:'JetBrains Mono',monospace;font-size:0.62rem;padding:1px 5px;border-radius:4px;border:1px solid rgba(255,255,255,0.18);color:${badgeCol};">${badge}</span>
          <span style="color:#f3efe6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.label)}</span>
        </div>
        <span style="font-family:'JetBrains Mono',monospace;font-size:0.69rem;color:#94a3b8;flex-shrink:0;">${esc(it.hint || "")}</span>
      </div>`;
    }).join("");
    box.style.display = "block";
    box.querySelectorAll("[data-pred-idx]").forEach(row => {
      row.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        applyItem(predItems[Number(row.dataset.predIdx)]);
      });
    });
  }

  function highlightSel() {
    box.querySelectorAll("[data-pred-idx]").forEach((row, i) => {
      row.style.background = (i === selIdx) ? "rgba(212,175,55,0.18)" : "transparent";
    });
  }

  qEl.addEventListener("input", renderPredict);
  qEl.addEventListener("blur", () => setTimeout(hidePredict, 140));
  qEl.addEventListener("keydown", (e) => {
    if (box.style.display === "none" || !predItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selIdx = (selIdx + 1) % predItems.length;
      highlightSel();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selIdx = (selIdx - 1 + predItems.length) % predItems.length;
      highlightSel();
    } else if (e.key === "Tab" && predItems.length) {
      e.preventDefault();
      applyItem(predItems[selIdx >= 0 ? selIdx : 0]);
    } else if (e.key === "Enter" && selIdx >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      applyItem(predItems[selIdx]);
    } else if (e.key === "Escape") {
      hidePredict();
    }
  }, true);
})();


// --- Prevent iOS Safari Auto-Zoom on All Inputs/Selects (<16px) & Reset Viewport on Blur ---
(function initMobileInputNoZoom() {
  if (!document.getElementById("twelve-mobile-nozoom-css")) {
    const st = document.createElement("style");
    st.id = "twelve-mobile-nozoom-css";
    st.textContent = `
      @media (pointer: coarse), (max-width: 768px) {
        input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
        select,
        textarea {
          font-size: 16px !important;
          -webkit-text-size-adjust: 100%;
          touch-action: manipulation;
        }
      }
    `;
    document.head.appendChild(st);
  }

  document.addEventListener("focusout", (e) => {
    const t = e.target;
    if (!t || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    setTimeout(() => {
      const active = document.activeElement;
      if (active && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) return;
      const vp = document.querySelector('meta[name="viewport"]');
      if (!vp) return;
      const orig = vp.getAttribute("content") || "width=device-width, initial-scale=1";
      if (!/maximum-scale/i.test(orig)) {
        vp.setAttribute("content", orig + ", maximum-scale=1.0");
        requestAnimationFrame(() => vp.setAttribute("content", orig));
      }
    }, 60);
  });
})();


// --- In-Reader Passage Search Panel (keeps reading context without exiting to Home) ---
(function initInReaderSearch() {
  let lastQuery = "";
  let lastHits = [];

  function ensureInReaderPanel() {
    let panel = document.getElementById("twelve-inreader-search-panel");
    if (panel) return panel;
    const subEl = document.getElementById("peek-sub");
    const drawer = document.getElementById("peek-drawer");
    if (!drawer) return null;

    panel = document.createElement("div");
    panel.id = "twelve-inreader-search-panel";
    panel.style.cssText = [
      "display:none",
      "flex-direction:column",
      "gap:8px",
      "padding:10px 14px",
      "background:rgba(13,17,24,0.97)",
      "border-bottom:1px solid rgba(212,175,55,0.34)",
      "max-height:46vh",
      "z-index:20"
    ].join(";");

    panel.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <input id="twelve-inreader-q" type="search" placeholder="Search passages in archive (phrase, -exclude, OR)..." autocomplete="off"
          style="flex:1;min-width:180px;padding:6px 10px;border-radius:7px;border:1px solid rgba(212,175,55,0.38);background:#090c12;color:#f3efe6;font-size:16px;outline:none;" />
        <select id="twelve-inreader-vol" style="padding:6px 8px;border-radius:7px;border:1px solid rgba(255,255,255,0.16);background:#141923;color:#e6edf3;font-size:14px;">
          <option value="">All Vols</option>
          <option value="I">Vol I</option>
          <option value="II">Vol II</option>
          <option value="III">Vol III</option>
        </select>
        <span id="twelve-inreader-count" style="font-size:0.75rem;color:#9aa6bd;white-space:nowrap;"></span>
        <button type="button" id="twelve-inreader-close" class="btn-card-act" style="padding:4px 9px;">&times; Hide</button>
      </div>
      <div id="twelve-inreader-list" style="overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px;"></div>
    `;

    if (subEl && subEl.parentNode) {
      subEl.parentNode.insertBefore(panel, subEl.nextSibling);
    } else {
      drawer.prepend(panel);
    }

    const inp = panel.querySelector("#twelve-inreader-q");
    const volSel = panel.querySelector("#twelve-inreader-vol");
    const closeBtn = panel.querySelector("#twelve-inreader-close");

    inp.addEventListener("input", () => executeInReaderQuery(inp.value));
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        executeInReaderQuery(inp.value);
        if (lastHits.length) jumpToInReaderHit(lastHits[0]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        panel.style.display = "none";
      }
    });
    volSel.addEventListener("change", () => executeInReaderQuery(inp.value));
    closeBtn.addEventListener("click", () => { panel.style.display = "none"; });

    if (!window._twelveInReaderEscWired) {
      window._twelveInReaderEscWired = true;
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const p = document.getElementById("twelve-inreader-search-panel");
        if (p && p.style.display === "flex") {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          p.style.display = "none";
        }
      }, true);
    }

    // Add a compact "Search" toggle button in the peek header if not yet present
    const closePeekBtn = document.getElementById("peek-close-btn");
    if (closePeekBtn && closePeekBtn.parentNode && !document.getElementById("peek-inreader-toggle-btn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "peek-inreader-toggle-btn";
      btn.className = "btn-card-act";
      btn.title = "Search passages inside the reader";
      btn.textContent = "Search";
      btn.addEventListener("click", () => {
        if (panel.style.display === "flex") {
          panel.style.display = "none";
        } else {
          window.openInReaderSearch(lastQuery || "");
        }
      });
      closePeekBtn.parentNode.insertBefore(btn, closePeekBtn);
    }

    return panel;
  }

  function jumpToInReaderHit(hit) {
    if (!hit || !hit.p) return;
    const panel = document.getElementById("twelve-inreader-search-panel");
    if (panel) panel.style.display = "none";
    const toggleBtn = document.getElementById("peek-inreader-toggle-btn");
    if (toggleBtn && lastHits.length) {
      toggleBtn.textContent = `Hits (${lastHits.length})`;
      toggleBtn.classList.add("is-starred");
    }
    if (typeof window.openPeekDrawer === "function") {
      window.openPeekDrawer(hit.p.g, hit.terms || []);
    }
  }

  function executeInReaderQuery(raw) {
    const panel = ensureInReaderPanel();
    if (!panel) return;
    const listEl = panel.querySelector("#twelve-inreader-list");
    const countEl = panel.querySelector("#twelve-inreader-count");
    const volVal = panel.querySelector("#twelve-inreader-vol")?.value || "";
    const term = String(raw || "").trim();
    lastQuery = term;

    if (!term || term.length < 2) {
      lastHits = [];
      countEl.textContent = "Type 2+ chars";
      listEl.innerHTML = "";
      return;
    }

    countEl.textContent = "Searching...";

    try {
      // Self-contained boolean/phrase parser (no external dependency order issues)
      const mustPhrases = [];
      const notTerms = [];
      let rem = term.replace(/"([^"]+)"/g, (_, ph) => {
        if (ph.trim()) mustPhrases.push(ph.trim().toLowerCase());
        return " ";
      });
      const mustTokens = [];
      for (const rawTok of rem.split(/\s+/).filter(Boolean)) {
        if (/^(OR|AND)$/i.test(rawTok)) continue;
        if (rawTok.startsWith("-") && rawTok.length > 1) {
          notTerms.push(rawTok.slice(1).toLowerCase());
        } else {
          mustTokens.push(rawTok.toLowerCase());
        }
      }

      const cleanTerms = Array.from(new Set([...mustPhrases, ...mustTokens.filter(t => t.length >= 2)]));
      const escPattern = cleanTerms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      let re = null;
      try {
        re = escPattern ? new RegExp("(" + escPattern + ")", "gi") : null;
      } catch (_) {
        re = null;
      }

      const allPages = (typeof PAGES !== "undefined" && Array.isArray(PAGES) && PAGES.length)
        ? PAGES
        : ((typeof PAGE_BY_G !== "undefined" && PAGE_BY_G.size) ? Array.from(PAGE_BY_G.values()) : []);

      const hits = [];
      for (let i = 0; i < allPages.length; i++) {
        const p = allPages[i];
        if (!p) continue;
        if (volVal && p.v !== volVal) continue;
        const low = (p.x || "").toLowerCase();
        if (mustPhrases.length && !mustPhrases.every(ph => low.includes(ph))) continue;
        if (mustTokens.length && !mustTokens.every(tk => low.includes(tk))) continue;
        if (notTerms.length && notTerms.some(nt => low.includes(nt))) continue;
        hits.push({ p, terms: cleanTerms, re });
      }

      lastHits = hits;
      countEl.textContent = `${hits.length.toLocaleString()} page${hits.length === 1 ? "" : "s"}`;

      if (!hits.length) {
        listEl.innerHTML = `<div style="padding:10px;color:#9aa6bd;font-size:0.82rem;">No passages matched "${esc(term)}".</div>`;
        return;
      }

      const shown = hits.slice(0, 60);
      listEl.innerHTML = shown.map((h, idx) => {
        const p = h.p;
        const fullTxt = (typeof window.formatOcrForDisplay === "function") ? window.formatOcrForDisplay(p.x || "") : (p.x || "");
        const snipObj = typeof makeCompactSnippet === "function" ? makeCompactSnippet(fullTxt, h.terms) : { compact: fullTxt.slice(0, 220), truncated: fullTxt.length > 220 };
        const snipHtml = h.re ? esc(snipObj.compact).replace(h.re, "<mark>$1</mark>") : esc(snipObj.compact);
        const dt = (typeof window.formatPageDateDisplay === "function") ? window.formatPageDateDisplay(p).text : (p.d || "");
        return `
          <div data-ir-card="${idx}" style="text-align:left;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);color:#eef2fa;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.74rem;color:#f5d77f;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span>Vol ${esc(p.v || "?")} &middot; p. ${p.l || p.g} <span style="color:#8e9bb0;">(#${p.g})</span></span>
                ${dt ? `<span style="color:#9aa6bd;">${esc(dt)}</span>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${snipObj.truncated ? `<button type="button" data-ir-expand="${idx}" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Full Text</button>` : ""}
                <button type="button" data-ir-jump="${idx}" class="btn-card-act is-starred" style="padding:2px 8px;font-size:0.7rem;">Open Page &rarr;</button>
              </div>
            </div>
            <div data-ir-body="${idx}" style="font-size:0.82rem;line-height:1.5;color:#e2e7f2;white-space:pre-wrap;word-break:break-word;user-select:text;">${snipHtml}</div>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll("[data-ir-jump]").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const hit = shown[Number(btn.dataset.irJump)];
          jumpToInReaderHit(hit);
        });
      });

      listEl.querySelectorAll("[data-ir-expand]").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.irExpand);
          const hit = shown[idx];
          const bodyEl = listEl.querySelector(`[data-ir-body="${idx}"]`);
          if (!hit || !bodyEl) return;
          const expanded = btn.dataset.expanded === "1";
          const fullTxt = (typeof window.formatOcrForDisplay === "function") ? window.formatOcrForDisplay(hit.p.x || "") : (hit.p.x || "");
          if (expanded) {
            const snipObj = typeof makeCompactSnippet === "function" ? makeCompactSnippet(fullTxt, hit.terms) : { compact: fullTxt.slice(0, 220) };
            bodyEl.innerHTML = hit.re ? esc(snipObj.compact).replace(hit.re, "<mark>$1</mark>") : esc(snipObj.compact);
            btn.dataset.expanded = "0";
            btn.textContent = "Full Text";
          } else {
            bodyEl.innerHTML = hit.re ? esc(fullTxt).replace(hit.re, "<mark>$1</mark>") : esc(fullTxt);
            btn.dataset.expanded = "1";
            btn.textContent = "Collapse";
          }
        });
      });
    } catch (err) {
      console.error("[InReaderSearch]", err);
      countEl.textContent = "Search error";
      listEl.innerHTML = `<div style="padding:10px;color:#fca5a5;font-size:0.8rem;">${esc(err && err.message ? err.message : String(err))}</div>`;
    }
  }

  window.openInReaderSearch = function(query) {
    const panel = ensureInReaderPanel();
    if (!panel) return;
    panel.style.display = "flex";
    const inp = panel.querySelector("#twelve-inreader-q");
    if (inp) {
      if (typeof query === "string") inp.value = query;
      executeInReaderQuery(inp.value);
      setTimeout(() => { inp.focus(); inp.select(); }, 20);
    }
  };

  window.__twelveOpenInReaderSearch = function(query) {
    ensureInReaderPanel();
    const p = document.getElementById("twelve-inreader-search-panel");
    const inp = document.getElementById("twelve-inreader-q");
    if (p) p.style.display = "flex";
    if (inp && typeof query === "string") {
      inp.value = query;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.focus();
      inp.select();
    }
  };
})();
