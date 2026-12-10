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
import { installAntiNewTabMaterialGuards } from './utils/mediaProxy.ts';
import { initUniversalSearchableSelects } from './utils/searchableSelect.ts';
import { initGlobalUnsavedGuard } from './core/unsavedGuard.ts';
import { diffHeaderViewportMetrics, type HeaderViewportMetrics } from './utils/performanceHelpers.ts';

mountPortalShell();
bindStateToWindow();
bindPortalGlobals();
registerPortalHooks();
installAntiNewTabMaterialGuards();
initUniversalSearchableSelects();
initGlobalUnsavedGuard();
if (typeof (window as unknown as Record<string, unknown>).buildAuthShowcaseMarquee === 'function') {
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
  if (viewport && 'MutationObserver' in window) {
    let timer: number | undefined;
    const pendingRoots = new Set<Element>();
    const mo = new MutationObserver((mutations) => {
      if (
        document.body.classList.contains('immersive-fullscreen-lock') ||
        document.body.classList.contains('cbt-exam-fullscreen-lock') ||
        document.body.classList.contains('rp-learning-practice-active')
      ) {
        return;
      }
      let hasElementAdds = false;
      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node && node.nodeType === 1) {
            pendingRoots.add(node as Element);
            hasElementAdds = true;
          }
        }
      }
      if (!hasElementAdds) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        const batch = Array.from(pendingRoots);
        pendingRoots.clear();
        for (let k = 0; k < batch.length; k++) {
          const el = batch[k];
          if (el.isConnected) observeTargets(el);
        }
      }, 180);
    });
    mo.observe(viewport, { childList: true, subtree: true });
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

    // 2. Re-enable login / signup buttons if stuck in loading state
    const stuckBtnIds = ['btn-login-submit', 'btn-signup-submit', 'btn-mfa-verify-submit', 'btn-forget-submit'];
    for (const id of stuckBtnIds) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn && btn.disabled) btn.disabled = false;
    }

    // 3. Notify user gently at most once every 6 seconds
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

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event?.reason as { message?: unknown; name?: unknown } | string | undefined;
    const msg = typeof reason === 'string'
      ? reason
      : String((reason && reason.message) || reason || '');
    const name = typeof reason === 'object' && reason ? String(reason.name || '') : '';
    recoverUiFromUnexpectedCrash(msg, name);
  });
}

initGlobalCrashRecoveryBoundary();

