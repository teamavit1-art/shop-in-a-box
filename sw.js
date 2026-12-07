/* Service worker: saves the app's files on the phone so it opens instantly,
   even with weak or no signal. Bump VERSION whenever you change any file:
   installed apps see the new VERSION, update themselves and reload (see app.js). */
const VERSION = "sib-v5";
const FILES = [
  "./", "./index.html", "./manifest.json", "./css/styles.css",
  "./vendor/jspdf.umd.min.js", "./js/config.js", "./js/utils.js", "./js/sample-data.js",
  "./js/storage.js", "./js/icons.js", "./js/pdf.js", "./js/app.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png"
];

self.addEventListener("install", e => {
  // cache: "reload" skips the browser's own cache, so a new version never saves old files
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first (always asking the server for the latest), fall back to the saved copy when offline.
// GitHub Pages tells browsers to keep files for 10 minutes; "no-cache" makes them check anyway.
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  const fromNetwork = req.mode === "navigate"
    ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }) // page loads can't take options directly
    : fetch(req, { cache: "no-cache" });
  e.respondWith(
    fromNetwork
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
