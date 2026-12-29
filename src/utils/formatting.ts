/**
 * Pure string, date, URL, media-clip time, and passage word/stroke utilities.
 */

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function rpSanitizeUrl(url: unknown): string {
  const raw = String(url ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!raw) return '';
  if (/^(javascript|data:text\/html|data:image\/svg|vbscript):/i.test(raw)) return '';
  if (raw.startsWith('//')) return '';
  if (/^(https?:\/\/|\/(?!\/)|\.\.?\/|#|mailto:|tel:|upi:\/\/|blob:|data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);|data:audio\/|data:application\/pdf)/i.test(raw)) {
    return raw;
  }
  return '';
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalDate(dateInput: unknown): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const cleanStr = dateInput.trim();
    if (!cleanStr || cleanStr === '-') return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanStr)) return cleanStr;
    // Timezone-free local datetime (e.g. "2026-12-05 14:30:00" or "2026-12-05T14:30:00" without Z/offset)
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(cleanStr)) {
      return cleanStr.slice(0, 10);
    }
    // ISO timestamp with UTC "Z" or explicit timezone offset (e.g. Google Sheets midnight IST -> "2026-12-04T18:30:00.000Z")
    const parsed = new Date(cleanStr);
    if (!Number.isNaN(parsed.getTime())) {
      return getLocalDateString(parsed);
    }
    const isoMatch = cleanStr.match(/(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    return cleanStr.split('T')[0];
  }
  const d = new Date(dateInput as string | number | Date);
  if (Number.isNaN(d.getTime())) {
    return String(dateInput).split('T')[0];
  }
  return getLocalDateString(d);
}

const SHORT_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatHumanReadableDate(dateInput: unknown): string {
  const ymd = formatLocalDate(dateInput);
  if (!ymd) return '';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const mon = SHORT_MONTH_NAMES[monthIdx];
  if (!mon || !Number.isFinite(day) || day < 1 || day > 31) return ymd;
  return `${day} ${mon} ${year}`;
}

/**
 * Normalizes a media clip Start/End time value into a clean "MM:SS" or "HH:MM:SS" string.
 * Recovers values that Google Sheets auto-serialized into 1899-12-29/1899-12-30 Date strings
 * (e.g. "00:15" -> "1899-12-30T00:15:00.000Z" or timezone-shifted Date strings).
 */
export function normalizeMediaClipTimeValue(input: unknown): string {
  if (input === null || input === undefined) return '';
  const raw = String(input).trim();
  if (!raw || raw === '-') return '';

  // Already numeric seconds (e.g. "15" or "95")
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const sec = Number(raw);
    return Number.isFinite(sec) && sec >= 0 ? formatMediaClipSec(Math.floor(sec)) : '';
  }

  // Already clean MM:SS or HH:MM:SS
  if (/^\d{1,3}:\d{1,2}(:\d{1,2})?$/.test(raw)) {
    const parts = raw.split(':').map((p) => Number(p.trim()));
    if (parts.every((n) => Number.isFinite(n) && n >= 0)) {
      if (parts.length === 2) {
        return `${String(Math.floor(parts[0])).padStart(2, '0')}:${String(Math.floor(parts[1])).padStart(2, '0')}`;
      }
      if (parts.length === 3) {
        const [h, m, s] = parts.map((n) => Math.floor(n));
        if (h === 0) return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      }
    }
  }

  // Detect Google Sheets Date/ISO serialization of time values (e.g. "1899-12-30T00:15:00.000Z", "Sat Dec 30 1899 ...")
  const looksLikeDate =
    /1899-12-2[89]|1899-12-3[01]|^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}|GMT|UTC|\b1899\b/i.test(raw);
  if (looksLikeDate) {
    let h: number;
    let m: number;
    let s: number;
    const isUtcIso = /T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(raw);
    const explicitTimeMatch = !isUtcIso ? raw.match(/\b(\d{1,2}):(\d{2}):(\d{2})\b/) : null;
    if (explicitTimeMatch) {
      h = Number(explicitTimeMatch[1]);
      m = Number(explicitTimeMatch[2]);
      s = Number(explicitTimeMatch[3]);
    } else {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return '';
      h = d.getHours();
      m = d.getMinutes();
      s = d.getSeconds();
    }
    // Google Sheets parses "MM:SS" input like "00:15" or "05:30" as HH:MM:00 (hours=MM, minutes=SS, seconds=0)
    if (s === 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    if (h === 0) {
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  return '';
}

/**
 * Parses a clip timestamp string ("MM:SS", "HH:MM:SS", numeric seconds, or Sheets Date string) into seconds.
 * Returns null if blank or invalid.
 */
export function parseMediaClipTimeSec(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw || raw === '-') return null;
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const sec = Number(raw);
    return Number.isFinite(sec) && sec >= 0 ? Math.floor(sec) : null;
  }
  const normalized = normalizeMediaClipTimeValue(raw);
  if (!normalized) return null;
  const parts = normalized.split(':').map((p) => p.trim());
  if (parts.length === 2 || parts.length === 3) {
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (nums.length === 2) return Math.floor(nums[0] * 60 + nums[1]);
    return Math.floor(nums[0] * 3600 + nums[1] * 60 + nums[2]);
  }
  return null;
}

export function formatMediaClipSec(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '00:00';
  }
  const secs = Math.floor(totalSeconds);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Formats a Live Test countdown duration dynamically:
 * - Includes days only when >= 1 day
 * - Includes hours when >= 1 hour (or when days > 0)
 * - Always displays minutes and seconds (e.g. "2d 04h 15m 09s", "3h 12m 45s", "14m 08s")
 */
export function formatLiveTestCountdown(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '0m 00s';
  }
  const sec = Math.floor(totalSeconds);
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  const parts: string[] = [];
  if (days > 0) {
    parts.push(`${days}d`);
    parts.push(`${String(hours).padStart(2, '0')}h`);
    parts.push(`${String(mins).padStart(2, '0')}m`);
    parts.push(`${String(secs).padStart(2, '0')}s`);
    return parts.join(' ');
  }
  if (hours > 0) {
    parts.push(`${hours}h`);
    parts.push(`${String(mins).padStart(2, '0')}m`);
    parts.push(`${String(secs).padStart(2, '0')}s`);
    return parts.join(' ');
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function countPassageWords(text: string): number {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function countPassageStrokes(text: string): number {
  return String(text || '').replace(/\r\n/g, '\n').length;
}

/**
 * Capitalizes the first alphabetic letter of every word in an alert/toast message
 * while preserving URLs, emails, all-caps acronyms (WPM, CBT, OTP, PDF, CSV, SSC, etc.),
 * emojis, numbers, and unit suffixes (e.g. "10s", "5m", "100%").
 */
export function formatAlertTitleCase(message: unknown): string {
  const raw = String(message ?? '');
  if (!raw.trim()) return raw;
  return raw
    .split(/(\s+)/)
    .map((segment) => {
      if (!segment || /^\s+$/.test(segment)) return segment;
      // Preserve URLs and email addresses verbatim
      if (/^(https?:\/\/|www\.|mailto:|tel:|upi:\/\/)/i.test(segment) || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(segment)) {
        return segment;
      }
      // Preserve numbers with short unit suffixes like 10s, 5m, 1st, 2nd, 3rd, 4th, 100px
      if (/^[^a-zA-Z]*\d+(?:[.,:]\d+)*(?:s|ms|m|h|d|w|px|x|st|nd|rd|th|%)?[^a-zA-Z]*$/i.test(segment)) {
        return segment;
      }
      // Capitalize first letter after any leading punctuation/emoji/quote/slash/hyphen
      return segment.replace(/(^|[/(\[{"'“‘—–-])([a-z])/g, (_m, lead: string, ch: string) => lead + ch.toUpperCase())
        .replace(/^([^a-zA-Z\d]*?)([a-z])/, (_m, lead: string, ch: string) => lead + ch.toUpperCase());
    })
    .join('');
}

