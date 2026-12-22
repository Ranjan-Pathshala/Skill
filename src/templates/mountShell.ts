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
import buyPlansViewHtml from './views/buy-plans.html?raw';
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
  { id: 'buy-plans', html: buyPlansViewHtml },
  { id: 'books', html: booksViewHtml },
  { id: 'profile', html: profileViewHtml },
  { id: 'admin', html: ADMIN_PLACEHOLDER_HTML },
];

let _adminMountPromise: Promise<boolean> | null = null;

export function isAdminViewMounted(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById('view-admin');
  return Boolean(el && el.dataset.rpAdminMounted === '1');
}

/**
 * Dynamically imports and mounts views/admin.html into #view-admin exactly once.
 * Preserves the current visibility style of #view-admin if the user already clicked into Admin.
 */
export async function ensureAdminViewMounted(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isAdminViewMounted()) return true;
  if (_adminMountPromise) return _adminMountPromise;

  _adminMountPromise = (async () => {
    try {
      const mod = await import('./views/admin.html?raw');
      const html = typeof mod?.default === 'string' ? mod.default : '';
      if (!html) return false;

      const existing = document.getElementById('view-admin');
      const wasVisible = Boolean(existing && (existing.classList.contains('active-view') || (existing.style.display && existing.style.display !== 'none')));

      const tpl = document.createElement('template');
      tpl.innerHTML = html.trim();
      const freshAdminEl = tpl.content.firstElementChild as HTMLElement | null;
      if (!freshAdminEl) return false;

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
      return true;
    } catch (err) {
      console.warn('[RP Skill] Lazy admin view mount failed:', err);
      return false;
    } finally {
      if (!isAdminViewMounted()) {
        _adminMountPromise = null;
      }
    }
  })();

  return _adminMountPromise;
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

  const viewport = document.getElementById('app-viewport');
  if (viewport) {
    viewport.innerHTML = PORTAL_VIEWS.map((v) => v.html).join('\n');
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
        const activeN = Number(parsed.activeUsers || 0);
        const totalN = Number(parsed.totalUsers || 0);
        const visitsN = Number(parsed.totalVisits || 0);
        if (aEl && activeN > 0) aEl.textContent = activeN.toLocaleString('en-US');
        if (tEl && totalN > 0) tEl.textContent = totalN.toLocaleString('en-US');
        if (vEl && visitsN > 0) vEl.textContent = visitsN.toLocaleString('en-US');
      }
    }
  } catch { /* ignore storage parse issues */ }

  root.dataset.rpMounted = '1';

  if (typeof window !== 'undefined') {
    const w = window as unknown as Record<string, unknown>;
    w.ensureAdminViewMounted = ensureAdminViewMounted;
    w.isAdminViewMounted = isAdminViewMounted;
  }
}
