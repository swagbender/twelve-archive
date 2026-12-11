(() => {
  const CFG_KEY = "twelve_gist_sync_cfg_v1";
  const META_KEY = "twelve_gist_sync_meta_v1";
  const GIST_FILE = "twelve-reader-state.json";

  const SYNC_KEYS = new Set([
    "twelve_reader_progress_v1",
    "twelve_codex_bookmarks_v1",
    "twelve_page_notes_v1",
    "twelve_peek_scroll_v1",
    "twelve_peek_view_mode_v1",
    "twelve_peek_fullpage_v1",
    "twelve_peek_spread_v1",
    "twelve_ocr_reflow_v1",
  ]);

  let pushTimer = null;
  let isApplyingRemote = false;
  let inFlightPull = null;
  let initialPullDone = false;
  let lastEtag = null;
  let lastStatusText = "";

  function getCfg() {
    try {
      const cfg = JSON.parse(localStorage.getItem(CFG_KEY) || "null");
      return (cfg && cfg.gistId && cfg.token) ? cfg : null;
    } catch (_e) {
      return null;
    }
  }

  function getMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(META_KEY) || "{}");
      return (m && typeof m === "object") ? m : {};
    } catch (_e) {
      return {};
    }
  }

  function setMeta(patch) {
    const next = Object.assign(getMeta(), patch);
    try {
      Storage.prototype.setItem.call(localStorage, META_KEY, JSON.stringify(next));
    } catch (_e) {}
    return next;
  }

  function setStatus(msg) {
    lastStatusText = msg;
    const el = document.getElementById("twelve-sync-status");
    if (el) el.textContent = msg;
    const btn = document.getElementById("peek-cloud-sync-btn");
    if (btn) {
      btn.textContent = getCfg() ? "Cloud Sync ●" : "Cloud Sync";
    }
  }

  function syncBookmarkLedger() {
    const meta = getMeta();
    const ledger = Object.assign({}, meta.bookmarkLedger || {});
    let current = [];
    try {
      current = JSON.parse(localStorage.getItem("twelve_codex_bookmarks_v1") || "[]");
    } catch (_e) {}
    const currentSet = new Set(Array.isArray(current) ? current.map(Number) : []);
    const now = Date.now();

    for (const g of currentSet) {
      if (!ledger[g] || !ledger[g].starred) {
        ledger[g] = { starred: true, ts: now };
      }
    }
    for (const [gStr, entry] of Object.entries(ledger)) {
      const g = Number(gStr);
      if (entry && entry.starred && !currentSet.has(g)) {
        ledger[gStr] = { starred: false, ts: now };
      }
    }
    setMeta({ bookmarkLedger: ledger });
    return ledger;
  }

  function collectSnapshot() {
    const data = {};
    for (const k of SYNC_KEYS) {
      const v = localStorage.getItem(k);
      if (v !== null) data[k] = v;
    }
    const ledger = syncBookmarkLedger();
    const meta = getMeta();
    return {
      version: 2,
      updatedAt: meta.localUpdatedAt || Date.now(),
      bookmarkLedger: ledger,
      data,
    };
  }

  function saveRollingBackup(reason = "pre-merge") {
    try {
      const BACKUP_KEY = "twelve_sync_backup_v1";
      const existing = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
      const list = Array.isArray(existing) ? existing : [];
      const snap = {
        ts: Date.now(),
        reason,
        progress: localStorage.getItem("twelve_reader_progress_v1"),
        bookmarks: localStorage.getItem("twelve_codex_bookmarks_v1"),
        notes: localStorage.getItem("twelve_page_notes_v1"),
      };
      list.unshift(snap);
      Storage.prototype.setItem.call(localStorage, BACKUP_KEY, JSON.stringify(list.slice(0, 3)));
    } catch (_e) {}
  }

  function mergeAndApply(remoteSnap, forceOverwrite = false) {
    if (!remoteSnap || typeof remoteSnap !== "object" || !remoteSnap.data) return false;
    saveRollingBackup(forceOverwrite ? "force-pull" : "auto-merge");
    const rData = remoteSnap.data;
    const remoteTs = Number(remoteSnap.updatedAt) || 0;
    const meta = getMeta();
    const localTs = Number(meta.localUpdatedAt) || 0;
    let changed = false;

    isApplyingRemote = true;
    try {
      // 1. Reader progress: newest timestamp wins globally and per volume
      if (rData.twelve_reader_progress_v1) {
        try {
          const rProg = JSON.parse(rData.twelve_reader_progress_v1);
          const lProg = JSON.parse(localStorage.getItem("twelve_reader_progress_v1") || "{}");
          const mergedVols = Object.assign({}, lProg.vols || {});
          let progChanged = false;

          if (rProg.vols && typeof rProg.vols === "object") {
            for (const [vKey, rEntry] of Object.entries(rProg.vols)) {
              const lEntry = mergedVols[vKey];
              if (forceOverwrite || !lEntry || (Number(rEntry.ts) || 0) >= (Number(lEntry.ts) || 0)) {
                mergedVols[vKey] = rEntry;
                progChanged = true;
              }
            }
          }

          let mergedLast = lProg.last || null;
          if (rProg.last && (forceOverwrite || !mergedLast || (Number(rProg.last.ts) || 0) >= (Number(mergedLast.ts) || 0))) {
            mergedLast = rProg.last;
            progChanged = true;
          }

          if (progChanged) {
            const nextProg = { vols: mergedVols, last: mergedLast };
            Storage.prototype.setItem.call(localStorage, "twelve_reader_progress_v1", JSON.stringify(nextProg));
            changed = true;
          }
        } catch (_e) {}
      }

      // 2. Bookmarks: per-page tombstone ledger so un-starring syncs cleanly
      const lLedger = syncBookmarkLedger();
      const rLedger = (remoteSnap.bookmarkLedger && typeof remoteSnap.bookmarkLedger === "object")
        ? remoteSnap.bookmarkLedger
        : {};
      // Back-compat if remote only has v1 array
      if (!remoteSnap.bookmarkLedger && rData.twelve_codex_bookmarks_v1) {
        try {
          const rArr = JSON.parse(rData.twelve_codex_bookmarks_v1);
          if (Array.isArray(rArr)) {
            for (const g of rArr) rLedger[String(g)] = { starred: true, ts: remoteTs || 1 };
          }
        } catch (_e) {}
      }

      let ledgerChanged = false;
      for (const [gStr, rEntry] of Object.entries(rLedger)) {
        const lEntry = lLedger[gStr];
        if (!lEntry || (Number(rEntry.ts) || 0) > (Number(lEntry.ts) || 0)) {
          lLedger[gStr] = rEntry;
          ledgerChanged = true;
        }
      }
      if (ledgerChanged) {
        const nextStars = Object.entries(lLedger)
          .filter(([, ent]) => ent && ent.starred)
          .map(([gStr]) => Number(gStr))
          .sort((a, b) => a - b);
        Storage.prototype.setItem.call(localStorage, "twelve_codex_bookmarks_v1", JSON.stringify(nextStars));
        setMeta({ bookmarkLedger: lLedger });
        changed = true;
      }

      // 3. Per-page margin notes: per-page last-write-wins via note.ts
      if (rData.twelve_page_notes_v1) {
        try {
          const rNotes = JSON.parse(rData.twelve_page_notes_v1);
          const lNotes = JSON.parse(localStorage.getItem("twelve_page_notes_v1") || "{}");
          if (rNotes && typeof rNotes === "object" && lNotes && typeof lNotes === "object") {
            let notesChanged = false;
            for (const [gKey, rNote] of Object.entries(rNotes)) {
              const lNote = lNotes[gKey];
              if (!lNote || (Number(rNote.ts) || 0) > (Number(lNote.ts) || 0)) {
                lNotes[gKey] = rNote;
                notesChanged = true;
              }
            }
            if (notesChanged) {
              Storage.prototype.setItem.call(localStorage, "twelve_page_notes_v1", JSON.stringify(lNotes));
              changed = true;
            }
          }
        } catch (_e) {}
      }

      // 4. Reader display preferences: adopt remote if remote snapshot is newer
      if (remoteTs > localTs) {
        const prefKeys = [
          "twelve_peek_scroll_v1",
          "twelve_peek_view_mode_v1",
          "twelve_peek_fullpage_v1",
          "twelve_peek_spread_v1",
          "twelve_ocr_reflow_v1",
        ];
        for (const k of prefKeys) {
          if (k in rData && rData[k] !== localStorage.getItem(k)) {
            Storage.prototype.setItem.call(localStorage, k, rData[k]);
            changed = true;
          }
        }
      }
    } finally {
      isApplyingRemote = false;
    }

    if (changed || remoteTs > localTs) {
      setMeta({ localUpdatedAt: Math.max(remoteTs, localTs, Date.now()) });
    }
    return changed;
  }

  async function pullNow(options = {}) {
    const cfg = getCfg();
    if (!cfg) return false;
    if (inFlightPull) return inFlightPull;

    inFlightPull = (async () => {
      try {
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
          headers: {
            Authorization: `Bearer ${cfg.token}`,
            Accept: "application/vnd.github+json",
          },
          cache: "no-store",
        });
        if (!res.ok) {
          setStatus(`Sync error (${res.status})`);
          return false;
        }
        const etag = res.headers.get("ETag");
        if (etag) lastEtag = etag;

        const gist = await res.json();
        const file = gist.files && gist.files[GIST_FILE];
        let parsed = null;
        if (file && file.content) {
          try { parsed = JSON.parse(file.content); } catch (_e) {}
        }

        initialPullDone = true;

        if (!parsed || !parsed.data) {
          await pushNow(true);
          return false;
        }

        const changed = mergeAndApply(parsed, Boolean(options.forceOverwrite));
        const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setStatus(`Synced at ${nowStr}`);

        // If local had unsynced offline edits, flush merged state back up
        if (getMeta().dirty) {
          await pushNow(true);
        }

        if (changed && options.reloadOnChange !== false) {
          window.dispatchEvent(new Event("storage"));
        }
        return changed;
      } catch (_e) {
        setStatus("Offline (using local state)");
        return false;
      } finally {
        inFlightPull = null;
      }
    })();

    return inFlightPull;
  }

  async function pushNow(bypassPullGate = false, retryCount = 0) {
    const cfg = getCfg();
    if (!cfg) return false;
    if (!initialPullDone && !bypassPullGate) {
      await pullNow({ reloadOnChange: false });
      return true;
    }

    const snap = collectSnapshot();
    const headers = {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };

    try {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          files: {
            [GIST_FILE]: {
              content: JSON.stringify(snap),
            },
          },
        }),
      });

      // Concurrent write on another device: pull, merge, and retry once
      if (res.status === 412 && retryCount < 1) {
        lastEtag = null;
        await pullNow({ reloadOnChange: false });
        return pushNow(true, retryCount + 1);
      }

      if (!res.ok) {
        setStatus(`Push error (${res.status})`);
        return false;
      }

      const nextEtag = res.headers.get("ETag");
      if (nextEtag) lastEtag = nextEtag;
      setMeta({ dirty: false });

      const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setStatus(`Synced at ${nowStr}`);
      return true;
    } catch (_e) {
      setMeta({ dirty: true });
      setStatus("Offline (queued locally)");
      return false;
    }
  }

  function schedulePush() {
    if (!getCfg()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushNow(false);
    }, 2500);
  }

  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    origSetItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNC_KEYS.has(String(key))) {
      setMeta({ localUpdatedAt: Date.now(), dirty: true });
      if (String(key) === "twelve_codex_bookmarks_v1") {
        syncBookmarkLedger();
      }
      schedulePush();
    }
  };

  function ensureModal() {
    let modal = document.getElementById("twelve-sync-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "twelve-sync-modal";
    modal.style.cssText = [
      "position:fixed", "inset:0", "z-index:10050", "display:none",
      "align-items:center", "justify-content:center", "padding:16px",
      "background:rgba(10,12,16,0.72)", "backdrop-filter:blur(4px)"
    ].join(";");

    const cfg = getCfg() || { gistId: "", token: "" };
    modal.innerHTML = `
      <div style="width:min(420px,100%);background:var(--card,#161b22);color:var(--fg,#e6edf3);border:1px solid var(--border,#30363d);border-radius:12px;padding:18px;box-shadow:0 16px 40px rgba(0,0,0,0.45);font:inherit;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <strong style="font-size:15px;">GitHub Gist Cloud Sync</strong>
          <button type="button" id="twelve-sync-close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;padding:2px 6px;">✕</button>
        </div>
        <p style="font-size:12.5px;opacity:0.82;margin:0 0 12px;line-height:1.45;">
          Syncs your reading position, bookmarks, notes, and reader settings across browsers via a private GitHub Gist. Stored only in this browser.
        </p>
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">Secret Gist ID</label>
        <input id="twelve-sync-gist-input" type="text" autocomplete="off" spellcheck="false" placeholder="e.g. a1b2c3d4e5f6..." value="${cfg.gistId}"
          style="width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:10px;border-radius:8px;border:1px solid var(--border,#30363d);background:var(--bg,#0d1117);color:inherit;font-size:13px;" />
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">GitHub Token (gist scope)</label>
        <input id="twelve-sync-token-input" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_... or ghp_..." value="${cfg.token}"
          style="width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:12px;border-radius:8px;border:1px solid var(--border,#30363d);background:var(--bg,#0d1117);color:inherit;font-size:13px;" />
        <div id="twelve-sync-status" style="font-size:12px;opacity:0.85;min-height:18px;margin-bottom:12px;">${lastStatusText || (cfg.gistId ? "Configured" : "Not configured")}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button type="button" id="twelve-sync-disconnect" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12.5px;">Disconnect</button>
          <button type="button" id="twelve-sync-pull" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12.5px;">Force Pull</button>
          <button type="button" id="twelve-sync-now" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12.5px;">Sync Now</button>
          <button type="button" id="twelve-sync-save" style="padding:7px 13px;border-radius:8px;border:none;background:#2f81f7;color:#fff;font-weight:600;cursor:pointer;font-size:12.5px;">Save & Sync</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.style.display = "none";
    });
    modal.querySelector("#twelve-sync-close").addEventListener("click", () => {
      modal.style.display = "none";
    });
    modal.querySelector("#twelve-sync-save").addEventListener("click", async () => {
      const rawId = modal.querySelector("#twelve-sync-gist-input").value.trim();
      const gistId = rawId.includes("/") ? rawId.split("/").filter(Boolean).pop() : rawId;
      const token = modal.querySelector("#twelve-sync-token-input").value.trim();
      if (!gistId || !token) {
        setStatus("Enter both Gist ID and token.");
        return;
      }
      origSetItem.call(localStorage, CFG_KEY, JSON.stringify({ gistId, token }));
      lastEtag = null;
      initialPullDone = false;
      setStatus("Connecting...");
      const changed = await pullNow({ reloadOnChange: false });
      await pushNow(true);
      if (changed) {
        window.location.reload();
      }
    });
    modal.querySelector("#twelve-sync-pull").addEventListener("click", async () => {
      if (!getCfg()) {
        setStatus("Save Gist ID and token first.");
        return;
      }
      setStatus("Pulling cloud state...");
      const changed = await pullNow({ reloadOnChange: false, forceOverwrite: true });
      if (changed) {
        window.location.reload();
      } else {
        setStatus("Already matches cloud");
      }
    });
    modal.querySelector("#twelve-sync-now").addEventListener("click", async () => {
      if (!getCfg()) {
        setStatus("Save Gist ID and token first.");
        return;
      }
      setStatus("Syncing...");
      const changed = await pullNow({ reloadOnChange: false });
      await pushNow(true);
      if (changed) {
        window.location.reload();
      }
    });
    modal.querySelector("#twelve-sync-disconnect").addEventListener("click", () => {
      localStorage.removeItem(CFG_KEY);
      localStorage.removeItem(META_KEY);
      lastEtag = null;
      initialPullDone = false;
      modal.querySelector("#twelve-sync-gist-input").value = "";
      modal.querySelector("#twelve-sync-token-input").value = "";
      setStatus("Disconnected");
    });

    return modal;
  }

  function openSyncModal() {
    const modal = ensureModal();
    const cfg = getCfg();
    modal.querySelector("#twelve-sync-gist-input").value = cfg ? cfg.gistId : "";
    modal.querySelector("#twelve-sync-token-input").value = cfg ? cfg.token : "";
    modal.style.display = "flex";
  }

  function injectToolsButton() {
    const menu = document.getElementById("peek-more-menu");
    if (!menu || document.getElementById("peek-cloud-sync-btn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-cloud-sync-btn";
    btn.className = "peek-btn";
    btn.title = "Sync reading progress, bookmarks, and notes via GitHub Gist";
    btn.textContent = getCfg() ? "Cloud Sync ●" : "Cloud Sync";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.classList.remove("open");
      openSyncModal();
    });
    menu.appendChild(btn);
  }

  function init() {
    injectToolsButton();
    if (getCfg()) {
      pullNow({ reloadOnChange: true });
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && getCfg()) {
        pullNow({ reloadOnChange: false });
      }
    });
    window.addEventListener("online", () => {
      if (getCfg()) {
        pullNow({ reloadOnChange: false });
      }
    });
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.cloudSync = { pullNow, pushNow, openModal: openSyncModal };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
