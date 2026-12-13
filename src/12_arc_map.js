// Standalone Codex Idea & Scripture Resonance Arc Map (easy to remove: delete src/12_arc_map.js & rebuild)
(function initTwelveArcMap() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;

  const COLLAPSE_KEY = "twelve_arc_map_collapsed_v1";
  const TOTAL_PAGES = PAGES.reduce((mx, p) => Math.max(mx, Number(p.g) || 0), PAGES.length) || 9610;
  const PAGE_BY_G = (window.Twelve && window.Twelve.PAGE_BY_G) || new Map(PAGES.map(p => [Number(p.g), p]));

  // Find volume boundaries on the 1..TOTAL_PAGES axis
  const volBounds = [];
  let curVol = null;
  for (const p of PAGES) {
    const g = Number(p.g);
    const v = String(p.v || "I");
    if (v !== curVol) {
      if (volBounds.length) volBounds[volBounds.length - 1].end = g - 1;
      volBounds.push({ vol: v, start: g, end: TOTAL_PAGES });
      curVol = v;
    }
  }

  const CURATED_CONCEPTS = [
    // Thinkers & Figures
    ["Plato", "thinker", /\bPlato(?:'s)?\b/i],
    ["Aristotle", "thinker", /\bAristotle(?:'s)?\b/i],
    ["Socrates", "thinker", /\bSocrates\b/i],
    ["Immanuel Kant", "thinker", /\bKant(?:'s|ian)?\b/i],
    ["Hegel", "thinker", /\bHegel(?:'s|ian)?\b/i],
    ["Nietzsche", "thinker", /\bNietzsche(?:'s|an)?\b/i],
    ["Kierkegaard", "thinker", /\bKierkegaard(?:'s)?\b/i],
    ["Spinoza", "thinker", /\bSpinoza(?:'s)?\b/i],
    ["Thomas Hobbes", "thinker", /\bHobbes(?:'s|ian)?\b/i],
    ["Descartes", "thinker", /\bDescartes\b|\bCartesian\b/i],
    ["Schopenhauer", "thinker", /\bSchopenhauer(?:'s)?\b/i],
    ["Epictetus", "thinker", /\bEpictetus\b/i],
    ["Marcus Aurelius", "thinker", /\bMarcus\s+Aurelius\b/i],
    ["Seneca", "thinker", /\bSeneca\b/i],
    ["Augustine", "thinker", /\bAugustine\b/i],
    ["Aquinas", "thinker", /\bAquinas\b/i],
    ["Carl Jung", "thinker", /\bJung(?:'s|ian)?\b/i],
    ["Freud", "thinker", /\bFreud(?:'s|ian)?\b/i],
    ["Dostoevsky", "thinker", /\bDostoevsky(?:'s)?\b/i],
    ["Tolstoy", "thinker", /\bTolstoy(?:'s)?\b/i],
    ["C.S. Lewis", "thinker", /\bC\.?\s*S\.?\s*Lewis\b/i],
    ["Simone Weil", "thinker", /\bSimone\s+Weil\b/i],
    ["Rumi", "thinker", /\bRumi\b/i],
    ["Ibn Arabi", "thinker", /\bIbn\s+Arabi\b/i],
    ["Al-Ghazali", "thinker", /\bGhazali\b/i],
    ["Maimonides", "thinker", /\bMaimonides\b/i],
    ["Shankara", "thinker", /\bShankara\b/i],
    ["Patanjali", "thinker", /\bPatanjali\b/i],
    ["Buddha", "thinker", /\bBuddha\b/i],
    ["Confucius", "thinker", /\bConfucius\b/i],
    ["Lao Tzu", "thinker", /\bLao\s*(?:Tzu|Zi)\b/i],
    ["Emerson", "thinker", /\bEmerson\b/i],
    ["Thoreau", "thinker", /\bThoreau\b/i],
    ["William James", "thinker", /\bWilliam\s+James\b/i],
    ["Wittgenstein", "thinker", /\bWittgenstein\b/i],
    ["Heidegger", "thinker", /\bHeidegger\b/i],
    ["Camus", "thinker", /\bCamus\b/i],
    ["Sartre", "thinker", /\bSartre\b/i],

    // Core Philosophical, Psychological & Spiritual Ideas
    ["Individuation", "idea", /\bindividuat(?:ion|ed|ing)\b/i],
    ["Logos", "idea", /\bLogos\b/i],
    ["Atman / Self", "idea", /\bAtman\b/i],
    ["Brahman", "idea", /\bBrahman\b/i],
    ["Moksha / Liberation", "idea", /\bMoksha\b/i],
    ["Karma", "idea", /\bKarma\b/i],
    ["Dharma", "idea", /\bDharma\b/i],
    ["Nirvana", "idea", /\bNirvana\b/i],
    ["Tao", "idea", /\bTao\b/i],
    ["Ego & Shadow", "idea", /\b(?:the\s+)?Shadow\b|\bEgo\b/i],
    ["Archetypes", "idea", /\barchetyp(?:e|es|al)\b/i],
    ["Consciousness", "idea", /\bconsciousness\b/i],
    ["Free Will", "idea", /\bfree\s+will\b/i],
    ["Determinism", "idea", /\bdeterminis(?:m|tic)\b/i],
    ["Morality & Ethics", "idea", /\bmorality\b|\bethics\b/i],
    ["Virtue", "idea", /\bvirtue(?:s|ous)?\b/i],
    ["Suffering & Theodicy", "idea", /\btheodicy\b|\bsuffering\b/i],
    ["Grace & Redemption", "idea", /\bredemption\b|\bgrace\b/i],
    ["Mercy & Forgiveness", "idea", /\bforgiveness\b|\bmercy\b/i],
    ["Covenant", "idea", /\bcovenant\b/i],
    ["Eschatology", "idea", /\beschatolog(?:y|ical)\b/i],
    ["Metaphysics", "idea", /\bmetaphysic(?:s|al)\b/i],
    ["Epistemology", "idea", /\bepistemolog(?:y|ical)\b/i],
    ["Phenomenology", "idea", /\bphenomenolog(?:y|ical)\b/i],
    ["Existentialism", "idea", /\bexistential(?:ism|ist)?\b/i],
    ["Stoicism", "idea", /\bstoic(?:s|ism)?\b/i],
    ["Gnosticism", "idea", /\bgnostic(?:s|ism)?\b/i],
    ["Mysticism", "idea", /\bmystic(?:s|ism|al)?\b/i],
    ["Non-Duality", "idea", /\bnon-?dual(?:ity)?\b|\badvaita\b/i],
    ["Trinity", "idea", /\bTrinity\b/i],
    ["Incarnation", "idea", /\bincarnation\b/i],
    ["Resurrection", "idea", /\bresurrection\b/i],
    ["Prophecy", "idea", /\bprophec(?:y|ies)\b/i],
    ["Wisdom / Sophia", "idea", /\bSophia\b|\bwisdom\b/i],
    ["Aesthetics & Beauty", "idea", /\baesthetic(?:s)?\b/i],
    ["Etymology & Language", "idea", /\betymolog(?:y|ical)\b/i],
    ["Identity Politics", "idea", /\bidentity\s+politics\b/i],
    ["Sovereignty", "idea", /\bsovereign(?:ty)?\b/i],
  ];

  const STOP_HEADINGS = new Set([
    "note", "notes", "cont", "continued", "page", "volume", "vol", "part", "book",
    "chapter", "summary", "introduction", "conclusion", "review", "update", "todo",
    "search", "question", "questions", "answer", "answers", "example", "examples",
    "definition", "definitions", "quote", "quotes", "sketch", "star", "date",
    "and they say"
  ]);

  let cachedNodes = null;
  function getCodexIdeaAndScriptureNodes() {
    if (cachedNodes) return cachedNodes;
    const nodeMap = new Map();

    const addOccurrence = (key, label, kind, g) => {
      let node = nodeMap.get(key);
      if (!node) {
        node = { key, label, kind, pages: [] };
        nodeMap.set(key, node);
      }
      if (!node.pages.includes(g)) node.pages.push(g);
    };

    if (typeof window.__twelveGetCodexCitations === "function") {
      const cites = window.__twelveGetCodexCitations() || [];
      for (const c of cites) {
        for (const p of (c.pages || [])) {
          addOccurrence(`scr:${c.key}`, c.label, "scripture", Number(p.g));
        }
      }
    }

    const bulletHeadingRx = /(?:^|\n)\s*[•●▪▸\-*]\s*([A-Z][A-Za-z0-9'’\-/& ]{2,36})(?=\s*(?:\n|[:\-–—(]|$))/g;

    for (const pg of PAGES) {
      const txt = typeof pg.x === "string" ? pg.x : "";
      if (!txt) continue;
      const g = Number(pg.g);

      for (const [label, kind, rx] of CURATED_CONCEPTS) {
        if (rx.test(txt)) {
          addOccurrence(`${kind}:${label}`, label, kind, g);
        }
      }

      bulletHeadingRx.lastIndex = 0;
      let m;
      while ((m = bulletHeadingRx.exec(txt)) !== null) {
        const raw = m[1].replace(/\s+/g, " ").trim();
        const norm = raw.toLowerCase();
        if (norm.length < 4 || norm.length > 34) continue;
        if (STOP_HEADINGS.has(norm)) continue;
        if (/^\d+$/.test(norm)) continue;
        const titleLabel = raw
          .split(" ")
          .map(w => w.length <= 2 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())
          .join(" ");
        const key = `theme:${norm}`;
        if (!nodeMap.has(`idea:${titleLabel}`) && !nodeMap.has(`thinker:${titleLabel}`)) {
          addOccurrence(key, titleLabel, "idea", g);
        }
      }
    }

    const nodes = [];
    for (const node of nodeMap.values()) {
      if (node.pages.length >= 2 && node.pages.length <= 180) {
        node.pages.sort((a, b) => a - b);
        nodes.push(node);
      }
    }
    cachedNodes = nodes;
    return nodes;
  }

  const mountAnchor = document.getElementById("search-collapsible-wrap") || document.getElementById("search-shell");
  if (!mountAnchor || !mountAnchor.parentNode) return;

  if (!document.getElementById("twelve-arc-map-touch-css")) {
    const st = document.createElement("style");
    st.id = "twelve-arc-map-touch-css";
    st.textContent = "@media (pointer: coarse) { #arc-map-focus-input { font-size: 16px !important; } }";
    document.head.appendChild(st);
  }

  const shell = document.createElement("section");
  shell.id = "twelve-arc-map-shell";
  shell.style.cssText = "max-width:1120px;margin:0 auto 14px;padding:10px 14px;border-radius:12px;background:rgba(10,12,18,0.82);border:1px solid rgba(212,175,55,0.24);box-shadow:0 8px 24px rgba(0,0,0,0.28);";

  const isCollapsedInit = localStorage.getItem(COLLAPSE_KEY) === "1";

  shell.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:0.78rem;letter-spacing:0.06em;text-transform:uppercase;color:#f5d77f;font-weight:600;">Codex Resonance Map</span>
        <span id="arc-map-stats" style="font-size:0.72rem;color:#a8a29e;"></span>
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
        <div id="arc-map-filters" style="display:${isCollapsedInit ? "none" : "inline-flex"};gap:4px;align-items:center;flex-wrap:wrap;">
          <button type="button" data-arc-filter="all" class="btn-card-act is-starred" style="padding:2px 8px;font-size:0.7rem;">All</button>
          <button type="button" data-arc-filter="idea" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Ideas &amp; Themes</button>
          <button type="button" data-arc-filter="thinker" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Thinkers</button>
          <button type="button" data-arc-filter="scripture" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;">Scriptures</button>
          <input type="text" id="arc-map-focus-input" placeholder="Focus idea (e.g. Kant, Grace)..." style="width:165px;max-width:44vw;background:rgba(255,255,255,0.07);border:1px solid rgba(212,175,55,0.28);border-radius:6px;color:#f3efe6;padding:3px 7px;font-size:0.72rem;" />
          <button type="button" id="arc-map-clear-btn" data-arc-clear-focus="1" class="btn-card-act" style="display:none;padding:2px 8px;font-size:0.7rem;color:#fde68a;border-color:rgba(212,175,55,0.45);">&times; Clear</button>
        </div>
        <button type="button" id="arc-map-toggle" class="btn-card-act" style="padding:2px 9px;font-size:0.7rem;">${isCollapsedInit ? "Show Arc Map" : "Hide"}</button>
      </div>
    </div>
    <div id="arc-map-body" style="display:${isCollapsedInit ? "none" : "block"};margin-top:8px;">
      <div id="arc-map-stage" style="position:relative;width:100%;border-radius:8px;overflow:hidden;background:#050608;border:1px solid rgba(255,255,255,0.07);">
        <canvas id="twelve-arc-canvas" style="display:block;width:100%;height:205px;cursor:crosshair;touch-action:none;-webkit-user-select:none;user-select:none;"></canvas>
        <div id="arc-map-tooltip" style="pointer-events:none;position:absolute;top:7px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;font-size:0.73rem;color:#e7e5e4;text-shadow:0 1px 3px #000;">
          <span id="arc-map-hover-left" style="color:#a8a29e;flex:1;min-width:0;line-height:1.35;">Hover or drag baseline &middot; Click anywhere on map to pin &amp; inspect connections</span>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <span id="arc-map-hover-right" style="color:#f5d77f;font-family:'JetBrains Mono',monospace;"></span>
            <button type="button" id="arc-map-pin-btn" class="btn-card-act" style="display:none;pointer-events:auto;padding:2px 8px;font-size:0.69rem;background:rgba(15,23,42,0.92);">Unpin</button>
            <button type="button" id="arc-map-open-btn" class="btn-card-act is-starred" style="display:none;pointer-events:auto;padding:2px 8px;font-size:0.69rem;background:rgba(15,23,42,0.92);">Open &nearr;</button>
          </div>
        </div>
      </div>
      <div id="arc-map-connections" style="display:none;margin-top:7px;padding:7px 10px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(212,175,55,0.18);font-size:0.74rem;line-height:1.5;"></div>
    </div>
  `;

  mountAnchor.parentNode.insertBefore(shell, mountAnchor);

  const bodyEl = document.getElementById("arc-map-body");
  const stageEl = document.getElementById("arc-map-stage");
  const filtersEl = document.getElementById("arc-map-filters");
  const focusInput = document.getElementById("arc-map-focus-input");
  const clearFocusBtnEl = document.getElementById("arc-map-clear-btn");
  const toggleBtn = document.getElementById("arc-map-toggle");
  const statsEl = document.getElementById("arc-map-stats");
  const canvas = document.getElementById("twelve-arc-canvas");
  const hoverLeft = document.getElementById("arc-map-hover-left");
  const hoverRight = document.getElementById("arc-map-hover-right");
  const pinBtn = document.getElementById("arc-map-pin-btn");
  const openBtn = document.getElementById("arc-map-open-btn");
  const connectionsEl = document.getElementById("arc-map-connections");

  let filterKind = "all";
  let focusQuery = "";
  let hoverG = null;
  let pinnedG = null;
  let activeResolvedG = null;
  let cachedGraph = null;

  const escArcHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function buildArcGraph(kind, focusStr) {
    const nodes = getCodexIdeaAndScriptureNodes();
    const arcs = [];
    const pageDensity = new Float32Array(TOTAL_PAGES + 1);
    const pageTopics = new Map();
    const needle = (focusStr || "").trim().toLowerCase();

    let activeNodes = 0;
    for (const n of nodes) {
      if (kind !== "all" && n.kind !== kind) continue;
      if (needle && !n.label.toLowerCase().includes(needle)) continue;
      activeNodes += 1;

      const pgs = n.pages;
      for (const g of pgs) {
        if (g >= 1 && g <= TOTAL_PAGES) {
          pageDensity[g] += 1;
          if (!pageTopics.has(g)) pageTopics.set(g, []);
          pageTopics.get(g).push({ label: n.label, kind: n.kind, count: pgs.length, pages: pgs });
        }
      }
      for (let i = 0; i < pgs.length - 1; i++) {
        arcs.push({ g1: pgs[i], g2: pgs[i + 1], label: n.label, kind: n.kind });
      }
      if (pgs.length > 2) {
        arcs.push({ g1: pgs[0], g2: pgs[pgs.length - 1], label: n.label, kind: n.kind });
      }
    }
    return { arcs, pageDensity, pageTopics, activeNodes };
  }

  function arcColor(g1, g2, kind, alpha) {
    const spanRatio = Math.min(1, Math.abs(g2 - g1) / TOTAL_PAGES);
    let hue;
    if (kind === "thinker") {
      hue = Math.round(48 - spanRatio * 24);
    } else if (kind === "scripture") {
      hue = Math.round(335 - spanRatio * 45);
    } else {
      hue = Math.round(265 - spanRatio * 155);
    }
    return `hsla(${hue}, 82%, 60%, ${alpha})`;
  }

  function renderConnectionsTray(bestG, bestTopics, isPinned) {
    if (!connectionsEl) return;
    if (!isPinned) {
      connectionsEl.style.display = "none";
      return;
    }
    if (!bestTopics || !bestTopics.length) {
      const p = PAGE_BY_G.get(bestG);
      const lbl = p ? `Vol ${p.v} p. ${p.l}` : `Page #${bestG}`;
      connectionsEl.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="color:#a8a29e;">Pinned at <strong style="color:#f5d77f;">${escArcHtml(lbl)}</strong> &mdash; no recurring theme indexed right on this page.</span>
        <button type="button" data-arc-open-g="${bestG}" class="btn-card-act is-starred" style="padding:2px 8px;font-size:0.7rem;">Open ${escArcHtml(lbl)} &nearr;</button>
      </div>`;
      connectionsEl.style.display = "block";
      return;
    }

    const sorted = [...bestTopics].sort((a, b) => a.count - b.count);
    const seen = new Set();
    const uniqueTopics = [];
    for (const t of sorted) {
      if (!seen.has(t.label)) {
        seen.add(t.label);
        uniqueTopics.push(t);
      }
    }

    // Collect connected pages grouped by topic
    let html = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
      <span style="color:#f5d77f;font-weight:600;">Pinned Connections at ${(() => { const p = PAGE_BY_G.get(bestG); return p ? `Vol ${p.v} p. ${p.l}` : `Page #${bestG}`; })()}</span>
      <span style="color:#a8a29e;font-size:0.69rem;">Click any topic to isolate its arcs &middot; Click any page badge to open in reader</span>
    </div>`;

    for (const t of uniqueTopics.slice(0, 8)) {
      const pagePills = t.pages.map(g => {
        const p = PAGE_BY_G.get(g);
        const lbl = p ? `Vol ${p.v} p.${p.l}` : `#${g}`;
        const isCurrent = g === bestG;
        return `<button type="button" data-arc-open-g="${g}" class="btn-card-act ${isCurrent ? "is-starred" : ""}" style="padding:1px 6px;font-size:0.67rem;">${escArcHtml(lbl)}</button>`;
      }).join(" ");

      html += `
        <div style="display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;margin-top:4px;padding-top:4px;border-top:1px dashed rgba(255,255,255,0.07);">
          <button type="button" data-arc-topic="${escArcHtml(t.label)}" class="btn-card-act" style="padding:1px 7px;font-size:0.7rem;color:#fde68a;border-color:rgba(212,175,55,0.38);">${escArcHtml(t.label)}</button>
          <button type="button" data-arc-lineage-topic="${escArcHtml(t.label)}" class="btn-card-act" title="Trace Volume I-III lineage for ${escArcHtml(t.label)}" style="padding:1px 6px;font-size:0.66rem;color:#93c5fd;border-color:rgba(138,180,248,0.38);">Lineage &nearr;</button>
          <span style="color:#a8a29e;font-size:0.68rem;">&rarr;</span>
          <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">${pagePills}</div>
        </div>
      `;
    }

    connectionsEl.innerHTML = html;
    connectionsEl.style.display = "block";
  }

  function drawArcMap() {
    if (!canvas || bodyEl.style.display === "none") return;
    if (clearFocusBtnEl) {
      clearFocusBtnEl.style.display = (focusQuery && focusQuery.trim()) ? "inline-block" : "none";
    }
    if (!cachedGraph) cachedGraph = buildArcGraph(filterKind, focusQuery);
    const { arcs, pageDensity, pageTopics, activeNodes } = cachedGraph;

    if (statsEl) {
      statsEl.textContent = `${arcs.length.toLocaleString()} arcs across ${activeNodes.toLocaleString()} recurring ${filterKind === "all" ? "ideas, thinkers & scriptures" : filterKind + "s"}`;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(320, Math.floor(rect.width || 900));
    const H = 205;
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const padX = 16;
    const drawW = W - padX * 2;
    const baseY = H - 34;
    const maxRadius = baseY - 26;
    const gToX = (g) => padX + ((g - 1) / Math.max(1, TOTAL_PAGES - 1)) * drawW;

    // 1. Volume segments along baseline
    for (let i = 0; i < volBounds.length; i++) {
      const vb = volBounds[i];
      const x1 = gToX(vb.start);
      const x2 = gToX(vb.end);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.14)" : "rgba(212,175,55,0.16)";
      ctx.fillRect(x1, baseY, Math.max(1, x2 - x1), 2);

      ctx.fillStyle = "rgba(214,211,209,0.55)";
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillText(`Vol ${vb.vol}`, x1 + 4, H - 6);
    }

    // 2. Density bars below baseline
    const bins = Math.min(drawW, 480);
    const binCounts = new Float32Array(bins);
    let maxBin = 1;
    for (let g = 1; g <= TOTAL_PAGES; g++) {
      if (!pageDensity[g]) continue;
      const b = Math.min(bins - 1, Math.floor(((g - 1) / TOTAL_PAGES) * bins));
      binCounts[b] += pageDensity[g];
      if (binCounts[b] > maxBin) maxBin = binCounts[b];
    }
    const barW = drawW / bins;
    ctx.fillStyle = "rgba(245, 215, 127, 0.36)";
    for (let b = 0; b < bins; b++) {
      if (!binCounts[b]) continue;
      const bh = Math.max(2, (binCounts[b] / maxBin) * 18);
      ctx.fillRect(padX + b * barW, baseY + 3, Math.max(1, barW - 0.5), bh);
    }

    const inspectG = pinnedG || hoverG;

    // 3. Semicircular arcs
    ctx.lineWidth = focusQuery ? 1.55 : 0.75;
    const baseAlpha = inspectG
      ? (focusQuery ? 0.25 : 0.05)
      : focusQuery
        ? Math.max(0.55, Math.min(0.92, 320 / Math.max(1, arcs.length)))
        : Math.max(0.07, Math.min(0.26, 260 / Math.max(1, arcs.length)));

    for (const a of arcs) {
      const x1 = gToX(a.g1);
      const x2 = gToX(a.g2);
      const midX = (x1 + x2) / 2;
      const r = Math.min(maxRadius, Math.abs(x2 - x1) / 2);
      if (r < 1.5) continue;
      ctx.beginPath();
      ctx.strokeStyle = arcColor(a.g1, a.g2, a.kind, baseAlpha);
      ctx.arc(midX, baseY, r, Math.PI, 0, false);
      ctx.stroke();
    }

    // 4. Highlight active (pinned or hovered) page & connected arcs
    if (inspectG && inspectG >= 1 && inspectG <= TOTAL_PAGES) {
      const win = Math.max(12, Math.round(TOTAL_PAGES / drawW) * (drawW < 640 ? 14 : 4));
      let bestG = inspectG;
      let bestTopics = pageTopics.get(inspectG);
      if (!bestTopics) {
        for (let d = 1; d <= win; d++) {
          if (pageTopics.has(inspectG + d)) { bestG = inspectG + d; bestTopics = pageTopics.get(bestG); break; }
          if (pageTopics.has(inspectG - d)) { bestG = inspectG - d; bestTopics = pageTopics.get(bestG); break; }
        }
      }
      activeResolvedG = bestG;

      const connected = arcs.filter(a => Math.abs(a.g1 - bestG) <= 2 || Math.abs(a.g2 - bestG) <= 2);

      ctx.lineWidth = 1.65;
      for (const a of connected) {
        const x1 = gToX(a.g1);
        const x2 = gToX(a.g2);
        const midX = (x1 + x2) / 2;
        const r = Math.min(maxRadius, Math.abs(x2 - x1) / 2);
        if (r < 1.5) continue;
        ctx.beginPath();
        ctx.strokeStyle = arcColor(a.g1, a.g2, a.kind, 0.94);
        ctx.arc(midX, baseY, r, Math.PI, 0, false);
        ctx.stroke();
      }

      const hx = gToX(bestG);
      ctx.strokeStyle = pinnedG ? "#fde047" : "rgba(245, 215, 127, 0.75)";
      ctx.lineWidth = pinnedG ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(hx, 24);
      ctx.lineTo(hx, baseY + 20);
      ctx.stroke();

      const pg = PAGE_BY_G.get(bestG);
      if (hoverRight) {
        hoverRight.textContent = `${pinnedG ? "📌 " : ""}${pg ? `Vol ${pg.v} p. ${pg.l} (#${bestG})` : `Page #${bestG}`}`;
      }
      if (pinBtn) {
        pinBtn.style.display = pinnedG ? "inline-block" : "none";
      }
      if (openBtn) {
        openBtn.style.display = "inline-block";
        openBtn.textContent = pg ? `Open Vol ${pg.v} p.${pg.l} ↗` : `Open #${bestG} ↗`;
      }
      if (hoverLeft) {
        if (bestTopics && bestTopics.length) {
          const sorted = [...bestTopics].sort((a, b) => a.count - b.count);
          const labels = Array.from(new Set(sorted.map(t => t.label)));
          hoverLeft.style.color = "#f3efe6";
          hoverLeft.innerHTML = labels.slice(0, 5).map(lbl => {
            return `<button type="button" data-arc-topic="${escArcHtml(lbl)}" style="pointer-events:auto;background:rgba(255,255,255,0.09);border:1px solid rgba(212,175,55,0.34);border-radius:4px;color:#f3efe6;padding:1px 6px;margin:0 3px 2px 0;font:inherit;font-size:0.69rem;cursor:pointer;">${escArcHtml(lbl)}</button>`;
          }).join("") + (labels.length > 5 ? `<span style="color:#a8a29e;font-size:0.69rem;">+${labels.length - 5} more</span>` : "")
          + (!pinnedG ? `<span style="color:#a8a29e;font-size:0.68rem;margin-left:4px;">(click map to pin)</span>` : "");
        } else {
          hoverLeft.style.color = "#a8a29e";
          hoverLeft.textContent = pinnedG
            ? "Pinned — no recurring theme indexed at this page (click map to unpin)"
            : "No recurring theme indexed at this page";
        }
      }
      renderConnectionsTray(bestG, bestTopics, Boolean(pinnedG));
    } else {
      activeResolvedG = null;
      if (pinBtn) pinBtn.style.display = "none";
      if (openBtn) openBtn.style.display = "none";

      if (focusQuery && focusQuery.trim()) {
        const needle = focusQuery.trim().toLowerCase();
        const matchingNodes = getCodexIdeaAndScriptureNodes().filter(n =>
          (filterKind === "all" || n.kind === filterKind) && n.label.toLowerCase().includes(needle)
        );
        if (hoverLeft) {
          hoverLeft.style.color = "#fde68a";
          hoverLeft.innerHTML = `Focused: <strong>${escArcHtml(focusQuery.trim())}</strong> <button type="button" data-arc-clear-focus="1" class="btn-card-act" style="pointer-events:auto;padding:1px 7px;margin-left:6px;font-size:0.68rem;">Clear Focus</button>`;
        }
        if (hoverRight) {
          hoverRight.textContent = `${matchingNodes.length} ${matchingNodes.length === 1 ? "thread" : "threads"}`;
        }
        if (connectionsEl && matchingNodes.length) {
          let fHtml = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <span style="color:#f5d77f;font-weight:600;">All Pages for "${escArcHtml(focusQuery.trim())}"</span>
            <span style="color:#a8a29e;font-size:0.69rem;">Tap any page badge to open in reader</span>
          </div>`;
          for (const t of matchingNodes.slice(0, 8)) {
            const pagePills = t.pages.map(g => {
              const p = PAGE_BY_G.get(g);
              const lbl = p ? `Vol ${p.v} p.${p.l}` : `#${g}`;
              return `<button type="button" data-arc-open-g="${g}" class="btn-card-act" style="padding:1px 6px;font-size:0.67rem;">${escArcHtml(lbl)}</button>`;
            }).join(" ");
            fHtml += `<div style="display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;margin-top:4px;padding-top:4px;border-top:1px dashed rgba(255,255,255,0.07);">
              <span style="color:#fde68a;font-size:0.7rem;font-weight:600;">${escArcHtml(t.label)}</span>
              <span style="color:#a8a29e;font-size:0.68rem;">&rarr;</span>
              <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">${pagePills}</div>
            </div>`;
          }
          connectionsEl.innerHTML = fHtml;
          connectionsEl.style.display = "block";
        } else if (connectionsEl) {
          connectionsEl.style.display = "none";
        }
      } else {
        if (hoverLeft) {
          hoverLeft.style.color = "#a8a29e";
          hoverLeft.textContent = `Hover or drag baseline · Click anywhere on map to pin & inspect connections`;
        }
        if (hoverRight) hoverRight.textContent = "";
        if (connectionsEl) connectionsEl.style.display = "none";
      }
    }
  }

  function clientXToG(clientX) {
    const rect = canvas.getBoundingClientRect();
    const padX = 16;
    const drawW = Math.max(1, rect.width - padX * 2);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - padX) / drawW));
    return Math.round(1 + ratio * (TOTAL_PAGES - 1));
  }

  // Hover previews only when not pinned!
  canvas.addEventListener("mousemove", (e) => {
    if (pinnedG) return;
    hoverG = clientXToG(e.clientX);
    drawArcMap();
  });

  if (stageEl) {
    stageEl.addEventListener("mouseleave", () => {
      if (pinnedG) return;
      hoverG = null;
      drawArcMap();
    });
  }

  // Clicking the canvas pins/freezes the current spot (or unpins if already pinned)
  canvas.addEventListener("click", (e) => {
    if (pinnedG) {
      pinnedG = null;
      hoverG = clientXToG(e.clientX);
    } else {
      pinnedG = activeResolvedG || hoverG || clientXToG(e.clientX);
    }
    drawArcMap();
  });

  // Mobile touch scrubbing + auto-pin on finger lift
  canvas.addEventListener("touchstart", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    const t = e.touches[0];
    pinnedG = null;
    hoverG = clientXToG(t.clientX);
    drawArcMap();
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    if (!e.touches || !e.touches.length) return;
    e.preventDefault();
    const t = e.touches[0];
    pinnedG = null;
    hoverG = clientXToG(t.clientX);
    drawArcMap();
  }, { passive: false });

  canvas.addEventListener("touchend", (e) => {
    e.preventDefault();
    pinnedG = activeResolvedG || hoverG;
    drawArcMap();
  }, { passive: false });

  if (pinBtn) {
    pinBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      pinnedG = null;
      hoverG = null;
      syncArcUrlParam(null);
      drawArcMap();
    });
  }

  if (openBtn) {
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const g = Number(activeResolvedG || pinnedG || hoverG);
      if (g >= 1 && typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(g);
      }
    });
  }

  // Handle topic chip clicks & connected page badge clicks in both tooltip and connections tray
  shell.addEventListener("click", (e) => {
    const clearFocusBtn = e.target && e.target.closest ? e.target.closest("[data-arc-clear-focus]") : null;
    if (clearFocusBtn) {
      e.stopPropagation();
      if (focusInput) focusInput.value = "";
      focusQuery = "";
      cachedGraph = null;
      drawArcMap();
      return;
    }

    const lineageTopicBtn = e.target && e.target.closest ? e.target.closest("[data-arc-lineage-topic]") : null;
    if (lineageTopicBtn) {
      e.stopPropagation();
      const term = lineageTopicBtn.dataset.arcLineageTopic || "";
      if (typeof window.openConceptLineageModal === "function") {
        window.openConceptLineageModal(term);
      }
      return;
    }

    const topicBtn = e.target && e.target.closest ? e.target.closest("[data-arc-topic]") : null;
    if (topicBtn) {
      e.stopPropagation();
      const topic = topicBtn.dataset.arcTopic || "";
      if (focusInput) focusInput.value = topic;
      focusQuery = topic;
      pinnedG = null;
      hoverG = null;
      cachedGraph = null;
      drawArcMap();
      return;
    }

    const openPageBtn = e.target && e.target.closest ? e.target.closest("[data-arc-open-g]") : null;
    if (openPageBtn) {
      e.stopPropagation();
      const g = Number(openPageBtn.dataset.arcOpenG);
      if (g >= 1 && typeof window.openPeekDrawer === "function") {
        window.openPeekDrawer(g);
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pinnedG) {
      pinnedG = null;
      hoverG = null;
      syncArcUrlParam(null);
      drawArcMap();
    }
  });

  shell.querySelectorAll("[data-arc-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      filterKind = btn.dataset.arcFilter;
      pinnedG = null;
      hoverG = null;
      cachedGraph = null;
      shell.querySelectorAll("[data-arc-filter]").forEach(b => b.classList.toggle("is-starred", b === btn));
      drawArcMap();
    });
  });

  if (focusInput) {
    focusInput.addEventListener("input", () => {
      focusQuery = focusInput.value;
      pinnedG = null;
      hoverG = null;
      cachedGraph = null;
      drawArcMap();
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const nextCollapsed = bodyEl.style.display !== "none";
      bodyEl.style.display = nextCollapsed ? "none" : "block";
      if (filtersEl) filtersEl.style.display = nextCollapsed ? "none" : "inline-flex";
      toggleBtn.textContent = nextCollapsed ? "Show Arc Map" : "Hide";
      try { localStorage.setItem(COLLAPSE_KEY, nextCollapsed ? "1" : "0"); } catch (_e) {}
      if (!nextCollapsed) drawArcMap();
    });
  }

  window.addEventListener("resize", () => {
    if (bodyEl.style.display !== "none") drawArcMap();
  });

  window.__twelveHasResonanceForPage = function(g) {
    const gNum = Number(g);
    if (!gNum) return false;
    const nodes = getCodexIdeaAndScriptureNodes();
    return nodes.some(n => n.pages.includes(gNum));
  };

  let preResonanceScrollY = null;

  function showBackToSearchPill() {
    if (!filtersEl || preResonanceScrollY === null) return;
    let backSearchBtn = document.getElementById("arc-back-to-search-btn");
    if (!backSearchBtn) {
      backSearchBtn = document.createElement("button");
      backSearchBtn.type = "button";
      backSearchBtn.id = "arc-back-to-search-btn";
      backSearchBtn.className = "btn-card-act is-starred";
      backSearchBtn.style.cssText = "padding:3px 10px;font-size:0.74rem;color:#fde68a;border-color:rgba(212,175,55,0.55);white-space:nowrap;";
      backSearchBtn.textContent = "↑ Back to Search";
      backSearchBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const targetY = preResonanceScrollY || 0;
        preResonanceScrollY = null;
        backSearchBtn.style.display = "none";
        window.scrollTo({ top: targetY, behavior: "smooth" });
      });
      filtersEl.insertBefore(backSearchBtn, filtersEl.firstChild);
    }
    backSearchBtn.style.display = "inline-flex";
  }

  window.__twelveOpenResonanceAtPage = function(g) {
    const gNum = Number(g);
    if (!gNum) return;
    preResonanceScrollY = window.scrollY || window.pageYOffset || 0;
    const closeBtn = document.getElementById("peek-close-btn");
    const drawer = document.getElementById("peek-drawer");
    if (drawer && drawer.classList.contains("open") && closeBtn) {
      closeBtn.click();
    }
    showBackToSearchPill();
    if (bodyEl && bodyEl.style.display === "none" && toggleBtn) {
      toggleBtn.click();
    }
    if (!cachedGraph) cachedGraph = buildArcGraph(filterKind, focusQuery);
    let targetG = gNum;
    if (cachedGraph && cachedGraph.pageTopics && !cachedGraph.pageTopics.has(gNum)) {
      let bestDist = Infinity;
      for (const k of cachedGraph.pageTopics.keys()) {
        const d = Math.abs(k - gNum);
        if (d < bestDist) {
          bestDist = d;
          targetG = k;
        }
      }
    }
    pinnedG = targetG;
    hoverG = targetG;
    syncArcUrlParam(targetG);
    drawArcMap();
    if (shell && typeof shell.scrollIntoView === "function") {
      shell.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  function syncArcUrlParam(gVal) {
    try {
      const u = new URL(window.location.href);
      if (gVal && Number(gVal) >= 1) {
        u.searchParams.set("arc", String(Number(gVal)));
      } else {
        u.searchParams.delete("arc");
      }
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (_e) {}
  }

  setTimeout(() => {
    drawArcMap();
    try {
      const initialArc = Number(new URLSearchParams(window.location.search).get("arc") || 0);
      if (initialArc >= 1 && typeof window.__twelveOpenResonanceAtPage === "function") {
        window.__twelveOpenResonanceAtPage(initialArc);
      }
    } catch (_e) {}
  }, 60);
})();
