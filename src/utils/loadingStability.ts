/**
 * Pure anti-freeze, loading watchdog, timeout-budget, and fast-cache utilities.
 * Designed to keep the RP Skill Portal responsive on GitHub Pages + Google Apps Script
 * across mobile and desktop devices with zero stuck loaders or main-thread freezes.
 */

export interface ApiTimeoutBudgetInput {
  action: string;
  isReadAction: boolean;
  isHeavyAction: boolean;
  keepAliveOnNav?: boolean;
}

export interface ApiTimeoutBudget {
  primaryTimeoutMs: number;
  fallbackTimeoutMs: number;
  shouldRetryOnTimeout: boolean;
}

export function computeApiTimeoutBudget(input: ApiTimeoutBudgetInput): ApiTimeoutBudget {
  const action = String(input?.action || '').trim();
  const isRead = Boolean(input?.isReadAction);
  const isHeavy = Boolean(input?.isHeavyAction);
  const keepAlive = Boolean(input?.keepAliveOnNav);

  if (isRead && keepAlive && action === 'getDriveFileBase64') {
    return { primaryTimeoutMs: 42000, fallbackTimeoutMs: 18000, shouldRetryOnTimeout: false };
  }
  if (isRead && isHeavy) {
    return { primaryTimeoutMs: 18000, fallbackTimeoutMs: 14000, shouldRetryOnTimeout: false };
  }
  if (isRead) {
    return { primaryTimeoutMs: 14000, fallbackTimeoutMs: 12000, shouldRetryOnTimeout: false };
  }
  // Write actions (never double-stack 40s + 40s = 80s)
  return {
    primaryTimeoutMs: isHeavy ? 30000 : 24000,
    fallbackTimeoutMs: 16000,
    shouldRetryOnTimeout: false,
  };
}

export interface RetryDecisionInput {
  retriesLeft: number;
  isNonIdempotent: boolean;
  userCancelled: boolean;
  navAborted: boolean;
  timedOut: boolean;
  useSilent: boolean;
  isReadAction: boolean;
}

export function shouldRetryFailedApiRequest(input: RetryDecisionInput): boolean {
  if (!input || input.retriesLeft <= 0) return false;
  if (input.isNonIdempotent || input.userCancelled || input.navAborted) return false;
  // Never auto-retry a request that already hit full timeout — prevents 30s-90s UI freezes
  if (input.timedOut) return false;
  return true;
}

export interface LoaderWatchdogInput {
  mode: 'instant' | 'standard';
  requestedMaxMs?: number;
  allowLongOperation?: boolean;
}

export interface LoaderWatchdogConfig {
  cancelRevealMs: number;
  hardFailsafeMs: number;
}

export function computeLoaderWatchdogConfig(input: LoaderWatchdogInput): LoaderWatchdogConfig {
  const mode = input?.mode === 'instant' ? 'instant' : 'standard';
  const allowLong = Boolean(input?.allowLongOperation);
  if (mode === 'instant') {
    const capMs = allowLong ? 22000 : 14000;
    const req = Number(input?.requestedMaxMs);
    const hardFailsafeMs = Number.isFinite(req) && req > 0
      ? Math.max(400, Math.min(capMs, Math.round(req)))
      : 2200;
    // Always reveal Cancel promptly if loader stays visible past 1.5s
    const cancelRevealMs = Math.min(1500, Math.max(350, hardFailsafeMs - 200));
    return { cancelRevealMs, hardFailsafeMs };
  }
  return {
    cancelRevealMs: 1400,
    hardFailsafeMs: allowLong ? 18000 : 10000,
  };
}

export interface ProxyFailureSignal {
  isStaticHost: boolean;
  status?: number;
  contentType?: string;
  isAbortOrTimeout?: boolean;
}

export function shouldMarkGasProxyUnavailable(signal: ProxyFailureSignal): boolean {
  if (signal?.isStaticHost) return true;
  if (signal?.isAbortOrTimeout) return false;
  const status = Number(signal?.status || 0);
  if (status === 404 || status === 405 || status === 401 || status === 403) return true;
  const ct = String(signal?.contentType || '').toLowerCase();
  if (ct.includes('text/html')) return true;
  return false;
}

export interface InFlightReadEntry {
  promise: Promise<unknown>;
  aborted?: boolean;
  controller?: {
    signal?: { aborted?: boolean };
    _rpUserCancelled?: boolean;
    _rpTimedOut?: boolean;
    _rpCancelOnNav?: boolean;
  } | null;
}

export function canReuseInFlightReadEntry(
  entry: InFlightReadEntry | null | undefined,
  callerAllowsNavCancel = true
): boolean {
  if (!entry || !entry.promise || entry.aborted) return false;
  const ctrl = entry.controller;
  if (ctrl) {
    if (ctrl.signal?.aborted || ctrl._rpUserCancelled || ctrl._rpTimedOut) return false;
    // A keep-alive caller must never attach to a nav-cancellable request that could be aborted mid-flight
    if (!callerAllowsNavCancel && ctrl._rpCancelOnNav) return false;
  }
  return true;
}

export function compactFieldFingerprint(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  const len = s.length;
  if (len <= 64) return s;
  return `${len}:${s.slice(0, 24)}..${s.slice(-12)}`;
}

export function buildCompactMaterialSignature(materials: unknown): string {
  if (!Array.isArray(materials) || materials.length === 0) return '0';
  const len = materials.length;
  const parts: string[] = new Array(len);
  for (let i = 0; i < len; i++) {
    const m = materials[i] as Record<string, unknown> | null;
    if (!m || typeof m !== 'object') {
      parts[i] = '';
      continue;
    }
    parts[i] =
      `${m.ID || ''}:${m.Type || ''}:${compactFieldFingerprint(m.Title)}:` +
      `${m.Subtab || ''}:${m.AccessLevel || ''}:${compactFieldFingerprint(m.ContentOrUrl)}:` +
      `${compactFieldFingerprint(m.AttachedPdfUrl)}:${compactFieldFingerprint(m.ThumbnailUrl)}:` +
      `${compactFieldFingerprint(m.VoiceUrl)}:${m.AudioBaseWpm || ''}:${m.Locked ? 1 : 0}`;
  }
  return `${len}|${parts.join('~')}`;
}

export function sanitizeFastCacheValue(_key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const len = value.length;
  if (len > 12288 && value.startsWith('data:')) {
    return '';
  }
  // Avoid serializing huge multi-KB raw passage/JSON blobs into synchronous localStorage on mobile;
  // HTTP(S) URLs are short and always preserved intact so cards & links load instantly.
  if (len > 12288 && !/^https?:\/\//i.test(value)) {
    return '';
  }
  return value;
}

export function isSafeOverlayAssetUrl(rawUrl: unknown): boolean {
  const s = String(rawUrl || '').trim();
  if (!s || s.length > 2048) return false;
  if (/^https?:\/\/[^\s<>"]+$/i.test(s)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(s)) return true;
  return false;
}
