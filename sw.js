// Spokify service worker — lives beside index.html (GitHub Pages /spokify/).
// All paths are relative to this file's scope, so the subpath just works.
// Bump CACHE_NAME when shipping a new index.html to drop old caches cleanly.
const CACHE_NAME = 'spokify-pwa-v30';
const TTS_CACHE_NAME = 'spokify-tts-v2'; // online Coco voice chunks; survives app updates
const SHELL_ASSETS = [
  './',
  './index.html',
  './images.js',
  './manifest.webmanifest',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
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
        Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== TTS_CACHE_NAME).map((k) => caches.delete(k)))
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

  // Online Coco TTS audio: cache-first so repeats/replay are instant and
  // work offline after first play. Opaque responses are fine for <audio>.
  if (url.hostname === 'translate.google.com' && url.pathname === '/translate_tts') {
    event.respondWith(
      caches.open(TTS_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req.url);
        if (cached) return cached;
        // NEVER cache a Range/206 partial response: replaying truncated
        // MP3s skipped words mid-sentence. Fetch the full file instead.
        // mode MUST be no-cors: translate_tts sends no CORS headers, so a
        // default cors fetch rejects and Coco goes totally silent (v13-v18
        // regression). Opaque response (status 0) is the full file because
        // no Range header is sent. Fail-open: any error -> original request.
        let res;
        try {
          res = await fetch(req.url, { mode: 'no-cors', referrerPolicy: 'no-referrer' });
        } catch (e) {
          return fetch(req);
        }
        if (res && (res.status === 200 || res.type === 'opaque')) {
          // Cache background me — pehle cache.put await hota tha, matlab
          // poori MP3 download hue bina awaaz shuru hi nahi hoti thi
          // (Hindi ke baad English atakti thi). Ab res turant stream hota hai.
          const copy = res.clone();
          event.waitUntil((async () => {
            try {
              await cache.put(req.url, copy);
              const keys = await cache.keys();
              if (keys.length > 300) {
                await Promise.all(keys.slice(0, keys.length - 300).map((k) => cache.delete(k)));
              }
            } catch (e) { /* ignore */ }
          })());
        }
        return res;
      }).catch(() => fetch(req)) // fail-open: TTS must never die in the SW
    );
    return;
  }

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

  if (isNavigation) {
    // #18 Stale-while-revalidate: cache se turant kholo (har launch 4.5MB
    // dobara download nahi), peeche conditional revalidation (no-cache =
    // ETag/304, badla ho tabhi poora download) se cache update karo; naya
    // version agle launch / controllerchange par milega. Cache na ho to
    // network, network na ho to cache.
    const revalidate = fetch('./index.html', { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          return caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).then(() => res);
        }
        return res;
      });
    event.respondWith(
      caches.match('./index.html', { ignoreSearch: true }).then((cached) => {
        if (cached) {
          event.waitUntil(revalidate.catch(() => undefined));
          return cached;
        }
        return revalidate.catch(() => Response.error());
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: false }).then((cached) => {
      const network = fetch(new Request(req, { cache: 'no-cache' })) // #18 conditional: na badla ho to 304, poora download nahi
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || Response.error());

      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      return network;
    })
  );
});
