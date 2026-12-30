/**
 * RP Skill | Ranjan Pathshala — Typed localStorage Key Registry
 * Centralizes UI preference, onboarding, and diagnostic keys with safe JSON I/O
 * and quota-safe writes. Pure helpers work cleanly under Node unit tests.
 */

export const RP_STORAGE_KEYS = {
  THEME: 'rp_skill_theme',
  USER_CACHE: 'steno_user',
  ONBOARDING_DISMISSED: 'rp_skill_onboarding_dismissed_v1',
  ADMIN_GROUPS_COLLAPSED: 'rp_skill_admin_groups_collapsed_v1',
  ERROR_DIAGNOSTICS_LOG: 'rp_skill_error_diagnostics_v1',
  HIGH_CONTRAST: 'rp_skill_a11y_high_contrast_v1',
  LARGE_TEXT: 'rp_skill_a11y_large_text_v1',
  FOCUS_MODE: 'rp_skill_focus_mode_v1',
  FOOTER_STATS_CACHE: 'rp_public_footer_stats_cache_v1',
} as const;

export type RpStorageKey = (typeof RP_STORAGE_KEYS)[keyof typeof RP_STORAGE_KEYS];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const EPHEMERAL_SESSION_KEYS: readonly string[] = [
  RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG,
  RP_STORAGE_KEYS.FOOTER_STATS_CACHE,
];

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function readStorageString(key: string, store: StorageLike | null = getDefaultStorage()): string | null {
  if (!store) return null;
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorageString(
  key: string,
  value: string,
  store: StorageLike | null = getDefaultStorage()
): boolean {
  if (!store) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    // One-shot eviction of non-essential diagnostic/cache keys on quota pressure
    try {
      store.removeItem(RP_STORAGE_KEYS.ERROR_DIAGNOSTICS_LOG);
      store.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

export function readStorageJson<T>(
  key: string,
  fallback: T,
  store: StorageLike | null = getDefaultStorage()
): T {
  const raw = readStorageString(key, store);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorageJson(
  key: string,
  value: unknown,
  store: StorageLike | null = getDefaultStorage()
): boolean {
  try {
    return writeStorageString(key, JSON.stringify(value), store);
  } catch {
    return false;
  }
}

export function clearEphemeralRegistryKeys(store: StorageLike | null = getDefaultStorage()): number {
  if (!store) return 0;
  let cleared = 0;
  for (const key of EPHEMERAL_SESSION_KEYS) {
    try {
      store.removeItem(key);
      cleared += 1;
    } catch {
      // ignore storage errors
    }
  }
  return cleared;
}
