// Lightweight PWA App-Shell Service Worker for RoamLog
// - Network-first for HTML, manifest, and unhashed bundles (app.js / index.css) to prevent version-skew crashes on redeploy
// - Cache-first only for content-hashed vendor chunks and static image/icon assets
// - Strictly bypasses /api, /uploads, and cross-origin Firebase/Nominatim/map tile traffic
const CACHE_NAME = 'roamlog-shell-v2';

function isImmutableAsset(pathname) {
  return (
    /\/vendor-[a-z0-9]+-[A-Za-z0-9_-]+\.js$/i.test(pathname) ||
    /\.(?:png|jpg|jpeg|webp|gif|svg|ico|woff2?)$/i.test(pathname)
  );
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          ['./', './index.html'].map((url) => cache.add(url).catch(() => {}))
        )
      )
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  // Content-hashed immutable vendor chunks & icons: cache-first, fallback to network, never resolve undefined
  if (isImmutableAsset(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
      })
    );
    return;
  }

  // Navigation, HTML, manifest, and unhashed app.js / index.css: network-first so redeploys never serve mismatched chunks
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          if (req.mode === 'navigate') {
            return caches.match('./index.html').then(
              (indexHit) => indexHit || new Response('Offline', { status: 503, statusText: 'Offline' })
            );
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        })
      )
  );
});
