// Cloudflare Worker Cloud Sync (api.twelvearchive.org/progress)
(function () {
  const SYNC_API = "https://api.twelvearchive.org/progress";
  const TOKEN_KEY = "twelve_sync_token";
  const DEVICE_KEY = "twelve_device_id_v1";
  const READER_KEY = "twelve_reader_progress_v1";
  const SYNC_KEYS = [
    "twelve_reader_progress_v1",
    "twelve_codex_bookmarks_v1",
    "twelve_codex_bookmark_ranges_v1",
    "twelve_page_notes_v1",
    "twelve_saved_passages_v1",
    "twelve_recent_pages_v1",
    "twelve_places_history_v1",
    "twelve_return_anchor_v1",
    "twelve_ocr_fix_queue_v1",
    "twelve_ocr_fix_queue_cleared_at_v1",
    "twelve_ocr_fix_queue_deleted_v1",
  ];

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (_e) { return ""; }
  }

  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t.trim());
      else localStorage.removeItem(TOKEN_KEY);
    } catch (_e) {}
  }

  function getDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_KEY);
      if (!id) {
        id = "dev_" + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(DEVICE_KEY, id);
      }
      return id;
    } catch (_e) {
      return "dev_unknown";
    }
  }

  function getDeviceLabel() {
    const ua = navigator.userAgent || "";
    const isPhone = /iPhone|Android.*Mobile/i.test(ua);
    const isTablet = /iPad|Android(?!.*Mobile)/i.test(ua);
    const os = /iPhone|iPad/i.test(ua) ? "iOS" : /Mac/i.test(ua) ? "Mac" : /Android/i.test(ua) ? "Android" : /Win/i.test(ua) ? "Windows" : "Device";
    const browser = /CriOS|Chrome/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : /Firefox/i.test(ua) ? "Firefox" : "Browser";
    const kind = isPhone ? "Phone" : isTablet ? "Tablet" : os;
    return `${kind} · ${browser} (${location.host})`;
  }

  function safeParse(raw, fallback) {
    try { return raw ? JSON.parse(raw) : fallback; } catch (_e) { return fallback; }
  }

  function collectLocalData() {
    const data = {};
    for (const k of SYNC_KEYS) {
      try {
        const v = localStorage.getItem(k);
        if (v !== null) data[k] = v;
      } catch (_e) {}
    }
    return data;
  }

  function applyRemoteData(remoteData) {
    if (!remoteData || typeof remoteData !== "object") return false;
    let changed = false;
    for (const k of SYNC_KEYS) {
      if (!(k in remoteData)) continue;
      const rVal = remoteData[k];
      const lVal = localStorage.getItem(k);
      if (rVal === lVal) continue;

      if (k === "twelve_ocr_fix_queue_deleted_v1") {
        const lDel = safeParse(lVal, {}) || {};
        const rDel = safeParse(rVal, {}) || {};
        const mergedDel = Object.assign({}, lDel);
        for (const [bad, ts] of Object.entries(rDel)) {
          mergedDel[bad] = Math.max(Number(mergedDel[bad] || 0), Number(ts || 0));
        }
        const mergedDelJson = JSON.stringify(mergedDel);
        if (mergedDelJson !== lVal) {
          try { localStorage.setItem(k, mergedDelJson); } catch (_e) {}
          changed = true;
        }
        continue;
      }

      if (k === "twelve_ocr_fix_queue_v1") {
        const lArr = safeParse(lVal, []);
        const rArr = safeParse(rVal, []);
        const lDel = safeParse(localStorage.getItem("twelve_ocr_fix_queue_deleted_v1"), {}) || {};
        const rDel = safeParse(remoteData["twelve_ocr_fix_queue_deleted_v1"], {}) || {};
        const deletedMap = Object.assign({}, lDel);
        for (const [bad, ts] of Object.entries(rDel)) {
          deletedMap[bad] = Math.max(Number(deletedMap[bad] || 0), Number(ts || 0));
        }
        const lCleared = Number(localStorage.getItem("twelve_ocr_fix_queue_cleared_at_v1") || 0);
        const rCleared = Number(remoteData["twelve_ocr_fix_queue_cleared_at_v1"] || 0);
        const clearedAt = Math.max(lCleared, rCleared);
        const rUpdated = Number(remoteData._updatedAt || remoteData.updatedAt || 0);
        const map = new Map();
        if (Array.isArray(lArr)) for (const x of lArr) if (x && x.bad && !deletedMap[x.bad]) map.set(x.bad, x);
        const allowRemoteUnion = !(Array.isArray(lArr) && lArr.length === 0 && clearedAt > 0 && lCleared > rCleared && (!rUpdated || rUpdated <= lCleared));
        if (allowRemoteUnion && Array.isArray(rArr)) {
          for (const x of rArr) if (x && x.bad && !deletedMap[x.bad] && !map.has(x.bad)) map.set(x.bad, x);
        }
        const merged = Array.from(map.values());
        const mergedJson = JSON.stringify(merged);
        if (mergedJson !== lVal) {
          try { localStorage.setItem(k, mergedJson); } catch (_e) {}
          changed = true;
          try { window.dispatchEvent(new Event("twelve-sync-queue-updated")); } catch (_e) {}
        }
        continue;
      }

      if (k === READER_KEY) {
        const lObj = safeParse(lVal, {});
        const rObj = safeParse(rVal, {});
        const lTs = (lObj && lObj.last && lObj.last.ts) || 0;
        const rTs = (rObj && rObj.last && rObj.last.ts) || 0;
        const lVols = (lObj && lObj.vols) || {};
        const rVols = (rObj && rObj.vols) || {};
        const mergedVols = Object.assign({}, rVols, lVols);
        for (const v of Object.keys(rVols)) {
          const rv = rVols[v];
          const lv = lVols[v];
          if (!lv || ((rv && rv.ts) || 0) > ((lv && lv.ts) || 0)) {
            mergedVols[v] = rv;
          }
        }
        const merged = Object.assign({}, rObj, lObj, {
          last: rTs > lTs ? rObj.last : (lObj.last || rObj.last),
          vols: mergedVols,
        });
        const nextStr = JSON.stringify(merged);
        if (nextStr !== lVal) {
          localStorage.setItem(k, nextStr);
          changed = true;
        }
      } else if (k === "twelve_page_notes_v1") {
        // Merge notes objects by timestamp so deletes (tombstones) propagate across devices
        const lObj = safeParse(lVal, {});
        const rObj = safeParse(rVal, {});
        const merged = {};
        const keys = new Set([...Object.keys(rObj || {}), ...Object.keys(lObj || {})]);
        for (const gk of keys) {
          const lv = lObj ? lObj[gk] : undefined;
          const rv = rObj ? rObj[gk] : undefined;
          if (lv === undefined) { merged[gk] = rv; continue; }
          if (rv === undefined) { merged[gk] = lv; continue; }
          const lTs = (lv && Number(lv.ts)) || 0;
          const rTs = (rv && Number(rv.ts)) || 0;
          if (rTs > lTs) {
            merged[gk] = rv;
          } else if (lTs > rTs) {
            merged[gk] = lv;
          } else {
            // Tie-breaker: prefer tombstone if either side explicitly deleted
            merged[gk] = (lv && lv.deleted) ? lv : ((rv && rv.deleted) ? rv : lv);
          }
        }
        // Auto-purge tombstones older than 30 days
        const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
        for (const gk of Object.keys(merged)) {
          const entry = merged[gk];
          if (entry && entry.deleted && (Number(entry.ts) || 0) < cutoff) {
            delete merged[gk];
          }
        }
        const nextStr = JSON.stringify(merged);
        if (nextStr !== lVal) {
          localStorage.setItem(k, nextStr);
          changed = true;
        }
      } else if (k === "twelve_return_anchor_v1") {
        const parseAnchor = (v) => {
          if (!v) return { g: null, ts: 0 };
          if (typeof v === "string" && v.trim().startsWith("{")) {
            const obj = safeParse(v, {});
            const g = Number(obj && obj.g);
            return { g: Number.isFinite(g) && g > 0 ? g : null, ts: Number(obj && obj.ts) || 0 };
          }
          const n = parseInt(String(v), 10);
          return { g: Number.isFinite(n) && n > 0 ? n : null, ts: 0 };
        };
        const lObj = parseAnchor(lVal);
        const rObj = parseAnchor(rVal);
        if (rObj.ts > lObj.ts) {
          const nextStr = JSON.stringify(rObj);
          if (nextStr !== lVal) {
            localStorage.setItem(k, nextStr);
            changed = true;
            if (typeof window.twelveRenderAnchorPill === "function") window.twelveRenderAnchorPill();
          }
        }
      } else if (k === "twelve_codex_bookmark_ranges_v1") {
        const lObj = safeParse(lVal, {});
        const rObj = safeParse(rVal, {});
        if (lObj && rObj && typeof lObj === "object" && typeof rObj === "object") {
          const merged = Object.assign({}, lObj);
          for (const [gk, rEntry] of Object.entries(rObj)) {
            const lEntry = merged[gk];
            if (!lEntry || ((rEntry && rEntry.ts) || 0) > ((lEntry && lEntry.ts) || 0)) {
              merged[gk] = rEntry;
            }
          }
          const nextStr = JSON.stringify(merged);
          if (nextStr !== lVal) {
            localStorage.setItem(k, nextStr);
            changed = true;
          }
        }
      } else if (k === "twelve_codex_bookmarks_v1" || k === "twelve_saved_passages_v1" || k === "twelve_recent_pages_v1" || k === "twelve_places_history_v1") {
        // Prefer non-empty remote if local is empty, otherwise union by stringified entry
        const lArr = safeParse(lVal, []);
        const rArr = safeParse(rVal, []);
        if (Array.isArray(lArr) && Array.isArray(rArr)) {
          const seen = new Set();
          const out = [];
          for (const item of [...lArr, ...rArr]) {
            const sig = JSON.stringify(item);
            if (!seen.has(sig)) {
              seen.add(sig);
              out.push(item);
            }
          }
          let finalArr = out;
          if (k === "twelve_recent_pages_v1" || k === "twelve_places_history_v1") {
            const byPage = new Map();
            for (const item of [...lArr, ...rArr]) {
              const key = item && typeof item === "object" ? String(item.g ?? JSON.stringify(item)) : String(item);
              const prev = byPage.get(key);
              if (!prev || ((item && item.ts) || 0) > ((prev && prev.ts) || 0)) {
                byPage.set(key, item);
              }
            }
            finalArr = Array.from(byPage.values())
              .sort((a, b) => ((b && b.ts) || 0) - ((a && a.ts) || 0));
            if (k === "twelve_recent_pages_v1") finalArr = finalArr.slice(0, 15);
          }
          const nextStr = JSON.stringify(finalArr);
          if (nextStr !== lVal) {
            localStorage.setItem(k, nextStr);
            changed = true;
          }
        }
      } else {
        localStorage.setItem(k, rVal);
        changed = true;
      }
    }
    if (changed && window.Twelve && typeof window.Twelve.renderResumeBar === "function") {
      try { window.Twelve.renderResumeBar(); } catch (_e) {}
    }
    return changed;
  }

  function stampDevice(payload) {
    const copy = Object.assign({}, payload || {});
    copy.devices = Object.assign({}, copy.devices || {});
    const prog = safeParse(copy.data && copy.data[READER_KEY], copy);
    const last = (prog && prog.last) || copy.last || null;
    const id = getDeviceId();
    copy.devices[id] = {
      id,
      label: getDeviceLabel(),
      ts: Date.now(),
      last,
    };
    if (last) copy.last = last;
    return copy;
  }

  // Capture #sync=TOKEN from URL on mobile
  try {
    const m = (location.hash || "").match(/sync=([A-Za-z0-9_-]+)/);
    if (m) {
      setToken(m[1]);
      history.replaceState(null, "", location.pathname + location.search);
    }
  } catch (_e) {}

  let lastStatus = getToken() ? "Ready" : "Not configured";
  const SNAP_CACHE_KEY = "twelve_sync_last_snapshot";
  let lastSnapshot = safeParse((() => { try { return localStorage.getItem(SNAP_CACHE_KEY); } catch (_e) { return null; } })(), null);
  function saveSnapshotCache(snap) {
    lastSnapshot = snap;
    try { localStorage.setItem(SNAP_CACHE_KEY, JSON.stringify(snap)); } catch (_e) {}
  }

  async function pullNow() {
    const token = getToken();
    if (!token) { lastStatus = "No token saved"; updateModalUI(); return null; }
    lastStatus = "Pulling…";
    updateModalUI();
    try {
      const res = await fetch(SYNC_API, {
        headers: { "Authorization": "Bearer " + token },
      });
      if (!res.ok) {
        lastStatus = `Pull failed (${res.status})`;
        updateModalUI();
        return null;
      }
      const remote = await res.json();
      saveSnapshotCache(remote);
      // Support both new { data: { ... } } format and legacy flat progress format
      const remoteData = remote && remote.data ? remote.data : (remote && remote.last ? { [READER_KEY]: JSON.stringify(remote) } : null);
      const changed = applyRemoteData(remoteData);
      if (remote && remote.data && navigator.onLine && shouldCheckIn(remote)) {
        try {
          const checkedIn = stampDevice({
            v: 2,
            devices: Object.assign({}, remote.devices || {}),
            data: changed ? collectLocalData() : remote.data,
          });
          const putRes = await fetch(SYNC_API, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              "Authorization": "Bearer " + token,
            },
            body: JSON.stringify(checkedIn),
            keepalive: true,
          });
          if (putRes.ok) saveSnapshotCache(checkedIn);
        } catch (_e) {}
      }
      lastStatus = changed ? `Synced updates ${new Date().toLocaleTimeString()}` : `Up to date ${new Date().toLocaleTimeString()}`;
      updateModalUI();
      return remote;
    } catch (err) {
      lastStatus = "Network error: " + (err && err.message ? err.message : "unknown");
      updateModalUI();
      return null;
    }
  }

  function shouldCheckIn(snap, maxAgeMs = 15 * 60 * 1000) {
    try {
      const id = getDeviceId();
      const entry = snap && snap.devices ? snap.devices[id] : null;
      if (!entry || !entry.ts) return true;
      return (Date.now() - Number(entry.ts)) >= maxAgeMs;
    } catch (_e) {
      return false;
    }
  }

  function stableDataEqual(a, b) {
    if (!a || !b) return false;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (a[k] !== b[k]) return false;
    }
    return true;
  }

  let pushInFlight = false;
  async function pushNow() {
    const token = getToken();
    if (!token) { lastStatus = "No token saved"; updateModalUI(); return false; }
    if (pushInFlight) return false;
    pushInFlight = true;
    lastStatus = "Pushing…";
    updateModalUI();
    try {
      let base = {};
      try {
        const getRes = await fetch(SYNC_API, { cache: "no-store", headers: { "Authorization": "Bearer " + token } });
        if (getRes.ok) base = await getRes.json();
      } catch (_e) {}

      // Merge remote data into local first so we don't overwrite another device's notes/bookmarks
      const remoteData = base && base.data ? base.data : null;
      if (remoteData) applyRemoteData(remoteData);

      const localData = collectLocalData();
      if (remoteData && stableDataEqual(localData, remoteData) && !shouldCheckIn(base)) {
        saveSnapshotCache(base);
        lastStatus = `Up to date ${new Date().toLocaleTimeString()}`;
        updateModalUI();
        return true;
      }

      const merged = {
        v: 2,
        devices: Object.assign({}, base.devices || {}),
        data: localData,
      };
      const payload = stampDevice(merged);

      const res = await fetch(SYNC_API, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + token,
        },
        body: JSON.stringify(payload),
        keepalive: true,
      });
      if (!res.ok) {
        lastStatus = `Push failed (${res.status})`;
        updateModalUI();
        return false;
      }
      saveSnapshotCache(payload);
      lastStatus = `Pushed ${new Date().toLocaleTimeString()}`;
      updateModalUI();
      return true;
    } catch (err) {
      lastStatus = "Network error: " + (err && err.message ? err.message : "unknown");
      updateModalUI();
      return false;
    } finally {
      pushInFlight = false;
    }
  }

  function formatDevices(snap) {
    const devices = (snap && snap.devices) ? Object.values(snap.devices) : [];
    if (!devices.length) return `<div style="opacity:0.7;font-size:12px;">No devices checked in yet.</div>`;
    const myId = getDeviceId();
    devices.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return devices.map((d) => {
      const badge = d.id === myId ? ` <span style="font-size:10px;padding:1px 5px;border-radius:4px;background:#2f855a;color:#fff;">This device</span>` : "";
      const when = d.ts ? new Date(d.ts).toLocaleString() : "unknown";
      const page = d.last && d.last.g ? `p. ${d.last.g} (Vol ${d.last.v || "?"})` : "no page yet";
      return `<div style="padding:6px 8px;border:1px solid rgba(255,255,255,0.12);border-radius:6px;margin-bottom:6px;font-size:12px;">
        <div><strong>${d.label || d.id}</strong>${badge}</div>
        <div style="opacity:0.8;margin-top:2px;">${page} · ${when}</div>
      </div>`;
    }).join("");
  }

  async function tokenFingerprint(t) {
    if (!t) return "none";
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 8);
  }

  function ensureModal() {
    let modal = document.getElementById("twelve-cf-sync-modal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "twelve-cf-sync-modal";
    modal.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.6);display:none;align-items:center;justify-content:center;padding:16px;";
    modal.innerHTML = `
      <div style="width:100%;max-width:420px;background:#1a1c20;color:#f1f5f9;border:1px solid rgba(255,255,255,0.15);border-radius:10px;padding:16px;font-family:system-ui,-apple-system,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.5);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:15px;">Cloud Sync (Cloudflare)</strong>
          <button id="twelve-cf-sync-close" style="background:none;border:none;color:#cbd5e1;font-size:18px;cursor:pointer;">×</button>
        </div>
        <label style="display:block;font-size:12px;margin-bottom:4px;opacity:0.9;">Sync Token</label>
        <input id="twelve-cf-sync-token" type="password" autocomplete="off" placeholder="Paste SYNC_TOKEN…"
          style="width:100%;box-sizing:border-box;padding:8px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:#0f1115;color:#fff;margin-bottom:8px;font-size:13px;" />
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;opacity:0.85;min-height:18px;margin-bottom:10px;">
          <span id="twelve-cf-sync-status"></span>
          <span id="twelve-cf-sync-fp" style="font-family:monospace;font-size:11px;opacity:0.75;"></span>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
          <button id="twelve-cf-sync-save" style="padding:6px 10px;border-radius:6px;border:none;background:#2563eb;color:#fff;font-size:12px;cursor:pointer;">Save Token</button>
          <button id="twelve-cf-sync-push" style="padding:6px 10px;border-radius:6px;border:none;background:#0f766e;color:#fff;font-size:12px;cursor:pointer;">Push Now</button>
          <button id="twelve-cf-sync-pull" style="padding:6px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#e2e8f0;font-size:12px;cursor:pointer;">Pull Now</button>
          <button id="twelve-cf-sync-clear" style="padding:6px 10px;border-radius:6px;border:1px solid rgba(239,68,68,0.4);background:transparent;color:#fca5a5;font-size:12px;cursor:pointer;">Clear</button>
        </div>
        <div style="font-size:12px;font-weight:600;margin-bottom:6px;opacity:0.9;">Checked-in Devices</div>
        <div id="twelve-cf-sync-devices" style="max-height:180px;overflow-y:auto;"></div>
      </div>`;
    document.body.appendChild(modal);

    modal.querySelector("#twelve-cf-sync-close").addEventListener("click", () => { modal.style.display = "none"; });
    modal.addEventListener("click", (e) => { if (e.target === modal) modal.style.display = "none"; });
    modal.querySelector("#twelve-cf-sync-save").addEventListener("click", async () => {
      const val = modal.querySelector("#twelve-cf-sync-token").value.trim();
      setToken(val);
      lastStatus = val ? "Token saved" : "Token cleared";
      updateToolsButton();
      updateModalUI();
      if (val) await pushNow();
    });
    modal.querySelector("#twelve-cf-sync-push").addEventListener("click", pushNow);
    modal.querySelector("#twelve-cf-sync-pull").addEventListener("click", pullNow);
    modal.querySelector("#twelve-cf-sync-clear").addEventListener("click", () => {
      setToken("");
      modal.querySelector("#twelve-cf-sync-token").value = "";
      lastStatus = "Token cleared";
      updateToolsButton();
      updateModalUI();
    });
    return modal;
  }

  function updateModalUI() {
    const modal = document.getElementById("twelve-cf-sync-modal");
    if (!modal) return;
    const statusEl = modal.querySelector("#twelve-cf-sync-status");
    const devEl = modal.querySelector("#twelve-cf-sync-devices");
    if (statusEl) statusEl.textContent = lastStatus;
    if (devEl) devEl.innerHTML = formatDevices(lastSnapshot);
    const fpEl = modal.querySelector("#twelve-cf-sync-fp");
    if (fpEl) {
      const tok = getToken();
      if (!tok) {
        fpEl.textContent = "Token ID: none";
      } else {
        tokenFingerprint(tok).then(fp => {
          fpEl.textContent = "Token ID: " + fp;
        }).catch(() => { fpEl.textContent = ""; });
      }
    }
  }

  function openModal() {
    const modal = ensureModal();
    modal.querySelector("#twelve-cf-sync-token").value = getToken();
    modal.style.display = "flex";
    updateModalUI();
    if (getToken()) pullNow();
  }

  function updateToolsButton() {
    const btn = document.getElementById("peek-cloud-sync-btn");
    if (btn) btn.textContent = getToken() ? "Cloud Sync ●" : "Cloud Sync";
    const hBtn = document.getElementById("home-cloud-sync-btn");
    if (hBtn) hBtn.textContent = getToken() ? "Sync ●" : "Sync";
    const rBtn = document.getElementById("reader-cloud-sync-btn");
    if (rBtn) rBtn.textContent = getToken() ? "Sync ●" : "Sync";
  }

  function mountButton() {
    const menu = document.getElementById("peek-more-menu");
    if (!menu || document.getElementById("peek-cloud-sync-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "peek-cloud-sync-btn";
    btn.className = "btn-card-act";
    btn.title = "Sync reading progress, bookmarks, and notes via Cloudflare";
    btn.textContent = getToken() ? "Cloud Sync ●" : "Cloud Sync";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.classList.remove("open");
      openModal();
    });
    menu.appendChild(btn);

    const moreToggle = document.getElementById("peek-more-btn") || menu.parentElement;
    if (moreToggle && !document.getElementById("reader-cloud-sync-btn")) {
      const rBtn = document.createElement("button");
      rBtn.type = "button";
      rBtn.id = "reader-cloud-sync-btn";
      rBtn.className = "btn-card-act";
      rBtn.title = "Cloud Sync";
      rBtn.textContent = getToken() ? "Sync ●" : "Sync";
      rBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openModal();
      });
      (moreToggle.closest(".peek-more-wrap") || moreToggle).insertAdjacentElement("beforebegin", rBtn);
    }

    const homeBar = document.getElementById("reader-resume-bar");
    if (homeBar && !document.getElementById("home-cloud-sync-btn")) {
      const hBtn = document.createElement("button");
      hBtn.type = "button";
      hBtn.id = "home-cloud-sync-btn";
      hBtn.className = "btn-card-act";
      hBtn.style.marginLeft = "2px";
      hBtn.textContent = getToken() ? "Sync ●" : "Sync";
      hBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openModal();
      });
      const volGroup = homeBar.querySelector(".reader-vol-btns");
      if (volGroup) {
        volGroup.appendChild(hBtn);
      } else {
        homeBar.appendChild(hBtn);
      }
    }
  }

  window.Twelve = window.Twelve || {};
  window.Twelve.cloudSync = { openModal, pullNow, pushNow };
  window.twelveSyncNow = pushNow;

  let autoPushTimer = null;
  let dirtyForPush = false;
  let lastSnapshotJson = "";

  function snapshotHash() {
    try { return JSON.stringify(collectLocalData()); } catch (_) { return ""; }
  }

  function schedulePush(delayMs = 30000) {
    if (!getToken()) return;
    const cur = snapshotHash();
    if (!cur || cur === lastSnapshotJson) return;
    dirtyForPush = true;
    clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      flushPush();
    }, delayMs);
  }

  async function flushPush() {
    clearTimeout(autoPushTimer);
    autoPushTimer = null;
    if (!getToken() || !dirtyForPush || !navigator.onLine) return;
    const cur = snapshotHash();
    if (cur && cur === lastSnapshotJson) {
      dirtyForPush = false;
      return;
    }
    dirtyForPush = false;
    try {
      await pushNow();
      lastSnapshotJson = snapshotHash();
    } catch (_) {
      dirtyForPush = true; // retry on next online/visibility event
    }
  }

  // Initialize baseline snapshot so first load doesn't trigger a redundant push
  lastSnapshotJson = snapshotHash();

  function hasLocalChanges() {
    const cur = snapshotHash();
    return Boolean(cur && cur !== lastSnapshotJson);
  }

  window.twelveScheduleSyncPush = (delayMs = 3000) => schedulePush(delayMs);

  // Periodically detect local changes (progress, highlights, notes) without patching every module
  setInterval(() => {
    if (getToken()) schedulePush(30000);
  }, 600000);

  document.addEventListener("visibilitychange", () => {
    if (!getToken()) return;
    if (document.visibilityState === "hidden") {
      if (dirtyForPush || hasLocalChanges()) {
        dirtyForPush = true;
        flushPush();
      }
    } else if (document.visibilityState === "visible") {
      if (dirtyForPush || hasLocalChanges()) {
        dirtyForPush = true;
        flushPush();
      } else {
        pullNow().then(() => {
          lastSnapshotJson = snapshotHash();
        }).catch(() => {});
      }
    }
  });

  window.addEventListener("pagehide", () => {
    if (dirtyForPush || hasLocalChanges()) {
      dirtyForPush = true;
      flushPush();
    }
  });
  window.addEventListener("online", () => {
    if (dirtyForPush || hasLocalChanges()) {
      dirtyForPush = true;
      flushPush();
    } else if (getToken()) {
      pullNow().then(() => { lastSnapshotJson = snapshotHash(); }).catch(() => {});
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountButton);
  } else {
    mountButton();
  }
})();
