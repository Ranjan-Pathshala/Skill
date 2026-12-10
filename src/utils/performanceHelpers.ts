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
