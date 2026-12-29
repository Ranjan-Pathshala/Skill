/**
 * Cookie-first session storage policy for RP Skill Portal.
 *
 * - Server-backed Node proxy mode (when not a known static host):
 *   Raw session tokens stay out of localStorage and sessionStorage entirely;
 *   authentication rides on the encrypted HttpOnly `rp_portal_tok` cookie managed
 *   by `server.ts`. Only non-sensitive UI profile metadata is cached in localStorage (`steno_user`).
 *
 * - Static host mode (GitHub Pages / Netlify / Vercel / installed PWA):
 *   Because there is no Node proxy to set HttpOnly cookies — and mobile OSes wipe
 *   `sessionStorage` whenever a user removes an app from Recent Tasks — the session
 *   token is stored separately from `steno_user` in `localStorage` (`rp_static_session_tok_v1`)
 *   inside an explicit expiry envelope `{ token, exp }`. Explicit logout, invalidation,
 *   single-device locks, and expiry clear both `localStorage` and `sessionStorage`.
 */

import { isKnownStaticHost } from './config.ts';

export const PORTAL_USER_STORAGE_KEY = 'steno_user';
export const STATIC_SESSION_TOKEN_KEY = 'rp_static_session_tok_v1';
export const STATIC_LOGIN_TS_KEY = 'rp_static_login_ts_v1';
export const STATIC_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type StoredPortalUser = Record<string, unknown> & {
  userId?: string;
  role?: string;
  sessionToken?: string;
  token?: string;
  authSessionToken?: string;
  _cookieSession?: boolean;
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SessionPolicyDeps {
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  isStaticHost?: boolean;
  nowMs?: number;
}

function resolveDeps(deps?: SessionPolicyDeps): {
  ls: StorageLike | null;
  ss: StorageLike | null;
  isStatic: boolean;
  nowMs: number;
} {
  const ls =
    deps && 'localStorage' in deps
      ? (deps.localStorage ?? null)
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;
  const ss =
    deps && 'sessionStorage' in deps
      ? (deps.sessionStorage ?? null)
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.sessionStorage;
            } catch {
              return null;
            }
          })()
        : null;
  const isStatic =
    deps && typeof deps.isStaticHost === 'boolean'
      ? deps.isStaticHost
      : isKnownStaticHost();
  const nowMs =
    deps && typeof deps.nowMs === 'number' && Number.isFinite(deps.nowMs)
      ? deps.nowMs
      : Date.now();
  return { ls, ss, isStatic, nowMs };
}

function writeStaticTokenEnvelope(
  rawToken: string,
  ls: StorageLike | null,
  ss: StorageLike | null,
  nowMs: number
): void {
  const payload = JSON.stringify({ token: rawToken, exp: nowMs + STATIC_SESSION_MAX_AGE_MS });
  if (ls) {
    try {
      ls.setItem(STATIC_SESSION_TOKEN_KEY, payload);
    } catch {
      // ignore storage quota errors and fall through to sessionStorage
    }
  }
  if (ss) {
    try {
      if (ls) {
        // Keep a single persistent source of truth when localStorage is available
        ss.removeItem(STATIC_SESSION_TOKEN_KEY);
      } else {
        ss.setItem(STATIC_SESSION_TOKEN_KEY, payload);
      }
    } catch {
      // ignore storage restrictions
    }
  }
}

function readStaticTokenValue(
  ls: StorageLike | null,
  ss: StorageLike | null,
  nowMs: number
): { token: string; migratedFromSession: boolean; expired: boolean } {
  const parseEntry = (raw: string | null): { token: string; expired: boolean } => {
    const str = String(raw || '').trim();
    if (!str) return { token: '', expired: false };
    if (str.startsWith('{')) {
      try {
        const parsed = JSON.parse(str) as { token?: unknown; exp?: unknown };
        const tok = String(parsed?.token || '').trim();
        const exp = Number(parsed?.exp || 0);
        if (!tok) return { token: '', expired: false };
        if (exp > 0 && nowMs > exp) {
          return { token: '', expired: true };
        }
        return { token: tok, expired: false };
      } catch {
        return { token: '', expired: false };
      }
    }
    // Legacy plain-string token format
    return { token: str, expired: false };
  };

  if (ls) {
    try {
      const fromLs = parseEntry(ls.getItem(STATIC_SESSION_TOKEN_KEY));
      if (fromLs.expired) {
        ls.removeItem(STATIC_SESSION_TOKEN_KEY);
        if (ss) {
          try { ss.removeItem(STATIC_SESSION_TOKEN_KEY); } catch { /* ignore */ }
        }
        return { token: '', migratedFromSession: false, expired: true };
      }
      if (fromLs.token) {
        return { token: fromLs.token, migratedFromSession: false, expired: false };
      }
    } catch {
      // ignore storage restrictions
    }
  }

  if (ss) {
    try {
      const fromSs = parseEntry(ss.getItem(STATIC_SESSION_TOKEN_KEY));
      if (fromSs.expired) {
        ss.removeItem(STATIC_SESSION_TOKEN_KEY);
        return { token: '', migratedFromSession: false, expired: true };
      }
      if (fromSs.token) {
        return { token: fromSs.token, migratedFromSession: Boolean(ls), expired: false };
      }
    } catch {
      // ignore storage restrictions
    }
  }

  return { token: '', migratedFromSession: false, expired: false };
}

export function isServerProxyBackedRuntime(deps?: SessionPolicyDeps): boolean {
  return !resolveDeps(deps).isStatic;
}

export function stripSensitiveTokensFromUser<T extends Record<string, unknown>>(user: T): Omit<T, 'sessionToken' | 'token' | 'authSessionToken'> & { _cookieSession?: boolean } {
  const clone: Record<string, unknown> = { ...user };
  const hadToken = Boolean(clone.sessionToken || clone.token || clone.authSessionToken);
  delete clone.sessionToken;
  delete clone.token;
  delete clone.authSessionToken;
  if (hadToken) {
    clone._cookieSession = true;
  }
  return clone as Omit<T, 'sessionToken' | 'token' | 'authSessionToken'> & { _cookieSession?: boolean };
}

export function persistPortalUser(user: StoredPortalUser | null | undefined, deps?: SessionPolicyDeps): void {
  const { ls, ss, isStatic, nowMs } = resolveDeps(deps);
  if (!user || typeof user !== 'object') {
    clearPortalUserStorage(deps);
    return;
  }
  const rawToken = String(user.sessionToken || user.token || user.authSessionToken || '').trim();
  const safeProfile = stripSensitiveTokensFromUser(user);
  if (isStatic) {
    delete safeProfile._cookieSession;
    if (rawToken) {
      writeStaticTokenEnvelope(rawToken, ls, ss, nowMs);
    } else {
      if (ls) {
        try { ls.removeItem(STATIC_SESSION_TOKEN_KEY); } catch { /* ignore */ }
      }
      if (ss) {
        try { ss.removeItem(STATIC_SESSION_TOKEN_KEY); } catch { /* ignore */ }
      }
    }
  } else {
    // Server-backed mode relies on HttpOnly rp_portal_tok cookie — wipe any stale static token
    if (rawToken) {
      safeProfile._cookieSession = true;
    }
    if (ls) {
      try { ls.removeItem(STATIC_SESSION_TOKEN_KEY); } catch { /* ignore */ }
    }
    if (ss) {
      try { ss.removeItem(STATIC_SESSION_TOKEN_KEY); } catch { /* ignore */ }
    }
  }
  if (ls) {
    try {
      ls.setItem(PORTAL_USER_STORAGE_KEY, JSON.stringify(safeProfile));
    } catch {
      // ignore storage quota errors
    }
  }
}

export function hydratePortalUserFromStorage(deps?: SessionPolicyDeps): StoredPortalUser | null {
  const { ls, ss, isStatic, nowMs } = resolveDeps(deps);
  if (!ls) return null;
  let raw: string | null = null;
  try {
    raw = ls.getItem(PORTAL_USER_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw || raw === 'undefined') return null;
  let parsed: StoredPortalUser;
  try {
    parsed = JSON.parse(raw) as StoredPortalUser;
  } catch {
    try {
      ls.removeItem(PORTAL_USER_STORAGE_KEY);
    } catch {
      // ignore
    }
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  // One-time migration: if an older build left raw tokens inside steno_user JSON, move/strip immediately
  const legacyTok = String(parsed.sessionToken || parsed.token || parsed.authSessionToken || '').trim();
  if (legacyTok) {
    persistPortalUser(parsed, deps);
    if (!isStatic) {
      const stripped = stripSensitiveTokensFromUser(parsed);
      return { ...stripped, _cookieSession: true };
    }
    return { ...stripSensitiveTokensFromUser(parsed), sessionToken: legacyTok, token: legacyTok };
  }

  if (isStatic) {
    const resolved = readStaticTokenValue(ls, ss, nowMs);
    if (resolved.expired) {
      try {
        ls.removeItem(PORTAL_USER_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      return null;
    }
    if (resolved.token) {
      if (resolved.migratedFromSession) {
        writeStaticTokenEnvelope(resolved.token, ls, ss, nowMs);
      }
      parsed.sessionToken = resolved.token;
      parsed.token = resolved.token;
    }
  } else if (parsed.userId) {
    delete parsed.sessionToken;
    delete parsed.token;
    delete parsed.authSessionToken;
  }

  return parsed;
}

export function clearPortalUserStorage(deps?: SessionPolicyDeps): void {
  const { ls, ss } = resolveDeps(deps);
  if (ls) {
    try {
      ls.removeItem(PORTAL_USER_STORAGE_KEY);
      ls.removeItem(STATIC_SESSION_TOKEN_KEY);
      ls.removeItem(STATIC_LOGIN_TS_KEY);
    } catch {
      // ignore
    }
  }
  if (ss) {
    try {
      ss.removeItem(STATIC_SESSION_TOKEN_KEY);
      ss.removeItem(STATIC_LOGIN_TS_KEY);
    } catch {
      // ignore
    }
  }
}

export function hasActivePortalSession(user: StoredPortalUser | null | undefined, deps?: SessionPolicyDeps): boolean {
  if (!user || typeof user !== 'object') return false;
  const uid = String(user.userId || '').trim();
  if (!uid || uid.toUpperCase() === 'GUEST') return false;
  const rawTok = String(user.sessionToken || user.token || '').trim();
  if (rawTok) return true;
  if (user._cookieSession === true && isServerProxyBackedRuntime(deps)) return true;
  return false;
}
