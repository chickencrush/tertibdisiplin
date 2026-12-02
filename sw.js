// TERTIB DISIPLIN PWA Service Worker
// Catatan: aplikasi di-serve dari root (GitHub Pages / statis), sehingga
// asset berada di '/', bukan '/static/'. Path lama menyebabkan cache.addAll()
// gagal saat instalasi SW.
const CACHE_NAME = 'tertib-disiplin-cache-v2';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/config.js',
  '/security.js',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Gunakan Promise.allSettled agar satu aset yang hilang tidak
      // membatalkan seluruh instalasi service worker.
      return Promise.allSettled(ASSETS_TO_CACHE.map((p) => cache.add(p)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const reqUrl = event.request.url;

  // JANGAN pernah cache/intercept request ke backend API (Apps Script):
  // data presensi/payroll harus selalu fresh & tidak bocor lewat cache bersama.
  if (reqUrl.includes('/api/') || reqUrl.includes('script.google.com') || reqUrl.includes('googleusercontent.com')) {
    if (reqUrl.includes('/api/')) {
      event.respondWith(
        fetch(event.request).catch(() => {
          return new Response(JSON.stringify({ error: 'Offline mode active' }), {
            headers: { 'Content-Type': 'application/json' }
          });
        })
      );
    }
    return; // untuk request cross-origin (GAS/Drive/fonts): biarkan network langsung
  }

  // Assets internal: network first, fallback to cache
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // If valid response, clone to cache
        if (response && response.status === 200 && response.type === 'basic') {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
