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
 * Allows only http:, https:, mailto:, tel:, and relative same-origin paths.
 * Blocks javascript:, vbscript:, and data: URIs (except safe non-SVG raster data images when explicitly permitted).
 */
export function sanitizeUrlHref(rawUrl: unknown, allowRasterDataImage = false): string {
  const cleaned = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return '';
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

/**
 * Safely updates an element's plain text content without invoking HTML parsing.
 */
export function setSafeTextContent(el: Element | null | undefined, text: unknown): void {
  if (!el) return;
  el.textContent = String(text ?? '');
}
