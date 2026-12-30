/**
 * RP Skill | Ranjan Pathshala — Portal UI Polish Pack (2026)
 * Mounts:
 *  - Mobile bottom navigation bar (#rp-student-mobile-bottom-nav)
 *  - 3-step Student Quick Guide onboarding card (#rp-student-onboarding-card) + replay button
 *  - Admin Today's Action Queue (#rp-admin-action-queue) synced with live admin data
 *  - Collapsible Admin sidebar groups persisted in localStorage
 *  - Subtle desktop keyboard shortcut hint strips for Steno & Typing views
 *  - Skeleton loader helper exposed on window.rpRenderSkeletonList
 */

import {
  STUDENT_MOBILE_BOTTOM_NAV,
  ONBOARDING_TOUR_STEPS,
  getCanonicalFeatureLabel,
  resolveActiveMobileNavId,
  computeAdminActionQueue,
  buildSkeletonMarkup,
} from '../utils/uiPolish2026.ts';

const ONBOARDING_DISMISSED_KEY = 'rp_skill_onboarding_dismissed_v1';
const ADMIN_GROUPS_COLLAPSED_KEY = 'rp_skill_admin_groups_collapsed_v1';

interface PortalWin extends Record<string, unknown> {
  portalState?: {
    activeTab?: string;
    adminData?: Record<string, unknown> | null;
    globalData?: Record<string, unknown> | null;
  };
  navigateTo?: (tab: string, pushState?: boolean, scrollTop?: boolean) => void;
  switchAdminTab?: (subtab: string, btn?: HTMLElement | null) => void;
  __rpSyncAdminEnhancements?: () => void;
  __rpPortalUiPolishMounted?: boolean;
  rpRenderSkeletonList?: (container: HTMLElement | string | null, rows?: number) => void;
  rpGetCanonicalFeatureLabel?: (id: string, variant?: 'full' | 'short') => string;
  rpRefreshAdminActionQueue?: () => void;
}

function getWin(): PortalWin {
  return window as unknown as PortalWin;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignore storage quota or privacy errors
  }
}

function readCollapsedAdminGroups(): Record<string, boolean> {
  try {
    const raw = readStorage(ADMIN_GROUPS_COLLAPSED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeCollapsedAdminGroups(map: Record<string, boolean>): void {
  writeStorage(ADMIN_GROUPS_COLLAPSED_KEY, JSON.stringify(map));
}

function detectActiveTabFromDom(): string {
  const w = getWin();
  if (w.portalState?.activeTab) return String(w.portalState.activeTab);
  const views = document.querySelectorAll<HTMLElement>('#app-viewport > .app-view');
  for (let i = 0; i < views.length; i++) {
    const v = views[i];
    if (v.classList.contains('active') || v.classList.contains('active-view') || (v.style.display && v.style.display !== 'none')) {
      return v.id.replace(/^view-/, '');
    }
  }
  return 'dashboard';
}

function syncMobileBottomNavActive(): void {
  const nav = document.getElementById('rp-student-mobile-bottom-nav');
  if (!nav) return;
  const activeTab = detectActiveTabFromDom();
  const activeId = resolveActiveMobileNavId(activeTab);
  const buttons = nav.querySelectorAll<HTMLButtonElement>('.rp-bnav-btn');
  buttons.forEach((btn) => {
    const isAct = btn.dataset.bnavId === activeId;
    btn.classList.toggle('is-active', isAct);
    if (isAct) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function mountStudentMobileBottomNav(): void {
  if (document.getElementById('rp-student-mobile-bottom-nav')) return;
  const nav = document.createElement('nav');
  nav.id = 'rp-student-mobile-bottom-nav';
  nav.className = 'rp-student-mobile-bottom-nav';
  nav.setAttribute('aria-label', 'Quick mobile navigation');

  const itemsHtml = STUDENT_MOBILE_BOTTOM_NAV.map(
    (item) =>
      `<button type="button" class="rp-bnav-btn" data-bnav-id="${item.id}" data-bnav-tab="${item.tab}">` +
      `<i class="${item.icon}" aria-hidden="true"></i>` +
      `<span>${item.label}</span>` +
      `</button>`
  ).join('');

  nav.innerHTML =
    itemsHtml +
    `<button type="button" class="rp-bnav-btn" data-bnav-id="menu" data-bnav-action="menu">` +
    `<i class="fa-solid fa-bars" aria-hidden="true"></i>` +
    `<span>Menu</span>` +
    `</button>`;

  nav.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.rp-bnav-btn');
    if (!btn) return;
    if (btn.dataset.bnavAction === 'menu') {
      const menuBtn = document.getElementById('all-device-menu-btn') as HTMLButtonElement | null;
      if (menuBtn) menuBtn.click();
      return;
    }
    const tab = btn.dataset.bnavTab;
    if (tab && typeof getWin().navigateTo === 'function') {
      getWin().navigateTo!(tab, true, true);
      syncMobileBottomNavActive();
    }
  });

  document.body.appendChild(nav);
  syncMobileBottomNavActive();
}

function mountStudentOnboardingCard(): void {
  const dashView = document.getElementById('view-dashboard');
  if (!dashView) return;
  const cmdGrid = dashView.querySelector('.rp-dash-command-grid');
  if (!cmdGrid || !cmdGrid.parentNode) return;

  if (!document.getElementById('rp-student-onboarding-card')) {
    const card = document.createElement('section');
    card.id = 'rp-student-onboarding-card';
    card.className = 'rp-student-onboarding-card';
    card.setAttribute('aria-label', 'Quick start guide');
    const dismissed = readStorage(ONBOARDING_DISMISSED_KEY) === '1';
    if (dismissed) card.hidden = true;

    const stepsHtml = ONBOARDING_TOUR_STEPS.map(
      (step) =>
        `<div class="rp-onboard-step is-${step.accent}">` +
        `<div class="rp-onboard-step-top">` +
        `<span class="rp-onboard-step-num">${step.step}</span>` +
        `<span class="rp-onboard-step-ico" aria-hidden="true"><i class="${step.icon}"></i></span>` +
        `</div>` +
        `<strong>${step.title}</strong>` +
        `<p>${step.description}</p>` +
        `<button type="button" class="rp-onboard-cta" data-onboard-tab="${step.targetTab}">${step.ctaLabel} &rarr;</button>` +
        `</div>`
    ).join('');

    card.innerHTML =
      `<div class="rp-onboard-head">` +
      `<div class="rp-onboard-head-copy">` +
      `<span class="rp-onboard-kicker"><i class="fa-solid fa-compass" aria-hidden="true"></i> Quick Guide</span>` +
      `<h3>Get Started in 3 Simple Steps</h3>` +
      `</div>` +
      `<button type="button" class="rp-onboard-dismiss" aria-label="Hide quick guide" title="Hide quick guide">Hide &times;</button>` +
      `</div>` +
      `<div class="rp-onboard-grid">${stepsHtml}</div>`;

    card.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.rp-onboard-dismiss')) {
        card.hidden = true;
        writeStorage(ONBOARDING_DISMISSED_KEY, '1');
        return;
      }
      const cta = target.closest<HTMLButtonElement>('[data-onboard-tab]');
      if (cta && cta.dataset.onboardTab && typeof getWin().navigateTo === 'function') {
        getWin().navigateTo!(cta.dataset.onboardTab, true, true);
      }
    });

    cmdGrid.parentNode.insertBefore(card, cmdGrid.nextSibling);
  }

  // Add subtle replay button into dashboard quickstart links
  const qsLinks = dashView.querySelector('.rp-dash-quickstart-links');
  if (qsLinks && !document.getElementById('rp-dash-replay-tour-btn')) {
    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.id = 'rp-dash-replay-tour-btn';
    replayBtn.className = 'rp-dash-quick-link';
    replayBtn.title = 'Show the 3-step student quick guide';
    replayBtn.innerHTML = `<i class="fa-regular fa-circle-question" aria-hidden="true"></i> Quick Guide`;
    replayBtn.addEventListener('click', () => {
      const card = document.getElementById('rp-student-onboarding-card');
      if (!card) return;
      card.hidden = false;
      writeStorage(ONBOARDING_DISMISSED_KEY, '0');
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    qsLinks.insertBefore(replayBtn, qsLinks.firstChild);
  }
}

function refreshAdminActionQueue(): void {
  const queueEl = document.getElementById('rp-admin-action-queue');
  if (!queueEl) return;
  const adminMain = document.getElementById('rp-admin-workspace-main');
  const hasNativeInbox = Boolean(adminMain && adminMain.querySelector('.rp-ainbox-kicker'));
  queueEl.hidden = hasNativeInbox;
  if (hasNativeInbox) return;

  const w = getWin();
  const adminData = (w.portalState?.adminData || null) as Record<string, unknown> | null;
  const globalLive = Array.isArray((w.portalState?.globalData as Record<string, unknown> | null)?.scheduledLiveTests)
    ? ((w.portalState?.globalData as Record<string, unknown>).scheduledLiveTests as unknown[])
    : [];
  const summary = computeAdminActionQueue(adminData, globalLive);

  const setCount = (key: string, val: number) => {
    const node = queueEl.querySelector<HTMLElement>(`[data-queue-count="${key}"]`);
    if (node) node.textContent = String(val);
    const tile = queueEl.querySelector<HTMLElement>(`[data-queue-tile="${key}"]`);
    if (tile) tile.classList.toggle('has-pending', val > 0 && key !== 'live');
  };

  setCount('fees', summary.pendingFees);
  setCount('tickets', summary.openTickets);
  setCount('outlines', summary.pendingOutlines);
  setCount('live', summary.scheduledLiveTests);

  const badge = queueEl.querySelector<HTMLElement>('[data-queue-total-badge]');
  if (badge) {
    badge.textContent = summary.totalPending > 0 ? `${summary.totalPending} pending` : 'All caught up';
    badge.classList.toggle('is-clear', summary.totalPending === 0);
  }
}

function mountAdminActionQueue(): void {
  const adminMain = document.getElementById('rp-admin-workspace-main');
  const quickJump = document.getElementById('rp-admin-quick-jump-strip');
  if (!adminMain || !quickJump || document.getElementById('rp-admin-action-queue')) return;

  const section = document.createElement('section');
  section.id = 'rp-admin-action-queue';
  section.className = 'rp-admin-action-queue';
  section.setAttribute('aria-label', "Today's Admin Action Queue");

  section.innerHTML =
    `<div class="rp-aq-head">` +
    `<div class="rp-aq-title">` +
    `<i class="fa-solid fa-bolt" aria-hidden="true"></i>` +
    `<strong>Today's Action Queue</strong>` +
    `</div>` +
    `<span class="rp-aq-total-badge is-clear" data-queue-total-badge>All caught up</span>` +
    `</div>` +
    `<div class="rp-aq-grid">` +
    `<button type="button" class="rp-aq-tile is-amber" data-queue-tile="fees" data-queue-subtab="fees">` +
    `<span class="rp-aq-ico" aria-hidden="true"><i class="fa-solid fa-indian-rupee-sign"></i></span>` +
    `<span class="rp-aq-copy"><strong data-queue-count="fees">0</strong><span>Pending Fees</span></span>` +
    `</button>` +
    `<button type="button" class="rp-aq-tile is-rose" data-queue-tile="tickets" data-queue-subtab="feedback-admin">` +
    `<span class="rp-aq-ico" aria-hidden="true"><i class="fa-solid fa-headset"></i></span>` +
    `<span class="rp-aq-copy"><strong data-queue-count="tickets">0</strong><span>Open Tickets</span></span>` +
    `</button>` +
    `<button type="button" class="rp-aq-tile is-violet" data-queue-tile="outlines" data-queue-subtab="outline-replies">` +
    `<span class="rp-aq-ico" aria-hidden="true"><i class="fa-solid fa-pen-nib"></i></span>` +
    `<span class="rp-aq-copy"><strong data-queue-count="outlines">0</strong><span>Outlines</span></span>` +
    `</button>` +
    `<button type="button" class="rp-aq-tile is-sky" data-queue-tile="live" data-queue-subtab="livetests">` +
    `<span class="rp-aq-ico" aria-hidden="true"><i class="fa-solid fa-tower-broadcast"></i></span>` +
    `<span class="rp-aq-copy"><strong data-queue-count="live">0</strong><span>Live Tests</span></span>` +
    `</button>` +
    `</div>`;

  section.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-queue-subtab]');
    if (!btn || !btn.dataset.queueSubtab) return;
    const subtab = btn.dataset.queueSubtab;
    if (typeof getWin().switchAdminTab === 'function') {
      const sideBtn = document.querySelector<HTMLElement>(`#admin-main-subtab-bar [data-admin-subtab="${subtab}"]`);
      getWin().switchAdminTab!(subtab, sideBtn);
    }
  });

  adminMain.insertBefore(section, quickJump);
  refreshAdminActionQueue();
}

function mountCollapsibleAdminGroups(): void {
  const groups = document.querySelectorAll<HTMLElement>('#admin-main-subtabs-track .rp-admin-nav-group');
  if (groups.length === 0) return;
  const saved = readCollapsedAdminGroups();

  groups.forEach((group, idx) => {
    const heading = group.querySelector<HTMLElement>('.rp-admin-nav-heading');
    if (!heading || heading.dataset.rpGroupBound === '1') return;
    heading.dataset.rpGroupBound = '1';

    const groupId = group.dataset.adminGroupSection || `group_${idx}`;
    const hasActiveChild = Boolean(group.querySelector('.subtab-btn.active'));
    const startCollapsed = Boolean(saved[groupId]) && !hasActiveChild;

    heading.classList.add('rp-admin-group-toggle');
    heading.setAttribute('role', 'button');
    heading.setAttribute('tabindex', '0');
    heading.setAttribute('aria-expanded', startCollapsed ? 'false' : 'true');

    if (!heading.querySelector('.rp-admin-group-chevron')) {
      const chev = document.createElement('i');
      chev.className = 'fa-solid fa-chevron-down rp-admin-group-chevron';
      chev.setAttribute('aria-hidden', 'true');
      heading.appendChild(chev);
    }

    group.classList.toggle('is-collapsed', startCollapsed);

    const toggleGroup = () => {
      const nextCollapsed = !group.classList.contains('is-collapsed');
      group.classList.toggle('is-collapsed', nextCollapsed);
      heading.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
      const cur = readCollapsedAdminGroups();
      cur[groupId] = nextCollapsed;
      writeCollapsedAdminGroups(cur);
    };

    heading.addEventListener('click', toggleGroup);
    heading.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        toggleGroup();
      }
    });
  });

  // Always expand group if search input has text
  const searchInput = document.getElementById('admin-module-search-input') as HTMLInputElement | null;
  if (searchInput && searchInput.dataset.rpGroupExpandBound !== '1') {
    searchInput.dataset.rpGroupExpandBound = '1';
    searchInput.addEventListener('input', () => {
      if (searchInput.value.trim().length > 0) {
        groups.forEach((g) => {
          g.classList.remove('is-collapsed');
          const h = g.querySelector<HTMLElement>('.rp-admin-nav-heading');
          if (h) h.setAttribute('aria-expanded', 'true');
        });
      }
    });
  }
}

function mountKeyboardHintStrips(): void {
  const audioView = document.getElementById('view-audio');
  if (audioView && !document.getElementById('rp-kbd-hint-audio')) {
    const strip = document.createElement('div');
    strip.id = 'rp-kbd-hint-audio';
    strip.className = 'rp-kbd-hint-strip';
    strip.setAttribute('aria-label', 'Keyboard shortcuts');
    strip.innerHTML =
      `<span><kbd>/</kbd> Search dictations</span>` +
      `<span><kbd>Space</kbd> Play / Pause</span>` +
      `<span><kbd>Esc</kbd> Close modal</span>`;
    const firstCard = audioView.querySelector('.rp-catalog-header-card');
    if (firstCard && firstCard.parentNode) {
      firstCard.parentNode.insertBefore(strip, firstCard.nextSibling);
    }
  }

  const typingView = document.getElementById('view-typingtest');
  if (typingView && !document.getElementById('rp-kbd-hint-typing')) {
    const strip = document.createElement('div');
    strip.id = 'rp-kbd-hint-typing';
    strip.className = 'rp-kbd-hint-strip';
    strip.setAttribute('aria-label', 'Keyboard shortcuts');
    strip.innerHTML =
      `<span><kbd>Tab</kbd> Move to next field</span>` +
      `<span><kbd>Esc</kbd> Close dialog</span>` +
      `<span>Desktop &amp; mobile ready</span>`;
    const container = document.getElementById('typing-wizard-card-container');
    if (container && container.parentNode) {
      container.parentNode.insertBefore(strip, container);
    }
  }
}

let viewportMo: MutationObserver | null = null;

function reobserveViewportViews(): void {
  const viewport = document.getElementById('app-viewport');
  if (!viewport || !('MutationObserver' in window)) return;
  if (viewportMo) viewportMo.disconnect();
  let rafPending = false;
  const scheduleSync = () => {
    if (rafPending) return;
    rafPending = true;
    window.requestAnimationFrame(() => {
      rafPending = false;
      syncMobileBottomNavActive();
    });
  };
  viewportMo = new MutationObserver(scheduleSync);
  const views = viewport.querySelectorAll(':scope > .app-view');
  views.forEach((v) => viewportMo!.observe(v, { attributes: true, attributeFilter: ['class', 'style'] }));
}

function mountAllPolishTargets(): void {
  mountStudentMobileBottomNav();
  mountStudentOnboardingCard();
  mountAdminActionQueue();
  mountCollapsibleAdminGroups();
  mountKeyboardHintStrips();
  reobserveViewportViews();
  refreshAdminActionQueue();
  syncMobileBottomNavActive();
}

function bindViewportSyncObservers(): void {
  reobserveViewportViews();

  // Chain into existing admin enhancement sync hook without clobbering it
  const w = getWin();
  if (!w.__rpUiPolishSyncChained) {
    w.__rpUiPolishSyncChained = true;
    const prevSync = w.__rpSyncAdminEnhancements;
    w.__rpSyncAdminEnhancements = () => {
      if (typeof prevSync === 'function') {
        try {
          prevSync();
        } catch {
          // Keep queue refresh resilient even if another hook throws
        }
      }
      mountAdminActionQueue();
      mountCollapsibleAdminGroups();
      refreshAdminActionQueue();
      syncMobileBottomNavActive();
      if (typeof w.rpRefreshPowerSuiteHealth === 'function') {
        try { (w.rpRefreshPowerSuiteHealth as () => void)(); } catch { /* ignore */ }
      }
    };
  }
}

export function initPortalUiPolishPack(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = getWin();
  w.rpGetCanonicalFeatureLabel = getCanonicalFeatureLabel;
  w.rpRefreshAdminActionQueue = refreshAdminActionQueue;
  w.rpMountUiPolishPack = mountAllPolishTargets;
  w.rpRenderSkeletonList = (container: HTMLElement | string | null, rows = 3) => {
    const el = typeof container === 'string' ? document.getElementById(container) : container;
    if (!el) return;
    el.innerHTML = buildSkeletonMarkup(rows);
  };

  if (w.__rpPortalUiPolishMounted) {
    mountAllPolishTargets();
    return;
  }
  w.__rpPortalUiPolishMounted = true;

  mountAllPolishTargets();
  bindViewportSyncObservers();
}
