/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigation fallback (exclude backend API and uploaded media)
try {
  const handler = createHandlerBoundToURL('/index.html');
  const navRoute = new NavigationRoute(handler, {
    denylist: [/^\/api\//, /^\/uploads\//],
  });
  registerRoute(navRoute);
} catch {
  // In dev mode /index.html may not be in the precache manifest
}

// Never cache backend API requests
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// Cache Google Fonts stylesheets and font binaries
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Cache notification MP3 sound for instant playback
registerRoute(
  ({ url }) => url.pathname.endsWith('.mp3'),
  new CacheFirst({
    cacheName: 'wealthon-audio-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 90 }),
    ],
  })
);

interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  tab?: string;
  sound?: string;
  vibrate?: number[];
}

self.addEventListener('push', (event: PushEvent) => {
  let payload: PushPayload = {};
  if (event.data) {
    try {
      payload = event.data.json() as PushPayload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = (payload.title || 'WealthOn Trading Academy').slice(0, 120);
  const body = (payload.body || 'You have a new update inside your portal.').slice(0, 280);
  const tab = payload.tab || '';
  const targetUrl =
    payload.url && payload.url !== '/'
      ? payload.url
      : tab
        ? `/?openTab=${encodeURIComponent(tab)}`
        : '/';
  const tag = payload.tag || `wealthon-${Date.now()}`;

  const notifOptions = {
    body,
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag,
    renotify: true,
    silent: false,
    sound: payload.sound || '/assets/aistudio/universfield-new-notification-065-494546_54630ad0.mp3',
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [200, 100, 200],
    data: {
      url: targetUrl,
      tab,
    },
  } as NotificationOptions & { renotify?: boolean; vibrate?: number[]; sound?: string };

  event.waitUntil(
    (async () => {
      // Broadcast to any open window so custom MP3 sound plays when the app is open
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        client.postMessage({
          type: 'WEALTHON_PUSH_RECEIVED',
          payload: { title, body, url: targetUrl, tag, tab },
        });
      }

      // Always show native phone notification bar alert (even when app/site is closed)
      await self.registration.showNotification(title, notifOptions);
    })()
  );
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  const data = (event.notification.data || {}) as { url?: string; tab?: string };
  const tab = data.tab || '';
  const targetUrl = data.url || (tab ? `/?openTab=${encodeURIComponent(tab)}` : '/');

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'WEALTHON_NOTIFICATION_CLICK',
            url: targetUrl,
            tab,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
