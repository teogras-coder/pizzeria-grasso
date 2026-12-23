const CACHE_NAME = 'grasso-app-v27'; // App Check: forza aggiornamento pagine in cache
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
        STATIC_ASSETS.map((asset) => cache.add(new Request(asset, { cache: 'reload' })).catch(() => {}))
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

// Destinazioni push per ruolo: ogni notifica apre la sua app.
// - driver/fattorini -> /fattorini.html
// - admin/gestionale -> /admin.html
// - clienti (default) -> /index.html
const PUSH_ROLE_TARGETS = {
  driver: { url: '/fattorini.html', icon: '/logofattorini192.png', requireInteraction: true, vibrate: [400, 200, 400, 200, 400] },
  admin: { url: '/admin.html', icon: '/icon-admin-192.png', requireInteraction: true, vibrate: [300, 150, 300, 150, 300] },
  customer: { url: '/index.html', icon: '/icon-clienti-192.png', requireInteraction: false, vibrate: [250, 100, 250] }
};

function resolvePushRole(data, rawUrl) {
  const role = String((data && data.role) || '').toLowerCase();
  if (role === 'driver' || role === 'fattorino' || role === 'fattorini') return 'driver';
  if (role === 'admin') return 'admin';
  if (role === 'customer' || role === 'cliente' || role === 'clienti') return 'customer';
  const type = String((data && data.type) || '').toLowerCase();
  if (type.startsWith('driver') || type.startsWith('delivery_pool') || type.startsWith('fattorini')) return 'driver';
  if (type.startsWith('admin')) return 'admin';
  if (type.startsWith('customer') || type.startsWith('cliente')) return 'customer';
  const url = String(rawUrl || '');
  if (url.includes('/fattorini.html')) return 'driver';
  if (url.includes('/admin.html')) return 'admin';
  return 'customer';
}

// Accetta solo path interni delle tre app; qualsiasi altro URL
// (esterno o sconosciuto) viene sostituito con la home del ruolo.
function resolvePushUrl(data, rawUrl) {
  const role = resolvePushRole(data, rawUrl);
  const fallback = PUSH_ROLE_TARGETS[role].url;
  if (!rawUrl) return fallback;
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin !== self.location.origin) return fallback;
    const allowedPaths = ['/index.html', '/admin.html', '/fattorini.html'];
    if (parsed.pathname === '/') return role === 'customer' ? '/index.html' : fallback;
    if (!allowedPaths.includes(parsed.pathname)) return fallback;
    // L'URL deve appartenere alla stessa app del ruolo dichiarato.
    if (parsed.pathname !== fallback) return fallback;
    return parsed.pathname + parsed.search;
  } catch (e) {
    return fallback;
  }
}

function buildPushNotification(payload) {
  const notif = (payload && payload.notification) || {};
  const data = (payload && payload.data) || {};
  const rawUrl = data.url || (payload && payload.fcmOptions && payload.fcmOptions.link) || '';
  const role = resolvePushRole(data, rawUrl);
  const target = PUSH_ROLE_TARGETS[role];
  const url = resolvePushUrl(data, rawUrl);
  const icon = notif.icon || data.icon || target.icon;
  const orderRef = data.orderKey || data.orderId || '';
  return {
    title: notif.title || data.title || '🍕 Antica Pizzeria Grasso',
    options: {
      body: notif.body || data.body || '',
      icon,
      badge: notif.badge || data.badge || icon,
      tag: notif.tag || data.tag || (orderRef ? `${role}-${orderRef}` : `grasso-${role}-${Date.now()}`),
      renotify: true,
      requireInteraction: target.requireInteraction,
      vibrate: target.vibrate,
      data: { url, role }
    }
  };
}

// Gestione messaggi dalla pagina (SKIP_WAITING e notifiche di sistema)
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type !== 'SHOW_NOTIFICATION') return;

  const { title, options } = buildPushNotification({ data });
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

  const { title, options } = buildPushNotification(payload);
  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Click sulla notifica: porta in primo piano la finestra della stessa app
// (fattorini/admin/clienti) senza dirottare le altre; se non è aperta,
// la apre all'URL corretto.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = resolvePushUrl(data, data.url || '');
  const targetPath = targetUrl.split('?')[0];

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        let clientPath = '';
        try { clientPath = new URL(client.url).pathname; } catch (e) {}
        if (clientPath === '/' ) clientPath = '/index.html';
        if (clientPath === targetPath && 'focus' in client) {
          if ('navigate' in client && !client.url.endsWith(targetUrl)) {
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
    let finishNavigationUpdate;
    const navigationUpdateFinished = new Promise((resolve) => {
      finishNavigationUpdate = resolve;
    });
    const navigationController = new AbortController();
    const navigationTimeout = setTimeout(() => navigationController.abort(), 8000);
    event.waitUntil(navigationUpdateFinished);

    const networkResponse = fetch(req, { signal: navigationController.signal }).then((res) => {
      if (!res || !res.ok) {
        finishNavigationUpdate();
        return res;
      }
      caches.open(CACHE_NAME).then((cache) => cache.put(req, res.clone()))
        .catch((error) => {
          console.error('Impossibile aggiornare la pagina nella cache offline:', error);
        })
        .finally(finishNavigationUpdate);
      return res;
    }).catch(() => {
      finishNavigationUpdate();
      return null;
    }).finally(() => clearTimeout(navigationTimeout));

    const cachedNavigation = caches.open(CACHE_NAME).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((cached) =>
        cached || (url.pathname === '/' ? cache.match('/index.html') : undefined)
      )
    ).catch((error) => {
      console.error('Impossibile leggere la pagina dalla cache offline:', error);
      return undefined;
    });

    const networkFirst = Promise.race([
      networkResponse,
      new Promise((resolve) => setTimeout(() => resolve(null), 3000))
    ]);
    event.respondWith(
      networkFirst.then((res) => res || cachedNavigation.then((cached) => cached || networkResponse.then((late) => late || Response.error())))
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
