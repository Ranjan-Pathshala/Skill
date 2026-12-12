/**
 * RP Skill | Ranjan Pathshala — Production PWA Service Worker
 * Scope-relative precaching, zero dev-module interference, and resilient navigation fallback.
 */

const CACHE_VERSION = 'rp-skill-v5-2026';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;

const PRECACHE_REL_PATHS = [
  './',
  './index.html',
  './manifest.json',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
  './logo.png',
];

const CACHEABLE_CDN_HOSTS = [
  'cdnjs.cloudflare.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
];

function resolveInScope(relPath) {
  try {
    return new URL(relPath, self.registration.scope).toString();
  } catch {
    return relPath;
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(
        PRECACHE_REL_PATHS.map((p) => {
          const target = resolveInScope(p);
          return fetch(target, { cache: 'no-cache' })
            .then((res) => {
              if (res && res.ok) return cache.put(target, res);
              return null;
            })
            .catch(() => null);
        })
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only handle http/https requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Strictly bypass APIs, streaming proxies, Vite dev modules, and external script backends
  if (
    url.pathname.includes('/api/') ||
    url.pathname.includes('/src/') ||
    url.pathname.includes('/node_modules/') ||
    url.pathname.includes('/@') ||
    url.pathname.endsWith('/sw.js') ||
    url.pathname.endsWith('.ts') ||
    url.pathname.endsWith('.tsx') ||
    url.searchParams.has('t') ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com') ||
    url.hostname.includes('api.telegram.org')
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isTrustedCdn = CACHEABLE_CDN_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));

  // Network-first with scope-relative cached shell fallback for HTML navigations
  if (isSameOrigin && req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(resolveInScope('./index.html'), copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match(resolveInScope('./index.html'))) ||
            (await cache.match(resolveInScope('./'))) ||
            new Response('<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;"><h2>Offline</h2><p>Please check your internet connection and reload RP Skill.</p></body></html>', {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' }
            })
          );
        })
    );
    return;
  }

  // Cache-first ONLY for immutable hashed production /assets/ bundles, static images/fonts, and trusted CDNs
  const isStaticAsset =
    (isSameOrigin && (url.pathname.includes('/assets/') || /\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(url.pathname))) ||
    isTrustedCdn;

  if (isStaticAsset) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && (fresh.status === 200 || fresh.type === 'opaque')) {
            cache.put(req, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          return cached || Response.error();
        }
      })
    );
  }
});
