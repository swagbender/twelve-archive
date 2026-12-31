const CACHE_NAME = "twelve-codex-96cf2751-98a4";
const DATA_CACHE = "twelve-codex-data-v1";
const PDF_CACHE = "twelve-pdfs-v1";
const ASSETS = [
  "./",
  "./app.js?v=96cf2751",
  "./manifest.webmanifest",
  "./icon.svg",
  "./ref/scribe_emblem.jpg"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE && k !== PDF_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (self.location.hostname === "127.0.0.1" || self.location.hostname === "localhost") return;
  const isR2JsAsset = url.origin !== self.location.origin && /\/assets\/(pages_data|app)\.[a-f0-9]{8}\.js$/.test(url.pathname);
  const isR2Pdf = url.origin === "https://cdn.twelvearchive.org" && url.pathname.endsWith(".pdf");
  if (url.origin !== self.location.origin && !isR2JsAsset && !isR2Pdf) return;

  // Serve explicitly downloaded offline PDFs (with 206 Range support for PDF.js)
  if (isR2Pdf) {
    event.respondWith(serveOfflinePdf(event.request, url));
    return;
  }

  // Persistent cache-first for content-hashed pages_data.js?v=<hash> (survives UI-only deploys)
  if ((url.pathname.endsWith("/pages_data.js") && url.searchParams.has("v")) || /\/assets\/pages_data\.[a-f0-9]{8}\.js$/.test(url.pathname)) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.status === 200) {
              cache.keys().then((reqs) => {
                reqs.forEach((r) => {
                  const p = new URL(r.url).pathname; if (p.endsWith("/pages_data.js") || /\/assets\/pages_data\.[a-f0-9]{8}\.js$/.test(p)) cache.delete(r);
                });
              });
              cache.put(event.request, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // Cache-first for content-hashed app.js?v=<hash> (index.html is network-first and pins exact hash)
  if ((url.pathname.endsWith("/app.js") && url.searchParams.has("v")) || /\/assets\/app\.[a-f0-9]{8}\.js$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.status === 200) cache.put(event.request, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Persistent cache-first for versioned reference files & vendored PDF.js runtime
  if (
    (url.pathname.includes("/ref/") && url.searchParams.has("v")) ||
    url.pathname.includes("/vendor/pdfjs/")
  ) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.status === 200) cache.put(event.request, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Let browser HTTP cache handle large PDFs and unversioned assets natively
  if (
    url.pathname.endsWith(".pdf") ||
    url.pathname.endsWith("/pages_data.js") ||
    url.pathname.includes("/ref/")
  ) {
    return;
  }

  // Network-first for app shell HTML
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request, { ignoreSearch: true }) || await caches.match("./");
        return cached || new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});

async function serveOfflinePdf(request, url) {
  const key = url.origin + url.pathname;
  const cache = await caches.open(PDF_CACHE);
  let cached = await cache.match(key);
  if (!cached) {
    const targetPath = decodeURIComponent(url.pathname);
    for (const req of await cache.keys()) {
      try {
        const u = new URL(req.url);
        if (u.origin === url.origin && decodeURIComponent(u.pathname) === targetPath) {
          cached = await cache.match(req);
          break;
        }
      } catch (_e) {}
    }
  }
  if (!cached) return fetch(request);

  const rangeHeader = request.headers.get("Range");
  if (!rangeHeader) return cached;

  const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
  if (!match) return cached;

  const blob = await cached.blob();
  const total = blob.size;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  const slice = blob.slice(start, end + 1, "application/pdf");

  return new Response(slice, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": "application/pdf",
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Content-Length": String(slice.size),
      "Accept-Ranges": "bytes",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
    },
  });
}
