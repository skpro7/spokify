// Spokify service worker — lives beside index.html (GitHub Pages /spokify/).
// All paths are relative to this file's scope, so the subpath just works.
// Bump CACHE_NAME when shipping a new index.html to drop old caches cleanly.
const CACHE_NAME = 'spokify-pwa-v8';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
  './spokify-logo.png',
  './assets/coco-blank-face.png',
  './assets/scenes/shop.jpg',
  './assets/scenes/school.jpg',
  './assets/scenes/home.jpg',
  './assets/scenes/park.jpg',
  './assets/scenes/cafe.jpg',
  './assets/scenes/travel.jpg',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((url) =>
            fetch(new Request(url, { cache: 'reload' }))
              .then((res) => (res && res.ok ? cache.put(url, res) : undefined))
              .catch(() => undefined)
          )
        )
      )
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data && event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never intercept cross-origin requests (Firebase, Gemini, fonts),
  // sw.js itself, or Firebase auth handler paths.
  if (
    url.origin !== self.location.origin ||
    url.pathname.endsWith('/sw.js') ||
    url.pathname.includes('/__/') ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  const isNavigation = req.mode === 'navigate';

  event.respondWith(
    caches.match(req, { ignoreSearch: isNavigation }).then((cached) => {
      // Stale-while-revalidate for the app shell: cached index.html opens
      // instantly (and offline); a fresh copy is fetched in the background
      // so the next launch gets the latest version. Icons/manifest are
      // cache-first with the same background refresh.
      const network = fetch(new Request(req, { cache: 'no-store' }))
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || (isNavigation ? caches.match('./index.html') : Response.error()));

      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      return network;
    })
  );
});
