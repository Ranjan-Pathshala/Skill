/**
 * Modular HTML Shell, View & Modal Template Mounter.
 *
 * Keeps index.html lean (~50 lines), mounts student/core views immediately,
 * and lazy-mounts the heavy Admin Control Center (admin.html, ~320 KB) on demand
 * or silently in the background for authenticated admins so initial page load
 * stays fast for every visitor.
 */

import { isKnownStaticHost } from '../core/config.ts';
import shellHtml from './shell.html?raw';
import coreModalsHtml from './modals/core-modals.html?raw';
import enterpriseModalsHtml from './modals/enterprise-modals.html?raw';

import authViewHtml from './views/auth.html?raw';
import dashboardViewHtml from './views/dashboard.html?raw';
import batchLeaderboardViewHtml from './views/batch-leaderboard.html?raw';
import attendanceMatrixViewHtml from './views/attendance-matrix.html?raw';
import plannerGoalsViewHtml from './views/planner-goals.html?raw';
import livetestsViewHtml from './views/livetests.html?raw';
import videocourseViewHtml from './views/videocourse.html?raw';
import wordsViewHtml from './views/words.html?raw';
import pdfViewHtml from './views/pdf.html?raw';
import audioViewHtml from './views/audio.html?raw';
import pitmanViewHtml from './views/pitman.html?raw';
import learningtypingViewHtml from './views/learningtyping.html?raw';
import typingtestViewHtml from './views/typingtest.html?raw';
import cbttestViewHtml from './views/cbttest.html?raw';
import testViewHtml from './views/test.html?raw';
import feedbackViewHtml from './views/feedback.html?raw';
import booksViewHtml from './views/books.html?raw';
import profileViewHtml from './views/profile.html?raw';

const ADMIN_PLACEHOLDER_HTML =
  '<section id="view-admin" class="app-view" style="display: none;" data-rp-admin-mounted="0">' +
  '<div style="padding: 40px 20px; text-align: center; color: var(--text-muted); font-size: 13px; font-weight: 600;">' +
  '<i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px; color: var(--primary);"></i>Preparing Admin Control Center…' +
  '</div></section>';

export const PORTAL_VIEWS: ReadonlyArray<{ id: string; html: string }> = [
  { id: 'auth', html: authViewHtml },
  { id: 'dashboard', html: dashboardViewHtml },
  { id: 'batch-leaderboard', html: batchLeaderboardViewHtml },
  { id: 'attendance-matrix', html: attendanceMatrixViewHtml },
  { id: 'planner-goals', html: plannerGoalsViewHtml },
  { id: 'livetests', html: livetestsViewHtml },
  { id: 'videocourse', html: videocourseViewHtml },
  { id: 'words', html: wordsViewHtml },
  { id: 'pdf', html: pdfViewHtml },
  { id: 'audio', html: audioViewHtml },
  { id: 'pitman', html: pitmanViewHtml },
  { id: 'learningtyping', html: learningtypingViewHtml },
  { id: 'typingtest', html: typingtestViewHtml },
  { id: 'cbttest', html: cbttestViewHtml },
  { id: 'test', html: testViewHtml },
  { id: 'feedback', html: feedbackViewHtml },
  { id: 'books', html: booksViewHtml },
  { id: 'profile', html: profileViewHtml },
  { id: 'admin', html: ADMIN_PLACEHOLDER_HTML },
];

let _adminMountPromise: Promise<boolean> | null = null;
let _adminChunkPrewarmed = false;

/**
 * Silently pre-fetches the lazy views/admin.html chunk into the browser module cache
 * without mounting hidden Admin DOM while the user is on the Dashboard.
 */
export function prewarmAdminViewChunk(): void {
  if (_adminChunkPrewarmed || isAdminViewMounted()) return;
  _adminChunkPrewarmed = true;
  import('./views/admin.html?raw').catch(() => {
    _adminChunkPrewarmed = false;
  });
}

export function isAdminViewMounted(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById('view-admin');
  return Boolean(el && el.dataset.rpAdminMounted === '1');
}

function renderAdminMountPlaceholder(target: HTMLElement): void {
  target.dataset.rpAdminMounted = '0';
  target.innerHTML =
    '<div style="padding: 40px 20px; text-align: center; color: var(--text-muted); font-size: 13px; font-weight: 600;">' +
    '<i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px; color: var(--primary);"></i>Preparing Admin Control Center…' +
    '</div>';
}

function renderAdminMountErrorFallback(target: HTMLElement): void {
  target.dataset.rpAdminMounted = '0';
  target.innerHTML =
    '<div style="max-width: 440px; margin: 48px auto; padding: 28px 22px; text-align: center; border-radius: 14px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #ffffff); color: var(--text, #0f172a); box-shadow: 0 12px 28px rgba(15, 23, 42, 0.08);">' +
    '<div style="font-size: 28px; color: var(--danger, #dc2626); margin-bottom: 10px;"><i class="fa-solid fa-triangle-exclamation"></i></div>' +
    '<h3 style="margin: 0 0 8px 0; font-size: 16px; font-weight: 800;">Unable to load Admin Control Center</h3>' +
    '<p style="margin: 0 0 16px 0; font-size: 13px; color: var(--text-muted, #475569); line-height: 1.5;">Check your internet connection or retry if a new update was just deployed.</p>' +
    '<div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">' +
    '<button type="button" id="rp-retry-admin-mount-btn" class="btn btn-primary btn-sm"><i class="fa-solid fa-rotate-right"></i> Retry Loading Admin</button>' +
    '<button type="button" id="rp-admin-fallback-dash-btn" class="btn btn-secondary btn-sm"><i class="fa-solid fa-house"></i> Back to Dashboard</button>' +
    '</div></div>';

  const retryBtn = document.getElementById('rp-retry-admin-mount-btn');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      ensureAdminViewMounted().then((ok) => {
        if (ok) {
          const w = window as unknown as Record<string, unknown>;
          if (typeof w.navigateTo === 'function') {
            (w.navigateTo as (tab: string, pushHistory?: boolean) => void)('admin', false);
          }
        }
      });
    });
  }
  const dashBtn = document.getElementById('rp-admin-fallback-dash-btn');
  if (dashBtn) {
    dashBtn.addEventListener('click', () => {
      const w = window as unknown as Record<string, unknown>;
      if (typeof w.navigateTo === 'function') {
        (w.navigateTo as (tab: string, pushHistory?: boolean) => void)('dashboard', false);
      }
    });
  }
}

/**
 * Dynamically imports and mounts views/admin.html into #view-admin exactly once.
 * Preserves the current visibility style of #view-admin if the user already clicked into Admin.
 */
export async function ensureAdminViewMounted(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isAdminViewMounted()) return true;
  if (_adminMountPromise) return _adminMountPromise;

  const existingBeforeLoad = document.getElementById('view-admin');
  if (existingBeforeLoad && existingBeforeLoad.dataset.rpAdminMounted !== '1') {
    renderAdminMountPlaceholder(existingBeforeLoad);
  }

  _adminMountPromise = (async () => {
    try {
      const mod = await import('./views/admin.html?raw');
      const html = typeof mod?.default === 'string' ? mod.default : '';
      if (!html) {
        const cur = document.getElementById('view-admin');
        if (cur) renderAdminMountErrorFallback(cur);
        return false;
      }

      const existing = document.getElementById('view-admin');
      const wasVisible = Boolean(existing && (existing.classList.contains('active-view') || (existing.style.display && existing.style.display !== 'none')));

      const tpl = document.createElement('template');
      tpl.innerHTML = html.trim();
      const freshAdminEl = tpl.content.firstElementChild as HTMLElement | null;
      if (!freshAdminEl) {
        if (existing) renderAdminMountErrorFallback(existing);
        return false;
      }

      let mountedEl: HTMLElement | null = null;
      if (existing) {
        existing.innerHTML = freshAdminEl.innerHTML;
        freshAdminEl.classList.forEach((cls) => existing.classList.add(cls));
        existing.dataset.rpAdminMounted = '1';
        if (wasVisible) {
          existing.style.display = 'block';
          existing.classList.add('active-view');
        }
        mountedEl = existing;
      } else {
        freshAdminEl.dataset.rpAdminMounted = '1';
        freshAdminEl.style.display = wasVisible ? 'block' : 'none';
        if (wasVisible) freshAdminEl.classList.add('active-view');
        const viewport = document.getElementById('app-viewport');
        if (viewport) viewport.appendChild(freshAdminEl);
        mountedEl = freshAdminEl;
      }

      const w = window as unknown as Record<string, unknown>;
      if (mountedEl && typeof w.injectClearIconsToInputs === 'function') {
        try { (w.injectClearIconsToInputs as (root?: ParentNode) => void)(mountedEl); } catch { /* ignore */ }
      }
      if (mountedEl && typeof w.refreshAllDateInputStates === 'function') {
        try { (w.refreshAllDateInputStates as (root?: ParentNode) => void)(mountedEl); } catch { /* ignore */ }
      }
      if (typeof w.rpMountUiPolishPack === 'function') {
        try { (w.rpMountUiPolishPack as () => void)(); } catch { /* ignore */ }
      }
      if (typeof w.rpMountPowerUpgrades === 'function') {
        try { (w.rpMountPowerUpgrades as () => void)(); } catch { /* ignore */ }
      }
      return true;
    } catch (err) {
      console.warn('[RP Skill] Lazy admin view mount failed:', err);
      const cur = document.getElementById('view-admin');
      if (cur && cur.dataset.rpAdminMounted !== '1') {
        renderAdminMountErrorFallback(cur);
      }
      return false;
    } finally {
      if (!isAdminViewMounted()) {
        _adminMountPromise = null;
      }
    }
  })();

  return _adminMountPromise;
}

let _studentViewsMounted = false;

/**
 * Mounts all student/portal view templates into their placeholder slots synchronously.
 * Called automatically on boot for signed-in sessions, or lazily on login / navigation
 * so guest landing visits parse ~75% fewer DOM nodes on first paint.
 */
export function ensureStudentViewsMounted(): boolean {
  if (typeof document === 'undefined') return false;
  if (_studentViewsMounted) return true;
  const viewport = document.getElementById('app-viewport');
  if (!viewport) return false;

  const studentViews = PORTAL_VIEWS.filter((v) => v.id !== 'auth' && v.id !== 'admin');
  for (const v of studentViews) {
    const existing = document.getElementById(`view-${v.id}`);
    if (existing && existing.dataset.rpViewLazy !== '1') {
      continue;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = v.html.trim();
    const freshEl = tpl.content.firstElementChild as HTMLElement | null;
    if (!freshEl) continue;
    freshEl.dataset.rpViewLazy = '0';
    if (existing) {
      const wasActive = existing.classList.contains('active') || existing.classList.contains('active-view') || existing.style.display === 'block';
      if (wasActive) {
        freshEl.style.display = 'block';
        freshEl.classList.add('active-view');
      }
      existing.replaceWith(freshEl);
    } else {
      viewport.appendChild(freshEl);
    }
  }

  _studentViewsMounted = true;
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.injectClearIconsToInputs === 'function') {
    try { (w.injectClearIconsToInputs as (root?: ParentNode) => void)(viewport); } catch { /* ignore */ }
  }
  if (typeof w.refreshAllDateInputStates === 'function') {
    try { (w.refreshAllDateInputStates as (root?: ParentNode) => void)(viewport); } catch { /* ignore */ }
  }
  if (typeof w.rpMountUiPolishPack === 'function') {
    try { (w.rpMountUiPolishPack as () => void)(); } catch { /* ignore */ }
  }
  if (typeof w.rpMountPowerUpgrades === 'function') {
    try { (w.rpMountPowerUpgrades as () => void)(); } catch { /* ignore */ }
  }
  return true;
}

/**
 * Mounts the modular shell, core portal views, and both modal suites into #app-root.
 * Safe to call once on app boot; idempotent if already mounted.
 */
export function mountPortalShell(): void {
  const root = document.getElementById('app-root');
  if (!root || root.dataset.rpMounted === '1') return;

  let effectiveShellHtml = shellHtml;
  if (typeof window !== 'undefined' && isKnownStaticHost()) {
    const w = window as unknown as Record<string, unknown>;
    w.__RP_MEDIA_PROXY_AVAILABLE__ = false;
    w._rpGasProxyUnavailable = true;
    effectiveShellHtml = effectiveShellHtml.replaceAll(
      'src="/api/media-proxy?driveId=1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_&kind=image"',
      'src="./logo.png"'
    );
  }

  root.innerHTML = effectiveShellHtml;

  let hasCachedAuthSession = false;
  try {
    const cachedRaw = localStorage.getItem('steno_user');
    if (cachedRaw && cachedRaw !== 'null' && cachedRaw.includes('{')) {
      const parsed = JSON.parse(cachedRaw);
      if (parsed && typeof parsed === 'object' && (parsed.userId || parsed.id)) {
        hasCachedAuthSession = true;
      }
    }
  } catch { /* ignore storage errors */ }

  const viewport = document.getElementById('app-viewport');
  if (viewport) {
    if (hasCachedAuthSession) {
      viewport.innerHTML = PORTAL_VIEWS.map((v) => v.html).join('\n');
      _studentViewsMounted = true;
    } else {
      viewport.innerHTML = PORTAL_VIEWS.map((v) => {
        if (v.id === 'auth' || v.id === 'admin') return v.html;
        return `<section id="view-${v.id}" class="app-view" style="display: none;" data-rp-view-lazy="1"></section>`;
      }).join('\n');
      _studentViewsMounted = false;
    }
  }

  const coreModalsHost = document.getElementById('rp-core-modals-root');
  if (coreModalsHost) {
    coreModalsHost.outerHTML = `${coreModalsHtml}\n${enterpriseModalsHtml}`;
  }

  try {
    const rawFooterCache = localStorage.getItem('rp_public_footer_stats_cache_v1');
    if (rawFooterCache) {
      const parsed = JSON.parse(rawFooterCache);
      if (parsed && typeof parsed === 'object') {
        const aEl = document.getElementById('footer-active-users');
        const tEl = document.getElementById('footer-total-users');
        const vEl = document.getElementById('footer-total-visits');
        const hasActive = parsed.activeUsers !== undefined && parsed.activeUsers !== null && Number.isFinite(Number(parsed.activeUsers)) && Number(parsed.activeUsers) >= 0;
        const hasTotal = parsed.totalUsers !== undefined && parsed.totalUsers !== null && Number.isFinite(Number(parsed.totalUsers)) && Number(parsed.totalUsers) >= 0;
        const hasVisits = parsed.totalVisits !== undefined && parsed.totalVisits !== null && Number.isFinite(Number(parsed.totalVisits)) && Number(parsed.totalVisits) >= 0;
        if (aEl && hasActive) aEl.textContent = Number(parsed.activeUsers).toLocaleString('en-US');
        if (tEl && hasTotal) tEl.textContent = Number(parsed.totalUsers).toLocaleString('en-US');
        if (vEl && hasVisits) vEl.textContent = Number(parsed.totalVisits).toLocaleString('en-US');
      }
    }
  } catch { /* ignore storage parse issues */ }

  root.dataset.rpMounted = '1';

  if (typeof window !== 'undefined') {
    const w = window as unknown as Record<string, unknown>;
    w.ensureStudentViewsMounted = ensureStudentViewsMounted;
    w.ensureAdminViewMounted = ensureAdminViewMounted;
    w.isAdminViewMounted = isAdminViewMounted;
    w.prewarmAdminViewChunk = prewarmAdminViewChunk;
  }
}
