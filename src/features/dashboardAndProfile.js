// @ts-nocheck
/**
 * RP Skill Portal — Dashboard Command Deck, Carousels, Profile Hub & Help Center
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { onDomReady, scheduleFrameTasks } from '../core/domReady.ts';
import { ALL_STUDENT_PORTAL_TABS, TAB_DISPLAY_META, applyStudentPortalTabPermissions, closeAllDeviceNavMenu, ensureHelpDeskFeedbackFormVisible, getMaintenanceConfig, getUserCustomPreferences, getWorkingTabsUnderMaintenance, isUserEmailAlreadyVerified, markUserEmailVerified, markUserMobileVerified, navigateTo, openAllDeviceNavMenu, renderAuthView, renderNotificationCenterUI, sortMaterialsLatestFirst, startUserEngagementSessionTracker, switchAuthTab, syncUnverifiedEmailPortalLockUI, syncVerifiedBadgesAcrossPortal, toggleNotificationCenterDrawer, updateActiveTabHeaderBadge } from './authAndNavigation.js';
import { applyAdminTabPermissions, getBatchMonitorsList, getBatchMonitorsMap, getUserAssignedBatch, getUserAssignedBatchesList, getUserMonitorBatchesList, parseBatchListValue, populateAllBatchSelectDropdowns, renderAdminBatchDiscussionBoard, renderAdminFeedback, renderAdminLeaderboard, renderAdminLogs, renderAdminMaterialsTable, renderAdminSubtabsTable, renderAdminUsers, renderDashboardBatchMonitoringHub, userHasBatchAssigned } from './adminPanel.js';
import { DEFAULT_LOGO_URL, SITE_NAME, _inFlightDashboardSyncPromise, apiCall, applyAppTheme, cleanupAllAuthAndSessionResources, clearAllPortalCacheOnLogout, closeAllOpenPortalModalsOnLogout, fetchPublicFooterStats, filterRecordsForCurrentUser, flushUserCloudStateSyncNow, isMaterialPayloadHydrated, isMaterialPublishedAndVisible, isMaterialTypeMatch, logPortalAction, mergeMaterialsByType, normalizeMaterialRecord, renderGlobalWatermark, rpWithActionLock, showToast, syncPortalDataInBackground, syncUserCloudStateToBackend } from './apiAndCore.js';
import { escapeHtml, formatHumanReadableDate, formatLocalDate, getLocalDateString, rpSanitizeUrl } from '../utils/formatting.ts';
import { ensurePortalDataArrays, initLearningTypingTutor, renderVideoCourseView } from './videoAndTutor.js';
import { renderAdminEvaluationRulesTable, renderLiveTestsEverywhere } from './mediaAndDictation.js';
import { buildAlphabetBar, checkMaterialAccessPermissions, getUniversalUrl, initTypingTestWizard, populateWordsCategoryDropdown, renderMaterialsList, renderPitmanList, renderWords } from './typingAndEvaluation.js';
import { renderCbtTestCatalog } from './cbtArena.js';
import { classifyExternalPortalLinkLabel, classifyUniversalResourceUrl, isGoogleDriveOrDocsUrl } from '../utils/mediaProxy.ts';
import { resolveAuthoritativeFooterStats, resolveHomeworkDateSelection } from '../utils/portalStats.ts';
import { ensureChartJs, ensureD3 } from '../utils/lazyScripts.ts';
import { compressImageFileToDataUrl } from '../utils/imageCompress.ts';
import { computeLeaderboardDualSpeeds } from '../utils/enterpriseHelpers.ts';
import { registerCardBoundaryRetryHandler, renderCardBoundaryNode } from '../utils/cardErrorBoundary.ts';
import { buildCompactSwrMaterialsPayload, buildCompactTypeMaterialsSignature, shouldShowCatalogLoadingState } from '../utils/loadingStability.ts';
import { readFileAsDataUrlSafe } from '../utils/fileReadHelpers.ts';
import { DEFAULT_ONLINE_FAQS, computeStudentOnboardingChecklist, computeSupportTicketSla, filterLiveClassesForUser, filterOnlineFaqs, formatSupportTicketId, normalizeLiveClassEntry, sanitizeLiveClassUrl } from '../utils/onlineOpsHelpers.ts';
import { computeExamReadinessSummary } from '../utils/examTracker2026.ts';

const populateAdminValidityTargetDropdown = (...args) => (typeof window.populateAdminValidityTargetDropdown === 'function' ? window.populateAdminValidityTargetDropdown(...args) : undefined);
const switchDashboardFocusTab = (...args) => (typeof window.switchDashboardFocusTab === 'function' ? window.switchDashboardFocusTab(...args) : undefined);

export function setupAuthenticatedUI() {
      document.body.classList.add('rp-authenticated');
      document.body.classList.remove('rp-unauthenticated');
      if (typeof window.restorePortalModalsForAuthenticatedSession === 'function') {
        try { window.restorePortalModalsForAuthenticatedSession(); } catch (_rmErr) {}
      }

      const authTabsList = document.getElementById('menu-authenticated-tabs-list');
      if (authTabsList) authTabsList.style.setProperty('display', 'flex', 'important');

      const menuBtn = document.getElementById('all-device-menu-btn');
      if (menuBtn) {
        menuBtn.style.removeProperty('display');
        menuBtn.style.setProperty('display', 'inline-flex', 'important');
      }
      const activeBadge = document.getElementById('active-tab-header-badge');
      if (activeBadge) {
        activeBadge.style.removeProperty('display');
        activeBadge.style.display = 'inline-flex';
      }
      const dmBtn = document.getElementById('header-dark-mode-toggle-btn');
      if (dmBtn) {
        dmBtn.style.removeProperty('display');
        dmBtn.style.display = 'inline-flex';
      }
      const bellBtn = document.getElementById('header-notification-bell-btn');
      if (bellBtn) {
        bellBtn.style.removeProperty('display');
        bellBtn.style.display = 'inline-flex';
      }
      updateActiveTabHeaderBadge(portalState.activeTab || 'dashboard');

      const hdrControls = document.getElementById('header-user-controls');
      if (hdrControls) {
        hdrControls.style.removeProperty('display');
        hdrControls.style.display = 'flex';
      }

      portalState.isLaptopMenuUserHidden = false;
      if (window.innerWidth >= 1024) {
        openAllDeviceNavMenu();
      } else {
        closeAllDeviceNavMenu(true);
      }
      
      const userName = portalState.currentUser.name || 'Learner';
      const headerUserNameEl = document.getElementById('header-user-name');
      if (headerUserNameEl) headerUserNameEl.innerText = userName;
      const roleStr = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase().trim();
      const headerUserRoleEl = document.getElementById('header-user-role');
      if (headerUserRoleEl) headerUserRoleEl.innerText = roleStr === 'superadmin' ? 'SUPERADMIN' : roleStr.toUpperCase();

      const dashUserEl = document.getElementById('dash-user-name');
      if (dashUserEl) {
        dashUserEl.innerText = userName;
      }
      const dashDateEl = document.getElementById('dash-current-date');
      if (dashDateEl) {
        dashDateEl.innerText = formatHumanReadableDate(new Date());
      }

      const isAdminOrSuper = (roleStr === 'admin' || roleStr === 'superadmin');
      const adminDivider = document.getElementById('admin-nav-category-divider');
      if (adminDivider) adminDivider.style.display = isAdminOrSuper ? 'flex' : 'none';
      const adminNavItem = document.getElementById('admin-nav-item');
      if (adminNavItem) adminNavItem.style.display = isAdminOrSuper ? 'flex' : 'none';
      const analyticsNav = document.getElementById('analytics-nav-item');
      if (analyticsNav) analyticsNav.style.display = isAdminOrSuper ? 'flex' : 'none';
      const logoutBtn = document.getElementById('menu-logout-btn');
      if (logoutBtn) logoutBtn.style.display = 'inline-flex';
      if (isAdminOrSuper && typeof applyAdminTabPermissions === 'function') {
        try { applyAdminTabPermissions(); } catch (_admPermErr) { console.warn('[RP Skill] applyAdminTabPermissions warning:', _admPermErr); }
      }
      if (typeof applyStudentPortalTabPermissions === 'function') {
        try { applyStudentPortalTabPermissions(); } catch (_stuPermErr) { console.warn('[RP Skill] applyStudentPortalTabPermissions warning:', _stuPermErr); }
      }

      const prefs = getUserCustomPreferences();

      const profNameEl = document.getElementById('prof-name');
      const profEmailEl = document.getElementById('prof-email');
      const profMobileEl = document.getElementById('prof-mobile');
      if (profNameEl) profNameEl.value = portalState.currentUser.name || '';
      if (profEmailEl) profEmailEl.value = portalState.currentUser.email || '';
      if (profMobileEl) profMobileEl.value = portalState.currentUser.mobile || '';
      if (typeof syncProfileTabUI === 'function') {
        syncProfileTabUI();
      } else if (typeof syncProfileParentDetailsInputs === 'function') {
        syncProfileParentDetailsInputs();
      }

      syncVerifiedBadgesAcrossPortal(isUserEmailAlreadyVerified(portalState.currentUser));
      renderGlobalWatermark();
      renderPromoBanner();
      renderNotificationCenterUI();
      startUserEngagementSessionTracker();
    
  try { portalHooks.emit('afterAuthenticatedSetup'); } catch (_hk) {}
}

export function resolveUserParentDetails(userObj) {
      const u = userObj || portalState.currentUser || {};
      const prefs = (u.preferences && typeof u.preferences === 'object') ? u.preferences : (getUserCustomPreferences() || {});
      const fallbackName = String(u.name || u.Name || '').trim();
      const fallbackMobile = String(u.mobile || u.Mobile || '').replace(/\D/g, '').slice(-10);
      const fallbackEmail = String(u.email || u.Email || '').trim().toLowerCase();
      const rawParentName = String(u.parentName || u.ParentName || prefs.parentName || '').trim();
      const rawParentMobile = String(u.parentMobile || u.ParentMobile || prefs.parentMobile || '').replace(/\D/g, '').slice(-10);
      const rawParentEmail = String(u.parentEmail || u.ParentEmail || prefs.parentEmail || '').trim().toLowerCase();
      const explicitlySame = prefs.parentIsDifferent === false;
      const differsFromStudent = !explicitlySame && Boolean(
        (rawParentName && rawParentName.toLowerCase() !== fallbackName.toLowerCase()) ||
        (rawParentMobile && rawParentMobile !== fallbackMobile) ||
        (rawParentEmail && rawParentEmail !== fallbackEmail)
      );
      const hasCustomParent = Boolean(prefs.parentIsDifferent === true || differsFromStudent);
      return {
        parentName: hasCustomParent ? (rawParentName || fallbackName) : fallbackName,
        parentMobile: hasCustomParent ? (rawParentMobile || fallbackMobile) : fallbackMobile,
        parentEmail: hasCustomParent ? (rawParentEmail || fallbackEmail) : fallbackEmail,
        isFallback: !hasCustomParent,
        isDifferent: hasCustomParent
      };
    }

export function applyParentInputsLockState(isDifferent) {
      const pn = document.getElementById('prof-parent-name');
      const pm = document.getElementById('prof-parent-mobile');
      const pe = document.getElementById('prof-parent-email');
      const badge = document.getElementById('prof-parent-fallback-badge');
      const fieldsWrap = document.getElementById('prof-parent-fields-wrap');
      const tickBox = document.getElementById('prof-parent-same-tick-box');
      if (fieldsWrap) fieldsWrap.style.display = isDifferent ? 'flex' : 'none';
      if (tickBox) tickBox.style.display = isDifferent ? 'none' : 'flex';
      [pn, pm, pe].forEach((inp) => {
        if (!inp) return;
        inp.readOnly = !isDifferent;
        inp.style.opacity = isDifferent ? '1' : '0.78';
        inp.style.background = isDifferent ? '' : 'var(--background)';
        inp.style.cursor = isDifferent ? '' : 'not-allowed';
      });
      if (badge) {
        badge.innerHTML = isDifferent
          ? '<i class="fa-solid fa-user-check"></i> Different Parent Details'
          : '<i class="fa-solid fa-circle-check"></i> Same as Student';
        badge.style.color = isDifferent ? '#0284c7' : '#059669';
      }
    }

let _initialParentDetailsState = {
      isDifferent: false,
      name: '',
      mobile: '',
      email: ''
    };

let _initialProfileDetailsState = { name: '', email: '', mobile: '' };

export function updateProfileSaveButtonState() {
      const btn = document.getElementById('btn-prof-save-changes');
      if (!btn) return;
      const otpBox = document.getElementById('profile-update-otp-box');
      if (otpBox && otpBox.style.display === 'block') {
        btn.style.display = 'none';
        return;
      }
      const nameVal = String(document.getElementById('prof-name')?.value || '').trim();
      const emailVal = String(document.getElementById('prof-email')?.value || '').trim().toLowerCase();
      const mobileVal = String(document.getElementById('prof-mobile')?.value || '').replace(/\D/g, '').slice(-10);
      const pwVal = String(document.getElementById('prof-password')?.value || '');
      const pwConfirmVal = String(document.getElementById('prof-password-confirm')?.value || '');
      const isDirty = (
        nameVal !== _initialProfileDetailsState.name ||
        emailVal !== _initialProfileDetailsState.email ||
        mobileVal !== _initialProfileDetailsState.mobile ||
        pwVal.length > 0 ||
        pwConfirmVal.length > 0
      );
      btn.style.display = isDirty ? 'inline-flex' : 'none';
      btn.disabled = !isDirty;
    }
window.updateProfileSaveButtonState = updateProfileSaveButtonState;

export function updateParentDetailsSaveButtonState() {
      const btn = document.getElementById('prof-parent-save-btn');
      if (!btn) return;
      const chk = document.getElementById('prof-parent-different-chk');
      const isDifferent = Boolean(chk && chk.checked);
      const pn = String(document.getElementById('prof-parent-name')?.value || '').trim();
      const pm = String(document.getElementById('prof-parent-mobile')?.value || '').replace(/\D/g, '').slice(-10);
      const pe = String(document.getElementById('prof-parent-email')?.value || '').trim().toLowerCase();

      const modeChanged = isDifferent !== Boolean(_initialParentDetailsState.isDifferent);
      const valuesChanged = isDifferent && (
        pn !== _initialParentDetailsState.name ||
        pm !== _initialParentDetailsState.mobile ||
        pe !== _initialParentDetailsState.email
      );
      const hasValidDifferentPayload = !isDifferent || Boolean(pn || pm || pe);
      const canSave = (modeChanged || valuesChanged) && hasValidDifferentPayload;
      btn.disabled = !canSave;
      btn.style.display = canSave ? 'inline-flex' : 'none';
    }
window.updateParentDetailsSaveButtonState = updateParentDetailsSaveButtonState;

export function toggleParentDetailsDifferentMode(isDifferent) {
      const u = portalState.currentUser || {};
      const chk = document.getElementById('prof-parent-different-chk');
      const pn = document.getElementById('prof-parent-name');
      const pm = document.getElementById('prof-parent-mobile');
      const pe = document.getElementById('prof-parent-email');
      const diffFlag = Boolean(isDifferent);
      if (chk) chk.checked = diffFlag;

      const stuName = String(document.getElementById('prof-name')?.value || u.name || u.Name || '').trim();
      const stuMobile = String(document.getElementById('prof-mobile')?.value || u.mobile || u.Mobile || '').replace(/\D/g, '').slice(-10);
      const stuEmail = String(document.getElementById('prof-email')?.value || u.email || u.Email || '').trim().toLowerCase();

      applyParentInputsLockState(diffFlag);
      if (!diffFlag) {
        if (pn) pn.value = stuName;
        if (pm) pm.value = stuMobile;
        if (pe) pe.value = stuEmail;
      } else {
        if (pn && pn.value.trim().toLowerCase() === stuName.toLowerCase()) pn.value = '';
        if (pm && pm.value.replace(/\D/g, '').slice(-10) === stuMobile) pm.value = '';
        if (pe && pe.value.trim().toLowerCase() === stuEmail) pe.value = '';
        if (pn) pn.focus();
      }
      updateParentDetailsSaveButtonState();
    }
window.toggleParentDetailsDifferentMode = toggleParentDetailsDifferentMode;

export function syncProfileParentDetailsInputs() {
      if (!portalState.currentUser) return;
      const resolved = resolveUserParentDetails(portalState.currentUser);
      const chk = document.getElementById('prof-parent-different-chk');
      const pn = document.getElementById('prof-parent-name');
      const pm = document.getElementById('prof-parent-mobile');
      const pe = document.getElementById('prof-parent-email');
      const isDiff = Boolean(resolved.isDifferent);
      if (chk) chk.checked = isDiff;
      if (pn) pn.value = resolved.parentName || '';
      if (pm) pm.value = resolved.parentMobile || '';
      if (pe) pe.value = resolved.parentEmail || '';
      _initialParentDetailsState = {
        isDifferent: isDiff,
        name: isDiff ? String(resolved.parentName || '').trim() : '',
        mobile: isDiff ? String(resolved.parentMobile || '').replace(/\D/g, '').slice(-10) : '',
        email: isDiff ? String(resolved.parentEmail || '').trim().toLowerCase() : ''
      };
      applyParentInputsLockState(isDiff);
      updateParentDetailsSaveButtonState();
    }

export async function saveParentDetailsFromProfile() {
      return rpWithActionLock('profile_parent_save', 'prof-parent-save-btn', async () => {
      if (!portalState.currentUser) return;
      const chk = document.getElementById('prof-parent-different-chk');
      const isDifferent = Boolean(chk && chk.checked);
      const stuName = String(portalState.currentUser.name || portalState.currentUser.Name || '').trim();
      const stuMobile = String(portalState.currentUser.mobile || portalState.currentUser.Mobile || '').replace(/\D/g, '').slice(-10);
      const stuEmail = String(portalState.currentUser.email || portalState.currentUser.Email || '').trim().toLowerCase();

      const pn = isDifferent ? String(document.getElementById('prof-parent-name')?.value || '').trim() : '';
      const pm = isDifferent ? String(document.getElementById('prof-parent-mobile')?.value || '').replace(/\D/g, '').slice(-10) : '';
      const pe = isDifferent ? String(document.getElementById('prof-parent-email')?.value || '').trim().toLowerCase() : '';

      if (isDifferent) {
        if (!pn && !pm && !pe) {
          showToast('⚠️ Please enter Parent / Guardian details or uncheck the "different" box to use your own details.');
          return;
        }
        if (pm && pm.length !== 10) {
          showToast('⚠️ Parent Mobile Number must be 10 digits.');
          return;
        }
        if (pe && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pe)) {
          showToast('⚠️ Please enter a valid Parent Email ID.');
          return;
        }
      }
      const res = await apiCall('saveParentDetails', {
        userId: portalState.currentUser.userId,
        parentName: pn,
        parentMobile: pm,
        parentEmail: pe
      });
      if (res && res.success) {
        const effName = isDifferent ? (res.parentName || pn || stuName) : stuName;
        const effMobile = isDifferent ? (res.parentMobile || pm || stuMobile) : stuMobile;
        const effEmail = isDifferent ? (res.parentEmail || pe || stuEmail) : stuEmail;
        portalState.currentUser.parentName = isDifferent ? effName : '';
        portalState.currentUser.parentMobile = isDifferent ? effMobile : '';
        portalState.currentUser.parentEmail = isDifferent ? effEmail : '';
        portalState.currentUser.parentIsFallback = !isDifferent;
        let existingStoredPrefs = {};
        try { existingStoredPrefs = JSON.parse(localStorage.getItem('steno_user_custom_prefs') || '{}') || {}; } catch (_pe) {}
        const mergedDismissedInvites = Array.from(new Set([
          ...(Array.isArray(existingStoredPrefs.dismissedCommunityInvites) ? existingStoredPrefs.dismissedCommunityInvites : []),
          ...(Array.isArray(portalState.currentUser.preferences?.dismissedCommunityInvites) ? portalState.currentUser.preferences.dismissedCommunityInvites : [])
        ])).slice(-150);
        portalState.currentUser.preferences = {
          ...existingStoredPrefs,
          ...(portalState.currentUser.preferences || {}),
          dismissedCommunityInvites: mergedDismissedInvites,
          parentIsDifferent: isDifferent,
          parentName: pn,
          parentMobile: pm,
          parentEmail: pe
        };
        try {
          if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
          localStorage.setItem('steno_user_custom_prefs', JSON.stringify(portalState.currentUser.preferences));
          localStorage.setItem('rp_parent_weekly_summary_prefs_v1', JSON.stringify({
            guardianName: effName,
            whatsapp: effMobile,
            email: effEmail,
            optIn: true
          }));
        } catch (e) {}
        syncProfileParentDetailsInputs();
        showToast(isDifferent ? (res.message || '✅ Separate Parent / Guardian details saved!') : '✅ Parent / Guardian details set to mirror your own details.');
      } else {
        showToast((res && res.message) || '⚠️ Could not save Parent details.');
      }
      });
    }

export function syncProfileTabUI() {
      if (!portalState.currentUser) return;
      const uName = String(portalState.currentUser.name || 'Learner').trim();
      const initials = uName.split(/\s+/).map(s => s[0] || '').join('').slice(0, 2).toUpperCase() || 'RP';
      const roleStr = String(portalState.currentUser.role || 'user').toUpperCase();
      const batchesList = typeof getUserAssignedBatchesList === 'function'
        ? getUserAssignedBatchesList(portalState.currentUser.userId, portalState.currentUser.batch || portalState.currentUser.Batch || '')
        : ['RP-Trail'];

      const avatarEl = document.getElementById('profile-page-avatar');
      const dispNameEl = document.getElementById('profile-page-display-name');
      const roleEl = document.getElementById('profile-page-role-text');
      const uidEl = document.getElementById('profile-page-uid-text');
      const batchEl = document.getElementById('profile-page-batches-text');
      const valEl = document.getElementById('profile-page-validity-text');

      const formatDisplayBatchName = (b) => {
        const s = String(b || '').trim();
        return s.toLowerCase() === 'rp-trail' ? 'RP-Trial' : s;
      };
      const displayBatches = (Array.isArray(batchesList) && batchesList.length > 0 ? batchesList : ['RP-Trial']).map(formatDisplayBatchName);
      if (avatarEl) avatarEl.textContent = initials;
      if (dispNameEl) dispNameEl.textContent = uName;
      if (roleEl) roleEl.textContent = portalState.currentUser.isMemberAllAccess ? `${roleStr} · ALL-ACCESS PASS` : roleStr;
      if (uidEl) uidEl.textContent = `User ID: ${portalState.currentUser.userId || '-'}`;
      if (batchEl) batchEl.textContent = `Batches: ${displayBatches.join(', ')}`;
      if (valEl) {
        if (portalState.currentUser.isMemberAllAccess && portalState.currentUser.membershipValidUntil) {
          valEl.textContent = `Member All-Access till ${portalState.currentUser.membershipValidUntil}`;
        } else if (portalState.currentUser.enrollmentValidUntil) {
          valEl.textContent = `Batch valid till ${portalState.currentUser.enrollmentValidUntil}`;
        } else {
          valEl.textContent = 'RP-Trial Free Access Active';
        }
      }

      const nameInput = document.getElementById('prof-name');
      const emailInput = document.getElementById('prof-email');
      const mobileInput = document.getElementById('prof-mobile');
      const isOtpOpen = Boolean(document.getElementById('profile-update-otp-box')?.style.display?.includes('block'));
      if (nameInput && !isOtpOpen) {
        nameInput.value = portalState.currentUser.name || '';
      }
      if (emailInput && !isOtpOpen) {
        emailInput.value = portalState.currentUser.email || '';
      }
      if (mobileInput && !isOtpOpen) {
        mobileInput.value = portalState.currentUser.mobile || '';
      }
      if (!isOtpOpen) {
        const pwIn = document.getElementById('prof-password');
        const pwcIn = document.getElementById('prof-password-confirm');
        if (pwIn) pwIn.value = '';
        if (pwcIn) pwcIn.value = '';
        _initialProfileDetailsState = {
          name: String(portalState.currentUser.name || '').trim(),
          email: String(portalState.currentUser.email || '').trim().toLowerCase(),
          mobile: String(portalState.currentUser.mobile || '').replace(/\D/g, '').slice(-10)
        };
      }
      updateProfileSaveButtonState();
      syncProfileParentDetailsInputs();
    }

window.switchProfileSubtab = function(tabKey, btnEl, _bypassUnsavedGuard = false) {
      const normalized = tabKey === 'fees' ? 'enrolled' : tabKey;
      const target = (normalized === 'enrolled' || normalized === 'buy-plans' || normalized === 'history') ? normalized : 'details';
      const panes = {
        details: document.getElementById('profile-subtab-details'),
        enrolled: document.getElementById('profile-subtab-enrolled'),
        'buy-plans': document.getElementById('profile-subtab-buy-plans'),
        history: document.getElementById('profile-subtab-history')
      };
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const activePaneEntry = Object.entries(panes).find(([k, el]) => k !== target && el && el.style.display !== 'none');
        if (activePaneEntry) {
          const ok = window.confirmDiscardUnsavedChanges(activePaneEntry[1], () => {
            window.switchProfileSubtab(tabKey, btnEl, true);
          });
          if (!ok) return;
        }
      }
      Object.entries(panes).forEach(([key, el]) => {
        if (!el) return;
        const isActive = key === target;
        el.style.display = isActive ? 'block' : 'none';
        if (isActive) {
          el.classList.remove('rp-prof-pane');
          void el.offsetWidth;
          el.classList.add('rp-prof-pane');
        }
      });
      document.querySelectorAll('#profile-subtab-bar .rp-prof-tab-btn').forEach(btn => {
        const isMatch = btnEl ? btn === btnEl : btn.getAttribute('data-profile-subtab') === target;
        btn.classList.toggle('active', isMatch);
        btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      });
      if (target === 'enrolled' && typeof window.renderProfileFeesSection === 'function') {
        window.renderProfileFeesSection(false);
      } else if (target === 'buy-plans' && typeof window.renderBuyPlansCatalog === 'function') {
        window.renderBuyPlansCatalog('buy-plans-catalog-mount', false);
      } else if (target === 'history' && typeof window.renderFeePaymentHistorySubtab === 'function') {
        const hasCachedReceipts = Array.isArray(portalState.globalData?.userFeeReceipts);
        const lastFetchedAt = Number(window._rpFeeHistoryLastFetchedAtMs || 0);
        const needsHistoryFetch = !hasCachedReceipts || (Date.now() - lastFetchedAt) > 60000;
        if (needsHistoryFetch) window._rpFeeHistoryLastFetchedAtMs = Date.now();
        window.renderFeePaymentHistorySubtab('buy-plans-history-mount', needsHistoryFetch);
      }
    };

export function toggleProfileCard() {
      // Dedicated full-page Profile Tab (replaces legacy popup everywhere)
      cancelProfileUpdateOtpStep();
      navigateTo('profile', true, true);
      if (typeof window.switchProfileSubtab === 'function') {
        window.switchProfileSubtab('details');
      }
    }

export let _pendingProfileUpdatePayload = null;

export function cancelProfileUpdateOtpStep() {
      _pendingProfileUpdatePayload = null;
      const otpBox = document.getElementById('profile-update-otp-box');
      const otpIn = document.getElementById('prof-update-otp-input');
      const saveBtn = document.getElementById('btn-prof-save-changes');
      if (otpBox) otpBox.style.display = 'none';
      if (otpIn) otpIn.value = '';
      if (saveBtn) saveBtn.style.display = 'none';
      if (portalState.currentUser) {
        const nameInput = document.getElementById('prof-name');
        const emailInput = document.getElementById('prof-email');
        const mobileInput = document.getElementById('prof-mobile');
        const passwordInput = document.getElementById('prof-password');
        const passwordConfirmInput = document.getElementById('prof-password-confirm');
        if (nameInput) nameInput.value = portalState.currentUser.name || '';
        if (emailInput) emailInput.value = portalState.currentUser.email || '';
        if (mobileInput) mobileInput.value = portalState.currentUser.mobile || '';
        if (passwordInput) passwordInput.value = '';
        if (passwordConfirmInput) passwordConfirmInput.value = '';
        _initialProfileDetailsState = {
          name: String(portalState.currentUser.name || '').trim(),
          email: String(portalState.currentUser.email || '').trim().toLowerCase(),
          mobile: String(portalState.currentUser.mobile || '').replace(/\D/g, '').slice(-10)
        };
      }
      updateProfileSaveButtonState();
    }

export async function saveProfileChanges() {
      return rpWithActionLock('profile_save_otp', 'btn-prof-save-changes', async () => {
      if (!portalState.currentUser) return;
      const nameInput = document.getElementById('prof-name');
      const emailInput = document.getElementById('prof-email');
      const mobileInput = document.getElementById('prof-mobile');
      const passwordInput = document.getElementById('prof-password');
      const passwordConfirmInput = document.getElementById('prof-password-confirm');

      const name = (nameInput ? nameInput.value : '').trim();
      const email = (emailInput ? emailInput.value : '').trim().toLowerCase();
      const mobile = (mobileInput ? mobileInput.value : '').trim().replace(/\D/g, '').slice(-10);
      const password = passwordInput ? passwordInput.value : '';
      const confirmPassword = passwordConfirmInput ? passwordConfirmInput.value : '';

      if (!name || !email || mobile.length !== 10) {
        showToast('⚠️ Name, valid Email, and 10-digit Mobile Number are required.');
        return;
      }

      if (password || confirmPassword) {
        if (password.length < 8) {
          showToast('⚠️ New password must be at least 8 characters.');
          passwordInput?.focus();
          return;
        }
        if (password !== confirmPassword) {
          showToast('⚠️ New Password and Confirm New Password do not match.');
          passwordConfirmInput?.focus();
          return;
        }
      }

      const targetOtpEmail = email || portalState.currentUser.email || '';

      // Stage changes only in _pendingProfileUpdatePayload — do NOT modify currentUser, localStorage, or Google Sheet until OTP is verified
      _pendingProfileUpdatePayload = {
        userId: portalState.currentUser.userId,
        name,
        email,
        mobile,
        password,
        targetOtpEmail
      };

      const res = await apiCall('updateProfile', {
        userId: portalState.currentUser.userId,
        name,
        email,
        mobile,
        step: 'sendOtp'
      });

      if (res && res.success) {
        const otpBox = document.getElementById('profile-update-otp-box');
        const hintEl = document.getElementById('profile-update-otp-hint');
        const saveBtn = document.getElementById('btn-prof-save-changes');
        if (otpBox) otpBox.style.display = 'block';
        if (saveBtn) saveBtn.style.display = 'none';
        if (hintEl) {
          hintEl.innerHTML = `<i class="fa-solid fa-envelope-circle-check"></i> 6-Digit Email 2FA OTP dispatched to <strong>${window.escapeHtml(targetOtpEmail)}</strong>. Check your inbox.`;
        }
        showToast(res.message || `🔐 6-Digit Email OTP sent to ${targetOtpEmail}.`);
        document.getElementById('prof-update-otp-input')?.focus();
      } else {
        _pendingProfileUpdatePayload = null;
        showToast((res && res.message) || '⚠️ Could not send profile verification OTP.');
      }
      });
    }

export async function confirmProfileUpdateWithOtp() {
      if (!portalState.currentUser || !_pendingProfileUpdatePayload) {
        return saveProfileChanges();
      }
      return rpWithActionLock('profile_commit_otp', null, async () => {
      const otpIn = document.getElementById('prof-update-otp-input');
      const enteredOtp = (otpIn ? otpIn.value : '').trim();
      if (!enteredOtp || enteredOtp.length < 6) {
        showToast('⚠️ Please enter the 6-digit Email 2FA OTP from your inbox to confirm your profile update.');
        if (otpIn) otpIn.focus();
        return;
      }

      const payload = _pendingProfileUpdatePayload;
      const preferences = {
        ...(portalState.currentUser.preferences || {}),
        emailVerified: true,
        mobileVerified: true,
        mfaEnabled: false
      };

      try {
        const res = await apiCall('updateProfile', {
          userId: payload.userId,
          name: payload.name,
          email: payload.email,
          mobile: payload.mobile,
          password: payload.password,
          step: 'commit',
          otpCode: enteredOtp,
          mfaEnabled: false,
          preferences
        }, false, 0);

        if (res && res.success === true && res.verified === true && !res.deduplicated && !res.inProgress) {
          const nextEmailVerified = res.emailVerified !== undefined ? Boolean(res.emailVerified) : true;
          const nextMobileVerified = res.mobileVerified !== undefined ? Boolean(res.mobileVerified) : Boolean(portalState.currentUser.mobileVerified);
          let prevCustomPrefs = {};
          try { prevCustomPrefs = JSON.parse(localStorage.getItem('steno_user_custom_prefs') || '{}') || {}; } catch (_pe) {}
          const mergedPrefs = {
            ...prevCustomPrefs,
            ...preferences,
            emailVerified: nextEmailVerified,
            mobileVerified: nextMobileVerified,
            ...(res.sessionToken ? { mustChangePassword: false } : {}),
            dismissedCommunityInvites: Array.from(new Set([
              ...(Array.isArray(prevCustomPrefs.dismissedCommunityInvites) ? prevCustomPrefs.dismissedCommunityInvites : []),
              ...(Array.isArray(portalState.currentUser?.preferences?.dismissedCommunityInvites) ? portalState.currentUser.preferences.dismissedCommunityInvites : []),
              ...(Array.isArray(preferences.dismissedCommunityInvites) ? preferences.dismissedCommunityInvites : [])
            ])).slice(-150)
          };
          try {
            localStorage.setItem('steno_user_custom_prefs', JSON.stringify(mergedPrefs));
          } catch (e) {}
          if (nextEmailVerified) markUserEmailVerified(payload.email, portalState.currentUser.userId);
          if (nextMobileVerified) markUserMobileVerified(payload.mobile, portalState.currentUser.userId);
          portalState.currentUser.name = payload.name;
          portalState.currentUser.email = payload.email;
          portalState.currentUser.mobile = payload.mobile;
          portalState.currentUser.mfaEnabled = false;
          portalState.currentUser.emailVerified = nextEmailVerified;
          portalState.currentUser.mobileVerified = nextMobileVerified;
          if (res.sessionToken) {
            portalState.currentUser.token = String(res.sessionToken);
            portalState.currentUser.sessionToken = String(res.sessionToken);
            portalState.currentUser.mustChangePassword = false;
          }
          portalState.currentUser.preferences = mergedPrefs;
          delete portalState.currentUser.password;

          if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
          // Propagate updated identity everywhere in client-side caches immediately
          const updatedUidStr = String(portalState.currentUser.userId || '').trim().toLowerCase();
          const syncIdentityInRows = (rows) => {
            if (!Array.isArray(rows) || !updatedUidStr) return;
            rows.forEach((row) => {
              if (!row) return;
              const rUid = String(row.UserID || row.userId || '').trim().toLowerCase();
              if (rUid === updatedUidStr) {
                if ('Name' in row) row.Name = payload.name;
                if ('name' in row) row.name = payload.name;
                if ('UserName' in row) row.UserName = payload.name;
                if ('userName' in row) row.userName = payload.name;
                if ('StudentName' in row) row.StudentName = payload.name;
                if ('Email' in row) row.Email = payload.email;
                if ('Mobile' in row) row.Mobile = payload.mobile;
              }
            });
          };
          syncIdentityInRows(portalState.testHistoryData);
          syncIdentityInRows(portalState.globalData?.testHistory);
          syncIdentityInRows(portalState.adminData?.users);
          syncIdentityInRows(portalState.adminData?.testHistory);
          logPortalAction('PROFILE_UPDATE_2FA', `Updated profile settings with verified Email + WhatsApp 2FA for ${payload.name}`);
          _pendingProfileUpdatePayload = null;
          cancelProfileUpdateOtpStep();
          if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#profile-subtab-details', false);
          setupAuthenticatedUI();
          syncUnverifiedEmailPortalLockUI(false);
          toggleProfileCard();
          renderGlobalWatermark();
          showToast(res.message || '✅ Email & Mobile (WhatsApp) verified and profile updated!');
        } else {
          showToast((res && res.message) || '❌ Invalid or expired 6-digit OTP code(s). Profile was NOT updated.');
        }
      } catch (error) {
        showToast('An error occurred while updating profile.');
      }
      });
    }

export function executeLogout(_bypassUnsavedGuard = false) {
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(null, () => executeLogout(true));
        if (!ok) return;
      }
      if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean(null, false);
      const prevUser = portalState.currentUser;
      if (prevUser) {
        try { flushUserCloudStateSyncNow(); } catch (e) {}
        logPortalAction('LOGOUT', 'User logged out and cleared local portal cache.');
        apiCall('logout', {
          userId: prevUser.userId,
          sessionToken: prevUser.token || prevUser.sessionToken || ''
        }, true);
      }
      closeAllOpenPortalModalsOnLogout(false);
      cleanupAllAuthAndSessionResources();
      portalState.currentUser = null;
      clearAllPortalCacheOnLogout();
      renderGlobalWatermark();
      const bellBtn = document.getElementById('header-notification-bell-btn');
      if (bellBtn) bellBtn.style.display = 'none';
      toggleNotificationCenterDrawer(false);
      closeAllDeviceNavMenu(true);
      renderAuthView();
      switchAuthTab('login');
      if (typeof renderPromoBanner === 'function') {
        renderPromoBanner();
      }
      if (typeof renderDashboardCustomBanner === 'function') {
        renderDashboardCustomBanner();
      }
      fetchPublicFooterStats();
      showToast('👋 Logged out & cleared cached session data.');
    }

export function saveUserDailyPracticeGoal(customVal) {
      const input = document.getElementById('daily-goal-custom-input') || document.getElementById('daily-goal-target-input');
      const rawVal = customVal !== undefined ? customVal : (input ? input.value : 1000);
      const val = Math.max(50, Math.min(25000, parseInt(rawVal) || 1000));
      if (input) input.value = val;
      const key = portalState.currentUser ? `rp_daily_goal_${portalState.currentUser.userId}` : 'rp_daily_goal_default';
      try { localStorage.setItem(key, String(val)); } catch (_dgLsErr) {}
      if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#view-planner-goals', false);
      renderDailyPracticeGoalUI();
      logPortalAction('SET_DAILY_GOAL', `Set Personal Daily Practice Goal to ${val} words`);
      if (portalState.currentUser && portalState.currentUser.userId) {
        portalState.currentUser.dailyGoalTarget = val;
        apiCall('saveDailyGoalProgress', {
          userId: portalState.currentUser.userId,
          userName: portalState.currentUser.name || 'Student',
          date: getLocalDateString(),
          targetWords: val
        }, true);
        syncUserCloudStateToBackend({ dailyGoalTarget: val }, true);
      }
      showToast(`🎯 Daily Practice Goal updated to ${val} words & saved!`);
    }

export function computeUserPracticeStreakAndStats() {
      const rawHistory = (portalState.globalData.userHistory && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (portalState.allTestHistoryList && portalState.allTestHistoryList.length > 0 ? portalState.allTestHistoryList : (portalState.globalData.history || []));
      const myHistory = filterRecordsForCurrentUser(rawHistory, portalState.currentUser);

      const dateSet = new Set();
      let peakWpm = 0;
      let bestAccuracy = 0;
      let bestExamName = 'SSC Stenographer Grade C & D Skill Evaluation';
      myHistory.forEach(h => {
        const dStr = formatLocalDate(h.Date || h.date || h.typingDate);
        if (dStr && dStr !== '-') dateSet.add(dStr);
        const spd = parseFloat(h.NetSpeed || h.netSpeed || 0) || 0;
        const acc = parseFloat(h.AccuracyPercentage || h.accuracy || 0) || 0;
        if (spd > peakWpm) {
          peakWpm = spd;
          bestAccuracy = acc || 96.5;
          bestExamName = cleanLeaderboardExamTitle(h.ExamName || h.examName || bestExamName);
        } else if (acc > bestAccuracy) {
          bestAccuracy = acc;
        }
      });

      // Compute Current Streak & Best Streak
      const sortedDates = Array.from(dateSet).sort();
      let bestStreak = 0;
      let tempStreak = 0;
      for (let i = 0; i < sortedDates.length; i++) {
        if (i === 0) {
          tempStreak = 1;
        } else {
          const prev = new Date(sortedDates[i - 1] + 'T00:00:00');
          const curr = new Date(sortedDates[i] + 'T00:00:00');
          const diffDays = Math.round((curr - prev) / 86400000);
          if (diffDays === 1) tempStreak++;
          else if (diffDays > 1) tempStreak = 1;
        }
        if (tempStreak > bestStreak) bestStreak = tempStreak;
      }

      let currentStreak = 0;
      const todayObj = new Date();
      for (let back = 0; back < 365; back++) {
        const d = new Date(todayObj.getTime() - back * 86400000);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const dKey = `${yyyy}-${mm}-${dd}`;
        if (dateSet.has(dKey)) {
          currentStreak++;
        } else {
          if (back === 0) continue; // If not practiced yet today, check yesterday
          break;
        }
      }
      if (currentStreak === 0 && myHistory.length > 0) currentStreak = 1;
      if (bestStreak < currentStreak) bestStreak = currentStreak;

      const storedBestKey = portalState.currentUser ? `rp_best_streak_${portalState.currentUser.userId}` : 'rp_best_streak_default';
      const savedBest = parseInt(localStorage.getItem(storedBestKey) || '0') || 0;
      if (bestStreak > savedBest) {
        localStorage.setItem(storedBestKey, String(bestStreak));
        if (portalState.currentUser && portalState.currentUser.userId) {
          syncUserCloudStateToBackend({ bestStreak });
        }
      } else {
        bestStreak = savedBest;
      }

      return {
        currentStreak: Math.max(currentStreak, myHistory.length > 0 ? 1 : 0),
        bestStreak: Math.max(bestStreak, currentStreak, myHistory.length > 0 ? 1 : 0),
        peakWpm: Math.round(peakWpm * 10) / 10,
        bestAccuracy: Math.round((bestAccuracy || 0) * 10) / 10,
        bestExamName,
        totalTests: myHistory.length
      };
    }

export function renderDailyPracticeGoalUI() {
      const key = portalState.currentUser ? `rp_daily_goal_${portalState.currentUser.userId}` : 'rp_daily_goal_default';
      const targetWords = Math.max(50, parseInt(localStorage.getItem(key) || '1000') || 1000);
      const input = document.getElementById('daily-goal-custom-input') || document.getElementById('daily-goal-target-input');
      if (input && document.activeElement !== input) input.value = targetWords;

      const todayStr = getLocalDateString();
      const rawHistory = (portalState.globalData.userHistory && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (portalState.allTestHistoryList && portalState.allTestHistoryList.length > 0 ? portalState.allTestHistoryList : (portalState.globalData.history || []));
      const myTodayTests = filterRecordsForCurrentUser(rawHistory, portalState.currentUser).filter(h => {
        return formatLocalDate(h.Date || h.date || h.typingDate) === todayStr;
      });

      let wordsTypedToday = 0;
      let strokesTypedToday = 0;
      myTodayTests.forEach(h => {
        const w = parseInt(h.TotalTypedWords || h.totalTypedWords || h.TotalWordsOriginal || h.TotalWord || h.totalWord || 0) || 0;
        wordsTypedToday += w;
        const userTxt = String(h.UserTranscription || h.userTranscription || h.TypedText || h.typedText || '');
        strokesTypedToday += userTxt ? userTxt.length : (w * 5);
      });

      const pct = Math.min(100, Math.round((wordsTypedToday / targetWords) * 100));
      const circumference = 289.02;
      const offset = circumference - (pct / 100) * circumference;
      const remainingWords = Math.max(0, targetWords - wordsTypedToday);

      const circleEl = document.getElementById('daily-goal-progress-circle');
      const pctTextEl = document.getElementById('daily-goal-pct-text');
      const typedWordsEl = document.getElementById('daily-goal-typed-words');
      const targetWordsEl = document.getElementById('daily-goal-target-words');
      const subtextEl = document.getElementById('daily-goal-status-subtext');
      const testsTodayEl = document.getElementById('daily-goal-tests-today');
      const strokesTodayEl = document.getElementById('daily-goal-strokes-today');
      const remainingEl = document.getElementById('daily-goal-remaining-words');
      const activeGoalValEl = document.getElementById('daily-goal-active-saved-val');
      const activeGoalMetaEl = document.getElementById('daily-goal-active-saved-meta');

      if (circleEl) {
        circleEl.style.strokeDashoffset = String(offset);
        circleEl.style.stroke = pct >= 100 ? '#10b981' : 'var(--primary)';
      }
      if (pctTextEl) pctTextEl.innerText = `${pct}%`;
      if (typedWordsEl) typedWordsEl.innerText = wordsTypedToday.toLocaleString();
      if (targetWordsEl) targetWordsEl.innerText = targetWords.toLocaleString();
      if (activeGoalValEl) activeGoalValEl.innerText = `${targetWords.toLocaleString()} Words / Day`;
      if (activeGoalMetaEl) activeGoalMetaEl.innerText = pct >= 100 ? 'Target Achieved Today!' : `${pct}% completed today`;
      if (testsTodayEl) testsTodayEl.innerText = String(myTodayTests.length);
      if (strokesTodayEl) strokesTodayEl.innerText = strokesTypedToday.toLocaleString();
      if (remainingEl) remainingEl.innerText = pct >= 100 ? 'Goal Complete! 🎉' : `${remainingWords.toLocaleString()} words`;
      if (subtextEl) {
        subtextEl.innerText = pct >= 100
          ? '🏆 Congratulations! You have achieved your Personal Daily Practice Goal for today!'
          : `Keep going! Type ${remainingWords.toLocaleString()} more words today across any test or drill to hit 100%.`;
      }

      // Update Streak, Peak Speed & Target Benchmark Progress
      const streakStats = computeUserPracticeStreakAndStats();
      const curStreakEl = document.getElementById('daily-streak-current-count');
      const bestStreakEl = document.getElementById('daily-streak-best-count');
      const welcomeStreakEl = document.getElementById('dash-welcome-streak-count');
      const peakWpmEl = document.getElementById('daily-goal-peak-wpm');
      if (curStreakEl) curStreakEl.innerText = String(streakStats.currentStreak);
      if (bestStreakEl) bestStreakEl.innerText = String(streakStats.bestStreak);
      if (welcomeStreakEl) welcomeStreakEl.innerText = String(streakStats.currentStreak);
      if (peakWpmEl) peakWpmEl.innerText = `${streakStats.peakWpm} WPM`;

      // Student Batch Badge & Appointed Monitor Badge on Dashboard
      const batchBadgeEl = document.getElementById('dash-user-batch-badge');
      const batchNameEl = document.getElementById('dash-user-batch-name');
      const monitorBadgeEl = document.getElementById('dash-user-monitor-badge');
      const monitorTextEl = document.getElementById('dash-user-monitor-text');
      if (batchBadgeEl && batchNameEl && portalState.currentUser) {
        const uidKey = portalState.currentUser.userId || portalState.currentUser.mobile || '';
        const userBatch = typeof getUserAssignedBatch === 'function' ? getUserAssignedBatch(uidKey, portalState.currentUser.batch || portalState.currentUser.Batch) : (portalState.currentUser.batch || portalState.currentUser.Batch || 'RP-Trial');
        const displayBatch = String(userBatch || '').trim().toLowerCase() === 'rp-trail' ? 'RP-Trial' : (userBatch || 'RP-Trial');
        batchNameEl.innerText = displayBatch;
        batchBadgeEl.style.display = 'inline-flex';
        if (monitorBadgeEl && monitorTextEl && typeof getUserMonitorBatchesList === 'function') {
          const monitorBatches = getUserMonitorBatchesList(uidKey);
          if (monitorBatches.length > 0) {
            monitorTextEl.innerText = `Batch Monitor (${monitorBatches.join(', ')})`;
            monitorBadgeEl.style.display = 'inline-flex';
          } else {
            monitorBadgeEl.style.display = 'none';
          }
        }
      }


    }

export function renderOfficialCertificatePreview() {
      const stage = document.getElementById('official-certificate-printable-stage');
      if (!stage) return;
      const stats = computeUserPracticeStreakAndStats();
      const nameIn = document.getElementById('cert-candidate-name-input');
      const streamSel = document.getElementById('cert-stream-select');
      const speedIn = document.getElementById('cert-speed-score-input');
      const accIn = document.getElementById('cert-acc-streak-input');

      const candName = (nameIn && nameIn.value.trim())
        ? nameIn.value.trim()
        : ((portalState.currentUser && portalState.currentUser.name) ? portalState.currentUser.name : 'RP Skill Scholar');
      const userBatch = (portalState.currentUser && typeof getUserAssignedBatch === 'function')
        ? getUserAssignedBatch(portalState.currentUser.userId || portalState.currentUser.mobile)
        : ((portalState.currentUser && (portalState.currentUser.batch || portalState.currentUser.Batch)) || 'SSC & High Court Special Batch');
      const modeSel = document.getElementById('cert-select-achievement-type');
      const mode = modeSel ? modeSel.value : 'best_overall';

      let disciplineTitle = (streamSel && streamSel.value)
        ? streamSel.value
        : 'Stenography & Computer Typing Proficiency';
      let speedShown = stats.peakWpm > 0 ? `${stats.peakWpm} WPM` : '85 WPM';
      let accShown = `${stats.bestAccuracy > 0 ? stats.bestAccuracy : 97.4}%`;
      let streakShown = `🔥 ${stats.bestStreak} Days`;
      let badgeLabel = 'GOLD MERIT PROFICIENCY';

      if (mode === 'steno_80') {
        disciplineTitle = 'English / Hindi Shorthand Dictation & Transcription (Grade D Standard)';
        speedShown = `${Math.max(stats.peakWpm || 80, 80)} WPM`;
        badgeLabel = 'SSC GRADE-D STENO CERTIFIED';
      } else if (mode === 'steno_100') {
        disciplineTitle = 'Parliamentary & High Court Shorthand Dictation (Grade C Standard)';
        speedShown = `${Math.max(stats.peakWpm || 100, 100)} WPM`;
        badgeLabel = 'SSC GRADE-C / COURT STENO MASTER';
      } else if (mode === 'typing_35') {
        disciplineTitle = 'Computer Skill & Touch Typing Mastery (SSC CGL / CHSL Benchmark)';
        speedShown = `${Math.max(Math.min(stats.peakWpm || 42, 65), 42)} WPM`;
        badgeLabel = 'TYPING SKILL DISTINCTION';
      } else if (mode === 'streak_master') {
        disciplineTitle = `${stats.bestStreak}-Day Unbroken Practice Streak & Daily Target Excellence`;
        badgeLabel = 'CONSISTENCY & STREAK CHAMPION';
      }

      if (speedIn && speedIn.value.trim()) {
        speedShown = speedIn.value.trim();
      }
      if (accIn && accIn.value.trim()) {
        const parts = accIn.value.split('|').map(s => s.trim()).filter(Boolean);
        if (parts[0]) accShown = parts[0].includes('%') ? parts[0] : `${parts[0]}%`;
        if (parts[1]) streakShown = parts[1];
      }

      const certId = 'RPSKILL-' + new Date().getFullYear() + '-' + String((portalState.currentUser && portalState.currentUser.userId) || '108').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) + '-' + String(Math.floor(1000 + Math.random() * 9000));
      const issueDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

      const escCert = (v) => (typeof window.escapeHtml === 'function')
        ? window.escapeHtml(String(v ?? ''))
        : String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

      stage.innerHTML = `
        <div style="border: 3px double #b45309; border-radius: 10px; padding: 28px 32px; background: radial-gradient(circle at center, #fffdf7 0%, #fef3c7 100%); position: relative;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid rgba(180,83,9,0.25); padding-bottom: 14px; margin-bottom: 18px; flex-wrap: wrap; gap: 10px;">
            <div style="display: flex; align-items: center; gap: 12px;">
              <div style="width: 52px; height: 52px; border-radius: 12px; background: linear-gradient(135deg, #1e293b, #b45309); color: #fef08a; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 900; box-shadow: 0 6px 14px rgba(180,83,9,0.25);">RP</div>
              <div>
                <div style="font-size: 20px; font-weight: 900; color: #0f172a; letter-spacing: 0.04em; text-transform: uppercase;">RP Skill — Ranjan Pathshala</div>
                <div style="font-size: 11px; font-weight: 700; color: #92400e; letter-spacing: 0.08em; text-transform: uppercase;">ISO-Standard Stenography, Pitman Shorthand, Typing &amp; CBT Examination Portal</div>
              </div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 10px; font-weight: 800; color: #78350f; text-transform: uppercase;">Certificate Verification ID</div>
              <div style="font-size: 12px; font-weight: 900; color: #0f172a; font-family: monospace; background: rgba(254,240,138,0.7); padding: 3px 8px; border-radius: 6px; border: 1px solid #d97706;">${escCert(certId)}</div>
            </div>
          </div>

          <div style="text-align: center; margin: 14px 0 20px 0;">
            <span style="display: inline-block; padding: 4px 16px; border-radius: 999px; background: linear-gradient(135deg, #b45309, #d97706); color: #fff; font-size: 11px; font-weight: 900; letter-spacing: 0.12em; text-transform: uppercase; margin-bottom: 10px;">🏅 ${escCert(badgeLabel)}</span>
            <h1 style="font-size: 28px; font-weight: 900; color: #0f172a; margin: 0; font-family: Georgia, serif; letter-spacing: 0.03em;">CERTIFICATE OF PROFICIENCY</h1>
            <p style="font-size: 12.5px; color: #64748b; margin: 6px 0 0 0; font-style: italic;">This official credential is proudly presented to</p>
          </div>

          <div style="text-align: center; margin: 14px auto; padding: 10px 24px; border-bottom: 2px solid #d97706; max-width: 520px;">
            <div style="font-size: 26px; font-weight: 900; color: #1e3a8a; font-family: Georgia, serif; letter-spacing: 0.02em;">${escCert(candName)}</div>
            <div style="font-size: 11.5px; font-weight: 700; color: #92400e; margin-top: 3px;">Assigned Batch: ${escCert(userBatch)}</div>
          </div>

          <p style="text-align: center; font-size: 13.5px; color: #334155; line-height: 1.7; max-width: 680px; margin: 14px auto;">
            for demonstrating outstanding skill, accuracy, and examination readiness in
            <strong style="color: #0f172a;">${escCert(disciplineTitle)}</strong>
            under strict SSC / High Court automated evaluation standards on the RP Skill Portal.
          </p>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 125px), 1fr)); gap: 10px; max-width: 660px; margin: 20px auto; text-align: center;">
            <div style="background: rgba(255,255,255,0.85); border: 1px solid #f59e0b; border-radius: 10px; padding: 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #78350f; text-transform: uppercase;">Verified Speed / Score</div>
              <div style="font-size: 18px; font-weight: 900; color: #1d4ed8; margin-top: 2px;">${escCert(speedShown)}</div>
            </div>
            <div style="background: rgba(255,255,255,0.85); border: 1px solid #f59e0b; border-radius: 10px; padding: 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #78350f; text-transform: uppercase;">Net Accuracy</div>
              <div style="font-size: 18px; font-weight: 900; color: #15803d; margin-top: 2px;">${escCert(accShown)}</div>
            </div>
            <div style="background: rgba(255,255,255,0.85); border: 1px solid #f59e0b; border-radius: 10px; padding: 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #78350f; text-transform: uppercase;">Practice Streak</div>
              <div style="font-size: 18px; font-weight: 900; color: #d97706; margin-top: 2px;">${escCert(streakShown)}</div>
            </div>
            <div style="background: rgba(255,255,255,0.85); border: 1px solid #f59e0b; border-radius: 10px; padding: 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #78350f; text-transform: uppercase;">Evaluation Grade</div>
              <div style="font-size: 18px; font-weight: 900; color: #7c3aed; margin-top: 2px;">A+ Distinction</div>
            </div>
          </div>

          <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 26px; padding-top: 14px; border-top: 1px dashed rgba(180,83,9,0.35); flex-wrap: wrap; gap: 14px;">
            <div>
              <div style="font-size: 11px; font-weight: 800; color: #475569;">Date of Issue: <strong style="color:#0f172a;">${issueDate}</strong></div>
              <div style="font-size: 10.5px; color: #64748b; margin-top: 2px;">Digitally Verified by RP Skill Automated Evaluation Engine</div>
            </div>
            <div style="text-align: center;">
              <div style="width: 64px; height: 64px; border-radius: 50%; border: 2px dashed #b45309; display: flex; align-items: center; justify-content: center; margin: 0 auto 4px auto; background: rgba(245,158,11,0.12); color: #92400e; font-size: 10px; font-weight: 900; text-align: center; line-height: 1.15;">OFFICIAL<br>SEAL<br>VERIFIED</div>
            </div>
            <div style="text-align: right;">
              <div style="font-family: Georgia, serif; font-size: 16px; font-weight: 800; font-style: italic; color: #1e293b; border-bottom: 1px solid #475569; padding-bottom: 2px;">Director, Ranjan Pathshala</div>
              <div style="font-size: 10.5px; font-weight: 800; color: #78350f; text-transform: uppercase; margin-top: 3px;">Chief Examination Controller</div>
            </div>
          </div>
        </div>
      `;
    }

export function printOrDownloadOfficialCertificate() {
      const stage = document.getElementById('official-certificate-printable-stage');
      if (!stage) return;
      const printContents = stage.outerHTML;
      const originalTitle = document.title;
      document.title = `RP_Skill_Official_Certificate_${(portalState.currentUser && portalState.currentUser.name ? portalState.currentUser.name : 'Scholar').replace(/\s+/g, '_')}`;
      const printFrame = document.createElement('iframe');
      printFrame.style.position = 'fixed';
      printFrame.style.right = '0';
      printFrame.style.bottom = '0';
      printFrame.style.width = '0';
      printFrame.style.height = '0';
      printFrame.style.border = '0';
      document.body.appendChild(printFrame);
      const doc = printFrame.contentWindow.document;
      doc.open();
      doc.write(`<!DOCTYPE html><html><head><title>${document.title}</title><style>@page { size: landscape; margin: 12mm; } body { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; margin: 0; padding: 10px; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }</style></head><body>${printContents}</body></html>`);
      doc.close();
      setTimeout(() => {
        printFrame.contentWindow.focus();
        printFrame.contentWindow.print();
        setTimeout(() => {
          document.body.removeChild(printFrame);
          document.title = originalTitle;
        }, 1200);
      }, 250);
    }

export function renderDashboardUI() {
      ensurePortalDataArrays();
      if (portalState.currentUser && typeof prefetchCoreMaterialTabsIdle === 'function') {
        prefetchCoreMaterialTabsIdle();
      }

      const materials = (portalState.globalData && portalState.globalData.materials && portalState.globalData.materials.length > 0) ? portalState.globalData.materials : portalState.materialsData;
      let pdfCount = 0;
      let wordCount = 0;
      let audioCount = 0;
      let typingCount = 0;
      let pitmanCount = 0;
      let videoCourseCount = 0;
      let learningUploadedCount = 0;
      let cbtCount = 0;
      for (let i = 0; i < materials.length; i++) {
        const t = String(materials[i] && materials[i].Type || '').toLowerCase();
        if (t === 'pdf') pdfCount++;
        else if (t === 'word') wordCount++;
        else if (t === 'audio') audioCount++;
        else if (t === 'typingtest') typingCount++;
        else if (t === 'pitman') pitmanCount++;
        else if (t === 'videocourse') videoCourseCount++;
        else if (t === 'learningtyping') learningUploadedCount++;
        else if (t === 'cbttest') cbtCount++;
      }

      const rawHist = (portalState.globalData && Array.isArray(portalState.globalData.userHistory) && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : ((portalState.globalData && Array.isArray(portalState.globalData.history) && portalState.globalData.history.length > 0)
            ? portalState.globalData.history
            : (portalState.allTestHistoryList || []));
      const myHist = filterRecordsForCurrentUser(rawHist, portalState.currentUser);
      const totalTestsGivenCount = portalState.currentUser
        ? myHist.length
        : ((portalState.globalData.stats && portalState.globalData.stats.totalTestsGiven) ? portalState.globalData.stats.totalTestsGiven : rawHist.length);

      const fmtStatNum = (val) => {
        const n = Number(val);
        return Number.isFinite(n) ? n.toLocaleString('en-US') : String(val ?? 0);
      };
      if (document.getElementById('stat-pdfs')) document.getElementById('stat-pdfs').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalPdfs) || pdfCount || 0);
      if (document.getElementById('stat-words')) document.getElementById('stat-words').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalWords) || wordCount || 0);
      if (document.getElementById('stat-audios')) document.getElementById('stat-audios').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalAudios) || audioCount || 0);
      if (document.getElementById('stat-typing-uploaded')) document.getElementById('stat-typing-uploaded').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalTypingTests !== undefined) ? portalState.globalData.stats.totalTypingTests : typingCount);
      if (document.getElementById('stat-learning-uploaded')) document.getElementById('stat-learning-uploaded').innerText = fmtStatNum(learningUploadedCount);
      if (document.getElementById('stat-pitman-uploaded')) document.getElementById('stat-pitman-uploaded').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalPitmanBooks !== undefined) ? portalState.globalData.stats.totalPitmanBooks : pitmanCount);
      if (document.getElementById('stat-videocourses')) document.getElementById('stat-videocourses').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalVideoCourses !== undefined) ? portalState.globalData.stats.totalVideoCourses : videoCourseCount);
      if (document.getElementById('stat-cbt-uploaded')) document.getElementById('stat-cbt-uploaded').innerText = fmtStatNum((portalState.globalData.stats && portalState.globalData.stats.totalCbtTests !== undefined && portalState.globalData.stats.totalCbtTests > 0) ? portalState.globalData.stats.totalCbtTests : cbtCount);
      if (document.getElementById('stat-total-tests-given')) document.getElementById('stat-total-tests-given').innerText = fmtStatNum(totalTestsGivenCount);
      if (typeof window.getScheduledLiveTestsList === 'function') {
        const ltRaw = window.getScheduledLiveTestsList() || [];
        const ltNow = Date.now();
        const ltEligible = ltRaw.filter(lt => {
          const stLow = String(lt?.status || '').trim().toLowerCase();
          if (stLow === 'hidden' || stLow === 'archived' || stLow === 'deleted') return false;
          const eMs = new Date(lt?.endTime).getTime();
          const disMins = (lt?.disappearAfterMinutes !== undefined && lt?.disappearAfterMinutes !== null && Number.isFinite(Number(lt.disappearAfterMinutes)) && Number(lt.disappearAfterMinutes) >= 0) ? Number(lt.disappearAfterMinutes) : 60;
          const disMs = eMs + (disMins * 60000);
          return isNaN(disMs) || ltNow < disMs;
        });
        const ltUpcoming = ltEligible.filter(lt => ltNow < new Date(lt?.startTime).getTime()).length;
        const ltLiveNow = ltEligible.filter(lt => {
          const s = new Date(lt?.startTime).getTime();
          const e = new Date(lt?.endTime).getTime();
          return ltNow >= s && ltNow < e;
        }).length;
        const totLtEl = document.getElementById('stat-total-live-tests');
        const upLtEl = document.getElementById('stat-upcoming-live-tests');
        const nowLtEl = document.getElementById('stat-live-now-tests');
        if (totLtEl) totLtEl.innerText = fmtStatNum(ltEligible.length);
        if (upLtEl) upLtEl.innerText = fmtStatNum(ltUpcoming);
        if (nowLtEl) nowLtEl.innerText = fmtStatNum(ltLiveNow);
      }

      const resolvedFooter = resolveAuthoritativeFooterStats({
        serverStats: portalState.globalData?.stats || null,
        topLevelState: portalState.globalData,
        hasAuthoritativeServerStats: Boolean(portalState.globalData?._authoritativeServerStats)
      });
      const footerWrap = document.getElementById('footer-traffic-counters');
      if (footerWrap) footerWrap.style.display = 'flex';
      const activeUsersDisplay = portalState.currentUser ? Math.max(1, Number(resolvedFooter.activeUsers || 0)) : Number(resolvedFooter.activeUsers || 0);
      if (document.getElementById('footer-active-users')) document.getElementById('footer-active-users').innerText = fmtStatNum(activeUsersDisplay);
      if (document.getElementById('footer-total-users')) document.getElementById('footer-total-users').innerText = fmtStatNum(resolvedFooter.totalUsers);
      if (document.getElementById('footer-total-visits')) document.getElementById('footer-total-visits').innerText = fmtStatNum(resolvedFooter.totalVisits);

      // Critical above-the-fold UI renders immediately
      renderPromoBanner();
      if (typeof renderDashboardFreeTierNotice === 'function') renderDashboardFreeTierNotice();
      if (typeof syncUnverifiedEmailPortalLockUI === 'function') syncUnverifiedEmailPortalLockUI(false);
      if (typeof renderDashboardCustomBanner === 'function') renderDashboardCustomBanner();
      if (typeof renderWebsiteTelegramChannelBanner === 'function') renderWebsiteTelegramChannelBanner();
      if (typeof window.renderDashboardExpiryRenewalAlert === 'function') window.renderDashboardExpiryRenewalAlert();
      if (typeof renderLiveTestsEverywhere === 'function') renderLiveTestsEverywhere();

      // Heavy below-the-fold widgets render across animation frames to keep scrolling responsive
      scheduleFrameTasks('dashboard-render', [
        () => { if (typeof window.renderStudentExamGoalTracker === 'function') window.renderStudentExamGoalTracker(); },
        () => { if (typeof window.renderDashboardLiveClassesCard === 'function') window.renderDashboardLiveClassesCard(false); },
        () => { if (typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') window.renderDashboardWeeklyErrorTrendSummary(); },
        () => { if (portalState.activeTab === 'batchhub' && typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub(); },
        () => renderAnnouncements(),
        () => renderHomework(),
        () => renderVideoReferences(),
        () => renderUserDashboardLeaderboards()
      ], 10);
    }

const STUDENT_EXAM_GOAL_KEY = 'rp_student_exam_goal_v1';

function _getStudentExamGoalStorageKey() {
  const uid = String(portalState.currentUser?.userId || '').trim().toUpperCase();
  return uid ? `${STUDENT_EXAM_GOAL_KEY}:${uid}` : STUDENT_EXAM_GOAL_KEY;
}

export function saveStudentExamGoalSettings() {
  const selEl = document.getElementById('dash-exam-goal-select');
  const dateEl = document.getElementById('dash-exam-goal-date');
  const customWpmEl = document.getElementById('dash-exam-custom-wpm');
  const customErrEl = document.getElementById('dash-exam-custom-error');
  const payload = {
    targetExamKey: selEl ? selEl.value : 'ssc_steno_d',
    examDateIso: dateEl ? dateEl.value : '',
    customMinWpm: customWpmEl ? Number(customWpmEl.value) || 40 : 40,
    customErrorCutoffPct: customErrEl ? Number(customErrEl.value) || 5 : 5,
  };
  try {
    localStorage.setItem(_getStudentExamGoalStorageKey(), JSON.stringify(payload));
  } catch (_err) {}
  renderStudentExamGoalTracker();
}

export function renderStudentExamGoalTracker() {
  const grid = document.getElementById('student-exam-ready-metrics-grid');
  if (!grid) return;

  let saved = {
    targetExamKey: 'ssc_steno_d',
    examDateIso: '',
    customMinWpm: 40,
    customErrorCutoffPct: 5,
  };
  try {
    const raw = localStorage.getItem(_getStudentExamGoalStorageKey()) || localStorage.getItem(STUDENT_EXAM_GOAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') saved = { ...saved, ...parsed };
    }
  } catch (_err) {}

  const selEl = document.getElementById('dash-exam-goal-select');
  const dateEl = document.getElementById('dash-exam-goal-date');
  const customWrap = document.getElementById('dash-exam-custom-wrap');
  const customWpmEl = document.getElementById('dash-exam-custom-wpm');
  const customErrEl = document.getElementById('dash-exam-custom-error');
  if (selEl && saved.targetExamKey) selEl.value = saved.targetExamKey;
  if (dateEl && saved.examDateIso !== undefined && dateEl.value !== saved.examDateIso) {
    dateEl.value = saved.examDateIso || '';
  }
  if (customWrap) {
    customWrap.style.display = (selEl ? selEl.value : saved.targetExamKey) === 'custom' ? 'flex' : 'none';
  }
  if (customWpmEl && document.activeElement !== customWpmEl) customWpmEl.value = String(saved.customMinWpm || 40);
  if (customErrEl && document.activeElement !== customErrEl) customErrEl.value = String(saved.customErrorCutoffPct || 5);

  const rawHist = (portalState.globalData && Array.isArray(portalState.globalData.userHistory) && portalState.globalData.userHistory.length > 0)
    ? portalState.globalData.userHistory
    : ((portalState.globalData && Array.isArray(portalState.globalData.history) && portalState.globalData.history.length > 0)
        ? portalState.globalData.history
        : (portalState.allTestHistoryList || []));
  const myHist = filterRecordsForCurrentUser(rawHist, portalState.currentUser);

  const summary = computeExamReadinessSummary({
    targetExamKey: saved.targetExamKey,
    examDateIso: saved.examDateIso,
    customMinWpm: saved.customMinWpm,
    customErrorCutoffPct: saved.customErrorCutoffPct,
    historyRows: myHist,
    todayIso: typeof getLocalDateString === 'function' ? getLocalDateString() : new Date().toISOString().slice(0, 10),
  });

  const countdownVal = summary.hasExamDate
    ? (summary.daysRemaining === 0 ? (summary.isPastDate ? 'Passed / Today' : 'Today') : `${summary.daysRemaining} Days Left`)
    : 'Not Set';
  const streakColor = summary.consecutivePassStreak >= 2 ? '#059669' : (summary.consecutivePassStreak === 1 ? '#2563eb' : 'var(--secondary)');
  const stateLabel = summary.examReadyState === 'ready'
    ? 'Exam-Ready Pace'
    : (summary.examReadyState === 'improving' ? 'Building Consistency' : 'Complete a Skill Test');

  grid.innerHTML = `
    <div style="padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--background);">
      <div style="font-size: 11px; font-weight: 700; color: var(--text-muted);">Countdown (${escapeHtml(summary.targetExamLabel)})</div>
      <div style="font-size: 18px; font-weight: 900; color: var(--primary); margin-top: 2px; font-variant-numeric: tabular-nums;">${escapeHtml(countdownVal)}</div>
    </div>
    <div style="padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--background);">
      <div style="font-size: 11px; font-weight: 700; color: var(--text-muted);">Qualifying Cutoff</div>
      <div style="font-size: 16px; font-weight: 800; color: var(--secondary); margin-top: 2px; font-variant-numeric: tabular-nums;">&le;${summary.targetCutoffPct}% Error &middot; &ge;${summary.minWpm} WPM</div>
    </div>
    <div style="padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--background);">
      <div style="font-size: 11px; font-weight: 700; color: var(--text-muted);">Exam-Ready Pass Streak</div>
      <div style="font-size: 18px; font-weight: 900; color: ${streakColor}; margin-top: 2px; font-variant-numeric: tabular-nums;">${summary.consecutivePassStreak} Pass Streak</div>
      <div style="font-size: 10.5px; color: var(--text-muted); font-weight: 600;">${escapeHtml(stateLabel)}</div>
    </div>
    <div style="padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--background);">
      <div style="font-size: 11px; font-weight: 700; color: var(--text-muted);">Best Accuracy &middot; Qualified</div>
      <div style="font-size: 16px; font-weight: 800; color: #059669; margin-top: 2px; font-variant-numeric: tabular-nums;">${summary.bestAccuracyPct}% &middot; ${summary.recentQualifiedCount}/${summary.totalEvaluatedCount} Tests</div>
    </div>
  `;
}

if (typeof window !== 'undefined') {
  window.renderStudentExamGoalTracker = renderStudentExamGoalTracker;
  window.saveStudentExamGoalSettings = saveStudentExamGoalSettings;
}

let _cachedDashLiveClasses = null;
let _lastDashLiveClassesSyncMs = 0;
let _dashLiveClassMode = 'upcoming';

export function setDashLiveClassMode(mode) {
      _dashLiveClassMode = mode === 'replays' ? 'replays' : 'upcoming';
      const upBtn = document.getElementById('dash-lc-tab-upcoming');
      const rpBtn = document.getElementById('dash-lc-tab-replays');
      if (upBtn) upBtn.className = _dashLiveClassMode === 'upcoming' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      if (rpBtn) rpBtn.className = _dashLiveClassMode === 'replays' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      renderDashboardLiveClassesCard(false);
    }

export async function renderDashboardLiveClassesCard(forceRefresh = false) {
      const card = document.getElementById('dash-live-classes-card');
      const listEl = document.getElementById('dash-live-classes-list');
      if (!card || !listEl || !portalState.currentUser) return;

      let rawClasses = (portalState.globalData && Array.isArray(portalState.globalData.liveClasses))
        ? portalState.globalData.liveClasses
        : (Array.isArray(_cachedDashLiveClasses) ? _cachedDashLiveClasses : null);

      if (forceRefresh || !Array.isArray(rawClasses) || (Date.now() - _lastDashLiveClassesSyncMs) > 60000) {
        try {
          const res = await apiCall('getLiveClasses', { forceFresh: Boolean(forceRefresh) }, !forceRefresh);
          if (res && res.success && Array.isArray(res.liveClasses)) {
            rawClasses = res.liveClasses;
            _cachedDashLiveClasses = rawClasses;
            _lastDashLiveClassesSyncMs = Date.now();
            if (portalState.globalData) portalState.globalData.liveClasses = rawClasses;
          }
        } catch (_lcErr) {}
      }

      const normalized = (Array.isArray(rawClasses) ? rawClasses : [])
        .map(c => normalizeLiveClassEntry(c))
        .filter(Boolean);
      const userRole = String(portalState.currentUser?.role || portalState.currentUser?.Role || 'user');
      const userBatches = typeof getUserAssignedBatchesList === 'function'
        ? getUserAssignedBatchesList(portalState.currentUser)
        : [String(portalState.currentUser?.batch || portalState.currentUser?.Batch || 'RP-Trail')];
      const scopedAll = filterLiveClassesForUser(normalized, userRole, userBatches);
      const upcomingList = scopedAll.filter(c => c.status !== 'Completed');
      const replayList = scopedAll.filter(c => Boolean(sanitizeLiveClassUrl(c.recordingUrl || '')));

      if (upcomingList.length === 0 && replayList.length === 0) {
        card.style.display = 'none';
        listEl.innerHTML = '';
        return;
      }

      const activeList = _dashLiveClassMode === 'replays' ? replayList : upcomingList;
      card.style.display = 'block';
      const upBtn = document.getElementById('dash-lc-tab-upcoming');
      const rpBtn = document.getElementById('dash-lc-tab-replays');
      if (upBtn) upBtn.textContent = `Upcoming (${upcomingList.length})`;
      if (rpBtn) rpBtn.textContent = `Past Recordings (${replayList.length})`;

      if (activeList.length === 0) {
        listEl.innerHTML = `<div style="grid-column: 1 / -1; font-size: 12px; color: var(--text-muted); padding: 12px; text-align: center; background: var(--background); border-radius: 10px; border: 1px dashed var(--border);">${_dashLiveClassMode === 'replays' ? 'No recorded class replays published for your batch yet.' : 'No upcoming live sessions scheduled right now. Check Past Recordings for replays.'}</div>`;
        return;
      }

      listEl.innerHTML = activeList.slice(0, 8).map((cls) => {
        const isReplayMode = _dashLiveClassMode === 'replays';
        const targetUrl = sanitizeLiveClassUrl(isReplayMode ? (cls.recordingUrl || cls.meetingUrl) : cls.meetingUrl);
        if (!targetUrl) return '';
        const isLiveNow = !isReplayMode && cls.status === 'Live Now';
        const statusColor = isReplayMode ? '#059669' : (isLiveNow ? '#dc2626' : '#2563eb');
        const safeCidJs = escapeHtml(String(cls.classId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeTitleJs = escapeHtml(String(cls.title || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeBatchJs = escapeHtml(String(cls.batchName || 'ALL').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        return `
          <div style="background: var(--background); border: 1px solid var(--border); border-left: 3.5px solid ${statusColor}; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px;">
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; flex-wrap: wrap;">
                <span style="font-size: 10.5px; font-weight: 800; color: ${statusColor}; background: ${isReplayMode ? 'rgba(16,185,129,0.12)' : (isLiveNow ? 'rgba(220,38,38,0.1)' : 'rgba(37,99,235,0.1)')}; padding: 2px 8px; border-radius: 999px;">
                  ${isReplayMode ? '▶ RECORDING' : (isLiveNow ? '🔴 LIVE NOW' : '📅 SCHEDULED')} · ${escapeHtml(cls.platform)}
                </span>
                <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted);">${escapeHtml(cls.batchName === 'ALL' ? 'All Batches' : cls.batchName)}</span>
              </div>
              <div style="font-size: 13px; font-weight: 800; color: var(--secondary); line-height: 1.35;">${escapeHtml(cls.title)}</div>
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 3px;">
                <i class="fa-solid fa-chalkboard-user"></i> ${escapeHtml(cls.instructorName)}
                ${cls.scheduledDate || cls.startTime ? ` · <span class="mono-num">${escapeHtml([cls.scheduledDate, cls.startTime].filter(Boolean).join(' '))}</span>` : ''}
                · ${cls.durationMins}m
              </div>
            </div>
            <a href="${escapeHtml(targetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm ${isReplayMode ? 'btn-success' : (isLiveNow ? 'btn-danger' : 'btn-primary')}" style="text-decoration: none; text-align: center; justify-content: center; font-weight: 800;" onclick="if(typeof window.trackLiveClassJoin==='function') window.trackLiveClassJoin('${safeCidJs}', '${safeTitleJs}', '${safeBatchJs}')">
              <i class="fa-solid ${isReplayMode ? 'fa-play' : 'fa-up-right-from-square'}"></i> ${isReplayMode ? 'Watch Recording' : 'Join Online Session'}
            </a>
          </div>
        `;
      }).join('');
    }

export function trackLiveClassJoin(classId, title, batchName) {
      if (!portalState.currentUser || !portalState.currentUser.userId) return;
      apiCall('recordLiveClassJoin', {
        classId,
        title,
        batchName,
        userName: portalState.currentUser.name || portalState.currentUser.userId
      }, true).catch(() => {});
    }

export function dismissDashboardOnboardingChecklist() {
      const uid = String(portalState.currentUser?.userId || 'anon').trim();
      try { localStorage.setItem(`rp_onboarding_dismissed_${uid}`, '1'); } catch (_e) {}
      const card = document.getElementById('dash-onboarding-checklist-card');
      if (card) card.style.display = 'none';
    }

export function renderDashboardOnboardingChecklist() {
      const card = document.getElementById('dash-onboarding-checklist-card');
      if (!card || !portalState.currentUser) return;
      const roleLow = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase().trim();
      if (roleLow === 'admin' || roleLow === 'superadmin') {
        card.style.display = 'none';
        return;
      }
      const uid = String(portalState.currentUser.userId || 'anon').trim();
      try {
        if (localStorage.getItem(`rp_onboarding_dismissed_${uid}`) === '1') {
          card.style.display = 'none';
          return;
        }
      } catch (_e) {}

      const rawHistArr = (portalState.globalData && Array.isArray(portalState.globalData.userHistory) && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (Array.isArray(portalState.allTestHistoryList) && portalState.allTestHistoryList.length > 0
            ? portalState.allTestHistoryList
            : ((portalState.globalData && Array.isArray(portalState.globalData.history)) ? portalState.globalData.history : []));
      const curUidLow = String(portalState.currentUser.userId || portalState.currentUser.UserID || '').trim().toLowerCase();
      const curNameLow = String(portalState.currentUser.name || portalState.currentUser.Name || '').trim().toLowerCase();
      const historyArr = rawHistArr.filter((h) => {
        if (!h || typeof h !== 'object') return false;
        const hUid = String(h.UserID || h.userId || '').trim().toLowerCase();
        const hName = String(h.UserName || h.userName || h.Name || '').trim().toLowerCase();
        if (curUidLow && hUid && hUid === curUidLow) return true;
        if (!hUid && curNameLow && hName && hName === curNameLow) return true;
        return false;
      });
      const checklist = computeStudentOnboardingChecklist(portalState.currentUser, historyArr.length);
      if (checklist.allDone) {
        card.style.display = 'none';
        return;
      }

      card.style.display = 'block';
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
          <div>
            <div style="font-size:13px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-list-check" style="color:#059669;"></i> Quick Start Checklist (${checklist.completedCount}/${checklist.totalCount} Done)</div>
            <div style="font-size:11.5px; color:var(--text-muted);">Complete these 3 quick steps to get set up for online classes &amp; tests.</div>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" style="font-size:11px; padding:3px 9px; min-height:26px;" onclick="if(typeof window.dismissDashboardOnboardingChecklist==='function') window.dismissDashboardOnboardingChecklist()">Dismiss</button>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap:8px;">
          ${checklist.steps.map((st, idx) => `
            <div style="padding:9px 11px; border-radius:10px; border:1px solid ${st.done ? 'rgba(16,185,129,0.35)' : 'var(--border)'}; background:${st.done ? 'rgba(16,185,129,0.06)' : 'var(--background)'}; display:flex; flex-direction:column; justify-content:space-between; gap:6px;">
              <div>
                <div style="font-size:12px; font-weight:800; color:${st.done ? '#059669' : 'var(--secondary)'};">
                  ${st.done ? '✓' : `${idx + 1}.`} ${escapeHtml(st.title)}
                </div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px; line-height:1.4;">${escapeHtml(st.description)}</div>
              </div>
              ${st.done ? '' : `<button type="button" class="btn btn-sm btn-primary" style="align-self:flex-start; font-size:11px; padding:3px 10px; min-height:26px;" onclick="navigateTo('${escapeHtml(st.actionTarget)}', true, true)">${escapeHtml(st.actionLabel)}</button>`}
            </div>
          `).join('')}
        </div>
      `;
    }

export function renderHelpOnlineFaqs(query = '') {
      const listEl = document.getElementById('help-online-faq-list');
      if (!listEl) return;
      const items = filterOnlineFaqs(DEFAULT_ONLINE_FAQS, query);
      if (items.length === 0) {
        listEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); padding:12px; text-align:center;">No matching FAQ found. Submit an In-App Ticket above and our team will assist you.</div>`;
        return;
      }
      listEl.innerHTML = items.map((faq, idx) => `
        <details ${idx === 0 && !query ? 'open' : ''} style="border:1px solid var(--border); border-radius:10px; background:var(--background); padding:10px 12px;">
          <summary style="cursor:pointer; font-size:13px; font-weight:800; color:var(--secondary); list-style:none; display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <span><span style="font-size:10px; font-weight:800; color:var(--primary); background:rgba(37,99,235,0.1); padding:2px 7px; border-radius:999px; margin-right:6px;">${escapeHtml(faq.category)}</span>${escapeHtml(faq.question)}</span>
            <i class="fa-solid fa-chevron-down" style="font-size:11px; color:var(--text-muted); flex-shrink:0;"></i>
          </summary>
          <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); font-size:12.5px; color:var(--text-muted); line-height:1.55;">
            ${escapeHtml(faq.answer)}
          </div>
        </details>
      `).join('');
    }

if (typeof window !== 'undefined') {
      window.renderDashboardLiveClassesCard = renderDashboardLiveClassesCard;
      window.setDashLiveClassMode = setDashLiveClassMode;
      window.trackLiveClassJoin = trackLiveClassJoin;
      window.renderDashboardOnboardingChecklist = renderDashboardOnboardingChecklist;
      window.dismissDashboardOnboardingChecklist = dismissDashboardOnboardingChecklist;
      window.renderHelpOnlineFaqs = renderHelpOnlineFaqs;
    }

export function renderDashboardFreeTierNotice() {
      if (typeof window.renderDashboardExpiryRenewalAlert === 'function') window.renderDashboardExpiryRenewalAlert();
      renderDashboardOnboardingChecklist();
      const el = document.getElementById('dashboard-free-tier-notice');
      if (!el || !portalState.currentUser) return;
      const authExpiryBanner = document.getElementById('dashboard-plan-expiry-alert-banner');
      if (authExpiryBanner && authExpiryBanner.style.display !== 'none' && authExpiryBanner.innerHTML.trim()) {
        el.style.display = 'none';
        return;
      }
      const roleStr = String(portalState.currentUser.role || portalState.currentUser.Role || 'user').toLowerCase();
      if (roleStr === 'admin' || roleStr === 'superadmin') {
        el.style.display = 'none';
        return;
      }
      const batchStr = String(portalState.currentUser.batch || portalState.currentUser.Batch || '').trim();
      const validUntil = String(portalState.currentUser.enrollmentValidUntil || (portalState.currentUser.preferences && (portalState.currentUser.preferences.enrollmentValidUntil || portalState.currentUser.preferences.validityUntil)) || '').trim();
      const todayIso = getLocalDateString();
      const isExpired = Boolean(validUntil && /^\d{4}-\d{2}-\d{2}$/.test(validUntil) && validUntil < todayIso);
      const isAutoFreeTier = Boolean(portalState.currentUser.autoSwitchedToFreeTier || (isExpired && (batchStr.toLowerCase() === 'rp-trail' || batchStr.toLowerCase() === 'free tier')) || (isExpired));
      if (!isAutoFreeTier && !isExpired) {
        el.style.display = 'none';
        return;
      }
      el.style.display = 'flex';
      el.style.cssText = 'display:flex; margin-bottom:16px; padding:12px 16px; border-radius:12px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.38); align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;';
      const prevBatch = portalState.currentUser.previousBatch || (portalState.currentUser.preferences && portalState.currentUser.preferences.previousBatch) || '';
      el.innerHTML = `
        <div style="display:flex; align-items:center; gap:10px; flex:1; min-width:240px;">
          <i class="fa-solid fa-hourglass-end" style="color:#d97706; font-size:18px;"></i>
          <div style="font-size:12.5px; color:var(--secondary); line-height:1.45;">
            <strong style="color:#b45309;">RP-Trial (Free Batch) Active${validUntil ? ' — Batch Validity Expired (' + escapeHtml(validUntil) + ')' : ''}</strong><br>
            <span style="color:var(--text-muted);">Your account has been automatically switched to <strong>RP-Trial</strong>${prevBatch ? ' (previous batch: ' + escapeHtml(prevBatch) + ')' : ''}. Free content remains accessible; contact your administrator to renew batch validity.</span>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="navigateTo('feedback', true, true)"><i class="fa-solid fa-headset"></i> Request Batch Renewal</button>
      `;
    }

export function getDateSpecificBannersMap() {
      try {
        const raw = localStorage.getItem('steno_date_specific_banners');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (e) {}
      return {};
    }

export function saveDateSpecificBannersMap(map, syncToServer = true) {
      try {
        localStorage.setItem('steno_date_specific_banners', JSON.stringify(map || {}));
      } catch (e) {}
      if (syncToServer) {
        const bannersArr = Object.values(map || {});
        apiCall('updateDateSpecificBanners', { banners: bannersArr }, true);
      }
    }

export let _topPromoBannerCycleTimer = null;

export let _topPromoBannerCycleIdx = 0;

export function renderPromoBanner() {
      const bannerElem = document.getElementById('announcement-banner');
      const bannerTextElem = document.getElementById('banner-text-content');
      if (!bannerElem) return;

      if (_topPromoBannerCycleTimer) {
        clearInterval(_topPromoBannerCycleTimer);
        _topPromoBannerCycleTimer = null;
      }

      const isLoggedIn = Boolean(portalState.currentUser && portalState.currentUser.userId);
      const activeTopBanners = [];

      // 1. Maintenance Mode Notice — render as a dedicated solid banner (never scrolled with regular promo tickers)
      const maintCfg = getMaintenanceConfig();
      if (maintCfg && maintCfg.enabled) {
        const scopeInfo = maintCfg.mode === 'full_site'
          ? 'Full Site Maintenance'
          : `Partial Maintenance`;
        const cleanMsg = String(maintCfg.message || 'Scheduled maintenance is in progress. Please check back shortly.').trim();
        const maintSig = `maint|${scopeInfo}|${cleanMsg}`;
        if (bannerElem.dataset.rpLastSig !== maintSig) {
          bannerElem.dataset.rpLastSig = maintSig;
          bannerElem.classList.add('rp-maint-solid-banner');
          bannerElem.style.display = 'flex';
          bannerElem.style.background = '#92400e';
          bannerElem.style.borderBottom = '2px solid #f59e0b';
          if (bannerTextElem) {
            bannerTextElem.innerHTML = `<span class="rp-maint-solid-inner"><i class="fa-solid fa-triangle-exclamation"></i> <strong>${escapeHtml(scopeInfo)}:</strong> ${escapeHtml(cleanMsg)}</span>`;
          }
        }
        return;
      }
      bannerElem.classList.remove('rp-maint-solid-banner');

      // 2. Date-Specific Top Website Banner Matter
      const todayStr = getLocalDateString();
      const dateBannersMap = getDateSpecificBannersMap();
      const todaySpecificMatter = dateBannersMap[todayStr];
      const loggedOutBannerEntry = dateBannersMap['__LOGGED_OUT_BANNER__'];
      const cloudMeta = (loggedOutBannerEntry && typeof loggedOutBannerEntry === 'object') ? loggedOutBannerEntry : {};

      // 3. General Admin Top Website Banner — supports Same Banner for Both OR Different Logged-Out vs Logged-In banners
      const serverBanner = (portalState.globalData && portalState.globalData.banner && typeof portalState.globalData.banner === 'object')
        ? portalState.globalData.banner
        : ((portalState.adminData && portalState.adminData.banner && typeof portalState.adminData.banner === 'object') ? portalState.adminData.banner : null);
      let cachedBanner = {};
      try {
        cachedBanner = JSON.parse(localStorage.getItem('steno_public_top_banner') || '{}') || {};
      } catch (e) {}
      const banner = (serverBanner && (serverBanner.text !== undefined || serverBanner.loggedOutText !== undefined || serverBanner.enabled !== undefined))
        ? { ...cachedBanner, ...serverBanner }
        : cachedBanner;

      const rawLoggedInText = String((banner && banner.text) || '').trim();
      const rawCloudLoggedOutText = String(
        typeof loggedOutBannerEntry === 'object' ? (cloudMeta.text || '') : (loggedOutBannerEntry || '')
      ).trim();
      const isSameForBoth = Boolean(
        banner.sameForBoth ||
        banner.bannerMode === 'same' ||
        cloudMeta.sameForBoth ||
        cloudMeta.bannerMode === 'same'
      );
      const rawLoggedOutText = String(
        isSameForBoth
          ? (rawLoggedInText || (banner && banner.loggedOutText) || rawCloudLoggedOutText)
          : ((banner && banner.loggedOutText) || rawCloudLoggedOutText || '')
      ).trim();
      const hasLoggedInText = Boolean(rawLoggedInText && rawLoggedInText !== '-');
      const hasLoggedOutText = Boolean(rawLoggedOutText && rawLoggedOutText !== '-');

      const splitMultiBannerLines = (rawVal) => {
        return String(rawVal || '')
          .split(/\r?\n|\|\|/)
          .map(s => s.replace(/\s+/g, ' ').trim())
          .filter(s => s && s !== '-');
      };

      const pushBannerLines = (rawVal, prefix = '') => {
        splitMultiBannerLines(rawVal).forEach(line => {
          activeTopBanners.push(prefix ? `${prefix} ${line}` : line);
        });
      };

      if ((isLoggedIn || isSameForBoth) && todaySpecificMatter && String(todaySpecificMatter.text || todaySpecificMatter || '').trim() !== '') {
        const textVal = typeof todaySpecificMatter === 'object' ? todaySpecificMatter.text : String(todaySpecificMatter);
        pushBannerLines(textVal, `📅 [${todayStr}]`);
      }

      const rawEnabledVal = (banner && banner.enabled !== undefined)
        ? banner.enabled
        : (cloudMeta.enabled !== undefined ? cloudMeta.enabled : true);
      let isForceEnabled = (hasLoggedInText || hasLoggedOutText) && (rawEnabledVal === true || String(rawEnabledVal).toLowerCase() === 'true');
      const now = new Date();
      const startTimeStr = (banner && banner.startTime) || cloudMeta.startTime || '';
      const stopTimeStr = (banner && banner.stopTime) || cloudMeta.stopTime || '';
      const parseBannerDateSafe = (raw) => {
        if (!raw) return null;
        const norm = String(raw).trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
        const d = new Date(norm);
        return isNaN(d.getTime()) ? null : d;
      };
      const startTime = parseBannerDateSafe(startTimeStr);
      const stopTime = parseBannerDateSafe(stopTimeStr);

      if (stopTime && !isNaN(stopTime.getTime()) && now > stopTime) {
        isForceEnabled = false;
        if (banner) {
          banner.enabled = false;
          banner.expiredByTime = true;
        }
        if (portalState.adminData && portalState.adminData.banner) {
          portalState.adminData.banner.enabled = false;
          portalState.adminData.banner.expiredByTime = true;
        }
      }

      const isWithinTimeRange = (!startTime || isNaN(startTime.getTime()) || now >= startTime) && (!stopTime || isNaN(stopTime.getTime()) || now <= stopTime);

      if (!isLoggedIn) {
        if (isForceEnabled && isWithinTimeRange && hasLoggedOutText) {
          pushBannerLines(rawLoggedOutText);
        } else if (isForceEnabled && isWithinTimeRange && isSameForBoth && hasLoggedInText) {
          pushBannerLines(rawLoggedInText);
        }
      } else {
        if (isForceEnabled && isWithinTimeRange && hasLoggedInText) {
          pushBannerLines(rawLoggedInText);
        }
      }

      if (activeTopBanners.length === 0) {
        bannerElem.style.display = 'none';
        if (bannerTextElem) bannerTextElem.innerHTML = '';
        return;
      }

      bannerElem.style.display = 'flex';
      if (!isLoggedIn && !isSameForBoth) {
        bannerElem.style.background = 'linear-gradient(90deg, #0f172a, #4338ca, #0284c7)';
        bannerElem.style.borderBottom = '1px solid rgba(129, 140, 248, 0.35)';
      } else {
        bannerElem.style.background = 'linear-gradient(90deg, #065f46, #0d9488, #2563eb)';
        bannerElem.style.borderBottom = '1px solid rgba(52, 211, 153, 0.3)';
      }

      // Render ALL active banners continuously on ONE single line with seamless dual-track looping
      if (bannerTextElem) {
        const itemsHtml = activeTopBanners
          .map((txt, idx) => {
            const sepHtml = idx > 0
              ? `<span class="rp-banner-marquee-sep" aria-hidden="true">◆</span>`
              : '';
            return `${sepHtml}<span class="rp-banner-marquee-item">${escapeHtml(txt)}</span>`;
          })
          .join('');
        const singleTrackHtml = `<span class="rp-banner-marquee-group">${itemsHtml}</span>`;
        const loopTrackHtml = `${itemsHtml}<span class="rp-banner-marquee-sep" aria-hidden="true">◆</span>`;
        bannerTextElem.innerHTML = `<span class="rp-banner-marquee-group">${loopTrackHtml}</span><span class="rp-banner-marquee-group" aria-hidden="true">${loopTrackHtml}</span>`;

        const marqueeWrapper = bannerElem.querySelector('.banner-marquee-wrapper');
        const marqueeContainer = bannerElem.querySelector('.banner-marquee-container');
        if (marqueeContainer) {
          const totalChars = activeTopBanners.reduce((acc, s) => acc + s.length, 0) + (activeTopBanners.length - 1) * 18;
          const durationSec = Math.max(16, Math.min(72, Math.round(totalChars * 0.22)));
          marqueeContainer.classList.remove('rp-banner-marquee-static');
          marqueeContainer.style.animationDuration = `${durationSec}s`;
          marqueeContainer.style.animationDelay = '0s';

          if (activeTopBanners.length === 1 && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => {
              if (!marqueeWrapper || !bannerTextElem.isConnected) return;
              const firstGroup = bannerTextElem.querySelector('.rp-banner-marquee-group');
              const groupW = firstGroup ? firstGroup.getBoundingClientRect().width : 0;
              const wrapW = marqueeWrapper.clientWidth || 0;
              if (groupW > 0 && wrapW > 0 && (groupW + 24) <= wrapW) {
                bannerTextElem.innerHTML = singleTrackHtml;
                marqueeContainer.classList.add('rp-banner-marquee-static');
                marqueeContainer.style.animationDuration = '';
                marqueeContainer.style.animationDelay = '';
              }
            });
          }
        }
      }
    }

export function getDashboardCustomBannerConfig() {
      if (portalState.globalData && portalState.globalData.dashboardBanner && typeof portalState.globalData.dashboardBanner === 'object' && portalState.globalData.dashboardBanner.mode) {
        return portalState.globalData.dashboardBanner;
      }
      if (portalState.adminData && portalState.adminData.dashboardBanner && typeof portalState.adminData.dashboardBanner === 'object' && portalState.adminData.dashboardBanner.mode) {
        return portalState.adminData.dashboardBanner;
      }
      try {
        const raw = localStorage.getItem('steno_dashboard_custom_banner');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (e) {}
      return {
        mode: 'hidden',
        scheduleType: 'always',
        targetDate: '',
        imageUrl: '',
        title: '',
        text: '',
        ctaText: '',
        ctaLink: ''
      };
    }

export function saveDashboardCustomBannerConfig(cfg) {
      const cleanCfg = cfg || { mode: 'hidden' };
      if (portalState.globalData) portalState.globalData.dashboardBanner = cleanCfg;
      if (portalState.adminData) portalState.adminData.dashboardBanner = cleanCfg;
      try {
        localStorage.setItem('steno_dashboard_custom_banner', JSON.stringify(cleanCfg));
      } catch (e) {}
    }

export let _dashBannerCycleTimer = null;

export let _dashBannerActiveSlide = 0;

export let _dashBannerSlidesTotal = 0;

export function goToDashboardCarouselSlide(idx) {
      if (_dashBannerSlidesTotal <= 0) return;
      _dashBannerActiveSlide = ((Number(idx) % _dashBannerSlidesTotal) + _dashBannerSlidesTotal) % _dashBannerSlidesTotal;
      const track = document.getElementById('rp-dash-carousel-track');
      if (track) track.style.transform = `translateX(-${_dashBannerActiveSlide * 100}%)`;
      document.querySelectorAll('#rp-dash-carousel-dots .rp-dash-carousel-dot').forEach((dot, i) => {
        dot.classList.toggle('active', i === _dashBannerActiveSlide);
        dot.setAttribute('aria-current', i === _dashBannerActiveSlide ? 'true' : 'false');
      });
    }

export function stepDashboardCarousel(delta) {
      goToDashboardCarouselSlide(_dashBannerActiveSlide + Number(delta || 1));
    }

export function pauseDashboardCarouselAutoScroll() {
      if (_dashBannerCycleTimer) {
        clearInterval(_dashBannerCycleTimer);
        _dashBannerCycleTimer = null;
      }
    }

export function resumeDashboardCarouselAutoScroll(intervalMs) {
      pauseDashboardCarouselAutoScroll();
      if (_dashBannerSlidesTotal > 1) {
        const ms = Math.max(2000, Math.min(30000, Number(intervalMs) || 4000));
        _dashBannerCycleTimer = setInterval(() => {
          if (
            document.hidden ||
            !portalState.currentUser ||
            portalState.activeTab !== 'dashboard' ||
            document.body.classList.contains('immersive-fullscreen-lock') ||
            document.body.classList.contains('cbt-exam-fullscreen-lock')
          ) {
            return;
          }
          stepDashboardCarousel(1);
        }, ms);
      }
    }

export function renderDashboardCustomBanner() {
      const container = document.getElementById('dashboard-custom-promo-banner');
      if (!container) return;
      pauseDashboardCarouselAutoScroll();

      const cfg = getDashboardCustomBannerConfig();
      const todayStr = getLocalDateString();
      const scheduleType = cfg ? (cfg.scheduleType || (cfg.targetDate ? 'specific_date' : 'always')) : 'always';
      const isDateMismatch = Boolean(scheduleType === 'specific_date' && cfg && cfg.targetDate && String(cfg.targetDate).trim() !== '' && cfg.targetDate !== todayStr);

      if (!cfg || cfg.mode === 'hidden' || isDateMismatch) {
        if (container.style.display !== 'none' || container.innerHTML !== '') {
          container.style.display = 'none';
          container.innerHTML = '';
        }
        _dashBannerSlidesTotal = 0;
        return;
      }

      // Normalize multi-image slides array + backward compatibility with legacy single imageUrl/title/text
      let slides = [];
      if (Array.isArray(cfg.slides) && cfg.slides.length > 0) {
        slides = cfg.slides.filter(s => s && (String(s.imageUrl || '').trim() || String(s.title || '').trim() || String(s.text || '').trim()));
      }
      if (slides.length === 0) {
        const showPhoto = Boolean((cfg.mode === 'both' || cfg.mode === 'photo') && cfg.imageUrl && String(cfg.imageUrl).trim() !== '');
        const showText = Boolean((cfg.mode === 'both' || cfg.mode === 'text') && ((cfg.title && String(cfg.title).trim()) || (cfg.text && String(cfg.text).trim())));
        if (showPhoto || showText) {
          slides.push({
            imageUrl: showPhoto ? String(cfg.imageUrl).trim() : '',
            title: showText ? String(cfg.title || '').trim() : '',
            text: showText ? String(cfg.text || '').trim() : '',
            ctaText: String(cfg.ctaText || '').trim(),
            ctaLink: String(cfg.ctaLink || '').trim()
          });
        }
      }

      if (slides.length === 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        _dashBannerSlidesTotal = 0;
        return;
      }

      const autoSec = Math.max(2, Math.min(30, parseInt(cfg.autoScrollSeconds || 4, 10) || 4));
      _dashBannerSlidesTotal = slides.length;
      _dashBannerActiveSlide = 0;

      const slidesHtml = slides.map((s, idx) => {
        const hasImg = (cfg.mode !== 'text') && s.imageUrl && String(s.imageUrl).trim() !== '';
        const resolvedImg = hasImg ? rpSanitizeUrl(getUniversalUrl(String(s.imageUrl).trim(), 'image')) : '';
        const hasCta = s.ctaText && String(s.ctaText).trim() !== '' && s.ctaLink && String(s.ctaLink).trim() !== '';
        const rawCtaLink = String(s.ctaLink || '').trim();
        const safeCtaUrl = rawCtaLink.startsWith('#') ? '' : rpSanitizeUrl(rawCtaLink);
        const safeTargetTab = escapeHtml(rawCtaLink.replace(/^#/, ''));
        const safeCtaTitleAttr = escapeHtml(String(s.ctaText || s.title || 'Material'));
        const ctaKind = safeCtaUrl && safeCtaUrl !== '#' ? classifyUniversalResourceUrl(rawCtaLink, s.ctaText || s.title || '') : 'external';
        const ctaHtml = hasCta
          ? (rawCtaLink.startsWith('#')
              ? `<button type="button" class="btn btn-primary btn-sm" data-nav-tab="${safeTargetTab}" onclick="navigateTo(this.dataset.navTab)"><i class="fa-solid fa-arrow-right"></i> ${escapeHtml(s.ctaText)}</button>`
              : (safeCtaUrl && (isGoogleDriveOrDocsUrl(rawCtaLink) || ctaKind === 'audio' || ctaKind === 'image' || ctaKind === 'pdf' || ctaKind === 'video')
                  ? `<button type="button" class="btn btn-primary btn-sm" data-media-url="${escapeHtml(safeCtaUrl)}" data-media-title="${safeCtaTitleAttr}" data-media-mode="${ctaKind === 'audio' ? 'audio' : 'auto'}" onclick="openUniversalMediaViewer(this.dataset.mediaUrl, this.dataset.mediaTitle, this.dataset.mediaMode === 'audio' ? true : 'auto')"><i class="fa-solid ${ctaKind === 'audio' ? 'fa-headphones' : (ctaKind === 'video' ? 'fa-play' : 'fa-eye')}"></i> ${escapeHtml(s.ctaText)}</button>`
                  : (safeCtaUrl && safeCtaUrl !== '#'
                      ? `<a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="text-decoration:none;"><i class="fa-solid fa-up-right-from-square"></i> ${escapeHtml(s.ctaText)}</a>`
                      : '')))
          : '';
        const showCaption = (cfg.mode !== 'photo') && ((s.title && String(s.title).trim()) || (s.text && String(s.text).trim()) || hasCta);
        const safeBannerImgTitle = escapeHtml(s.title || ('Dashboard Banner ' + (idx + 1)));

        if (hasImg && resolvedImg && resolvedImg !== '#') {
          return `
            <div class="rp-dash-carousel-slide">
              <div class="rp-dash-carousel-img-stage">
                <div class="rp-dash-carousel-blur-bg" style="background-image:url('${escapeHtml(resolvedImg)}')" aria-hidden="true"></div>
                <img src="${escapeHtml(resolvedImg)}" alt="${escapeHtml(s.title || ('Banner ' + (idx + 1)))}" data-img-src="${escapeHtml(resolvedImg)}" data-img-title="${safeBannerImgTitle}" onclick="openEmbeddedImageModal(this.dataset.imgSrc, this.dataset.imgTitle)" onerror="this.style.opacity='0.2'">
              </div>
              ${showCaption ? `
                <div class="rp-dash-carousel-caption">
                  <div style="flex:1; min-width:min(100%, 180px);">
                    ${s.title ? `<div class="rp-dash-carousel-caption-title">${escapeHtml(s.title)}</div>` : ''}
                    ${s.text ? `<div class="rp-dash-carousel-caption-text">${escapeHtml(s.text)}</div>` : ''}
                  </div>
                  ${ctaHtml ? `<div style="flex-shrink:0;">${ctaHtml}</div>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        }
        const formattedCfgTargetDate = (scheduleType === 'specific_date' && cfg.targetDate) ? (formatHumanReadableDate(cfg.targetDate) || cfg.targetDate) : '';
        return `
          <div class="rp-dash-carousel-slide" style="background:linear-gradient(135deg, rgba(37,99,235,0.10), rgba(99,102,241,0.10)); padding:14px 18px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; min-height:88px;">
            <div style="flex:1; min-width:min(100%, 200px);">
              ${s.title ? `<div style="font-size:15px; font-weight:800; color:var(--secondary); margin-bottom:2px;">${escapeHtml(s.title)}</div>` : ''}
              ${s.text ? `<div style="font-size:12.5px; color:var(--text-muted); line-height:1.45;">${escapeHtml(s.text)}</div>` : ''}
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              ${formattedCfgTargetDate ? `<span style="font-size:11px; font-weight:800; color:var(--primary);">📅 ${escapeHtml(formattedCfgTargetDate)}</span>` : ''}
              ${ctaHtml}
            </div>
          </div>
        `;
      }).join('');

      const dotsHtml = slides.length > 1
        ? `<div id="rp-dash-carousel-dots" class="rp-dash-carousel-dots" role="tablist" aria-label="Banner slides">${slides.map((_, i) => `<button type="button" class="rp-dash-carousel-dot ${i === 0 ? 'active' : ''}" onclick="goToDashboardCarouselSlide(${i})" aria-label="Go to banner slide ${i + 1}" aria-current="${i === 0 ? 'true' : 'false'}"></button>`).join('')}</div>`
        : '';

      container.style.display = 'block';
      container.innerHTML = `
        <div class="rp-dash-carousel" onmouseenter="pauseDashboardCarouselAutoScroll()" onmouseleave="resumeDashboardCarouselAutoScroll(${autoSec * 1000})">
          <div id="rp-dash-carousel-track" class="rp-dash-carousel-track">${slidesHtml}</div>
          ${slides.length > 1 ? `
            <button type="button" class="rp-dash-carousel-arrow prev" onclick="stepDashboardCarousel(-1)" aria-label="Previous banner"><i class="fa-solid fa-chevron-left"></i></button>
            <button type="button" class="rp-dash-carousel-arrow next" onclick="stepDashboardCarousel(1)" aria-label="Next banner"><i class="fa-solid fa-chevron-right"></i></button>
            ${dotsHtml}
          ` : ''}
        </div>
      `;

      if (slides.length > 1) {
        resumeDashboardCarouselAutoScroll(autoSec * 1000);
      }
    }

function _isTruthyCbtFlag(val) {
      if (val === true || val === 1) return true;
      if (val === false || val === 0 || val === null || val === undefined) return false;
      const s = String(val).trim().toLowerCase();
      return s === 'true' || s === 'yes' || s === '1';
    }

function _isGenericFallbackCategoryLabel(val) {
      const s = String(val || '').toLowerCase().trim();
      if (!s || s === '-' || s === 'general' || s === 'standard' || s === 'other') return true;
      if (/^skill\s*\/\s*typing\s*test$/.test(s)) return true;
      if (/^skill\s*test$/.test(s)) return true;
      return false;
    }

export function classifyLeaderboardCategory(recordOrExamName) {
      const isObj = recordOrExamName && typeof recordOrExamName === 'object';
      const rec = isObj ? recordOrExamName : null;
      const exam = String(isObj ? (rec.ExamName || rec.examName || rec.Title || rec.title || '') : (recordOrExamName || '')).toLowerCase().trim();
      const passageTitle = String(isObj ? (rec.PassageTitle || rec.passageTitle || '') : '').toLowerCase().trim();

      // 1. Strict CBT boolean flag (never treat string "No" / "false" / "0" as truthy!)
      if (isObj && (_isTruthyCbtFlag(rec.isCbtExam) || _isTruthyCbtFlag(rec.IsCbtExam))) return 'cbt';

      // 2. Explicit category / type / rule-key metadata (ignoring generic backend fallback "Skill / Typing Test")
      const explicitParts = isObj
        ? [
            rec.ExamCategory, rec.examCategory,
            rec.TestType, rec.testType,
            rec.TabType, rec.tabType,
            rec.sourceType, rec.SourceType,
            rec.MaterialType, rec.materialType,
            rec.Type, rec.type,
            rec.Category, rec.category,
            rec.ExamRuleKey, rec.examRuleKey,
            rec.evaluationRules && rec.evaluationRules.tabType
          ]
            .map(v => String(v || '').toLowerCase().trim())
            .filter(v => v && !_isGenericFallbackCategoryLabel(v))
        : [];
      const explicitRaw = explicitParts.join(' | ');

      if (explicitRaw) {
        if (/\bcbt\b|cbttest|computer[\s-]*based|mcq\s*exam/.test(explicitRaw)) return 'cbt';
        if (/\bpitman\b|shorthand\s*book|book\s*exercise/.test(explicitRaw)) return 'pitman';
        if (/learningtyping|ephemeral_learning|learning\s*typing|learning\s*exercise|touch[\s-]*typing|finger\s*guide|\blearning\b/.test(explicitRaw)) return 'learning';
        if (/\baudio\b|dictation|transcription|\bsteno\b/.test(explicitRaw)) return 'audio';
        if (/typingtest|skill\s*typing|\btyping\b/.test(explicitRaw)) return 'typing';
      }

      // 3. Strong ExamName prefix check (exact launcher prefixes: "CBT Exam:", "Pitman Test:", "Learning Exercise:", "Audio Dictation:", "Typing Test:")
      if (/^cbt\b/.test(exam)) return 'cbt';
      if (/^pitman\b/.test(exam)) return 'pitman';
      if (/^learning\b/.test(exam)) return 'learning';
      if (/^(audio|dictation|steno)\b/.test(exam)) return 'audio';
      if (/^(typing|skill\s*typing)\b/.test(exam)) return 'typing';

      // 4. Specific keyword check on ExamName (order: specific before generic)
      if (/\bcbt\b|cbttest|mcq\s*test|objective\s*test/.test(exam)) return 'cbt';
      if (/pitman|shorthand\s*exercise|plate\s*test/.test(exam)) return 'pitman';
      if (/learning\s*exercise|learning\s*typing|learning\s*material|touch[\s-]*typing|10[\s-]*finger|finger\s*drill|one-time\s*custom\s*rule/.test(exam)) return 'learning';
      if (/\baudio\b|dictation|transcription|\bsteno\b|shorthand\s*test|\b\d{2,3}\s*wpm\b/.test(exam)) return 'audio';
      if (/typing\s*test|skill\s*typing|typing\s*passage|typing\s*exam/.test(exam)) return 'typing';

      // 5. Check ExamRule column / rule key prefixes (e.g. "audio_ssc", "pitman_ex1", "typingtest_cpct", "cbttest_...")
      const ruleRaw = isObj ? String(rec.ExamRule || rec.examRule || rec.RuleName || rec.ruleName || '').toLowerCase().trim() : '';
      if (ruleRaw && !_isGenericFallbackCategoryLabel(ruleRaw)) {
        if (/^cbt|cbttest/.test(ruleRaw)) return 'cbt';
        if (/^pitman/.test(ruleRaw)) return 'pitman';
        if (/^learning|ephemeral_learning|one-time\s*custom/.test(ruleRaw)) return 'learning';
        if (/^audio|dictation|steno/.test(ruleRaw)) return 'audio';
        if (/^typingtest|typing\s*test/.test(ruleRaw)) return 'typing';
      }

      // 6. Cross-reference uploaded materials & scheduled live tests by ID, ExamName, or PassageTitle
      const cleanExamTitle = exam
        .replace(/^(live\s*test|audio\s*dictation|audio\s*test|pitman\s*test|pitman|typing\s*test|learning\s*exercise|cbt\s*exam)\s*[:·\-–—]\s*/i, '')
        .replace(/\s*\[[^\]]*\]\s*$/g, '')
        .replace(/\s*\(words\s*\d+[–-]\d+\)\s*$/i, '')
        .trim();
      const recMatId = isObj ? String(rec.MaterialID || rec.materialId || '').trim() : '';
      const recLtId = isObj ? String(rec.LiveTestID || rec.liveTestId || '').trim() : '';
      const validLtId = recLtId && recLtId !== '-' ? recLtId : '';

      const mapRawType = (rawT) => {
        const t = String(rawT || '').toLowerCase().replace(/[-_\s]/g, '');
        if (t === 'cbttest' || t === 'cbt') return 'cbt';
        if (t === 'pitman') return 'pitman';
        if (t === 'learningtyping' || t === 'learning') return 'learning';
        if (t === 'audio' || t === 'dictation' || t === 'steno') return 'audio';
        if (t === 'typingtest' || t === 'typing') return 'typing';
        return '';
      };

      try {
        if (validLtId || cleanExamTitle || passageTitle) {
          const ltList = typeof window.getScheduledLiveTestsList === 'function' ? window.getScheduledLiveTestsList() : [];
          const ltHit = ltList.find(lt =>
            (validLtId && String(lt.id || '') === validLtId) ||
            (cleanExamTitle && String(lt.title || '').toLowerCase().trim() === cleanExamTitle) ||
            (passageTitle && passageTitle !== '-' && String(lt.title || '').toLowerCase().trim() === passageTitle)
          );
          if (ltHit) {
            const mapped = mapRawType(ltHit.category || ltHit.type);
            if (mapped) return mapped;
          }
        }
        const mats = Array.isArray(portalState.materialsData) ? portalState.materialsData : [];
        if (mats.length > 0 && (recMatId || cleanExamTitle || (passageTitle && passageTitle !== '-'))) {
          const matHit = mats.find(m => {
            const mTitle = String(m.Title || m.title || '').toLowerCase().trim();
            return (
              (recMatId && String(m.ID || m.id || '') === recMatId) ||
              (cleanExamTitle && mTitle === cleanExamTitle) ||
              (passageTitle && passageTitle !== '-' && mTitle === passageTitle)
            );
          });
          if (matHit) {
            const mapped = mapRawType(matHit.Type || matHit.type);
            if (mapped) return mapped;
          }
        }
      } catch (_lookupErr) {}

      // Return '' (unclassified) instead of dumping unrelated tests into 'typing'
      return '';
    }

export function sortLeaderboardEntries(list) {
      return list.slice().sort((a, b) => {
        const isCbtA = classifyLeaderboardCategory(a) === 'cbt';
        const isCbtB = classifyLeaderboardCategory(b) === 'cbt';
        const marksDiff = parseFloat(b.MarksObtained || b.marksObtained || 0) - parseFloat(a.MarksObtained || a.marksObtained || 0);
        if (isCbtA && isCbtB && marksDiff !== 0) return marksDiff;
        const accDiff = parseFloat(b.AccuracyPercentage || 0) - parseFloat(a.AccuracyPercentage || 0);
        if (accDiff !== 0) return accDiff;
        const spdDiff = parseFloat(b.NetSpeed || 0) - parseFloat(a.NetSpeed || 0);
        if (spdDiff !== 0) return spdDiff;
        return marksDiff;
      });
    }

export function cleanLeaderboardExamTitle(rawTitle) {
      return String(rawTitle || '')
        .replace(/[-–—]?\s*\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?/g, '')
        .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
        .replace(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g, '')
        .replace(/[-–—]\s*$/, '')
        .trim() || '-';
    }

export let currentToppersTimeframe = 'today';

export let currentModalLbTimeframe = 'today';

export let currentModalLbCategory = 'ALL';

export let _toppersAutoScrollTimer = null;

export let _isToppersAutoScrollPaused = false;

export function filterHistoryByTimeframe(rawList, timeframe) {
      const todayStr = getLocalDateString();
      const nowMs = Date.now();
      return rawList.filter(h => {
        const dStr = formatLocalDate(h.Date || h.date || h.typingDate);
        if (!dStr || dStr === '-') return timeframe === 'alltime';
        if (timeframe === 'today') return dStr === todayStr;
        if (timeframe === 'weekly') {
          const dt = new Date(dStr + 'T00:00:00');
          if (isNaN(dt.getTime())) return true;
          const diffDays = (nowMs - dt.getTime()) / 86400000;
          return diffDays >= -1 && diffDays <= 7.5;
        }
        return true; // 'alltime'
      });
    }

export function switchDashboardToppersTimeframe(timeframe) {
      currentToppersTimeframe = timeframe || 'today';
      ['today', 'weekly', 'alltime'].forEach(tf => {
        const btn = document.getElementById(`toppers-tf-btn-${tf}`);
        if (!btn) return;
        if (tf === currentToppersTimeframe) {
          btn.classList.remove('btn-secondary');
          btn.classList.add('btn-primary');
          btn.style.background = 'var(--primary)';
          btn.style.color = '#fff';
        } else {
          btn.classList.remove('btn-primary');
          btn.classList.add('btn-secondary');
          btn.style.background = '';
          btn.style.color = '';
        }
      });
      renderUserDashboardLeaderboards();
    }

export function scrollToppersCarouselBy(deltaPx) {
      const track = document.getElementById('toppers-autoscroll-track');
      if (!track) return;
      if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 8 && deltaPx > 0) {
        track.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        track.scrollBy({ left: deltaPx, behavior: 'smooth' });
      }
    }

export function startToppersCarouselAutoScroll() {
      if (_toppersAutoScrollTimer) {
        clearInterval(_toppersAutoScrollTimer);
        _toppersAutoScrollTimer = null;
      }
      _toppersAutoScrollTimer = setInterval(() => {
        if (
          _isToppersAutoScrollPaused ||
          document.hidden ||
          !portalState.currentUser ||
          portalState.activeTab !== 'dashboard' ||
          document.body.classList.contains('immersive-fullscreen-lock') ||
          document.body.classList.contains('cbt-exam-fullscreen-lock')
        ) {
          return;
        }
        const track = document.getElementById('toppers-autoscroll-track');
        if (!track || track.children.length <= 1 || track.offsetParent === null) return;
        if (track.scrollWidth <= track.clientWidth + 4) return;
        if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 8) {
          track.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          track.scrollBy({ left: 265, behavior: 'smooth' });
        }
      }, 3200);
    }

export function stopDashboardAutoTimers() {
      pauseDashboardCarouselAutoScroll();
      if (_toppersAutoScrollTimer) {
        clearInterval(_toppersAutoScrollTimer);
        _toppersAutoScrollTimer = null;
      }
    }
if (typeof window !== 'undefined') {
      window.stopDashboardAutoTimers = stopDashboardAutoTimers;
    }

export function buildGlobalUniqueUserRankings(entries) {
      const sortedAll = sortLeaderboardEntries(Array.isArray(entries) ? entries : []);
      const seenUsers = new Set();
      const uniqueList = [];
      for (const item of sortedAll) {
        if (!item) continue;
        const uid = String(item.UserID || item.userId || '').trim().toLowerCase();
        const uname = String(item.UserName || item.userName || '').trim().toLowerCase();
        const key = uid || uname;
        if (!key) continue;
        if (seenUsers.has(key)) continue;
        seenUsers.add(key);
        uniqueList.push(item);
      }
      return uniqueList;
    }

export function renderUserDashboardLeaderboards() {
      const baseHistory = (portalState.globalData.leaderboardHistory && portalState.globalData.leaderboardHistory.length > 0)
        ? portalState.globalData.leaderboardHistory
        : ((portalState.globalData.history && portalState.globalData.history.length > 0)
            ? portalState.globalData.history
            : (Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : []));
      const activeList = filterHistoryByTimeframe(baseHistory, currentToppersTimeframe);

      const podiumContainer = document.getElementById('dashboard-toppers-podium-and-table');
      if (!podiumContainer) return;

      const tfLabel = currentToppersTimeframe === 'weekly'
        ? 'Weekly (Last 7 Days)'
        : (currentToppersTimeframe === 'alltime' ? 'All-Time Hall of Fame' : "Today's Live");

      // Compute Global All-Batch #1 Topper & Current User's Global Rank strictly within each exact test category
      const allCatDefs = [
        { key: 'audio', icon: '🎧', label: 'Audio Dictation', color: '#d97706', tint: 'rgba(245,158,11,0.08)' },
        { key: 'pitman', icon: '📖', label: 'Pitman Shorthand', color: '#059669', tint: 'rgba(16,185,129,0.08)' },
        { key: 'typing', icon: '⌨️', label: 'Typing Skill Test', color: '#2563eb', tint: 'rgba(37,99,235,0.08)' },
        { key: 'learning', icon: '🎓', label: 'Learning Typing', color: '#0891b2', tint: 'rgba(8,145,178,0.08)' },
        { key: 'cbt', icon: '🖥️', label: 'CBT Exam', color: '#7c3aed', tint: 'rgba(124,58,237,0.08)' }
      ];

      const categoryTopperCardsHtml = allCatDefs.map(cd => {
        const catAllAttempts = sortLeaderboardEntries(activeList.filter(h => classifyLeaderboardCategory(h) === cd.key));
        const catPool = buildGlobalUniqueUserRankings(catAllAttempts);
        const topEntry = catPool[0];
        const myIdx = portalState.currentUser
          ? catAllAttempts.findIndex(item =>
              String(item.UserID || item.userId || '') === String(portalState.currentUser.userId || '') ||
              String(item.UserName || item.userName || '').toLowerCase() === String(portalState.currentUser.name || '').toLowerCase()
            )
          : -1;
        const myRankBadge = myIdx !== -1 ? `Best: #${myIdx + 1}/${catAllAttempts.length}` : `${catAllAttempts.length} Attempt${catAllAttempts.length === 1 ? '' : 's'}`;

        if (!topEntry) {
          const emptyClaimCta = /\b(test|exam)\s*$/i.test(cd.label)
            ? `Submit a ${cd.label} to claim #1 →`
            : `Submit a ${cd.label} test to claim #1 →`;
          return `
            <div class="rp-topper-card is-empty" onclick="openTodayCompleteLeaderboardModal('${cd.key}')" style="flex: 0 0 255px; min-width: 245px; cursor: pointer; background: var(--surface); border: 1px dashed var(--border); border-top: 3px solid ${cd.color}; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; scroll-snap-align: start;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                <span style="font-size: 11px; font-weight: 800; color: ${cd.color}; text-transform: uppercase;">${cd.icon} ${cd.label} #1</span>
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted);">${tfLabel}</span>
              </div>
              <div style="font-size: 13px; font-weight: 700; color: var(--text-muted); padding: 6px 0;">No ${cd.label} rank yet</div>
              <div style="font-size: 11px; color: var(--primary); font-weight: 700;">${emptyClaimCta}</div>
            </div>
          `;
        }

        const dualTop = computeLeaderboardDualSpeeds(topEntry);
        const topExName = dualTop.exerciseName || cleanLeaderboardExamTitle(topEntry.ExamName || topEntry.examName);
        const speedOrMarks = cd.key === 'cbt'
          ? `${topEntry.MarksObtained || 0}/${topEntry.TotalMarks || 100} Marks`
          : `${dualTop.submittedSpeed} / ${dualTop.allottedSpeed} WPM`;

        return `
          <div class="rp-topper-card" onclick="openTodayCompleteLeaderboardModal('${cd.key}')" title="Click to open full ${cd.label} standings (Submitted-Time / Allotted-Time WPM)" style="flex: 0 0 265px; min-width: 255px; cursor: pointer; background: linear-gradient(155deg, ${cd.tint} 0%, var(--surface) 62%); border: 1px solid var(--border); border-top: 3px solid ${cd.color}; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; scroll-snap-align: start;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
              <span style="font-size: 11px; font-weight: 800; color: ${cd.color}; text-transform: uppercase;">${cd.icon} ${cd.label}</span>
              <span style="font-size: 10.5px; font-weight: 800; color: #b45309; background: rgba(245,158,11,0.16); padding: 2px 7px; border-radius: 6px;">🥇 #1</span>
            </div>
            <div style="font-size: 15px; font-weight: 800; color: var(--secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;">
              ${escapeHtml(topEntry.UserName || topEntry.userName || 'Topper Student')}
            </div>
            <div style="font-size: 11px; font-weight: 600; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
              ${escapeHtml(topExName)}
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 8px; margin-top: 4px; border-top: 1px dashed var(--border); font-size: 11.5px; font-variant-numeric: tabular-nums; gap: 6px;">
              ${cd.key === 'cbt'
                ? `<span style="font-weight: 800; color: var(--success);">🏆 ${topEntry.MarksObtained || 0}/${topEntry.TotalMarks || 100} Marks</span><span style="font-weight: 800; color: ${cd.color};">✔ ${topEntry.CorrectWords ?? topEntry.correctCount ?? '-'} Correct</span>`
                : `<span style="font-weight: 800; color: var(--success);">🎯 ${topEntry.AccuracyPercentage || 0}%</span><span style="font-weight: 800; color: ${cd.color};" title="Submitted Time WPM / Allotted Time WPM">⚡ ${speedOrMarks}</span>`}
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; font-weight: 700; color: var(--text-muted); margin-top: 2px; font-variant-numeric: tabular-nums;">
              <span>${cd.key === 'cbt' ? `${cd.label} Only` : 'User / Allotted WPM'}</span>
              <span style="color: var(--primary); font-weight: 800;">${myRankBadge}</span>
            </div>
          </div>
        `;
      }).join('');

      podiumContainer.innerHTML = `
        <div style="position: relative; width: 100%;" onmouseenter="_isToppersAutoScrollPaused = true" onmouseleave="_isToppersAutoScrollPaused = false">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; font-size: 11.5px; color: var(--text-muted); font-weight: 700; flex-wrap: wrap; gap: 6px;">
            <span><i class="fa-solid fa-crown" style="color: #f59e0b;"></i> Strict Category-Wise Global Rankings — <strong style="color: var(--secondary);">${tfLabel}</strong></span>
            <div style="display: inline-flex; gap: 6px;">
              <button type="button" class="btn btn-secondary btn-sm" style="padding: 3px 9px; font-size: 11px;" onclick="scrollToppersCarouselBy(-275)" title="Scroll Left"><i class="fa-solid fa-chevron-left"></i></button>
              <button type="button" class="btn btn-secondary btn-sm" style="padding: 3px 9px; font-size: 11px;" onclick="scrollToppersCarouselBy(275)" title="Scroll Right"><i class="fa-solid fa-chevron-right"></i></button>
            </div>
          </div>
          <div class="rp-toppers-scroll-wrap">
            <div id="toppers-autoscroll-track" style="display: flex; gap: 12px; overflow-x: auto; scroll-behavior: smooth; scroll-snap-type: x mandatory; padding: 4px 28px 10px 2px; -webkit-overflow-scrolling: touch;">
              ${categoryTopperCardsHtml}
            </div>
            <div id="toppers-scroll-right-fade" class="rp-toppers-right-fade" aria-hidden="true"></div>
          </div>
        </div>
      `;

      const toppersTrackEl = document.getElementById('toppers-autoscroll-track');
      const toppersFadeEl = document.getElementById('toppers-scroll-right-fade');
      if (toppersTrackEl && toppersFadeEl) {
        const syncToppersFade = () => {
          const hasOverflow = toppersTrackEl.scrollWidth > toppersTrackEl.clientWidth + 6;
          const atEnd = toppersTrackEl.scrollLeft + toppersTrackEl.clientWidth >= toppersTrackEl.scrollWidth - 8;
          toppersFadeEl.classList.toggle('is-hidden', !hasOverflow || atEnd);
        };
        toppersTrackEl.addEventListener('scroll', syncToppersFade, { passive: true });
        requestAnimationFrame(syncToppersFade);
      }

      startToppersCarouselAutoScroll();
    }

export function switchModalLeaderboardTimeframe(tf, clickedBtn) {
      currentModalLbTimeframe = tf || 'weekly';
      const group = document.getElementById('modal-lb-timeframe-group');
      if (group) {
        group.querySelectorAll('button').forEach(b => {
          const isMatch = b.getAttribute('data-modaltf') === currentModalLbTimeframe || b === clickedBtn;
          b.className = isMatch ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
        });
      }
      ['weekly', 'alltime', 'today'].forEach(k => {
        const b = document.getElementById(`modal-lb-tf-${k}`);
        if (!b) return;
        if (k === currentModalLbTimeframe) {
          b.style.background = '#fff';
          b.style.color = '#0f172a';
        } else {
          b.style.background = 'transparent';
          b.style.color = '#475569';
        }
      });
      renderTodayFullLeaderboardModalTable(currentModalLbCategory);
    }

export function openTodayCompleteLeaderboardModal(initialTab = 'ALL') {
      const modal = document.getElementById('today-full-leaderboard-modal');
      if (!modal) return;
      modal.style.display = 'flex';
      currentModalLbCategory = initialTab || 'ALL';
      const btn = document.querySelector(`.today-lb-tab-btn[data-lbtab="${initialTab}"]`);
      renderTodayFullLeaderboardModalTable(initialTab, btn);
    }

export function renderTodayFullLeaderboardModalTable(category = 'ALL', btn = null) {
      currentModalLbCategory = category || 'ALL';
      if (btn && btn.parentElement) {
        btn.parentElement.querySelectorAll('.today-lb-tab-btn').forEach(b => {
          b.classList.remove('btn-primary');
          b.classList.add('btn-secondary');
        });
        btn.classList.remove('btn-secondary');
        btn.classList.add('btn-primary');
      }

      const baseHistory = (portalState.globalData.leaderboardHistory && portalState.globalData.leaderboardHistory.length > 0)
        ? portalState.globalData.leaderboardHistory
        : ((portalState.globalData.history && portalState.globalData.history.length > 0)
            ? portalState.globalData.history
            : (Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : []));
      let filteredList = filterHistoryByTimeframe(baseHistory, currentModalLbTimeframe);

      if (category !== 'ALL') {
        filteredList = filteredList.filter(h => classifyLeaderboardCategory(h) === category);
      }

      // Show ALL tests submitted by users in Today / Weekly / All-Time (no single-row user deduplication)
      const sorted = sortLeaderboardEntries(filteredList);
      const summaryEl = document.getElementById('today-full-leaderboard-my-summary');
      const wrapEl = document.getElementById('today-full-leaderboard-table-wrap');
      const tfDisplay = currentModalLbTimeframe === 'weekly' ? 'Weekly' : (currentModalLbTimeframe === 'alltime' ? 'All-Time' : "Today's");

      const resolveLeaderboardExerciseName = (h) => {
        const explicit = String(
          h.PassageTitle || h.passageTitle ||
          h.ExerciseName || h.exerciseName ||
          h.MaterialTitle || h.materialTitle ||
          h.PassageName || h.passageName ||
          h.Title || h.title || ''
        ).trim();
        if (explicit && explicit !== '-') return explicit;
        // Fallback: parse from ExamName and strip rule prefix/suffix where present
        const rawExam = String(h.ExamName || h.examName || '').trim();
        if (!rawExam) return 'Practice Exercise';
        if (rawExam.includes('|')) {
          const parts = rawExam.split('|').map(s => s.trim()).filter(Boolean);
          if (parts.length >= 2) return parts[parts.length - 1];
        }
        if (rawExam.includes('—')) {
          const parts = rawExam.split('—').map(s => s.trim()).filter(Boolean);
          if (parts.length >= 2) return parts[parts.length - 1];
        }
        const cleaned = cleanLeaderboardExamTitle(rawExam);
        return cleaned || rawExam;
      };

      if (summaryEl && portalState.currentUser) {
        const myIndices = [];
        sorted.forEach((item, i) => {
          if (
            String(item.UserID || item.userId || '') === String(portalState.currentUser.userId || '') ||
            String(item.UserName || item.userName || '').toLowerCase() === String(portalState.currentUser.name || '').toLowerCase()
          ) {
            myIndices.push(i);
          }
        });
        if (myIndices.length > 0) {
          const bestIdx = myIndices[0];
          const mine = sorted[bestIdx];
          const mineCat = classifyLeaderboardCategory(mine);
          const mineStatsStr = (mineCat === 'cbt' || category === 'cbt')
            ? `Marks: ${mine.MarksObtained ?? mine.CorrectWords ?? 0}/${mine.TotalMarks ?? mine.TotalWord ?? 100}`
            : `Accuracy: ${mine.AccuracyPercentage}% · Speed: ${mine.NetSpeed || 0} WPM`;
          summaryEl.innerHTML = `🌟 <strong>${escapeHtml(portalState.currentUser.name)}</strong> — Best ${tfDisplay} Rank in <strong>${escapeHtml(category.toUpperCase())}</strong>: <span style="color:var(--primary); font-size:14px;">#${bestIdx + 1}</span> (${myIndices.length} test${myIndices.length === 1 ? '' : 's'} shown out of ${sorted.length} total attempts · ${mineStatsStr})`;
        } else {
          summaryEl.innerHTML = `🌐 Showing All ${tfDisplay} Test Attempts (Irrespective of Batch) for <strong>${escapeHtml(category.toUpperCase())}</strong> (${sorted.length} total attempts). Submit a test in this category to appear here!`;
        }
      }

      if (!wrapEl) return;
      if (sorted.length === 0) {
        wrapEl.innerHTML = window.buildRpEmptyStateHtml(
          'No leaderboard rankings yet',
          'Complete a test in this exact category to record the first ranked score.',
          'Start Practice Test',
          "navigateTo('audio', true, true)"
        );
        return;
      }

      const isCbtTableOnly = category === 'cbt';
      let rowsHtml = sorted.map((h, idx) => {
        const rank = idx + 1;
        const catType = classifyLeaderboardCategory(h);
        let catBadge = '<span style="background:rgba(100,116,139,0.14); color:#64748b; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">TEST</span>';
        if (catType === 'typing') catBadge = '<span style="background:rgba(79,70,229,0.14); color:#4f46e5; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">TYPING</span>';
        else if (catType === 'pitman') catBadge = '<span style="background:rgba(16,185,129,0.14); color:#059669; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">PITMAN</span>';
        else if (catType === 'audio') catBadge = '<span style="background:rgba(245,158,11,0.15); color:#d97706; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">AUDIO</span>';
        else if (catType === 'learning') catBadge = '<span style="background:rgba(8,145,178,0.15); color:#0891b2; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">LEARNING</span>';
        else if (catType === 'cbt') catBadge = '<span style="background:rgba(124,58,237,0.15); color:#7c3aed; padding:2px 8px; border-radius:6px; font-weight:800; font-size:10px;">CBT EXAM</span>';

        const isMe = portalState.currentUser && (String(h.UserID || h.userId || '') === String(portalState.currentUser.userId || '') || String(h.UserName || h.userName || '').toLowerCase() === String(portalState.currentUser.name || '').toLowerCase());
        const medal = rank === 1 ? '🥇 #1' : (rank === 2 ? '🥈 #2' : (rank === 3 ? '🥉 #3' : `#${rank}`));
        const dual = computeLeaderboardDualSpeeds(h);
        const exerciseTitle = resolveLeaderboardExerciseName(h) || dual.exerciseName;
        const marksCol = `${escapeHtml(h.MarksObtained ?? h.CorrectWords ?? 0)} / ${escapeHtml(h.TotalMarks ?? h.TotalWord ?? 100)} Marks`;
        return `
          <tr style="${isMe ? 'background: rgba(79,70,229,0.1); font-weight: 700;' : ''}">
            <td class="mono-num"><strong>${medal}</strong></td>
            <td>${escapeHtml(h.UserName || 'Student')} ${isMe ? '<span style="background:var(--primary); color:#fff; padding:1px 6px; border-radius:8px; font-size:10px; margin-left:4px;">YOU</span>' : ''}</td>
            <td>${catBadge}</td>
            <td style="font-weight:700; color:var(--secondary);">${escapeHtml(exerciseTitle)}</td>
            <td class="mono-num" style="color:${catType === 'cbt' ? '#7c3aed' : '#16a34a'}; font-weight:800;">${catType === 'cbt' ? marksCol : escapeHtml(h.AccuracyPercentage || 0) + '%'}</td>
            <td class="mono-num" style="color:#0284c7; font-weight:800;">
              ${catType === 'cbt' ? escapeHtml((h.CorrectWords ?? h.correctCount ?? '-') + ' / ' + (h.TotalWord ?? '-')) : `${dual.submittedSpeed} WPM${dual.timeUsedLabel !== '—' ? `<div style="font-size:10px; font-weight:600; color:var(--text-muted);">${escapeHtml(dual.timeUsedLabel)}</div>` : ''}`}
            </td>
            <td class="mono-num" style="color:var(--primary); font-weight:800;">
              ${catType === 'cbt' ? (dual.timeUsedLabel !== '—' ? escapeHtml(dual.timeUsedLabel) : '—') : `${dual.allottedSpeed} WPM${dual.timeAllottedLabel !== '—' ? `<div style="font-size:10px; font-weight:600; color:var(--text-muted);">${escapeHtml(dual.timeAllottedLabel)}</div>` : ''}`}
            </td>
          </tr>
        `;
      }).join('');

      wrapEl.innerHTML = `
        <div class="table-container">
        <table border="1" borderColor="var(--border)" cellpadding="9" style="width:100%; min-width:680px; border-collapse:collapse; font-size:12px;">
          <thead style="background: var(--background);">
            <tr>
              <th>Rank</th>
              <th>Candidate Name</th>
              <th>Category</th>
              <th>Exercise Name</th>
              <th>${isCbtTableOnly ? 'Marks Obtained' : 'Accuracy / Marks'}</th>
              <th>${isCbtTableOnly ? 'Correct / Total Q' : 'Submitted-Time Speed'}</th>
              <th>${isCbtTableOnly ? 'Time Taken' : 'Allotted-Time Speed'}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        </div>
      `;
    }

export function resetHeatmapToTodayCalendar() {
      const now = new Date();
      const todayIso = getLocalDateString();
      const yearSelect = document.getElementById('heatmap-year-select');
      const monthSelect = document.getElementById('heatmap-month-select');
      const datePicker = document.getElementById('heatmap-date-picker');
      if (yearSelect) yearSelect.value = String(now.getFullYear());
      if (monthSelect) {
        monthSelect.value = String(now.getMonth());
        monthSelect.dataset.initializedOnce = 'true';
      }
      if (datePicker) datePicker.value = todayIso;
      window.__selectedHeatmapDateStr = todayIso;
      renderD3WeeklyProgressHeatmap();
      showToast(`📅 Showing Today's Calendar (${now.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}). Switch Month to "Full Year (Jan–Dec)" anytime!`);
    }

export function renderD3WeeklyProgressHeatmap() {
      const container = document.getElementById('d3-weekly-heatmap-svg-container');
      if (!container) return;
      if (typeof d3 === 'undefined') {
        ensureD3().then((ok) => {
          if (ok && document.getElementById('d3-weekly-heatmap-svg-container')) {
            renderD3WeeklyProgressHeatmap();
          }
        });
        return;
      }

      const yearSelect = document.getElementById('heatmap-year-select');
      const monthSelect = document.getElementById('heatmap-month-select');
      const datePicker = document.getElementById('heatmap-date-picker');
      const nowDate = new Date();
      const currentYearNow = nowDate.getFullYear();
      const currentMonthNow = nowDate.getMonth();
      const todayKey = getLocalDateString();

      if (yearSelect && yearSelect.options.length === 0) {
        [currentYearNow, currentYearNow - 1, currentYearNow - 2].forEach(yr => {
          const opt = document.createElement('option');
          opt.value = String(yr);
          opt.innerText = `📅 ${yr}`;
          yearSelect.appendChild(opt);
        });
        yearSelect.value = String(currentYearNow);
      }
      // Default to Today's current month on initial load so only Today's Data Calendar is shown unless user switches to Full Year or another month
      if (monthSelect && !monthSelect.dataset.initializedOnce) {
        monthSelect.value = String(currentMonthNow);
        monthSelect.dataset.initializedOnce = 'true';
      }
      if (datePicker && !datePicker.value) {
        datePicker.value = todayKey;
      }

      const selectedYear = yearSelect ? (parseInt(yearSelect.value) || currentYearNow) : currentYearNow;
      const selectedMonthFilter = monthSelect ? monthSelect.value : String(currentMonthNow);
      const highlightedDateKey = window.__selectedHeatmapDateStr || (datePicker ? datePicker.value : todayKey) || todayKey;

      const rawHistory = (portalState.globalData.userHistory && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (portalState.allTestHistoryList && portalState.allTestHistoryList.length > 0 ? portalState.allTestHistoryList : (portalState.globalData.history || []));

      const userHistory = portalState.currentUser
        ? rawHistory.filter(h => String(h.UserID || h.userId || '').trim() === String(portalState.currentUser.userId).trim())
        : rawHistory;

      const countsByDate = {};
      const speedByDate = {};
      const accByDate = {};
      userHistory.forEach(h => {
        const dStr = formatLocalDate(h.Date || h.date || h.TypingDate || h.typingDate);
        if (!dStr || dStr === '-') return;
        countsByDate[dStr] = (countsByDate[dStr] || 0) + 1;
        const spd = parseFloat(h.NetSpeed ?? h.netSpeed ?? 0);
        if (!speedByDate[dStr] || spd > speedByDate[dStr]) {
          speedByDate[dStr] = spd;
        }
        const acc = parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? h.Accuracy ?? 0);
        if (!accByDate[dStr] || acc > accByDate[dStr]) {
          accByDate[dStr] = acc;
        }
      });

      const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

      let activeDaysCount = 0;
      let restDaysCount = 0;
      let totalYearSessions = 0;
      let peakYearSpeed = 0;
      const allYearDays = [];
      const monthsData = [];

      for (let m = 0; m < 12; m++) {
        const daysInMonth = new Date(selectedYear, m + 1, 0).getDate();
        const firstDayDow = new Date(selectedYear, m, 1).getDay();
        const days = [];
        let monthActiveDays = 0;
        let monthSessions = 0;

        for (let d = 1; d <= daysInMonth; d++) {
          const mm = String(m + 1).padStart(2, '0');
          const dd = String(d).padStart(2, '0');
          const key = `${selectedYear}-${mm}-${dd}`;
          const count = countsByDate[key] || 0;
          const bestSpeed = speedByDate[key] || 0;
          const bestAcc = accByDate[key] || 0;
          if (bestSpeed > peakYearSpeed) peakYearSpeed = bestSpeed;
          if (count > 0) {
            activeDaysCount++;
            monthActiveDays++;
            monthSessions += count;
            totalYearSessions += count;
          } else {
            restDaysCount++;
          }
          const slotIndex = firstDayDow + (d - 1);
          const weekRow = Math.floor(slotIndex / 7);
          const dowCol = slotIndex % 7;
          const dayObj = {
            dateStr: key,
            dayNum: d,
            monthIdx: m,
            displayDate: `${shortMonths[m]} ${d}, ${selectedYear}`,
            count,
            bestSpeed,
            bestAcc,
            weekRow,
            dowCol
          };
          days.push(dayObj);
          allYearDays.push(dayObj);
        }
        monthsData.push({
          monthIdx: m,
          monthName: monthNames[m],
          shortName: shortMonths[m],
          daysInMonth,
          days,
          monthActiveDays,
          monthSessions
        });
      }

      let currentStreak = 0;
      const upToToday = allYearDays.filter(d => d.dateStr <= todayKey);
      for (let i = upToToday.length - 1; i >= 0; i--) {
        if (upToToday[i].count > 0) currentStreak++;
        else if (i === upToToday.length - 1) continue;
        else break;
      }

      // Populate Today's / Selected Date Summary Banner
      const todaySummaryEl = document.getElementById('heatmap-today-calendar-summary');
      if (todaySummaryEl) {
        const focusKey = highlightedDateKey || todayKey;
        const focusCount = countsByDate[focusKey] || 0;
        const focusSpeed = speedByDate[focusKey] || 0;
        const focusAcc = accByDate[focusKey] || 0;
        const isTodayFocus = focusKey === todayKey;
        todaySummaryEl.innerHTML = isTodayFocus
          ? `<i class="fa-solid fa-calendar-day"></i> <strong>Today (${todayKey}):</strong> ${focusCount} Session(s) • Peak: ${focusSpeed} WPM${focusAcc ? ` (${focusAcc}% Acc)` : ''} • <span style="opacity:0.9;">Change Month or Date above to view Full Year</span>`
          : `<i class="fa-solid fa-calendar-check"></i> <strong>Selected (${focusKey}):</strong> ${focusCount} Session(s) • Peak: ${focusSpeed} WPM${focusAcc ? ` (${focusAcc}% Acc)` : ''} • <button type="button" onclick="resetHeatmapToTodayCalendar()" style="background:none; border:none; padding:0; color:inherit; cursor:pointer; text-decoration:underline; font-weight:800; font-size:inherit;">Back to Today</button>`;
      }

      const filteredMonths = selectedMonthFilter === 'ALL'
        ? monthsData
        : monthsData.filter(m => String(m.monthIdx) === String(selectedMonthFilter));

      const activeBadge = document.getElementById('heatmap-active-days-badge');
      const restBadge = document.getElementById('heatmap-rest-days-badge');
      const streakBadge = document.getElementById('heatmap-streak-badge');
      if (selectedMonthFilter !== 'ALL' && filteredMonths.length === 1) {
        const fm = filteredMonths[0];
        if (activeBadge) activeBadge.innerHTML = `<i class="fa-solid fa-fire"></i> ${fm.monthName}: ${fm.monthActiveDays}/${fm.daysInMonth}d (${fm.monthSessions} Tests)`;
      } else {
        if (activeBadge) activeBadge.innerHTML = `<i class="fa-solid fa-fire"></i> Year ${selectedYear}: ${activeDaysCount}d (${totalYearSessions} Tests)`;
      }
      if (restBadge) restBadge.innerHTML = `<i class="fa-solid fa-mug-hot"></i> Rest: ${restDaysCount}d • Peak: ${peakYearSpeed} WPM`;
      if (streakBadge) streakBadge.innerHTML = `<i class="fa-solid fa-bolt"></i> Streak: ${currentStreak}d`;

      container.innerHTML = '';
      const isDark = document.body.classList.contains('dark-mode');
      const restFill = isDark ? '#1e293b' : '#f1f5f9';
      const restStroke = isDark ? '#334155' : '#e2e8f0';
      const cardBg = isDark ? '#0f172a' : '#ffffff';
      const cardHeaderBg = isDark ? '#1e293b' : '#f8fafc';
      const cardBorder = isDark ? '#334155' : '#cbd5e1';
      const textFill = isDark ? '#f8fafc' : '#0f172a';
      const mutedFill = isDark ? '#94a3b8' : '#64748b';

      const colorScale = d3.scaleThreshold()
        .domain([1, 2, 4])
        .range([restFill, '#6ee7b7', '#10b981', '#047857']);

      const isSingleMonth = filteredMonths.length === 1;
      const vw = window.innerWidth || 1200;
      const cols = isSingleMonth ? 1 : (vw < 520 ? 3 : (vw < 900 ? 4 : 6));
      const rows = Math.ceil(filteredMonths.length / cols);
      const boxW = isSingleMonth ? 260 : 150;
      const boxH = isSingleMonth ? 132 : 92;
      const gapX = 6;
      const gapY = 6;
      const svgW = Math.max(1, cols * boxW + Math.max(0, cols - 1) * gapX);
      const svgH = Math.max(1, rows * boxH + Math.max(0, rows - 1) * gapY);

      const svg = d3.select(container)
        .append('svg')
        .attr('viewBox', `0 0 ${svgW} ${svgH}`)
        .style('width', isSingleMonth ? 'min(100%, 340px)' : '100%')
        .style('max-height', isSingleMonth ? '155px' : '165px')
        .style('height', 'auto')
        .style('display', 'block')
        .style('margin', isSingleMonth ? '0 auto' : '0');

      const dowLabels = isSingleMonth ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
      const cellSize = isSingleMonth ? 30 : 17;
      const cellH = isSingleMonth ? 14 : 9.2;
      const cellGap = isSingleMonth ? 4.5 : 2.5;

      const monthGroups = svg.selectAll('.d3-month-card')
        .data(filteredMonths)
        .enter()
        .append('g')
        .attr('class', 'd3-month-card')
        .attr('transform', (d, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          return `translate(${c * (boxW + gapX)}, ${r * (boxH + gapY)})`;
        });

      monthGroups.append('rect')
        .attr('width', boxW)
        .attr('height', boxH)
        .attr('rx', 6)
        .attr('fill', cardBg)
        .attr('stroke', d => d.monthActiveDays > 0 ? '#10b981' : cardBorder)
        .attr('stroke-width', d => d.monthActiveDays > 0 ? 1.2 : 0.8);

      monthGroups.append('rect')
        .attr('x', 1)
        .attr('y', 1)
        .attr('width', boxW - 2)
        .attr('height', 16)
        .attr('rx', 5)
        .attr('fill', cardHeaderBg);

      monthGroups.append('text')
        .attr('x', 8)
        .attr('y', 12)
        .attr('fill', textFill)
        .style('font-size', isSingleMonth ? '9.5px' : '8.5px')
        .style('font-weight', '800')
        .style('cursor', 'pointer')
        .text(d => isSingleMonth ? `📅 ${d.monthName} ${selectedYear} (Click for Full Year)` : d.shortName)
        .on('click', (event, d) => {
          if (monthSelect) {
            monthSelect.value = selectedMonthFilter === 'ALL' ? String(d.monthIdx) : 'ALL';
            renderD3WeeklyProgressHeatmap();
          }
        });

      monthGroups.append('text')
        .attr('x', boxW - 8)
        .attr('y', 12)
        .attr('text-anchor', 'end')
        .attr('fill', d => d.monthActiveDays > 0 ? '#10b981' : mutedFill)
        .style('font-size', '7.8px')
        .style('font-weight', '800')
        .text(d => `${d.monthActiveDays}/${d.daysInMonth}d`);

      const hoverInfoEl = document.getElementById('d3-heatmap-hover-info');

      monthGroups.each(function(monthObj) {
        const g = d3.select(this);
        dowLabels.forEach((lbl, dowIdx) => {
          g.append('text')
            .attr('x', 10 + dowIdx * (cellSize + cellGap) + cellSize / 2)
            .attr('y', 25)
            .attr('text-anchor', 'middle')
            .attr('fill', mutedFill)
            .style('font-size', isSingleMonth ? '6.8px' : '6.2px')
            .style('font-weight', '800')
            .text(lbl);
        });

        const dayNodes = g.selectAll('.d3-month-day')
          .data(monthObj.days)
          .enter()
          .append('g')
          .attr('class', 'd3-month-day')
          .attr('transform', d => `translate(${10 + d.dowCol * (cellSize + cellGap)}, ${28 + d.weekRow * (cellH + 2)})`);

        dayNodes.append('rect')
          .attr('width', cellSize)
          .attr('height', cellH)
          .attr('rx', 2.5)
          .attr('fill', d => colorScale(d.count))
          .attr('stroke', d => (d.dateStr === todayKey || d.dateStr === highlightedDateKey) ? '#4f46e5' : (d.count > 0 ? '#059669' : restStroke))
          .attr('stroke-width', d => (d.dateStr === todayKey || d.dateStr === highlightedDateKey) ? 1.8 : 0.5)
          .style('cursor', 'pointer')
          .on('mouseenter', function(event, d) {
            d3.select(this).attr('stroke', '#2563eb').attr('stroke-width', 1.8);
            if (hoverInfoEl) {
              hoverInfoEl.innerHTML = d.count > 0
                ? `<strong style="color:#10b981;">✅ ${d.displayDate}${d.dateStr === todayKey ? ' (TODAY)' : ''}:</strong> <strong>${d.count}</strong> Test(s) • Best: <strong>${d.bestSpeed} WPM</strong>`
                : `<strong>☕ ${d.displayDate}${d.dateStr === todayKey ? ' (TODAY)' : ''}:</strong> Rest Day`;
            }
          })
          .on('mouseleave', function(event, d) {
            const isHighlighted = d.dateStr === todayKey || d.dateStr === highlightedDateKey;
            d3.select(this)
              .attr('stroke', isHighlighted ? '#4f46e5' : (d.count > 0 ? '#059669' : restStroke))
              .attr('stroke-width', isHighlighted ? 1.8 : 0.5);
          })
          .on('click', (event, d) => {
            window.__selectedHeatmapDateStr = d.dateStr;
            if (datePicker) datePicker.value = d.dateStr;
            const msg = d.count > 0
              ? `✅ ${d.displayDate}: ${d.count} Practice Session(s) | Peak Speed: ${d.bestSpeed} WPM`
              : `☕ ${d.displayDate}: Rest Day (0 tests recorded)`;
            showToast(msg);
            renderD3WeeklyProgressHeatmap();
          })
          .append('title')
          .text(d => d.count > 0
            ? `${d.displayDate}: ${d.count} session(s), Best Speed: ${d.bestSpeed} WPM`
            : `${d.displayDate}: Rest Day`);

        dayNodes.append('text')
          .attr('x', cellSize / 2)
          .attr('y', isSingleMonth ? 10 : 6.8)
          .attr('text-anchor', 'middle')
          .attr('fill', d => d.count >= 2 ? '#ffffff' : (d.count === 1 ? '#064e3b' : textFill))
          .style('font-size', isSingleMonth ? '7.8px' : '5.8px')
          .style('font-weight', d => (d.dateStr === todayKey || d.dateStr === highlightedDateKey) ? '900' : '800')
          .style('pointer-events', 'none')
          .text(d => d.dayNum);
      });
    }

export let _isFetchingHelpContacts = false;

export let _activeHelpContactRoleFilter = 'ALL';

export let _activeUserFeedbackStatusFilter = 'ALL';

export function filterUserFeedbackStatus(status, btn) {
      _activeUserFeedbackStatusFilter = status || 'ALL';
      const bar = document.getElementById('fb-status-filter-bar') || document.getElementById('fb-user-status-filter-bar');
      if (bar && btn) {
        bar.querySelectorAll('button').forEach(b => {
          b.className = 'btn btn-sm btn-secondary';
        });
        btn.className = 'btn btn-sm btn-primary';
      }
      currentFeedbackPage = 1;
      loadUserFeedback();
    }

export function filterHelpAdminContactsRole(role, btn) {
      _activeHelpContactRoleFilter = role || 'ALL';
      const bar = document.getElementById('help-contacts-role-filter-bar');
      if (bar && btn) {
        bar.querySelectorAll('button').forEach(b => {
          b.className = 'btn btn-sm btn-secondary';
        });
        btn.className = 'btn btn-sm btn-primary';
      }
      renderHelpAdminContacts(false);
    }

export function copyOfficialContactValue(val, label) {
      if (!val || val === '-') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(val)).then(() => {
          showToast(`Copied ${label}: ${val}`);
        }).catch(() => {});
      } else {
        showToast(`${label}: ${val}`);
      }
    }

export function maskOfficialEmail(email) {
      const s = String(email || '').trim();
      if (!s || s === '-' || !s.includes('@')) return s || '-';
      const atIdx = s.indexOf('@');
      const local = s.slice(0, atIdx);
      const domain = s.slice(atIdx);
      const prefix = local.slice(0, Math.min(2, local.length));
      return `${prefix}***${domain}`;
    }

export function maskOfficialMobile(mobile) {
      const raw = String(mobile || '').trim();
      if (!raw || raw === '-') return '-';
      const digits = raw.replace(/[^0-9]/g, '');
      if (digits.length < 6) return '***';
      const tail = digits.slice(-4);
      const cc = raw.startsWith('+') ? raw.slice(0, Math.max(1, raw.indexOf(digits.slice(-10)))) : '';
      return `${cc ? cc.trim() + ' ' : ''}******${tail}`;
    }

export function toggleHelpContactReveal(btn) {
      const card = btn ? btn.closest('[data-rp-contact-card="true"]') : null;
      if (!card) return;
      const isRevealed = card.dataset.revealed === 'true';
      const next = !isRevealed;
      card.dataset.revealed = next ? 'true' : 'false';
      card.querySelectorAll('[data-contact-masked]').forEach(el => {
        el.textContent = next ? (el.dataset.contactFull || '-') : (el.dataset.contactMasked || '-');
      });
      card.querySelectorAll('.rp-contact-copy-btn').forEach(copyBtn => {
        copyBtn.style.display = next ? 'inline-flex' : 'none';
      });
      if (btn) {
        btn.innerHTML = next
          ? '<i class="fa-regular fa-eye-slash"></i> Hide details'
          : '<i class="fa-regular fa-eye"></i> Click to reveal';
      }
    }

export async function renderHelpAdminContacts(forceServerFetch = false) {
      try {
        const faqSearchEl = document.getElementById('help-online-faq-search');
        renderHelpOnlineFaqs(faqSearchEl ? faqSearchEl.value : '');
      } catch (_faqErr) {}
      const container = document.getElementById('help-admin-contacts-list');
      if (!container) return;

      const cleanField = (val, fallback = '') => {
        const s = String(val ?? '').trim();
        return (!s || s === '-' || s === 'undefined' || s === 'null' || s === 'N/A') ? fallback : s;
      };

      const splitBatchNames = (val) => {
        if (!val) return [];
        if (Array.isArray(val)) {
          const out = [];
          val.forEach(item => {
            String(item || '').split(/[,;|]+/).forEach(p => {
              const t = p.trim();
              if (t && t !== '-' && !out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t);
            });
          });
          return out;
        }
        return (typeof parseBatchListValue === 'function')
          ? parseBatchListValue(val).filter(b => b && b !== '-')
          : String(val).split(/[,;|]+/).map(s => s.trim()).filter(b => b && b !== '-');
      };

      const buildMergedContactsList = (serverList = [], serverMonitorsMap = null) => {
        const curUser = portalState.currentUser;
        const viewerUid = curUser ? String(curUser.userId || curUser.UserID || '').trim() : '';
        const viewerRoleLower = curUser ? String(curUser.role || curUser.Role || 'user').toLowerCase().trim() : 'user';
        const isViewerAdmin = viewerRoleLower === 'admin' || viewerRoleLower === 'superadmin';
        const viewerMonitoredBatches = (viewerUid && typeof getUserMonitorBatchesList === 'function')
          ? getUserMonitorBatchesList(viewerUid)
          : [];
        const isViewerMonitor = viewerMonitoredBatches.length > 0 || viewerRoleLower === 'monitor' || Boolean(curUser && curUser.isBatchMonitor);

        const myBatchesLower = (() => {
          if (!curUser) return [];
          const assigned = (typeof getUserAssignedBatchesList === 'function')
            ? getUserAssignedBatchesList(viewerUid, curUser.batch || curUser.Batch || '')
            : splitBatchNames(curUser.batch || curUser.Batch || 'RP-Trail');
          const combined = [...(assigned || []), ...viewerMonitoredBatches];
          return Array.from(new Set(combined.map(b => String(b || '').trim().toLowerCase()).filter(Boolean)));
        })();

        // Collect a lookup directory of synced users so monitor entries always resolve complete contact details
        const syncedUsersPool = [
          ...(Array.isArray(portalState.adminData?.users) ? portalState.adminData.users : []),
          ...(Array.isArray(portalState.globalData?.users) ? portalState.globalData.users : []),
          ...(Array.isArray(portalState.globalData?.adminContacts) ? portalState.globalData.adminContacts : [])
        ];
        const userByIdMap = new Map();
        syncedUsersPool.forEach(u => {
          if (!u) return;
          const uid = cleanField(u.UserID || u.userId, '');
          if (uid && !userByIdMap.has(uid.toLowerCase())) {
            userByIdMap.set(uid.toLowerCase(), u);
          }
        });
        if (curUser && viewerUid && !userByIdMap.has(viewerUid.toLowerCase())) {
          userByIdMap.set(viewerUid.toLowerCase(), curUser);
        }

        const rawSources = [];
        if (Array.isArray(serverList)) rawSources.push(...serverList);
        if (Array.isArray(portalState.globalData?.adminContacts)) {
          rawSources.push(...portalState.globalData.adminContacts);
        }

        // Include synced Admin & Superadmin accounts from portal user pools as reliable fallback
        syncedUsersPool.forEach(u => {
          if (!u) return;
          const uRole = String(u.Role || u.role || '').toLowerCase().trim();
          if (uRole === 'admin' || uRole === 'superadmin') {
            rawSources.push({
              userId: u.UserID || u.userId,
              name: u.Name || u.name,
              email: u.Email || u.email,
              mobile: u.Mobile || u.mobile,
              role: uRole,
              designation: uRole === 'superadmin' ? 'Superadmin' : 'Administrator',
              department: uRole === 'superadmin' ? 'Administration' : 'Academic Operations',
              officeHours: '09:00 AM – 08:00 PM IST'
            });
          }
        });

        // Include current user if Admin/Superadmin so Help & Desk is never empty even before admin users table syncs
        if (curUser && isViewerAdmin) {
          rawSources.push({
            userId: viewerUid,
            name: curUser.name || curUser.Name || viewerUid,
            email: curUser.email || curUser.Email || '',
            mobile: curUser.mobile || curUser.Mobile || '',
            role: viewerRoleLower,
            isBatchMonitor: isViewerMonitor,
            monitoredBatches: viewerMonitoredBatches,
            designation: viewerRoleLower === 'superadmin' ? 'Superadmin' : 'Administrator',
            department: viewerRoleLower === 'superadmin' ? 'Administration' : 'Academic Operations',
            officeHours: '09:00 AM – 08:00 PM IST'
          });
        }

        // Collect Batch Monitors from BOTH serverMonitorsMap and local/synced getBatchMonitorsMap() (supporting arrays of up to 3 monitors per batch)
        const ingestMonitorsMap = (mMap) => {
          if (!mMap || typeof mMap !== 'object') return;
          Object.keys(mMap).forEach(batchName => {
            const bClean = String(batchName || '').trim();
            if (!bClean) return;
            const bLower = bClean.toLowerCase();
            if (!isViewerAdmin && !isViewerMonitor && !myBatchesLower.includes(bLower)) return;
            if (!isViewerAdmin && isViewerMonitor && !myBatchesLower.includes(bLower)) return;

            const entries = (typeof getBatchMonitorsList === 'function')
              ? getBatchMonitorsList(bClean, mMap)
              : (Array.isArray(mMap[bClean]) ? mMap[bClean] : [mMap[bClean]]);

            entries.forEach(entry => {
              if (!entry) return;
              const mUid = typeof entry === 'object' ? cleanField(entry.userId || entry.UserID, '') : cleanField(entry, '');
              const lookupUser = mUid ? userByIdMap.get(mUid.toLowerCase()) : null;
              const mName = cleanField(
                (typeof entry === 'object' ? (entry.userName || entry.name) : '') || (lookupUser && (lookupUser.Name || lookupUser.name)),
                ''
              );
              const mEmail = cleanField(
                (typeof entry === 'object' ? entry.email : '') || (lookupUser && (lookupUser.Email || lookupUser.email)),
                ''
              );
              const mMob = cleanField(
                (typeof entry === 'object' ? entry.mobile : '') || (lookupUser && (lookupUser.Mobile || lookupUser.mobile)),
                ''
              );
              const lookupRole = lookupUser ? String(lookupUser.Role || lookupUser.role || '').toLowerCase().trim() : '';
              if (!mName && !mUid) return;
              rawSources.push({
                userId: mUid,
                name: mName || mUid,
                email: mEmail,
                mobile: mMob,
                role: (lookupRole === 'superadmin' || lookupRole === 'admin') ? lookupRole : 'monitor',
                isBatchMonitor: true,
                isMyBatchMonitor: myBatchesLower.includes(bLower),
                monitoredBatches: [bClean],
                monitorDesignation: typeof entry === 'object' ? cleanField(entry.monitorType || entry.designation, 'Batch Monitor') : 'Batch Monitor',
                department: 'Batch Coordination & Doubt Desk',
                officeHours: '09:00 AM – 08:00 PM IST'
              });
            });
          });
        };

        ingestMonitorsMap(serverMonitorsMap);
        if (typeof getBatchMonitorsMap === 'function') {
          ingestMonitorsMap(getBatchMonitorsMap());
        }

        // Merge contacts by person so a user who is monitor of 2, 3, or more batches (or Admin + Monitor) appears as ONE unified, rich card
        const mergedByKey = new Map();
        const rolePriority = { superadmin: 3, admin: 2, monitor: 1 };

        rawSources.forEach(c => {
          if (!c) return;
          const rawRole = String(c.role || c.Role || '').toLowerCase().trim();
          const parsedMonBatches = splitBatchNames(
            (Array.isArray(c.monitoredBatches) && c.monitoredBatches.length > 0)
              ? c.monitoredBatches
              : (c.monitoredBatches || c.assignedBatch || c.monitorBatches || '')
          );
          const isMon = Boolean(c.isBatchMonitor || rawRole === 'monitor' || parsedMonBatches.length > 0);
          const isAdm = rawRole === 'admin' || rawRole === 'superadmin';
          if (!isAdm && !isMon) return;

          // Non-admin users only see monitors for batches they belong to or monitor (Admins/Superadmins see all)
          const scopedBatches = (isMon && !isViewerAdmin)
            ? parsedMonBatches.filter(b => myBatchesLower.includes(String(b || '').trim().toLowerCase()))
            : parsedMonBatches;
          if (isMon && !isAdm && !isViewerAdmin && parsedMonBatches.length > 0 && scopedBatches.length === 0) {
            return;
          }

          const cUid = cleanField(c.userId ?? c.UserID, '');
          const lookupUser = cUid ? userByIdMap.get(cUid.toLowerCase()) : null;
          const cName = cleanField(c.name ?? c.Name ?? (lookupUser && (lookupUser.Name || lookupUser.name)), '');
          const cEmail = cleanField(c.email ?? c.Email ?? (lookupUser && (lookupUser.Email || lookupUser.email)), '');
          const cMob = cleanField(c.mobile ?? c.Mobile ?? (lookupUser && (lookupUser.Mobile || lookupUser.mobile)), '');
          if (!cName && !cEmail && !cMob && !cUid) return;

          const effectiveRole = isAdm ? rawRole : 'monitor';
          const personKey = cUid
            ? `uid_${cUid.toLowerCase()}`
            : (cEmail ? `email_${cEmail.toLowerCase()}` : `name_${cName.toLowerCase()}_${cMob}`);

          const existing = mergedByKey.get(personKey);
          if (existing) {
            if ((rolePriority[effectiveRole] || 0) > (rolePriority[existing.role] || 0)) {
              existing.role = effectiveRole;
            }
            if (isMon) existing.isBatchMonitor = true;
            if (c.isMyBatchMonitor) existing.isMyBatchMonitor = true;
            scopedBatches.forEach(b => {
              if (b && !existing.monitoredBatches.some(x => x.toLowerCase() === b.toLowerCase())) {
                existing.monitoredBatches.push(b);
              }
            });
            if (existing.name === 'Official Contact' && cName) existing.name = cName;
            if (existing.email === '-' && cEmail) existing.email = cEmail;
            if (existing.mobile === '-' && cMob) existing.mobile = cMob;
          } else {
            mergedByKey.set(personKey, {
              userId: cUid || '-',
              name: cName || cUid || 'Official Contact',
              email: cEmail || '-',
              mobile: cMob || '-',
              role: effectiveRole,
              isBatchMonitor: isMon,
              isMyBatchMonitor: Boolean(c.isMyBatchMonitor || isMon),
              monitoredBatches: [...scopedBatches],
              monitorDesignation: cleanField(
                c.monitorDesignation || c.designation,
                effectiveRole === 'superadmin' ? 'Superadmin' : (effectiveRole === 'admin' ? 'Administrator' : 'Batch Monitor')
              ),
              department: cleanField(
                c.department,
                effectiveRole === 'superadmin' ? 'Administration' : (effectiveRole === 'admin' ? 'Academic Operations' : 'Batch Coordination')
              ),
              officeHours: cleanField(c.officeHours, '09:00 AM – 08:00 PM IST')
            });
          }
        });

        const unique = Array.from(mergedByKey.values());
        unique.sort((a, b) => {
          const rankOf = (x) => (x.role === 'superadmin' ? 1 : (x.role === 'admin' ? 2 : 3));
          const ra = xRank(a, rankOf);
          const rb = xRank(b, rankOf);
          if (ra !== rb) return ra - rb;
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
        function xRank(item, fallbackFn) {
          if (item.isBatchMonitor && item.role === 'monitor') return 1;
          return fallbackFn(item) + 1;
        }
        return unique;
      };

      const buildContactCardEl = (c) => {
        const isSuper = c.role === 'superadmin';
        const isAdmin = c.role === 'admin';
        const isMonitor = Boolean(c.isBatchMonitor || c.role === 'monitor');
        const accent = isSuper ? '#4f46e5' : (isAdmin ? '#0284c7' : '#059669');
        const roleIconClass = isSuper ? 'fa-solid fa-crown' : (isAdmin ? 'fa-solid fa-shield-halved' : 'fa-solid fa-user-tie');

        const roleLabels = [];
        if (isSuper) roleLabels.push('Superadmin');
        else if (isAdmin) roleLabels.push('Admin');
        if (isMonitor) roleLabels.push('Batch Monitor');
        const roleText = roleLabels.join(' • ') || 'Support';

        const dispBatches = Array.isArray(c.monitoredBatches) && c.monitoredBatches.length > 0 ? c.monitoredBatches.join(', ') : '-';
        const dispName = escapeHtml(c.name);
        const dispEmail = escapeHtml(c.email);
        const dispMob = escapeHtml(c.mobile);
        const maskedEmail = escapeHtml(maskOfficialEmail(c.email));
        const maskedMob = escapeHtml(maskOfficialMobile(c.mobile));

        // Consolidate role, designation, and department into one clean non-duplicate subtitle
        const subtitleParts = [];
        const seenLower = new Set();
        const pushUniqueSubPart = (val) => {
          const t = String(val || '').trim();
          if (!t || t === '-') return;
          const low = t.toLowerCase();
          if (seenLower.has(low)) return;
          // Avoid repeating generic words already expressed cleanly by roleText
          if (roleText.toLowerCase().includes(low)) return;
          if (isMonitor && low === 'batch coordination & doubt desk') return;
          if (isMonitor && low === 'batch coordination') return;
          seenLower.add(low);
          subtitleParts.push(t);
        };
        pushUniqueSubPart(c.monitorDesignation);
        pushUniqueSubPart(c.department);
        const consolidatedSub = subtitleParts.length > 0
          ? `${roleText} · ${subtitleParts.join(' · ')}`
          : roleText;

        const escJsArg = (v) => escapeHtml(String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
        const rawEmail = escJsArg(c.email || '');
        const rawMob = escJsArg(c.mobile || '');
        const rawName = escJsArg(c.name || '');
        const cleanDigits = String(c.mobile || '').replace(/[^0-9]/g, '');
        const viewerRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || 'user').toLowerCase().trim();
        const isStaffViewer = viewerRoleLow === 'admin' || viewerRoleLow === 'superadmin';
        const showDirectPhone = isStaffViewer && c.mobile !== '-';
        const hasRevealableContact = c.email !== '-' || showDirectPhone;

        const card = document.createElement('div');
        card.dataset.rpContactCard = 'true';
        card.dataset.revealed = 'false';
        card.style.cssText = 'background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 10px;';
        card.innerHTML = `
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px;">
              <div style="min-width: 0;">
                <strong style="font-size: 14.5px; color: var(--secondary); display: block; line-height: 1.3;">${dispName}</strong>
                <span style="font-size: 11.5px; color: var(--text-muted); display: block; margin-top: 2px; line-height: 1.4;">${escapeHtml(consolidatedSub)}</span>
              </div>
              <span style="font-size: 11px; font-weight: 700; color: ${accent}; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;">
                <i class="${roleIconClass}"></i> ${escapeHtml(isMonitor && !isAdmin && !isSuper ? 'Monitor' : (isSuper ? 'Superadmin' : (isAdmin ? 'Admin' : 'Support')))}
              </span>
            </div>
            ${dispBatches !== '-' ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px; line-height: 1.4;">Batch${c.monitoredBatches.length > 1 ? 'es' : ''}: <strong style="color:var(--secondary);">${escapeHtml(dispBatches)}</strong></div>` : ''}
            <div style="display: flex; flex-direction: column; gap: 6px; font-size: 12px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 9px; background: var(--surface); border-radius: 8px; border: 1px solid var(--border);">
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px;">
                  <i class="fa-solid fa-envelope" style="color: var(--primary); width: 14px; text-align: center;"></i>
                  <span data-contact-masked="${maskedEmail}" data-contact-full="${dispEmail}">${maskedEmail}</span>
                </span>
                ${c.email !== '-' ? `<button type="button" class="btn btn-sm btn-secondary rp-contact-copy-btn" style="display: none; padding: 2px 7px; font-size: 10.5px; min-height: 24px; align-items: center; gap: 4px;" onclick="copyOfficialContactValue('${rawEmail}', 'Email ID')"><i class="fa-regular fa-copy"></i> Copy</button>` : ''}
              </div>
              ${showDirectPhone ? `
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 9px; background: var(--surface); border-radius: 8px; border: 1px solid var(--border);">
                <span class="mono-num" style="display: inline-flex; align-items: center; gap: 6px;">
                  <i class="fa-solid fa-phone" style="color: #059669; width: 14px; text-align: center;"></i>
                  <span data-contact-masked="${maskedMob}" data-contact-full="${dispMob}">${maskedMob}</span>
                </span>
                <button type="button" class="btn btn-sm btn-secondary rp-contact-copy-btn" style="display: none; padding: 2px 7px; font-size: 10.5px; min-height: 24px; align-items: center; gap: 4px;" onclick="copyOfficialContactValue('${rawMob}', 'Mobile Number')"><i class="fa-regular fa-copy"></i> Copy</button>
              </div>` : `
              <div style="display: flex; align-items: center; gap: 6px; padding: 6px 9px; background: var(--surface); border-radius: 8px; border: 1px solid var(--border); color: var(--text-muted); font-size: 11px;">
                <i class="fa-regular fa-clock" style="color: #059669; width: 14px; text-align: center;"></i>
                <span>Online Desk: Mon–Sat, 9 AM – 7 PM IST (Use In-App Ticket for fastest reply)</span>
              </div>`}
              ${hasRevealableContact ? `
                <div style="display: flex; justify-content: flex-end;">
                  <button type="button" class="btn btn-sm btn-secondary" style="font-size: 11px; padding: 3px 9px; min-height: 26px; display: inline-flex; align-items: center; gap: 5px;" onclick="toggleHelpContactReveal(this)">
                    <i class="fa-regular fa-eye"></i> Click to reveal
                  </button>
                </div>
              ` : ''}
            </div>
          </div>
          <div class="rp-contact-actions-row">
            <button type="button" class="btn btn-sm btn-primary rp-contact-action-btn" onclick="window.prefillHelpFeedbackTemplate('General Query', 'Dear ${rawName}, I need assistance regarding: ');"><i class="fa-solid fa-pen-to-square"></i> In-App Ticket</button>
            ${c.email !== '-' ? `<a href="mailto:${dispEmail}" class="btn btn-sm rp-contact-action-btn" style="text-decoration: none;"><i class="fa-solid fa-envelope"></i> Email</a>` : ''}
            ${showDirectPhone && cleanDigits.length >= 10 ? `<a href="tel:${cleanDigits.slice(-10)}" class="btn btn-sm rp-contact-action-btn" style="text-decoration: none;"><i class="fa-solid fa-phone"></i> Call</a>` : ''}
            ${showDirectPhone && cleanDigits.length >= 10 ? `<a href="https://wa.me/91${cleanDigits.slice(-10)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm rp-contact-action-btn rp-contact-action-btn--whatsapp" style="text-decoration: none;"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}
          </div>
        `;
        return card;
      };

      const readPersistedContactsCache = () => {
        try {
          const uid = portalState.currentUser ? String(portalState.currentUser.userId || portalState.currentUser.email || '').trim().toLowerCase() : 'guest';
          const raw = sessionStorage.getItem(`rp_help_contacts_cache_v1::${uid}`);
          const parsed = raw ? JSON.parse(raw) : null;
          return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
        } catch (_e) {
          return null;
        }
      };

      const writePersistedContactsCache = (list) => {
        try {
          if (!Array.isArray(list) || list.length === 0) return;
          const uid = portalState.currentUser ? String(portalState.currentUser.userId || portalState.currentUser.email || '').trim().toLowerCase() : 'guest';
          sessionStorage.setItem(`rp_help_contacts_cache_v1::${uid}`, JSON.stringify(list));
        } catch (_e) {}
      };

      const renderCards = (allContacts) => {
        const liveContainer = document.getElementById('help-admin-contacts-list');
        if (!liveContainer) return;
        let contacts = Array.isArray(allContacts) ? [...allContacts] : [];

        if (_activeHelpContactRoleFilter !== 'ALL') {
          if (_activeHelpContactRoleFilter === 'monitor') {
            contacts = contacts.filter(c => c.role === 'monitor' || c.isBatchMonitor);
          } else {
            contacts = contacts.filter(c => c.role === _activeHelpContactRoleFilter);
          }
        }

        delete liveContainer.dataset.renderedSig;
        delete liveContainer.dataset.renderedCount;
        delete liveContainer.dataset.renderedFirstKey;

        if (contacts.length === 0) {
          liveContainer.innerHTML = `
            <div class="inline-data-load-status done" data-end-of-list="true" style="grid-column: 1 / -1;">
              <i class="fa-solid fa-circle-info" style="color:var(--primary);"></i>
              <span>${allContacts.length === 0 ? 'No official contacts found yet.' : 'No matching contacts for this role filter.'}</span>
            </div>`;
          return;
        }

        const frag = document.createDocumentFragment();
        contacts.forEach((c) => {
          try {
            const cardEl = buildContactCardEl(c);
            if (cardEl) frag.appendChild(cardEl);
          } catch (_cardErr) {}
        });
        liveContainer.replaceChildren(frag);
      };

      const existingCache = (Array.isArray(window._serverOfficialContactsCache) && window._serverOfficialContactsCache.length > 0)
        ? window._serverOfficialContactsCache
        : readPersistedContactsCache();

      if (existingCache && existingCache.length > 0) {
        window._serverOfficialContactsCache = existingCache;
        renderCards(existingCache);
        if (!forceServerFetch) {
          return;
        }
      } else {
        const localBaseline = buildMergedContactsList([], null);
        if (localBaseline.length > 0) {
          renderCards(localBaseline);
        } else if (!_isFetchingHelpContacts) {
          delete container.dataset.renderedSig;
          container.innerHTML = `
            <div class="inline-data-load-status loading" style="grid-column: 1 / -1;">
              <span class="mini-spin"></span>
              <span>Loading official contacts...</span>
            </div>
          `;
        }
      }

      if (_isFetchingHelpContacts && window._helpContactsFetchPromise) {
        try {
          const sharedList = await window._helpContactsFetchPromise;
          if (Array.isArray(sharedList) && sharedList.length > 0) {
            renderCards(sharedList);
          } else if (Array.isArray(window._serverOfficialContactsCache) && window._serverOfficialContactsCache.length > 0) {
            renderCards(window._serverOfficialContactsCache);
          }
        } catch (_e) {}
        return;
      }

      _isFetchingHelpContacts = true;
      window._helpContactsFetchPromise = (async () => {
        try {
          const curUid = portalState.currentUser ? String(portalState.currentUser.userId || '').trim() : '';
          const assignedBatches = (portalState.currentUser && typeof getUserAssignedBatchesList === 'function')
            ? getUserAssignedBatchesList(curUid, portalState.currentUser.batch || portalState.currentUser.Batch || '')
            : [];
          const monBatches = (curUid && typeof getUserMonitorBatchesList === 'function')
            ? getUserMonitorBatchesList(curUid)
            : [];
          const allUserBatches = Array.from(new Set([...assignedBatches, ...monBatches].filter(Boolean)));
          const myBatchQuery = allUserBatches.slice(0, 6).join(', ');

          let res = await apiCall('getHelpContacts', {
            userId: curUid,
            userBatch: myBatchQuery
          }, true);
          if (!res || !res.success) {
            await new Promise((r) => setTimeout(r, 700));
            res = await apiCall('getHelpContacts', {
              userId: curUid,
              userBatch: myBatchQuery
            }, true);
          }

          if (res && res.success) {
            const mergedContacts = buildMergedContactsList(res.adminContacts || [], res.batchMonitors || res.batchMonitorsMap || null);
            if (mergedContacts.length > 0) {
              window._serverOfficialContactsCache = mergedContacts;
              writePersistedContactsCache(mergedContacts);
              renderCards(mergedContacts);
              return mergedContacts;
            }
            // If server returned empty transiently, retain previous good cache instead of wiping the directory
            if (Array.isArray(window._serverOfficialContactsCache) && window._serverOfficialContactsCache.length > 0) {
              renderCards(window._serverOfficialContactsCache);
              return window._serverOfficialContactsCache;
            }
            renderCards([]);
            return [];
          }

          if (Array.isArray(window._serverOfficialContactsCache) && window._serverOfficialContactsCache.length > 0) {
            renderCards(window._serverOfficialContactsCache);
            return window._serverOfficialContactsCache;
          }
          const fallbackContacts = buildMergedContactsList([], null);
          if (fallbackContacts.length > 0) {
            window._serverOfficialContactsCache = fallbackContacts;
            writePersistedContactsCache(fallbackContacts);
            renderCards(fallbackContacts);
            return fallbackContacts;
          }
          const liveContainer = document.getElementById('help-admin-contacts-list');
          if (liveContainer) {
            delete liveContainer.dataset.renderedSig;
            liveContainer.innerHTML = `
              <div class="inline-data-load-status" style="grid-column: 1 / -1;">
                <i class="fa-solid fa-triangle-exclamation" style="color: #d97706;"></i>
                <span>Could not load official contacts right now.</span>
                <button type="button" class="btn btn-sm btn-primary" style="margin-left:8px;" onclick="renderHelpAdminContacts(true)">Retry</button>
              </div>
            `;
          }
          return [];
        } catch (_err) {
          if (Array.isArray(window._serverOfficialContactsCache) && window._serverOfficialContactsCache.length > 0) {
            renderCards(window._serverOfficialContactsCache);
            return window._serverOfficialContactsCache;
          }
          const fallbackContacts = buildMergedContactsList([], null);
          if (fallbackContacts.length > 0) {
            window._serverOfficialContactsCache = fallbackContacts;
            writePersistedContactsCache(fallbackContacts);
            renderCards(fallbackContacts);
            return fallbackContacts;
          }
          const liveContainer = document.getElementById('help-admin-contacts-list');
          if (liveContainer) {
            delete liveContainer.dataset.renderedSig;
            liveContainer.innerHTML = `
              <div class="inline-data-load-status" style="grid-column: 1 / -1;">
                <i class="fa-solid fa-triangle-exclamation" style="color: #dc2626;"></i>
                <span>Unable to load official contacts right now.</span>
                <button type="button" class="btn btn-sm btn-primary" style="margin-left:8px;" onclick="renderHelpAdminContacts(true)">Retry</button>
              </div>
            `;
          }
          return [];
        } finally {
          _isFetchingHelpContacts = false;
          window._helpContactsFetchPromise = null;
          renderWebsiteTelegramChannelBanner();
        }
      })();
      await window._helpContactsFetchPromise;
    }

export function renderWebsiteTelegramChannelBanner() {
      // Legacy static banners stay hidden; surface dynamic Auto Telegram & WhatsApp Join Invites
      [
        document.getElementById('dashboard-telegram-channel-banner'),
        document.getElementById('help-telegram-channel-banner')
      ].forEach((el) => {
        if (!el) return;
        el.style.display = 'none';
        el.innerHTML = '';
      });
      if (typeof window.renderStudentCommunityInviteBanner === 'function') {
        window.renderStudentCommunityInviteBanner();
      }
    }
window.renderWebsiteTelegramChannelBanner = renderWebsiteTelegramChannelBanner;

export function renderUserPerformanceChart() {
      const canvas = document.getElementById('user-analytics-chart');
      if (!canvas) return;

      const rawHistory = (portalState.globalData.userHistory && portalState.globalData.userHistory.length > 0)
        ? portalState.globalData.userHistory
        : (portalState.allTestHistoryList && portalState.allTestHistoryList.length > 0 ? portalState.allTestHistoryList : (portalState.globalData.history || []));

      const userHistory = portalState.currentUser
        ? rawHistory.filter(h => String(h.UserID || h.userId || '').trim().toLowerCase() === String(portalState.currentUser.userId || '').trim().toLowerCase())
        : rawHistory;

      const sortedHistory = [...userHistory].sort((a, b) => {
        const dA = new Date(a.Date || a.date || 0).getTime();
        const dB = new Date(b.Date || b.date || 0).getTime();
        return dA - dB;
      }).slice(-15);

      const labels = sortedHistory.map((h, idx) => {
        const dStr = formatLocalDate(h.Date || h.date) || `Test ${idx + 1}`;
        const ex = String(h.ExamName || h.examName || '').split(':')[0].trim();
        return ex ? `${dStr} (${ex.substring(0, 10)})` : dStr;
      });
      const accuracyData = sortedHistory.map(h => parseFloat(h.AccuracyPercentage || h.accuracyPercentage || 0));
      const speedData = sortedHistory.map(h => parseFloat(h.NetSpeed || h.netSpeed || 0));

      if (typeof Chart === 'undefined') {
        ensureChartJs().then((ok) => {
          if (ok && document.getElementById('user-analytics-chart')) {
            renderUserPerformanceChart();
          }
        });
        return;
      }
      if (window.myPerformanceChart instanceof Chart) {
        window.myPerformanceChart.destroy();
      }

      window.myPerformanceChart = new Chart(canvas, {
        type: 'line',
        data: {
          labels: labels.length > 0 ? labels : ['No Tests Attempted Yet'],
          datasets: [
            {
              label: 'Accuracy (%)',
              data: accuracyData.length > 0 ? accuracyData : [0],
              borderColor: '#10b981',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              fill: true,
              tension: 0.3
            },
            {
              label: 'Net Speed (WPM)',
              data: speedData.length > 0 ? speedData : [0],
              borderColor: '#2563eb',
              backgroundColor: 'rgba(37, 99, 235, 0.1)',
              fill: true,
              tension: 0.3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true }
          }
        }
      });
    }

export function formatTextWithUrlButtons(text, contextTitle = 'Attached Study Material') {
      if (!text) return '';
      const rawText = String(text);
      const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
      const esc = typeof window.escapeHtml === 'function'
        ? window.escapeHtml
        : (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      const sanitizeUrl = typeof window.rpSanitizeUrl === 'function'
        ? window.rpSanitizeUrl
        : (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '#');
      const safeTitleText = String(contextTitle || 'Attached Study Material').trim() || 'Attached Study Material';
      const safeJsTitle = esc(safeTitleText).replace(/'/g, "\\'");

      if (urlRegex.test(rawText)) {
        urlRegex.lastIndex = 0;
        let out = '';
        let lastIdx = 0;
        let match;
        while ((match = urlRegex.exec(rawText)) !== null) {
          if (match.index > lastIdx) {
            out += esc(rawText.slice(lastIdx, match.index));
          }
          const safeUrl = sanitizeUrl(match[0]);
          if (safeUrl && safeUrl !== '#') {
            const safeJsUrl = safeUrl.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const kind = classifyUniversalResourceUrl(safeUrl, safeTitleText);
            if (kind === 'external') {
              const extLabel = classifyExternalPortalLinkLabel(safeUrl, safeTitleText) || 'Open Official Link';
              out += `<br><span style="display:inline-flex; flex-wrap:wrap; align-items:center; gap:6px; margin:6px 0;">
                <a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="display:inline-flex; align-items:center; gap:6px; text-decoration:none;">
                  <i class="fa-solid fa-up-right-from-square"></i> ${esc(extLabel)}
                </a>
              </span>`;
            } else if (kind === 'audio') {
              out += `<br><button type="button" class="btn btn-primary btn-sm" style="display: inline-flex; align-items: center; gap: 6px; margin: 6px 0;" onclick="openUniversalMediaViewer('${safeJsUrl}', '${safeJsTitle}', true)">
                      <i class="fa-solid fa-headphones"></i> Listen Audio (In-App)
                    </button>`;
            } else if (kind === 'video') {
              out += `<br><span style="display:inline-flex; flex-wrap:wrap; align-items:center; gap:6px; margin:6px 0;">
                <button type="button" class="btn btn-primary btn-sm" style="display:inline-flex; align-items:center; gap:6px;" onclick="openUniversalMediaViewer('${safeJsUrl}', '${safeJsTitle}', 'auto')">
                  <i class="fa-solid fa-play"></i> Watch Video
                </button>
                <button type="button" class="btn btn-secondary btn-sm" style="display:inline-flex; align-items:center; gap:6px;" onclick="openUniversalMediaViewer('${safeJsUrl}', '${safeJsTitle}', true)">
                  <i class="fa-solid fa-headphones"></i> Audio Mode
                </button>
              </span>`;
            } else {
              const iconCls = kind === 'image' ? 'fa-regular fa-image' : 'fa-solid fa-file-lines';
              const btnLabel = kind === 'image' ? 'View Image (In-App)' : 'Open Study File (In-App)';
              out += `<br><button type="button" class="btn btn-primary btn-sm" style="display: inline-flex; align-items: center; gap: 6px; margin: 6px 0;" onclick="openUniversalMediaViewer('${safeJsUrl}', '${safeJsTitle}', 'auto')">
                      <i class="${iconCls}"></i> ${btnLabel}
                    </button>`;
            }
          } else {
            out += esc(match[0]);
          }
          lastIdx = match.index + match[0].length;
        }
        if (lastIdx < rawText.length) {
          out += esc(rawText.slice(lastIdx));
        }
        return `<div style="white-space: pre-wrap; color: var(--text);">${out}</div>`;
      }

      // If it is regular text without a link, display it cleanly as escaped text
      return `<div style="white-space: pre-wrap; color: var(--text);">${esc(rawText)}</div>`;
    }

export function getInlineDataLoadStatusHtml(forceStreaming = false, containerId = '') {
      if (forceStreaming || window.isPortalDataLoading) {
        return `<span class="mini-spin"></span> <span>Loading...</span>`;
      }
      const doneText = containerId === 'videocourse-grid' ? 'All Video Courses Loaded' : 'All Material Loaded';
      return `<i class="fa-solid fa-circle-check" style="color:var(--success);"></i> <span>${doneText}</span>`;
    }

export function createInlineDataLoadStatusEl(spanFullGrid = false, forceStreaming = false, containerId = '') {
      const el = document.createElement('div');
      const isLoading = forceStreaming || Boolean(window.isPortalDataLoading);
      el.className = 'inline-data-load-status ' + (isLoading ? 'loading' : 'done');
      if (!isLoading) {
        el.dataset.endOfList = 'true';
      }
      if (spanFullGrid) {
        el.style.gridColumn = '1 / -1';
      }
      el.innerHTML = getInlineDataLoadStatusHtml(forceStreaming, containerId);
      return el;
    }

export function refreshVisibleDataLoadFooters() {
      const nodes = document.querySelectorAll('.inline-data-load-status');
      nodes.forEach(node => {
        const parent = node.parentElement;
        const parentId = parent ? String(parent.id || '') : '';
        if (node.dataset && node.dataset.cardStreaming === 'true') return;
        if (parent) {
          const cardCount = Array.from(parent.children).filter(
            (ch) => !ch.classList.contains('inline-data-load-status') && !ch.classList.contains('rp-stream-status-footer') && !ch.classList.contains('rp-vc-coming-soon-card')
          ).length;
          if (!window.isPortalDataLoading && parentId !== 'videocourse-grid') {
            node.remove();
            return;
          }
          if (!window.isPortalDataLoading && cardCount === 0 && node.dataset.endOfList === 'true') {
            node.remove();
            return;
          }
        }
        node.className = 'inline-data-load-status ' + (window.isPortalDataLoading ? 'loading' : 'done');
        if (!window.isPortalDataLoading) {
          node.dataset.endOfList = 'true';
        }
        node.innerHTML = getInlineDataLoadStatusHtml(false, parentId);
      });
      if (!window.isPortalDataLoading && typeof document !== 'undefined') {
        document.querySelectorAll('[data-rp-syncing="1"]').forEach((btn) => {
          btn.removeAttribute('data-rp-syncing');
          if (btn.classList.contains('rp-vc-btn-play')) {
            btn.innerHTML = '<i class="fa-solid fa-circle-play"></i> Video';
          }
        });
      }
    }

export function countMasterPassageWords(rawText) {
      const str = String(rawText || '').trim();
      if (!str || str === '-' || /^https?:\/\//i.test(str)) return 0;
      return str.split(/\s+/).filter(Boolean).length;
    }

export function countMasterPassageStrokes(rawText) {
      const str = String(rawText || '').trim();
      if (!str || str === '-' || /^https?:\/\//i.test(str)) return 0;
      return str.length;
    }

function _suppressDuplicateStreamFooterNear(container) {
      if (!container) return;
      if (container.id) {
        const linkedFooter = document.getElementById('rp-stream-footer-' + String(container.id).replace(/[^a-zA-Z0-9_-]/g, '_'));
        if (linkedFooter && linkedFooter.classList.contains('is-done')) {
          linkedFooter.style.display = 'none';
        }
      }
      const sib = container.nextElementSibling;
      if (sib && sib.classList && sib.classList.contains('rp-stream-status-footer') && sib.classList.contains('is-done')) {
        sib.style.display = 'none';
      }
    }

export function streamRenderCardsToContainer(container, items, buildCardElementFn, _batchSize = 16) {
      if (!container) return;

      // Disconnect any previous bottom-load observer on this container
      if (container._rpBottomObserver) {
        try { container._rpBottomObserver.disconnect(); } catch (_obsErr) {}
        container._rpBottomObserver = null;
      }

      const safeItems = Array.isArray(items) ? items : [];
      // Compact O(1) fingerprint so 2,000+ Word Outlines never block the main thread building huge joined strings
      const pickKey = (it, idx) => {
        const inner = (it && typeof it === 'object') ? (it.ex || it.item || it.material || it.test || it) : it;
        return String(inner?.ID || inner?.id || inner?.userId || inner?.UserID || inner?.Title || inner?.title || inner?.name || inner?.Name || inner?.Word || inner?.email || idx);
      };
      const len = safeItems.length;
      let newSig = '';
      if (len > 0) {
        const sampleParts = [String(len)];
        const headEnd = Math.min(len, 16);
        for (let i = 0; i < headEnd; i++) sampleParts.push(pickKey(safeItems[i], i));
        if (len > 32) {
          const mid = Math.floor(len / 2);
          sampleParts.push('M', pickKey(safeItems[mid - 1], mid - 1), pickKey(safeItems[mid], mid));
        }
        const tailStart = Math.max(headEnd, len - 12);
        for (let i = tailStart; i < len; i++) sampleParts.push(pickKey(safeItems[i], i));
        newSig = sampleParts.join('|');
      }
      const prevSig = container.dataset.renderedSig || '';
      const prevCount = parseInt(container.dataset.renderedCount || '0', 10) || 0;
      const prevFirstKey = container.dataset.renderedFirstKey || '';
      const currFirstKey = len > 0 ? pickKey(safeItems[0], 0) : '';

      const containerRetryKey = `stream:${container.id || 'materials'}`;
      registerCardBoundaryRetryHandler(containerRetryKey, () => {
        delete container.dataset.renderedSig;
        delete container.dataset.renderedCount;
        const tab = String(portalState.activeTab || '').toLowerCase();
        if (tab === 'pitman' && typeof renderPitmanList === 'function') {
          renderPitmanList(portalState.currentSubtabFilter?.pitman || 'ALL');
        } else if (tab === 'cbttest' && typeof renderCbtTestCatalog === 'function') {
          renderCbtTestCatalog();
        } else if (tab === 'videocourse' && typeof renderVideoCourseView === 'function') {
          renderVideoCourseView();
        } else if (tab === 'words' && typeof renderWords === 'function') {
          renderWords();
        } else if (['audio', 'pdf'].includes(tab) && typeof renderMaterialsList === 'function') {
          renderMaterialsList(tab, portalState.currentSubtabFilter?.[tab] || 'ALL');
        } else if (typeof syncPortalDataInBackground === 'function') {
          syncPortalDataInBackground(true);
        }
      });

      const buildNodeFromItem = (item, index) => {
        const cardTitle = String(item?.Title || item?.title || item?.Name || item?.name || item?.Word || 'Material Card');
        const cardId = String(item?.ID || item?.id || index);
        const cardKind = String(item?.Type || item?.type || container.id || 'Material');
        return renderCardBoundaryNode(
          { kind: cardKind, id: cardId, title: cardTitle, retryKey: containerRetryKey },
          () => buildCardElementFn(item, index)
        );
      };

      const isPdfGrid = container.id === 'pdf-grid';
      const defaultChunkSize = isPdfGrid ? 32 : Math.max(12, Math.min(20, Number(_batchSize) || 16));

      if (safeItems.length === 0) {
        container.dataset.renderedSig = '';
        container.dataset.renderedCount = '0';
        // Never print "All Material Loaded" inside empty lists
        if (window.isPortalDataLoading) {
          container.replaceChildren(createInlineDataLoadStatusEl(true, true, container.id));
        } else {
          container.replaceChildren();
        }
        _suppressDuplicateStreamFooterNear(container);
        return;
      }

      const renderedCardNodesCount = Array.from(container.children).filter(
        (ch) => !ch.classList.contains('inline-data-load-status') && !ch.classList.contains('rp-vc-coming-soon-card')
      ).length;
      const currLoadingState = String(Boolean(window.isPortalDataLoading));
      const prevLoadingState = container.dataset.renderedLoadingState || '';
      const hasSyncingPlaceholder = Boolean(container.querySelector('[data-rp-syncing="1"]'));
      if (
        prevSig &&
        prevSig === newSig &&
        prevCount >= safeItems.length &&
        renderedCardNodesCount >= safeItems.length &&
        prevLoadingState === currLoadingState &&
        !hasSyncingPlaceholder
      ) {
        const allStatuses = Array.from(container.querySelectorAll('.inline-data-load-status'));
        const existingStatus = allStatuses[allStatuses.length - 1] || null;
        allStatuses.slice(0, -1).forEach((dup) => dup.remove());
        if (existingStatus && !window.isPortalDataLoading) {
          if (container.id !== 'videocourse-grid') {
            existingStatus.remove();
          } else {
            delete existingStatus.dataset.cardStreaming;
            existingStatus.dataset.endOfList = 'true';
            existingStatus.className = 'inline-data-load-status done';
            existingStatus.innerHTML = getInlineDataLoadStatusHtml(false, container.id);
          }
        }
        _suppressDuplicateStreamFooterNear(container);
        return;
      }

      const streamToken = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 7);
      container.dataset.streamToken = streamToken;

      // Anti-flicker #2: If new items were simply appended at the bottom of the existing prefix, append ONLY new items without clearing the screen!
      const isPrefixAppend = Boolean(
        prevSig &&
        prevCount > 0 &&
        safeItems.length > prevCount &&
        prevFirstKey && prevFirstKey === currFirstKey &&
        container.children.length >= prevCount
      );

      let cursor = 0;
      let statusEl = null;

      if (isPrefixAppend) {
        cursor = prevCount;
        const allStatuses = Array.from(container.querySelectorAll('.inline-data-load-status'));
        statusEl = allStatuses[allStatuses.length - 1] || null;
        allStatuses.slice(0, -1).forEach((dup) => dup.remove());
        if (!statusEl) {
          statusEl = createInlineDataLoadStatusEl(true, true, container.id);
          container.appendChild(statusEl);
        }
      } else {
        // Atomic initial batch swap (zero blank-screen flicker!)
        const initFrag = document.createDocumentFragment();
        const initEnd = Math.min(safeItems.length, defaultChunkSize);
        for (let i = 0; i < initEnd; i++) {
          const node = buildNodeFromItem(safeItems[i], i);
          if (node) initFrag.appendChild(node);
        }
        cursor = initEnd;
        statusEl = createInlineDataLoadStatusEl(true, cursor < safeItems.length, container.id);
        container.replaceChildren(initFrag, statusEl);
      }
      _suppressDuplicateStreamFooterNear(container);

      container.dataset.renderedSig = newSig;
      container.dataset.renderedFirstKey = currFirstKey;
      container.dataset.renderedCount = String(cursor);
      container.dataset.renderedLoadingState = currLoadingState;

      let appendBottomBatch = () => {};

      const updateBottomStatus = () => {
        if (!statusEl) return;
        if (cursor < safeItems.length) {
          statusEl.style.display = 'flex';
          statusEl.dataset.cardStreaming = 'true';
          statusEl.className = 'inline-data-load-status rp-pdf-pagination-footer';
          statusEl.innerHTML = `
            <span>Showing <strong class="tabular-nums">${cursor}</strong> of <strong class="tabular-nums">${safeItems.length}</strong></span>
            <button type="button" class="btn btn-secondary btn-sm rp-load-more-btn">
              <i class="fa-solid fa-angles-down"></i> Load More
            </button>
          `;
          const loadMoreBtn = statusEl.querySelector('.rp-load-more-btn');
          if (loadMoreBtn) {
            loadMoreBtn.onclick = () => appendBottomBatch(defaultChunkSize);
          }
        } else {
          delete statusEl.dataset.cardStreaming;
          if (window.isPortalDataLoading) {
            statusEl.style.display = 'inline-flex';
            statusEl.className = 'inline-data-load-status loading';
            statusEl.innerHTML = `<span class="mini-spin"></span> <span>Loading...</span>`;
          } else if (container.id !== 'videocourse-grid') {
            statusEl.style.display = 'none';
            statusEl.dataset.endOfList = 'true';
            _suppressDuplicateStreamFooterNear(container);
          } else {
            statusEl.style.display = 'inline-flex';
            statusEl.dataset.endOfList = 'true';
            statusEl.className = 'inline-data-load-status done';
            statusEl.innerHTML = getInlineDataLoadStatusHtml(false, container.id);
            _suppressDuplicateStreamFooterNear(container);
          }
        }
      };

      appendBottomBatch = (batchCount = defaultChunkSize) => {
        if (container.dataset.streamToken !== streamToken) return;
        if (cursor >= safeItems.length) {
          updateBottomStatus();
          return;
        }
        const frag = document.createDocumentFragment();
        const end = Math.min(safeItems.length, cursor + batchCount);
        for (let i = cursor; i < end; i++) {
          const node = buildNodeFromItem(safeItems[i], i);
          if (node) frag.appendChild(node);
        }
        cursor = end;
        container.dataset.renderedCount = String(cursor);
        if (statusEl && statusEl.parentNode === container) {
          container.insertBefore(frag, statusEl);
        } else {
          container.appendChild(frag);
        }
        updateBottomStatus();
        if (cursor >= safeItems.length && container._rpBottomObserver) {
          try { container._rpBottomObserver.disconnect(); } catch (_e) {}
          container._rpBottomObserver = null;
        }
      };

      updateBottomStatus();

      if (cursor < safeItems.length) {
        if (typeof IntersectionObserver !== 'undefined' && statusEl) {
          const observer = new IntersectionObserver((entries) => {
            if (container.dataset.streamToken !== streamToken) {
              observer.disconnect();
              return;
            }
            if (entries.some(en => en.isIntersecting)) {
              appendBottomBatch(defaultChunkSize);
            }
          }, { rootMargin: '280px 0px' });
          observer.observe(statusEl);
          container._rpBottomObserver = observer;
        } else {
          const fallbackStep = () => {
            if (container.dataset.streamToken !== streamToken || cursor >= safeItems.length) return;
            appendBottomBatch(defaultChunkSize);
            if (cursor < safeItems.length) setTimeout(fallbackStep, 60);
          };
          setTimeout(fallbackStep, 60);
        }
      }
    }

export function isDashboardNoticeOrHomeworkVisible(item, user) {
      if (!item || typeof item !== 'object') return false;
      const nowMs = Date.now();
      const pubStr = String(item.PublishAt || item.publishAt || '').trim();
      if (pubStr && pubStr !== '-') {
        const pubMs = new Date(pubStr).getTime();
        if (!isNaN(pubMs) && nowMs < pubMs) return false;
      }
      const expStr = String(item.ExpireAt || item.expireAt || '').trim();
      if (expStr && expStr !== '-') {
        const expMs = new Date(expStr).getTime();
        if (!isNaN(expMs) && nowMs >= expMs) return false;
      }
      const autoDelStr = String(item.AutoDeleteAt || item.autoDeleteAt || '').trim();
      if (autoDelStr && autoDelStr !== '-') {
        const adMs = new Date(autoDelStr).getTime();
        if (!isNaN(adMs) && nowMs >= adMs) return false;
      }
      const autoDelDays = parseInt(String(item.AutoDeleteDays || item.autoDeleteDays || '').trim(), 10) || 0;
      const createdStr = String(item.CreatedDate || item.PostedDate || item.UploadedDate || item.createdAt || '').trim();
      if (autoDelDays > 0 && createdStr && createdStr !== '-') {
        const cMs = new Date(createdStr).getTime();
        if (!isNaN(cMs) && (nowMs - cMs) >= (autoDelDays * 86400000)) return false;
      }
      const isStaff = user && (user.role === 'admin' || user.role === 'superadmin');
      const tb = String(item.TargetBatch || item.targetBatch || 'ALL_BATCHES').trim();
      if (!isStaff && tb && tb !== '-' && tb.toUpperCase() !== 'ALL_BATCHES' && tb.toUpperCase() !== 'ALL' && user) {
        if (typeof userHasBatchAssigned === 'function') {
          return userHasBatchAssigned(user.userId, tb, user.Batch || user.batch);
        }
      }
      return true;
    }

export function renderAnnouncements() {
      const list = document.getElementById('announcement-list');
      const dotsContainer = document.getElementById('announcement-dots');
      if (!list) return;
      list.innerHTML = '';
      
      const rawItems = sortMaterialsLatestFirst(portalState.globalData.announcements || []);
      const items = rawItems.filter(a => isDashboardNoticeOrHomeworkVisible(a, portalState.currentUser));
      const itemsPerPage = 5;
      const totalPages = Math.ceil(items.length / itemsPerPage) || 1;

      if (typeof window.announcementPage === 'undefined') window.announcementPage = 1;
      if (window.announcementPage > totalPages) window.announcementPage = totalPages;
      if (window.announcementPage < 1) window.announcementPage = 1;

      const start = (window.announcementPage - 1) * itemsPerPage;
      const paged = items.slice(start, start + itemsPerPage);

      const annPagBar = document.getElementById('announcement-pagination-controls');
      if (annPagBar) {
        annPagBar.style.display = totalPages > 1 ? 'flex' : 'none';
      }
      if (dotsContainer) {
        dotsContainer.innerHTML = '';
        for (let p = 1; p <= totalPages; p++) {
          const dot = document.createElement('span');
          dot.style.cssText = `width: 8px; height: 8px; border-radius: 50%; background: ${p === window.announcementPage ? 'var(--primary)' : 'var(--border)'}; display: inline-block; transition: 0.2s; cursor: pointer;`;
          dot.onclick = () => {
            window.announcementPage = p;
            renderAnnouncements();
          };
          dotsContainer.appendChild(dot);
        }
      }

      if (paged.length === 0) {
        if (window.isPortalDataLoading && rawItems.length === 0) {
          list.appendChild(createInlineDataLoadStatusEl(false));
          return;
        }
        const emptyEl = document.createElement('div');
        emptyEl.className = 'rp-empty-state';
        emptyEl.style.cssText = 'padding: 14px 12px; background: var(--background); border: 1px dashed var(--border); border-radius: 8px; color: var(--text-muted); font-size: 12.5px; text-align: center;';
        emptyEl.textContent = rawItems.length > 0
          ? 'No announcements match your current batch filter.'
          : 'No announcements posted yet.';
        list.appendChild(emptyEl);
        return;
      }

      paged.forEach(item => {
        const div = document.createElement('div');
        div.style.cssText = 'padding: 10px 12px; background: var(--border); border: 1px solid var(--border); border-radius: 8px;';
        
        const title = item.Title || item.title || '';
        const content = item.Content || item.content || '';
        const rawDate = item.PostedDate || item.postedDate || item.Date || '';
        
        let dateOnly = '';
        if (rawDate) {
          dateOnly = formatHumanReadableDate(rawDate) || formatLocalDate(rawDate) || String(rawDate).split('T')[0];
        }

        const formattedContent = formatTextWithUrlButtons(content, title || 'Official Notice');

        const safeTitle = escapeHtml(title);
        const safeDate = escapeHtml(dateOnly);
        div.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="color:var(--secondary);">${safeTitle}</strong>
            <span style="font-size:10px; color:var(--text-muted); background:var(--surface); padding:2px 6px; border-radius:4px;">${safeDate}</span>
          </div>
          <div>${formattedContent}</div>
        `;
        list.appendChild(div);
      });
    
  try { portalHooks.emit('afterAnnouncementsRender'); } catch (_hk) {}
}

export function paginateAnnouncements(dir) {
      const items = (portalState.globalData.announcements || []).filter(a => isDashboardNoticeOrHomeworkVisible(a, portalState.currentUser));
      const itemsPerPage = 5;
      const totalPages = Math.ceil(items.length / itemsPerPage) || 1;

      if (typeof window.announcementPage === 'undefined') window.announcementPage = 1;

      if (dir === 1 && window.announcementPage < totalPages) {
        window.announcementPage++;
        renderAnnouncements();
      } else if (dir === -1 && window.announcementPage > 1) {
        window.announcementPage--;
        renderAnnouncements();
      }
    }

let _hwCalViewYear = null;
let _hwCalViewMonth = null;
let _hwCalOutsideClickBound = false;
let _hwUserSelectedDate = false;

function _formatHomeworkDateLabel(isoDateStr) {
  const formatted = formatHumanReadableDate(isoDateStr);
  return formatted || String(isoDateStr || '').trim() || 'Select Date';
}

function _buildHomeworkDateBuckets() {
  const items = sortMaterialsLatestFirst(portalState.globalData.homework || []).filter(hw => isDashboardNoticeOrHomeworkVisible(hw, portalState.currentUser));
  const dateMap = {};
  items.forEach((hw) => {
    const hwDate = formatLocalDate(hw.TargetDate || hw.date || '');
    if (!hwDate || !/^\d{4}-\d{2}-\d{2}$/.test(hwDate)) return;
    if (!dateMap[hwDate]) dateMap[hwDate] = [];
    dateMap[hwDate].push(hw);
  });
  const availableDates = Object.keys(dateMap).sort().reverse();
  return { items, dateMap, availableDates };
}

function _closeHomeworkCalendarPopover() {
  const pop = document.getElementById('homework-calendar-popover');
  const btn = document.getElementById('homework-date-picker-btn');
  if (pop) pop.style.display = 'none';
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function _renderHomeworkCalendarPopover() {
  const pop = document.getElementById('homework-calendar-popover');
  const dateFilterInput = document.getElementById('homework-date-filter');
  if (!pop) return;
  const { dateMap, availableDates } = _buildHomeworkDateBuckets();
  const todayStr = getLocalDateString();
  const selectedDate = (dateFilterInput && dateFilterInput.value) ? dateFilterInput.value : todayStr;

  if (_hwCalViewYear === null || _hwCalViewMonth === null) {
    const m = String(selectedDate || '').match(/^(\d{4})-(\d{2})-/);
    if (m) {
      _hwCalViewYear = Number(m[1]);
      _hwCalViewMonth = Number(m[2]) - 1;
    } else {
      const now = new Date();
      _hwCalViewYear = now.getFullYear();
      _hwCalViewMonth = now.getMonth();
    }
  }

  const year = _hwCalViewYear;
  const month = _hwCalViewMonth;
  const monthTitle = new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  let cellsHtml = weekdays.map(d => `<div style="text-align:center; font-size:10px; font-weight:800; color:var(--text-muted); padding:3px 0;">${d}</div>`).join('');
  for (let i = 0; i < firstDayOfWeek; i++) {
    cellsHtml += `<div></div>`;
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayItems = dateMap[iso] || [];
    const hasHw = dayItems.length > 0;
    const isSelected = iso === selectedDate && hasHw;
    const isToday = iso === todayStr;
    if (hasHw) {
      const bg = isSelected ? 'var(--primary)' : 'rgba(37, 99, 235, 0.12)';
      const color = isSelected ? '#ffffff' : 'var(--primary)';
      const border = isSelected ? '1px solid var(--primary)' : (isToday ? '1.5px solid var(--primary)' : '1px solid rgba(37, 99, 235, 0.28)');
      cellsHtml += `
        <button type="button" onclick="window.selectHomeworkCalendarDate && window.selectHomeworkCalendarDate('${iso}')" title="${dayItems.length} homework uploaded on ${iso}" style="position:relative; height:32px; border-radius:8px; border:${border}; background:${bg}; color:${color}; font-size:11.5px; font-weight:800; cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:center; line-height:1; padding:0;">
          <span>${day}</span>
          <span style="font-size:8.5px; font-weight:900; opacity:${isSelected ? '0.92' : '0.85'}; margin-top:1px;">${dayItems.length}</span>
        </button>
      `;
    } else {
      const emptyBorder = isToday ? '1px dashed rgba(37, 99, 235, 0.55)' : '1px solid transparent';
      const emptyOpacity = isToday ? '0.62' : '0.32';
      const emptyTitle = isToday ? `Today (${iso}) — No homework uploaded` : `No homework uploaded on ${iso}`;
      cellsHtml += `
        <button type="button" disabled aria-disabled="true" title="${emptyTitle}" style="height:32px; border-radius:8px; border:${emptyBorder}; background:transparent; color:var(--text-muted); opacity:${emptyOpacity}; font-size:11px; font-weight:${isToday ? '800' : '600'}; cursor:not-allowed; pointer-events:none; display:flex; align-items:center; justify-content:center; padding:0;">
          ${day}
        </button>
      `;
    }
  }

  const latestBtnHtml = availableDates.length > 0
    ? `<button type="button" onclick="window.selectHomeworkCalendarDate && window.selectHomeworkCalendarDate('${availableDates[0]}')" style="border:none; background:rgba(37,99,235,0.1); color:var(--primary); font-size:10.5px; font-weight:800; padding:3px 8px; border-radius:6px; cursor:pointer;">Latest (${_formatHomeworkDateLabel(availableDates[0])})</button>`
    : '';

  pop.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:8px;">
      <button type="button" onclick="window.shiftHomeworkCalendarMonth && window.shiftHomeworkCalendarMonth(-1, event)" aria-label="Previous Month" style="width:26px; height:26px; border-radius:7px; border:1px solid var(--border); background:var(--background); color:var(--secondary); cursor:pointer; display:inline-flex; align-items:center; justify-content:center;"><i class="fa-solid fa-chevron-left" style="font-size:10px;"></i></button>
      <strong style="font-size:12px; font-weight:800; color:var(--secondary);">${escapeHtml(monthTitle)}</strong>
      <button type="button" onclick="window.shiftHomeworkCalendarMonth && window.shiftHomeworkCalendarMonth(1, event)" aria-label="Next Month" style="width:26px; height:26px; border-radius:7px; border:1px solid var(--border); background:var(--background); color:var(--secondary); cursor:pointer; display:inline-flex; align-items:center; justify-content:center;"><i class="fa-solid fa-chevron-right" style="font-size:10px;"></i></button>
    </div>
    <div style="display:grid; grid-template-columns:repeat(7, 1fr); gap:3px;">
      ${cellsHtml}
    </div>
    <div style="margin-top:8px; padding-top:7px; border-top:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
      <span style="font-size:10px; color:var(--text-muted); font-weight:600;">Only dates with homework are selectable</span>
      ${latestBtnHtml}
    </div>
  `;
}

function _positionHomeworkCalendarPopover() {
  const pop = document.getElementById('homework-calendar-popover');
  const btn = document.getElementById('homework-date-picker-btn');
  if (!pop || !btn || pop.style.display === 'none') return;
  const rect = btn.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    _closeHomeworkCalendarPopover();
    return;
  }
  const vw = window.innerWidth || document.documentElement.clientWidth || 360;
  const vh = window.innerHeight || document.documentElement.clientHeight || 640;
  const margin = 12;
  const popW = Math.min(274, Math.max(220, vw - margin * 2));
  pop.style.width = `${popW}px`;
  pop.style.position = 'fixed';
  pop.style.right = 'auto';
  let left = rect.right - popW;
  if (left < margin) left = Math.max(margin, rect.left);
  if (left + popW > vw - margin) left = Math.max(margin, vw - popW - margin);
  const popH = pop.offsetHeight || 295;
  let top = rect.bottom + 6;
  if (top + popH > vh - margin && rect.top - popH - 6 >= margin) {
    top = rect.top - popH - 6;
  } else if (top + popH > vh - margin) {
    top = Math.max(margin, vh - popH - margin);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

export function toggleHomeworkCalendarPopover(ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const pop = document.getElementById('homework-calendar-popover');
  const btn = document.getElementById('homework-date-picker-btn');
  if (!pop || (btn && btn.disabled)) return;
  const isOpening = pop.style.display === 'none' || !pop.style.display;
  if (isOpening) {
    if (pop.parentElement !== document.body) {
      document.body.appendChild(pop);
    }
    const dateFilterInput = document.getElementById('homework-date-filter');
    const curVal = dateFilterInput ? String(dateFilterInput.value || '') : '';
    const m = curVal.match(/^(\d{4})-(\d{2})-/);
    if (m) {
      _hwCalViewYear = Number(m[1]);
      _hwCalViewMonth = Number(m[2]) - 1;
    }
    _renderHomeworkCalendarPopover();
    pop.style.display = 'block';
    _positionHomeworkCalendarPopover();
    if (btn) btn.setAttribute('aria-expanded', 'true');
  } else {
    _closeHomeworkCalendarPopover();
  }
  if (!_hwCalOutsideClickBound) {
    _hwCalOutsideClickBound = true;
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('homework-date-control-wrap');
      const activePop = document.getElementById('homework-calendar-popover');
      if (wrap && !wrap.contains(e.target) && (!activePop || !activePop.contains(e.target))) {
        _closeHomeworkCalendarPopover();
      }
    });
    window.addEventListener('resize', _positionHomeworkCalendarPopover, { passive: true });
    window.addEventListener('scroll', _positionHomeworkCalendarPopover, { passive: true, capture: true });
  }
}

export function shiftHomeworkCalendarMonth(delta, ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  if (_hwCalViewYear === null || _hwCalViewMonth === null) {
    const now = new Date();
    _hwCalViewYear = now.getFullYear();
    _hwCalViewMonth = now.getMonth();
  }
  const nextDt = new Date(_hwCalViewYear, _hwCalViewMonth + Number(delta || 0), 1);
  _hwCalViewYear = nextDt.getFullYear();
  _hwCalViewMonth = nextDt.getMonth();
  _renderHomeworkCalendarPopover();
  _positionHomeworkCalendarPopover();
}

export function selectHomeworkCalendarDate(isoDateStr) {
  const { dateMap } = _buildHomeworkDateBuckets();
  if (!isoDateStr || !dateMap[isoDateStr] || dateMap[isoDateStr].length === 0) return;
  _hwUserSelectedDate = true;
  const dateFilterInput = document.getElementById('homework-date-filter');
  if (dateFilterInput) dateFilterInput.value = isoDateStr;
  const m = String(isoDateStr).match(/^(\d{4})-(\d{2})-/);
  if (m) {
    _hwCalViewYear = Number(m[1]);
    _hwCalViewMonth = Number(m[2]) - 1;
  }
  _closeHomeworkCalendarPopover();
  renderHomework();
}

if (typeof window !== 'undefined') {
  window.toggleHomeworkCalendarPopover = toggleHomeworkCalendarPopover;
  window.shiftHomeworkCalendarMonth = shiftHomeworkCalendarMonth;
  window.selectHomeworkCalendarDate = selectHomeworkCalendarDate;
}

export function renderHomework() {
  const list = document.getElementById('homework-list');
  const dateFilterInput = document.getElementById('homework-date-filter');
  const hwCountBadge = document.getElementById('homework-count-badge');
  const pickerBtn = document.getElementById('homework-date-picker-btn');
  const pickerLabel = document.getElementById('homework-date-picker-label');
  if (!list) return;
  list.innerHTML = '';

  const { items, dateMap, availableDates } = _buildHomeworkDateBuckets();
  const totalUploaded = items.length;
  const todayStr = getLocalDateString();
  const currentSelected = (dateFilterInput && dateFilterInput.value) ? String(dateFilterInput.value).trim() : '';

  const resolved = resolveHomeworkDateSelection({
    todayDate: todayStr,
    currentSelectedDate: currentSelected,
    userExplicitlySelected: _hwUserSelectedDate,
    availableDates,
  });
  _hwUserSelectedDate = resolved.keepUserSelection;
  const targetDate = resolved.targetDate || todayStr;

  if (pickerBtn) {
    pickerBtn.disabled = false;
    pickerBtn.style.opacity = '1';
    pickerBtn.style.cursor = 'pointer';
  }
  if (dateFilterInput) dateFilterInput.value = targetDate;
  if (pickerLabel) pickerLabel.textContent = _formatHomeworkDateLabel(targetDate);

  const filteredItems = dateMap[targetDate] || [];
  if (hwCountBadge) {
    hwCountBadge.textContent = `${filteredItems.length} ${filteredItems.length === 1 ? 'Homework Task' : 'Homework Tasks'}`;
  }

  if (filteredItems.length === 0) {
    if (window.isPortalDataLoading && totalUploaded === 0) {
      list.appendChild(createInlineDataLoadStatusEl(false));
      return;
    }
    const emptyCard = document.createElement('div');
    emptyCard.style.cssText = 'padding: 16px 14px; background: var(--background); border: 1px dashed var(--border); border-radius: 10px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px;';
    const latestDate = availableDates[0] || '';
    const isTodayTarget = targetDate === todayStr;
    const latestBtnHtml = latestDate
      ? `<button type="button" class="btn btn-secondary btn-sm" style="font-size: 11.5px; padding: 5px 10px;" onclick="window.selectHomeworkCalendarDate && window.selectHomeworkCalendarDate('${escapeHtml(latestDate)}')"><i class="fa-regular fa-calendar-check"></i> View Latest (${escapeHtml(_formatHomeworkDateLabel(latestDate))})</button>`
      : '';
    emptyCard.innerHTML = `
      <div style="font-size: 13px; font-weight: 700; color: var(--secondary); display: flex; align-items: center; gap: 7px;">
        <i class="fa-regular fa-calendar-xmark" style="color: var(--text-muted);"></i>
        <span>No homework uploaded for ${isTodayTarget ? `today (${escapeHtml(_formatHomeworkDateLabel(targetDate))})` : escapeHtml(_formatHomeworkDateLabel(targetDate))}.</span>
      </div>
      <div style="font-size: 11.5px; color: var(--text-muted); line-height: 1.45;">
        ${latestDate ? 'Click the date button above to inspect previous uploaded dates from the calendar.' : 'Any daily homework posted by your instructor will appear here automatically.'}
      </div>
      ${latestBtnHtml ? `<div style="margin-top: 2px;">${latestBtnHtml}</div>` : ''}
    `;
    list.appendChild(emptyCard);
    return;
  }

  const groupedByDate = { [targetDate]: filteredItems };

  Object.keys(groupedByDate).sort().reverse().forEach(dateKey => {
    const dayHomeworks = groupedByDate[dateKey];
    const card = document.createElement('div');
    card.style.cssText = 'padding: 14px; background: var(--border); border: 1px solid var(--border); border-radius: 8px; border-left: 4px solid var(--primary); margin-bottom: 10px;';

    let hwContentHtml = dayHomeworks.map((hw, idx) => {
      const hwBatch = hw.TargetBatch || hw.targetBatch || 'ALL_BATCHES';
      const batchBadge = hwBatch && hwBatch !== 'ALL_BATCHES'
        ? `<span style="background: rgba(139,92,246,0.15); color: #6d28d9; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; margin-left: 6px;"><i class="fa-solid fa-users-rectangle"></i> ${escapeHtml(hwBatch)}</span>`
        : `<span style="background: rgba(16,185,129,0.12); color: #059669; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; margin-left: 6px;">All Batches</span>`;
      const rawDetails = String(hw.Details || '').trim();
      const hasDetails = Boolean(rawDetails && rawDetails !== '-' && rawDetails !== '—' && rawDetails.toUpperCase() !== 'N/A');
      return `
      <div style="${idx > 0 ? 'margin-top: 10px; border-top: 1px dashed var(--border); padding-top: 8px;' : ''}">
        <strong style="color:var(--secondary); font-size: 14px;">${escapeHtml(hw.Title || '')}${batchBadge}</strong>
        ${hasDetails ? `<p style="margin-top: 4px;">${formatTextWithUrlButtons(rawDetails, hw.Title || 'Daily Homework')}</p>` : ''}
      </div>`;
    }).join('');

    const formattedDueDate = formatHumanReadableDate(dateKey) || dateKey;
    card.innerHTML = `
      <div style="font-size:12px; font-weight:800; color:var(--primary); margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
        <i class="fa-solid fa-calendar-day"></i> DUE DATE: ${escapeHtml(formattedDueDate)} (${dayHomeworks.length} Task${dayHomeworks.length > 1 ? 's' : ''})
      </div>
      ${hwContentHtml}
    `;
    list.appendChild(card);
  });
}

export function isVideoOrMediaContentUrl(rawUrl) {
      const s = String(rawUrl || '').trim().toLowerCase();
      if (!s) return false;
      if (/\.(mp4|webm|mkv|mov|avi|m3u8|ogv|m4v|mp3|wav|ogg|m4a|aac|flac|pdf)(\?.*)?$/i.test(s)) return true;
      if (s.includes('youtube.com/watch') || s.includes('youtu.be/') || s.includes('youtube.com/shorts') || s.includes('youtube.com/embed') || s.includes('vimeo.com/')) return true;
      return false;
    }

export function getThumbnailUrl(item) {
      if (!item) return DEFAULT_LOGO_URL;
      const itemType = String(item.Type || item.type || '').toLowerCase();
      const contentUrl = String(item.ContentOrUrl || '').trim();
      const logoRaw = String(item.LogoUrl || '').trim();
      const thumbRaw = String(item.ThumbnailUrl || '').trim();

      const isDistinctValidImageThumb = (candidate) => {
        if (!candidate || candidate === '-') return false;
        // Must be a URL/image path, never plain text passage
        if (!/^https?:\/\/|^data:image\/|^\/|^\./i.test(candidate)) return false;
        // Thumbnail URL and Video / Content URL must NEVER be identical
        if (contentUrl && candidate.toLowerCase() === contentUrl.toLowerCase()) return false;
        // Reject raw video/audio/pdf watch URLs mistakenly pasted as thumbnail
        if (isVideoOrMediaContentUrl(candidate)) return false;
        return true;
      };

      // Audio & Pitman items store passage/exercise plate in ThumbnailUrl, so check distinct LogoUrl first and never expose plate image as card cover
      if (itemType === 'audio' || itemType === 'pitman') {
        if (isDistinctValidImageThumb(logoRaw)) {
          return getUniversalUrl(logoRaw, 'image');
        }
        return DEFAULT_LOGO_URL;
      }

      // For image-native word outline items, allow ContentOrUrl as thumbnail fallback if no separate cover was set
      if (isDistinctValidImageThumb(thumbRaw)) {
        return getUniversalUrl(thumbRaw, 'image');
      }
      if (isDistinctValidImageThumb(logoRaw)) {
        return getUniversalUrl(logoRaw, 'image');
      }
      if (itemType === 'word' && contentUrl && contentUrl !== '-' && /^https?:\/\/|^data:image\/|^\/|^\./i.test(contentUrl) && !isVideoOrMediaContentUrl(contentUrl)) {
        return getUniversalUrl(contentUrl, 'image');
      }
      return DEFAULT_LOGO_URL;
    }

export function renderVideoReferences() {
      const grid = document.getElementById('video-grid');
      if (!grid) return;

      const videos = sortMaterialsLatestFirst((portalState.globalData.materials || []).filter(m => m.Type === 'video'));
      const cardEl = document.getElementById('dashboard-video-tutorials-card');
      if (videos.length === 0) {
        if (cardEl) cardEl.style.display = 'none';
        grid.innerHTML = '';
        return;
      }
      if (cardEl) cardEl.style.display = 'block';
      streamRenderCardsToContainer(grid, videos, (vid) => {
        const card = document.createElement('div');
        card.className = 'card video-card';
        const thumbUrl = getThumbnailUrl(vid);
        const escJsVal = (v) => escapeHtml(String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
        const safeUrl = escJsVal(vid.ContentOrUrl || '');
        const safeTitle = escJsVal(vid.Title || '');
        const safeAttachedPdf = escJsVal(vid.AttachedPdfUrl || vid.attachedPdfUrl || '');
        const safeMatId = escJsVal(vid.ID || vid.id || '');
        const vidAccess = String(vid.AccessLevel || 'public').toLowerCase().trim() || 'public';
        const vidPerms = typeof checkMaterialAccessPermissions === 'function'
          ? checkMaterialAccessPermissions(vidAccess, vid)
          : { canView: true, canDownload: true, targetBatch: String(vid.TargetBatch || '') };
        const safeAccess = escJsVal(vidAccess);
        const safeBatch = escJsVal(vidPerms.targetBatch || vid.TargetBatch || '');
        const isVidSyncing = Boolean(window.isPortalDataLoading) && !isMaterialPayloadHydrated(vid, 'video');

        card.innerHTML = `
          <div class="rp-thumb-frame">
            <img src="${escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(thumbUrl, 'image') : thumbUrl)}" class="card-thumb" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
          </div>
          <strong style="color:var(--secondary); font-size:12.5px; margin: 4px 0; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(vid.Title || '')}</strong>
          <div class="rp-mat-card-actions" style="margin-top:auto; display:flex; gap:6px; align-items:center; width:100%;">
            <button type="button" class="btn btn-primary btn-sm" ${isVidSyncing ? 'data-rp-syncing="1"' : ''} style="flex:1; min-width:0; font-size: 11px; padding: 5px 8px;" onclick="openReferenceVideoModal('${safeUrl}', '${safeTitle}', '${safeAttachedPdf}', '${safeMatId}')">${isVidSyncing ? '<i class="fa-solid fa-spinner fa-spin"></i> Syncing…' : '<i class="fa-solid fa-play"></i> Watch'}</button>
            ${vidPerms.canDownload ? `<button type="button" class="btn btn-secondary btn-sm" style="font-size: 11px; padding: 5px 8px; flex-shrink:0;" title="Download Video" aria-label="Download Video" onclick="downloadItem('${safeUrl}', '${safeTitle}', '${safeAccess}', '${safeBatch}', 'video', { materialId: '${safeMatId}' })"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block; vertical-align:-2px; flex-shrink:0;"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg></button>` : ''}
          </div>
        `;
        return card;
      }, 1);
    }

export function getWatermarkText(options = {}) {
      const brand = 'RP SKILL | Ranjan Pathshala';
      const u = portalState.currentUser;
      if (u) {
        const studentName = String(u.name || 'Student').trim() || 'Student';
        if (options && options.omitMobile) {
          return `${brand} : ${studentName}`;
        }
        const rawMobile = String(u.mobile || u.phone || '').trim();
        let displayMobile = rawMobile;
        if (options && options.maskMobile) {
          const digits = rawMobile.replace(/\D/g, '').slice(-10);
          displayMobile = digits.length >= 4 ? `******${digits.slice(-4)}` : '';
        }
        return displayMobile
          ? `${brand} : ${studentName} | ${displayMobile}`
          : `${brand} : ${studentName}`;
      }
      return `${brand} : Guest`;
    }

export function getStreamMountTargetForMaterialType(type) {
      const map = {
        word: 'words-grid',
        pdf: 'pdf-grid',
        audio: 'audio-grid',
        pitman: 'pitman-grid',
        videocourse: 'videocourse-grid',
        cbttest: 'cbttest-grid',
        typingtest: 'typing-wizard-card-container',
        learningtyping: 'learning-uploaded-exercises-grid'
      };
      return map[String(type || '').toLowerCase()] || '';
    }

const _loadedMaterialTabsState = {};
const _inFlightMaterialChecks = {};

export function clearAllMaterialSwrCaches() {
      try {
        Object.keys(_matSwrWriteTimers).forEach((k) => {
          clearTimeout(_matSwrWriteTimers[k]);
          delete _matSwrWriteTimers[k];
        });
      } catch (_tErr) {}
      try {
        if (typeof localStorage !== 'undefined') {
          const toRemove = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(MAT_SWR_KEY_PREFIX)) toRemove.push(k);
          }
          toRemove.forEach((k) => localStorage.removeItem(k));
        }
      } catch (_lErr) {}
    }

export function resetLoadedMaterialTabsCache(options = {}) {
      Object.keys(_loadedMaterialTabsState).forEach((k) => { delete _loadedMaterialTabsState[k]; });
      Object.keys(_inFlightMaterialChecks).forEach((k) => { delete _inFlightMaterialChecks[k]; });
      if (options && options.clearSwr) {
        clearAllMaterialSwrCaches();
      }
      _hwCalViewYear = null;
      _hwCalViewMonth = null;
      _hwUserSelectedDate = false;
      const hwDateInput = document.getElementById('homework-date-filter');
      if (hwDateInput) hwDateInput.value = '';
      _closeHomeworkCalendarPopover();
    }
if (typeof window !== 'undefined') {
      window.resetLoadedMaterialTabsCache = resetLoadedMaterialTabsCache;
      window.clearAllMaterialSwrCaches = clearAllMaterialSwrCaches;
    }

function buildMaterialsTypeSignature(normType, matsList, subtabsList) {
      return buildCompactTypeMaterialsSignature(
        normType,
        matsList,
        subtabsList,
        typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch : undefined
      );
    }

const MAT_SWR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAT_SWR_KEY_PREFIX = 'rp_portal_mat_swr_v1_';
const _matSwrWriteTimers = {};

function _getMatSwrUserScopeSig() {
      const u = portalState.currentUser || {};
      const uid = String(u.userId || u.UserID || 'guest').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 24);
      const role = String(u.role || u.Role || 'guest').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 12);
      const batch = String(u.batch || u.Batch || 'none').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 18);
      return `${uid}_${role}_${batch}`;
    }

function _readMatSwrCache(normType) {
      if (!normType) return null;
      try {
        const raw = localStorage.getItem(`${MAT_SWR_KEY_PREFIX}${_getMatSwrUserScopeSig()}_${normType}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.materials)) return null;
        if (Date.now() - Number(parsed.savedAt || 0) > MAT_SWR_CACHE_TTL_MS) return null;
        return parsed;
      } catch (_e) {
        return null;
      }
    }

function _writeMatSwrCache(normType, materialsList, subtabsList) {
      if (!normType || !Array.isArray(materialsList)) return;
      const scopeSig = _getMatSwrUserScopeSig();
      const cacheKey = `${MAT_SWR_KEY_PREFIX}${scopeSig}_${normType}`;
      if (_matSwrWriteTimers[cacheKey]) {
        clearTimeout(_matSwrWriteTimers[cacheKey]);
      }
      const matsSnapshot = materialsList;
      const subsSnapshot = Array.isArray(subtabsList) ? subtabsList : [];
      // Defer compact sanitized SWR serialization to idle so tab clicks & data renders never block the main thread
      _matSwrWriteTimers[cacheKey] = setTimeout(() => {
        delete _matSwrWriteTimers[cacheKey];
        const flush = () => {
          try {
            const typeMats = matsSnapshot.filter(m => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, normType) : String(m.Type || m.type || '').toLowerCase().trim() === normType));
            const typeSubs = subsSnapshot.filter(s => s && (!s.Type || String(s.Type).toLowerCase().trim() === normType));
            const payload = buildCompactSwrMaterialsPayload(typeMats, typeSubs, 180000);
            if (payload) {
              localStorage.setItem(cacheKey, payload);
            }
          } catch (_quotaErr) {}
        };
        if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(flush, { timeout: 1800 });
        } else {
          flush();
        }
      }, 220);
    }

let _idleMaterialPrefetchStartedForSig = '';
let _rpLastUserInteractionAtMs = 0;
if (typeof window !== 'undefined' && !window.__rpIdlePrefetchInteractionBound) {
      window.__rpIdlePrefetchInteractionBound = true;
      const _markInteract = () => { _rpLastUserInteractionAtMs = Date.now(); };
      window.addEventListener('pointerdown', _markInteract, { passive: true, capture: true });
      window.addEventListener('keydown', _markInteract, { passive: true, capture: true });
    }
const _failedMaterialTabsState = {};

export function isMaterialTypeLoaded(type) {
  const normType = String(type || '').toLowerCase().trim();
  if (!normType) return false;
  if (_loadedMaterialTabsState[normType]) return true;
  const mats = Array.isArray(portalState.materialsData) ? portalState.materialsData : [];
  return mats.some(m => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, normType) : String(m.Type || m.type || '').toLowerCase().trim() === normType));
}

export function isMaterialTypeLoading(type, opts = {}) {
  const normType = String(type || '').toLowerCase().trim();
  const isOfflineOrFailed = (typeof navigator !== 'undefined' && navigator.onLine === false)
    || Boolean(window._rpMaterialsLoadFailed)
    || Boolean(_failedMaterialTabsState[normType]);
  return shouldShowCatalogLoadingState({
    itemCount: Number(opts?.itemCount || 0),
    isPortalDataLoading: Boolean(window.isPortalDataLoading),
    isTypeInFlight: Boolean(_inFlightMaterialChecks[normType]),
    isTypeLoaded: isMaterialTypeLoaded(normType),
    hasUser: Boolean(portalState.currentUser),
    isOfflineOrFailed,
    hasActiveFilter: Boolean(opts?.hasActiveFilter)
  });
}

const ALL_CORE_MATERIAL_TYPES = ['audio', 'pitman', 'typingtest', 'cbttest', 'word', 'pdf', 'videocourse', 'learningtyping'];

function _isLowDataMatConnection() {
  try {
    const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    if (!conn) return false;
    const eff = String(conn.effectiveType || '').toLowerCase();
    return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
  } catch (_cErr) {
    return false;
  }
}

/**
 * Because all study materials live inside ONE `MATERIALS` sheet, once getDashboardData
 * or getAdminData delivers the full snapshot, mark ALL 8 material tab types as loaded
 * (including types with 0 items) so switching between tabs never triggers redundant fetches.
 */
export function markAllMaterialTabsLoadedFromSnapshot(materialsArr, subtabsArr, timestampMs = Date.now()) {
  const ts = Number(timestampMs) || Date.now();
  const mats = Array.isArray(materialsArr) ? materialsArr : (Array.isArray(portalState.materialsData) ? portalState.materialsData : []);
  const subs = Array.isArray(subtabsArr) ? subtabsArr : (Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []);
  ALL_CORE_MATERIAL_TYPES.forEach((t) => {
    delete _failedMaterialTabsState[t];
    _loadedMaterialTabsState[t] = {
      checkedAt: ts,
      fromUnifiedSnapshot: true,
      sig: buildMaterialsTypeSignature(t, mats, subs)
    };
  });
  // Persist per-type SWR caches during idle so reloading straight onto any material tab renders instantly
  if (mats.length > 0 && typeof window !== 'undefined') {
    const persistPerType = () => {
      try {
        ALL_CORE_MATERIAL_TYPES.forEach((t) => {
          const typed = mats.filter((m) => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, t) : String(m.Type || m.type || '').toLowerCase().trim() === t));
          if (typed.length > 0) _writeMatSwrCache(t, typed, subs);
        });
      } catch (_swrErr) {}
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(persistPerType, { timeout: 2500 });
    } else {
      setTimeout(persistPerType, 350);
    }
  }
}

if (typeof window !== 'undefined') {
  window.isMaterialTypeLoaded = isMaterialTypeLoaded;
  window.isMaterialTypeLoading = isMaterialTypeLoading;
  window.markAllMaterialTabsLoadedFromSnapshot = markAllMaterialTabsLoadedFromSnapshot;
}

export function prefetchCoreMaterialTabsIdle() {
      const scopeSig = _getMatSwrUserScopeSig();
      if (!portalState.currentUser || _idleMaterialPrefetchStartedForSig === scopeSig) return;
      try {
        const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
        const eff = String(conn?.effectiveType || '').toLowerCase();
        if (conn?.saveData || eff === 'slow-2g' || eff === '2g') return;
      } catch (_cErr) {}
      // If unified getDashboardData already delivered the entire MATERIALS sheet (or is in flight), never fire 8 separate getMaterials requests!
      if (_inFlightDashboardSyncPromise) {
        _idleMaterialPrefetchStartedForSig = scopeSig;
        Promise.resolve(_inFlightDashboardSyncPromise)
          .catch(() => {})
          .finally(() => {
            if (portalState.globalData?._dashboardDataLoadedAtMs > 0) {
              markAllMaterialTabsLoadedFromSnapshot(portalState.materialsData, portalState.subtabsData, portalState.globalData._dashboardDataLoadedAtMs);
            } else {
              _idleMaterialPrefetchStartedForSig = '';
            }
          });
        return;
      }
      if (Number(portalState.globalData?._dashboardDataLoadedAtMs || 0) > 0) {
        _idleMaterialPrefetchStartedForSig = scopeSig;
        markAllMaterialTabsLoadedFromSnapshot(portalState.materialsData, portalState.subtabsData, portalState.globalData._dashboardDataLoadedAtMs);
        return;
      }
      _idleMaterialPrefetchStartedForSig = scopeSig;
      const coreTypes = ALL_CORE_MATERIAL_TYPES;
      let cursor = 0;
      let activeWorkers = 0;
      const MAX_CONCURRENCY = 2;

      const scheduleNext = (delayMs) => {
        const runStep = () => {
          if (!portalState.currentUser || _getMatSwrUserScopeSig() !== scopeSig) return;
          if (cursor >= coreTypes.length) return;
          const recentlyInteracted = _rpLastUserInteractionAtMs > 0 && (Date.now() - _rpLastUserInteractionAtMs) < 900;
          const hasHeavyForeground = Boolean(
            recentlyInteracted ||
            document.getElementById('global-loader')?.style.display === 'flex'
          );
          if (hasHeavyForeground) {
            scheduleNext(1000);
            return;
          }
          while (activeWorkers < MAX_CONCURRENCY && cursor < coreTypes.length) {
            const t = coreTypes[cursor++];
            const alreadyMem = (Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
              .some(m => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, t) : String(m.Type || m.type || '').toLowerCase().trim() === t));
            if (alreadyMem) {
              if (!_loadedMaterialTabsState[t]) {
                _loadedMaterialTabsState[t] = {
                  checkedAt: Date.now(),
                  sig: buildMaterialsTypeSignature(t, portalState.materialsData, portalState.subtabsData)
                };
              }
              continue;
            }
            const swr = _readMatSwrCache(t);
            if (swr && swr.materials.length > 0) {
              mergeMaterialsByType(t, swr.materials, swr.subtabs, { skipCache: true });
              _loadedMaterialTabsState[t] = {
                checkedAt: Date.now() - 60000,
                sig: buildMaterialsTypeSignature(t, portalState.materialsData, portalState.subtabsData)
              };
              continue;
            }
            if (_inFlightMaterialChecks[t]) continue;
            activeWorkers++;
            const p = apiCall('getMaterials', { type: t, _quietBackground: true }, true)
              .then((res) => {
                if (res && res.success && Array.isArray(res.materials)) {
                  delete _failedMaterialTabsState[t];
                  const normMats = res.materials.map(r => (typeof normalizeMaterialRecord === 'function' ? normalizeMaterialRecord(r) : r));
                  mergeMaterialsByType(t, normMats, res.subtabs);
                  _writeMatSwrCache(t, normMats, res.subtabs);
                  _loadedMaterialTabsState[t] = {
                    checkedAt: Date.now(),
                    sig: buildMaterialsTypeSignature(t, portalState.materialsData, portalState.subtabsData)
                  };
                  if ((t === 'audio' || t === 'pitman' || t === 'typingtest' || t === 'cbttest') && typeof renderLiveTestsEverywhere === 'function') {
                    renderLiveTestsEverywhere();
                  }
                  const activeTabLow = String(portalState.activeTab || '').toLowerCase();
                  if ((activeTabLow === t) || (activeTabLow === 'words' && t === 'word')) {
                    if (t === 'word') { buildAlphabetBar(); populateWordsCategoryDropdown(); renderWords(); }
                    else if (t === 'pitman') renderPitmanSubtabs();
                    else if (t === 'cbttest' && typeof renderCbtTestCatalog === 'function') renderCbtTestCatalog();
                    else if (t === 'videocourse' && typeof renderVideoCourseView === 'function') renderVideoCourseView();
                    else if (t === 'audio' || t === 'pdf') renderSubtabs(t);
                  }
                }
              })
              .catch(() => {})
              .finally(() => {
                activeWorkers = Math.max(0, activeWorkers - 1);
                if (_inFlightMaterialChecks[t] === p) delete _inFlightMaterialChecks[t];
                if (cursor < coreTypes.length) scheduleNext(180);
              });
            _inFlightMaterialChecks[t] = p;
          }
        };

        setTimeout(() => {
          if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(() => { runStep(); }, { timeout: 1200 });
          } else {
            runStep();
          }
        }, delayMs);
      };

      // Begin staggered background prefetch promptly after dashboard paint so every tab opens near-instantly
      scheduleNext(600);
    }
if (typeof window !== 'undefined') {
      window.prefetchCoreMaterialTabsIdle = prefetchCoreMaterialTabsIdle;
    }

export async function loadMaterials(type, silent = true) {
      const normType = String(type || '').toLowerCase().trim();
      const renderByType = () => {
        if (normType === 'word') {
          buildAlphabetBar();
          populateWordsCategoryDropdown();
          renderWords();
        } else if (normType === 'pitman') {
          renderPitmanSubtabs();
        } else if (normType === 'typingtest') {
          initTypingTestWizard();
        } else if (normType === 'videocourse') {
          if (typeof renderVideoCourseView === 'function') renderVideoCourseView();
        } else if (normType === 'learningtyping') {
          if (typeof initLearningTypingTutor === 'function') initLearningTypingTutor();
        } else if (normType === 'cbttest') {
          if (typeof renderCbtTestCatalog === 'function') renderCbtTestCatalog();
        } else {
          renderSubtabs(normType);
        }
      };

      const targetId = getStreamMountTargetForMaterialType(normType);
      const targetEl = targetId ? document.getElementById(targetId) : null;
      let existingForType = (Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
        .filter(m => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, normType) : String(m.Type || m.type || '').toLowerCase().trim() === normType));

      // Instant SWR hydration from persistent localStorage cache (<20ms first paint across reloads & GitHub Pages)
      let hydratedFromSwr = false;
      if (existingForType.length === 0) {
        const cachedSwr = _readMatSwrCache(normType);
        if (cachedSwr && Array.isArray(cachedSwr.materials) && cachedSwr.materials.length > 0) {
          const normCached = cachedSwr.materials.map(r => (typeof normalizeMaterialRecord === 'function' ? normalizeMaterialRecord(r) : r));
          mergeMaterialsByType(normType, normCached, cachedSwr.subtabs, { skipCache: true });
          existingForType = normCached;
          hydratedFromSwr = true;
        }
      }

      const tabState = _loadedMaterialTabsState[normType];
      const alreadyHasLoadedData = Boolean(tabState) || existingForType.length > 0;
      const currentSig = buildMaterialsTypeSignature(normType, portalState.materialsData, portalState.subtabsData);
      const sigChanged = Boolean(tabState && tabState.sig && tabState.sig !== currentSig);
      const domHasRealCards = Boolean(
        targetEl && Array.from(targetEl.querySelectorAll('.card, .word-card, .video-card, .cbt-card, .quiz-card, .subtab-btn, #typing-select-medium'))
          .some((el) => !el.matches('.rp-catalog-empty-state, .rp-empty-state, .rp-catalog-loading-state, [data-rp-syncing="1"]'))
      );
      const domHasEmptyState = Boolean(targetEl && targetEl.querySelector('.rp-catalog-empty-state, .rp-empty-state, [data-end-of-list="true"]'));
      const domHasRenderedContent = domHasRealCards || (existingForType.length === 0 && domHasEmptyState);

      // Render immediately if not yet rendered into DOM, if data signature changed, or if items exist while DOM only shows an empty/loading placeholder
      if (!domHasRenderedContent || !tabState || hydratedFromSwr || sigChanged || (existingForType.length > 0 && !domHasRealCards)) {
        if (normType !== 'typingtest' || !portalState.selectedTypingMedium) {
          renderByType();
        }
      }

      // If this tab's data is already loaded (or hydrated from the unified MATERIALS snapshot / SWR), keep it instant with zero refetch
      if (alreadyHasLoadedData) {
        const now = Date.now();
        const unifiedDashAt = Number(portalState.globalData?._dashboardDataLoadedAtMs || 0);
        const matCooldownMs = _isLowDataMatConnection() ? 600000 : (unifiedDashAt > 0 ? 300000 : 120000);
        const freshestCheckAt = Math.max(Number(tabState?.checkedAt || 0), unifiedDashAt);
        if (silent && !hydratedFromSwr && (tabState || unifiedDashAt > 0) && (now - freshestCheckAt) < matCooldownMs) {
          return;
        }
        // When a unified dashboard sync is already downloading all MATERIALS, don't compete with it using a duplicate getMaterials request
        if (silent && _inFlightDashboardSyncPromise) {
          return;
        }
        if (_inFlightMaterialChecks[normType] && _inFlightMaterialChecks[normType]._rpEpoch === (window._rpTabActionEpoch || 0)) {
          return _inFlightMaterialChecks[normType];
        }
        const prevSig = buildMaterialsTypeSignature(normType, portalState.materialsData, portalState.subtabsData);
        const curEpoch = window._rpTabActionEpoch || 0;
        const bgCheckPromise = (async () => {
          try {
            const res = await apiCall('getMaterials', {
              type: normType,
              ...(silent ? { _quietBackground: true } : { _bypassCache: true })
            }, true);
            if (res && res.success) {
              const incomingMats = Array.isArray(res.materials)
                ? res.materials.map(r => (typeof normalizeMaterialRecord === 'function' ? normalizeMaterialRecord(r) : r))
                : [];
              const incomingSubtabs = Array.isArray(res.subtabs) ? res.subtabs : portalState.subtabsData;
              const nextSig = buildMaterialsTypeSignature(normType, incomingMats, incomingSubtabs);
              _loadedMaterialTabsState[normType] = { checkedAt: Date.now(), sig: nextSig };
              _writeMatSwrCache(normType, incomingMats, incomingSubtabs);
              if (nextSig !== prevSig || !silent) {
                mergeMaterialsByType(normType, incomingMats, res.subtabs);
                renderByType();
              }
              if (!silent && typeof showToast === 'function') {
                showToast('Material list refreshed.');
              }
            }
          } finally {
            if (_inFlightMaterialChecks[normType] === bgCheckPromise) {
              delete _inFlightMaterialChecks[normType];
            }
          }
        })();
        bgCheckPromise._rpEpoch = curEpoch;
        _inFlightMaterialChecks[normType] = bgCheckPromise;
        return bgCheckPromise;
      }

      // Coalesce briefly (max 1.0s) with in-flight getDashboardData so tab switch avoids redundant duplicate network calls
      if (!alreadyHasLoadedData && _inFlightDashboardSyncPromise) {
        const startEpoch = window._rpTabActionEpoch || 0;
        await Promise.race([
          _inFlightDashboardSyncPromise.catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 2500))
        ]);
        if ((window._rpTabActionEpoch || 0) !== startEpoch) return;
        const syncedForType = (Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
          .filter(m => m && (typeof isMaterialTypeMatch === 'function' ? isMaterialTypeMatch(m.Type || m.type, normType) : String(m.Type || m.type || '').toLowerCase().trim() === normType));
        if (syncedForType.length > 0) {
          _writeMatSwrCache(normType, syncedForType, portalState.subtabsData);
          _loadedMaterialTabsState[normType] = {
            checkedAt: Date.now(),
            sig: buildMaterialsTypeSignature(normType, portalState.materialsData, portalState.subtabsData)
          };
          renderByType();
          return;
        }
      }

      // Fast single-shot cached getMaterials call (eliminates slow multi-roundtrip GAS streaming on first load!)
      const activeEpoch = window._rpTabActionEpoch || 0;
      if (_inFlightMaterialChecks[normType] && _inFlightMaterialChecks[normType]._rpEpoch === activeEpoch) {
        return _inFlightMaterialChecks[normType];
      }
      const firstLoadPromise = (async () => {
        let settledFailed = false;
        try {
          delete _failedMaterialTabsState[normType];
          const res = await apiCall('getMaterials', { type: normType }, true);
          if (res && res.success) {
            const incomingMats = Array.isArray(res.materials)
              ? res.materials.map(r => (typeof normalizeMaterialRecord === 'function' ? normalizeMaterialRecord(r) : r))
              : [];
            mergeMaterialsByType(normType, incomingMats, res.subtabs);
            _writeMatSwrCache(normType, incomingMats, res.subtabs);
            _loadedMaterialTabsState[normType] = {
              checkedAt: Date.now(),
              sig: buildMaterialsTypeSignature(normType, portalState.materialsData, portalState.subtabsData)
            };
            if (normType === 'cbttest' && incomingMats.length === 0 && typeof syncPortalDataInBackground === 'function') {
              syncPortalDataInBackground(false);
            }
          } else {
            settledFailed = true;
            _failedMaterialTabsState[normType] = Date.now();
          }
        } catch (_firstErr) {
          settledFailed = true;
          _failedMaterialTabsState[normType] = Date.now();
        } finally {
          if (_inFlightMaterialChecks[normType] === firstLoadPromise) {
            delete _inFlightMaterialChecks[normType];
          }
          renderByType();
        }
      })();
      firstLoadPromise._rpEpoch = activeEpoch;
      _inFlightMaterialChecks[normType] = firstLoadPromise;
      // Trigger immediate Loading state render while firstLoadPromise is in-flight
      renderByType();
      return firstLoadPromise;
    }

export function enhanceScrollableSubtabStrip(container) {
  if (!container || typeof document === 'undefined') return;
  let shell = container.parentElement;
  if (!shell || !shell.classList.contains('rp-subtabs-scroll-shell')) {
    shell = document.createElement('div');
    shell.className = 'rp-subtabs-scroll-shell';
    if (container.parentNode) {
      container.parentNode.insertBefore(shell, container);
      shell.appendChild(container);
    }
    const rightBtn = document.createElement('button');
    rightBtn.type = 'button';
    rightBtn.className = 'rp-subtabs-scroll-btn is-right';
    rightBtn.title = 'Scroll categories right';
    rightBtn.setAttribute('aria-label', 'Scroll categories right');
    rightBtn.innerHTML = '<i class="fa-solid fa-chevron-right"></i>';
    rightBtn.onclick = () => {
      container.scrollBy({ left: 220, behavior: 'smooth' });
    };
    shell.appendChild(rightBtn);
  }
  const syncOverflowState = () => {
    if (!container.isConnected || !shell.isConnected || container.offsetParent === null) return;
    const canScrollRight = (container.scrollWidth - container.clientWidth - container.scrollLeft) > 8;
    const hasClass = shell.classList.contains('has-scroll-right');
    if (hasClass !== canScrollRight) {
      shell.classList.toggle('has-scroll-right', canScrollRight);
    }
    const btn = shell.querySelector('.rp-subtabs-scroll-btn.is-right');
    const nextDisplay = canScrollRight ? 'inline-flex' : 'none';
    if (btn && btn.style.display !== nextDisplay) {
      btn.style.display = nextDisplay;
    }
  };
  let rafId = 0;
  let lastMetricKey = '';
  const scheduleOverflowSync = (force = false) => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!container.isConnected || !shell.isConnected || container.offsetParent === null) return;
      const metricKey = `${container.clientWidth}|${container.scrollWidth}|${Math.round(container.scrollLeft)}`;
      if (!force && metricKey === lastMetricKey) return;
      lastMetricKey = metricKey;
      syncOverflowState();
    });
  };
  if (!container.dataset.rpScrollBound) {
    container.dataset.rpScrollBound = '1';
    container.addEventListener('scroll', () => scheduleOverflowSync(false), { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => scheduleOverflowSync(false));
      ro.observe(container);
    }
  }
  if (typeof requestAnimationFrame === 'function') {
    scheduleOverflowSync(true);
  } else {
    syncOverflowState();
  }
}

export function renderSubtabs(type) {
  const container = document.getElementById(`${type}-subtabs`);
  if (!container) return;
  container.innerHTML = '';

  const normType = String(type || '').toLowerCase().trim();
  const isVisibleCatalogMaterial = (m) => {
    if (!m || !isMaterialPublishedAndVisible(m)) return false;
    return isMaterialTypeMatch(m.Type || m.type, normType);
  };

  const resolveCategoryName = (m) => {
    const rawSub = String(m.Subtab || m.subtab || '').trim();
    if (rawSub && rawSub !== '-') return rawSub;
    const rawCat = String(m.Category || m.category || '').trim();
    if (rawCat && rawCat !== '-') return rawCat;
    return 'General';
  };

  const typeMats = (Array.isArray(portalState.materialsData) ? portalState.materialsData : []).filter(isVisibleCatalogMaterial);
  const normalizeSubtabKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const countBySub = {};
  const labelByLower = {};
  typeMats.forEach(m => {
    const resolvedName = resolveCategoryName(m).replace(/\s+/g, ' ').trim();
    const sKey = normalizeSubtabKey(resolvedName);
    countBySub[sKey] = (countBySub[sKey] || 0) + 1;
    if (!labelByLower[sKey]) labelByLower[sKey] = resolvedName;
  });

  const matchingSubtabs = (Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []).filter(stb =>
    !stb.Type || isMaterialTypeMatch(stb.Type || stb.type, normType)
  );
  const seenLower = new Set();
  const orderedSubtabs = [];
  matchingSubtabs.forEach(stb => {
    const subName = String(stb.SubtabName || '').replace(/\s+/g, ' ').trim();
    if (!subName || subName === '-') return;
    const low = normalizeSubtabKey(subName);
    if (seenLower.has(low)) return;
    seenLower.add(low);
    orderedSubtabs.push({ SubtabName: subName });
  });
  Object.keys(countBySub).forEach(low => {
    if (!seenLower.has(low) && countBySub[low] > 0) {
      seenLower.add(low);
      orderedSubtabs.push({ SubtabName: labelByLower[low] || low });
    }
  });

  const savedRaw = String((portalState.currentSubtabFilter && portalState.currentSubtabFilter[type]) || 'ALL').trim();
  const matchedSaved = (savedRaw && savedRaw.toUpperCase() !== 'ALL')
    ? orderedSubtabs.find(stb => normalizeSubtabKey(stb.SubtabName) === normalizeSubtabKey(savedRaw))
    : null;
  const activeFilter = matchedSaved
    ? matchedSaved.SubtabName
    : ((savedRaw && savedRaw.toUpperCase() !== 'ALL' && orderedSubtabs.length === 0) ? savedRaw : 'ALL');
  if (portalState.currentSubtabFilter) {
    portalState.currentSubtabFilter[type] = activeFilter;
  }

  const allLabelBase = normType === 'pdf' ? 'All PDFs' : 'All Categories';
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = activeFilter === 'ALL' ? 'subtab-btn active' : 'subtab-btn';
  allBtn.innerText = typeMats.length > 0 ? `${allLabelBase} (${typeMats.length})` : allLabelBase;
  allBtn.onclick = () => {
    container.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
    allBtn.classList.add('active');
    portalState.currentSubtabFilter[type] = 'ALL';
    renderMaterialsList(type, 'ALL');
  };
  container.appendChild(allBtn);

  orderedSubtabs.forEach(stb => {
    const subName = String(stb.SubtabName || '').trim();
    if (!subName || subName === '-') return;
    const isSel = activeFilter !== 'ALL' && normalizeSubtabKey(subName) === normalizeSubtabKey(activeFilter);
    const subCount = countBySub[normalizeSubtabKey(subName)] || 0;
    if (subCount === 0 && !isSel) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isSel ? 'subtab-btn active' : 'subtab-btn';
    btn.innerText = `${subName} (${subCount})`;
    btn.onclick = () => {
      container.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      portalState.currentSubtabFilter[type] = stb.SubtabName;
      renderMaterialsList(type, stb.SubtabName);
    };
    container.appendChild(btn);
  });

  enhanceScrollableSubtabStrip(container);
  renderMaterialsList(type, activeFilter);
}

export function renderPitmanSubtabs() {
      const container = document.getElementById('pitman-subtabs');
      if (!container) return;
      container.innerHTML = '';

      const pitmanMats = (Array.isArray(portalState.materialsData) ? portalState.materialsData : []).filter(m =>
        m && isMaterialPublishedAndVisible(m) && isMaterialTypeMatch(m.Type || m.type, 'pitman')
      );
      const normalizeSubtabKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const countBySub = {};
      const labelByLower = {};
      pitmanMats.forEach(m => {
        const subRaw = String(m.Subtab || m.subtab || '').trim();
        const catRaw = String(m.Category || m.category || '').trim();
        const resolved = ((subRaw && subRaw !== '-') ? subRaw : ((catRaw && catRaw !== '-') ? catRaw : 'General')).replace(/\s+/g, ' ').trim();
        const sKey = normalizeSubtabKey(resolved);
        if (sKey) {
          countBySub[sKey] = (countBySub[sKey] || 0) + 1;
          if (!labelByLower[sKey]) labelByLower[sKey] = resolved;
        }
      });

      const matchingSubtabs = (Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []).filter(stb =>
        !stb.Type || isMaterialTypeMatch(stb.Type || stb.type, 'pitman')
      );
      const seenLower = new Set();
      const orderedSubtabs = [];
      matchingSubtabs.forEach(stb => {
        const subName = String(stb.SubtabName || '').replace(/\s+/g, ' ').trim();
        if (!subName || subName === '-') return;
        const low = normalizeSubtabKey(subName);
        if (seenLower.has(low)) return;
        seenLower.add(low);
        orderedSubtabs.push({ SubtabName: subName });
      });
      Object.keys(countBySub).forEach(low => {
        if (!seenLower.has(low) && countBySub[low] > 0) {
          seenLower.add(low);
          orderedSubtabs.push({ SubtabName: labelByLower[low] || low });
        }
      });

      const savedRaw = String((portalState.currentSubtabFilter && portalState.currentSubtabFilter.pitman) || 'ALL').trim();
      const matchedSaved = (savedRaw && savedRaw.toUpperCase() !== 'ALL')
        ? orderedSubtabs.find(stb => normalizeSubtabKey(stb.SubtabName) === normalizeSubtabKey(savedRaw))
        : null;
      const activeFilter = matchedSaved
        ? matchedSaved.SubtabName
        : ((savedRaw && savedRaw.toUpperCase() !== 'ALL' && orderedSubtabs.length === 0) ? savedRaw : 'ALL');
      if (portalState.currentSubtabFilter) {
        portalState.currentSubtabFilter.pitman = activeFilter;
      }

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = activeFilter === 'ALL' ? 'subtab-btn active' : 'subtab-btn';
      allBtn.innerText = pitmanMats.length > 0 ? `All Exercises (${pitmanMats.length})` : 'All Exercises';
      allBtn.onclick = () => {
        container.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
        allBtn.classList.add('active');
        portalState.currentSubtabFilter.pitman = 'ALL';
        renderPitmanList('ALL');
      };
      container.appendChild(allBtn);

      orderedSubtabs.forEach(stb => {
        const subName = String(stb.SubtabName || '').trim();
        if (!subName || subName === '-') return;
        const isSel = activeFilter !== 'ALL' && normalizeSubtabKey(subName) === normalizeSubtabKey(activeFilter);
        const subCount = countBySub[normalizeSubtabKey(subName)] || 0;
        if (subCount === 0 && !isSel) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isSel ? 'subtab-btn active' : 'subtab-btn';
        btn.innerText = `${subName} (${subCount})`;
        btn.onclick = () => {
          container.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          portalState.currentSubtabFilter.pitman = stb.SubtabName;
          renderPitmanList(stb.SubtabName);
        };
        container.appendChild(btn);
      });

      enhanceScrollableSubtabStrip(container);
      renderPitmanList(activeFilter);
    }

export function updateTypingWizardStepPills(activeStep = 1) {
      const clampedStep = Math.max(1, Math.min(5, Number(activeStep) || 1));
      for (let i = 1; i <= 5; i++) {
        const pill = document.getElementById(`typing-pill-step-${i}`);
        if (!pill) continue;
        const badge = pill.querySelector('span');
        const label = pill.querySelector('div');
        if (i < clampedStep) {
          pill.style.background = 'rgba(16, 185, 129, 0.14)';
          pill.style.color = '#059669';
          pill.style.border = '1.5px solid rgba(16, 185, 129, 0.48)';
          pill.style.opacity = '1';
          if (badge) {
            badge.style.background = '#10b981';
            badge.style.color = '#ffffff';
            badge.textContent = '✓';
          }
          if (label) {
            label.style.color = '#059669';
            label.style.fontWeight = '800';
          }
        } else if (i === clampedStep) {
          pill.style.background = 'rgba(37, 99, 235, 0.12)';
          pill.style.color = 'var(--primary)';
          pill.style.border = '2px solid var(--primary)';
          pill.style.opacity = '1';
          if (badge) {
            badge.style.background = 'var(--primary)';
            badge.style.color = '#ffffff';
            badge.textContent = String(i);
          }
          if (label) {
            label.style.color = 'var(--secondary)';
            label.style.fontWeight = '800';
          }
        } else {
          pill.style.background = 'var(--background)';
          pill.style.color = 'var(--text-muted)';
          pill.style.border = '1px solid var(--border)';
          pill.style.opacity = '0.68';
          if (badge) {
            badge.style.background = 'var(--border)';
            badge.style.color = 'var(--text-muted)';
            badge.textContent = String(i);
          }
          if (label) {
            label.style.color = 'var(--text-muted)';
            label.style.fontWeight = '700';
          }
        }
      }
      const stepBadge = document.getElementById('typing-centre-available-badge');
      if (stepBadge && /Step\s+\d+\s+of\s+5/i.test(stepBadge.textContent || '')) {
        stepBadge.innerHTML = `<i class="fa-solid fa-list-check"></i> Step ${clampedStep} of 5`;
      }
    }

export let currentFeedbackPage = 1;

export const ITEMS_PER_PAGE = 2;

let _feedbackSubmitting = false;
let _pendingFeedbackAttachment = null;

async function _compressFeedbackAttachmentImage(fileObj) {
      return new Promise((resolve) => {
        try {
          const url = URL.createObjectURL(fileObj);
          const img = new Image();
          img.onload = () => {
            try {
              const maxDim = 1280;
              let w = img.naturalWidth || img.width || 1000;
              let h = img.naturalHeight || img.height || 1000;
              if (w > maxDim || h > maxDim) {
                const ratio = Math.min(maxDim / w, maxDim / h);
                w = Math.max(1, Math.round(w * ratio));
                h = Math.max(1, Math.round(h * ratio));
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                URL.revokeObjectURL(url);
                resolve('');
                return;
              }
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
              URL.revokeObjectURL(url);
              resolve(dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length > 32 ? dataUrl : '');
            } catch (_cErr) {
              URL.revokeObjectURL(url);
              resolve('');
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve('');
          };
          img.src = url;
        } catch (_e) {
          resolve('');
        }
      });
    }

export function clearFeedbackAttachment() {
      _pendingFeedbackAttachment = null;
      const inp = document.getElementById('fb-attachment-input');
      const statusEl = document.getElementById('fb-attachment-status-text');
      const clearBtn = document.getElementById('fb-attachment-clear-btn');
      if (inp) inp.value = '';
      if (statusEl) {
        statusEl.textContent = 'No file attached (JPG, PNG, WebP, or PDF up to 4 MB)';
        statusEl.style.color = 'var(--text-muted)';
      }
      if (clearBtn) clearBtn.style.display = 'none';
    }

export async function handleFeedbackAttachmentChange(inputEl) {
      const fileObj = inputEl && inputEl.files && inputEl.files[0];
      const statusEl = document.getElementById('fb-attachment-status-text');
      const clearBtn = document.getElementById('fb-attachment-clear-btn');
      if (!fileObj) {
        clearFeedbackAttachment();
        return;
      }
      const mimeType = String(fileObj.type || '').toLowerCase();
      const isSupported = /^image\/(png|jpe?g|webp)$/i.test(mimeType) || mimeType === 'application/pdf';
      if (!isSupported) {
        showToast('Please select a JPG, PNG, WebP image, or a PDF file.');
        clearFeedbackAttachment();
        return;
      }
      if (fileObj.size > 4 * 1024 * 1024) {
        showToast('Attachment must be 4 MB or smaller.');
        clearFeedbackAttachment();
        return;
      }
      try {
        if (statusEl) {
          statusEl.textContent = `Preparing "${fileObj.name}"...`;
          statusEl.style.color = 'var(--primary)';
        }
        let dataUrl = '';
        let displayBytes = fileObj.size;
        if (mimeType.startsWith('image/') && fileObj.size > 250 * 1024) {
          const compressed = await compressImageFileToDataUrl(fileObj, {
            maxDimension: 1440,
            quality: 0.8,
            minBytesToCompress: 250 * 1024
          });
          if (compressed && compressed.dataUrl) {
            dataUrl = compressed.dataUrl;
            displayBytes = compressed.compressedBytes;
          } else {
            dataUrl = await _compressFeedbackAttachmentImage(fileObj);
          }
        }
        if (!dataUrl) {
          dataUrl = await readFileAsDataUrlSafe(fileObj);
        }
        _pendingFeedbackAttachment = {
          name: fileObj.name || 'attachment',
          dataUrl
        };
        if (statusEl) {
          const origKb = Math.max(1, Math.round(fileObj.size / 1024));
          const kb = Math.max(1, Math.round(displayBytes / 1024));
          const savedNote = displayBytes < fileObj.size * 0.9 ? ` (compressed from ${origKb} KB)` : '';
          statusEl.textContent = `Attached: ${fileObj.name} (${kb} KB)${savedNote}`;
          statusEl.style.color = 'var(--secondary)';
        }
        if (clearBtn) clearBtn.style.display = 'inline-flex';
      } catch (err) {
        showToast(err && err.message ? err.message : 'Could not read attachment file.');
        clearFeedbackAttachment();
      }
    }

export async function handleFeedbackSubmit() {
      if (_feedbackSubmitting) return;
      return rpWithActionLock('feedback_submit', null, async () => {
      if (_feedbackSubmitting) return;
      const category = document.getElementById('fb-category')?.value || 'Query';
      const priority = document.getElementById('fb-priority')?.value || 'Normal';
      const rawMessage = document.getElementById('fb-message')?.value || '';

      if (!rawMessage.trim()) {
        showToast('Feedback message cannot be empty.');
        return;
      }

      const formattedCategory = priority && priority !== 'Normal' ? `${category} [${priority}]` : category;
      const message = rawMessage.trim();

      const msgEl = document.getElementById('fb-message');
      const submitBtn = document.querySelector('#view-feedback button[onclick*="handleFeedbackSubmit"], #fb-submit-btn');
      const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
      _feedbackSubmitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="mini-spin"></span> Sending...';
      }
      try {
        const res = await apiCall('submitFeedback', {
          userId: portalState.currentUser ? portalState.currentUser.userId : 'GUEST',
          userName: portalState.currentUser ? portalState.currentUser.name : 'User',
          category: formattedCategory,
          message: message,
          attachmentDataUrl: _pendingFeedbackAttachment ? _pendingFeedbackAttachment.dataUrl : '',
          attachmentName: _pendingFeedbackAttachment ? _pendingFeedbackAttachment.name : ''
        });

        if (!res || !res.success) {
          showToast((res && res.message) || 'Could not save feedback. Please try again.');
          return;
        }

        if (msgEl) msgEl.value = '';
        const catEl = document.getElementById('fb-category');
        if (catEl) catEl.selectedIndex = 0;
        const prioEl = document.getElementById('fb-priority');
        if (prioEl) prioEl.selectedIndex = 0;
        clearFeedbackAttachment();

        showToast(res.message || 'Your ticket has been submitted to the Support Desk.');
        currentFeedbackPage = 1;
        loadUserFeedback(true);
      } catch (_fbErr) {
        showToast('Network error while saving feedback. Your message has been kept — please retry.');
      } finally {
        _feedbackSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          if (origBtnHtml) submitBtn.innerHTML = origBtnHtml;
        }
      }
      });
    }

let _cachedUserFeedbackUid = '';
let _cachedUserFeedbackList = null;
let _lastUserFeedbackCheckedAt = 0;
let _lastUserFeedbackSig = '';

export function clearHelpFeedbackClientCaches() {
      _cachedUserFeedbackUid = '';
      _cachedUserFeedbackList = null;
      _lastUserFeedbackCheckedAt = 0;
      _lastUserFeedbackSig = '';
      _pendingFeedbackAttachment = null;
      if (typeof window !== 'undefined') {
        window._serverOfficialContactsCache = null;
      }
      try { clearFeedbackAttachment(); } catch (_e) {}
    }
if (typeof window !== 'undefined') {
      window.clearHelpFeedbackClientCaches = clearHelpFeedbackClientCaches;
    }

export async function loadUserFeedback(forceRefresh = false) {
      const container = document.getElementById('feedback-history-container');
      const totalBadge = document.getElementById('fb-user-total-badge');
      if (!container || !portalState.currentUser || !portalState.currentUser.userId) return;

      const curUid = String(portalState.currentUser.userId || '').trim();
      const getSyncedFallbackFeedback = () => {
        const pool = [
          ...(Array.isArray(portalState.globalData?.feedback) ? portalState.globalData.feedback : []),
          ...(Array.isArray(portalState.adminData?.feedback) ? portalState.adminData.feedback : [])
        ];
        return pool.filter(item => String(item.UserID || item.userId || '').trim().toLowerCase() === curUid.toLowerCase());
      };

      const buildFeedbackSig = (list) => (Array.isArray(list) ? list : [])
        .map(it => `${it.FeedbackID || it.ID || ''}|${it.Category || ''}|${it.Message || ''}|${it.AdminResponse || ''}|${it.AttachmentUrl || ''}|${it.SubmittedDate || it.submittedDate || ''}`)
        .join('||');

      const renderFeedbackList = (rawList) => {
        let sortedList = [...rawList].sort((a, b) => new Date(b.SubmittedDate || b.submittedDate || 0) - new Date(a.SubmittedDate || a.submittedDate || 0));
        if (totalBadge) totalBadge.innerText = `${sortedList.length} Ticket${sortedList.length === 1 ? '' : 's'}`;

        if (_activeUserFeedbackStatusFilter === 'REPLIED') {
          sortedList = sortedList.filter(item => {
            const sla = computeSupportTicketSla({
              id: item.ID || item.id,
              submittedDate: item.SubmittedDate || item.submittedDate,
              status: item.TicketStatus || item.ticketStatus,
              adminResponse: item.AdminResponse
            });
            return sla.status === 'Resolved';
          });
        } else if (_activeUserFeedbackStatusFilter === 'IN_PROGRESS') {
          sortedList = sortedList.filter(item => {
            const sla = computeSupportTicketSla({
              id: item.ID || item.id,
              submittedDate: item.SubmittedDate || item.submittedDate,
              status: item.TicketStatus || item.ticketStatus,
              adminResponse: item.AdminResponse
            });
            return sla.status === 'In Progress';
          });
        } else if (_activeUserFeedbackStatusFilter === 'PENDING') {
          sortedList = sortedList.filter(item => {
            const sla = computeSupportTicketSla({
              id: item.ID || item.id,
              submittedDate: item.SubmittedDate || item.submittedDate,
              status: item.TicketStatus || item.ticketStatus,
              adminResponse: item.AdminResponse
            });
            return sla.status === 'Open';
          });
        }

        if (sortedList.length === 0) {
          const emptyMsg = _activeUserFeedbackStatusFilter === 'ALL'
            ? 'No support tickets yet. Submit a query above to get started.'
            : (_activeUserFeedbackStatusFilter === 'REPLIED'
                ? 'No resolved tickets yet.'
                : (_activeUserFeedbackStatusFilter === 'IN_PROGRESS' ? 'No tickets currently in progress.' : 'No open tickets right now.'));
          container.innerHTML = `
            <div style="padding: 22px 16px; border-radius: 10px; background: var(--background); border: 1px dashed var(--border); color: var(--text-muted); text-align: center; font-size: 13px; display: flex; flex-direction: column; align-items: center; gap: 6px;">
              <i class="fa-regular fa-comments" style="font-size: 20px; color: var(--primary); opacity: 0.75;"></i>
              <span>${emptyMsg}</span>
            </div>`;
          return;
        }

        const totalPages = Math.ceil(sortedList.length / ITEMS_PER_PAGE) || 1;
        if (currentFeedbackPage > totalPages) currentFeedbackPage = totalPages;
        if (currentFeedbackPage < 1) currentFeedbackPage = 1;

        const startIndex = (currentFeedbackPage - 1) * ITEMS_PER_PAGE;
        const paginatedList = sortedList.slice(startIndex, startIndex + ITEMS_PER_PAGE);

        let htmlContent = paginatedList.map(item => {
          const hasReply = item.AdminResponse && String(item.AdminResponse).trim() !== '' && String(item.AdminResponse).trim() !== '-';
          const isUrgent = String(item.Category || '').toLowerCase().includes('urgent') || String(item.Category || '').toLowerCase().includes('high');
          const sla = computeSupportTicketSla({
            id: item.ID || item.id,
            submittedDate: item.SubmittedDate || item.submittedDate,
            status: item.TicketStatus || item.ticketStatus,
            adminResponse: item.AdminResponse,
            priority: item.Category
          });
          const statusIcon = sla.status === 'Resolved' ? 'fa-circle-check' : (sla.status === 'In Progress' ? 'fa-spinner' : 'fa-clock');
          const statusColor = sla.status === 'Resolved' ? '#059669' : (sla.status === 'In Progress' ? '#2563eb' : '#d97706');
          const rawAttach = String(item.AttachmentUrl || item.attachmentUrl || '').trim();
          const safeAttach = rawAttach && rawAttach !== '-' ? rpSanitizeUrl(rawAttach, { allowDataImage: true }) : '';
          const attachName = String(item.AttachmentName || item.attachmentName || 'View attachment').trim();
          return `
          <div class="feedback-card" style="background: var(--background); border: 1px solid var(--border); padding: 14px; margin-bottom: 12px; border-radius: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <code class="mono-num" style="font-size: 11px; font-weight: 800; color: var(--secondary); background: var(--surface); border: 1px solid var(--border); padding: 2px 7px; border-radius: 6px;">${escapeHtml(sla.ticketId)}</code>
                <span style="font-size: 11.5px; font-weight: 700; color: ${isUrgent ? '#dc2626' : 'var(--primary)'};">${escapeHtml(item.Category || 'Query')}</span>
              </div>
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span style="font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: ${sla.slaColor};">${escapeHtml(sla.slaLabel)}</span>
                <span style="font-size: 11.5px; font-weight: 800; display: inline-flex; align-items: center; gap: 5px; color: ${statusColor};">
                  <i class="fa-solid ${statusIcon}"></i> ${escapeHtml(sla.status)}
                </span>
              </div>
            </div>
            <p style="margin: 0 0 6px 0; font-size: 13.5px; color: var(--secondary); font-weight: 600; line-height: 1.45;">${escapeHtml(item.Message || '-')}</p>
            ${safeAttach ? `
              <div style="margin: 0 0 8px 0;">
                <a href="${escapeHtml(safeAttach)}" target="_blank" rel="noopener noreferrer" style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--primary); text-decoration: none;">
                  <i class="fa-solid fa-paperclip"></i> ${escapeHtml(attachName !== '-' ? attachName : 'View attachment')}
                </a>
              </div>
            ` : ''}
            <p style="margin: 0 0 10px 0;"><small class="mono-num" style="color: var(--text-muted); font-size: 11px;">Submitted: ${escapeHtml(new Date(item.SubmittedDate || item.submittedDate || Date.now()).toLocaleString())}</small></p>
            <div class="admin-response" style="background: var(--surface); padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border); font-size: 12.5px;">
              <strong style="color: var(--secondary);"><i class="fa-solid fa-reply" style="color: var(--primary); margin-right: 4px;"></i>Support Team Response:</strong>
              <span style="margin-left: 4px;">${hasReply ? escapeHtml(item.AdminResponse) : '<em style="color: var(--text-muted);">Assigned to online support queue — our team responds within SLA.</em>'}</span>
            </div>
          </div>
        `;
        }).join('');

        if (totalPages > 1) {
          htmlContent += `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 12px;">
              <button class="btn btn-sm btn-secondary" onclick="changeFeedbackPage(-1)" ${currentFeedbackPage === 1 ? 'disabled style="opacity: 0.5;"' : ''}><i class="fa-solid fa-chevron-left"></i> Prev</button>
              <span class="mono-num" style="font-size: 12px; font-weight: 700; color: var(--text-muted);">Page ${currentFeedbackPage} of ${totalPages}</span>
              <button class="btn btn-sm btn-secondary" onclick="changeFeedbackPage(1)" ${currentFeedbackPage === totalPages ? 'disabled style="opacity: 0.5;"' : ''}>Next <i class="fa-solid fa-chevron-right"></i></button>
            </div>
          `;
        }

        container.innerHTML = htmlContent;
      };

      const hasCachedForUser = _cachedUserFeedbackUid === curUid && Array.isArray(_cachedUserFeedbackList);
      if (hasCachedForUser) {
        renderFeedbackList(_cachedUserFeedbackList);
        const _isLowDataFb = (() => {
          try {
            const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
            if (!conn) return false;
            const eff = String(conn.effectiveType || '').toLowerCase();
            return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
          } catch (_cErr) {
            return false;
          }
        })();
        const fbCooldownMs = _isLowDataFb ? 300000 : 120000;
        if (!forceRefresh && (Date.now() - _lastUserFeedbackCheckedAt) < fbCooldownMs) {
          return;
        }
      } else {
        const fallbackNow = getSyncedFallbackFeedback();
        if (fallbackNow.length > 0) {
          renderFeedbackList(fallbackNow);
        } else {
          container.innerHTML = `
            <div class="inline-data-load-status loading">
              <span class="mini-spin"></span>
              <span>Loading your support tickets...</span>
            </div>`;
        }
      }

      try {
        let res = await apiCall('getFeedbackHistory', { userId: curUid }, true);
        if (!res || !res.success) {
          await new Promise((r) => setTimeout(r, 700));
          res = await apiCall('getFeedbackHistory', { userId: curUid }, true);
        }
        const serverList = (res && res.success)
          ? (Array.isArray(res.feedbackList) ? res.feedbackList : (Array.isArray(res.feedbacks) ? res.feedbacks : (Array.isArray(res.data) ? res.data : [])))
          : getSyncedFallbackFeedback();
        const nextSig = buildFeedbackSig(serverList);
        _cachedUserFeedbackUid = curUid;
        _cachedUserFeedbackList = serverList;
        _lastUserFeedbackCheckedAt = Date.now();
        if (!hasCachedForUser || forceRefresh || nextSig !== _lastUserFeedbackSig) {
          _lastUserFeedbackSig = nextSig;
          renderFeedbackList(serverList);
        }
      } catch (_error) {
        if (!hasCachedForUser) {
          const fallback = getSyncedFallbackFeedback();
          if (fallback.length > 0) {
            renderFeedbackList(fallback);
          } else {
            container.innerHTML = `
              <div class="inline-data-load-status">
                <i class="fa-solid fa-triangle-exclamation" style="color: var(--danger);"></i>
                <span>Could not load support tickets right now.</span>
                <button type="button" class="btn btn-sm btn-primary" style="margin-left:8px;" onclick="loadUserFeedback(true)">Retry</button>
              </div>`;
          }
        }
      }
    }

let _inFlightFeedbackPreload = null;
export async function preloadSupportAndFeedbackDataIdle() {
  if (!portalState.currentUser || !portalState.currentUser.userId) return;
  const curUid = String(portalState.currentUser.userId).trim();
  if (!curUid || curUid.toUpperCase() === 'GUEST') return;
  try {
    if (typeof window._serverOfficialContactsCache === 'undefined' || !Array.isArray(window._serverOfficialContactsCache) || window._serverOfficialContactsCache.length === 0) {
      if (typeof renderHelpAdminContacts === 'function') {
        renderHelpAdminContacts(false);
      }
    }
  } catch (_cErr) {}
  if (_cachedUserFeedbackUid === curUid && Array.isArray(_cachedUserFeedbackList) && (Date.now() - _lastUserFeedbackCheckedAt) < 120000) {
    return;
  }
  if (_inFlightFeedbackPreload) return _inFlightFeedbackPreload;
  _inFlightFeedbackPreload = (async () => {
    try {
      const res = await apiCall('getFeedbackHistory', { userId: curUid }, true);
      if (res && res.success) {
        const serverList = Array.isArray(res.feedbackList)
          ? res.feedbackList
          : (Array.isArray(res.feedbacks) ? res.feedbacks : (Array.isArray(res.data) ? res.data : []));
        _cachedUserFeedbackUid = curUid;
        _cachedUserFeedbackList = serverList;
        _lastUserFeedbackCheckedAt = Date.now();
        if (portalState.activeTab === 'feedback' && typeof loadUserFeedback === 'function') {
          loadUserFeedback(false);
        }
      }
    } catch (_e) {
    } finally {
      _inFlightFeedbackPreload = null;
    }
  })();
  return _inFlightFeedbackPreload;
}
if (typeof window !== 'undefined') {
  window.preloadSupportAndFeedbackDataIdle = preloadSupportAndFeedbackDataIdle;
}

export function changeFeedbackPage(direction) {
      currentFeedbackPage += direction;
      loadUserFeedback(false);
    }

export function buildComparisonHeatmapHtml(snapshotObj) {
      let statsMap = null;
      let intervals = null;

      if (snapshotObj && typeof snapshotObj === 'object') {
        if (snapshotObj.keystrokeLatencySnapshot && typeof snapshotObj.keystrokeLatencySnapshot === 'object' && Object.keys(snapshotObj.keystrokeLatencySnapshot).length > 0) {
          statsMap = snapshotObj.keystrokeLatencySnapshot;
        }
        if (Array.isArray(snapshotObj.keystrokeIntervalsSnapshot) && snapshotObj.keystrokeIntervalsSnapshot.length > 0) {
          intervals = snapshotObj.keystrokeIntervalsSnapshot;
        }

        // Restore persisted per-attempt telemetry from localStorage if this record was reloaded from Google Sheets
        if (!statsMap || !intervals) {
          try {
            const rawCache = localStorage.getItem('rp_attempt_latency_cache_v1');
            if (rawCache) {
              const cache = JSON.parse(rawCache);
              const examName = String(snapshotObj.examName || snapshotObj.ExamName || '').trim().toLowerCase();
              const passageTitle = String(snapshotObj.passageTitle || snapshotObj.PassageTitle || '').trim().toLowerCase();
              const dateRaw = String(snapshotObj.date || snapshotObj.Date || snapshotObj.typingDate || snapshotObj.TypingDate || '').trim().slice(0, 10);
              const typedChars = Number(snapshotObj.totalTypedCharacter ?? snapshotObj.TotalTypedCharacter ?? String(snapshotObj.userTranscription || snapshotObj.UserTranscription || '').length) || 0;
              const typedWords = Math.round(Number(snapshotObj.totalTypedWords ?? snapshotObj.TotalTypedWords ?? 0) || 0);
              const sig1 = `${examName}|${dateRaw}|${typedChars}|${typedWords}`;
              const sig2 = `${passageTitle}|${dateRaw}|${typedChars}`;
              const hit = cache[sig1] || cache[sig2];
              if (hit) {
                if (!statsMap && hit.stats && Object.keys(hit.stats).length > 0) statsMap = hit.stats;
                if (!intervals && Array.isArray(hit.intervals) && hit.intervals.length > 0) intervals = hit.intervals;
              }
            }
          } catch (e) {}
        }
      }

      const validStatsMap = (statsMap && typeof statsMap === 'object') ? statsMap : {};
      const entries = Object.entries(validStatsMap)
        .filter(([, v]) => v && Number(v.count) > 0 && Number(v.totalMs) > 0)
        .map(([k, v]) => ({
          key: k,
          count: Number(v.count),
          avgMs: Math.round(Number(v.totalMs) / Math.max(1, Number(v.count)))
        }));

      const totalRecordedSamples = entries.reduce((acc, e) => acc + e.count, 0);
      let overallAvg = 0;
      if (totalRecordedSamples > 0) {
        const totalAllMs = Object.values(validStatsMap).reduce((acc, v) => acc + (Number(v && v.totalMs) || 0), 0);
        overallAvg = Math.round(totalAllMs / totalRecordedSamples);
      }

      // Honest fallback estimate from actual attempt speed ONLY if per-key telemetry wasn't captured on an older submission
      let derivedEstAvgMs = 0;
      if (overallAvg === 0 && snapshotObj && typeof snapshotObj === 'object') {
        const rawTimeStr = String(snapshotObj.timeTaken || snapshotObj.TimeTaken || snapshotObj.timeUsed || snapshotObj.TimeUsed || '');
        const minMatch = rawTimeStr.match(/(\d+(?:\.\d+)?)/);
        const minsVal = minMatch ? parseFloat(minMatch[1]) : 0;
        const charsVal = Number(snapshotObj.totalTypedCharacter ?? snapshotObj.TotalTypedCharacter ?? String(snapshotObj.userTranscription || snapshotObj.UserTranscription || '').length) || 0;
        if (minsVal > 0 && charsVal >= 10) {
          derivedEstAvgMs = Math.round((minsVal * 60000) / charsVal);
        }
      }

      const validIntervals = Array.isArray(intervals)
        ? intervals.map(Number).filter(n => Number.isFinite(n) && n >= 20 && n <= 2000)
        : [];
      let rhythmPct = null;
      if (validIntervals.length >= 3) {
        const mean = validIntervals.reduce((a, b) => a + b, 0) / validIntervals.length;
        const variance = validIntervals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / validIntervals.length;
        const stdDev = Math.sqrt(variance);
        const cv = mean > 0 ? (stdDev / mean) : 0;
        rhythmPct = Math.max(25, Math.min(100, Math.round((1 - Math.min(0.85, cv * 0.75)) * 100)));
      }

      const sortedBySlowest = [...entries].sort((a, b) => b.avgMs - a.avgMs);
      const sortedByFastest = [...entries].sort((a, b) => a.avgMs - b.avgMs);
      const slowestText = sortedBySlowest.slice(0, 4).map(i => `${i.key} (${i.avgMs}ms)`).join(', ') || 'Not recorded';
      const fastestText = sortedByFastest.slice(0, 4).map(i => `${i.key} (${i.avgMs}ms)`).join(', ') || 'Not recorded';
      const avgLabel = overallAvg > 0
        ? `${overallAvg} ms`
        : (derivedEstAvgMs > 0 ? `~${derivedEstAvgMs} ms (Est. from Speed)` : 'Not recorded');
      const rhythmLabel = rhythmPct === null
        ? 'Not recorded'
        : (rhythmPct >= 85 ? `${rhythmPct}% Steady` : (rhythmPct >= 65 ? `${rhythmPct}% Moderate` : `${rhythmPct}% Uneven`));
      const rhythmColor = rhythmPct === null
        ? 'var(--text-muted)'
        : (rhythmPct >= 85 ? '#059669' : (rhythmPct >= 65 ? '#d97706' : '#dc2626'));

      const chipsHtml = sortedBySlowest.length === 0
        ? `<span style="font-size: 11.5px; color: var(--text-muted);">Per-key latency telemetry was not stored for this older submission. New typing, audio, and Pitman tests automatically record exact per-key latency and rhythm steadiness here.</span>`
        : sortedBySlowest.slice(0, 22).map(item => {
            const isFast = item.avgMs < 160;
            const isMid = item.avgMs >= 160 && item.avgMs <= 280;
            const bg = isFast ? 'rgba(16,185,129,0.14)' : (isMid ? 'rgba(245,158,11,0.16)' : 'rgba(239,68,68,0.16)');
            const border = isFast ? '#10b981' : (isMid ? '#f59e0b' : '#ef4444');
            const color = isFast ? '#059669' : (isMid ? '#d97706' : '#dc2626');
            return `<span style="display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:6px; font-size:11px; font-weight:800; background:${bg}; border:1px solid ${border}; color:${color}; font-variant-numeric: tabular-nums;">
              <span>${item.key}</span>
              <span style="font-size:10px; opacity:0.9;">${item.avgMs}ms (${item.count}x)</span>
            </span>`;
          }).join('');

      return `
        <div id="comparison-rhythm-heatmap-card" style="background: linear-gradient(135deg, rgba(245,158,11,0.08) 0%, rgba(16,185,129,0.08) 100%); border: 1.5px solid rgba(245,158,11,0.35); border-radius: 12px; padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0;">
              <span style="font-size: 12.5px; font-weight: 800; color: var(--secondary); display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow-wrap: anywhere;">
                <i class="fa-solid fa-fire-flame-curved" style="color: #f59e0b;"></i> Rhythm &amp; Finger-Latency Heatmap Analysis ${totalRecordedSamples > 0 ? `(${totalRecordedSamples} Measured Keystrokes)` : ''}
              </span>
              <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(16,185,129,0.15); color: #059669;">🟢 Fast (&lt;160ms)</span>
              <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(245,158,11,0.16); color: #d97706;">🟡 Medium (160–280ms)</span>
              <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(239,68,68,0.16); color: #dc2626;">🔴 Slow (&gt;280ms)</span>
            </div>
          </div>
          <div id="comparison-heatmap-body-panel" style="display: flex; flex-direction: column; gap: 8px; min-width: 0;">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 8px; font-variant-numeric: tabular-nums; min-width: 0;">
              <div style="background: var(--surface); padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 11.5px; min-width: 0; overflow-wrap: anywhere;">
                <span style="color: var(--text-muted); font-weight: 700;">Avg Key Latency:</span>
                <strong style="color: var(--primary); margin-left: 4px;">${avgLabel}</strong>
              </div>
              <div style="background: var(--surface); padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 11.5px; min-width: 0; overflow-wrap: anywhere;">
                <span style="color: var(--text-muted); font-weight: 700;">Rhythm Steadiness:</span>
                <strong style="color: ${rhythmColor}; margin-left: 4px;">${rhythmLabel}</strong>
              </div>
              <div style="background: var(--surface); padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 11.5px; min-width: 0; overflow-wrap: anywhere;">
                <span style="color: var(--text-muted); font-weight: 700;">Slowest Keys:</span>
                <strong style="color: #dc2626; margin-left: 4px;">${slowestText}</strong>
              </div>
              <div style="background: var(--surface); padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 11.5px; min-width: 0; overflow-wrap: anywhere;">
                <span style="color: var(--text-muted); font-weight: 700;">Fastest Keys:</span>
                <strong style="color: #16a34a; margin-left: 4px;">${fastestText}</strong>
              </div>
            </div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center; background: var(--surface); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); min-width: 0; max-width: 100%; box-sizing: border-box;">
              ${chipsHtml}
            </div>
          </div>
        </div>
      `;
    }

window.isComparisonHeatmapVisible = true;

export function toggleComparisonModalHeatmap() {
      window.isComparisonHeatmapVisible = !window.isComparisonHeatmapVisible;
      const bodyEl = document.getElementById('comparison-heatmap-body-panel');
      const btnEl = document.getElementById('comparison-heatmap-toggle-btn');
      const txtEl = document.getElementById('comparison-heatmap-state-txt');
      if (bodyEl) bodyEl.style.display = window.isComparisonHeatmapVisible ? 'flex' : 'none';
      if (txtEl) txtEl.innerText = window.isComparisonHeatmapVisible ? 'ON' : 'OFF';
      if (btnEl) {
        btnEl.style.borderColor = window.isComparisonHeatmapVisible ? '#10b981' : '#94a3b8';
        btnEl.style.color = window.isComparisonHeatmapVisible ? '#059669' : 'var(--text-muted)';
      }
    }

export function switchAdminBatchDiscussionSection(mode, btnEl) {
      const raw = String(mode || 'discussion').trim().toLowerCase();
      const normalized = (raw === 'board' || raw === 'discussion') ? 'discussion' : (raw === 'pads' ? 'pads' : 'all');
      document.querySelectorAll('#admin-sub-batch-discussion [data-bd-view], #admin-sub-batch-discussion .admin-bdisc-sub-btn').forEach(b => {
        const target = String(b.getAttribute('data-bd-view') || b.getAttribute('data-bdisc-sec') || '').trim().toLowerCase();
        const normTarget = target === 'board' ? 'discussion' : target;
        b.classList.toggle('active', b === btnEl || normTarget === normalized);
      });
      const boardCard = document.getElementById('admin-realtime-batch-discussion-card');
      const padsCard = document.getElementById('admin-shorthand-pads-review-card');
      if (boardCard) boardCard.style.display = (normalized === 'discussion' || normalized === 'all') ? '' : 'none';
      if (padsCard) padsCard.style.display = (normalized === 'pads' || normalized === 'all') ? '' : 'none';
      if ((normalized === 'pads' || normalized === 'all')) {
        if (typeof window.renderAdminShorthandPadsReview === 'function') {
          try { window.renderAdminShorthandPadsReview(false); } catch (e) {}
        } else if (typeof window.loadShorthandPadsFromServer === 'function') {
          try { window.loadShorthandPadsFromServer('admin', false); } catch (e) {}
        }
      }
    }

export function switchAdminInnerSubtab(sectionKey, subKey, _bypassUnsavedGuard = false) {
      const mode = subKey || 'all';
      if (!_bypassUnsavedGuard && mode !== 'all' && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const panelChecks = {
          content: [
            { id: 'admin-content-upload-card', keepWhen: ['upload'] }
          ],
          users: [
            { id: 'admin-users-directory-card', keepWhen: ['directory'] },
            { id: 'admin-users-create-batches-card', keepWhen: ['batches', 'batches-create'] },
            { id: 'admin-users-assign-monitors-card', keepWhen: ['batches-assign'] },
            { id: 'admin-validity-and-parent-report-card', keepWhen: ['validity'] }
          ],
          evaluation: [
            { id: 'admin-eval-builder-card', keepWhen: ['builder'] }
          ],
          banner: [
            { id: 'admin-banner-dashpromo-card', keepWhen: ['dashpromo'] },
            { id: 'admin-banner-top-card', keepWhen: ['topbanner'] },
            { id: 'admin-banner-maintenance-card', keepWhen: ['maintenance'] },
            { id: 'admin-banner-automation-card', keepWhen: ['automation'] }
          ],
          enterprise: [
            { id: 'admin-enterprise-onboarding-panel', keepWhen: ['onboarding'] },
            { id: 'admin-live-classes-panel', keepWhen: ['live-classes'] }
          ]
        };
        const toCheck = (panelChecks[sectionKey] || []).find((entry) => {
          if (entry.keepWhen.includes(mode)) return false;
          const el = document.getElementById(entry.id);
          return el && el.style.display !== 'none' && typeof window.getDirtyScopesInside === 'function' && window.getDirtyScopesInside(el, true).length > 0;
        });
        if (toCheck) {
          const ok = window.confirmDiscardUnsavedChanges(document.getElementById(toCheck.id), () => {
            switchAdminInnerSubtab(sectionKey, subKey, true);
          });
          if (!ok) return;
        }
      }
      document.querySelectorAll('.admin-' + sectionKey + '-sub-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-sub') === mode);
      });

      if (sectionKey === 'content') {
        const upCard = document.getElementById('admin-content-upload-card');
        const catCard = document.getElementById('admin-content-catalog-card');
        if (upCard) upCard.style.display = (mode === 'all' || mode === 'upload') ? '' : 'none';
        if (catCard) catCard.style.display = (mode === 'all' || mode === 'catalog') ? '' : 'none';
      } else if (sectionKey === 'users') {
        const normalizedUserMode = (mode === 'batches') ? 'batches-create' : mode;
        document.querySelectorAll('.admin-users-sub-btn').forEach(btn => {
          btn.classList.toggle('active', btn.getAttribute('data-sub') === normalizedUserMode);
        });
        if (typeof populateAdminValidityTargetDropdown === 'function') {
          try { populateAdminValidityTargetDropdown(); } catch (e) {}
        }
        if (typeof window.populateAllBatchSelectDropdowns === 'function') {
          try { window.populateAllBatchSelectDropdowns(); } catch (e) {}
        }
        if (normalizedUserMode === 'batches-assign') {
          if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
            try { window.renderBulkAssignMultiUserChecklist(); } catch (e) {}
          }
          if (typeof window.populateMonitorCandidatesForSelectedBatch === 'function') {
            try { window.populateMonitorCandidatesForSelectedBatch(); } catch (e) {}
          }
        }
        const dirCard = document.getElementById('admin-users-directory-card');
        const createBatchesCard = document.getElementById('admin-users-create-batches-card');
        const assignMonitorsCard = document.getElementById('admin-users-assign-monitors-card');
        const validityCard = document.getElementById('admin-validity-and-parent-report-card');
        const legacyBatchesSec = document.getElementById('admin-users-batches-section');
        if (dirCard) dirCard.style.display = (normalizedUserMode === 'all' || normalizedUserMode === 'directory') ? '' : 'none';
        if (createBatchesCard) createBatchesCard.style.display = (normalizedUserMode === 'all' || normalizedUserMode === 'batches-create') ? '' : 'none';
        if (assignMonitorsCard) assignMonitorsCard.style.display = (normalizedUserMode === 'all' || normalizedUserMode === 'batches-assign') ? '' : 'none';
        if (validityCard) validityCard.style.display = (normalizedUserMode === 'all' || normalizedUserMode === 'validity') ? '' : 'none';
        if (legacyBatchesSec && !createBatchesCard && !assignMonitorsCard) {
          legacyBatchesSec.style.display = (normalizedUserMode === 'all' || normalizedUserMode === 'batches-create' || normalizedUserMode === 'batches-assign') ? '' : 'none';
        }
      } else if (sectionKey === 'evaluation') {
        const bCard = document.getElementById('admin-eval-builder-card');
        const evalForm = document.getElementById('admin-eval-form') || (bCard ? bCard.querySelector('form') : null);
        const dirSec = document.getElementById('admin-eval-rules-directory-section') || document.getElementById('admin-eval-saved-card');
        const showBuilder = (mode === 'all' || mode === 'builder');
        const showSaved = (mode === 'all' || mode === 'saved');
        if (bCard) bCard.style.display = showBuilder ? '' : 'none';
        if (evalForm) evalForm.style.display = showBuilder ? '' : 'none';
        if (dirSec) dirSec.style.display = showSaved ? '' : 'none';
        if (showSaved && typeof window.renderAdminEvaluationRulesTable === 'function') {
          try { window.renderAdminEvaluationRulesTable(); } catch (_e) {}
        }
      } else if (sectionKey === 'banner') {
        const dashCard = document.getElementById('admin-banner-dashpromo-card');
        const topCard = document.getElementById('admin-banner-top-card');
        const maintCard = document.getElementById('admin-banner-maintenance-card');
        const autoCard = document.getElementById('admin-banner-automation-card');
        if (dashCard) dashCard.style.display = (mode === 'all' || mode === 'dashpromo') ? '' : 'none';
        if (topCard) topCard.style.display = (mode === 'all' || mode === 'topbanner') ? '' : 'none';
        if (maintCard) maintCard.style.display = (mode === 'all' || mode === 'maintenance') ? '' : 'none';
        if (autoCard) autoCard.style.display = (mode === 'all' || mode === 'automation') ? '' : 'none';
        if ((mode === 'all' || mode === 'automation') && typeof window.loadAdminSystemAutomationStatus === 'function') {
          window.loadAdminSystemAutomationStatus(true);
        }
      } else if (sectionKey === 'enterprise') {
        if (mode === 'community' && typeof window.switchAdminTab === 'function') {
          window.switchAdminTab('scheduled-alerts');
          return;
        }
        const effectiveMode = mode;
        const pOnboard = document.getElementById('admin-enterprise-onboarding-panel');
        const pSecurity = document.getElementById('admin-online-security-panel');
        const pLiveClasses = document.getElementById('admin-live-classes-panel');
        const pStaffShifts = document.getElementById('admin-staff-shifts-panel');
        const isAll = effectiveMode === 'all';
        if (pOnboard) pOnboard.style.display = (isAll || effectiveMode === 'onboarding') ? '' : 'none';
        if (pSecurity) pSecurity.style.display = (isAll || effectiveMode === 'security') ? '' : 'none';
        if (pLiveClasses) pLiveClasses.style.display = (isAll || effectiveMode === 'live-classes') ? '' : 'none';
        if (pStaffShifts) pStaffShifts.style.display = (isAll || effectiveMode === 'staff-shifts') ? '' : 'none';
        if ((isAll || effectiveMode === 'staff-shifts') && typeof window.loadStaffAttendanceLogs === 'function') {
          try { window.loadStaffAttendanceLogs(false); } catch (_sErr) {}
        }
        if (typeof window.renderAdminEnterpriseOpsSubtab === 'function' && portalState.currentUser && portalState.activeTab === 'admin') {
          try { window.renderAdminEnterpriseOpsSubtab(); } catch (_e) {}
        }
      }
    }

onDomReady(() => {
      try {
        switchDashboardFocusTab('overview');
        switchAdminInnerSubtab('content', 'upload');
        switchAdminInnerSubtab('users', 'directory');
        switchAdminInnerSubtab('evaluation', 'all');
        if (typeof window.resetBannerPromoCardSelection === 'function') {
          window.resetBannerPromoCardSelection();
        }
        switchAdminInnerSubtab('enterprise', 'onboarding');
        switchAdminBatchDiscussionSection('board', null);
      } catch (e) {}
    });

export function autoResetAdminFiltersOnSearch(inputId) {
      switch (inputId) {
        case 'admin-search-users': {
          const rEl = document.getElementById('admin-filter-user-role');
          const sEl = document.getElementById('admin-filter-user-status');
          const bEl = document.getElementById('admin-filter-user-batch');
          let changed = false;
          if (rEl && rEl.value !== 'ALL') { rEl.value = 'ALL'; changed = true; }
          if (sEl && sEl.value !== 'ALL') { sEl.value = 'ALL'; changed = true; }
          if (bEl && bEl.value !== 'ALL') { bEl.value = 'ALL'; changed = true; }
          if (changed) {
            portalState.currentAdminUserPage = 1;
            renderAdminUsers();
          }
          break;
        }
        case 'admin-batch-chip-search-input': {
          const bEl = document.getElementById('admin-filter-user-batch');
          const rEl = document.getElementById('admin-filter-user-role');
          const sEl = document.getElementById('admin-filter-user-status');
          if (bEl && bEl.value !== 'ALL') bEl.value = 'ALL';
          if (rEl && rEl.value !== 'ALL') rEl.value = 'ALL';
          if (sEl && sEl.value !== 'ALL') sEl.value = 'ALL';
          break;
        }
        case 'admin-search-materials': {
          const tEl = document.getElementById('admin-filter-material-type');
          if (tEl && tEl.value !== 'ALL') {
            tEl.value = 'ALL';
            portalState.currentAdminMaterialPage = 1;
            renderAdminMaterialsTable();
          }
          break;
        }
        case 'admin-search-logs': {
          const lEl = document.getElementById('admin-filter-log-type');
          if (lEl && lEl.value !== 'ALL') {
            lEl.value = 'ALL';
            portalState.logsPage = 1;
            renderAdminLogs();
          }
          break;
        }
        case 'admin-search-subtabs': {
          const stEl = document.getElementById('admin-filter-subtab-type');
          if (stEl && stEl.value !== 'ALL') {
            stEl.value = 'ALL';
            portalState.currentAdminSubtabPage = 1;
            renderAdminSubtabsTable();
          }
          break;
        }
        case 'admin-search-eval-rules': {
          const ecEl = document.getElementById('admin-filter-eval-category');
          if (ecEl && ecEl.value !== 'ALL') {
            ecEl.value = 'ALL';
            portalState.currentEvalRulesPage = 1;
            renderAdminEvaluationRulesTable();
          }
          break;
        }
        case 'admin-search-leaderboard': {
          const catEl = document.getElementById('admin-filter-leaderboard-category');
          const statEl = document.getElementById('admin-filter-leaderboard-status');
          const dateEl = document.getElementById('admin-leaderboard-date');
          let changed = false;
          if (catEl && catEl.value !== 'ALL') { catEl.value = 'ALL'; changed = true; }
          if (statEl && statEl.value !== 'ALL') { statEl.value = 'ALL'; changed = true; }
          if (dateEl && dateEl.value !== '') {
            dateEl.dataset.initializedOnce = 'true';
            dateEl.value = '';
            changed = true;
          }
          if (changed) {
            portalState.currentAdminLeaderboardPage = 1;
            renderAdminLeaderboard();
          }
          break;
        }
        case 'admin-search-feedback': {
          const catEl = document.getElementById('admin-filter-feedback-category');
          const statEl = document.getElementById('admin-filter-feedback-status');
          let changed = false;
          if (catEl && catEl.value !== 'ALL') { catEl.value = 'ALL'; changed = true; }
          if (statEl && statEl.value !== 'ALL') { statEl.value = 'ALL'; changed = true; }
          if (changed) {
            portalState.currentAdminFeedbackPage = 1;
            renderAdminFeedback();
          }
          break;
        }
        case 'admin-batch-discussion-search': {
          const batchSel = document.getElementById('admin-batch-discussion-batch-select') || document.getElementById('admin-batch-discussion-select');
          let changed = false;
          if (batchSel && batchSel.value !== 'ALL') {
            batchSel.value = 'ALL';
            changed = true;
          }
          if (window._activeAdminBatchDiscussionCategory && window._activeAdminBatchDiscussionCategory !== 'ALL') {
            window._activeAdminBatchDiscussionCategory = 'ALL';
            document.querySelectorAll('#admin-batch-discussion-filter-bar button').forEach(btn => {
              const isAll = btn.getAttribute('data-bdisc-cat') === 'ALL';
              btn.className = isAll ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
            });
            changed = true;
          }
          if (changed && typeof renderAdminBatchDiscussionBoard === 'function') {
            renderAdminBatchDiscussionBoard();
          }
          break;
        }
      }
    }

export function bindUniversalSearchIconResetButtons() {
      // Unified single-icon search: do NOT inject a second .universal-search-icon-btn;
      // only strip leading 🔍 emojis and bind focus filter-reset. initExpandableSearchControls() renders the single expandable icon.
      const searchInputIds = [
        'pdf-search-input',
        'pitman-search-input',
        'audio-search-input',
        'words-search',
        'typingtest-search-input',
        'learning-exercise-search-input',
        'cbttest-search-input',
        'videocourse-search-input',
        'history-search-input',
        'weak-vault-search-input',
        'admin-search-users',
        'admin-batch-chip-search-input',
        'admin-search-materials',
        'admin-search-subtabs',
        'admin-search-eval-rules',
        'admin-search-leaderboard',
        'admin-search-logs',
        'admin-search-feedback',
        'admin-batch-discussion-search'
      ];

      searchInputIds.forEach(id => {
        const inp = document.getElementById(id);
        if (!inp || inp.dataset.searchIconBound === 'true') return;
        inp.dataset.searchIconBound = 'true';

        const rawPh = inp.getAttribute('placeholder') || 'Search...';
        inp.setAttribute('placeholder', rawPh.replace(/^🔍\s*/, ''));

        inp.addEventListener('focus', () => autoResetAdminFiltersOnSearch(id));
      });
    }

if (document.readyState === 'loading') {
      onDomReady(bindUniversalSearchIconResetButtons);
    } else {
      setTimeout(bindUniversalSearchIconResetButtons, 50);
    }

window.addEventListener('message', (event) => {
      if (!event || event.origin !== window.location.origin) return;
      if (event.data && (event.data.type === 'SET_RP_THEME' || event.data.type === 'SET_RP_SKILL_THEME')) {
        applyAppTheme(event.data.theme);
      }
    });

window.prefillHelpFeedbackTemplate = function(category, templateText) {
    if (typeof window.navigateTo === 'function' && portalState.activeTab !== 'feedback') {
      window.navigateTo('feedback', true, false);
    }
    ensureHelpDeskFeedbackFormVisible();

    setTimeout(() => {
      ensureHelpDeskFeedbackFormVisible();
      const catEl = document.getElementById('fb-category');
      const msgEl = document.getElementById('fb-message');
      if (catEl && category) catEl.value = category;
      if (msgEl && templateText) {
        msgEl.value = templateText;
        msgEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        msgEl.focus();
      }
      if (typeof showToast === 'function') {
        showToast('Switched to Help Desk! Complete your message below and click Submit.');
      }
    }, 60);
  };

window.switchHelpTabSection = function(mode, btn) {
    if (typeof window.navigateTo === 'function' && portalState.activeTab !== 'feedback') {
      window.navigateTo('feedback', true, false);
    }
    ensureHelpDeskFeedbackFormVisible();
    if (mode === 'contacts') {
      setTimeout(() => {
        const ctCard = document.getElementById('help-section-contacts-card');
        if (ctCard) ctCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

export function isCbtSectionAutoLockActive() {
    if (!portalState.activeCbtTest) return false;
    const sections = [...new Set((portalState.activeCbtTest.questions || []).map(q => String(q?.section || 'General').trim() || 'General'))];
    if (sections.length <= 1) return false;
    const lockMode = String(portalState.activeCbtTest.cbtSectionLockMode || '').toLowerCase().trim();
    if (lockMode === 'locked') return true;
    if (lockMode === 'free' || lockMode === 'free_unlocked') return false;
    return true;
  }



window.renderBatchShorthandDoubtWall = function() {
    const container = document.getElementById('batch-shorthand-doubt-wall-container');
    if (container) {
      container.innerHTML = '';
      container.style.display = 'none';
    }
  };



export function makeCommandDeckShowAllData() {
    ['dashboard-subview-organizer-card', 'dashboard-subview-tabs-bar', 'dashboard-focus-subtab-bar'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    const showBlockIds = [
      'dashboard-analytics-hub-card',
      'dashboard-toppers-leaderboard-card',
      'ai-coach-banner',
      'dashboard-parent-guardian-summary-bar',
      'dashboard-alumni-hall-of-fame-bar',
      'dashboard-pinned-directives-card'
    ];
    const vidCardEl = document.getElementById('dashboard-video-tutorials-card');
    const vidGridEl = document.getElementById('video-grid');
    if (vidCardEl) {
      const hasVids = Boolean(vidGridEl && vidGridEl.querySelector('.video-card'));
      vidCardEl.style.display = hasVids ? 'block' : 'none';
    }
    showBlockIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'block';
    });

    const hwRow = document.getElementById('dashboard-homework-announcements-row');
    if (hwRow) hwRow.style.display = 'grid';
  }

window.switchDashboardFocusTab = function() {
    makeCommandDeckShowAllData();
  };

export function setupDedicatedTabsAndMoveSections() {
    const authTabsList = document.getElementById('menu-authenticated-tabs-list');
    const mainContainer = document.getElementById('app-viewport') || document.querySelector('main') || document.body;
    if (!mainContainer) return;

    if (typeof ALL_STUDENT_PORTAL_TABS !== 'undefined' && Array.isArray(ALL_STUDENT_PORTAL_TABS)) {
      ['weak-vault', 'batchhub', 'cbt-revision', 'planner-goals'].forEach(t => {
        if (!ALL_STUDENT_PORTAL_TABS.includes(t)) ALL_STUDENT_PORTAL_TABS.push(t);
      });
      ['official-contacts'].forEach(rem => {
        const idx = ALL_STUDENT_PORTAL_TABS.indexOf(rem);
        if (idx !== -1) ALL_STUDENT_PORTAL_TABS.splice(idx, 1);
      });
    }
    if (typeof TAB_DISPLAY_META !== 'undefined' && TAB_DISPLAY_META) {
      TAB_DISPLAY_META['weak-vault'] = { icon: 'fa-solid fa-vault', label: 'Mistake Bank' };
      TAB_DISPLAY_META['batchhub'] = { icon: 'fa-solid fa-people-group', label: 'Batch Monitor & Communication' };
      TAB_DISPLAY_META['cbt-revision'] = { icon: 'fa-solid fa-bookmark', label: 'Saved MCQs' };
      TAB_DISPLAY_META['planner-goals'] = { icon: 'fa-solid fa-calendar-week', label: 'Study Planner' };
      delete TAB_DISPLAY_META['official-contacts'];
    }

    if (authTabsList) {
      const insertNavLiAfter = (newTabId, iconCls, labelText, afterTabId) => {
        if (authTabsList.querySelector(`[data-tab="${newTabId}"]`)) return;
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav-tab-btn';
        btn.setAttribute('data-tab', newTabId);
        btn.onclick = () => navigateTo(newTabId, true, true);
        const ico = document.createElement('i');
        ico.className = `${iconCls} rp-nav-ico`;
        const span = document.createElement('span');
        span.textContent = labelText;
        btn.appendChild(ico);
        btn.appendChild(span);
        li.appendChild(btn);
        const refBtn = authTabsList.querySelector(`[data-tab="${afterTabId}"]`);
        const refLi = refBtn ? refBtn.closest('li') : null;
        if (refLi && refLi.nextSibling) {
          authTabsList.insertBefore(li, refLi.nextSibling);
        } else {
          authTabsList.appendChild(li);
        }
      };

      insertNavLiAfter('batchhub', 'fa-solid fa-people-group', 'Batch Monitor & Communication', 'livetests');
      insertNavLiAfter('weak-vault', 'fa-solid fa-vault', 'Mistake Bank', 'words');
      insertNavLiAfter('cbt-revision', 'fa-solid fa-bookmark', 'Saved MCQs', 'cbttest');

      ['official-contacts'].forEach(rem => {
        const obsoleteBtn = authTabsList.querySelector(`[data-tab="${rem}"]`);
        if (obsoleteBtn) obsoleteBtn.closest('li')?.remove();
      });

      if (portalState.currentUser && typeof applyStudentPortalTabPermissions === 'function') {
        applyStudentPortalTabPermissions();
      }
    }

    ['view-official-contacts'].forEach(secId => {
      const obsoleteSec = document.getElementById(secId);
      if (obsoleteSec) obsoleteSec.remove();
    });

    // Requirement #8: Remove duplicate quick-jump navigation bar & duplicate admin subtab category cards
    const dupQuickBar = document.getElementById('rp-student-quick-jump-bar');
    if (dupQuickBar) dupQuickBar.remove();
    const dupAdminOrg = document.getElementById('rp-admin-category-organizer');
    if (dupAdminOrg) dupAdminOrg.remove();

    // Clean up any legacy evaluation fullscreen bars or buttons
    const oldEvalFsBar = document.getElementById('rp-admin-eval-fullscreen-bar');
    if (oldEvalFsBar) oldEvalFsBar.remove();
    const oldEvalFsBtn = document.getElementById('rp-admin-eval-fs-btn');
    if (oldEvalFsBtn) oldEvalFsBtn.remove();

    ensureHelpDeskFeedbackFormVisible();

    // =========================================================================
    // REQUIREMENT #6 & #12 & #13: "MY WEAK OUTLINES VAULT" (Pitman Stroke Inspector Removed + Multi-Select Bulk Delete)
    // =========================================================================
    if (!document.getElementById('view-weak-vault')) {
      const vaultSec = document.createElement('section');
      vaultSec.id = 'view-weak-vault';
      vaultSec.className = 'app-view';
      vaultSec.style.display = 'none';
      vaultSec.innerHTML = `
        <div style="max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px;">
          <div class="card" style="padding: 18px 20px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px;">
              <div>
                <div style="font-size:11.5px; font-weight:700; color:#be123c; margin-bottom:3px;">Shorthand Recovery Workspace</div>
                <h3 style="margin:0 0 4px 0; font-size:19px; font-weight:800; color:var(--secondary);">My Weak Outlines</h3>
                <p style="margin:0; font-size:12.5px; color:var(--text-muted); max-width:680px;">Missed or misspelled words from your dictation and typing tests are saved here automatically.</p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" style="background:#e11d48; border:none; font-weight:800;" onclick="if(typeof launchWeakOutlinesCustomDrill==='function') launchWeakOutlinesCustomDrill();">
                  <i class="fa-solid fa-play"></i> Practice Weak Words
                </button>
                <button type="button" class="btn btn-secondary btn-sm" onclick="navigateTo('words')">
                  <i class="fa-solid fa-book"></i> Words &amp; Outlines
                </button>
                <button type="button" class="btn btn-secondary btn-sm" style="color:var(--danger);" onclick="if(typeof window.clearAllWeakOutlinesVault==='function') window.clearAllWeakOutlinesVault();">
                  <i class="fa-solid fa-trash-can"></i> Clear Saved Words
                </button>
              </div>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:10px; padding-top:12px; border-top:1px solid var(--border);">
              <div style="padding:10px 14px; border-radius:10px; background:var(--background); border:1px solid var(--border);">
                <div style="font-size:11px; font-weight:700; color:var(--text-muted);">Total Saved Words</div>
                <div id="weak-vault-kpi-total" style="font-size:22px; font-weight:900; color:var(--secondary); font-variant-numeric:tabular-nums;">0</div>
              </div>
              <div style="padding:10px 14px; border-radius:10px; background:rgba(225,29,72,0.06); border:1px solid rgba(225,29,72,0.22);">
                <div style="font-size:11px; font-weight:700; color:#be123c;">Needs Practice</div>
                <div id="weak-vault-kpi-pending" style="font-size:22px; font-weight:900; color:#e11d48; font-variant-numeric:tabular-nums;">0</div>
              </div>
              <div style="padding:10px 14px; border-radius:10px; background:rgba(217,119,6,0.07); border:1px solid rgba(217,119,6,0.25);">
                <div style="font-size:11px; font-weight:700; color:#b45309;">Most Missed Word</div>
                <div id="weak-vault-kpi-highest" style="font-size:15px; font-weight:900; color:#d97706; font-variant-numeric:tabular-nums; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:4px;">0</div>
              </div>
              <div style="padding:10px 14px; border-radius:10px; background:rgba(37,99,235,0.06); border:1px solid rgba(37,99,235,0.22);">
                <div style="font-size:11px; font-weight:700; color:var(--primary);">Correct Repetitions</div>
                <div id="weak-vault-kpi-accurate" style="font-size:22px; font-weight:900; color:var(--primary); font-variant-numeric:tabular-nums;">0</div>
              </div>
              <div style="padding:10px 14px; border-radius:10px; background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.22);">
                <div style="font-size:11px; font-weight:700; color:#047857;">Mastered</div>
                <div id="weak-vault-kpi-mastered" style="font-size:22px; font-weight:900; color:#059669; font-variant-numeric:tabular-nums;">0</div>
              </div>
            </div>
          </div>

          <div class="card" style="padding:16px; display:flex; flex-direction:column; gap:12px;">

            <div id="weak-vault-source-tabs" class="rp-segmented-bar" style="display:flex; flex-wrap:wrap; gap:6px; padding:6px; border-radius:11px; background:var(--background); border:1px solid var(--border);">
              <button type="button" id="weak-vault-src-all" class="rp-segmented-btn active" onclick="window.setWeakVaultSourceTab('all')" style="flex:1; min-width:110px; justify-content:center;">
                <i class="fa-solid fa-layer-group"></i> All Sources <span id="weak-vault-src-count-all" class="mono-num" style="margin-left:4px; font-weight:800;">(0)</span>
              </button>
              <button type="button" id="weak-vault-src-audio" class="rp-segmented-btn" onclick="window.setWeakVaultSourceTab('audio')" style="flex:1; min-width:120px; justify-content:center;">
                <i class="fa-solid fa-headphones" style="color:#0284c7;"></i> Audio Dictation <span id="weak-vault-src-count-audio" class="mono-num" style="margin-left:4px; font-weight:800;">(0)</span>
              </button>
              <button type="button" id="weak-vault-src-pitman" class="rp-segmented-btn" onclick="window.setWeakVaultSourceTab('pitman')" style="flex:1; min-width:120px; justify-content:center;">
                <i class="fa-solid fa-feather-pointed" style="color:#7c3aed;"></i> Pitman Shorthand <span id="weak-vault-src-count-pitman" class="mono-num" style="margin-left:4px; font-weight:800;">(0)</span>
              </button>
              <button type="button" id="weak-vault-src-typing" class="rp-segmented-btn" onclick="window.setWeakVaultSourceTab('typing')" style="flex:1; min-width:120px; justify-content:center;">
                <i class="fa-solid fa-keyboard" style="color:#059669;"></i> Typing Test <span id="weak-vault-src-count-typing" class="mono-num" style="margin-left:4px; font-weight:800;">(0)</span>
              </button>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-bottom:10px; border-bottom:1px solid var(--border);">
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <button type="button" id="weak-vault-filter-all" class="btn btn-primary btn-sm" onclick="window.setWeakVaultFilterMode('all')">All</button>
                <button type="button" id="weak-vault-filter-pending" class="btn btn-secondary btn-sm" onclick="window.setWeakVaultFilterMode('pending')">Needs Practice</button>
                <button type="button" id="weak-vault-filter-mastered" class="btn btn-secondary btn-sm" onclick="window.setWeakVaultFilterMode('mastered')">Mastered</button>
              </div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; color:var(--text-muted); cursor:pointer; margin:0; white-space:nowrap;" title="Exclude common filler words like 'the', 'and', 'of' from the focus list">
                  <input type="checkbox" id="weak-vault-hide-stopwords-chk" checked style="width:15px; height:15px; accent-color:var(--primary); cursor:pointer;" onchange="if(typeof window.toggleWeakVaultHideCommonWords==='function') window.toggleWeakVaultHideCommonWords(this.checked)">
                  <span>Hide Common Words</span>
                </label>
                <input type="text" id="weak-vault-search-input" name="rp_q_weak_vault_search" class="form-control" placeholder="Search saved words..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" oninput="window.filterWeakOutlinesVaultUI()" style="width:220px; max-width:100%; min-height:36px; font-size:12.5px; margin:0;">
              </div>
            </div>

            <div id="weak-vault-bulk-bar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 12px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
              <label style="display:inline-flex; align-items:center; gap:7px; font-size:12px; font-weight:700; color:var(--secondary); cursor:pointer; margin:0;">
                <input type="checkbox" id="weak-vault-select-all-chk" style="width:15px; height:15px;" onchange="if(typeof window.toggleSelectAllWeakVaultWords==='function') window.toggleSelectAllWeakVaultWords(this.checked)">
                <span>Select All Words</span>
              </label>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span id="weak-vault-selected-count" class="mono-num" style="font-size:11.5px; font-weight:700; color:var(--text-muted);">0 selected</span>
                <button type="button" id="btn-weak-vault-delete-selected" class="btn btn-danger btn-sm" disabled style="font-size:11.5px; font-weight:800; padding:4px 12px;" onclick="if(typeof window.deleteSelectedWeakOutlineWords==='function') window.deleteSelectedWeakOutlineWords()">
                  <i class="fa-solid fa-trash-can"></i> Delete Selected
                </button>
              </div>
            </div>

            <div id="weak-vault-inline-list" style="display:flex; flex-direction:column; gap:8px; max-height:580px; overflow-y:auto;"></div>
          </div>
        </div>
      `;
      mainContainer.appendChild(vaultSec);
    }

    // =========================================================================
    // BATCH MONITOR & COMMUNICATION — ALL SECTIONS SHOWN TOGETHER (NO SUBTABS)
    // =========================================================================
    if (!document.getElementById('view-batchhub')) {
      const batchSec = document.createElement('section');
      batchSec.id = 'view-batchhub';
      batchSec.className = 'app-view';
      batchSec.style.display = 'none';
      batchSec.innerHTML = `
        <div class="rp-batchhub-shell">
          <div class="rp-batchhub-topbar">
            <div class="rp-batchhub-topbar-left">
              <div class="rp-batchhub-kicker">
                <i class="fa-solid fa-people-group"></i> Batch Workspace
              </div>
              <div class="rp-batchhub-title-row">
                <h3 class="rp-batchhub-title">Batch Monitor &amp; Communication</h3>
                <span id="batchhub-topbar-role-badge" class="rp-batchhub-role-meta"></span>
              </div>
              <div id="batchhub-topbar-monitor-meta" class="rp-batchhub-meta-line">
                All batch announcements, monitor chat, student progress, live polls &amp; shorthand pads in one unified view.
              </div>
            </div>
            <div class="rp-batchhub-topbar-controls">
              <div id="batchhub-global-batch-select-slot" class="rp-batchhub-select-slot">
                <label for="dashboard-batch-monitor-select" class="rp-batchhub-select-label">Batch</label>
              </div>
              <button type="button" class="btn btn-secondary btn-sm rp-batchhub-sync-btn" onclick="if(typeof renderDashboardBatchMonitoringHub==='function') renderDashboardBatchMonitoringHub(); if(typeof window.loadShorthandPadsFromServer==='function') window.loadShorthandPadsFromServer('batchhub', false); if(typeof window.renderBatchPollsWidget==='function') window.renderBatchPollsWidget(); if(typeof pollRealtimeBatchDiscussionMessages==='function') pollRealtimeBatchDiscussionMessages(true); showToast('✅ Batch Workspace synced!');">
                <i class="fa-solid fa-rotate"></i> Sync
              </button>
            </div>
          </div>

          <div id="batchhub-dedicated-mount" style="display: flex; flex-direction: column; gap: 16px;"></div>

          <!-- Interactive Batch Poll Builder & Live Voting Card -->
          <div id="batch-poll-creator-box" class="card" style="display:block; border-top: 3px solid var(--accent); padding: 18px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid var(--border);">
              <div>
                <div style="font-size:11px; font-weight:800; letter-spacing:0.05em; text-transform:uppercase; color:var(--accent);">Batch Polls &amp; Consensus</div>
                <h4 style="margin:2px 0 2px 0; font-size:16px; font-weight:800; color:var(--secondary);">Live Batch Polls &amp; Speed Target Voting</h4>
                <div id="batch-poll-role-note" style="font-size:12px; color:var(--text-muted);">Batch Monitors, Admins &amp; Superadmins can publish polls; all batch students can cast votes below.</div>
              </div>
              <button type="button" id="btn-toggle-new-batch-poll" class="btn btn-primary btn-sm" style="display:none;" onclick="if(!window.canCurrentUserCreateBatchPoll()){ showToast('Only Batch Monitors, Admins, and Superadmins can create polls.'); return; } const f=document.getElementById('new-batch-poll-form'); if(f) f.style.display = f.style.display === 'none' ? 'grid' : 'none';">
                <i class="fa-solid fa-plus-circle"></i> Create New Poll
              </button>
            </div>

            <div id="new-batch-poll-form" style="display:none; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px; padding:14px; background:var(--background); border:1px solid var(--border); border-radius:12px; margin-bottom:14px;">
              <div style="grid-column: 1 / -1;">
                <label style="font-size:11.5px; font-weight:700; color:var(--secondary); display:block; margin-bottom:4px;">Poll Question <span style="color:var(--danger);">*</span></label>
                <input type="text" id="poll-question-input" class="form-control" placeholder="e.g., Which dictation speed should we focus on in tomorrow's live drill?" style="font-size:13px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Option 1 *</label>
                <input type="text" id="poll-opt-1" class="form-control" placeholder="Option 1" style="font-size:12.5px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Option 2 *</label>
                <input type="text" id="poll-opt-2" class="form-control" placeholder="Option 2" style="font-size:12.5px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Option 3 (Optional)</label>
                <input type="text" id="poll-opt-3" class="form-control" placeholder="Option 3" style="font-size:12.5px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Option 4 (Optional)</label>
                <input type="text" id="poll-opt-4" class="form-control" placeholder="Option 4" style="font-size:12.5px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Poll Start Time (Optional)</label>
                <input type="datetime-local" id="poll-start-time" class="form-control" style="font-size:12px;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:var(--text-muted);">Poll End Time (Optional)</label>
                <input type="datetime-local" id="poll-end-time" class="form-control" style="font-size:12px;">
              </div>
              <div style="grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-top:6px;">
                <label style="font-size:12px; font-weight:700; color:var(--secondary); display:inline-flex; align-items:center; gap:6px; cursor:pointer;">
                  <input type="checkbox" id="poll-pin-to-dashboard"> Pin Announcement Notice to Dashboard
                </label>
                <div style="display:flex; gap:8px;">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('new-batch-poll-form').style.display='none'">Cancel</button>
                  <button type="button" class="btn btn-primary btn-sm" onclick="window.createNewBatchPoll()"><i class="fa-solid fa-paper-plane"></i> Publish Live Poll</button>
                </div>
              </div>
            </div>

            <div id="batch-polls-list-container"></div>
          </div>

          <div id="batchhub-pads-mount" style="display: flex; flex-direction: column; gap: 16px;"></div>
        </div>
      `;
      mainContainer.appendChild(batchSec);
    }

    // Legacy analytics sections remain hidden
    ['student-engagement-suite-row', 'dashboard-planner-source-wrapper', 'd3-weekly-heatmap-card', 'user-engagement-session-card'].forEach(remId => {
      const remEl = document.getElementById(remId);
      if (remEl) remEl.style.display = 'none';
    });

    // Move Institution Batch Monitoring & Communication Card into #batchhub-dedicated-mount and Shorthand Pad Review Desk into #batchhub-pads-mount
    const batchCard = document.getElementById('dashboard-batch-monitoring-card');
    const batchPadsCard = document.getElementById('batchhub-shorthand-pads-card');
    const batchMount = document.getElementById('batchhub-dedicated-mount');
    const batchPadsMount = document.getElementById('batchhub-pads-mount') || batchMount;
    if (batchPadsCard && batchPadsMount && !batchPadsMount.contains(batchPadsCard)) {
      batchPadsCard.style.display = 'block';
      batchPadsCard.style.marginBottom = '0';
      batchPadsMount.appendChild(batchPadsCard);
    }
    if (batchCard && batchMount && !batchMount.contains(batchCard)) {
      batchCard.style.display = 'block';
      batchCard.style.marginBottom = '0';
      batchMount.appendChild(batchCard);
    }
    const batchSelEl = document.getElementById('dashboard-batch-monitor-select');
    const globalBatchSlot = document.getElementById('batchhub-global-batch-select-slot');
    if (batchSelEl && globalBatchSlot && !globalBatchSlot.contains(batchSelEl)) {
      globalBatchSlot.appendChild(batchSelEl);
    }

    const doubtWallBar = document.getElementById('batch-shorthand-doubt-wall-container') || document.getElementById('dashboard-shorthand-doubt-wall-bar');
    if (doubtWallBar) {
      doubtWallBar.style.display = 'none';
      doubtWallBar.innerHTML = '';
    }

    // Create Pinned Batch Announcements & Directives summary widget on the Dashboard (#view-dashboard)
    const dashView = document.getElementById('view-dashboard');
    const hwRow = document.getElementById('dashboard-homework-announcements-row');
    if (dashView && !document.getElementById('dashboard-pinned-directives-card')) {
      const pinCard = document.createElement('div');
      pinCard.id = 'dashboard-pinned-directives-card';
      pinCard.className = 'card';
      pinCard.style.cssText = 'margin-bottom: 18px; padding: 16px 18px;';
      pinCard.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--border);">
          <div>
            <div style="font-size:11.5px; font-weight:700; color:var(--primary); margin-bottom:2px;">Pinned Batch Monitor &amp; Faculty Directives</div>
            <h4 style="margin:0; font-size:15.5px; font-weight:800; color:var(--secondary);">Important Pinned Notices from Your Batch</h4>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="navigateTo('batchhub')">
              <i class="fa-solid fa-comments"></i> Open Batch Communication &amp; Polls
            </button>
          </div>
        </div>
        <div id="dashboard-pinned-batch-messages-mount" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap:10px;"></div>
      `;
      if (hwRow && hwRow.parentNode) {
        hwRow.parentNode.insertBefore(pinCard, hwRow.nextSibling);
      } else {
        dashView.appendChild(pinCard);
      }
    }

    const qTextEl = document.getElementById('cbt-question-text');
    const confBtnSure = document.getElementById('cbt-conf-btn-sure');
    const confBarEl = confBtnSure ? confBtnSure.closest('div[style*="dashed"]') : null;
    if (qTextEl && confBarEl && qTextEl.parentNode === confBarEl.parentNode) {
      confBarEl.style.marginTop = '0';
      confBarEl.style.marginBottom = '14px';
      qTextEl.parentNode.insertBefore(confBarEl, qTextEl);
    }

    const cbtSubSwitcher = document.getElementById('cbttest-subview-switcher-bar');
    if (cbtSubSwitcher) cbtSubSwitcher.style.display = 'none';
    const savedPillInCbt = document.getElementById('cbt-saved-mcqs-count-pill');
    const revToolbarInCbt = savedPillInCbt ? savedPillInCbt.closest('div[style*="linear-gradient"]') : null;

    // =========================================================================
    // CLEAN, ZERO-CONFUSION SAVED MCQs & ERROR LOGBOOK TAB (#view-cbt-revision)
    // =========================================================================
    if (!document.getElementById('view-cbt-revision')) {
      const revSec = document.createElement('section');
      revSec.id = 'view-cbt-revision';
      revSec.className = 'app-view';
      revSec.style.display = 'none';
      revSec.innerHTML = `
        <div style="max-width: 1240px; margin: 0 auto; display:flex; flex-direction:column; gap:16px;">
          <div class="card" style="padding: 18px 20px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px;">
              <div>
                <div style="font-size:11.5px; font-weight:700; color:var(--primary); margin-bottom:3px;">CBT Revision Notebook</div>
                <h3 style="margin:0 0 4px 0; font-size:19px; font-weight:800; color:var(--secondary);">Saved MCQs &amp; Wrong-Answer Logbook</h3>
                <p style="margin:0; font-size:12.5px; color:var(--text-muted);">Review questions you starred, answered wrongly, or left unanswered in CBT Mock Exams. Click any option to self-test and mark questions Mastered.</p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" id="btn-cbt-rev-clear-list" class="btn btn-secondary btn-sm" style="color:var(--danger);" onclick="if(typeof window.clearCbtRevisionNotebookList==='function') window.clearCbtRevisionNotebookList();">
                  <i class="fa-solid fa-trash-can"></i> Clear List
                </button>
                <button type="button" id="btn-cbt-rev-practice-quiz" class="btn btn-primary btn-sm" style="background:#e11d48; border:none; font-weight:800;" onclick="launchCustomCbtMistakeMiniQuiz(15)">
                  <i class="fa-solid fa-bolt"></i> Practice Wrong Answers Quiz
                </button>
              </div>
            </div>

            <!-- Simple 3-step explanation strip -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; padding:10px 12px; border-radius:10px; background:var(--background); border:1px solid var(--border); margin-bottom:12px; font-size:11.5px; color:var(--text-muted);">
              <div><strong style="color:var(--secondary);">1. Saved Bookmarks:</strong> Questions you star during CBT Mocks appear here automatically.</div>
              <div><strong style="color:var(--secondary);">2. Wrong &amp; Not Answered:</strong> Questions you answer wrongly or leave unanswered in CBT Mocks auto-save here.</div>
              <div><strong style="color:var(--secondary);">3. Self-Test &amp; Master:</strong> Click an option to check yourself, then click <em>Mark Mastered</em>.</div>
            </div>

            <!-- KPI Summary Strip -->
            <div id="cbt-revision-kpi-strip" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px;"></div>
          </div>

          <div class="card" style="padding:18px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-bottom:12px; border-bottom:1px solid var(--border); margin-bottom:14px;">
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" id="rev-tab-btn-all" class="btn btn-primary btn-sm" onclick="window.__cbtNotebookMode='all'; window.renderDedicatedCbtRevisionTab();">
                  All Questions (0)
                </button>
                <button type="button" id="rev-tab-btn-flashcards" class="btn btn-secondary btn-sm" onclick="window.__cbtNotebookMode='flashcards'; window.renderDedicatedCbtRevisionTab();">
                  Wrong Answers (0)
                </button>
                <button type="button" id="rev-tab-btn-unattempted" class="btn btn-secondary btn-sm" onclick="window.__cbtNotebookMode='unattempted'; window.renderDedicatedCbtRevisionTab();">
                  Not Answered (0)
                </button>
                <button type="button" id="rev-tab-btn-bookmarks" class="btn btn-secondary btn-sm" onclick="window.__cbtNotebookMode='bookmarks'; window.renderDedicatedCbtRevisionTab();">
                  Saved Bookmarks (0)
                </button>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; flex:1 1 240px; max-width:100%;">
                <input type="text" id="cbt-rev-search-input" name="rp_q_cbt_rev_search" class="form-control" placeholder="Search question or topic..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" oninput="window.renderDedicatedCbtRevisionTab()" style="min-height:34px; font-size:12px; flex:1 1 160px; min-width:min(100%, 160px);">
                <select id="cbt-rev-srs-filter" class="form-control" onchange="window.renderDedicatedCbtRevisionTab()" style="min-height:34px; font-size:12px; flex:1 1 130px; min-width:min(100%, 130px); width:auto;">
                  <option value="ALL">All Statuses</option>
                  <option value="NEEDS_REVIEW">Needs Review</option>
                  <option value="MASTERED">Mastered</option>
                </select>
              </div>
            </div>
            <div id="cbt-rev-bulk-bar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 12px; border-radius:9px; background:var(--background); border:1px solid var(--border); margin-bottom:12px;">
              <label style="display:inline-flex; align-items:center; gap:7px; font-size:12px; font-weight:700; color:var(--secondary); cursor:pointer; margin:0;">
                <input type="checkbox" id="cbt-rev-select-all-chk" style="width:15px; height:15px;" onchange="if(typeof window.toggleSelectAllCbtRevisionItems==='function') window.toggleSelectAllCbtRevisionItems(this.checked)">
                <span>Select All Visible Questions</span>
              </label>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span id="cbt-rev-selected-count" class="mono-num" style="font-size:11.5px; font-weight:700; color:var(--text-muted);">0 selected</span>
                <button type="button" id="btn-cbt-rev-delete-selected" class="btn btn-danger btn-sm" disabled style="font-size:11.5px; font-weight:800; padding:4px 12px;" onclick="if(typeof window.deleteSelectedCbtRevisionItems==='function') window.deleteSelectedCbtRevisionItems()">
                  <i class="fa-solid fa-trash-can"></i> Delete Selected
                </button>
              </div>
            </div>
            <div id="cbt-revision-inline-list" style="display:flex; flex-direction:column; gap:12px;"></div>
          </div>
        </div>
      `;
      mainContainer.appendChild(revSec);
    }

    // Hide legacy duplicated CBT revision toolbar so the revision tab stays clean and uncluttered
    if (revToolbarInCbt) {
      revToolbarInCbt.style.display = 'none';
    }
  }
