const CACHE_NAME = "twelve-codex-49968a9d-360e";
const ASSETS = [
  "./",
  "./app.js?v=49968a9d",
  "./pages_data.js?v=360ed492",
  "./manifest.webmanifest",
  "./icon.svg",
  "./vendor/pdfjs/pdf.min.js",
  "./vendor/pdfjs/pdf.worker.min.js"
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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (self.location.hostname === "127.0.0.1" || self.location.hostname === "localhost") return;
  if (url.origin !== self.location.origin) return;

  // Cache-first for content-hashed pages_data.js?v=<hash> (never re-download 9.4 MB until hash changes)
  if (url.pathname.endsWith("/pages_data.js") && url.searchParams.has("v")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.status === 200) {
              cache.put(event.request, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // Let browser HTTP cache handle large PDF/lexicon assets natively
  if (
    url.pathname.endsWith(".pdf") ||
    url.pathname.endsWith("/pages_data.js") ||
    url.pathname.includes("/ref/")
  ) {
    return;
  }

  // Cache-first for vendored PDF.js runtime
  if (url.pathname.includes("/vendor/pdfjs/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      }))
    );
    return;
  }

  // Network-first for app shell HTML/JS
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
