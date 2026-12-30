/**
 * RP Skill | Ranjan Pathshala — XSS-Safe HTML Tagged Template Literal
 * Automatically HTML-escapes every interpolated value unless explicitly wrapped
 * in `rawHtml(...)`, preventing accidental XSS in template-literal DOM writes.
 */

const RAW_HTML_BRAND = Symbol('rp.rawHtml');

export interface SafeHtmlFragment {
  readonly [RAW_HTML_BRAND]: true;
  readonly value: string;
}

export function escapeHtmlStrict(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function rawHtml(trustedMarkup: string): SafeHtmlFragment {
  return {
    [RAW_HTML_BRAND]: true,
    value: String(trustedMarkup ?? ''),
  };
}

function isRawHtmlFragment(val: unknown): val is SafeHtmlFragment {
  return Boolean(val && typeof val === 'object' && RAW_HTML_BRAND in (val as Record<symbol, unknown>));
}

export function safeHtml(strings: TemplateStringsArray, ...values: unknown[]): string {
  let out = '';
  for (let i = 0; i < strings.length; i++) {
    out += strings[i];
    if (i < values.length) {
      const v = values[i];
      if (isRawHtmlFragment(v)) {
        out += v.value;
      } else if (Array.isArray(v)) {
        out += v.map((item) => (isRawHtmlFragment(item) ? item.value : escapeHtmlStrict(item))).join('');
      } else {
        out += escapeHtmlStrict(v);
      }
    }
  }
  return out;
}
