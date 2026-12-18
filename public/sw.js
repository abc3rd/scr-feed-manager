// SCR Feed Manager service worker v2 (2026-12-14 repair).
// Network-first, never cache navigations/index/sw or API, only cache
// successful hashed assets. Old v1 caches are deleted on activate so a
// phone that had the Base44-era shell cannot stick on stale chunks.
const CACHE = 'scr-feed-v2';
self.addEventListener('install', (event) => { event.waitUntil(caches.open(CACHE).then((c) => c.add('/index.html')).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isNav = req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html');
  const isApi = url.pathname.startsWith('/api/');
  const isSw = url.pathname === '/sw.js';
  if (isNav || isApi || isSw) {
    event.respondWith(fetch(req, { cache: 'no-store' }).catch(() => caches.match('/index.html')));
    return;
  }
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok && url.pathname.startsWith('/assets/')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req))
  );
});
