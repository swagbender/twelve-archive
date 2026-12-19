const CACHE_NAME = "twelve-codex-1df1e1c1-5810";
const DATA_CACHE = "twelve-codex-data-v1";
const ASSETS = [
  "./",
  "./app.js?v=1df1e1c1",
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
        keys.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE).map((k) => caches.delete(k))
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
  if (url.origin !== self.location.origin && !isR2JsAsset) return;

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
