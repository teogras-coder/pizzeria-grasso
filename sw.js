const CACHE_NAME = 'grasso-app-v3';
const STATIC_ASSETS = [
  '/manifest.json',
  '/manifest-clienti.json',
  '/manifest-fattorini.json',
  '/icon-admin-192.png',
  '/icon-clienti-192.png',
  '/logofattorini192.png'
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
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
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

// HTML/navigazione: network-first (evita pagine vecchie bloccate in cache)
// Icone/manifest locali: cache-first
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req).catch(() => caches.match(req))
    );
    return;
  }

  if (!STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
