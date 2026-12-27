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
  const s = typeof value === 'string' ? value : String(value);
  const len = s.length;
  if (len <= 64) return s;
  let head = '';
  for (let i = 0; i < 24; i++) head += s[i];
  let tail = '';
  for (let i = len - 12; i < len; i++) tail += s[i];
  return `${len}:${head}..${tail}`;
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

export function sanitizeFastCacheValue(key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const len = value.length;
  if (len > 12288 && value.startsWith('data:')) {
    return '';
  }
  // Never serialize multi-KB raw passages, CBT question JSON arrays, or transcripts into synchronous localStorage;
  // HTTP(S) URLs and short metadata strings are always preserved intact so cards & links load instantly.
  if (len > 2500 && !/^https?:\/\//i.test(value)) {
    const k = String(key || '').toLowerCase();
    if (
      len > 12288 ||
      k === 'contentorurl' ||
      k === 'passage' ||
      k === 'originalpassage' ||
      k === 'referencetext' ||
      k === 'usertranscription' ||
      k === 'typedtext' ||
      k === 'extrametajson' ||
      k === 'thumbnailurl' ||
      k === 'questionsjson'
    ) {
      return '';
    }
  }
  return value;
}

const COMPACT_MATERIAL_STRIP_KEYS = new Set([
  'Questions',
  'CbtQuestions',
  'questions',
  'cbtQuestions',
  'ParsedQuestions',
]);

export function sanitizeMaterialForStorage(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (COMPACT_MATERIAL_STRIP_KEYS.has(k)) continue;
    const v = src[k];
    if (typeof v === 'string') {
      const len = v.length;
      if (len > 4096 && v.startsWith('data:')) {
        out[k] = '';
        continue;
      }
      if (len > 1500 && !/^https?:\/\//i.test(v)) {
        // Keep short preview or defer full text hydration from server on open
        out[k] = '';
        continue;
      }
    }
    out[k] = v;
  }
  return out;
}

export function buildCompactSwrMaterialsPayload(
  materials: unknown,
  subtabs: unknown,
  maxBytes = 180000
): string | null {
  if (!Array.isArray(materials)) return null;
  const compactMats: Record<string, unknown>[] = [];
  const cap = Math.min(materials.length, 400);
  for (let i = 0; i < cap; i++) {
    const cleaned = sanitizeMaterialForStorage(materials[i]);
    if (cleaned) compactMats.push(cleaned);
  }
  const compactSubtabs = Array.isArray(subtabs) ? subtabs.slice(0, 120) : [];
  try {
    const serialized = JSON.stringify({
      savedAt: Date.now(),
      materials: compactMats,
      subtabs: compactSubtabs,
    });
    if (serialized.length <= maxBytes) return serialized;
    // If still above budget (e.g. very large word list), trim to first 160 items so SWR stays fast
    const trimmed = JSON.stringify({
      savedAt: Date.now(),
      materials: compactMats.slice(0, 160),
      subtabs: compactSubtabs,
    });
    return trimmed.length <= maxBytes ? trimmed : null;
  } catch {
    return null;
  }
}

export function buildCompactTypeMaterialsSignature(
  normType: string,
  matsList: unknown,
  subtabsList: unknown,
  typeMatcher?: (rawType: unknown, targetType: string) => boolean
): string {
  const t = String(normType || '').toLowerCase().trim();
  const matchFn = typeof typeMatcher === 'function'
    ? typeMatcher
    : (rawType: unknown, target: string) => String(rawType || '').toLowerCase().trim() === target;

  const mArr: string[] = [];
  if (Array.isArray(matsList)) {
    for (let i = 0; i < matsList.length; i++) {
      const m = matsList[i] as Record<string, unknown> | null;
      if (!m || typeof m !== 'object') continue;
      if (t && !matchFn(m.Type ?? m.type, t)) continue;
      mArr.push(
        `${m.ID || m.MaterialID || ''}|${compactFieldFingerprint(m.Title)}|` +
        `${m.Subtab || ''}|${m.Category || ''}|${m.AccessLevel || ''}|` +
        `${compactFieldFingerprint(m.ContentOrUrl)}|${compactFieldFingerprint(m.ThumbnailUrl)}|` +
        `${m.Locked ? 1 : 0}`
      );
    }
  }
  mArr.sort();

  const sArr: string[] = [];
  if (Array.isArray(subtabsList)) {
    for (let i = 0; i < subtabsList.length; i++) {
      const s = subtabsList[i] as Record<string, unknown> | null;
      if (!s || typeof s !== 'object') continue;
      if (s.Type && String(s.Type).toLowerCase().trim() !== t) continue;
      sArr.push(`${s.ID || ''}|${s.SubtabName || ''}`);
    }
  }
  sArr.sort();

  return `${mArr.length}::${mArr.join('||')}##${sArr.length}::${sArr.join('||')}`;
}

const _memoJsonRawByKey = new Map<string, string | null>();
const _memoJsonValByKey = new Map<string, unknown>();

export function readMemoizedJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (_memoJsonRawByKey.has(key) && _memoJsonRawByKey.get(key) === raw) {
      return _memoJsonValByKey.get(key) as T;
    }
    if (!raw) {
      _memoJsonRawByKey.delete(key);
      _memoJsonValByKey.delete(key);
      return fallback;
    }
    const parsed = JSON.parse(raw);
    const resolved = (parsed !== null && parsed !== undefined) ? (parsed as T) : fallback;
    _memoJsonRawByKey.set(key, raw);
    _memoJsonValByKey.set(key, resolved);
    return resolved;
  } catch {
    return fallback;
  }
}

export function invalidateMemoizedJsonStorage(key: string): void {
  _memoJsonRawByKey.delete(key);
  _memoJsonValByKey.delete(key);
}

export function clearAllMemoizedJsonStorage(): void {
  _memoJsonRawByKey.clear();
  _memoJsonValByKey.clear();
}

export function isSafeOverlayAssetUrl(rawUrl: unknown): boolean {
  const s = String(rawUrl || '').trim();
  if (!s || s.length > 2048) return false;
  if (/^https?:\/\/[^\s<>"]+$/i.test(s)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(s)) return true;
  return false;
}

export interface LiveTestReadinessInput {
  category?: string;
  isMaterialReady?: boolean;
  isPortalDataLoading?: boolean;
  wordCount?: number;
  strokeCount?: number;
  questionCount?: number;
}

/**
 * Single source of truth for whether a scheduled Live Test card is still
 * loading its passage/question metadata and must show a disabled Loading button
 * instead of an active Start / Reattempt button.
 */
export function isLiveTestCardPassageLoading(input: LiveTestReadinessInput): boolean {
  if (!input) return false;
  if (!input.isMaterialReady) return true;
  if (!input.isPortalDataLoading) return false;
  const cat = String(input.category || '').toLowerCase().trim();
  const wc = Number(input.wordCount || 0) || 0;
  const sc = Number(input.strokeCount || 0) || 0;
  const qc = Number(input.questionCount || 0) || 0;
  if (cat === 'cbttest') return qc <= 0;
  if (cat === 'combined') return wc <= 0 && qc <= 0;
  return wc <= 0 && sc <= 0;
}

/**
 * Floating toasts, retry bars, and sync indicators that sit directly under
 * document.body with high z-index must NEVER trigger modal scroll-locking.
 */
export const NON_LOCKING_FLOATING_OVERLAY_IDS = [
  'global-loader',
  'center-toast',
  'homework-calendar-popover',
  'rp-universal-select-search-overlay',
  'global-live-test-reminder-toast',
  'rp-load-retry-banner',
  'rp-unsynced-test-retry-bar',
  'rp-exam-crash-recovery-banner',
  'pwa-install-banner',
  'bg-sync-status-pill',
  'top-sync-progress-bar',
  'shorthand-outline-hover-tooltip',
  'rp-gas-health-banner',
  'rp-app-update-toast',
  'rp-session-renew-banner',
] as const;

const _nonLockingOverlaySet = new Set<string>(NON_LOCKING_FLOATING_OVERLAY_IDS);

export function isNonLockingFloatingOverlayId(id: unknown): boolean {
  return _nonLockingOverlaySet.has(String(id || '').trim());
}

/**
 * History backfill must NEVER clear its processed-history set solely because
 * the weak-outlines vault is empty (e.g., 100%-accuracy tests or cleared vault),
 * otherwise backfill enters an infinite 80ms CPU-locking LCS diff loop.
 */
export function shouldResetWeakVaultSyncedKeys(_vaultLength: number, _syncedKeysSize: number): boolean {
  return false;
}

export interface CatalogLoadingInput {
  itemCount: number;
  isPortalDataLoading?: boolean;
  isTypeInFlight?: boolean;
  isTypeLoaded?: boolean;
  hasUser?: boolean;
  isOfflineOrFailed?: boolean;
  hasActiveFilter?: boolean;
}

/**
 * Ensures catalog tabs show a Loading state instead of misleading
 * "No matching items / Reset Search & Filters" while initial data is still loading.
 */
export function shouldShowCatalogLoadingState(input: CatalogLoadingInput): boolean {
  if (!input || Number(input.itemCount || 0) > 0) return false;
  if (input.isOfflineOrFailed) return false;
  if (input.isPortalDataLoading || input.isTypeInFlight) return true;
  if (input.hasUser && !input.isTypeLoaded && !input.hasActiveFilter) return true;
  return false;
}

export interface LiveTestButtonReadinessInput extends LiveTestReadinessInput {
  hasMaterialLink?: boolean;
  hasCustomPassage?: boolean;
  isPrewarmFailed?: boolean;
  isTypeLoaded?: boolean;
}

export type LiveTestButtonState = 'ready' | 'loading' | 'unavailable';

/**
 * Distinguishes honestly between:
 *  - 'loading': linked material metadata/payload is genuinely still loading
 *  - 'unavailable': loading finished (or prewarm failed) and no usable material/passage exists
 *  - 'ready': Start / Reattempt Live Test can launch cleanly
 */
export function resolveLiveTestCardButtonState(input: LiveTestButtonReadinessInput): LiveTestButtonState {
  if (!input) return 'unavailable';
  if (input.hasCustomPassage) return 'ready';
  if (input.isMaterialReady) {
    if (isLiveTestCardPassageLoading(input)) return 'loading';
    return 'ready';
  }
  if (input.isPortalDataLoading) return 'loading';
  if (input.isPrewarmFailed) return 'unavailable';
  if (input.hasMaterialLink && input.isTypeLoaded) return 'unavailable';
  return 'loading';
}

export interface BuildUpdateCheckInput {
  activeBuildId?: string | null;
  remoteBuildId?: string | null;
  dismissedBuildId?: string | null;
  hostname?: string | null;
  isPreviewProxy?: boolean;
}

/**
 * Single authoritative build-version update predicate.
 * Prevents false "new version available" loops from mismatched DOM chunk lists,
 * preview/localhost environments, empty meta tags, or already-dismissed builds.
 */
export function shouldNotifyNewBuildId(input: BuildUpdateCheckInput): boolean {
  if (!input || input.isPreviewProxy) return false;
  const host = String(input.hostname || '').toLowerCase().trim();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;
  const active = String(input.activeBuildId || '').trim();
  const remote = String(input.remoteBuildId || '').trim();
  if (!active || !remote) return false;
  if (active === remote) return false;
  const dismissed = String(input.dismissedBuildId || '').trim();
  if (dismissed && dismissed === remote) return false;
  return true;
}

const NON_BANNER_BACKGROUND_ACTIONS = new Set([
  'logActivity',
  'getPublicFooterStats',
  'verifySessionToken',
  'getFreeHostHealthAndQuota',
  'ping',
]);

export interface BackendHealthBannerDecisionInput {
  isOffline?: boolean;
  isSilent?: boolean;
  isCancelled?: boolean;
  isNavAborted?: boolean;
  action?: string;
  consecutiveFailures?: number;
  lastSuccessAtMs?: number;
  nowMs?: number;
}

/**
 * Prevents the "Cloud backend is waking up or slow" banner from flashing on
 * normal cold starts, silent background pings, or offline devices.
 */
export function shouldShowBackendHealthBanner(input: BackendHealthBannerDecisionInput): boolean {
  if (!input) return false;
  if (input.isOffline || input.isCancelled || input.isNavAborted) return false;
  const action = String(input.action || '').trim();
  if (NON_BANNER_BACKGROUND_ACTIONS.has(action)) return false;
  const failures = Number(input.consecutiveFailures || 0);
  if (failures >= 2) return true;
  if (input.isSilent) return false;
  const nowMs = Number(input.nowMs || Date.now());
  const lastSuccess = Number(input.lastSuccessAtMs || 0);
  if (lastSuccess > 0 && (nowMs - lastSuccess) < 45000) return false;
  return failures >= 2;
}
