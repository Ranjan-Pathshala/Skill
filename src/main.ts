/**
 * RP Skill | Ranjan Pathshala — Modular Vite ES Entry Point.
 *
 * Boot order:
 *  1. Safe storage / BroadcastChannel shim + early light/dark theme attribute
 *  2. Modular CSS cascade (tokens -> layout -> components -> views -> exams -> admin -> polish)
 *  3. Mount modular HTML shell, 18 portal views & modal suites into #app-root
 *  4. Bind reactive portalState descriptors onto window
 *  5. Bind exported feature handlers onto window for inline HTML events
 *  6. Register centralized lifecycle hooks (zero monkey-patching!)
 */

import { initStorageAndThemeShim } from './core/storageShim.ts';
import { installSafeStorageGlobals } from './core/storage.ts';
initStorageAndThemeShim();
installSafeStorageGlobals();

import './styles/index.css';
import { mountPortalShell } from './templates/mountShell.ts';
import { bindStateToWindow } from './core/state.ts';
import { bindPortalGlobals } from './bridge/globals.ts';
import { registerPortalHooks } from './features/registerHooks.js';
import { initDelegatedEventBridge } from './core/delegatedEvents.ts';
import { installAntiNewTabMaterialGuards } from './utils/mediaProxy.ts';
import { initUniversalSearchableSelects } from './utils/searchableSelect.ts';
import { initGlobalUnsavedGuard } from './core/unsavedGuard.ts';
import { diffHeaderViewportMetrics, type HeaderViewportMetrics } from './utils/performanceHelpers.ts';
import { isSearchInputAutofillTarget } from './utils/youtubePlayback.ts';
import './utils/catalogUxHelpers.js';
import './utils/studentPortalEnhancements.js';
import './utils/adminSuite2026.js';
import './utils/studentEnhancements2026.js';
import { initOpsEnhancements } from './features/opsEnhancements.ts';
import { extractAppAssetSignature } from './utils/featurePack2026.ts';

mountPortalShell();
bindStateToWindow();
bindPortalGlobals();
registerPortalHooks();
initDelegatedEventBridge();
installAntiNewTabMaterialGuards();
initUniversalSearchableSelects();
initGlobalUnsavedGuard();
initOpsEnhancements();
const _hasWarmAuthUser = (() => {
  try {
    const cu = (window as unknown as Record<string, unknown>).portalState as { currentUser?: { userId?: string; token?: string; role?: string } } | undefined;
    const u = cu?.currentUser;
    if (!u) return false;
    const roleLow = String(u.role || '').toLowerCase().trim();
    const uidUp = String(u.userId || '').toUpperCase().trim();
    return roleLow !== 'guest' && uidUp !== 'GUEST' && Boolean(u.userId || u.token);
  } catch {
    return false;
  }
})();
if (!_hasWarmAuthUser && typeof (window as unknown as Record<string, unknown>).buildAuthShowcaseMarquee === 'function') {
  ((window as unknown as Record<string, unknown>).buildAuthShowcaseMarquee as (k?: string) => void)('all');
}

function initScrollRevealAnimations(): void {
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('rp-revealed');
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -24px 0px', threshold: 0.05 },
  );

  const UNBOUND_SELECTOR =
    '.auth-user-feature-card:not([data-rp-reveal-bound="1"]):not(.rp-marquee-feature-card):not(.rp-showcase-tracks-source .auth-user-feature-card), .rp-quick-launch-tile:not([data-rp-reveal-bound="1"]), .stat-card:not([data-rp-reveal-bound="1"])';

  const observeTargets = (root: ParentNode = document) => {
    const els = root.querySelectorAll(UNBOUND_SELECTOR);
    if (els.length === 0) return;

    const vh = window.innerHeight || 800;
    const visibleEls: Element[] = [];
    const offscreenEls: Element[] = [];

    // Phase 1: Batch all layout reads before any DOM writes to prevent forced reflows
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const rect = el.getBoundingClientRect();
      if (rect.top < vh && rect.bottom > 0) {
        visibleEls.push(el);
      } else {
        offscreenEls.push(el);
      }
    }

    // Phase 2: Batch all DOM attribute/class writes
    for (let i = 0; i < visibleEls.length; i++) {
      const el = visibleEls[i];
      el.setAttribute('data-rp-reveal-bound', '1');
      el.classList.add('rp-revealed');
    }
    for (let i = 0; i < offscreenEls.length; i++) {
      const el = offscreenEls[i];
      el.setAttribute('data-rp-reveal-bound', '1');
      el.classList.add('rp-reveal-ready');
      observer.observe(el);
    }
  };

  observeTargets();
  const viewport = document.getElementById('app-viewport');
  if (viewport) {
    (window as unknown as Record<string, unknown>).__rpObserveRevealTargets = (roots: Element[] | null) => {
      if (!roots) {
        const activeView = viewport.querySelector('.app-view.active, .app-view.active-view');
        observeTargets(activeView || viewport);
        return;
      }
      for (let k = 0; k < roots.length; k++) {
        const el = roots[k];
        if (el.isConnected && viewport.contains(el)) observeTargets(el);
      }
    };
  }
}

initScrollRevealAnimations();

function initStickyHeaderNavSync(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let rafId = 0;
  let lastMetrics: HeaderViewportMetrics | null = null;
  const cachedHeaderEl = document.querySelector('header');
  const isTouchDeviceStatic =
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  const syncHeaderBottom = () => {
    rafId = 0;
    const vv = window.visualViewport;
    const innerH = window.innerHeight || document.documentElement.clientHeight || 0;
    const vvH = vv && vv.height ? vv.height : innerH;
    // Never exceed the live visible browser viewport height (prevents taskbar clipping on PC)
    const clampedH = innerH > 0 ? Math.min(vvH, innerH) : vvH;
    const vvh = Math.max(240, Math.round(clampedH));
    const vvTop = Math.max(0, Math.round(vv ? vv.offsetTop : 0));
    const baselineH = Math.max(innerH, window.screen ? window.screen.height * 0.72 : 0, 560);
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const inputFocused = activeTag === 'TEXTAREA' || activeTag === 'INPUT';
    const isShortVkb = isTouchDeviceStatic && (Boolean(vv && vv.height < baselineH * 0.76) || (inputFocused && vvh < 540));

    const headerEl = cachedHeaderEl && cachedHeaderEl.isConnected ? cachedHeaderEl : document.querySelector('header');
    const bottomPx = headerEl ? Math.max(0, Math.floor(headerEl.getBoundingClientRect().bottom)) : 0;
    const isScrolled = window.scrollY > 4;

    const nextMetrics: HeaderViewportMetrics = {
      vvh,
      vvTop,
      headerBottom: bottomPx,
      isShortVkb,
      isScrolled,
    };
    const diff = diffHeaderViewportMetrics(lastMetrics, nextMetrics);
    if (!diff.anyChanged) return;
    lastMetrics = nextMetrics;

    const rootStyle = document.documentElement.style;
    if (diff.changedVvh) rootStyle.setProperty('--rp-vvh', `${vvh}px`);
    if (diff.changedVvTop) rootStyle.setProperty('--rp-vv-top', `${vvTop}px`);
    if (diff.changedVkb) document.body.classList.toggle('rp-vkb-open', isShortVkb);
    if (headerEl) {
      if (diff.changedHeaderBottom) rootStyle.setProperty('--rp-header-bottom', `${bottomPx}px`);
      if (diff.changedScrolled) headerEl.classList.toggle('rp-header-scrolled', isScrolled);
    }
  };

  (window as unknown as Record<string, unknown>).__syncRpHeaderBottom = syncHeaderBottom;

  const scheduleSync = () => {
    if (!rafId) rafId = window.requestAnimationFrame(syncHeaderBottom);
  };

  syncHeaderBottom();
  window.addEventListener('scroll', scheduleSync, { passive: true });
  window.addEventListener('resize', scheduleSync, { passive: true });
  window.addEventListener('orientationchange', scheduleSync, { passive: true });
  window.addEventListener('load', scheduleSync, { passive: true });
  document.addEventListener('DOMContentLoaded', scheduleSync, { passive: true });
  document.addEventListener('fullscreenchange', scheduleSync, { passive: true });
  document.addEventListener('webkitfullscreenchange', scheduleSync, { passive: true });
  document.addEventListener('focusin', scheduleSync, { passive: true });
  document.addEventListener('focusout', scheduleSync, { passive: true });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleSync, { passive: true });
    window.visualViewport.addEventListener('scroll', scheduleSync, { passive: true });
  }

  const headerEl = document.querySelector('header');
  if (headerEl && 'ResizeObserver' in window) {
    new ResizeObserver(scheduleSync).observe(headerEl);
  }

  const topBannerIds = [
    'announcement-banner',
    'unverified-email-lock-banner',
    'batch-subscription-expiry-banner',
    'rp-load-retry-banner'
  ];
  if ('MutationObserver' in window) {
    topBannerIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        new MutationObserver(scheduleSync).observe(el, {
          attributes: true,
          attributeFilter: ['style', 'class', 'hidden']
        });
      }
    });
  }
}

initStickyHeaderNavSync();

function initGlobalCrashRecoveryBoundary(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__rpGlobalCrashBoundaryInstalled) return;
  w.__rpGlobalCrashBoundaryInstalled = true;

  let lastToastAt = 0;

  const isBenignNoise = (msg: string, name = ''): boolean => {
    const low = msg.toLowerCase();
    const lowName = name.toLowerCase();
    if (lowName === 'aborterror' || low.includes('aborted') || low.includes('user aborted')) return true;
    if (low.includes('resizeobserver loop') || low === 'script error.' || low.includes('websocket')) return true;
    return false;
  };

  const recoverUiFromUnexpectedCrash = (rawMessage: string, errName = '') => {
    if (isBenignNoise(rawMessage, errName)) return;

    // 1. Always release any stuck full-screen workspace loader overlay
    try {
      if (typeof w.hideInstantPortalActionLoader === 'function') {
        (w.hideInstantPortalActionLoader as () => void)();
      }
      if (typeof w.showLoader === 'function') {
        (w.showLoader as (show: boolean, forceReset?: boolean) => void)(false, true);
      }
    } catch {
      // Fall back to direct DOM cleanup below
    }
    const globalLoader = document.getElementById('global-loader');
    if (globalLoader && globalLoader.style.display !== 'none') {
      globalLoader.classList.remove('rp-loader-instant-active');
      globalLoader.style.display = 'none';
    }
    const submitOverlay = document.getElementById('rp-test-submit-progress-overlay');
    if (submitOverlay && submitOverlay.style.display !== 'none') {
      submitOverlay.style.display = 'none';
      submitOverlay.setAttribute('aria-hidden', 'true');
    }

    // 2. Re-enable auth & exam submit buttons if stuck in loading/disabled state
    const stuckBtnIds = [
      'btn-login-submit',
      'btn-signup-submit',
      'btn-mfa-verify-submit',
      'btn-forget-submit',
      'cbt-bottom-submit-test-btn',
      'cbt-palette-submit-btn',
      'test-submit-btn'
    ];
    for (const id of stuckBtnIds) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn && btn.disabled) btn.disabled = false;
    }

    // 3. Release orphaned scroll or fullscreen locks when no active exam or modal is visibly open
    try {
      const isElVisible = (el: HTMLElement | null): boolean => {
        if (!el) return false;
        const st = window.getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
      };
      const examModalVisible =
        isElVisible(document.getElementById('active-test-modal')) ||
        isElVisible(document.getElementById('cbt-active-interface')) ||
        isElVisible(document.getElementById('cbt-exam-interface'));
      const anyVisibleModal =
        examModalVisible ||
        Array.from(document.querySelectorAll<HTMLElement>('.modal-backdrop, .modal-overlay, [role="dialog"]')).some((el) =>
          isElVisible(el)
        );
      if (!examModalVisible) {
        document.body.classList.remove('immersive-fullscreen-lock', 'cbt-exam-fullscreen-lock');
      }
      if (!anyVisibleModal) {
        document.documentElement.classList.remove('rp-scroll-locked', 'rp-modal-scroll-locked');
        document.body.classList.remove('rp-modal-scroll-locked');
        if (document.documentElement.style.overflow === 'hidden') document.documentElement.style.overflow = '';
        if (document.body.style.overflow === 'hidden') document.body.style.overflow = '';
      }
    } catch {
      // ignore layout inspection issues
    }

    // 4. Notify user gently at most once every 6 seconds
    const now = Date.now();
    if (now - lastToastAt > 6000 && typeof w.showToast === 'function') {
      lastToastAt = now;
      try {
        (w.showToast as (m: string) => void)('Unexpected error encountered. Workspace recovered safely.');
      } catch {
        // ignore toast failures
      }
    }
  };

  window.addEventListener('error', (event: ErrorEvent) => {
    const msg = String(event?.message || (event?.error && (event.error as Error).message) || '');
    const name = String((event?.error && (event.error as Error).name) || '');
    recoverUiFromUnexpectedCrash(msg, name);
  });

  const reloadClearingShellCacheOnce = () => {
    try {
      if (sessionStorage.getItem('rp_preload_reload_once')) return false;
      sessionStorage.setItem('rp_preload_reload_once', '1');
      if (typeof caches !== 'undefined') {
        Promise.race([
          caches.keys().then((ks) =>
            Promise.all(ks.filter((k) => k.endsWith('-shell')).map((k) => caches.delete(k)))
          ),
          new Promise((resolve) => setTimeout(resolve, 350)),
        ])
          .catch(() => {})
          .finally(() => window.location.reload());
      } else {
        window.location.reload();
      }
      return true;
    } catch {
      return false;
    }
  };

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event?.reason as { message?: unknown; name?: unknown } | string | undefined;
    const msg = typeof reason === 'string'
      ? reason
      : String((reason && reason.message) || reason || '');
    const name = typeof reason === 'object' && reason ? String(reason.name || '') : '';
    // Prevent stale dynamic-import chunk rejections on GitHub Pages from blanking the screen
    if (/dynamically imported module|failed to fetch dynamically imported|loading chunk|loading css chunk/i.test(msg)) {
      if (reloadClearingShellCacheOnce()) return;
    }
    recoverUiFromUnexpectedCrash(msg, name);
  });

  // Vite fires vite:preloadError when a newly deployed GitHub Pages build removes old hashed chunks
  window.addEventListener('vite:preloadError', (event: Event) => {
    try {
      event.preventDefault();
      if (reloadClearingShellCacheOnce()) return;
    } catch {
      // fall through to safe recovery UI
    }
    recoverUiFromUnexpectedCrash('Chunk load failed after update', 'ChunkLoadError');
  });

  // Clear one-shot reload guard cleanly once page finishes loading
  window.addEventListener('load', () => {
    setTimeout(() => {
      try { sessionStorage.removeItem('rp_preload_reload_once'); } catch {}
    }, 3000);
  }, { once: true });
}

initGlobalCrashRecoveryBoundary();

function initPwaAndMobileDateEnhancers(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. Sync Workspace Menu Install App button visibility (#pwa-install-btn)
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.syncPwaInstallButtonVisibility === 'function') {
    (w.syncPwaInstallButtonVisibility as () => void)();
  }

  // 3. Offline / Online connectivity indicator sync
  const syncOnlineIndicator = () => {
    const el = document.getElementById('offline-status-indicator');
    if (el) el.style.display = navigator.onLine ? 'none' : 'inline-flex';
  };
  syncOnlineIndicator();
  window.addEventListener('online', syncOnlineIndicator);
  window.addEventListener('offline', syncOnlineIndicator);

  // 4. Universal Desktop & Mobile <input type="date|month|datetime-local"> placeholder enhancer (never renders blank!)
  const resolveDatePlaceholder = (inp: HTMLInputElement): string => {
    const direct = inp.getAttribute('placeholder') || inp.getAttribute('aria-label') || inp.getAttribute('title');
    if (direct && direct.trim()) return direct.trim();
    if (inp.id) {
      const safeId = inp.id.replace(/"/g, '\\"');
      const lbl = document.querySelector(`label[for="${safeId}"]`);
      const lblText = lbl?.textContent?.replace(/[*:\s]+$/g, '').trim();
      if (lblText && lblText.length <= 32) return lblText;
      const low = inp.id.toLowerCase();
      if (low.includes('from') || low.includes('start')) return 'From Date';
      if (low.includes('to') || low.includes('end')) return 'To Date';
      if (low.includes('valid') || low.includes('expir')) return 'Valid Until';
      if (low.includes('dob') || low.includes('birth')) return 'Date of Birth';
      if (low.includes('month')) return 'Select Month';
    }
    if (inp.type === 'month') return 'Select Month';
    if (inp.type === 'datetime-local') return 'Select Date & Time';
    return 'Select Date';
  };

  const syncSingleDateInput = (inp: HTMLInputElement) => {
    if (!inp.getAttribute('data-rp-date-ph')) {
      inp.setAttribute('data-rp-date-ph', resolveDatePlaceholder(inp));
    }
    if (!inp.classList.contains('rp-date-input-visible')) {
      inp.classList.add('rp-date-input-visible');
    }
    const hasVal = Boolean(inp.value && String(inp.value).trim());
    const nextState = hasVal ? '1' : '0';
    if (inp.getAttribute('data-has-value') !== nextState) {
      inp.setAttribute('data-has-value', nextState);
    }
  };

  const syncDateInputs = (root: ParentNode = document) => {
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type="date"], input[type="month"], input[type="datetime-local"]');
    inputs.forEach((inp) => {
      syncSingleDateInput(inp);
      if (!inp.dataset.rpDateBound) {
        inp.dataset.rpDateBound = '1';
        const onVal = () => syncSingleDateInput(inp);
        inp.addEventListener('change', onVal);
        inp.addEventListener('input', onVal);
        inp.addEventListener('blur', onVal);
        inp.addEventListener('focus', onVal);
      }
    });
  };

  const shieldAutofillTargets = (root: ParentNode = document) => {
    const inputs = root.querySelectorAll<HTMLInputElement>('input');
    inputs.forEach((inp) => {
      if (inp.dataset.rpAutofillShielded === '1') return;
      const typeLow = (inp.type || 'text').toLowerCase();
      const idStr = inp.id || '';
      if (typeLow === 'password') {
        const isLoginField = /^(login|signup)-/i.test(idStr) || inp.closest('#form-login, #form-signup');
        if (!isLoginField && !inp.getAttribute('autocomplete')) {
          inp.setAttribute('autocomplete', 'new-password');
          inp.setAttribute('data-lpignore', 'true');
          inp.setAttribute('data-1p-ignore', 'true');
        }
        inp.dataset.rpAutofillShielded = '1';
        return;
      }
      if (isSearchInputAutofillTarget({
        id: idStr,
        name: inp.getAttribute('name') || '',
        type: typeLow,
        placeholder: inp.getAttribute('placeholder') || '',
        role: inp.getAttribute('role') || '',
      })) {
        inp.setAttribute('autocomplete', 'off');
        inp.setAttribute('autocorrect', 'off');
        inp.setAttribute('autocapitalize', 'off');
        inp.setAttribute('spellcheck', 'false');
        inp.setAttribute('data-lpignore', 'true');
        inp.setAttribute('data-1p-ignore', 'true');
        inp.setAttribute('data-bwignore', 'true');
        inp.setAttribute('data-form-type', 'other');
        if (!inp.getAttribute('name') && idStr) {
          inp.setAttribute('name', `rp_q_${idStr.replace(/[^a-zA-Z0-9_]/g, '_')}`);
        }
        inp.dataset.rpAutofillShielded = '1';
      }
    });
  };

  // Intercept programmatic `dateInput.value = '...'` updates so modals/resets immediately refresh visible date state
  try {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set && desc.get && !(window as unknown as Record<string, unknown>).__rpDateValHooked) {
      (window as unknown as Record<string, unknown>).__rpDateValHooked = true;
      Object.defineProperty(HTMLInputElement.prototype, 'value', {
        configurable: true,
        enumerable: desc.enumerable,
        get() {
          return desc.get!.call(this);
        },
        set(val: string) {
          desc.set!.call(this, val);
          const t = this.type;
          if (t === 'date' || t === 'month' || t === 'datetime-local') {
            syncSingleDateInput(this);
          }
        },
      });
    }
  } catch {
    // ignore if browser locks HTMLInputElement.prototype.value
  }

  (window as unknown as Record<string, unknown>).refreshAllDateInputStates = syncDateInputs;
  syncDateInputs();
  shieldAutofillTargets();
  if ('MutationObserver' in window) {
    const pendingRoots = new Set<Element>();
    let debounceTimer: number | undefined;
    const flushPendingRoots = () => {
      debounceTimer = undefined;
      const revealHook = (window as unknown as Record<string, unknown>).__rpObserveRevealTargets as
        | ((roots: Element[] | null) => void)
        | undefined;
      if (pendingRoots.size > 30) {
        pendingRoots.clear();
        const activeView = document.querySelector('.app-view.active, .app-view.active-view');
        syncDateInputs(activeView || document);
        shieldAutofillTargets(activeView || document);
        if (revealHook) revealHook(null);
        return;
      }
      const batch = Array.from(pendingRoots);
      pendingRoots.clear();
      for (let i = 0; i < batch.length; i++) {
        const el = batch[i];
        if (!el.isConnected) continue;
        if (el.matches('input[type="date"], input[type="month"], input[type="datetime-local"]')) {
          const inp = el as HTMLInputElement;
          syncSingleDateInput(inp);
          if (!inp.dataset.rpDateBound) {
            inp.dataset.rpDateBound = '1';
            const onVal = () => syncSingleDateInput(inp);
            inp.addEventListener('change', onVal);
            inp.addEventListener('input', onVal);
            inp.addEventListener('blur', onVal);
            inp.addEventListener('focus', onVal);
          }
        } else {
          syncDateInputs(el);
          shieldAutofillTargets(el);
        }
      }
      if (revealHook && batch.length > 0) revealHook(batch);
    };
    const SKIP_LEAF = new Set(['SPAN', 'I', 'IMG', 'STRONG', 'B', 'EM', 'SMALL', 'BUTTON', 'OPTION', 'TD', 'TH', 'TR', 'TBODY', 'THEAD', 'SVG', 'PATH', 'BR', 'HR', 'P', 'A']);
    const unifiedMo = new MutationObserver((mutations) => {
      if (
        document.hidden ||
        document.body.classList.contains('immersive-fullscreen-lock') ||
        document.body.classList.contains('cbt-exam-fullscreen-lock') ||
        document.body.classList.contains('rp-learning-practice-active')
      ) {
        return;
      }
      let queued = false;
      for (const m of mutations) {
        if (!m.addedNodes || m.addedNodes.length === 0) continue;
        const tgt = m.target as Element | null;
        if (tgt && tgt.nodeType === 1 && !SKIP_LEAF.has(tgt.tagName)) {
          const hostView = tgt.closest ? tgt.closest('.app-view') : null;
          if (hostView && !hostView.classList.contains('active') && !hostView.classList.contains('active-view')) {
            continue;
          }
        }
        for (let i = 0; i < m.addedNodes.length; i++) {
          const node = m.addedNodes[i];
          if (node.nodeType === 1) {
            const el = node as Element;
            if (SKIP_LEAF.has(el.tagName)) continue;
            pendingRoots.add(el);
            queued = true;
          }
        }
      }
      if (queued && !debounceTimer) {
        debounceTimer = window.setTimeout(flushPendingRoots, 280);
      }
    });
    unifiedMo.observe(document.body, { childList: true, subtree: true });
  }
}

initPwaAndMobileDateEnhancers();

function initOnlineAppUpdateChecker(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof fetch !== 'function') return;
  const host = String(window.location.hostname || '');
  if (host === 'localhost' || host === '127.0.0.1') return;
  const getCurrentSig = (): string => {
    const parts = new Set<string>();
    document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach((el) => {
      const val = el.getAttribute('src') || el.getAttribute('href') || '';
      const m = val.match(/(?:^|\/)(assets\/[^?#]+)/i);
      if (m && m[1]) parts.add(m[1]);
    });
    return Array.from(parts).sort().join('|');
  };
  const initialSig = getCurrentSig();
  if (!initialSig) return;
  let lastChecked = 0;
  let toastShown = false;

  const showUpdateToast = () => {
    if (toastShown || document.getElementById('rp-app-update-toast')) return;
    toastShown = true;
    const bar = document.createElement('div');
    bar.id = 'rp-app-update-toast';
    bar.role = 'status';
    bar.style.cssText = 'position:fixed; left:50%; bottom:18px; transform:translateX(-50%); z-index:10050; background:#0f172a; color:#f8fafc; border:1px solid #334155; padding:10px 14px; border-radius:12px; display:flex; align-items:center; gap:10px; box-shadow:0 10px 28px rgba(15,23,42,0.35); font-size:12.5px; font-weight:700; max-width:92vw;';
    bar.innerHTML = '<span><i class="fa-solid fa-sparkles" style="color:#38bdf8;"></i> A new version is available.</span><button type="button" style="background:#2563eb; color:#fff; border:none; border-radius:8px; padding:5px 11px; font-size:12px; font-weight:800; cursor:pointer;" onclick="window.location.reload()">Refresh</button><button type="button" aria-label="Dismiss" style="background:transparent; color:#94a3b8; border:none; font-size:14px; cursor:pointer;" onclick="this.parentElement.remove()">×</button>';
    document.body.appendChild(bar);
  };

  const checkForUpdate = () => {
    if (!navigator.onLine || toastShown) return;
    const now = Date.now();
    if (now - lastChecked < 5 * 60 * 1000) return;
    lastChecked = now;
    fetch(`./index.html?_t=${now}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((html) => {
        if (!html) return;
        const remoteSig = extractAppAssetSignature(html);
        if (remoteSig && remoteSig !== initialSig) showUpdateToast();
      })
      .catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkForUpdate();
  });
  window.setTimeout(checkForUpdate, 60_000);
}

initOnlineAppUpdateChecker();


