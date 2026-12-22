/**
 * Cookie-first session storage policy for RP Skill Portal.
 *
 * - Server-backed Node proxy mode (when not a known static host):
 *   Raw session tokens stay out of localStorage entirely; authentication rides on the
 *   encrypted HttpOnly `rp_portal_tok` cookie managed by `server.ts`. Only non-sensitive
 *   UI profile metadata is cached in localStorage (`steno_user`).
 *
 * - Static host mode (GitHub Pages / Netlify / Vercel / file:):
 *   Since there is no Node proxy to set HttpOnly cookies, raw session tokens are kept
 *   strictly in tab-scoped `sessionStorage` (`rp_static_session_tok_v1`) rather than
 *   persistent `localStorage`, so sessions automatically clear when the tab closes.
 */

import { isKnownStaticHost } from './config.ts';

export const PORTAL_USER_STORAGE_KEY = 'steno_user';
export const STATIC_SESSION_TOKEN_KEY = 'rp_static_session_tok_v1';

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
}

function resolveDeps(deps?: SessionPolicyDeps): {
  ls: StorageLike | null;
  ss: StorageLike | null;
  isStatic: boolean;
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
  return { ls, ss, isStatic };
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
  const { ls, ss, isStatic } = resolveDeps(deps);
  if (!user || typeof user !== 'object') {
    clearPortalUserStorage(deps);
    return;
  }
  const rawToken = String(user.sessionToken || user.token || user.authSessionToken || '').trim();
  const safeProfile = stripSensitiveTokensFromUser(user);
  if (isStatic) {
    delete safeProfile._cookieSession;
    if (ss) {
      try {
        if (rawToken) {
          ss.setItem(STATIC_SESSION_TOKEN_KEY, rawToken);
        } else {
          ss.removeItem(STATIC_SESSION_TOKEN_KEY);
        }
      } catch {
        // ignore storage restrictions
      }
    }
  } else {
    // Server-backed mode relies on HttpOnly rp_portal_tok cookie — wipe any stale static token
    if (rawToken) {
      safeProfile._cookieSession = true;
    }
    if (ss) {
      try {
        ss.removeItem(STATIC_SESSION_TOKEN_KEY);
      } catch {
        // ignore storage restrictions
      }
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
  const { ls, ss, isStatic } = resolveDeps(deps);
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

  // One-time migration: if an older build left raw tokens in localStorage, move/strip immediately
  const legacyTok = String(parsed.sessionToken || parsed.token || parsed.authSessionToken || '').trim();
  if (legacyTok) {
    if (isStatic && ss) {
      try {
        ss.setItem(STATIC_SESSION_TOKEN_KEY, legacyTok);
      } catch {
        // ignore
      }
    }
    persistPortalUser(parsed, deps);
    if (!isStatic) {
      const stripped = stripSensitiveTokensFromUser(parsed);
      return { ...stripped, _cookieSession: true };
    }
  }

  if (isStatic && ss) {
    try {
      const tabTok = String(ss.getItem(STATIC_SESSION_TOKEN_KEY) || '').trim();
      if (tabTok) {
        parsed.sessionToken = tabTok;
        parsed.token = tabTok;
      }
    } catch {
      // ignore
    }
  } else if (!isStatic && parsed.userId) {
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
    } catch {
      // ignore
    }
  }
  if (ss) {
    try {
      ss.removeItem(STATIC_SESSION_TOKEN_KEY);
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
