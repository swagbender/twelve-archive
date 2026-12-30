(function () {
  const PDF_CACHE = "twelve-pdfs-v1";
  const STAMPS_KEY = "twelve_offline_stamps_v1";
  const MANIFEST_URL = "./offline_manifest.json";

  function canonicalUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, window.location.href);
      return u.origin + u.pathname;
    } catch (_e) {
      return rawUrl;
    }
  }

  function loadStamps() {
    try { return JSON.parse(localStorage.getItem(STAMPS_KEY) || "{}"); }
    catch (_e) { return {}; }
  }

  function saveStamps(map) {
    try { localStorage.setItem(STAMPS_KEY, JSON.stringify(map)); } catch (_e) {}
  }

  async function fetchManifest() {
    const res = await fetch(`${MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
    return res.json();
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
  }

  async function removePart(part) {
    const key = canonicalUrl(part.url);
    const cache = await caches.open(PDF_CACHE);
    await cache.delete(key);
    const stamps = loadStamps();
    delete stamps[key];
    saveStamps(stamps);
  }

  window.TwelveOffline = {
    fetchManifest,
    getPartStates,
    getStorageStatus,
    downloadPart,
    removePart,
  };
})();
