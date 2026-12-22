/**
 * RP Skill | Ranjan Pathshala — Production PWA Service Worker
 * Scope-relative precaching (shell + Vite assets), instant navigation fallback on slow networks,
 * safe redirect normalization for standalone WebAPK launches, and zero dev-module interference.
 */

const CACHE_VERSION = 'rp-skill-v12-2026';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const NAVIGATE_NETWORK_TIMEOUT_MS = 1800;

const PRECACHE_REL_PATHS = [
  './',
  './index.html',
  './boot-theme.js',
  './boot-recovery.js',
  './manifest.json',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './apple-touch-icon.png',
  './logo.png',
];

const BOOT_SCRIPT_RE = /\/boot-(?:theme|recovery)\.js$/i;
const FETCH_ASSET_TIMEOUT_MS = 12000;
const FETCH_INSTALL_TIMEOUT_MS = 8000;

function fetchWithTimeout(input, init, timeoutMs) {
  if (typeof AbortController === 'undefined' || !timeoutMs || timeoutMs <= 0) {
    return fetch(input, init);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    try { ctrl.abort(); } catch {}
  }, timeoutMs);
  const opts = Object.assign({}, init || {}, { signal: ctrl.signal });
  return fetch(input, opts).finally(() => clearTimeout(timer));
}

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

function toCleanResponse(res) {
  if (!res || !res.redirected) return res;
  try {
    const status = res.status || 200;
    const isNullBody = status === 204 || status === 205 || status === 304;
    return new Response(isNullBody ? null : res.body, {
      status,
      statusText: res.statusText || 'OK',
      headers: new Headers(res.headers),
    });
  } catch {
    return res;
  }
}

function extractLocalBundleAssetUrls(htmlText) {
  const urls = new Set();
  const str = String(htmlText || '');
  if (!str) return [];
  const regex = /(?:src|href)=["'](\.?\/assets\/[^"']+|assets\/[^"']+)["']/gi;
  let match;
  while ((match = regex.exec(str)) !== null) {
    const rawRel = String(match[1] || '').trim();
    if (!rawRel) continue;
    const normalized = rawRel.startsWith('./') || rawRel.startsWith('/') ? rawRel : `./${rawRel}`;
    urls.add(resolveInScope(normalized.startsWith('/') ? `.${normalized}` : normalized));
  }
  return Array.from(urls);
}

async function precacheAssetsFromIndexHtml(htmlText) {
  const assetUrls = extractLocalBundleAssetUrls(htmlText);
  if (!assetUrls.length) return;
  const assetCache = await caches.open(ASSET_CACHE);
  await Promise.allSettled(
    assetUrls.map(async (assetUrl) => {
      const existing = await assetCache.match(assetUrl, { ignoreSearch: true });
      if (existing) return;
      const res = await fetchWithTimeout(assetUrl, { cache: 'default' }, FETCH_INSTALL_TIMEOUT_MS);
      if (res && res.ok) {
        await assetCache.put(assetUrl, toCleanResponse(res));
      }
    })
  );
}

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const shellCache = await caches.open(SHELL_CACHE);
    let indexHtmlText = '';
    await Promise.allSettled(
      PRECACHE_REL_PATHS.map(async (p) => {
        const target = resolveInScope(p);
        try {
          const res = await fetchWithTimeout(target, { cache: 'no-store' }, FETCH_INSTALL_TIMEOUT_MS);
          if (res && res.ok) {
            const clean = toCleanResponse(res);
            if (p === './index.html' || p === './') {
              try {
                const cloneForParse = clean.clone();
                const parsed = await cloneForParse.text();
                if (parsed && parsed.includes('<html')) indexHtmlText = parsed;
              } catch {}
            }
            await shellCache.put(target, clean);
          }
        } catch {}
      })
    );
    if (indexHtmlText) {
      await precacheAssetsFromIndexHtml(indexHtmlText).catch(() => {});
    }
  })());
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

async function getCachedShellFallback() {
  const cache = await caches.open(SHELL_CACHE);
  return (
    (await cache.match(resolveInScope('./index.html'), { ignoreSearch: true })) ||
    (await cache.match(resolveInScope('./'), { ignoreSearch: true })) ||
    new Response(
      '<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;"><h2>Offline</h2><p>Please check your internet connection and reload RP Skill.</p><a href="" style="display:inline-block;margin-top:8px;padding:10px 18px;border-radius:8px;background:#2563eb;color:#fff;font-weight:700;text-decoration:none;">Retry</a></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    )
  );
}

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

  // Fast-start Network-first (1.8s fast fallback, 12s socket abort) with cached HTML + bundle fallback for GitHub Pages & PWA
  if (isSameOrigin && req.mode === 'navigate') {
    event.respondWith((async () => {
      const networkPromise = fetchWithTimeout(req, { cache: 'no-store' }, FETCH_ASSET_TIMEOUT_MS)
        .then(async (res) => {
          if (res && res.status === 200) {
            const clean = toCleanResponse(res);
            const copyForCache = clean.clone();
            const copyForAssets = clean.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(resolveInScope('./index.html'), copyForCache)).catch(() => {});
            copyForAssets.text().then((html) => precacheAssetsFromIndexHtml(html)).catch(() => {});
            return clean;
          }
          return toCleanResponse(res);
        })
        .catch(() => null);

      let navTimeoutId = null;
      const timeoutPromise = new Promise((resolve) => {
        navTimeoutId = setTimeout(() => resolve('TIMEOUT'), NAVIGATE_NETWORK_TIMEOUT_MS);
      });

      const first = await Promise.race([networkPromise, timeoutPromise]);
      if (navTimeoutId !== null) clearTimeout(navTimeoutId);
      if (first && first !== 'TIMEOUT') {
        return first;
      }

      const cached = await getCachedShellFallback();
      if (cached && cached.status === 200) {
        return cached;
      }

      const awaitedNet = await networkPromise;
      return awaitedNet || cached || new Response(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — RP Skill</title></head><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px;"><div><h2 style="margin:0 0 8px;">You are offline</h2><p style="margin:0 0 16px;color:#475569;">Please check your internet connection and reload.</p><a href="" style="display:inline-block;padding:10px 18px;border:none;border-radius:8px;background:#2563eb;color:#fff;font-weight:700;text-decoration:none;cursor:pointer;">Retry</a></div></body></html>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    })());
    return;
  }

  // Stale-while-revalidate for root boot scripts (instant offline boot + seamless updates on GitHub Pages)
  if (isSameOrigin && BOOT_SCRIPT_RE.test(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached =
          (await cache.match(req)) ||
          (await cache.match(req, { ignoreSearch: true })) ||
          (await caches.match(req, { ignoreSearch: true }));
        const netPromise = fetchWithTimeout(req, { cache: 'no-store' }, FETCH_ASSET_TIMEOUT_MS)
          .then((fresh) => {
            if (fresh && fresh.status === 200) {
              const clean = toCleanResponse(fresh);
              const ct = (clean.headers && clean.headers.get ? String(clean.headers.get('content-type') || '') : '').toLowerCase();
              if (!ct.includes('text/html')) {
                cache.put(req, clean.clone()).catch(() => {});
              }
              return clean;
            }
            return null;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(netPromise);
          return cached;
        }
        return (await netPromise) || Response.error();
      })
    );
    return;
  }

  // Cache-first ONLY for immutable hashed production /assets/ bundles, static images/fonts, manifest, and trusted CDNs
  const isStaticAsset =
    (isSameOrigin && (url.pathname.includes('/assets/') || url.pathname.endsWith('/manifest.json') || /\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(url.pathname))) ||
    isTrustedCdn;

  if (isStaticAsset) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = isTrustedCdn
          ? await cache.match(req)
          : ((await cache.match(req)) || (await caches.match(req)));
        if (cached) return cached;
        try {
          const fresh = await fetchWithTimeout(req, undefined, FETCH_ASSET_TIMEOUT_MS);
          if (fresh && (fresh.status === 200 || fresh.type === 'opaque')) {
            const clean = toCleanResponse(fresh);
            const ct = (clean.headers && clean.headers.get ? String(clean.headers.get('content-type') || '') : '').toLowerCase();
            const isJsOrCssReq = /\.(?:m?js|css)$/i.test(url.pathname);
            if (!(isJsOrCssReq && ct.includes('text/html'))) {
              cache.put(req, clean.clone()).catch(() => {});
            }
            return clean;
          }
          return toCleanResponse(fresh);
        } catch {
          return cached || Response.error();
        }
      })
    );
  }
});
