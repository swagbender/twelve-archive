(function () {
  if (!location.protocol.startsWith("http")) return;
  const isLocalHost = location.hostname === "127.0.0.1" || location.hostname === "localhost";

  const BANNER_ID = "twelve-update-toast";
  let updateReady = false;
  let dismissedBuild = "";
  let latestRemoteInfo = "";

  function getLoadedAssetVersions() {
    const scripts = Array.from(document.querySelectorAll("script[src]"));
    let appV = "";
    let dataV = "";
    for (const s of scripts) {
      const src = s.getAttribute("src") || "";
      const mApp = src.match(/app(?:\.js\?v=|\.)([a-zA-Z0-9_-]+)(?:\.js)?/);
      if (mApp) appV = mApp[1];
      const mData = src.match(/pages_data\.js\?v=([a-zA-Z0-9_-]+)/);
      if (mData) dataV = mData[1];
    }
    return { appV, dataV };
  }

  function showUpdateToast(detailLabel) {
    const sig = detailLabel || "new-build";
    updateReady = true;
    latestRemoteInfo = sig;
    if (dismissedBuild === sig) return;

    let toast = document.getElementById(BANNER_ID);
    if (!toast) {
      toast = document.createElement("div");
      toast.id = BANNER_ID;
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      toast.style.cssText = [
        "position:fixed",
        "right:16px",
        "bottom:16px",
        "z-index:13000",
        "display:flex",
        "align-items:center",
        "gap:10px",
        "padding:9px 12px 9px 14px",
        "border-radius:999px",
        "background:rgba(20, 24, 34, 0.96)",
        "color:#f5efe2",
        "border:1px solid rgba(212, 175, 55, 0.55)",
        "box-shadow:0 10px 28px rgba(0, 0, 0, 0.42)",
        "backdrop-filter:blur(6px)",
        "font-size:12.5px",
        "line-height:1.2"
      ].join(";");

      toast.innerHTML = `
        <span style="width:8px;height:8px;border-radius:50%;background:#d4af37;flex-shrink:0;box-shadow:0 0 8px rgba(212,175,55,0.8);"></span>
        <span id="twelve-update-msg" style="font-weight:600;">Update available</span>
        <button type="button" id="twelve-update-reload-btn" style="padding:4px 11px;border-radius:999px;border:none;background:#d4af37;color:#16130e;font-weight:700;font-size:12px;cursor:pointer;">Reload</button>
        <button type="button" id="twelve-update-dismiss-btn" aria-label="Dismiss update notice" style="background:transparent;border:none;color:#a8a29e;font-size:15px;line-height:1;padding:0 3px;cursor:pointer;">&times;</button>
      `;

      document.body.appendChild(toast);

      toast.querySelector("#twelve-update-reload-btn").addEventListener("click", () => {
        window.location.reload();
      });
      toast.querySelector("#twelve-update-dismiss-btn").addEventListener("click", () => {
        dismissedBuild = latestRemoteInfo;
        toast.style.display = "none";
      });
    }

    const msgEl = toast.querySelector("#twelve-update-msg");
    if (msgEl) {
      msgEl.textContent = detailLabel ? `Update available (${detailLabel})` : "Update available";
    }
    toast.style.display = "flex";
  }

  async function checkRemoteBuild() {
    try {
      const loaded = getLoadedAssetVersions();
      if (!loaded.appV && !loaded.dataV) return;

      const res = await fetch("./?_=" + Date.now(), {
        cache: "no-store",
        credentials: "same-origin"
      });
      if (!res || !res.ok) return;
      const html = await res.text();

      const remoteApp = (html.match(/app(?:\.js\?v=|\.)([a-zA-Z0-9_-]+)(?:\.js)?/) || [])[1] || "";
      const remoteData = (html.match(/pages_data\.js\?v=([a-zA-Z0-9_-]+)/) || [])[1] || "";
      const pillMatch = html.match(/id="site-version-pill"[^>]*>([^<]+)</);
      let remotePill = pillMatch ? pillMatch[1].trim() : "";
      if (remotePill) {
        const dec = document.createElement("textarea");
        dec.innerHTML = remotePill;
        remotePill = dec.value.trim();
      }

      const localPillEl = document.getElementById("site-version-pill");
      const localPill = localPillEl ? localPillEl.textContent.trim() : "";
      const pillChanged = Boolean(localPill && remotePill && localPill !== remotePill);
      const appChanged = Boolean(loaded.appV && remoteApp && loaded.appV !== remoteApp);
      const dataChanged = Boolean(loaded.dataV && remoteData && loaded.dataV !== remoteData);

      if (pillChanged || appChanged || dataChanged) {
        const changedTag = dataChanged ? `data ${remoteData.slice(0, 6)}` : `ui ${remoteApp.slice(0, 6)}`;
        const label = pillChanged ? (remotePill || changedTag) : (remotePill ? `${remotePill} · ${changedTag}` : changedTag);
        showUpdateToast(label);
      }
    } catch (_e) {
      // Offline or transient network error: ignore silently
    }
  }

  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController) {
        checkRemoteBuild();
      }
    });
  }

  function triggerUpdateCheck() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration("./sw.js").then((reg) => {
        if (reg) reg.update().catch(() => {});
      }).catch(() => {});
    }
    checkRemoteBuild();
  }

  // Check on tab focus / visibility return and every 4 minutes (production hosts)
  if (!isLocalHost) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") triggerUpdateCheck();
    });
    window.addEventListener("focus", triggerUpdateCheck);
    setInterval(triggerUpdateCheck, 4 * 60 * 1000);
    setTimeout(triggerUpdateCheck, 15 * 1000);
  }

  window.checkTwelveUpdate = triggerUpdateCheck;
})();
