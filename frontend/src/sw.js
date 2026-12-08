import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { clientsClaim, skipWaiting } from 'workbox-core';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst, CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

const RUNTIME_CACHE = 'nde-runtime-v2';
const PWA_MANIFEST_PATH = '/api/branding/manifest';
const PWA_ICON_PATH = '/nde-pwa-icon.png';
const BRANDING_META_PATH = '/nde-branding-meta.json';

// Workbox manifest injection point
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
skipWaiting();
clientsClaim();

// Branded PWA manifest — network first so icon URL updates are not stuck on stale cache
registerRoute(
  ({ url }) => url.pathname === PWA_MANIFEST_PATH,
  new NetworkFirst({
    cacheName: RUNTIME_CACHE,
    networkTimeoutSeconds: 5,
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);

// Cached square icon for offline fallback
registerRoute(
  ({ url }) => url.pathname === PWA_ICON_PATH,
  new CacheFirst({
    cacheName: RUNTIME_CACHE,
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);

// Company logo + PWA icons — network first (regenerated at correct 192/512 size)
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/branding/pwa-icon/'),
  new NetworkFirst({
    cacheName: RUNTIME_CACHE,
    networkTimeoutSeconds: 5,
    plugins: [
      new ExpirationPlugin({ maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// Raw logo/favicon assets
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/branding/logo')
    || url.pathname.startsWith('/api/branding/favicon'),
  new CacheFirst({
    cacheName: RUNTIME_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// Navigate fallback
registerRoute(
  new NavigationRoute(async ({ request }) => {
    if (request.url.includes('/api/')) return fetch(request);
    const cache = await caches.open('workbox-precache-v2');
    const cached = await cache.match('/index.html');
    return cached || fetch(request);
  })
);

// Google fonts cache
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-stylesheets',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

// ── Push notification handler ─────────────────────────────────────────────────
async function getCachedBrandingMeta() {
  try {
    const cache = await caches.open(RUNTIME_CACHE);
    const res = await cache.match(BRANDING_META_PATH);
    if (res) return res.json();
  } catch {}
  return null;
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    // 1. Check permission before doing anything else
    if (Notification.permission !== 'granted') {
      console.warn('Push notification received, but notification permission is not granted.');
      return; 
    }

    let data = {};
    try { data = event.data?.json() ?? {}; } catch {}

    const cached = await getCachedBrandingMeta();
    const title = data.title || cached?.shortName || cached?.displayName || cached?.legalName || 'Field Sales';
    const icon = data.icon || cached?.iconPath || cached?.faviconUrl || PWA_ICON_PATH;

    const options = {
      body:    data.body  || 'You have a new notification',
      icon,
      badge:   icon,
      tag:     data.tag   || 'nde-push',
      data:    { url: data.url || '/rep/dashboard' },
      vibrate: [200, 100, 200],
      requireInteraction: false,
    };

    // 2. Safe to execute now
    await self.registration.showNotification(title, options);
  })());
});
// ── Notification click — open or focus the app ────────────────────────────────
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/rep/dashboard';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (new URL(client.url).pathname === target && 'focus' in client) {
          return client.focus();
        }
      }
      return clients.openWindow(target);
    })
  );
});
