import { escapeHtml } from './formatting.ts';

export interface CardBoundaryMeta {
  kind: string;
  id?: string;
  title?: string;
  retryKey?: string;
  compact?: boolean;
}

export interface SectionBoundaryMeta {
  kind: string;
  title?: string;
  retryKey?: string;
}

const _retryHandlers = new Map<string, () => void>();
const _loggedErrorKeys = new Set<string>();

function _logBoundaryFaultOnce(scope: string, meta: { kind: string; id?: string; title?: string }, err: unknown): void {
  const errKey = `${scope}:${meta.kind}:${meta.id || meta.title || 'item'}`;
  if (_loggedErrorKeys.has(errKey)) return;
  _loggedErrorKeys.add(errKey);
  if (_loggedErrorKeys.size > 200) {
    _loggedErrorKeys.clear();
  }
  console.error(`[RP CardBoundary:${scope}] Fault isolated in ${meta.kind}`, {
    id: meta.id || '',
    title: meta.title || '',
    error: err,
  });
}

function _escapeJsSingleQuotedAttr(val: string): string {
  return escapeHtml(String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

/**
 * Registers a named retry handler that a fallback card or section button can invoke.
 */
export function registerCardBoundaryRetryHandler(key: string, fn: () => void): void {
  const cleanKey = String(key || '').trim();
  if (!cleanKey || typeof fn !== 'function') return;
  _retryHandlers.set(cleanKey, fn);
}

/**
 * Clears logged-error deduplication state (useful for tests or manual retry).
 */
export function resetCardBoundaryErrorLog(): void {
  _loggedErrorKeys.clear();
}

/**
 * Invoked by inline `onclick="rpRetryCardBoundary('...', this)"` on fallback cards.
 */
export function rpRetryCardBoundary(retryKey: string, triggerEl?: HTMLElement | null): boolean {
  const cleanKey = String(retryKey || '').trim();
  if (triggerEl && typeof triggerEl.closest === 'function') {
    const parentGrid = triggerEl.closest('[data-rp-render-sig], [data-rendered-sig]') as HTMLElement | null;
    if (parentGrid) {
      delete parentGrid.dataset.rpRenderSig;
      delete parentGrid.dataset.renderedSig;
      delete parentGrid.dataset.renderedCount;
    }
  }
  const handler = _retryHandlers.get(cleanKey);
  if (typeof handler === 'function') {
    try {
      handler();
      return true;
    } catch (retryErr) {
      console.error(`[RP CardBoundary] Retry handler "${cleanKey}" failed:`, retryErr);
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    const win = window as unknown as Record<string, unknown>;
    if (typeof win.syncPortalDataInBackground === 'function') {
      try {
        (win.syncPortalDataInBackground as (force: boolean) => void)(true);
        return true;
      } catch (_syncErr) {}
    }
  }
  return false;
}

/**
 * Builds an XSS-safe, theme-aware fallback card when a card renderer throws.
 */
export function buildCardErrorBoundaryHtml(meta: CardBoundaryMeta): string {
  const safeKind = escapeHtml(String(meta.kind || 'Card').trim() || 'Card');
  const rawTitle = String(meta.title || '').trim();
  const safeTitle = escapeHtml(rawTitle || `${meta.kind || 'Content'} Card`);
  const retryKey = String(meta.retryKey || meta.kind || 'portal').trim();
  const safeRetryJs = _escapeJsSingleQuotedAttr(retryKey);

  if (meta.compact) {
    return `
      <div class="rp-card-error-boundary is-compact" role="status" data-rp-boundary-kind="${safeKind}">
        <div class="rp-card-error-boundary-main">
          <span class="rp-card-error-boundary-icon" aria-hidden="true"><i class="fa-solid fa-triangle-exclamation"></i></span>
          <div class="rp-card-error-boundary-copy">
            <strong>${safeTitle}</strong>
            <span>Temporarily unavailable — tap Retry to reload.</span>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="rpRetryCardBoundary('${safeRetryJs}', this)">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button>
      </div>
    `;
  }

  return `
    <div class="card rp-card-error-boundary" role="status" data-rp-boundary-kind="${safeKind}">
      <div class="rp-card-error-boundary-icon" aria-hidden="true"><i class="fa-solid fa-triangle-exclamation"></i></div>
      <strong class="rp-card-error-boundary-title">${safeTitle}</strong>
      <p class="rp-card-error-boundary-msg">This ${safeKind.toLowerCase()} card couldn&apos;t load right now. Other items are unaffected.</p>
      <button type="button" class="btn btn-secondary btn-sm" onclick="rpRetryCardBoundary('${safeRetryJs}', this)">
        <i class="fa-solid fa-rotate-right"></i> Retry Card
      </button>
    </div>
  `;
}

/**
 * Error boundary for HTML-string card renderers (Live Tests, Dashboard Strip, Book Store).
 */
export function renderCardBoundaryHtml(meta: CardBoundaryMeta, renderFn: () => string): string {
  try {
    const out = renderFn();
    if (typeof out !== 'string') {
      throw new Error('Card renderer returned non-string output');
    }
    return out;
  } catch (err) {
    _logBoundaryFaultOnce('html', meta, err);
    return buildCardErrorBoundaryHtml(meta);
  }
}

/**
 * Error boundary for DOM-node card builders (Dictation/Audio, PDF, Pitman, CBT, Video, Words, Typing).
 */
export function renderCardBoundaryNode(
  meta: CardBoundaryMeta,
  buildNodeFn: () => Node | string | null | undefined
): Node | null {
  try {
    const out = buildNodeFn();
    if (out === null || out === undefined) return null;
    if (typeof out === 'string') {
      if (typeof document === 'undefined') return null;
      const wrapper = document.createElement('div');
      wrapper.innerHTML = out.trim();
      const frag = document.createDocumentFragment();
      while (wrapper.firstElementChild) {
        frag.appendChild(wrapper.firstElementChild);
      }
      return frag;
    }
    if (typeof Node !== 'undefined' && out instanceof Node) {
      return out;
    }
    return null;
  } catch (err) {
    _logBoundaryFaultOnce('node', meta, err);
    if (typeof document === 'undefined') return null;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildCardErrorBoundaryHtml(meta).trim();
    return wrapper.firstElementChild;
  }
}

/**
 * Section-level error boundary wrapping an entire grid/list render.
 */
export function renderSectionBoundary(
  container: HTMLElement | null | undefined,
  meta: SectionBoundaryMeta,
  renderFn: () => void
): boolean {
  try {
    renderFn();
    return true;
  } catch (err) {
    _logBoundaryFaultOnce('section', meta, err);
    if (container) {
      const safeTitle = escapeHtml(meta.title || `${meta.kind || 'Section'} temporarily unavailable`);
      const retryKey = String(meta.retryKey || meta.kind || 'portal').trim();
      const safeRetryJs = _escapeJsSingleQuotedAttr(retryKey);
      container.innerHTML = `
        <div class="card rp-card-error-boundary is-section" role="alert" data-rp-boundary-section="${escapeHtml(meta.kind)}">
          <div class="rp-card-error-boundary-icon" aria-hidden="true"><i class="fa-solid fa-shield-halved"></i></div>
          <strong class="rp-card-error-boundary-title">${safeTitle}</strong>
          <p class="rp-card-error-boundary-msg">We caught an unexpected error while loading this section so the rest of the portal stays responsive.</p>
          <button type="button" class="btn btn-primary btn-sm" onclick="rpRetryCardBoundary('${safeRetryJs}', this)">
            <i class="fa-solid fa-rotate-right"></i> Reload Section
          </button>
        </div>
      `;
    }
    return false;
  }
}

/**
 * Action-level async/sync error boundary for opening cards (never leaves loaders stuck).
 */
export async function runSafeCardAction<T>(
  actionLabel: string,
  fn: () => T | Promise<T>,
  onError?: (err: unknown) => void
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[RP SafeCardAction] "${actionLabel}" failed:`, err);
    if (typeof onError === 'function') {
      try {
        onError(err);
      } catch (_cbErr) {}
    } else if (typeof window !== 'undefined') {
      const win = window as unknown as Record<string, unknown>;
      if (typeof win.hideInstantPortalActionLoader === 'function') {
        try { (win.hideInstantPortalActionLoader as () => void)(); } catch (_h) {}
      }
      if (typeof win.showToast === 'function') {
        try {
          (win.showToast as (msg: string) => void)(`Could not open ${actionLabel}. Please try again.`);
        } catch (_t) {}
      }
    }
    return undefined;
  }
}
