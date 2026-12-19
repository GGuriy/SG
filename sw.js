const CACHE_NAME = 'sg-journal-v16';
const NETWORK_TIMEOUT_MS = 3500;
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=16',
  './app.js?v=16',
  './report.js?v=16',
  './config.js?v=16',
  './icon.svg',
  './manifest.webmanifest'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Network-first для статики с 3.5с таймаутом при наличии кэша (против "lie-fi" на мобильных)
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });

    const networkPromise = fetch(req).then(res => {
      if (res && res.status === 200) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    });

    if (!cached) {
      return networkPromise;
    }

    let timerId = null;
    const timeoutPromise = new Promise(resolve => {
      timerId = setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS);
    });

    try {
      const winner = await Promise.race([
        networkPromise.catch(() => cached).finally(() => { if (timerId) clearTimeout(timerId); }),
        timeoutPromise
      ]);
      return winner || cached;
    } catch (_) {
      return cached;
    }
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const scopeUrl = (self.registration && self.registration.scope) ? self.registration.scope : './';
  event.waitUntil((async () => {
    const clientList = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const target = clientList.find(c => c.url && c.url.startsWith(scopeUrl)) || clientList[0];
    if (target && typeof target.focus === 'function') {
      return target.focus();
    }
    if (clients.openWindow) {
      return clients.openWindow(scopeUrl);
    }
  })());
});
