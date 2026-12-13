// Cross-Volume Etymology & Concept Lineage Graph (standalone module)
(function initTwelveConceptLineage() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;

  const PAGE_BY_G = (window.Twelve && window.Twelve.PAGE_BY_G) || new Map(PAGES.map(p => [Number(p.g), p]));
  const META_BY_G = (typeof PAGE_META !== "undefined" && PAGE_META) ? PAGE_META : {};

  const PRESET_ROOTS = [
    { label: "Logos / Logic", root: "logos", pattern: /\b(?:logos|logic(?:al|ally)?)\b/i, gloss: "Gr. λόγος — reason, ordering principle, word" },
    { label: "Individuation", root: "individuation", pattern: /\bindividuat(?:ion|ed|ing|e)\b/i, gloss: "Lat. individuus — becoming an undivided, integrated self" },
    { label: "Duty / Moral", root: "duty", pattern: /\b(?:duty|duties|moral(?:ity|ly|s)?|mores)\b/i, gloss: "Lat. moralis / debere — obligation, custom, inner law" },
    { label: "Virtue / Arete", root: "virtue", pattern: /\b(?:virtue(?:s|ous)?|arete)\b/i, gloss: "Gr. ἀρετή / Lat. virtus — moral excellence, strength of character" },
    { label: "Telos / Purpose", root: "telos", pattern: /\b(?:telos|teleolog(?:y|ical)|purpose(?:s|ful)?)\b/i, gloss: "Gr. τέλος — end, fulfillment, final cause" },
    { label: "Conscience", root: "conscience", pattern: /\b(?:conscience|conscientious)\b/i, gloss: "Lat. conscientia — knowing-with, internal moral witness" },
    { label: "Soul / Psyche", root: "soul", pattern: /\b(?:soul(?:s)?|psyche|anima)\b/i, gloss: "Gr. ψυχή / Lat. anima — breath, animating principle, self" },
    { label: "Grace / Mercy", root: "grace", pattern: /\b(?:grace|gracious|mercy|merciful)\b/i, gloss: "Lat. gratia / Ar. rahmah — unmerited favor, compassion" },
    { label: "Ego / Self", root: "ego", pattern: /\b(?:ego(?:ism|tism)?|selfhood)\b/i, gloss: "Lat. ego — the conscious 'I', center of identity" },
    { label: "Truth / Aletheia", root: "truth", pattern: /\b(?:truth(?:s|ful)?|aletheia)\b/i, gloss: "Gr. ἀλήθεια — unconcealment, reality, fidelity" },
    { label: "Justice / Dike", root: "justice", pattern: /\b(?:justice|justly|injustice)\b/i, gloss: "Gr. δικαιοσύνη / Lat. iustitia — right order, fairness" },
    { label: "Memory / Anamnesis", root: "memory", pattern: /\b(?:memor(?:y|ies|ial)|anamnesis|remembrance)\b/i, gloss: "Gr. ἀνάμνησις — recollection, recovery of forgotten truth" },
  ];

  const THINKERS = [
    ["Plato", /\bPlato(?:'s)?\b/i],
    ["Aristotle", /\bAristotle(?:'s)?\b/i],
    ["Socrates", /\bSocrates\b/i],
    ["Kant", /\bKant(?:'s|ian)?\b/i],
    ["Hegel", /\bHegel(?:'s|ian)?\b/i],
    ["Nietzsche", /\bNietzsche(?:'s|an)?\b/i],
    ["Kierkegaard", /\bKierkegaard(?:'s)?\b/i],
    ["Spinoza", /\bSpinoza(?:'s)?\b/i],
    ["Hobbes", /\bHobbes(?:'s|ian)?\b/i],
    ["Descartes", /\bDescartes\b|\bCartesian\b/i],
    ["Epictetus", /\bEpictetus\b/i],
    ["Marcus Aurelius", /\bMarcus\s+Aurelius\b/i],
    ["Seneca", /\bSeneca\b/i],
    ["Augustine", /\bAugustine\b/i],
    ["Aquinas", /\bAquinas\b/i],
    ["Carl Jung", /\bJung(?:'s|ian)?\b/i],
    ["Freud", /\bFreud(?:'s|ian)?\b/i],
    ["Dostoevsky", /\bDostoevsky(?:'s)?\b/i],
    ["C.S. Lewis", /\bC\.?\s*S\.?\s*Lewis\b/i],
    ["Simone Weil", /\bSimone\s+Weil\b/i],
    ["Rumi", /\bRumi\b/i],
    ["Ibn Arabi", /\bIbn\s+Arabi\b/i],
    ["Al-Ghazali", /\bGhazali\b/i],
    ["Maimonides", /\bMaimonides\b/i],
    ["Buddha", /\bBuddha\b/i],
    ["Confucius", /\bConfucius\b/i],
    ["Lao Tzu", /\bLao\s*(?:Tzu|Zi)\b/i],
    ["William James", /\bWilliam\s+James\b/i],
    ["Wittgenstein", /\bWittgenstein\b/i],
  ];

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let activeQuery = "Logos / Logic";
  let selectedVolFilter = "all";

  function resolvePatternAndGloss(q) {
    const clean = String(q || "").trim();
    const preset = PRESET_ROOTS.find(
      p => p.label.toLowerCase() === clean.toLowerCase() || p.root.toLowerCase() === clean.toLowerCase()
    );
    if (preset) {
      return { conceptTitle: preset.label, pattern: preset.pattern, gloss: preset.gloss };
    }
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stem = escaped.length >= 5 ? escaped.slice(0, Math.max(4, escaped.length - 1)) + "[a-z]*" : escaped;
    return {
      conceptTitle: clean || "Logos / Logic",
      pattern: new RegExp("\\b" + stem + "\\b", "i"),
      gloss: "Custom morphological root & cross-volume co-occurrence trace",
    };
  }

  function analyzeLineage(queryStr) {
    const { conceptTitle, pattern, gloss } = resolvePatternAndGloss(queryStr);
    const hits = [];
    const volCounts = { I: 0, II: 0, III: 0 };
    const volTotals = { I: 0, II: 0, III: 0 };

    for (const p of PAGES) {
      const v = String(p.v || "I");
      if (volTotals[v] !== undefined) volTotals[v]++;
      const txt = String(p.x || "");
      const m = txt.match(pattern);
      if (m) {
        if (volCounts[v] !== undefined) volCounts[v]++;
        const idx = m.index || 0;
        const start = Math.max(0, idx - 85);
        const end = Math.min(txt.length, idx + 155);
        const snippet = txt.slice(start, end).replace(/\s+/g, " ").trim();
        const meta = META_BY_G[p.g] || {};
        hits.push({
          g: Number(p.g),
          v,
          l: p.l,
          date: meta.date || p.d || "",
          snippet,
        });
      }
    }

    // Scan +-2 page neighborhood around hits for thinkers and companion concepts
    const thinkerByVol = { I: new Map(), II: new Map(), III: new Map(), all: new Map() };
    const companionByVol = { I: new Map(), II: new Map(), III: new Map(), all: new Map() };

    for (const h of hits) {
      const v = h.v;
      let neighborhoodText = "";
      for (let dg = -2; dg <= 2; dg++) {
        const np = PAGE_BY_G.get(h.g + dg);
        if (np && np.x) neighborhoodText += " " + np.x;
      }
      for (const [tName, tRe] of THINKERS) {
        if (tRe.test(neighborhoodText)) {
          thinkerByVol.all.set(tName, (thinkerByVol.all.get(tName) || 0) + 1);
          if (thinkerByVol[v]) thinkerByVol[v].set(tName, (thinkerByVol[v].get(tName) || 0) + 1);
        }
      }
      for (const pr of PRESET_ROOTS) {
        if (pr.label === conceptTitle) continue;
        if (pr.pattern.test(neighborhoodText)) {
          companionByVol.all.set(pr.label, (companionByVol.all.get(pr.label) || 0) + 1);
          if (companionByVol[v]) companionByVol[v].set(pr.label, (companionByVol[v].get(pr.label) || 0) + 1);
        }
      }
    }

    const topMapEntries = (m, limit = 5) =>
      Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, limit);

    return {
      conceptTitle,
      gloss,
      hits,
      volCounts,
      volTotals,
      origin: hits[0] || null,
      thinkersAll: topMapEntries(thinkerByVol.all, 8),
      thinkersVol: {
        I: topMapEntries(thinkerByVol.I, 4),
        II: topMapEntries(thinkerByVol.II, 4),
        III: topMapEntries(thinkerByVol.III, 4),
      },
      companionsAll: topMapEntries(companionByVol.all, 8),
    };
  }

  function ensureLineageModal() {
    let backdrop = document.getElementById("twelve-lineage-modal");
    if (backdrop) return backdrop;

    backdrop = document.createElement("div");
    backdrop.id = "twelve-lineage-modal";
    backdrop.style.cssText = [
      "position:fixed", "inset:0", "z-index:10060", "display:none",
      "background:rgba(10,10,12,0.82)", "backdrop-filter:blur(6px)",
      "align-items:center", "justify-content:center", "padding:14px"
    ].join(";");

    backdrop.innerHTML = `
      <div id="twelve-lineage-card" style="width:min(920px,96vw);height:min(88vh,820px);max-height:88dvh;display:flex;flex-direction:column;background:#161514;border:1px solid rgba(212,175,55,0.34);border-radius:12px;box-shadow:0 24px 64px rgba(0,0,0,0.72);color:#f3efe6;overflow:hidden;">
        <div style="flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.09);background:rgba(255,255,255,0.02);flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:0.95rem;font-weight:600;color:#fde68a;">Concept &amp; Etymology Lineage</span>
            <span style="font-size:0.72rem;color:#a8a29e;">Vol I &rarr; Vol III Genealogy</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;max-width:420px;">
            <input id="lineage-query-input" type="text" placeholder="Type root or idea (e.g. logos, duty, moral)..." style="flex:1;background:#0f0e0d;border:1px solid rgba(212,175,55,0.35);border-radius:6px;color:#f3efe6;padding:5px 10px;font-size:0.8rem;outline:none;" />
            <button type="button" id="lineage-close-btn" class="btn-card-act" style="padding:4px 10px;">Close</button>
          </div>
        </div>
        <div id="lineage-preset-chips" style="flex-shrink:0;display:flex;gap:5px;flex-wrap:wrap;max-height:74px;overflow-y:auto;padding:9px 16px;border-bottom:1px solid rgba(255,255,255,0.07);background:rgba(0,0,0,0.2);"></div>
        <div id="lineage-body" style="flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px 16px;display:flex;flex-direction:column;gap:12px;"></div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeBtn = document.getElementById("lineage-close-btn");
    const inputEl = document.getElementById("lineage-query-input");
    const bodyScrollEl = document.getElementById("lineage-body");

    if (bodyScrollEl) {
      bodyScrollEl.addEventListener("wheel", (e) => {
        e.stopPropagation();
      }, { passive: true });
      bodyScrollEl.addEventListener("touchmove", (e) => {
        e.stopPropagation();
      }, { passive: true });
    }
    backdrop.addEventListener("wheel", (e) => {
      e.stopPropagation();
      if (bodyScrollEl && !bodyScrollEl.contains(e.target)) {
        bodyScrollEl.scrollTop += e.deltaY;
      }
    }, { passive: true });

    closeBtn.addEventListener("click", () => {
      backdrop.style.display = "none";
    });
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.style.display = "none";
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdrop.style.display !== "none") {
        backdrop.style.display = "none";
      }
    });
    inputEl.addEventListener("input", () => {
      activeQuery = inputEl.value;
      selectedVolFilter = "all";
      renderLineageBody();
    });

    return backdrop;
  }

  function renderLineageBody() {
    const chipsEl = document.getElementById("lineage-preset-chips");
    const bodyEl = document.getElementById("lineage-body");
    const inputEl = document.getElementById("lineage-query-input");
    if (!chipsEl || !bodyEl) return;

    if (inputEl && inputEl.value !== activeQuery) {
      inputEl.value = activeQuery;
    }

    chipsEl.innerHTML = PRESET_ROOTS.map(pr => {
      const isAct = pr.label.toLowerCase() === String(activeQuery || "").trim().toLowerCase();
      return `<button type="button" data-lineage-preset="${escHtml(pr.label)}" class="btn-card-act ${isAct ? "is-starred" : ""}" style="padding:2px 8px;font-size:0.71rem;">${escHtml(pr.label)}</button>`;
    }).join("");

    chipsEl.querySelectorAll("[data-lineage-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeQuery = btn.dataset.lineagePreset;
        selectedVolFilter = "all";
        renderLineageBody();
      });
    });

    const data = analyzeLineage(activeQuery);
    const totalHits = data.hits.length;
    const maxVolCount = Math.max(1, data.volCounts.I, data.volCounts.II, data.volCounts.III);

    const volBarsHtml = ["I", "II", "III"].map(v => {
      const c = data.volCounts[v] || 0;
      const pct = Math.round((c / maxVolCount) * 100);
      const isSel = selectedVolFilter === v;
      return `
        <button type="button" data-lineage-vol="${v}" style="flex:1;text-align:left;background:${isSel ? "rgba(212,175,55,0.16)" : "rgba(255,255,255,0.03)"};border:1px solid ${isSel ? "rgba(212,175,55,0.6)" : "rgba(255,255,255,0.08)"};border-radius:8px;padding:8px 10px;color:#f3efe6;cursor:pointer;">
          <div style="display:flex;justify-content:space-between;font-size:0.74rem;margin-bottom:4px;">
            <span style="font-weight:600;color:#fde68a;">Volume ${v}</span>
            <span style="color:#d6d3d1;">${c.toLocaleString()} pages</span>
          </div>
          <div style="height:6px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#d4af37,#fde68a);"></div>
          </div>
        </button>
      `;
    }).join("");

    const originHtml = data.origin
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 12px;background:rgba(212,175,55,0.07);border:1px solid rgba(212,175,55,0.28);border-radius:8px;">
          <div style="flex:1;min-width:220px;">
            <div style="font-size:0.71rem;text-transform:uppercase;letter-spacing:0.05em;color:#fde68a;">Earliest Appearance (Genesis)</div>
            <div style="font-size:0.8rem;color:#e7e5e4;margin-top:2px;">&ldquo;...${escHtml(data.origin.snippet)}...&rdquo;</div>
          </div>
          <button type="button" data-lineage-open-g="${data.origin.g}" class="btn-card-act is-starred" style="padding:4px 10px;font-size:0.74rem;white-space:nowrap;">Vol ${data.origin.v} p. ${data.origin.l}${data.origin.date ? " (" + escHtml(data.origin.date) + ")" : ""} &rarr;</button>
        </div>`
      : `<div style="color:#a8a29e;font-size:0.82rem;">No matching occurrences found for "${escHtml(data.conceptTitle)}".</div>`;

    const volEvolutionHtml = ["I", "II", "III"].map(v => {
      const list = data.thinkersVol[v] || [];
      const pills = list.length
        ? list.map(([name, cnt]) => `<span style="display:inline-block;padding:1px 6px;margin:2px 3px 0 0;border-radius:4px;background:rgba(255,255,255,0.07);font-size:0.7rem;color:#e7e5e4;">${escHtml(name)} <span style="color:#a8a29e;">(${cnt})</span></span>`).join("")
        : `<span style="color:#78716c;font-size:0.7rem;">No indexed thinker in &plusmn;2p</span>`;
      return `
        <div style="flex:1;min-width:180px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:8px 10px;">
          <div style="font-size:0.72rem;font-weight:600;color:#d6d3d1;margin-bottom:4px;">Vol ${v} Thinker Orbit</div>
          <div>${pills}</div>
        </div>
      `;
    }).join("");

    const companionHtml = data.companionsAll.length
      ? data.companionsAll.map(([lbl, cnt]) => `<button type="button" data-lineage-preset="${escHtml(lbl)}" class="btn-card-act" style="padding:2px 8px;font-size:0.71rem;color:#fde68a;">${escHtml(lbl)} (${cnt})</button>`).join(" ")
      : `<span style="color:#78716c;font-size:0.74rem;">None indexed within &plusmn;2 pages</span>`;

    const filteredHits = selectedVolFilter === "all"
      ? data.hits
      : data.hits.filter(h => h.v === selectedVolFilter);

    const evidenceHtml = filteredHits.slice(0, 18).map(h => `
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:7px 10px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:0.79rem;">
        <div style="color:#d6d3d1;line-height:1.4;">&ldquo;...${escHtml(h.snippet)}...&rdquo;</div>
        <button type="button" data-lineage-open-g="${h.g}" class="btn-card-act" style="padding:2px 8px;font-size:0.7rem;white-space:nowrap;flex-shrink:0;">Vol ${h.v} p. ${h.l}</button>
      </div>
    `).join("");

    bodyEl.innerHTML = `
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div>
          <span style="font-size:1.05rem;font-weight:600;color:#f3efe6;">${escHtml(data.conceptTitle)}</span>
          <span style="font-size:0.76rem;color:#a8a29e;margin-left:8px;">${escHtml(data.gloss)}</span>
        </div>
        <span style="font-size:0.76rem;color:#fde68a;">${totalHits.toLocaleString()} total pages</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${volBarsHtml}</div>
      ${originHtml}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${volEvolutionHtml}</div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        <span style="font-size:0.73rem;color:#a8a29e;">Co-occurring concepts (&plusmn;2p):</span>
        ${companionHtml}
      </div>
      <div style="border:1px solid rgba(255,255,255,0.08);border-radius:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:rgba(255,255,255,0.03);font-size:0.73rem;color:#a8a29e;">
          <span>Chronological Evidence (${selectedVolFilter === "all" ? "All Volumes" : "Volume " + selectedVolFilter} &mdash; showing ${Math.min(18, filteredHits.length)} of ${filteredHits.length})</span>
          ${selectedVolFilter !== "all" ? `<button type="button" data-lineage-vol="all" class="btn-card-act" style="padding:1px 7px;font-size:0.68rem;">Show All Volumes</button>` : ""}
        </div>
        <div>${evidenceHtml || `<div style="padding:10px;color:#78716c;font-size:0.78rem;">No passages in this volume filter.</div>`}</div>
      </div>
    `;

    bodyEl.querySelectorAll("[data-lineage-vol]").forEach(btn => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.lineageVol;
        selectedVolFilter = (selectedVolFilter === v && v !== "all") ? "all" : v;
        renderLineageBody();
      });
    });

    bodyEl.querySelectorAll("[data-lineage-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeQuery = btn.dataset.lineagePreset;
        selectedVolFilter = "all";
        renderLineageBody();
      });
    });

    bodyEl.querySelectorAll("[data-lineage-open-g]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = Number(btn.dataset.lineageOpenG);
        const modal = document.getElementById("twelve-lineage-modal");
        if (modal) modal.style.display = "none";
        window.__twelveDrawerReturnTarget = { kind: "lineage", query: activeQuery };
        if (g && typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(g);
        }
      });
    });
  }

  window.openConceptLineageModal = function(initialQuery) {
    const modal = ensureLineageModal();
    if (initialQuery && String(initialQuery).trim()) {
      activeQuery = String(initialQuery).trim();
    }
    modal.style.display = "flex";
    renderLineageBody();
  };

  // Mount "Lineage" buttons in top search bar, Resonance Map header, and Reader Tools menu
  setTimeout(() => {
    const arcShell = document.getElementById("twelve-arc-map-shell");
    if (arcShell && !document.getElementById("open-lineage-map-btn")) {
      const toggleBtn = arcShell.querySelector("button");
      if (toggleBtn && toggleBtn.parentNode) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "open-lineage-map-btn";
        btn.className = "btn-card-act";
        btn.style.cssText = "padding:3px 9px;font-size:0.72rem;color:#fde68a;border-color:rgba(212,175,55,0.42);";
        btn.textContent = "Lineage";
        btn.title = "Open Cross-Volume Concept & Etymology Lineage (l)";
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          window.openConceptLineageModal();
        });
        toggleBtn.parentNode.insertBefore(btn, toggleBtn);
      }
    }

    // Main top search controls bar (next to clear/search action buttons)
    const topAnchor = document.getElementById("clear-btn") || document.getElementById("fuzzy-toggle");
    if (topAnchor && topAnchor.parentNode && !document.getElementById("top-lineage-btn")) {
      const topBtn = document.createElement("button");
      topBtn.type = "button";
      topBtn.id = "top-lineage-btn";
      topBtn.className = "btn-card-act";
      topBtn.style.cssText = "padding:5px 10px;font-size:0.78rem;color:#fde68a;border-color:rgba(212,175,55,0.42);white-space:nowrap;";
      topBtn.textContent = "Lineage (l)";
      topBtn.title = "Open Cross-Volume Concept & Etymology Lineage (l)";
      topBtn.addEventListener("click", (e) => {
        e.preventDefault();
        window.openConceptLineageModal();
      });
      topAnchor.parentNode.appendChild(topBtn);
    }

    // Reader drawer "Tools" menu (right after Dictionary (d))
    const dictMenuBtn = document.getElementById("peek-dict-btn");
    if (dictMenuBtn && dictMenuBtn.parentNode && !document.getElementById("peek-lineage-btn")) {
      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.id = "peek-lineage-btn";
      menuBtn.className = "btn-card-act";
      menuBtn.textContent = "Lineage (l)";
      menuBtn.title = "Open Cross-Volume Concept & Etymology Lineage (shortcut: l)";
      menuBtn.addEventListener("click", () => {
        const moreMenu = document.getElementById("peek-more-menu");
        if (moreMenu) moreMenu.classList.remove("open");
        window.openConceptLineageModal();
      });
      dictMenuBtn.parentNode.insertBefore(menuBtn, dictMenuBtn.nextSibling);
    }
  }, 120);

  // Press 'l' outside inputs to open Concept Lineage Graph
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key && e.key.toLowerCase() === "l") {
      e.preventDefault();
      window.openConceptLineageModal();
    }
  });
})();
