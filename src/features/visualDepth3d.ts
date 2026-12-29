/**
 * RP Skill — Lightweight GPU-Composited 3D Depth, Specular Spotlight & Scroll Prism
 *
 * - Runs strictly on fine-pointer hover devices (desktop/laptop) and respects
 *   `prefers-reduced-motion: reduce`.
 * - Uses one passive rAF-throttled delegated pointermove listener + zero observers
 *   so scrolling, typing tests, and Admin tables remain silky fast.
 * - Adds a subtle 3px top spectrum scroll-progress hairline synced via rAF.
 */

const TILT_TARGETS = [
  { selector: '.rp-vibrant-auth-hero', maxDeg: 2.6 },
  { selector: '.rp-vibrant-auth-card', maxDeg: 2.4 },
  { selector: '.dashboard-welcome.rp-saas-dash-hero', maxDeg: 2.2 },
  { selector: '.rp-books-hero', maxDeg: 2.2 },
  { selector: '#view-profile .rp-prof-hero', maxDeg: 2.2 },
  { selector: '#view-admin #admin-role-permission-banner.rp-admin-topbar', maxDeg: 1.8 },
  { selector: '#view-livetests > .card:first-child', maxDeg: 1.8 },
  { selector: '#view-batch-leaderboard > .card:first-child', maxDeg: 1.8 },
  { selector: '#dedicated-livetests-grid > .card', maxDeg: 3.4 },
  { selector: '.rp-catalog-header-card', maxDeg: 1.6 },
  { selector: '#student-attendance-matrix-card', maxDeg: 1.6 },
  { selector: '#daily-practice-goal-card', maxDeg: 1.6 },
  { selector: '#view-profile .rp-prof-card', maxDeg: 1.6 },
  { selector: '#help-section-feedback-card', maxDeg: 1.6 },
  { selector: '.rp-dash-qs-tile', maxDeg: 5.0 },
  { selector: '.rp-public-plan-card', maxDeg: 3.4 },
  { selector: '.rp-book-card', maxDeg: 3.8 },
  { selector: '#dashboard-stats-carousel .stat-card', maxDeg: 3.6 },
  { selector: '.rp-auth-highlight-card', maxDeg: 3.0 },
  { selector: '.rp-admin-qjump-btn', maxDeg: 4.0 },
  { selector: '.rp-proof-card', maxDeg: 2.2 },
  { selector: '.rp-trust-tile', maxDeg: 2.8 },
  { selector: '.rp-dispatch-card', maxDeg: 2.8 },
] as const;

const COMBINED_SELECTOR = TILT_TARGETS.map((t) => t.selector).join(', ');

function findMaxDeg(el: HTMLElement): number {
  for (let i = 0; i < TILT_TARGETS.length; i++) {
    if (el.matches(TILT_TARGETS[i].selector)) return TILT_TARGETS[i].maxDeg;
  }
  return 2.5;
}

function resetTiltElement(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.remove('rp-3d-active');
  el.style.removeProperty('--rp-rx');
  el.style.removeProperty('--rp-ry');
  el.style.removeProperty('--rp-mx');
  el.style.removeProperty('--rp-my');
}

function initScrollProgressPrism(): void {
  if (document.getElementById('rp-scroll-progress-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'rp-scroll-progress-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

  let rafId = 0;
  const update = () => {
    rafId = 0;
    const doc = document.documentElement;
    const scrollable = Math.max(0, doc.scrollHeight - doc.clientHeight);
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    bar.style.opacity = ratio > 0.008 ? '1' : '0';
  };

  const schedule = () => {
    if (!rafId) rafId = window.requestAnimationFrame(update);
  };

  update();
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
}

export function initVisualDepth3d(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__rpVisualDepth3dInstalled) return;
  w.__rpVisualDepth3dInstalled = true;

  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  initScrollProgressPrism();

  // Keep touch / mobile devices free of hover-tilt overhead
  const hasFinePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!hasFinePointer) return;

  let activeEl: HTMLElement | null = null;
  let pendingEvent: PointerEvent | null = null;
  let rafId = 0;

  const applyPointerTilt = () => {
    rafId = 0;
    const ev = pendingEvent;
    pendingEvent = null;
    if (!ev) return;

    // Pause 3D tilt inside locked exam modes so focus & typing latency stay instantaneous
    if (
      document.body.classList.contains('immersive-fullscreen-lock') ||
      document.body.classList.contains('cbt-exam-fullscreen-lock') ||
      document.body.classList.contains('rp-learning-practice-active')
    ) {
      resetTiltElement(activeEl);
      activeEl = null;
      return;
    }

    const target = ev.target instanceof Element ? (ev.target.closest(COMBINED_SELECTOR) as HTMLElement | null) : null;
    if (!target) {
      resetTiltElement(activeEl);
      activeEl = null;
      return;
    }

    if (activeEl && activeEl !== target) {
      resetTiltElement(activeEl);
    }
    activeEl = target;

    const rect = target.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const px = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height));
    const maxDeg = findMaxDeg(target);
    const rx = ((0.5 - py) * 2 * maxDeg).toFixed(2);
    const ry = ((px - 0.5) * 2 * maxDeg).toFixed(2);

    target.classList.add('rp-3d-active');
    target.style.setProperty('--rp-rx', `${rx}deg`);
    target.style.setProperty('--rp-ry', `${ry}deg`);
    target.style.setProperty('--rp-mx', `${(px * 100).toFixed(1)}%`);
    target.style.setProperty('--rp-my', `${(py * 100).toFixed(1)}%`);
  };

  document.addEventListener(
    'pointermove',
    (ev: PointerEvent) => {
      if (ev.pointerType !== 'mouse') return;
      pendingEvent = ev;
      if (!rafId) rafId = window.requestAnimationFrame(applyPointerTilt);
    },
    { passive: true },
  );

  const clearActive = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    pendingEvent = null;
    resetTiltElement(activeEl);
    activeEl = null;
  };

  document.addEventListener('pointerleave', clearActive, { passive: true });
  window.addEventListener('blur', clearActive, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearActive();
  });
}
