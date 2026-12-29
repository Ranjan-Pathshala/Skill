/**
 * Centralized HTML, attribute, and URL sanitization helpers for safe DOM updates.
 */
export function escapeHtmlText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlAttr(value: unknown): string {
  return escapeHtmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely encodes a value for embedding inside a single-quoted JS string literal
 * within a double-quoted HTML event attribute (e.g. onclick="fn('...')").
 * Escapes JS syntax characters first so HTML attribute decoding cannot break out.
 */
export function escapeJsSingleQuoteArg(value: unknown): string {
  const jsEscaped = String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\x3c')
    .replace(/>/g, '\\x3e');
  return escapeHtmlAttr(jsEscaped);
}

/**
 * Allows only http:, https:, mailto:, tel:, and relative same-origin paths.
 * Blocks javascript:, vbscript:, and data: URIs (except safe non-SVG raster data images when explicitly permitted).
 */
export function sanitizeUrlHref(rawUrl: unknown, allowRasterDataImage = false): string {
  const cleaned = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned || cleaned.startsWith('//')) return '';
  if (cleaned.startsWith('/') || cleaned.startsWith('./') || cleaned.startsWith('../') || cleaned.startsWith('#')) {
    return cleaned;
  }
  const lower = cleaned.replace(/\s+/g, '').toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:') || lower.startsWith('tel:')) {
    return cleaned;
  }
  if (allowRasterDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(lower)) {
    return cleaned;
  }
  return '';
}

