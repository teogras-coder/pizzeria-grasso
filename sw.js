const CACHE_NAME = 'grasso-app-v13';
const IMG_CACHE_NAME = 'grasso-images-v2';

const STATIC_ASSETS = [
  '/index.html',
  '/admin.html',
  '/fattorini.html',
  '/manifest.json',
  '/manifest-clienti.json',
  '/manifest-fattorini.json',
  '/icon-admin-192.png',
  '/icon-admin-512.png',
  '/icon-clienti-192.png',
  '/icon-clienti-512.png',
  '/logofattorini192.png',
  '/logofattorini512.png',
  '/logo.png'
];

const EXTERNAL_IMAGE_HOSTS = [
  'i.imgur.com',
  'imgur.com',
  'i.postimg.cc',
  'postimg.cc',
  'firebasestorage.googleapis.com',
  'teogra-c8cf5.firebasestorage.app',
  'storage.googleapis.com',
  'images.unsplash.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        STATIC_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = [CACHE_NAME, IMG_CACHE_NAME];
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => !validCaches.includes(key)).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Gestione messaggi dalla pagina (SKIP_WAITING e notifiche di sistema)
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type !== 'SHOW_NOTIFICATION') return;

  const title = data.title || '🍕 Antica Pizzeria Grasso';
  const options = {
    body: data.body || '',
    icon: data.icon || '/icon-admin-192.png',
    badge: data.badge || '/icon-admin-192.png',
    tag: data.tag || ('grasso-' + Date.now()),
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 150, 300, 150, 300],
    data: { url: data.url || '/' }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Notifiche Push in arrivo da Firebase Cloud Messaging (FCM) anche ad app chiusa
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch (e) {
      payload = { notification: { body: event.data.text() } };
    }
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || '🍕 Antica Pizzeria Grasso';
  const body = notif.body || data.body || '';
  const targetUrl = data.url || (payload.fcmOptions && payload.fcmOptions.link) || '/';
  const icon = notif.icon || data.icon || '/icon-clienti-192.png';
  const badge = notif.badge || data.badge || icon;
  const tag = notif.tag || data.tag || ('grasso-push-' + Date.now());

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag,
      renotify: true,
      vibrate: [250, 100, 250],
      data: { url: targetUrl }
    })
  );
});

// Click sulla notifica: apre o porta in primo piano l'app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if (targetUrl && targetUrl !== '/' && 'navigate' in client && !client.url.endsWith(targetUrl)) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

function isCacheableExternalImage(req, url) {
  if (url.protocol !== 'https:') return false;
  if (url.hostname.includes('openstreetmap.org')) return false;
  const hostAllowed = EXTERNAL_IMAGE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
  if (!hostAllowed) return false;
  return req.destination === 'image' || /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(url.pathname) || url.hostname.includes('firebasestorage.googleapis.com');
}

// HTML/navigazione: network-first
// Asset statici locali e immagini esterne (Imgur/postimg/Firebase/Unsplash): cache-first
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    if (!isCacheableExternalImage(req, url)) return;

    event.respondWith(
      caches.open(IMG_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              return cache.put(req, res.clone()).then(() => res, (error) => {
                console.error('Impossibile salvare l’immagine nella cache:', error);
                return res;
              });
            }
            return res;
          });
        })
      )
    );
    return;
  }

  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        try {
          const res = await fetch(req, { signal: controller.signal });
          clearTimeout(timeoutId);

          if (res && res.ok) {
            const copy = res.clone();
            event.waitUntil(cache.put(req, copy).catch(() => {}));
            return res;
          }

          if (res && res.status >= 500) {
            const cached = await cache.match(req, { ignoreSearch: true })
              || (url.pathname === '/' ? await cache.match('/index.html') : null);
            if (cached) return cached;
          }
          return res;
        } catch (err) {
          clearTimeout(timeoutId);
          const cached = await cache.match(req, { ignoreSearch: true })
            || (url.pathname === '/' ? await cache.match('/index.html') : null);
          if (cached) return cached;

          return new Response(
            '<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connessione assente</title><body style="font-family:sans-serif;text-align:center;padding:40px"><h3>Connessione assente o lenta</h3><p>Controlla la rete e tocca qui sotto per riprovare.</p><button onclick="location.reload()" style="padding:12px 20px;font-size:16px">Riprova</button></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  if (!STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          return cache.put(req, res.clone()).then(() => res, (error) => {
            console.error('Impossibile salvare la risorsa nella cache:', error);
            return res;
          });
        }
        return res;
      });
    }))
  );
});
