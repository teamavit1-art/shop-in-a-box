/* Service worker: saves the app's files on the phone so it opens instantly,
   even with weak or no signal. Bump VERSION whenever you change any file. */
const VERSION = "sib-v3";
const FILES = [
  "./", "./index.html", "./manifest.json", "./css/styles.css",
  "./vendor/jspdf.umd.min.js", "./js/config.js", "./js/utils.js", "./js/sample-data.js",
  "./js/storage.js", "./js/icons.js", "./js/pdf.js", "./js/app.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first (so updates show up), fall back to the saved copy when offline
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    (e.request.mode === "navigate" ? fetch(e.request) : fetch(e.request, { cache: "no-cache" }))
      .then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
