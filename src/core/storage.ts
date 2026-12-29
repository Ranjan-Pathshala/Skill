/**
 * Quota-safe and corruption-safe localStorage helpers.
 * Automatically catches QuotaExceededError, evicts non-critical caches, and retries once.
 */

const EVICTABLE_CACHE_KEYS = [
  'steno_fast_cache_v3',
  'rp_admin_fast_cache_v1',
  'rp_portal_fast_cache_v1',
  'rp_keystroke_latency_cache_v1',
  'rp_cbt_question_cache_v1',
  'rp_admin_directory_cache_v1',
];

const STORAGE_WARN_COOLDOWN_MS = 60_000;
const _lastStorageWarnAt = new Map<string, number>();

function warnStorageFailure(key: string, err: unknown): void {
  try {
    const now = Date.now();
    const last = _lastStorageWarnAt.get(key) || 0;
    if (now - last < STORAGE_WARN_COOLDOWN_MS) return;
    _lastStorageWarnAt.set(key, now);
    console.warn(`[RP Skill] Storage write failed for "${key}" even after cache cleanup:`, err);
  } catch {
    // ignore console errors in locked-down contexts
  }
}

function evictNonCriticalCaches(protectedKey: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  for (const k of EVICTABLE_CACHE_KEYS) {
    if (k === protectedKey) continue;
    try {
      window.localStorage.removeItem(k);
    } catch {
      // ignore individual key failures
    }
  }
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (!key || key === protectedKey) continue;
      if (
        key.startsWith('rp_fast_cache_') ||
        key.startsWith('rp_portal_fast_cache_') ||
        key.startsWith('rp_portal_mat_swr_v1_') ||
        key.startsWith('steno_fast_cache_')
      ) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore iteration errors in restricted sandboxes
  }
}

export function safeStorageSet(key: string, value: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    evictNonCriticalCaches(key);
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (retryErr) {
      warnStorageFailure(key, retryErr);
      return false;
    }
  }
}

export function safeStorageSetJson(key: string, data: unknown): boolean {
  try {
    return safeStorageSet(key, JSON.stringify(data));
  } catch {
    return false;
  }
}

export function safeStorageGetJson<T = unknown>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return (parsed === null || parsed === undefined) ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

export function installSafeStorageGlobals(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  win.safeStorageSet = safeStorageSet;
  win.safeStorageSetJson = safeStorageSetJson;
  win.safeStorageGetJson = safeStorageGetJson;

  // Transparent quota-recovery safeguard for all localStorage.setItem callers
  try {
    if (typeof Storage !== 'undefined' && Storage.prototype && typeof Storage.prototype.setItem === 'function') {
      const proto = Storage.prototype as Storage & { __rpQuotaGuarded?: boolean };
      if (!proto.__rpQuotaGuarded) {
        const nativeSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function rpSafeSetItem(key: string, value: string): void {
          try {
            nativeSetItem.call(this, key, value);
          } catch (firstErr) {
            try {
              if (this === window.localStorage) {
                evictNonCriticalCaches(String(key));
                nativeSetItem.call(this, key, value);
              } else {
                warnStorageFailure(String(key), firstErr);
              }
            } catch (retryErr) {
              warnStorageFailure(String(key), retryErr);
            }
          }
        };
        proto.__rpQuotaGuarded = true;
      }
    }
  } catch {
    // Ignore read-only prototype environments
  }
}
