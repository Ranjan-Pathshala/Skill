/**
 * Zero-Footprint Media Proxy & Anti-New-Tab Utilities.
 *
 * Routes Google Drive / Docs / Googleusercontent and external study material URLs
 * through the server-side cookie-less `/api/media-proxy` endpoint so user Google
 * accounts never touch Drive directly (preventing "Shared with me" / "Recent"
 * footprints) and materials cannot be popped out or opened in another browser tab.
 */

export type ProtectedMediaKind = 'pdf' | 'image' | 'audio' | 'video' | 'file' | 'doc' | 'slides' | 'sheets';

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/;

function isHostOrSubdomain(hostname: string, domain: string): boolean {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const d = String(domain || '').toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

export function isGoogleDriveOrDocsUrl(rawUrl: string): boolean {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase();
    return (
      isHostOrSubdomain(host, 'drive.google.com') ||
      isHostOrSubdomain(host, 'docs.google.com') ||
      isHostOrSubdomain(host, 'drive.usercontent.google.com') ||
      (isHostOrSubdomain(host, 'googleusercontent.com') && parsed.pathname.includes('/d/'))
    );
  } catch {
    return false;
  }
}

export function extractGoogleDriveFileId(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (!isGoogleDriveOrDocsUrl(s)) return '';
  const match =
    s.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
    s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (match && match[1] && DRIVE_ID_PATTERN.test(match[1])) {
    return match[1];
  }
  return '';
}

export function detectProtectedDriveKind(rawUrl: string, fallbackKind: ProtectedMediaKind = 'file'): ProtectedMediaKind {
  const low = String(rawUrl || '').trim().toLowerCase();
  if (low.includes('docs.google.com/document/')) return 'doc';
  if (low.includes('docs.google.com/presentation/')) return 'slides';
  if (low.includes('docs.google.com/spreadsheets/')) return 'sheets';
  return fallbackKind;
}

export function buildDriveImageCdnUrl(driveId: string, size = 1600): string {
  const id = String(driveId || '').trim();
  if (!id || !DRIVE_ID_PATTERN.test(id)) return '';
  return `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=s${size}`;
}

export function extractDriveIdFromProxyOrUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const proxyMatch = s.match(/[?&]driveId=([a-zA-Z0-9_-]+)/);
  if (proxyMatch && proxyMatch[1] && DRIVE_ID_PATTERN.test(proxyMatch[1])) {
    return proxyMatch[1];
  }
  return extractGoogleDriveFileId(s);
}

export function unwrapProxyAndNormalizeDownloadUrl(rawInput: string): string {
  let clean = String(rawInput || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/api/media-proxy') || clean.startsWith('./api/media-proxy')) {
    try {
      const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'https://localhost';
      const parsed = new URL(clean, origin);
      const innerUrl = parsed.searchParams.get('url');
      const driveId = parsed.searchParams.get('driveId');
      const kind = String(parsed.searchParams.get('kind') || '').toLowerCase();
      if (innerUrl) {
        clean = innerUrl.trim();
      } else if (driveId && DRIVE_ID_PATTERN.test(driveId.trim())) {
        const cleanId = encodeURIComponent(driveId.trim());
        if (kind === 'doc') clean = `https://docs.google.com/document/d/${cleanId}/edit`;
        else if (kind === 'slides') clean = `https://docs.google.com/presentation/d/${cleanId}/edit`;
        else if (kind === 'sheets') clean = `https://docs.google.com/spreadsheets/d/${cleanId}/edit`;
        else clean = `https://drive.google.com/file/d/${cleanId}/view`;
      }
    } catch {
      // keep clean as-is
    }
  }
  if (/^(drive\.google\.com|docs\.google\.com|github\.com|raw\.githubusercontent\.com|lh\d\.googleusercontent\.com|www\.)/i.test(clean)) {
    clean = `https://${clean}`;
  }
  const ghMatch = clean.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/i);
  if (ghMatch) {
    clean = `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${ghMatch[3]}`;
  }
  if (/^https?:\/\/(?:www\.)?dropbox\.com\//i.test(clean) && !clean.includes('raw=1')) {
    clean = /[?&]dl=0\b/i.test(clean)
      ? clean.replace(/([?&])dl=0\b/i, '$1raw=1')
      : `${clean}${clean.includes('?') ? '&' : '?'}raw=1`;
  }
  return clean;
}

export function buildProtectedMediaProxyUrl(rawUrl: string, kind: ProtectedMediaKind = 'file'): string {
  const s = String(rawUrl || '').trim();
  if (!s || s === '-') return '';
  if (s.startsWith('data:') || s.startsWith('blob:')) return s;

  const proxyUnavailable = typeof window !== 'undefined' && (window as unknown as { __RP_MEDIA_PROXY_AVAILABLE__?: boolean }).__RP_MEDIA_PROXY_AVAILABLE__ === false;

  if (s.startsWith('/api/media-proxy') || s.startsWith('./api/media-proxy')) {
    if (proxyUnavailable) {
      const id = extractDriveIdFromProxyOrUrl(s);
      if (id) {
        if (kind === 'image') return buildDriveImageCdnUrl(id);
        if (kind === 'doc') return `https://docs.google.com/document/d/${encodeURIComponent(id)}/preview`;
        if (kind === 'slides') return `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/preview`;
        if (kind === 'sheets') return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/preview`;
        return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
      }
      const unwrapped = unwrapProxyAndNormalizeDownloadUrl(s);
      if (unwrapped && /^https?:\/\//i.test(unwrapped)) return unwrapped;
    }
    return s;
  }

  const driveId = extractGoogleDriveFileId(s);
  if (driveId) {
    const resolvedKind = detectProtectedDriveKind(s, kind);
    if (proxyUnavailable) {
      if (resolvedKind === 'image') return buildDriveImageCdnUrl(driveId);
      if (resolvedKind === 'doc') return `https://docs.google.com/document/d/${encodeURIComponent(driveId)}/preview`;
      if (resolvedKind === 'slides') return `https://docs.google.com/presentation/d/${encodeURIComponent(driveId)}/preview`;
      if (resolvedKind === 'sheets') return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(driveId)}/preview`;
      return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`;
    }
    return `/api/media-proxy?driveId=${encodeURIComponent(driveId)}&kind=${encodeURIComponent(resolvedKind)}`;
  }

  let normalized = s;
  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (host === 'github.com' || host === 'www.github.com') {
        const ghMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
        if (ghMatch) {
          normalized = `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${ghMatch[3]}`;
        }
      } else if ((host === 'dropbox.com' || host === 'www.dropbox.com') && !normalized.includes('raw=1')) {
        normalized = /[?&]dl=0\b/i.test(normalized)
          ? normalized.replace(/([?&])dl=0\b/i, '$1raw=1')
          : `${normalized}${normalized.includes('?') ? '&' : '?'}raw=1`;
      }
      // Leave YouTube, Vimeo & Facebook embed/video URLs untouched so their iframe players handle them
      if (
        isHostOrSubdomain(host, 'youtube.com') ||
        isHostOrSubdomain(host, 'youtu.be') ||
        isHostOrSubdomain(host, 'vimeo.com') ||
        isHostOrSubdomain(host, 'facebook.com') ||
        isHostOrSubdomain(host, 'fb.watch')
      ) {
        return normalized;
      }
    } catch {
      return '';
    }
    if (proxyUnavailable) {
      return normalized;
    }
    return `/api/media-proxy?url=${encodeURIComponent(normalized)}&kind=${encodeURIComponent(kind)}`;
  }

  return normalized;
}

function isSafeExternalHttpUrl(rawUrl: string): URL | null {
  const s = String(rawUrl || '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildDirectNativeDownloadUrl(rawInput: string, kindHint: ProtectedMediaKind = 'file'): { url: string; sameTabAttachment: boolean } {
  const unwrapped = unwrapProxyAndNormalizeDownloadUrl(rawInput);
  const parsed = isSafeExternalHttpUrl(unwrapped);
  if (!parsed) return { url: '', sameTabAttachment: false };

  const driveId = extractGoogleDriveFileId(parsed.toString());
  if (driveId) {
    const encId = encodeURIComponent(driveId);
    const detected = detectProtectedDriveKind(parsed.toString(), kindHint);
    if (detected === 'doc') {
      return { url: `https://docs.google.com/document/d/${encId}/export?format=pdf`, sameTabAttachment: true };
    }
    if (detected === 'slides') {
      return { url: `https://docs.google.com/presentation/d/${encId}/export/pdf`, sameTabAttachment: true };
    }
    if (detected === 'sheets') {
      return { url: `https://docs.google.com/spreadsheets/d/${encId}/export?format=pdf`, sameTabAttachment: true };
    }
    return {
      url: `https://drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`,
      sameTabAttachment: true,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (isHostOrSubdomain(host, 'youtube.com') || isHostOrSubdomain(host, 'youtu.be')) {
    return { url: '', sameTabAttachment: false };
  }

  return { url: parsed.toString(), sameTabAttachment: false };
}

export function buildStaticHostPdfEmbedCandidates(rawInput: string): {
  primaryUrl: string;
  altUrl: string;
  kind: 'drive' | 'workspace' | 'external' | '';
  isDrivePreview: boolean;
} {
  const unwrapped = unwrapProxyAndNormalizeDownloadUrl(rawInput);
  const parsed = isSafeExternalHttpUrl(unwrapped);
  if (!parsed) return { primaryUrl: '', altUrl: '', kind: '', isDrivePreview: false };

  const cleanStr = parsed.toString();
  const driveId = extractGoogleDriveFileId(cleanStr);
  if (driveId) {
    const encId = encodeURIComponent(driveId);
    const detected = detectProtectedDriveKind(cleanStr, 'pdf');
    if (detected === 'doc') {
      return {
        primaryUrl: `https://docs.google.com/document/d/${encId}/preview`,
        altUrl: '',
        kind: 'workspace',
        isDrivePreview: true,
      };
    }
    if (detected === 'slides') {
      return {
        primaryUrl: `https://docs.google.com/presentation/d/${encId}/preview`,
        altUrl: '',
        kind: 'workspace',
        isDrivePreview: true,
      };
    }
    if (detected === 'sheets') {
      return {
        primaryUrl: `https://docs.google.com/spreadsheets/d/${encId}/preview`,
        altUrl: '',
        kind: 'workspace',
        isDrivePreview: true,
      };
    }
    return {
      primaryUrl: `https://drive.google.com/file/d/${encId}/preview`,
      altUrl: '',
      kind: 'drive',
      isDrivePreview: true,
    };
  }

  const gviewUrl = `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(cleanStr)}`;
  return {
    primaryUrl: cleanStr,
    altUrl: gviewUrl,
    kind: 'external',
    isDrivePreview: false,
  };
}

const PROTECTED_VIEWER_SELECTOR = [
  '#reader-modal',
  '#embedded-image-modal',
  '#reference-video-modal',
  '#universal-media-modal',
  '#view-pdf',
  '#view-words',
  '#view-videocourse',
  '#view-audio',
  '#view-pitman',
  '#active-test-modal',
].join(', ');

let _antiNewTabInstalled = false;

export function installAntiNewTabMaterialGuards(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || _antiNewTabInstalled) return;
  _antiNewTabInstalled = true;

  // Block dragging protected images/videos/canvases into the browser tab strip
  document.addEventListener(
    'dragstart',
    (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest(PROTECTED_VIEWER_SELECTOR)) {
        const tag = target.tagName;
        if (tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'CANVAS' || tag === 'A') {
          e.preventDefault();
        }
      }
    },
    true,
  );

  // Block right-click "Open image/video/link in new tab" inside protected material viewers
  document.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const inModalViewer = target.closest('#reader-modal, #embedded-image-modal, #reference-video-modal, #universal-media-modal');
      const isMediaEl = Boolean(target.closest('img, video, audio, canvas, iframe, .card-thumb'));
      if (inModalViewer || (isMediaEl && target.closest(PROTECTED_VIEWER_SELECTOR))) {
        e.preventDefault();
      }
    },
    true,
  );

  // Block middle-click and Ctrl/Cmd/Shift + click on links/media inside protected material areas
  document.addEventListener(
    'auxclick',
    (e: MouseEvent) => {
      if (e.button !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(PROTECTED_VIEWER_SELECTOR)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );

  document.addEventListener(
    'click',
    (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if ((e.ctrlKey || e.metaKey || e.shiftKey) && target.closest(PROTECTED_VIEWER_SELECTOR)) {
        const linkOrMedia = target.closest('a, img, video, audio, .card, .card-thumb');
        if (linkOrMedia) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
      // Also prevent any stray <a target="_blank"> inside protected material viewers from escaping to a new tab
      const anchor = target.closest('a[target="_blank"]') as HTMLAnchorElement | null;
      if (anchor && anchor.closest(PROTECTED_VIEWER_SELECTOR)) {
        const href = anchor.getAttribute('href') || '';
        if (href && (isGoogleDriveOrDocsUrl(href) || href.includes('/api/media-proxy'))) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    },
    true,
  );
}

export type UniversalResourceKind = 'audio' | 'image' | 'pdf' | 'video' | 'external';

/**
 * Classifies an attached Notice Board / Announcement / Homework link without misrouting
 * websites, PDFs, images, or Drive links into the video player when no video/audio file exists.
 */
export function classifyUniversalResourceUrl(rawInput: string, titleHint = ''): UniversalResourceKind {
  const raw = String(rawInput || '').trim();
  if (!raw) return 'external';
  const low = raw.toLowerCase();
  const titleLow = String(titleHint || '').toLowerCase();

  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(low) || /[?&](kind|type)=audio\b/i.test(low)) {
    return 'audio';
  }
  if (
    /^data:image\//i.test(low) ||
    /\.(png|jpe?g|webp|gif|svg|bmp)(\?.*)?$/i.test(low) ||
    /^https?:\/\/lh\d\.googleusercontent\.com\//i.test(low) ||
    /[?&](kind|type)=image\b/i.test(low)
  ) {
    return 'image';
  }
  if (
    /^(https?:\/\/)?(t\.me|telegram\.me|telegram\.dog)\//i.test(raw) ||
    /youtube\.com\/(channel\/|c\/|user\/|@)/i.test(low)
  ) {
    return 'external';
  }
  if (
    /youtube\.com\/|youtu\.be\/|vimeo\.com\//i.test(low) ||
    /facebook\.com\/(?:.+\/videos\/|watch\/?|reel\/|video\.php|plugins\/video\.php)|(?:^|\/\/)fb\.watch\//i.test(low) ||
    /\.(mp4|webm|mkv|mov|avi|m4v|m3u8|ogv)(\?.*)?$/i.test(low) ||
    /[?&](kind|type)=video\b/i.test(low)
  ) {
    return 'video';
  }
  if (/drive\.google\.com\/drive\/folders\//i.test(low)) {
    return 'external';
  }
  if (
    /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp)(\?.*)?$/i.test(low) ||
    /docs\.google\.com\/(document|spreadsheets|presentation)\//i.test(low) ||
    isGoogleDriveOrDocsUrl(raw) ||
    /[?&](kind|type)=pdf\b/i.test(low)
  ) {
    if (titleLow.includes('audio')) return 'audio';
    if (titleLow.includes('video')) return 'video';
    return 'pdf';
  }
  if (titleLow.includes('audio')) return 'audio';
  if (titleLow.includes('video')) return 'video';
  return 'external';
}

export function classifyExternalPortalLinkLabel(rawInput: string, titleHint = ''): string {
  const raw = String(rawInput || '').trim();
  const low = raw.toLowerCase();
  const titleLow = String(titleHint || '').toLowerCase();
  if (/(^|\/\/)(t\.me|telegram\.me|telegram\.dog)\//i.test(low)) {
    if (/\/joinchat\/|\/\+/.test(low) || /\b(group|discussion|chat|doubt)\b/.test(titleLow)) {
      return 'Join Telegram Group';
    }
    return 'Join Telegram Channel';
  }
  if (/^https?:\/\//i.test(low)) {
    return 'Visit Website';
  }
  return 'Open Official Link';
}

/**
 * Verifies that an upstream HTTP payload was completely received (not truncated
 * mid-transfer when upstream closed the socket early). Compressed responses
 * (`gzip`, `br`, `deflate`) are transparently decoded by fetch(), so their
 * declared compressed Content-Length cannot be compared against decoded bytes.
 */
export function isCompleteUpstreamPayload(
  receivedBytes: number,
  declaredContentLength: number,
  contentEncoding?: string | null
): boolean {
  const received = Number(receivedBytes || 0);
  const declared = Number(declaredContentLength || 0);
  if (!Number.isFinite(received) || received <= 0) return false;
  const enc = String(contentEncoding || '').trim().toLowerCase();
  const isEncoded = Boolean(enc && enc !== 'identity');
  if (!isEncoded && Number.isFinite(declared) && declared > 0 && received < declared) {
    return false;
  }
  return true;
}

/**
 * Computes expected byte count from an HTTP 206 Content-Range header (e.g.
 * `bytes 65536-131071/4000000`), falling back to Content-Length when absent.
 */
export function extractExpectedRangeChunkBytes(
  contentRangeHeader: string | null | undefined,
  contentLength: number
): number {
  const cr = String(contentRangeHeader || '').trim();
  const m = cr.match(/bytes\s+(\d+)-(\d+)\/(?:\d+|\*)/i);
  if (m && m[1] !== undefined && m[2] !== undefined) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      return end - start + 1;
    }
  }
  const len = Number(contentLength || 0);
  return Number.isFinite(len) && len > 0 ? len : 0;
}

/**
 * Safely extracts `[begin..safeEnd]` when an upstream unexpectedly answers a
 * byte-range request with HTTP 200 OK instead of 206 Partial Content. Never feeds
 * offset-0 bytes into a non-zero `begin` offset when the buffer is incomplete.
 */
export function sliceUnexpected200RangeResponse(
  bytes: Uint8Array,
  begin: number,
  safeEnd: number
): { ok: boolean; chunk?: Uint8Array; reason?: string } {
  const b = Math.max(0, Math.floor(Number(begin) || 0));
  const e = Math.max(b, Math.floor(Number(safeEnd) || 0));
  if (!bytes || !(bytes instanceof Uint8Array)) {
    return { ok: false, reason: 'empty' };
  }
  if (bytes.byteLength < e + 1) {
    return { ok: false, reason: 'truncated_200' };
  }
  return { ok: true, chunk: bytes.slice(b, e + 1) };
}

