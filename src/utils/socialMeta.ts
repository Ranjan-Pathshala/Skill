/**
 * Pure helpers for resolving canonical origins and rewriting social-preview URLs
 * (`og:image`, `twitter:image`, `og:url`, and `<link rel="canonical">`) so messaging
 * crawlers always receive absolute `https://` public URLs.
 */

export const DEFAULT_PUBLIC_SITE_URL =
  'https://ais-pre-7siwwjeleakayhbnwurnhj-683734814322.asia-east1.run.app';

export interface RequestOriginHints {
  envSiteUrl?: string;
  forwardedProto?: string;
  forwardedHost?: string;
  host?: string;
  protocol?: string;
}

export function normalizeOriginUrl(raw: string): string {
  const s = String(raw || '').trim();
  if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(s)) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function isLocalOrInternalHost(host: string): boolean {
  const h = String(host || '')
    .toLowerCase()
    .split(':')[0]
    .trim();
  return !h || h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h.endsWith('.local');
}

export function resolvePublicOriginFromHeaders(hints: RequestOriginHints = {}): string {
  const envOrigin = normalizeOriginUrl(hints.envSiteUrl || '');
  if (envOrigin) return envOrigin;

  const rawHost = String(hints.forwardedHost || hints.host || '')
    .split(',')[0]
    .trim();
  if (rawHost && !isLocalOrInternalHost(rawHost)) {
    const protoHint = String(hints.forwardedProto || hints.protocol || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = protoHint === 'http' && isLocalOrInternalHost(rawHost) ? 'http' : 'https';
    const built = normalizeOriginUrl(`${proto}://${rawHost}`);
    if (built) return built;
  }

  return DEFAULT_PUBLIC_SITE_URL;
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function rewriteHtmlSocialShareUrls(
  html: string,
  origin: string,
  reqPath: string = '/',
): string {
  const cleanOrigin = normalizeOriginUrl(origin) || DEFAULT_PUBLIC_SITE_URL;
  const rawPath = String(reqPath || '/').split('?')[0].split('#')[0] || '/';
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const canonicalPath = normalizedPath === '/index.html' ? '/' : normalizedPath;
  const canonicalUrl = `${cleanOrigin}${canonicalPath}`;
  const ogImageUrl = `${cleanOrigin}/og-banner.jpg`;

  let out = String(html || '');
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`,
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`,
  );

  if (/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    );
  } else if (/<meta\s+property="og:type"/i.test(out)) {
    out = out.replace(
      /(<meta\s+property="og:type"[^>]*\/?>)/i,
      `$1\n    <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    );
  }

  if (/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    );
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(
      /<\/head>/i,
      `    <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />\n  </head>`,
    );
  }

  return out;
}
