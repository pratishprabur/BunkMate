/**
 * BunkMate Service Worker
 * Provides installable offline app-shell caching with Network-First updates
 * for HTML/CSS/JS/manifest so outdated versions never persist when online.
 * Never touches localStorage or user attendance data.
 */

'use strict';

const CACHE_PREFIX = 'bunkmate-pwa-';
const CACHE_NAME = `${CACHE_PREFIX}v4`;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './style.css',
  './holidays-2027.js',
  './script.js',
  './manifest.webmanifest',
  './assets/bunkmate-logo.jpg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png',
  './assets/icons/apple-touch-icon.png'
];

const CORE_FILE_EXTENSIONS = /\.(html|css|js|webmanifest)$/i;
const GOOGLE_FONT_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

function getNormalizedCacheKey(requestUrl) {
  return requestUrl.origin + requestUrl.pathname;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
            .map((oldName) => caches.delete(oldName))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './#dashboard';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // 1. Navigation requests (HTML): Network-First with offline fallback to cached index.html
  if (isSameOrigin && request.mode === 'navigate') {
    event.respondWith(handleNavigateRequest(request));
    return;
  }

  // 2. Same-origin core code (CSS, JS, manifest): Network-First so updates apply immediately
  if (isSameOrigin && !url.pathname.endsWith('/sw.js') && CORE_FILE_EXTENSIONS.test(url.pathname)) {
    event.respondWith(handleNetworkFirst(request, url));
    return;
  }

  // 3. Same-origin static assets (icons, logo): Cache-First with network fallback
  if (isSameOrigin && url.pathname.includes('/assets/')) {
    event.respondWith(handleCacheFirst(request, url));
    return;
  }

  // 4. Google Fonts (optional cross-origin): Stale-While-Revalidate with graceful offline fallback
  if (GOOGLE_FONT_HOSTS.has(url.hostname)) {
    event.respondWith(handleFontRequest(request, url));
  }
});

async function handleNavigateRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await cache.put('./index.html', networkResponse.clone());
    }
    return networkResponse;
  } catch (_) {
    const cachedIndex = await cache.match('./index.html', { ignoreSearch: true });
    if (cachedIndex) return cachedIndex;
    const cachedRoot = await cache.match('./', { ignoreSearch: true });
    if (cachedRoot) return cachedRoot;
    return new Response('BunkMate is offline and no cached copy is available yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function handleNetworkFirst(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const cacheKey = getNormalizedCacheKey(url);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await cache.put(cacheKey, networkResponse.clone());
    }
    return networkResponse;
  } catch (_) {
    const cached = await cache.match(cacheKey, { ignoreSearch: true })
      || await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function handleCacheFirst(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const cacheKey = getNormalizedCacheKey(url);
  const cached = await cache.match(cacheKey, { ignoreSearch: true })
    || await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await cache.put(cacheKey, networkResponse.clone());
    }
    return networkResponse;
  } catch (_) {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function handleFontRequest(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((networkResponse) => {
      if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
        cache.put(request, networkResponse.clone()).catch(() => {});
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }

  const networkResponse = await networkPromise;
  if (networkResponse) {
    return networkResponse;
  }

  // Graceful fallback so offline Google Fonts never break page load or styles
  if (url.hostname === 'fonts.googleapis.com') {
    return new Response('', {
      status: 200,
      headers: { 'Content-Type': 'text/css; charset=utf-8' }
    });
  }
  return new Response('', { status: 204 });
}
