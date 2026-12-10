/* =====================================================================
   Kharcha Split — service worker (Version 2: installable + offline)
   Saves the app files on the phone so it opens without internet.
   When you change any app file, bump CACHE_VERSION so phones update.
   ===================================================================== */
const CACHE_VERSION = 'ks-v2.0.0';
const APP_FILES = [
  './', './index.html', './manifest.json', './css/styles.css',
  './js/firebase-config.js', './js/i18n.js', './js/calc.js', './js/storage.js',
  './js/charts.js', './js/sync.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Firebase database traffic must always go to the network
  if (url.hostname.includes('firestore.googleapis.com') || url.hostname.includes('identitytoolkit') || url.hostname.includes('securetoken')) return;

  // Google Fonts & Firebase SDK: cache after first download
  if (url.hostname.includes('fonts.g') || url.hostname === 'www.gstatic.com') {
    e.respondWith(
      caches.open(CACHE_VERSION + '-cdn').then((c) =>
        c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }))
      )
    );
    return;
  }

  // App files: use the cached copy, update it in the background
  if (url.origin === location.origin) {
    e.respondWith(
      caches.open(CACHE_VERSION).then((c) =>
        c.match(req, { ignoreSearch: true }).then((hit) => {
          const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});
