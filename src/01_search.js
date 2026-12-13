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


