(() => {
  const CFG_KEY = "twelve_gist_sync_cfg_v1";
  const META_KEY = "twelve_gist_sync_meta_v1";
  const BACKUP_KEY = "twelve_sync_backup_v1";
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
    "twelve_recent_pages_v1",
    "twelve_saved_passages_v1",
    "twelve_commonplace_threads_v1",
  ]);

  let pushTimer = null;
  let isApplyingRemote = false;
  let inFlightPull = null;
  let inFlightPush = null;
  let initialPullDone = false;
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

  function detectDefaultDeviceLabel() {
    const ua = navigator.userAgent || "";
    const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
    const platform = /iPhone/i.test(ua)
      ? "iPhone"
      : /iPad/i.test(ua)
      ? "iPad"
      : /Android/i.test(ua)
      ? "Android"
      : /Mac/i.test(ua)
      ? "Mac"
      : /Win/i.test(ua)
      ? "Windows"
      : "Device";
    const browser = isMobile
      ? (/CriOS/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : "Mobile")
      : (/Edg\//i.test(ua) ? "Edge" : /Chrome\//i.test(ua) ? "Chrome" : /Firefox\//i.test(ua) ? "Firefox" : /Safari\//i.test(ua) ? "Safari" : "Browser");
    const host = window.location.hostname || "";
    const port = window.location.port ? `:${window.location.port}` : "";
    const env = (host === "127.0.0.1" || host === "localhost")
      ? `Local${port}`
      : host.endsWith("github.io")
      ? "GitHub Pages"
      : (host || "Local File");
    return `${platform} · ${browser} (${env})`;
  }

  function getDeviceIdentity() {
    const meta = getMeta();
    let deviceId = meta.deviceId;
    if (!deviceId) {
      const rand = Math.random().toString(36).slice(2, 8);
      deviceId = `dev_${Date.now().toString(36)}_${rand}`;
      setMeta({ deviceId });
    }
    const label = (meta.deviceLabel && String(meta.deviceLabel).trim()) || detectDefaultDeviceLabel();
    return { deviceId, label };
  }

  function readLocalDevicePosition() {
    const { deviceId, label } = getDeviceIdentity();
    let prog = {};
    try {
      prog = JSON.parse(localStorage.getItem("twelve_reader_progress_v1") || "{}");
    } catch (_e) {}
    const last = (prog && prog.last && typeof prog.last === "object") ? prog.last : null;
    const urlG = Number(new URLSearchParams(window.location.search).get("g") || 0);
    const activeG = Number((last && last.g) || urlG || 0);
    const vol = (last && last.vol) || "";
    const ts = Number((last && last.ts) || getMeta().localUpdatedAt || Date.now());
    return {
      deviceId,
      label,
      origin: window.location.origin || "file://",
      g: activeG > 0 ? activeG : null,
      vol,
      ts,
    };
  }

  function formatRelativeTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "unknown";
    const diffSec = Math.max(0, Math.round((Date.now() - n) / 1000));
    if (diffSec < 45) return "just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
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

  function syncNoteTombstones() {
    const meta = getMeta();
    const tombs = Object.assign({}, meta.noteTombstones || {});
    let notes = {};
    try {
      notes = JSON.parse(localStorage.getItem("twelve_page_notes_v1") || "{}");
    } catch (_e) {}
    if (!notes || typeof notes !== "object") notes = {};
    const now = Date.now();

    const prevKnown = Array.isArray(meta.knownNoteKeys) ? meta.knownNoteKeys : [];
    for (const k of Object.keys(notes)) {
      if (notes[k]) delete tombs[k];
    }
    for (const oldK of prevKnown) {
      if (!(oldK in notes) && !tombs[oldK]) {
        tombs[oldK] = now;
      }
    }

    setMeta({ noteTombstones: tombs, knownNoteKeys: Object.keys(notes) });
    return tombs;
  }

  function syncPassageTombstones() {
    const meta = getMeta();
    const tombs = Object.assign({}, meta.passageTombstones || {});
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem("twelve_saved_passages_v1") || "[]");
    } catch (_e) {}
    if (!Array.isArray(list)) list = [];
    const now = Date.now();
    const currentIds = new Set(list.map(x => x && x.id).filter(Boolean));
    const prevKnown = Array.isArray(meta.knownPassageIds) ? meta.knownPassageIds : [];

    for (const id of currentIds) {
      delete tombs[id];
    }
    for (const oldId of prevKnown) {
      if (!currentIds.has(oldId) && !tombs[oldId]) {
        tombs[oldId] = now;
      }
    }
    setMeta({ passageTombstones: tombs, knownPassageIds: Array.from(currentIds) });
    return tombs;
  }

  function normalizeNoteEntry(val, fallbackTs) {
    if (val && typeof val === "object") {
      return { text: String(val.text ?? val.note ?? ""), ts: Number(val.ts) || fallbackTs };
    }
    return { text: String(val || ""), ts: fallbackTs };
  }

  function mergeDeviceMaps(localMap, remoteMap) {
    const merged = {};
    for (const src of [remoteMap, localMap]) {
      if (!src || typeof src !== "object") continue;
      for (const [id, entry] of Object.entries(src)) {
        if (!entry || typeof entry !== "object") continue;
        const prev = merged[id];
        if (!prev || (Number(entry.ts) || 0) >= (Number(prev.ts) || 0)) {
          merged[id] = Object.assign({}, entry, { deviceId: id });
        }
      }
    }
    return merged;
  }

  function collectSnapshot() {
    const data = {};
    for (const k of SYNC_KEYS) {
      const v = localStorage.getItem(k);
      if (v !== null) data[k] = v;
    }
    const ledger = syncBookmarkLedger();
    const noteTombstones = syncNoteTombstones();
    const passageTombstones = syncPassageTombstones();
    const meta = getMeta();
    const selfPos = readLocalDevicePosition();
    const devices = mergeDeviceMaps(meta.knownDevices || {}, {});
    devices[selfPos.deviceId] = selfPos;
    setMeta({ knownDevices: devices });

    return {
      version: 4,
      updatedAt: meta.localUpdatedAt || Date.now(),
      sourceDevice: selfPos,
      devices,
      bookmarkLedger: ledger,
      noteTombstones,
      passageTombstones,
      data,
    };
  }

  function saveRollingBackup(reason = "pre-merge") {
    try {
      const existing = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
      const list = Array.isArray(existing) ? existing : [];
      const fullData = {};
      for (const k of SYNC_KEYS) {
        const val = localStorage.getItem(k);
        if (val !== null) fullData[k] = val;
      }
      const snap = {
        ts: Date.now(),
        reason,
        data: fullData,
        progress: fullData.twelve_reader_progress_v1 ?? null,
        bookmarks: fullData.twelve_codex_bookmarks_v1 ?? null,
        notes: fullData.twelve_page_notes_v1 ?? null,
      };
      list.unshift(snap);
      Storage.prototype.setItem.call(localStorage, BACKUP_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (_e) {}
  }

  function restoreLatestBackup() {
    try {
      const list = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
      if (!Array.isArray(list) || !list.length) return false;
      const snap = list[0];
      isApplyingRemote = true;
      try {
        if (snap.data && typeof snap.data === "object") {
          for (const k of SYNC_KEYS) {
            if (k in snap.data && snap.data[k] !== null && snap.data[k] !== undefined) {
              Storage.prototype.setItem.call(localStorage, k, snap.data[k]);
            }
          }
        } else {
          if (snap.progress !== null && snap.progress !== undefined) {
            Storage.prototype.setItem.call(localStorage, "twelve_reader_progress_v1", snap.progress);
          }
          if (snap.bookmarks !== null && snap.bookmarks !== undefined) {
            Storage.prototype.setItem.call(localStorage, "twelve_codex_bookmarks_v1", snap.bookmarks);
          }
          if (snap.notes !== null && snap.notes !== undefined) {
            Storage.prototype.setItem.call(localStorage, "twelve_page_notes_v1", snap.notes);
          }
        }
      } finally {
        isApplyingRemote = false;
      }
      setMeta({ localUpdatedAt: Date.now(), dirty: true });
      return true;
    } catch (_e) {
      return false;
    }
  }

  function exportJsonBackup() {
    const snap = collectSnapshot();
    snap.exportedAt = new Date().toISOString();
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `twelve-archive-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported backup (${Object.keys(snap.data || {}).length} keys)`);
  }

  function importJsonBackupFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (!parsed || typeof parsed !== "object" || !parsed.data || typeof parsed.data !== "object") {
          setStatus("Invalid backup JSON format.");
          return;
        }
        const validKeys = Object.keys(parsed.data).filter((k) => SYNC_KEYS.has(k));
        if (!validKeys.length) {
          setStatus("Backup file contains no reader data.");
          return;
        }
        const changed = mergeAndApply(parsed, false);
        setMeta({ localUpdatedAt: Date.now(), dirty: true });
        if (getCfg()) schedulePush();
        if (changed) {
          setStatus("Backup merged — reloading...");
          setTimeout(() => window.location.reload(), 350);
        } else {
          setStatus("Backup checked (already up to date)");
        }
      } catch (_e) {
        setStatus("Could not parse backup JSON.");
      }
    };
    reader.readAsText(file);
  }

  function mergeAndApply(remoteSnap, forceOverwrite = false) {
    if (!remoteSnap || typeof remoteSnap !== "object" || !remoteSnap.data) return false;
    saveRollingBackup(forceOverwrite ? "force-pull" : "auto-merge");
    const rData = remoteSnap.data;
    const remoteTs = Number(remoteSnap.updatedAt) || 0;
    const meta = getMeta();
    const localTs = Number(meta.localUpdatedAt) || 0;
    let changed = false;

    // Merge device registry from remote snapshot
    const remoteDevices = Object.assign({}, remoteSnap.devices || {});
    if (remoteSnap.sourceDevice && remoteSnap.sourceDevice.deviceId) {
      remoteDevices[remoteSnap.sourceDevice.deviceId] = remoteSnap.sourceDevice;
    }
    const selfPos = readLocalDevicePosition();
    const mergedDevices = mergeDeviceMaps(meta.knownDevices || {}, remoteDevices);
    mergedDevices[selfPos.deviceId] = selfPos;
    setMeta({ knownDevices: mergedDevices });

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
              if (forceOverwrite || !lEntry || (Number(rEntry.ts) || 0) > (Number(lEntry.ts) || 0)) {
                mergedVols[vKey] = rEntry;
                progChanged = true;
              }
            }
          }

          let mergedLast = lProg.last || null;
          if (rProg.last && (forceOverwrite || !mergedLast || (Number(rProg.last.ts) || 0) > (Number(mergedLast.ts) || 0))) {
            mergedLast = Object.assign({}, rProg.last);
            if (remoteSnap.sourceDevice && remoteSnap.sourceDevice.label && !mergedLast.deviceLabel) {
              mergedLast.deviceLabel = remoteSnap.sourceDevice.label;
            }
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
        if (forceOverwrite || !lEntry || (Number(rEntry.ts) || 0) > (Number(lEntry.ts) || 0)) {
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

      // 3. Per-page margin notes: per-page LWW + deletion tombstones
      const lTombs = syncNoteTombstones();
      const rTombs = (remoteSnap.noteTombstones && typeof remoteSnap.noteTombstones === "object")
        ? remoteSnap.noteTombstones
        : {};
      const mergedTombs = Object.assign({}, lTombs);
      for (const [k, ts] of Object.entries(rTombs)) {
        if ((Number(ts) || 0) > (Number(mergedTombs[k]) || 0)) {
          mergedTombs[k] = Number(ts);
        }
      }

      if (rData.twelve_page_notes_v1 || Object.keys(mergedTombs).length) {
        try {
          const rNotes = rData.twelve_page_notes_v1 ? JSON.parse(rData.twelve_page_notes_v1) : {};
          const lNotes = JSON.parse(localStorage.getItem("twelve_page_notes_v1") || "{}");
          if (rNotes && typeof rNotes === "object" && lNotes && typeof lNotes === "object") {
            let notesChanged = false;

            for (const [gKey, rawRNote] of Object.entries(rNotes)) {
              const rNorm = normalizeNoteEntry(rawRNote, remoteTs || 1);
              const tombTs = Number(mergedTombs[gKey]) || 0;
              if (!forceOverwrite && tombTs >= rNorm.ts) continue;

              const lRaw = lNotes[gKey];
              const lNorm = lRaw ? normalizeNoteEntry(lRaw, localTs || 0) : null;
              if (forceOverwrite || !lNorm || rNorm.ts > lNorm.ts) {
                lNotes[gKey] = typeof rawRNote === "object" ? rawRNote : rNorm;
                delete mergedTombs[gKey];
                notesChanged = true;
              }
            }

            for (const [gKey, tombTs] of Object.entries(mergedTombs)) {
              if (gKey in lNotes) {
                const lNorm = normalizeNoteEntry(lNotes[gKey], localTs || 0);
                if (forceOverwrite || Number(tombTs) > lNorm.ts) {
                  delete lNotes[gKey];
                  notesChanged = true;
                } else {
                  delete mergedTombs[gKey];
                }
              }
            }

            if (notesChanged) {
              Storage.prototype.setItem.call(localStorage, "twelve_page_notes_v1", JSON.stringify(lNotes));
              changed = true;
            }
            setMeta({ noteTombstones: mergedTombs, knownNoteKeys: Object.keys(lNotes) });
          }
        } catch (_e) {}
      }

      // 3b. Recent pages trail: merge local + remote by newest timestamp, keep top 15
      if (rData.twelve_recent_pages_v1) {
        try {
          const rList = JSON.parse(rData.twelve_recent_pages_v1);
          const lList = JSON.parse(localStorage.getItem("twelve_recent_pages_v1") || "[]");
          if (forceOverwrite && Array.isArray(rList)) {
            Storage.prototype.setItem.call(localStorage, "twelve_recent_pages_v1", JSON.stringify(rList.slice(0, 15)));
            changed = true;
          } else if (Array.isArray(rList) && Array.isArray(lList)) {
            const byPage = new Map();
            for (const item of [...lList, ...rList]) {
              const g = Number(typeof item === "object" && item !== null ? item.g : item);
              const ts = typeof item === "object" && item !== null ? Number(item.ts || 0) : 0;
              if (g > 0 && (!byPage.has(g) || ts > byPage.get(g).ts)) {
                byPage.set(g, { g, ts });
              }
            }
            const merged = Array.from(byPage.values())
              .sort((a, b) => b.ts - a.ts)
              .slice(0, 15);
            const nextStr = JSON.stringify(merged);
            if (nextStr !== localStorage.getItem("twelve_recent_pages_v1")) {
              Storage.prototype.setItem.call(localStorage, "twelve_recent_pages_v1", nextStr);
              changed = true;
            }
          }
        } catch (_e) {}
      }

      // 3c. Saved scripture passages: merge by id with deletion tombstones
      const lPassTombs = syncPassageTombstones();
      const rPassTombs = (remoteSnap.passageTombstones && typeof remoteSnap.passageTombstones === "object")
        ? remoteSnap.passageTombstones
        : {};
      const mergedPassTombs = Object.assign({}, lPassTombs);
      for (const [id, ts] of Object.entries(rPassTombs)) {
        if ((Number(ts) || 0) > (Number(mergedPassTombs[id]) || 0)) {
          mergedPassTombs[id] = Number(ts);
        }
      }

      if (rData.twelve_saved_passages_v1 || Object.keys(mergedPassTombs).length) {
        try {
          const rPass = rData.twelve_saved_passages_v1 ? JSON.parse(rData.twelve_saved_passages_v1) : [];
          const lPass = JSON.parse(localStorage.getItem("twelve_saved_passages_v1") || "[]");
          if (forceOverwrite && Array.isArray(rPass)) {
            Storage.prototype.setItem.call(localStorage, "twelve_saved_passages_v1", JSON.stringify(rPass));
            setMeta({ passageTombstones: mergedPassTombs, knownPassageIds: rPass.map(x => x && x.id).filter(Boolean) });
            changed = true;
          } else if (Array.isArray(rPass) && Array.isArray(lPass)) {
            const byId = new Map();
            for (const item of [...lPass, ...rPass]) {
              if (!item || !item.id) continue;
              const itemTs = Number(item.ts) || 0;
              const tombTs = Number(mergedPassTombs[item.id]) || 0;
              if (tombTs >= itemTs) continue;
              delete mergedPassTombs[item.id];
              const prev = byId.get(item.id);
              if (!prev || itemTs > (Number(prev.ts) || 0)) {
                byId.set(item.id, item);
              }
            }
            const merged = Array.from(byId.values()).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
            const nextStr = JSON.stringify(merged);
            if (nextStr !== localStorage.getItem("twelve_saved_passages_v1")) {
              Storage.prototype.setItem.call(localStorage, "twelve_saved_passages_v1", nextStr);
              changed = true;
            }
            setMeta({ passageTombstones: mergedPassTombs, knownPassageIds: merged.map(x => x.id) });
          }
        } catch (_e) {}
      }

      // 4. Reader display preferences: adopt remote if remote snapshot is newer
      if (forceOverwrite || remoteTs > localTs) {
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

  function renderDeviceList() {
    const box = document.getElementById("twelve-sync-devices");
    if (!box) return;
    const selfPos = readLocalDevicePosition();
    const devices = mergeDeviceMaps(getMeta().knownDevices || {}, {});
    devices[selfPos.deviceId] = selfPos;
    const list = Object.values(devices).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));

    if (!list.length) {
      box.innerHTML = `<div style="font-size:12px;opacity:0.7;">No active devices recorded yet.</div>`;
      return;
    }

    box.innerHTML = list.map((d) => {
      const isSelf = d.deviceId === selfPos.deviceId;
      const g = Number(d.g) || 0;
      const pageTxt = g > 0 ? `p. ${g.toLocaleString()}${d.vol ? ` · Vol ${d.vol}` : ""}` : "no page yet";
      const badge = isSelf ? `<span style="font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(47,129,247,0.22);color:#79c0ff;margin-left:6px;">This tab</span>` : "";
      const jumpBtn = (!isSelf && g > 0)
        ? `<button type="button" class="twelve-sync-jump-btn" data-g="${g}" style="padding:3px 9px;border-radius:6px;border:1px solid var(--border,#30363d);background:rgba(212,175,55,0.14);color:#f3d98b;cursor:pointer;font-size:11.5px;white-space:nowrap;">Jump →</button>`
        : "";
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(d.label || d.origin || d.deviceId)}${badge}</div>
            <div style="font-size:11px;opacity:0.75;">${pageTxt} · ${formatRelativeTime(d.ts)}</div>
          </div>
          ${jumpBtn}
        </div>
      `;
    }).join("");

    box.querySelectorAll(".twelve-sync-jump-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetG = Number(btn.getAttribute("data-g") || 0);
        if (!targetG) return;
        const modal = document.getElementById("twelve-sync-modal");
        if (modal) modal.style.display = "none";
        if (typeof window.openPeekDrawer === "function") {
          window.openPeekDrawer(targetG, { mode: "reader" });
        } else {
          const url = new URL(window.location.href);
          url.searchParams.set("g", String(targetG));
          url.searchParams.set("mode", "reader");
          window.location.href = url.toString();
        }
      });
    });
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function pullNow(options = {}) {
    const cfg = getCfg();
    if (!cfg) return false;
    if (inFlightPull) return inFlightPull;

    inFlightPull = (async () => {
      try {
        const meta = getMeta();
        const headers = {
          Authorization: `Bearer ${cfg.token}`,
          Accept: "application/vnd.github+json",
        };
        if (!options.forceOverwrite && !options.skipEtag && meta.lastEtag) {
          headers["If-None-Match"] = meta.lastEtag;
        }

        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
          headers,
          cache: "no-store",
        });

        if (res.status === 304) {
          initialPullDone = true;
          const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          setStatus(`Up to date (${nowStr})`);
          renderDeviceList();
          return false;
        }

        if (!res.ok) {
          setStatus(`Sync error (${res.status})`);
          return false;
        }

        const etag = res.headers.get("ETag");
        if (etag) setMeta({ lastEtag: etag });

        const gist = await res.json();
        const file = gist.files && gist.files[GIST_FILE];
        let parsed = null;
        if (file && file.content) {
          try { parsed = JSON.parse(file.content); } catch (_e) {}
        }

        initialPullDone = true;

        if (!parsed || !parsed.data) {
          await pushNow({ skipPrePull: true });
          return false;
        }

        const changed = mergeAndApply(parsed, Boolean(options.forceOverwrite));
        const srcLabel = parsed.sourceDevice && parsed.sourceDevice.label ? ` · last from ${parsed.sourceDevice.label}` : "";
        const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setStatus(`Synced at ${nowStr}${srcLabel}`);
        renderDeviceList();

        if (getMeta().dirty && !options.fromPush) {
          await pushNow({ skipPrePull: true });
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

  async function pushNow(options = {}) {
    const cfg = getCfg();
    if (!cfg) return false;
    if (inFlightPush) return inFlightPush;

    inFlightPush = (async () => {
      try {
        if (!options.skipPrePull) {
          const preLocalTs = Number(getMeta().localUpdatedAt) || 0;
          const mergedRemote = await pullNow({ reloadOnChange: true, fromPush: true });
          const postLocalTs = Number(getMeta().localUpdatedAt) || 0;
          if (mergedRemote && postLocalTs > preLocalTs) {
            setStatus("Merged newer cloud edits before pushing...");
          }
        }

        const snap = collectSnapshot();
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
          method: "PATCH",
          keepalive: Boolean(options.keepalive),
          headers: {
            Authorization: `Bearer ${cfg.token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            files: {
              [GIST_FILE]: {
                content: JSON.stringify(snap),
              },
            },
          }),
        });

        if (!res.ok) {
          setMeta({ dirty: true });
          setStatus(`Push error (${res.status})`);
          return false;
        }

        const nextEtag = res.headers.get("ETag");
        setMeta({ dirty: false, ...(nextEtag ? { lastEtag: nextEtag } : {}) });

        const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setStatus(`Synced at ${nowStr} (${snap.sourceDevice.label})`);
        renderDeviceList();
        return true;
      } catch (_e) {
        setMeta({ dirty: true });
        setStatus("Offline (queued locally)");
        return false;
      } finally {
        inFlightPush = null;
      }
    })();

    return inFlightPush;
  }

  function schedulePush() {
    if (!getCfg()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushNow();
    }, 2200);
  }

  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    origSetItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNC_KEYS.has(String(key))) {
      setMeta({ localUpdatedAt: Date.now(), dirty: true });
      if (String(key) === "twelve_codex_bookmarks_v1") {
        syncBookmarkLedger();
      } else if (String(key) === "twelve_page_notes_v1") {
        syncNoteTombstones();
      } else if (String(key) === "twelve_saved_passages_v1") {
        syncPassageTombstones();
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
    const ident = getDeviceIdentity();
    modal.innerHTML = `
      <div style="width:min(460px,100%);max-height:90vh;overflow-y:auto;background:var(--card,#161b22);color:var(--fg,#e6edf3);border:1px solid var(--border,#30363d);border-radius:12px;padding:18px;box-shadow:0 16px 40px rgba(0,0,0,0.45);font:inherit;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <strong style="font-size:15px;">GitHub Gist Cloud Sync</strong>
          <button type="button" id="twelve-sync-close" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;padding:2px 6px;">✕</button>
        </div>
        <p style="font-size:12.5px;opacity:0.82;margin:0 0 12px;line-height:1.45;">
          Conflict-safe sync across GitHub Pages, local server, and mobile with per-device tracking.
        </p>
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">This Device / Origin Name</label>
        <input id="twelve-sync-device-input" type="text" autocomplete="off" spellcheck="false" value="${escapeHtml(ident.label)}"
          style="width:100%;box-sizing:border-box;padding:7px 10px;margin-bottom:10px;border-radius:8px;border:1px solid var(--border,#30363d);background:var(--bg,#0d1117);color:inherit;font-size:13px;" />
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">Secret Gist ID</label>
        <input id="twelve-sync-gist-input" type="text" autocomplete="off" spellcheck="false" placeholder="e.g. a1b2c3d4e5f6..." value="${cfg.gistId}"
          style="width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:10px;border-radius:8px;border:1px solid var(--border,#30363d);background:var(--bg,#0d1117);color:inherit;font-size:13px;" />
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">GitHub Token (gist scope)</label>
        <input id="twelve-sync-token-input" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_... or ghp_..." value="${cfg.token}"
          style="width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:10px;border-radius:8px;border:1px solid var(--border,#30363d);background:var(--bg,#0d1117);color:inherit;font-size:13px;" />
        <div id="twelve-sync-status" style="font-size:12px;opacity:0.85;min-height:18px;margin-bottom:10px;">${lastStatusText || (cfg.gistId ? "Configured" : "Not configured")}</div>
        <div style="margin-bottom:12px;padding-top:8px;border-top:1px solid var(--border,#30363d);">
          <div style="font-size:11.5px;font-weight:600;opacity:0.85;margin-bottom:6px;">Active Devices &amp; Origins</div>
          <div id="twelve-sync-devices" style="display:grid;gap:6px;"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--border,#30363d);margin-bottom:10px;">
          <span style="font-size:12px;opacity:0.8;">Local File Backup</span>
          <div style="display:flex;gap:6px;">
            <button type="button" id="twelve-sync-export-json" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12px;">Export JSON</button>
            <button type="button" id="twelve-sync-import-json" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12px;">Import JSON</button>
            <input type="file" id="twelve-sync-import-file" accept=".json,application/json" style="display:none;" />
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button type="button" id="twelve-sync-restore" style="padding:7px 11px;border-radius:8px;border:1px solid var(--border,#30363d);background:transparent;color:inherit;cursor:pointer;font-size:12.5px;" title="Revert to pre-merge local snapshot">Undo Merge</button>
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
    modal.querySelector("#twelve-sync-export-json").addEventListener("click", () => {
      exportJsonBackup();
    });
    const importInput = modal.querySelector("#twelve-sync-import-file");
    modal.querySelector("#twelve-sync-import-json").addEventListener("click", () => {
      importInput.value = "";
      importInput.click();
    });
    importInput.addEventListener("change", () => {
      if (importInput.files && importInput.files[0]) {
        importJsonBackupFile(importInput.files[0]);
      }
    });
    modal.querySelector("#twelve-sync-restore").addEventListener("click", () => {
      if (restoreLatestBackup()) {
        setStatus("Restored pre-merge backup — reloading...");
        setTimeout(() => window.location.reload(), 300);
      } else {
        setStatus("No local backup available.");
      }
    });
    modal.querySelector("#twelve-sync-save").addEventListener("click", async () => {
      const devLabel = modal.querySelector("#twelve-sync-device-input").value.trim();
      if (devLabel) {
        setMeta({ deviceLabel: devLabel });
      }
      const rawId = modal.querySelector("#twelve-sync-gist-input").value.trim();
      const gistId = rawId.includes("/") ? rawId.split("/").filter(Boolean).pop() : rawId;
      const token = modal.querySelector("#twelve-sync-token-input").value.trim();
      if (!gistId || !token) {
        setStatus("Enter both Gist ID and token.");
        return;
      }
      origSetItem.call(localStorage, CFG_KEY, JSON.stringify({ gistId, token }));
      setMeta({ lastEtag: null });
      initialPullDone = false;
      setStatus("Connecting...");
      const changed = await pullNow({ reloadOnChange: false, skipEtag: true });
      await pushNow({ skipPrePull: true });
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
      const changed = await pullNow({ reloadOnChange: false, forceOverwrite: true, skipEtag: true });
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
      const devLabel = modal.querySelector("#twelve-sync-device-input").value.trim();
      if (devLabel) setMeta({ deviceLabel: devLabel });
      setStatus("Syncing...");
      const changed = await pullNow({ reloadOnChange: false, skipEtag: true });
      await pushNow({ skipPrePull: true });
      if (changed) {
        window.location.reload();
      }
    });
    modal.querySelector("#twelve-sync-disconnect").addEventListener("click", () => {
      localStorage.removeItem(CFG_KEY);
      localStorage.removeItem(META_KEY);
      initialPullDone = false;
      modal.querySelector("#twelve-sync-gist-input").value = "";
      modal.querySelector("#twelve-sync-token-input").value = "";
      renderDeviceList();
      setStatus("Disconnected");
    });

    renderDeviceList();
    return modal;
  }

  function openSyncModal() {
    const modal = ensureModal();
    const cfg = getCfg();
    const ident = getDeviceIdentity();
    modal.querySelector("#twelve-sync-device-input").value = ident.label;
    modal.querySelector("#twelve-sync-gist-input").value = cfg ? cfg.gistId : "";
    modal.querySelector("#twelve-sync-token-input").value = cfg ? cfg.token : "";
    renderDeviceList();
    modal.style.display = "flex";
    if (cfg) {
      pullNow({ reloadOnChange: false, skipEtag: true }).then(() => renderDeviceList());
    }
  }

  function injectToolsButton() {
    const menu = document.getElementById("peek-more-menu");
    if (!menu || document.getElementById("peek-cloud-sync-btn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-cloud-sync-btn";
    btn.className = "btn-card-act scribe-only";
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
      if (!getCfg()) return;
      if (document.visibilityState === "visible") {
        pullNow({ reloadOnChange: true });
      } else if (document.visibilityState === "hidden" && getMeta().dirty) {
        clearTimeout(pushTimer);
        pushNow({ keepalive: true });
      }
    });
    window.addEventListener("pagehide", () => {
      if (getCfg() && getMeta().dirty) {
        clearTimeout(pushTimer);
        pushNow({ keepalive: true });
      }
    });
    window.addEventListener("online", () => {
      if (getCfg()) {
        pullNow({ reloadOnChange: true });
      }
    });
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.cloudSync = { pullNow, pushNow, openModal: openSyncModal, restoreLatestBackup, exportJsonBackup, collectSnapshot, mergeAndApply };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
