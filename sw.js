/* Offline support: the app shell is cached; rota data is cached by the app itself. */
const CACHE = 'rota-shell-v52';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'parse.js', 'holidays.js', 'review.js', 'demo.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon.svg', 'icons/ichilov.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Network first so updates arrive immediately; fall back to the cache when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('.mp4')) return; // video is streamed in pieces straight from the network, never cached
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // always ask the server, so a new version is picked up at once
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});
