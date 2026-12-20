/**
 * Pure performance & runtime-correctness helpers for RP Skill Portal.
 * Kept DOM-free so they can be deterministically unit-tested with node:test.
 */

export interface TypingHighlightSegments {
  beforeText: string;
  activeChar: string;
  activeIsCompleted: boolean;
  afterText: string;
}

/**
 * Splits a reference passage into at most 3 contiguous segments (completed prefix,
 * single active character, remaining suffix) so live exam highlight updates only
 * 3 DOM nodes in-place instead of rebuilding thousands of <span> nodes on every keystroke.
 */
export function computeTypingHighlightSegments(
  referenceText: string,
  typedLength: number,
): TypingHighlightSegments {
  const ref = String(referenceText || '');
  const len = ref.length;
  if (len === 0) {
    return {
      beforeText: '',
      activeChar: '',
      activeIsCompleted: false,
      afterText: '',
    };
  }
  const safeTyped = Math.max(0, Math.floor(Number(typedLength) || 0));
  if (safeTyped >= len) {
    return {
      beforeText: ref.slice(0, len - 1),
      activeChar: ref.charAt(len - 1),
      activeIsCompleted: true,
      afterText: '',
    };
  }
  return {
    beforeText: ref.slice(0, safeTyped),
    activeChar: ref.charAt(safeTyped),
    activeIsCompleted: false,
    afterText: ref.slice(safeTyped + 1),
  };
}

/**
 * Deduplicates simultaneous window.blur + document.visibilitychange events
 * so a single tab switch is counted once rather than twice.
 */
export function shouldRecordProctoringViolation(
  kind: string,
  nowMs: number,
  lastKindTimestampMs: number,
  cooldownMs = 1500,
): boolean {
  if (!kind) return false;
  if (kind === 'focus' && lastKindTimestampMs > 0 && nowMs - lastKindTimestampMs < cooldownMs) {
    return false;
  }
  return true;
}

export interface HeaderViewportMetrics {
  vvh: number;
  vvTop: number;
  headerBottom: number;
  isShortVkb: boolean;
  isScrolled: boolean;
}

export interface HeaderViewportDiff {
  changedVvh: boolean;
  changedVvTop: boolean;
  changedHeaderBottom: boolean;
  changedVkb: boolean;
  changedScrolled: boolean;
  anyChanged: boolean;
}

/**
 * Computes which root CSS variables / classes actually changed since the last frame,
 * avoiding full-document style invalidation on every scroll event.
 */
export function diffHeaderViewportMetrics(
  prev: HeaderViewportMetrics | null,
  next: HeaderViewportMetrics,
): HeaderViewportDiff {
  const changedVvh = !prev || prev.vvh !== next.vvh;
  const changedVvTop = !prev || prev.vvTop !== next.vvTop;
  const changedHeaderBottom = !prev || prev.headerBottom !== next.headerBottom;
  const changedVkb = !prev || prev.isShortVkb !== next.isShortVkb;
  const changedScrolled = !prev || prev.isScrolled !== next.isScrolled;
  return {
    changedVvh,
    changedVvTop,
    changedHeaderBottom,
    changedVkb,
    changedScrolled,
    anyChanged: changedVvh || changedVvTop || changedHeaderBottom || changedVkb || changedScrolled,
  };
}

/**
 * Computes total active study seconds without double-counting the current session
 * against already-persisted localStorage totals.
 */
export function computeTotalActiveStudySeconds(
  persistedTotalSeconds: number,
  unflushedActiveSeconds: number,
): number {
  const persisted = Math.max(0, Math.floor(Number(persistedTotalSeconds) || 0));
  const unflushed = Math.max(0, Math.floor(Number(unflushedActiveSeconds) || 0));
  return persisted + unflushed;
}

const TRANSPORT_META_KEYS = new Set<string>([
  'authSessionToken',
  'sessionToken',
  'authDeviceId',
  'deviceId',
  'deviceName',
  'authDeviceName',
]);

const PUBLIC_EXTRA_STRIP_KEYS = new Set<string>([
  'authUserId',
  'requesterId',
  'requesterName',
]);

/**
 * Strips transport/device metadata when building server-side read cache keys so
 * /api/gas-warm and all browsers/devices hit the exact same shared public cache entry.
 */
export function normalizeProxyCachePayload(
  payload: Record<string, unknown>,
  isPublicAction: boolean,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  if (!payload || typeof payload !== 'object') return clean;
  for (const k of Object.keys(payload).sort()) {
    if (TRANSPORT_META_KEYS.has(k)) continue;
    if (isPublicAction && PUBLIC_EXTRA_STRIP_KEYS.has(k)) continue;
    clean[k] = payload[k];
  }
  return clean;
}

/**
 * Classifies non-JSON HTML responses returned by Google Apps Script Web Apps
 * so users receive an actionable diagnostic message instead of a generic 502 / Failed to fetch.
 */
export function diagnoseGasNonJsonResponse(rawBody: string, status = 502): string {
  const body = String(rawBody || '');
  const lower = body.toLowerCase();

  if (
    lower.includes('script function not found: dopost') ||
    body.includes('スクリプト関数が見つかりません: doPost') ||
    lower.includes('dopost')
  ) {
    return 'Google Apps Script Web App is missing doPost(). Paste backend/Code.gs into Extensions -> Apps Script, save, and create a NEW deployment (Web app -> Execute as: Me -> Who has access: Anyone), then update APPS_SCRIPT_URL.';
  }

  if (
    lower.includes('accounts.google.com') ||
    lower.includes('servicelogin') ||
    (lower.includes('sign in') && lower.includes('google'))
  ) {
    return 'Google Apps Script Web App requires Google sign-in. Redeploy the Web App with "Who has access: Anyone" and update APPS_SCRIPT_URL.';
  }

  if (
    status === 404 ||
    lower.includes('sorry, unable to open the file') ||
    lower.includes('page not found')
  ) {
    return 'Google Apps Script Web App URL was not found (404). Verify your deployed /exec URL in APPS_SCRIPT_URL.';
  }

  if (
    lower.includes('getactivespreadsheet') ||
    lower.includes('cannot read properties of null')
  ) {
    return 'Google Apps Script is not linked to a Google Sheet. Open Extensions -> Apps Script from inside your Google Sheet and redeploy.';
  }

  return 'Portal backend returned an unexpected non-JSON response. Please verify your Google Apps Script Web App deployment.';
}

const PORTAL_TAB_ALIASES: Record<string, string> = {
  history: 'test',
  docs: 'dashboard',
  learning: 'learningtyping',
  typing: 'typingtest',
  help: 'feedback',
  'fee-payment-history': 'profile',
  'buy-plans': 'profile',
};

/**
 * Resolves a browser history hash or saved tab name into a valid, permitted portal tab ID.
 */
export function resolveInitialPortalTab(
  rawHash: string,
  savedTab: string,
  availableTabIds: readonly string[],
  isAdminOrAbove: boolean,
): { tab: string; profileSubtab?: 'history' | 'buy-plans' } {
  const available = new Set(availableTabIds);
  const normalize = (raw: string): { tab: string; profileSubtab?: 'history' | 'buy-plans' } | null => {
    const cleaned = String(raw || '').replace(/^#/, '').trim().toLowerCase();
    if (!cleaned || cleaned === 'auth') return null;
    if (cleaned === 'fee-payment-history') {
      return available.has('profile') ? { tab: 'profile', profileSubtab: 'history' } : null;
    }
    if (cleaned === 'buy-plans') {
      return available.has('profile') ? { tab: 'profile', profileSubtab: 'buy-plans' } : null;
    }
    const mapped = PORTAL_TAB_ALIASES[cleaned] || cleaned;
    if ((mapped === 'admin' || mapped === 'analytics') && !isAdminOrAbove) {
      return { tab: 'dashboard' };
    }
    if (available.has(mapped)) {
      return { tab: mapped };
    }
    return null;
  };

  return normalize(rawHash) || normalize(savedTab) || { tab: 'dashboard' };
}

/**
 * Determines whether opening a test record from History needs an async `getTestHistoryDetail` call.
 * Typing & Learning attempts with already-loaded transcripts never need a shorthand-pad fetch.
 */
export function shouldFetchHistoryDetail(opts: {
  hasRefText: boolean;
  hasUserText: boolean;
  hasPadUrl: boolean;
  isStenoExam: boolean;
  isCbtExam: boolean;
  cbtReviewCount: number;
  hasFullTranscriptFlag?: boolean;
  isAsyncHydrated: boolean;
}): boolean {
  if (opts.isAsyncHydrated) return false;
  if (opts.isCbtExam) {
    return opts.cbtReviewCount === 0;
  }
  if (opts.hasFullTranscriptFlag === false) return false;
  if (!opts.hasRefText || !opts.hasUserText) return true;
  if (opts.isStenoExam && !opts.hasPadUrl) return true;
  return false;
}

export interface DictationWpmBounds {
  baseWpm: number;
  minWpm: number;
  maxWpm: number;
  defaultWpm: number;
  isYouTubeCapped: boolean;
  options: number[];
}

const STANDARD_DICTATION_WPM_PRESETS: readonly number[] = [
  40, 50, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120,
  125, 130, 140, 150, 160, 180, 200, 220, 240, 250, 280, 300, 320,
];

/**
 * Computes playable WPM options and bounds for the active dictation source.
 * When YouTube Official Audio is active (not TTS), YouTube caps playback at 2.0x,
 * so unplayable WPMs (> 2 * baseWpm) are omitted and defaultWpm auto-selects baseWpm.
 */
export function buildAllowedDictationWpmOptions(
  baseWpm: number,
  isYouTube: boolean,
  isTtsMode = false,
): DictationWpmBounds {
  const parsedBase = Number(baseWpm);
  const safeBase = Number.isFinite(parsedBase) && parsedBase >= 40
    ? Math.min(250, Math.round(parsedBase * 100) / 100)
    : 80;
  const minWpm = 40;
  const isYouTubeCapped = Boolean(isYouTube && !isTtsMode);
  const rawMaxWpm = isYouTubeCapped
    ? Math.min(320, Math.max(minWpm, safeBase * 2))
    : (isTtsMode ? 250 : 320);
  const maxWpm = Math.max(minWpm, Math.floor((rawMaxWpm + 1e-6) / 5) * 5);
  const flooredBase = Math.floor((safeBase + 1e-6) / 5) * 5;
  const defaultWpm = Math.max(minWpm, Math.min(maxWpm, flooredBase));

  const optSet = new Set<number>();
  for (let w = minWpm; w <= maxWpm; w += 5) {
    optSet.add(w);
  }
  for (const w of STANDARD_DICTATION_WPM_PRESETS) {
    if (w >= minWpm && w <= maxWpm && w % 5 === 0) optSet.add(w);
  }
  if (defaultWpm >= minWpm && defaultWpm <= maxWpm && defaultWpm % 5 === 0) {
    optSet.add(defaultWpm);
  }
  if (maxWpm >= minWpm && maxWpm % 5 === 0) {
    optSet.add(maxWpm);
  }
  const options = Array.from(optSet).sort((a, b) => a - b);
  return {
    baseWpm: safeBase,
    minWpm,
    maxWpm,
    defaultWpm,
    isYouTubeCapped,
    options,
  };
}

/**
 * Clamps any requested WPM down to playable multiple-of-5 bounds for the active source.
 */
export function clampDictationWpmForSource(
  requestedWpm: number,
  baseWpm: number,
  isYouTube: boolean,
  isTtsMode = false,
): number {
  const bounds = buildAllowedDictationWpmOptions(baseWpm, isYouTube, isTtsMode);
  const parsed = Number(requestedWpm);
  if (!Number.isFinite(parsed) || parsed <= 0) return bounds.defaultWpm;
  const snapped = Math.floor((parsed + 1e-6) / 5) * 5;
  return Math.max(bounds.minWpm, Math.min(bounds.maxWpm, snapped));
}

// Genuine non-Latin writing scripts that standard PDF Helvetica/Courier cannot render natively
// (Devanagari/Indic, Arabic/Hebrew, Greek/Cyrillic, Thai/Myanmar/Lao/Khmer, CJK/Kana/Hangul).
// Emojis and typographic symbols (✅, 🚫, ✓, ✗, …, ★, ₹, —, •) are intentionally excluded so
// English scorecards ALWAYS take the <60ms pure-vector jsPDF fast path instead of slow html2canvas.
const NON_LATIN_PDF_SCRIPT_RE =
  /[\u0370-\u052F\u0590-\u06FF\u0700-\u074F\u0780-\u07BF\u0900-\u109F\u1100-\u11FF\u1780-\u17FF\u3040-\u30FF\u3130-\u318F\u3400-\u9FFF\uA8E0-\uA8FF\uAC00-\uD7AF]/;

/**
 * Returns true ONLY when text contains genuine non-Latin writing scripts (e.g., Hindi/Devanagari)
 * that require iframe font rasterization instead of instant pure-vector jsPDF generation.
 */
export function hasUnsupportedPdfScript(text: string): boolean {
  return NON_LATIN_PDF_SCRIPT_RE.test(String(text || ''));
}

/**
 * Normalizes UI badges, emojis, and smart punctuation into clean ASCII for crisp
 * Helvetica/Courier vector PDF rendering without losing semantic annotations.
 */
export function cleanPdfAsciiText(text: string): string {
  return String(text || '')
    .replace(/\u2705/g, '[Counted]')
    .replace(/\uD83D\uDEAB/g, '[Not Counted]')
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\u2026/g, '...')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2022\u00B7]/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/[\u2713\u2714]/g, '[OK]')
    .replace(/[\u2715\u2716\u2717\u2718\u274C]/g, '[X]')
    .replace(/[\u2605\u2606]/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * On static hosts (like GitHub Pages where /api/media-proxy is unavailable), non-Drive
 * public HTTPS files (GitHub raw, CDNs, govt sites) should attempt direct CORS download
 * BEFORE falling back to Google Apps Script Base64 relay to avoid GAS latency & 25MB caps.
 */
export function shouldTryDirectCorsBeforeGasRelay(
  rawUrl: string,
  isDriveOrDocsUrl: boolean,
  mediaProxyAvailable: boolean,
): boolean {
  if (!/^https?:\/\//i.test(String(rawUrl || '').trim())) return false;
  if (isDriveOrDocsUrl) return false;
  return !mediaProxyAvailable;
}
