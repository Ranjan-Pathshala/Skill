import express from 'express';
import type { Request, Response } from 'express';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { diagnoseGasNonJsonResponse, normalizeProxyCachePayload } from './src/utils/performanceHelpers.ts';
import { extractExpectedRangeChunkBytes, isCompleteUpstreamPayload } from './src/utils/mediaProxy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;

// Server-side fallback endpoint (never shipped in client JS bundle; override via APPS_SCRIPT_URL env var)
const SERVER_DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbxXal1BoqRmOJpAYUpg6g-wQeFm-vkpbJddk0dhVNB64mA-q_CuROyYTJlyVK__0dRMMw/exec';

let serverEnvGasEndpointBroken = false;

function resolveGasEndpoint(): string {
  if (serverEnvGasEndpointBroken) return SERVER_DEFAULT_APPS_SCRIPT_URL;
  const envUrl = String(process.env.APPS_SCRIPT_URL || process.env.VITE_APPS_SCRIPT_URL || '').trim();
  if (/^https?:\/\//i.test(envUrl)) return envUrl;
  return SERVER_DEFAULT_APPS_SCRIPT_URL;
}

function validateServerStartupConfig(): void {
  if (!Number.isFinite(PORT) || PORT <= 0 || PORT > 65535) {
    throw new Error(`Invalid PORT configuration: ${String(process.env.PORT || '')}`);
  }
  const gasUrl = resolveGasEndpoint();
  try {
    const parsed = new URL(gasUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Unsupported protocol');
    }
  } catch {
    console.warn('[Startup Warning] Invalid APPS_SCRIPT_URL configured; falling back to default endpoint.');
  }
}
validateServerStartupConfig();

function getRequestHost(req: Request): string {
  const fwd = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = fwd || String(req.headers.host || '').trim();
  return host.toLowerCase();
}

function resolvePersistentSessionSecret(): string {
  const envSecret = String(process.env.SESSION_COOKIE_SECRET || '').trim();
  if (envSecret) return envSecret;
  const secretFilePath = path.join(__dirname, '.rp-session-secret');
  try {
    if (fs.existsSync(secretFilePath)) {
      const existing = fs.readFileSync(secretFilePath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFilePath, generated, { mode: 0o600, encoding: 'utf8' });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_COOKIE_SECRET = resolvePersistentSessionSecret();
if (IS_PROD && !process.env.SESSION_COOKIE_SECRET) {
  console.warn('[Startup Warning] SESSION_COOKIE_SECRET is unset; using local persisted secret file (set env var for multi-instance deployments).');
}

function getClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const real = String(req.headers['x-real-ip'] || '').trim();
  const raw = fwd || real || String(req.socket?.remoteAddress || req.ip || 'unknown').trim();
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
}

interface VerifiedPortalSidInfo {
  valid: boolean;
  userId: string;
  role: string;
}

function createSignedPortalSid(userId = '', role = ''): string {
  const ts = Date.now().toString(36);
  const nonce = crypto.randomBytes(10).toString('hex');
  const uidB64 = userId ? Buffer.from(String(userId).trim().slice(0, 80), 'utf8').toString('base64url') : '';
  const roleB64 = role ? Buffer.from(String(role).trim().toLowerCase().slice(0, 24), 'utf8').toString('base64url') : '';
  const payload = `${ts}.${nonce}.${uidB64}.${roleB64}`;
  const sig = crypto.createHmac('sha256', SESSION_COOKIE_SECRET).update(payload).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

function parseSignedPortalSid(token: string): VerifiedPortalSidInfo {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 && parts.length !== 5) return { valid: false, userId: '', role: '' };
  const sig = parts[parts.length - 1];
  const ts = parts[0];
  const nonce = parts[1];
  if (!ts || !nonce || !sig) return { valid: false, userId: '', role: '' };
  const issuedMs = parseInt(ts, 36);
  if (!Number.isFinite(issuedMs) || Date.now() - issuedMs > 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, userId: '', role: '' };
  }
  const body = parts.slice(0, -1).join('.');
  const expectedLen = parts.length === 3 ? 24 : 32;
  const expected = crypto.createHmac('sha256', SESSION_COOKIE_SECRET).update(body).digest('hex').slice(0, expectedLen);
  try {
    const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
    if (!ok) return { valid: false, userId: '', role: '' };
    const userId = parts.length === 5 && parts[2] ? Buffer.from(parts[2], 'base64url').toString('utf8') : '';
    const role = parts.length === 5 && parts[3] ? Buffer.from(parts[3], 'base64url').toString('utf8') : '';
    return { valid: true, userId, role };
  } catch {
    return { valid: false, userId: '', role: '' };
  }
}

function verifySignedPortalSid(token: string): boolean {
  return parseSignedPortalSid(token).valid;
}

function createIpRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets.entries()) {
      if (now >= v.resetAt) buckets.delete(k);
    }
  }, Math.max(30000, windowMs));
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  return (req: Request, res: Response, next: () => void): void => {
    const ip = getClientIp(req);
    const now = Date.now();
    let entry = buckets.get(ip);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(ip, entry);
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        success: false,
        rateLimited: true,
        message: `Too many requests. Please wait ${retrySec}s and try again.`,
      });
      return;
    }
    next();
  };
}

const PORTAL_TOKEN_ENC_KEY = crypto.createHash('sha256').update(SESSION_COOKIE_SECRET + ':rp_tok_v1').digest();

function encryptPortalSessionToken(userId: string, role: string, sessionToken: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', PORTAL_TOKEN_ENC_KEY, iv);
  const plain = JSON.stringify({ u: userId, r: role, t: sessionToken, iat: Date.now() });
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

function decryptPortalSessionToken(cookieVal: string): { valid: boolean; userId: string; role: string; sessionToken: string } {
  const parts = String(cookieVal || '').trim().split('.');
  if (parts.length !== 3) return { valid: false, userId: '', role: '', sessionToken: '' };
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const enc = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', PORTAL_TOKEN_ENC_KEY, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const obj = JSON.parse(plain) as { u?: string; r?: string; t?: string; iat?: number };
    if (!obj || !obj.u || !obj.t) return { valid: false, userId: '', role: '', sessionToken: '' };
    if (obj.iat && Date.now() - obj.iat > 7 * 24 * 60 * 60 * 1000) {
      return { valid: false, userId: '', role: '', sessionToken: '' };
    }
    return {
      valid: true,
      userId: String(obj.u).trim(),
      role: String(obj.r || '').toLowerCase().trim(),
      sessionToken: String(obj.t).trim(),
    };
  } catch {
    return { valid: false, userId: '', role: '', sessionToken: '' };
  }
}

function getPortalSessionTokenCookie(req: Request): { valid: boolean; userId: string; role: string; sessionToken: string } {
  const cookieHeader = String(req.headers.cookie || '');
  const match = cookieHeader.match(/(?:^|;\s*)rp_portal_tok=([^;]+)/);
  if (!match || !match[1]) return { valid: false, userId: '', role: '', sessionToken: '' };
  return decryptPortalSessionToken(decodeURIComponent(match[1].trim()));
}

function getPortalSessionCookieInfo(req: Request): VerifiedPortalSidInfo {
  const cookieHeader = String(req.headers.cookie || '');
  const match = cookieHeader.match(/(?:^|;\s*)rp_portal_sid=([^;]+)/);
  if (!match || !match[1]) return { valid: false, userId: '', role: '' };
  return parseSignedPortalSid(decodeURIComponent(match[1].trim()));
}

function hasPortalSessionCookie(req: Request): boolean {
  return getPortalSessionCookieInfo(req).valid || getPortalSessionTokenCookie(req).valid;
}

function isAuthorizedMediaProxyRequest(req: Request): boolean {
  if (hasPortalSessionCookie(req)) return true;

  // Protected non-image proxy requests (PDFs, audio, Drive files) require a verified session cookie;
  // allow same-origin image thumbnails/public banners for the login screen & public assets.
  const kind = String(req.query?.kind || '').trim().toLowerCase();
  const isPublicImage = kind === 'image' && !req.query?.download;
  if (!isPublicImage && req.path === '/api/media-proxy') {
    return false;
  }

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'same-origin') return true;

  const reqHost = getRequestHost(req);
  if (reqHost) {
    for (const hdr of [req.headers.origin, req.headers.referer]) {
      const val = String(hdr || '').trim();
      if (!val) continue;
      try {
        const parsed = new URL(val);
        if (parsed.host.toLowerCase() === reqHost) return true;
      } catch {
        // ignore malformed origin/referer
      }
    }
  }
  return false;
}

function syncPortalSessionCookieFromGas(req: Request, res: Response, rawBody: string, responseText: string): void {
  try {
    const reqObj = JSON.parse(rawBody || '{}') as { action?: string; payload?: Record<string, unknown> };
    const action = String(reqObj?.action || '').trim();
    const resObj = JSON.parse(responseText || '{}') as {
      success?: boolean;
      valid?: boolean;
      sessionInvalid?: boolean;
      userRole?: string;
      sessionToken?: string;
      token?: string;
      staff2faRequired?: boolean;
      user?: { userId?: string; UserID?: string; role?: string; Role?: string; sessionToken?: string; token?: string };
    };
    const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
    const cookieFlags = isHttps
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; HttpOnly; SameSite=Lax';

    const reasonStr = String((resObj as { reason?: string })?.reason || '').toUpperCase().trim();
    const isGenuineSessionInvalid =
      resObj?.sessionInvalid === true &&
      reasonStr !== 'MISSING_SESSION';
    if (action === 'logout' || isGenuineSessionInvalid) {
      res.setHeader('Set-Cookie', [
        `rp_portal_sid=; ${cookieFlags}; Max-Age=0`,
        `rp_portal_tok=; ${cookieFlags}; Max-Age=0`,
      ]);
      return;
    }
    if (resObj?.staff2faRequired === true) {
      return;
    }
    const isAuthAction =
      action === 'login' ||
      action === 'signup' ||
      action === 'register' ||
      action === 'verifyMfaOtp' ||
      action === 'verifyEmailOtp' ||
      action === 'verifyMobileOtp' ||
      action === 'verifyWhatsAppOtp' ||
      action === 'completePasswordReset' ||
      action === 'verifySession' ||
      action === 'verifySessionToken' ||
      action === 'getDashboardData' ||
      action === 'getAdminData';
    if (isAuthAction && (resObj?.success === true || resObj?.valid === true)) {
      const uid = String(
        resObj?.user?.userId ||
        resObj?.user?.UserID ||
        reqObj?.payload?.authUserId ||
        reqObj?.payload?.userId ||
        ''
      ).trim();
      const role = String(resObj?.user?.role || resObj?.user?.Role || resObj?.userRole || '').toLowerCase().trim();
      const rawTok = String(
        resObj?.sessionToken ||
        resObj?.token ||
        resObj?.user?.sessionToken ||
        resObj?.user?.token ||
        reqObj?.payload?.authSessionToken ||
        reqObj?.payload?.sessionToken ||
        ''
      ).trim();
      const signedSid = createSignedPortalSid(uid, role);
      const cookies = [`rp_portal_sid=${encodeURIComponent(signedSid)}; ${cookieFlags}; Max-Age=86400`];
      if (uid && rawTok) {
        const encTok = encryptPortalSessionToken(uid, role, rawTok);
        cookies.push(`rp_portal_tok=${encodeURIComponent(encTok)}; ${cookieFlags}; Max-Age=86400`);
      }
      res.setHeader('Set-Cookie', cookies);
    }
  } catch {
    // ignore non-JSON payloads
  }
}

const SENSITIVE_LIVE_OVERRIDE_KEYS = new Set([
  'passageText',
  'referenceText',
  'masterText',
  'pitmanImageUrl',
  'questionsJson',
  'cbtQuestions',
  'questions',
]);

function sanitizeGasProxyResponseText(rawBody: string, responseText: string): string {
  try {
    const reqObj = JSON.parse(rawBody || '{}') as { action?: string };
    const action = String(reqObj?.action || '').trim();
    if (action !== 'getPublicStats') return responseText;
    const resObj = JSON.parse(responseText || '{}') as { scheduledLiveTests?: unknown[] };
    if (!resObj || !Array.isArray(resObj.scheduledLiveTests) || resObj.scheduledLiveTests.length === 0) {
      return responseText;
    }
    let mutated = false;
    resObj.scheduledLiveTests = resObj.scheduledLiveTests.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const rec = entry as Record<string, unknown>;
      if (rec.customOverrides && typeof rec.customOverrides === 'object') {
        const cleanOv: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rec.customOverrides as Record<string, unknown>)) {
          if (SENSITIVE_LIVE_OVERRIDE_KEYS.has(k)) {
            mutated = true;
            continue;
          }
          cleanOv[k] = v;
        }
        return { ...rec, customOverrides: Object.keys(cleanOv).length > 0 ? cleanOv : null };
      }
      return rec;
    });
    return mutated ? JSON.stringify(resObj) : responseText;
  } catch {
    return responseText;
  }
}

// ============================================================================
// IN-MEMORY SMALL MEDIA CACHE (images & small PDFs <= 8MB)
// ============================================================================
interface CachedMediaEntry {
  buffer: Buffer;
  contentType: string;
  cachedAt: number;
}
const MEDIA_PROXY_CACHE = new Map<string, CachedMediaEntry>();
const MEDIA_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_SINGLE_CACHED_BYTES = 12 * 1024 * 1024;
const MAX_TOTAL_CACHED_BYTES = 36 * 1024 * 1024;
let totalCachedMediaBytes = 0;

function getCachedMedia(cacheKey: string): CachedMediaEntry | null {
  const entry = MEDIA_PROXY_CACHE.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > MEDIA_CACHE_TTL_MS) {
    MEDIA_PROXY_CACHE.delete(cacheKey);
    totalCachedMediaBytes = Math.max(0, totalCachedMediaBytes - entry.buffer.byteLength);
    return null;
  }
  MEDIA_PROXY_CACHE.delete(cacheKey);
  MEDIA_PROXY_CACHE.set(cacheKey, entry);
  return entry;
}

function putCachedMedia(cacheKey: string, buffer: Buffer, contentType: string): void {
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_SINGLE_CACHED_BYTES) return;
  const existing = MEDIA_PROXY_CACHE.get(cacheKey);
  if (existing) {
    totalCachedMediaBytes = Math.max(0, totalCachedMediaBytes - existing.buffer.byteLength);
    MEDIA_PROXY_CACHE.delete(cacheKey);
  }
  while (totalCachedMediaBytes + buffer.byteLength > MAX_TOTAL_CACHED_BYTES && MEDIA_PROXY_CACHE.size > 0) {
    const oldestKey = MEDIA_PROXY_CACHE.keys().next().value;
    if (!oldestKey) break;
    const oldest = MEDIA_PROXY_CACHE.get(oldestKey);
    if (oldest) totalCachedMediaBytes = Math.max(0, totalCachedMediaBytes - oldest.buffer.byteLength);
    MEDIA_PROXY_CACHE.delete(oldestKey);
  }
  MEDIA_PROXY_CACHE.set(cacheKey, { buffer, contentType, cachedAt: Date.now() });
  totalCachedMediaBytes += buffer.byteLength;
}

// ============================================================================
// BOUNDED TEMP DISK CACHE FOR LARGE PDFs (UP TO 550MB) WITH TRUE HTTP 206
// ============================================================================
interface DiskCacheEntry {
  filePath: string;
  size: number;
  contentType: string;
  cachedAt: number;
}
interface DiskDownloadProgress {
  receivedBytes: number;
  totalBytes: number;
  status: 'downloading' | 'ready' | 'error';
  error?: string;
  updatedAt: number;
}
interface ResolvedUpstreamEntry {
  resolvedUrl: string;
  cookies: string;
  totalSize: number;
  contentType: string;
  supportsRange: boolean;
  resolvedAt: number;
}
const DISK_CACHE_DIR = path.join(os.tmpdir(), 'rp-portal-pdf-cache');
const DISK_CACHE_INDEX = new Map<string, DiskCacheEntry>();
const DISK_DOWNLOAD_PROGRESS = new Map<string, DiskDownloadProgress>();
const RESOLVED_UPSTREAM_CACHE = new Map<string, ResolvedUpstreamEntry>();
const RANGE_CHUNK_CACHE = new Map<string, { buffer: Buffer; contentRange: string; contentType: string; cachedAt: number }>();
const RESOLVED_UPSTREAM_TTL_MS = 10 * 60 * 1000;
const RANGE_CHUNK_TTL_MS = 10 * 60 * 1000;
const MAX_RANGE_CHUNK_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_RANGE_CACHE_BYTES = 48 * 1024 * 1024;
let totalRangeCacheBytes = 0;

const DISK_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_DISK_SINGLE_BYTES = 550 * 1024 * 1024;
const MAX_DISK_TOTAL_BYTES = 1200 * 1024 * 1024;
let totalDiskCacheBytes = 0;

function getCachedRangeChunk(rangeKey: string) {
  const entry = RANGE_CHUNK_CACHE.get(rangeKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > RANGE_CHUNK_TTL_MS) {
    RANGE_CHUNK_CACHE.delete(rangeKey);
    totalRangeCacheBytes = Math.max(0, totalRangeCacheBytes - entry.buffer.byteLength);
    return null;
  }
  RANGE_CHUNK_CACHE.delete(rangeKey);
  RANGE_CHUNK_CACHE.set(rangeKey, entry);
  return entry;
}

function putCachedRangeChunk(rangeKey: string, buffer: Buffer, contentRange: string, contentType: string): void {
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_RANGE_CHUNK_BYTES) return;
  const existing = RANGE_CHUNK_CACHE.get(rangeKey);
  if (existing) {
    totalRangeCacheBytes = Math.max(0, totalRangeCacheBytes - existing.buffer.byteLength);
    RANGE_CHUNK_CACHE.delete(rangeKey);
  }
  while (totalRangeCacheBytes + buffer.byteLength > MAX_TOTAL_RANGE_CACHE_BYTES && RANGE_CHUNK_CACHE.size > 0) {
    const oldestKey = RANGE_CHUNK_CACHE.keys().next().value;
    if (!oldestKey) break;
    const oldest = RANGE_CHUNK_CACHE.get(oldestKey);
    if (oldest) totalRangeCacheBytes = Math.max(0, totalRangeCacheBytes - oldest.buffer.byteLength);
    RANGE_CHUNK_CACHE.delete(oldestKey);
  }
  RANGE_CHUNK_CACHE.set(rangeKey, { buffer, contentRange, contentType, cachedAt: Date.now() });
  totalRangeCacheBytes += buffer.byteLength;
}

const MAX_TRACKED_PROGRESS_ENTRIES = 200;
const MAX_RESOLVED_UPSTREAM_ENTRIES = 200;

function setDiskDownloadProgress(cacheKey: string, progress: DiskDownloadProgress): void {
  DISK_DOWNLOAD_PROGRESS.delete(cacheKey);
  if (DISK_DOWNLOAD_PROGRESS.size >= MAX_TRACKED_PROGRESS_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of DISK_DOWNLOAD_PROGRESS) {
      if (now - v.updatedAt > DISK_CACHE_TTL_MS || DISK_DOWNLOAD_PROGRESS.size >= MAX_TRACKED_PROGRESS_ENTRIES) {
        DISK_DOWNLOAD_PROGRESS.delete(k);
        if (DISK_DOWNLOAD_PROGRESS.size < MAX_TRACKED_PROGRESS_ENTRIES) break;
      }
    }
  }
  DISK_DOWNLOAD_PROGRESS.set(cacheKey, progress);
}

function setResolvedUpstream(cacheKey: string, entry: ResolvedUpstreamEntry): void {
  RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
  if (RESOLVED_UPSTREAM_CACHE.size >= MAX_RESOLVED_UPSTREAM_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of RESOLVED_UPSTREAM_CACHE) {
      if (now - v.resolvedAt > RESOLVED_UPSTREAM_TTL_MS || RESOLVED_UPSTREAM_CACHE.size >= MAX_RESOLVED_UPSTREAM_ENTRIES) {
        RESOLVED_UPSTREAM_CACHE.delete(k);
        if (RESOLVED_UPSTREAM_CACHE.size < MAX_RESOLVED_UPSTREAM_ENTRIES) break;
      }
    }
  }
  RESOLVED_UPSTREAM_CACHE.set(cacheKey, entry);
}

function getResolvedUpstream(cacheKey: string): ResolvedUpstreamEntry | null {
  const entry = RESOLVED_UPSTREAM_CACHE.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.resolvedAt > RESOLVED_UPSTREAM_TTL_MS) {
    RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
    return null;
  }
  return entry;
}

function isHostOrSubdomain(hostname: string, domain: string): boolean {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const d = String(domain || '').toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

function isActiveScriptableContentType(contentType: string): boolean {
  const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
  return (
    ct === 'text/html' ||
    ct === 'application/xhtml+xml' ||
    ct === 'image/svg+xml' ||
    ct === 'text/xml' ||
    ct === 'application/xml' ||
    ct === 'text/javascript' ||
    ct === 'application/javascript' ||
    ct === 'application/ecmascript'
  );
}

function applyProxySandboxHeaderIfNeeded(res: Response, contentType: string): void {
  if (isActiveScriptableContentType(contentType)) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  }
}

function parseByteRange(rangeHeader: string, total: number): { start: number; end: number } | 'unsatisfiable' | null {
  if (total <= 0) return 'unsatisfiable';
  const m = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
  if (!m) return null;
  const startRaw = m[1];
  const endRaw = m[2];
  if (!startRaw && !endRaw) return null;
  if (!startRaw && endRaw) {
    const suffixLen = Number(endRaw);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    const start = Math.max(0, total - suffixLen);
    return { start, end: total - 1 };
  }
  const start = Number(startRaw);
  const end = endRaw ? Math.min(total - 1, Number(endRaw)) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
    return 'unsatisfiable';
  }
  return { start, end };
}

function ensureDiskCacheDir(): void {
  try {
    if (!fs.existsSync(DISK_CACHE_DIR)) {
      fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
    }
  } catch {
    // Ignore disk cache init errors
  }
}

function hashCacheKey(cacheKey: string): string {
  return crypto.createHash('sha1').update(cacheKey).digest('hex');
}

function removeDiskCacheEntry(cacheKey: string, preserveFilePath?: string): void {
  const existing = DISK_CACHE_INDEX.get(cacheKey);
  if (!existing) return;
  DISK_CACHE_INDEX.delete(cacheKey);
  totalDiskCacheBytes = Math.max(0, totalDiskCacheBytes - existing.size);
  if (preserveFilePath && existing.filePath === preserveFilePath) {
    return;
  }
  try {
    if (fs.existsSync(existing.filePath)) fs.unlinkSync(existing.filePath);
  } catch {
    // ignore unlink error
  }
}

function getDiskCachedMedia(cacheKey: string): DiskCacheEntry | null {
  const entry = DISK_CACHE_INDEX.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > DISK_CACHE_TTL_MS || !fs.existsSync(entry.filePath)) {
    removeDiskCacheEntry(cacheKey);
    return null;
  }
  DISK_CACHE_INDEX.delete(cacheKey);
  DISK_CACHE_INDEX.set(cacheKey, entry);
  return entry;
}

function registerDiskCacheFile(cacheKey: string, filePath: string, size: number, contentType: string): void {
  if (size <= 0 || size > MAX_DISK_SINGLE_BYTES) {
    try { fs.unlinkSync(filePath); } catch {}
    return;
  }
  // Preserve filePath if the caller just atomically renamed a refreshed temp file onto the same path
  removeDiskCacheEntry(cacheKey, filePath);
  while (totalDiskCacheBytes + size > MAX_DISK_TOTAL_BYTES && DISK_CACHE_INDEX.size > 0) {
    const oldestKey = DISK_CACHE_INDEX.keys().next().value;
    if (!oldestKey) break;
    removeDiskCacheEntry(oldestKey, filePath);
  }
  DISK_CACHE_INDEX.set(cacheKey, { filePath, size, contentType, cachedAt: Date.now() });
  totalDiskCacheBytes += size;
}

function serveDiskCacheEntry(
  entry: DiskCacheEntry,
  req: Request,
  res: Response,
  kind: string,
  isHead: boolean,
  rangeHeader?: string,
  downloadDisposition?: string
): void {
  const total = entry.size;
  res.setHeader('Content-Type', entry.contentType);
  res.setHeader('Content-Disposition', downloadDisposition || 'inline');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  applyProxySandboxHeaderIfNeeded(res, entry.contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', kind === 'image' ? 'public, max-age=3600' : 'private, max-age=1800');
  res.setHeader('X-RP-Cache', 'DISK-HIT');

  if (rangeHeader) {
    const parsedRange = parseByteRange(rangeHeader, total);
    if (parsedRange === 'unsatisfiable') {
      res.status(416);
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    if (parsedRange) {
      const { start, end } = parsedRange;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      if (isHead) {
        res.end();
        return;
      }
      const rs = fs.createReadStream(entry.filePath, { start, end });
      rs.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      res.on('close', () => rs.destroy());
      rs.pipe(res);
      return;
    }
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  if (isHead) {
    res.end();
    return;
  }
  const rs = fs.createReadStream(entry.filePath);
  rs.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  res.on('close', () => rs.destroy());
  rs.pipe(res);
}

function isPrivateIpv4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpAddress(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    return isPrivateIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 in dotted form (e.g., ::ffff:127.0.0.1)
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
      // IPv4-mapped IPv6 in hex-pair form (e.g., ::ffff:7f00:1)
      const hexPair = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexPair) {
        const hi = parseInt(hexPair[1], 16);
        const lo = parseInt(hexPair[2], 16);
        const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpv4(dotted);
      }
      return true;
    }
    if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // link-local fe80::/10
    if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true; // unique-local fc00::/7
    if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // multicast ff00::/8
    return false;
  }
  return false;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === 'metadata' ||
    h === 'metadata.google.internal' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  // Reject obfuscated single-integer, hex, octal, or shorthand IPv4 hostnames
  if (
    /^\d+$/.test(h) ||
    /^0x[0-9a-f]+$/.test(h) ||
    /^0[0-7]+(\.[0-7]+){1,3}$/.test(h) ||
    /^\d+\.\d+(\.\d+)?$/.test(h)
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isPrivateIpAddress(h);
  }
  return false;
}

async function assertPublicReachableUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Blocked invalid target URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS URLs are permitted.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isPrivateOrBlockedHost(host)) {
    throw new Error('Target host is not permitted.');
  }
  if (!net.isIP(host)) {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      throw new Error('Unable to resolve target host.');
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        throw new Error('Target resolved to a restricted network address.');
      }
    }
  }
  return parsed;
}

function buildDriveCandidateUrls(driveId: string, kind: string, isDownloadMode = false): string[] {
  const encId = encodeURIComponent(driveId);
  if (kind === 'image') {
    if (isDownloadMode) {
      return [
        `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
        `https://lh3.googleusercontent.com/d/${encId}=s0`,
        `https://lh3.googleusercontent.com/d/${encId}=s1600`,
        `https://drive.google.com/uc?export=download&confirm=t&id=${encId}`,
      ];
    }
    return [
      `https://lh3.googleusercontent.com/d/${encId}=s1600`,
      `https://lh3.googleusercontent.com/d/${encId}=s0`,
      `https://drive.usercontent.google.com/download?id=${encId}&export=view`,
      `https://drive.google.com/uc?export=view&id=${encId}`,
    ];
  }
  if (kind === 'doc') {
    return [
      `https://docs.google.com/document/d/${encId}/export?format=pdf`,
      `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
    ];
  }
  if (kind === 'slides') {
    return [
      `https://docs.google.com/presentation/d/${encId}/export/pdf`,
      `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
    ];
  }
  if (kind === 'sheets') {
    return [
      `https://docs.google.com/spreadsheets/d/${encId}/export?format=pdf`,
      `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
    ];
  }
  return [
    `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&confirm=t&id=${encId}`,
    `https://docs.google.com/uc?export=download&id=${encId}`,
  ];
}

function sniffContentTypeFromBuffer(buf: Buffer): string | null {
  if (!buf || buf.byteLength < 4) return null;
  const lim = Math.min(buf.byteLength - 4, 1024);
  for (let i = 0; i <= lim; i++) {
    if (buf[i] === 0x25 && buf[i + 1] === 0x50 && buf[i + 2] === 0x44 && buf[i + 3] === 0x46) {
      return 'application/pdf';
    }
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf.byteLength >= 12) {
    if (buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'image/webp';
    if (buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45) return 'audio/wav';
  }
  if ((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return 'audio/mpeg';
  }
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return 'audio/ogg';
  if (buf.byteLength >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    return 'video/mp4';
  }
  const headStr = buf.subarray(0, Math.min(buf.byteLength, 256)).toString('utf8').trimStart().toLowerCase();
  if (headStr.startsWith('<svg') || (headStr.startsWith('<?xml') && headStr.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

const INFLIGHT_DISK_DOWNLOADS = new Map<string, Promise<DiskCacheEntry | null>>();

function extractDriveConfirmUrlFromHtml(html: string, driveId: string): string | null {
  const formMatch = html.match(/<form[^>]+id=["']download-form["'][^>]*>([\s\S]*?)<\/form>/i);
  if (formMatch) {
    const fullFormTag = formMatch[0];
    const actionAttr = fullFormTag.match(/action=["']([^"']+)["']/i);
    const base = actionAttr && actionAttr[1]
      ? actionAttr[1].replace(/&amp;/g, '&')
      : 'https://drive.usercontent.google.com/download';
    const resolvedBase = base.startsWith('/') ? `https://drive.google.com${base}` : base;
    try {
      const u = new URL(resolvedBase);
      const inputTagRe = /<input\b[^>]*>/gi;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = inputTagRe.exec(formMatch[1])) !== null) {
        const tag = tagMatch[0];
        const nameAttr = tag.match(/\bname=["']([^"']+)["']/i);
        const valAttr = tag.match(/\bvalue=["']([^"']*)["']/i);
        if (nameAttr && nameAttr[1]) {
          u.searchParams.set(nameAttr[1], (valAttr ? valAttr[1] : '').replace(/&amp;/g, '&'));
        }
      }
      if (!u.searchParams.get('id')) u.searchParams.set('id', driveId);
      if (!u.searchParams.get('export')) u.searchParams.set('export', 'download');
      if (!u.searchParams.get('confirm')) u.searchParams.set('confirm', 't');
      return u.toString();
    } catch {
      // fall through
    }
  }

  const linkMatch = html.match(/id=["']uc-download-link["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/href=["']([^"']*confirm=[^"']+)["']/i);
  if (linkMatch && linkMatch[1]) {
    const rawHref = linkMatch[1].replace(/&amp;/g, '&');
    try {
      return rawHref.startsWith('http') ? rawHref : new URL(rawHref, 'https://drive.google.com').toString();
    } catch {
      // fall through
    }
  }

  const actionMatch = html.match(/action="(https:\/\/drive\.usercontent\.google\.com\/download[^"]*)"/i);
  const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
  const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i) || html.match(/confirm=([0-9A-Za-z_-]+)/i);
  const atMatch = html.match(/name="at"\s+value="([^"]+)"/i);

  const base = actionMatch && actionMatch[1]
    ? actionMatch[1].replace(/&amp;/g, '&')
    : 'https://drive.usercontent.google.com/download';
  const u = new URL(base);
  u.searchParams.set('id', driveId);
  u.searchParams.set('export', 'download');
  u.searchParams.set('confirm', (confirmMatch && confirmMatch[1]) ? confirmMatch[1] : 't');
  if (uuidMatch && uuidMatch[1]) u.searchParams.set('uuid', uuidMatch[1]);
  if (atMatch && atMatch[1]) u.searchParams.set('at', atMatch[1]);
  return u.toString();
}

function extractCookieHeader(resp: globalThis.Response): string {
  try {
    const headersAny = resp.headers as unknown as { getSetCookie?: () => string[] };
    const list = typeof headersAny.getSetCookie === 'function'
      ? headersAny.getSetCookie()
      : (resp.headers.get('set-cookie') ? [String(resp.headers.get('set-cookie'))] : []);
    return list
      .map((c) => String(c || '').split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  } catch {
    return '';
  }
}

function isGoogleDownloadHost(hostname: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return h === 'google.com' || h.endsWith('.google.com') || h.endsWith('.googleusercontent.com');
}

async function fetchAnonymously(
  targetUrl: string,
  rangeHeader?: string,
  signal?: AbortSignal,
  cookieHeader?: string
): Promise<globalThis.Response> {
  const maxRedirects = 8;
  let currentUrl = targetUrl;
  let currentCookies = cookieHeader || '';
  let prevHost = '';

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = await assertPublicReachableUrl(currentUrl);
    const curHost = parsed.hostname.toLowerCase();
    // Only carry cookies on the initial request or across same-origin / Google Drive download hops
    if (hop > 0 && currentCookies) {
      const sameOrigin = curHost === prevHost;
      const bothGoogle = isGoogleDownloadHost(prevHost) && isGoogleDownloadHost(curHost);
      if (!sameOrigin && !bothGoogle) {
        currentCookies = '';
      }
    }
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: '*/*',
      'Accept-Language': 'en-US,en;q=0.9',
    };
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }
    if (currentCookies) {
      headers.Cookie = currentCookies;
    }

    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      referrerPolicy: 'no-referrer',
      signal,
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) return resp;
      const hopCookies = extractCookieHeader(resp);
      if (hopCookies) {
        currentCookies = currentCookies ? `${currentCookies}; ${hopCookies}` : hopCookies;
      }
      try { await resp.body?.cancel(); } catch {}
      prevHost = curHost;
      currentUrl = new URL(location, parsed).toString();
      continue;
    }
    return resp;
  }
  throw new Error('Too many redirects while fetching remote media.');
}

function inferContentType(upstreamType: string | null, kind: string, targetUrl: string): string {
  const ct = (upstreamType || '').split(';')[0].trim().toLowerCase();
  if (ct && ct !== 'application/octet-stream' && ct !== 'binary/octet-stream' && ct !== 'text/plain') {
    return ct;
  }
  const lowUrl = String(targetUrl || '').toLowerCase();
  if (/\.png(\?|$)/i.test(lowUrl)) return 'image/png';
  if (/\.jpe?g(\?|$)/i.test(lowUrl)) return 'image/jpeg';
  if (/\.webp(\?|$)/i.test(lowUrl)) return 'image/webp';
  if (/\.gif(\?|$)/i.test(lowUrl)) return 'image/gif';
  if (/\.svg(\?|$)/i.test(lowUrl)) return 'image/svg+xml';
  if (/\.docx(\?|$)/i.test(lowUrl)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (/\.doc(\?|$)/i.test(lowUrl)) return 'application/msword';
  if (/\.xlsx(\?|$)/i.test(lowUrl)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (/\.xls(\?|$)/i.test(lowUrl)) return 'application/vnd.ms-excel';
  if (/\.pptx(\?|$)/i.test(lowUrl)) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (/\.ppt(\?|$)/i.test(lowUrl)) return 'application/vnd.ms-powerpoint';
  if (/\.zip(\?|$)/i.test(lowUrl)) return 'application/zip';
  if (/\.json(\?|$)/i.test(lowUrl)) return 'application/json';
  if (/\.csv(\?|$)/i.test(lowUrl)) return 'text/csv; charset=utf-8';
  if (/\.txt(\?|$)/i.test(lowUrl)) return 'text/plain; charset=utf-8';
  if (kind === 'pdf' || kind === 'doc' || kind === 'slides' || kind === 'sheets' || /\.pdf(\?|$)/i.test(lowUrl)) {
    return 'application/pdf';
  }
  if (kind === 'image') return 'image/jpeg';
  if (kind === 'audio') {
    if (/\.wav(\?|$)/i.test(lowUrl)) return 'audio/wav';
    if (/\.ogg(\?|$)/i.test(lowUrl)) return 'audio/ogg';
    if (/\.m4a(\?|$)/i.test(lowUrl)) return 'audio/mp4';
    return 'audio/mpeg';
  }
  if (kind === 'video') {
    if (/\.webm(\?|$)/i.test(lowUrl)) return 'video/webm';
    return 'video/mp4';
  }
  return ct || 'application/octet-stream';
}

function buildSafeAttachmentHeader(rawName: string, contentType: string, kind = ''): string {
  const cleanedRaw = String(rawName || 'RP_Skill_Material')
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120) || 'RP_Skill_Material';
  // Never allow a PDF/media download to end with .html or .htm
  const cleaned = cleanedRaw.replace(/\.(html?|shtml)$/i, '') || 'RP_Skill_Material';
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(cleaned);
  let ext = '';
  if (!hasExt) {
    const ct = String(contentType || '').toLowerCase();
    const k = String(kind || '').toLowerCase();
    if (ct.includes('pdf') || k === 'pdf' || k === 'doc' || k === 'slides' || k === 'sheets') ext = '.pdf';
    else if (ct.includes('png')) ext = '.png';
    else if (ct.includes('webp')) ext = '.webp';
    else if (ct.includes('gif')) ext = '.gif';
    else if (ct.includes('svg')) ext = '.svg';
    else if (ct.includes('image/') || k === 'image') ext = '.jpg';
    else if (ct.includes('audio/wav')) ext = '.wav';
    else if (ct.includes('audio/ogg')) ext = '.ogg';
    else if (ct.includes('audio/') || k === 'audio') ext = '.mp3';
    else if (ct.includes('video/') || k === 'video') ext = '.mp4';
    else if (ct.includes('wordprocessingml')) ext = '.docx';
    else if (ct.includes('spreadsheetml')) ext = '.xlsx';
    else if (ct.includes('presentationml')) ext = '.pptx';
    else if (ct.includes('zip')) ext = '.zip';
    else if (ct.includes('json')) ext = '.json';
    else if (ct.includes('text/plain')) ext = '.txt';
  }
  const finalName = `${cleaned}${ext}`;
  return `attachment; filename="${finalName}"; filename*=UTF-8''${encodeURIComponent(finalName)}`;
}

function looksLikeHtmlPrefix(buf: Buffer): boolean {
  const head = buf.subarray(0, Math.min(buf.byteLength, 256)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<head') || head.startsWith('<script');
}

async function handleMediaProxy(req: Request, res: Response): Promise<void> {
  if (!isAuthorizedMediaProxyRequest(req)) {
    res.status(403).json({ error: 'Direct external media proxy requests are not permitted.' });
    return;
  }
  const isDownloadMode = String(req.query.download || '') === '1' || String(req.query.download || '').toLowerCase() === 'true';
  const requestedFilename = String(req.query.filename || '').trim();
  const fetchMode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
  const fetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  if (!isDownloadMode && fetchMode === 'navigate' && fetchDest === 'document') {
    res.status(403).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Protected Portal Material</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center;">
  <div style="max-width:420px;background:#1e293b;border:1px solid #334155;border-radius:14px;padding:24px;">
    <h2 style="margin:0 0 8px 0;font-size:18px;">Protected Study Material</h2>
    <p style="margin:0;font-size:13.5px;color:#cbd5e1;line-height:1.6;">Direct opening in a new browser tab is disabled. Please view this material inside the portal viewer.</p>
  </div>
</body>
</html>`);
    return;
  }

  const rawDriveId = String(req.query.driveId || '').trim();
  const rawUrl = String(req.query.url || '').trim();
  const kind = String(req.query.kind || 'file').trim().toLowerCase();
  const rangeHeader = !isDownloadMode && typeof req.headers.range === 'string' ? req.headers.range : undefined;

  const candidateUrls: string[] = [];
  let effectiveDriveId = '';

  if (rawDriveId) {
    if (!DRIVE_ID_RE.test(rawDriveId)) {
      res.status(400).json({ error: 'Invalid driveId parameter' });
      return;
    }
    effectiveDriveId = rawDriveId;
    candidateUrls.push(...buildDriveCandidateUrls(rawDriveId, kind, isDownloadMode));
  } else if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid url parameter' });
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Unsupported URL protocol' });
      return;
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) {
      res.status(403).json({ error: 'Blocked host' });
      return;
    }
    if (
      isHostOrSubdomain(parsed.hostname, 'drive.google.com') ||
      isHostOrSubdomain(parsed.hostname, 'docs.google.com') ||
      isHostOrSubdomain(parsed.hostname, 'googleusercontent.com')
    ) {
      const idMatch = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      if (idMatch && idMatch[1] && DRIVE_ID_RE.test(idMatch[1])) {
        effectiveDriveId = idMatch[1];
        let inferredKind = kind;
        if (isHostOrSubdomain(parsed.hostname, 'docs.google.com')) {
          if (parsed.pathname.startsWith('/document/')) inferredKind = 'doc';
          else if (parsed.pathname.startsWith('/presentation/')) inferredKind = 'slides';
          else if (parsed.pathname.startsWith('/spreadsheets/')) inferredKind = 'sheets';
        }
        candidateUrls.push(...buildDriveCandidateUrls(idMatch[1], inferredKind, isDownloadMode));
      } else {
        candidateUrls.push(parsed.toString());
      }
    } else {
      let normalized = parsed.toString();
      const hostLower = parsed.hostname.toLowerCase();
      if (hostLower === 'github.com' || hostLower === 'www.github.com') {
        const ghPathMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
        if (ghPathMatch) {
          normalized = `https://raw.githubusercontent.com/${ghPathMatch[1]}/${ghPathMatch[2]}/${ghPathMatch[3]}`;
        }
      } else if (isHostOrSubdomain(hostLower, 'dropbox.com')) {
        parsed.searchParams.set('dl', '1');
        normalized = parsed.toString();
      }
      candidateUrls.push(normalized);
    }
  } else {
    res.status(400).json({ error: 'Missing driveId or url parameter' });
    return;
  }

  const isHead = req.method === 'HEAD';
  const isPdfLike = kind === 'pdf' || kind === 'doc' || kind === 'slides' || kind === 'sheets';
  const isStreamCacheable = isPdfLike || kind === 'audio';
  const isStatusPoll = String(req.query.status || '') === '1';
  const isPrepareMode = String(req.query.prepare || '') === '1';
  const isRangeProbe = String(req.headers['x-rp-range-probe'] || '') === '1' || isPrepareMode;
  const cacheKey = (isStreamCacheable || kind === 'image')
    ? `${kind === 'image' && isDownloadMode ? 'image-dl' : kind}::${effectiveDriveId || rawUrl}`
    : '';

  if (isStatusPoll && cacheKey) {
    const memHit = getCachedMedia(cacheKey);
    if (memHit) {
      res.json({ status: 'ready', cached: true, receivedBytes: memHit.buffer.byteLength, totalBytes: memHit.buffer.byteLength, supportsRange: true });
      return;
    }
    const diskHit = getDiskCachedMedia(cacheKey);
    if (diskHit) {
      res.json({ status: 'ready', cached: true, receivedBytes: diskHit.size, totalBytes: diskHit.size, supportsRange: true });
      return;
    }
    const prog = DISK_DOWNLOAD_PROGRESS.get(cacheKey);
    if (prog) {
      res.json({ status: prog.status, cached: prog.status === 'ready', receivedBytes: prog.receivedBytes, totalBytes: prog.totalBytes, error: prog.error || '' });
      return;
    }
    res.json({ status: 'idle', cached: false, receivedBytes: 0, totalBytes: 0 });
    return;
  }

  // 1. Check in-memory fast cache (small PDFs <= 8MB & images)
  if (cacheKey) {
    const hit = getCachedMedia(cacheKey);
    if (hit) {
      const total = hit.buffer.byteLength;
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('Content-Disposition', isDownloadMode ? buildSafeAttachmentHeader(requestedFilename, hit.contentType, kind) : 'inline');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      applyProxySandboxHeaderIfNeeded(res, hit.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', kind === 'image' ? 'public, max-age=3600, stale-while-revalidate=86400' : 'private, max-age=1800');
      res.setHeader('X-RP-Cache', 'MEM-HIT');
      if (rangeHeader) {
        const parsedRange = parseByteRange(rangeHeader, total);
        if (parsedRange === 'unsatisfiable') {
          res.status(416);
          res.setHeader('Content-Range', `bytes */${total}`);
          res.end();
          return;
        }
        if (parsedRange) {
          const { start, end } = parsedRange;
          const slice = hit.buffer.subarray(start, end + 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(slice.byteLength));
          res.end(isHead ? undefined : slice);
          return;
        }
      }
      res.status(200);
      res.setHeader('Content-Length', String(total));
      res.end(isHead ? undefined : hit.buffer);
      return;
    }

    // 2. Check temp disk cache (large PDFs up to 550MB: instant HTTP 206 byte ranges!)
    const diskHit = getDiskCachedMedia(cacheKey);
    if (diskHit) {
      serveDiskCacheEntry(
        diskHit,
        req,
        res,
        kind,
        isHead,
        rangeHeader,
        isDownloadMode ? buildSafeAttachmentHeader(requestedFilename, diskHit.contentType, kind) : undefined
      );
      return;
    }

    // 3. Check hot 256KB Range chunk cache (instant XRef / Page-1 / Audio seek chunks!)
    if (isStreamCacheable && rangeHeader && !isHead) {
      const rangeKey = `${cacheKey}::${rangeHeader.trim().toLowerCase()}`;
      const chunkHit = getCachedRangeChunk(rangeKey);
      if (chunkHit) {
        res.status(206);
        res.setHeader('Content-Type', chunkHit.contentType);
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', chunkHit.contentRange);
        res.setHeader('Content-Length', String(chunkHit.buffer.byteLength));
        res.setHeader('Cache-Control', 'private, max-age=1800');
        res.setHeader('X-RP-Cache', 'RANGE-HIT');
        res.end(chunkHit.buffer);
        return;
      }
    }

    // 4. Direct confirmed HTTP 206 byte-range pass-through for already-resolved PDFs & Audio tracks
    if (isStreamCacheable && rangeHeader && !isHead) {
      const resolved = getResolvedUpstream(cacheKey);
      if (resolved && resolved.supportsRange) {
        const rangeCtrl = new AbortController();
        const rangeTimer = setTimeout(() => rangeCtrl.abort(), 55000);
        try {
          const rResp = await fetchAnonymously(resolved.resolvedUrl, rangeHeader, rangeCtrl.signal, resolved.cookies);
          clearTimeout(rangeTimer);
          const rCt = String(rResp.headers.get('content-type') || '').toLowerCase();
          if (rResp.status === 206 && !rCt.includes('text/html') && rResp.body) {
            const cr = rResp.headers.get('content-range') || '';
            const rLen = Number(rResp.headers.get('content-length') || 0);
            const ct = resolved.contentType || inferContentType(rResp.headers.get('content-type'), kind, resolved.resolvedUrl);
            const rEnc = String(rResp.headers.get('content-encoding') || '').toLowerCase();
            const expectedChunkBytes = extractExpectedRangeChunkBytes(cr, rLen);
            const isSmallChunk = rLen > 0 && rLen <= MAX_RANGE_CHUNK_BYTES;
            if (isSmallChunk) {
              const ab = await rResp.arrayBuffer();
              const buf = Buffer.from(ab);
              if (!isCompleteUpstreamPayload(buf.byteLength, expectedChunkBytes, rEnc)) {
                RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
                res.status(502).json({ error: 'Upstream range chunk arrived truncated.', reason: 'truncated_range' });
                return;
              }
              if (!looksLikeHtmlPrefix(buf)) {
                if (cr && buf.byteLength <= MAX_RANGE_CHUNK_BYTES) {
                  putCachedRangeChunk(`${cacheKey}::${rangeHeader.trim().toLowerCase()}`, buf, cr, ct);
                }
                res.status(206);
                res.setHeader('Content-Type', ct);
                res.setHeader('Content-Disposition', 'inline');
                res.setHeader('Referrer-Policy', 'no-referrer');
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
                res.setHeader('Accept-Ranges', 'bytes');
                if (cr) res.setHeader('Content-Range', cr);
                res.setHeader('Content-Length', String(buf.byteLength));
                res.setHeader('Cache-Control', 'private, max-age=1800');
                res.setHeader('X-RP-Cache', 'RANGE-PROXY');
                res.end(buf);
                return;
              }
            } else {
              // Stream large/open-ended 206 range (e.g. Range: bytes=0- audio stream) immediately chunk-by-chunk
              const rStream = Readable.fromWeb(rResp.body as Parameters<typeof Readable.fromWeb>[0]);
              let hdrSent = false;
              let htmlRejected = false;
              rStream.on('data', (chunk: Buffer) => {
                if (!hdrSent) {
                  if (looksLikeHtmlPrefix(chunk)) {
                    htmlRejected = true;
                    rStream.destroy();
                    RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
                    if (!res.headersSent) {
                      res.status(502).json({ error: 'Upstream returned HTML instead of media.', reason: 'upstream_html' });
                    }
                    return;
                  }
                  hdrSent = true;
                  const finalRangeCt = sniffContentTypeFromBuffer(chunk) || ct;
                  res.status(206);
                  res.setHeader('Content-Type', finalRangeCt);
                  res.setHeader('Content-Disposition', 'inline');
                  res.setHeader('Referrer-Policy', 'no-referrer');
                  res.setHeader('X-Content-Type-Options', 'nosniff');
                  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
                  res.setHeader('Accept-Ranges', 'bytes');
                  if (cr) res.setHeader('Content-Range', cr);
                  if (rLen > 0) res.setHeader('Content-Length', String(rLen));
                  res.setHeader('Cache-Control', 'private, max-age=1800');
                  res.setHeader('X-RP-Cache', 'RANGE-STREAM');
                }
                if (!res.writableEnded && !res.destroyed) {
                  if (!res.write(chunk)) {
                    rStream.pause();
                    res.once('drain', () => {
                      if (!rStream.destroyed) rStream.resume();
                    });
                  }
                }
              });
              rStream.on('end', () => {
                if (!htmlRejected && !res.writableEnded) res.end();
              });
              rStream.on('error', () => {
                if (!res.headersSent) res.status(502).end();
                else if (!res.writableEnded) res.end();
              });
              req.on('close', () => {
                if (!res.writableEnded) rStream.destroy();
              });
              return;
            }
          }
          // Confirmed token expired or returned HTML -> clear cached URL and re-resolve below
          RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
        } catch {
          clearTimeout(rangeTimer);
          RESOLVED_UPSTREAM_CACHE.delete(cacheKey);
        }
      }
    }

    // 5. If another request is already downloading this large PDF/Audio to disk cache:
    const inflight = INFLIGHT_DISK_DOWNLOADS.get(cacheKey);
    if (inflight) {
      if (isRangeProbe) {
        const prog = DISK_DOWNLOAD_PROGRESS.get(cacheKey);
        res.status(202).json({
          status: 'caching',
          receivedBytes: prog?.receivedBytes || 0,
          totalBytes: prog?.totalBytes || 0,
          message: 'Preparing large PDF on server for page-by-page viewing...',
        });
        return;
      }
      try {
        const readyEntry = await Promise.race([
          inflight,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), isPdfLike ? 45000 : 12000)),
        ]);
        if (readyEntry && fs.existsSync(readyEntry.filePath)) {
          serveDiskCacheEntry(
            readyEntry,
            req,
            res,
            kind,
            isHead,
            rangeHeader,
            isDownloadMode ? buildSafeAttachmentHeader(requestedFilename, readyEntry.contentType, kind) : undefined,
          );
          return;
        }
      } catch {
        // fall through to fresh upstream attempt
      }
    }
  }

  // Allow Range requests upstream so large PDFs (10MB - 400MB+) resolve confirmed Drive URLs and stream 206 byte ranges!
  const upstreamRangeHeader = rangeHeader;

  let finalResp: globalThis.Response | null = null;
  let finalUrl = candidateUrls[0] || '';
  let finalCookies = '';
  let sawDrivePrivateHtml = false;
  let sawDriveQuotaHtml = false;

  for (const candidate of candidateUrls) {
    const reqCtrl = new AbortController();
    // Generous 25s timeout for large PDFs / Drive virus-scan interstitial resolution, fast 15s for small assets
    const reqTimer = setTimeout(() => reqCtrl.abort(), (isPdfLike || effectiveDriveId) ? 25000 : 15000);
    try {
      // First contact with Range if requested; if strict govt/external servers reject Range (400/403/405/416/500/501), automatically retry without Range!
      let resp = await fetchAnonymously(candidate, upstreamRangeHeader, reqCtrl.signal);
      if (upstreamRangeHeader && !resp.ok && resp.status !== 206 && [400, 403, 405, 416, 500, 501].includes(resp.status)) {
        try { await resp.body?.cancel(); } catch {}
        resp = await fetchAnonymously(candidate, undefined, reqCtrl.signal);
      }
      let activeUrl = resp.url || candidate;
      let activeCookies = extractCookieHeader(resp);
      const cType = String(resp.headers.get('content-type') || '').toLowerCase();

      // Handle Google Drive virus-scan confirmation interstitial HTML (triggered for files >100MB or download links)
      if (resp.ok && cType.includes('text/html') && effectiveDriveId) {
        const htmlText = await resp.text();
        if (/quota exceeded|too many users have viewed or downloaded/i.test(htmlText)) {
          sawDriveQuotaHtml = true;
          clearTimeout(reqTimer);
          continue;
        }
        if (/download-form|confirm=|uc-download-link|virus scan|google drive can't scan|too large for google to scan/i.test(htmlText)) {
          const confirmUrl = extractDriveConfirmUrlFromHtml(htmlText, effectiveDriveId);
          if (confirmUrl) {
            clearTimeout(reqTimer);
            const confirmCtrl = new AbortController();
            const confirmTimer = setTimeout(() => confirmCtrl.abort(), 35000);
            try {
              resp = await fetchAnonymously(confirmUrl, upstreamRangeHeader, confirmCtrl.signal, activeCookies);
              if (upstreamRangeHeader && !resp.ok && resp.status !== 206 && [400, 403, 405, 416, 500, 501].includes(resp.status)) {
                try { await resp.body?.cancel(); } catch {}
                resp = await fetchAnonymously(confirmUrl, undefined, confirmCtrl.signal, activeCookies);
              }
            } finally {
              clearTimeout(confirmTimer);
            }
            activeUrl = resp.url || confirmUrl;
            const moreCookies = extractCookieHeader(resp);
            if (moreCookies) {
              activeCookies = activeCookies ? `${activeCookies}; ${moreCookies}` : moreCookies;
            }
          }
        } else {
          if (/accounts\.google\.com|servicelogin|request access|you need access|sign in/i.test(htmlText)) {
            sawDrivePrivateHtml = true;
          }
          clearTimeout(reqTimer);
          continue;
        }
      }

      clearTimeout(reqTimer);
      const finalCt = String(resp.headers.get('content-type') || '').toLowerCase();
      const rejectHtml = Boolean(effectiveDriveId || isDownloadMode || isPdfLike || kind === 'image' || kind === 'audio' || kind === 'video');
      if ((resp.ok || resp.status === 206) && !(finalCt.includes('text/html') && rejectHtml)) {
        finalResp = resp;
        finalUrl = activeUrl;
        finalCookies = activeCookies;
        break;
      }
      if (finalCt.includes('text/html') && effectiveDriveId) {
        try {
          const sampleHtml = await resp.text();
          if (/quota exceeded|too many users have viewed or downloaded/i.test(sampleHtml)) {
            sawDriveQuotaHtml = true;
          } else if (/accounts\.google\.com|servicelogin|request access|you need access|sign in/i.test(sampleHtml)) {
            sawDrivePrivateHtml = true;
          }
        } catch {}
      }
    } catch {
      clearTimeout(reqTimer);
      // Try next candidate
    }
  }

  if (!finalResp || !finalResp.body) {
    if (sawDriveQuotaHtml) {
      res.status(429).json({
        error: 'Cloud storage download quota exceeded for this large file. Please try again shortly or upload a fresh copy.',
        reason: 'drive_quota',
      });
      return;
    }
    if (sawDrivePrivateHtml) {
      res.status(403).json({
        error: 'This media file is private or restricted. Please update its sharing permission to public view.',
        reason: 'drive_private',
      });
      return;
    }
    res.status(502).json({
      error: 'Unable to stream protected media from upstream source.',
      reason: 'upstream_failed',
    });
    return;
  }

  const contentType = inferContentType(finalResp.headers.get('content-type'), kind, finalUrl);
  const contentLength = finalResp.headers.get('content-length');
  const contentRangeHeader = finalResp.headers.get('content-range') || '';
  const parsedLen = contentLength ? Number(contentLength) : 0;
  let totalSizeFromRange = 0;
  const crMatch = contentRangeHeader.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (crMatch && crMatch[1]) {
    totalSizeFromRange = Number(crMatch[1]) || 0;
  }
  const upstreamAcceptRanges = String(finalResp.headers.get('accept-ranges') || '').toLowerCase();
  const upstreamActuallySupportsRange =
    finalResp.status === 206 || upstreamAcceptRanges === 'bytes';

  // If upstream honored our Range request (HTTP 206), save the confirmed URL + cookies so future PDF & Audio byte-range seeks stream instantaneously!
  if (cacheKey && isStreamCacheable && finalResp.status === 206 && !isHead && (parsedLen > 0 && parsedLen <= MAX_RANGE_CHUNK_BYTES)) {
    try {
      const ab = await finalResp.arrayBuffer();
      const buf = Buffer.from(ab);
      const initRangeEnc = String(finalResp.headers.get('content-encoding') || '').toLowerCase();
      const expectedInitBytes = extractExpectedRangeChunkBytes(contentRangeHeader, parsedLen);
      if (!isCompleteUpstreamPayload(buf.byteLength, expectedInitBytes, initRangeEnc)) {
        res.status(502).json({
          error: 'Upstream range response arrived truncated. Please retry.',
          reason: 'truncated_range',
        });
        return;
      }
      if (looksLikeHtmlPrefix(buf)) {
        res.status(502).json({
          error: 'Upstream returned an HTML page instead of the requested media file. Check that the link is public.',
          reason: 'upstream_html',
        });
        return;
      }
      setResolvedUpstream(cacheKey, {
        resolvedUrl: finalUrl,
        cookies: finalCookies,
        totalSize: totalSizeFromRange || buf.byteLength,
        contentType,
        supportsRange: true,
        resolvedAt: Date.now(),
      });
      if (rangeHeader && contentRangeHeader && buf.byteLength <= MAX_RANGE_CHUNK_BYTES) {
        putCachedRangeChunk(`${cacheKey}::${rangeHeader.trim().toLowerCase()}`, buf, contentRangeHeader, contentType);
      }
      res.status(206);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Accept-Ranges', 'bytes');
      if (contentRangeHeader) res.setHeader('Content-Range', contentRangeHeader);
      res.setHeader('Content-Length', String(buf.byteLength));
      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.setHeader('X-RP-Cache', 'RANGE-INIT');
      // Fast background disk warm for 15–100 MB PDFs only; larger PDFs (100–400 MB+) stream directly via HTTP 206 byte ranges without starving upstream bandwidth
      if (isPdfLike && totalSizeFromRange > 15 * 1024 * 1024 && totalSizeFromRange <= 100 * 1024 * 1024 && totalSizeFromRange <= MAX_DISK_SINGLE_BYTES && !DISK_CACHE_INDEX.has(cacheKey) && !INFLIGHT_DISK_DOWNLOADS.has(cacheKey)) {
        const warmUrl = finalUrl;
        const warmCookies = finalCookies;
        const warmTotal = totalSizeFromRange;
        const warmCt = contentType;
        ensureDiskCacheDir();
        const keyHash = hashCacheKey(cacheKey);
        const warmTmpPath = path.join(DISK_CACHE_DIR, `${keyHash}-${Date.now()}-warm.part`);
        const warmFinalPath = path.join(DISK_CACHE_DIR, `${keyHash}.bin`);
        const warmPromise = (async (): Promise<DiskCacheEntry | null> => {
          let ws: fs.WriteStream | null = null;
          let warmStallTimer: ReturnType<typeof setTimeout> | null = null;
          try {
            const warmCtrl = new AbortController();
            const armWarmStallTimer = () => {
              if (warmStallTimer) clearTimeout(warmStallTimer);
              warmStallTimer = setTimeout(() => {
                try { warmCtrl.abort(); } catch {}
              }, 60000);
            };
            armWarmStallTimer();
            const wResp = await fetchAnonymously(warmUrl, undefined, warmCtrl.signal, warmCookies);
            if (warmStallTimer) clearTimeout(warmStallTimer);
            if (!wResp.ok || !wResp.body) return null;
            const wEnc = String(wResp.headers.get('content-encoding') || '').toLowerCase();
            const wLen = Number(wResp.headers.get('content-length') || 0) || warmTotal;
            ws = fs.createWriteStream(warmTmpPath);
            let written = 0;
            let checked = false;
            const wStream = Readable.fromWeb(wResp.body as Parameters<typeof Readable.fromWeb>[0]);
            armWarmStallTimer();
            for await (const chunk of wStream) {
              armWarmStallTimer();
              const b = chunk as Buffer;
              if (!checked) {
                checked = true;
                if (looksLikeHtmlPrefix(b)) {
                  ws.destroy();
                  try { if (fs.existsSync(warmTmpPath)) fs.unlinkSync(warmTmpPath); } catch {}
                  return null;
                }
              }
              written += b.byteLength;
              if (written > MAX_DISK_SINGLE_BYTES) {
                ws.destroy();
                try { if (fs.existsSync(warmTmpPath)) fs.unlinkSync(warmTmpPath); } catch {}
                return null;
              }
              if (!ws.write(b)) {
                await new Promise<void>((resDrain) => ws?.once('drain', () => resDrain()));
              }
            }
            if (warmStallTimer) {
              clearTimeout(warmStallTimer);
              warmStallTimer = null;
            }
            await new Promise<void>((resEnd) => ws?.end(() => resEnd()));
            if (!isCompleteUpstreamPayload(written, wLen, wEnc)) {
              try { if (fs.existsSync(warmTmpPath)) fs.unlinkSync(warmTmpPath); } catch {}
              return null;
            }
            if (written > 64 && fs.existsSync(warmTmpPath)) {
              fs.renameSync(warmTmpPath, warmFinalPath);
              registerDiskCacheFile(cacheKey, warmFinalPath, written, warmCt);
              setDiskDownloadProgress(cacheKey, { receivedBytes: written, totalBytes: written, status: 'ready', updatedAt: Date.now() });
              return DISK_CACHE_INDEX.get(cacheKey) || null;
            }
          } catch {
            try { ws?.destroy(); } catch {}
            try { if (fs.existsSync(warmTmpPath)) fs.unlinkSync(warmTmpPath); } catch {}
          } finally {
            if (warmStallTimer) clearTimeout(warmStallTimer);
            INFLIGHT_DISK_DOWNLOADS.delete(cacheKey);
          }
          return null;
        })();
        INFLIGHT_DISK_DOWNLOADS.set(cacheKey, warmPromise);
      }
      res.end(buf);
      return;
    } catch {
      if (!res.headersSent) res.status(502).end();
      return;
    }
  } else if (cacheKey && isStreamCacheable && finalResp.status === 206 && !isHead) {
    // Open-ended or large 206 range: cache upstream resolution and fall through to chunked streaming below!
    setResolvedUpstream(cacheKey, {
      resolvedUrl: finalUrl,
      cookies: finalCookies,
      totalSize: totalSizeFromRange || parsedLen,
      contentType,
      supportsRange: true,
      resolvedAt: Date.now(),
    });
  }

  // If this was a Range probe or explicit ?prepare=1 for a large or chunked PDF and upstream returned 200 OK instead of 206:
  // Download cleanly to /tmp disk cache (up to 550MB) in background and return 202 so the client shows live MB progress and streams HTTP 206 page-by-page without triggering browser downloads.
  const shouldTriggerBgDiskCache = Boolean(
    cacheKey &&
    isPdfLike &&
    !isHead &&
    !isDownloadMode &&
    finalResp.status === 200 &&
    (isRangeProbe || isPrepareMode) &&
    (parsedLen === 0 || (parsedLen > 25 * 1024 * 1024 && parsedLen <= MAX_DISK_SINGLE_BYTES))
  );
  if (shouldTriggerBgDiskCache) {
    ensureDiskCacheDir();
    const keyHash = hashCacheKey(cacheKey);
    const bgTmpPath = path.join(DISK_CACHE_DIR, `${keyHash}-${Date.now()}.part`);
    const bgFinalPath = path.join(DISK_CACHE_DIR, `${keyHash}.bin`);
    setDiskDownloadProgress(cacheKey, {
      receivedBytes: 0,
      totalBytes: parsedLen,
      status: 'downloading',
      updatedAt: Date.now(),
    });
    const bgEnc = String(finalResp.headers.get('content-encoding') || '').toLowerCase();
    const bgStream = Readable.fromWeb(finalResp.body as Parameters<typeof Readable.fromWeb>[0]);
    const bgPromise = new Promise<DiskCacheEntry | null>((resolve) => {
      let ws: fs.WriteStream | null = null;
      let written = 0;
      let checkedFirst = false;
      let failed = false;
      let bgResolvedCt = contentType;
      let bgStallTimer: ReturnType<typeof setTimeout> | null = null;
      const clearBgStallTimer = () => {
        if (bgStallTimer) {
          clearTimeout(bgStallTimer);
          bgStallTimer = null;
        }
      };
      const failBg = (errMsg: string) => {
        if (failed) return;
        failed = true;
        clearBgStallTimer();
        try { ws?.destroy(); } catch {}
        try { bgStream.destroy(); } catch {}
        try { if (fs.existsSync(bgTmpPath)) fs.unlinkSync(bgTmpPath); } catch {}
        setDiskDownloadProgress(cacheKey, { receivedBytes: written, totalBytes: parsedLen, status: 'error', error: errMsg, updatedAt: Date.now() });
        INFLIGHT_DISK_DOWNLOADS.delete(cacheKey);
        resolve(null);
      };
      const armBgStallTimer = () => {
        clearBgStallTimer();
        bgStallTimer = setTimeout(() => {
          failBg('Upstream PDF download stalled cleanly.');
        }, 60000);
      };
      try {
        ws = fs.createWriteStream(bgTmpPath);
        ws.on('error', () => failBg('Server temp storage write failed.'));
      } catch {
        failBg('Server temp storage unavailable.');
        return;
      }
      armBgStallTimer();
      bgStream.on('data', (chunk: Buffer) => {
        if (failed) return;
        armBgStallTimer();
        if (!checkedFirst) {
          checkedFirst = true;
          if (looksLikeHtmlPrefix(chunk)) {
            failBg('Upstream returned an HTML page instead of a PDF file.');
            return;
          }
          bgResolvedCt = sniffContentTypeFromBuffer(chunk) || contentType;
        }
        written += chunk.byteLength;
        if (written > MAX_DISK_SINGLE_BYTES) {
          failBg('PDF exceeds 550 MB server cache limit.');
          return;
        }
        setDiskDownloadProgress(cacheKey, { receivedBytes: written, totalBytes: parsedLen, status: 'downloading', updatedAt: Date.now() });
        if (ws && !ws.write(chunk)) {
          bgStream.pause();
          ws.once('drain', () => {
            if (!bgStream.destroyed) bgStream.resume();
          });
        }
      });
      bgStream.on('end', () => {
        if (failed || !ws) return;
        clearBgStallTimer();
        ws.end(() => {
          try {
            if (!isCompleteUpstreamPayload(written, parsedLen, bgEnc)) {
              failBg('Upstream closed connection prematurely before finishing full PDF download.');
              return;
            }
            if (written > 64 && fs.existsSync(bgTmpPath)) {
              fs.renameSync(bgTmpPath, bgFinalPath);
              registerDiskCacheFile(cacheKey, bgFinalPath, written, bgResolvedCt);
              setDiskDownloadProgress(cacheKey, { receivedBytes: written, totalBytes: written, status: 'ready', updatedAt: Date.now() });
              INFLIGHT_DISK_DOWNLOADS.delete(cacheKey);
              resolve(DISK_CACHE_INDEX.get(cacheKey) || null);
            } else {
              failBg('Empty PDF stream received.');
            }
          } catch {
            failBg('Failed to finalize PDF cache.');
          }
        });
      });
      bgStream.on('error', () => failBg('Upstream PDF download interrupted.'));
    });
    INFLIGHT_DISK_DOWNLOADS.set(cacheKey, bgPromise);
    res.status(202).json({
      status: 'caching',
      receivedBytes: 0,
      totalBytes: parsedLen,
      message: 'Preparing large PDF on server for page-by-page viewing...',
    });
    return;
  }

  const upstreamContentEncoding = String(finalResp.headers.get('content-encoding') || '').trim().toLowerCase();
  const isUpstreamEncoded = Boolean(upstreamContentEncoding && upstreamContentEncoding !== 'identity');

  if (isHead) {
    res.status(finalResp.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Accept-Ranges', upstreamActuallySupportsRange ? 'bytes' : 'none');
    if (contentLength && !isUpstreamEncoded) res.setHeader('Content-Length', contentLength);
    if (contentRangeHeader) res.setHeader('Content-Range', contentRangeHeader);
    try { await finalResp.body.cancel(); } catch {}
    res.end();
    return;
  }

  // Fast memory cache for small/medium inline previews <= 12MB (skip full RAM buffering in download mode so browser gets instant live byte-by-byte progress)
  if (!isDownloadMode && cacheKey && finalResp.status === 200 && parsedLen > 0 && parsedLen <= MAX_SINGLE_CACHED_BYTES) {
    try {
      const ab = await finalResp.arrayBuffer();
      const buf = Buffer.from(ab);
      if ((isStreamCacheable || isDownloadMode || Boolean(effectiveDriveId) || kind === 'image') && looksLikeHtmlPrefix(buf)) {
        res.status(502).json({
          error: 'Upstream returned an HTML page instead of the requested file. Check that the link is public.',
          reason: 'upstream_html',
        });
        return;
      }
      const resolvedCt = sniffContentTypeFromBuffer(buf) || contentType;
      putCachedMedia(cacheKey, buf, resolvedCt);
      res.status(200);
      res.setHeader('Content-Type', resolvedCt);
      res.setHeader('Content-Disposition', isDownloadMode ? buildSafeAttachmentHeader(requestedFilename, resolvedCt, kind) : 'inline');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      applyProxySandboxHeaderIfNeeded(res, resolvedCt);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', kind === 'image' ? 'public, max-age=3600, stale-while-revalidate=86400' : 'private, max-age=1800');
      res.setHeader('Content-Length', String(buf.byteLength));
      res.setHeader('X-RP-Cache', 'MEM-MISS');
      res.end(buf);
      return;
    } catch {
      if (!res.headersSent) res.status(502).end();
      return;
    }
  }

  // Stream response immediately to client!
  // For large PDFs & Audio tracks arriving as HTTP 200, tee-write to temp disk cache so subsequent
  // range/seek requests & reopens finish in <2ms with genuine HTTP 206 Partial Content!
  const shouldTeeToDisk = Boolean(
    cacheKey &&
    isStreamCacheable &&
    finalResp.status === 200 &&
    (parsedLen === 0 || parsedLen <= MAX_DISK_SINGLE_BYTES)
  );

  const nodeStream = Readable.fromWeb(finalResp.body as Parameters<typeof Readable.fromWeb>[0]);

  let diskWriteStream: fs.WriteStream | null = null;
  let tmpFilePath = '';
  let finalFilePath = '';
  let writtenBytes = 0;
  let diskAborted = false;
  let resolveInflight: ((entry: DiskCacheEntry | null) => void) | null = null;
  let headersWritten = false;
  let clientClosed = false;

  let waitingDiskDrain = false;
  let waitingResDrain = false;
  const resumeStreamIfReady = () => {
    if (!waitingDiskDrain && !waitingResDrain && !nodeStream.destroyed) {
      nodeStream.resume();
    }
  };

  if (shouldTeeToDisk) {
    try {
      ensureDiskCacheDir();
      const keyHash = hashCacheKey(cacheKey);
      tmpFilePath = path.join(DISK_CACHE_DIR, `${keyHash}-${Date.now()}.part`);
      finalFilePath = path.join(DISK_CACHE_DIR, `${keyHash}.bin`);
      diskWriteStream = fs.createWriteStream(tmpFilePath);
      setDiskDownloadProgress(cacheKey, {
        receivedBytes: 0,
        totalBytes: parsedLen > 0 ? parsedLen : 0,
        status: 'downloading',
        updatedAt: Date.now(),
      });
      const inflightPromise = new Promise<DiskCacheEntry | null>((resolve) => {
        resolveInflight = resolve;
      });
      INFLIGHT_DISK_DOWNLOADS.set(cacheKey, inflightPromise);
      diskWriteStream.on('error', () => {
        diskAborted = true;
        if (waitingDiskDrain) {
          waitingDiskDrain = false;
          resumeStreamIfReady();
        }
        setDiskDownloadProgress(cacheKey, { receivedBytes: writtenBytes, totalBytes: parsedLen, status: 'error', error: 'Disk cache write failed.', updatedAt: Date.now() });
        try { if (tmpFilePath && fs.existsSync(tmpFilePath)) fs.unlinkSync(tmpFilePath); } catch {}
        if (resolveInflight) {
          resolveInflight(null);
          resolveInflight = null;
        }
        INFLIGHT_DISK_DOWNLOADS.delete(cacheKey);
      });
    } catch {
      diskWriteStream = null;
    }
  }

  let teeStallTimer: ReturnType<typeof setTimeout> | null = null;
  const clearTeeStallTimer = () => {
    if (teeStallTimer) {
      clearTimeout(teeStallTimer);
      teeStallTimer = null;
    }
  };

  const finishInflight = (entry: DiskCacheEntry | null) => {
    clearTeeStallTimer();
    if (resolveInflight) {
      resolveInflight(entry);
      resolveInflight = null;
    }
    if (cacheKey) INFLIGHT_DISK_DOWNLOADS.delete(cacheKey);
  };

  const abortDiskWrite = () => {
    diskAborted = true;
    clearTeeStallTimer();
    if (waitingDiskDrain) {
      waitingDiskDrain = false;
      resumeStreamIfReady();
    }
    if (cacheKey) {
      setDiskDownloadProgress(cacheKey, { receivedBytes: writtenBytes, totalBytes: parsedLen, status: 'error', error: 'Stream aborted.', updatedAt: Date.now() });
    }
    if (diskWriteStream) {
      try { diskWriteStream.destroy(); } catch {}
      diskWriteStream = null;
    }
    if (tmpFilePath) {
      try { if (fs.existsSync(tmpFilePath)) fs.unlinkSync(tmpFilePath); } catch {}
    }
    finishInflight(null);
  };

  let resolvedStreamContentType = contentType;
  const writeResponseHeadersOnce = (sniffedCt?: string | null) => {
    if (headersWritten || res.headersSent) return;
    headersWritten = true;
    const finalHeaderCt = sniffedCt || contentType;
    resolvedStreamContentType = finalHeaderCt;
    res.status(finalResp!.status);
    res.setHeader('Content-Type', finalHeaderCt);
    res.setHeader('Content-Disposition', isDownloadMode ? buildSafeAttachmentHeader(requestedFilename, finalHeaderCt, kind) : 'inline');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    applyProxySandboxHeaderIfNeeded(res, finalHeaderCt);
    res.setHeader('Cache-Control', kind === 'image' ? 'public, max-age=3600' : 'private, max-age=900');
    res.setHeader('Accept-Ranges', upstreamActuallySupportsRange ? 'bytes' : 'none');
    // Node fetch() transparently decompresses gzip/br/deflate bodies — forwarding upstream compressed Content-Length would truncate & corrupt the file!
    if (contentLength && !isUpstreamEncoded) res.setHeader('Content-Length', contentLength);
    const contentRange = finalResp!.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
  };

  const armTeeStallTimer = () => {
    clearTeeStallTimer();
    teeStallTimer = setTimeout(() => {
      abortDiskWrite();
      try { nodeStream.destroy(new Error('Upstream stream stalled')); } catch {}
    }, 60000);
  };
  armTeeStallTimer();

  let lastProgressUpdateMs = 0;
  nodeStream.on('data', (chunk: Buffer) => {
    armTeeStallTimer();
    // Validate first chunk so an HTML/JSON error or login page is never streamed or cached as a binary file
    if (!headersWritten) {
      const prefixTrimmed = chunk.subarray(0, Math.min(chunk.length, 64)).toString('utf8').trimStart();
      const looksLikeErrorJson = isDownloadMode && kind === 'pdf' && prefixTrimmed.startsWith('{') && /"(error|message|status)"\s*:/i.test(prefixTrimmed);
      if (((isStreamCacheable || isDownloadMode || Boolean(effectiveDriveId) || kind === 'image') && looksLikeHtmlPrefix(chunk)) || looksLikeErrorJson) {
        abortDiskWrite();
        nodeStream.destroy();
        if (!res.headersSent) {
          res.status(502).json({
            error: 'Upstream returned an HTML/error page instead of the requested file. Check that the link is public.',
            reason: 'upstream_html',
          });
        }
        return;
      }
      writeResponseHeadersOnce(sniffContentTypeFromBuffer(chunk));
    }

    if (diskWriteStream && !diskAborted) {
      writtenBytes += chunk.byteLength;
      if (writtenBytes > MAX_DISK_SINGLE_BYTES) {
        abortDiskWrite();
      } else {
        const diskOk = diskWriteStream.write(chunk);
        if (!diskOk && !waitingDiskDrain) {
          waitingDiskDrain = true;
          nodeStream.pause();
          const wsRef = diskWriteStream;
          wsRef.once('drain', () => {
            waitingDiskDrain = false;
            resumeStreamIfReady();
          });
        }
        const nowProgMs = Date.now();
        if (cacheKey && nowProgMs - lastProgressUpdateMs > 350) {
          lastProgressUpdateMs = nowProgMs;
          setDiskDownloadProgress(cacheKey, {
            receivedBytes: writtenBytes,
            totalBytes: parsedLen > 0 ? parsedLen : 0,
            status: 'downloading',
            updatedAt: nowProgMs,
          });
        }
      }
    }

    if (!clientClosed && !res.writableEnded) {
      const ok = res.write(chunk);
      if (!ok && !waitingResDrain) {
        waitingResDrain = true;
        nodeStream.pause();
        res.once('drain', () => {
          waitingResDrain = false;
          resumeStreamIfReady();
        });
      }
    }
  });

  nodeStream.on('end', () => {
    clearTeeStallTimer();
    if (!headersWritten && !res.headersSent) {
      writeResponseHeadersOnce();
    }
    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
    const isTeeComplete = isCompleteUpstreamPayload(writtenBytes, parsedLen, upstreamContentEncoding);
    if (diskWriteStream && !diskAborted && writtenBytes > 64 && isTeeComplete) {
      const ws = diskWriteStream;
      diskWriteStream = null;
      ws.end(() => {
        try {
          if (fs.existsSync(tmpFilePath)) {
            fs.renameSync(tmpFilePath, finalFilePath);
            registerDiskCacheFile(cacheKey, finalFilePath, writtenBytes, resolvedStreamContentType);
            setDiskDownloadProgress(cacheKey, { receivedBytes: writtenBytes, totalBytes: writtenBytes, status: 'ready', updatedAt: Date.now() });
            finishInflight(DISK_CACHE_INDEX.get(cacheKey) || null);
          } else {
            finishInflight(null);
          }
        } catch {
          try { if (fs.existsSync(tmpFilePath)) fs.unlinkSync(tmpFilePath); } catch {}
          finishInflight(null);
        }
      });
    } else if (diskWriteStream) {
      abortDiskWrite();
    } else {
      finishInflight(null);
    }
  });

  nodeStream.on('error', () => {
    abortDiskWrite();
    if (!res.headersSent) {
      res.status(502).end();
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  res.on('close', () => {
    clientClosed = true;
    if (waitingResDrain) {
      waitingResDrain = false;
      resumeStreamIfReady();
    }
    // If we aren't teeing a valid PDF to disk cache, abort upstream immediately to save bandwidth.
    // If we ARE teeing a large PDF to disk cache, let it finish cleanly in background so reopens are <2ms!
    if (!diskWriteStream || diskAborted) {
      nodeStream.destroy();
    }
  });
}

interface GasProxyCacheEntry {
  status: number;
  text: string;
  cachedAt: number;
  ttlMs: number;
  swrMs: number;
}

const GAS_PUBLIC_CACHE_TTL_MS: Record<string, { ttlMs: number; swrMs: number }> = {
  getPublicStats: { ttlMs: 30000, swrMs: 600000 },
  getHelpContacts: { ttlMs: 180000, swrMs: 1800000 },
  getEvaluationRules: { ttlMs: 180000, swrMs: 1800000 },
  getFeeConfig: { ttlMs: 180000, swrMs: 1800000 },
  getMandatoryMobileVerificationSetting: { ttlMs: 180000, swrMs: 1800000 },
  getBooks: { ttlMs: 120000, swrMs: 1800000 },
  getBookReviews: { ttlMs: 120000, swrMs: 1800000 },
  getBookBundleEmiConfig: { ttlMs: 180000, swrMs: 1800000 },
  getVideoCourses: { ttlMs: 120000, swrMs: 1800000 },
};

const GAS_USER_CACHE_TTL_MS: Record<string, { ttlMs: number; swrMs: number }> = {
  getDashboardData: { ttlMs: 90000, swrMs: 1800000 },
  getMaterials: { ttlMs: 180000, swrMs: 1800000 },
  getAdminData: { ttlMs: 120000, swrMs: 1800000 },
  getAdminSuitePrefs: { ttlMs: 90000, swrMs: 900000 },
  getStaffSecuritySettings: { ttlMs: 90000, swrMs: 900000 },
  getStudentFxPrefs: { ttlMs: 90000, swrMs: 900000 },
  getBatchLeaderboard: { ttlMs: 60000, swrMs: 900000 },
  getTestHistory: { ttlMs: 60000, swrMs: 900000 },
  getUserHistory: { ttlMs: 60000, swrMs: 900000 },
  getDailyGoalProgress: { ttlMs: 45000, swrMs: 600000 },
  getFeeLedger: { ttlMs: 60000, swrMs: 900000 },
  getFeedbackHistory: { ttlMs: 60000, swrMs: 900000 },
  getShorthandPads: { ttlMs: 60000, swrMs: 900000 },
  getShorthandPadAnnotations: { ttlMs: 60000, swrMs: 900000 },
  getOutlineRequests: { ttlMs: 45000, swrMs: 900000 },
  getWordOutlineRequests: { ttlMs: 45000, swrMs: 900000 },
  getBatchGroupMessages: { ttlMs: 15000, swrMs: 60000 },
  getSystemAutomationStatus: { ttlMs: 60000, swrMs: 900000 },
  getBookOrders: { ttlMs: 60000, swrMs: 900000 },
  getBookCoupons: { ttlMs: 90000, swrMs: 900000 },
  getAdminLiveTestRanks: { ttlMs: 30000, swrMs: 300000 },
  getAdminAuditLogs: { ttlMs: 60000, swrMs: 900000 },
  getStudentWishlist: { ttlMs: 60000, swrMs: 900000 },
  getLiveClasses: { ttlMs: 60000, swrMs: 900000 },
  getWhatsAppGatewayConfig: { ttlMs: 90000, swrMs: 900000 },
  getFeeInstallmentLedger: { ttlMs: 60000, swrMs: 900000 },
  getGranularAuditDiffs: { ttlMs: 60000, swrMs: 900000 },
  getActivityArchivalStatus: { ttlMs: 90000, swrMs: 900000 },
  getLiveTests: { ttlMs: 90000, swrMs: 900000 },
};

// User-private writes only invalidate that caller's scoped cache (never stalling other active students)
const GAS_USER_PRIVATE_MUTATIONS = new Set<string>([
  'login',
  'logout',
  'saveExamDraft',
  'clearExamDraft',
  'saveDailyGoalProgress',
  'saveWeeklyStudyPlanner',
  'saveWeeklyErrorTrend',
  'saveAdminSuitePrefs',
  'saveStudentFxPrefs',
  'syncUserCloudState',
  'sendMfaOtp',
  'sendMobileVerificationOtp',
  'sendWhatsAppOtp',
  'verifyWhatsAppOtp',
  'forgetPassword',
  'saveStudentWishlist',
  'toggleStudentWishlist',
  'sendScorecardPdf',
  'sendCommunityJoinInvites',
  'recordLiveClassJoin',
]);

// Student/admin actions that affect shared admin/leaderboard/order/pad views without wiping public stats, sessions, or material catalogs
const GAS_USER_SHARED_MUTATIONS = new Set<string>([
  'verifyMfaOtp',
  'updateProfile',
  'saveParentDetails',
  'updateOwnContactBeforeVerify',
  'verifyMobileOtp',
  'saveTestHistory',
  'submitFeedback',
  'adminReplyFeedback',
  'uploadShorthandPad',
  'saveShorthandPadAnnotation',
  'reviewShorthandPad',
  'deleteShorthandPad',
  'submitOutlineRequest',
  'resolveOutlineRequest',
  'replyWordOutlineRequest',
  'voteBatchPoll',
  'saveBatchGroupMessage',
  'replyBatchGroupMessage',
  'deleteBatchGroupMessage',
  'submitStudentFeePayment',
  'verifyFeePayment',
  'submitBookOrder',
  'updateBookOrderStatus',
  'saveBookOrderTracking',
  'requestBookRefund',
  'reviewBookRefund',
  'saveBookReview',
  'dispatchLiveTestAutoReminder',
]);

const GAS_SESSION_INVALIDATING_MUTATIONS = new Set<string>([
  'blockUser',
  'lockUserDevices',
  'deleteUser',
  'updateUser',
  'updateUserRoleStatus',
  'updateMemberAccessScope',
]);

const GAS_PROXY_READ_CACHE = new Map<string, GasProxyCacheEntry>();
let gasCacheGeneration = 0;
const GAS_PROXY_INFLIGHT = new Map<string, Promise<{ status: number; text: string; isJson: boolean }>>();
const GAS_PROXY_CACHE_MAX_ENTRIES = 300;
let lastGasWarmTs = 0;
let lastServerTrafficTs = Date.now();

function getGasEndpointCacheTag(gasUrl: string): string {
  return crypto.createHash('sha1').update(String(gasUrl || 'default')).digest('hex').slice(0, 10);
}

function buildGasProxyCacheInfo(rawBody: string, gasUrl: string): {
  action: string;
  cacheKey: string | null;
  tokHash: string;
  ttlMs: number;
  swrMs: number;
  forceFresh: boolean;
  mutationScope: 'none' | 'user_private' | 'user_shared' | 'global';
} {
  try {
    const parsed = JSON.parse(rawBody);
    const action = typeof parsed?.action === 'string' ? parsed.action.trim() : '';
    const payload = (parsed?.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload))
      ? (parsed.payload as Record<string, unknown>)
      : {};
    if (!action) return { action: '', cacheKey: null, tokHash: '', ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'none' };
    const forceFresh = payload.forceFresh === true;
    const epTag = getGasEndpointCacheTag(gasUrl);

    const tok = String(payload.authSessionToken || payload.sessionToken || '').trim();
    const tokHash = tok ? crypto.createHash('sha256').update(tok).digest('hex').slice(0, 24) : '';

    const pubCfg = GAS_PUBLIC_CACHE_TTL_MS[action];
    if (pubCfg) {
      const cleanPayload = normalizeProxyCachePayload(payload, true);
      delete cleanPayload.forceFresh;
      return {
        action,
        cacheKey: `${epTag}::pub::${action}::${JSON.stringify(cleanPayload)}`,
        tokHash,
        ttlMs: pubCfg.ttlMs,
        swrMs: pubCfg.swrMs,
        forceFresh,
        mutationScope: 'none',
      };
    }

    const userCfg = GAS_USER_CACHE_TTL_MS[action];
    if (userCfg) {
      if (!tokHash) return { action, cacheKey: null, tokHash: '', ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'none' };
      const cleanPayload = normalizeProxyCachePayload(payload, false);
      delete cleanPayload.forceFresh;
      return {
        action,
        cacheKey: `${epTag}::usr::${tokHash}::${action}::${JSON.stringify(cleanPayload)}`,
        tokHash,
        ttlMs: userCfg.ttlMs,
        swrMs: userCfg.swrMs,
        forceFresh,
        mutationScope: 'none',
      };
    }

    const isReadOnlyNonCached =
      action === 'verifySessionToken' ||
      action === 'verifySession' ||
      action === 'getStreamRecord' ||
      action === 'getTestHistoryDetail' ||
      action === 'validateBookCoupon' ||
      action === 'validateFeeCoupon' ||
      action === 'getDriveFileBase64' ||
      action === 'getExamDraft' ||
      action === 'getLiveTestReminders' ||
      action === 'getWeeklyErrorTrend' ||
      action === 'logActivity' ||
      action === 'uploadAudioToDrive' ||
      action === 'uploadImageToDrive' ||
      action === 'uploadFileToDrive' ||
      action === 'sendBatchDigestEmail' ||
      action === 'sendBulkVerificationReminders' ||
      action === 'sendDailyCategoryTestReport' ||
      action === 'sendPlanExpiryRemindersNow' ||
      action === 'sendTelegramAlert' ||
      action === 'sendTelegramBatchWebhookAlert' ||
      action === 'sendWeeklyReportToAll' ||
      action === 'testAlertWebhook';

    if (isReadOnlyNonCached) {
      return { action, cacheKey: null, tokHash, ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'none' };
    }
    if (GAS_USER_PRIVATE_MUTATIONS.has(action)) {
      return { action, cacheKey: null, tokHash, ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'user_private' };
    }
    if (GAS_USER_SHARED_MUTATIONS.has(action)) {
      return { action, cacheKey: null, tokHash, ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'user_shared' };
    }
    return { action, cacheKey: null, tokHash, ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'global' };
  } catch {
    return { action: '', cacheKey: null, tokHash: '', ttlMs: 0, swrMs: 0, forceFresh: false, mutationScope: 'none' };
  }
}

const SESSION_VERIFY_CACHE = new Map<string, { valid: boolean; role: string; adminPermissions: string; batch: string; isMemberAllAccess?: boolean; memberIncludedBatches?: string; expiresAt: number }>();

function invalidateGasCacheForScope(scope: 'none' | 'user_private' | 'user_shared' | 'global', tokHash: string, action?: string, userIdHint?: string): void {
  if (action && GAS_SESSION_INVALIDATING_MUTATIONS.has(action)) {
    SESSION_VERIFY_CACHE.clear();
  } else if (action === 'logout' || action === 'login' || action === 'verifyMfaOtp') {
    const cleanUid = String(userIdHint || '').toLowerCase().trim();
    if (cleanUid) {
      const uidPrefix = `${cleanUid}::`;
      for (const sKey of Array.from(SESSION_VERIFY_CACHE.keys())) {
        if (sKey.startsWith(uidPrefix)) {
          SESSION_VERIFY_CACHE.delete(sKey);
        }
      }
    }
  }
  if (
    action === 'signup' ||
    action === 'blockUser' ||
    action === 'deleteUser'
  ) {
    gasCacheGeneration += 1;
    for (const key of Array.from(GAS_PROXY_READ_CACHE.keys())) {
      if (key.includes('::pub::getPublicStats::')) {
        GAS_PROXY_READ_CACHE.delete(key);
      }
    }
  }
  if (scope === 'none') return;
  if (scope === 'global') {
    gasCacheGeneration += 1;
    GAS_PROXY_READ_CACHE.clear();
    return;
  }
  if (scope === 'user_shared') {
    gasCacheGeneration += 1;
  }
  const userMarker = tokHash ? `::usr::${tokHash}::` : '';
  for (const key of Array.from(GAS_PROXY_READ_CACHE.keys())) {
    if (userMarker && key.includes(userMarker)) {
      GAS_PROXY_READ_CACHE.delete(key);
      continue;
    }
    if (scope === 'user_shared') {
      if (
        key.includes('::getAdminData::') ||
        key.includes('::getBatchLeaderboard::') ||
        key.includes('::getAdminLiveTestRanks::') ||
        key.includes('::getBatchGroupMessages::') ||
        key.includes('::getShorthandPads::') ||
        key.includes('::getOutlineRequests::') ||
        key.includes('::getWordOutlineRequests::') ||
        key.includes('::getFeeLedger::') ||
        key.includes('::getFeeInstallmentLedger::') ||
        key.includes('::getFeedbackHistory::') ||
        key.includes('::getBookOrders::') ||
        key.includes('::getBookReviews::')
      ) {
        GAS_PROXY_READ_CACHE.delete(key);
      }
    }
  }
}

function sendJsonWithOptionalGzip(req: Request, res: Response, status: number, text: string): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (text.length > 1024 && acceptEnc.includes('br')) {
    zlib.brotliCompress(
      Buffer.from(text, 'utf8'),
      { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
      (err, brBuf) => {
        if (err || res.headersSent) {
          if (!res.headersSent) res.status(status).send(text);
          return;
        }
        res.status(status);
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Length', String(brBuf.length));
        res.end(brBuf);
      }
    );
    return;
  }
  if (text.length > 1024 && acceptEnc.includes('gzip')) {
    zlib.gzip(Buffer.from(text, 'utf8'), { level: 6 }, (err, gzBuf) => {
      if (err || res.headersSent) {
        if (!res.headersSent) res.status(status).send(text);
        return;
      }
      res.status(status);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(gzBuf.length));
      res.end(gzBuf);
    });
    return;
  }
  res.status(status).send(text);
}

async function handleGasProxy(req: Request, res: Response): Promise<void> {
  const originHeader = String(req.headers.origin || '').trim();
  const reqHost = getRequestHost(req);
  if (originHeader && reqHost) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(originHeader).host.toLowerCase() === reqHost;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) {
      res.status(403).json({ success: false, message: 'Cross-origin request blocked.' });
      return;
    }
  }
  lastServerTrafficTs = Date.now();
  const gasUrl = resolveGasEndpoint();
  if (!gasUrl) {
    res.status(404).json({ success: false, message: 'Portal service endpoint not configured.' });
    return;
  }

  const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  const clientIp = getClientIp(req);
  let forwardedBody = rawBody;
  try {
    const parsedReq = JSON.parse(rawBody || '{}');
    if (parsedReq && typeof parsedReq === 'object' && !Array.isArray(parsedReq)) {
      const targetPayload = (parsedReq.payload && typeof parsedReq.payload === 'object' && !Array.isArray(parsedReq.payload))
        ? parsedReq.payload
        : parsedReq;
      targetPayload._clientIp = clientIp;
      // Inject verified HttpOnly cookie token server-side when client omits headers/token
      if (!targetPayload.authSessionToken && !targetPayload.sessionToken) {
        const cookieTok = getPortalSessionTokenCookie(req);
        if (cookieTok.valid && cookieTok.userId && cookieTok.sessionToken) {
          if (!targetPayload.authUserId) targetPayload.authUserId = cookieTok.userId;
          targetPayload.authSessionToken = cookieTok.sessionToken;
          if (!targetPayload.sessionToken) targetPayload.sessionToken = cookieTok.sessionToken;
        }
      }
      forwardedBody = JSON.stringify(parsedReq);
    }
  } catch {
    forwardedBody = rawBody;
  }
  // Build cache key & mutation invalidation hash AFTER injecting cookie token so cookie-auth users get proper cache scoping
  const cacheInfo = buildGasProxyCacheInfo(forwardedBody, gasUrl);
  const reqCacheGen = gasCacheGeneration;

  const fetchUpstream = async (): Promise<{ status: number; text: string; isJson: boolean }> => {
    const isHeavyOrWrite = cacheInfo.mutationScope !== 'none' || cacheInfo.action === 'getDashboardData' || cacheInfo.action === 'getMaterials' || cacheInfo.action === 'getDriveFileBase64' || cacheInfo.action === 'getAdminData' || cacheInfo.action === 'getAdminLiveTestRanks';
    const upstreamTimeoutMs = isHeavyOrWrite ? 36000 : 22000;
    const postToGas = async (targetGasUrl: string): Promise<{ status: number; text: string; isJson: boolean }> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);
      try {
        const upstream = await fetch(targetGasUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8',
            Accept: 'application/json, text/plain, */*',
          },
          body: forwardedBody,
          signal: controller.signal,
        });
        const rawText = await upstream.text();
        clearTimeout(timeout);
        const trimmed = rawText.trim();
        const isJson = trimmed.startsWith('{') || trimmed.startsWith('[');
        const text = isJson ? sanitizeGasProxyResponseText(rawBody, rawText) : rawText;
        return { status: upstream.status, text, isJson };
      } catch (err) {
        clearTimeout(timeout);
        throw err;
      }
    };

    const primaryRes = await postToGas(gasUrl);
    if (!primaryRes.isJson && gasUrl !== SERVER_DEFAULT_APPS_SCRIPT_URL) {
      try {
        const fallbackRes = await postToGas(SERVER_DEFAULT_APPS_SCRIPT_URL);
        if (fallbackRes.isJson) {
          serverEnvGasEndpointBroken = true;
          return fallbackRes;
        }
      } catch {
        // Keep primary diagnostic response if fallback also fails
      }
    }
    return primaryRes;
  };

  const storeCacheResult = (key: string, ttlMs: number, swrMs: number, result: { status: number; text: string; isJson: boolean }, expectedGen = reqCacheGen): void => {
    if (expectedGen !== gasCacheGeneration) return;
    if (!result.isJson || result.status < 200 || result.status >= 300) return;
    try {
      const parsedRes = JSON.parse(result.text);
      if (parsedRes && parsedRes.success === true && !parsedRes.sessionInvalid) {
        GAS_PROXY_READ_CACHE.set(key, {
          status: result.status,
          text: result.text,
          cachedAt: Date.now(),
          ttlMs,
          swrMs,
        });
        if (GAS_PROXY_READ_CACHE.size > GAS_PROXY_CACHE_MAX_ENTRIES) {
          const oldestKey = GAS_PROXY_READ_CACHE.keys().next().value;
          if (oldestKey) GAS_PROXY_READ_CACHE.delete(oldestKey);
        }
      }
    } catch {
      // Skip caching malformed JSON
    }
  };

  // Serve cached read immediately when fresh OR stale-while-revalidate (with silent background refresh)
  if (cacheInfo.cacheKey && !cacheInfo.forceFresh) {
    const cached = GAS_PROXY_READ_CACHE.get(cacheInfo.cacheKey);
    if (cached) {
      const age = Date.now() - cached.cachedAt;
      if (age < cached.ttlMs) {
        if (!getPortalSessionTokenCookie(req).valid) {
          syncPortalSessionCookieFromGas(req, res, rawBody, cached.text);
        }
        sendJsonWithOptionalGzip(req, res, cached.status, cached.text);
        return;
      }
      if (age < cached.swrMs) {
        // Instant SWR response (< 5ms) + refresh quietly in background
        if (!getPortalSessionTokenCookie(req).valid) {
          syncPortalSessionCookieFromGas(req, res, rawBody, cached.text);
        }
        sendJsonWithOptionalGzip(req, res, cached.status, cached.text);
        if (!GAS_PROXY_INFLIGHT.has(cacheInfo.cacheKey)) {
          const bgKey = cacheInfo.cacheKey;
          const bgGen = gasCacheGeneration;
          const bgPromise = fetchUpstream()
            .then((r) => {
              storeCacheResult(bgKey, cacheInfo.ttlMs, cacheInfo.swrMs, r, bgGen);
              return r;
            })
            .finally(() => {
              if (GAS_PROXY_INFLIGHT.get(bgKey) === bgPromise) {
                GAS_PROXY_INFLIGHT.delete(bgKey);
              }
            });
          GAS_PROXY_INFLIGHT.set(bgKey, bgPromise);
          bgPromise.catch(() => {});
        }
        return;
      }
      GAS_PROXY_READ_CACHE.delete(cacheInfo.cacheKey);
    }
  }

  // Coalesce identical concurrent read requests so GAS only runs once
  if (cacheInfo.cacheKey && !cacheInfo.forceFresh && GAS_PROXY_INFLIGHT.has(cacheInfo.cacheKey)) {
    try {
      const shared = await GAS_PROXY_INFLIGHT.get(cacheInfo.cacheKey)!;
      if (!shared.isJson) {
        res.status(shared.status >= 200 && shared.status < 300 ? 502 : shared.status).json({
          success: false,
          networkError: true,
          message: diagnoseGasNonJsonResponse(shared.text, shared.status),
        });
        return;
      }
      if (!getPortalSessionTokenCookie(req).valid) {
        syncPortalSessionCookieFromGas(req, res, rawBody, shared.text);
      }
      sendJsonWithOptionalGzip(req, res, shared.status, shared.text);
      return;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(isAbort ? 504 : 502).json({
        success: false,
        networkError: true,
        message: isAbort ? 'Request timed out. Please try again.' : 'Unable to reach portal service. Please try again.',
      });
      return;
    }
  }

  const upstreamPromise = fetchUpstream();
  const trackInflight = Boolean(cacheInfo.cacheKey && !cacheInfo.forceFresh);
  if (trackInflight && cacheInfo.cacheKey) {
    GAS_PROXY_INFLIGHT.set(cacheInfo.cacheKey, upstreamPromise);
  }

  try {
    const result = await upstreamPromise;
    if (trackInflight && cacheInfo.cacheKey && GAS_PROXY_INFLIGHT.get(cacheInfo.cacheKey) === upstreamPromise) {
      GAS_PROXY_INFLIGHT.delete(cacheInfo.cacheKey);
    }

    if (!result.isJson) {
      res.status(result.status >= 200 && result.status < 300 ? 502 : result.status).json({
        success: false,
        networkError: true,
        message: diagnoseGasNonJsonResponse(result.text, result.status),
      });
      return;
    }

    if (cacheInfo.mutationScope !== 'none' || cacheInfo.action === 'logActivity') {
      let mutationSucceeded = true;
      let userIdHint = '';
      try {
        const parsedReply = JSON.parse(result.text) as { success?: boolean; user?: { userId?: string; UserID?: string }; userId?: string };
        if (parsedReply && parsedReply.success === false && cacheInfo.action !== 'logout') {
          mutationSucceeded = false;
        }
        userIdHint = String(parsedReply?.user?.userId || parsedReply?.user?.UserID || parsedReply?.userId || '');
      } catch {
        // Keep default true if JSON lacks success field
      }
      if (!userIdHint) {
        try {
          const reqParsed = JSON.parse(forwardedBody) as { payload?: { authUserId?: string; userId?: string; requesterId?: string } };
          userIdHint = String(reqParsed?.payload?.authUserId || reqParsed?.payload?.userId || reqParsed?.payload?.requesterId || '');
        } catch {
          // Ignore malformed request hint
        }
      }
      if (mutationSucceeded) {
        invalidateGasCacheForScope(cacheInfo.mutationScope, cacheInfo.tokHash, cacheInfo.action, userIdHint);
      }
    } else if (cacheInfo.cacheKey) {
      storeCacheResult(cacheInfo.cacheKey, cacheInfo.ttlMs, cacheInfo.swrMs, result, reqCacheGen);
    }

    syncPortalSessionCookieFromGas(req, res, rawBody, result.text);
    sendJsonWithOptionalGzip(req, res, result.status, result.text);
  } catch (err) {
    if (trackInflight && cacheInfo.cacheKey && GAS_PROXY_INFLIGHT.get(cacheInfo.cacheKey) === upstreamPromise) {
      GAS_PROXY_INFLIGHT.delete(cacheInfo.cacheKey);
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 504 : 502).json({
      success: false,
      networkError: true,
      message: isAbort ? 'Request timed out. Please try again.' : 'Unable to reach portal service. Please try again.',
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req: Request, res: Response, next) => {
    if (/\.gs$/i.test(req.path || '')) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
    if (!req.path.startsWith('/api/')) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self' https: data: blob:; object-src 'none'; base-uri 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://d3js.org https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com; connect-src 'self' https: ws: wss: blob: data:; frame-src 'self' blob: data: https://www.youtube.com https://www.youtube-nocookie.com https://docs.google.com https://drive.google.com; media-src 'self' blob: data: https:; worker-src 'self' blob: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net;"
      );
      res.setHeader(
        'Content-Security-Policy-Report-Only',
        "default-src 'self' https: data: blob:; object-src 'none'; base-uri 'self'; script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://d3js.org https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com; connect-src 'self' https: ws: wss: blob: data:; frame-src 'self' blob: data: https://www.youtube.com https://www.youtube-nocookie.com https://docs.google.com https://drive.google.com; media-src 'self' blob: data: https:; worker-src 'self' blob: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net;"
      );
    }
    next();
  });

  const apiGasLimiter = createIpRateLimiter(180, 60 * 1000);
  const apiMediaLimiter = createIpRateLimiter(240, 60 * 1000);
  const apiWatermarkLimiter = createIpRateLimiter(20, 60 * 1000);
  const apiAuxLimiter = createIpRateLimiter(120, 60 * 1000);

  // Real-Time Live Exam Proctoring Heartbeat Store (in-memory, auto-pruned after 45s)
  interface ProctoringSession {
    userId: string;
    userName: string;
    batch: string;
    liveTestId: string;
    liveTestTitle: string;
    examType: string;
    tabSwitches: number;
    lastSeenMs: number;
    startedAtMs: number;
    ip: string;
  }
  const LIVE_PROCTORING_SESSIONS = new Map<string, ProctoringSession>();
  const PROCTORING_TTL_MS = 45 * 1000;
  const MAX_PROCTORING_SESSIONS = 500;

  app.post('/api/proctoring-heartbeat', apiAuxLimiter, express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
    const cookieTok = getPortalSessionTokenCookie(req);
    const authUserId = sanitizeShortText(req.header('x-rp-user-id') || body.authUserId || body.userId || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || body.authSessionToken || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
    if (!sessionCheck.valid) {
      res.status(401).json({ success: false, message: 'Invalid or expired session.' });
      return;
    }
    const userId = authUserId;
    const liveTestId = sanitizeShortText(body.liveTestId || body.testId || '', 80);
    if (!liveTestId) {
      res.status(400).json({ success: false, message: 'liveTestId required.' });
      return;
    }
    const key = `${liveTestId}::${userId}`;
    if (body.status === 'ended' || body.status === 'submitted' || body.ended === true) {
      LIVE_PROCTORING_SESSIONS.delete(key);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, active: false });
      return;
    }
    const now = Date.now();
    if (LIVE_PROCTORING_SESSIONS.size >= MAX_PROCTORING_SESSIONS) {
      for (const [k, s] of LIVE_PROCTORING_SESSIONS.entries()) {
        if (now - s.lastSeenMs > PROCTORING_TTL_MS) LIVE_PROCTORING_SESSIONS.delete(k);
      }
      if (LIVE_PROCTORING_SESSIONS.size >= MAX_PROCTORING_SESSIONS && !LIVE_PROCTORING_SESSIONS.has(key)) {
        const oldestKey = LIVE_PROCTORING_SESSIONS.keys().next().value;
        if (oldestKey) LIVE_PROCTORING_SESSIONS.delete(oldestKey);
      }
    }
    const prev = LIVE_PROCTORING_SESSIONS.get(key);
    const incomingSwitches = Math.max(0, Math.min(999, Number(body.tabSwitches ?? 0) || 0));
    LIVE_PROCTORING_SESSIONS.set(key, {
      userId,
      userName: sanitizeShortText(body.userName || prev?.userName || 'Student', 80),
      batch: sanitizeShortText(sessionCheck.batch || prev?.batch || 'RP-Trail', 80),
      liveTestId,
      liveTestTitle: sanitizeShortText(body.liveTestTitle || body.testTitle || prev?.liveTestTitle || 'Live Exam', 140),
      examType: sanitizeShortText(body.examType || body.examCategory || prev?.examType || 'LIVE', 32),
      tabSwitches: Math.max(prev?.tabSwitches ?? 0, incomingSwitches),
      lastSeenMs: now,
      startedAtMs: prev?.startedAtMs || now,
      ip: '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, active: true, serverTimeMs: now });
  });

  app.get('/api/proctoring-heartbeat', apiAuxLimiter, async (req: Request, res: Response) => {
    const cookieTok = getPortalSessionTokenCookie(req);
    const authUserId = sanitizeShortText(req.header('x-rp-user-id') || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
    if (!sessionCheck.valid || (sessionCheck.role !== 'admin' && sessionCheck.role !== 'superadmin')) {
      res.status(403).json({ success: false, message: 'Administrator authorization required.' });
      return;
    }
    const now = Date.now();
    const activeCandidates: Array<Omit<ProctoringSession, 'ip'> & { activeSeconds: number; secondsSinceSeen: number }> = [];
    const byTest: Record<string, { liveTestId: string; title: string; count: number; flaggedCount: number }> = {};
    for (const [k, s] of LIVE_PROCTORING_SESSIONS.entries()) {
      if (now - s.lastSeenMs > PROCTORING_TTL_MS) {
        LIVE_PROCTORING_SESSIONS.delete(k);
        continue;
      }
      if (sessionCheck.role === 'admin' && !isBatchAllowedByServerPerms(sessionCheck.adminPermissions, s.batch)) {
        continue;
      }
      const { ip: _omitIp, ...safeSession } = s;
      activeCandidates.push({
        ...safeSession,
        activeSeconds: Math.max(1, Math.round((now - s.startedAtMs) / 1000)),
        secondsSinceSeen: Math.max(0, Math.round((now - s.lastSeenMs) / 1000)),
      });
      if (!byTest[s.liveTestId]) {
        byTest[s.liveTestId] = { liveTestId: s.liveTestId, title: s.liveTestTitle, count: 0, flaggedCount: 0 };
      }
      byTest[s.liveTestId].count += 1;
      if (s.tabSwitches > 0) byTest[s.liveTestId].flaggedCount += 1;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      totalActive: activeCandidates.length,
      byTest: Object.values(byTest),
      candidates: activeCandidates.sort((a, b) => b.tabSwitches - a.tabSwitches || b.lastSeenMs - a.lastSeenMs),
      updatedAt: new Date(now).toISOString(),
    });
  });

  // Fast server-side Apps Script proxy & warm-up route (reuses server HTTP connections, caches safe reads & gzips JSON)
  app.post(
    '/api/gas-proxy',
    apiGasLimiter,
    express.json({ limit: '15mb' }),
    express.text({ limit: '15mb', type: 'text/*' }),
    (req: Request, res: Response) => {
      handleGasProxy(req, res).catch(() => {
        if (!res.headersSent) {
          res.status(502).json({ success: false, networkError: true, message: 'Service temporarily unavailable. Please try again shortly.' });
        }
      });
    }
  );

  const PUBLIC_WARM_TARGETS: ReadonlyArray<{ action: string; payload: Record<string, unknown> }> = [
    { action: 'getPublicStats', payload: {} },
    { action: 'getEvaluationRules', payload: {} },
    { action: 'getFeeConfig', payload: {} },
    { action: 'getBooks', payload: { includeInactive: false } },
    { action: 'getHelpContacts', payload: {} },
    { action: 'getBookBundleEmiConfig', payload: {} },
    { action: 'getMandatoryMobileVerificationSetting', payload: {} },
  ];

  const warmSinglePublicEntry = (gasUrl: string, action: string, payload: Record<string, unknown>): Promise<void> => {
    const cfg = GAS_PUBLIC_CACHE_TTL_MS[action];
    if (!gasUrl || !cfg) return Promise.resolve();
    const cleanPayload = normalizeProxyCachePayload(payload, true);
    delete cleanPayload.forceFresh;
    const reqKey = `${getGasEndpointCacheTag(gasUrl)}::pub::${action}::${JSON.stringify(cleanPayload)}`;
    const existing = GAS_PROXY_READ_CACHE.get(reqKey);
    if (existing && (Date.now() - existing.cachedAt) < cfg.ttlMs) return Promise.resolve();
    if (GAS_PROXY_INFLIGHT.has(reqKey)) return Promise.resolve();
    const warmGen = gasCacheGeneration;
    const reqBody = JSON.stringify({ action, payload });
    const fetchWarmOnce = async (targetUrl: string) => {
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
          Accept: 'application/json, text/plain, */*',
        },
        body: reqBody,
      });
      const rawText = await upstream.text();
      const trimmed = rawText.trim();
      const isJson = trimmed.startsWith('{') || trimmed.startsWith('[');
      const text = isJson ? sanitizeGasProxyResponseText(reqBody, rawText) : rawText;
      return { ok: upstream.ok, status: upstream.status, text, isJson };
    };
    const warmPromise = fetchWarmOnce(gasUrl)
      .then(async (resObj) => {
        let finalRes = resObj;
        let resolvedUrl = gasUrl;
        if (!finalRes.isJson && gasUrl !== SERVER_DEFAULT_APPS_SCRIPT_URL) {
          try {
            const fbRes = await fetchWarmOnce(SERVER_DEFAULT_APPS_SCRIPT_URL);
            if (fbRes.isJson) {
              serverEnvGasEndpointBroken = true;
              finalRes = fbRes;
              resolvedUrl = SERVER_DEFAULT_APPS_SCRIPT_URL;
            }
          } catch {
            // keep initial response
          }
        }
        if (finalRes.ok && finalRes.isJson && warmGen === gasCacheGeneration) {
          try {
            const parsed = JSON.parse(finalRes.text);
            if (parsed && parsed.success === true) {
              const resolvedKey = `${getGasEndpointCacheTag(resolvedUrl)}::pub::${action}::${JSON.stringify(cleanPayload)}`;
              GAS_PROXY_READ_CACHE.set(resolvedKey, {
                status: finalRes.status,
                text: finalRes.text,
                cachedAt: Date.now(),
                ttlMs: cfg.ttlMs,
                swrMs: cfg.swrMs,
              });
            }
          } catch {
            // skip caching malformed payload
          }
        }
        return { status: finalRes.status, text: finalRes.text, isJson: finalRes.isJson };
      })
      .finally(() => {
        GAS_PROXY_INFLIGHT.delete(reqKey);
      });
    GAS_PROXY_INFLIGHT.set(reqKey, warmPromise);
    return warmPromise.then(() => undefined).catch(() => undefined);
  };

  let publicCatalogWarmRunning = false;
  const warmPublicCatalogCaches = (gasUrl: string): void => {
    if (!gasUrl || publicCatalogWarmRunning) return;
    lastGasWarmTs = Date.now();
    publicCatalogWarmRunning = true;
    void (async () => {
      try {
        // Warm public stats first so login/landing paints instantly, then remaining catalogs 3 at a time
        await warmSinglePublicEntry(gasUrl, 'getPublicStats', {});
        const rest = PUBLIC_WARM_TARGETS.slice(1);
        for (let i = 0; i < rest.length; i += 3) {
          await Promise.all(rest.slice(i, i + 3).map((t) => warmSinglePublicEntry(gasUrl, t.action, t.payload)));
        }
      } finally {
        publicCatalogWarmRunning = false;
      }
    })();
  };

  const warmPublicStatsCache = (gasUrl: string): void => {
    warmPublicCatalogCaches(gasUrl);
  };

  app.get('/api/gas-warm', (_req: Request, res: Response) => {
    const gasUrl = resolveGasEndpoint();
    const now = Date.now();
    const pubCacheKey = `${getGasEndpointCacheTag(gasUrl)}::pub::getPublicStats::{}`;
    const existingCache = GAS_PROXY_READ_CACHE.get(pubCacheKey);
    const hasFreshCache = Boolean(existingCache && (now - existingCache.cachedAt) < existingCache.ttlMs);
    if (gasUrl && !hasFreshCache && now - lastGasWarmTs > 30000) {
      warmPublicCatalogCaches(gasUrl);
    }
    res.json({ ok: true, proxyReady: Boolean(gasUrl) });
  });

  // Gentle background keep-warm while portal has active traffic (avoids 2-4s Apps Script cold reads)
  const keepWarmTimer = setInterval(() => {
    const now = Date.now();
    if (now - lastServerTrafficTs > 20 * 60 * 1000) return;
    if (now - lastGasWarmTs < 4 * 60 * 1000) return;
    const gasUrl = resolveGasEndpoint();
    if (gasUrl) warmPublicCatalogCaches(gasUrl);
  }, 4 * 60 * 1000);
  if (typeof keepWarmTimer.unref === 'function') keepWarmTimer.unref();

  // =========================================================================
  // LIVE TEST AUTO-REMINDER & WEEKLY ERROR-TREND API ROUTES (CRASH-SAFE)
  // =========================================================================
  interface LiveTestReminderRecord {
    key: string;
    liveTestId: string;
    title: string;
    category: string;
    targetBatch: string;
    minutesBefore: number;
    startTime: string;
    dispatchedTelegram: boolean;
    sentAtMs: number;
    sentAt: string;
  }

  interface WeeklyErrorWordEntry {
    word: string;
    typed: string;
    category: string;
    sources: Array<'audio' | 'pitman' | 'typing'>;
    weeklyCount: number;
    lastMissedAtMs: number;
    withinLast7Days: boolean;
    mastered: boolean;
  }

  const REMINDER_STATE_DIR = path.join(os.tmpdir(), 'rp-skill-state');
  const REMINDER_STATE_FILE = path.join(REMINDER_STATE_DIR, 'live-test-reminders.json');
  const LIVE_TEST_REMINDER_STORE = new Map<string, LiveTestReminderRecord>();
  const WEEKLY_ERROR_TREND_STORE = new Map<string, { userId: string; isStaffOrMonitor?: boolean; updatedAt: string; updatedAtMs: number; entries: WeeklyErrorWordEntry[]; overallTopWords?: unknown[] }>();
  const MAX_REMINDER_RECORDS = 200;
  const MAX_TREND_USERS = 400;

  // Hydrate active live-test reminders across restarts (pruned to last 24h)
  try {
    if (fs.existsSync(REMINDER_STATE_FILE)) {
      const rawRem = JSON.parse(fs.readFileSync(REMINDER_STATE_FILE, 'utf8')) as unknown;
      if (Array.isArray(rawRem)) {
        const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
        for (const item of rawRem) {
          const rec = item as LiveTestReminderRecord;
          if (rec && rec.key && typeof rec.sentAtMs === 'number' && rec.sentAtMs >= cutoffMs) {
            LIVE_TEST_REMINDER_STORE.set(rec.key, rec);
          }
        }
      }
    }
  } catch {
    // Non-fatal: fall back to fresh in-memory store
  }

  const persistLiveTestReminders = (): void => {
    try {
      fs.mkdirSync(REMINDER_STATE_DIR, { recursive: true });
      const tmpFile = `${REMINDER_STATE_FILE}.tmp`;
      const data = Array.from(LIVE_TEST_REMINDER_STORE.values()).slice(-MAX_REMINDER_RECORDS);
      fs.writeFileSync(tmpFile, JSON.stringify(data), 'utf8');
      fs.renameSync(tmpFile, REMINDER_STATE_FILE);
    } catch {
      // Non-fatal when filesystem is read-only
    }
  };

  const aggregateServerOverallTopWords = (): unknown[] => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const byStudent = new Map<string, Map<string, { word: string; count: number; sources: Set<string>; within7: boolean; lastMs: number }>>();
    for (const [scopedKey, rec] of WEEKLY_ERROR_TREND_STORE.entries()) {
      if (!rec) continue;
      const uidLow = String(rec.userId || scopedKey.split('::')[0] || '').toLowerCase().trim();
      if (!uidLow || uidLow === 'guest' || uidLow === 'system' || uidLow === 'system_trigger') continue;
      let studentWords = byStudent.get(uidLow);
      if (!studentWords) {
        studentWords = new Map();
        byStudent.set(uidLow, studentWords);
      }
      for (const ent of rec.entries || []) {
        if (!ent || ent.mastered || !ent.word) continue;
        const wLow = ent.word.toLowerCase().trim();
        if (wLow.length < 2) continue;
        const cur = studentWords.get(wLow);
        const cnt = Math.max(1, Number(ent.weeklyCount || 1));
        const seenMs = Number(ent.lastMissedAtMs || 0);
        const within7 = Boolean(ent.withinLast7Days || (seenMs > 0 && (nowMs - seenMs) <= sevenDaysMs));
        if (!cur) {
          studentWords.set(wLow, { word: ent.word, count: cnt, sources: new Set(ent.sources || ['typing']), within7, lastMs: seenMs });
        } else {
          cur.count = Math.max(cur.count, cnt);
          cur.within7 = cur.within7 || within7;
          cur.lastMs = Math.max(cur.lastMs, seenMs);
          (ent.sources || []).forEach(s => cur.sources.add(s));
        }
      }
    }
    const agg = new Map<string, { word: string; count: number; usersCount: number; sources: Set<string>; withinLast7Days: boolean; lastMs: number }>();
    for (const studentWords of byStudent.values()) {
      for (const [wLow, sw] of studentWords.entries()) {
        const prev = agg.get(wLow);
        if (!prev) {
          agg.set(wLow, { word: sw.word, count: sw.count, usersCount: 1, sources: new Set(sw.sources), withinLast7Days: sw.within7, lastMs: sw.lastMs });
        } else {
          prev.count += sw.count;
          prev.usersCount += 1;
          prev.withinLast7Days = prev.withinLast7Days || sw.within7;
          prev.lastMs = Math.max(prev.lastMs, sw.lastMs);
          sw.sources.forEach(s => prev.sources.add(s));
        }
      }
    }
    return Array.from(agg.values())
      .map(item => ({
        word: item.word,
        count: item.count,
        usersCount: item.usersCount,
        sources: item.sources.size ? Array.from(item.sources) : ['typing'],
        withinLast7Days: item.withinLast7Days,
        lastSeenAt: item.lastMs > 0 ? new Date(item.lastMs).toISOString() : new Date().toISOString()
      }))
      .sort((a, b) => (b.count - a.count) || (b.usersCount - a.usersCount))
      .slice(0, 25);
  };

  const sanitizeShortText = (val: unknown, maxLen: number): string =>
    String(val ?? '').replace(/[<>]/g, '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);

  const sanitizeTrendEntries = (raw: unknown): WeeklyErrorWordEntry[] => {
    if (!Array.isArray(raw)) return [];
    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const merged = new Map<string, WeeklyErrorWordEntry>();
    for (let i = 0; i < raw.length && i < 200; i++) {
      const item = raw[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      const word = String(item.word ?? '').replace(/[<>"]/g, '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 48);
      if (word.length < 2) continue;
      const key = word.toLowerCase();
      const countRaw = Number(item.weeklyCount ?? item.wrongCount ?? item.count ?? 1);
      const weeklyCount = Number.isFinite(countRaw) ? Math.max(1, Math.min(9999, Math.round(countRaw))) : 1;
      let lastMs = Number(item.lastMissedAtMs ?? item.updatedAtMs ?? 0);
      if (!Number.isFinite(lastMs) || lastMs <= 0) {
        const parsed = item.lastMissedAt ? Date.parse(String(item.lastMissedAt)) : NaN;
        lastMs = Number.isFinite(parsed) && parsed > 0 ? parsed : nowMs;
      }
      const rawSrc = Array.isArray(item.sources)
        ? item.sources
        : (Array.isArray(item.sourceTypes) ? item.sourceTypes : [item.sourceType ?? 'audio']);
      const srcSet = new Set<'audio' | 'pitman' | 'typing'>();
      for (const s of rawSrc) {
        const low = String(s ?? '').toLowerCase().trim();
        if (low === 'audio' || low === 'pitman' || low === 'typing') srcSet.add(low);
      }
      if (srcSet.size === 0) srcSet.add('audio');
      const existing = merged.get(key);
      if (existing) {
        existing.weeklyCount = Math.min(9999, existing.weeklyCount + weeklyCount);
        existing.lastMissedAtMs = Math.max(existing.lastMissedAtMs, lastMs);
        existing.withinLast7Days = (nowMs - existing.lastMissedAtMs) <= sevenDaysMs;
        for (const s of srcSet) {
          if (!existing.sources.includes(s)) existing.sources.push(s);
        }
        existing.mastered = Boolean(item.mastered);
      } else {
        merged.set(key, {
          word,
          typed: sanitizeShortText(item.typed, 48),
          category: sanitizeShortText(item.category, 48),
          sources: Array.from(srcSet),
          weeklyCount,
          lastMissedAtMs: lastMs,
          withinLast7Days: (nowMs - lastMs) <= sevenDaysMs,
          mastered: Boolean(item.mastered),
        });
      }
    }
    return Array.from(merged.values())
      .sort((a, b) => {
        if (a.withinLast7Days !== b.withinLast7Days) return a.withinLast7Days ? -1 : 1;
        if (b.weeklyCount !== a.weeklyCount) return b.weeklyCount - a.weeklyCount;
        return b.lastMissedAtMs - a.lastMissedAtMs;
      })
      .slice(0, 80);
  };

  const buildScopedUserKey = (userId: string, sessionToken: string): string => {
    const cleanUid = userId.toLowerCase().trim();
    const tokenHash = crypto.createHash('sha256').update(`${cleanUid}::${sessionToken}`).digest('hex').slice(0, 16);
    return `${cleanUid}::${tokenHash}`;
  };

  const forwardGasActionSafe = async (action: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    const gasUrl = resolveGasEndpoint();
    if (!gasUrl) return null;
    const attemptUrl = async (targetUrl: string): Promise<Record<string, unknown> | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const resp = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8', Accept: 'application/json' },
          body: JSON.stringify({ action, payload }),
          signal: controller.signal,
        });
        const text = await resp.text();
        clearTimeout(timer);
        const trimmed = text.trim();
        if (!trimmed.startsWith('{')) return null;
        return JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        clearTimeout(timer);
        return null;
      }
    };
    const primary = await attemptUrl(gasUrl);
    if (primary) return primary;
    if (gasUrl !== SERVER_DEFAULT_APPS_SCRIPT_URL) {
      const fb = await attemptUrl(SERVER_DEFAULT_APPS_SCRIPT_URL);
      if (fb) {
        serverEnvGasEndpointBroken = true;
        return fb;
      }
    }
    return null;
  };

  const isBatchAllowedByServerPerms = (rawPerms: string, batchStr: string): boolean => {
    const cleanPerms = String(rawPerms || '').trim();
    if (!cleanPerms || cleanPerms.toUpperCase() === 'ALL' || cleanPerms === '*') return true;
    const segs = cleanPerms.split(';').map((s) => s.trim()).filter(Boolean);
    let matBatches = '';
    let upBatches = '';
    let blockedBatches = '';
    for (const seg of segs) {
      const up = seg.toUpperCase();
      if (up.startsWith('MAT_BATCHES=')) matBatches = seg.slice(12).trim();
      else if (up.startsWith('BATCHES=')) upBatches = seg.slice(8).trim();
      else if (up.startsWith('MAT_BLOCKED=')) blockedBatches = seg.slice(12).trim();
    }
    const parseList = (val: string): string[] | 'ALL' => {
      const t = String(val || '').trim();
      if (!t || t.toUpperCase() === 'ALL' || t === '*') return 'ALL';
      if (t.toUpperCase() === 'NONE') return [];
      const items = t.split(',').map((x) => x.trim()).filter(Boolean);
      return items.some((x) => x.toUpperCase() === 'ALL' || x === '*') ? 'ALL' : items;
    };
    const matList = parseList(matBatches || 'ALL');
    const upList = parseList(upBatches || 'ALL');
    const blkParsed = parseList(blockedBatches || 'NONE');
    const blocked = Array.isArray(blkParsed) ? blkParsed.map((b) => b.toLowerCase()) : [];
    const hasAllow = Array.isArray(matList) || Array.isArray(upList);
    if (!hasAllow && blocked.length === 0) return true;
    const parts = String(batchStr || '').split(/[,;|]/).map((s) => {
      const t = s.trim();
      if (!t || t === '-') return '';
      const low = t.toLowerCase();
      if (low === 'general batch' || low === 'free tier' || low === 'rp-trial') return 'rp-trail';
      return low;
    }).filter(Boolean);
    if (!hasAllow) {
      if (parts.length === 0) return blocked.length === 0;
      return parts.some((p) => !blocked.includes(p));
    }
    const allowList = (Array.isArray(matList) ? matList : (Array.isArray(upList) ? upList : [])).map((b) => b.toLowerCase());
    if (parts.length === 0) return false;
    return parts.some((p) => allowList.includes(p) && !blocked.includes(p));
  };

  const verifySessionWithGas = async (
    userId: string,
    sessionToken: string
  ): Promise<{ valid: boolean; role: string; adminPermissions: string; batch: string; isMemberAllAccess?: boolean; memberIncludedBatches?: string }> => {
    if (!userId || !sessionToken || userId.toUpperCase() === 'GUEST') {
      return { valid: false, role: '', adminPermissions: 'ALL', batch: '' };
    }
    const verifyKey = buildScopedUserKey(userId, sessionToken);
    const cached = SESSION_VERIFY_CACHE.get(verifyKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        valid: cached.valid,
        role: cached.role,
        adminPermissions: cached.adminPermissions,
        batch: cached.batch,
        isMemberAllAccess: cached.isMemberAllAccess,
        memberIncludedBatches: cached.memberIncludedBatches,
      };
    }
    const res = await forwardGasActionSafe('verifySessionToken', {
      userId,
      authUserId: userId,
      sessionToken,
      authSessionToken: sessionToken,
      strictAuth: true,
    });
    if (res && res.valid === true) {
      const verified = {
        valid: true,
        role: String(res.userRole || 'user').toLowerCase().trim(),
        adminPermissions: String(res.adminPermissions || 'ALL').trim() || 'ALL',
        batch: String(res.batch || 'RP-Trail').trim() || 'RP-Trail',
        isMemberAllAccess: Boolean(res.isMemberAllAccess),
        memberIncludedBatches: String(res.memberIncludedBatches || '').trim(),
      };
      if (SESSION_VERIFY_CACHE.size >= 400) {
        const oldest = SESSION_VERIFY_CACHE.keys().next().value;
        if (oldest) SESSION_VERIFY_CACHE.delete(oldest);
      }
      SESSION_VERIFY_CACHE.set(verifyKey, { ...verified, expiresAt: Date.now() + 45000 });
      return verified;
    }
    SESSION_VERIFY_CACHE.delete(verifyKey);
    return { valid: false, role: '', adminPermissions: 'ALL', batch: '' };
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, service: 'rp-skill-portal', ts: new Date().toISOString(), uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/api/live-test-reminders', apiAuxLimiter, async (req: Request, res: Response) => {
    const cookieTok = getPortalSessionTokenCookie(req);
    const authUserId = sanitizeShortText(req.header('x-rp-user-id') || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
    if (!sessionCheck.valid) {
      res.status(401).json({ success: false, message: 'Invalid or expired session.' });
      return;
    }
    const nowMs = Date.now();
    const maxAgeMs = 24 * 60 * 60 * 1000;
    const callerBatchesLow = String(sessionCheck.batch || 'RP-Trail')
      .split(/[,;|]+/)
      .map((b) => b.trim().toLowerCase())
      .filter(Boolean);
    if (sessionCheck.memberIncludedBatches) {
      for (const mb of sessionCheck.memberIncludedBatches.split(/[,;|]+/).map((b) => b.trim().toLowerCase()).filter(Boolean)) {
        if (!callerBatchesLow.includes(mb)) callerBatchesLow.push(mb);
      }
    }
    if (!callerBatchesLow.includes('rp-trail')) callerBatchesLow.push('rp-trail');
    const isAllAccessMember = Boolean(sessionCheck.isMemberAllAccess);
    const active: LiveTestReminderRecord[] = [];
    for (const [k, rec] of LIVE_TEST_REMINDER_STORE.entries()) {
      if ((nowMs - rec.sentAtMs) > maxAgeMs) {
        LIVE_TEST_REMINDER_STORE.delete(k);
        continue;
      }
      const targetParts = String(rec.targetBatch || 'ALL')
        .split(/[,;|]+/)
        .map((b) => b.trim().toLowerCase())
        .filter(Boolean);
      const isGlobalReminder =
        targetParts.length === 0 ||
        targetParts.some((b) => b === 'all' || b === 'all_batches' || b === 'public' || b === '-');
      if (sessionCheck.role === 'admin') {
        const matchesPersonalBatch = targetParts.some((b) => callerBatchesLow.includes(b === 'rp-trial' ? 'rp-trail' : b));
        if (!isGlobalReminder && !matchesPersonalBatch && !isBatchAllowedByServerPerms(sessionCheck.adminPermissions, rec.targetBatch)) {
          continue;
        }
      } else if (sessionCheck.role !== 'superadmin' && !isAllAccessMember) {
        const matchesUserBatch = isGlobalReminder || targetParts.some((b) => callerBatchesLow.includes(b === 'rp-trial' ? 'rp-trail' : b));
        if (!matchesUserBatch) continue;
      }
      active.push(rec);
    }
    active.sort((a, b) => b.sentAtMs - a.sentAtMs);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, reminders: active.slice(0, 60) });
  });

  app.post('/api/live-test-reminders', apiAuxLimiter, express.json({ limit: '128kb' }), async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
      const cookieTok = getPortalSessionTokenCookie(req);
      const authUserId = sanitizeShortText(req.header('x-rp-user-id') || body.authUserId || (cookieTok.valid ? cookieTok.userId : ''), 80);
      const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || body.authSessionToken || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
      if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
        res.status(401).json({ success: false, message: 'Authentication required to record live test reminders.' });
        return;
      }

      const liveTestId = String(body.liveTestId ?? '').replace(/[^a-zA-Z0-9_.:-]/g, '').trim().slice(0, 80);
      if (!liveTestId) {
        res.status(400).json({ success: false, message: 'Valid liveTestId is required.' });
        return;
      }

      const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
      if (!sessionCheck.valid) {
        res.status(401).json({ success: false, message: 'Invalid or expired session.' });
        return;
      }

      const minutesBeforeRaw = Number(body.minutesBefore ?? 15);
      const minutesBefore = Number.isFinite(minutesBeforeRaw) ? Math.max(1, Math.min(1440, Math.round(minutesBeforeRaw))) : 15;
      const isVerifiedAdmin = sessionCheck.role === 'admin' || sessionCheck.role === 'superadmin';
      if (!isVerifiedAdmin) {
        res.status(403).json({ success: false, message: 'Administrator authorization required to dispatch live test reminders.' });
        return;
      }
      const requestedChannelRaw = sanitizeShortText(body.deliveryChannel || (body.dispatchTelegram === true ? 'telegram' : 'both'), 20).toLowerCase();
      const deliveryChannel = (requestedChannelRaw === 'email' || requestedChannelRaw === 'telegram' || requestedChannelRaw === 'both')
        ? requestedChannelRaw
        : 'telegram';
      const wantsDispatch = isVerifiedAdmin && (
        body.dispatchTelegram === true ||
        body.dispatchEmail === true ||
        deliveryChannel === 'email' ||
        deliveryChannel === 'both'
      );
      const forceDispatch = wantsDispatch && body.force === true;
      const statusMode = sanitizeShortText(body.statusMode || '', 24).toLowerCase();
      const key = `${liveTestId}::${statusMode || 'upcoming'}::${minutesBefore}m::${deliveryChannel}`;
      const existing = LIVE_TEST_REMINDER_STORE.get(key);
      if (existing && !forceDispatch && !(wantsDispatch && !existing.dispatchedTelegram)) {
        res.json({ success: true, alreadySent: true, dispatchedTelegram: Boolean(existing.dispatchedTelegram), reminder: existing });
        return;
      }
      const title = sanitizeShortText(body.title || 'Scheduled Live Test', 140);
      const category = sanitizeShortText(body.category || 'LIVE TEST', 30).toUpperCase();
      const targetBatch = sanitizeShortText(body.targetBatch || 'ALL', 80);
      if (sessionCheck.role === 'admin' && !isBatchAllowedByServerPerms(sessionCheck.adminPermissions, targetBatch)) {
        res.status(403).json({ success: false, message: 'Forbidden: Target batch is outside your assigned Admin scope.' });
        return;
      }
      const startTime = sanitizeShortText(body.startTime || '', 64);

      let dispatchedTelegram = Boolean(existing?.dispatchedTelegram);
      let gasRes: Record<string, unknown> | null = null;
      if (wantsDispatch) {
        gasRes = await forwardGasActionSafe('dispatchLiveTestAutoReminder', {
          authUserId,
          authSessionToken,
          liveTestId,
          title,
          category,
          targetBatch,
          minutesBefore,
          startTime,
          statusMode,
          deliveryChannel,
          force: forceDispatch || Boolean(existing && !existing.dispatchedTelegram),
        });
        dispatchedTelegram = Boolean(gasRes && (gasRes.dispatchedTelegram || gasRes.success));
      }

      const record: LiveTestReminderRecord = {
        key,
        liveTestId,
        title,
        category,
        targetBatch,
        minutesBefore,
        startTime,
        dispatchedTelegram,
        sentAtMs: Date.now(),
        sentAt: new Date().toISOString(),
      };
      if (!wantsDispatch || dispatchedTelegram) {
        if (LIVE_TEST_REMINDER_STORE.size >= MAX_REMINDER_RECORDS) {
          const oldestKey = LIVE_TEST_REMINDER_STORE.keys().next().value;
          if (oldestKey) LIVE_TEST_REMINDER_STORE.delete(oldestKey);
        }
        LIVE_TEST_REMINDER_STORE.set(key, record);
        persistLiveTestReminders();
      }
      const gasSuccess = gasRes ? (gasRes.success !== false) : true;
      const gasMsg = gasRes && typeof gasRes.message === 'string' ? gasRes.message : '';
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: wantsDispatch ? gasSuccess : true,
        alreadySent: false,
        dispatchedTelegram,
        reminder: record,
        ...(gasMsg ? { message: gasMsg } : {}),
      });
    } catch {
      res.status(500).json({ success: false, message: 'Unable to record live test reminder.' });
    }
  });

  app.get('/api/weekly-error-trend', apiAuxLimiter, async (req: Request, res: Response) => {
    try {
      const cookieTok = getPortalSessionTokenCookie(req);
      const userId = sanitizeShortText(req.header('x-rp-user-id') || req.query.userId || (cookieTok.valid ? cookieTok.userId : ''), 80);
      const sessionToken = sanitizeShortText(req.header('x-rp-session-token') || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
      const includeOverall = String(req.query.includeOverall ?? 'true').toLowerCase() !== 'false';
      const bypassCache = String(req.query.refresh ?? '') === '1';
      if (!userId || !sessionToken || userId.toUpperCase() === 'GUEST') {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      const scopedKey = buildScopedUserKey(userId, sessionToken);
      const cached = WEEKLY_ERROR_TREND_STORE.get(scopedKey);
      const hasCachedOverall = Boolean(cached && Array.isArray(cached.overallTopWords) && cached.overallTopWords.length > 0);
      if (!bypassCache && cached && (!includeOverall || hasCachedOverall) && (Date.now() - cached.updatedAtMs) < 90000) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          success: true,
          weeklyErrorTrend: { userId, updatedAt: cached.updatedAt, entries: cached.entries },
          overallTopWords: cached.overallTopWords || []
        });
        return;
      }
      const gasRes = await forwardGasActionSafe('getWeeklyErrorTrend', {
        userId,
        authUserId: userId,
        authSessionToken: sessionToken,
        includeOverall
      }).catch(() => null);
      if (gasRes && (gasRes.sessionInvalid === true || gasRes.unauthorized === true)) {
        WEEKLY_ERROR_TREND_STORE.delete(scopedKey);
        res.status(401).json({ success: false, sessionInvalid: true, message: 'Invalid or expired session.' });
        return;
      }
      if (gasRes && gasRes.success && gasRes.weeklyErrorTrend && typeof gasRes.weeklyErrorTrend === 'object') {
        const trendObj = gasRes.weeklyErrorTrend as { userId?: string; isStaffOrMonitor?: boolean; updatedAt?: string; entries?: unknown; overallTopWords?: unknown };
        const returnedUid = String(trendObj.userId || '').trim().toLowerCase();
        if (returnedUid && returnedUid !== userId.toLowerCase()) {
          res.status(403).json({ success: false, message: 'User mismatch on weekly error trend.' });
          return;
        }
        const cleanEntries = sanitizeTrendEntries(trendObj.entries);
        let rawOverall = Array.isArray(gasRes.overallTopWords)
          ? gasRes.overallTopWords
          : (Array.isArray(trendObj.overallTopWords) ? trendObj.overallTopWords : []);
        if (includeOverall && Boolean(trendObj.isStaffOrMonitor) && rawOverall.length === 0) {
          rawOverall = aggregateServerOverallTopWords();
        }
        const snap = {
          userId,
          isStaffOrMonitor: Boolean(trendObj.isStaffOrMonitor),
          updatedAt: String(trendObj.updatedAt || new Date().toISOString()),
          updatedAtMs: Date.now(),
          entries: cleanEntries,
          overallTopWords: rawOverall
        };
        if (WEEKLY_ERROR_TREND_STORE.size >= MAX_TREND_USERS) {
          const oldest = WEEKLY_ERROR_TREND_STORE.keys().next().value;
          if (oldest) WEEKLY_ERROR_TREND_STORE.delete(oldest);
        }
        WEEKLY_ERROR_TREND_STORE.set(scopedKey, snap);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          success: true,
          weeklyErrorTrend: { userId, updatedAt: snap.updatedAt, entries: cleanEntries },
          overallTopWords: rawOverall
        });
        return;
      }
      if (!cached) {
        res.status(503).json({ success: false, message: 'Unable to fetch weekly error trend right now. Please retry.' });
        return;
      }
      const fallbackOverall = (includeOverall && Boolean(cached.isStaffOrMonitor)) ? aggregateServerOverallTopWords() : [];
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        weeklyErrorTrend: { userId, updatedAt: cached.updatedAt, entries: cached.entries },
        overallTopWords: fallbackOverall
      });
    } catch {
      res.status(500).json({ success: false, message: 'Unable to fetch weekly error trend.' });
    }
  });

  app.post('/api/weekly-error-trend', apiAuxLimiter, express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
      const cookieTok = getPortalSessionTokenCookie(req);
      const userId = sanitizeShortText(req.header('x-rp-user-id') || body.userId || body.authUserId || (cookieTok.valid ? cookieTok.userId : ''), 80);
      const sessionToken = sanitizeShortText(req.header('x-rp-session-token') || body.authSessionToken || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
      if (!userId || !sessionToken || userId.toUpperCase() === 'GUEST') {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      const entries = sanitizeTrendEntries(body.entries ?? body.words ?? []);

      // Verify session & persist in Apps Script FIRST before mutating or evicting server-side caches
      const gasRes = await forwardGasActionSafe('saveWeeklyErrorTrend', {
        userId,
        authUserId: userId,
        authSessionToken: sessionToken,
        entries,
      }).catch(() => null);

      if (gasRes && (gasRes.sessionInvalid === true || gasRes.unauthorized === true)) {
        res.status(401).json({ success: false, sessionInvalid: true, message: 'Invalid or expired session.' });
        return;
      }
      if (!gasRes) {
        res.status(503).json({ success: false, message: 'Portal service temporarily unreachable. Please retry.' });
        return;
      }
      if (gasRes.success !== true) {
        res.status(502).json({
          success: false,
          message: typeof gasRes.message === 'string' && gasRes.message.trim()
            ? gasRes.message
            : 'Could not save weekly error trend right now. Please retry.'
        });
        return;
      }

      const gasTrendObj = (gasRes.weeklyErrorTrend && typeof gasRes.weeklyErrorTrend === 'object')
        ? (gasRes.weeklyErrorTrend as Record<string, unknown>)
        : null;
      const isStaffOrMonitor = Boolean(gasTrendObj && gasTrendObj.isStaffOrMonitor === true);

      const scopedKey = buildScopedUserKey(userId, sessionToken);
      const userPrefix = `${userId.toLowerCase().trim()}::`;
      for (const existingKey of Array.from(WEEKLY_ERROR_TREND_STORE.keys())) {
        if (existingKey.startsWith(userPrefix) && existingKey !== scopedKey) {
          WEEKLY_ERROR_TREND_STORE.delete(existingKey);
        } else {
          const otherRec = WEEKLY_ERROR_TREND_STORE.get(existingKey);
          if (otherRec && otherRec.isStaffOrMonitor) otherRec.overallTopWords = undefined;
          if (otherRec && existingKey !== scopedKey) otherRec.overallTopWords = undefined;
        }
      }
      const prevCached = WEEKLY_ERROR_TREND_STORE.get(scopedKey);
      const snap = {
        userId,
        isStaffOrMonitor,
        updatedAt: new Date().toISOString(),
        updatedAtMs: Date.now(),
        entries,
        overallTopWords: isStaffOrMonitor ? prevCached?.overallTopWords : undefined
      };
      if (WEEKLY_ERROR_TREND_STORE.size >= MAX_TREND_USERS) {
        const oldest = WEEKLY_ERROR_TREND_STORE.keys().next().value;
        if (oldest) WEEKLY_ERROR_TREND_STORE.delete(oldest);
      }
      WEEKLY_ERROR_TREND_STORE.set(scopedKey, snap);

      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, weeklyErrorTrend: { userId, updatedAt: snap.updatedAt, entries } });
    } catch {
      res.status(500).json({ success: false, message: 'Unable to save weekly error trend.' });
    }
  });

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    const prodLogo = path.resolve(__dirname, 'dist', 'logo.png');
    const devLogo = path.resolve(__dirname, 'public', 'logo.png');
    const logoPath = fs.existsSync(prodLogo) ? prodLogo : devLogo;
    if (fs.existsSync(logoPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(logoPath);
      return;
    }
    res.redirect(302, '/logo.png');
  });

  app.head('/api/media-proxy', apiMediaLimiter, (req: Request, res: Response) => {
    handleMediaProxy(req, res).catch(() => {
      if (!res.headersSent) res.status(500).end();
    });
  });

  app.get('/api/media-proxy', apiMediaLimiter, (req: Request, res: Response) => {
    handleMediaProxy(req, res).catch(() => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Media proxy error' });
      }
    });
  });

  const GS_BINARY_PATH = '/usr/bin/gs';
  const MAX_WATERMARK_PDF_BYTES = 450 * 1024 * 1024;
  const MAX_CONCURRENT_GS_JOBS = 3;
  let activeGsJobs = 0;
  const waitForGsSlot = async (maxWaitMs = 15000): Promise<boolean> => {
    const start = Date.now();
    while (activeGsJobs >= MAX_CONCURRENT_GS_JOBS) {
      if (Date.now() - start >= maxWaitMs) return false;
      await new Promise((r) => setTimeout(r, 350));
    }
    return true;
  };

  const safeUnlinkFile = (filePath: string) => {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  };

  const sanitizeWatermarkForPostScript = (raw: string): string => {
    const ascii = String(raw || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    const finalTxt = ascii || 'RP Skill Portal';
    return finalTxt.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  };

  const hasPdfFileMagicHeader = (filePath: string): boolean => {
    try {
      const fd = fs.openSync(filePath, 'r');
      try {
        const buf = Buffer.alloc(16);
        const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
        const head = buf.subarray(0, bytesRead).toString('latin1').trimStart();
        return head.startsWith('%PDF-');
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return false;
    }
  };

  let cachedGsFontCfg: { fontmapDir: string; fontPathArg: string; bandFontName: string } | null = null;
  const ensureGsFontmapConfig = () => {
    if (cachedGsFontCfg) return cachedGsFontCfg;
    const libDir = '/usr/share/fonts/truetype/liberation';
    const dejavuDir = '/usr/share/fonts/truetype/dejavu';
    const hasLib = fs.existsSync(path.join(libDir, 'LiberationSans-Bold.ttf'));
    const hasDeja = fs.existsSync(path.join(dejavuDir, 'DejaVuSans-Bold.ttf'));
    const fontDirs = [hasLib ? libDir : '', hasDeja ? dejavuDir : ''].filter(Boolean);
    const sansReg = hasLib ? `${libDir}/LiberationSans-Regular.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSans.ttf` : '');
    const sansBold = hasLib ? `${libDir}/LiberationSans-Bold.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSans-Bold.ttf` : '');
    const sansIt = hasLib ? `${libDir}/LiberationSans-Italic.ttf` : sansReg;
    const sansBdIt = hasLib ? `${libDir}/LiberationSans-BoldItalic.ttf` : sansBold;
    const serifReg = hasLib ? `${libDir}/LiberationSerif-Regular.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSerif.ttf` : sansReg);
    const serifBold = hasLib ? `${libDir}/LiberationSerif-Bold.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSerif-Bold.ttf` : sansBold);
    const serifIt = hasLib ? `${libDir}/LiberationSerif-Italic.ttf` : serifReg;
    const serifBdIt = hasLib ? `${libDir}/LiberationSerif-BoldItalic.ttf` : serifBold;
    const monoReg = hasLib ? `${libDir}/LiberationMono-Regular.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSansMono.ttf` : sansReg);
    const monoBold = hasLib ? `${libDir}/LiberationMono-Bold.ttf` : (hasDeja ? `${dejavuDir}/DejaVuSansMono-Bold.ttf` : sansBold);
    const monoIt = hasLib ? `${libDir}/LiberationMono-Italic.ttf` : monoReg;
    const monoBdIt = hasLib ? `${libDir}/LiberationMono-BoldItalic.ttf` : monoBold;
    const fontmapDir = path.join(os.tmpdir(), 'rp-gs-fonts');
    try {
      if (sansReg && sansBold) {
        fs.mkdirSync(fontmapDir, { recursive: true });
        const entries = [
          `/Helvetica (${sansReg}) ;`,
          `/Helvetica-Bold (${sansBold}) ;`,
          `/Helvetica-Oblique (${sansIt}) ;`,
          `/Helvetica-BoldOblique (${sansBdIt}) ;`,
          `/NimbusSans-Regular (${sansReg}) ;`,
          `/NimbusSans-Bold (${sansBold}) ;`,
          `/NimbusSans-Italic (${sansIt}) ;`,
          `/NimbusSans-BoldItalic (${sansBdIt}) ;`,
          hasDeja ? `/DejaVuSans (${dejavuDir}/DejaVuSans.ttf) ;` : '',
          hasDeja ? `/DejaVuSans-Bold (${dejavuDir}/DejaVuSans-Bold.ttf) ;` : '',
          hasLib ? `/LiberationSans (${libDir}/LiberationSans-Regular.ttf) ;` : '',
          hasLib ? `/LiberationSans-Bold (${libDir}/LiberationSans-Bold.ttf) ;` : '',
          `/Times-Roman (${serifReg}) ;`,
          `/Times-Bold (${serifBold}) ;`,
          `/Times-Italic (${serifIt}) ;`,
          `/Times-BoldItalic (${serifBdIt}) ;`,
          `/Courier (${monoReg}) ;`,
          `/Courier-Bold (${monoBold}) ;`,
          `/Courier-Oblique (${monoIt}) ;`,
          `/Courier-BoldOblique (${monoBdIt}) ;`,
          `/Symbol (${sansReg}) ;`,
          `/ZapfDingbats (${sansReg}) ;`,
        ].filter(Boolean).join('\n') + '\n';
        fs.writeFileSync(path.join(fontmapDir, 'Fontmap.GS'), entries);
      }
    } catch {}
    cachedGsFontCfg = {
      fontmapDir: fs.existsSync(path.join(fontmapDir, 'Fontmap.GS')) ? fontmapDir : '',
      fontPathArg: fontDirs.join(':'),
      bandFontName: hasLib ? 'LiberationSans-Bold' : (hasDeja ? 'DejaVuSans-Bold' : 'Helvetica-Bold'),
    };
    return cachedGsFontCfg;
  };

  const stampLargePdfFileWithGhostscript = (
    inputPath: string,
    outputPath: string,
    watermarkText: string,
    timeoutMs = 480000
  ): Promise<void> => {
    const safePsText = sanitizeWatermarkForPostScript(watermarkText);
    const fontCfg = ensureGsFontmapConfig();
    const psJobId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const tmpPsPath = path.join(os.tmpdir(), `rp-wm-ps-${psJobId}.ps`);
    const buildPsScript = (fontName: string) => `/RPWmText (${safePsText}) def
/RPWmBand 28 def
/RPWmFontObj /${fontName} findfont def
<<
/BeginPage {
  pop
  clippath pathbbox
  /rpUy exch def /rpUx exch def /rpLy exch def /rpLx exch def
  /rpW rpUx rpLx sub def /rpH rpUy rpLy sub def
  rpH RPWmBand 2 mul gt rpW 0 gt and {
    rpH RPWmBand sub rpH div /rpS exch def
    rpLx rpW 1 rpS sub mul 2 div add rpLy translate
    rpS rpS scale
    rpLx neg rpLy neg translate
  } if
}
/EndPage {
  2 eq { pop false } {
    pop gsave
    currentpagedevice /HWResolution known { /rpHW currentpagedevice /HWResolution get def } { /rpHW [72 72] def } ifelse
    [rpHW 0 get 72 div 0 0 rpHW 1 get 72 div 0 0] setmatrix
    initclip clippath pathbbox
    /rpUy exch def /rpUx exch def /rpLy exch def /rpLx exch def
    /rpW rpUx rpLx sub def /rpH rpUy rpLy sub def
    rpW 20 gt rpH 20 gt and {
      rpH RPWmBand 2 mul gt { RPWmBand } { rpH 0.12 mul } ifelse /rpEffBand exch def
      0.99 0.945 0.945 setrgbcolor
      rpLx rpUy rpEffBand sub rpW rpEffBand rectfill
      0.725 0.11 0.11 setrgbcolor
      0.85 setlinewidth
      rpLx rpUy rpEffBand sub moveto rpUx rpUy rpEffBand sub lineto stroke
      9.5 /rpFs exch def
      rpEffBand 24 lt { rpEffBand 0.4 mul /rpFs exch def } if
      RPWmFontObj rpFs scalefont setfont
      RPWmText stringwidth pop /rpTw exch def
      rpTw rpW 28 sub gt rpTw 0 gt and {
        rpFs rpW 28 sub rpTw div mul /rpFs exch def
        rpFs 5.5 lt { 5.5 /rpFs exch def } if
        RPWmFontObj rpFs scalefont setfont
        RPWmText stringwidth pop /rpTw exch def
      } if
      rpLx rpW rpTw sub 2 div add rpUy rpEffBand 2 div sub rpFs 0.34 mul sub moveto
      RPWmText show
    } if
    grestore true
  } ifelse
}
>> setpagedevice
`;
    const buildGsArgs = (strictCompat: boolean) => {
      const a: string[] = [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-dPDFSTOPONERROR=false',
        '-dNumRenderingThreads=2',
      ];
      if (fontCfg.fontmapDir) {
        a.push('-I', fontCfg.fontmapDir);
      }
      if (fontCfg.fontPathArg) {
        a.push(`-sFONTPATH=${fontCfg.fontPathArg}`);
      }
      a.push(
        '-sDEVICE=pdfwrite',
        '-dUseCropBox',
        '-dAutoRotatePages=/None',
        '-dPassThroughJPEGImages=true',
        '-dDownsampleColorImages=false',
        '-dDownsampleGrayImages=false',
        '-dDownsampleMonoImages=false',
        '-dCompressFonts=true'
      );
      if (strictCompat) {
        a.push('-dCompatibilityLevel=1.4');
      }
      a.push(`-sOutputFile=${outputPath}`, '-f', tmpPsPath, inputPath);
      return a;
    };
    const runOnce = (strictCompat: boolean, fontName: string) =>
      new Promise<void>((resolve, reject) => {
        try {
          fs.writeFileSync(tmpPsPath, buildPsScript(fontName), 'utf8');
        } catch (writeErr) {
          reject(new Error(`gs ps write failed: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`));
          return;
        }
        execFile(GS_BINARY_PATH, buildGsArgs(strictCompat), { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, _stdout, stderr) => {
          if (err) {
            const detail = String(stderr || err.message || '').slice(0, 300);
            reject(new Error(`gs failed (${strictCompat ? '1.4' : 'default'}/${fontName}): ${detail}`));
            return;
          }
          resolve();
        });
      });
    return runOnce(true, fontCfg.bandFontName).catch((firstErr) => {
      safeUnlinkFile(outputPath);
      return runOnce(false, fontCfg.bandFontName).catch((secondErr) => {
        safeUnlinkFile(outputPath);
        if (fontCfg.bandFontName === 'Helvetica-Bold') {
          console.warn('[watermark-pdf] Ghostscript error:', firstErr?.message, '| retry:', secondErr?.message);
          throw secondErr;
        }
        return runOnce(false, 'Helvetica-Bold').catch((thirdErr) => {
          console.warn('[watermark-pdf] Ghostscript error:', firstErr?.message, '| retry:', secondErr?.message, '| fallback:', thirdErr?.message);
          throw thirdErr;
        });
      });
    }).finally(() => {
      safeUnlinkFile(tmpPsPath);
    });
  };

  const streamWatermarkedFileToResponse = (
    res: Response,
    outputPath: string,
    requestedFilename: string,
    cleanupPaths: string[]
  ) => {
    let cleaned = false;
    const cleanupAll = () => {
      if (cleaned) return;
      cleaned = true;
      for (const p of cleanupPaths) safeUnlinkFile(p);
    };
    let stat: fs.Stats;
    try {
      stat = fs.statSync(outputPath);
    } catch {
      cleanupAll();
      if (!res.headersSent) res.status(500).json({ error: 'Watermarked PDF output missing.' });
      return;
    }
    if (!stat.size || !hasPdfFileMagicHeader(outputPath)) {
      cleanupAll();
      if (!res.headersSent) res.status(500).json({ error: 'Failed to produce valid watermarked PDF.' });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', buildSafeAttachmentHeader(requestedFilename || 'document.pdf', 'application/pdf', 'pdf'));
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-RP-Watermarked', 'ghostscript-top-band');

    const stream = fs.createReadStream(outputPath);
    res.on('close', () => {
      stream.destroy();
      cleanupAll();
    });
    stream.on('error', () => {
      cleanupAll();
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
  };

  interface WatermarkJobEntry {
    jobId: string;
    cacheKey: string;
    ownerUid: string;
    status: 'queued' | 'downloading' | 'watermarking' | 'ready' | 'error';
    stage: string;
    receivedBytes: number;
    totalBytes: number;
    token: string;
    outputPath: string;
    outputSize: number;
    filename: string;
    error: string;
    createdAt: number;
    updatedAt: number;
  }
  const WATERMARK_JOBS = new Map<string, WatermarkJobEntry>();
  const WATERMARK_ARTIFACTS = new Map<string, { filePath: string; size: number; filename: string; expiresAt: number; jobId: string; ownerUid: string }>();
  const WATERMARK_JOB_TTL_MS = 20 * 60 * 1000;
  const MAX_WATERMARK_ARTIFACTS_BYTES = 1200 * 1024 * 1024;
  let totalWatermarkArtifactBytes = 0;

  const cleanupExpiredWatermarkJobs = () => {
    const now = Date.now();
    for (const [tok, art] of WATERMARK_ARTIFACTS.entries()) {
      if (now >= art.expiresAt || !fs.existsSync(art.filePath)) {
        WATERMARK_ARTIFACTS.delete(tok);
        totalWatermarkArtifactBytes = Math.max(0, totalWatermarkArtifactBytes - art.size);
        safeUnlinkFile(art.filePath);
      }
    }
    for (const [jid, j] of WATERMARK_JOBS.entries()) {
      if (now - j.updatedAt > WATERMARK_JOB_TTL_MS) {
        if (j.token && WATERMARK_ARTIFACTS.has(j.token)) {
          const a = WATERMARK_ARTIFACTS.get(j.token);
          WATERMARK_ARTIFACTS.delete(j.token);
          if (a) {
            totalWatermarkArtifactBytes = Math.max(0, totalWatermarkArtifactBytes - a.size);
            safeUnlinkFile(a.filePath);
          }
        } else if (j.outputPath) {
          safeUnlinkFile(j.outputPath);
        }
        WATERMARK_JOBS.delete(jid);
      }
    }
  };
  const wmCleanupTimer = setInterval(cleanupExpiredWatermarkJobs, 60 * 1000);
  if (typeof wmCleanupTimer.unref === 'function') wmCleanupTimer.unref();

  const registerWatermarkArtifact = (job: WatermarkJobEntry, filePath: string, size: number) => {
    cleanupExpiredWatermarkJobs();
    while (totalWatermarkArtifactBytes + size > MAX_WATERMARK_ARTIFACTS_BYTES && WATERMARK_ARTIFACTS.size > 0) {
      const oldestTok = WATERMARK_ARTIFACTS.keys().next().value;
      if (!oldestTok) break;
      const oldest = WATERMARK_ARTIFACTS.get(oldestTok);
      WATERMARK_ARTIFACTS.delete(oldestTok);
      if (oldest) {
        totalWatermarkArtifactBytes = Math.max(0, totalWatermarkArtifactBytes - oldest.size);
        safeUnlinkFile(oldest.filePath);
      }
    }
    const token = crypto.randomBytes(18).toString('hex');
    WATERMARK_ARTIFACTS.set(token, {
      filePath,
      size,
      filename: job.filename || 'document.pdf',
      expiresAt: Date.now() + WATERMARK_JOB_TTL_MS,
      jobId: job.jobId,
      ownerUid: job.ownerUid || '',
    });
    totalWatermarkArtifactBytes += size;
    job.token = token;
    job.outputPath = filePath;
    job.outputSize = size;
    job.status = 'ready';
    job.stage = 'Watermarked PDF ready';
    job.updatedAt = Date.now();
  };

  const resolveWatermarkSourceAndCacheKeys = (req: Request): {
    ok: boolean;
    status?: number;
    error?: string;
    effectiveDriveId: string;
    rawUrl: string;
    candidateUrls: string[];
    cacheKeys: string[];
    watermarkText: string;
    requestedFilename: string;
  } => {
    const rawDriveId = String(req.query.driveId || '').trim();
    const rawUrl = String(req.query.url || '').trim();
    const watermarkText = String(req.headers['x-rp-watermark'] || req.query.watermark || 'RP Skill Portal').trim();
    const requestedFilename = String(req.headers['x-rp-filename'] || req.query.filename || 'document.pdf').trim();
    const candidateUrls: string[] = [];
    let effectiveDriveId = '';

    if (rawDriveId) {
      if (!DRIVE_ID_RE.test(rawDriveId)) {
        return { ok: false, status: 400, error: 'Invalid driveId parameter', effectiveDriveId: '', rawUrl, candidateUrls, cacheKeys: [], watermarkText, requestedFilename };
      }
      effectiveDriveId = rawDriveId;
      candidateUrls.push(...buildDriveCandidateUrls(rawDriveId, 'pdf', true));
    } else if (rawUrl) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return { ok: false, status: 400, error: 'Invalid url parameter', effectiveDriveId: '', rawUrl, candidateUrls, cacheKeys: [], watermarkText, requestedFilename };
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, status: 400, error: 'Unsupported URL protocol', effectiveDriveId: '', rawUrl, candidateUrls, cacheKeys: [], watermarkText, requestedFilename };
      }
      if (isPrivateOrBlockedHost(parsed.hostname)) {
        return { ok: false, status: 403, error: 'Blocked host', effectiveDriveId: '', rawUrl, candidateUrls, cacheKeys: [], watermarkText, requestedFilename };
      }
      if (
        isHostOrSubdomain(parsed.hostname, 'drive.google.com') ||
        isHostOrSubdomain(parsed.hostname, 'docs.google.com') ||
        isHostOrSubdomain(parsed.hostname, 'googleusercontent.com')
      ) {
        const idMatch = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
        if (idMatch && idMatch[1] && DRIVE_ID_RE.test(idMatch[1])) {
          effectiveDriveId = idMatch[1];
          candidateUrls.push(...buildDriveCandidateUrls(idMatch[1], 'pdf', true));
        } else {
          candidateUrls.push(parsed.toString());
        }
      } else {
        let normalized = parsed.toString();
        const hostLower = parsed.hostname.toLowerCase();
        if (hostLower === 'github.com' || hostLower === 'www.github.com') {
          const ghPathMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
          if (ghPathMatch) normalized = `https://raw.githubusercontent.com/${ghPathMatch[1]}/${ghPathMatch[2]}/${ghPathMatch[3]}`;
        } else if (isHostOrSubdomain(hostLower, 'dropbox.com')) {
          parsed.searchParams.set('dl', '1');
          normalized = parsed.toString();
        }
        candidateUrls.push(normalized);
      }
    } else {
      return { ok: false, status: 400, error: 'Missing url or driveId parameter', effectiveDriveId: '', rawUrl, candidateUrls, cacheKeys: [], watermarkText, requestedFilename };
    }

    const cacheKeys = Array.from(new Set([
      effectiveDriveId ? `pdf::${effectiveDriveId}` : '',
      rawUrl ? `pdf::${rawUrl}` : '',
      ...candidateUrls.map((cu) => `pdf::${cu}`),
    ].filter(Boolean)));
    return { ok: true, effectiveDriveId, rawUrl, candidateUrls, cacheKeys, watermarkText, requestedFilename };
  };

  const acquireSourcePdfToDisk = async (
    cacheKeys: string[],
    effectiveDriveId: string,
    candidateUrls: string[],
    tmpInPath: string,
    onProgress?: (received: number, total: number) => void
  ): Promise<{ inputPath: string; shouldCleanupInput: boolean }> => {
    for (const ck of cacheKeys) {
      const diskHit = getDiskCachedMedia(ck);
      if (diskHit && diskHit.filePath && fs.existsSync(diskHit.filePath) && hasPdfFileMagicHeader(diskHit.filePath)) {
        return { inputPath: diskHit.filePath, shouldCleanupInput: false };
      }
      const hashedDiskPath = path.join(DISK_CACHE_DIR, `${hashCacheKey(ck)}.bin`);
      if (fs.existsSync(hashedDiskPath) && hasPdfFileMagicHeader(hashedDiskPath)) {
        return { inputPath: hashedDiskPath, shouldCleanupInput: false };
      }
      const memHit = getCachedMedia(ck);
      if (memHit && memHit.buffer && memHit.buffer.byteLength > 0) {
        fs.writeFileSync(tmpInPath, memHit.buffer);
        if (hasPdfFileMagicHeader(tmpInPath)) {
          return { inputPath: tmpInPath, shouldCleanupInput: true };
        }
      }
    }

    for (const cand of candidateUrls) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 300000);
      try {
        let resp = await fetchAnonymously(cand, undefined, ctrl.signal);
        let activeCookies = extractCookieHeader(resp);
        const ct = String(resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') && (effectiveDriveId || /googleusercontent\.com|drive\.google\.com/i.test(resp.url || cand))) {
          const htmlText = await resp.text();
          const confirmUrl = extractDriveConfirmUrlFromHtml(htmlText, effectiveDriveId);
          if (!confirmUrl) {
            clearTimeout(timer);
            continue;
          }
          resp = await fetchAnonymously(confirmUrl, undefined, ctrl.signal, activeCookies);
          const moreCookies = extractCookieHeader(resp);
          if (moreCookies) activeCookies = activeCookies ? `${activeCookies}; ${moreCookies}` : moreCookies;
        }
        const finalCt = String(resp.headers.get('content-type') || '').toLowerCase();
        if (!resp.ok || !resp.body || finalCt.includes('text/html')) {
          try { await resp.body?.cancel(); } catch {}
          clearTimeout(timer);
          continue;
        }
        const declaredEnc = String(resp.headers.get('content-encoding') || '').toLowerCase();
        const declaredLen = Number(resp.headers.get('content-length') || 0);
        if (declaredLen > MAX_WATERMARK_PDF_BYTES) {
          try { await resp.body?.cancel(); } catch {}
          clearTimeout(timer);
          throw new Error('LIMIT_450MB');
        }
        let written = 0;
        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        const resetStallTimer = (rsRef: Readable) => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            try { ctrl.abort(); } catch {}
            try { rsRef.destroy(new Error('SOURCE_STALLED')); } catch {}
          }, 60000);
        };
        try {
          await new Promise<void>((resolveWrite, rejectWrite) => {
            const ws = fs.createWriteStream(tmpInPath);
            const rs = Readable.fromWeb(resp.body as Parameters<typeof Readable.fromWeb>[0]);
            resetStallTimer(rs);
            rs.on('data', (chunk: Buffer) => {
              resetStallTimer(rs);
              written += chunk.byteLength;
              if (written > MAX_WATERMARK_PDF_BYTES) {
                rs.destroy(new Error('LIMIT_450MB'));
                return;
              }
              if (onProgress) onProgress(written, declaredLen);
            });
            rs.on('error', (err) => { ws.destroy(); rejectWrite(err); });
            ws.on('error', (err) => { rs.destroy(); rejectWrite(err); });
            ws.on('finish', () => resolveWrite());
            rs.pipe(ws);
          });
        } finally {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
        }
        clearTimeout(timer);
        if (
          isCompleteUpstreamPayload(written, declaredLen, declaredEnc) &&
          hasPdfFileMagicHeader(tmpInPath)
        ) {
          return { inputPath: tmpInPath, shouldCleanupInput: true };
        }
        safeUnlinkFile(tmpInPath);
      } catch (fetchErr) {
        clearTimeout(timer);
        safeUnlinkFile(tmpInPath);
        if (fetchErr instanceof Error && fetchErr.message === 'LIMIT_450MB') throw fetchErr;
      }
    }
    throw new Error('SOURCE_FETCH_FAILED');
  };

  const getAllowedWatermarkOrigin = (originHeader: unknown): string => {
    const rawOrigin = String(originHeader || '').trim();
    if (!rawOrigin || rawOrigin === 'null') return '';
    const allowlistRaw = String(process.env.ALLOWED_WATERMARK_ORIGINS || '').trim();
    if (!allowlistRaw) return '';

    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(rawOrigin);
    } catch {
      return '';
    }
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') return '';
    const normalizedOrigin = parsedOrigin.origin.toLowerCase();
    const originHost = parsedOrigin.hostname.toLowerCase();
    const originPort = parsedOrigin.port;

    for (const rawEntry of allowlistRaw.split(',')) {
      const entry = rawEntry.trim().replace(/\/+$/, '');
      if (!entry || entry === '*') continue;

      const wildcardMatch = entry.match(/^(https?):\/\/\*\.([a-z0-9.-]+)(?::(\d+))?$/i);
      if (wildcardMatch) {
        const patProto = `${wildcardMatch[1].toLowerCase()}:`;
        const patSuffix = `.${wildcardMatch[2].toLowerCase()}`;
        const patPort = wildcardMatch[3] || '';
        if (
          parsedOrigin.protocol === patProto &&
          originPort === patPort &&
          originHost.length > patSuffix.length &&
          originHost.endsWith(patSuffix)
        ) {
          return parsedOrigin.origin;
        }
        continue;
      }

      try {
        const parsedEntry = new URL(entry);
        if (
          (parsedEntry.protocol === 'https:' || parsedEntry.protocol === 'http:') &&
          parsedEntry.origin.toLowerCase() === normalizedOrigin
        ) {
          return parsedOrigin.origin;
        }
      } catch {
        // ignore malformed allowlist entries
      }
    }
    return '';
  };

  const applyWatermarkCorsHeaders = (req: Request, res: Response): string => {
    res.vary('Origin');
    const allowedOrigin = getAllowedWatermarkOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-RP-Watermark, X-RP-Filename, Range');
      res.setHeader('Access-Control-Expose-Headers', 'X-RP-Watermarked, Content-Length, Content-Range, Accept-Ranges, Content-Disposition');
      res.setHeader('Access-Control-Max-Age', '86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    return allowedOrigin;
  };

  const isAuthorizedWatermarkRequest = (req: Request): boolean => {
    // Allow native GET downloads for unguessable prepared artifact tokens (owner check runs in handler)
    if (req.method === 'GET' && /^[a-f0-9]{36}$/i.test(String(req.query.token || '').trim())) {
      return true;
    }
    if (hasPortalSessionCookie(req)) return true;
    const hdrUid = sanitizeShortText(req.header('x-rp-user-id') || '', 80);
    const hdrTok = sanitizeShortText(req.header('x-rp-session-token') || '', 180);
    if (hdrUid && hdrTok && hdrUid.toUpperCase() !== 'GUEST') return true;
    if (getAllowedWatermarkOrigin(req.headers.origin)) return true;
    return false;
  };

  const resolveWatermarkCaller = async (req: Request): Promise<{ ok: boolean; userId: string; role: string }> => {
    const cookieTok = getPortalSessionTokenCookie(req);
    const hdrUid = sanitizeShortText(req.header('x-rp-user-id') || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const hdrTok = sanitizeShortText(req.header('x-rp-session-token') || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (hdrUid && hdrTok && hdrUid.toUpperCase() !== 'GUEST') {
      const check = await verifySessionWithGas(hdrUid, hdrTok);
      if (check.valid) return { ok: true, userId: hdrUid, role: check.role };
      return { ok: false, userId: '', role: '' };
    }
    const sid = getPortalSessionCookieInfo(req);
    if (sid.valid) return { ok: true, userId: sid.userId, role: sid.role };
    if (getAllowedWatermarkOrigin(req.headers.origin)) return { ok: true, userId: '', role: '' };
    return { ok: false, userId: '', role: '' };
  };

  app.options('/api/watermark-pdf', (req: Request, res: Response) => {
    const allowedOrigin = applyWatermarkCorsHeaders(req, res);
    if (allowedOrigin) {
      res.status(204).end();
    } else {
      res.status(403).end();
    }
  });

  app.get('/api/watermark-pdf', apiMediaLimiter, async (req: Request, res: Response) => {
    applyWatermarkCorsHeaders(req, res);
    if (!isAuthorizedWatermarkRequest(req)) {
      res.status(403).json({ error: 'Unauthorized PDF watermark request.' });
      return;
    }

    // Mode A: Stream an already-prepared watermarked PDF artifact with full HTTP 206 Range support (0 MB browser RAM!)
    const reqToken = String(req.query.token || '').trim();
    if (reqToken) {
      cleanupExpiredWatermarkJobs();
      const art = WATERMARK_ARTIFACTS.get(reqToken);
      if (!art || !fs.existsSync(art.filePath) || !hasPdfFileMagicHeader(art.filePath)) {
        res.status(404).json({ error: 'Watermarked PDF expired or not found. Please retry download.' });
        return;
      }
      if (art.ownerUid) {
        const sidInfo = getPortalSessionCookieInfo(req);
        if (sidInfo.valid && sidInfo.userId && sidInfo.userId !== art.ownerUid && sidInfo.role !== 'admin' && sidInfo.role !== 'superadmin') {
          res.status(403).json({ error: 'Forbidden: Watermarked artifact belongs to another user.' });
          return;
        }
      }
      const dlName = String(req.query.filename || art.filename || 'document.pdf').trim();
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      res.setHeader('X-RP-Watermarked', 'ghostscript-top-band');
      serveDiskCacheEntry(
        { filePath: art.filePath, size: art.size, contentType: 'application/pdf', cachedAt: Date.now() },
        req,
        res,
        'pdf',
        false,
        rangeHeader,
        buildSafeAttachmentHeader(dlName, 'application/pdf', 'pdf')
      );
      return;
    }

    const caller = await resolveWatermarkCaller(req);
    if (!caller.ok) {
      res.status(401).json({ error: 'Authentication required for PDF watermarking.' });
      return;
    }

    // Mode B: Poll status of an async background watermark job (tiny JSON, never hits reverse-proxy timeout)
    const statusJobId = String(req.query.status === '1' ? (req.query.jobId || '') : '').trim();
    if (statusJobId) {
      cleanupExpiredWatermarkJobs();
      const job = WATERMARK_JOBS.get(statusJobId);
      if (!job) {
        res.status(404).json({ ok: false, status: 'error', error: 'Watermark job expired. Please retry.' });
        return;
      }
      if (job.ownerUid && caller.userId && job.ownerUid !== caller.userId && caller.role !== 'admin' && caller.role !== 'superadmin') {
        res.status(403).json({ ok: false, status: 'error', error: 'Forbidden: Watermark job belongs to another user.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: job.status !== 'error',
        jobId: job.jobId,
        status: job.status,
        stage: job.stage,
        receivedBytes: job.receivedBytes,
        totalBytes: job.totalBytes,
        token: job.status === 'ready' ? job.token : '',
        size: job.status === 'ready' ? job.outputSize : 0,
        error: job.error || '',
      });
      return;
    }

    if (!fs.existsSync(GS_BINARY_PATH)) {
      res.status(503).json({ error: 'Server PDF watermarking engine unavailable.' });
      return;
    }

    const src = resolveWatermarkSourceAndCacheKeys(req);
    if (!src.ok) {
      res.status(src.status || 400).json({ error: src.error || 'Invalid watermark request.' });
      return;
    }
    const effectiveWmText = caller.userId
      ? `RP Skill | ${caller.userId}`
      : src.watermarkText;

    // Mode C: Async prepare job (returns 202/200 JSON immediately so 35-400 MB PDFs never hit reverse-proxy timeouts!)
    if (String(req.query.prepare || '') === '1') {
      cleanupExpiredWatermarkJobs();
      const jobCacheKey = `${src.cacheKeys[0] || src.rawUrl}::${caller.userId || 'ext'}::${sanitizeWatermarkForPostScript(effectiveWmText)}`;
      for (const existing of WATERMARK_JOBS.values()) {
        if (existing.cacheKey === jobCacheKey && existing.ownerUid === caller.userId && existing.status !== 'error') {
          if (existing.status === 'ready' && existing.token && WATERMARK_ARTIFACTS.has(existing.token)) {
            res.setHeader('Cache-Control', 'no-store');
            res.json({ ok: true, jobId: existing.jobId, status: 'ready', stage: existing.stage, token: existing.token, size: existing.outputSize });
            return;
          }
          if (existing.status === 'queued' || existing.status === 'downloading' || existing.status === 'watermarking') {
            res.status(202).setHeader('Cache-Control', 'no-store');
            res.json({ ok: true, jobId: existing.jobId, status: existing.status, stage: existing.stage, receivedBytes: existing.receivedBytes, totalBytes: existing.totalBytes });
            return;
          }
        }
      }

      const jobId = `wm-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      const job: WatermarkJobEntry = {
        jobId,
        cacheKey: jobCacheKey,
        ownerUid: caller.userId,
        status: 'queued',
        stage: 'Preparing watermark job...',
        receivedBytes: 0,
        totalBytes: 0,
        token: '',
        outputPath: '',
        outputSize: 0,
        filename: src.requestedFilename || 'document.pdf',
        error: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      WATERMARK_JOBS.set(jobId, job);

      // Run download + Ghostscript watermarking in the background
      void (async () => {
        const tmpInPath = path.join(os.tmpdir(), `rp-wm-in-${jobId}.pdf`);
        const tmpOutPath = path.join(os.tmpdir(), `rp-wm-out-${jobId}.pdf`);
        let shouldCleanupInput = false;
        let acquiredSlot = false;
        try {
          if (!(await waitForGsSlot(60000))) {
            job.status = 'error';
            job.error = 'Server watermark processor busy. Please retry.';
            job.stage = job.error;
            job.updatedAt = Date.now();
            return;
          }
          activeGsJobs++;
          acquiredSlot = true;

          job.status = 'downloading';
          job.stage = 'Fetching source PDF on server...';
          job.updatedAt = Date.now();
          const fetchedSrc = await acquireSourcePdfToDisk(
            src.cacheKeys,
            src.effectiveDriveId,
            src.candidateUrls,
            tmpInPath,
            (rec, tot) => {
              job.receivedBytes = rec;
              job.totalBytes = tot;
              job.updatedAt = Date.now();
            }
          );
          shouldCleanupInput = fetchedSrc.shouldCleanupInput;

          job.status = 'watermarking';
          job.stage = 'Stamping top watermark on all pages...';
          job.updatedAt = Date.now();
          await stampLargePdfFileWithGhostscript(fetchedSrc.inputPath, tmpOutPath, effectiveWmText);

          if (!fs.existsSync(tmpOutPath) || !hasPdfFileMagicHeader(tmpOutPath)) {
            throw new Error('OUTPUT_INVALID');
          }
          const stat = fs.statSync(tmpOutPath);
          if (!stat.size) throw new Error('OUTPUT_EMPTY');
          registerWatermarkArtifact(job, tmpOutPath, stat.size);
        } catch (bgErr) {
          safeUnlinkFile(tmpOutPath);
          const msg = bgErr instanceof Error ? bgErr.message : String(bgErr);
          console.warn('[watermark-pdf] async job failed:', jobId, msg);
          job.status = 'error';
          job.error = msg === 'LIMIT_450MB'
            ? 'PDF exceeds 450 MB watermarking limit.'
            : (msg === 'SOURCE_FETCH_FAILED'
              ? 'Could not retrieve source PDF for server watermarking.'
              : 'Could not apply server watermark to large PDF.');
          job.stage = job.error;
          job.updatedAt = Date.now();
        } finally {
          if (shouldCleanupInput) safeUnlinkFile(tmpInPath);
          if (acquiredSlot) activeGsJobs = Math.max(0, activeGsJobs - 1);
        }
      })();

      res.status(202).setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, jobId, status: job.status, stage: job.stage });
      return;
    }

    // Mode D: Direct synchronous stream (backward compatible)
    if (!(await waitForGsSlot(15000))) {
      res.status(429).json({ error: 'Server watermark processor busy. Please retry in a few seconds.' });
      return;
    }

    const jobId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const tmpInPath = path.join(os.tmpdir(), `rp-wm-in-${jobId}.pdf`);
    const tmpOutPath = path.join(os.tmpdir(), `rp-wm-out-${jobId}.pdf`);
    const cleanupList: string[] = [tmpOutPath];

    activeGsJobs++;
    try {
      const fetchedSrc = await acquireSourcePdfToDisk(
        src.cacheKeys,
        src.effectiveDriveId,
        src.candidateUrls,
        tmpInPath
      );
      if (fetchedSrc.shouldCleanupInput) cleanupList.push(tmpInPath);

      await stampLargePdfFileWithGhostscript(fetchedSrc.inputPath, tmpOutPath, effectiveWmText);
      streamWatermarkedFileToResponse(res, tmpOutPath, src.requestedFilename, cleanupList);
    } catch (err) {
      for (const p of cleanupList) safeUnlinkFile(p);
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[watermark-pdf] GET failed:', msg);
      if (!res.headersSent) {
        if (msg === 'LIMIT_450MB') {
          res.status(413).json({ error: 'PDF exceeds 450 MB watermarking limit.' });
        } else if (msg === 'SOURCE_FETCH_FAILED') {
          res.status(502).json({ error: 'Could not retrieve source PDF for server watermarking.' });
        } else {
          res.status(500).json({ error: 'Could not apply server watermark to large PDF.' });
        }
      }
    } finally {
      activeGsJobs = Math.max(0, activeGsJobs - 1);
    }
  });

  app.post('/api/watermark-pdf', apiWatermarkLimiter, async (req: Request, res: Response) => {
    applyWatermarkCorsHeaders(req, res);
    if (!isAuthorizedWatermarkRequest(req)) {
      res.status(403).json({ error: 'Unauthorized PDF watermark request.' });
      return;
    }
    const caller = await resolveWatermarkCaller(req);
    if (!caller.ok) {
      res.status(401).json({ error: 'Authentication required for PDF watermarking.' });
      return;
    }
    if (!fs.existsSync(GS_BINARY_PATH)) {
      res.status(503).json({ error: 'Server PDF watermarking engine unavailable.' });
      return;
    }
    if (!(await waitForGsSlot(15000))) {
      res.status(429).json({ error: 'Server watermark processor busy. Please retry in a few seconds.' });
      return;
    }
    const watermarkText = caller.userId
      ? `RP Skill | ${caller.userId}`
      : String(req.headers['x-rp-watermark'] || req.query.watermark || 'RP Skill Portal').trim();
    const requestedFilename = String(req.headers['x-rp-filename'] || req.query.filename || 'document.pdf').trim();
    const jobId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const tmpInPath = path.join(os.tmpdir(), `rp-wm-up-${jobId}.pdf`);
    const tmpOutPath = path.join(os.tmpdir(), `rp-wm-out-${jobId}.pdf`);
    const cleanupList = [tmpInPath, tmpOutPath];

    activeGsJobs++;
    try {
      await new Promise<void>((resolveWrite, rejectWrite) => {
        const ws = fs.createWriteStream(tmpInPath);
        let written = 0;
        let overflowed = false;
        req.on('data', (chunk: Buffer) => {
          written += chunk.byteLength;
          if (written > MAX_WATERMARK_PDF_BYTES) {
            overflowed = true;
            req.unpipe(ws);
            ws.destroy();
            rejectWrite(new Error('PAYLOAD_TOO_LARGE'));
          }
        });
        req.on('error', (err) => { ws.destroy(); rejectWrite(err); });
        req.on('aborted', () => { ws.destroy(); rejectWrite(new Error('ABORTED')); });
        ws.on('error', (err) => { rejectWrite(err); });
        ws.on('finish', () => {
          if (overflowed || written === 0) rejectWrite(new Error('EMPTY_OR_LARGE'));
          else resolveWrite();
        });
        req.pipe(ws);
      });
      if (!hasPdfFileMagicHeader(tmpInPath)) {
        for (const p of cleanupList) safeUnlinkFile(p);
        res.status(400).json({ error: 'Uploaded stream is not a valid PDF.' });
        return;
      }
      await stampLargePdfFileWithGhostscript(tmpInPath, tmpOutPath, watermarkText);
      streamWatermarkedFileToResponse(res, tmpOutPath, requestedFilename, cleanupList);
    } catch (err) {
      for (const p of cleanupList) safeUnlinkFile(p);
      if (!res.headersSent) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'PAYLOAD_TOO_LARGE') {
          res.status(413).json({ error: 'PDF exceeds 450 MB watermarking limit.' });
        } else {
          res.status(500).json({ error: 'Could not apply server watermark to uploaded PDF.' });
        }
      }
    } finally {
      activeGsJobs = Math.max(0, activeGsJobs - 1);
    }
  });

  const RAZORPAY_KEY_ID = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const RAZORPAY_KEY_SECRET = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const RAZORPAY_WEBHOOK_SECRET = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const RAZORPAY_INTERNAL_APPROVAL_SECRET = String(process.env.RAZORPAY_INTERNAL_APPROVAL_SECRET || '').trim();
  const PROCESSED_WEBHOOK_EVENTS = new Map<string, number>();

  const verifyHmacSha256TimingSafe = (rawPayload: string | Buffer, secret: string, expectedHex: string): boolean => {
    const cleanExpected = String(expectedHex || '').trim().toLowerCase();
    if (!secret || !/^[a-f0-9]{64}$/.test(cleanExpected)) return false;
    try {
      const actualHex = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
      const a = Buffer.from(actualHex, 'hex');
      const b = Buffer.from(cleanExpected, 'hex');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  };

  app.get('/api/payment-gateway/config', apiAuxLimiter, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const enabled = Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
    res.json({
      success: true,
      enabled,
      provider: 'razorpay',
      keyId: enabled ? RAZORPAY_KEY_ID : '',
      webhookConfigured: Boolean(RAZORPAY_WEBHOOK_SECRET),
      autoActivationEnabled: Boolean(enabled && RAZORPAY_INTERNAL_APPROVAL_SECRET),
    });
  });

  app.post('/api/payment-gateway/create-order', apiAuxLimiter, express.json({ limit: '16kb' }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
    const cookieTok = getPortalSessionTokenCookie(req);
    const authUserId = sanitizeShortText(req.header('x-rp-user-id') || body.authUserId || body.userId || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || body.authSessionToken || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
    if (!sessionCheck.valid) {
      res.status(401).json({ success: false, message: 'Invalid or expired session.' });
      return;
    }
    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      res.status(503).json({
        success: false,
        enabled: false,
        message: 'Instant payment gateway is not configured on this server. Please use Manual UPI QR + UTR checking.',
      });
      return;
    }
    const amountInr = Number(body.amountInr ?? body.amount ?? 0);
    if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 500000) {
      res.status(400).json({ success: false, message: 'Invalid payment amount.' });
      return;
    }
    const amountPaise = Math.round(amountInr * 100);
    const receiptRef = sanitizeShortText(String(body.receipt || `RP_${authUserId}_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, ''), 40) || `RP_${Date.now()}`;
    const planLabel = sanitizeShortText(body.planName || body.batchName || 'Online Batch Fee', 100);
    const feeType = sanitizeShortText(body.feeType || 'batch', 32);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const authHeader = 'Basic ' + Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: receiptRef,
          notes: {
            userId: authUserId,
            feeType,
            planName: planLabel,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const orderJson = (await rzpRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (!rzpRes.ok || !orderJson || !orderJson.id) {
        res.status(502).json({
          success: false,
          message: 'Payment gateway could not create order right now. Please try Manual UPI QR + UTR instead.',
        });
        return;
      }
      res.json({
        success: true,
        keyId: RAZORPAY_KEY_ID,
        order: {
          id: orderJson.id,
          amount: orderJson.amount,
          currency: orderJson.currency || 'INR',
          receipt: orderJson.receipt || receiptRef,
        },
      });
    } catch {
      clearTimeout(timer);
      res.status(502).json({
        success: false,
        message: 'Network timeout while connecting to payment gateway. Please use Manual UPI QR + UTR instead.',
      });
    }
  });

  app.post('/api/payment-gateway/verify', apiAuxLimiter, express.json({ limit: '32kb' }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body && typeof req.body === 'object') ? (req.body as Record<string, unknown>) : {};
    const cookieTok = getPortalSessionTokenCookie(req);
    const authUserId = sanitizeShortText(req.header('x-rp-user-id') || body.authUserId || body.userId || (cookieTok.valid ? cookieTok.userId : ''), 80);
    const authSessionToken = sanitizeShortText(req.header('x-rp-session-token') || body.authSessionToken || (cookieTok.valid ? cookieTok.sessionToken : ''), 180);
    if (!authUserId || !authSessionToken || authUserId.toUpperCase() === 'GUEST') {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    const sessionCheck = await verifySessionWithGas(authUserId, authSessionToken);
    if (!sessionCheck.valid) {
      res.status(401).json({ success: false, message: 'Invalid or expired session.' });
      return;
    }
    if (!RAZORPAY_KEY_SECRET) {
      res.status(503).json({ success: false, message: 'Payment gateway secret is not configured on this server.' });
      return;
    }
    const orderId = sanitizeShortText(body.razorpay_order_id || '', 80);
    const paymentId = sanitizeShortText(body.razorpay_payment_id || '', 80);
    const signature = String(body.razorpay_signature || '').trim();
    if (!orderId || !paymentId || !signature) {
      res.status(400).json({ success: false, message: 'Missing Razorpay payment verification fields.' });
      return;
    }
    if (!verifyHmacSha256TimingSafe(`${orderId}|${paymentId}`, RAZORPAY_KEY_SECRET, signature)) {
      res.status(400).json({ success: false, message: 'Payment signature verification failed.' });
      return;
    }
    const feePayload = (body.feePayload && typeof body.feePayload === 'object' && !Array.isArray(body.feePayload))
      ? { ...(body.feePayload as Record<string, unknown>) }
      : {};
    const userRemark = sanitizeShortText(feePayload.remarks || '', 120);
    // Strip any client-supplied internal approval fields so only this HMAC-verified server path can authorize auto-activation
    delete feePayload.internalApprovalToken;
    delete feePayload.gatewayAutoApprove;
    const canAutoActivate = Boolean(RAZORPAY_INTERNAL_APPROVAL_SECRET);
    const gasRes = await forwardGasActionSafe('submitStudentFeePayment', {
      ...feePayload,
      userId: authUserId,
      authUserId,
      authSessionToken,
      sessionToken: authSessionToken,
      utr: paymentId,
      paymentMode: 'Razorpay Instant Gateway',
      remarks: `Gateway Verified Order ${orderId} · Payment ${paymentId}${userRemark ? ` | ${userRemark}` : ''}`,
      termsAccepted: true,
      isSelfEnrollmentRequest: true,
      autoApprove: false,
      ...(canAutoActivate ? { internalApprovalToken: RAZORPAY_INTERNAL_APPROVAL_SECRET, gatewayAutoApprove: true } : {}),
    });
    if (!gasRes || gasRes.success !== true) {
      res.status(502).json({
        success: false,
        verifiedPaymentId: paymentId,
        message: (gasRes && typeof gasRes.message === 'string') ? gasRes.message : 'Payment verified, but saving receipt to ledger failed. Please contact support with your Payment ID.',
      });
      return;
    }
    res.json({
      ...gasRes,
      gatewayVerified: true,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
    });
  });

  app.post('/api/payment-webhook', express.raw({ type: 'application/json', limit: '256kb' }), (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!RAZORPAY_WEBHOOK_SECRET) {
      res.status(503).json({ success: false, message: 'Payment webhook secret not configured.' });
      return;
    }
    const signature = String(req.header('x-razorpay-signature') || '').trim();
    const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : '');
    if (!signature || rawBuf.length === 0 || !verifyHmacSha256TimingSafe(rawBuf, RAZORPAY_WEBHOOK_SECRET, signature)) {
      res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
      return;
    }
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawBuf.toString('utf8')) as Record<string, unknown>;
    } catch {
      res.status(400).json({ success: false, message: 'Invalid JSON payload.' });
      return;
    }
    const evtName = sanitizeShortText(parsed.event || 'unknown', 64);
    const headerEvtId = sanitizeShortText(req.header('x-razorpay-event-id') || '', 120);
    const payloadObj = (parsed.payload && typeof parsed.payload === 'object') ? (parsed.payload as Record<string, unknown>) : {};
    const paymentObj = (payloadObj.payment && typeof payloadObj.payment === 'object') ? (payloadObj.payment as Record<string, unknown>) : {};
    const entityObj = (paymentObj.entity && typeof paymentObj.entity === 'object') ? (paymentObj.entity as Record<string, unknown>) : {};
    const paymentId = sanitizeShortText(entityObj.id || '', 80);
    const dedupKey = headerEvtId || (paymentId ? `${evtName}:${paymentId}` : crypto.createHash('sha256').update(rawBuf).digest('hex').slice(0, 32));
    if (PROCESSED_WEBHOOK_EVENTS.has(dedupKey)) {
      res.json({ received: true, duplicate: true, event: evtName });
      return;
    }
    if (PROCESSED_WEBHOOK_EVENTS.size >= 1000) {
      const oldestKey = PROCESSED_WEBHOOK_EVENTS.keys().next().value;
      if (oldestKey) PROCESSED_WEBHOOK_EVENTS.delete(oldestKey);
    }
    PROCESSED_WEBHOOK_EVENTS.set(dedupKey, Date.now());
    res.json({ received: true, duplicate: false, event: evtName, paymentId: paymentId || undefined });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ success: false, message: 'API route not found.' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    interface StaticCompressedEntry {
      br?: Buffer;
      gz?: Buffer;
      brInFlight?: Promise<Buffer | undefined>;
      gzInFlight?: Promise<Buffer | undefined>;
      contentType: string;
      cacheControl: string;
    }
    const STATIC_COMPRESSED_CACHE = new Map<string, StaticCompressedEntry>();
    const COMPRESSIBLE_EXT_MIME: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
    };
    const compressBrotliAsync = (raw: Buffer): Promise<Buffer | undefined> => {
      const quality = raw.byteLength > 262144 ? 4 : 6;
      return new Promise((resolve) => {
        zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality } }, (err, buf) => {
          resolve(err ? undefined : buf);
        });
      });
    };
    const compressGzipAsync = (raw: Buffer): Promise<Buffer | undefined> => {
      const level = raw.byteLength > 262144 ? 5 : 6;
      return new Promise((resolve) => {
        zlib.gzip(raw, { level }, (err, buf) => {
          resolve(err ? undefined : buf);
        });
      });
    };
    const sendCompressedBuf = (req: Request, res: Response, entry: StaticCompressedEntry, encoding: 'br' | 'gzip', payload: Buffer): void => {
      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', entry.cacheControl);
      res.setHeader('Content-Length', String(payload.byteLength));
      res.status(200).end(req.method === 'HEAD' ? undefined : payload);
    };
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
      const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
      const wantsBr = acceptEnc.includes('br');
      const wantsGz = acceptEnc.includes('gzip');
      if (!wantsBr && !wantsGz) { next(); return; }
      const cleanPath = req.path === '/' ? '/index.html' : req.path;
      if (cleanPath.includes('\0')) { next(); return; }
      const ext = path.extname(cleanPath).toLowerCase();
      const mime = COMPRESSIBLE_EXT_MIME[ext];
      if (!mime) { next(); return; }
      const resolved = path.resolve(distDir, '.' + cleanPath);
      if (!resolved.startsWith(distDir + path.sep)) { next(); return; }
      const cached = STATIC_COMPRESSED_CACHE.get(resolved);
      if (cached) {
        if (wantsBr && cached.br) { sendCompressedBuf(req, res, cached, 'br', cached.br); return; }
        if (wantsGz && cached.gz) { sendCompressedBuf(req, res, cached, 'gzip', cached.gz); return; }
      }
      const enc: 'br' | 'gzip' = wantsBr ? 'br' : 'gzip';
      (async () => {
        try {
          let entry = STATIC_COMPRESSED_CACHE.get(resolved);
          let rawBuf: Buffer | null = null;
          if (!entry) {
            const stat = await fs.promises.stat(resolved).catch(() => null);
            if (!stat || !stat.isFile() || stat.size < 1024) { next(); return; }
            const isSw = cleanPath === '/sw.js' || resolved.endsWith(`${path.sep}sw.js`);
            const isHashed = cleanPath.startsWith('/assets/');
            const cacheControl = isSw
              ? 'no-cache, no-store, must-revalidate'
              : (isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
            entry = { contentType: mime, cacheControl };
            if (STATIC_COMPRESSED_CACHE.size < 240) STATIC_COMPRESSED_CACHE.set(resolved, entry);
          }
          if (enc === 'br') {
            if (!entry.br && !entry.brInFlight) {
              const targetEntry = entry;
              targetEntry.brInFlight = (async () => {
                try {
                  if (!rawBuf) rawBuf = await fs.promises.readFile(resolved);
                  const buf = await compressBrotliAsync(rawBuf);
                  if (buf) targetEntry.br = buf;
                  return buf;
                } catch {
                  return undefined;
                } finally {
                  targetEntry.brInFlight = undefined;
                }
              })();
            }
            const buf = entry.br || (entry.brInFlight ? await entry.brInFlight : undefined);
            if (buf) { sendCompressedBuf(req, res, entry, 'br', buf); return; }
          }
          if (!entry.gz && !entry.gzInFlight) {
            const targetEntry = entry;
            targetEntry.gzInFlight = (async () => {
              try {
                if (!rawBuf) rawBuf = await fs.promises.readFile(resolved);
                const buf = await compressGzipAsync(rawBuf);
                if (buf) targetEntry.gz = buf;
                return buf;
              } catch {
                return undefined;
              } finally {
                targetEntry.gzInFlight = undefined;
              }
            })();
          }
          const gzBuf = entry.gz || (entry.gzInFlight ? await entry.gzInFlight : undefined);
          if (gzBuf) { sendCompressedBuf(req, res, entry, 'gzip', gzBuf); return; }
          next();
        } catch {
          next();
        }
      })();
    });
    app.use(express.static(distDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(`${path.sep}sw.js`)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    }));
    const indexEntry: StaticCompressedEntry = {
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'no-cache',
    };
    app.get('*', (req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
      if (acceptEnc.includes('br') && indexEntry.br) {
        sendCompressedBuf(req, res, indexEntry, 'br', indexEntry.br);
        return;
      }
      if (acceptEnc.includes('gzip') && indexEntry.gz) {
        sendCompressedBuf(req, res, indexEntry, 'gzip', indexEntry.gz);
        return;
      }
      (async () => {
        try {
          if (acceptEnc.includes('br')) {
            if (!indexEntry.brInFlight) {
              indexEntry.brInFlight = (async () => {
                try {
                  const raw = await fs.promises.readFile(indexPath);
                  const buf = await compressBrotliAsync(raw);
                  if (buf) indexEntry.br = buf;
                  return buf;
                } catch {
                  return undefined;
                } finally {
                  indexEntry.brInFlight = undefined;
                }
              })();
            }
            const buf = indexEntry.br || await indexEntry.brInFlight;
            if (buf) { sendCompressedBuf(req, res, indexEntry, 'br', buf); return; }
          }
          if (acceptEnc.includes('gzip')) {
            if (!indexEntry.gzInFlight) {
              indexEntry.gzInFlight = (async () => {
                try {
                  const raw = await fs.promises.readFile(indexPath);
                  const buf = await compressGzipAsync(raw);
                  if (buf) indexEntry.gz = buf;
                  return buf;
                } catch {
                  return undefined;
                } finally {
                  indexEntry.gzInFlight = undefined;
                }
              })();
            }
            const buf = indexEntry.gz || await indexEntry.gzInFlight;
            if (buf) { sendCompressedBuf(req, res, indexEntry, 'gzip', buf); return; }
          }
          const raw = await fs.promises.readFile(indexPath);
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.status(200).end(req.method === 'HEAD' ? undefined : raw);
        } catch {
          res.status(404).send('Build output not found.');
        }
      })();
    });
  }

  // Safe error middleware so malformed JSON or body-size errors return clean JSON without stack traces
  app.use((err: { status?: number; type?: string } | null, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (!err) {
      next();
      return;
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 400;
    res.status(status).json({
      success: false,
      message: err.type === 'entity.too.large' ? 'Request payload too large.' : 'Invalid request payload.',
    });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RP Skill Portal server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm public stats cache and compressed static bundles shortly after boot for instant first-visitor delivery
    const bootWarmTimer = setTimeout(() => {
      const gasUrl = resolveGasEndpoint();
      if (gasUrl) warmPublicStatsCache(gasUrl);
      void (async () => {
        try {
          if (!IS_PROD) return;
          const staticDistDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(staticDistDir)) return;
          const assetsDir = path.join(staticDistDir, 'assets');
          if (fs.existsSync(assetsDir)) {
            const entries = await fs.promises.readdir(assetsDir);
            for (const name of entries) {
              if (!/\.(?:js|css)$/i.test(name)) continue;
              const reqUrl = `http://127.0.0.1:${PORT}/assets/${encodeURIComponent(name)}`;
              await fetch(reqUrl, { headers: { 'Accept-Encoding': 'br' } }).then((r) => r.arrayBuffer()).catch(() => undefined);
            }
          }
          await fetch(`http://127.0.0.1:${PORT}/`, { headers: { 'Accept-Encoding': 'br' } }).then((r) => r.arrayBuffer()).catch(() => undefined);
        } catch {
          // ignore non-critical static warmup errors
        }
      })();
    }, 150);
    if (typeof bootWarmTimer.unref === 'function') bootWarmTimer.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
