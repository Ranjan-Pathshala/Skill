/**
 * Offline / Flaky-Network Submission Draft Retry Queue (localStorage-backed).
 * Preserves completed typing, stenography, and CBT submissions when mobile internet
 * drops or Google Apps Script times out, so students never lose an attempt.
 */

export interface PendingSubmissionItem {
  queueId: string;
  action: string;
  label: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError: string;
}

export const OFFLINE_QUEUE_STORAGE_KEY = 'rp_offline_submission_queue_v1';
const MAX_QUEUE_ITEMS = 25;

export function readOfflineSubmissionQueue(
  storage: Pick<Storage, 'getItem'> | null | undefined,
): PendingSubmissionItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.queueId === 'string' && x.action) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineSubmission(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  item: Omit<PendingSubmissionItem, 'queueId' | 'createdAt' | 'attempts' | 'lastError'> & {
    lastError?: string;
    queueId?: string;
  },
): PendingSubmissionItem[] {
  const existing = readOfflineSubmissionQueue(storage);
  const queueId =
    item.queueId || `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const deduped = existing.filter((x) => x.queueId !== queueId);
  const next: PendingSubmissionItem[] = [
    {
      queueId,
      action: String(item.action),
      label: String(item.label || item.action),
      payload: item.payload || {},
      createdAt: new Date().toISOString(),
      attempts: 1,
      lastError: String(item.lastError || 'Network timeout'),
    },
    ...deduped,
  ].slice(0, MAX_QUEUE_ITEMS);

  if (storage) {
    try {
      storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage full — keep best effort in memory return value
    }
  }
  return next;
}

export function removeOfflineSubmission(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  queueId: string,
): PendingSubmissionItem[] {
  const next = readOfflineSubmissionQueue(storage).filter((x) => x.queueId !== queueId);
  if (storage) {
    try {
      storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  }
  return next;
}

export function markOfflineSubmissionFailed(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  queueId: string,
  errorMessage: string,
): PendingSubmissionItem[] {
  const next = readOfflineSubmissionQueue(storage).map((x) =>
    x.queueId === queueId
      ? { ...x, attempts: (x.attempts || 0) + 1, lastError: String(errorMessage || 'Retry failed') }
      : x,
  );
  if (storage) {
    try {
      storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  }
  return next;
}

/**
 * Spreads simultaneous Live Test submissions across a small random window
 * (default 0–5500ms) so Google Apps Script's script lock stays responsive.
 */
export function computeLiveSubmitJitterMs(
  maxJitterMs = 5500,
  rng: () => number = Math.random,
): number {
  const cap = Math.max(0, Math.min(12000, Number(maxJitterMs) || 0));
  if (cap <= 0) return 0;
  const r = Math.max(0, Math.min(0.9999, Number(rng()) || 0));
  return Math.round(r * cap);
}

/**
 * Computes randomized exponential backoff for Google Apps Script BUSY/lock responses.
 */
export function computeBusyRetryWithJitterMs(
  baseDelayMs: number,
  retryAfterMs = 0,
  rng: () => number = Math.random,
): number {
  const serverMin = Math.max(0, Number(retryAfterMs) || 0);
  const clientMin = Math.max(900, Number(baseDelayMs) || 1200);
  const r = Math.max(0, Math.min(0.9999, Number(rng()) || 0));
  const jitter = Math.round(r * 1200);
  return Math.min(15000, Math.max(serverMin, clientMin) + jitter);
}

