/**
 * Pure, unit-testable helpers for YouTube embed URL building, multi-track
 * transition guards, rate normalization, origin checks, and search-input
 * autofill classification.
 */

export const TRUSTED_YOUTUBE_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
]);

export interface YouTubeEmbedUrlOptions {
  origin?: string;
  autoplay?: boolean;
  mute?: boolean;
  controls?: number;
  vq?: string;
  startSec?: number | null;
  endSec?: number | null;
  disablekb?: boolean;
  fs?: number | null;
  ccLoadPolicy?: number | null;
}

export function sanitizeYouTubeVideoId(rawId: unknown): string {
  return String(rawId || '').replace(/[^a-zA-Z0-9_-]/g, '').trim();
}

export function isTrustedYouTubeOrigin(origin: unknown): boolean {
  if (typeof origin !== 'string' || !origin.trim()) return false;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return TRUSTED_YOUTUBE_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function normalizeYouTubePlaybackRate(rawRate: unknown): number {
  const num = Number(rawRate);
  if (!Number.isFinite(num) || num <= 0) return 1;
  const clamped = Math.max(0.25, Math.min(2.0, num));
  return Math.round(clamped * 1000) / 1000;
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  opts: YouTubeEmbedUrlOptions = {}
): string {
  const safeId = sanitizeYouTubeVideoId(videoId);
  if (!safeId) return '';
  const params: string[] = [
    `autoplay=${opts.autoplay ? '1' : '0'}`,
  ];
  if (opts.mute) params.push('mute=1');
  params.push('enablejsapi=1');
  if (opts.vq) params.push(`vq=${encodeURIComponent(opts.vq)}`);
  params.push('playsinline=1');
  params.push(`controls=${opts.controls === 1 ? '1' : '0'}`);
  params.push('modestbranding=1');
  params.push('rel=0');
  params.push('iv_load_policy=3');
  if (opts.disablekb) params.push('disablekb=1');
  if (opts.fs === 0 || opts.fs === 1) params.push(`fs=${opts.fs}`);
  if (opts.ccLoadPolicy === 0 || opts.ccLoadPolicy === 1) {
    params.push(`cc_load_policy=${opts.ccLoadPolicy}`);
  }
  const startNum = opts.startSec !== null && opts.startSec !== undefined ? Math.floor(Number(opts.startSec)) : NaN;
  const endNum = opts.endSec !== null && opts.endSec !== undefined ? Math.floor(Number(opts.endSec)) : NaN;
  if (Number.isFinite(startNum) && startNum > 0) params.push(`start=${startNum}`);
  if (Number.isFinite(endNum) && endNum > 0 && (!Number.isFinite(startNum) || endNum > startNum)) {
    params.push(`end=${endNum}`);
  }
  if (opts.origin) params.push(`origin=${encodeURIComponent(opts.origin)}`);
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(safeId)}?${params.join('&')}`;
}

export interface YouTubeLoadVideoPayload {
  videoId: string;
  startSeconds: number;
  endSeconds?: number;
  suggestedQuality: string;
}

/**
 * Builds the payload for YouTube IFrame API `loadVideoById` / `cueVideoById`.
 * Explicitly omits `endSeconds` when not valid/positive so Track 2 never
 * inherits Track 1's crop end bound.
 */
export function buildYouTubeLoadVideoPayload(
  videoId: string,
  opts: { startSec?: number | null; endSec?: number | null; suggestedQuality?: string } = {}
): YouTubeLoadVideoPayload | null {
  const safeId = sanitizeYouTubeVideoId(videoId);
  if (!safeId) return null;
  const startNum = opts.startSec !== null && opts.startSec !== undefined ? Number(opts.startSec) : 0;
  const startSeconds = Number.isFinite(startNum) && startNum > 0 ? Math.floor(startNum) : 0;
  const payload: YouTubeLoadVideoPayload = {
    videoId: safeId,
    startSeconds,
    suggestedQuality: opts.suggestedQuality || 'tiny',
  };
  const endNum = opts.endSec !== null && opts.endSec !== undefined ? Number(opts.endSec) : NaN;
  if (Number.isFinite(endNum) && endNum > 0 && endNum > startSeconds) {
    payload.endSeconds = Math.floor(endNum);
  }
  return payload;
}

export interface StaleYouTubeEventInput {
  expectedVideoId?: string;
  eventVideoId?: string;
  lastSwitchAtMs?: number;
  nowMs: number;
  playerState?: number | null;
  currentTime?: number | null;
  wantsPlaying?: boolean;
}

/**
 * Guards against late postMessage packets emitted by a previous YouTube video
 * right after switching tracks via `loadVideoById` / `cueVideoById`.
 */
export function shouldIgnoreStaleYouTubeEvent(input: StaleYouTubeEventInput): boolean {
  const expected = sanitizeYouTubeVideoId(input.expectedVideoId);
  const delivered = sanitizeYouTubeVideoId(input.eventVideoId);
  if (expected && delivered && expected !== delivered) {
    return true;
  }
  const elapsedSinceSwitch = input.lastSwitchAtMs && input.lastSwitchAtMs > 0
    ? Math.max(0, input.nowMs - input.lastSwitchAtMs)
    : Infinity;
  const state = input.playerState;
  if (state === 0) {
    if (elapsedSinceSwitch < 1800) return true;
    const cur = input.currentTime !== null && input.currentTime !== undefined ? Number(input.currentTime) : NaN;
    if (Number.isFinite(cur) && cur < 1.5 && elapsedSinceSwitch < 4000) return true;
  }
  if (state === 2 && input.wantsPlaying && elapsedSinceSwitch < 1000) {
    return true;
  }
  return false;
}

/**
 * Prevents spamming `setPlaybackRate` on every ~250ms `infoDelivery` packet
 * while ensuring the desired rate is applied on initial play and after switches.
 */
export function shouldApplyYouTubePlaybackRate(
  lastAppliedRate: number | null | undefined,
  desiredRate: number,
  justEnteredPlaying = false
): boolean {
  const normalizedDesired = normalizeYouTubePlaybackRate(desiredRate);
  if (justEnteredPlaying) return true;
  if (lastAppliedRate === null || lastAppliedRate === undefined || !Number.isFinite(Number(lastAppliedRate))) {
    return true;
  }
  return Math.abs(Number(lastAppliedRate) - normalizedDesired) > 0.01;
}

/**
 * Returns true when a YouTube iframe is in a non-active state (buffering, cued,
 * unstarted) where virtual timeline ticking should pause so it never advances
 * prematurely into the next track.
 */
export function isYouTubeStateSettling(playerState: number | null | undefined): boolean {
  return playerState === -1 || playerState === 3 || playerState === 5;
}

export interface SearchInputDescriptor {
  id?: string;
  name?: string;
  type?: string;
  placeholder?: string;
  role?: string;
}

export function isSearchInputAutofillTarget(attrs: SearchInputDescriptor): boolean {
  const typeLow = String(attrs.type || 'text').toLowerCase();
  if (typeLow === 'password' || typeLow === 'email' || typeLow === 'tel' || typeLow === 'hidden' || typeLow === 'checkbox' || typeLow === 'radio' || typeLow === 'file') {
    return false;
  }
  if (typeLow === 'search') return true;
  if (String(attrs.role || '').toLowerCase() === 'searchbox') return true;
  const idStr = String(attrs.id || '');
  const phStr = String(attrs.placeholder || '');
  const nameStr = String(attrs.name || '');
  return /search/i.test(idStr) || /search/i.test(nameStr) || /\bsearch\b/i.test(phStr);
}
