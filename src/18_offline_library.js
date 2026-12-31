(function () {
  const PDF_CACHE = "twelve-pdfs-v1";
  const STAMPS_KEY = "twelve_offline_stamps_v1";
  const LAST_SYNC_KEY = "twelve_offline_last_sync_v1";
  const PILL_ID = "twelve-offline-pill";
  const MANIFEST_URL = "./offline_manifest.json";
  const MODAL_ID = "twelve-offline-modal";
  const STYLE_ID = "twelve-offline-style";

  let activeAbort = null;
  let activeScope = null;
  let currentParts = [];
  let currentManifest = null;
  let activePartIds = new Set();
  let partProgress = {};

  function canonicalUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, window.location.href);
      return u.origin + u.pathname;
    } catch (_e) {
      return rawUrl;
    }
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 MB";
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(2)} GB`;
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function loadStamps() {
    try { return JSON.parse(localStorage.getItem(STAMPS_KEY) || "{}"); }
    catch (_e) { return {}; }
  }

  function saveStamps(map) {
    try { localStorage.setItem(STAMPS_KEY, JSON.stringify(map)); } catch (_e) {}
  }

  function loadLastSync() {
    try {
      const v = Number(localStorage.getItem(LAST_SYNC_KEY) || "0");
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch (_e) {
      return 0;
    }
  }

  function saveLastSync(ts) {
    try { localStorage.setItem(LAST_SYNC_KEY, String(ts)); } catch (_e) {}
    updateStatusPill();
  }

  function formatSyncTime(ts, { short = false } = {}) {
    if (!ts) return "never";
    const d = new Date(ts);
    if (short) {
      const sameDay = new Date().toDateString() === d.toDateString();
      return sameDay
        ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : d.toLocaleDateString([], { month: "short", day: "numeric" });
    }
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  async function fetchManifest() {
    const res = await fetch(`${MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
    const data = await res.json();
    saveLastSync(Date.now());
    return data;
  }

  async function getStorageStatus() {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    const est = await navigator.storage.estimate();
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    return { usage: est.usage || 0, quota: est.quota || 0, persisted };
  }

  async function getPartStates(manifest) {
    const cache = await caches.open(PDF_CACHE);
    const cachedKeys = new Set((await cache.keys()).map((r) => canonicalUrl(r.url)));
    const localStamps = loadStamps();

    return (manifest.parts || []).map((part) => {
      const key = canonicalUrl(part.url);
      const isCached = cachedKeys.has(key);
      const localStamp = localStamps[key];
      let status = "not-saved";
      const updateCount = countAvailableUpdates();
    if (updateCount > 0) {
      pill.classList.add("is-update");
      pill.innerHTML = `<span class="ol-dot"></span><span class="ol-label">Update (${updateCount}) · ${escapeHtml(shortSync)}</span>`;
      pill.title = `${updateCount} saved section${updateCount === 1 ? "" : "s"} ${updateCount === 1 ? "has" : "have"} an update available — last checked: ${fullSync}. Click to open Offline Library.`;
      return;
    }

    if (isCached) {
        status = localStamp && localStamp !== part.stamp ? "update-available" : "saved";
      }
      return { ...part, status };
    });
  }

  async function downloadPart(part, { onProgress, signal } = {}) {
    if (navigator.storage && navigator.storage.persist) {
      await navigator.storage.persist().catch(() => {});
    }

    const res = await fetch(part.url, { signal, mode: "cors" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const total = Number(res.headers.get("content-length")) || part.bytes || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (onProgress && total) onProgress(received / total, received, total);
    }

    const blob = new Blob(chunks, { type: "application/pdf" });
    const key = canonicalUrl(part.url);
    const cache = await caches.open(PDF_CACHE);
    await cache.put(
      key,
      new Response(blob, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(blob.size),
          "Accept-Ranges": "bytes",
        },
      })
    );

    const stamps = loadStamps();
    stamps[key] = part.stamp;
    saveStamps(stamps);
    part.status = "saved";
    if (typeof currentParts !== "undefined" && Array.isArray(currentParts)) {
      const match = currentParts.find((x) => x && canonicalUrl(x.url) === key);
      if (match) match.status = "saved";
    }
    refreshLiveSummary();
  }

  async function downloadAll(parts, { onPartProgress, onOverallProgress, signal } = {}) {
    const queue = parts.filter((p) => p.status !== "saved");
    const total = queue.length;
    let done = 0;

    for (const part of queue) {
      if (signal && signal.aborted) break;
      if (onOverallProgress) onOverallProgress(done, total, part);
      await downloadPart(part, {
        signal,
        onProgress: (ratio, rec, tot) => {
          if (onPartProgress) onPartProgress(part, ratio, rec, tot);
        },
      });
      done += 1;
      if (onOverallProgress) onOverallProgress(done, total, part);
    }
    return { downloaded: done, total };
  }

  async function refreshLiveSummary() {
    try {
      const storage = await getStorageStatus();
      if (typeof renderStorage === "function") renderStorage(storage);
    } catch (_e) {}
    if (typeof updateStatusPill === "function") updateStatusPill(true);
  }

  async function removePart(part) {
    const key = canonicalUrl(part.url);
    const cache = await caches.open(PDF_CACHE);
    await cache.delete(key);
    const stamps = loadStamps();
    delete stamps[key];
    saveStamps(stamps);
    part.status = "missing";
    if (typeof currentParts !== "undefined" && Array.isArray(currentParts)) {
      const match = currentParts.find((x) => x && canonicalUrl(x.url) === key);
      if (match) match.status = "missing";
    }
    refreshLiveSummary();
  }

  async function removeAll() {
    await caches.delete(PDF_CACHE);
    saveStamps({});
    if (typeof currentParts !== "undefined" && Array.isArray(currentParts)) {
      for (const x of currentParts) {
        if (x) x.status = "missing";
      }
    }
    refreshLiveSummary();
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${MODAL_ID} {
        position: fixed;
        inset: 0;
        z-index: 15000;
        display: none;
        align-items: center;
        justify-content: center;
        background: rgba(5, 7, 12, 0.72);
        backdrop-filter: blur(4px);
        padding: 16px;
      }
      #${MODAL_ID}.open { display: flex; }
      #${MODAL_ID} .ol-panel {
        width: min(680px, 100%);
        max-height: min(84vh, 760px);
        display: flex;
        flex-direction: column;
        background: #10131a;
        color: #e6e9ef;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
        overflow: hidden;
        font-family: system-ui, -apple-system, sans-serif;
      }
      #${MODAL_ID} .ol-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      }
      #${MODAL_ID} .ol-title { font-size: 16px; font-weight: 600; margin: 0; }
      #${MODAL_ID} .ol-sub { font-size: 12px; color: #9aa3b2; margin-top: 2px; }
      #${MODAL_ID} .ol-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding: 10px 16px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(255, 255, 255, 0.02);
      }
      #${MODAL_ID} .ol-btn {
        background: rgba(255, 255, 255, 0.08);
        color: #e6e9ef;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 7px;
        padding: 6px 11px;
        font-size: 12px;
        cursor: pointer;
      }
      #${MODAL_ID} .ol-btn:hover { background: rgba(255, 255, 255, 0.14); }
      #${MODAL_ID} .ol-btn-primary {
        background: #2f6feb;
        border-color: #388bfd;
        color: #fff;
      }
      #${MODAL_ID} .ol-btn-primary:hover { background: #388bfd; }
      #${MODAL_ID} .ol-btn-danger {
        color: #ff9c9c;
        border-color: rgba(255, 110, 110, 0.35);
      }
      #${MODAL_ID} .ol-status {
        margin-left: auto;
        font-size: 12px;
        color: #9aa3b2;
      }
      #${MODAL_ID} .ol-body {
        overflow-y: auto;
        padding: 12px 16px 16px;
      }
      #${MODAL_ID} .ol-vol {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #9aa3b2;
        margin: 14px 0 8px;
      }
      #${MODAL_ID} .ol-vol:first-child { margin-top: 2px; }
      #${MODAL_ID} .ol-vol .ol-btn {
        text-transform: none;
        letter-spacing: 0;
        font-weight: 500;
        padding: 4px 9px;
        font-size: 11px;
      }
      #${MODAL_ID} .ol-row {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 6px 12px;
        align-items: center;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.07);
        background: rgba(255, 255, 255, 0.025);
        margin-bottom: 6px;
      }
      #${MODAL_ID} .ol-row-title { font-size: 13px; color: #e6e9ef; }
      #${MODAL_ID} .ol-row-meta { font-size: 11px; color: #9aa3b2; margin-top: 2px; }
      #${MODAL_ID} .ol-badge {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        margin-left: 6px;
        vertical-align: middle;
      }
      #${MODAL_ID} .ol-badge-saved { background: rgba(46, 160, 67, 0.2); color: #7ee787; }
      #${MODAL_ID} .ol-badge-update { background: rgba(210, 153, 34, 0.22); color: #f2cc60; }
      #${MODAL_ID} .ol-legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 14px;
        padding: 6px 16px 8px;
        font-size: 11px;
        color: rgba(201, 209, 217, 0.72);
        border-bottom: 1px solid rgba(48, 54, 61, 0.65);
      }
      #${MODAL_ID} .ol-legend-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
      }
      #${MODAL_ID} .ol-legend-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      #${MODAL_ID} .ol-bar {
        grid-column: 1 / -1;
        height: 4px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        overflow: hidden;
      }
      #${MODAL_ID} .ol-bar > span {
        display: block;
        height: 100%;
        background: #388bfd;
        width: 0%;
        transition: width 0.12s linear;
      }
      #${PILL_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-left: 8px;
        padding: 3px 9px;
        border-radius: 999px;
        border: 1px solid rgba(63, 185, 80, 0.35);
        background: rgba(16, 19, 26, 0.72);
        color: #7ee787;
        font: 500 11px/1.2 system-ui, -apple-system, sans-serif;
        cursor: pointer;
        vertical-align: middle;
        white-space: nowrap;
        flex-shrink: 0;
        opacity: 0.9;
        transition: opacity 0.15s ease, border-color 0.15s ease;
      }
      #${PILL_ID}:hover { opacity: 1; }
      #${PILL_ID} .ol-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #3fb950;
        flex-shrink: 0;
      }
      #${PILL_ID}.is-offline {
        border-color: rgba(210, 153, 34, 0.45);
        color: #f2cc60;
      }
      #${PILL_ID}.is-offline .ol-dot { background: #d29922; }
      #${PILL_ID}.is-online {
        border-color: rgba(88, 166, 255, 0.35);
        color: #79c0ff;
      }
      #${PILL_ID}.is-online .ol-dot { background: #58a6ff; }
      #${PILL_ID}.is-update {
        border-color: rgba(210, 153, 34, 0.5);
        color: #f2cc60;
      }
      #${PILL_ID}.is-update .ol-dot { background: #d29922; }
      @media (max-width: 640px) {
        #${PILL_ID} {
          margin-left: 6px;
          padding: 0;
          width: 24px;
          height: 24px;
          justify-content: center;
        }
        #${PILL_ID} .ol-label { display: none; }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureModal() {
    injectStyles();
    let el = document.getElementById(MODAL_ID);
    if (el) return el;

    el = document.createElement("div");
    el.id = MODAL_ID;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Offline Library");
    el.innerHTML = `
      <div class="ol-panel">
        <div class="ol-header">
          <div>
            <h2 class="ol-title">Offline Library</h2>
            <div class="ol-sub" id="ol-storage-line">Checking storage…</div>
          </div>
          <button type="button" class="ol-btn" id="ol-close-btn">Close</button>
        </div>
        <div class="ol-actions">
          <button type="button" class="ol-btn ol-btn-primary" id="ol-download-all-btn">Download All</button>
          <button type="button" class="ol-btn ol-btn-danger" id="ol-remove-all-btn">Remove All</button>
          <span class="ol-status" id="ol-overall-status"></span>
        </div>
        <div class="ol-legend" aria-label="Status color key">
          <span class="ol-legend-item"><span class="ol-legend-dot" style="background:#3fb950"></span>Saved locally</span>
          <span class="ol-legend-item"><span class="ol-legend-dot" style="background:#58a6ff"></span>Online only</span>
          <span class="ol-legend-item"><span class="ol-legend-dot" style="background:#d29922"></span>Update available / Offline</span>
        </div>
        <div class="ol-body" id="ol-list"></div>
      </div>
    `;

    el.addEventListener("click", (e) => {
      if (e.target === el) closeModal();
    });
    el.querySelector("#ol-close-btn").addEventListener("click", closeModal);
    el.querySelector("#ol-download-all-btn").addEventListener("click", handleDownloadAll);
    el.querySelector("#ol-remove-all-btn").addEventListener("click", async () => {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
        activeScope = null;
      }
      await removeAll();
      partProgress = {};
      await refreshModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.classList.contains("open")) {
        e.stopPropagation();
        closeModal();
      }
    });

    document.body.appendChild(el);
    return el;
  }

  function renderStorage(storage) {
    const line = document.getElementById("ol-storage-line");
    if (!line) return;
    if (!storage) {
      line.textContent = "Storage estimate unavailable in this browser";
      return;
    }
    const savedBytes = currentParts
      .filter((p) => p.status !== "not-saved")
      .reduce((acc, p) => acc + (p.bytes || 0), 0);
    const savedCount = currentParts.filter((p) => p.status !== "not-saved").length;
    const persistText = storage.persisted ? "Persistent" : "Standard";
    const syncText = formatSyncTime(loadLastSync());
    line.textContent = `${savedCount}/${currentParts.length} saved (${formatBytes(savedBytes)}) · Quota ${formatBytes(storage.usage)} / ${formatBytes(storage.quota)} (${persistText}) · Last checked: ${syncText}`;
  }

  function renderActions() {
    const allBtn = document.getElementById("ol-download-all-btn");
    const statusEl = document.getElementById("ol-overall-status");
    if (!allBtn || !statusEl) return;

    if (activeAbort) {
      allBtn.textContent = "Cancel Download";
      allBtn.classList.remove("ol-btn-primary");
      allBtn.classList.add("ol-btn-danger");
      return;
    }

    allBtn.classList.add("ol-btn-primary");
    allBtn.classList.remove("ol-btn-danger");

    const remaining = currentParts.filter((p) => p.status !== "saved");
    const remBytes = remaining.reduce((acc, p) => acc + (p.bytes || 0), 0);
    if (remaining.length === 0) {
      allBtn.textContent = "All Saved";
      allBtn.disabled = true;
      statusEl.textContent = "Ready offline";
    } else {
      allBtn.disabled = false;
      allBtn.textContent = `Download All (${remaining.length} · ${formatBytes(remBytes)})`;
      if (!statusEl.dataset.busy) statusEl.textContent = "";
    }
  }

  function renderList() {
    const list = document.getElementById("ol-list");
    if (!list) return;

    const groups = new Map();
    for (const part of currentParts) {
      const vol = part.volume || "Other";
      if (!groups.has(vol)) groups.set(vol, []);
      groups.get(vol).push(part);
    }

    list.innerHTML = "";
    for (const [vol, parts] of groups.entries()) {
      const h = document.createElement("div");
      h.className = "ol-vol";

      const label = document.createElement("span");
      label.textContent = vol === "Other" ? "Archive Parts" : `Volume ${vol}`;
      h.appendChild(label);

      const rem = parts.filter((pt) => pt.status !== "saved");
      const remBytes = rem.reduce((acc, pt) => acc + (pt.bytes || 0), 0);
      const volBtn = document.createElement("button");
      volBtn.type = "button";
      volBtn.className = "ol-btn";

      if (activeAbort && activeScope === vol) {
        volBtn.textContent = `Cancel Vol ${vol}`;
        volBtn.classList.add("ol-btn-danger");
      } else if (activeAbort) {
        volBtn.textContent = rem.length ? `Vol ${vol} (${rem.length})` : `Vol ${vol} Saved`;
        volBtn.disabled = true;
      } else if (rem.length === 0) {
        volBtn.textContent = `Vol ${vol} Saved`;
        volBtn.disabled = true;
      } else {
        volBtn.textContent = `Download Vol ${vol} (${rem.length} · ${formatBytes(remBytes)})`;
      }

      volBtn.addEventListener("click", () => handleDownloadBatch(parts, vol));
      h.appendChild(volBtn);
      list.appendChild(h);

      for (const part of parts) {
        const row = document.createElement("div");
        row.className = "ol-row";

        const badge =
          part.status === "saved"
            ? `<span class="ol-badge ol-badge-saved">Saved</span>`
            : part.status === "update-available"
            ? `<span class="ol-badge ol-badge-update">Update available</span>`
            : "";

        const pages =
          part.global_start && part.global_end
            ? `pp. ${part.global_start}–${part.global_end}`
            : `${part.pages || ""} pages`;

        const isBusy = activePartIds.has(part.id);
        const pct = Math.round((partProgress[part.id] || 0) * 100);
        const btnLabel = isBusy
          ? `${pct}%`
          : part.status === "saved"
          ? "Remove"
          : part.status === "update-available"
          ? "Update"
          : "Save";

        row.innerHTML = `
          <div>
            <div class="ol-row-title">${escapeHtml(part.id)}${badge}</div>
            <div class="ol-row-meta">${escapeHtml(pages)} · ${formatBytes(part.bytes || 0)}</div>
          </div>
          <button type="button" class="ol-btn" ${isBusy ? "disabled" : ""}>${btnLabel}</button>
          ${isBusy ? `<div class="ol-bar"><span style="width:${pct}%"></span></div>` : ""}
        `;

        const btn = row.querySelector("button");
        btn.addEventListener("click", async () => {
          if (part.status === "saved") {
            await removePart(part);
            await refreshModal();
            return;
          }
          await downloadSingleInModal(part);
        });

        list.appendChild(row);
      }
    }
  }

  async function downloadSingleInModal(part) {
    activePartIds.add(part.id);
    partProgress[part.id] = 0;
    renderList();
    try {
      await downloadPart(part, {
        onProgress: (ratio) => {
          partProgress[part.id] = ratio;
          renderList();
        },
      });
    } catch (_e) {
      // swallow abort/network error cleanly and refresh UI state
    } finally {
      activePartIds.delete(part.id);
      delete partProgress[part.id];
      await refreshModal();
    }
  }

  async function downloadVolume(vol, opts = {}) {
    const manifest = currentManifest || (await fetchManifest());
    const states = await getPartStates(manifest);
    const volParts = states.filter((pt) => (pt.volume || "Other") === String(vol));
    return downloadAll(volParts, opts);
  }

  async function handleDownloadBatch(targetParts, scopeLabel) {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
      activeScope = null;
      renderActions();
      renderList();
      return;
    }

    const statusEl = document.getElementById("ol-overall-status");
    const controller = new AbortController();
    activeAbort = controller;
    activeScope = scopeLabel;
    if (statusEl) statusEl.dataset.busy = "1";
    renderActions();
    renderList();

    try {
      const prefix = scopeLabel === "all" ? "" : `Vol ${scopeLabel}: `;
      await downloadAll(targetParts, {
        signal: controller.signal,
        onOverallProgress: (done, total) => {
          if (statusEl) statusEl.textContent = `${prefix}${done}/${total} downloaded`;
        },
        onPartProgress: (part, ratio) => {
          activePartIds.add(part.id);
          partProgress[part.id] = ratio;
          renderList();
        },
      });
    } catch (_e) {
      if (statusEl && controller.signal.aborted) {
        statusEl.textContent = "Paused";
      }
    } finally {
      activeAbort = null;
      activeScope = null;
      activePartIds.clear();
      partProgress = {};
      if (statusEl) delete statusEl.dataset.busy;
      await refreshModal();
    }
  }

  function handleDownloadAll() {
    return handleDownloadBatch(currentParts, "all");
  }

  async function refreshModal() {
    if (!currentManifest) {
      currentManifest = await fetchManifest();
    }
    currentParts = await getPartStates(currentManifest);
    const storage = await getStorageStatus();
    renderStorage(storage);
    renderActions();
    renderList();
  }

  async function openModal() {
    const el = ensureModal();
    el.classList.add("open");
    await refreshModal();
  }

  function closeModal() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.classList.remove("open");
  }

  function mountMenuButton() {
    if (document.getElementById("peek-offline-btn")) return;
    const dictBtn = document.getElementById("peek-dict-btn");
    if (!dictBtn || !dictBtn.parentElement) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-offline-btn";
    btn.className = "btn-card-act";
    btn.title = "Manage offline PDF downloads";
    btn.textContent = "Offline Library";
    btn.addEventListener("click", () => {
      openModal();
    });
    dictBtn.parentElement.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountMenuButton, { once: true });
  } else {
    mountMenuButton();
  }

  let _lastPillPage = null;
  let _cachedPathsSet = null;
  let _cachedPathsAt = 0;

  async function getCachedPathSet(force = false) {
    const now = Date.now();
    if (!force && _cachedPathsSet && (now - _cachedPathsAt) < 10000) {
      return _cachedPathsSet;
    }
    try {
      const cache = await caches.open(PDF_CACHE);
      const keys = await cache.keys();
      const s = new Set();
      for (const req of keys) {
        try {
          const u = new URL(req.url);
          s.add(decodeURIComponent(u.pathname).toLowerCase());
          const fname = decodeURIComponent(u.pathname.split("/").pop() || "").toLowerCase();
          if (fname) s.add(fname);
        } catch (_e) {}
      }
      _cachedPathsSet = s;
      _cachedPathsAt = now;
      return s;
    } catch (_e) {
      return new Set();
    }
  }

  function getActivePageFileHint() {
    const g = Number((window.Twelve && window.Twelve.activePeekPage) || 0);
    if (!g || typeof PAGES === "undefined" || !Array.isArray(PAGES)) return "";
    const obj = PAGES.find((x) => x && x.g === g);
    if (!obj) return "";
    const raw = obj.sp_file || obj.pdf || obj.file || obj.f || obj.src || "";
    if (!raw) return "";
    try {
      const u = new URL(raw, window.location.href);
      return decodeURIComponent(u.pathname.split("/").pop() || "").toLowerCase();
    } catch (_e) {
      return decodeURIComponent(String(raw).split("?")[0].split("/").pop() || "").toLowerCase();
    }
  }

  function countAvailableUpdates() {
    if (!currentManifest || !Array.isArray(currentManifest.parts)) return 0;
    const stamps = loadStamps();
    let count = 0;
    for (const part of currentManifest.parts) {
      if (!part || !part.url || !part.stamp) continue;
      const localStamp = stamps[canonicalUrl(part.url)];
      if (localStamp && localStamp !== part.stamp) count += 1;
    }
    return count;
  }

  async function updateStatusPill(forceCacheRefresh = false) {
    injectStyles();
    let pill = document.getElementById(PILL_ID);
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.id = PILL_ID;
      pill.addEventListener("click", () => openModal());
    }
    const syncBtn = document.getElementById("reader-cloud-sync-btn");
    if (syncBtn && syncBtn.parentNode) {
      if (pill.previousElementSibling !== syncBtn) {
        syncBtn.insertAdjacentElement("afterend", pill);
      }
    }
    if (!pill) return;

    const online = navigator.onLine !== false;
    const lastSync = loadLastSync();
    const shortSync = formatSyncTime(lastSync, { short: true });
    const fullSync = formatSyncTime(lastSync);

    pill.classList.remove("is-offline", "is-online", "is-update");

    if (!online) {
      pill.classList.add("is-offline");
      pill.innerHTML = `<span class="ol-dot"></span><span class="ol-label">Offline · Synced ${escapeHtml(shortSync)}</span>`;
      pill.title = `Offline mode — last synced online: ${fullSync}. Click to open Offline Library.`;
      return;
    }

    const fileHint = getActivePageFileHint();
    let isCached = false;
    if (fileHint) {
      const cached = await getCachedPathSet(forceCacheRefresh);
      isCached = cached.has(fileHint);
    }

    if (isCached) {
      pill.innerHTML = `<span class="ol-dot"></span><span class="ol-label">Local · ${escapeHtml(shortSync)}</span>`;
      pill.title = `This section is saved locally (served from cache) — last synced: ${fullSync}. Click to open Offline Library.`;
    } else {
      pill.classList.add("is-online");
      pill.innerHTML = `<span class="ol-dot"></span><span class="ol-label">Online · ${escapeHtml(shortSync)}</span>`;
      pill.title = fileHint
        ? `This section is not downloaded yet (streaming from R2) — last synced: ${fullSync}. Click to open Offline Library.`
        : `Online — last synced: ${fullSync}. Click to open Offline Library.`;
    }
  }

  setInterval(() => {
    const cur = (window.Twelve && window.Twelve.activePeekPage) || null;
    const syncBtn = document.getElementById("reader-cloud-sync-btn");
    const pill = document.getElementById(PILL_ID);
    const needsDock = syncBtn && (!pill || pill.previousElementSibling !== syncBtn);
    if (cur !== _lastPillPage || needsDock) {
      _lastPillPage = cur;
      updateStatusPill(false);
    }
  }, 600);

  const BG_CHECK_THROTTLE_MS = 30 * 60 * 1000;
  let _bgCheckInFlight = false;

  async function checkManifestInBackground(force = false) {
    if (_bgCheckInFlight || navigator.onLine === false) return;
    if (!force && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) return;
    const last = loadLastSync();
    if (!force && last && (Date.now() - last) < BG_CHECK_THROTTLE_MS) return;
    _bgCheckInFlight = true;
    try {
      const m = await fetchManifest();
      if (m) currentManifest = m;
    } catch (_e) {
      // Silent background check: ignore transient network failures
    } finally {
      _bgCheckInFlight = false;
    }
  }

  window.addEventListener("online", () => {
    updateStatusPill(false);
    checkManifestInBackground(false);
  });
  window.addEventListener("offline", () => updateStatusPill(false));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkManifestInBackground(false);
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      updateStatusPill(false);
      setTimeout(() => checkManifestInBackground(false), 2500);
    }, { once: true });
  } else {
    updateStatusPill(false);
    setTimeout(() => checkManifestInBackground(false), 2500);
  }

  window.TwelveOffline = {
    fetchManifest,
    getPartStates,
    getStorageStatus,
    downloadPart,
    downloadAll,
    downloadVolume,
    removePart,
    removeAll,
    openModal,
    closeModal,
  };
})();
