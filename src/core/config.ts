/**
 * Portal environment & runtime configuration.
 * Backend API requests route via:
 * 1. Apps Script native bridge (when hosted inside Google Apps Script HtmlService)
 * 2. Same-origin /api/gas-proxy (server-side proxy using APPS_SCRIPT_URL)
 * 3. VITE_APPS_SCRIPT_URL environment variable (optional standalone override)
 */

// Public Google Apps Script Web App endpoint (required for static hosts like GitHub Pages where /api/gas-proxy is unavailable)
export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbxXal1BoqRmOJpAYUpg6g-wQeFm-vkpbJddk0dhVNB64mA-q_CuROyYTJlyVK__0dRMMw/exec';

export function isKnownStaticHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  if (window.location.protocol === 'file:') return true;
  const host = String(window.location.hostname || '').toLowerCase();
  const isHostedStatic = (
    host.endsWith('.github.io') ||
    host.endsWith('.gitlab.io') ||
    host.endsWith('.surge.sh') ||
    host.endsWith('.neocities.org') ||
    host.endsWith('.bitbucket.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.vercel.app')
  );
  if (isHostedStatic) return true;
  try {
    const win = window as unknown as { _rpGasProxyUnavailable?: boolean };
    if (win._rpGasProxyUnavailable === true) return true;
    const origin = String(window.location.origin || '').trim();
    if (origin && typeof sessionStorage !== 'undefined' && sessionStorage.getItem('rp_gas_proxy_unavail_v1') === origin) {
      return true;
    }
    if (origin && typeof localStorage !== 'undefined') {
      const rawPersisted = localStorage.getItem('rp_gas_proxy_unavail_v1');
      if (rawPersisted) {
        try {
          const parsed = JSON.parse(rawPersisted);
          if (parsed && parsed.origin === origin && Number(parsed.exp) > Date.now()) {
            return true;
          }
          if (parsed && parsed.origin === origin && Number(parsed.exp) <= Date.now()) {
            localStorage.removeItem('rp_gas_proxy_unavail_v1');
          }
        } catch (_parseErr) {
          localStorage.removeItem('rp_gas_proxy_unavail_v1');
        }
      }
    }
  } catch (_err) {}
  return false;
}

export function resolveStandaloneBackendUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_APPS_SCRIPT_URL;

  if (envUrl && /^https?:\/\//i.test(String(envUrl).trim())) {
    return String(envUrl).trim();
  }
  if (typeof document !== 'undefined') {
    const metaUrl = document
      .querySelector('meta[name="rp-apps-script-url"]')
      ?.getAttribute('content');
    if (metaUrl && /^https:\/\/script\.google\.com\/macros\/s\//i.test(metaUrl.trim())) {
      return metaUrl.trim();
    }
  }
  return DEFAULT_APPS_SCRIPT_URL;
}

/**
 * Resolves an optional external Node + Ghostscript watermark server base URL
 * (e.g. https://rp-watermark-xxx.run.app) for static hosts like GitHub Pages.
 * Returns '' when using same-origin /api/watermark-pdf.
 */
export function resolveWatermarkServerUrl(): string {
  const cleanBase = (raw: unknown): string => {
    const s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s || !/^https?:\/\//i.test(s)) return '';
    try {
      const parsed = new URL(s);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
  };
  const envUrl =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_WATERMARK_SERVER_URL;
  const fromEnv = cleanBase(envUrl);
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') {
    const fromWin = cleanBase((window as unknown as { __RP_WATERMARK_SERVER_URL__?: string }).__RP_WATERMARK_SERVER_URL__);
    if (fromWin) return fromWin;
  }
  if (typeof document !== 'undefined') {
    const metaUrl = document
      .querySelector('meta[name="rp-watermark-server-url"]')
      ?.getAttribute('content');
    const fromMeta = cleanBase(metaUrl);
    if (fromMeta) return fromMeta;
  }
  return '';
}

export const ALL_STUDENT_PORTAL_TABS = [
  'dashboard',
  'livetests',
  'videocourse',
  'words',
  'pdf',
  'audio',
  'pitman',
  'learningtyping',
  'typingtest',
  'cbttest',
  'weak-vault',
  'batchhub',
  'cbt-revision',
  'batch-leaderboard',
  'attendance-matrix',
  'planner-goals',
  'books',
  'buy-plans',
  'test',
  'feedback',
  'profile',
] as const;

export type PortalTabId = (typeof ALL_STUDENT_PORTAL_TABS)[number] | 'admin' | 'auth';
