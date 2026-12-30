/**
 * RP Skill | Ranjan Pathshala — Role-Aware Experience Upgrades
 *
 * Covers all 7 user types cleanly without touching core data pipelines:
 *  - Guest              : "Compare What Unlocks" matrix modal from Plans & Batches
 *  - RP-Trial / Expired : Single-priority Dashboard notice deduplication + "More notices (N)" toggle
 *  - Paid Student       : Global keyboard shortcuts (`?`, `G + key`, `/`), Recommended Drill link
 *  - Multi-Batch Member : Enrolled Batch Focus filter strip on Dashboard (NOT a role switcher)
 *  - Batch Monitor      : Compact "My Monitor Queue" card on Dashboard (only for appointed monitors)
 *  - Staff / Sub-Admin  : Executive "My Duties Today" & Quick Jump links inside Admin Panel
 *  - Owner (Superadmin) : Owner Action Inbox + Cohort Snapshot + 1-click Safe Permission Templates
 */

import {
  DASHBOARD_BANNER_PRIORITY,
  selectSinglePriorityBanner,
  getPlanComparisonRows,
  getKeyboardShortcutsList,
  getPermissionPresetConfig,
  pickRecommendedDrill,
  computeAdminInboxSummary,
  computePendingInboxCountsFromSources,
  normalizeTrialLabel,
  type PermissionPresetId,
} from '../utils/roleExperienceHelpers.ts';
import { isUserBatchMonitor } from '../utils/batchMonitorRole.ts';
import { isSuperadminUser, isAdminOrAboveUser, type RbacUserLike } from '../utils/rbac.ts';
import {
  evaluateStaffPermExpiry,
  shouldShowMonthlyBackupReminder,
  validateIndianUtr,
  validateIndianPincode,
} from '../utils/onlineOpsHelpers.ts';
import { escapeHtmlAttr as esc } from '../utils/htmlSafe.ts';
import { portalHooks } from '../core/hooks.ts';

function getActivePortalUser(): (RbacUserLike & Record<string, unknown>) | null {
  try {
    const w = window as unknown as Record<string, unknown>;
    const mem = w.currentUser;
    if (mem && typeof mem === 'object') return mem as RbacUserLike & Record<string, unknown>;
    const stored = localStorage.getItem('steno_user');
    if (stored) return JSON.parse(stored) as RbacUserLike & Record<string, unknown>;
  } catch {
    // ignore storage errors
  }
  return null;
}

function isExamLocked(): boolean {
  const b = document.body;
  if (!b) return false;
  return (
    b.classList.contains('immersive-fullscreen-lock') ||
    b.classList.contains('cbt-exam-fullscreen-lock') ||
    b.classList.contains('rp-learning-practice-active')
  );
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

function safeNavigate(tab: string): void {
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.navigateTo === 'function') {
    (w.navigateTo as (t: string, push?: boolean, closeMenu?: boolean) => void)(tab, true, true);
  }
}

function safeSwitchAdminTool(tab: string, innerSub?: string): void {
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.switchAdminTab === 'function') {
    const btn = document.querySelector(`#view-admin [data-admin-subtab="${tab}"]`) as HTMLElement | null;
    (w.switchAdminTab as (t: string, el?: HTMLElement | null) => void)(tab, btn);
  }
  if (innerSub && typeof w.switchAdminInnerSubtab === 'function') {
    const innerKey = tab === 'enterprise-ops' ? 'enterprise' : tab;
    window.setTimeout(() => {
      (w.switchAdminInnerSubtab as (section: string, sub: string) => void)(innerKey, innerSub);
    }, 80);
  }
}

/* --------------------------------------------------------------------------
 * 1. Reusable Accessible Modals: Compare What Unlocks & Keyboard Shortcuts
 * -------------------------------------------------------------------------- */
function ensureCompareModal(): HTMLElement {
  let modal = document.getElementById('rp-plan-compare-modal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'rp-plan-compare-modal';
  modal.className = 'modal-backdrop rp-re-modal-backdrop';
  modal.style.display = 'none';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'rp-plan-compare-title');

  const rowsHtml = getPlanComparisonRows()
    .map(
      (r) => `
      <tr>
        <td class="rp-cmp-feature">${esc(r.feature)}</td>
        <td>${esc(r.trial)}</td>
        <td class="is-highlight">${esc(r.singleBatch)}</td>
        <td>${esc(r.allAccess)}</td>
      </tr>`,
    )
    .join('');

  modal.innerHTML = `
    <div class="modal-content rp-re-modal-card">
      <div class="rp-re-modal-head">
        <div>
          <div class="rp-re-modal-kicker">Plans Comparison</div>
          <h3 id="rp-plan-compare-title">Compare What Unlocks</h3>
        </div>
        <button type="button" class="rp-re-modal-close" data-rp-close-modal="rp-plan-compare-modal" aria-label="Close comparison">&times;</button>
      </div>
      <div class="rp-cmp-table-wrap">
        <table class="rp-cmp-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>RP-Trial (Free)</th>
              <th class="is-highlight">Single Batch</th>
              <th>All-Access Pass</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="rp-re-modal-foot">
        <span class="rp-re-modal-note">Physical printed books &amp; courier delivery remain available across all accounts.</span>
        <button type="button" class="btn btn-primary btn-sm" data-rp-compare-action="1">View Live Fees &amp; Batches</button>
      </div>
    </div>
  `;

  modal.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (ev.target === modal || t?.closest('[data-rp-close-modal="rp-plan-compare-modal"]')) {
      modal!.style.display = 'none';
      return;
    }
    if (t?.closest('[data-rp-compare-action="1"]')) {
      modal!.style.display = 'none';
      const user = getActivePortalUser();
      if (user && user.userId) {
        safeNavigate('profile');
        window.setTimeout(() => {
          const w = window as unknown as Record<string, unknown>;
          if (typeof w.switchProfileSubtab === 'function') {
            (w.switchProfileSubtab as (sub: string) => void)('buy-plans');
          }
        }, 120);
      } else {
        const w = window as unknown as Record<string, unknown>;
        if (typeof w.handleSampleGoSignup === 'function') {
          (w.handleSampleGoSignup as () => void)();
        } else {
          document.getElementById('view-auth')?.scrollIntoView({ behavior: 'smooth' });
        }
      }
    }
  });

  document.body.appendChild(modal);
  return modal;
}

export function openPlanCompareModal(): void {
  const modal = ensureCompareModal();
  modal.style.display = 'flex';
}

function ensureShortcutsModal(): HTMLElement {
  let modal = document.getElementById('rp-shortcuts-modal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'rp-shortcuts-modal';
  modal.className = 'modal-backdrop rp-re-modal-backdrop';
  modal.style.display = 'none';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'rp-shortcuts-title');

  const itemsHtml = getKeyboardShortcutsList()
    .map(
      (s) => `
      <div class="rp-shortcut-row">
        <span class="rp-shortcut-action">${esc(s.action)}</span>
        <kbd class="rp-shortcut-kbd">${esc(s.keys)}</kbd>
      </div>`,
    )
    .join('');

  modal.innerHTML = `
    <div class="modal-content rp-re-modal-card rp-re-modal-card--sm">
      <div class="rp-re-modal-head">
        <div>
          <div class="rp-re-modal-kicker">Fast Navigation</div>
          <h3 id="rp-shortcuts-title">Keyboard Shortcuts</h3>
        </div>
        <button type="button" class="rp-re-modal-close" data-rp-close-modal="rp-shortcuts-modal" aria-label="Close shortcuts">&times;</button>
      </div>
      <div class="rp-shortcut-grid">${itemsHtml}</div>
      <div class="rp-re-modal-foot">
        <span class="rp-re-modal-note">Shortcuts pause automatically while typing or inside timed exams.</span>
      </div>
    </div>
  `;

  modal.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (ev.target === modal || t?.closest('[data-rp-close-modal="rp-shortcuts-modal"]')) {
      modal!.style.display = 'none';
    }
  });

  document.body.appendChild(modal);
  return modal;
}

export function openShortcutsModal(): void {
  const w = window as unknown as { rpOpenShortcutsModal?: () => void };
  if (typeof w.rpOpenShortcutsModal === 'function') {
    w.rpOpenShortcutsModal();
    return;
  }
  const modal = ensureShortcutsModal();
  modal.style.display = 'flex';
}

/* --------------------------------------------------------------------------
 * 2. Global Keyboard Shortcuts (? , / , G + key , Esc)
 * -------------------------------------------------------------------------- */
function initKeyboardShortcuts(): void {
  let pendingG = false;
  let pendingTimer = 0;

  const mapG: Record<string, string> = {
    d: 'dashboard',
    l: 'livetests',
    a: 'audio',
    t: 'typingtest',
    c: 'cbttest',
    r: 'test',
    b: 'books',
  };

  document.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      const cmp = document.getElementById('rp-plan-compare-modal');
      const sc = document.getElementById('rp-shortcuts-modal');
      if (cmp && cmp.style.display !== 'none') cmp.style.display = 'none';
      if (sc && sc.style.display !== 'none') sc.style.display = 'none';
      return;
    }

    if (isExamLocked() || isEditableTarget(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey) {
      return;
    }

    if (ev.key === '?' && typeof (window as unknown as { rpOpenShortcutsModal?: () => void }).rpOpenShortcutsModal !== 'function') {
      ev.preventDefault();
      openShortcutsModal();
      return;
    }

    if (ev.key === '/') {
      const searchInp = document.getElementById('nav-menu-search-input') as HTMLInputElement | null;
      if (searchInp && getActivePortalUser()) {
        ev.preventDefault();
        const w = window as unknown as Record<string, unknown>;
        if (typeof w.openNavMenu === 'function') (w.openNavMenu as () => void)();
        window.setTimeout(() => searchInp.focus(), 60);
      }
      return;
    }

    const low = ev.key.toLowerCase();
    if (pendingG && mapG[low]) {
      ev.preventDefault();
      pendingG = false;
      window.clearTimeout(pendingTimer);
      if (getActivePortalUser()) safeNavigate(mapG[low]);
      return;
    }

    if (low === 'g' && getActivePortalUser()) {
      pendingG = true;
      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(() => {
        pendingG = false;
      }, 950);
    }
  });
}

/* --------------------------------------------------------------------------
 * 3. Dashboard: Single Priority Banner + Monitor Queue + Multi-Batch Filter
 *    + Recommended Drill CTA
 * -------------------------------------------------------------------------- */
let extraNoticesExpanded = false;

function syncDashboardNoticePriority(): void {
  const dash = document.getElementById('view-dashboard');
  if (!dash) return;

  const eligibleIds: string[] = [];
  for (const item of DASHBOARD_BANNER_PRIORITY) {
    const el = document.getElementById(item.id);
    if (!el) continue;
    // Skip elements explicitly hidden by app logic unless we tucked them ourselves
    const tucked = el.getAttribute('data-rp-tucked') === '1';
    const visibleByApp = el.style.display !== 'none' && el.textContent?.trim();
    if (visibleByApp || tucked) {
      eligibleIds.push(item.id);
    }
  }

  const { primaryId, secondaryIds } = selectSinglePriorityBanner(eligibleIds);
  for (const id of secondaryIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (extraNoticesExpanded) {
      el.removeAttribute('data-rp-tucked');
      el.style.removeProperty('display');
    } else {
      el.setAttribute('data-rp-tucked', '1');
      el.style.display = 'none';
    }
  }
  if (primaryId) {
    const pEl = document.getElementById(primaryId);
    if (pEl && pEl.getAttribute('data-rp-tucked') === '1') {
      pEl.removeAttribute('data-rp-tucked');
      pEl.style.removeProperty('display');
    }
  }

  let toggleBtn = document.getElementById('rp-dash-extra-notices-toggle') as HTMLButtonElement | null;
  if (secondaryIds.length === 0) {
    if (toggleBtn) toggleBtn.remove();
    return;
  }

  const anchor = document.querySelector('#view-dashboard .rp-saas-dash-hero');
  if (!anchor || !anchor.parentElement) return;
  if (!toggleBtn) {
    toggleBtn = document.createElement('button');
    toggleBtn.id = 'rp-dash-extra-notices-toggle';
    toggleBtn.type = 'button';
    toggleBtn.className = 'rp-extra-notices-pill';
    toggleBtn.addEventListener('click', () => {
      extraNoticesExpanded = !extraNoticesExpanded;
      syncDashboardNoticePriority();
    });
    anchor.parentElement.insertBefore(toggleBtn, anchor);
  }
  toggleBtn.innerHTML = extraNoticesExpanded
    ? `<i class="fa-solid fa-chevron-up" aria-hidden="true"></i> Hide extra notices (${secondaryIds.length})`
    : `<i class="fa-solid fa-bell" aria-hidden="true"></i> ${secondaryIds.length} more notice${secondaryIds.length > 1 ? 's' : ''} available`;
}

function getUserBatchList(user: Record<string, unknown> | null): string[] {
  if (!user) return [];
  const raw = user.batches ?? user.Batches ?? user.batch ?? user.Batch;
  const list: string[] = [];
  const push = (s: unknown) => {
    const clean = normalizeTrialLabel(s);
    if (clean && clean !== '-' && !list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      list.push(clean);
    }
  };
  if (Array.isArray(raw)) {
    raw.forEach(push);
  } else if (typeof raw === 'string') {
    raw.split(',').forEach(push);
  }
  return list;
}

function syncDashboardRoleCards(): void {
  const dash = document.getElementById('view-dashboard');
  if (!dash) return;
  const user = getActivePortalUser();
  if (!user) return;

  const qsHead = dash.querySelector('.rp-dash-quickstart-links');
  if (qsHead && !document.getElementById('rp-dash-compare-plans-link')) {
    const cmpBtn = document.createElement('button');
    cmpBtn.id = 'rp-dash-compare-plans-link';
    cmpBtn.type = 'button';
    cmpBtn.className = 'rp-dash-quick-link';
    cmpBtn.textContent = 'Compare Plans';
    cmpBtn.addEventListener('click', openPlanCompareModal);
    qsHead.prepend(cmpBtn);
  }

  // Recommended Drill button based on cached stats if available
  const qsStrip = document.getElementById('rp-dash-quickstart-strip');
  if (qsStrip && !document.getElementById('rp-dash-recommended-drill-bar')) {
    const w = window as unknown as Record<string, unknown>;
    const hist = Array.isArray(w.userTestHistory) ? (w.userTestHistory as Array<Record<string, unknown>>) : [];
    let audioAcc: number | null = null;
    let typingAcc: number | null = null;
    let cbtPct: number | null = null;
    for (let i = hist.length - 1; i >= 0; i--) {
      const t = String(hist[i]?.Type || hist[i]?.type || '').toLowerCase();
      const acc = Number(hist[i]?.Accuracy ?? hist[i]?.accuracy);
      if (audioAcc === null && t.includes('audio') && Number.isFinite(acc)) audioAcc = acc;
      if (typingAcc === null && t.includes('typing') && Number.isFinite(acc)) typingAcc = acc;
      if (cbtPct === null && t.includes('cbt') && Number.isFinite(acc)) cbtPct = acc;
    }
    const rec = pickRecommendedDrill({
      testsCompleted: hist.length,
      lastAudioAccuracy: audioAcc,
      lastTypingAccuracy: typingAcc,
      lastCbtScorePct: cbtPct,
    });
    const bar = document.createElement('button');
    bar.id = 'rp-dash-recommended-drill-bar';
    bar.type = 'button';
    bar.className = 'rp-recommended-drill-bar';
    bar.innerHTML = `
      <span class="rp-rec-badge"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Today's Focus</span>
      <span class="rp-rec-text"><strong>${esc(rec.title)}</strong> — ${esc(rec.reason)}</span>
      <span class="rp-rec-go">Start &rarr;</span>
    `;
    bar.addEventListener('click', () => safeNavigate(rec.tab));
    qsStrip.appendChild(bar);
  }

  // Multi-Batch Focus Filter Strip (STRICTLY filtering study focus, NEVER a role switcher!)
  // Inserted BEFORE the Welcome Hero so the desktop 12-col Hero + Quick Start bento row stays paired!
  const batches = getUserBatchList(user);
  const existingStrip = document.getElementById('rp-member-batch-focus-strip');
  const heroEl = dash.querySelector('.dashboard-welcome.rp-saas-dash-hero');
  if (batches.length >= 2) {
    if (!existingStrip && heroEl?.parentElement) {
      const strip = document.createElement('div');
      strip.id = 'rp-member-batch-focus-strip';
      strip.className = 'rp-member-batch-focus-strip';
      const activeBatch = localStorage.getItem('rp_focus_batch') || 'ALL';
      strip.innerHTML = `
        <span class="rp-mbf-label"><i class="fa-solid fa-layer-group" aria-hidden="true"></i> Enrolled Batches:</span>
        <div class="rp-mbf-pills">
          <button type="button" class="rp-mbf-pill ${activeBatch === 'ALL' ? 'is-active' : ''}" data-focus-batch="ALL">All (${batches.length})</button>
          ${batches
            .map(
              (b) =>
                `<button type="button" class="rp-mbf-pill ${activeBatch === b ? 'is-active' : ''}" data-focus-batch="${esc(b)}">${esc(b)}</button>`,
            )
            .join('')}
        </div>
      `;
      strip.addEventListener('click', (ev) => {
        const btn = (ev.target as HTMLElement | null)?.closest('[data-focus-batch]') as HTMLElement | null;
        if (!btn) return;
        const val = btn.getAttribute('data-focus-batch') || 'ALL';
        localStorage.setItem('rp_focus_batch', val);
        strip.querySelectorAll('.rp-mbf-pill').forEach((p) => p.classList.toggle('is-active', p === btn));
      });
      heroEl.parentElement.insertBefore(strip, heroEl);
    }
  } else if (existingStrip) {
    existingStrip.remove();
  }

  // Batch Monitor Queue Card (ONLY visible for appointed monitors — same single login!)
  const w = window as unknown as Record<string, unknown>;
  const portalSt = (w.portalState || {}) as Record<string, unknown>;
  const adObj = (portalSt.adminData || w.adminData || {}) as Record<string, unknown>;
  const gdObj = (portalSt.globalData || w.globalData || {}) as Record<string, unknown>;
  const monitorsMap = (adObj.batchMonitorsMap || gdObj.batchMonitorsMap || w.batchMonitorsMap || null) as Record<string, unknown> | null;
  const isMonitor = isUserBatchMonitor(user, monitorsMap);
  const existingQueue = document.getElementById('rp-monitor-queue-card');
  if (isMonitor && !existingQueue && qsStrip?.parentElement) {
    const card = document.createElement('section');
    card.id = 'rp-monitor-queue-card';
    card.className = 'card rp-monitor-queue-card';
    card.setAttribute('aria-label', 'My Monitor Queue');
    card.innerHTML = `
      <div class="rp-mq-left">
        <span class="rp-mq-ico" aria-hidden="true"><i class="fa-solid fa-clipboard-check"></i></span>
        <div>
          <div class="rp-mq-kicker">Batch Monitor Duty · Same Login</div>
          <h4>My Monitor Queue</h4>
          <p>Check pending shorthand copies, answer outline requests, and support your batch mates (30-min claim lock keeps reviews clean).</p>
        </div>
      </div>
      <div class="rp-mq-actions">
        <button type="button" class="btn btn-primary btn-sm" data-mq-nav="batchhub"><i class="fa-solid fa-comments" aria-hidden="true"></i> Open Batch Hub</button>
        <button type="button" class="btn btn-secondary btn-sm" data-mq-nav="words"><i class="fa-solid fa-pen-nib" aria-hidden="true"></i> Outlines Queue</button>
      </div>
    `;
    card.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest('[data-mq-nav]') as HTMLElement | null;
      if (btn) safeNavigate(btn.getAttribute('data-mq-nav') || 'batchhub');
    });
    qsStrip.insertAdjacentElement('afterend', card);
  } else if (!isMonitor && existingQueue) {
    existingQueue.remove();
  }
}

let adminRetryTimer = 0;
function syncAdminActionInboxWithRetry(attempt = 0): void {
  const main = document.getElementById('rp-admin-workspace-main');
  const topbar = document.getElementById('admin-role-permission-banner');
  if (main && topbar) {
    syncAdminActionInbox();
    return;
  }
  if (attempt >= 12) return;
  window.clearTimeout(adminRetryTimer);
  adminRetryTimer = window.setTimeout(() => syncAdminActionInboxWithRetry(attempt + 1), 300);
}

/* --------------------------------------------------------------------------
 * 4. Admin Panel: Owner Action Inbox, Staff Duties Today & Quick Jump Links
 * -------------------------------------------------------------------------- */
function syncAdminActionInbox(): void {
  const user = getActivePortalUser();
  if (!user || !isAdminOrAboveUser(user)) return;

  const main = document.getElementById('rp-admin-workspace-main');
  const topbar = document.getElementById('admin-role-permission-banner');
  if (!main || !topbar) return;

  const w = window as unknown as Record<string, unknown>;
  const portalSt = (w.portalState || {}) as Record<string, unknown>;
  const adminData = (w.adminData || portalSt.adminData || w.adminCache || {}) as Record<string, unknown>;
  const globalData = (w.globalData || portalSt.globalData || {}) as Record<string, unknown>;
  const users = Array.isArray(adminData.users)
    ? (adminData.users as Array<Record<string, unknown>>)
    : Array.isArray(w.allUsersData)
      ? (w.allUsersData as Array<Record<string, unknown>>)
      : [];
  const pickNonEmpty = (...cands: unknown[]): unknown[] => {
    for (const c of cands) {
      if (Array.isArray(c) && c.length > 0) return c;
    }
    return [];
  };
  const instBatches = typeof w.getInstituteBatchesList === 'function' ? (w.getInstituteBatchesList as () => unknown[])() : null;
  const schedLiveTests = typeof w.getScheduledLiveTestsList === 'function' ? (w.getScheduledLiveTestsList as () => unknown[])() : null;
  const batchesArr = pickNonEmpty(
    adminData.batches,
    adminData.instituteBatches,
    adminData.catalogBatches,
    instBatches,
    globalData.catalogBatches
  );
  const liveTestsArr = pickNonEmpty(
    adminData.liveTests,
    adminData.scheduledLiveTests,
    globalData.scheduledLiveTests,
    schedLiveTests
  );

  const counts = computePendingInboxCountsFromSources({
    feeLedger: Array.isArray(adminData.feeLedger)
      ? (adminData.feeLedger as Array<Record<string, unknown>>)
      : (Array.isArray(adminData.feePayments) ? (adminData.feePayments as Array<Record<string, unknown>>) : []),
    bookOrders: Array.isArray(adminData.bookOrders) ? (adminData.bookOrders as Array<Record<string, unknown>>) : [],
    feedback: Array.isArray(adminData.feedback) ? (adminData.feedback as Array<Record<string, unknown>>) : [],
    outlineRequests: Array.isArray(adminData.outlineRequests) ? (adminData.outlineRequests as Array<Record<string, unknown>>) : [],
    batches: batchesArr as unknown[],
    liveTests: liveTestsArr as unknown[],
  });

  const summary = computeAdminInboxSummary({
    users,
    pendingFees: counts.pendingFees,
    pendingOrders: counts.pendingOrders,
    openTickets: counts.openTickets,
    pendingOutlines: counts.pendingOutlines,
    activeBatches: counts.activeBatches,
    liveTests: counts.liveTests,
  });

  const isOwner = isSuperadminUser(user);
  let card = document.getElementById('rp-admin-action-inbox');
  if (!card) {
    card = document.createElement('section');
    card.id = 'rp-admin-action-inbox';
    card.className = 'rp-admin-inbox-card';
    card.setAttribute('aria-label', isOwner ? 'Owner Action Inbox' : 'My Duties Today');
    card.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest('[data-admin-jump]') as HTMLElement | null;
      if (!btn) return;
      const tab = btn.getAttribute('data-admin-jump') || 'content';
      const inner = btn.getAttribute('data-admin-jump-sub') || undefined;
      safeSwitchAdminTool(tab, inner);
    });
    topbar.insertAdjacentElement('afterend', card);
  }

  card.innerHTML = `
    <div class="rp-ainbox-head">
      <div>
        <div class="rp-ainbox-kicker">${isOwner ? 'Owner Command Snapshot' : 'Staff Duty Overview'}</div>
        <h4>${isOwner ? 'Action Inbox & Cohort Pulse' : 'My Duties Today'}</h4>
      </div>
      <div class="rp-ainbox-cohort mono-num">
        <span><strong>${summary.totalUsers}</strong> Users</span>
        <span class="is-good"><strong>${summary.paidCount}</strong> Paid</span>
        <span class="is-amber"><strong>${summary.trialCount}</strong> Trial</span>
        <span><strong>${summary.activeBatches}</strong> Batches</span>
      </div>
    </div>
    <div class="rp-ainbox-grid">
      <button type="button" class="rp-ainbox-tile is-blue" data-admin-jump="fees">
        <span class="rp-ainbox-ico"><i class="fa-solid fa-indian-rupee-sign" aria-hidden="true"></i></span>
        <span><strong>${summary.pendingFees}</strong><small>Fee Proofs</small></span>
      </button>
      <button type="button" class="rp-ainbox-tile is-emerald" data-admin-jump="books">
        <span class="rp-ainbox-ico"><i class="fa-solid fa-truck-fast" aria-hidden="true"></i></span>
        <span><strong>${summary.pendingOrders}</strong><small>Book Orders</small></span>
      </button>
      <button type="button" class="rp-ainbox-tile is-amber" data-admin-jump="feedback-admin">
        <span class="rp-ainbox-ico"><i class="fa-solid fa-headset" aria-hidden="true"></i></span>
        <span><strong>${summary.openTickets}</strong><small>Open Tickets</small></span>
      </button>
      <button type="button" class="rp-ainbox-tile is-violet" data-admin-jump="outline-replies">
        <span class="rp-ainbox-ico"><i class="fa-solid fa-pen-nib" aria-hidden="true"></i></span>
        <span><strong>${summary.pendingOutlines}</strong><small>Outline Doubts</small></span>
      </button>
      <button type="button" class="rp-ainbox-tile is-rose" data-admin-jump="livetests">
        <span class="rp-ainbox-ico"><i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i></span>
        <span><strong>${summary.liveTests}</strong><small>Live Contests</small></span>
      </button>
    </div>
    <div class="rp-ainbox-shortcuts">
      <span class="rp-ainbox-slabel">Quick Jumps:</span>
      <button type="button" data-admin-jump="users" data-admin-jump-sub="batches-create">Batches</button>
      <button type="button" data-admin-jump="users" data-admin-jump-sub="batches-assign">Bulk Assign &amp; Monitors</button>
      <button type="button" data-admin-jump="evaluation" data-admin-jump-sub="saved">Saved Scoring Rules</button>
      <button type="button" data-admin-jump="enterprise-ops" data-admin-jump-sub="security">Sharing Alerts</button>
      <button type="button" data-admin-jump="enterprise-ops" data-admin-jump-sub="staff-shifts">Duty &amp; Output</button>
      <button type="button" data-admin-jump="power-suite">Trash &amp; Health</button>
      <button type="button" id="rp-pj-pii-toggle" class="rp-apj-toggle">Mask PII: ${isOwner ? 'OFF' : 'ON'}</button>
      ${isOwner ? `<button type="button" id="rp-pj-archive-csv" class="rp-apj-archive">Export Loaded Logs CSV</button>` : ''}
    </div>
  `;
  if (typeof w.__rpSyncCompleteOpsPack === 'function') {
    (w.__rpSyncCompleteOpsPack as () => void)();
  }
  if (typeof w.rpSyncOnlineOfficeOps === 'function') {
    (w.rpSyncOnlineOfficeOps as () => void)();
  }
}

/* --------------------------------------------------------------------------
 * 5. Owner-Only 1-Click Safe Permission Templates in Access Control Modal
 * -------------------------------------------------------------------------- */
function injectPermissionPresetsBar(): void {
  const scrollBody = document.getElementById('superadmin-perm-scroll-body');
  if (!scrollBody || document.getElementById('rp-perm-presets-bar')) return;
  const user = getActivePortalUser();
  if (!user || !isSuperadminUser(user)) return;

  const bar = document.createElement('div');
  bar.id = 'rp-perm-presets-bar';
  bar.className = 'rp-perm-presets-bar';
  bar.innerHTML = `
    <span class="rp-pp-label"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Quick Safe Presets:</span>
    <div class="rp-pp-btns">
      <button type="button" class="rp-pp-btn" data-preset="content-uploader">Content Uploader</button>
      <button type="button" class="rp-pp-btn" data-preset="fee-support-staff">Fee &amp; Support Staff</button>
      <button type="button" class="rp-pp-btn" data-preset="batch-monitor">Batch Monitor</button>
    </div>
    <span id="rp-pp-applied-note" class="rp-pp-note" aria-live="polite"></span>
  `;

  bar.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest('[data-preset]') as HTMLElement | null;
    if (!btn) return;
    const presetId = btn.getAttribute('data-preset') as PermissionPresetId;
    const cfg = getPermissionPresetConfig(presetId);

    // Apply matching admin subtab checkboxes gently without overriding user's custom save
    const checks = scrollBody.querySelectorAll('input[type="checkbox"][data-admin-subtab], input.superadmin-perm-subtab-chk');
    checks.forEach((chk) => {
      const input = chk as HTMLInputElement;
      const key = (input.getAttribute('data-admin-subtab') || input.value || '').trim();
      if (key) input.checked = cfg.adminSubtabs.includes(key);
    });

    const dutyMap: Record<string, boolean> = {
      'duty-upload-staff': cfg.dutyFlags.dutyUploadStaff,
      'duty-monitor-copy': cfg.dutyFlags.dutyMonitorCopy,
      'duty-draft-approval': cfg.dutyFlags.requireDraftApproval,
      'duty-allow-pii': cfg.dutyFlags.allowStudentPii,
      'duty-free-access': cfg.dutyFlags.dutyFreeAccess,
    };
    Object.entries(dutyMap).forEach(([id, val]) => {
      const el = document.getElementById(`superadmin-${id}-chk`) as HTMLInputElement | null;
      if (el) el.checked = val;
    });

    const note = document.getElementById('rp-pp-applied-note');
    if (note) {
      note.textContent = `Applied "${cfg.label}" — review switches before saving.`;
    }
  });

  const subtitle = document.getElementById('superadmin-perm-modal-subtitle');
  if (subtitle) {
    subtitle.insertAdjacentElement('afterend', bar);
  } else {
    scrollBody.prepend(bar);
  }

  // Optional Staff Permission Expiry Date ("Exam-End / Temporary Helper")
  if (!document.getElementById('rp-perm-expiry-wrap')) {
    const expWrap = document.createElement('div');
    expWrap.id = 'rp-perm-expiry-wrap';
    expWrap.className = 'rp-perm-expiry-wrap';
    expWrap.innerHTML = `
      <div class="rp-pe-left">
        <label for="rp-perm-expiry-input"><i class="fa-regular fa-calendar-xmark" aria-hidden="true"></i> Temporary Access Expiry (Optional)</label>
        <small>If this helper is also a student, their staff access automatically drops back to normal Student after this date (test history &amp; rankings stay intact).</small>
      </div>
      <div class="rp-pe-right">
        <input type="date" id="rp-perm-expiry-input" class="form-control rp-pe-input" />
        <button type="button" id="rp-perm-expiry-clear" class="btn btn-secondary btn-sm">Clear</button>
        <span id="rp-perm-expiry-badge" class="rp-pe-badge is-none">No expiry set</span>
      </div>
    `;
    bar.insertAdjacentElement('afterend', expWrap);

    const updateBadge = () => {
      const inp = document.getElementById('rp-perm-expiry-input') as HTMLInputElement | null;
      const badge = document.getElementById('rp-perm-expiry-badge');
      if (!badge) return;
      const info = evaluateStaffPermExpiry(inp?.value || '');
      badge.textContent = info.label;
      badge.className = `rp-pe-badge is-${info.state}`;
    };

    const inpEl = document.getElementById('rp-perm-expiry-input') as HTMLInputElement | null;
    if (inpEl) inpEl.addEventListener('change', updateBadge);
    const clrEl = document.getElementById('rp-perm-expiry-clear');
    if (clrEl && inpEl) {
      clrEl.addEventListener('click', () => {
        inpEl.value = '';
        updateBadge();
      });
    }
    (window as unknown as Record<string, unknown>).__rpUpdatePermExpiryBadge = updateBadge;
    updateBadge();
  }
}

/* --------------------------------------------------------------------------
 * 5B. Owner Monthly Offline Backup Reminder + Free-Quota Safety Note
 *     (Strictly NO Daily Owner Digest — per Owner preference)
 * -------------------------------------------------------------------------- */
const BACKUP_REMINDER_KEY = 'rp_last_backup_reminder_month_v1';

function syncOwnerBackupReminderBanner(): void {
  const viewAdmin = document.getElementById('view-admin');
  if (!viewAdmin || viewAdmin.classList.contains('hidden')) return;
  const user = getActivePortalUser();
  const existing = document.getElementById('rp-owner-backup-reminder');
  if (!user || !isSuperadminUser(user)) {
    if (existing) existing.remove();
    return;
  }

  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let lastDone = '';
  try {
    lastDone = window.localStorage.getItem(BACKUP_REMINDER_KEY) || '';
  } catch {
    lastDone = '';
  }
  if (!shouldShowMonthlyBackupReminder(lastDone, currentYm)) {
    if (existing) existing.remove();
    return;
  }

  if (existing) return;
  const anchor = document.getElementById('rp-admin-action-inbox') || document.getElementById('admin-role-permission-banner');
  if (!anchor || !anchor.parentElement) return;

  const banner = document.createElement('div');
  banner.id = 'rp-owner-backup-reminder';
  banner.className = 'rp-owner-backup-reminder';
  banner.innerHTML = `
    <div class="rp-obr-main">
      <span class="rp-obr-ico" aria-hidden="true"><i class="fa-solid fa-hard-drive"></i></span>
      <div class="rp-obr-copy">
        <strong>Monthly Offline Backup &amp; Free-Quota Reminder (${esc(currentYm)})</strong>
        <span>Save a CSV backup copy from <em>Trash &amp; Health</em> to your laptop/Drive. Keep free Gmail (~100/day) for Login OTP, receipts &amp; shipping tracking — use Telegram for bulk reminders.</span>
      </div>
    </div>
    <div class="rp-obr-actions">
      <button type="button" class="btn btn-primary btn-sm" id="rp-obr-open-ops">Open Trash &amp; Health</button>
      <button type="button" class="btn btn-secondary btn-sm" id="rp-obr-mark-done">Backed Up</button>
    </div>
  `;
  anchor.insertAdjacentElement('afterend', banner);

  document.getElementById('rp-obr-open-ops')?.addEventListener('click', () => {
    const jumpBtn = document.querySelector('[data-admin-subtab="power-suite"]') as HTMLElement | null;
    if (jumpBtn) jumpBtn.click();
  });
  document.getElementById('rp-obr-mark-done')?.addEventListener('click', () => {
    try {
      window.localStorage.setItem(BACKUP_REMINDER_KEY, currentYm);
    } catch {
      // ignore storage quota error
    }
    banner.remove();
  });
}

/* --------------------------------------------------------------------------
 * 5C. Inline 12-Digit UTR, 6-Digit PIN & Advance-Only Checkout Guidance
 * -------------------------------------------------------------------------- */
function attachOnlineValidationHints(): void {
  const utrInputs = document.querySelectorAll<HTMLInputElement>(
    'input[id*="utr" i], input[id*="payment-ref" i], input[id*="txn-id" i]'
  );
  utrInputs.forEach((inp) => {
    if (inp.dataset.rpUtrBound === '1') return;
    inp.dataset.rpUtrBound = '1';
    const hint = document.createElement('div');
    hint.className = 'rp-inline-ops-hint';
    hint.setAttribute('aria-live', 'polite');
    hint.textContent = 'Tip: Enter the 12-digit UPI UTR from GPay/PhonePe/Paytm. Duplicate UTRs are blocked automatically.';
    inp.insertAdjacentElement('afterend', hint);

    inp.addEventListener('input', () => {
      const val = inp.value.trim();
      if (!val) {
        hint.className = 'rp-inline-ops-hint';
        hint.textContent = 'Tip: Enter the 12-digit UPI UTR from GPay/PhonePe/Paytm. Duplicate UTRs are blocked automatically.';
        return;
      }
      const check = validateIndianUtr(val);
      hint.textContent = check.message;
      hint.className = check.valid
        ? (check.isStandard12Digit ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-warn')
        : 'rp-inline-ops-hint is-bad';
    });
  });

  const pinInputs = document.querySelectorAll<HTMLInputElement>('input[id*="pincode" i]');
  pinInputs.forEach((inp) => {
    if (inp.dataset.rpPinBound === '1') return;
    inp.dataset.rpPinBound = '1';
    const hint = document.createElement('div');
    hint.className = 'rp-inline-ops-hint';
    hint.setAttribute('aria-live', 'polite');
    inp.insertAdjacentElement('afterend', hint);

    inp.addEventListener('input', () => {
      const val = inp.value.trim();
      if (!val) {
        hint.textContent = '';
        hint.className = 'rp-inline-ops-hint';
        return;
      }
      const check = validateIndianPincode(val);
      hint.textContent = check.message;
      hint.className = check.valid ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-bad';
    });
  });

  // Compact Advance-Only / Non-COD dispatch note inside Book Checkout Modal
  const bookModal = document.querySelector('#book-order-modal .modal-content, #book-checkout-modal .modal-content');
  if (bookModal && !bookModal.querySelector('.rp-checkout-online-note')) {
    const note = document.createElement('div');
    note.className = 'rp-checkout-online-note';
    note.innerHTML = `<i class="fa-solid fa-truck-fast" aria-hidden="true"></i> <span><strong>Advance-only (Non-COD):</strong> Physical books dispatch within 2–3 working days after UPI verification with live AWB tracking. Record an unboxing video for damaged-item replacement within 48 hrs.</span>`;
    const head = bookModal.querySelector('h3, h4, .modal-header');
    if (head) head.insertAdjacentElement('afterend', note);
    else bookModal.prepend(note);
  }
}

/* --------------------------------------------------------------------------
 * 6. Initialization & Delegated Click Wiring
 * -------------------------------------------------------------------------- */
export function initRoleExperienceEnhancements(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__rpRoleExpInstalled) return;
  w.__rpRoleExpInstalled = true;

  initKeyboardShortcuts();

  document.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('[data-rp-open-plan-compare="1"]')) {
      openPlanCompareModal();
      return;
    }
    if (t?.closest('#rp-open-shortcuts-btn')) {
      openShortcutsModal();
      return;
    }
    // Refresh role-aware UI shortly after navigation / tab switches
    if (t?.closest('[data-rp-click="navigate-to"], .nav-tab-btn, [data-admin-subtab], #admin-manual-refresh-btn')) {
      window.setTimeout(() => {
        syncDashboardNoticePriority();
        syncDashboardRoleCards();
        syncAdminActionInboxWithRetry();
        syncOwnerBackupReminderBanner();
        injectPermissionPresetsBar();
        attachOnlineValidationHints();
      }, 280);
    }
  });

  const runInitialSync = () => {
    syncDashboardNoticePriority();
    syncDashboardRoleCards();
    syncAdminActionInboxWithRetry();
    syncOwnerBackupReminderBanner();
    injectPermissionPresetsBar();
    attachOnlineValidationHints();
  };

  w.__rpSyncRoleExperience = runInitialSync;
  w.__rpSyncAdminEnhancements = () => {
    syncAdminActionInboxWithRetry();
    syncOwnerBackupReminderBanner();
  };

  // Wrap navigateTo once bound so programmatic switches (not just DOM clicks) also trigger sync
  const bindNavHook = () => {
    if (typeof w.navigateTo === 'function' && !(w.navigateTo as unknown as Record<string, unknown>).__rpRoleWrapped) {
      const orig = w.navigateTo as (...args: unknown[]) => unknown;
      const wrapped = function (this: unknown, ...args: unknown[]) {
        const res = orig.apply(this, args);
        window.setTimeout(runInitialSync, 260);
        return res;
      };
      (wrapped as unknown as Record<string, unknown>).__rpRoleWrapped = true;
      w.navigateTo = wrapped;
    }
  };
  bindNavHook();
  window.setTimeout(bindNavHook, 800);

  portalHooks.on('afterAuthenticatedSetup', () => window.setTimeout(runInitialSync, 60));
  portalHooks.on('afterNavigate', () => window.setTimeout(runInitialSync, 60));
  portalHooks.on('afterAdminTabSwitch', () => window.setTimeout(runInitialSync, 60));

  window.setTimeout(runInitialSync, 650);
  window.setTimeout(runInitialSync, 2200);
  window.addEventListener('hashchange', () => window.setTimeout(runInitialSync, 280), { passive: true });
  window.addEventListener('popstate', () => window.setTimeout(runInitialSync, 280), { passive: true });
}
