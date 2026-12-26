// @ts-nocheck
/**
 * RP Skill Portal — Authentication, 2FA, Single-Device Sessions, Maintenance & Router
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { onDomReady } from '../core/domReady.ts';
import { adjustAdminUploadForm, applyAdminTabPermissions, loadAdminData, pushAdminRealtimeNotification, renderAdminMaterialsTable, renderAdminUsers, safeNotify, switchAdminTab } from './adminPanel.js';
import { autoResetAdminFiltersOnSearch, loadMaterials, loadUserFeedback, renderDashboardUI, renderHelpAdminContacts, renderPitmanSubtabs, renderPromoBanner, renderSubtabs, setupAuthenticatedUI, syncProfileTabUI } from './dashboardAndProfile.js';
import { escapeHtml, getLocalDateString } from '../utils/formatting.ts';
import { CLIENT_DEVICE_ID, CLIENT_DEVICE_NAME, NOTIFICATION_TTL_24H_MS, _inFlightDashboardSyncPromise, apiCall, applyUserCloudStateFromBackend, cancelPendingTabOpenActions, ensureSessionVerifyLoopRunning, fetchPublicFooterStats, hydrateFastPortalCache, logPortalAction, registerSingleDeviceSession, renderUnsyncedTestRetryBanner, rpWithActionLock, showLoader, showToast, syncPortalDataInBackground, syncUserCloudStateToBackend, warmGasProxyOnce } from './apiAndCore.js';
import { renderDedicatedLiveTestsTab, renderLiveTestsEverywhere } from './mediaAndDictation.js';
import { FAKE_INJECTED_RULE_KEYS, ensurePortalDataArrays, initLearningTypingTutor, purgeFakeInjectedRules, renderVideoCourseView, switchLearningTypingSection } from './videoAndTutor.js';
import { buildAlphabetBar, initTypingTestWizard, loadTestHistory, populateWordsCategoryDropdown, renderTestHistoryTable, renderWords } from './typingAndEvaluation.js';
import { renderCbtTestCatalog } from './cbtArena.js';
import { parseBooleanFlag, resolveAllowedStudentPortalTabs } from '../utils/permissions.ts';
import { canUserAccessRouteTab, isAdminOrAboveUser } from '../utils/rbac.ts';
import { isUserBatchMonitor } from '../utils/batchMonitorRole.ts';
import { ALL_STUDENT_PORTAL_TABS as CORE_STUDENT_PORTAL_TABS, isKnownStaticHost } from '../core/config.ts';
import { computeTotalActiveStudySeconds } from '../utils/performanceHelpers.ts';
import { prewarmPdfJs } from '../utils/lazyScripts.ts';
import { ensureAdminViewMounted, isAdminViewMounted, prewarmAdminViewChunk } from '../templates/mountShell.ts';
import { invalidateMemoizedJsonStorage, readMemoizedJsonStorage } from '../utils/loadingStability.ts';

const switchHelpTabSection = (...args) => (typeof window.switchHelpTabSection === 'function' ? window.switchHelpTabSection(...args) : undefined);

export const TAB_DISPLAY_META = {
  'auth': { icon: 'fa-solid fa-right-to-bracket', label: 'Login / Sign Up Page' },
  'dashboard': { icon: 'fa-solid fa-house', label: 'Dashboard' },
  'profile': { icon: 'fa-solid fa-id-badge', label: 'My Profile & Fees' },
  'buy-plans': { icon: 'fa-solid fa-cart-shopping', label: 'Buy Batches & Plans' },
  'batch-leaderboard': { icon: 'fa-solid fa-trophy', label: 'Batch Leaderboard' },
  'attendance-matrix': { icon: 'fa-solid fa-calendar-check', label: 'Attendance & Streak' },
  'planner-goals': { icon: 'fa-solid fa-calendar-week', label: 'Study Planner' },
  'batchhub': { icon: 'fa-solid fa-people-group', label: 'Batch Monitor & Communication' },
  'weak-vault': { icon: 'fa-solid fa-vault', label: 'Mistake Bank' },
  'cbt-revision': { icon: 'fa-solid fa-bookmark', label: 'Saved MCQs' },
  'livetests': { icon: 'fa-solid fa-tower-broadcast', label: 'Live Tests & Contests' },
  'books': { icon: 'fa-solid fa-book-bookmark', label: 'RP Book Store' },
  'videocourse': { icon: 'fa-solid fa-clapperboard', label: 'Video Courses' },
  'words': { icon: 'fa-solid fa-pen-nib', label: 'Words & Outlines' },
  'pdf': { icon: 'fa-solid fa-file-pdf', label: 'PDF Library' },
  'audio': { icon: 'fa-solid fa-headphones', label: 'Stenography Test' },
  'pitman': { icon: 'fa-solid fa-book-open', label: 'Pitman Book' },
  'learningtyping': { icon: 'fa-solid fa-graduation-cap', label: 'Typing for Beginners' },
  'typingtest': { icon: 'fa-solid fa-keyboard', label: 'Daily Typing Test' },
  'cbttest': { icon: 'fa-solid fa-desktop', label: 'Mock Exams (CBT)' },
  'test': { icon: 'fa-solid fa-award', label: 'Results & History' },
  'feedback': { icon: 'fa-solid fa-headset', label: 'Help Desk & Contacts' },
  'admin': { icon: 'fa-solid fa-shield-halved', label: 'Admin Control Center' }
};

window.lastOriginTabBeforeTest = 'dashboard';

export function captureOriginTabForModal(fallbackTab = '') {
  const active = String(portalState.activeTab || window.currentActiveViewName || fallbackTab || 'dashboard').trim();
  if (active && active !== 'auth') {
    window.lastOriginTabBeforeTest = active;
  }
  return window.lastOriginTabBeforeTest || 'dashboard';
}

export function restoreOriginTabAfterModal(explicitTab = '') {
  const target = String(explicitTab || window.lastOriginTabBeforeTest || window.currentActiveViewName || portalState.activeTab || 'dashboard').trim();
  if (target && target !== 'auth' && portalState.activeTab !== target && typeof navigateTo === 'function') {
    navigateTo(target, false, false);
  }
  return target;
}

export function resetViewerAndExamScrollPositions() {
  const ids = [
    'modal-viewport',
    'reader-modal',
    'active-test-modal',
    'test-main-body-container',
    'test-material-passage-text',
    'test-user-input',
    'cbt-q-content-layout',
    'cbt-question-scroll-area',
    'custom-pdf-scroll-container',
    'embedded-image-modal',
    'reference-video-modal'
  ];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      try { el.scrollTop = 0; el.scrollLeft = 0; } catch (_e) {}
    }
  });
}

if (typeof window !== 'undefined') {
  window.captureOriginTabForModal = captureOriginTabForModal;
  window.restoreOriginTabAfterModal = restoreOriginTabAfterModal;
  window.resetViewerAndExamScrollPositions = resetViewerAndExamScrollPositions;
}

export function getMaterialTimestampScore(item, fallbackIdx = 0) {
  if (!item) return 0;
  // Preserve original upload position even after content is updated (#23)
  if (typeof item._uploadTimestamp === 'number' && item._uploadTimestamp > 0) return item._uploadTimestamp;
  const rawCreated = item.CreatedAt || item.createdAt || item.UploadedDate || item.uploadedDate || item.CreatedDate || item.PostedDate || item.postedDate || '';
  if (rawCreated) {
    const t = new Date(rawCreated).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  // Check numeric timestamp embedded in MaterialID (e.g., MAT-1731000000000 or DEMO-...)
  const idStr = String(item.MaterialID || item.id || item.HomeworkID || item.AnnouncementID || '');
  const numMatch = idStr.match(/(\d{10,14})/);
  if (numMatch && numMatch[1]) {
    return parseInt(numMatch[1], 10);
  }
  const examDate = item.ExamDate || item.TargetDate || item.Date || '';
  if (examDate) {
    const dt = new Date(examDate).getTime();
    if (!isNaN(dt) && dt > 0) return dt + fallbackIdx;
  }
  return fallbackIdx;
}

export function sortMaterialsLatestFirst(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item, idx) => ({ item, idx, score: getMaterialTimestampScore(item, idx) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.idx - a.idx;
    })
    .map(entry => entry.item);
}

portalState.isLaptopMenuUserHidden = (() => {
  try { return sessionStorage.getItem('rp_laptop_menu_hidden') === '1'; } catch (_e) { return false; }
})();

export function updateMenuTriggerButtonState(isOpen) {
  const btn = document.getElementById('all-device-menu-btn');
  if (btn) {
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    btn.classList.toggle('menu-is-open', Boolean(isOpen));
  }
  if (window.innerWidth >= 1024 && isOpen && !isImmersiveNavLocked()) {
    document.body.classList.add('laptop-menu-docked');
  } else {
    document.body.classList.remove('laptop-menu-docked');
  }
}

export function isImmersiveNavLocked() {
  if (window.isCbtExamActive) return true;
  if (document.body.classList.contains('immersive-fullscreen-lock')) return true;
  if (document.body.classList.contains('cbt-exam-fullscreen-lock')) return true;
  if (document.body.classList.contains('rp-learning-practice-active')) return true;
  return false;
}

export function openAllDeviceNavMenu() {
  if (!isUserAuthenticated()) return;
  if (isImmersiveNavLocked()) return;
  const navTabs = document.getElementById('main-nav-tabs');
  const authTabsList = document.getElementById('menu-authenticated-tabs-list');
  const backdrop = document.getElementById('nav-menu-backdrop');
  if (!navTabs) return;
  const isDesktop = window.innerWidth >= 1024;
  // Always ensure the authenticated tab list itself is visible even if .menu-open was set externally
  if (authTabsList) authTabsList.style.setProperty('display', 'flex', 'important');
  navTabs.style.setProperty('display', 'flex', 'important');
  navTabs.style.setProperty('visibility', 'visible', 'important');
  navTabs.style.setProperty('pointer-events', 'auto', 'important');
  const alreadyOpen = navTabs.classList.contains('menu-open')
    && (!isDesktop || document.body.classList.contains('laptop-menu-docked'));
  if (!alreadyOpen) {
    document.body.classList.add('rp-authenticated');
    document.body.classList.remove('rp-unauthenticated');
    // Let CSS var(--rp-header-bottom) + bottom: 0 keep the drawer seamlessly flush with header & footer
    navTabs.style.removeProperty('top');
    navTabs.style.removeProperty('max-height');
    navTabs.style.removeProperty('bottom');
    navTabs.classList.add('menu-open');
    if (typeof window.__syncRpHeaderBottom === 'function') {
      requestAnimationFrame(() => window.__syncRpHeaderBottom());
    }
  }
  if (backdrop) {
    if (!isDesktop) backdrop.classList.add('show');
    else backdrop.classList.remove('show');
  }
  updateMenuTriggerButtonState(true);
}

export function toggleAllDeviceNavMenu(event) {
  if (event) event.stopPropagation();
  if (!portalState.currentUser) return;
  if (isImmersiveNavLocked()) {
    showToast('🔒 Navigation Is Locked When An Exam Or Practice Session Is In Progress! Exit Exam Mode First.');
    return;
  }
  const navTabs = document.getElementById('main-nav-tabs');
  if (!navTabs) return;
  const isOpen = navTabs.classList.contains('menu-open');
  if (isOpen) {
    closeAllDeviceNavMenu(true, true);
  } else {
    if (window.innerWidth >= 1024) {
      portalState.isLaptopMenuUserHidden = false;
      try { sessionStorage.setItem('rp_laptop_menu_hidden', '0'); } catch (_e) {}
    }
    openAllDeviceNavMenu();
    try { portalHooks.emit('afterNavMenuToggle'); } catch (_hk) {}
  }
}

export function closeAllDeviceNavMenu(forceHide = false, byUser = false) {
  if (byUser && window.innerWidth >= 1024) {
    portalState.isLaptopMenuUserHidden = true;
    try { sessionStorage.setItem('rp_laptop_menu_hidden', '1'); } catch (_e) {}
  }
  // On laptop (>= 1024px), keep menu shown unless forceHide is true, user hid it, or exam/fullscreen lock is active
  if (window.innerWidth >= 1024 && portalState.currentUser && !forceHide && !portalState.isLaptopMenuUserHidden && !isImmersiveNavLocked()) {
    openAllDeviceNavMenu();
    return;
  }
  const navTabs = document.getElementById('main-nav-tabs');
  const backdrop = document.getElementById('nav-menu-backdrop');
  if (navTabs) {
    navTabs.classList.remove('menu-open');
    navTabs.style.setProperty('display', 'none', 'important');
  }
  if (backdrop) backdrop.classList.remove('show');
  updateMenuTriggerButtonState(false);
}

// Menu viewport resize sync is consolidated into the single handler near syncAuthHeaderAndMenuVisibility()

export const carouselAutoTimers = {};

export const carouselPauseFlags = {};

export function scrollDashboardCarousel(carouselId, direction = 1) {
  const el = document.getElementById(carouselId);
  if (!el) return;
  const firstChild = el.firstElementChild;
  const step = firstChild ? (firstChild.getBoundingClientRect().width + 14) : 240;
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (direction > 0 && el.scrollLeft >= maxScroll - 10) {
    el.scrollTo({ left: 0, behavior: 'smooth' });
  } else if (direction < 0 && el.scrollLeft <= 10) {
    el.scrollTo({ left: maxScroll, behavior: 'smooth' });
  } else {
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  }
}

export function initDashboardAutoCarousels() {
  ['dashboard-stats-carousel', 'dashboard-leaderboard-carousel'].forEach((id, idx) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!el.dataset.carouselBound) {
      el.dataset.carouselBound = 'true';
      const pause = () => { carouselPauseFlags[id] = true; };
      const resume = () => { carouselPauseFlags[id] = false; };
      el.addEventListener('mouseenter', pause);
      el.addEventListener('mouseleave', resume);
      el.addEventListener('touchstart', pause, { passive: true });
      el.addEventListener('touchend', () => setTimeout(resume, 2200), { passive: true });
    }
    if (carouselAutoTimers[id]) clearInterval(carouselAutoTimers[id]);
    carouselAutoTimers[id] = setInterval(() => {
      if (document.hidden || !portalState.currentUser || portalState.activeTab !== 'dashboard' || carouselPauseFlags[id] || isImmersiveNavLocked()) return;
      const container = document.getElementById(id);
      if (!container || container.offsetParent === null) return;
      scrollDashboardCarousel(id, 1);
    }, idx === 0 ? 3200 : 3800);
  });
}

export function updateActiveTabHeaderBadge(tabName) {
  const meta = TAB_DISPLAY_META[tabName] || { icon: 'fa-solid fa-layer-group', label: tabName.toUpperCase() };
  const labelEl = document.getElementById('active-tab-header-label');
  const badgeEl = document.getElementById('active-tab-header-badge');
  if (labelEl) {
    labelEl.innerHTML = `<i class="${meta.icon}" style="margin-right:4px;"></i> ${meta.label}`;
  }
  if (badgeEl && portalState.currentUser) {
    badgeEl.style.display = 'inline-flex';
  }
}

window.currentActiveViewName = 'dashboard';

export const MAINTENANCE_STORAGE_KEY = 'rp_skill_maintenance_config_v1';

export const ALL_STUDENT_PORTAL_TABS = ['auth', ...CORE_STUDENT_PORTAL_TABS];

export function getAllowedStudentPortalTabsForUser(userObj) {
  if (!userObj) return ALL_STUDENT_PORTAL_TABS.slice();
  const roleStr = String(userObj.role || userObj.Role || 'user').toLowerCase().trim();
  if (roleStr === 'superadmin' || roleStr === 'admin') return ALL_STUDENT_PORTAL_TABS.slice();
  // Check if Superadmin explicitly set a custom per-user tab restriction (not ALL / empty / placeholder).
  // Partial paid-batch users (e.g., CBT-only) WITHOUT an explicit admin tab restriction keep tabs navigable
  // so they can access Free / RP-Trail materials in other tabs for 1 attempt (reattempts & paid content remain locked).
  const explicitRaw =
    userObj.studentTabPermissions ??
    userObj.StudentTabPermissions ??
    userObj.tabPermissions ??
    userObj.preferences?.studentTabPermissions ??
    userObj.preferences?.tabPermissions ??
    '';
  const junkTokens = new Set(['', '-', 'null', 'undefined', 'none', '[]', '{}', 'n/a']);
  const explicitList = (Array.isArray(explicitRaw)
    ? explicitRaw.map(s => String(s || '').trim().toLowerCase())
    : String(explicitRaw || '').split(/[,;|]+/).map(s => s.trim().toLowerCase())
  ).filter(s => !junkTokens.has(s));
  const hasExplicitTabLock = explicitList.length > 0 && !explicitList.includes('all') && !explicitList.includes('*') && !explicitList.includes('all_tabs');
  if (!hasExplicitTabLock) {
    return ALL_STUDENT_PORTAL_TABS.slice();
  }
  const resolved = resolveAllowedStudentPortalTabs(userObj, ALL_STUDENT_PORTAL_TABS);
  return Array.isArray(resolved) && resolved.length > 0 ? resolved : ALL_STUDENT_PORTAL_TABS.slice();
}

export function isStudentPortalTabAllowedForCurrentUser(tabName) {
  const norm = String(tabName || '').toLowerCase().trim();
  if (
    !norm ||
    norm === 'dashboard' ||
    norm === 'profile' ||
    norm === 'buy-plans' ||
    norm === 'books' ||
    norm === 'weak-vault' ||
    norm === 'cbt-revision' ||
    norm === 'learningtyping' ||
    norm === 'admin' ||
    norm === 'analytics'
  ) return true;
  if (!portalState.currentUser) return true;
  const monitorsMap = portalState.globalData?.batchMonitors || portalState.adminData?.batchMonitors || null;
  if ((norm === 'batchhub' || norm === 'attendance-matrix' || norm === 'batch-leaderboard') && isUserBatchMonitor(portalState.currentUser, monitorsMap)) {
    return true;
  }
  const allowed = getAllowedStudentPortalTabsForUser(portalState.currentUser);
  return allowed.includes(norm);
}

export function applyStudentPortalTabPermissions() {
  if (!portalState.currentUser) return;
  try {
    const authTabsList = document.getElementById('menu-authenticated-tabs-list');
    if (authTabsList) authTabsList.style.setProperty('display', 'flex', 'important');
    const roleStr = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase().trim();
    const isAdminOrSuper = roleStr === 'admin' || roleStr === 'superadmin';
    const monitorsMap = portalState.globalData?.batchMonitors || portalState.adminData?.batchMonitors || null;
    const isMonitor = isUserBatchMonitor(portalState.currentUser, monitorsMap);
    const allowed = new Set(getAllowedStudentPortalTabsForUser(portalState.currentUser));
    // Core navigation tabs must never disappear from the menu
    ['dashboard', 'profile', 'buy-plans'].forEach(t => allowed.add(t));
    if (isMonitor) {
      ['batchhub', 'attendance-matrix', 'batch-leaderboard'].forEach(t => allowed.add(t));
    }

    const navBtns = Array.from(document.querySelectorAll('#menu-authenticated-tabs-list .nav-tab-btn'));
    let visibleCount = 0;
    navBtns.forEach(btn => {
      const t = String(btn.getAttribute('data-tab') || '').toLowerCase().trim();
      if (!t || t === 'admin' || t === 'analytics') {
        if (t === 'admin' && isAdminOrSuper) visibleCount++;
        return;
      }
      const isAllowed = allowed.has(t);
      btn.style.display = isAllowed ? 'flex' : 'none';
      const parentLi = btn.closest('li');
      if (parentLi) parentLi.style.display = isAllowed ? '' : 'none';
      if (isAllowed) visibleCount++;
    });

    // Fail-open safety: never leave the user with an empty menu
    if (visibleCount < 1 && navBtns.length > 0) {
      navBtns.forEach(btn => {
        const t = String(btn.getAttribute('data-tab') || '').toLowerCase().trim();
        if (t === 'admin' || t === 'analytics') return;
        btn.style.display = 'flex';
        const parentLi = btn.closest('li');
        if (parentLi) parentLi.style.display = '';
      });
    }

    // Hide empty category dividers whose section has zero visible tab buttons
    if (authTabsList) {
      const children = Array.from(authTabsList.children);
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        if (!el.classList || !el.classList.contains('nav-category-divider')) continue;
        if (el.id === 'admin-nav-category-divider') {
          el.style.display = isAdminOrSuper ? 'flex' : 'none';
          continue;
        }
        let hasVisibleInSection = false;
        for (let j = i + 1; j < children.length; j++) {
          const next = children[j];
          if (next.classList && next.classList.contains('nav-category-divider')) break;
          if (next.style.display !== 'none' && next.querySelector('.nav-tab-btn')) {
            hasVisibleInSection = true;
            break;
          }
        }
        el.style.display = hasVisibleInSection ? 'flex' : 'none';
      }
    }
  } catch (permErr) {
    console.warn('[RP Skill] applyStudentPortalTabPermissions fail-safe:', permErr);
    document.querySelectorAll('#menu-authenticated-tabs-list .nav-tab-btn').forEach(btn => {
      const t = String(btn.getAttribute('data-tab') || '').toLowerCase().trim();
      if (t === 'admin' || t === 'analytics') return;
      btn.style.display = 'flex';
      const parentLi = btn.closest('li');
      if (parentLi) parentLi.style.display = '';
    });
  }
}

export function evaluateMaintenanceWindowClient(cfg, nowMs = Date.now()) {
  const c = cfg || {};
  const manualEnabled = parseBooleanFlag(c.manualEnabled !== undefined ? c.manualEnabled : c.enabled);
  const startRaw = String(c.scheduledStart || '').trim();
  const endRaw = String(c.scheduledEnd || '').trim();
  const startMs = startRaw ? Date.parse(startRaw) : NaN;
  const endMs = endRaw ? Date.parse(endRaw) : NaN;
  const hasStart = !isNaN(startMs);
  const hasEnd = !isNaN(endMs);

  if (hasStart && hasEnd) {
    if (nowMs >= startMs && nowMs <= endMs) return { active: true, state: 'scheduled_active', startMs, endMs };
    if (nowMs < startMs) return { active: manualEnabled, state: manualEnabled ? 'manual_active' : 'scheduled_upcoming', startMs, endMs };
    return { active: false, state: 'scheduled_expired', startMs, endMs };
  }
  if (hasStart) {
    if (nowMs >= startMs) return { active: true, state: 'scheduled_active', startMs, endMs: null };
    return { active: manualEnabled, state: manualEnabled ? 'manual_active' : 'scheduled_upcoming', startMs, endMs: null };
  }
  if (hasEnd) {
    if (nowMs > endMs) return { active: false, state: 'scheduled_expired', startMs: null, endMs };
    return { active: manualEnabled, state: manualEnabled ? 'manual_active' : 'inactive', startMs: null, endMs };
  }
  return { active: manualEnabled, state: manualEnabled ? 'manual_active' : 'inactive', startMs: null, endMs: null };
}

export function getMaintenanceConfig() {
  let baseCfg = readMemoizedJsonStorage(MAINTENANCE_STORAGE_KEY, null);
  if (!baseCfg || typeof baseCfg !== 'object') {
    baseCfg = (portalState.globalData && portalState.globalData.maintenance && typeof portalState.globalData.maintenance === 'object')
      ? portalState.globalData.maintenance
      : null;
  }
  const normalized = {
    manualEnabled: parseBooleanFlag(baseCfg && (baseCfg.manualEnabled !== undefined ? baseCfg.manualEnabled : baseCfg.enabled)),
    mode: (baseCfg && baseCfg.mode) || 'full_site',
    message: (baseCfg && baseCfg.message) || '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!',
    workingTabs: (baseCfg && Array.isArray(baseCfg.workingTabs)) ? baseCfg.workingTabs : ['dashboard'],
    maintenanceTabs: (baseCfg && Array.isArray(baseCfg.maintenanceTabs)) ? baseCfg.maintenanceTabs : [],
    scheduledStart: (baseCfg && baseCfg.scheduledStart) ? String(baseCfg.scheduledStart).trim() : '',
    scheduledEnd: (baseCfg && baseCfg.scheduledEnd) ? String(baseCfg.scheduledEnd).trim() : ''
  };
  const win = evaluateMaintenanceWindowClient(normalized);
  normalized.enabled = win.active;
  normalized.windowState = win.state;
  return normalized;
}

window._adminMaintenancePreviewMode = false;

window._adminMaintenancePreviewDraft = null;

window.toggleAdminMaintenancePreview = function (enablePreview, previewTabName) {
  const roleStr = String((portalState.currentUser && portalState.currentUser.role) || 'user').toLowerCase();
  if (roleStr !== 'admin' && roleStr !== 'superadmin') return;
  window._adminMaintenancePreviewMode = Boolean(enablePreview);
  if (window._adminMaintenancePreviewMode) {
    const modeSel = document.getElementById('maint-mode-select');
    const msgIn = document.getElementById('maint-message-input');
    const startIn = document.getElementById('maint-scheduled-start');
    const endIn = document.getElementById('maint-scheduled-end');
    const baseCfg = getMaintenanceConfig();
    window._adminMaintenancePreviewDraft = {
      ...baseCfg,
      enabled: true,
      mode: (modeSel && modeSel.value) ? modeSel.value : baseCfg.mode,
      message: (msgIn && msgIn.value.trim()) ? msgIn.value.trim() : baseCfg.message,
      scheduledStart: (startIn && startIn.value) ? startIn.value.trim() : baseCfg.scheduledStart,
      scheduledEnd: (endIn && endIn.value) ? endIn.value.trim() : baseCfg.scheduledEnd
    };
    const targetTab = previewTabName || 'dashboard';
    document.querySelectorAll('.app-view').forEach(v => {
      v.style.display = 'none';
      v.classList.remove('active-view');
    });
    const maintView = ensureMaintenanceViewExists();
    renderMaintenanceScreenForTab(targetTab, true);
    maintView.style.display = 'block';
    maintView.classList.add('active-view');
    if (typeof showToast === 'function') {
      showToast('👀 Viewing Student Maintenance Preview — Click "Exit Preview" Anytime To Return To Admin Panel.');
    }
  } else {
    window._adminMaintenancePreviewDraft = null;
    navigateTo('admin');
    if (typeof switchAdminTab === 'function') {
      switchAdminTab('banner', null);
    }
  }
};

export function saveMaintenanceConfigToStorage(cfg, updateUI = true) {
  try {
    localStorage.setItem(MAINTENANCE_STORAGE_KEY, JSON.stringify(cfg));
  } catch (e) {}
  if (portalState.globalData) portalState.globalData.maintenance = cfg;
  if (portalState.adminData) portalState.adminData.maintenance = cfg;
  if (updateUI) {
    updateNavTabsMaintenanceBadges();
    renderPromoBanner();
  }
  if (typeof window.applyAuthPageMaintenanceUI === 'function') {
    window.applyAuthPageMaintenanceUI();
  }
}

export function isTabUnderMaintenance(tabName) {
  const normTab = String(tabName || '').toLowerCase().trim();
  if (normTab === 'admin' || normTab === 'analytics') return false;
  const cfg = getMaintenanceConfig();
  if (!cfg || !cfg.enabled) return false;
  if (cfg.mode === 'full_site') {
    return true;
  }
  if (cfg.mode === 'only_selected_tabs_work') {
    const working = (cfg.workingTabs || []).map(t => String(t).toLowerCase().trim());
    return !working.includes(normTab);
  }
  if (cfg.mode === 'selected_tabs_under_maintenance') {
    const blocked = (cfg.maintenanceTabs || []).map(t => String(t).toLowerCase().trim());
    return blocked.includes(normTab);
  }
  return false;
}

export function getWorkingTabsUnderMaintenance() {
  const cfg = getMaintenanceConfig();
  if (!cfg || !cfg.enabled) return ALL_STUDENT_PORTAL_TABS;
  return ALL_STUDENT_PORTAL_TABS.filter(t => !isTabUnderMaintenance(t));
}

let _lastMaintNavBadgesSig = '';
export function updateNavTabsMaintenanceBadges() {
  const cfg = getMaintenanceConfig();
  const sig = `${cfg.enabled ? 1 : 0}|${Array.isArray(cfg.disabledTabs) ? cfg.disabledTabs.join(',') : ''}|${Object.keys(cfg.tabMessages || {}).join(',')}`;
  if (sig === _lastMaintNavBadgesSig && document.querySelectorAll('.nav-tab-btn').length === Number(window._lastMaintNavBtnCount || -1)) {
    return;
  }
  const btns = document.querySelectorAll('.nav-tab-btn');
  _lastMaintNavBadgesSig = sig;
  window._lastMaintNavBtnCount = btns.length;
  btns.forEach(btn => {
    const tab = btn.getAttribute('data-tab');
    if (!tab || tab === 'admin' || tab === 'analytics') return;
    let badge = btn.querySelector('.maint-nav-pill');
    const blocked = cfg.enabled && isTabUnderMaintenance(tab);
    if (blocked) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'maint-nav-pill';
        badge.style.cssText = 'margin-left:auto; background:#f59e0b; color:#fff; font-size:9px; font-weight:800; padding:1px 6px; border-radius:999px;';
        badge.innerText = '🛠️ MAINT';
        btn.appendChild(badge);
      }
    } else if (badge) {
      badge.remove();
    }
  });
}

export function ensureMaintenanceViewExists() {
  let maintView = document.getElementById('view-maintenance');
  if (!maintView) {
    const mainEl = document.querySelector('main') || document.getElementById('view-dashboard')?.parentElement || document.body;
    maintView = document.createElement('section');
    maintView.id = 'view-maintenance';
    maintView.className = 'app-view';
    maintView.style.display = 'none';
    mainEl.appendChild(maintView);
  }
  return maintView;
}

export function renderMaintenanceScreenForTab(blockedTabName, isAdminPreview = false) {
  const maintView = ensureMaintenanceViewExists();
  const cfg = (isAdminPreview && window._adminMaintenancePreviewDraft) ? window._adminMaintenancePreviewDraft : getMaintenanceConfig();
  const tabMeta = TAB_DISPLAY_META[blockedTabName] || { icon: 'fa-solid fa-screwdriver-wrench', label: String(blockedTabName || 'PORTAL').toUpperCase() };
  const workingTabs = getWorkingTabsUnderMaintenance();
  const isFullSite = cfg.mode === 'full_site' || workingTabs.length === 0;

  const workingButtonsHtml = workingTabs.length > 0 && !isFullSite
    ? `
      <div style="margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--border); width: 100%;">
        <div style="font-size: 12px; font-weight: 800; color: #16a34a; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 10px;">
          <i class="fa-solid fa-circle-check"></i> Available Working Tabs You Can Use Right Now:
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap; justify-content: center;">
          ${workingTabs.map(t => {
            const m = TAB_DISPLAY_META[t] || { icon: 'fa-solid fa-layer-group', label: t };
            return `<button type="button" class="btn btn-primary" style="display:inline-flex; align-items:center; gap:8px; padding:10px 18px; font-weight:800;" onclick="${isAdminPreview ? `window.toggleAdminMaintenancePreview(false)` : `navigateTo('${t}')`}">
              <i class="${m.icon}"></i> Open ${m.label}
            </button>`;
          }).join('')}
        </div>
      </div>
    `
    : '';

  const safeMaintMsg = typeof window.escapeHtml === 'function'
    ? window.escapeHtml(cfg.message || '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!')
    : String(cfg.message || '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!');

  const scheduleMetaHtml = (cfg.scheduledStart || cfg.scheduledEnd)
    ? `<div style="margin: 12px auto 0 auto; display: inline-flex; gap: 10px; flex-wrap: wrap; justify-content: center; font-size: 12px; font-weight: 700; color: var(--text-muted); padding: 6px 12px; border-radius: 8px; background: var(--background); border: 1px solid var(--border);">
        ${cfg.scheduledStart ? `<span><i class="fa-regular fa-clock"></i> Start: ${escapeHtml(String(cfg.scheduledStart).replace('T', ' '))}</span>` : ''}
        ${cfg.scheduledEnd ? `<span><i class="fa-regular fa-circle-check"></i> Expected End: ${escapeHtml(String(cfg.scheduledEnd).replace('T', ' '))}</span>` : ''}
      </div>`
    : '';

  const adminPreviewBannerHtml = isAdminPreview
    ? `<div id="admin-maintenance-preview-top-bar" style="max-width: 720px; margin: 16px auto -18px auto; padding: 12px 16px; border-radius: 12px; background: linear-gradient(135deg, #1d4ed8, #2563eb); color: #ffffff; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; box-shadow: 0 8px 20px rgba(37,99,235,0.28);">
        <span style="font-size: 13px; font-weight: 800;"><i class="fa-solid fa-eye"></i> Role-Based Admin Preview Mode — Viewing Student Maintenance Screen</span>
        <button type="button" id="btn-exit-admin-maint-preview" class="btn btn-sm" style="background: #ffffff; color: #1d4ed8; font-weight: 800; border: none;" onclick="window.toggleAdminMaintenancePreview(false)">
          <i class="fa-solid fa-arrow-left"></i> Exit Preview &amp; Return to Admin Panel
        </button>
      </div>`
    : '';

  maintView.innerHTML = `
    ${adminPreviewBannerHtml}
    <div class="card" style="max-width: 720px; margin: 36px auto; padding: 36px 28px; text-align: center; border-top: 5px solid #f59e0b; box-shadow: 0 12px 32px var(--shadow);">
      <div style="width: 72px; height: 72px; border-radius: 50%; background: rgba(245, 158, 11, 0.14); color: #d97706; display: inline-flex; align-items: center; justify-content: center; font-size: 32px; margin-bottom: 16px;">
        <i class="fa-solid fa-screwdriver-wrench"></i>
      </div>
      <div style="display: inline-flex; align-items: center; gap: 6px; background: rgba(245, 158, 11, 0.16); color: #b45309; padding: 4px 14px; border-radius: 999px; font-size: 11.5px; font-weight: 800; margin-bottom: 10px;">
        <i class="fa-solid fa-triangle-exclamation"></i> ${isFullSite ? 'SITE UNDER SCHEDULED MAINTENANCE' : `TAB UNDER MAINTENANCE: ${tabMeta.label.toUpperCase()}`}
      </div>
      <h2 style="margin: 0 0 12px 0; color: var(--secondary); font-size: 24px; font-weight: 800;">
        ${isFullSite ? 'We Will Be Back Shortly!' : `${tabMeta.label} is Currently Under Maintenance`}
      </h2>
      <div style="background: var(--background); border: 1px solid var(--border); border-left: 4px solid #f59e0b; padding: 16px 20px; border-radius: 10px; font-size: 14.5px; line-height: 1.65; color: var(--text); max-width: 600px; margin: 0 auto; white-space: pre-wrap;">${safeMaintMsg}</div>
      ${scheduleMetaHtml}
      ${workingButtonsHtml}
      <div style="margin-top: 22px; padding-top: 16px; border-top: 1px dashed var(--border); display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
        ${isAdminPreview
          ? `<button type="button" class="btn btn-primary" style="display:inline-flex; align-items:center; gap:8px; padding:9px 18px; font-weight:700;" onclick="window.toggleAdminMaintenancePreview(false)">
              <i class="fa-solid fa-shield-halved"></i> Return to Admin Maintenance Settings
            </button>`
          : `<button type="button" class="btn btn-secondary" style="display:inline-flex; align-items:center; gap:8px; padding:9px 18px; font-weight:700;" onclick="openAdminLoginFromMaintenance()">
              <i class="fa-solid fa-right-to-bracket"></i> Admin / Staff Login
            </button>`
        }
      </div>
    </div>
  `;
}

window.applyAuthPageMaintenanceUI = function() {
  const banner = document.getElementById('auth-maintenance-banner');
  const msgEl = document.getElementById('auth-maintenance-banner-msg');
  const signupBtn = document.getElementById('btn-show-signup');
  const cfg = getMaintenanceConfig();
  const authMaintActive = Boolean(cfg && cfg.enabled && (cfg.mode === 'full_site' || isTabUnderMaintenance('auth')));
  if (banner) {
    banner.style.display = authMaintActive ? 'block' : 'none';
  }
  if (msgEl && authMaintActive) {
    msgEl.textContent = cfg.message || '🚧 Our Portal Is Currently Undergoing Scheduled Maintenance And Upgrades. Please Check Back Shortly!';
  }
  if (signupBtn) {
    signupBtn.disabled = authMaintActive;
    signupBtn.style.opacity = authMaintActive ? '0.45' : '';
    signupBtn.title = authMaintActive ? 'New Registrations Are Paused During Maintenance Mode' : '';
  }
  if (authMaintActive && typeof switchAuthTab === 'function') {
    const signupForm = document.getElementById('form-signup');
    if (signupForm && signupForm.style.display !== 'none') {
      switchAuthTab('login');
    }
  }
};

window.openAdminLoginFromMaintenance = function() {
  try {
    portalState.currentUser = null;
    window.__adminSessionPasswordCache = {};
    if (typeof window.clearPortalUserStorage === 'function') window.clearPortalUserStorage(); else try { localStorage.removeItem('steno_user'); } catch (_rm) {}
    localStorage.removeItem('rp_admin_saved_passwords_v1');
  } catch (e) {}
  document.body.classList.remove('rp-authenticated');
  document.body.classList.add('rp-unauthenticated');
  document.querySelectorAll('.app-view').forEach(v => {
    v.style.display = 'none';
    v.classList.remove('active-view');
  });
  const authView = document.getElementById('view-auth');
  if (authView) {
    authView.classList.remove('hidden');
    authView.style.display = 'block';
    authView.classList.add('active-view');
  }
  const navTabs = document.getElementById('main-nav-tabs');
  if (navTabs) navTabs.style.display = 'none';
  if (typeof switchAuthTab === 'function') switchAuthTab('login');
  if (typeof window.applyAuthPageMaintenanceUI === 'function') window.applyAuthPageMaintenanceUI();
  const idInput = document.getElementById('login-identifier');
  if (idInput) setTimeout(() => { try { idInput.focus(); } catch (e) {} }, 60);
  if (typeof showToast === 'function') {
    showToast('Only Officials Can Sign In To Manage Maintenance Mode.');
  }
};

onDomReady(() => {
  if (typeof window.applyAuthPageMaintenanceUI === 'function') {
    window.applyAuthPageMaintenanceUI();
  }
});

export function navigateTo(tabName, pushHistory = true, fromMenu = false, _bypassUnsavedGuard = false) {
  try { const _navGuard = { blocked: false, tabName }; portalHooks.emit('beforeNavigate', _navGuard); if (_navGuard.blocked) return; } catch (_hk) {}

  if (!_bypassUnsavedGuard && portalState.currentUser && typeof window.confirmDiscardUnsavedChanges === 'function') {
    const curTab = portalState.activeTab;
    const isLeavingTab = Boolean(curTab && tabName !== curTab && !(curTab === 'profile' && (tabName === 'fee-payment-history' || tabName === 'buy-plans')));
    const isReopeningSameFormFromMenu = Boolean(fromMenu && curTab === tabName);
    if (isLeavingTab || isReopeningSameFormFromMenu) {
      const canProceed = window.confirmDiscardUnsavedChanges(null, () => {
        navigateTo(tabName, pushHistory, fromMenu, true);
      });
      if (!canProceed) return;
    }
  }

  if (!isUserAuthenticated()) {
    renderAuthView();
    switchAuthTab('login');
    return;
  }

  if (tabName === 'fee-payment-history') {
    navigateTo('profile', pushHistory, fromMenu, true);
    if (typeof window.switchProfileSubtab === 'function') window.switchProfileSubtab('history');
    return;
  }
  if (tabName === 'buy-plans') {
    navigateTo('profile', pushHistory, fromMenu, true);
    if (typeof window.switchProfileSubtab === 'function') window.switchProfileSubtab('buy-plans');
    return;
  }

  if (tabName === 'history') tabName = 'test';
  else if (tabName === 'docs') tabName = 'dashboard';
  else if (tabName === 'learning') tabName = 'learningtyping';
  else if (tabName === 'typing') tabName = 'typingtest';
  else if (tabName === 'help') tabName = 'feedback';

  // Centralized RBAC Route Guard (single source of truth across superadmin, admin, member, user)
  const __navRoleGuardStr = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase().trim();
  const __navIsAuthorizedAdmin = isAdminOrAboveUser(portalState.currentUser);
  const __routeGuard = canUserAccessRouteTab(portalState.currentUser, tabName === 'analytics' ? 'admin' : tabName);
  if (((tabName === 'admin' || tabName === 'analytics') && !__navIsAuthorizedAdmin) || (!__routeGuard.allowed && tabName !== 'analytics' && tabName !== 'weak-vault' && tabName !== 'cbt-revision')) {
    showToast(`🔒 Access Denied: ${__routeGuard.reason || 'Admin Panel Is Restricted To Authorized Officials Only.'}`);
    if (typeof logPortalAction === 'function') {
      logPortalAction('ADMIN_ACCESS_BLOCKED', `Blocked unauthorized attempt by role "${__navRoleGuardStr}" to open ${tabName}`);
    }
    if (window.innerWidth < 1024 && typeof closeAllDeviceNavMenu === 'function') closeAllDeviceNavMenu(true);
    if (portalState.activeTab !== 'dashboard') navigateTo('dashboard', false, fromMenu);
    return;
  }

  // Enforce per-user Tab Access permissions across all 11 Student Portal Tabs
  if (!isStudentPortalTabAllowedForCurrentUser(tabName)) {
    showToast(`🔒 Access Restricted: Your Account Does Not Currently Have Permission To Access "${TAB_DISPLAY_META[tabName]?.label || tabName}".`);
    if (portalState.activeTab !== 'dashboard') navigateTo('dashboard', pushHistory, fromMenu);
    return;
  }

  // 👉 Requirement #1: If an existing user has NOT verified their email yet, allow Dashboard & Profile (so they can verify) and block other tabs
  if (!isUserEmailAlreadyVerified(portalState.currentUser) && tabName !== 'dashboard' && tabName !== 'profile') {
    showToast('🔒 Email Verification Required: Please Verify Your Email ID From Profile Section First.');
    logPortalAction('UNVERIFIED_EMAIL_TAB_BLOCKED', `Blocked navigation to ${tabName} because email (${portalState.currentUser.email || '-'}) is not verified yet`);
    if (window.innerWidth < 1024) closeAllDeviceNavMenu(true);
    if (portalState.activeTab !== 'dashboard') {
      navigateTo('dashboard', pushHistory, fromMenu);
    } else {
      syncUnverifiedEmailPortalLockUI(true);
    }
    return;
  }

  // Requirement #7: Strict CBT Tab Switch Lock
  if (window.isCbtExamActive && tabName !== 'cbttest') {
    showToast('🔒 Switch Tab Is Not Allowed During Exam! Please Submit Or Exit Exam First.');
    logPortalAction('CBT_TAB_SWITCH_BLOCKED', `Blocked attempt to switch to ${tabName} during active CBT exam`);
    if (window.innerWidth < 1024) closeAllDeviceNavMenu(true);
    return;
  }

  // On mobile/tablet (< 1024px) close menu drawer after selection; on laptop (>= 1024px) keep menu visible unless user hid it
  if (window.innerWidth < 1024) {
    closeAllDeviceNavMenu(true);
  } else if (!portalState.isLaptopMenuUserHidden) {
    openAllDeviceNavMenu();
  }

  if (tabName === 'analytics') {
    navigateTo('admin', pushHistory, fromMenu, true);
    const openAnalyticsSubtab = () => {
      const analyticsSubBtn = document.querySelector('#admin-main-subtab-bar .subtab-btn[data-admin-subtab="analytics"]');
      const fallbackSubBtn = document.querySelector('#admin-main-subtab-bar .subtab-btn[data-admin-subtab="leaderboard"]');
      if (typeof switchAdminTab === 'function') {
        switchAdminTab(analyticsSubBtn ? 'analytics' : 'leaderboard', analyticsSubBtn || fallbackSubBtn || null, true);
      }
    };
    if (isAdminViewMounted()) {
      openAnalyticsSubtab();
    } else if (typeof ensureAdminViewMounted === 'function') {
      ensureAdminViewMounted().then((mounted) => {
        if (mounted && portalState.activeTab === 'admin') openAnalyticsSubtab();
      });
    }
    return;
  }

  updateNavTabsMaintenanceBadges();

  const roleStr = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase().trim();
  const isAdminOrSuper = (roleStr === 'admin' || roleStr === 'superadmin');
  const isBlockedForStudent = isTabUnderMaintenance(tabName);

  const previousTab = portalState.activeTab;
  const shouldResetViewState = (previousTab !== tabName) || Boolean(fromMenu);

  portalState.activeTab = tabName;
  window.currentActiveViewName = tabName;
  try {
    sessionStorage.setItem("rp_skill_last_active_tab", tabName);
    localStorage.removeItem("rp_skill_last_active_tab");
  } catch (e) {}
  if (pushHistory) {
    history.pushState({ tab: tabName }, "", `#${tabName}`);
  } else if (!window.location.hash || window.location.hash.replace("#", "") !== tabName) {
    history.replaceState({ tab: tabName }, "", `#${tabName}`);
  }

  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    const isTarget = btn.getAttribute('data-tab') === tabName;
    btn.classList.toggle('active', isTarget);
  });

  updateActiveTabHeaderBadge(tabName);

  // Cleanly reset previous transient UI state (open viewers, filters, wizard steps, results, forms) when switching tabs
  if (shouldResetViewState) {
    resetTransientViewStateOnTabSwitch(previousTab, tabName);
  }

  const targetView = document.getElementById(`view-${tabName}`);
  document.querySelectorAll('.app-view').forEach(view => {
    if (view !== targetView && (view.classList.contains('active-view') || view.style.display !== 'none')) {
      view.style.display = 'none';
      view.classList.remove('active-view');
    }
  });

  // Requirement #1: If tab/site is under maintenance and user is not Admin/Superadmin, show custom Maintenance View (or auto-redirect to first working tab if initial load)
  if (isBlockedForStudent && !isAdminOrSuper) {
    const maintView = ensureMaintenanceViewExists();
    renderMaintenanceScreenForTab(tabName);
    maintView.style.display = 'block';
    maintView.classList.add('active-view');
    return;
  }
  
  if (targetView) {
    targetView.style.display = 'block';
    targetView.classList.add('active-view');
    targetView.classList.add('rp-view-enter');
    // Show non-blocking admin preview notice if Admin is viewing a tab that is under maintenance for students
    let adminMaintNotice = targetView.querySelector('.admin-maint-preview-banner');
    if (isBlockedForStudent && isAdminOrSuper) {
      if (!adminMaintNotice) {
        adminMaintNotice = document.createElement('div');
        adminMaintNotice.className = 'admin-maint-preview-banner';
        adminMaintNotice.style.cssText = 'margin-bottom:12px; padding:10px 14px; border-radius:8px; background:rgba(245,158,11,0.14); border:1px solid #f59e0b; color:#b45309; font-size:12.5px; font-weight:700; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;';
        targetView.prepend(adminMaintNotice);
      }
      const cfg = getMaintenanceConfig();
      const safeMaintMsg = typeof escapeHtml === 'function' ? escapeHtml(cfg.message || '') : String(cfg.message || '').replace(/[&<>"']/g, '');
      adminMaintNotice.innerHTML = `<span><i class="fa-solid fa-screwdriver-wrench"></i> <strong>Admin Preview Mode:</strong> This tab is currently <strong>Under Maintenance</strong> for regular users. Custom Message: <em>"${safeMaintMsg}"</em></span> <button type="button" class="btn btn-sm btn-secondary" onclick="navigateTo('admin'); switchAdminTab('banner', null);">Manage Maintenance</button>`;
    } else if (adminMaintNotice) {
      adminMaintNotice.remove();
    }
  } else {
    // Anti-white/black-screen fallback: if a requested view container is missing, fall back safely
    const fallbackEl = document.getElementById(isUserAuthenticated() ? 'view-dashboard' : 'view-auth');
    if (fallbackEl) {
      fallbackEl.style.display = isUserAuthenticated() ? 'block' : 'flex';
      fallbackEl.classList.add('active-view');
    }
  }

  try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) {}

  // Zero-delay non-blocking tab switch — paint switched view immediately with no artificial loader overlay
  if (tabName === 'pdf' || tabName === 'books' || tabName === 'pitman') {
    const _isLowDataNav = (() => {
      try {
        const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
        if (!conn) return false;
        const eff = String(conn.effectiveType || '').toLowerCase();
        return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
      } catch (_cErr) {
        return false;
      }
    })();
    if (!_isLowDataNav) prewarmPdfJs();
  }
  const navSwitchToken = (window._activeNavSwitchToken = (window._activeNavSwitchToken || 0) + 1);
  requestAnimationFrame(() => {
    if (window._activeNavSwitchToken !== navSwitchToken) return;
    logPortalAction('TAB_SWITCH', `Navigated to tab via Menu: ${TAB_DISPLAY_META[tabName]?.label || tabName}`);

    if (tabName === 'dashboard') {
      renderDashboardUI();
      initDashboardAutoCarousels();
      if (typeof renderLiveTestsEverywhere === 'function') renderLiveTestsEverywhere();
      syncPortalDataInBackground();
    } else if (tabName === 'livetests') {
      if (typeof renderDedicatedLiveTestsTab === 'function') renderDedicatedLiveTestsTab();
      syncPortalDataInBackground();
    } else if (tabName === 'videocourse') {
      loadMaterials('videocourse', true);
    } else if (tabName === 'words') {
      loadMaterials('word', true);
    } else if (tabName === 'pdf') {
      loadMaterials('pdf', true);
    } else if (tabName === 'audio') {
      loadMaterials('audio', true);
    } else if (tabName === 'pitman') {
      loadMaterials('pitman', true);
    } else if (tabName === 'learningtyping') {
      if (typeof initLearningTypingTutor === 'function') initLearningTypingTutor();
      if (typeof switchLearningTypingSection === 'function') switchLearningTypingSection('none', null);
      loadMaterials('learningtyping', true);
    } else if (tabName === 'typingtest') {
      loadMaterials('typingtest', true);
    } else if (tabName === 'cbttest') {
      loadMaterials('cbttest', true);
    } else if (tabName === 'test') {
      renderTestHistoryTable();
      loadTestHistory(true);
    } else if (tabName === 'profile') {
      if (typeof syncProfileTabUI === 'function') syncProfileTabUI();
      if (typeof window.renderProfileFeesSection === 'function') window.renderProfileFeesSection(false);
      syncPortalDataInBackground(false);
    } else if (tabName === 'buy-plans') {
      if (typeof window.refreshBuyPlansView === 'function') window.refreshBuyPlansView(false);
    } else if (tabName === 'books') {
      if (typeof window.loadAndRenderBookStore === 'function') window.loadAndRenderBookStore(false);
    } else if (tabName === 'feedback') {
      if (typeof ensureHelpDeskFeedbackFormVisible === 'function') ensureHelpDeskFeedbackFormVisible();
      if (typeof renderHelpAdminContacts === 'function') renderHelpAdminContacts(true);
      loadUserFeedback();
    } else if (tabName === 'admin') {
      const renderMountedAdminNow = (skipLoad = false) => {
        if (typeof applyAdminTabPermissions === 'function') applyAdminTabPermissions();
        const activeSubBtn = document.querySelector('#admin-main-subtab-bar .subtab-btn.active');
        const activeSubKey = activeSubBtn?.getAttribute('data-admin-subtab') || 'content';
        try {
          if (activeSubKey === 'content') {
            renderAdminMaterialsTable();
            adjustAdminUploadForm();
          } else if (typeof window.triggerAdminRenderer === 'function') {
            window.triggerAdminRenderer(activeSubKey);
          } else if (activeSubKey === 'users') {
            renderAdminUsers();
          } else if (activeSubKey === 'fees' && typeof window.renderAdminFeesManager === 'function') {
            const needsFeesFetch = !portalState.adminData?.feeConfig || !Array.isArray(portalState.adminData?.feeLedger);
            window.renderAdminFeesManager(needsFeesFetch);
          }
        } catch (e) {}
        if (!skipLoad) loadAdminData(true);
      };
      if (isAdminViewMounted()) {
        renderMountedAdminNow(false);
      } else {
        // Start fetching Admin data in parallel with mounting admin.html so both finish together
        loadAdminData(true);
        ensureAdminViewMounted().then((mounted) => {
          if (mounted && portalState.activeTab === 'admin') {
            renderMountedAdminNow(true);
          }
        });
      }
    }
    if (typeof window.refreshAllDateInputStates === 'function') {
      window.refreshAllDateInputStates();
    }
  });

  try { portalHooks.emit('afterNavigate', tabName); } catch (_hk) {}
}

function resetTransientViewStateOnTabSwitch(previousTab, nextTab) {
  try {
    // 0. Cancel any in-flight PDF probes, comparison hydrations, preview fetches, or pending open modals from the previous tab
    if (typeof cancelPendingTabOpenActions === 'function') {
      try { cancelPendingTabOpenActions(); } catch (_cErr) {}
    }

    // 1. Close non-exam overlays/drawers so navigating away never leaves stale popups behind
    const notifDrawer = document.getElementById('notification-center-drawer');
    if (notifDrawer && notifDrawer.style.display !== 'none') notifDrawer.style.display = 'none';

    let closedAnyImmersiveModal = false;
    [
      'reader-modal',
      'embedded-image-modal',
      'reference-video-modal',
      'audio-player-modal',
      'universal-media-modal',
      'transcribe-exam-select-modal',
      'book-checkout-modal',
      'book-reviews-modal',
      'book-refund-modal',
      'rp-fee-receipt-modal'
    ].forEach((modalId) => {
      const m = document.getElementById(modalId);
      if (m && m.style.display && m.style.display !== 'none') {
        m.style.display = 'none';
        if (modalId === 'reader-modal' || modalId === 'embedded-image-modal' || modalId === 'reference-video-modal' || modalId === 'audio-player-modal') {
          closedAnyImmersiveModal = true;
        }
      }
    });
    const previewOv = document.getElementById('rp-admin-material-preview-overlay');
    if (previewOv) previewOv.remove();
    const pwaGuideModal = document.getElementById('rp-pwa-install-guide-modal');
    if (pwaGuideModal) pwaGuideModal.remove();
    if (closedAnyImmersiveModal && typeof window.exitImmersiveFullscreenLock === 'function') {
      try { window.exitImmersiveFullscreenLock(); } catch (_fsErr) {}
    }
    if (typeof window.syncPortalModalScrollLock === 'function') {
      try { window.syncPortalModalScrollLock(); } catch (_slErr) {}
    }

    // Pause stray inline media playing in the previous tab
    if (previousTab && previousTab !== nextTab) {
      const prevEl = document.getElementById(`view-${previousTab}`);
      if (prevEl) {
        prevEl.querySelectorAll('audio, video').forEach((media) => {
          try { if (!media.paused) media.pause(); } catch (_) {}
        });
      }
    }

    // 2. Reset transient search queries, subtabs, wizard steps, and open result screens on the destination tab
    const clearInput = (id, val = '') => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };

    if (nextTab === 'audio') {
      clearInput('audio-search-input');
      if (portalState.currentSubtabFilter) portalState.currentSubtabFilter.audio = 'ALL';
    } else if (nextTab === 'pitman') {
      clearInput('pitman-search-input');
      if (portalState.currentSubtabFilter) portalState.currentSubtabFilter.pitman = 'ALL';
    } else if (nextTab === 'pdf') {
      clearInput('pdf-search-input');
      if (portalState.currentSubtabFilter) portalState.currentSubtabFilter.pdf = 'ALL';
    } else if (nextTab === 'videocourse') {
      clearInput('videocourse-search-input');
      if (portalState.currentSubtabFilter) portalState.currentSubtabFilter.videocourse = 'ALL';
    } else if (nextTab === 'words') {
      clearInput('words-search');
      clearInput('words-category-filter', 'ALL');
      clearInput('words-tab-outline-request-input');
      portalState.currentAlphaFilter = 'ALL';
      portalState.selectedAlphabet = 'ALL';
      portalState.selectedCategoryFilter = 'ALL';
      const reqStatus = document.getElementById('words-tab-outline-request-status');
      if (reqStatus) { reqStatus.style.display = 'none'; reqStatus.textContent = ''; }
      if (typeof window.switchWordsSubtab === 'function') window.switchWordsSubtab('dictionary');
    } else if (nextTab === 'typingtest') {
      clearInput('typing-passage-quick-search');
      if (typeof window.resetTypingWizard === 'function') window.resetTypingWizard();
    } else if (nextTab === 'learningtyping') {
      clearInput('learning-custom-text-input');
      if (typeof window.openLearningStudioSetupScreen === 'function') {
        try { window.openLearningStudioSetupScreen(); } catch (_) {}
      }
      if (typeof switchLearningTypingSection === 'function') {
        switchLearningTypingSection('none', null);
      }
    } else if (nextTab === 'cbttest') {
      if (!window.isCbtExamActive) {
        clearInput('cbttest-search-input');
        if (portalState.currentSubtabFilter) portalState.currentSubtabFilter.cbttest = 'ALL';
        const cbtRes = document.getElementById('cbt-result-container');
        if (cbtRes) { cbtRes.style.display = 'none'; cbtRes.innerHTML = ''; }
        const cbtActive = document.getElementById('cbt-active-interface');
        if (cbtActive) cbtActive.style.display = 'none';
        const cbtCatalog = document.getElementById('cbt-catalog-container');
        if (cbtCatalog) cbtCatalog.style.display = 'block';
        if (typeof window.switchCbtWorkspaceSubView === 'function') {
          window.switchCbtWorkspaceSubView('catalog');
        }
      }
    } else if (nextTab === 'test') {
      clearInput('history-search-input');
      clearInput('history-type-filter', 'ALL');
      clearInput('history-start-date');
      clearInput('history-end-date');
      const timeUsedChk = document.getElementById('toggle-time-used');
      if (timeUsedChk) timeUsedChk.checked = false;
      const testRes = document.getElementById('test-result-container');
      if (testRes && previousTab !== nextTab) {
        testRes.style.display = 'none';
      }
      portalState.currentHistoryPage = 1;
      window.currentHistoryPage = 1;
    } else if (nextTab === 'livetests') {
      if (typeof window.setDedicatedLiveTestsStatusFilter === 'function') {
        try { window.setDedicatedLiveTestsStatusFilter('all', null); } catch (_ltErr) {}
      }
    } else if (nextTab === 'books') {
      if (typeof window.resetBookStoreFilters === 'function') {
        try { window.resetBookStoreFilters(); } catch (_bkErr) {}
      }
    } else if (nextTab === 'batch-leaderboard') {
      clearInput('batch-lb-search-input');
    } else if (nextTab === 'weak-vault') {
      clearInput('weak-vault-search-input');
      clearInput('weak-vault-custom-word-input');
      const vaultView = document.getElementById('view-weak-vault');
      if (vaultView) {
        vaultView.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
      }
    } else if (nextTab === 'cbt-revision') {
      const revView = document.getElementById('view-cbt-revision');
      if (revView) {
        revView.querySelectorAll('input[type="text"], input[type="search"]').forEach((inp) => { inp.value = ''; });
        revView.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
      }
    } else if (nextTab === 'profile') {
      ['buy-plans-upi-checkout-panel', 'profile-upi-checkout-panel'].forEach((pid) => {
        const panel = document.getElementById(pid);
        if (panel) panel.style.display = 'none';
      });
      if (typeof window.switchProfileSubtab === 'function') {
        window.switchProfileSubtab('details');
      }
    } else if (nextTab === 'feedback') {
      clearInput('fb-subject');
      clearInput('fb-message');
      if (typeof window.clearFeedbackAttachment === 'function') window.clearFeedbackAttachment();
      const fbStatus = document.getElementById('fb-status-msg');
      if (fbStatus) { fbStatus.style.display = 'none'; fbStatus.textContent = ''; }
    } else if (nextTab === 'admin') {
      if (typeof window.cancelEditingMaterial === 'function') {
        try { window.cancelEditingMaterial(true, true); } catch (_) {}
      }
      clearInput('adm-mat-search');
      clearInput('adm-user-search');
    }
  } catch (e) {}
}

export function renderAuthView() {
  warmGasProxyOnce();
  document.body.classList.remove('rp-authenticated');
  document.body.classList.add('rp-unauthenticated');
  const navTabs = document.getElementById('main-nav-tabs');
  const authTabsList = document.getElementById('menu-authenticated-tabs-list');
  const headerControls = document.getElementById('header-user-controls');
  const menuBtn = document.getElementById('all-device-menu-btn');
  const activeBadge = document.getElementById('active-tab-header-badge');
  document.body.classList.remove('laptop-menu-docked');
  if (navTabs) {
    navTabs.classList.remove('menu-open');
    navTabs.style.display = 'none';
  }
  if (authTabsList) authTabsList.style.display = 'none';
  if (headerControls) headerControls.style.display = 'none';
  // Requirement #2: Until log in, Show Menu option must NOT show
  if (menuBtn) menuBtn.style.display = 'none';
  if (activeBadge) activeBadge.style.display = 'none';
  updateMenuTriggerButtonState(false);
  
  document.querySelectorAll('.app-view').forEach(view => view.style.display = 'none');
  const authView = document.getElementById('view-auth');
  if (authView) authView.style.display = 'flex';

  // Requirement #13: Top website banner (#announcement-banner) must remain visible after logout / on auth screen
  if (typeof renderPromoBanner === 'function') {
    renderPromoBanner();
  }
  // Ensure total site visits & live footer counts stay updated on logged-out / login page
  if (typeof fetchPublicFooterStats === 'function') {
    fetchPublicFooterStats();
  }
  if (typeof buildAuthShowcaseMarquee === 'function') {
    buildAuthShowcaseMarquee();
  }

  try { portalHooks.emit('afterAuthViewRender'); } catch (_hk) {}
}

export function switchAuthTab(type) {
  const forms = {
    login: document.getElementById('form-login'),
    signup: document.getElementById('form-signup'),
    forget: document.getElementById('form-forget'),
    mfa: document.getElementById('form-mfa-verify')
  };
  Object.keys(forms).forEach((key) => {
    const el = forms[key];
    if (!el) return;
    const active = key === type;
    el.style.display = active ? 'block' : 'none';
    if (active) {
      el.classList.remove('rp-form-enter');
      void el.offsetWidth;
      el.classList.add('rp-form-enter');
    }
  });

  const loginErr = document.getElementById('login-rate-limit-msg');
  if (loginErr && !loginErr.dataset.locked) loginErr.style.display = 'none';
  const signupErr = document.getElementById('signup-error-box');
  if (signupErr) signupErr.style.display = 'none';

  document.getElementById('btn-show-login')?.classList.toggle('active', type === 'login');
  document.getElementById('btn-show-signup')?.classList.toggle('active', type === 'signup');
}

export function togglePasswordVisibility(fieldId, iconElem) {
  const field = document.getElementById(fieldId);
  if (!field) return;
  if (field.type === 'password') {
    field.type = 'text';
    if (iconElem) iconElem.classList.replace('fa-eye', 'fa-eye-slash');
  } else {
    field.type = 'password';
    if (iconElem) iconElem.classList.replace('fa-eye-slash', 'fa-eye');
  }
}

export const VERIFIED_EMAILS_STORAGE_KEY = 'rp_verified_emails_v1';

export function getVerifiedEmailsMap() {
      const parsed = readMemoizedJsonStorage(VERIFIED_EMAILS_STORAGE_KEY, {});
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }

export function isUserEmailAlreadyVerified(userOrRes) {
      if (!userOrRes) return false;
      const roleVal = String(userOrRes.role || userOrRes.Role || (userOrRes.user && (userOrRes.user.role || userOrRes.user.Role)) || '').toLowerCase();
      if (roleVal === 'superadmin') return true;
      const prefs = userOrRes.preferences || (userOrRes.user && userOrRes.user.preferences) || {};
      const explicitFalse = (
        userOrRes.emailVerified === false ||
        String(userOrRes.EmailVerified || '').toLowerCase().trim() === 'no' ||
        prefs.emailVerified === false ||
        (userOrRes.user && (userOrRes.user.emailVerified === false || String(userOrRes.user.EmailVerified || '').toLowerCase().trim() === 'no'))
      );
      if (explicitFalse) return false;
      if (
        parseBooleanFlag(prefs.emailVerified) ||
        parseBooleanFlag(userOrRes.emailVerified) ||
        parseBooleanFlag(userOrRes.EmailVerified) ||
        (userOrRes.user && (parseBooleanFlag(userOrRes.user.emailVerified) || parseBooleanFlag(userOrRes.user.EmailVerified)))
      ) {
        return true;
      }
      return false;
    }

export const VERIFIED_MOBILES_STORAGE_KEY = 'rp_verified_mobiles_v1';

export function getVerifiedMobilesMap() {
      const parsed = readMemoizedJsonStorage(VERIFIED_MOBILES_STORAGE_KEY, {});
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }

export function isUserMobileAlreadyVerified(userOrRes) {
      if (!userOrRes) return false;
      const roleVal = String(userOrRes.role || userOrRes.Role || (userOrRes.user && (userOrRes.user.role || userOrRes.user.Role)) || '').toLowerCase();
      if (roleVal === 'superadmin') return true;
      const prefs = userOrRes.preferences || userOrRes.userPreferences || (userOrRes.user && (userOrRes.user.preferences || userOrRes.user.userPreferences)) || {};
      const explicitFalse = (
        userOrRes.mobileVerified === false ||
        String(userOrRes.MobileVerified || '').toLowerCase().trim() === 'no' ||
        prefs.mobileVerified === false ||
        (userOrRes.user && (userOrRes.user.mobileVerified === false || String(userOrRes.user.MobileVerified || '').toLowerCase().trim() === 'no'))
      );
      if (explicitFalse) return false;
      if (
        parseBooleanFlag(prefs.mobileVerified) ||
        parseBooleanFlag(userOrRes.mobileVerified) ||
        parseBooleanFlag(userOrRes.MobileVerified) ||
        (userOrRes.user && (parseBooleanFlag(userOrRes.user.mobileVerified) || parseBooleanFlag(userOrRes.user.MobileVerified)))
      ) {
        return true;
      }
      return false;
    }

export function markUserEmailVerified(email, userId) {
      const map = { ...getVerifiedEmailsMap() };
      const cleanEmail = String(email || '').toLowerCase().trim();
      const cleanUid = String(userId || '').trim();
      if (cleanEmail) map[cleanEmail] = true;
      if (cleanUid) map[cleanUid] = true;
      try {
        localStorage.setItem(VERIFIED_EMAILS_STORAGE_KEY, JSON.stringify(map));
        invalidateMemoizedJsonStorage(VERIFIED_EMAILS_STORAGE_KEY);
      } catch (e) {}
      if (portalState.currentUser) {
        portalState.currentUser.emailVerified = true;
        portalState.currentUser.preferences = { ...(portalState.currentUser.preferences || {}), emailVerified: true };
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
      }
    }

export function markUserMobileVerified(mobile, userId) {
      const map = { ...getVerifiedMobilesMap() };
      const cleanMob = String(mobile || '').replace(/\D/g, '').slice(-10);
      const cleanUid = String(userId || '').trim();
      if (cleanMob) map[cleanMob] = true;
      if (cleanUid) map['uid_' + cleanUid] = true;
      try {
        localStorage.setItem(VERIFIED_MOBILES_STORAGE_KEY, JSON.stringify(map));
        invalidateMemoizedJsonStorage(VERIFIED_MOBILES_STORAGE_KEY);
      } catch (e) {}
      if (portalState.currentUser) {
        portalState.currentUser.mobileVerified = true;
        portalState.currentUser.preferences = { ...(portalState.currentUser.preferences || {}), mobileVerified: true };
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
      }
    }

export function setBadgeVerifiedState(el, isVerified, labelPrefix) {
      if (!el) return;
      const prefix = labelPrefix ? (labelPrefix + ': ') : '';
      el.classList.remove('is-verified', 'is-unverified');
      el.style.display = 'inline-flex';
      if (isVerified) {
        el.classList.add('is-verified');
        el.innerHTML = prefix + '✅ Verified';
      } else {
        el.classList.add('is-unverified');
        el.innerHTML = prefix + '⏳ Unverified';
      }
    }

export function openMfaVerificationScreen(stateObj) {
      _pendingMfaLoginState = stateObj;
      const isSignup = stateObj.verificationReason === 'SIGNUP_COMPULSORY_2FA';
      const isStaff2fa = stateObj.verificationReason === 'STAFF_2FA';
      const titleEl = document.getElementById('mfa-header-title');
      const reasonPill = document.getElementById('mfa-reason-pill');
      const msgEl = document.getElementById('mfa-prompt-msg') || document.getElementById('mfa-prompt-desc');
      const fallbackHint = document.getElementById('mfa-fallback-code-hint');
      const waBanner = document.getElementById('mfa-whatsapp-free-banner');
      const submitBtn = document.getElementById('btn-mfa-verify-submit');
      const skipBtn = document.getElementById('btn-mfa-continue-dashboard');
      const emailPill = document.getElementById('mfa-status-pill-email');
      const mobilePill = document.getElementById('mfa-status-pill-mobile');
      const otpIn = document.getElementById('mfa-otp-input');
      const waOtpIn = document.getElementById('mfa-wa-otp-input');

      const emailDone = Boolean(stateObj.emailVerified);
      const mobileDone = Boolean(stateObj.mobileVerified);
      setBadgeVerifiedState(emailPill, emailDone, '📧 Email');
      setBadgeVerifiedState(mobilePill, mobileDone, '📱 Mobile');

      const waGroup = document.getElementById('mfa-mobile-otp-group');
      const waRequired = Boolean(stateObj.whatsappOtpRequired);

      if (titleEl) {
        titleEl.innerText = isStaff2fa
          ? 'Staff 2FA Security Check: 6-Digit Email OTP'
          : (isSignup
              ? (waRequired ? 'Sign-Up Verification: Email & Mobile OTP' : 'Sign-Up Verification: 6-Digit Email OTP')
              : (waRequired ? 'Account Verification: Email & Mobile OTP' : 'Account Verification: 6-Digit Email OTP'));
      }
      if (reasonPill) {
        reasonPill.innerText = isStaff2fa
          ? 'STAFF 2FA SECURITY CHECK'
          : (isSignup ? 'COMPULSORY SIGN-UP VERIFICATION' : 'ACCOUNT VERIFICATION');
      }
      if (msgEl) {
        msgEl.innerText = stateObj.promptMessage || (waRequired
          ? `Enter the 6-digit Email OTP and Mobile Verification OTP sent to ${stateObj.email || stateObj.identifier}.`
          : `Enter the 6-digit Email OTP sent to ${stateObj.email || stateObj.identifier} to activate your account.`);
      }
      if (submitBtn) {
        submitBtn.innerHTML = isStaff2fa
          ? '<i class="fa-solid fa-shield-halved"></i> Verify Staff 2FA Code &amp; Log In'
          : (isSignup
              ? (waRequired
                  ? '<i class="fa-solid fa-check-double"></i> Verify OTPs &amp; Complete Sign Up'
                  : '<i class="fa-solid fa-check-double"></i> Verify Email OTP &amp; Complete Sign Up')
              : '<i class="fa-solid fa-shield-halved"></i> Verify OTP &amp; Log In');
      }
      if (skipBtn) {
        skipBtn.style.display = (!isSignup && !isStaff2fa && stateObj.pendingUser) ? 'block' : 'none';
      }

      if (otpIn) {
        otpIn.value = '';
        otpIn.disabled = emailDone;
        otpIn.placeholder = emailDone ? '✅ Email Already Verified' : 'Enter 6-Digit Email OTP';
      }
      if (waGroup) {
        waGroup.style.display = (!mobileDone && waRequired) ? 'block' : 'none';
      }
      if (waOtpIn) {
        waOtpIn.value = '';
        waOtpIn.disabled = mobileDone || !waRequired;
        waOtpIn.placeholder = mobileDone ? '✅ Mobile Verified' : 'Enter 6-Digit Mobile OTP';
      }

      if (fallbackHint) {
        if (!emailDone) {
          fallbackHint.style.display = 'block';
          fallbackHint.innerHTML = `📧 A 6-digit verification OTP has been emailed to <strong>${window.escapeHtml(stateObj.email || stateObj.identifier)}</strong>. Check your inbox (and Spam/Promotions folder).`;
        } else {
          fallbackHint.style.display = 'none';
        }
      }

      if (waBanner) {
        if (!mobileDone && waRequired) {
          waBanner.style.display = 'block';
          waBanner.innerHTML = `<div style="font-size:12px; color:#047857; font-weight:700;">📧 A 6-digit Mobile Verification OTP for <strong>+91-${escapeHtml(stateObj.mobile || '')}</strong> has been sent to your registered email.</div>`;
        } else {
          waBanner.style.display = 'none';
          waBanner.innerHTML = '';
        }
      }

      const errEl = document.getElementById('mfa-error');
      if (errEl) {
        errEl.style.display = 'none';
        errEl.textContent = '';
      }
      const signupErrEl = document.getElementById('signup-error-box');
      if (signupErrEl) {
        signupErrEl.style.display = 'none';
        signupErrEl.textContent = '';
      }
      switchAuthTab('mfa');
    }

export async function openExistingUserVerificationModal() {
      if (!portalState.currentUser) {
        showToast('Please log in first to verify your account.');
        return;
      }
      const modal = document.getElementById('existing-user-verify-modal');
      if (!modal) return;
      modal.classList.remove('hidden');

      const emailVerified = isUserEmailAlreadyVerified(portalState.currentUser);
      const mobileVerified = isUserMobileAlreadyVerified(portalState.currentUser);
      setBadgeVerifiedState(document.getElementById('modal-verify-email-badge'), emailVerified, '📧 Email');
      setBadgeVerifiedState(document.getElementById('modal-verify-mobile-badge'), mobileVerified, '📱 Mobile');

      const emailAddrEl = document.getElementById('modal-verify-email-addr');
      const mobNumEl = document.getElementById('modal-verify-mobile-num');
      if (emailAddrEl) emailAddrEl.textContent = portalState.currentUser.email || 'Not set';
      if (mobNumEl) mobNumEl.textContent = (portalState.currentUser.mobile && portalState.currentUser.mobile !== '-') ? portalState.currentUser.mobile : 'Not set — add below';

      const editEmailIn = document.getElementById('modal-edit-contact-email');
      const editMobIn = document.getElementById('modal-edit-contact-mobile');
      if (editEmailIn) {
        editEmailIn.value = (portalState.currentUser.email && portalState.currentUser.email !== '-') ? portalState.currentUser.email : '';
        editEmailIn.disabled = emailVerified;
      }
      if (editMobIn) {
        editMobIn.value = (portalState.currentUser.mobile && portalState.currentUser.mobile !== '-' && portalState.currentUser.mobile !== '9999999999') ? portalState.currentUser.mobile : '';
        editMobIn.disabled = mobileVerified;
      }

      const emailInput = document.getElementById('modal-email-otp-input');
      const mobInput = document.getElementById('modal-mobile-otp-input');
      if (emailInput) {
        emailInput.disabled = emailVerified;
        emailInput.value = '';
        emailInput.placeholder = emailVerified ? '✅ Email Verified' : '6-digit Email OTP';
      }
      if (mobInput) {
        mobInput.disabled = mobileVerified;
        mobInput.value = '';
        mobInput.placeholder = mobileVerified ? '✅ Mobile Verified' : '6-digit Mobile OTP';
      }

      if (!emailVerified && portalState.currentUser.email && portalState.currentUser.email.includes('@')) {
        await sendExistingUserEmailAndWaOtp();
      }
    }

export async function saveOwnContactBeforeVerify() {
      if (!portalState.currentUser) return;
      return rpWithActionLock('save_own_contact_verify', null, async () => {
      const newEmail = (document.getElementById('modal-edit-contact-email')?.value || '').trim();
      const newMobile = (document.getElementById('modal-edit-contact-mobile')?.value || '').replace(/\D/g, '');
      const statusEl = document.getElementById('modal-edit-contact-status');
      if (!newEmail && !newMobile) {
        showToast('Enter your Email ID and/or 10-digit Mobile Number first.');
        return;
      }
      if (newMobile && newMobile.length !== 10) {
        showToast('⚠️ Please enter a valid 10-digit Mobile Number.');
        return;
      }
      if (statusEl) statusEl.textContent = 'Saving contact details...';
      const res = await apiCall('updateOwnContactBeforeVerify', {
        userId: portalState.currentUser.userId,
        email: newEmail,
        mobile: newMobile
      });
      if (res && res.success) {
        if (res.email) portalState.currentUser.email = res.email;
        if (res.mobile) portalState.currentUser.mobile = res.mobile;
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        const emailAddrEl = document.getElementById('modal-verify-email-addr');
        const mobNumEl = document.getElementById('modal-verify-mobile-num');
        if (emailAddrEl) emailAddrEl.textContent = portalState.currentUser.email || 'Not set';
        if (mobNumEl) mobNumEl.textContent = portalState.currentUser.mobile || 'Not set';
        if (statusEl) statusEl.innerHTML = '<span style="color:#059669;">✅ Contact details saved! You can now click Send OTP below.</span>';
        showToast('✅ Contact details updated! Now request your OTP.');
      } else {
        if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;">❌ ' + window.escapeHtml((res && res.message) || 'Could not update contact details.') + '</span>';
        showToast((res && res.message) || 'Could not update contact details.');
      }
      });
    }

export function closeExistingUserVerificationModal(_bypassUnsavedGuard = false) {
      const modal = document.getElementById('existing-user-verify-modal');
      if (!modal) return;
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(modal, () => closeExistingUserVerificationModal(true));
        if (!ok) return;
      }
      modal.classList.add('hidden');
    }

export async function sendExistingUserEmailAndWaOtp() {
      if (!portalState.currentUser) return;
      return rpWithActionLock('send_existing_dual_otp', null, async () => {
      const res = await apiCall('sendMfaOtp', { userId: portalState.currentUser.userId, email: portalState.currentUser.email, mobile: portalState.currentUser.mobile, identifier: portalState.currentUser.email || portalState.currentUser.userId });
      if (res && res.success) {
        window._existingModalWaRequired = Boolean(res.whatsappOtpRequired);
        const emailHintBox = document.getElementById('modal-email-otp-hint-box');
        if (emailHintBox && !isUserEmailAlreadyVerified(portalState.currentUser)) {
          emailHintBox.innerHTML = '📧 A 6-digit verification OTP has been sent to <strong>' + window.escapeHtml(portalState.currentUser.email || '') + '</strong>. Check your inbox.';
          emailHintBox.classList.remove('hidden');
        }
        const waCard = document.getElementById('modal-wa-otp-free-card');
        if (waCard) {
          if (res.whatsappOtpRequired && !isUserMobileAlreadyVerified(portalState.currentUser)) {
            waCard.innerHTML = '<div style="font-size:12px; color:#047857; font-weight:700;">📲 Mobile OTP dispatched to +91-' + window.escapeHtml(portalState.currentUser.mobile || '') + '.</div>';
            waCard.classList.remove('hidden');
          } else {
            waCard.classList.add('hidden');
          }
        }
        showToast(res.message || 'Verification OTP sent to your registered email!');
      }
      });
    }

export async function sendExistingUserWhatsAppOtpOnly() {
      if (!portalState.currentUser) return;
      return rpWithActionLock('send_existing_wa_otp', null, async () => {
      const typedMob = (document.getElementById('modal-edit-contact-mobile')?.value || '').replace(/\D/g, '');
      const targetMob = typedMob.length === 10 ? typedMob : String(portalState.currentUser.mobile || '').replace(/\D/g, '');
      if (targetMob.length !== 10) {
        showToast('⚠️ Please enter and save a valid 10-digit Mobile Number above first.');
        document.getElementById('modal-edit-contact-mobile')?.focus();
        return;
      }
      const res = await apiCall('sendMobileVerificationOtp', {
        userId: portalState.currentUser.userId,
        mobile: targetMob,
        email: portalState.currentUser.email
      });
      if (res && res.success) {
        portalState.currentUser.mobile = targetMob;
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        const mobNumEl = document.getElementById('modal-verify-mobile-num');
        if (mobNumEl) mobNumEl.textContent = targetMob;
        const waCard = document.getElementById('modal-wa-otp-free-card');
        if (waCard) {
          waCard.innerHTML = '<div style="font-size:12px; color:#047857; font-weight:700;">📲 ' + window.escapeHtml(res.message || ('Mobile verification OTP dispatched for +91-' + targetMob)) + '</div>';
          waCard.classList.remove('hidden');
        }
        showToast(res.message || 'Mobile OTP dispatched!');
      } else {
        showToast((res && res.message) || 'Could not dispatch Mobile OTP. Check your number and try again.');
      }
      });
    }

export async function verifyExistingUserDualOtp(mode) {
      if (!portalState.currentUser) return;
      return rpWithActionLock(`verify_dual_otp_${mode}`, null, async () => {
      const emailCode = (document.getElementById('modal-email-otp-input')?.value || '').trim();
      const mobileCode = (document.getElementById('modal-mobile-otp-input')?.value || '').trim();
      const emailAlready = isUserEmailAlreadyVerified(portalState.currentUser);
      const mobileAlready = isUserMobileAlreadyVerified(portalState.currentUser);

      if (mode === 'mobile') {
        if (mobileCode.length !== 6) {
          showToast('⚠️ Please enter the 6-digit Mobile OTP first.');
          return;
        }
        const mRes = await apiCall('verifyMobileOtp', {
          userId: portalState.currentUser.userId,
          mobile: (document.getElementById('modal-edit-contact-mobile')?.value || portalState.currentUser.mobile || '').replace(/\D/g, ''),
          otpCode: mobileCode
        }, false, 0);
        if (mRes && mRes.success === true && mRes.verified === true && !mRes.deduplicated && !mRes.inProgress) {
          if (mRes.mobile) portalState.currentUser.mobile = mRes.mobile;
          portalState.currentUser.mobileVerified = true;
          markUserMobileVerified(portalState.currentUser.mobile, portalState.currentUser.userId);
          if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
          setBadgeVerifiedState(document.getElementById('modal-verify-mobile-badge'), true, '📱 Mobile');
          const mobIn = document.getElementById('modal-mobile-otp-input');
          if (mobIn) { mobIn.disabled = true; mobIn.value = ''; mobIn.placeholder = '✅ Mobile Verified'; }
          syncUnverifiedEmailPortalLockUI(false);
          showToast(mRes.message || '✅ Mobile number verified!');
          if (isUserEmailAlreadyVerified(portalState.currentUser) && isUserMobileAlreadyVerified(portalState.currentUser)) {
            closeExistingUserVerificationModal(true);
          }
        } else {
          showToast((mRes && mRes.message) || '❌ Invalid or expired Mobile OTP.');
        }
        return;
      }

      if (mode === 'both' && emailAlready && !mobileAlready) {
        return verifyExistingUserDualOtp('mobile');
      }

      const payload = { userId: portalState.currentUser.userId, identifier: portalState.currentUser.email || portalState.currentUser.userId, deviceId: CLIENT_DEVICE_ID };
      if (mode === 'email' || (mode === 'both' && !emailAlready)) {
        if (!/^\d{6}$/.test(emailCode)) {
          showToast('⚠️ Please enter the 6-digit Email OTP sent to your inbox.');
          return;
        }
        payload.otpCode = emailCode;
        payload.code = emailCode;
      }

      const res = await apiCall('verifyMfaOtp', payload, false, 0);
      if (res && res.success === true && res.verified === true && !res.deduplicated && !res.inProgress) {
        if (payload.otpCode && res.emailVerified !== false) {
          portalState.currentUser.emailVerified = true;
          markUserEmailVerified(portalState.currentUser.email, portalState.currentUser.userId);
        }
        let mobileVerifyFailedMsg = '';
        if (mode === 'both' && !mobileAlready && /^\d{6}$/.test(mobileCode)) {
          const mRes = await apiCall('verifyMobileOtp', {
            userId: portalState.currentUser.userId,
            mobile: (document.getElementById('modal-edit-contact-mobile')?.value || portalState.currentUser.mobile || '').replace(/\D/g, ''),
            otpCode: mobileCode
          }, false, 0);
          if (mRes && mRes.success === true && mRes.verified === true && !mRes.deduplicated && !mRes.inProgress) {
            portalState.currentUser.mobileVerified = true;
            markUserMobileVerified(portalState.currentUser.mobile, portalState.currentUser.userId);
          } else {
            mobileVerifyFailedMsg = (mRes && mRes.message) || '❌ Invalid or expired 6-digit Mobile OTP.';
          }
        }
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        setBadgeVerifiedState(document.getElementById('modal-verify-email-badge'), isUserEmailAlreadyVerified(portalState.currentUser), '📧 Email');
        setBadgeVerifiedState(document.getElementById('modal-verify-mobile-badge'), isUserMobileAlreadyVerified(portalState.currentUser), '📱 Mobile');
        syncUnverifiedEmailPortalLockUI(false);
        if (mobileVerifyFailedMsg) {
          showToast(`✅ Email verified, but mobile verification failed: ${mobileVerifyFailedMsg}`);
        } else {
          showToast(res.message || '✅ Verification successful!');
        }
        if (isUserEmailAlreadyVerified(portalState.currentUser) && (mode === 'email' || isUserMobileAlreadyVerified(portalState.currentUser))) {
          closeExistingUserVerificationModal(true);
        }
      } else {
        showToast((res && res.message) || '❌ Invalid or expired 6-digit OTP code.');
      }
      });
    }

export function skipLoginEmailVerifyToDashboardLock() {
      if (!_pendingMfaLoginState || !_pendingMfaLoginState.pendingUser) {
        switchAuthTab('login');
        return;
      }
      const st = _pendingMfaLoginState;
      _pendingMfaLoginState = null;
      completePortalLoginSuccess(st.pendingUser, '', false);
    }

portalState._signupInProgress = false;

export async function handleSignupSubmit() {
      if (portalState._signupInProgress) return;
      const errBox = document.getElementById('signup-error-box');
      const submitBtn = document.getElementById('btn-signup-submit');
      const showSignupErr = (msg, focusId) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.style.display = 'block';
        }
        if (focusId) {
          const field = document.getElementById(focusId);
          if (field && typeof field.focus === 'function') field.focus();
        }
        showToast(msg);
      };
      if (errBox) {
        errBox.style.display = 'none';
        errBox.textContent = '';
      }

      const name = String(document.getElementById('signup-name')?.value || '').trim();
      const email = String(document.getElementById('signup-email')?.value || '').trim().toLowerCase();
      const rawMobDigits = String(document.getElementById('signup-mobile')?.value || '').replace(/\D/g, '');
      const mobile = rawMobDigits.length > 10 ? rawMobDigits.slice(-10) : rawMobDigits;
      const password = String(document.getElementById('signup-password')?.value || '');

      if (!name) {
        showSignupErr('Please Enter Your Full Name.', 'signup-name');
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showSignupErr('Please Enter A Valid Email Address (e.g. student@example.com).', 'signup-email');
        return;
      }
      if (mobile.length !== 10) {
        showSignupErr('Please Enter A Valid 10 - Digit Mobile Number.', 'signup-mobile');
        return;
      }
      if (password.trim().length < 8) {
        showSignupErr('Password Must Contain At Least 8 Characters.', 'signup-password');
        return;
      }
      const consentChk = document.getElementById('signup-policy-consent-chk');
      if (consentChk && !consentChk.checked) {
        showSignupErr('Please agree to the Terms of Service, Privacy Policy, and Digital Refund Policy to create your online account.', 'signup-policy-consent-chk');
        return;
      }
      const policyAcceptedAt = new Date().toISOString();

      portalState._signupInProgress = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating Account...';
      }
      let signupSucceeded = false;
      try {
        const res = await apiCall('signup', { name, email, mobile, password, termsAccepted: true, policyAcceptedAt }, false, 0);
        if (res && res.success) {
          signupSucceeded = true;
          if (typeof fetchPublicFooterStats === 'function') {
            setTimeout(() => fetchPublicFooterStats(true), 400);
          }
          if (errBox) {
            errBox.style.display = 'none';
            errBox.textContent = '';
          }
          const mfaErrBox = document.getElementById('mfa-error');
          if (mfaErrBox) {
            mfaErrBox.style.display = 'none';
            mfaErrBox.textContent = '';
          }
          const termBanner = document.getElementById('auth-security-termination-banner');
          if (termBanner) {
            termBanner.classList.add('hidden');
            termBanner.style.display = 'none';
          }

          const waRequired = Boolean(res.whatsappOtpRequired);
          const stagedUserObj = res.newUser || {
            userId: res.userId || ('USR-' + Date.now()),
            name,
            email,
            mobile,
            role: 'user',
            batch: 'RP-Trail',
            preferences: { emailVerified: false, mobileVerified: false, mfaEnabled: true }
          };
          try { localStorage.removeItem('rp_admin_saved_passwords_v1'); } catch (_pe) {}

          try {
            openMfaVerificationScreen({
              verificationReason: 'SIGNUP_COMPULSORY_2FA',
              userId: stagedUserObj.userId,
              name: name,
              email: email,
              mobile: mobile,
              maskedEmail: email,
              identifier: email,
              password: '',
              emailVerified: false,
              mobileVerified: false,
              whatsappOtpRequired: waRequired,
              whatsappGatewayConfigured: Boolean(res.whatsappGatewayConfigured),
              pendingUser: stagedUserObj,
              promptMessage: waRequired
                ? `Compulsory Sign-Up Verification: Please enter the 6-digit Email OTP and Mobile Verification OTP sent to ${email}.`
                : (res.emailSent === false
                    ? `Sign-Up Verification: Account created for ${email}. Please check your inbox or tap Resend OTP below to receive your 6-digit verification code.`
                    : `Sign-Up Verification: Enter the 6-digit Email OTP sent to ${email} to activate your account.`)
            });
          } catch (_mfaOpenErr) {
            console.warn('[RP Skill signup] MFA screen open warning:', _mfaOpenErr);
            switchAuthTab('mfa');
          }
          const cleanSuccessMsg = waRequired
            ? `✅ Verification OTPs sent to ${email}! Enter both codes to complete sign-up.`
            : `✅ 6-Digit Verification OTP sent to ${email}! Check your inbox to activate your account.`;
          showToast(cleanSuccessMsg);
        } else {
          showSignupErr((res && res.message) || 'Registration failed. Please try again.');
        }
      } catch (err) {
        if (!signupSucceeded) {
          showSignupErr('Registration Error: ' + (err && err.message ? err.message : 'Please Try Again.'));
        } else {
          console.warn('[RP Skill signup] Post-signup UI warning:', err);
        }
      } finally {
        portalState._signupInProgress = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Sign Up';
        }
        showLoader(false);
      }
    }

const RP_ONLINE_POLICIES_COPY = {
  terms: {
    title: 'Terms of Online Service — RP Skill | Ranjan Pathshala',
    html: `
      <p><strong>1. Online Account &amp; Single Active Session:</strong> Enrollment is personal and non-transferable. Only <strong>1 active login session</strong> is allowed per candidate at any moment; signing in on a new browser automatically signs out any older session. Sharing login credentials or commercial redistribution of audio dictations, PDFs, or CBT questions is strictly prohibited and may result in permanent suspension.</p>
      <p><strong>2. Online Learning Conduct:</strong> Live Doubt &amp; Class sessions, Batch Discussions, Shorthand Pad mentorship uploads, and Leaderboards are conducted online. Staff reserve the right to moderate abusive or spam posts.</p>
      <p><strong>3. Service Availability:</strong> Scheduled maintenance or server upgrades are announced via portal banners. Stable internet access and an updated modern browser are the candidate's responsibility.</p>
    `
  },
  privacy: {
    title: 'Privacy Policy — RP Skill | Ranjan Pathshala',
    html: `
      <p><strong>1. Data Collected:</strong> We collect your Name, Email ID, 10-digit Mobile Number, Parent/Guardian Contact Details (for weekly progress alerts), Test History, Typing Metrics, Shorthand Pad photo uploads, and Book Shipping Addresses solely to operate online coaching and ship ordered physical books.</p>
      <p><strong>2. Security &amp; Access:</strong> Passwords are stored using salted cryptographic hashes and never sent in plain text. Personal data is never sold to third parties. Session IP &amp; browser metadata are logged solely to enforce single-session account security and detect unauthorized account sharing.</p>
      <p><strong>3. Contact &amp; Corrections:</strong> You can update your profile or request assistance anytime through the in-app Student Help Desk.</p>
    `
  },
  refund: {
    title: 'Digital Access & Physical Book Refund Policy',
    html: `
      <p><strong>1. Online Batches, Memberships &amp; Virtual eBooks:</strong> Digital courses, practice passages, audio dictations, live tests, and Virtual eBooks grant immediate portal access upon payment verification and are <strong>non-refundable</strong> once activated, except in confirmed cases of duplicate payment deductions.</p>
      <p><strong>2. Manual UPI &amp; Payment Verification:</strong> Keep your 12-digit UTR / transaction reference accurate. Duplicate or unverified UTRs are rejected during manual verification. Instant online gateway orders (when enabled) are verified via cryptographic webhook confirmation.</p>
      <p><strong>3. Physical Book Orders &amp; Shipping:</strong> Physical books are shipped to your submitted postal address with courier tracking in <strong>My Orders</strong>. Damaged or wrong physical copies may be flagged for replacement/refund within 7 days of delivery from My Orders.</p>
    `
  }
};

export function openOnlinePolicyModal(tabKey = 'terms') {
  const modal = document.getElementById('rp-online-policy-modal');
  const titleEl = document.getElementById('rp-online-policy-title');
  const bodyEl = document.getElementById('rp-online-policy-body');
  if (!modal || !bodyEl) return;
  const key = RP_ONLINE_POLICIES_COPY[tabKey] ? tabKey : 'terms';
  const entry = RP_ONLINE_POLICIES_COPY[key];
  if (titleEl) {
    titleEl.innerHTML = `<i class="fa-solid fa-scale-balanced" style="color: var(--primary);"></i> ${entry.title}`;
  }
  bodyEl.innerHTML = entry.html;
  modal.querySelectorAll('.rp-policy-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-policy-tab') === key;
    btn.classList.toggle('btn-primary', active);
    btn.classList.toggle('btn-secondary', !active);
  });
  modal.style.display = 'flex';
}

export function closeOnlinePolicyModal() {
  const modal = document.getElementById('rp-online-policy-modal');
  if (modal) modal.style.display = 'none';
}

if (typeof window !== 'undefined') {
  window.openOnlinePolicyModal = openOnlinePolicyModal;
  window.closeOnlinePolicyModal = closeOnlinePolicyModal;
}

export function checkClientLoginRateLimit() {
      const now = Date.now();
      let attempts = [];
      try {
        attempts = JSON.parse(localStorage.getItem('steno_login_attempts') || '[]');
      } catch (e) {
        attempts = [];
      }
      attempts = attempts.filter(ts => (now - ts) < 60000);
      try { localStorage.setItem('steno_login_attempts', JSON.stringify(attempts)); } catch (_e) {}

      const msgBox = document.getElementById('login-rate-limit-msg');
      if (attempts.length >= 8) {
        const waitSec = Math.ceil((60000 - (now - attempts[0])) / 1000);
        const msg = `⚠️ Login Restricted: Maximum 8 Failed Attempts Per Minute Allowed. Please Wait ${waitSec} Seconds.`;
        if (msgBox) {
          msgBox.innerText = msg;
          msgBox.dataset.locked = '1';
          msgBox.style.display = 'block';
        }
        showToast(msg);
        return false;
      }
      if (msgBox) {
        delete msgBox.dataset.locked;
        msgBox.style.display = 'none';
      }
      return true;
    }

export function recordClientLoginAttempt() {
      let attempts = [];
      try {
        attempts = JSON.parse(localStorage.getItem('steno_login_attempts') || '[]');
      } catch (e) {
        attempts = [];
      }
      attempts.push(Date.now());
      try { localStorage.setItem('steno_login_attempts', JSON.stringify(attempts)); } catch (_e) {}
    }

export let _pendingMfaLoginState = null;

export function isActionBlockedByUnverifiedEmail(actionLabel = 'using portal features') {
      if (!portalState.currentUser) return false;
      if (isUserEmailAlreadyVerified(portalState.currentUser)) return false;
      showToast(`🔒 Email Verification Required: Please Verify Your Email (${portalState.currentUser.email || 'Registered Email'}) in the banner at the top of the Dashboard before ${actionLabel}.`);
      if (portalState.activeTab !== 'dashboard') {
        navigateTo('dashboard');
      } else {
        syncUnverifiedEmailPortalLockUI(true);
      }
      return true;
    }

export let _inPortalOtpSentOnceForUser = '';

export function syncVerifiedBadgesAcrossPortal(verifiedState) {
      const emailVer = portalState.currentUser ? isUserEmailAlreadyVerified(portalState.currentUser) : Boolean(verifiedState);
      const mobileVer = portalState.currentUser ? isUserMobileAlreadyVerified(portalState.currentUser) : false;
      const bothVer = emailVer && mobileVer;

      const headerBadge = document.getElementById('header-user-verified-badge');
      if (headerBadge) {
        headerBadge.style.display = emailVer ? 'inline-flex' : 'none';
        headerBadge.style.alignItems = 'center';
        headerBadge.style.gap = '3px';
        headerBadge.innerHTML = bothVer ? '✅ Email &amp; Mobile Verified' : '✅ Email Verified';
      }

      setBadgeVerifiedState(document.getElementById('prof-email-verified-badge'), emailVer, 'Email');
      setBadgeVerifiedState(document.getElementById('prof-mobile-verified-badge'), mobileVer, 'WhatsApp Mobile');
      setBadgeVerifiedState(document.getElementById('dash-email-verified-status-pill'), emailVer, '📧 Email');
      setBadgeVerifiedState(document.getElementById('dash-mobile-verified-status-pill'), mobileVer, '📱 Mobile (WhatsApp)');

      const mobileMandatory = Boolean(window._rpMandatoryMobileVerification || (portalState.globalData && portalState.globalData.mandatoryMobileVerification));
      const needsMobileVerify = mobileMandatory && !mobileVer;
      const profQuickVerifyBtn = document.getElementById('prof-existing-user-verify-box') || document.getElementById('prof-unverified-quick-action');
      if (profQuickVerifyBtn) {
        profQuickVerifyBtn.style.display = (portalState.currentUser && (!emailVer || needsMobileVerify)) ? 'block' : 'none';
      }
      const dashVerifyBtn = document.getElementById('btn-dash-verify-existing-user');
      if (dashVerifyBtn) {
        dashVerifyBtn.style.display = (portalState.currentUser && (!emailVer || needsMobileVerify)) ? 'inline-flex' : 'none';
      }

      const dashWelcomeBadge = document.getElementById('dash-user-verified-badge');
      if (dashWelcomeBadge) {
        dashWelcomeBadge.style.display = emailVer ? 'inline-flex' : 'none';
        dashWelcomeBadge.innerHTML = bothVer ? '✅ Email &amp; WhatsApp Verified' : '✅ Email Verified';
      }
    }

export function syncUnverifiedEmailPortalLockUI(scrollIntoViewIfLocked = false) {
      const lockBanner = document.getElementById('unverified-email-lock-banner');
      if (!portalState.currentUser) {
        if (lockBanner) lockBanner.style.display = 'none';
        syncVerifiedBadgesAcrossPortal(false);
        return;
      }
      const emailVer = isUserEmailAlreadyVerified(portalState.currentUser);
      const mobileVer = isUserMobileAlreadyVerified(portalState.currentUser);
      syncVerifiedBadgesAcrossPortal(emailVer);

      setBadgeVerifiedState(document.getElementById('banner-email-verify-status-pill') || document.getElementById('banner-email-verify-pill'), emailVer, '📧 Email');
      setBadgeVerifiedState(document.getElementById('banner-mobile-verify-status-pill') || document.getElementById('banner-mobile-verify-pill'), mobileVer, '📱 Mobile (WhatsApp)');

      // Dim non-dashboard nav buttons while email is unverified
      document.querySelectorAll('.nav-tab-btn').forEach(btn => {
        const t = btn.getAttribute('data-tab');
        if (!t || t === 'dashboard') {
          btn.style.opacity = '1';
          return;
        }
        btn.style.opacity = emailVer ? '1' : '0.45';
        btn.title = emailVer ? '' : '🔒 Verify Your Email To Unlock This Tab';
      });

      if (!lockBanner) return;
      if (emailVer) {
        lockBanner.style.display = 'none';
        return;
      }

      lockBanner.style.display = 'block';
      const emailDisplay = document.getElementById('unverified-lock-user-email');
      if (emailDisplay) emailDisplay.innerText = portalState.currentUser.email || portalState.currentUser.userId || 'your registered email';
      const mobileDisplay = document.getElementById('unverified-lock-user-mobile');
      if (mobileDisplay) mobileDisplay.innerText = portalState.currentUser.mobile ? ('+91-' + portalState.currentUser.mobile) : 'your registered mobile';

      const targetKey = (portalState.currentUser.email || '') + '|' + (portalState.currentUser.mobile || '');
      if (_inPortalOtpSentOnceForUser !== targetKey) {
        _inPortalOtpSentOnceForUser = targetKey;
        sendInPortalEmailVerificationOtp(true);
      }

      if (scrollIntoViewIfLocked) {
        try {
          lockBanner.scrollIntoView({ behavior: 'smooth', block: 'start' });
          document.getElementById('inportal-email-verify-otp-input')?.focus();
        } catch (e) {}
      }
    }

export async function sendInPortalEmailVerificationOtp(silentAuto = false) {
      if (!portalState.currentUser) return;
      return rpWithActionLock('inportal_send_verify_otp', null, async () => {
      const targetEmail = portalState.currentUser.email || portalState.currentUser.userId || 'user';
      const targetMobile = portalState.currentUser.mobile || '';
      const res = await apiCall('sendMfaOtp', {
        userId: portalState.currentUser.userId,
        email: portalState.currentUser.email,
        mobile: targetMobile,
        identifier: portalState.currentUser.email || portalState.currentUser.userId
      }, Boolean(silentAuto));

      const hintBox = document.getElementById('unverified-email-otp-hint');
      if (hintBox && res) {
        hintBox.style.display = 'block';
        hintBox.innerHTML = `📧 6-Digit Email OTP dispatched to <strong>${window.escapeHtml(targetEmail)}</strong>. Please check your inbox.`;
      }

      window._inPortalWaOtpRequired = Boolean(res && res.whatsappOtpRequired);
      const waOtpEl = document.getElementById('inportal-wa-verify-otp-input');
      if (waOtpEl) {
        waOtpEl.style.display = window._inPortalWaOtpRequired ? 'block' : 'none';
        if (!window._inPortalWaOtpRequired) waOtpEl.value = '';
      }
      const waBox = document.getElementById('unverified-wa-free-link-box') || document.getElementById('unverified-wa-otp-card');
      if (waBox) {
        if (res && res.whatsappOtpRequired) {
          waBox.style.display = 'block';
          waBox.innerHTML = `<div style="font-size:12px; color:#047857; font-weight:700;">📧 6-Digit Mobile Verification OTP for +91-${window.escapeHtml(targetMobile)} sent to your registered email.</div>`;
        } else {
          waBox.style.display = 'none';
        }
      }
      if (!silentAuto) {
        showToast((res && res.message) ? res.message : `📧 6-Digit Verification OTP Sent To ${targetEmail}!`);
      }
      });
    }

export async function verifyInPortalEmailOtpNow() {
      if (!portalState.currentUser) return;
      return rpWithActionLock('inportal_verify_otp', null, async () => {
      const emailVer = isUserEmailAlreadyVerified(portalState.currentUser);
      const mobileVer = isUserMobileAlreadyVerified(portalState.currentUser);
      const waRequired = Boolean(window._inPortalWaOtpRequired);
      const emailCode = (document.getElementById('inportal-email-verify-otp-input')?.value || '').trim();
      const mobileCode = (document.getElementById('inportal-wa-verify-otp-input')?.value || '').trim();

      if (!emailVer && emailCode.length !== 6) {
        showToast('⚠️ Please Enter The 6-Digit Email OTP.');
        document.getElementById('inportal-email-verify-otp-input')?.focus();
        return;
      }
      if (!mobileVer && waRequired && mobileCode.length !== 6 && emailVer) {
        showToast('⚠️ Please Enter The 6-Digit Mobile OTP.');
        document.getElementById('inportal-wa-verify-otp-input')?.focus();
        return;
      }

      const res = await apiCall('verifyMfaOtp', {
        userId: portalState.currentUser.userId,
        identifier: portalState.currentUser.email || portalState.currentUser.userId,
        code: emailCode,
        otpCode: emailCode,
        mobileOtpCode: mobileCode,
        deviceId: CLIENT_DEVICE_ID
      }, false, 0);

      if (res && res.success === true && res.verified === true && !res.deduplicated && !res.inProgress) {
        if (emailCode.length === 6 || res.emailVerified) {
          markUserEmailVerified(portalState.currentUser.email, portalState.currentUser.userId);
          portalState.currentUser.emailVerified = true;
        }
        if (mobileCode.length === 6 || res.mobileVerified || !waRequired) {
          markUserMobileVerified(portalState.currentUser.mobile, portalState.currentUser.userId);
          portalState.currentUser.mobileVerified = true;
        }
        portalState.currentUser.preferences = {
          ...(portalState.currentUser.preferences || {}),
          emailVerified: isUserEmailAlreadyVerified(portalState.currentUser),
          mobileVerified: isUserMobileAlreadyVerified(portalState.currentUser),
          mfaEnabled: false
        };
        const safePersistUser = { ...portalState.currentUser };
        delete safePersistUser.password;
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(safePersistUser);

        const eIn = document.getElementById('inportal-email-verify-otp-input');
        const mIn = document.getElementById('inportal-wa-verify-otp-input');
        if (eIn) eIn.value = '';
        if (mIn) mIn.value = '';
        syncUnverifiedEmailPortalLockUI(false);
        logPortalAction('DUAL_VERIFIED_IN_PORTAL', `Verified Email/Account for ${portalState.currentUser.email}`);
        showToast('✅ Verification Complete! Verified Badges Awarded.');
      } else {
        showToast((res && res.message) || '❌ Invalid Or Expired 6-Digit OTP.');
      }
      });
    }

export function completePortalLoginSuccess(userObj, passwordStr, forceMarkVerified = false) {
      window._lastSuccessfulLoginAt = Date.now();
      try {
        sessionStorage.setItem('rp_static_login_ts_v1', String(Date.now()));
        if (typeof window.hideStaticSessionRenewalBanner === 'function') window.hideStaticSessionRenewalBanner();
      } catch (_tsErr) {}
      try { localStorage.removeItem('steno_login_attempts'); } catch (_e) {}
      const msgBox = document.getElementById('login-rate-limit-msg');
      if (msgBox) {
        delete msgBox.dataset.locked;
        msgBox.style.display = 'none';
      }
      const unvNotice = document.getElementById('login-unverified-email-notice');
      if (unvNotice) unvNotice.style.display = 'none';
      const signupErr = document.getElementById('signup-error-box');
      if (signupErr) { signupErr.style.display = 'none'; signupErr.textContent = ''; }
      const mfaErr = document.getElementById('mfa-error');
      if (mfaErr) { mfaErr.style.display = 'none'; mfaErr.textContent = ''; }
      const termBanner = document.getElementById('auth-security-termination-banner');
      if (termBanner) {
        termBanner.classList.add('hidden');
        termBanner.style.display = 'none';
      }

      const roleStr = String((userObj && (userObj.role || userObj.Role)) || 'user').toLowerCase();
      const isSuperAdminAccount = (roleStr === 'superadmin');
      const wasEmailVerified = Boolean(forceMarkVerified || isSuperAdminAccount || isUserEmailAlreadyVerified(userObj));
      const wasMobileVerified = Boolean(forceMarkVerified || isSuperAdminAccount || isUserMobileAlreadyVerified(userObj) || (userObj && userObj.mobileVerified === true));

      if (userObj && wasEmailVerified) {
        markUserEmailVerified(userObj.email, userObj.userId);
        userObj.emailVerified = true;
      }
      if (userObj && wasMobileVerified) {
        markUserMobileVerified(userObj.mobile, userObj.userId);
        userObj.mobileVerified = true;
      }
      if (userObj) {
        userObj.preferences = {
          ...(userObj.preferences || {}),
          emailVerified: wasEmailVerified,
          mobileVerified: wasMobileVerified,
          mfaEnabled: false
        };
      }

      const sanitizedUser = { ...(userObj || {}) };
      delete sanitizedUser.password;
      const syncedToken = String(sanitizedUser.sessionToken || sanitizedUser.token || '').trim();
      const mustChangePwFlag = Boolean(
        sanitizedUser.mustChangePassword === true ||
        (sanitizedUser.preferences && sanitizedUser.preferences.mustChangePassword === true)
      );
      portalState.currentUser = {
        ...sanitizedUser,
        role: sanitizedUser.role || sanitizedUser.Role || 'user',
        token: syncedToken || sanitizedUser.token || '',
        sessionToken: syncedToken || sanitizedUser.sessionToken || '',
        emailVerified: wasEmailVerified,
        mobileVerified: wasMobileVerified,
        mustChangePassword: mustChangePwFlag
      };
      registerSingleDeviceSession(portalState.currentUser);
      ensureSessionVerifyLoopRunning();
      try {
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        localStorage.removeItem('rp_admin_saved_passwords_v1');
      } catch (e) {}
      try {
        const loginGoalVal = parseInt(
          (portalState.currentUser && (portalState.currentUser.dailyGoalTarget || portalState.currentUser.DailyGoalTarget || (portalState.currentUser.preferences && portalState.currentUser.preferences.dailyGoalTarget))) || 0,
          10
        );
        if (portalState.currentUser && portalState.currentUser.userId && loginGoalVal >= 50 && loginGoalVal <= 25000) {
          localStorage.setItem(`rp_daily_goal_${portalState.currentUser.userId}`, String(loginGoalVal));
        }
      } catch (e) {}
      try {
        const gLoader = document.getElementById('global-loader');
        if (gLoader) gLoader.style.display = 'none';
      } catch (_gl) {}
      try {
        if (typeof window.restorePortalModalsForAuthenticatedSession === 'function') {
          window.restorePortalModalsForAuthenticatedSession();
        }
        if (typeof window.resetMaterialSessionLocksAndSyncState === 'function') {
          window.resetMaterialSessionLocksAndSyncState();
        }
      } catch (_modalResetErr) {}
      try { if (typeof hydrateFastPortalCache === 'function') hydrateFastPortalCache(); } catch (_hcErr) {}
      try { setupAuthenticatedUI(); } catch (e) { console.warn('[RP Skill auth] setupAuthenticatedUI warning:', e); }
      try { navigateTo('dashboard'); } catch (e) { console.warn('[RP Skill auth] navigateTo dashboard warning:', e); }
      // Launch background dashboard fetch via microtask while deferring heavy cloud preference/vault merge past initial paint
      queueMicrotask(() => {
        try {
          if (typeof syncPortalDataInBackground === 'function') syncPortalDataInBackground(true);
        } catch (_syncErr) {}
      });
      setTimeout(() => {
        try {
          if (portalState.currentUser && portalState.currentUser.preferences && typeof applyUserCloudStateFromBackend === 'function') {
            applyUserCloudStateFromBackend(portalState.currentUser.preferences);
          }
        } catch (_prefErr) {}
      }, 16);
      // Pre-warm static Admin chunk immediately after dashboard paint (zero GAS load) & defer API calls to avoid lock contention
      const loginRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      if (loginRoleLow === 'admin' || loginRoleLow === 'superadmin') {
        const prewarmStaticChunk = () => {
          try { prewarmAdminViewChunk(); } catch (_chErr) {}
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(prewarmStaticChunk, { timeout: 600 });
        } else {
          setTimeout(prewarmStaticChunk, 120);
        }
      }
      const _isSlowLoginConn = (() => {
        try {
          const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
          if (!conn) return false;
          const eff = String(conn.effectiveType || '').toLowerCase();
          return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
        } catch (_cErr) {
          return false;
        }
      })();
      setTimeout(() => {
        const prewarm = () => {
          // On slow/low-data connections or while the primary dashboard fetch is still in flight, avoid stacking concurrent heavy requests
          try {
            const hasRulesAlready = Boolean(portalState.allEvaluationRules && Object.keys(portalState.allEvaluationRules).length > 0);
            if (!hasRulesAlready && !_inFlightDashboardSyncPromise && typeof window.ensureEvaluationRulesHydrated === 'function' && !_isSlowLoginConn) {
              window.ensureEvaluationRulesHydrated('').catch(() => {});
            }
          } catch (_evalErr) {}
          if (_isSlowLoginConn) return;
          if (_inFlightDashboardSyncPromise) {
            Promise.resolve(_inFlightDashboardSyncPromise)
              .catch(() => {})
              .finally(() => {
                if ((loginRoleLow === 'admin' || loginRoleLow === 'superadmin') && portalState.activeTab !== 'admin') {
                  try { loadAdminData(true); } catch (_adErr) {}
                }
              });
            return;
          }
          if (loginRoleLow === 'admin' || loginRoleLow === 'superadmin') {
            try { loadAdminData(true); } catch (_adErr) {}
          }
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(prewarm, { timeout: 2500 });
        } else {
          prewarm();
        }
      }, 1800);
      const mobileMandatory = Boolean(window._rpMandatoryMobileVerification || (portalState.globalData && portalState.globalData.mandatoryMobileVerification));
      const needsMobileBlock = mobileMandatory && !wasMobileVerified;
      // Defer non-critical demo seeding, audit & notification calls so Dashboard renders instantaneously (0ms wait)
      setTimeout(() => {
        try { ensurePortalDataArrays(); } catch (e) {}
        try { syncUnverifiedEmailPortalLockUI(!wasEmailVerified || needsMobileBlock); } catch (e) {}
        try { renderUnsyncedTestRetryBanner(); } catch (e) {}
      }, 120);
      setTimeout(() => {
        try { pushPortalNotification('Secure Session Active', `Welcome back, ${portalState.currentUser.name || 'Candidate'}! Single-device & live block protection active.`, 'security'); } catch (e) {}
      }, 900);
      if (typeof window.retryFailedTestSubmissionsNow === 'function') {
        setTimeout(() => { try { window.retryFailedTestSubmissionsNow(true); } catch (e) {} }, 2200);
      }
      if (!wasEmailVerified || needsMobileBlock) {
        showToast(`🔐 Welcome ${portalState.currentUser.name || 'Candidate'}! Please Verify Your Email ID From Profile Section.`);
      } else if (mustChangePwFlag) {
        showToast('🔑 Security Notice: You signed in with a temporary onboarding password. Please set your own password in Profile.');
      }
    }

export function normalizeClientLoginIdentifier(rawInput) {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return '';
      if (trimmed.includes('@')) return trimmed.toLowerCase();
      const digitsOnly = trimmed.replace(/\D/g, '');
      if (/^[+\d\s\-().]+$/.test(trimmed)) {
        if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) return digitsOnly.slice(2);
        if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) return digitsOnly.slice(1);
        if (digitsOnly.length === 10) return digitsOnly;
      }
      return trimmed;
    }

portalState._loginInProgress = false;

export async function handleLoginSubmit() {
      if (portalState._loginInProgress) return;
      if (!checkClientLoginRateLimit()) return;

      const idField = document.getElementById('login-identifier');
      const passField = document.getElementById('login-password');
      const msgBox = document.getElementById('login-rate-limit-msg');
      const rawIdentifier = String(idField?.value || '').trim();
      const identifier = normalizeClientLoginIdentifier(rawIdentifier);
      const password = String(passField?.value || '');

      const showLoginErr = (msg, focusEl) => {
        if (msgBox) {
          delete msgBox.dataset.locked;
          msgBox.innerText = msg;
          msgBox.style.display = 'block';
        }
        if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
        showToast(msg);
      };

      if (!identifier) {
        showLoginErr('Please Enter Your Registered Email ID Or 10-Digit Mobile Number.', idField);
        return;
      }
      if (!password) {
        showLoginErr('Please Enter Your Password.', passField);
        return;
      }

      const loginBtn = document.getElementById('btn-login-submit');
      if (msgBox) {
        delete msgBox.dataset.locked;
        msgBox.style.display = 'none';
      }

      portalState._loginInProgress = true;
      if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Logging In...';
      }

      try {
        if (typeof window.startSlowBackendGuard === 'function') window.startSlowBackendGuard('login');
        // Fast single-attempt login (no 40s retry cascade)
        const res = await apiCall('login', { identifier, password, deviceId: CLIENT_DEVICE_ID, deviceName: CLIENT_DEVICE_NAME, requireMfa: false, mfaVerified: false }, true, 0, 220);

        if (res && (res.success || res.mfaRequired)) {
          const baseUser = (res.user && typeof res.user === 'object') ? { ...res.user } : {
            userId: res.userId || identifier,
            name: res.name || 'Candidate',
            email: res.email || (identifier.includes('@') ? identifier : ''),
            mobile: res.mobile || (identifier.includes('@') ? '' : identifier),
            role: res.role || 'user',
            batch: res.batch || '',
            permissions: res.permissions || '',
            preferences: res.userPrefs || res.userPreferences || {}
          };
          const resolvedTok = String(res.sessionToken || baseUser.sessionToken || baseUser.token || '').trim();
          if (resolvedTok) {
            baseUser.sessionToken = resolvedTok;
            baseUser.token = resolvedTok;
          }
          if (!baseUser.role && res.role) baseUser.role = res.role;
          if (res.userPreferences && typeof res.userPreferences === 'object') {
            baseUser.preferences = { ...(baseUser.preferences || {}), ...res.userPreferences };
          }
          const candidateUser = baseUser;

          const roleLower = String(candidateUser.role || 'user').toLowerCase();
          const waRequired = Boolean(res.whatsappOtpRequired);
          const staff2faRequired = Boolean(res.staff2faRequired === true);
          const serverExplicitlyRequiresMfa = Boolean(
            staff2faRequired || (
              roleLower !== 'superadmin' && (
                res.mfaRequired === true ||
                res.verificationRequired === true ||
                res.emailVerificationRequired === true ||
                (waRequired && res.mobileVerificationRequired === true)
              )
            )
          );

          const emailAlreadyVerified =
            !staff2faRequired && (
              roleLower === 'superadmin' ||
              res.emailVerified === true ||
              (res.user && res.user.emailVerified === true && !res.emailVerificationRequired) ||
              (res.emailVerified !== false && !res.emailVerificationRequired && isUserEmailAlreadyVerified(candidateUser))
            );

          const mobileAlreadyVerified =
            staff2faRequired ||
            roleLower === 'superadmin' ||
            res.mobileVerified === true ||
            (res.user && res.user.mobileVerified === true && !res.mobileVerificationRequired) ||
            (res.mobileVerified !== false && !waRequired && !res.mobileVerificationRequired && isUserMobileAlreadyVerified(candidateUser));

          if (!staff2faRequired && emailAlreadyVerified) markUserEmailVerified(candidateUser.email, candidateUser.userId);
          if (!staff2faRequired && mobileAlreadyVerified) markUserMobileVerified(candidateUser.mobile, candidateUser.userId);

          if (staff2faRequired || (serverExplicitlyRequiresMfa && (!emailAlreadyVerified || !mobileAlreadyVerified))) {
            const userEmail = candidateUser.email || identifier;
            const userMobile = candidateUser.mobile || '';
            openMfaVerificationScreen({
              verificationReason: staff2faRequired ? 'STAFF_2FA' : 'LOGIN_DUAL_VERIFY',
              userId: candidateUser.userId || '',
              name: candidateUser.name || 'Candidate',
              email: userEmail,
              mobile: userMobile,
              maskedEmail: userEmail,
              identifier: userEmail,
              password: '',
              emailVerified: staff2faRequired ? false : emailAlreadyVerified,
              mobileVerified: staff2faRequired ? true : mobileAlreadyVerified,
              whatsappOtpRequired: staff2faRequired ? false : waRequired,
              pendingUser: candidateUser,
              promptMessage: staff2faRequired
                ? `Staff 2FA is enabled. Enter the 6-digit security OTP sent to ${userEmail} to complete your ${roleLower.toUpperCase()} login.`
                : ((!emailAlreadyVerified && !mobileAlreadyVerified && waRequired)
                    ? `Account Verification: Enter the 6-digit Email OTP and Mobile Verification OTP sent to ${userEmail}.`
                    : `Your Email ID (${userEmail}) is not verified yet! Please check your inbox and enter the 6-digit Email OTP below.`)
            });
            showToast(staff2faRequired
              ? '🔐 Staff 2FA Required: Check your registered email for the 6-digit security code.'
              : '🔐 A 6-Digit Verification OTP Has Been emailed To Your Registered Address.');
            return;
          }

          completePortalLoginSuccess(candidateUser, password, true);
          return;
        }

        const isNetErr = Boolean(res && res.networkError);
        if (!isNetErr) {
          recordClientLoginAttempt();
        }
        const failMsg = (isNetErr && res.timedOut)
          ? 'Slow connection detected — login request timed out. Please retry in a few seconds.'
          : (isNetErr
              ? (res.message || 'Unable To Reach Server. Please Try Again.')
              : ((res && res.message) || 'Invalid Email / Mobile / Password. Please Check Your Credentials And Try Again.'));
        if (msgBox) {
          msgBox.innerText = `⚠️ ${failMsg}`;
          msgBox.style.display = 'block';
        }
        if (!isNetErr && typeof pushAdminRealtimeNotification === 'function') {
          pushAdminRealtimeNotification({
            type: 'SECURITY_VIOLATION',
            title: '🚨 Failed Login Attempt',
            message: `Failed login attempt for "${identifier}" from ${CLIENT_DEVICE_NAME}.`,
            userName: identifier,
            userId: 'ANONYMOUS',
            timestamp: new Date().toISOString()
          });
        }
        showToast(`⚠️ ${failMsg}`);
      } catch (err) {
        const errText = 'Login Error: ' + (err && err.message ? err.message : 'Please Try Again.');
        if (msgBox) {
          msgBox.innerText = `⚠️ ${errText}`;
          msgBox.style.display = 'block';
        }
        showToast(`⚠️ ${errText}`);
      } finally {
        if (typeof window.clearSlowBackendGuard === 'function') window.clearSlowBackendGuard('login');
        portalState._loginInProgress = false;
        if (loginBtn) {
          loginBtn.disabled = false;
          loginBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Log In';
        }
        showLoader(false);
      }
    }

portalState._mfaVerifyInProgress = false;

export async function handleMfaVerifySubmit(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (portalState._mfaVerifyInProgress) return;
      const errEl = document.getElementById('mfa-error');
      const submitBtn = document.getElementById('btn-mfa-verify-submit');
      if (errEl) errEl.style.display = 'none';
      if (!_pendingMfaLoginState) {
        switchAuthTab('login');
        return;
      }
      const state = _pendingMfaLoginState;
      const needEmail = !state.emailVerified;
      const needMobile = !state.mobileVerified && Boolean(state.whatsappOtpRequired);
      const code = (document.getElementById('mfa-otp-input')?.value || '').trim();
      const mobileOtpCode = (document.getElementById('mfa-wa-otp-input')?.value || '').trim();

      if (needEmail && code.length < 6) {
        const msg = 'Please Enter The 6-Digit Email OTP.';
        if (errEl) { errEl.innerText = msg; errEl.style.display = 'block'; } else { showToast(msg); }
        return;
      }
      if (needMobile && mobileOtpCode.length < 6) {
        const msg = 'Please Enter The 6-Digit Mobile OTP.';
        if (errEl) { errEl.innerText = msg; errEl.style.display = 'block'; } else { showToast(msg); }
        return;
      }

      portalState._mfaVerifyInProgress = true;
      const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verifying OTP...';
      }

      let verifySucceeded = false;
      try {
        const res = await apiCall('verifyMfaOtp', {
          userId: state.userId,
          identifier: state.identifier,
          code: needEmail ? code : '',
          otpCode: needEmail ? code : '',
          mobileOtpCode: needMobile ? mobileOtpCode : '',
          deviceId: CLIENT_DEVICE_ID
        }, false, 0);

        if (res && res.success === true && res.verified === true && !res.deduplicated && !res.inProgress && (res.user || state.pendingUser)) {
          verifySucceeded = true;
          if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
          const finalUser = { ...(state.pendingUser || {}), ...(res.user || {}) };
          const resolvedTok = String(res.sessionToken || finalUser.sessionToken || finalUser.token || '').trim();
          if (resolvedTok) {
            finalUser.sessionToken = resolvedTok;
            finalUser.token = resolvedTok;
          }
          if (!finalUser.role && res.role) finalUser.role = res.role;
          if (!finalUser.batch && res.batch) finalUser.batch = res.batch;
          const emailNowVerified = Boolean(needEmail || res.emailVerified || state.emailVerified);
          const mobileNowVerified = Boolean((needMobile && mobileOtpCode.length === 6) || res.mobileVerified === true || state.mobileVerified === true || !needMobile);
          if (emailNowVerified) markUserEmailVerified(finalUser.email || state.email, finalUser.userId || state.userId);
          if (mobileNowVerified) markUserMobileVerified(finalUser.mobile || state.mobile, finalUser.userId || state.userId);
          finalUser.emailVerified = emailNowVerified;
          finalUser.mobileVerified = mobileNowVerified;
          if (!finalUser.preferences || typeof finalUser.preferences !== 'object') finalUser.preferences = {};
          finalUser.preferences.emailVerified = emailNowVerified;
          finalUser.preferences.mobileVerified = mobileNowVerified;

          const wasSignupFlow = state.verificationReason === 'SIGNUP_COMPULSORY_2FA';
          if (wasSignupFlow) {
            try { document.getElementById('form-signup')?.reset(); } catch (_rErr) {}
          }
          _pendingMfaLoginState = null;
          showToast('✅ Account Verified! Redirecting To Dashboard...');
          try {
            completePortalLoginSuccess(finalUser, '', true);
          } catch (_loginTransitionErr) {
            console.warn('[RP Skill signup] Post-verify login transition warning:', _loginTransitionErr);
          }
          if (wasSignupFlow) {
            setTimeout(() => {
              try {
                if (typeof pushAdminRealtimeNotification === 'function') {
                  pushAdminRealtimeNotification({
                    type: 'NEW_USER',
                    title: '👤 New Verified User Registered',
                    message: `${finalUser.name} (${finalUser.email} / +91-${finalUser.mobile || ''}) verified 2FA OTP and completed registration.`,
                    userName: finalUser.name,
                    userId: finalUser.userId,
                    timestamp: new Date().toISOString()
                  });
                }
                logPortalAction('NEW_USER_REGISTERED', `New user verified 2FA OTP & registered: ${finalUser.name} (${finalUser.email})`, finalUser.userId, finalUser.name);
                if (typeof window.dispatchAutoCommunityJoinInvites === 'function') {
                  window.dispatchAutoCommunityJoinInvites({
                    reason: 'new_user',
                    userId: finalUser.userId,
                    userName: finalUser.name,
                    email: finalUser.email,
                    mobile: finalUser.mobile,
                    batches: String(finalUser.batch || 'RP-Trail').split(',').map(b => b.trim()).filter(Boolean)
                  });
                }
              } catch (_postRegErr) {}
            }, 600);
          }
        } else {
          const failText = (res && res.message) ? res.message : '❌ Invalid Or Expired 6-Digit OTP. Please Check Your Inbox & Try Again.';
          if (errEl) {
            errEl.innerText = failText;
            errEl.style.display = 'block';
          }
          showToast(failText);
        }
      } catch (err) {
        if (!verifySucceeded) {
          const errText = 'Verification Error: ' + (err && err.message ? err.message : 'Please Try Again.');
          if (errEl) { errEl.innerText = errText; errEl.style.display = 'block'; }
          showToast(errText);
        } else {
          console.warn('[RP Skill signup] Post-verify warning:', err);
        }
      } finally {
        portalState._mfaVerifyInProgress = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          if (origBtnHtml) submitBtn.innerHTML = origBtnHtml;
        }
        showLoader(false);
      }
    }

export async function resendMfaOtpCode() {
      if (!_pendingMfaLoginState) return;
      const res = await apiCall('sendMfaOtp', {
        userId: _pendingMfaLoginState.userId,
        email: _pendingMfaLoginState.email || _pendingMfaLoginState.identifier,
        mobile: _pendingMfaLoginState.mobile || '',
        identifier: _pendingMfaLoginState.identifier
      });
      const fallbackHint = document.getElementById('mfa-fallback-code-hint');
      if (fallbackHint && res) {
        fallbackHint.style.display = 'block';
        fallbackHint.innerHTML = `<i class="fa-solid fa-envelope-circle-check"></i> Fresh 6-digit Email OTP dispatched to <strong>${window.escapeHtml(_pendingMfaLoginState.email || _pendingMfaLoginState.identifier)}</strong>. Please check your inbox.`;
      }
      if (res) {
        _pendingMfaLoginState.whatsappOtpRequired = Boolean(res.whatsappOtpRequired);
      }
      showToast((res && res.message) ? res.message : 'New 6-Digit Verification OTP Sent To Your Email!');
    }

export let _forgetPasswordOtpStepActive = false;

export let _forgetPasswordRequiresWaOtp = false;

export function resetForgetPasswordFlow() {
      _forgetPasswordOtpStepActive = false;
      _forgetPasswordRequiresWaOtp = false;
      const otpBox = document.getElementById('forget-otp-step-box');
      const otpInput = document.getElementById('forget-otp-input');
      const waOtpInput = document.getElementById('forget-wa-otp-input');
      const waOtpGroup = document.getElementById('forget-wa-otp-group');
      const newPassInput = document.getElementById('forget-new-password');
      const hintEl = document.getElementById('forget-otp-fallback-hint');
      const waFreeBox = document.getElementById('forget-wa-otp-free-box');
      const submitBtn = document.getElementById('btn-forget-submit');
      if (otpBox) otpBox.style.display = 'none';
      if (otpInput) otpInput.value = '';
      if (waOtpInput) waOtpInput.value = '';
      if (waOtpGroup) waOtpGroup.style.display = 'none';
      if (newPassInput) newPassInput.value = '';
      if (hintEl) hintEl.style.display = 'none';
      if (waFreeBox) waFreeBox.style.display = 'none';
      if (submitBtn) {
        submitBtn.innerHTML = '<i class="fa-solid fa-envelope-circle-check"></i> Send 2FA Verification OTP';
      }
    }

portalState._forgetPasswordInProgress = false;

export async function handleForgetPasswordSubmit() {
      if (portalState._forgetPasswordInProgress) return;
      return rpWithActionLock('forget_password_submit', 'btn-forget-submit', async () => {
      const email = String(document.getElementById('forget-email')?.value || '').trim().toLowerCase();
      const rawMobile = String(document.getElementById('forget-mobile')?.value || '').trim();
      const mobile = rawMobile.replace(/\D/g, '').slice(-10);
      if (!email || mobile.length !== 10) {
        showToast('Please Enter Both Your Registered Email ID & Valid 10-Digit Mobile Number.');
        return;
      }

      const otpBox = document.getElementById('forget-otp-step-box');
      const otpInput = document.getElementById('forget-otp-input');
      const waOtpInput = document.getElementById('forget-wa-otp-input');
      const newPassInput = document.getElementById('forget-new-password');
      const hintEl = document.getElementById('forget-otp-fallback-hint');
      const waFreeBox = document.getElementById('forget-wa-otp-free-box');
      const submitBtn = document.getElementById('btn-forget-submit');

      // Step 1: Send 6-Digit Email OTP (and Mobile Verification OTP via Email if enabled)
      if (!_forgetPasswordOtpStepActive) {
        portalState._forgetPasswordInProgress = true;
        const origHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending OTP...';
        }
        try {
          const res = await apiCall('forgetPassword', { email, mobile, step: 'sendOtp' }, false, 0);
          if (res && res.success) {
            _forgetPasswordOtpStepActive = true;
            _forgetPasswordRequiresWaOtp = Boolean(res.whatsappOtpRequired);
            if (otpBox) otpBox.style.display = 'block';
            if (hintEl) {
              hintEl.style.display = 'block';
              hintEl.innerHTML = `<i class="fa-solid fa-envelope-circle-check"></i> 6-Digit Password Reset OTP dispatched to <strong>${window.escapeHtml(email)}</strong>. Please check your inbox.`;
            }
            if (waFreeBox) {
              if (_forgetPasswordRequiresWaOtp) {
                waFreeBox.style.display = 'block';
                waFreeBox.innerHTML = `<div style="font-size:12px; color:#047857; font-weight:700;">📧 6-Digit Mobile Verification OTP for +91-${window.escapeHtml(mobile)} sent to your registered email.</div>`;
              } else {
                waFreeBox.style.display = 'none';
              }
            }
            const waOtpGroup = document.getElementById('forget-wa-otp-group');
            if (waOtpGroup) waOtpGroup.style.display = _forgetPasswordRequiresWaOtp ? 'block' : 'none';
            if (waOtpInput) {
              waOtpInput.placeholder = _forgetPasswordRequiresWaOtp ? '6-Digit Mobile OTP' : 'Mobile Verification OTP';
              if (!_forgetPasswordRequiresWaOtp) waOtpInput.value = '';
            }
            if (submitBtn) {
              submitBtn.innerHTML = '<i class="fa-solid fa-check-double"></i> Verify OTP &amp; Update Password';
            }
            if (otpInput) otpInput.focus();
            showToast(res.message || `🔐 6-Digit Password Reset OTP sent to ${email}!`);
            logPortalAction('FORGET_PASSWORD_OTP_SENT', `Dispatched Forgot Password 2FA OTP to ${email}`);
          } else {
            if (submitBtn && origHtml) submitBtn.innerHTML = origHtml;
            showToast((res && res.message) || 'Either Email Or Mobile No. Is Incorrect.');
          }
        } catch (err) {
          if (submitBtn && origHtml) submitBtn.innerHTML = origHtml;
          showToast('Error Sending OTP: ' + (err && err.message ? err.message : 'Please Try Again.'));
        } finally {
          portalState._forgetPasswordInProgress = false;
          if (submitBtn) submitBtn.disabled = false;
          showLoader(false);
        }
        return;
      }

      // Step 2: Verify Email OTP (and Mobile OTP if required) and Update Password
      const enteredOtp = (otpInput ? otpInput.value : '').trim();
      const enteredWaOtp = (waOtpInput ? waOtpInput.value : '').trim();
      const newPassword = (newPassInput ? newPassInput.value : '').trim();
      if (!enteredOtp || enteredOtp.length < 6) {
        showToast('⚠️ Please Enter The 6-Digit Email OTP.');
        if (otpInput) otpInput.focus();
        return;
      }
      if (_forgetPasswordRequiresWaOtp && (!enteredWaOtp || enteredWaOtp.length < 6)) {
        showToast('⚠️ Please Enter The 6-Digit Mobile OTP.');
        if (waOtpInput) waOtpInput.focus();
        return;
      }
      if (!newPassword || newPassword.length < 8) {
        showToast('⚠️ Please Enter A New Password With At Least 8 Characters.');
        if (newPassInput) newPassInput.focus();
        return;
      }

      portalState._forgetPasswordInProgress = true;
      const origStep2Html = submitBtn ? submitBtn.innerHTML : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Updating Password...';
      }
      try {
        const res = await apiCall('forgetPassword', {
          email,
          mobile,
          step: 'verifyOtp',
          otpCode: enteredOtp,
          mobileOtpCode: enteredWaOtp,
          newPassword: newPassword
        }, false, 0);

        if (res && res.success === true && res.verified === true && !res.deduplicated && !res.inProgress) {
          markUserEmailVerified(email, '');
          markUserMobileVerified(mobile, '');
          showToast(res.message || `✅ Email & Mobile OTP Verified! Your Password Has Been Updated.`);
          logPortalAction('PASSWORD_RECOVERY_VERIFIED', `Password reset verified via Dual Email + WhatsApp 2FA for ${email}`);
          document.getElementById('form-forget')?.reset();
          resetForgetPasswordFlow();
          switchAuthTab('login');
          const loginIdEl = document.getElementById('login-identifier');
          if (loginIdEl) loginIdEl.value = email;
        } else {
          if (submitBtn && origStep2Html) submitBtn.innerHTML = origStep2Html;
          showToast((res && res.message) || '❌ Invalid Or Expired 6-Digit OTP. Password Not Updated.');
        }
      } catch (err) {
        if (submitBtn && origStep2Html) submitBtn.innerHTML = origStep2Html;
        showToast('Error Resetting Password: ' + (err && err.message ? err.message : 'Please Try Again.'));
      } finally {
        portalState._forgetPasswordInProgress = false;
        if (submitBtn) submitBtn.disabled = false;
        showLoader(false);
      }
      });
    }

export const PORTAL_NOTIFICATIONS_KEY = 'steno_portal_notifications_v1';

export const USER_ENGAGEMENT_ANALYTICS_KEY = 'steno_user_engagement_analytics_v1';

portalState._sessionEngagementTimer = null;

export let _sessionStartedAtMs = Date.now();

const _NOTIF_TYPE_LABELS = {
  AUDIO: 'Audio Dictation',
  PDF: 'PDF Material',
  PITMAN: 'Pitman Exercise',
  TYPINGTEST: 'Typing Test',
  TYPING: 'Typing Test',
  LEARNINGTYPING: 'Learning Passage',
  CBTTEST: 'CBT Exam',
  CBT: 'CBT Exam',
  VIDEOCOURSE: 'Video Lecture',
  VIDEO: 'Video Lecture',
  VIDEOS: 'Video Lecture',
  WORD: 'Shorthand Word',
  WORDS: 'Shorthand Word'
};

export function formatCleanAlertTimestamp(rawMs, fallback = '') {
  const ms = Number(rawMs || 0);
  if (!ms || Number.isNaN(ms)) return String(fallback || '').trim();
  try {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return String(fallback || '').trim();
    const day = d.getDate();
    const month = d.toLocaleString('en-US', { month: 'short' });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    return `${day} ${month}, ${time}`;
  } catch (_e) {
    return String(fallback || '').trim();
  }
}

function _stripAlertLeadingEmoji(str) {
  return String(str || '')
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\s]+/gu, '')
    .trim();
}

function _normalizeAlertTitle(rawTitle) {
  let title = _stripAlertLeadingEmoji(rawTitle);
  // Normalize legacy duplicate templates: "New Upload (AUDIO): Title" or "New AUDIO Uploaded: Title"
  const mNew1 = title.match(/^New\s+Upload\s*\(([^)]+)\)\s*:\s*(.+)$/i);
  if (mNew1) {
    const key = mNew1[1].replace(/[-_\s]/g, '').toUpperCase();
    const label = _NOTIF_TYPE_LABELS[key] || mNew1[1].trim();
    title = `New ${label}: ${mNew1[2].trim()}`;
  }
  const mNew2 = title.match(/^New\s+([A-Za-z_-]+)\s+Uploaded\s*:\s*(.+)$/i);
  if (mNew2) {
    const key = mNew2[1].replace(/[-_\s]/g, '').toUpperCase();
    const label = _NOTIF_TYPE_LABELS[key] || mNew2[1].trim();
    title = `New ${label}: ${mNew2[2].trim()}`;
  }
  const mUpd = title.match(/^Updated\s*\(([^)]+)\)\s*:\s*(.+)$/i);
  if (mUpd) {
    const key = mUpd[1].replace(/[-_\s]/g, '').toUpperCase();
    const label = _NOTIF_TYPE_LABELS[key] || mUpd[1].trim();
    title = `Updated ${label}: ${mUpd[2].trim()}`;
  }
  title = title.replace(/^Live Alert\s*\/\s*Announcement\s*:/i, 'Live Alert:');
  title = title.replace(/^New Homework Assigned\s*:/i, 'New Homework:');
  return title.trim() || 'Portal Alert';
}

function _normalizeAlertBody(rawBody) {
  return String(rawBody || '')
    .replace(/\s*\(?\s*Auto-removes\s+after\s+7\s+days\.?\s*\)?\.?/gi, '')
    .replace(/\s*\(?\s*7-Day\s+TTL\s*\)?/gi, '')
    .replace(/\s*[•·|]\s*Click to open\s*/gi, '')
    .replace(/\s*[•·|]\s*Available now\s*$/gi, '')
    .replace(/\bSubtab:\s*/gi, '')
    .replace(/\bMedium:\s*/gi, '')
    .replace(/\s*[•|]\s*/g, ' · ')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/^[\s·]+|[\s·]+$/g, '')
    .trim();
}

function _getAlertDedupeKey(n) {
  if (!n || typeof n !== 'object') return '';
  const idStr = String(n.id || '').trim();
  const upMatch = idStr.match(/^(?:UP-|upload_)([^_]+)(?:_\d+)?$/i);
  if (upMatch && upMatch[1]) {
    return `mat:${upMatch[1].toLowerCase()}`;
  }
  const normTitle = _normalizeAlertTitle(n.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const cat = String(n.category || n.type || '').toLowerCase();
  const bucket2Min = Math.floor(Number(n.createdAtMs || 0) / (2 * 60 * 1000));
  return `${cat}:${normTitle}:${bucket2Min}`;
}

function _dedupeNotificationsList(list) {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? list : [];
  const seenKeys = new Map();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    // Skip legacy TG link alert cards; Telegram links live compactly in the drawer footer
    if (String(raw.id || '').startsWith('TG-NOTIF-')) continue;
    const key = _getAlertDedupeKey(raw);
    if (key && seenKeys.has(key)) {
      const existingIdx = seenKeys.get(key);
      // Preserve read status if either copy was already read
      if (raw.read && out[existingIdx]) out[existingIdx].read = true;
      continue;
    }
    if (key) seenKeys.set(key, out.length);
    out.push(raw);
  }
  return out;
}

export function filterValid24hNotifications(list) {
      if (!Array.isArray(list)) return [];
      const now = Date.now();
      return _dedupeNotificationsList(list.filter(n => {
        if (!n || typeof n !== 'object') return false;
        if (String(n.id || '').startsWith('TG-NOTIF-')) return false;
        const createdMs = Number(n.createdAtMs || n._createdAtMs || 0);
        if (createdMs > 0 && (now - createdMs) > NOTIFICATION_TTL_24H_MS) {
          return false;
        }
        return true;
      }));
    }

export function pruneExpiredNotifications24h() {
      try {
        const raw = localStorage.getItem(PORTAL_NOTIFICATIONS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const valid = filterValid24hNotifications(parsed);
        if (valid.length !== parsed.length) {
          localStorage.setItem(PORTAL_NOTIFICATIONS_KEY, JSON.stringify(valid.slice(0, 60)));
          renderNotificationCenterUI();
        }
      } catch (e) {}
    }

if (typeof window !== 'undefined') {
  if (window.__rpNotifPruneInterval) clearInterval(window.__rpNotifPruneInterval);
  window.__rpNotifPruneInterval = setInterval(() => {
    if (
      (typeof document !== 'undefined' && (
        document.hidden ||
        document.body.classList.contains('cbt-exam-fullscreen-lock') ||
        document.body.classList.contains('immersive-fullscreen-lock')
      )) ||
      !portalState.currentUser
    ) return;
    pruneExpiredNotifications24h();
  }, 60 * 1000);
}

export function getPortalNotificationsList() {
      try {
        const raw = localStorage.getItem(PORTAL_NOTIFICATIONS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = filterValid24hNotifications(parsed);
            if (valid.length !== parsed.length) {
              localStorage.setItem(PORTAL_NOTIFICATIONS_KEY, JSON.stringify(valid.slice(0, 60)));
            }
            return valid;
          }
        }
      } catch (e) {}
      return [];
    }

export function savePortalNotificationsList(list) {
      try {
        const valid = filterValid24hNotifications(list || []);
        localStorage.setItem(PORTAL_NOTIFICATIONS_KEY, JSON.stringify(valid.slice(0, 60)));
      } catch (e) {}
    }

function isPortalAlertsEnabledForCurrentRole() {
      try {
        const raw = localStorage.getItem('rp_role_alert_config_v1');
        if (!raw) return true;
        const cfg = JSON.parse(raw);
        if (!cfg || typeof cfg !== 'object') return true;
        const cu = portalState.currentUser || {};
        const roleLow = String(cu.role || '').toLowerCase().trim();
        let roleKey = '';
        if (roleLow === 'superadmin') roleKey = 'superadmin';
        else if (roleLow === 'admin') roleKey = 'admin';
        else if (roleLow === 'monitor' || roleLow === 'batch_monitor' || cu.isBatchMonitor === true) roleKey = 'monitor';
        else if (roleLow === 'user' || roleLow === 'student' || roleLow === 'member' || !roleLow) roleKey = 'user';
        if (!roleKey || !cfg[roleKey]) return true;
        if (cfg[roleKey].enabled === false) return false;
        return cfg[roleKey].portalAlerts !== false;
      } catch (_e) {
        return true;
      }
    }

export function pushPortalNotification(titleOrObj, message = '', category = 'info', actionTab = '') {
      const prefs = getUserCustomPreferences();
      if (prefs.realtimeAlerts === 'off') return;
      if (!isPortalAlertsEnabledForCurrentRole()) return;
      const list = getPortalNotificationsList();
      const nowMs = Date.now();

      let item = null;
      if (titleOrObj && typeof titleOrObj === 'object') {
        const createdMs = Number(titleOrObj.createdAtMs || nowMs);
        if ((nowMs - createdMs) > NOTIFICATION_TTL_24H_MS) return;
        const id = titleOrObj.id || ('notif_' + nowMs + '_' + Math.random().toString(36).slice(2, 6));
        if (String(id).startsWith('TG-NOTIF-')) return;
        if (list.some(x => x.id === id)) return;
        item = {
          id: id,
          title: _normalizeAlertTitle(titleOrObj.title || 'Portal Alert'),
          message: _normalizeAlertBody(titleOrObj.body || titleOrObj.message || ''),
          category: titleOrObj.type || titleOrObj.category || 'upload',
          icon: titleOrObj.icon || '',
          color: titleOrObj.color || '',
          actionTab: titleOrObj.targetTab || titleOrObj.actionTab || '',
          actionUrl: String(titleOrObj.actionUrl || '').trim(),
          actionLabel: String(titleOrObj.actionLabel || '').trim(),
          createdAtMs: createdMs,
          timestamp: formatCleanAlertTimestamp(createdMs),
          read: false
        };
      } else {
        item = {
          id: 'notif_' + nowMs + '_' + Math.random().toString(36).slice(2, 6),
          title: _normalizeAlertTitle(titleOrObj || 'Portal Alert'),
          message: _normalizeAlertBody(message || ''),
          category: category || 'info',
          actionTab: actionTab || '',
          actionUrl: '',
          actionLabel: '',
          createdAtMs: nowMs,
          timestamp: formatCleanAlertTimestamp(nowMs),
          read: false
        };
      }

      const itemKey = _getAlertDedupeKey(item);
      if (itemKey && list.some(x => _getAlertDedupeKey(x) === itemKey)) return;

      list.unshift(item);
      savePortalNotificationsList(list);
      renderNotificationCenterUI();
      if (typeof syncUserCloudStateToBackend === 'function') {
        syncUserCloudStateToBackend(true);
      }
    }

export function pushPortalNotificationsBatch(items) {
      if (!Array.isArray(items) || items.length === 0) return 0;
      const prefs = getUserCustomPreferences();
      if (prefs.realtimeAlerts === 'off') return 0;
      if (!isPortalAlertsEnabledForCurrentRole()) return 0;
      const list = getPortalNotificationsList();
      const existingIds = new Set(list.map(x => String(x && x.id || '')));
      const existingKeys = new Set(list.map(x => _getAlertDedupeKey(x)).filter(Boolean));
      const nowMs = Date.now();
      let addedCount = 0;

      for (let i = 0; i < items.length; i++) {
        const titleOrObj = items[i];
        if (!titleOrObj || typeof titleOrObj !== 'object') continue;
        const createdMs = Number(titleOrObj.createdAtMs || nowMs);
        if ((nowMs - createdMs) > NOTIFICATION_TTL_24H_MS) continue;
        const id = String(titleOrObj.id || ('notif_' + nowMs + '_' + i + '_' + Math.random().toString(36).slice(2, 6)));
        if (id.startsWith('TG-NOTIF-')) continue;
        if (existingIds.has(id)) continue;
        const nextItem = {
          id: id,
          title: _normalizeAlertTitle(titleOrObj.title || 'Portal Alert'),
          message: _normalizeAlertBody(titleOrObj.body || titleOrObj.message || ''),
          category: titleOrObj.type || titleOrObj.category || 'upload',
          icon: titleOrObj.icon || '',
          color: titleOrObj.color || '',
          actionTab: titleOrObj.targetTab || titleOrObj.actionTab || '',
          actionUrl: String(titleOrObj.actionUrl || '').trim(),
          actionLabel: String(titleOrObj.actionLabel || '').trim(),
          createdAtMs: createdMs,
          timestamp: formatCleanAlertTimestamp(createdMs),
          read: false
        };
        const dedupeKey = _getAlertDedupeKey(nextItem);
        if (dedupeKey && existingKeys.has(dedupeKey)) continue;
        existingIds.add(id);
        if (dedupeKey) existingKeys.add(dedupeKey);
        list.unshift(nextItem);
        addedCount++;
      }

      if (addedCount > 0) {
        savePortalNotificationsList(list);
        renderNotificationCenterUI();
        if (typeof syncUserCloudStateToBackend === 'function') {
          syncUserCloudStateToBackend(true);
        }
      }
      return addedCount;
    }

export function renderNotificationCenterUI() {
      const list = getPortalNotificationsList();
      const unreadCount = list.filter(n => !n.read).length;
      const badgeHeader = document.getElementById('header-notification-badge') || document.getElementById('header-notification-unread-badge');
      const badgeMenu = document.getElementById('menu-notification-unread-badge');
      const drawerCountPill = document.getElementById('notif-drawer-count-pill');
      if (drawerCountPill) {
        drawerCountPill.innerText = unreadCount > 0 ? `${unreadCount} Unread` : '0';
      }
      [badgeHeader, badgeMenu].forEach(b => {
        if (!b) return;
        if (unreadCount > 0) {
          b.style.display = 'inline-flex';
          b.innerText = unreadCount > 9 ? '9+' : String(unreadCount);
        } else {
          b.style.display = 'none';
        }
      });

      const listEl = document.getElementById('notification-center-list');
      const footerEl = document.getElementById('notification-center-footer');
      if (!listEl) return;

      const sanitizeUrl = (u) => (typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(u) : escapeHtml(u));

      // Compact Official Telegram links inside slim drawer footer bar so alerts show immediately at top
      if (footerEl) {
        try {
          const cu = portalState.currentUser || {};
          const isAdminUser = ['admin', 'superadmin'].includes(String(cu.role || '').toLowerCase());
          const myBatchSet = new Set(String(cu.batch || cu.Batch || 'RP-Trail').split(/[,;|]+/).map(b => b.trim().toLowerCase()).filter(Boolean));
          let tgCfg = window._rpTelegramChannelConfig || null;
          if (!tgCfg) {
            try { tgCfg = JSON.parse(localStorage.getItem('rp_telegram_channel_config_v1') || '{}'); } catch (_e) { tgCfg = {}; }
          }
          const tgLinks = [];
          if (tgCfg && tgCfg.channelLink && String(tgCfg.channelLink).trim()) {
            tgLinks.push({ label: 'Official Channel', url: String(tgCfg.channelLink).trim() });
          }
          if (tgCfg && Array.isArray(tgCfg.batchChannels)) {
            tgCfg.batchChannels.forEach((bc) => {
              const bName = String(bc && bc.batchName || '').trim();
              const bUrl = String(bc && bc.channelLink || '').trim();
              if (!bName || !bUrl || bc.enabled === false) return;
              if (!isAdminUser && !myBatchSet.has(bName.toLowerCase())) return;
              tgLinks.push({ label: bName, url: bUrl });
            });
          }
          if (tgLinks.length > 0) {
            footerEl.style.display = 'flex';
            footerEl.innerHTML = `
              <span class="rp-notif-tg-label"><i class="fa-brands fa-telegram" aria-hidden="true"></i> Telegram:</span>
              <div class="rp-notif-tg-links">
                ${tgLinks.map((t) => `<a href="${sanitizeUrl(t.url)}" target="_blank" rel="noopener noreferrer" class="rp-notif-tg-link">${escapeHtml(t.label)}</a>`).join('')}
              </div>
            `;
          } else {
            footerEl.style.display = 'none';
            footerEl.innerHTML = '';
          }
        } catch (_tgErr) {
          footerEl.style.display = 'none';
        }
      }

      if (list.length === 0) {
        listEl.innerHTML = `<div class="rp-notif-empty"><i class="fa-regular fa-bell-slash" aria-hidden="true"></i><strong>No recent alerts</strong><span>New study material, dictations, live tests, and notices appear here.</span></div>`;
        return;
      }

      listEl.innerHTML = list.map(n => {
        const iconMap = {
          upload: 'fa-cloud-arrow-up" style="color:#2563eb;',
          security: 'fa-shield-halved" style="color:#10b981;',
          livetest: 'fa-satellite-dish" style="color:#ef4444;',
          telegram: 'fa-paper-plane" style="color:#0284c7;',
          homework: 'fa-calendar-check" style="color:#f59e0b;',
          announcement: 'fa-bullhorn" style="color:#ef4444;',
          evaluation: 'fa-scale-balanced" style="color:#6366f1;',
          info: 'fa-bell" style="color:var(--primary);'
        };
        const rawIcon = String(n.icon || '').trim();
        let iconHtml = '';
        if (rawIcon && /^fa[- ]/i.test(rawIcon)) {
          iconHtml = `<i class="fa-solid ${escapeHtml(rawIcon)}" style="color:${escapeHtml(n.color || 'var(--primary)')};" aria-hidden="true"></i>`;
        } else {
          const fallbackClass = iconMap[n.category] || iconMap.info;
          iconHtml = `<i class="fa-solid ${fallbackClass}" aria-hidden="true"></i>`;
        }
        const cleanTitle = _normalizeAlertTitle(n.title || '');
        const cleanBody = _normalizeAlertBody(n.message || '');
        const cleanTime = formatCleanAlertTimestamp(n.createdAtMs, n.timestamp || '');
        const safeIdJs = String(n.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safeTabJs = String(n.actionTab || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const actionUrlHtml = n.actionUrl
          ? `<div class="rp-notif-item-action"><a href="${sanitizeUrl(n.actionUrl)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation(); markSingleNotificationRead('${safeIdJs}', '')" class="btn btn-primary btn-sm" style="background:#0284c7; border-color:#0284c7; padding:3px 9px; font-size:11px; font-weight:700; text-decoration:none;"><i class="fa-solid fa-arrow-up-right-from-square"></i> ${escapeHtml(n.actionLabel || 'Open Link')}</a></div>`
          : '';
        return `
          <div class="rp-notif-item ${n.read ? 'is-read' : 'is-unread'}" onclick="markSingleNotificationRead('${safeIdJs}', '${safeTabJs}')">
            <div class="rp-notif-item-head">
              <span class="rp-notif-item-title">
                <span class="rp-notif-item-ico">${iconHtml}</span>
                <span class="rp-notif-item-title-text">${escapeHtml(cleanTitle)}</span>
              </span>
              ${!n.read ? `<span class="rp-notif-unread-dot" aria-label="Unread"></span>` : ''}
            </div>
            ${cleanBody ? `<div class="rp-notif-item-body">${escapeHtml(cleanBody)}</div>` : ''}
            ${actionUrlHtml}
            ${cleanTime ? `<div class="rp-notif-item-time">${escapeHtml(cleanTime)}</div>` : ''}
          </div>
        `;
      }).join('');
    }

export function toggleNotificationCenterDrawer(forceState) {
      const drawer = document.getElementById('notification-center-drawer');
      if (!drawer) return;
      const show = typeof forceState === 'boolean' ? forceState : (drawer.style.display === 'none' || !drawer.style.display);
      drawer.style.display = show ? 'flex' : 'none';
      if (show) {
        pruneExpiredNotifications24h();
        renderNotificationCenterUI();
      }
    }

export function markSingleNotificationRead(id, actionTab) {
      const list = getPortalNotificationsList();
      const target = list.find(x => x.id === id);
      if (target) target.read = true;
      savePortalNotificationsList(list);
      renderNotificationCenterUI();
      if (actionTab) {
        toggleNotificationCenterDrawer(false);
        navigateTo(actionTab);
      }
    }

export function markAllNotificationsRead() {
      const list = getPortalNotificationsList().map(n => ({ ...n, read: true }));
      savePortalNotificationsList(list);
      renderNotificationCenterUI();
      showToast('All Notifications Marked As Read.');
    }

export function getUserCustomPreferences() {
      try {
        if (portalState.currentUser && portalState.currentUser.preferences && typeof portalState.currentUser.preferences === 'object') {
          return portalState.currentUser.preferences;
        }
        const raw = localStorage.getItem('steno_user_custom_prefs');
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return {
        mfaEnabled: false,
        mfaPin: '',
        defaultWpm: 80,
        defaultFontSize: 16,
        realtimeAlerts: 'on'
      };
    }

export function getEngagementAnalyticsState() {
      try {
        const raw = localStorage.getItem(USER_ENGAGEMENT_ANALYTICS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (e) {}
      return {
        totalActiveSeconds: 0,
        sessionsCount: 1,
        moduleSeconds: {
          audio: 0,
          typingtest: 0,
          pitman: 0,
          cbttest: 0,
          learningtyping: 0,
          pdf: 0,
          dashboard: 0
        },
        lastUpdatedDate: getLocalDateString()
      };
    }

export function saveEngagementAnalyticsState(state) {
      try {
        localStorage.setItem(USER_ENGAGEMENT_ANALYTICS_KEY, JSON.stringify(state));
      } catch (e) {}
    }

let _lastEngagementFlushAtMs = 0;

function flushEngagementDeltaToStorage(elapsedSec) {
      if (!portalState.currentUser || elapsedSec <= 0) return;
      const data = getEngagementAnalyticsState();
      data.totalActiveSeconds = (parseInt(data.totalActiveSeconds, 10) || 0) + elapsedSec;
      const activeView = document.querySelector('.app-view.active-view');
      const activeTabId = activeView ? activeView.id.replace('view-', '') : (portalState.activeTab || 'dashboard');
      if (!data.moduleSeconds) data.moduleSeconds = {};
      data.moduleSeconds[activeTabId] = (parseInt(data.moduleSeconds[activeTabId], 10) || 0) + elapsedSec;
      saveEngagementAnalyticsState(data);
    }

export function startUserEngagementSessionTracker() {
      _sessionStartedAtMs = Date.now();
      _lastEngagementFlushAtMs = _sessionStartedAtMs;
      const st = getEngagementAnalyticsState();
      st.sessionsCount = (parseInt(st.sessionsCount, 10) || 0) + 1;
      saveEngagementAnalyticsState(st);

      if (portalState._sessionEngagementTimer) clearInterval(portalState._sessionEngagementTimer);
      portalState._sessionEngagementTimer = setInterval(() => {
        if (
          document.hidden ||
          !portalState.currentUser ||
          document.body.classList.contains('cbt-exam-fullscreen-lock') ||
          document.body.classList.contains('immersive-fullscreen-lock')
        ) {
          _lastEngagementFlushAtMs = Date.now();
          return;
        }
        const now = Date.now();
        const deltaSec = Math.min(30, Math.max(1, Math.round((now - _lastEngagementFlushAtMs) / 1000)));
        _lastEngagementFlushAtMs = now;
        flushEngagementDeltaToStorage(deltaSec);
        if (portalState.activeTab === 'dashboard') {
          renderUserEngagementAnalyticsDashboard(false);
        }
      }, 15000);
      if (!window.__rpEngagementFlushBound) {
        window.__rpEngagementFlushBound = true;
        const flushOnLeave = () => {
          if (!portalState.currentUser || !_lastEngagementFlushAtMs) return;
          const now = Date.now();
          const deltaSec = Math.min(30, Math.floor((now - _lastEngagementFlushAtMs) / 1000));
          if (deltaSec > 0) {
            _lastEngagementFlushAtMs = now;
            flushEngagementDeltaToStorage(deltaSec);
          }
        };
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) flushOnLeave();
          else _lastEngagementFlushAtMs = Date.now();
        });
        window.addEventListener('pagehide', flushOnLeave);
      }
      renderUserEngagementAnalyticsDashboard(false);
    }

export function renderUserEngagementAnalyticsDashboard(showFeedbackToast = false) {
      const data = getEngagementAnalyticsState();
      const nowMs = Date.now();
      const curSessionSec = Math.max(1, Math.floor((nowMs - _sessionStartedAtMs) / 1000));
      const curMins = Math.floor(curSessionSec / 60);
      const curRemSec = curSessionSec % 60;
      const unflushedSec = (!document.hidden && _lastEngagementFlushAtMs > 0)
        ? Math.min(30, Math.max(0, Math.floor((nowMs - _lastEngagementFlushAtMs) / 1000)))
        : 0;
      const totalSecs = computeTotalActiveStudySeconds(data.totalActiveSeconds, unflushedSec);
      const totalMins = Math.max(1, Math.round(totalSecs / 60));
      const totalHrs = Math.floor(totalMins / 60);
      const remMins = totalMins % 60;

      const rawHist = (portalState.globalData.userHistory && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (portalState.allTestHistoryList || []);
      const myHist = portalState.currentUser
        ? rawHist.filter(h => String(h.UserID || h.userId || '') === String(portalState.currentUser.userId))
        : rawHist;
      const totalTests = myHist.length;
      const nonCbtHist = myHist.filter(h => !String(h.ExamName || '').toLowerCase().includes('cbt'));
      const avgWpm = nonCbtHist.length > 0
        ? Math.round(nonCbtHist.reduce((acc, h) => acc + (parseFloat(h.NetSpeed) || 0), 0) / nonCbtHist.length)
        : 0;
      const peakWpm = nonCbtHist.length > 0
        ? Math.round(Math.max(0, ...nonCbtHist.map(h => parseFloat(h.NetSpeed) || 0)))
        : 0;
      const avgAcc = totalTests > 0
        ? (myHist.reduce((acc, h) => acc + (parseFloat(h.AccuracyPercentage) || 0), 0) / totalTests).toFixed(1)
        : '0.0';
      const passedCount = myHist.filter(h => {
        const st = String(h.Status || h.status || '').toUpperCase();
        return st === 'PASSED' || st === 'QUALIFIED' || st === 'COMPLETED' || (parseFloat(h.AccuracyPercentage) || 0) >= 85;
      }).length;
      const qualifyRate = totalTests > 0 ? Math.round((passedCount / totalTests) * 100) : 0;
      const focusScore = Math.min(100, Math.round(65 + Math.min(20, totalMins / 3) + Math.min(15, totalTests * 2)));

      const modSec = data.moduleSeconds || {};
      const moduleLabels = {
        audio: 'Audio Steno',
        typingtest: 'Typing Exam',
        pitman: 'Pitman Book',
        cbttest: 'CBT Mock',
        learningtyping: 'Learning Tutor',
        pdf: 'PDF Library',
        dashboard: 'Dashboard'
      };
      let topModKey = 'audio';
      let topModVal = -1;
      Object.keys(moduleLabels).forEach(k => {
        const v = parseInt(modSec[k], 10) || 0;
        if (v > topModVal) {
          topModVal = v;
          topModKey = k;
        }
      });

      // Update live header pills and metric cards in #user-engagement-session-card
      const liveTimerPill = document.getElementById('user-live-session-timer-pill');
      const scorePill = document.getElementById('user-engagement-score-pill');
      const mTotalTime = document.getElementById('eng-metric-total-time');
      const mAvgWpm = document.getElementById('eng-metric-avg-wpm');
      const mPeakWpm = document.getElementById('eng-metric-peak-wpm');
      const mAvgAcc = document.getElementById('eng-metric-avg-acc');
      const mQualRate = document.getElementById('eng-metric-qualify-rate');
      const mTopMod = document.getElementById('eng-metric-top-module');
      const mSessCount = document.getElementById('eng-metric-sessions-count');

      if (liveTimerPill) liveTimerPill.innerHTML = `<i class="fa-regular fa-clock"></i> Session: ${String(curMins).padStart(2, '0')}:${String(curRemSec).padStart(2, '0')}`;
      if (scorePill) scorePill.innerHTML = `⚡ Engagement Score: ${focusScore}/100`;
      if (mTotalTime) mTotalTime.innerText = `${totalHrs}h ${remMins}m`;
      if (mAvgWpm) mAvgWpm.innerText = `${avgWpm} WPM`;
      if (mPeakWpm) mPeakWpm.innerText = `${peakWpm} WPM`;
      if (mAvgAcc) mAvgAcc.innerText = `${avgAcc}%`;
      if (mQualRate) mQualRate.innerText = `${qualifyRate}%`;
      if (mTopMod) mTopMod.innerText = moduleLabels[topModKey] || 'Typing & Steno';
      if (mSessCount) mSessCount.innerText = String(Math.max(1, parseInt(data.sessionsCount, 10) || 1) + totalTests);

      if (showFeedbackToast) {
        showToast('📊 Session Engagement Analytics Updated!');
      }
    }

window.isRuleUploadedForSection = function(ruleKey, ruleObj, targetSection) {
    if (!ruleKey || ruleKey === 'default' || ruleKey === 'ephemeral_learning_once') return false;
    if (FAKE_INJECTED_RULE_KEYS.includes(ruleKey)) return false;
    const sec = String(targetSection || '').toLowerCase().trim();
    const normSec = (sec === 'typing' || sec === 'learningtyping') ? 'typingtest' : (sec === 'cbt' ? 'cbttest' : sec);
    const lowK = String(ruleKey).toLowerCase().trim();
    const r = ruleObj || (portalState.allEvaluationRules && portalState.allEvaluationRules[ruleKey]) || {};
    const rawTab = String(r.tabType || '').toLowerCase().trim();
    const normRuleTab = rawTab === 'typing' ? 'typingtest' : (rawTab === 'cbt' ? 'cbttest' : rawTab);

    if (normRuleTab && ['audio', 'pitman', 'typingtest', 'cbttest'].includes(normRuleTab)) {
      return normRuleTab === normSec;
    }

    if (normSec === 'audio') {
      return lowK === 'audio' || lowK.startsWith('audio_') || (lowK.startsWith('exam_') && !normRuleTab);
    }
    if (normSec === 'pitman') {
      return lowK === 'pitman' || lowK.startsWith('pitman_');
    }
    if (normSec === 'typingtest') {
      return lowK === 'typingtest' || lowK.startsWith('typingtest_') || lowK.startsWith('typing_');
    }
    if (normSec === 'cbttest') {
      return lowK === 'cbttest' || lowK.startsWith('cbttest_') || lowK.startsWith('cbt_');
    }
    return false;
  };

window.getSectionEvaluationRuleKeys = function(targetSection) {
    purgeFakeInjectedRules();
    const allKeys = Object.keys(portalState.allEvaluationRules || {});
    return allKeys.filter(k => window.isRuleUploadedForSection(k, portalState.allEvaluationRules[k], targetSection));
  };

try {
    const rawSaved = localStorage.getItem('steno_user');
    if (rawSaved) {
      const parsed = JSON.parse(rawSaved);
      if (!parsed || (!parsed.userId && !parsed.token && !parsed.email && !parsed.mobile)) {
        if (typeof window.clearPortalUserStorage === 'function') window.clearPortalUserStorage(); else try { localStorage.removeItem('steno_user'); } catch (_rm) {}
        portalState.currentUser = null;
      }
    }
  } catch (e) {
    if (typeof window.clearPortalUserStorage === 'function') window.clearPortalUserStorage(); else try { localStorage.removeItem('steno_user'); } catch (_rm) {}
    portalState.currentUser = null;
  }

export function isUserAuthenticated() {
    const u = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (!u || typeof u !== 'object') return false;
    const roleLow = String(u.role || u.Role || '').trim().toLowerCase();
    const uidUp = String(u.userId || u.UserID || '').trim().toUpperCase();
    if (roleLow === 'guest' || uidUp === 'GUEST') return false;
    return Boolean(u.userId || u.token || u.email || u.mobile);
  }

export function syncAuthHeaderAndMenuVisibility() {
    const authed = isUserAuthenticated();
    document.body.classList.toggle('rp-authenticated', authed);
    document.body.classList.toggle('rp-unauthenticated', !authed);

    const menuBtn = document.getElementById('all-device-menu-btn');
    const activeBadge = document.getElementById('active-tab-header-badge');
    const navTabs = document.getElementById('main-nav-tabs');
    const authTabsList = document.getElementById('menu-authenticated-tabs-list');
    const headerControls = document.getElementById('header-user-controls');
    const bellBtn = document.getElementById('header-notification-bell-btn');
    const dmBtn = document.getElementById('header-dark-mode-toggle-btn');
    const quickBar = document.getElementById('rp-student-quick-jump-bar');

    if (!authed) {
      if (menuBtn) menuBtn.style.setProperty('display', 'none', 'important');
      if (activeBadge) activeBadge.style.setProperty('display', 'none', 'important');
      if (headerControls) headerControls.style.setProperty('display', 'none', 'important');
      if (bellBtn) bellBtn.style.setProperty('display', 'none', 'important');
      if (dmBtn) dmBtn.style.setProperty('display', 'none', 'important');
      if (quickBar) quickBar.style.setProperty('display', 'none', 'important');
      if (authTabsList) authTabsList.style.setProperty('display', 'none', 'important');
      if (navTabs) {
        navTabs.classList.remove('menu-open');
        navTabs.style.setProperty('display', 'none', 'important');
      }
      document.body.classList.remove('laptop-menu-docked');
      document.querySelectorAll('.app-view').forEach(v => {
        if (v.id !== 'view-auth') {
          v.style.display = 'none';
          v.classList.remove('active-view');
        }
      });
      const authView = document.getElementById('view-auth');
      if (authView) authView.style.display = 'block';
    } else {
      if (menuBtn) menuBtn.style.removeProperty('display');
      if (activeBadge) activeBadge.style.removeProperty('display');
      if (headerControls) headerControls.style.removeProperty('display');
      if (bellBtn) bellBtn.style.removeProperty('display');
      if (dmBtn) dmBtn.style.removeProperty('display');
      if (authTabsList) authTabsList.style.setProperty('display', 'flex', 'important');
      const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || 'user').toLowerCase().trim();
      const isAdminOrSuper = roleLow === 'admin' || roleLow === 'superadmin';
      const adminDivider = document.getElementById('admin-nav-category-divider');
      const adminNavItem = document.getElementById('admin-nav-item');
      if (adminDivider) adminDivider.style.display = isAdminOrSuper ? 'flex' : 'none';
      if (adminNavItem) adminNavItem.style.display = isAdminOrSuper ? 'flex' : 'none';
      if (navTabs) {
        const shouldDockLaptop = window.innerWidth >= 1024 && !portalState.isLaptopMenuUserHidden && !isImmersiveNavLocked();
        if (shouldDockLaptop) {
          navTabs.style.setProperty('display', 'flex', 'important');
          navTabs.style.setProperty('visibility', 'visible', 'important');
          navTabs.style.setProperty('pointer-events', 'auto', 'important');
          if (!navTabs.classList.contains('menu-open')) {
            navTabs.classList.add('menu-open');
          }
          document.body.classList.add('laptop-menu-docked');
          updateMenuTriggerButtonState(true);
        } else if (isImmersiveNavLocked() || (window.innerWidth >= 1024 && portalState.isLaptopMenuUserHidden)) {
          navTabs.classList.remove('menu-open');
          navTabs.style.setProperty('display', 'none', 'important');
          document.body.classList.remove('laptop-menu-docked');
          updateMenuTriggerButtonState(false);
        } else {
          if (document.body.classList.contains('laptop-menu-docked')) {
            closeAllDeviceNavMenu(true, false);
          } else {
            navTabs.style.removeProperty('display');
          }
        }
      }
    }
  }

// Single unified viewport resize handler (ignores vertical-only mobile keyboard resizes)
if (typeof window !== 'undefined' && !window.__rpSidebarResizeSyncBound) {
  window.__rpSidebarResizeSyncBound = true;
  let _rpSidebarResizeRaf = 0;
  let _rpLastWasDesktopWidth = window.innerWidth >= 1024;
  let _rpLastViewportWidth = window.innerWidth;
  const _syncSidebarOnViewportChange = () => {
    _rpSidebarResizeRaf = 0;
    const widthNow = window.innerWidth;
    const isDesktopNow = widthNow >= 1024;
    if (widthNow === _rpLastViewportWidth && isDesktopNow === _rpLastWasDesktopWidth) return;
    _rpLastViewportWidth = widthNow;
    const navTabs = document.getElementById('main-nav-tabs');
    if (navTabs) {
      if (isImmersiveNavLocked()) {
        closeAllDeviceNavMenu(true, false);
      } else if (isDesktopNow && !_rpLastWasDesktopWidth && isUserAuthenticated() && !portalState.isLaptopMenuUserHidden) {
        openAllDeviceNavMenu();
      } else if (!isDesktopNow && (_rpLastWasDesktopWidth || document.body.classList.contains('laptop-menu-docked'))) {
        closeAllDeviceNavMenu(true, false);
      }
    }
    _rpLastWasDesktopWidth = isDesktopNow;
  };
  const _scheduleSidebarSync = () => {
    if (!_rpSidebarResizeRaf) _rpSidebarResizeRaf = window.requestAnimationFrame(_syncSidebarOnViewportChange);
  };
  window.addEventListener('resize', _scheduleSidebarSync, { passive: true });
  window.addEventListener('orientationchange', _scheduleSidebarSync, { passive: true });
}

onDomReady(() => {
  ['login-identifier', 'login-password'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.dataset.rpWarmBound) {
      el.dataset.rpWarmBound = '1';
      el.addEventListener('focus', () => {
        try { warmGasProxyOnce(); } catch (_wErr) {}
      }, { passive: true, once: true });
    }
  });
});

document.addEventListener('click', function(e) {
    const brandEl = e.target && e.target.closest ? e.target.closest('.brand') : null;
    if (brandEl && !isUserAuthenticated()) {
      e.preventDefault();
      e.stopPropagation();
      syncAuthHeaderAndMenuVisibility();
      if (typeof switchAuthTab === 'function') switchAuthTab('login');
      if (typeof showToast === 'function') {
        showToast('🔒 Please Log In / Sign Up');
      }
    }
  }, true);







document.addEventListener('pointerdown', function(ev) {
    const target = ev.target;
    if (!target) return;

    const toastEl = document.getElementById('center-toast') || document.getElementById('toast');
    if (toastEl && toastEl.classList.contains('show') && !toastEl.contains(target)) {
      toastEl.classList.remove('show');
    }

    const drawer = document.getElementById('notification-center-drawer');
    const bellBtn = document.getElementById('header-notification-bell-btn');
    if (drawer && drawer.style.display !== 'none' && !drawer.contains(target) && !(bellBtn && bellBtn.contains(target))) {
      if (typeof window.toggleNotificationCenterDrawer === 'function') {
        window.toggleNotificationCenterDrawer(false);
      } else {
        drawer.style.display = 'none';
      }
    }

    const pwaBanner = document.getElementById('pwa-install-banner');
    if (pwaBanner && pwaBanner.style.display !== 'none' && !pwaBanner.contains(target) && !target.closest('#pwa-install-btn')) {
      pwaBanner.style.display = 'none';
    }

    ['student-notif-dropdown', 'header-notification-dropdown', 'notification-panel', 'user-notification-drawer'].forEach(id => {
      const panel = document.getElementById(id);
      if (panel && panel.style.display !== 'none' && !panel.contains(target)) {
        panel.style.display = 'none';
      }
    });
  }, true);

export function ensureHelpDeskFeedbackFormVisible() {
    const helpSubtabBar = document.getElementById('help-view-section-tabs');
    if (helpSubtabBar) helpSubtabBar.style.display = 'none';
    const promptCard = document.getElementById('help-no-tab-selected-prompt');
    if (promptCard) promptCard.style.display = 'none';
    const wrapper = document.getElementById('help-sections-wrapper');
    if (wrapper) {
      wrapper.style.display = 'grid';
      wrapper.style.gridTemplateColumns = 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))';
    }
    const fbCard = document.getElementById('help-section-feedback-card');
    if (fbCard) {
      fbCard.style.display = 'flex';
      fbCard.style.flexDirection = 'column';
    }
    const ctCard = document.getElementById('help-section-contacts-card') || document.getElementById('help-official-contacts-card');
    if (ctCard) {
      ctCard.style.display = 'flex';
      ctCard.style.flexDirection = 'column';
    }
  }

export let _rpScrollRevealObserver = null;

window.initRpScrollRevealAnimations = function (rootContainer) {
    try {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const scope = rootContainer || document.querySelector('.app-view.active') || document;
      const targets = scope.querySelectorAll('.card, .stat-card');
      if (!targets || targets.length === 0) return;

      if (reduced || typeof IntersectionObserver === 'undefined') {
        targets.forEach((el) => {
          el.classList.remove('rp-scroll-reveal');
          el.classList.add('rp-scroll-visible');
        });
        return;
      }

      if (!_rpScrollRevealObserver) {
        _rpScrollRevealObserver = new IntersectionObserver((entries, obs) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('rp-scroll-visible');
              obs.unobserve(entry.target);
            }
          });
        }, { rootMargin: '0px 0px -24px 0px', threshold: 0.04 });
      }

      const vh = window.innerHeight || 800;
      targets.forEach((el) => {
        if (el.classList.contains('rp-scroll-visible')) return;
        const rect = el.getBoundingClientRect();
        // Zero-latency rule: above-the-fold cards stay immediately visible
        if (rect.top < vh * 0.92) {
          el.classList.remove('rp-scroll-reveal');
          el.classList.add('rp-scroll-visible');
        } else {
          el.classList.add('rp-scroll-reveal');
          _rpScrollRevealObserver.observe(el);
        }
      });
    } catch (e) {}
  };

export const EXPANDABLE_SEARCH_IDS = [
    'audio-search-input',
    'pitman-search-input',
    'words-search',
    'pdf-search-input',
    'videocourse-search-input',
    'typingtest-search-input',
    'cbttest-search-input',
    'learning-exercise-search-input',
    'learning-passages-search-input',
    'typing-passage-quick-search',
    'history-search-input',
    'weak-vault-search-input',
    'livetests-search-input',
    'batch-lb-search-input',
    'cbt-rev-search-input',
    'admin-search-users',
    'admin-search-materials',
    'admin-search-subtabs',
    'admin-search-eval-rules',
    'admin-search-leaderboard',
    'admin-search-logs',
    'admin-search-feedback',
    'admin-batch-discussion-search',
    'admin-content-search',
    'admin-log-search',
    'admin-feedback-search',
    'admin-outline-replies-search',
    'admin-livetest-rank-search',
    'admin-bulk-assign-user-search',
    'admin-batch-chip-search-input',
    'transcribe-exam-rule-search-input',
    'typing-rule-search-input'
  ];

window.initExpandableSearchControls = function (rootEl) {
    const scope = rootEl || document;
    // Remove any legacy duplicate .universal-search-icon-btn if ever present
    try {
      scope.querySelectorAll('.universal-search-icon-btn').forEach((btn) => btn.remove());
    } catch (e) {}

    EXPANDABLE_SEARCH_IDS.forEach((id) => {
      const input = scope.getElementById ? scope.getElementById(id) : scope.querySelector(`#${id}`);
      if (!input || input.dataset.rpExpandSearchInit === '1') return;
      input.dataset.rpExpandSearchInit = '1';
      // Mark so injectClearIconsToInputs() never injects a second &times; button on this search input
      input.dataset.clearInjected = 'true';
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('spellcheck', 'false');
      input.setAttribute('data-lpignore', 'true');
      input.setAttribute('data-1p-ignore', 'true');
      input.setAttribute('data-bwignore', 'true');
      input.setAttribute('data-form-type', 'other');
      if (!input.getAttribute('name')) {
        input.setAttribute('name', `rp_q_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`);
      }

      // Remove any legacy #clear-<id> span already injected by injectClearIconsToInputs()
      const dupClearSpan = document.getElementById(`clear-${id}`);
      if (dupClearSpan) {
        const clearWrap = dupClearSpan.parentNode;
        dupClearSpan.remove();
        // Unwrap the redundant relative inline-flex wrapper if it only held input + clearBtn
        if (clearWrap && clearWrap.parentNode && clearWrap.children.length === 1 && clearWrap.firstElementChild === input) {
          clearWrap.parentNode.insertBefore(input, clearWrap);
          clearWrap.remove();
        }
      }
      if (id === 'transcribe-exam-rule-search-input') {
        const manualClearBtn = document.getElementById('transcribe-rule-search-clear-btn');
        if (manualClearBtn) manualClearBtn.remove();
      }

      // Strip leading magnifying-glass emoji from placeholder to prevent icon duplication
      const rawPh = input.getAttribute('placeholder') || 'Search...';
      input.setAttribute('placeholder', rawPh.replace(/^🔍\s*/, ''));

      const parent = input.parentNode;
      if (!parent) return;

      // Hide any decorative sibling magnifying-glass icons inside the immediate parent wrapper
      Array.from(parent.children || []).forEach((child) => {
        if (child === input) return;
        if (child.matches && (child.matches('i.fa-magnifying-glass, i.fa-search, .universal-search-icon-btn') || (child.tagName === 'SPAN' && child.querySelector('i.fa-magnifying-glass, i.fa-search') && !child.querySelector('input, select')))) {
          child.style.display = 'none';
        }
      });

      const wrap = document.createElement('div');
      wrap.className = 'rp-expand-search-wrap is-open';

      const box = document.createElement('div');
      box.className = 'rp-expand-search-box';

      const leadIcon = document.createElement('span');
      leadIcon.className = 'rp-expand-search-lead-icon';
      leadIcon.setAttribute('aria-hidden', 'true');
      leadIcon.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'rp-expand-search-close';
      closeBtn.title = 'Clear search';
      closeBtn.setAttribute('aria-label', 'Clear search');
      closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      closeBtn.style.display = (input.value && input.value.trim()) ? 'inline-flex' : 'none';

      // Insert wrapper right where the input lived
      parent.insertBefore(wrap, input);
      input.style.paddingLeft = '6px';
      input.style.paddingRight = '4px';
      input.style.width = '100%';
      input.style.minWidth = '0';
      box.appendChild(leadIcon);
      box.appendChild(input);
      box.appendChild(closeBtn);
      wrap.appendChild(box);

      const syncClearVis = () => {
        closeBtn.style.display = (input.value && input.value.trim().length > 0) ? 'inline-flex' : 'none';
      };

      const closeSearch = (clearValue) => {
        if (clearValue && input.value) {
          input.value = '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncClearVis();
      };

      input.addEventListener('focus', () => {
        wrap.classList.add('is-focused');
        if (typeof autoResetAdminFiltersOnSearch === 'function') {
          try { autoResetAdminFiltersOnSearch(id); } catch (e) {}
        }
      });
      input.addEventListener('blur', () => {
        wrap.classList.remove('is-focused');
      });
      input.addEventListener('input', syncClearVis);
      closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeSearch(true);
        try { input.focus(); } catch (_f) {}
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          closeSearch(true);
          input.blur();
        }
      });
    });
  };

export let offlinePauseStartMs = 0;

export let pausedAudioElements = [];

export let pausedReadOnlyTargets = [];

export let speechWasSpeaking = false;

export function isAnyExamCurrentlyActive() {
    const activeModal = document.getElementById('active-test-modal');
    if (activeModal && activeModal.style.display && activeModal.style.display !== 'none' && !activeModal.classList.contains('hidden')) {
      return true;
    }
    const cbtScreen = document.getElementById('cbt-active-interface');
    if (cbtScreen && cbtScreen.style.display && cbtScreen.style.display !== 'none' && !cbtScreen.classList.contains('hidden')) {
      return true;
    }
    if (window.isCbtExamActive) return true;
    const practiceEl = document.getElementById('learning-studio-screen-practice');
    if (practiceEl && practiceEl.style.display && practiceEl.style.display !== 'none' && practiceEl.offsetParent !== null) {
      return true;
    }
    return false;
  }

export function hideOfflineExamPauseOverlay() {
    const overlay = document.getElementById('rp-exam-offline-pause-overlay');
    if (overlay) overlay.style.display = 'none';
  }

window.pauseActiveExamForOffline = function () {
    if (!isAnyExamCurrentlyActive()) return;
    window.__rpExamRunningOffline = true;
    // Never freeze the exam timer or lock typing inputs when exam data is already preloaded locally!
    // Keep the exam smoothly playable offline and queue submission for auto-sync once internet returns.
    window.__examOfflinePaused = false;
    hideOfflineExamPauseOverlay();
    safeNotify('Offline Mode Active — Exam Continues Locally Without Interruption And Will Auto-Sync When Online.');
  };

window.resumeActiveExamAfterOnline = function () {
    const wasOffline = Boolean(window.__rpExamRunningOffline || window.__examOfflinePaused);
    window.__rpExamRunningOffline = false;
    if (window.__examOfflinePaused) {
      const pausedMs = offlinePauseStartMs > 0 ? Math.max(0, Date.now() - offlinePauseStartMs) : 0;
      offlinePauseStartMs = 0;
      if (typeof window.__shiftActiveExamStartTimers === 'function' && pausedMs > 0) {
        window.__shiftActiveExamStartTimers(pausedMs);
      }
      window.__examOfflinePaused = false;
      pausedReadOnlyTargets.forEach((inp) => {
        try { inp.readOnly = false; } catch (e) {}
      });
      pausedReadOnlyTargets = [];
      pausedAudioElements.forEach((mediaEl) => {
        try {
          const p = mediaEl.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (e) {}
      });
      pausedAudioElements = [];
      if (speechWasSpeaking) {
        try {
          if (window.speechSynthesis && window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
        } catch (e) {}
        speechWasSpeaking = false;
      }
      hideOfflineExamPauseOverlay();
    }
    if (wasOffline) {
      safeNotify('Internet Restored — Syncing Saved Exam Progress Automatically.');
    }
  };

window.addEventListener('offline', () => {
    window.pauseActiveExamForOffline();
  });

window.addEventListener('online', () => {
    window.resumeActiveExamAfterOnline();
  });

export const _activeStreamTokens = {};

export function getOrCreateStreamFooterEl(anchorId, streamKey) {
    if (!anchorId) return null;
    const anchor = document.getElementById(anchorId);
    if (!anchor) return null;

    // Clean up any legacy leaked stream footers sitting directly inside #app-viewport outside a section
    const viewport = document.getElementById('app-viewport');
    if (viewport) {
      Array.from(viewport.children).forEach(ch => {
        if (ch.classList && ch.classList.contains('rp-stream-status-footer')) {
          ch.remove();
        }
      });
    }

    // Key strictly by anchorId so static & streaming footers NEVER stack twice under the same table/list
    const cleanAnchorKey = String(anchorId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const footerId = 'rp-stream-footer-' + cleanAnchorKey;
    const isTopLevelSection = anchor.tagName === 'SECTION'
      || anchor.classList.contains('app-view')
      || (anchor.parentElement && anchor.parentElement.id === 'app-viewport');

    const tableWrap = anchor.tagName === 'TBODY'
      ? (anchor.closest('.table-responsive') || anchor.closest('table') || anchor.parentElement)
      : anchor;

    // Only deduplicate immediate sibling footers next to tableWrap (never wipe unrelated sections)
    if (!isTopLevelSection && tableWrap && tableWrap.parentNode) {
      let sibling = tableWrap.nextElementSibling;
      while (sibling && sibling.classList && sibling.classList.contains('rp-stream-status-footer')) {
        const nextSib = sibling.nextElementSibling;
        if (sibling.id !== footerId) sibling.remove();
        sibling = nextSib;
      }
    }

    let footer = document.getElementById(footerId);
    if (!footer) {
      footer = document.createElement('div');
      footer.id = footerId;
      footer.className = 'rp-stream-status-footer';
      if (isTopLevelSection) {
        anchor.appendChild(footer);
      } else if (tableWrap && tableWrap.parentNode) {
        tableWrap.parentNode.insertBefore(footer, tableWrap.nextSibling);
      }
    } else if (isTopLevelSection && footer.parentNode !== anchor) {
      anchor.appendChild(footer);
    }
    return footer;
  }

let _activeShowcaseTrackKey = 'all';
let _showcaseAutoScrollPaused = false;
let _showcaseHoverPaused = false;
let _showcaseTouchPausedUntil = 0;
let _showcaseRafId = 0;
let _showcaseLastTs = 0;
let _showcaseSubPixelCarry = 0;
let _showcaseViewportBound = false;
let _showcaseMobileTimerId = 0;
let _showcaseBootRetryCount = 0;
let _showcaseVisBound = false;
let _showcaseLastMobileMode = null;

function _isShowcaseMobileSnapMode() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(max-width: 768px)').matches;
  }
  return window.innerWidth <= 768;
}

function _syncShowcaseCardMetrics(viewport) {
  if (!viewport) return;
  const mobileSnap = _isShowcaseMobileSnapMode();
  if (mobileSnap) {
    const availW = Math.floor(viewport.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 48 : 280));
    const cardW = Math.min(312, Math.max(210, availW - 24));
    viewport.style.setProperty('--rp-showcase-card-w', `${cardW}px`);
  } else {
    viewport.style.setProperty('--rp-showcase-card-w', '296px');
  }
}

function _getShowcaseCardStep(viewport, rail) {
  const firstGroup = rail?.querySelector('.rp-showcase-marquee-group');
  const firstCard = rail?.querySelector('.rp-marquee-feature-card');
  let gapPx = 14;
  if (firstGroup && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(firstGroup);
    const parsedGap = parseFloat(cs.columnGap || cs.gap || '14');
    if (Number.isFinite(parsedGap) && parsedGap >= 0) gapPx = parsedGap;
  }
  if (firstCard) {
    const cardW = firstCard.getBoundingClientRect().width;
    if (cardW > 40) return cardW + gapPx;
  }
  return Math.max(220, Math.floor((viewport?.clientWidth || 280) * 0.85));
}

function _stopShowcaseMobileAutoAdvance() {
  if (_showcaseMobileTimerId) {
    window.clearInterval(_showcaseMobileTimerId);
    _showcaseMobileTimerId = 0;
  }
}

function _ensureShowcaseMobileAutoAdvance() {
  if (typeof window === 'undefined') return;
  if (_showcaseMobileTimerId || document.hidden || _showcaseAutoScrollPaused) return;
  _showcaseMobileTimerId = window.setInterval(() => {
    if (!_isShowcaseMobileSnapMode()) {
      _stopShowcaseMobileAutoAdvance();
      _ensureShowcaseAutoScrollLoop();
      return;
    }
    const viewport = document.getElementById('rp-showcase-marquee-viewport');
    const rail = document.getElementById('rp-showcase-marquee-rail');
    const authView = document.getElementById('view-auth');
    const isAuthVisible = !authView || (authView.style.display !== 'none' && authView.offsetParent !== null);
    if (!viewport || !rail || !document.body.contains(viewport) || !isAuthVisible || document.hidden || _showcaseAutoScrollPaused) {
      if (!isAuthVisible || !document.body.contains(viewport)) {
        _stopShowcaseMobileAutoAdvance();
      }
      return;
    }
    if (_showcaseHoverPaused || Date.now() < _showcaseTouchPausedUntil) return;
    _syncShowcaseCardMetrics(viewport);
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    if (maxScroll <= 6) return;
    const cardStep = _getShowcaseCardStep(viewport, rail);
    if (viewport.scrollLeft + cardStep >= maxScroll - 8) {
      viewport.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      viewport.scrollTo({ left: Math.min(maxScroll, viewport.scrollLeft + cardStep), behavior: 'smooth' });
    }
  }, 3000);
}

function _ensureShowcaseAutoScrollLoop() {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  if (!_showcaseVisBound && typeof document !== 'undefined') {
    _showcaseVisBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !_showcaseAutoScrollPaused) {
        const authView = document.getElementById('view-auth');
        if (authView && authView.style.display !== 'none') {
          _ensureShowcaseAutoScrollLoop();
        }
      }
    });
    let _showcaseResizeRaf = 0;
    window.addEventListener('resize', () => {
      if (_showcaseResizeRaf) return;
      _showcaseResizeRaf = window.requestAnimationFrame(() => {
        _showcaseResizeRaf = 0;
        const authView = document.getElementById('view-auth');
        if (!authView || authView.style.display === 'none') return;
        const vp = document.getElementById('rp-showcase-marquee-viewport');
        if (!vp) return;
        const mobileNow = _isShowcaseMobileSnapMode();
        if (_showcaseLastMobileMode !== null && _showcaseLastMobileMode !== mobileNow) {
          buildAuthShowcaseMarquee(_activeShowcaseTrackKey);
          return;
        }
        _syncShowcaseCardMetrics(vp);
        if (mobileNow) {
          if (_showcaseRafId) {
            window.cancelAnimationFrame(_showcaseRafId);
            _showcaseRafId = 0;
          }
          if (!_showcaseAutoScrollPaused) _ensureShowcaseMobileAutoAdvance();
        } else {
          _stopShowcaseMobileAutoAdvance();
          if (!_showcaseAutoScrollPaused) _ensureShowcaseAutoScrollLoop();
        }
      });
    }, { passive: true });
  }
  const authViewCheck = document.getElementById('view-auth');
  if (authViewCheck && (authViewCheck.style.display === 'none' || authViewCheck.offsetParent === null)) {
    if (_showcaseBootRetryCount < 12) {
      _showcaseBootRetryCount++;
      window.setTimeout(() => {
        if (!_showcaseAutoScrollPaused) _ensureShowcaseAutoScrollLoop();
      }, 220);
    }
    return;
  }
  _showcaseBootRetryCount = 0;
  // On mobile viewports, use smooth snap-to-card auto-advance across all tracks while preserving native swipe
  if (_isShowcaseMobileSnapMode()) {
    if (_showcaseRafId) {
      window.cancelAnimationFrame(_showcaseRafId);
      _showcaseRafId = 0;
    }
    _ensureShowcaseMobileAutoAdvance();
    return;
  }
  _stopShowcaseMobileAutoAdvance();
  if (_showcaseRafId || document.hidden || _showcaseAutoScrollPaused) return;
  _showcaseLastTs = 0;
  const SPEED_PX_PER_SEC = 44;

  const tick = (ts) => {
    const viewport = document.getElementById('rp-showcase-marquee-viewport');
    const rail = document.getElementById('rp-showcase-marquee-rail');
    const authView = document.getElementById('view-auth');
    const isAuthVisible = !authView || (authView.style.display !== 'none' && authView.offsetParent !== null);
    if (!viewport || !rail || !document.body.contains(viewport) || !isAuthVisible || document.hidden || _showcaseAutoScrollPaused || _isShowcaseMobileSnapMode()) {
      _showcaseRafId = 0;
      return;
    }

    if (_showcaseLastTs === 0) _showcaseLastTs = ts;
    const dtSec = Math.min(0.08, Math.max(0, (ts - _showcaseLastTs) / 1000));
    _showcaseLastTs = ts;

    const nowMs = Date.now();
    if (!_showcaseHoverPaused && nowMs >= _showcaseTouchPausedUntil) {
      const firstGroup = rail.querySelector('.rp-showcase-marquee-group');
      const loopWidth = firstGroup ? firstGroup.offsetWidth : Math.floor(rail.scrollWidth / 2);
      if (loopWidth > 20 && viewport.scrollWidth > viewport.clientWidth + 4) {
        _showcaseSubPixelCarry += SPEED_PX_PER_SEC * dtSec;
        const delta = Math.floor(_showcaseSubPixelCarry);
        if (delta >= 1) {
          _showcaseSubPixelCarry -= delta;
          let nextScroll = viewport.scrollLeft + delta;
          if (nextScroll >= loopWidth) {
            nextScroll -= loopWidth;
          }
          viewport.scrollLeft = nextScroll;
        }
      }
    }

    _showcaseRafId = window.requestAnimationFrame(tick);
  };

  _showcaseRafId = window.requestAnimationFrame(tick);
}

function _bindShowcaseViewportInteractions(viewport) {
  if (!viewport || _showcaseViewportBound) return;
  _showcaseViewportBound = true;

  viewport.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') _showcaseHoverPaused = true;
  }, { passive: true });

  viewport.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') _showcaseHoverPaused = false;
  }, { passive: true });

  viewport.addEventListener('touchstart', () => {
    _showcaseTouchPausedUntil = Date.now() + 3500;
  }, { passive: true });

  viewport.addEventListener('touchend', () => {
    _showcaseTouchPausedUntil = Date.now() + 2000;
  }, { passive: true });

  viewport.addEventListener('wheel', () => {
    _showcaseTouchPausedUntil = Date.now() + 1800;
  }, { passive: true });

  viewport.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepAuthShowcaseMarquee(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepAuthShowcaseMarquee(1);
    }
  });
}

export function buildAuthShowcaseMarquee(trackKey = _activeShowcaseTrackKey) {
    const showcase = document.getElementById('auth-user-features-showcase');
    const viewport = document.getElementById('rp-showcase-marquee-viewport');
    const rail = document.getElementById('rp-showcase-marquee-rail');
    if (!showcase || !viewport || !rail) return;

    const key = String(trackKey || 'all').trim() || 'all';
    _activeShowcaseTrackKey = key;

    const sourceTracks = Array.from(showcase.querySelectorAll('.rp-showcase-tracks-source .rp-showcase-track'));
    const cardsHtmlList = [];
    let matchedTrackCount = 0;
    let matchedTrackLabel = '';
    sourceTracks.forEach((track) => {
      const tKey = track.getAttribute('data-track') || '';
      if (key !== 'all' && tKey !== key) return;
      matchedTrackCount += 1;
      const trackNum = track.querySelector('.rp-showcase-track-num')?.textContent?.trim() || '';
      const trackTitle = track.querySelector('.rp-showcase-track-title')?.textContent?.trim() || '';
      if (key !== 'all' && !matchedTrackLabel) {
        matchedTrackLabel = trackNum ? `Track ${trackNum} · ${trackTitle}` : trackTitle;
      }
      const accent = track.style.getPropertyValue('--track-accent') || 'var(--primary)';
      track.querySelectorAll('.auth-user-feature-card').forEach((card) => {
        const clone = card.cloneNode(true);
        clone.classList.remove('rp-reveal-ready');
        clone.classList.add('rp-marquee-feature-card', 'rp-revealed');
        clone.setAttribute('data-rp-reveal-bound', '1');
        clone.style.setProperty('--track-accent', accent);
        clone.style.opacity = '1';
        clone.style.visibility = 'visible';
        const topRow = clone.querySelector('.auth-user-feature-card-top');
        if (topRow && trackNum) {
          const trackTag = document.createElement('span');
          trackTag.className = 'rp-marquee-track-label';
          trackTag.textContent = `Track ${trackNum} · ${trackTitle}`;
          clone.insertBefore(trackTag, topRow);
        }
        cardsHtmlList.push(clone.outerHTML);
      });
    });

    if (cardsHtmlList.length === 0) return;

    const statusEl = document.getElementById('rp-showcase-status-bar');
    if (statusEl) {
      const modCount = cardsHtmlList.length;
      if (key === 'all') {
        statusEl.textContent = `Showing all ${modCount} modules across ${matchedTrackCount} tracks`;
      } else {
        statusEl.textContent = `${matchedTrackLabel} · ${modCount} module${modCount === 1 ? '' : 's'}`;
      }
    }

    // On mobile snap mode, show exact unique cards without duplication; on desktop marquee, ensure enough cards for seamless loop
    const mobileSnap = _isShowcaseMobileSnapMode();
    _showcaseLastMobileMode = mobileSnap;
    let repeatedCards = cardsHtmlList.slice();
    if (!mobileSnap) {
      while (repeatedCards.length < 8) {
        repeatedCards = repeatedCards.concat(cardsHtmlList);
      }
    }
    const singleSetHtml = repeatedCards.join('');
    rail.innerHTML = `<div class="rp-showcase-marquee-group">${singleSetHtml}</div><div class="rp-showcase-marquee-group" aria-hidden="true">${singleSetHtml}</div>`;

    _syncShowcaseCardMetrics(viewport);
    viewport.scrollLeft = 0;
    _showcaseSubPixelCarry = 0;
    _showcaseBootRetryCount = 0;
    rail.classList.toggle('is-paused', _showcaseAutoScrollPaused);
    viewport.classList.add('is-ready');
    _bindShowcaseViewportInteractions(viewport);
    _ensureShowcaseAutoScrollLoop();
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        _syncShowcaseCardMetrics(viewport);
        _ensureShowcaseAutoScrollLoop();
      });
    }
  }

export function stepAuthShowcaseMarquee(direction = 1) {
    const viewport = document.getElementById('rp-showcase-marquee-viewport');
    const rail = document.getElementById('rp-showcase-marquee-rail');
    if (!viewport || !rail) return;
    _showcaseTouchPausedUntil = Date.now() + 2500;
    _syncShowcaseCardMetrics(viewport);
    const isMobile = _isShowcaseMobileSnapMode();
    const firstCard = rail.querySelector('.rp-marquee-feature-card');
    if (isMobile && firstCard) {
      const cardStep = _getShowcaseCardStep(viewport, rail);
      const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      const target = Math.max(0, Math.min(maxScroll, viewport.scrollLeft + (direction >= 0 ? cardStep : -cardStep)));
      viewport.scrollTo({ left: target, behavior: 'smooth' });
      return;
    }
    const firstGroup = rail.querySelector('.rp-showcase-marquee-group');
    const loopWidth = firstGroup ? firstGroup.offsetWidth : Math.floor(rail.scrollWidth / 2);
    const stepPx = Math.min(340, Math.max(260, Math.floor(viewport.clientWidth * 0.72)));
    let target = viewport.scrollLeft + (direction >= 0 ? stepPx : -stepPx);
    if (loopWidth > 20) {
      if (target < 0) target = Math.max(0, loopWidth + target);
      else if (target >= loopWidth) target = target - loopWidth;
    }
    viewport.scrollTo({ left: target, behavior: 'smooth' });
  }

export function toggleAuthShowcaseAutoScroll(btnEl = null) {
    _showcaseAutoScrollPaused = !_showcaseAutoScrollPaused;
    _showcaseTouchPausedUntil = 0;
    const rail = document.getElementById('rp-showcase-marquee-rail');
    if (rail) rail.classList.toggle('is-paused', _showcaseAutoScrollPaused);
    const btn = btnEl || document.getElementById('rp-showcase-marquee-toggle-btn');
    if (btn) {
      btn.classList.toggle('active', _showcaseAutoScrollPaused);
      btn.innerHTML = _showcaseAutoScrollPaused
        ? '<i class="fa-solid fa-play"></i> Resume Scroll'
        : '<i class="fa-solid fa-pause"></i> Pause Scroll';
    }
    if (_showcaseAutoScrollPaused) {
      _stopShowcaseMobileAutoAdvance();
    } else {
      _ensureShowcaseAutoScrollLoop();
    }
  }

export function filterAuthShowcaseTrack(trackKey = 'all', btnEl = null) {
    const showcase = document.getElementById('auth-user-features-showcase');
    if (!showcase) return;
    const key = String(trackKey || 'all').trim();
    showcase.querySelectorAll('.rp-showcase-filter-btn:not(.rp-showcase-pause-btn):not(.rp-showcase-step-btn)').forEach((btn) => {
      btn.classList.toggle('active', btnEl ? btn === btnEl : false);
    });
    buildAuthShowcaseMarquee(key);
  }

if (typeof window !== 'undefined') {
  window.filterAuthShowcaseTrack = filterAuthShowcaseTrack;
  window.toggleAuthShowcaseAutoScroll = toggleAuthShowcaseAutoScroll;
  window.stepAuthShowcaseMarquee = stepAuthShowcaseMarquee;
  window.buildAuthShowcaseMarquee = buildAuthShowcaseMarquee;
  const _bootShowcaseMarquee = () => {
    const rail = document.getElementById('rp-showcase-marquee-rail');
    if (rail && rail.children.length === 0) {
      buildAuthShowcaseMarquee('all');
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _bootShowcaseMarquee, { once: true });
  } else {
    queueMicrotask(_bootShowcaseMarquee);
  }
}

