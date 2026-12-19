/* Offline support for the demo: its files are cached, so it opens without a connection.
   The demo lives next to other apps on the same site, so it keeps a cache of its own and deletes only its own old ones. */
const PREFIX = 'rota-demo-';
const CACHE = `${PREFIX}v1`;
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'parse.js', 'holidays.js', 'review.js', 'demo.js', 'schedule.js', 'plan.js', 'demo-sheet.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Network first so updates arrive immediately; fall back to the cache when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // always ask the server, so a new version is picked up at once
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }).then((hit) => hit || c.match('index.html'))))
  );
});
