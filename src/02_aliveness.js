(function initCodexAliveness() {
  if (typeof PAGES === "undefined" || !PAGES.length) return;

  // --- A. Chronological Activity Sparkline (YYYY-MM buckets) ---
  const sparkBox = document.getElementById("sparkline-box");
  const sparkBars = document.getElementById("sparkline-bars");
  const sparkHover = document.getElementById("sparkline-hover");
  const monthCounts = new Map();
  for (const p of PAGES) {
    const ym = ((p.d || "").split(" to ")[0] || "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);
    }
  }
  const months = Array.from(monthCounts.keys()).sort();
  const maxTotal = Math.max(1, ...Array.from(monthCounts.values()));

  function buildSparkBars(hitCounts) {
    if (!sparkBox || !sparkBars || !months.length) return;
    sparkBox.style.display = "block";
    const df = document.getElementById("dateFrom")?.value || "";
    const dt = document.getElementById("dateTo")?.value || "";
    const maxVal = hitCounts ? Math.max(1, ...Array.from(hitCounts.values())) : maxTotal;

    sparkBars.innerHTML = months.map(ym => {
      const total = monthCounts.get(ym) || 0;
      const hit = hitCounts ? (hitCounts.get(ym) || 0) : 0;
      const val = hitCounts ? hit : total;
      const hPct = val > 0 ? Math.max(12, Math.round((val / maxVal) * 100)) : 6;
      const isSel = df === `${ym}-01` && dt.startsWith(ym);
      const cls = isSel ? "spark-bar is-selected" : (hitCounts && hit > 0 ? "spark-bar has-hits" : "spark-bar");
      const tip = hitCounts ? `${ym}: ${hit} match(es) (${total} pages)` : `${ym}: ${total} pages`;
      return `<div class="${cls}" data-ym="${ym}" data-tip="${tip}" style="height:${hPct}%"></div>`;
    }).join("");

    sparkBars.querySelectorAll(".spark-bar").forEach(bar => {
      bar.addEventListener("mouseenter", () => {
        if (sparkHover) sparkHover.textContent = bar.dataset.tip;
      });
      bar.addEventListener("mouseleave", () => {
        if (sparkHover) sparkHover.textContent = "Click any month bar to filter";
      });
      bar.addEventListener("click", () => {
        const ym = bar.dataset.ym;
        const dFromEl = document.getElementById("dateFrom");
        const dToEl = document.getElementById("dateTo");
        if (!dFromEl || !dToEl) return;
        if (dFromEl.value === `${ym}-01` && dToEl.value.startsWith(ym)) {
          dFromEl.value = "";
          dToEl.value = "";
        } else {
          const [y, m] = ym.split("-").map(Number);
          const lastDay = new Date(y, m, 0).getDate();
          dFromEl.value = `${ym}-01`;
          dToEl.value = `${ym}-${String(lastDay).padStart(2, "0")}`;
        }
        runSearch();
      });
    });
  }

  window.updateSparkline = function(hits) {
    if (!hits) {
      buildSparkBars(null);
      return;
    }
    const hc = new Map();
    for (const item of hits) {
      const ym = ((item.p.d || "").split(" to ")[0] || "").slice(0, 7);
      if (ym) hc.set(ym, (hc.get(ym) || 0) + 1);
    }
    buildSparkBars(hc);
  };
  buildSparkBars(null);

  // --- B. "On This Day" & Random Passage ("Serendipity") Card ---
  const serenBox = document.getElementById("serendipity-box");
  if (serenBox) {
    const now = new Date();
    const mmdd = `-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const monthLabel = now.toLocaleDateString(undefined, { month: "long", day: "numeric" });
    const shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const shortPrefix = `${shortMonths[now.getMonth()]} ${now.getDate()},`;
    const hasPageMeta = typeof window !== "undefined" && window.PAGE_META;
    const onThisDay = PAGES.filter(p => {
      if ((p.x || "").trim().length <= 40) return false;
      if (hasPageMeta) {
        const meta = window.PAGE_META[String(p.g)];
        const normDt = meta && meta.dt ? String(meta.dt).replace(/^~\s*/, "") : "";
        return normDt.startsWith(shortPrefix);
      }
      return (p.d || "").includes(mmdd);
    });

    function pickRandomPage() {
      const rich = PAGES.filter(p => (p.x || "").trim().length > 80);
      const pool = rich.length ? rich : PAGES;
      return pool[Math.floor(Math.random() * pool.length)];
    }

    let otdIdx = onThisDay.length > 0 ? Math.floor(Math.random() * onThisDay.length) : 0;

    function getPageYear(pageObj) {
      if (hasPageMeta) {
        const meta = window.PAGE_META[String(pageObj.g)];
        const m = meta && meta.dt ? String(meta.dt).match(/\b(20\d{2})\b/) : null;
        if (m) return m[1];
      }
      const m2 = String(pageObj.d || "").match(/\b(20\d{2})\b/);
      return m2 ? m2[1] : "";
    }

    function renderSerendipity(mode = "auto", forcedIdx = null) {
      let p = null;
      let label = "";
      let yearPillsHtml = "";
      const isOtd = (mode === "auto" || mode === "otd") && onThisDay.length > 0;
      if (isOtd) {
        if (typeof forcedIdx === "number" && forcedIdx >= 0 && forcedIdx < onThisDay.length) {
          otdIdx = forcedIdx;
        }
        p = onThisDay[otdIdx];
        label = `On This Day (${monthLabel}) &bull; ${otdIdx + 1} of ${onThisDay.length}`;
        if (onThisDay.length > 1) {
          const seenYears = new Map();
          onThisDay.forEach((item, idx) => {
            const yr = getPageYear(item) || `#${item.g}`;
            if (!seenYears.has(yr)) seenYears.set(yr, idx);
          });
          yearPillsHtml = `<div style="display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 8px;">` +
            Array.from(seenYears.entries()).map(([yr, idx]) => {
              const active = getPageYear(p) === yr || idx === otdIdx;
              return `<button type="button" class="btn-card-act${active ? " is-starred" : ""}" data-otd-idx="${idx}" style="font-size:0.7rem;padding:2px 8px;">${yr}</button>`;
            }).join("") +
            `<button type="button" class="btn-card-act" id="otd-next-btn" style="font-size:0.7rem;padding:2px 8px;" title="Cycle through all ${onThisDay.length} pages written on ${monthLabel}">Next (${otdIdx + 1}/${onThisDay.length}) &rarr;</button>` +
            `</div>`;
        }
      } else {
        p = pickRandomPage();
        label = `Codex Serendipity &bull; Random Passage`;
      }
      if (!p) return;
      serenBox.style.display = "block";
      serenBox.innerHTML = `
        <div class="serendipity-top" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span class="serendipity-title">${label}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            ${!isOtd && onThisDay.length > 0 ? `<button type="button" id="otd-back-btn" class="btn-card-act" style="font-size:0.72rem;padding:3px 8px;">On This Day (${onThisDay.length})</button>` : ""}
            <button type="button" id="dice-btn" class="btn-dice">&#127922; Random Passage</button>
          </div>
        </div>
        ${yearPillsHtml}
        ${renderPageCard(p, null, 0)}
      `;
      const diceBtn = document.getElementById("dice-btn");
      if (diceBtn) diceBtn.addEventListener("click", () => renderSerendipity("random"));
      const otdBackBtn = document.getElementById("otd-back-btn");
      if (otdBackBtn) otdBackBtn.addEventListener("click", () => renderSerendipity("otd", otdIdx));
      const otdNextBtn = document.getElementById("otd-next-btn");
      if (otdNextBtn) otdNextBtn.addEventListener("click", () => renderSerendipity("otd", (otdIdx + 1) % onThisDay.length));
      serenBox.querySelectorAll("[data-otd-idx]").forEach(btn => {
        btn.addEventListener("click", () => renderSerendipity("otd", Number(btn.dataset.otdIdx)));
      });
    }

    renderSerendipity("auto");
  }
})();

