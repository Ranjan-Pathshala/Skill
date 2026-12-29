// @ts-nocheck
/**
 * RP Skill Portal — Admin Control Center, Batches, Content Uploads, Banners & Rules Studio
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { onDomReady } from '../core/domReady.ts';
import { isKnownStaticHost } from '../core/config.ts';
import { ADMIN_LEADERBOARD_PER_PAGE, ADMIN_USERS_PER_PAGE, DEFAULT_LOGO_URL, apiCall, forceSingleDeviceLogout, getEvaluationRulesForTab, loadSelectedEvaluationRulesIntoForm, logPortalAction, normalizeMaterialRecord, normalizeSubtabRecord, normalizeUserRecord, populateEvalCategoryDropdown, rpWithActionLock, saveFastPortalCache, showToast, singleSessionChannel } from './apiAndCore.js';
import { ALL_STUDENT_PORTAL_TABS, TAB_DISPLAY_META, applyStudentPortalTabPermissions, evaluateMaintenanceWindowClient, getMaintenanceConfig, getWorkingTabsUnderMaintenance, isTabUnderMaintenance, isUserEmailAlreadyVerified, pushPortalNotification, saveMaintenanceConfigToStorage, sortMaterialsLatestFirst } from './authAndNavigation.js';
import { getDashboardCustomBannerConfig, getDateSpecificBannersMap, renderDailyPracticeGoalUI, renderDashboardCustomBanner, renderHelpAdminContacts, renderPromoBanner, saveDashboardCustomBannerConfig, saveDateSpecificBannersMap, setupAuthenticatedUI, syncProfileTabUI } from './dashboardAndProfile.js';
import { autoCalculateAudioWordsAndStrokes, extractYouTubeVideoId, openPdfModal, openReferenceVideoModal, populateLiveTestMaterialOptions, renderAdminEvaluationRulesTable, renderAdminLiveTestsTable, saveScheduledLiveTestsList } from './mediaAndDictation.js';
import { escapeHtml, formatLocalDate, getLocalDateString, normalizeMediaClipTimeValue, rpSanitizeUrl } from '../utils/formatting.ts';
import { escapeJsSingleQuoteArg } from '../utils/htmlSafe.ts';
import { resolveMutationOutcome, watchCloudSyncPromise } from '../utils/cloudSyncHelpers.ts';
import { ALL_ADMIN_UPLOAD_TYPES, SPECIAL_COURSE_MODULE_KEYS, buildStudentTabsWithSpecialCourses, canAdminEditMaterialItem, canAdminUploadMaterialScope, canAdminViewMaterialScope, computeEffectiveTabsForUserFromFeeConfig, encodeAdminPermissionConfig, getBatchAdmissionStateFromMeta, getRestrictedAdminBatchScope, isBatchAllowedForRestrictedAdmin, isBatchEnrollmentClosedFromMeta, isMaterialModuleAllowedForUser, normalizeBatchList, normalizeStaffWorkMode, normalizeUploadMaterialTypeKey, parseAdminPermissionConfig, parseBooleanFlag, parseMaterialDownloadRolesSpec } from '../utils/permissions.ts';
import { initLearningTypingTutor, renderVideoCourseList } from './videoAndTutor.js';
import { getUniversalUrl, renderMaterialsList, renderPitmanList, renderWords } from './typingAndEvaluation.js';
import { parseCbtQuestionsPayload } from '../utils/cbtParser.ts';
import { computeLeaderboardDualSpeeds } from '../utils/enterpriseHelpers.ts';
import { invalidateMemoizedJsonStorage, readMemoizedJsonStorage, sanitizeFastCacheValue, sanitizeMaterialForStorage } from '../utils/loadingStability.ts';
import { readFileAsDataUrlSafe, readFileAsTextSafe } from '../utils/fileReadHelpers.ts';
import { compressImageFileToDataUrl } from '../utils/imageCompress.ts';
import { resolveMonitoredBatchesForUser } from '../utils/batchMonitorRole.ts';
import { extractPermExpiryFromAdminPerms, upsertPermExpiryInAdminPerms } from '../utils/onlineOpsHelpers.ts';
import {
  CANNED_SUPPORT_REPLIES,
  computeSupportTicketSla,
  detectSuspiciousAccountSharing,
  formatSupportTicketId,
  normalizeLiveClassEntry,
  normalizeTicketStatus,
  sanitizeLiveClassUrl,
  summarizeStaffAccountability
} from '../utils/onlineOpsHelpers.ts';
import { evaluateEmailQuotaAlert } from '../utils/uxEnhancements.ts';
import { getAdminModuleGroup, matchesAdminModuleFilter } from '../utils/navOrganizer.ts';
import {
  COPY_CHECK_RUBRIC_TAGS,
  parseDutyGovernanceFlags,
  resolveUserMultiRoles,
  serializeDutyGovernanceFlags,
  validateOnlineMediaLinkBasic
} from '../utils/teamDutyGovernance.ts';

const loadShorthandPadsFromServer = (...args) => (typeof window.loadShorthandPadsFromServer === 'function' ? window.loadShorthandPadsFromServer(...args) : undefined);

export let editingMaterialId = null;

const ADMIN_FAST_CACHE_KEY = 'rp_admin_fast_cache_v1';
const ADMIN_FAST_CACHE_TTL_MS = 15 * 60 * 1000;

let _lastAdminDataLoadedAt = 0;
let _hasLoadedAdminDataOnce = false;
let _inFlightAdminDataPromise = null;

function setAdminLiveSyncIndicator(isSyncing, labelText = '') {
  try {
    const pill = document.getElementById('admin-live-sync-pill');
    const txt = document.getElementById('admin-live-sync-pill-text') || document.getElementById('admin-live-sync-text');
    const btn = document.getElementById('admin-manual-refresh-btn');
    if (pill) {
      pill.style.display = isSyncing ? 'inline-flex' : 'none';
    }
    if (txt && labelText) {
      txt.textContent = labelText;
    }
    if (btn) {
      btn.disabled = Boolean(isSyncing);
      const icon = btn.querySelector('i');
      if (icon) icon.classList.toggle('fa-spin', Boolean(isSyncing));
    }
  } catch (_e) {}
}

function setAdminDataErrorBanner(show, message = '') {
  try {
    const banner = document.getElementById('admin-data-error-banner');
    const txt = document.getElementById('admin-data-error-banner-text');
    if (!banner) return;
    if (!show) {
      banner.style.display = 'none';
      return;
    }
    if (txt) {
      const safeMsg = String(message || 'Unable to sync latest Admin data. Check your internet connection and retry.');
      txt.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color: #dc2626; margin-right: 6px;"></i>${escapeHtml(safeMsg)}`;
    }
    banner.style.display = 'flex';
  } catch (_e) {}
}

function seedAdminDataFromGlobalDataIfEmpty() {
  try {
    const gd = portalState.globalData || {};
    if (!portalState.adminData || typeof portalState.adminData !== 'object') {
      portalState.adminData = { users: [], logs: [], feedback: [], materials: [], subtabs: [], history: [] };
    }
    const ad = portalState.adminData;
    if ((!Array.isArray(ad.materials) || ad.materials.length === 0) && Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0) {
      ad.materials = portalState.materialsData;
    }
    if ((!Array.isArray(ad.subtabs) || ad.subtabs.length === 0) && Array.isArray(portalState.subtabsData) && portalState.subtabsData.length > 0) {
      ad.subtabs = portalState.subtabsData;
    }
    if (!ad.feeConfig && gd.feeConfig && typeof gd.feeConfig === 'object') {
      ad.feeConfig = gd.feeConfig;
    }
    if (!ad.banner && gd.banner && typeof gd.banner === 'object') {
      ad.banner = gd.banner;
    }
    if (!ad.batchMetaMap && gd.batchMetaMap && typeof gd.batchMetaMap === 'object') {
      ad.batchMetaMap = gd.batchMetaMap;
    }
    if (!ad.evaluationRulesMap && portalState.allEvaluationRules && typeof portalState.allEvaluationRules === 'object') {
      ad.evaluationRulesMap = portalState.allEvaluationRules;
    }
  } catch (_e) {}
}

function hydrateAdminDataFromFastCache() {
  try {
    if (portalState.adminData && ((Array.isArray(portalState.adminData.users) && portalState.adminData.users.length > 0) || (Array.isArray(portalState.adminData.materials) && portalState.adminData.materials.length > 0))) {
      return true;
    }
    const raw = localStorage.getItem(ADMIN_FAST_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data || (Date.now() - Number(parsed.savedAt || 0)) > ADMIN_FAST_CACHE_TTL_MS) {
      return false;
    }
    const uid = String(portalState.currentUser?.userId || portalState.currentUser?.UserID || '').trim().toLowerCase();
    if (parsed.ownerId && uid && parsed.ownerId !== uid) return false;
    portalState.adminData = parsed.data;
    const savedAtMs = Number(parsed.savedAt || 0);
    // Only treat fast cache as fresh enough to throttle sync if BOTH users AND materials are present, and cap freshness at 60s
    const hasCoreArrays = Array.isArray(parsed.data.users) && parsed.data.users.length > 0 && Array.isArray(parsed.data.materials) && parsed.data.materials.length > 0;
    if (savedAtMs > 0 && hasCoreArrays) {
      const cappedAt = Math.min(savedAtMs, Date.now() - 120000);
      _lastAdminDataLoadedAt = Math.max(_lastAdminDataLoadedAt, cappedAt);
      _hasLoadedAdminDataOnce = true;
    }
    if (Array.isArray(parsed.data.materials) && parsed.data.materials.length > 0 && (!Array.isArray(portalState.materialsData) || portalState.materialsData.length === 0)) {
      portalState.materialsData = parsed.data.materials;
    }
    if (Array.isArray(parsed.data.subtabs) && parsed.data.subtabs.length > 0 && (!Array.isArray(portalState.subtabsData) || portalState.subtabsData.length === 0)) {
      portalState.subtabsData = parsed.data.subtabs;
    }
    return true;
  } catch (_e) {
    return false;
  }
}

let _adminFastCacheTimer = null;

function saveAdminDataToFastCache(dataObj) {
  if (!dataObj || typeof dataObj !== 'object') return;
  if (_adminFastCacheTimer) clearTimeout(_adminFastCacheTimer);
  const dataRef = dataObj;
  // Defer compact sanitized Admin cache serialization to idle so data loads never freeze the main thread
  _adminFastCacheTimer = setTimeout(() => {
    _adminFastCacheTimer = null;
    const flush = () => {
      try {
        const uid = String(portalState.currentUser?.userId || portalState.currentUser?.UserID || '').trim().toLowerCase();
        const compactMaterials = Array.isArray(dataRef.materials)
          ? dataRef.materials.slice(0, 400).map(sanitizeMaterialForStorage).filter(Boolean)
          : [];
        const compactSnap = {
          ...dataRef,
          users: Array.isArray(dataRef.users) ? dataRef.users.slice(0, 400) : [],
          materials: compactMaterials,
          logs: Array.isArray(dataRef.logs) ? dataRef.logs.slice(0, 100) : [],
          history: Array.isArray(dataRef.history) ? dataRef.history.slice(0, 100) : [],
          feedback: Array.isArray(dataRef.feedback) ? dataRef.feedback.slice(0, 100) : [],
          feeLedger: Array.isArray(dataRef.feeLedger) ? dataRef.feeLedger.slice(0, 100) : []
        };
        const serialized = JSON.stringify({ savedAt: Date.now(), ownerId: uid, data: compactSnap }, sanitizeFastCacheValue);
        if (serialized.length <= 550000) {
          localStorage.setItem(ADMIN_FAST_CACHE_KEY, serialized);
        }
      } catch (_e) {}
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(flush, { timeout: 2000 });
    } else {
      flush();
    }
  }, 450);
}

export function invalidateAdminCachesAndCooldowns(_action = '') {
  _lastAdminDataLoadedAt = 0;
  if (_adminFastCacheTimer) {
    clearTimeout(_adminFastCacheTimer);
    _adminFastCacheTimer = null;
  }
  try { localStorage.removeItem(ADMIN_FAST_CACHE_KEY); } catch (_e) {}
  try { _adminOutlineRequestsLastFetchedAt = 0; } catch (_e) {}
  try { if (typeof window._rpAdminBooksInvalidate === 'function') window._rpAdminBooksInvalidate(); } catch (_e) {}
  try {
    window._rpFeeHistoryLastFetchedAtMs = 0;
    window._rpAdminStaffSecLastFetchedAt = 0;
    window._rpAdminLiveClassesLastFetchedAt = 0;
    window._lastLeaderboardFetchAtMs = 0;
  } catch (_e) {}
}
if (typeof window !== 'undefined') {
  window.invalidateAdminCachesAndCooldowns = invalidateAdminCachesAndCooldowns;
}

export async function loadAdminData(silentOrForce = false, options = {}) {
  const __adminRole = String((portalState.currentUser && (portalState.currentUser.role || portalState.currentUser.Role)) || '').toLowerCase().trim();
  if (!portalState.currentUser || (__adminRole !== 'admin' && __adminRole !== 'superadmin')) {
    return { success: false, skipped: true };
  }
  if (typeof window.hasActivePortalSession === 'function' && !window.hasActivePortalSession(portalState.currentUser)) {
    return { success: false, skipped: true, sessionInvalid: true, message: 'Session expired. Please sign in again.' };
  }
  const forceFresh = Boolean(options && options.forceFresh === true);
  const isSilentCheck = silentOrForce === true && !forceFresh;
  // Seed immediately from fast local cache and already-loaded globalData so Admin paints in 0ms
  const hydratedNow = hydrateAdminDataFromFastCache();
  seedAdminDataFromGlobalDataIfEmpty();
  if (hydratedNow && !window._rpAdminFastPaintedOnce && portalState.activeTab === 'admin' && document.getElementById('admin-main-subtab-bar')) {
    window._rpAdminFastPaintedOnce = true;
    const activeSubBtn0 = document.querySelector('#admin-main-subtab-bar .subtab-btn.active');
    const activeSubKey0 = activeSubBtn0?.getAttribute('data-admin-subtab') || 'content';
    requestAnimationFrame(() => {
      if (portalState.activeTab !== 'admin') return;
      try {
        if (activeSubKey0 === 'content') {
          populateAdminSubtabsDropdown();
          renderAdminMaterialsTable();
        } else {
          triggerAdminRenderer(activeSubKey0);
        }
      } catch (_pErr) {}
    });
  }
  if (_inFlightAdminDataPromise && !forceFresh) return _inFlightAdminDataPromise;
  // Once loaded (or hydrated from recent fast cache), keep Admin data across tab switches & reloads (3 min normal / 5 min low-data)
  const _isLowDataAdm = (() => {
    try {
      const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
      if (!conn) return false;
      const eff = String(conn.effectiveType || '').toLowerCase();
      return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
    } catch (_cErr) {
      return false;
    }
  })();
  const adminCooldownMs = _isLowDataAdm ? 300000 : 180000;
  if (isSilentCheck && _hasLoadedAdminDataOnce && _lastAdminDataLoadedAt > 0 && (Date.now() - _lastAdminDataLoadedAt) < adminCooldownMs) {
    return { success: true, cached: true };
  }
  // Never block the entire screen with a fullscreen loader for Admin reads — use the sleek inline sync pill instead
  window._isLoadingAdminData = true;
  if (forceFresh) setAdminDataErrorBanner(false);
  setAdminLiveSyncIndicator(true, forceFresh ? 'Refreshing latest data…' : 'Syncing live data…');
  const thisPromise = (async () => {
    try {
      const reqPayload = forceFresh ? { forceFresh: true } : {};
      const res = await apiCall('getAdminData', reqPayload, true);
      if (_inFlightAdminDataPromise === thisPromise) {
        window._isLoadingAdminData = false;
      }
      if (res && res.success) {
        setAdminDataErrorBanner(false);
        _lastAdminDataLoadedAt = Date.now();
        _hasLoadedAdminDataOnce = true;
        window._rpAdminDataLoadedOnce = true;
        try { setTimeout(() => refreshFreeHostQuotaBar(false), 150); } catch (_qAutoErr) {}
        const prevAdminData = (portalState.adminData && typeof portalState.adminData === 'object') ? portalState.adminData : {};
        const existingLocalLogs = Array.isArray(prevAdminData.logs) ? prevAdminData.logs : [];
        // Preserve already-hydrated lazy subtab slices (e.g., books, bookOrders) when refreshing core Admin data
        portalState.adminData = {
          ...res,
          ...(Array.isArray(prevAdminData.books) && !Array.isArray(res.books) ? { books: prevAdminData.books } : {}),
          ...(Array.isArray(prevAdminData.bookOrders) && !Array.isArray(res.bookOrders) ? { bookOrders: prevAdminData.bookOrders } : {}),
          ...(Array.isArray(prevAdminData.bookCoupons) && !Array.isArray(res.bookCoupons) ? { bookCoupons: prevAdminData.bookCoupons } : {})
        };
    if (!Array.isArray(portalState.adminData.users)) portalState.adminData.users = [];
    portalState.adminData.users = portalState.adminData.users.map((u) => {
      if (u && u._rpNorm === true) return u;
      const n = normalizeUserRecord(u);
      if (n && typeof n === 'object') n._rpNorm = true;
      return n;
    });
    window._rpLastAdminBatchSig = '';
    if (!Array.isArray(portalState.adminData.logs)) portalState.adminData.logs = [];
    // O(N+M) log merge using a Set of valid non-empty LogIDs (prevents undefined/stale duplicates)
    if (existingLocalLogs.length > 0) {
      const seenLogIds = new Set();
      for (let li = 0; li < portalState.adminData.logs.length; li++) {
        const rid = String(portalState.adminData.logs[li]?.LogID || '').trim();
        if (rid) seenLogIds.add(rid);
      }
      const extraLocalLogs = [];
      for (let li = 0; li < existingLocalLogs.length && extraLocalLogs.length < 25; li++) {
        const ll = existingLocalLogs[li];
        const lid = String(ll?.LogID || '').trim();
        if (!lid || seenLogIds.has(lid)) continue;
        seenLogIds.add(lid);
        extraLocalLogs.push(ll);
      }
      if (extraLocalLogs.length > 0) {
        portalState.adminData.logs = [...extraLocalLogs, ...portalState.adminData.logs];
      }
    }

    if (typeof syncServerLogsToAdminNotifications === 'function') {
      syncServerLogsToAdminNotifications(portalState.adminData.logs);
    }

    const violationElem = document.getElementById('admin-violation-count');
    if (violationElem) violationElem.innerText = res.violationCount || 0;
    
    if (res.evaluationRulesMap && typeof res.evaluationRulesMap === 'object') {
      portalState.allEvaluationRules = { ...res.evaluationRulesMap };
      if (typeof window.purgeFakeInjectedRules === 'function') window.purgeFakeInjectedRules();
      window.allEvaluationRules = portalState.allEvaluationRules;
      try {
        const serializedEvalRules = JSON.stringify(portalState.allEvaluationRules);
        if (localStorage.getItem('steno_all_eval_rules') !== serializedEvalRules) {
          localStorage.setItem('steno_all_eval_rules', serializedEvalRules);
        }
        if (localStorage.getItem('rp_eval_rules_cache_v1') !== serializedEvalRules) {
          localStorage.setItem('rp_eval_rules_cache_v1', serializedEvalRules);
        }
      } catch (_lsErr) {}
    }

    if (Array.isArray(res.materials)) {
      const incomingMats = res.materials.map(normalizeMaterialRecord);
      const mergedById = new Map();
      const recentOptimisticLocals = (portalState.materialsData || []).filter(m =>
        m && m.ID && m._uploadTimestamp && (Date.now() - Number(m._uploadTimestamp) < 20000)
      );
      [...recentOptimisticLocals, ...incomingMats].forEach(m => {
        if (m && m.ID) mergedById.set(String(m.ID), m);
      });
      res.materials = Array.from(mergedById.values());
      portalState.materialsData = res.materials;
      if (portalState.globalData) portalState.globalData.materials = res.materials;
    }
    if (Array.isArray(res.subtabs)) {
      res.subtabs = res.subtabs.map(normalizeSubtabRecord);
      portalState.subtabsData = res.subtabs;
      if (portalState.globalData) portalState.globalData.subtabs = res.subtabs;
    }
    if (Array.isArray(res.materials) && res.materials.length > 0 && typeof window.markAllMaterialTabsLoadedFromSnapshot === 'function') {
      try {
        window.markAllMaterialTabsLoadedFromSnapshot(portalState.materialsData, portalState.subtabsData);
      } catch (_mkAdmErr) {}
    }
    if (res.maintenance && typeof res.maintenance === 'object') {
      saveMaintenanceConfigToStorage(res.maintenance, false);
    }
    if (res.dashboardCustomBanner && typeof res.dashboardCustomBanner === 'object') {
      saveDashboardCustomBannerConfig(res.dashboardCustomBanner);
    }
    if (Array.isArray(res.dateSpecificBanners)) {
      const dbMap = {};
      res.dateSpecificBanners.forEach(b => {
        if (b && b.date) dbMap[b.date] = b;
      });
      saveDateSpecificBannersMap(dbMap, false);
    }
    if (Array.isArray(res.scheduledLiveTests)) {
      saveScheduledLiveTestsList(res.scheduledLiveTests, false);
    }
    if (Array.isArray(res.catalogBatches)) {
      const catCi = new Map();
      res.catalogBatches.forEach(b => {
        const clean = String(b || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
        const low = clean.toLowerCase();
        if (low && low !== '-' && low !== 'all' && low !== 'all_batches' && low !== 'general batch' && low !== 'free tier' && low !== 'rp-trail' && !catCi.has(low)) {
          catCi.set(low, clean);
        }
      });
      const cleanedCatalog = Array.from(catCi.values());
      portalState.adminData.catalogBatches = cleanedCatalog;
      if (portalState.globalData) {
        portalState.globalData.catalogBatches = cleanedCatalog;
        portalState.globalData.instituteBatches = cleanedCatalog;
      }
      try { localStorage.setItem(INSTITUTE_BATCHES_STORAGE_KEY, JSON.stringify(cleanedCatalog)); } catch (_cbErr) {}
    }
    if (Array.isArray(res.instituteBatches)) {
      const batchMapCi = new Map();
      res.instituteBatches.forEach(b => {
        const clean = String(b || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
        const low = clean.toLowerCase();
        if (low && low !== '-' && low !== 'all' && low !== 'all_batches' && low !== 'general batch' && low !== 'free tier' && low !== 'rp-trail' && !batchMapCi.has(low)) {
          batchMapCi.set(low, clean);
        }
      });
      const cleanedAdminBatches = Array.from(batchMapCi.values());
      const curRoleAdm = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const curPermsAdm = String(res.callerAdminPermissions || portalState.currentUser?.adminPermissions || portalState.currentUser?.AdminPermissions || '').trim();
      const isRestrictedCaller = curRoleAdm === 'admin' && curPermsAdm && curPermsAdm.toUpperCase() !== 'ALL' && /;(BATCHES|MAT_BATCHES|MAT_BLOCKED)=/i.test(curPermsAdm);
      portalState.adminData.instituteBatches = cleanedAdminBatches;
      if (!isRestrictedCaller) {
        saveInstituteBatchesList(cleanedAdminBatches, false);
      }
    }
    if (Array.isArray(res.users)) {
      try {
        const isSuperAdminCaller = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() === 'superadmin';
        // Preserve existing batch map entries for restricted Admins so scoped responses never wipe other batches
        const freshBatchMap = (!isSuperAdminCaller && typeof getUserBatchAssignmentsMap === 'function')
          ? { ...(getUserBatchAssignmentsMap() || {}) }
          : {};
        res.users.forEach(u => {
          const uid = String((u && (u.UserID || u.userId)) || '').trim();
          const rawB = u && (u.Batch || u.batch);
          if (uid && rawB && String(rawB).trim() !== '-') {
            freshBatchMap[uid] = ensureFreeBatchIncluded(parseBatchListValue(rawB));
          }
        });
        saveUserBatchAssignmentsMap(freshBatchMap);
      } catch (_syncBMapErr) {}
    }
    if (res.batchMonitorsMap && typeof res.batchMonitorsMap === 'object') {
      portalState.adminData.batchMonitorsMap = res.batchMonitorsMap;
      if (portalState.globalData) portalState.globalData.batchMonitorsMap = res.batchMonitorsMap;
      saveBatchMonitorsMap(res.batchMonitorsMap);
    }
    if (res.batchMetaMap && typeof res.batchMetaMap === 'object') {
      window.rpBatchMetaMap = { ...res.batchMetaMap };
      portalState.adminData.batchMetaMap = window.rpBatchMetaMap;
      if (portalState.globalData) portalState.globalData.batchMetaMap = window.rpBatchMetaMap;
      if (typeof window.saveBatchValidityMap === 'function') {
        const nextVMap = {};
        if (res.batchValidityMap && typeof res.batchValidityMap === 'object') {
          Object.keys(res.batchValidityMap).forEach((k) => { if (res.batchValidityMap[k]) nextVMap[k] = res.batchValidityMap[k]; });
        } else {
          Object.keys(res.batchMetaMap).forEach((k) => { if (res.batchMetaMap[k]?.validityDate) nextVMap[k] = res.batchMetaMap[k].validityDate; });
        }
        window.saveBatchValidityMap(nextVMap, false);
      }
    }
    if (res.feeConfig && typeof res.feeConfig === 'object') {
      portalState.adminData.feeConfig = res.feeConfig;
      if (portalState.globalData) portalState.globalData.feeConfig = res.feeConfig;
    }
    if (Array.isArray(res.feeLedger)) {
      portalState.adminData.feeLedger = typeof window.mergeAllManualZeroInvoices === 'function'
        ? window.mergeAllManualZeroInvoices(res.feeLedger)
        : res.feeLedger;
    }
    if (res.contentAutoDeletePolicy && typeof res.contentAutoDeletePolicy === 'object') {
      portalState.adminData.contentAutoDeletePolicy = res.contentAutoDeletePolicy;
      ['admin-autodelete-enable-chk', 'admin-autodelete-days-input', 'admin-autodelete-type-select', 'admin-autodelete-expired-chk', 'admin-autodelete-time-input'].forEach((elId) => {
        const el = document.getElementById(elId);
        if (el) delete el.dataset.userTouched;
      });
    }
    if (typeof window.hydrateAdminAutoSendSchedulesFromServer === 'function') {
      try { window.hydrateAdminAutoSendSchedulesFromServer(res); } catch (_schedErr) {}
    }
    if (res.telegramConfig && typeof res.telegramConfig === 'object' && typeof window.hydrateTelegramConfigFromServer === 'function') {
      try { window.hydrateTelegramConfigFromServer(res.telegramConfig); } catch (e) {}
    } else if (typeof window.renderSavedTelegramConfigSummary === 'function') {
      try { window.renderSavedTelegramConfigSummary(); } catch (e) {}
    }
    if (typeof hydrateAdminOpsPrefsFromCloud === 'function') {
      const _runHydrateOps = () => {
        try { hydrateAdminOpsPrefsFromCloud(); } catch (_hErr) {}
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(_runHydrateOps, { timeout: 1800 });
      } else {
        setTimeout(_runHydrateOps, 1000);
      }
    }
    if (res.callerAdminPermissions && portalState.currentUser && String(portalState.currentUser.role || '').toLowerCase() === 'admin') {
      const freshPerms = String(res.callerAdminPermissions).trim();
      if (freshPerms && String(portalState.currentUser.adminPermissions || '') !== freshPerms) {
        portalState.currentUser.adminPermissions = freshPerms;
        portalState.currentUser.AdminPermissions = freshPerms;
        if (typeof window.persistPortalUser === 'function') {
          try { window.persistPortalUser(portalState.currentUser); } catch (_puErr) {}
        }
      }
    }
    // Paint active Admin subtab FIRST so the user sees fresh data immediately without waiting on localStorage serialization
    if (portalState.activeTab === 'admin') {
      applyAdminTabPermissions();
      if (typeof populateAllBatchSelectDropdowns === 'function') {
        try { populateAllBatchSelectDropdowns(true); } catch (_pbErr) {}
      }
      const activeSubBtn = document.querySelector('#admin-main-subtab-bar .subtab-btn.active');
      const activeSubKey = (activeSubBtn && activeSubBtn.style.display !== 'none') ? activeSubBtn.getAttribute('data-admin-subtab') : '';
      requestAnimationFrame(() => {
        if (portalState.activeTab !== 'admin') return;
        if (!activeSubKey) return;
        try {
          if (activeSubKey === 'content') {
            populateAdminSubtabsDropdown();
            hydrateAdminAutoDeletePolicyUI();
            populateAdminMaterialsBulkEditControls();
            renderAdminMaterialsTable();
          } else {
            triggerAdminRenderer(activeSubKey, true);
          }
        } catch (e) {}
      });
    }
    if (typeof window.__rpSyncAdminEnhancements === 'function') {
      try { window.__rpSyncAdminEnhancements(); } catch (_aeErr) {}
    }

    const _persistAdminCachesIdle = () => {
      try { saveFastPortalCache(); } catch (_fcErr) {}
      try { saveAdminDataToFastCache(portalState.adminData); } catch (_acErr) {}
      try { scheduleAdminSubtabsBackgroundPreload(); } catch (_apErr) {}
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(_persistAdminCachesIdle, { timeout: 1500 });
    } else {
      setTimeout(_persistAdminCachesIdle, 120);
    }
    } else if (!res || !res.aborted) {
      const errMsg = (res && res.timedOut)
        ? 'Connection is slow right now — Admin sync timed out. Tap Retry Sync to try again.'
        : ((res && res.message) ? String(res.message) : 'Unable to sync latest Admin data. Check your internet connection and tap Retry Sync.');
      if (!isSilentCheck || !_hasLoadedAdminDataOnce || portalState.activeTab === 'admin') {
        setAdminDataErrorBanner(true, errMsg);
      }
    }
    return res;
  } catch (err) {
    const errMsg = (err && err.message) ? `Unable to sync Admin data: ${err.message}` : 'Unable to sync latest Admin data. Check your internet connection and tap Retry Sync.';
    if (!isSilentCheck || !_hasLoadedAdminDataOnce || portalState.activeTab === 'admin') {
      setAdminDataErrorBanner(true, errMsg);
    }
    return { success: false, message: errMsg };
  } finally {
    if (_inFlightAdminDataPromise === thisPromise) {
      window._isLoadingAdminData = false;
      _inFlightAdminDataPromise = null;
      setAdminLiveSyncIndicator(false);
    }
  }
  })();
  _inFlightAdminDataPromise = thisPromise;
  return thisPromise;
}

const ADMIN_UPLOAD_PERMS_MAP_KEY = 'rp_admin_upload_perms_map_v1';
let _adminOpsPrefsSyncTimer = null;
let _adminOpsPrefsPending = {};
let _hasHydratedAdminOpsPrefs = false;

export function scheduleAdminOpsPrefsCloudSync(partialPrefs = {}) {
  try {
    const role = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase();
    if (role !== 'admin' && role !== 'superadmin') return;
    if (!partialPrefs || typeof partialPrefs !== 'object') return;
    _adminOpsPrefsPending = { ..._adminOpsPrefsPending, ...partialPrefs };
    if (_adminOpsPrefsSyncTimer) clearTimeout(_adminOpsPrefsSyncTimer);
    _adminOpsPrefsSyncTimer = setTimeout(() => {
      const prefsToSend = _adminOpsPrefsPending;
      _adminOpsPrefsPending = {};
      _adminOpsPrefsSyncTimer = null;
      try {
        if (JSON.stringify(prefsToSend).length <= 44000) {
          apiCall('saveAdminSuitePrefs', { prefs: prefsToSend }, true)
            .then((res) => {
              if (res && res.success === false) {
                console.warn('Admin preferences sync rejected:', res.message || res);
                if (typeof showToast === 'function') showToast(`⚠️ Settings updated locally, but cloud sync failed${res.message ? ': ' + res.message : '.'}`, 'warning');
              }
            })
            .catch((err) => {
              console.warn('Admin preferences sync error:', err);
              if (typeof showToast === 'function') showToast('⚠️ Settings updated locally, but cloud sync failed. Please check your connection.', 'warning');
            });
        }
      } catch (_e) {}
    }, 900);
  } catch (_e) {}
}
if (typeof window !== 'undefined') {
  window.scheduleAdminOpsPrefsCloudSync = scheduleAdminOpsPrefsCloudSync;
}

export async function hydrateAdminOpsPrefsFromCloud(force = false) {
  if (_hasHydratedAdminOpsPrefs && !force) return;
  const role = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase();
  if (role !== 'admin' && role !== 'superadmin') return;
  _hasHydratedAdminOpsPrefs = true;
  try {
    const res = await apiCall('getAdminSuitePrefs', {}, true);
    if (!res || !res.success || !res.prefs || typeof res.prefs !== 'object') return;
    const p = res.prefs;
    if (p.rp_admin_upload_perms_map_v1 && typeof p.rp_admin_upload_perms_map_v1 === 'object') {
      const localMap = getSavedAdminUploadPermsMap();
      const mergedMap = { ...p.rp_admin_upload_perms_map_v1, ...localMap };
      localStorage.setItem(ADMIN_UPLOAD_PERMS_MAP_KEY, JSON.stringify(mergedMap));
    }
    if (Array.isArray(p.rp_manual_zero_invoices_v1) && p.rp_manual_zero_invoices_v1.length > 0) {
      let localInv = [];
      try { localInv = JSON.parse(localStorage.getItem('rp_manual_zero_invoices_v1') || '[]'); } catch (_e) { localInv = []; }
      if (!Array.isArray(localInv)) localInv = [];
      const seen = new Set();
      const mergedInv = [];
      [...localInv, ...p.rp_manual_zero_invoices_v1].forEach((row) => {
        if (!row || typeof row !== 'object') return;
        const key = String(row.ReceiptNo || row.ReceiptID || `${row.UserID || ''}|${row.Batch || ''}|${String(row.Timestamp || '').slice(0, 10)}`).trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        mergedInv.push(row);
      });
      localStorage.setItem('rp_manual_zero_invoices_v1', JSON.stringify(mergedInv.slice(0, 500)));
    }
    if (p.rp_coupon_usage_counts_v1 && typeof p.rp_coupon_usage_counts_v1 === 'object') {
      let localCpn = {};
      try { localCpn = JSON.parse(localStorage.getItem('rp_coupon_usage_counts_v1') || '{}'); } catch (_e) { localCpn = {}; }
      const mergedCpn = { ...p.rp_coupon_usage_counts_v1 };
      Object.entries(localCpn && typeof localCpn === 'object' ? localCpn : {}).forEach(([k, v]) => {
        mergedCpn[k] = Math.max(Number(mergedCpn[k] || 0) || 0, Number(v || 0) || 0);
      });
      localStorage.setItem('rp_coupon_usage_counts_v1', JSON.stringify(mergedCpn));
    }
  } catch (_e) {}
}

export function getSavedAdminUploadPermsMap() {
  try {
    const raw = localStorage.getItem(ADMIN_UPLOAD_PERMS_MAP_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) {
    return {};
  }
}

export function saveAdminUploadPermsForUser(userId, encodedAdminPerms, uploadTypes = 'ALL', uploadBatches = 'ALL') {
  try {
    if (!userId) return;
    const map = getSavedAdminUploadPermsMap();
    map[String(userId).trim()] = {
      encoded: String(encodedAdminPerms || 'ALL'),
      uploadTypes: uploadTypes,
      uploadBatches: uploadBatches,
      updatedAt: Date.now()
    };
    localStorage.setItem(ADMIN_UPLOAD_PERMS_MAP_KEY, JSON.stringify(map));
    scheduleAdminOpsPrefsCloudSync({ rp_admin_upload_perms_map_v1: map });
  } catch (e) {}
}

export function getEffectiveAdminRawPermissionsString(userObj = null) {
  const u = userObj || portalState.currentUser;
  if (!u) return 'ALL';
  const uid = String(u.userId || u.UserID || '').trim();
  const baseRaw = String(u.adminPermissions ?? u.AdminPermissions ?? '').trim();
  const hasExplicitUploadScope = /;(TYPES|BATCHES|MAT_FREE|MAT_MEMBER|MAT_MEMBER_SECS|MAT_BATCHES|MAT_BLOCKED|DUTY_UPLOAD_STAFF|DUTY_MONITOR_COPY|REQUIRE_DRAFT_APPROVAL|ALLOW_STUDENT_PII|DUTY_FREE_ACCESS|DUTY_PAUSED)=/i.test(baseRaw) || /^(DUTY_UPLOAD_STAFF|DUTY_MONITOR_COPY|REQUIRE_DRAFT_APPROVAL|ALLOW_STUDENT_PII|DUTY_FREE_ACCESS|DUTY_PAUSED)=/i.test(baseRaw);
  if (hasExplicitUploadScope) return baseRaw;

  // Merge explicit separate fields if backend returns them
  const explicitTypes = u.adminUploadTypes ?? u.AdminUploadTypes;
  const explicitBatches = u.adminUploadBatches ?? u.AdminUploadBatches;
  if (explicitTypes || explicitBatches) {
    const parsedBase = parseAdminPermissionConfig(baseRaw || 'ALL');
    const preservedDuty = serializeDutyGovernanceFlags(parseDutyGovernanceFlags(baseRaw));
    const typesVal = (!explicitTypes || String(explicitTypes).toUpperCase() === 'ALL')
      ? 'ALL'
      : String(explicitTypes).split(',').map(s => s.trim()).filter(Boolean);
    const batchesVal = (!explicitBatches || String(explicitBatches).toUpperCase() === 'ALL')
      ? 'ALL'
      : String(explicitBatches).split(',').map(s => s.trim()).filter(Boolean);
    return encodeAdminPermissionConfig(parsedBase.subtabs, typesVal, batchesVal, {
      matAllowFree: parsedBase.matAllowFree,
      matAllowMember: parsedBase.matAllowMember,
      matMemberSections: parsedBase.matMemberSections,
      matBatches: parsedBase.matBatches,
      matBlockedBatches: parsedBase.matBlockedBatches
    }, preservedDuty);
  }

  // Fallback to locally stored Superadmin granular upload scope only when server permissions are absent
  if (!baseRaw && uid) {
    const map = getSavedAdminUploadPermsMap();
    const saved = map[uid];
    if (saved && saved.encoded) {
      return saved.encoded;
    }
  }
  return baseRaw || 'ALL';
}

export function getAllowedAdminUploadTypesForCurrentUser() {
  if (!portalState.currentUser) return [];
  const role = String(portalState.currentUser.role || '').toLowerCase();
  if (role === 'superadmin') return 'ALL';
  if (role !== 'admin') return [];
  const parsed = parseAdminPermissionConfig(getEffectiveAdminRawPermissionsString(portalState.currentUser));
  return parsed.uploadTypes;
}

export function getAllowedAdminUploadBatchesForCurrentUser() {
  if (!portalState.currentUser) return [];
  const role = String(portalState.currentUser.role || '').toLowerCase();
  if (role === 'superadmin') return 'ALL';
  if (role !== 'admin') return [];
  const parsed = parseAdminPermissionConfig(getEffectiveAdminRawPermissionsString(portalState.currentUser));
  return parsed.uploadBatches;
}

export function getAllowedAdminSubtabsForCurrentUser() {
  if (!portalState.currentUser) return [];
  const role = String(portalState.currentUser.role || '').toLowerCase();
  const allTabs = ['batch-discussion', 'content', 'livetests', 'books', 'users', 'fees', 'attendance-matrix', 'outline-replies', 'logs', 'subtabs', 'evaluation', 'banner', 'leaderboard', 'feedback-admin', 'scheduled-alerts', 'enterprise-ops', 'power-suite'];
  if (role === 'superadmin') return allTabs;
  if (role !== 'admin') return [];

  const parsedCfg = parseAdminPermissionConfig(getEffectiveAdminRawPermissionsString(portalState.currentUser));
  if (parsedCfg.subtabs === 'ALL') return allTabs;
  return [...parsedCfg.subtabs];
}

export function applyAdminUploadScopeRestrictions() {
  if (!portalState.currentUser) return;
  const role = String(portalState.currentUser.role || '').toLowerCase();
  const typeSelect = document.getElementById('adm-upload-type');
  const noticeEl = document.getElementById('admin-upload-scope-notice');
  const submitBtn = document.getElementById('adm-upload-submit-btn');

  const allowedTypes = getAllowedAdminUploadTypesForCurrentUser();
  const allowedBatches = getAllowedAdminUploadBatchesForCurrentUser();
  const uploadGridEl = document.getElementById('adm-upload-batches-checkbox-grid');
  if (uploadGridEl && typeof populateAllBatchSelectDropdowns === 'function') {
    const curUploadSig = JSON.stringify(allowedBatches);
    if (!uploadGridEl.children.length || uploadGridEl.dataset.rpUploadScopeSig !== curUploadSig) {
      try { populateAllBatchSelectDropdowns(true); } catch (_rePopErr) {}
    }
  }

  if (typeSelect) {
    let firstAllowedVal = '';
    let currentAllowed = false;
    Array.from(typeSelect.options).forEach(opt => {
      const optNorm = normalizeUploadMaterialTypeKey(opt.value);
      const isPermitted = role === 'superadmin' || allowedTypes === 'ALL' || (Array.isArray(allowedTypes) && allowedTypes.includes(optNorm));
      opt.disabled = !isPermitted;
      opt.hidden = !isPermitted;
      opt.style.display = isPermitted ? '' : 'none';
      if (isPermitted) {
        if (!firstAllowedVal) firstAllowedVal = opt.value;
        if (opt.value === typeSelect.value) currentAllowed = true;
      }
    });
    if (!currentAllowed && firstAllowedVal) {
      typeSelect.value = firstAllowedVal;
    }
  }

  const noTypeAccess = role === 'admin' && Array.isArray(allowedTypes) && allowedTypes.length === 0;
  const noBatchAccess = role === 'admin' && Array.isArray(allowedBatches) && allowedBatches.length === 0;
  if (submitBtn) {
    submitBtn.disabled = Boolean(noTypeAccess || noBatchAccess);
  }

  if (noticeEl) {
    if (role === 'admin' && (allowedTypes !== 'ALL' || allowedBatches !== 'ALL')) {
      const typesLabel = allowedTypes === 'ALL'
        ? 'All Material Types'
        : (allowedTypes.length > 0 ? allowedTypes.map(t => t.toUpperCase()).join(', ') : 'None');
      const batchesLabel = allowedBatches === 'ALL'
        ? 'All Batches'
        : (allowedBatches.length > 0 ? allowedBatches.join(', ') : 'None');
      noticeEl.style.display = 'block';
      noticeEl.innerHTML = `<i class="fa-solid fa-user-lock" style="color: var(--primary);"></i> <strong>Upload Scope (Assigned by Superadmin):</strong> Material Types: <code>${escapeHtml(typesLabel)}</code> &bull; Batches: <code>${escapeHtml(batchesLabel)}</code>`;
    } else {
      noticeEl.style.display = 'none';
      noticeEl.innerHTML = '';
    }
  }
  const isSuperNow = role === 'superadmin';
  const adDaysEl = document.getElementById('adm-upload-autodelete-days');
  const adAtEl = document.getElementById('adm-upload-autodelete-at');
  if (adDaysEl) {
    adDaysEl.disabled = !isSuperNow;
    const adWrap = adDaysEl.closest('.form-group');
    if (adWrap) adWrap.style.display = isSuperNow ? '' : 'none';
  }
  if (adAtEl) {
    adAtEl.disabled = !isSuperNow;
    const adAtWrap = adAtEl.closest('.form-group');
    if (adAtWrap) adAtWrap.style.display = isSuperNow ? '' : 'none';
  }
  const toggleDelToolsBtn = document.getElementById('btn-toggle-admin-delete-tools');
  const delToolsDrawer = document.getElementById('admin-delete-materials-tools-drawer');
  const bulkDelBtn = document.getElementById('admin-mat-bulk-delete-btn');
  if (toggleDelToolsBtn) toggleDelToolsBtn.style.display = isSuperNow ? 'inline-flex' : 'none';
  if (!isSuperNow && delToolsDrawer) delToolsDrawer.style.display = 'none';
  if (bulkDelBtn) {
    bulkDelBtn.style.display = isSuperNow ? 'inline-flex' : 'none';
    if (!isSuperNow) bulkDelBtn.disabled = true;
  }
}

export function applyAdminTabPermissions() {
  const bar = document.getElementById('admin-main-subtab-bar') || document.getElementById('admin-subtabs-bar');
  const banner = document.getElementById('admin-role-permission-banner');
  if (!bar || !portalState.currentUser) return;

  const role = String(portalState.currentUser.role || '').toLowerCase();
  const allowed = getAllowedAdminSubtabsForCurrentUser();
  const allowedTypes = getAllowedAdminUploadTypesForCurrentUser();
  const allowedBatches = getAllowedAdminUploadBatchesForCurrentUser();

  const uploadScopeSuffix = role === 'admin' && (allowedTypes !== 'ALL' || allowedBatches !== 'ALL')
    ? ` &bull; Upload scope: ${escapeHtml(allowedTypes === 'ALL' ? 'All types' : (allowedTypes.join(', ') || 'None'))} / ${escapeHtml(allowedBatches === 'ALL' ? 'All batches' : (allowedBatches.join(', ') || 'None'))}`
    : '';

  if (banner) {
    banner.style.display = 'flex';
    const badgeEl = document.getElementById('admin-current-role-badge');
    const summaryEl = document.getElementById('admin-permission-summary-text');
    if (badgeEl && summaryEl) {
      if (role === 'superadmin') {
        badgeEl.style.background = '#7c3aed';
        badgeEl.style.color = '#ffffff';
        badgeEl.innerText = '👑 OWNER';
        summaryEl.textContent = 'Full Owner Access — manage content, students, staff & settings';
      } else {
        badgeEl.style.background = '#0284c7';
        badgeEl.style.color = '#ffffff';
        badgeEl.innerText = '🛡️ STAFF';
        summaryEl.innerHTML = `Showing the ${allowed.length} tool${allowed.length === 1 ? '' : 's'} assigned to your account${uploadScopeSuffix}`;
      }
    } else if (role === 'superadmin') {
      banner.innerHTML = `<i class="fa-solid fa-crown" style="color:#f59e0b;"></i> <strong>OWNER ACCESS:</strong> Full access to every tool. Manage staff roles and duties under <strong>Students &amp; Roles</strong>.`;
    } else {
      banner.innerHTML = `<i class="fa-solid fa-user-shield"></i> <strong>STAFF ACCESS:</strong> Showing your assigned tools${uploadScopeSuffix}.`;
    }
  }
  applyAdminUploadScopeRestrictions();

  let firstAllowedTab = null;
  let firstAllowedBtn = null;
  let permittedCount = 0;
  const permittedKeys = [];
  bar.querySelectorAll('.subtab-btn').forEach(btn => {
    const tabKey = btn.getAttribute('data-admin-subtab');
    if (!tabKey) return;
    const isPermitted = allowed.includes(tabKey);
    btn.dataset.permHidden = isPermitted ? '0' : '1';
    if (!btn.getAttribute('data-admin-group')) {
      btn.setAttribute('data-admin-group', getAdminModuleGroup(tabKey));
    }
    btn.style.display = isPermitted ? 'flex' : 'none';
    if (isPermitted) {
      permittedCount++;
      permittedKeys.push(tabKey);
      if (!firstAllowedTab) {
        firstAllowedTab = tabKey;
        firstAllowedBtn = btn;
      }
    }
  });
  // Hide empty sidebar section headings automatically
  bar.querySelectorAll('.rp-admin-nav-group').forEach(grp => {
    const hasVisible = Array.from(grp.querySelectorAll('.subtab-btn')).some(b => b.dataset.permHidden !== '1');
    grp.style.display = hasVisible ? '' : 'none';
  });
  const countBadge = document.getElementById('admin-main-subtab-count');
  if (countBadge) {
    countBadge.innerText = `${permittedCount} Tool${permittedCount === 1 ? '' : 's'}`;
  }
  const quickStrip = document.getElementById('rp-admin-quick-jump-strip');
  if (quickStrip) {
    let quickVisible = 0;
    quickStrip.querySelectorAll('[data-admin-quick-subtab]').forEach(qBtn => {
      const qKey = qBtn.getAttribute('data-admin-quick-subtab') || '';
      const ok = Boolean(qKey && allowed.includes(qKey));
      qBtn.style.display = ok ? 'flex' : 'none';
      if (ok) quickVisible++;
    });
    quickStrip.style.display = quickVisible > 0 ? '' : 'none';
  }
  if (banner && role === 'admin' && permittedCount === 0) {
    const summaryEl = document.getElementById('admin-permission-summary-text');
    const hintEl = document.getElementById('admin-active-module-hint-text');
    const emptyMsg = 'No admin tools are assigned to your account yet. Ask the owner to enable the tools you need.';
    if (summaryEl) summaryEl.textContent = emptyMsg;
    if (hintEl) hintEl.textContent = emptyMsg;
  }

  // Strictly hide non-permitted admin sub-panels and owner-only cards for restricted staff
  const isOwner = role === 'superadmin';
  document.querySelectorAll('#view-admin .admin-tab-body[id^="admin-sub-"]').forEach((pane) => {
    const rawKey = pane.id.replace(/^admin-sub-/, '');
    if (!allowed.includes(rawKey)) {
      pane.style.display = 'none';
      pane.dataset.permHidden = '1';
    } else {
      delete pane.dataset.permHidden;
    }
  });
  document.querySelectorAll('#view-admin [data-superadmin-only="1"]').forEach((cardEl) => {
    cardEl.style.display = isOwner ? '' : 'none';
  });

  const activeBtn = bar.querySelector('.subtab-btn.active');
  if (permittedCount === 0) {
    document.querySelectorAll('#view-admin .admin-tab-body').forEach(b => { b.style.display = 'none'; });
    bar.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
  } else if ((!activeBtn || activeBtn.dataset.permHidden === '1') && firstAllowedTab) {
    switchAdminTab(firstAllowedTab, firstAllowedBtn);
  }
  if (typeof window.filterAdminModuleTabs === 'function') {
    window.filterAdminModuleTabs();
  }
}

window._activeAdminModuleGroup = window._activeAdminModuleGroup || 'all';

window.toggleAdminMobileNav = function(forceOpen) {
  const shell = document.getElementById('rp-admin-workspace-shell');
  const toggleBtn = document.getElementById('admin-mobile-nav-toggle');
  if (!shell) return;
  const nextOpen = (typeof forceOpen === 'boolean')
    ? forceOpen
    : !shell.classList.contains('is-mobile-nav-open');
  shell.classList.toggle('is-mobile-nav-open', nextOpen);
  if (document.body) {
    document.body.classList.toggle('rp-admin-mobile-nav-open', nextOpen);
  }
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
};

window.setAdminModuleGroupFilter = function(groupKey) {
  window._activeAdminModuleGroup = String(groupKey || 'all').trim().toLowerCase() || 'all';
  if (typeof window.filterAdminModuleTabs === 'function') {
    window.filterAdminModuleTabs();
  }
};

window.filterAdminModuleTabs = function() {
  const bar = document.getElementById('admin-main-subtab-bar');
  if (!bar) return 0;
  const searchInput = document.getElementById('admin-module-search-input');
  const clearBtn = document.getElementById('admin-module-search-clear');
  const emptyEl = document.getElementById('admin-module-empty-msg');
  const countBadge = document.getElementById('admin-main-subtab-count');
  const query = searchInput ? String(searchInput.value || '') : '';
  const activeGroup = String(window._activeAdminModuleGroup || 'all').toLowerCase();
  if (clearBtn) clearBtn.hidden = query.trim().length === 0;

  let totalPermitted = 0;
  let visibleCount = 0;
  bar.querySelectorAll('#admin-main-subtabs-track .subtab-btn[data-admin-subtab]').forEach(btn => {
    const key = btn.getAttribute('data-admin-subtab') || '';
    const isPermHidden = btn.dataset.permHidden === '1';
    if (isPermHidden) {
      btn.style.display = 'none';
      return;
    }
    totalPermitted += 1;
    const label = `${String(btn.textContent || '').trim()} ${String(btn.getAttribute('title') || '').trim()}`.trim();
    const matched = matchesAdminModuleFilter({
      subtabKey: key,
      label,
      activeGroup: query.trim() ? 'all' : activeGroup,
      query
    });
    btn.style.display = matched ? 'flex' : 'none';
    if (matched) visibleCount += 1;
  });

  bar.querySelectorAll('.rp-admin-nav-group').forEach(grp => {
    const hasVisible = Array.from(grp.querySelectorAll('.subtab-btn')).some(b => b.style.display !== 'none');
    grp.style.display = hasVisible ? '' : 'none';
  });

  if (countBadge) {
    countBadge.textContent = !query.trim()
      ? `${totalPermitted} Tool${totalPermitted === 1 ? '' : 's'}`
      : `${visibleCount} / ${totalPermitted}`;
  }
  if (emptyEl) {
    emptyEl.style.display = totalPermitted > 0 && visibleCount === 0 ? 'block' : 'none';
  }
  return visibleCount;
};

window.updateAdminSubtabsScrollButtons = function() {
  // No-op: replaced horizontal scroll strip with flat vertical sidebar
};

window.scrollAdminSubtabsBy = function() {
  // No-op: replaced horizontal scroll strip with flat vertical sidebar
};

window.initAdminSubtabsHorizontalScroll = function() {
  // No-op: replaced horizontal scroll strip with flat vertical sidebar
};

export function switchAdminTab(subTab, btn, _bypassUnsavedGuard = false) {
  const roleStr = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
  const allowed = getAllowedAdminSubtabsForCurrentUser();
  const normalizedSub = (subTab === 'feedback') ? 'feedback-admin' : subTab;
  if (roleStr !== 'superadmin' && !allowed.includes(normalizedSub) && !allowed.includes(subTab)) {
    showToast(allowed.length === 0
      ? '🚫 Access Denied: No Admin subtabs are assigned to your account yet.'
      : '🚫 Access Denied: Superadmin has not granted permission for this Admin subtab.');
    return;
  }

  let targetId = `admin-sub-${normalizedSub}`;
  if (normalizedSub === 'batch-discussion') targetId = 'admin-sub-batch-discussion';
  if (normalizedSub === 'feedback' || normalizedSub === 'feedback-admin') targetId = 'admin-sub-feedback-admin';
  if (normalizedSub === 'banner') targetId = 'admin-sub-banner';
  if (normalizedSub === 'livetests') targetId = 'admin-sub-livetests';
  if (normalizedSub === 'leaderboard') targetId = 'admin-sub-leaderboard';
  if (normalizedSub === 'content') targetId = 'admin-sub-content';
  if (normalizedSub === 'users') targetId = 'admin-sub-users';
  if (normalizedSub === 'fees') targetId = 'admin-sub-fees';
  if (normalizedSub === 'logs') targetId = 'admin-sub-logs';
  if (normalizedSub === 'subtabs') targetId = 'admin-sub-subtabs';
  if (normalizedSub === 'evaluation') targetId = 'admin-sub-evaluation';
  if (normalizedSub === 'books') targetId = 'admin-sub-books';
  if (normalizedSub === 'scheduled-alerts') targetId = 'admin-sub-scheduled-alerts';
  if (normalizedSub === 'enterprise-ops') targetId = 'admin-sub-enterprise-ops';
  if (normalizedSub === 'power-suite') targetId = 'admin-sub-power-suite';

  if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
    const activeAdminBody = Array.from(document.querySelectorAll('#view-admin .admin-tab-body')).find(
      (el) => el.style.display !== 'none' && el.id !== targetId
    );
    if (activeAdminBody) {
      const ok = window.confirmDiscardUnsavedChanges(activeAdminBody, () => {
        switchAdminTab(subTab, btn, true);
      });
      if (!ok) return;
    }
  }

  if (typeof logPortalAction === 'function') {
    const _nowTs = Date.now();
    if (window._lastAdminSubtabLogKey !== normalizedSub || (_nowTs - Number(window._lastAdminSubtabLogAt || 0)) > 2000) {
      window._lastAdminSubtabLogKey = normalizedSub;
      window._lastAdminSubtabLogAt = _nowTs;
      logPortalAction('ADMIN_SUBTAB_SWITCH', `Opened Admin Subtab: ${normalizedSub.toUpperCase()}`);
    }
  }

  document.querySelectorAll('.admin-tab-body').forEach(b => {
    b.style.display = 'none';
  });

  const targetSub = document.getElementById(targetId);
  if (targetSub) {
    targetSub.style.display = 'block';
  }

  const sidebar = document.getElementById('admin-main-subtab-bar');
  let activeTabBtn = null;
  if (sidebar) {
    sidebar.querySelectorAll('.subtab-btn').forEach(sb => sb.classList.remove('active'));
    const matchingBtn = (btn && btn.classList && btn.classList.contains('subtab-btn'))
      ? btn
      : sidebar.querySelector(`.subtab-btn[data-admin-subtab="${normalizedSub}"]`);
    if (matchingBtn) {
      matchingBtn.classList.add('active');
      activeTabBtn = matchingBtn;
    }
  }
  const quickStripActive = document.getElementById('rp-admin-quick-jump-strip');
  if (quickStripActive) {
    quickStripActive.querySelectorAll('[data-admin-quick-subtab]').forEach(qBtn => {
      qBtn.classList.toggle('is-active', qBtn.getAttribute('data-admin-quick-subtab') === normalizedSub);
    });
  }
  const ADMIN_GROUP_LABELS = {
    content: 'Content & Store',
    students: 'Students & Fees',
    comms: 'Messages & Help',
    system: 'Team & Operations'
  };
  const ADMIN_MODULE_HINTS = {
    content: 'Upload and edit dictations, typing tests, PDFs, videos, Pitman exercises, and outlines.',
    livetests: 'Schedule live contests, control start/end times, and review live exam submissions.',
    evaluation: 'Set error rules, half/full mistake weights, and scoring standards for each test category.',
    books: 'Manage e-books, printed courier books, stock, and customer delivery orders.',
    subtabs: 'Add, rename, reorder, or hide categories inside student practice pages.',
    users: 'Find students, assign multiple roles on one login, and customize exact staff duties.',
    fees: 'Approve payments, assign batches, and manage student subscription dates.',
    'attendance-matrix': 'See daily student practice attendance and streak gaps at a glance.',
    leaderboard: 'Review rankings across every test — including student, staff, and owner attempts.',
    'scheduled-alerts': 'Configure email and Telegram notifications, scheduled reports, and instant broadcasts.',
    'batch-discussion': 'Post batch notices, answer student doubts, and review uploaded shorthand copies.',
    'feedback-admin': 'Read and reply to student help desk tickets, suggestions, and issue reports.',
    'outline-replies': 'Respond to student outline requests and upload shorthand stroke references.',
    banner: 'Update dashboard announcements, promotional banners, popups, and maintenance notices.',
    logs: 'Inspect login history, security alerts, and recent admin actions.',
    'enterprise-ops': 'Onboard via CSV, review account-sharing alerts, manage live classes, and log staff shifts.',
    'power-suite': 'Check portal storage health, duplicate titles, broken links, quick replies, holidays, and trash bin.',
  };
  const activeGroupKey = activeTabBtn?.getAttribute('data-admin-group') || getAdminModuleGroup(normalizedSub);
  const activeLabel = activeTabBtn?.querySelector('.rp-atab-label')?.textContent?.trim() || normalizedSub;
  const crumbGroupEl = document.getElementById('admin-breadcrumb-group');
  const crumbActiveEl = document.getElementById('admin-breadcrumb-active');
  const mobileLabelEl = document.getElementById('admin-mobile-tool-label');
  const hintEl = document.getElementById('admin-active-module-hint-text');
  if (crumbGroupEl) crumbGroupEl.textContent = ADMIN_GROUP_LABELS[activeGroupKey] || 'Admin Tools';
  if (crumbActiveEl) crumbActiveEl.textContent = activeLabel;
  if (mobileLabelEl) mobileLabelEl.textContent = activeLabel;
  if (hintEl) {
    hintEl.textContent = ADMIN_MODULE_HINTS[normalizedSub] || 'Select a tool from the menu to manage your portal.';
  }
  if (typeof window.toggleAdminMobileNav === 'function') {
    window.toggleAdminMobileNav(false);
  }
  if (window.innerWidth < 1024 && targetSub) {
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_scErr) {}
  }

  // Paint the target Admin subtab immediately (1 frame) and defer heavy renderer work with rapid-switch cancellation
  const adminSubtabToken = (window._activeAdminSubtabToken = (window._activeAdminSubtabToken || 0) + 1);
  requestAnimationFrame(() => {
    if (window._activeAdminSubtabToken !== adminSubtabToken) return;
    triggerAdminRenderer(normalizedSub);
    if (!_hasLoadedAdminDataOnce && !window._isLoadingAdminData) {
      loadAdminData(true).then(() => {
        if (window._activeAdminSubtabToken !== adminSubtabToken) return;
        if (portalState.activeTab === 'admin') {
          triggerAdminRenderer(normalizedSub);
        }
      });
    }
  });

  try { portalHooks.emit('afterAdminTabSwitch', subTab, btn); } catch (_hk) {}
}

export function triggerAdminRenderer(subTab, isBackgroundRefresh = false) {
  if (subTab === 'batch-discussion') {
    populateAllBatchSelectDropdowns();
    if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
    if (typeof loadShorthandPadsFromServer === 'function') loadShorthandPadsFromServer('admin', false);
  }
  if (subTab === 'banner') {
    if (bannerSelectedCards.size === 0) bannerSelectedCards.add('topbanner');
    renderBannerPromoCardSelectionState();
    renderAdminBannersTable();
    renderAdminDateBannersTable();
    loadDashboardBannerIntoAdminForm();
    if (typeof loadMaintenanceSettingsIntoAdminForm === 'function') loadMaintenanceSettingsIntoAdminForm();
  }
  if (subTab === 'livetests') {
    populateLiveTestMaterialOptions();
    renderAdminLiveTestsTable();
  }
  if (subTab === 'books') {
    if (typeof window.switchAdminBooksSection === 'function') window.switchAdminBooksSection(window._adminBooksActiveSection || 'catalog');
    if (typeof window.renderAdminBooksManager === 'function') window.renderAdminBooksManager();
  }
  if (subTab === 'leaderboard') renderAdminLeaderboard();
  if (subTab === 'feedback-admin' || subTab === 'feedback') renderAdminFeedback();
  if (subTab === 'users') {
    populateAllBatchSelectDropdowns();
    renderAdminUsers();
    if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
      try { window.renderBulkAssignMultiUserChecklist(); } catch (e) {}
    }
  }
  if (subTab === 'attendance-matrix') {
    if (typeof window.renderAdminMonthlyAttendanceMatrix === 'function') window.renderAdminMonthlyAttendanceMatrix();
  }
  if (subTab === 'fees') {
    if (typeof window.renderAdminFeesManager === 'function') {
      const needsFeesFetch = !portalState.adminData?.feeConfig || !Array.isArray(portalState.adminData?.feeLedger);
      window.renderAdminFeesManager(needsFeesFetch);
    }
  }
  if (subTab === 'logs') renderAdminLogs();
  if (subTab === 'subtabs') renderAdminSubtabsTable();
  if (subTab === 'evaluation') {
    const activeEvalSubBtn = document.querySelector('.admin-evaluation-sub-btn.active');
    const activeEvalSub = activeEvalSubBtn ? (activeEvalSubBtn.getAttribute('data-sub') || 'builder') : 'builder';
    const customNameEl = document.getElementById('eval-custom-exam-name');
    const isActivelyEditingRule = Boolean(
      customNameEl && (customNameEl.dataset.editingRuleKey || (customNameEl.dataset.createNewMode === 'true' && String(customNameEl.value || '').trim()))
    );
    if (!isBackgroundRefresh) {
      populateEvalCategoryDropdown();
      if (typeof window.switchAdminInnerSubtab === 'function') {
        window.switchAdminInnerSubtab('evaluation', activeEvalSub === 'saved' ? 'saved' : 'builder', true);
      }
      if (!isActivelyEditingRule && typeof window.startNewEvaluationRuleDraft === 'function') {
        window.startNewEvaluationRuleDraft({ silent: true, skipScroll: true });
      } else if (!isActivelyEditingRule) {
        loadSelectedEvaluationRulesIntoForm();
      }
      if (typeof window.toggleAdminEvalFullParameters === 'function') {
        window.toggleAdminEvalFullParameters(true);
      }
    } else if (!isActivelyEditingRule && typeof window.handleEvalCategoryChange === 'function') {
      // Refresh dropdown rule list silently on background sync without changing active inner subtab
      window.handleEvalCategoryChange();
    }
    renderAdminEvaluationRulesTable();
    const ruleKeysCount = portalState.allEvaluationRules ? Object.keys(portalState.allEvaluationRules).length : 0;
    if (ruleKeysCount === 0 && typeof window.ensureEvaluationRulesHydrated === 'function') {
      window.ensureEvaluationRulesHydrated('').then(() => {
        if (portalState.activeTab === 'admin') {
          try {
            const curNameEl = document.getElementById('eval-custom-exam-name');
            const editingNow = Boolean(
              curNameEl && (curNameEl.dataset.editingRuleKey || (curNameEl.dataset.createNewMode === 'true' && String(curNameEl.value || '').trim()))
            );
            if (!editingNow && typeof window.handleEvalCategoryChange === 'function') {
              window.handleEvalCategoryChange();
            }
            renderAdminEvaluationRulesTable();
          } catch (_reErr) {}
        }
      }).catch(() => {});
    }
  }
  if (subTab === 'scheduled-alerts') {
    if (typeof window.populateTelegramBatchDropdowns === 'function') {
      try { window.populateTelegramBatchDropdowns(); } catch (_e) {}
    }
    if (typeof window.loadAdminTelegramChannelConfig === 'function') {
      try { window.loadAdminTelegramChannelConfig(); } catch (_e) {}
    }
    if (typeof window.syncAdminDailyReportBadgesOnly === 'function') {
      try { window.syncAdminDailyReportBadgesOnly(); } catch (_e) {}
    }
    if (typeof window.syncAdminLiveTestRankAutoSendUI === 'function') {
      try { window.syncAdminLiveTestRankAutoSendUI(); } catch (_e) {}
    }
    if (typeof window.applyRoleAlertConfigToUI === 'function') {
      try { window.applyRoleAlertConfigToUI(); } catch (_e) {}
    }
    if (typeof loadAdminSystemAutomationStatus === 'function') {
      try { loadAdminSystemAutomationStatus(true); } catch (_e) {}
    }
    if (typeof window.loadPeriodicEmailSettingsUI === 'function') {
      try { window.loadPeriodicEmailSettingsUI(); } catch (_e) {}
    }
  }
  if (subTab === 'enterprise-ops') {
    if (typeof window.renderAdminEnterpriseOpsSubtab === 'function') {
      window.renderAdminEnterpriseOpsSubtab();
    }
    if (typeof window.loadShiftHandoverNotesUI === 'function') {
      try { window.loadShiftHandoverNotesUI(); } catch (_e) {}
    }
    try { renderTeamCopyRubricChips(); } catch (_e) {}
  }
  if (subTab === 'power-suite') {
    if (typeof window.renderAdminPowerSuite === 'function') {
      window.renderAdminPowerSuite();
    }
    if (typeof window.loadSheetHealthMonitorUI === 'function') {
      try { window.loadSheetHealthMonitorUI(); } catch (_e) {}
    }
  }
  if (typeof window.refreshAllDateInputStates === 'function') {
    window.refreshAllDateInputStates();
  }
  if (subTab === 'content') {
    populateAllBatchSelectDropdowns();
    populateAdminSubtabsDropdown();
    hydrateAdminAutoDeletePolicyUI();
    renderAdminMaterialsTable();
  }
  if (subTab === 'outline-replies' && typeof window.renderAdminOutlineRepliesDesk === 'function') {
    window.renderAdminOutlineRepliesDesk(false);
  }
}

window.toggleAdminEvalFullParameters = function(forceOpen) {
  const wrap = document.getElementById('admin-eval-full-params-wrapper');
  const btn = document.getElementById('btn-admin-toggle-eval-full-params');
  const hint = document.getElementById('eval-params-collapse-hint');
  if (!wrap) return;
  const currentlyOpen = wrap.style.display !== 'none';
  const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !currentlyOpen;
  wrap.style.display = nextOpen ? 'flex' : 'none';
  if (btn) {
    btn.innerHTML = nextOpen
      ? '<i class="fa-solid fa-eye-slash"></i> Hide Full Parameters'
      : '<i class="fa-solid fa-eye"></i> Show Full Parameters';
  }
  if (hint) {
    hint.textContent = nextOpen
      ? 'Showing all evaluation parameters below.'
      : 'Full parameters collapsed — click Show Full Parameters to customize.';
  }
};

window.appendAnotherBannerLine = function(textareaId) {
  const ta = document.getElementById(textareaId);
  if (!ta) return;
  const cur = String(ta.value || '').trimEnd();
  ta.value = cur ? `${cur}\n` : '';
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  showToast('Added a new line — type the next scrolling banner message.');
};

window.rpConfirmDelete = function(titleOrOpts, message, onConfirm, extraOpts) {
  const isOptsObj = Boolean(titleOrOpts && typeof titleOrOpts === 'object');
  const opts = isOptsObj ? titleOrOpts : (extraOpts && typeof extraOpts === 'object' ? extraOpts : {});
  const title = isOptsObj ? (opts.title || 'Confirm Action') : (titleOrOpts || 'Confirm Deletion');
  const msgText = isOptsObj
    ? (opts.message || 'Are you sure you want to proceed? This action cannot be undone.')
    : (message || 'Are you sure you want to permanently delete this item? This action cannot be undone.');
  const callbackFn = isOptsObj
    ? (typeof opts.onConfirm === 'function' ? opts.onConfirm : (typeof message === 'function' ? message : null))
    : (typeof onConfirm === 'function' ? onConfirm : null);
  const confirmText = String(opts.confirmText || 'Delete').trim() || 'Delete';
  const cancelText = String(opts.cancelText || 'Cancel').trim() || 'Cancel';
  const variant = String(opts.variant || 'danger').toLowerCase().trim();
  const isPrimary = variant === 'primary' || variant === 'info' || variant === 'success';

  let overlay = document.getElementById('rp-delete-confirm-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'rp-delete-confirm-overlay';
    overlay.style.cssText = 'position:fixed; inset:0; z-index:2147483640; background:rgba(15,23,42,0.68); backdrop-filter:blur(4px); display:none; align-items:center; justify-content:center; padding:16px;';
    overlay.innerHTML = `
      <div id="rp-delete-confirm-card" class="card" role="alertdialog" aria-modal="true" style="max-width:420px; width:100%; border-radius:16px; border:1px solid rgba(239,68,68,0.4); border-top:4px solid #ef4444; padding:22px 24px; box-shadow:0 24px 54px rgba(15,23,42,0.4);">
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
          <span id="rp-delete-confirm-icon" style="width:40px; height:40px; border-radius:12px; background:rgba(239,68,68,0.12); color:#dc2626; display:inline-flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </span>
          <h4 id="rp-delete-confirm-title" style="margin:0; font-size:16px; font-weight:800; color:var(--secondary);">Confirm Deletion</h4>
        </div>
        <p id="rp-delete-confirm-msg" style="margin:0 0 18px 0; font-size:13.5px; line-height:1.55; color:var(--text-muted);"></p>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" id="rp-delete-confirm-cancel" class="btn btn-secondary btn-sm" style="padding:8px 16px; font-weight:700;">Cancel</button>
          <button type="button" id="rp-delete-confirm-ok" class="btn btn-danger btn-sm" style="padding:8px 18px; font-weight:800; background:#dc2626; color:#fff; border:none;"><i class="fa-solid fa-trash-can"></i> Delete</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  const cardEl = document.getElementById('rp-delete-confirm-card');
  const iconEl = document.getElementById('rp-delete-confirm-icon');
  const titleEl = document.getElementById('rp-delete-confirm-title');
  const msgEl = document.getElementById('rp-delete-confirm-msg');
  const cancelBtn = document.getElementById('rp-delete-confirm-cancel');
  const okBtn = document.getElementById('rp-delete-confirm-ok');

  const fmtTitleCase = (s) => (typeof window.formatAlertTitleCase === 'function' ? window.formatAlertTitleCase(s) : String(s));
  if (titleEl) titleEl.textContent = fmtTitleCase(title);
  if (msgEl) msgEl.textContent = fmtTitleCase(msgText);
  if (cancelBtn) cancelBtn.textContent = fmtTitleCase(cancelText);
  if (cardEl) {
    cardEl.style.borderColor = isPrimary ? 'rgba(37,99,235,0.4)' : 'rgba(239,68,68,0.4)';
    cardEl.style.borderTopColor = isPrimary ? '#2563eb' : '#ef4444';
  }
  if (iconEl) {
    iconEl.style.background = isPrimary ? 'rgba(37,99,235,0.12)' : 'rgba(239,68,68,0.12)';
    iconEl.style.color = isPrimary ? '#2563eb' : '#dc2626';
    iconEl.innerHTML = isPrimary ? '<i class="fa-solid fa-circle-question"></i>' : '<i class="fa-solid fa-triangle-exclamation"></i>';
  }
  if (okBtn) {
    okBtn.disabled = false;
    okBtn.style.background = isPrimary ? '#2563eb' : '#dc2626';
    okBtn.innerHTML = '';
    const ic = document.createElement('i');
    ic.className = isPrimary ? 'fa-solid fa-check' : 'fa-solid fa-trash-can';
    okBtn.appendChild(ic);
    okBtn.appendChild(document.createTextNode(' ' + confirmText));
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      if (okBtn) okBtn.disabled = true;
      overlay.style.display = 'none';
      document.removeEventListener('keydown', onEsc);
      overlay.onclick = null;
      if (cancelBtn) cancelBtn.onclick = null;
      if (okBtn) okBtn.onclick = null;
      resolve(Boolean(confirmed));
      if (confirmed && callbackFn) {
        try { callbackFn(); } catch (cbErr) { console.error('Confirm callback failed:', cbErr); }
      }
    };
    const onEsc = (e) => { if (e.key === 'Escape') finish(false); };
    document.addEventListener('keydown', onEsc);
    overlay.onclick = (e) => { if (e.target === overlay) finish(false); };
    if (cancelBtn) cancelBtn.onclick = () => finish(false);
    if (okBtn) okBtn.onclick = () => finish(true);
    overlay.style.display = 'flex';
    if (okBtn) setTimeout(() => okBtn.focus(), 20);
  });
};

export function renderAdminPerformanceDashboard() {
  if (typeof window.updateAdminTelemetryKpiStrip === 'function') {
    window.updateAdminTelemetryKpiStrip();
  }
  const dauEl = document.getElementById('adm-perf-dau-badge') || document.getElementById('adm-perf-dau-count');
  const speedEl = document.getElementById('adm-perf-speed-badge') || document.getElementById('adm-perf-avg-speed');
  const matEl = document.getElementById('adm-perf-materials-badge') || document.getElementById('adm-perf-materials-accessed');
  const dauChart = document.getElementById('admin-perf-dau-chart');
  const speedChart = document.getElementById('admin-perf-speed-chart');
  const matChart = document.getElementById('admin-perf-materials-chart');

  const rawHistAll = (portalState.adminData && Array.isArray(portalState.adminData.history) && portalState.adminData.history.length > 0)
    ? portalState.adminData.history
    : ((portalState.globalData && Array.isArray(portalState.globalData.history)) ? portalState.globalData.history : portalState.allTestHistoryList);
  const rawLogsAll = (portalState.adminData && Array.isArray(portalState.adminData.logs)) ? portalState.adminData.logs : [];
  const allUsersRaw = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
  const perfRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
  const perfAdminScope = perfRoleLow === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
  const allUsers = perfAdminScope.isRestricted
    ? allUsersRaw.filter(u => {
        const uid = String(u.UserID || u.userId || '').trim();
        const bList = typeof getUserAssignedBatchesList === 'function'
          ? getUserAssignedBatchesList(uid, u.Batch || u.batch)
          : [String(u.Batch || u.batch || 'RP-Trail')];
        return bList.some(b => isBatchAllowedForRestrictedAdmin(perfAdminScope, b));
      })
    : allUsersRaw;
  const scopedAllowedUserIds = new Set(allUsers.map(u => String(u.UserID || u.userId || '').trim()).filter(Boolean));
  const rawHist = perfAdminScope.isRestricted
    ? rawHistAll.filter(h => scopedAllowedUserIds.has(String(h?.UserID || h?.userId || '').trim()))
    : rawHistAll;
  const rawLogs = perfAdminScope.isRestricted
    ? rawLogsAll.filter(l => scopedAllowedUserIds.has(String(l?.UserID || l?.userId || '').trim()))
    : rawLogsAll;

  const allHist = rawHist;
  const allLogs = rawLogs;
  const batchFilterSel = document.getElementById('admin-analytics-batch-filter');
  const batchesSummaryEl = document.getElementById('an-kpi-batches-summary');
  const comparisonTbody = document.getElementById('admin-batch-comparison-tbody');
  if (batchFilterSel || batchesSummaryEl || comparisonTbody) {
    const userBatchLookup = {};
    const batchNamesSet = new Set(perfAdminScope.isRestricted ? [] : ['RP-Trail']);
    if (typeof getInstituteBatchesList === 'function') {
      getInstituteBatchesList().forEach(b => {
        if (b && (!perfAdminScope.isRestricted || isBatchAllowedForRestrictedAdmin(perfAdminScope, b))) {
          batchNamesSet.add(b);
        }
      });
    }
    allUsers.forEach(u => {
      const uid = String(u.UserID || u.userId || '').trim();
      const bList = typeof getUserAssignedBatchesList === 'function'
        ? getUserAssignedBatchesList(uid, u.Batch || u.batch)
        : [String(u.Batch || u.batch || 'RP-Trail')];
      userBatchLookup[uid] = bList;
      if (perfAdminScope.isRestricted) {
        bList.forEach(b => { if (b && isBatchAllowedForRestrictedAdmin(perfAdminScope, b)) batchNamesSet.add(b); });
      }
    });
    const sortedBatches = Array.from(batchNamesSet).sort();
    if (batchFilterSel) {
      const prevVal = batchFilterSel.value || 'ALL';
      const nextSig = sortedBatches.join('||');
      if (batchFilterSel.dataset.rpBatchFilterSig !== nextSig) {
        batchFilterSel.dataset.rpBatchFilterSig = nextSig;
        batchFilterSel.innerHTML = `<option value="ALL">All Batches (${sortedBatches.length})</option>` +
          sortedBatches.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
        if (Array.from(batchFilterSel.options).some(o => o.value === prevVal)) {
          batchFilterSel.value = prevVal;
        }
      }
    }
    const selectedBatch = batchFilterSel ? (batchFilterSel.value || 'ALL') : 'ALL';
    const membersByBatch = new Map();
    let freeOnlyCount = 0;
    allUsers.forEach(u => {
      const uid = String(u.UserID || u.userId || '').trim();
      const bList = userBatchLookup[uid] || ['RP-Trail'];
      if (u.AutoSwitchedToFreeTier || (bList.length === 1 && bList[0].toLowerCase() === 'rp-trail')) {
        freeOnlyCount++;
      }
      bList.forEach(b => {
        if (!membersByBatch.has(b)) membersByBatch.set(b, []);
        membersByBatch.get(b).push(u);
      });
    });
    if (batchesSummaryEl) {
      batchesSummaryEl.textContent = `${batchNamesSet.size} Batches · ${allUsers.length} Users (${freeOnlyCount} Free RP-Trial)`;
    }
    if (comparisonTbody) {
      const todayIso = getLocalDateString();
      const histStatsByUserId = new Map();
      for (let hi = 0; hi < rawHist.length; hi++) {
        const h = rawHist[hi];
        if (!h) continue;
        const huid = String(h.UserID || h.userId || '').trim();
        if (!huid) continue;
        let st = histStatsByUserId.get(huid);
        if (!st) {
          st = { count: 0, speedSum: 0, speedCnt: 0, accSum: 0, accCnt: 0, activeToday: false };
          histStatsByUserId.set(huid, st);
        }
        st.count++;
        const spd = parseFloat(h.NetSpeed ?? h.netSpeed ?? h.GrossSpeed ?? 0);
        if (!isNaN(spd) && spd > 0) { st.speedSum += spd; st.speedCnt++; }
        const acc = parseFloat(String(h.Accuracy ?? h.accuracy ?? '0').replace('%', ''));
        if (!isNaN(acc) && acc > 0) { st.accSum += acc; st.accCnt++; }
        if (!st.activeToday && formatLocalDate(h.Date || h.date || '') === todayIso) st.activeToday = true;
      }
      const rowsHtml = sortedBatches.map(bName => {
        const members = membersByBatch.get(bName) || [];
        let totalTests = 0, speedSum = 0, speedCnt = 0, accSum = 0, accCnt = 0, activeTodayCount = 0, expiredCount = 0;
        const seenUids = new Set();
        for (let mi = 0; mi < members.length; mi++) {
          const u = members[mi];
          if (u.AutoSwitchedToFreeTier || (u.EnrollmentValidUntil && u.EnrollmentValidUntil < todayIso)) expiredCount++;
          const uid = String(u.UserID || u.userId || '').trim();
          if (!uid || seenUids.has(uid)) continue;
          seenUids.add(uid);
          const st = histStatsByUserId.get(uid);
          if (st) {
            totalTests += st.count;
            speedSum += st.speedSum;
            speedCnt += st.speedCnt;
            accSum += st.accSum;
            accCnt += st.accCnt;
            if (st.activeToday) activeTodayCount++;
          }
        }
        const avgWpm = speedCnt ? Math.round(speedSum / speedCnt) : 0;
        const avgAcc = accCnt ? (accSum / accCnt).toFixed(1) : '0.0';
        const isSelected = selectedBatch === bName;
        return `
          <tr style="${isSelected ? 'background:rgba(37,99,235,0.06);' : ''}">
            <td><strong>${escapeHtml(bName)}</strong></td>
            <td class="mono-num">${members.length}</td>
            <td class="mono-num" style="color:#059669; font-weight:700;">${activeTodayCount}</td>
            <td class="mono-num">${totalTests}</td>
            <td class="mono-num" style="font-weight:700; color:var(--primary);">${avgWpm} WPM</td>
            <td class="mono-num" style="font-weight:700; color:#059669;">${avgAcc}%</td>
            <td class="mono-num" style="color:${expiredCount > 0 ? '#d97706' : 'var(--text-muted)'}; font-weight:${expiredCount > 0 ? '700' : '500'};">${expiredCount}</td>
            <td>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 9px; font-size:11px;" onclick="const s=document.getElementById('admin-analytics-batch-filter'); if(s){s.value='${escapeJsSingleQuoteArg(bName)}'; renderAdminPerformanceDashboard();}">
                <i class="fa-solid fa-filter"></i> Focus
              </button>
            </td>
          </tr>
        `;
      }).join('');
      comparisonTbody.innerHTML = rowsHtml || `<tr><td colspan="8" style="text-align:center; padding:16px; color:var(--text-muted);">No batch records found yet.</td></tr>`;
    }
  }

  // Build 7-day trend buckets with O(1) ISO lookup
  const days = [];
  const dayBucketMap = new Map();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const iso = getLocalDateString(d);
    const label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const bucket = { iso, label, activeUsers: new Set(), speeds: [], testsCount: 0 };
    days.push(bucket);
    dayBucketMap.set(iso, bucket);
  }

  const matAccessCounts = {
    'Audio Dictations': 0,
    'Typing Passages': 0,
    'Pitman Exercises': 0,
    'Video Courses': 0,
    'PDF Materials': 0,
    'SSC CBT Exams': 0
  };

  allHist.forEach(h => {
    const hDate = formatLocalDate(h.Date || h.date || h.typingDate || '');
    const bucket = dayBucketMap.get(hDate);
    if (bucket) {
      bucket.activeUsers.add(h.UserID || h.userId || h.UserName || 'User');
      const spd = parseFloat(h.NetSpeed ?? h.netSpeed ?? h.GrossSpeed ?? 0);
      if (spd > 0) bucket.speeds.push(spd);
      bucket.testsCount++;
    }
    const eLow = String(h.ExamName || '').toLowerCase();
    if (eLow.includes('typing')) matAccessCounts['Typing Passages']++;
    if (eLow.includes('pitman')) matAccessCounts['Pitman Exercises']++;
    if (eLow.includes('cbt')) matAccessCounts['SSC CBT Exams']++;
  });

  allLogs.forEach(l => {
    const lDate = formatLocalDate(l.Timestamp || '');
    const bucket = dayBucketMap.get(lDate);
    if (bucket && (l.UserID || l.UserName)) {
      bucket.activeUsers.add(l.UserID || l.UserName);
    }
    const act = String(l.ActivityType || '');
    const detLow = String(l.Details || '').toLowerCase();
    if (detLow.includes('audio') || act.includes('AUDIO')) matAccessCounts['Audio Dictations']++;
    if (act.includes('VIDEO')) matAccessCounts['Video Courses']++;
    if (act.includes('VIEW_MATERIAL') || act.includes('DOWNLOAD')) matAccessCounts['PDF Materials']++;
  });

  const series = days.map((d) => {
    const dau = d.activeUsers.size;
    const avgSpd = d.speeds.length > 0
      ? Math.round(d.speeds.reduce((a, b) => a + b, 0) / d.speeds.length)
      : 0;
    return { label: d.label.split(',')[0], fullLabel: d.label, dau, avgSpd };
  });

  const todayDau = series[series.length - 1].dau;
  const activeSpeedDays = series.filter(s => s.avgSpd > 0);
  const overallAvgSpeed = activeSpeedDays.length > 0
    ? Math.round(activeSpeedDays.reduce((acc, s) => acc + s.avgSpd, 0) / activeSpeedDays.length)
    : 0;

  const totalMatAccessed = Object.values(matAccessCounts).reduce((a, b) => a + b, 0);

  if (dauEl) dauEl.innerText = `${todayDau} Today`;
  if (speedEl) speedEl.innerText = `${overallAvgSpeed} WPM Avg`;
  if (matEl) matEl.innerText = `${totalMatAccessed} Accessed`;

  if (dauChart) {
    const maxDau = Math.max(...series.map(s => s.dau), 5);
    dauChart.innerHTML = `
      <svg viewBox="0 0 420 185" style="width:100%; height:100%; overflow:visible;">
        <defs>
          <linearGradient id="dauGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#818cf8" stop-opacity="0.65"/>
          </linearGradient>
        </defs>
        ${[0, 0.5, 1].map(t => {
          const y = 20 + t * 125;
          const val = Math.round(maxDau * (1 - t));
          return `<line x1="32" y1="${y}" x2="405" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3"/>
                  <text x="26" y="${y + 4}" font-size="9" fill="var(--text-muted)" text-anchor="end">${val}</text>`;
        }).join('')}
        ${series.map((s, i) => {
          const barW = 32;
          const x = 45 + i * 52;
          const barH = s.dau > 0 ? Math.max(8, Math.round((s.dau / maxDau) * 125)) : 2;
          const y = 145 - barH;
          return `
            <g>
              <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="url(#dauGrad)">
                <title>${s.fullLabel}: ${s.dau} Active Users</title>
              </rect>
              <text x="${x + barW / 2}" y="${y - 5}" font-size="9" font-weight="800" fill="var(--primary)" text-anchor="middle">${s.dau}</text>
              <text x="${x + barW / 2}" y="164" font-size="9" font-weight="700" fill="var(--text-muted)" text-anchor="middle">${s.label}</text>
            </g>
          `;
        }).join('')}
      </svg>
    `;
  }

  if (speedChart) {
    const maxSpd = Math.max(...series.map(s => s.avgSpd), 80);
    const pts = series.map((s, i) => {
      const x = 45 + i * 56;
      const y = 145 - Math.round((s.avgSpd / maxSpd) * 120);
      return { x, y, ...s };
    });
    const polyPoints = pts.map(p => `${p.x},${p.y}`).join(' ');
    const areaPoints = `${pts[0].x},145 ${polyPoints} ${pts[pts.length - 1].x},145`;

    speedChart.innerHTML = `
      <svg viewBox="0 0 420 185" style="width:100%; height:100%; overflow:visible;">
        <defs>
          <linearGradient id="spdAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${[0, 0.5, 1].map(t => {
          const y = 25 + t * 120;
          const val = Math.round(maxSpd * (1 - t));
          return `<line x1="32" y1="${y}" x2="405" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3"/>
                  <text x="26" y="${y + 4}" font-size="9" fill="var(--text-muted)" text-anchor="end">${val}</text>`;
        }).join('')}
        <polygon points="${areaPoints}" fill="url(#spdAreaGrad)"/>
        <polyline fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}"/>
        ${pts.map(p => `
          <g>
            <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#ffffff" stroke="#059669" stroke-width="2.5">
              <title>${p.fullLabel}: ${p.avgSpd} WPM</title>
            </circle>
            <text x="${p.x}" y="${p.y - 8}" font-size="9" font-weight="800" fill="#059669" text-anchor="middle">${p.avgSpd}</text>
            <text x="${p.x}" y="164" font-size="9" font-weight="700" fill="var(--text-muted)" text-anchor="middle">${p.label}</text>
          </g>
        `).join('')}
      </svg>
    `;
  }

  if (matChart) {
    const entries = Object.entries(matAccessCounts);
    const maxVal = Math.max(...entries.map(e => e[1]), 1);
    const colors = ['#4f46e5', '#0284c7', '#10b981', '#d97706', '#e11d48', '#7c3aed'];
    matChart.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:8px; width:100%;">
        ${entries.map(([name, val], i) => {
          const pct = val > 0 ? Math.min(100, Math.round((val / maxVal) * 100)) : 0;
          return `
            <div style="display:flex; flex-direction:column; gap:2px;">
              <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700;">
                <span style="color:var(--secondary);">${escapeHtml(name)}</span>
                <span style="color:${colors[i % colors.length]}; font-weight:800;">${val} accesses</span>
              </div>
              <div style="width:100%; height:8px; background:var(--border); border-radius:999px; overflow:hidden;">
                <div style="width:${pct}%; height:100%; background:${colors[i % colors.length]}; border-radius:999px; transition:width 0.4s ease;"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }
}

export const ADMIN_NOTIF_STORAGE_KEY = 'rp_skill_admin_realtime_notifications_v1';

export const adminNotifChannel = (typeof BroadcastChannel !== 'undefined')
  ? new BroadcastChannel('rp_skill_admin_notifications_channel')
  : null;

export function getAdminRealtimeNotifications() {
  try {
    const raw = localStorage.getItem(ADMIN_NOTIF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const now = Date.now();
        return parsed.filter(n => {
          const ts = n && n.timestamp ? new Date(n.timestamp).getTime() : now;
          return !isNaN(ts) ? (now - ts) <= (24 * 60 * 60 * 1000) : true;
        });
      }
    }
  } catch (e) {}
  return [];
}

export function saveAdminRealtimeNotifications(list) {
  try {
    const now = Date.now();
    const valid = (Array.isArray(list) ? list : []).filter(n => {
      const ts = n && n.timestamp ? new Date(n.timestamp).getTime() : now;
      return !isNaN(ts) ? (now - ts) <= (24 * 60 * 60 * 1000) : true;
    }).slice(0, 100);
    localStorage.setItem(ADMIN_NOTIF_STORAGE_KEY, JSON.stringify(valid));
  } catch (e) {}
}

export function isCurrentUserAdminOrSuper() {
  if (!portalState.currentUser) return false;
  const r = String(portalState.currentUser.role || '').toLowerCase();
  return r === 'admin' || r === 'superadmin';
}

export function pushAdminRealtimeNotification(notifObj, fromRemote = false) {
  if (!notifObj) return;
  const list = getAdminRealtimeNotifications();
  const id = notifObj.id || ('NOTIF-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6));
  if (list.some(n => n.id === id || (n.message === notifObj.message && Math.abs(new Date(n.timestamp || 0).getTime() - new Date(notifObj.timestamp || Date.now()).getTime()) < 4000))) {
    return;
  }
  const item = {
    id,
    type: notifObj.type || 'HIGH_SCORE',
    title: notifObj.title || '🔔 Admin Alert',
    message: notifObj.message || '',
    userName: notifObj.userName || 'Learner',
    examName: notifObj.examName || '',
    timestamp: notifObj.timestamp || new Date().toISOString(),
    unread: true
  };
  list.unshift(item);
  saveAdminRealtimeNotifications(list);

  if (!fromRemote && adminNotifChannel) {
    try {
      adminNotifChannel.postMessage({ type: 'ADMIN_REALTIME_ALERT', notification: item });
    } catch (e) {}
  }

  renderAdminRealtimeNotifications();
  if (isCurrentUserAdminOrSuper()) {
    showToast(`${item.title}: ${item.message}`);
  }
}

if (adminNotifChannel) {
  adminNotifChannel.onmessage = (ev) => {
    if (ev.data && ev.data.type === 'ADMIN_REALTIME_ALERT' && ev.data.notification) {
      pushAdminRealtimeNotification(ev.data.notification, true);
    }
  };
}

window.addEventListener('storage', (ev) => {
  if (ev.key === ADMIN_NOTIF_STORAGE_KEY) {
    renderAdminRealtimeNotifications();
  }
});

export function checkAndTriggerHighScoreNotification(submissionPayload, isCbt = false) {
  if (!submissionPayload) return;
  const allHist = (portalState.adminData && Array.isArray(portalState.adminData.history) && portalState.adminData.history.length > 0)
    ? portalState.adminData.history
    : ((portalState.globalData && Array.isArray(portalState.globalData.history) && portalState.globalData.history.length > 0)
        ? portalState.globalData.history
        : (portalState.allTestHistoryList || []));

  if (isCbt) {
    const newMarks = parseFloat(submissionPayload.marksObtained ?? submissionPayload.MarksObtained ?? 0);
    if (newMarks <= 0) return;
    let prevMaxMarks = 0;
    allHist.forEach(h => {
      const hCat = typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory(h) : '';
      const hCbtRaw = h.isCbtExam ?? h.IsCbtExam;
      const hIsCbt = hCat === 'cbt' || hCbtRaw === true || ['true', 'yes', '1'].includes(String(hCbtRaw || '').trim().toLowerCase());
      if (hIsCbt) {
        const m = parseFloat(h.MarksObtained ?? h.marksObtained ?? 0);
        if (!isNaN(m) && m > prevMaxMarks) prevMaxMarks = m;
      }
    });
    if (newMarks > prevMaxMarks) {
      const uName = submissionPayload.userName || (portalState.currentUser ? portalState.currentUser.name : 'Student');
      const eName = submissionPayload.examName || 'CBT Exam';
      pushAdminRealtimeNotification({
        type: 'HIGH_SCORE',
        title: '🏆 New CBT High-Score Record Broken!',
        message: `${uName} scored ${newMarks}/${submissionPayload.totalMarks || 100} marks in ${eName} (Previous Best: ${prevMaxMarks} marks)!`,
        userName: uName,
        examName: eName,
        timestamp: new Date().toISOString()
      });
      logPortalAction('HIGH_SCORE_RECORD_BROKEN', `New CBT High-Score Record by ${uName}: ${newMarks} Marks in ${eName} (Prev Best: ${prevMaxMarks})`);
    }
  } else {
    const newNetWpm = parseFloat(submissionPayload.netSpeed ?? submissionPayload.NetSpeed ?? 0);
    if (newNetWpm <= 0) return;
    let prevMaxWpm = 0;
    allHist.forEach(h => {
      const hCat = typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory(h) : '';
      const hCbtRaw = h.isCbtExam ?? h.IsCbtExam;
      const hIsCbt = hCat === 'cbt' || hCbtRaw === true || ['true', 'yes', '1'].includes(String(hCbtRaw || '').trim().toLowerCase());
      if (!hIsCbt) {
        const w = parseFloat(h.NetSpeed ?? h.netSpeed ?? 0);
        if (!isNaN(w) && w > prevMaxWpm) prevMaxWpm = w;
      }
    });
    if (newNetWpm > prevMaxWpm) {
      const uName = submissionPayload.userName || (portalState.currentUser ? portalState.currentUser.name : 'Student');
      const eName = submissionPayload.examName || 'Typing / Steno Test';
      pushAdminRealtimeNotification({
        type: 'HIGH_SCORE',
        title: '🏆 New Typing/Steno WPM Record Broken!',
        message: `${uName} achieved ${newNetWpm} WPM (${submissionPayload.accuracyPercentage || 100}% Acc) in ${eName} (Previous Best: ${prevMaxWpm} WPM)!`,
        userName: uName,
        examName: eName,
        timestamp: new Date().toISOString()
      });
      logPortalAction('HIGH_SCORE_RECORD_BROKEN', `New WPM High-Score Record by ${uName}: ${newNetWpm} WPM in ${eName} (Prev Best: ${prevMaxWpm} WPM)`);
    }
  }
}

export function syncServerLogsToAdminNotifications(logsArray) {
  if (!Array.isArray(logsArray) || logsArray.length === 0) return;
  const list = getAdminRealtimeNotifications();
  let changed = false;
  logsArray.forEach(l => {
    const act = String(l.ActivityType || '').toUpperCase();
    if (act === 'NEW_USER_REGISTERED' || act === 'HIGH_SCORE_RECORD_BROKEN') {
      const logId = 'LOGNOTIF-' + String(l.LogID || l.Timestamp || '');
      if (!list.some(n => n.id === logId)) {
        list.unshift({
          id: logId,
          type: act === 'NEW_USER_REGISTERED' ? 'NEW_USER' : 'HIGH_SCORE',
          title: act === 'NEW_USER_REGISTERED' ? '👤 New User Registered' : '🏆 High-Score Record Broken!',
          message: l.Details || '',
          userName: l.UserName || 'User',
          timestamp: l.Timestamp || new Date().toISOString(),
          unread: true
        });
        changed = true;
      }
    }
  });
  if (changed) {
    saveAdminRealtimeNotifications(list);
  }
}

export function renderAdminRealtimeNotifications() {
  const feedEl = document.getElementById('admin-realtime-notifications-list') || document.getElementById('admin-realtime-notifications-feed');
  if (!feedEl) return;
  const list = getAdminRealtimeNotifications();
  if (list.length === 0) {
    feedEl.innerHTML = `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px;">No new user registrations or high-score record alerts yet. Live listener is active.</div>`;
    return;
  }

  feedEl.innerHTML = list.map(item => {
    const isHighScore = item.type === 'HIGH_SCORE';
    const borderCol = isHighScore ? '#f59e0b' : '#3b82f6';
    const bgCol = item.unread
      ? (isHighScore ? 'rgba(245, 158, 11, 0.12)' : 'rgba(59, 130, 246, 0.12)')
      : 'var(--background)';
    const timeStr = item.timestamp ? new Date(item.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '';
    return `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:10px 12px; border-radius:8px; background:${bgCol}; border:1px solid var(--border); border-left:4px solid ${borderCol};">
        <div style="display:flex; flex-direction:column; gap:2px;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <strong style="font-size:12.5px; color:var(--secondary);">${escapeHtml(item.title || '')}</strong>
            ${item.unread ? `<span style="background:#ef4444; color:#fff; font-size:9px; font-weight:800; padding:1px 6px; border-radius:999px;">NEW</span>` : ''}
          </div>
          <div style="font-size:12px; color:var(--text); line-height:1.4;">${escapeHtml(item.message || '')}</div>
        </div>
        <span style="font-size:10px; color:var(--text-muted); white-space:nowrap; font-weight:600;">${escapeHtml(timeStr)}</span>
      </div>
    `;
  }).join('');
}

export function formatAdminLeaderboardDateLabel(raw) {
  const iso = formatLocalDate(raw);
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getFilteredAdminLeaderboardList() {
  const dateInput = document.getElementById('admin-leaderboard-date');
  const searchInput = document.getElementById('admin-search-leaderboard');
  const statusFilterSelect = document.getElementById('admin-filter-leaderboard-status');
  const catFilterSelect = document.getElementById('admin-filter-leaderboard-category');
  const allAttemptsChk = document.getElementById('admin-lb-all-attempts-toggle');

  const allHistoryRaw = (portalState.adminData && Array.isArray(portalState.adminData.history) && portalState.adminData.history.length > 0)
    ? portalState.adminData.history
    : ((portalState.globalData && Array.isArray(portalState.globalData.history)) ? portalState.globalData.history : (portalState.allTestHistoryList || []));
  const lbRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
  const lbAdminScope = lbRoleLow === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
  const allHistory = lbAdminScope.isRestricted
    ? allHistoryRaw.filter(h => {
        const uid = String(h?.UserID || h?.userId || '').trim();
        const bList = (typeof getUserAssignedBatchesList === 'function' && uid)
          ? getUserAssignedBatchesList(uid, h?.Batch || h?.batch)
          : [String(h?.Batch || h?.batch || 'RP-Trail')];
        return bList.some(b => isBatchAllowedForRestrictedAdmin(lbAdminScope, b));
      })
    : allHistoryRaw;

  // On initial load, auto-select the most recent date that actually has submissions (never an empty today screen)
  const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
  if (dateInput && !dateInput.value && !dateInput.dataset.initializedOnce && !search) {
    dateInput.dataset.initializedOnce = 'true';
    const availableDates = allHistory
      .map(h => formatLocalDate(h.Date || h.date || h.typingDate || h.timestamp))
      .filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .reverse();
    dateInput.value = availableDates[0] || '';
  }

  const selectedDate = dateInput ? dateInput.value : '';
  const statusFilter = statusFilterSelect ? statusFilterSelect.value : 'ALL';
  const catFilter = catFilterSelect ? catFilterSelect.value : 'ALL';
  const showAllAttempts = allAttemptsChk ? Boolean(allAttemptsChk.checked) : true;

  let filtered = [...allHistory];
  if (!search && selectedDate) {
    filtered = filtered.filter(h => {
      const rawDate = h.Date || h.date || h.typingDate || h.timestamp;
      const hDate = formatLocalDate(rawDate);
      return hDate === selectedDate;
    });
  }

  if (search) {
    filtered = filtered.filter(h => {
      const uName = String(h.UserName || h.userName || '').toLowerCase();
      const uId = String(h.UserID || h.userId || '').toLowerCase();
      const eName = String(h.ExamName || h.examName || '').toLowerCase();
      return uName.includes(search) || uId.includes(search) || eName.includes(search);
    });
  }

  if (catFilter !== 'ALL') {
    filtered = filtered.filter(h => {
      const canonical = typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory(h) : '';
      if (catFilter === 'cbt') return canonical === 'cbt';
      if (catFilter === 'audio') return canonical === 'audio';
      if (catFilter === 'pitman') return canonical === 'pitman';
      if (catFilter === 'learning') return canonical === 'learning';
      if (catFilter === 'typing') return canonical === 'typing';
      return true;
    });
  }

  if (statusFilter !== 'ALL') {
    filtered = filtered.filter(h => String(h.Status || h.status || '').toUpperCase() === statusFilter.toUpperCase());
  }

  // Sort best attempt first (Marks -> Net WPM -> Accuracy)
  filtered.sort((a, b) => {
    const marksDiff = (parseFloat(b.MarksObtained ?? b.marksObtained ?? 0) || 0) - (parseFloat(a.MarksObtained ?? a.marksObtained ?? 0) || 0);
    if (marksDiff !== 0) return marksDiff;
    const wpmDiff = (parseFloat(b.NetSpeed ?? b.netSpeed ?? 0) || 0) - (parseFloat(a.NetSpeed ?? a.netSpeed ?? 0) || 0);
    if (wpmDiff !== 0) return wpmDiff;
    return (parseFloat(b.AccuracyPercentage ?? b.accuracyPercentage ?? 0) || 0) - (parseFloat(a.AccuracyPercentage ?? a.accuracyPercentage ?? 0) || 0);
  });

  // Show ALL attempts & reattempts by default (admin, superadmin, and batch monitor attempts are always included)
  if (!showAllAttempts) {
    const seenCandidates = new Set();
    const deduped = [];
    for (const row of filtered) {
      const cid = String(row.UserID || row.userId || row.UserName || row.userName || '').trim().toLowerCase();
      if (!cid || !seenCandidates.has(cid)) {
        if (cid) seenCandidates.add(cid);
        deduped.push(row);
      }
    }
    filtered = deduped;
  }

  return filtered;
}

export function renderAdminLeaderboard() {
  const container = document.getElementById('admin-leaderboard-container');
  const pageIndicator = document.getElementById('admin-leaderboard-page-indicator');
  const prevBtn = document.getElementById('admin-lb-prev-btn');
  const nextBtn = document.getElementById('admin-lb-next-btn');
  const dateInput = document.getElementById('admin-leaderboard-date');
  if (!container) return;

  const filtered = getFilteredAdminLeaderboardList();
  window.__adminLeaderboardFilteredList = filtered;
  const selectedDateLabel = dateInput && dateInput.value
    ? formatAdminLeaderboardDateLabel(dateInput.value)
    : 'All Dates';

  const kpiTotal = document.getElementById('adm-lb-kpi-total');
  const kpiPassed = document.getElementById('adm-lb-kpi-passrate') || document.getElementById('adm-lb-kpi-passed');
  const kpiWpm = document.getElementById('adm-lb-kpi-topwpm') || document.getElementById('adm-lb-kpi-wpm');
  const kpiAcc = document.getElementById('adm-lb-kpi-avgacc') || document.getElementById('adm-lb-kpi-acc');

  const passedCount = filtered.filter(h => String(h.Status || h.status || '').toUpperCase() === 'PASSED').length;
  const maxWpm = filtered.length > 0
    ? Math.max(0, ...filtered.map(h => parseFloat(h.NetSpeed ?? h.netSpeed ?? 0) || 0))
    : 0;
  const avgAcc = filtered.length > 0
    ? (filtered.reduce((s, h) => s + (parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0) || 0), 0) / filtered.length).toFixed(1)
    : '0.0';

  if (kpiTotal) kpiTotal.innerText = String(filtered.length);
  if (kpiPassed) kpiPassed.innerText = `${passedCount} (${filtered.length > 0 ? Math.round((passedCount / filtered.length) * 100) : 0}%)`;
  if (kpiWpm) kpiWpm.innerText = `${maxWpm} WPM`;
  if (kpiAcc) kpiAcc.innerText = `${avgAcc}%`;

  const totalPages = Math.ceil(filtered.length / ADMIN_LEADERBOARD_PER_PAGE) || 1;
  if (portalState.currentAdminLeaderboardPage > totalPages) portalState.currentAdminLeaderboardPage = totalPages;
  if (portalState.currentAdminLeaderboardPage < 1) portalState.currentAdminLeaderboardPage = 1;

  const startIndex = (portalState.currentAdminLeaderboardPage - 1) * ADMIN_LEADERBOARD_PER_PAGE;
  const paginatedList = filtered.slice(startIndex, startIndex + ADMIN_LEADERBOARD_PER_PAGE);

  if (pageIndicator) {
    pageIndicator.innerText = `Page ${portalState.currentAdminLeaderboardPage} of ${totalPages} (${filtered.length} ranked ${filtered.length === 1 ? 'entry' : 'entries'})`;
  }
  if (prevBtn) prevBtn.disabled = portalState.currentAdminLeaderboardPage <= 1 || filtered.length === 0;
  if (nextBtn) nextBtn.disabled = portalState.currentAdminLeaderboardPage >= totalPages || filtered.length === 0;

  // Also sync any unlabeled prev/next buttons inside the leaderboard pagination wrapper
  const lbPagerWrap = pageIndicator?.parentElement;
  if (lbPagerWrap) {
    lbPagerWrap.querySelectorAll('button').forEach((b) => {
      const txt = (b.textContent || '').toLowerCase();
      if (txt.includes('prev')) b.disabled = portalState.currentAdminLeaderboardPage <= 1 || filtered.length === 0;
      if (txt.includes('next')) b.disabled = portalState.currentAdminLeaderboardPage >= totalPages || filtered.length === 0;
    });
  }

  if (paginatedList.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 28px 18px; color: var(--text-muted); font-size: 13px;">
        <i class="fa-solid fa-trophy" style="font-size: 24px; color: #f59e0b; margin-bottom: 8px; display: block;"></i>
        No test submissions found for <strong>${escapeHtml(selectedDateLabel)}</strong> with the active filters.
        <div style="margin-top: 8px;">
          <button type="button" class="btn btn-sm btn-secondary" onclick="const d=document.getElementById('admin-leaderboard-date'); if(d){d.value='';} const s=document.getElementById('admin-filter-leaderboard-status'); if(s){s.value='ALL';} const c=document.getElementById('admin-filter-leaderboard-category'); if(c){c.value='ALL';} renderAdminLeaderboard();">
            <i class="fa-solid fa-globe"></i> Show All-Time Leaderboard Records
          </button>
        </div>
      </div>
    `;
    return;
  }

  let html = `
    <div class="table-container">
    <table style="width:100%; min-width:900px; border-collapse:collapse; font-size:12.5px;">
      <thead>
        <tr style="background: var(--background); border-bottom: 2px solid var(--border); text-align: left;">
          <th style="padding: 10px 12px;">Rank</th>
          <th style="padding: 10px 12px;">Candidate</th>
          <th style="padding: 10px 12px;">Exercise Name &amp; Rule</th>
          <th style="padding: 10px 12px;">Date</th>
          <th style="padding: 10px 12px;">Submitted-Time Speed</th>
          <th style="padding: 10px 12px;">Allotted-Time Speed</th>
          <th style="padding: 10px 12px;">Accuracy</th>
          <th style="padding: 10px 12px;">Marks</th>
          <th style="padding: 10px 12px;">Status</th>
          <th style="padding: 10px 12px; text-align: right;">Result Sheet</th>
        </tr>
      </thead>
      <tbody>
  `;

  let medalCounter = 0;
  const adminUsersRoleMap = new Map();
  if (Array.isArray(portalState.adminData?.users)) {
    portalState.adminData.users.forEach((u) => {
      const k = String(u.UserID || u.userId || '').trim().toLowerCase();
      const r = String(u.Role || u.role || '').trim().toLowerCase();
      if (k && r) adminUsersRoleMap.set(k, r);
    });
  }
  const staffMonitorsMap = (portalState.adminData?.batchMonitorsMap || portalState.globalData?.batchMonitorsMap || {}) ;
  const monitorUidSet = new Set();
  Object.values(staffMonitorsMap || {}).forEach((arr) => {
    if (Array.isArray(arr)) arr.forEach((id) => monitorUidSet.add(String(id || '').trim().toLowerCase()));
  });

  paginatedList.forEach((h, index) => {
    const globalIdx = startIndex + index;
    const globalRank = globalIdx + 1;
    const uName = escapeHtml(h.UserName || h.userName || 'Student');
    const rawUid = String(h.UserID || h.userId || '-').trim();
    const uId = escapeHtml(rawUid);
    const uidLow = rawUid.toLowerCase();
    const resolvedRole = String(h.userRole || h.role || adminUsersRoleMap.get(uidLow) || '').toLowerCase();
    const isStaffMember = resolvedRole === 'admin' || resolvedRole === 'superadmin' || resolvedRole === 'monitor' || monitorUidSet.has(uidLow);
    const staffBadgeHtml = isStaffMember
      ? ` <span class="rp-staff-lb-badge" title="Portal Staff / Monitor participant">Staff</span>`
      : '';
    const dual = computeLeaderboardDualSpeeds(h);
    const eName = escapeHtml(dual.exerciseName || h.ExamName || h.examName || '-');
    const rName = escapeHtml(dual.ruleName || '');
    const rawDate = h.Date || h.date || h.typingDate || h.timestamp || '';
    const dateStr = escapeHtml(formatAdminLeaderboardDateLabel(rawDate));
    const accNum = parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0) || 0;
    const acc = accNum.toFixed(1);
    const rawMarks = h.MarksObtained ?? h.marksObtained;
    const marksNum = Number(rawMarks);
    const marks = (rawMarks !== undefined && rawMarks !== null && rawMarks !== '' && !isNaN(marksNum)) ? marksNum.toFixed(2) : '0.00';
    const grossSpd = h.GrossSpeed ?? h.grossSpeed ?? dual.allottedSpeed;
    const status = String(h.Status || h.status || 'FAILED').toUpperCase();
    const isPassed = status === 'PASSED';
    const elapsedSec = Number(h.TimeTakenSeconds ?? h.timeTakenSeconds ?? h.ElapsedSeconds ?? h.elapsedSeconds ?? h.DurationUsedSec ?? 0) || 0;
    const subWpmNum = parseFloat(dual.submittedSpeed) || 0;
    const isSuspicious = Boolean((subWpmNum >= 140 && elapsedSec > 0 && elapsedSec <= 30) || (subWpmNum >= 180 && elapsedSec > 0 && elapsedSec <= 60));

    // Suppress Gold/Silver/Bronze medals on FAILED or 0% rows
    const qualifiesForMedal = isPassed && accNum > 0 && !isSuspicious;
    let rankBadge = `<strong class="mono-num" style="white-space:nowrap;">#${globalRank}</strong>`;
    if (qualifiesForMedal && startIndex === 0 && medalCounter < 3) {
      medalCounter++;
      if (medalCounter === 1) {
        rankBadge = `<span style="background:linear-gradient(135deg,#f59e0b,#d97706); color:#fff; padding:2px 9px; border-radius:999px; font-weight:900; white-space:nowrap; display:inline-flex; align-items:center; gap:3px;">🥇 #${globalRank}</span>`;
      } else if (medalCounter === 2) {
        rankBadge = `<span style="background:#94a3b8; color:#fff; padding:2px 9px; border-radius:999px; font-weight:900; white-space:nowrap; display:inline-flex; align-items:center; gap:3px;">🥈 #${globalRank}</span>`;
      } else if (medalCounter === 3) {
        rankBadge = `<span style="background:#b45309; color:#fff; padding:2px 9px; border-radius:999px; font-weight:900; white-space:nowrap; display:inline-flex; align-items:center; gap:3px;">🥉 #${globalRank}</span>`;
      }
    }

    html += `
      <tr style="border-bottom: 1px solid var(--border); ${qualifiesForMedal && globalRank <= 3 ? 'background: rgba(245,158,11,0.04);' : (isSuspicious ? 'background: rgba(220,38,38,0.04);' : '')}">
        <td style="padding: 9px 12px; white-space: nowrap;">${rankBadge}</td>
        <td style="padding: 9px 12px;">
          <strong style="color: var(--secondary);">${uName}</strong>${staffBadgeHtml}
          <div style="font-size: 10.5px; color: var(--text-muted);" class="mono-num">${uId}</div>
        </td>
        <td style="padding: 9px 12px;">
          <div style="font-weight: 700; color: var(--secondary);">${eName}</div>
          ${rName ? `<div style="font-size: 10.5px; color: #4f46e5; font-weight: 600;">${rName}</div>` : ''}
        </td>
        <td style="padding: 9px 12px; font-size: 11.5px; color: var(--text-muted); white-space: nowrap;" class="mono-num">${dateStr}</td>
        <td style="padding: 9px 12px;" class="mono-num">
          <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
            <strong style="color: ${isSuspicious ? '#dc2626' : '#0284c7'};">${dual.submittedSpeed} WPM</strong>
            ${isSuspicious ? `<span class="rp-suspicious-badge" title="Unusually high WPM in very short time — review before awarding rank"><i class="fa-solid fa-flag"></i> Review</span>` : ''}
          </div>
          <div style="font-size: 10.5px; color: var(--text-muted);">${dual.timeUsedLabel !== '—' ? `Taken: ${escapeHtml(dual.timeUsedLabel)}` : 'User Time'}</div>
        </td>
        <td style="padding: 9px 12px;" class="mono-num">
          <strong style="color: var(--primary);">${dual.allottedSpeed} WPM</strong>
          <div style="font-size: 10.5px; color: var(--text-muted);">${dual.timeAllottedLabel !== '—' ? `Allotted: ${escapeHtml(dual.timeAllottedLabel)}` : `Gross: ${grossSpd}`}</div>
        </td>
        <td style="padding: 9px 12px; font-weight: 800; color: ${accNum >= 92 ? '#059669' : '#d97706'};" class="mono-num">${acc}%</td>
        <td style="padding: 9px 12px; font-weight: 800;" class="mono-num">${marks}</td>
        <td style="padding: 9px 12px;">
          <span class="role-badge" style="background: ${isPassed ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)'}; color: ${isPassed ? '#059669' : '#dc2626'}; border: 1px solid ${isPassed ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'};">${escapeHtml(status)}</span>
        </td>
        <td style="padding: 9px 12px; text-align: right;">
          <button type="button" class="btn btn-sm rp-outline-action-btn" style="padding: 4px 10px; font-size: 11px; font-weight: 700; white-space: nowrap;" onclick="openAdminLeaderboardRowResultSheet(${globalIdx})" title="Open Full Evaluated Scorecard & Passage Diff">
            <i class="fa-solid fa-file-invoice"></i> View Sheet
          </button>
        </td>
      </tr>
    `;
  });

  html += `</tbody></table></div>`;
  container.innerHTML = html;
}

export function openAdminLeaderboardRowResultSheet(idx) {
  const list = Array.isArray(window.__adminLeaderboardFilteredList)
    ? window.__adminLeaderboardFilteredList
    : getFilteredAdminLeaderboardList();
  const record = list[Number(idx)];
  if (!record) {
    showToast('⚠️ Could not locate the selected test result record.');
    return;
  }
  if (typeof window.openTestComparison === 'function') {
    window.openTestComparison(record, false, { fromAdminPanel: true });
  } else {
    showToast('⚠️ Scorecard viewer is unavailable right now.');
  }
}

export function closeAdminCompleteResultSheet() {
  const modal = document.getElementById('admin-complete-result-sheet-modal');
  if (modal) modal.style.display = 'none';
}

export function filterAdminCompleteSheetRows(query) {
  const tbody = document.getElementById('admin-complete-sheet-tbody');
  const countBadge = document.getElementById('admin-complete-sheet-visible-count');
  if (!tbody) return;
  const q = String(query || '').toLowerCase().trim();
  const rows = tbody.querySelectorAll('tr[data-sheet-search]');
  let visible = 0;
  rows.forEach((row) => {
    const hay = row.getAttribute('data-sheet-search') || '';
    const match = !q || hay.includes(q);
    row.style.display = match ? '' : 'none';
    if (match) visible++;
  });
  if (countBadge) countBadge.textContent = `${visible} / ${rows.length} shown`;
}

export function printAdminCompleteResultSheet() {
  const sheetBody = document.getElementById('admin-complete-sheet-printable-area');
  if (!sheetBody) {
    showToast('⚠️ Complete Result Sheet is not open.');
    return;
  }
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Preparing Printable Result Sheet…', 'Formatting complete merit table for PDF / Print');
  }
  try {
    const existingFrame = document.getElementById('rp-admin-sheet-print-frame');
    if (existingFrame) existingFrame.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'rp-admin-sheet-print-frame';
    iframe.style.cssText = 'position:fixed; width:0; height:0; border:0; opacity:0; pointer-events:none;';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow && iframe.contentWindow.document;
    if (!doc) {
      if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      showToast('⚠️ Unable to open print preview.');
      return;
    }

    const cloned = sheetBody.cloneNode(true);
    cloned.querySelectorAll('.rp-no-print').forEach((el) => el.remove());

    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Complete Result Sheet — RP Skill Portal</title>
      <style>
        @page { size: landscape; margin: 10mm; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 10px; font-size: 11px; }
        h2 { margin: 0 0 4px 0; font-size: 16px; color: #0f172a; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 10.5px; }
        th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
        th { background: #f1f5f9; font-weight: 800; color: #0f172a; }
        tr:nth-child(even) td { background: #f8fafc; }
        .kpi-grid { display: flex; flex-wrap: wrap; gap: 10px; margin: 10px 0; }
        .kpi-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; background: #f8fafc; min-width: 110px; }
      </style>
    </head><body>${cloned.innerHTML}</body></html>`);
    doc.close();

    setTimeout(() => {
      if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (_printErr) {
        showToast('⚠️ Print dialog was blocked by the browser.');
      }
    }, 260);
  } catch (_err) {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
    showToast('⚠️ Could not prepare printable result sheet.');
  }
}

export function openAdminLeaderboardCompleteSheet() {
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Loading Complete Result Sheet…', 'Compiling all ranked candidates, speeds, accuracy, mistakes & marks');
  }
  const filtered = getFilteredAdminLeaderboardList();
  window.__adminLeaderboardFilteredList = filtered;

  if (!filtered || filtered.length === 0) {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
    showToast('⚠️ No leaderboard submissions match the active filters.');
    return;
  }

  let modal = document.getElementById('admin-complete-result-sheet-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'admin-complete-result-sheet-modal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9200; background:rgba(15,23,42,0.78); backdrop-filter:blur(4px); display:none; flex-direction:column;';
    document.body.appendChild(modal);
  }

  const dateVal = document.getElementById('admin-leaderboard-date')?.value || 'All Dates';
  const catVal = document.getElementById('admin-filter-leaderboard-category')?.value || 'ALL';
  const statusVal = document.getElementById('admin-filter-leaderboard-status')?.value || 'ALL';

  const userBatchMap = new Map();
  const usersList = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
  usersList.forEach((u) => {
    const id = String(u.UserID || u.userId || '').trim().toUpperCase();
    if (id) userBatchMap.set(id, u.Batch || u.batch || u.BatchName || 'General');
  });

  const passedCount = filtered.filter(h => String(h.Status || h.status || '').toUpperCase() === 'PASSED').length;
  const failedCount = filtered.length - passedCount;
  const passPct = filtered.length > 0 ? ((passedCount / filtered.length) * 100).toFixed(1) : '0.0';
  const topWpm = Math.max(0, ...filtered.map(h => parseFloat(h.NetSpeed ?? h.netSpeed ?? 0) || 0));
  const avgAcc = (filtered.reduce((s, h) => s + (parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0) || 0), 0) / filtered.length).toFixed(1);
  const numericMarks = filtered.map(h => parseFloat(h.MarksObtained ?? h.marksObtained)).filter(v => isFinite(v));
  const topMarks = numericMarks.length > 0 ? Math.max(...numericMarks).toFixed(2).replace(/\.00$/, '') : '—';

  const rowsHtml = filtered.map((h, idx) => {
    const rank = idx + 1;
    const uIdRaw = String(h.UserID || h.userId || '-').trim();
    const uNameRaw = String(h.UserName || h.userName || 'Student').trim();
    const batchRaw = String(h.Batch || h.batch || userBatchMap.get(uIdRaw.toUpperCase()) || '—').trim();
    const examRaw = String(h.ExamName || h.examName || '-').trim();
    const exerciseRaw = String(h.ExerciseName || h.exerciseName || h.TestTitle || h.testTitle || '').trim();
    const ruleRaw = String(h.RuleName || h.ruleName || h.Category || h.category || '').trim();
    const dateStr = formatLocalDate(h.Date || h.date || h.typingDate || '') || '-';
    const netSpd = h.NetSpeed ?? h.netSpeed ?? 0;
    const grossSpd = h.GrossSpeed ?? h.grossSpeed ?? netSpd;
    const acc = (parseFloat(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0) || 0).toFixed(1);
    const fullErr = h.FullMistakes ?? h.fullMistakes ?? '';
    const halfErr = h.HalfMistakes ?? h.halfMistakes ?? '';
    const totalErr = h.totalWeightedMistakes ?? h.TotalWeightedMistakes ?? h.TotalMistakes ?? h.totalMistakes ?? h.TotalErrorCount ?? h.totalErrorCount ?? h.Mistakes ?? h.mistakes ?? '';
    const errText = (fullErr !== '' || halfErr !== '')
      ? `${fullErr || 0}F / ${halfErr || 0}H${totalErr !== '' ? ` (${totalErr})` : ''}`
      : (totalErr !== '' ? String(totalErr) : '—');
    const marks = h.MarksObtained ?? h.marksObtained ?? '—';
    const status = String(h.Status || h.status || 'FAILED').toUpperCase();
    const isPassed = status === 'PASSED';
    const searchHay = `${rank} ${uNameRaw} ${uIdRaw} ${batchRaw} ${examRaw} ${exerciseRaw} ${ruleRaw} ${dateStr} ${status}`.toLowerCase();

    return `
      <tr data-sheet-search="${escapeHtml(searchHay)}" style="border-bottom: 1px solid var(--border); ${rank <= 3 ? 'background: rgba(245,158,11,0.05);' : ''}">
        <td style="padding: 8px 10px; font-weight: 900;" class="mono-num">#${rank}</td>
        <td style="padding: 8px 10px;">
          <strong style="color: var(--secondary);">${escapeHtml(uNameRaw)}</strong>
          <div style="font-size: 10.5px; color: var(--text-muted);" class="mono-num">${escapeHtml(uIdRaw)}</div>
        </td>
        <td style="padding: 8px 10px; font-size: 11.5px; color: var(--text-muted);">${escapeHtml(batchRaw)}</td>
        <td style="padding: 8px 10px; font-weight: 700; color: var(--secondary);">
          ${escapeHtml(exerciseRaw || examRaw)}
          ${(exerciseRaw && examRaw && exerciseRaw !== examRaw) ? `<div style="font-size:10.5px; color:var(--text-muted); font-weight:600;">${escapeHtml(examRaw)}</div>` : ''}
          ${ruleRaw ? `<div style="font-size:10.5px; color:#0284c7; font-weight:700;">${escapeHtml(ruleRaw)}</div>` : ''}
        </td>
        <td style="padding: 8px 10px; font-size: 11.5px; color: var(--text-muted); white-space: nowrap;" class="mono-num">${escapeHtml(dateStr)}</td>
        <td style="padding: 8px 10px; font-weight: 800; color: var(--primary); white-space: nowrap;" class="mono-num">${escapeHtml(netSpd)} WPM</td>
        <td style="padding: 8px 10px; color: var(--text-muted); white-space: nowrap;" class="mono-num">${escapeHtml(grossSpd)} WPM</td>
        <td style="padding: 8px 10px; font-weight: 800; color: ${parseFloat(acc) >= 92 ? '#059669' : '#d97706'};" class="mono-num">${acc}%</td>
        <td style="padding: 8px 10px; font-size: 11.5px; white-space: nowrap;" class="mono-num">${escapeHtml(errText)}</td>
        <td style="padding: 8px 10px; font-weight: 800; color: var(--secondary);" class="mono-num">${escapeHtml(marks)}</td>
        <td style="padding: 8px 10px;">
          <span class="role-badge" style="background: ${isPassed ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)'}; color: ${isPassed ? '#059669' : '#dc2626'}; border: 1px solid ${isPassed ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.35)'};">${escapeHtml(status)}</span>
        </td>
        <td class="rp-no-print" style="padding: 8px 10px; text-align: right;">
          <button type="button" class="btn btn-sm btn-secondary" style="padding: 4px 10px; font-size: 11px; font-weight: 800; white-space: nowrap; color: #0284c7; border-color: rgba(2,132,199,0.35);" onclick="openAdminLeaderboardRowResultSheet(${idx})">
            <i class="fa-solid fa-file-invoice"></i> Scorecard
          </button>
        </td>
      </tr>
    `;
  }).join('');

  modal.innerHTML = `
    <div style="width:100%; height:100%; background:var(--background); display:flex; flex-direction:column; overflow:hidden;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 16px; background:var(--surface); border-bottom:1px solid var(--border); flex-shrink:0;">
        <div style="display:flex; align-items:center; gap:10px; min-width:0;">
          <span style="width:34px; height:34px; border-radius:10px; background:linear-gradient(135deg,#0284c7,#0f766e); color:#fff; display:inline-flex; align-items:center; justify-content:center; font-size:15px; flex-shrink:0;"><i class="fa-solid fa-table-list"></i></span>
          <div style="min-width:0;">
            <div style="font-weight:900; font-size:15px; color:var(--secondary); line-height:1.2;">Official Complete Result Sheet</div>
            <div style="font-size:11.5px; color:var(--text-muted);">Date: <strong>${escapeHtml(dateVal)}</strong> • Category: <strong>${escapeHtml(catVal)}</strong> • Status: <strong>${escapeHtml(statusVal)}</strong> • ${filtered.length} Candidates</div>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <input type="text" name="rp_q_complete_sheet_search" class="form-control" placeholder="Search candidate, ID, batch, exercise…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" oninput="filterAdminCompleteSheetRows(this.value)" style="width:230px; min-height:32px; padding:4px 10px; font-size:12px;">
          <span id="admin-complete-sheet-visible-count" style="font-size:11.5px; font-weight:800; color:var(--text-muted);">${filtered.length} / ${filtered.length} shown</span>
          <button type="button" class="btn btn-sm btn-primary" onclick="printAdminCompleteResultSheet()" style="min-height:32px; font-weight:800;"><i class="fa-solid fa-print"></i> Print / Save PDF</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="exportAdminLeaderboardCSV()" style="min-height:32px; font-weight:800; color:#059669; border-color:rgba(16,185,129,0.4);"><i class="fa-solid fa-file-csv"></i> Export CSV</button>
          <button type="button" class="btn btn-sm rp-exit-fs-btn" onclick="togglePortalFullscreen()" style="min-height:32px; font-weight:800;"><i class="fa-solid fa-expand"></i> Fullscreen</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="closeAdminCompleteResultSheet()" style="min-height:32px; font-weight:800;"><i class="fa-solid fa-xmark"></i> Close</button>
        </div>
      </div>

      <div id="admin-complete-sheet-printable-area" style="flex:1; overflow:auto; padding:16px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-end; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <div>
            <h2 style="margin:0; font-size:17px; font-weight:900; color:var(--secondary);">RP Skill &amp; Ranjan Pathshala — Complete Exam Result Sheet</h2>
            <div style="font-size:11.5px; color:var(--text-muted);">Generated on ${escapeHtml(new Date().toLocaleString())} • Filter: ${escapeHtml(dateVal)} / ${escapeHtml(catVal)} / ${escapeHtml(statusVal)}</div>
          </div>
        </div>

        <div class="kpi-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-box" style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Total Submissions</div>
            <div style="font-size:19px; font-weight:900; color:var(--secondary);" class="mono-num">${filtered.length}</div>
          </div>
          <div class="kpi-box" style="background:var(--surface); border:1px solid rgba(16,185,129,0.3); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:#059669; text-transform:uppercase;">Passed / Failed</div>
            <div style="font-size:19px; font-weight:900; color:#059669;" class="mono-num">${passedCount} <span style="font-size:13px; color:#dc2626;">/ ${failedCount}</span></div>
          </div>
          <div class="kpi-box" style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Pass Rate</div>
            <div style="font-size:19px; font-weight:900; color:#0284c7;" class="mono-num">${passPct}%</div>
          </div>
          <div class="kpi-box" style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Top Net Speed</div>
            <div style="font-size:19px; font-weight:900; color:var(--primary);" class="mono-num">${topWpm} WPM</div>
          </div>
          <div class="kpi-box" style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Top Marks</div>
            <div style="font-size:19px; font-weight:900; color:#7c3aed;" class="mono-num">${escapeHtml(topMarks)}</div>
          </div>
          <div class="kpi-box" style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
            <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Avg Accuracy</div>
            <div style="font-size:19px; font-weight:900; color:#059669;" class="mono-num">${avgAcc}%</div>
          </div>
        </div>

        <div class="table-container" style="background:var(--surface); border:1px solid var(--border); border-radius:12px; overflow:auto;">
          <table style="width:100%; min-width:1040px; border-collapse:collapse; font-size:12.5px;">
            <thead>
              <tr style="background:var(--background); border-bottom:2px solid var(--border); text-align:left;">
                <th style="padding:10px;">Rank</th>
                <th style="padding:10px;">Candidate</th>
                <th style="padding:10px;">Batch</th>
                <th style="padding:10px;">Exercise / Exam &amp; Rule</th>
                <th style="padding:10px;">Date</th>
                <th style="padding:10px;">Net WPM</th>
                <th style="padding:10px;">Gross WPM</th>
                <th style="padding:10px;">Accuracy</th>
                <th style="padding:10px;">Mistakes</th>
                <th style="padding:10px;">Marks</th>
                <th style="padding:10px;">Status</th>
                <th class="rp-no-print" style="padding:10px; text-align:right;">Full Scorecard</th>
              </tr>
            </thead>
            <tbody id="admin-complete-sheet-tbody">
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  modal.style.display = 'flex';
  requestAnimationFrame(() => {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  });
}

export function paginateAdminLeaderboard(direction) {
  const filtered = getFilteredAdminLeaderboardList();
  const totalPages = Math.ceil(filtered.length / ADMIN_LEADERBOARD_PER_PAGE) || 1;

  if (direction === 1 && portalState.currentAdminLeaderboardPage < totalPages) {
    portalState.currentAdminLeaderboardPage++;
  } else if (direction === -1 && portalState.currentAdminLeaderboardPage > 1) {
    portalState.currentAdminLeaderboardPage--;
  }
  renderAdminLeaderboard();
}

export function exportAdminLeaderboardCSV() {
  const filtered = getFilteredAdminLeaderboardList();
  if (!filtered || filtered.length === 0) {
    showToast('⚠️ No leaderboard records match the current filter to export.');
    return;
  }
  const headers = ['Rank', 'UserID', 'UserName', 'ExamName', 'Date', 'NetSpeed_WPM', 'GrossSpeed_WPM', 'Accuracy_Pct', 'MarksObtained', 'Status'];
  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const rows = filtered.map((h, i) => [
    i + 1,
    escapeCsv(h.UserID || h.userId || ''),
    escapeCsv(h.UserName || h.userName || ''),
    escapeCsv(h.ExamName || h.examName || ''),
    escapeCsv(formatLocalDate(h.Date || h.date || h.typingDate || '')),
    escapeCsv(h.NetSpeed ?? h.netSpeed ?? 0),
    escapeCsv(h.GrossSpeed ?? h.grossSpeed ?? 0),
    escapeCsv(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0),
    escapeCsv(h.MarksObtained ?? h.marksObtained ?? '-'),
    escapeCsv(h.Status || h.status || '')
  ].join(','));
  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RP_Skill_Leaderboard_${getLocalDateString()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`✅ Exported ${filtered.length} Leaderboard records to CSV!`);
}

export const INSTITUTE_BATCHES_STORAGE_KEY = 'rp_institute_batches_v2';

export const USER_BATCH_ASSIGNMENTS_KEY = 'rp_user_batch_map_v2';

export function getInstituteBatchesList() {
      const seenLower = new Map();
      const addBatchCandidate = (rawVal) => {
        if (!rawVal) return;
        let parts = [];
        if (Array.isArray(rawVal)) {
          parts = rawVal;
        } else {
          const s = String(rawVal || '').trim();
          if (!s || s === '-') return;
          if (s.startsWith('[')) {
            try {
              const arr = JSON.parse(s);
              if (Array.isArray(arr)) parts = arr;
            } catch (_e) {
              parts = s.split(/[,;|]+/);
            }
          } else {
            parts = s.split(/[,;|]+/);
          }
        }
        parts.forEach(part => {
          const clean = String(part || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
          const low = clean.toLowerCase();
          if (!low || low === '-' || low === 'all' || low === 'all_batches' || low === 'general batch' || low === 'free tier' || low === 'rp-trail') {
            return;
          }
          if (!seenLower.has(low)) {
            seenLower.set(low, clean);
          }
        });
      };

      const ad = portalState.adminData || {};
      const gd = portalState.globalData || {};
      const curRoleInst = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const curPermsInst = String(portalState.currentUser?.adminPermissions || portalState.currentUser?.AdminPermissions || '').trim();
      const isRestrictedInst = curRoleInst === 'admin' && curPermsInst && curPermsInst.toUpperCase() !== 'ALL' && /;(BATCHES|MAT_BATCHES|MAT_BLOCKED)=/i.test(curPermsInst);
      if (isRestrictedInst && Array.isArray(ad.instituteBatches)) {
        ad.instituteBatches.forEach(addBatchCandidate);
        return Array.from(seenLower.values());
      }
      const hasServerBatches = Array.isArray(ad.instituteBatches) || Array.isArray(gd.instituteBatches);

      if (hasServerBatches) {
        if (Array.isArray(ad.instituteBatches)) ad.instituteBatches.forEach(addBatchCandidate);
        if (Array.isArray(gd.instituteBatches)) gd.instituteBatches.forEach(addBatchCandidate);
        return Array.from(seenLower.values());
      }

      try {
        const raw = localStorage.getItem(INSTITUTE_BATCHES_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) parsed.forEach(addBatchCandidate);
        }
      } catch (e) {}

      try {
        if (Array.isArray(ad.batches)) ad.batches.forEach(addBatchCandidate);
        if (Array.isArray(gd.batches)) gd.batches.forEach(addBatchCandidate);
        if (ad.batchMetaMap && typeof ad.batchMetaMap === 'object') Object.keys(ad.batchMetaMap).forEach(addBatchCandidate);
        if (gd.batchMetaMap && typeof gd.batchMetaMap === 'object') Object.keys(gd.batchMetaMap).forEach(addBatchCandidate);
        if (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object') Object.keys(window.rpBatchMetaMap).forEach(addBatchCandidate);
      } catch (e) {}

      return Array.from(seenLower.values());
    }

export function saveInstituteBatchesList(list, syncToServer = true) {
      const seenCi = new Map();
      (list || []).forEach(raw => {
        const clean = String(raw || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
        const low = clean.toLowerCase();
        if (!low || low === '-' || low === 'all' || low === 'all_batches' || low === 'general batch' || low === 'free tier' || low === 'rp-trail') return;
        if (!seenCi.has(low)) seenCi.set(low, clean);
      });
      const cleaned = Array.from(seenCi.values());
      if (portalState.adminData) portalState.adminData.instituteBatches = cleaned;
      if (portalState.globalData) portalState.globalData.instituteBatches = cleaned;
      try {
        localStorage.setItem(INSTITUTE_BATCHES_STORAGE_KEY, JSON.stringify(cleaned));
      } catch (e) {}
      if (syncToServer) {
        watchCloudSyncPromise(
          apiCall('saveInstituteBatches', { batches: cleaned }, true),
          'Batch list saved locally, but cloud sync failed',
          showToast
        );
      }
    }

export function getUserBatchAssignmentsMap() {
      const parsed = readMemoizedJsonStorage(USER_BATCH_ASSIGNMENTS_KEY, {});
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }

export function saveUserBatchAssignmentsMap(map) {
      try {
        localStorage.setItem(USER_BATCH_ASSIGNMENTS_KEY, JSON.stringify(map || {}));
        invalidateMemoizedJsonStorage(USER_BATCH_ASSIGNMENTS_KEY);
      } catch (e) {}
    }

export function normalizeSingleBatchName(name) {
      const s = String(name || '').replace(/^[\[\]"'\s]+|[\[\]"'\s]+$/g, '').replace(/\s+/g, ' ').trim();
      if (!s || s === '-' || s.toLowerCase() === 'general batch' || s.toLowerCase() === 'free tier' || s.toLowerCase() === 'rp-trail') return 'RP-Trail';
      return s;
    }

export function ensureFreeBatchIncluded(arr) {
      const seen = new Set();
      const custom = [];
      (Array.isArray(arr) ? arr : []).forEach(raw => {
        const n = normalizeSingleBatchName(raw);
        if (!n || n.toLowerCase() === 'rp-trail') return;
        const low = n.toLowerCase();
        if (!seen.has(low)) {
          seen.add(low);
          custom.push(n);
        }
      });
      // Assigned custom batches FIRST, permanent free batch RP-Trail always included once
      return [...custom, 'RP-Trail'];
    }

export function parseBatchListValue(rawVal) {
      if (!rawVal) return [];
      let rawItems = [];
      if (Array.isArray(rawVal)) {
        rawItems = rawVal;
      } else {
        const str = String(rawVal).trim();
        if (!str || str === '-') return [];
        if (str.startsWith('[')) {
          try {
            const arr = JSON.parse(str);
            if (Array.isArray(arr)) rawItems = arr;
          } catch (e) {
            rawItems = str.split(/[,;|]+/);
          }
        } else {
          rawItems = str.split(/[,;|]+/);
        }
      }
      const seenCi = new Map();
      rawItems.forEach(item => {
        const norm = normalizeSingleBatchName(item);
        if (!norm) return;
        const low = norm.toLowerCase();
        if (!seenCi.has(low)) seenCi.set(low, norm);
      });
      return Array.from(seenCi.values());
    }

export function getUserAssignedBatchesList(userId, fallbackFromRecord = '') {
      // Authoritative server record takes priority so stale localStorage entries never duplicate or override server batches
      const fromRec = parseBatchListValue(fallbackFromRecord);
      if (fromRec.length > 0) return ensureFreeBatchIncluded(fromRec);
      const map = getUserBatchAssignmentsMap();
      if (userId && map[String(userId)]) {
        const parsed = parseBatchListValue(map[String(userId)]);
        if (parsed.length > 0) return ensureFreeBatchIncluded(parsed);
      }
      return ['RP-Trail'];
    }

export function getUserAssignedBatch(userId, fallbackFromRecord = '') {
      return getUserAssignedBatchesList(userId, fallbackFromRecord).join(', ');
    }

export function evaluateClientMemberBatchAccess(userObj, targetBatch) {
      if (!userObj || !targetBatch) return false;
      const roleLow = String(userObj.role || userObj.Role || '').toLowerCase();
      if (roleLow !== 'member' && !userObj.isMemberAllAccess && !userObj.IsMemberAllAccess) return false;
      const validStr = String(userObj.membershipValidUntil || userObj.MembershipValidUntil || '').trim();
      if (validStr) {
        const exp = new Date(validStr.length === 10 ? validStr + 'T23:59:59' : validStr);
        if (!isNaN(exp.getTime()) && Date.now() > exp.getTime()) return false;
      }
      const normTarget = String(targetBatch).trim().toLowerCase();
      if (normTarget === 'rp-trail' || normTarget === 'all' || normTarget === 'all_batches') return true;

      const scope = String(userObj.memberAccessScope || userObj.MemberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').trim().toUpperCase();
      if (scope === 'ALL_PAST_CURRENT_UPCOMING') return true;

      const batchMetaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object')
        ? window.rpBatchMetaMap
        : ((portalState.globalData && portalState.globalData.batchMetaMap) || (portalState.adminData && portalState.adminData.batchMetaMap) || {});
      const metaKey = Object.keys(batchMetaMap).find(k => k.trim().toLowerCase() === normTarget);
      const batchCreatedStr = metaKey && batchMetaMap[metaKey] ? String(batchMetaMap[metaKey].createdAt || '') : '';
      const batchCreatedMs = batchCreatedStr ? new Date(batchCreatedStr).getTime() : 0;
      const joinStr = String(userObj.memberJoinDate || userObj.MemberJoinDate || '').trim();
      const joinMs = joinStr ? new Date(joinStr).getTime() : 0;
      const includeUpcoming = Boolean(userObj.memberIncludeUpcoming || userObj.MemberIncludeUpcoming || String(userObj.MemberIncludeUpcoming || '').toLowerCase() === 'true');

      if (scope === 'ALL_EXISTING_ONLY') {
        if (!batchCreatedMs || !joinMs) return true;
        return batchCreatedMs <= joinMs + 86400000;
      }
      if (scope === 'CURRENT_AND_UPCOMING') {
        const explicit = String(userObj.memberIncludedBatches || userObj.MemberIncludedBatches || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        if (explicit.includes(normTarget)) return true;
        if (!batchCreatedMs || !joinMs) return true;
        return batchCreatedMs >= (joinMs - 86400000);
      }
      if (scope === 'CUSTOM_SELECTED') {
        const explicit = String(userObj.memberIncludedBatches || userObj.MemberIncludedBatches || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        if (explicit.includes(normTarget)) return true;
        if (includeUpcoming && batchCreatedMs && joinMs && batchCreatedMs >= (joinMs - 86400000)) return true;
        return false;
      }
      return true;
    }

const _adminUsersByIdCache = new WeakMap();

function _findAdminUserByIdFast(userId) {
      const usersArr = portalState.adminData && Array.isArray(portalState.adminData.users) ? portalState.adminData.users : null;
      if (!usersArr || usersArr.length === 0) return null;
      let idxMap = _adminUsersByIdCache.get(usersArr);
      if (!idxMap || idxMap._len !== usersArr.length) {
        idxMap = new Map();
        for (let i = 0; i < usersArr.length; i++) {
          const u = usersArr[i];
          if (!u) continue;
          const idKey = String(u.UserID || u.userId || '');
          if (idKey && !idxMap.has(idKey)) idxMap.set(idKey, u);
        }
        idxMap._len = usersArr.length;
        _adminUsersByIdCache.set(usersArr, idxMap);
      }
      return idxMap.get(String(userId)) || null;
    }

export function userHasBatchAssigned(userId, targetBatch, fallbackFromRecord = '') {
      const targetList = normalizeBatchList(targetBatch);
      if (
        targetList.length === 0 ||
        targetList.some(tb => ['all', 'all_batches', 'public', 'everyone', '-', 'none'].includes(tb.toLowerCase()))
      ) {
        return true;
      }
      // Evaluate granular Member Batch Access Scope (Past / Current / Upcoming / Custom) across ANY of the target batches
      const matchedUser = (portalState.currentUser && String(portalState.currentUser.userId) === String(userId))
        ? portalState.currentUser
        : _findAdminUserByIdFast(userId);

      if (matchedUser && targetList.some(tb => evaluateClientMemberBatchAccess(matchedUser, tb))) {
        return true;
      }
      const list = getUserAssignedBatchesList(userId, fallbackFromRecord);
      if (list.includes('ALL_BATCHES')) return true;
      const userSet = new Set(list.map(b => b.toLowerCase()));
      return targetList.some(tb => userSet.has(tb.toLowerCase()));
    }

export const BATCH_MONITORS_STORAGE_KEY = 'rp_skill_batch_monitors_v1';
export const MAX_MONITORS_PER_BATCH = 3;

export function normalizeBatchMonitorEntry(raw) {
      if (!raw) return null;
      if (typeof raw === 'string') {
        const uid = raw.trim();
        if (!uid) return null;
        return {
          userId: uid,
          userName: uid,
          email: '-',
          mobile: '-',
          monitorType: 'Batch Monitor',
          designation: 'Batch Monitor'
        };
      }
      if (typeof raw !== 'object') return null;
      const uid = String(raw.userId || raw.UserID || raw.targetUserId || '').trim();
      const uname = String(raw.userName || raw.name || raw.Name || uid).trim();
      if (!uid && !uname) return null;
      const mType = String(raw.monitorType || raw.designation || 'Batch Monitor').trim() || 'Batch Monitor';
      return {
        userId: uid || uname,
        userName: uname || uid,
        email: String(raw.email || raw.Email || '-').trim() || '-',
        mobile: String(raw.mobile || raw.Mobile || '-').trim() || '-',
        monitorType: mType,
        designation: mType,
        appointedAt: raw.appointedAt || '',
        appointedBy: raw.appointedBy || ''
      };
    }

function normalizeMonitorListValue(val) {
      if (!val) return [];
      const arr = Array.isArray(val) ? val : [val];
      const byUid = new Map();
      arr.forEach(item => {
        const norm = normalizeBatchMonitorEntry(item);
        if (!norm) return;
        const key = String(norm.userId || norm.userName).trim().toLowerCase();
        if (!key) return;
        if (byUid.has(key)) {
          const prev = byUid.get(key);
          byUid.set(key, {
            ...prev,
            ...norm,
            userName: (norm.userName && norm.userName !== norm.userId) ? norm.userName : (prev.userName || norm.userName),
            email: (norm.email && norm.email !== '-') ? norm.email : (prev.email || '-'),
            mobile: (norm.mobile && norm.mobile !== '-') ? norm.mobile : (prev.mobile || '-')
          });
        } else if (byUid.size < MAX_MONITORS_PER_BATCH) {
          byUid.set(key, norm);
        }
      });
      return Array.from(byUid.values()).slice(0, MAX_MONITORS_PER_BATCH);
    }

export function mergeBatchMonitorsMaps(baseMap = {}, incomingMap = {}) {
      const merged = {};
      const allKeys = new Set([
        ...Object.keys(baseMap && typeof baseMap === 'object' ? baseMap : {}),
        ...Object.keys(incomingMap && typeof incomingMap === 'object' ? incomingMap : {})
      ]);
      allKeys.forEach(batchName => {
        const bKey = String(batchName || '').trim();
        if (!bKey) return;
        const baseHas = baseMap && Object.prototype.hasOwnProperty.call(baseMap, bKey);
        const incHas = incomingMap && Object.prototype.hasOwnProperty.call(incomingMap, bKey);
        const baseList = baseHas ? normalizeMonitorListValue(baseMap[bKey]) : [];
        const incList = incHas ? normalizeMonitorListValue(incomingMap[bKey]) : [];
        // Combine unique monitors from both sources, preferring richer metadata, capped at MAX_MONITORS_PER_BATCH
        const combined = normalizeMonitorListValue([...baseList, ...incList]);
        if (combined.length > 0) {
          merged[bKey] = combined;
        }
      });
      return merged;
    }

export function getBatchMonitorsMap() {
      let localMap = {};
      let localExplicitEmpty = new Set();
      try {
        const parsed = readMemoizedJsonStorage(BATCH_MONITORS_STORAGE_KEY, null);
        if (parsed && typeof parsed === 'object') {
          localMap = parsed;
          Object.keys(parsed).forEach(k => {
            if (Array.isArray(parsed[k]) && parsed[k].length === 0) {
              localExplicitEmpty.add(k);
            }
          });
        }
      } catch (e) {}
      const rawServerAdminMap = portalState.adminData && (portalState.adminData.batchMonitorsMap || portalState.adminData.batchMonitors);
      const rawServerGlobalMap = portalState.globalData && (portalState.globalData.batchMonitorsMap || portalState.globalData.batchMonitors);
      const hasServerAdminMap = Boolean(rawServerAdminMap && typeof rawServerAdminMap === 'object');
      const hasServerGlobalMap = Boolean(rawServerGlobalMap && typeof rawServerGlobalMap === 'object');
      const baseMap = hasServerAdminMap
        ? mergeBatchMonitorsMaps({}, rawServerAdminMap)
        : (hasServerGlobalMap ? mergeBatchMonitorsMaps({}, rawServerGlobalMap) : mergeBatchMonitorsMaps({}, localMap));
      // Respect explicit local removals where a batch was cleared to []
      localExplicitEmpty.forEach(k => {
        delete baseMap[k];
      });
      return baseMap;
    }

export function getBatchMonitorsList(batchName, mapOverride = null) {
      if (!batchName) return [];
      const map = (mapOverride && typeof mapOverride === 'object') ? mapOverride : getBatchMonitorsMap();
      const targetLower = String(batchName).trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(map, batchName)) {
        return normalizeMonitorListValue(map[batchName]);
      }
      const matchedKey = Object.keys(map).find(k => String(k || '').trim().toLowerCase() === targetLower);
      return matchedKey ? normalizeMonitorListValue(map[matchedKey]) : [];
    }

export function saveBatchMonitorsMap(mapObj) {
      const normalized = {};
      if (mapObj && typeof mapObj === 'object') {
        Object.keys(mapObj).forEach(k => {
          const bKey = String(k || '').trim();
          if (!bKey) return;
          if (Array.isArray(mapObj[k]) && mapObj[k].length === 0) {
            normalized[bKey] = [];
            return;
          }
          const list = normalizeMonitorListValue(mapObj[k]);
          if (list.length > 0) normalized[bKey] = list;
        });
      }
      try {
        localStorage.setItem(BATCH_MONITORS_STORAGE_KEY, JSON.stringify(normalized));
        invalidateMemoizedJsonStorage(BATCH_MONITORS_STORAGE_KEY);
      } catch (e) {}
      const cleanForMemory = {};
      Object.keys(normalized).forEach(k => {
        if (Array.isArray(normalized[k]) && normalized[k].length > 0) {
          cleanForMemory[k] = normalized[k];
        }
      });
      if (portalState.globalData && typeof portalState.globalData === 'object') {
        portalState.globalData.batchMonitorsMap = cleanForMemory;
        portalState.globalData.batchMonitors = cleanForMemory;
      }
      if (portalState.adminData && typeof portalState.adminData === 'object') {
        portalState.adminData.batchMonitorsMap = cleanForMemory;
        portalState.adminData.batchMonitors = cleanForMemory;
      }
      window._serverOfficialContactsCache = null;
    }

export function getUserMonitorBatchesList(userId) {
      if (!userId) return [];
      const uidStr = String(userId).trim().toLowerCase();
      const map = getBatchMonitorsMap();
      const seen = new Set();
      const batches = [];
      const pushUnique = (name) => {
        const clean = String(name || '').trim();
        const key = clean.toLowerCase();
        if (clean && !seen.has(key)) {
          seen.add(key);
          batches.push(clean);
        }
      };
      Object.keys(map).forEach(batchName => {
        const list = getBatchMonitorsList(batchName, map);
        if (list.some(entry => String(entry.userId || '').trim().toLowerCase() === uidStr)) {
          pushUnique(batchName);
        }
      });
      const cu = portalState.currentUser;
      const cuUid = String(cu?.userId || cu?.UserID || '').trim().toLowerCase();
      if (cu && cuUid && cuUid === uidStr) {
        resolveMonitoredBatchesForUser(cu, map).forEach(pushUnique);
      }
      return batches;
    }

export function isUserMonitorForBatch(userId, batchName) {
      if (!userId || !batchName) return false;
      const uidStr = String(userId).trim().toLowerCase();
      const list = getBatchMonitorsList(batchName);
      return list.some(entry => String(entry.userId || '').trim().toLowerCase() === uidStr);
    }

export async function appointBatchMonitor(batchName, userId, userName = '', monitorType = '') {
      if (!batchName) {
        showToast('⚠️ Please select a Batch to appoint a Monitor.');
        return;
      }
      if (!userId) {
        showToast('⚠️ Please select an Instructor or Top-Performing Student to appoint as Batch Monitor.');
        return;
      }

      const map = getBatchMonitorsMap();
      const currentList = getBatchMonitorsList(batchName, map);
      const targetUidStr = String(userId).trim();
      const existingIdx = currentList.findIndex(m => String(m.userId || '').trim().toLowerCase() === targetUidStr.toLowerCase());

      if (existingIdx === -1 && currentList.length >= MAX_MONITORS_PER_BATCH) {
        showToast(`⚠️ Maximum ${MAX_MONITORS_PER_BATCH} Batch Monitors can be appointed for "${batchName}". Remove an existing monitor first.`);
        return;
      }

      let resolvedName = userName;
      let existingRecordBatch = '';
      let resolvedRole = '';
      let resolvedEmail = '-';
      let resolvedMobile = '-';
      if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const uObj = portalState.adminData.users.find(u => String(u.UserID || u.userId) === targetUidStr);
        if (uObj) {
          if (!resolvedName) resolvedName = uObj.Name || uObj.name || targetUidStr;
          existingRecordBatch = uObj.Batch || uObj.batch || '';
          resolvedRole = String(uObj.Role || uObj.role || '');
          resolvedEmail = String(uObj.Email || uObj.email || '-');
          resolvedMobile = String(uObj.Mobile || uObj.mobile || '-');
        }
      }
      if (!resolvedName) resolvedName = targetUidStr;

      const typeSel = document.getElementById('admin-appoint-monitor-type-select') || document.getElementById('admin-appoint-monitor-role-type');
      const finalMonitorType = monitorType || (typeSel ? typeSel.value : '') ||
        (/admin|teacher|instructor|faculty/i.test(resolvedRole) ? 'Batch Instructor Monitor' : 'Top-Performing Student Monitor');

      // Ensure the appointed monitor is also a member of that batch
      const curBatches = getUserAssignedBatchesList(targetUidStr, existingRecordBatch);
      if (!curBatches.includes(batchName)) {
        await saveUserMultipleBatches(targetUidStr, [...curBatches, batchName], resolvedName);
        if (normalizeSingleBatchName(batchName).toLowerCase() !== 'rp-trail') {
          createManualBatchZeroInvoice(targetUidStr, batchName, resolvedName, '', {
            remarks: 'Manual Batch Assigned via Monitor Appointment [₹0_FREE]'
          });
        }
      }

      const newEntry = {
        userId: targetUidStr,
        userName: resolvedName,
        email: resolvedEmail,
        mobile: resolvedMobile,
        monitorType: finalMonitorType,
        designation: finalMonitorType,
        appointedAt: new Date().toISOString(),
        appointedBy: portalState.currentUser ? (portalState.currentUser.name || portalState.currentUser.userId) : 'Admin'
      };

      const nextList = [...currentList];
      if (existingIdx >= 0) {
        nextList[existingIdx] = newEntry;
      } else {
        nextList.push(newEntry);
      }
      map[batchName] = nextList.slice(0, MAX_MONITORS_PER_BATCH);
      saveBatchMonitorsMap(map);

      populateAllBatchSelectDropdowns();
      if (typeof window.populateMonitorCandidatesForSelectedBatch === 'function') {
        window.populateMonitorCandidatesForSelectedBatch();
      }
      renderAdminUsers();
      renderDailyPracticeGoalUI();
      if (typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub();
      if (typeof renderHelpAdminContacts === 'function') renderHelpAdminContacts(false);
      logPortalAction('APPOINT_BATCH_MONITOR', `Appointed ${resolvedName} (${targetUidStr}) as ${finalMonitorType} for "${batchName}" (${map[batchName].length}/${MAX_MONITORS_PER_BATCH})`);
      watchCloudSyncPromise(
        apiCall('appointBatchMonitor', {
          targetUserId: targetUidStr,
          userName: resolvedName,
          batchName: batchName,
          monitorType: finalMonitorType,
          designation: finalMonitorType,
          monitorsList: map[batchName],
          maxMonitors: MAX_MONITORS_PER_BATCH,
          isMonitor: true
        }, true),
        'Batch monitor updated locally, but cloud sync failed',
        showToast
      );
      showToast(`🎖️ Appointed ${resolvedName} (${finalMonitorType}) for "${batchName}" (${map[batchName].length}/${MAX_MONITORS_PER_BATCH} Monitors)!`);
    }

export async function removeBatchMonitorAppointment(batchName, targetUserIdOrSkip = '', skipConfirm = false) {
      if (!batchName) return;
      let targetUserId = '';
      let confirmed = Boolean(skipConfirm);
      if (typeof targetUserIdOrSkip === 'boolean') {
        confirmed = targetUserIdOrSkip;
      } else if (targetUserIdOrSkip) {
        targetUserId = String(targetUserIdOrSkip).trim();
      }

      const map = getBatchMonitorsMap();
      const currentList = getBatchMonitorsList(batchName, map);
      if (currentList.length === 0) return;

      const targetEntry = targetUserId
        ? currentList.find(m => String(m.userId || '').trim().toLowerCase() === targetUserId.toLowerCase())
        : (currentList.length === 1 ? currentList[0] : null);

      const labelTarget = targetEntry ? (targetEntry.userName || targetEntry.userId) : `all ${currentList.length} Batch Monitors`;

      if (!confirmed && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete(
          'Remove Batch Monitor?',
          `Remove ${labelTarget} as Batch Monitor from "${batchName}"?`,
          () => removeBatchMonitorAppointment(batchName, targetUserId, true)
        );
        return;
      }

      const removedEntries = targetUserId
        ? currentList.filter(m => String(m.userId || '').trim().toLowerCase() === targetUserId.toLowerCase())
        : currentList;
      if (removedEntries.length === 0) return;

      const remaining = targetUserId
        ? currentList.filter(m => String(m.userId || '').trim().toLowerCase() !== targetUserId.toLowerCase())
        : [];

      map[batchName] = remaining;
      saveBatchMonitorsMap(map);

      populateAllBatchSelectDropdowns();
      if (typeof window.populateMonitorCandidatesForSelectedBatch === 'function') {
        window.populateMonitorCandidatesForSelectedBatch();
      }
      renderAdminUsers();
      renderDailyPracticeGoalUI();
      if (typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub();
      if (typeof renderHelpAdminContacts === 'function') renderHelpAdminContacts(false);

      removedEntries.forEach(prevEntry => {
        logPortalAction('REMOVE_BATCH_MONITOR', `Removed Batch Monitor (${prevEntry.userName || prevEntry.userId}) from "${batchName}"`);
        watchCloudSyncPromise(
          apiCall('appointBatchMonitor', {
            targetUserId: prevEntry.userId || '',
            userName: prevEntry.userName || '',
            batchName: batchName,
            monitorsList: remaining,
            isMonitor: false
          }, true),
          'Batch monitor removal saved locally, but cloud sync failed',
          showToast
        );
      });
      showToast(`🗑️ Removed ${labelTarget} from "${batchName}" (${remaining.length}/${MAX_MONITORS_PER_BATCH} Monitors remaining).`);
    }

export async function appointMonitorFromToolbar() {
      const userSel = document.getElementById('admin-appoint-monitor-user-select');
      const batchSel = document.getElementById('admin-appoint-monitor-batch-select');
      const typeSel = document.getElementById('admin-appoint-monitor-type-select') || document.getElementById('admin-appoint-monitor-role-type');
      const userId = userSel ? userSel.value : '';
      const batchName = batchSel ? batchSel.value : '';
      const monitorType = typeSel ? typeSel.value : 'Top-Performing Student Monitor';
      if (!userId) {
        showToast('⚠️ Please select an Instructor or Top-Performing Student from the dropdown first.');
        return;
      }
      if (!batchName) {
        showToast('⚠️ Please select a Batch for this Monitor.');
        return;
      }
      const selectedOption = userSel.options[userSel.selectedIndex];
      const userName = selectedOption ? (selectedOption.getAttribute('data-uname') || '') : '';
      await appointBatchMonitor(batchName, userId, userName, monitorType);
      if (batchSel) batchSel.value = '';
      if (userSel) {
        userSel.value = '';
        userSel.disabled = true;
        userSel.innerHTML = '<option value="">-- Choose a Batch First --</option>';
      }
    }

export async function autoAssignTopPerformerAsBatchMonitor() {
      const batchSel = document.getElementById('admin-appoint-monitor-batch-select');
      const batchName = batchSel && batchSel.value ? batchSel.value : (getInstituteBatchesList()[0] || '');
      if (!batchName) {
        showToast('⚠️ Please select a target Batch first to auto-pick its top-performing student.');
        return;
      }
      const existingMonitors = getBatchMonitorsList(batchName);
      if (existingMonitors.length >= MAX_MONITORS_PER_BATCH) {
        showToast(`⚠️ "${batchName}" already has the maximum ${MAX_MONITORS_PER_BATCH} Batch Monitors appointed.`);
        return;
      }
      const existingMonitorIds = new Set(existingMonitors.map(m => String(m.userId || '').trim().toLowerCase()));

      const users = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
      const allHist = (portalState.adminData && Array.isArray(portalState.adminData.history))
        ? portalState.adminData.history
        : ((portalState.adminData && Array.isArray(portalState.adminData.results))
          ? portalState.adminData.results
          : ((portalState.globalData && Array.isArray(portalState.globalData.history)) ? portalState.globalData.history : (portalState.allTestHistoryList || [])));

      const batchStudents = users.filter(u => {
        const uid = String(u.UserID || u.userId || '').trim();
        if (!uid || existingMonitorIds.has(uid.toLowerCase())) return false;
        const bList = getUserAssignedBatchesList(uid, u.Batch || u.batch || '');
        return bList.includes(batchName);
      });
      const candidatePool = batchStudents.length > 0
        ? batchStudents
        : users.filter(u => !existingMonitorIds.has(String(u.UserID || u.userId || '').trim().toLowerCase()));
      if (candidatePool.length === 0) {
        showToast('⚠️ No remaining students found to evaluate for top performer.');
        return;
      }

      let bestUser = null;
      let bestScore = -1;
      candidatePool.forEach(u => {
        const uid = String(u.UserID || u.userId || '').trim();
        const uTests = allHist.filter(h => String(h.UserID || h.userId || '').trim() === uid);
        const avgWpm = uTests.length > 0
          ? (uTests.reduce((acc, r) => acc + (parseFloat(r.WPM || r.wpm || r.NetSpeed || r.netSpeed) || 0), 0) / uTests.length)
          : 0;
        const avgAcc = uTests.length > 0
          ? (uTests.reduce((acc, r) => acc + (parseFloat(r.Accuracy || r.accuracy || r.AccuracyPercentage) || 0), 0) / uTests.length)
          : 0;
        const composite = (avgWpm * 1.2) + avgAcc + Math.min(25, uTests.length * 2);
        if (composite > bestScore) {
          bestScore = composite;
          bestUser = u;
        }
      });

      if (!bestUser) {
        showToast('⚠️ Could not determine top student for this batch.');
        return;
      }
      const bestUid = String(bestUser.UserID || bestUser.userId || '');
      const bestName = String(bestUser.Name || bestUser.name || bestUid);
      const typeSel = document.getElementById('admin-appoint-monitor-type-select') || document.getElementById('admin-appoint-monitor-role-type');
      if (typeSel) typeSel.value = 'Top-Performing Student Monitor';
      await appointBatchMonitor(batchName, bestUid, bestName, 'Top-Performing Student Monitor');
    }

export const BATCH_GROUP_MESSAGES_STORAGE_KEY = 'rp_skill_batch_group_messages_v1';

export const batchDiscussionRealtimeChannel = (typeof BroadcastChannel !== 'undefined')
      ? new BroadcastChannel('rp_skill_batch_discussion_channel')
      : null;

window.currentDashboardMonitoredBatch = '';

window.currentBatchMonitoringHubTab = 'progress';

window.currentBatchCommsChannel = 'directives';

window._activeAdminBatchDiscussionCategory = 'ALL';

export function normalizeBatchMessageItem(raw, fallbackBatch = 'RP-Trail') {
      if (!raw || typeof raw !== 'object') return null;
      const id = String(raw.id || raw.messageId || raw.msgId || ('bmsg_' + Date.now()));
      if (/^(bmsg_seed|seed_|sample_|demo_)/i.test(id)) return null;
      const rawBatch = String(raw.batchName || fallbackBatch || 'RP-Trail').trim();
      const batchName = (rawBatch.toLowerCase() === 'general batch' || rawBatch.toLowerCase() === 'free tier') ? 'RP-Trail' : rawBatch;
      const authorId = String(raw.authorId || raw.senderId || raw.userId || 'ADMIN').trim();
      const authorName = String(raw.authorName || raw.senderName || raw.userName || authorId).trim();
      const authorRole = String(raw.authorRole || raw.senderRole || 'Instructor / Admin').trim();
      const tag = String(raw.tag || raw.msgType || 'announcement').toLowerCase().trim();
      const visibility = String(raw.visibility || (tag === 'private_query' || tag === 'chat' ? 'private_monitor' : 'directive')).toLowerCase().trim();
      const pinned = Boolean(raw.pinned !== undefined ? raw.pinned : raw.isPinned);
      const message = String(raw.message || raw.messageText || '').trim();
      if (!message) return null;
      return {
        id,
        batchName,
        authorId,
        authorName,
        authorRole,
        visibility,
        recipientMonitorId: String(raw.recipientMonitorId || '').trim(),
        recipientMonitorName: String(raw.recipientMonitorName || 'Appointed Batch Monitor').trim(),
        studentUserId: String(raw.studentUserId || authorId).trim(),
        studentUserName: String(raw.studentUserName || authorName).trim(),
        status: String(raw.status || (visibility === 'private_monitor' ? 'open' : 'published')).toLowerCase(),
        replies: Array.isArray(raw.replies) ? raw.replies : [],
        isMonitorPost: Boolean(raw.isMonitorPost || /Admin|Superadmin|Instructor|Monitor|Mentor/i.test(authorRole)),
        tag: visibility === 'private_monitor' ? 'private_query' : tag,
        pinned: visibility === 'private_monitor' ? false : pinned,
        message,
        targetWpm: String(raw.targetWpm || '').trim(),
        targetAcc: String(raw.targetAcc || '').trim(),
        targetDeadline: String(raw.targetDeadline || '').trim(),
        timestamp: raw.timestamp || raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || raw.timestamp || new Date().toISOString()
      };
    }

export function convertRawSourceToBatchMessagesMap(source) {
      const out = {};
      if (!source) return out;
      if (Array.isArray(source)) {
        source.forEach(item => {
          const norm = normalizeBatchMessageItem(item, item && item.batchName ? item.batchName : 'RP-Trail');
          if (!norm) return;
          if (!Array.isArray(out[norm.batchName])) out[norm.batchName] = [];
          out[norm.batchName].push(norm);
        });
      } else if (typeof source === 'object') {
        Object.keys(source).forEach(bKey => {
          const arr = source[bKey];
          if (Array.isArray(arr)) {
            out[bKey] = arr.map(it => normalizeBatchMessageItem(it, bKey)).filter(Boolean);
          }
        });
      }
      return out;
    }

export function getBatchGroupMessagesMap() {
      let localMap = {};
      try {
        const raw = localStorage.getItem(BATCH_GROUP_MESSAGES_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          localMap = convertRawSourceToBatchMessagesMap(parsed);
        }
      } catch (e) {}
      const serverGlobal = convertRawSourceToBatchMessagesMap(portalState.globalData && portalState.globalData.batchGroupMessages);
      const serverAdmin = convertRawSourceToBatchMessagesMap(portalState.adminData && portalState.adminData.batchGroupMessages);
      const merged = {};
      const allKeys = new Set([
        ...getInstituteBatchesList(),
        ...Object.keys(serverGlobal),
        ...Object.keys(serverAdmin),
        ...Object.keys(localMap)
      ]);
      allKeys.forEach(batchName => {
        const listA = Array.isArray(serverGlobal[batchName]) ? serverGlobal[batchName] : [];
        const listB = Array.isArray(serverAdmin[batchName]) ? serverAdmin[batchName] : [];
        const listC = Array.isArray(localMap[batchName]) ? localMap[batchName] : [];
        const byId = new Map();
        [...listA, ...listB, ...listC].forEach(msg => {
          if (msg && msg.id) {
            const existing = byId.get(String(msg.id));
            if (!existing || ((msg.replies && msg.replies.length) >= ((existing.replies && existing.replies.length) || 0))) {
              byId.set(String(msg.id), msg);
            }
          }
        });
        merged[batchName] = Array.from(byId.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
      });
      return merged;
    }

export function saveBatchGroupMessagesMap(mapObj, broadcastRealtime = true) {
      try {
        localStorage.setItem(BATCH_GROUP_MESSAGES_STORAGE_KEY, JSON.stringify(mapObj || {}));
      } catch (e) {}
      if (portalState.globalData && typeof portalState.globalData === 'object') portalState.globalData.batchGroupMessages = mapObj || {};
      if (portalState.adminData && typeof portalState.adminData === 'object') portalState.adminData.batchGroupMessages = mapObj || {};
      if (broadcastRealtime && batchDiscussionRealtimeChannel) {
        try {
          batchDiscussionRealtimeChannel.postMessage({
            type: 'BATCH_DISCUSSION_SYNC',
            timestamp: Date.now()
          });
        } catch (e) {}
      }
    }

if (batchDiscussionRealtimeChannel) {
      batchDiscussionRealtimeChannel.onmessage = (ev) => {
        if (ev && ev.data && ev.data.type === 'BATCH_DISCUSSION_SYNC') {
          if (typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub();
          if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
          if (ev.data.toastText) showToast(ev.data.toastText);
        }
      };
    }

window.addEventListener('storage', (ev) => {
      if (ev && ev.key === BATCH_GROUP_MESSAGES_STORAGE_KEY) {
        if (typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub();
        if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
      }
    });

export async function pollRealtimeBatchDiscussionMessages(manualSync = false) {
      if (!portalState.currentUser || document.hidden) return;
      const res = await apiCall('getBatchGroupMessages', { userId: portalState.currentUser.userId }, true);
      if (res && res.success) {
        if (res.batchMonitorsMap && typeof res.batchMonitorsMap === 'object') {
          if (portalState.globalData) portalState.globalData.batchMonitorsMap = res.batchMonitorsMap;
          if (portalState.adminData) portalState.adminData.batchMonitorsMap = res.batchMonitorsMap;
          saveBatchMonitorsMap(res.batchMonitorsMap);
        }
        if (Array.isArray(res.batchGroupMessages)) {
          const incomingMap = convertRawSourceToBatchMessagesMap(res.batchGroupMessages);
          const curMap = getBatchGroupMessagesMap();
          Object.keys(incomingMap).forEach(bKey => {
            const byId = new Map();
            [...(curMap[bKey] || []), ...(incomingMap[bKey] || [])].forEach(m => {
              if (m && m.id) byId.set(String(m.id), m);
            });
            curMap[bKey] = Array.from(byId.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
          });
          saveBatchGroupMessagesMap(curMap, false);
        }
        renderDashboardBatchMonitoringHub();
        if (portalState.activeTab === 'admin' && typeof renderAdminBatchDiscussionBoard === 'function') {
          renderAdminBatchDiscussionBoard();
        }
        if (manualSync) {
          showToast('🟢 Real-Time Batch Feed & Monitor Queries synced!');
        }
      }
    }

if (window._batchCommsRealtimePollId) clearInterval(window._batchCommsRealtimePollId);

window._batchCommsRealtimePollId = setInterval(() => {
      if (!portalState.currentUser || document.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      const onBatchHub = portalState.activeTab === 'batchhub';
      const adminDiscussPane = portalState.activeTab === 'admin' ? document.getElementById('admin-sub-batch-discussion') : null;
      const onAdminDiscuss = Boolean(adminDiscussPane && adminDiscussPane.style.display !== 'none');
      if (onBatchHub || onAdminDiscuss) {
        pollRealtimeBatchDiscussionMessages(false);
      }
    }, 30000);

export function switchDashboardMonitoredBatch(batchName) {
      window.currentDashboardMonitoredBatch = String(batchName || '').trim();
      renderDashboardBatchMonitoringHub();
      if (typeof window.renderBatchPollsWidget === 'function') window.renderBatchPollsWidget();
      if (typeof window.renderBatchShorthandDoubtWall === 'function') window.renderBatchShorthandDoubtWall();
      if (typeof window.renderShorthandPadsGallery === 'function') window.renderShorthandPadsGallery('batchhub');
    }

export function switchBatchMonitoringHubTab(tabName) {
      const targetTab = tabName === 'comms' ? 'comms' : 'progress';
      window.currentBatchMonitoringHubTab = targetTab;
      if (typeof window.switchBatchHubSubtab === 'function') {
        window.switchBatchHubSubtab(targetTab);
        return;
      }
      const progPane = document.getElementById('batch-monitoring-pane-progress');
      const commsPane = document.getElementById('batch-monitoring-pane-comms');
      if (progPane) progPane.style.display = targetTab === 'progress' ? 'block' : 'none';
      if (commsPane) commsPane.style.display = targetTab === 'comms' ? 'block' : 'none';
      if (targetTab === 'comms') {
        renderDashboardBatchMonitoringHub();
      }
    }

export function switchBatchCommsChannel(channelName) {
      window.currentBatchCommsChannel = channelName === 'private_queries' ? 'private_queries' : 'directives';
      renderDashboardBatchMonitoringHub();
    }

export function formatBatchDiscussionTargetPillsHtml(m) {
      if (!m) return '';
      const pills = [];
      if (m.targetWpm && m.targetWpm !== '-') {
        pills.push(`<span style="display:inline-flex; align-items:center; gap:4px; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(37,99,235,0.12); color:#1d4ed8; border:1px solid rgba(37,99,235,0.3);"><i class="fa-solid fa-gauge-high"></i> Target Speed: ${escapeHtml(String(m.targetWpm))}</span>`);
      }
      if (m.targetAcc && m.targetAcc !== '-') {
        pills.push(`<span style="display:inline-flex; align-items:center; gap:4px; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(16,185,129,0.12); color:#047857; border:1px solid rgba(16,185,129,0.3);"><i class="fa-solid fa-bullseye"></i> Min Accuracy: ${escapeHtml(String(m.targetAcc))}</span>`);
      }
      if (m.targetDeadline && m.targetDeadline !== '-') {
        pills.push(`<span style="display:inline-flex; align-items:center; gap:4px; font-size:10.5px; font-weight:800; padding:2px 8px; border-radius:6px; background:rgba(245,158,11,0.15); color:#b45309; border:1px solid rgba(245,158,11,0.35);"><i class="fa-regular fa-clock"></i> Deadline: ${escapeHtml(String(m.targetDeadline))}</span>`);
      }
      if (pills.length === 0) return '';
      return `<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:5px;">${pills.join('')}</div>`;
    }

export function renderPrivateQueryRepliesHtml(m, activeBatch, canReply) {
      const replies = Array.isArray(m.replies) ? m.replies : [];
      const escJsAttr = (val) => escapeHtml(String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const rawMsgId = String(m.id || '');
      const safeMsgIdAttr = escapeHtml(rawMsgId);
      const safeMsgIdJs = escJsAttr(rawMsgId);
      const safeBatchJs = escJsAttr(activeBatch || m.batchName || 'RP-Trail');
      const statusVal = String(m.status || 'open').toLowerCase();
      const isResolved = statusVal === 'resolved';

      const repliesListHtml = replies.length > 0
        ? `<div style="margin-top: 8px; padding-left: 10px; border-left: 2.5px solid #8b5cf6; display: flex; flex-direction: column; gap: 6px;">
            ${replies.map(r => {
              const rTime = r.timestamp ? new Date(r.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
              const isMentorReply = /Monitor|Instructor|Admin|Superadmin/i.test(String(r.authorRole || ''));
              return `<div style="padding: 6px 10px; border-radius: 8px; background: ${isMentorReply ? 'rgba(124,58,237,0.09)' : 'var(--surface)'}; border: 1px solid ${isMentorReply ? 'rgba(124,58,237,0.28)' : 'var(--border)'}; font-size: 11.5px;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 2px;">
                  <strong style="color: ${isMentorReply ? '#6d28d9' : 'var(--secondary)'};">${escapeHtml(String(r.authorName || 'Batch Monitor'))}</strong>
                  <span style="font-size: 9.5px; font-weight: 800; padding: 1px 6px; border-radius: 6px; background: ${isMentorReply ? '#ede9fe' : '#f1f5f9'}; color: ${isMentorReply ? '#6d28d9' : '#475569'};">${escapeHtml(String(r.authorRole || 'Monitor'))}</span>
                  <span style="font-size: 9.5px; color: var(--text-muted); margin-left: auto;">${escapeHtml(rTime)}</span>
                </div>
                <div style="color: var(--text-main); line-height: 1.4;">${escapeHtml(String(r.message || ''))}</div>
              </div>`;
            }).join('')}
          </div>`
        : '';

      const replyBoxHtml = canReply
        ? `<div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; align-items: center;">
            <input type="text" id="reply-input-${safeMsgIdAttr}" class="form-control" placeholder="Write a real-time reply in this private query thread..." style="flex: 1; min-width: min(100%, 180px); font-size: 11.5px; padding: 5px 10px; min-height: 30px;" onkeydown="if(event.key==='Enter'){ event.preventDefault(); replyToBatchMonitorPrivateQuery('${safeMsgIdJs}', '${safeBatchJs}'); }">
            <button type="button" class="btn btn-primary btn-sm" style="padding: 5px 11px; font-size: 11px; background: #7c3aed; border: none;" onclick="replyToBatchMonitorPrivateQuery('${safeMsgIdJs}', '${safeBatchJs}')">
              <i class="fa-solid fa-reply"></i> Reply
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="padding: 5px 9px; font-size: 10.5px; font-weight: 800; color: ${isResolved ? '#d97706' : '#059669'};" onclick="resolveBatchMonitorPrivateQuery('${safeMsgIdJs}', '${safeBatchJs}', '${isResolved ? 'open' : 'resolved'}')">
              <i class="fa-solid ${isResolved ? 'fa-rotate-left' : 'fa-circle-check'}"></i> ${isResolved ? 'Reopen' : 'Mark Resolved'}
            </button>
          </div>`
        : '';

      return repliesListHtml + replyBoxHtml;
    }

export async function replyToBatchMonitorPrivateQuery(messageId, batchName) {
      if (!portalState.currentUser || !messageId) return;
      const inp = document.getElementById(`reply-input-${messageId}`) || document.getElementById(`admin-reply-input-${messageId}`);
      const text = inp ? inp.value.trim() : '';
      if (!text) {
        showToast('⚠️ Please enter a reply message.');
        if (inp) inp.focus();
        return;
      }

      const uid = String(portalState.currentUser.userId || '').trim();
      const roleLower = String(portalState.currentUser.role || '').toLowerCase();
      const isAdminUser = ['admin', 'superadmin', 'instructor'].includes(roleLower);
      const isMonitor = isUserMonitorForBatch(uid, batchName);
      const replierRole = isAdminUser
        ? (roleLower === 'superadmin' ? 'Chief Instructor / Superadmin' : 'Batch Instructor / Admin')
        : (isMonitor ? `Appointed Batch Monitor (${batchName})` : 'Student');

      const allMsgsMap = getBatchGroupMessagesMap();
      const list = Array.isArray(allMsgsMap[batchName]) ? allMsgsMap[batchName] : [];
      const targetMsg = list.find(m => String(m.id) === String(messageId));
      const nowIso = new Date().toISOString();
      if (targetMsg) {
        if (!Array.isArray(targetMsg.replies)) targetMsg.replies = [];
        targetMsg.replies.push({
          replyId: 'RPL-' + Date.now(),
          authorId: uid,
          authorName: portalState.currentUser.name || uid,
          authorRole: replierRole,
          message: text,
          timestamp: nowIso
        });
        targetMsg.status = (isAdminUser || isMonitor) ? 'replied' : 'open';
        targetMsg.updatedAt = nowIso;
        saveBatchGroupMessagesMap(allMsgsMap, true);
      }

      if (inp) inp.value = '';
      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();

      await apiCall('replyBatchGroupMessage', {
        messageId,
        batchName,
        replyText: text,
        replierId: uid,
        replierName: portalState.currentUser.name || uid,
        replierRole,
        status: (isAdminUser || isMonitor) ? 'replied' : 'open'
      }, true);
      showToast('💬 Real-time reply sent!');
    }

export async function resolveBatchMonitorPrivateQuery(messageId, batchName, nextStatus = 'resolved') {
      if (!portalState.currentUser || !messageId) return;
      const allMsgsMap = getBatchGroupMessagesMap();
      const list = Array.isArray(allMsgsMap[batchName]) ? allMsgsMap[batchName] : [];
      const targetMsg = list.find(m => String(m.id) === String(messageId));
      if (targetMsg) {
        targetMsg.status = nextStatus;
        saveBatchGroupMessagesMap(allMsgsMap, true);
      }
      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
      await apiCall('replyBatchGroupMessage', {
        messageId,
        batchName,
        status: nextStatus,
        replierId: portalState.currentUser.userId || '',
        replierName: portalState.currentUser.name || 'Batch Monitor'
      }, true);
      showToast(nextStatus === 'resolved' ? '✅ Query marked as Resolved!' : '🔄 Query reopened.');
    }

export function renderDashboardBatchMonitoringHub() {
      const card = document.getElementById('dashboard-batch-monitoring-card');
      if (!card || !portalState.currentUser) return;

      const uid = String(portalState.currentUser.userId || '').trim();
      const roleLower = String(portalState.currentUser.role || '').toLowerCase();
      const isAdminUser = ['admin', 'superadmin', 'instructor'].includes(roleLower);
      const monitorBatches = getUserMonitorBatchesList(uid);
      const userMemberBatches = getUserAssignedBatchesList(uid, portalState.currentUser.batch || '');
      const allInstituteBatches = getInstituteBatchesList();

      const hubAdminScope = roleLower === 'admin'
        ? getRestrictedAdminBatchScope(getEffectiveAdminRawPermissionsString(portalState.currentUser))
        : { isRestricted: false, allowedBatches: [] };
      const accessibleBatches = isAdminUser
        ? (hubAdminScope.isRestricted
            ? allInstituteBatches.filter(b => isBatchAllowedForRestrictedAdmin(hubAdminScope, b))
            : allInstituteBatches)
        : Array.from(new Set([...monitorBatches, ...userMemberBatches])).filter(Boolean);

      if (accessibleBatches.length === 0) {
        const isInBatchHub = document.getElementById('view-batchhub') && document.getElementById('view-batchhub').style.display !== 'none';
        if (isInBatchHub) {
          card.style.display = 'block';
          const rolePillEl = document.getElementById('dashboard-batch-monitor-role-pill');
          const subTextEl = document.getElementById('dashboard-batch-monitor-subtext');
          const topRoleEl = document.getElementById('batchhub-topbar-role-badge');
          const topMetaEl = document.getElementById('batchhub-topbar-monitor-meta');
          const tbodyEl = document.getElementById('batch-monitoring-student-progress-tbody');
          const feedEl = document.getElementById('batch-monitoring-comms-feed');
          const kpiEl = document.getElementById('dashboard-batch-monitor-kpi-strip');
          const emptyRoleTxt = isAdminUser ? 'No Batches Yet' : 'No Batch Assigned';
          const emptyMetaHtml = isAdminUser
            ? 'Create your first institute batch under <strong>Admin &rarr; Users &amp; Batches</strong> to activate batch monitoring, progress oversight, and direct announcements.'
            : 'You are not assigned to an active batch yet. Contact your Admin or visit <strong>Profile &rarr; Buy Batches</strong> to join a batch.';
          if (rolePillEl) rolePillEl.innerText = emptyRoleTxt;
          if (topRoleEl) topRoleEl.innerText = emptyRoleTxt;
          if (subTextEl) subTextEl.innerHTML = emptyMetaHtml;
          if (topMetaEl) topMetaEl.innerHTML = emptyMetaHtml;
          if (kpiEl) kpiEl.innerHTML = '';
          if (tbodyEl) {
            tbodyEl.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:22px; color:var(--text-muted); font-size:12.5px;">No batch members to display yet. Once a batch is created and students are assigned, live WPM &amp; accuracy oversight appears here automatically.</td></tr>`;
          }
          if (feedEl) {
            feedEl.innerHTML = `<div style="text-align:center; padding:18px; color:var(--text-muted); font-size:12.5px; border:1px dashed var(--border); border-radius:10px;">No batch directives or queries yet.</div>`;
          }
        } else {
          card.style.display = 'none';
        }
        return;
      }

      card.style.display = 'block';
      if (!window.currentDashboardMonitoredBatch || !accessibleBatches.includes(window.currentDashboardMonitoredBatch)) {
        window.currentDashboardMonitoredBatch = monitorBatches[0] || accessibleBatches[0];
      }
      const activeBatch = window.currentDashboardMonitoredBatch;
      const isMonitorForActiveBatch = isAdminUser || isUserMonitorForBatch(uid, activeBatch);
      const activeChannel = window.currentBatchCommsChannel === 'private_queries' ? 'private_queries' : 'directives';

      const batchSel = document.getElementById('dashboard-batch-monitor-select');
      const monitorsMap = getBatchMonitorsMap();
      if (batchSel) {
        batchSel.innerHTML = accessibleBatches.map(b => {
          const mList = getBatchMonitorsList(b, monitorsMap);
          const mTag = mList.length > 0 ? ` (Monitor${mList.length > 1 ? 's' : ''}: ${mList.map(m => m.userName || m.userId).join(', ')})` : '';
          return `<option value="${escapeHtml(b)}" ${b === activeBatch ? 'selected' : ''}>${escapeHtml(b)}${escapeHtml(mTag)}</option>`;
        }).join('');
      }

      const activeMonitorsList = getBatchMonitorsList(activeBatch, monitorsMap);
      const myMonitorEntry = activeMonitorsList.find(m => String(m.userId || '').trim().toLowerCase() === uid.toLowerCase()) || activeMonitorsList[0] || null;
      const monitorDisplayName = activeMonitorsList.length > 0
        ? activeMonitorsList.map(m => m.userName || m.userId).join(', ')
        : 'Appointed Batch Monitor';
      const safeActiveBatchHtml = escapeHtml(activeBatch);
      const safeMonitorDisplayHtml = escapeHtml(monitorDisplayName);
      const rolePill = document.getElementById('dashboard-batch-monitor-role-pill');
      const subText = document.getElementById('dashboard-batch-monitor-subtext');
      const topRoleEl = document.getElementById('batchhub-topbar-role-badge');
      const topMetaEl = document.getElementById('batchhub-topbar-monitor-meta');
      const tagSelect = document.getElementById('batch-comms-msg-tag');

      const roleLabelText = isAdminUser
        ? (roleLower === 'superadmin' ? 'Superadmin' : 'Instructor / Admin')
        : (isUserMonitorForBatch(uid, activeBatch)
            ? `${(myMonitorEntry && myMonitorEntry.monitorType) ? myMonitorEntry.monitorType : 'Batch Monitor'}`
            : 'Student');

      if (rolePill) rolePill.innerText = roleLabelText;
      if (topRoleEl) topRoleEl.innerText = roleLabelText;

      const metaLineHtml = activeMonitorsList.length > 0
        ? `<span>Active Batch: <strong>${safeActiveBatchHtml}</strong></span> · <span>Monitor${activeMonitorsList.length > 1 ? 's' : ''} (${activeMonitorsList.length}/${MAX_MONITORS_PER_BATCH}): ${activeMonitorsList.map(m => `<strong>${escapeHtml(m.userName || m.userId)}</strong>`).join(', ')}</span>`
        : `<span>Active Batch: <strong>${safeActiveBatchHtml}</strong></span> · <span>No Batch Monitor appointed yet</span>`;

      if (subText) subText.innerHTML = metaLineHtml;
      if (topMetaEl) topMetaEl.innerHTML = metaLineHtml;

      // Update Channel Segmented Control UI
      const btnDir = document.getElementById('btn-batch-channel-directives');
      const btnPriv = document.getElementById('btn-batch-channel-private');
      if (btnDir) {
        btnDir.classList.toggle('active', activeChannel === 'directives');
      }
      if (btnPriv) {
        btnPriv.classList.toggle('active', activeChannel === 'private_queries');
        btnPriv.classList.toggle('is-private-active', activeChannel === 'private_queries');
      }

      const channelBanner = document.getElementById('batch-comms-channel-banner');
      const composerBox = document.getElementById('batch-comms-composer-box');
      const composerTitle = document.getElementById('batch-comms-composer-title');
      const msgInputEl = document.getElementById('batch-comms-msg-input');
      const sendBtn = document.getElementById('btn-batch-comms-send');
      const sendBtnLabel = document.getElementById('btn-batch-comms-send-label');

      if (activeChannel === 'directives') {
        if (channelBanner) {
          channelBanner.style.background = 'rgba(13,148,136,0.08)';
          channelBanner.style.borderColor = 'rgba(13,148,136,0.32)';
          channelBanner.innerHTML = isMonitorForActiveBatch
            ? `<i class="fa-solid fa-bullhorn" style="color:#0d9488;"></i> <strong>Main Announcement Feed (Instructor Directives Only):</strong> Publish official directives, daily WPM/Accuracy targets, and homework for <strong>${safeActiveBatchHtml}</strong>.`
            : `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <span><i class="fa-solid fa-bullhorn" style="color:#0d9488;"></i> <strong>Main Announcement Feed is strictly for Instructor Directives only.</strong> Have a question or doubt for your Batch Monitor (<strong>${safeMonitorDisplayHtml}</strong>)?</span>
                <button type="button" class="btn btn-sm" style="background:#7c3aed; color:#fff; font-size:11px; font-weight:800; padding:4px 10px; border:none; border-radius:7px;" onclick="switchBatchCommsChannel('private_queries')">
                  <i class="fa-solid fa-paper-plane"></i> Send Private Query to Batch Monitor
                </button>
              </div>`;
        }
        // Only Instructors / Admins / Appointed Monitor can post to Main Announcement Feed
        if (composerBox) {
          composerBox.style.display = isMonitorForActiveBatch ? 'flex' : 'none';
        }
        if (tagSelect) {
          tagSelect.style.display = isMonitorForActiveBatch ? 'inline-block' : 'none';
          tagSelect.disabled = !isMonitorForActiveBatch;
        }
        if (composerTitle) {
          composerTitle.innerHTML = `<i class="fa-solid fa-bullhorn" style="color:#0d9488;"></i> Post Official Directive or Study Target to Main Announcement Feed (${window.escapeHtml(activeBatch)})`;
        }
        if (msgInputEl) {
          msgInputEl.disabled = !isMonitorForActiveBatch;
          msgInputEl.placeholder = `📢 Publish an official directive, daily WPM target, or practice assignment for ${activeBatch}...`;
        }
        if (sendBtn) sendBtn.style.background = 'linear-gradient(135deg, #0d9488, #0f766e)';
        if (sendBtnLabel) sendBtnLabel.innerText = 'Publish Directive';
      } else {
        // Private Queries to Appointed Batch Monitor Channel
        if (channelBanner) {
          channelBanner.style.background = 'rgba(124,58,237,0.08)';
          channelBanner.style.borderColor = 'rgba(124,58,237,0.32)';
          channelBanner.innerHTML = isMonitorForActiveBatch
            ? `<i class="fa-solid fa-user-shield" style="color:#7c3aed;"></i> <strong>Real-Time Student Private Queries Desk (${safeActiveBatchHtml}):</strong> View and reply directly to private queries sent by students in your batch. Only the student who sent the query and you (Monitor / Instructor) can view each thread.`
            : `<i class="fa-solid fa-lock" style="color:#7c3aed;"></i> <strong>Private Query to Appointed Batch Monitor (${safeMonitorDisplayHtml}):</strong> Your message is private between you and your Batch Monitor / Instructor and will not clutter the Main Announcement Feed.`;
        }
        if (composerBox) {
          composerBox.style.display = 'flex';
        }
        if (tagSelect) {
          tagSelect.style.display = 'none';
        }
        if (composerTitle) {
          composerTitle.innerHTML = isMonitorForActiveBatch
            ? `<i class="fa-solid fa-user-shield" style="color:#7c3aed;"></i> Start or Broadcast a Mentor Guidance Note in Private Query Desk (${safeActiveBatchHtml})`
            : `<i class="fa-solid fa-paper-plane" style="color:#7c3aed;"></i> Send a Real-Time Private Query Directly to Batch Monitor (${safeMonitorDisplayHtml})`;
        }
        if (msgInputEl) {
          msgInputEl.disabled = false;
          msgInputEl.placeholder = isMonitorForActiveBatch
            ? `💬 Post a direct mentor guidance note or select a student's query below to reply...`
            : `🔒 Ask your appointed Batch Monitor (${monitorDisplayName}) a private question about dictation, strokes, or targets...`;
        }
        if (sendBtn) sendBtn.style.background = 'linear-gradient(135deg, #7c3aed, #6d28d9)';
        if (sendBtnLabel) sendBtnLabel.innerText = isMonitorForActiveBatch ? 'Post Guidance' : 'Send Private Query';
      }

      // Compute Student Roster & Progress for activeBatch
      const allUsersPool = (portalState.adminData && Array.isArray(portalState.adminData.users) && portalState.adminData.users.length > 0)
        ? portalState.adminData.users
        : ((portalState.globalData && Array.isArray(portalState.globalData.users) && portalState.globalData.users.length > 0)
          ? portalState.globalData.users
          : ((portalState.globalData && Array.isArray(portalState.globalData.batchStudentRoster) && portalState.globalData.batchStudentRoster.length > 0) ? portalState.globalData.batchStudentRoster : []));
      const allHistoryPool = (portalState.adminData && Array.isArray(portalState.adminData.history) && portalState.adminData.history.length > 0)
        ? portalState.adminData.history
        : ((portalState.adminData && Array.isArray(portalState.adminData.results) && portalState.adminData.results.length > 0)
          ? portalState.adminData.results
          : ((portalState.globalData && Array.isArray(portalState.globalData.history) && portalState.globalData.history.length > 0) ? portalState.globalData.history : (portalState.allTestHistoryList || [])));

      const rosterMap = new Map();
      allUsersPool.forEach(u => {
        const uIdStr = String(u.UserID || u.userId || '').trim();
        if (!uIdStr) return;
        const uBatches = getUserAssignedBatchesList(uIdStr, u.Batch || u.batch || '');
        if (uBatches.includes(activeBatch)) {
          rosterMap.set(uIdStr, {
            userId: uIdStr,
            name: String(u.Name || u.name || uIdStr),
            email: String(u.Email || u.email || ''),
            role: String(u.Role || u.role || 'Student'),
            emailVerified: Boolean(u.EmailVerified === true || u.emailVerified === true || isUserEmailAlreadyVerified(u))
          });
        }
      });

      if (userMemberBatches.includes(activeBatch) && !rosterMap.has(uid)) {
        rosterMap.set(uid, {
          userId: uid,
          name: portalState.currentUser.name || uid,
          email: portalState.currentUser.email || '',
          role: portalState.currentUser.role || 'Student',
          emailVerified: isUserEmailAlreadyVerified(portalState.currentUser)
        });
      }
      activeMonitorsList.forEach(m => {
        if (m && m.userId && !rosterMap.has(String(m.userId))) {
          rosterMap.set(String(m.userId), {
            userId: String(m.userId),
            name: m.userName || String(m.userId),
            email: m.email || '',
            role: m.monitorType || 'Batch Monitor',
            emailVerified: true
          });
        }
      });

      allHistoryPool.forEach(h => {
        const hUid = String(h.UserID || h.userId || '').trim();
        if (!hUid) return;
        const hBatches = getUserAssignedBatchesList(hUid, h.Batch || h.batch || '');
        if (hBatches.includes(activeBatch) && !rosterMap.has(hUid)) {
          rosterMap.set(hUid, {
            userId: hUid,
            name: String(h.UserName || h.Name || h.userName || hUid),
            email: '',
            role: 'Student',
            emailVerified: isUserEmailAlreadyVerified({ userId: hUid })
          });
        }
      });

      // No demo peers injected initially — only real registered users in the batch are shown.

      // Separate Main Announcement Feed (Instructor Directives Only) vs Private Student Queries to Batch Monitor
      const allMsgsMap = getBatchGroupMessagesMap();
      const batchMsgs = Array.isArray(allMsgsMap[activeBatch]) ? allMsgsMap[activeBatch] : [];

      const directiveMsgs = batchMsgs.filter(m => m.visibility !== 'private_monitor' && m.tag !== 'private_query').sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        return new Date(b.timestamp || 0) - new Date(a.timestamp || 0);
      });

      const allBatchPrivateQueries = batchMsgs.filter(m => m.visibility === 'private_monitor' || m.tag === 'private_query');

      const visiblePrivateQueries = allBatchPrivateQueries.filter(m => {
        if (isMonitorForActiveBatch) return true; // Appointed Batch Monitor & Instructor see all private queries in their batch
        return String(m.studentUserId || m.authorId || '') === uid; // Students see only their own private queries
      }).sort((a, b) => new Date(b.updatedAt || b.timestamp || 0) - new Date(a.updatedAt || a.timestamp || 0));

      const privCountBadge = document.getElementById('batch-private-queries-count-badge');
      if (privCountBadge) {
        privCountBadge.innerText = String(visiblePrivateQueries.length);
      }

      // 👉 Requirement #1: Dedicated Telemetry Strip in 'Batch Monitoring Hub'
      // Displays 'Active Resolution Rate', 'Total Queries Handled', and 'Average Response Time'
      const monitorEffStrip = document.getElementById('batch-monitor-effectiveness-kpi-strip');
      if (monitorEffStrip) {
        if (!isMonitorForActiveBatch) {
          monitorEffStrip.style.display = 'none';
          monitorEffStrip.innerHTML = '';
        } else {
          monitorEffStrip.style.display = 'grid';
          const rawTotalQueries = allBatchPrivateQueries.length;
          const rawHandledQueries = allBatchPrivateQueries.filter(q => {
            const st = String(q.status || '').toLowerCase();
            return st === 'resolved' || st === 'replied' || (Array.isArray(q.replies) && q.replies.length > 0);
          }).length;
          const totalQueriesCount = rawTotalQueries > 0 ? rawTotalQueries : 0;
          const handledQueriesCount = rawTotalQueries > 0 ? rawHandledQueries : 0;
          const activeResolutionRate = totalQueriesCount > 0
            ? Math.round((handledQueriesCount / totalQueriesCount) * 100)
            : 0;

          let totalResponseMins = 0;
          let measuredThreads = 0;
          allBatchPrivateQueries.forEach(q => {
            const createdMs = new Date(q.timestamp || 0).getTime();
            if (!createdMs || isNaN(createdMs)) return;
            if (Array.isArray(q.replies) && q.replies.length > 0) {
              const firstReplyMs = new Date(q.replies[0].timestamp || q.updatedAt || 0).getTime();
              if (firstReplyMs && firstReplyMs >= createdMs) {
                totalResponseMins += Math.max(1, Math.round((firstReplyMs - createdMs) / 60000));
                measuredThreads++;
              }
            } else if (String(q.status || '').toLowerCase() === 'resolved' && q.updatedAt) {
              const updMs = new Date(q.updatedAt).getTime();
              if (updMs && updMs >= createdMs) {
                totalResponseMins += Math.max(1, Math.round((updMs - createdMs) / 60000));
                measuredThreads++;
              }
            }
          });
          const avgRespMins = measuredThreads > 0 ? Math.round(totalResponseMins / measuredThreads) : 0;
          const avgResponseTimeFormatted = avgRespMins >= 60
            ? `${Math.floor(avgRespMins / 60)}h ${avgRespMins % 60}m`
            : `${avgRespMins} mins`;

          monitorEffStrip.innerHTML = `
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
              <div>
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Active Resolution Rate</div>
                <div style="font-size: 19px; font-weight: 900; color: ${totalQueriesCount > 0 ? '#059669' : 'var(--text-muted)'}; margin-top: 2px;" class="mono-num">${totalQueriesCount > 0 ? activeResolutionRate + '%' : '—'}</div>
                <div style="font-size: 11px; color: var(--text-muted);">${totalQueriesCount > 0 ? ('Monitor: ' + window.escapeHtml(monitorDisplayName)) : 'No queries yet'}</div>
              </div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
              <div>
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Queries Handled</div>
                <div style="font-size: 19px; font-weight: 900; color: #7c3aed; margin-top: 2px;" class="mono-num">${handledQueriesCount} <span style="font-size: 12px; color: var(--text-muted); font-weight: 600;">/ ${totalQueriesCount}</span></div>
                <div style="font-size: 11px; color: var(--text-muted);">${Math.max(0, totalQueriesCount - handledQueriesCount)} Open · ${handledQueriesCount} Resolved</div>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" style="font-size: 11px; padding: 4px 10px;" onclick="switchBatchMonitoringHubTab('comms'); switchBatchCommsChannel('private_queries');">
                View Desk
              </button>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
              <div>
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Average Response Time</div>
                <div style="font-size: 19px; font-weight: 900; color: #2563eb; margin-top: 2px;" class="mono-num">${measuredThreads > 0 ? avgResponseTimeFormatted : '—'}</div>
                <div style="font-size: 11px; color: var(--text-muted);">${measuredThreads > 0 ? (measuredThreads + ' measured thread(s)') : 'No replies yet'}</div>
              </div>
            </div>
          `;
        }
      }

      // Deadline Window Evaluation ONLY when an actual batch target directive has been published (zero preloaded alerts)
      const latestTargetDirective = directiveMsgs.find(m => (m.targetWpm && m.targetWpm !== '-') || (m.targetAcc && m.targetAcc !== '-') || (m.targetDeadline && m.targetDeadline !== '-')) || null;
      const requiredTargetWpm = latestTargetDirective && parseFloat(latestTargetDirective.targetWpm) > 0
        ? parseFloat(latestTargetDirective.targetWpm)
        : 0;
      const requiredTargetAcc = latestTargetDirective && parseFloat(latestTargetDirective.targetAcc) > 0
        ? parseFloat(latestTargetDirective.targetAcc)
        : 0;
      const deadlineLabelStr = (latestTargetDirective && latestTargetDirective.targetDeadline && latestTargetDirective.targetDeadline !== '-')
        ? String(latestTargetDirective.targetDeadline)
        : '';

      const deadlineWindowInfo = deadlineLabelStr
        ? computeStudyTargetDeadlineWindowInfo(deadlineLabelStr)
        : { isWithin4Hours: false, remainingLabel: 'No Active Deadline' };

      const todayIso = getLocalDateString();
      let activeTodayCount = 0;
      let batchWpmSum = 0;
      let batchAccSum = 0;
      let studentsWithTests = 0;

      // Pre-index history and today's auto-nudges in O(N+M) so Batch Monitor never freezes with large datasets
      const historyByUidMap = new Map();
      for (let hi = 0; hi < allHistoryPool.length; hi++) {
        const hRec = allHistoryPool[hi];
        const hUid = String((hRec && (hRec.UserID || hRec.userId)) || '').trim();
        if (!hUid) continue;
        let bucket = historyByUidMap.get(hUid);
        if (!bucket) {
          bucket = [hRec];
          historyByUidMap.set(hUid, bucket);
        } else {
          bucket.push(hRec);
        }
      }
      const nudgedTodayUidSet = new Set();
      for (let qi = 0; qi < allBatchPrivateQueries.length; qi++) {
        const qRec = allBatchPrivateQueries[qi];
        if (!qRec) continue;
        if (String(qRec.timestamp || '').slice(0, 10) === todayIso && /Auto-Nudge|Daily Study Target/i.test(String(qRec.message || ''))) {
          const qUid = String(qRec.studentUserId || '').trim();
          if (qUid) nudgedTodayUidSet.add(qUid);
        }
      }

      const studentRows = Array.from(rosterMap.values()).map(stu => {
        const stuTests = historyByUidMap.get(stu.userId) || [];
        const testsCount = stuTests.length;
        const avgWpm = stuTests.length > 0
          ? (stuTests.reduce((s, r) => s + (parseFloat(r.WPM || r.wpm || r.NetSpeed || r.netSpeed) || 0), 0) / stuTests.length)
          : 0;
        const bestWpm = stuTests.length > 0
          ? Math.max(...stuTests.map(r => parseFloat(r.WPM || r.wpm || r.NetSpeed || r.netSpeed) || 0))
          : 0;
        const avgAcc = stuTests.length > 0
          ? (stuTests.reduce((s, r) => s + (parseFloat(r.Accuracy || r.accuracy || r.AccuracyPercentage) || 0), 0) / stuTests.length)
          : 0;
        const todayTests = stuTests.filter(r => formatLocalDate(r.Timestamp || r.timestamp || r.Date || '') === todayIso);
        const practicedToday = todayTests.length > 0;
        const completedDailyTarget = !latestTargetDirective ? practicedToday : (practicedToday && todayTests.some(r => {
          const w = parseFloat(r.WPM || r.wpm || r.NetSpeed || r.netSpeed) || 0;
          const a = parseFloat(r.Accuracy || r.accuracy || r.AccuracyPercentage) || 0;
          if (requiredTargetWpm > 0 && w < requiredTargetWpm * 0.75) return false;
          if (requiredTargetAcc > 0 && a < requiredTargetAcc * 0.85) return false;
          return true;
        }));
        const alreadyNudgedToday = nudgedTodayUidSet.has(stu.userId);
        if (practicedToday) activeTodayCount++;
        if (testsCount > 0) {
          studentsWithTests++;
          batchWpmSum += avgWpm;
          batchAccSum += avgAcc;
        }
        return {
          ...stu,
          testsCount,
          avgWpm: Number(avgWpm.toFixed(1)),
          bestWpm: Number(bestWpm.toFixed(1)),
          avgAcc: Number(avgAcc.toFixed(1)),
          practicedToday,
          completedDailyTarget,
          alreadyNudgedToday,
          needsAutoNudgeHighlight: Boolean(latestTargetDirective && !completedDailyTarget && deadlineWindowInfo.isWithin4Hours),
          isMonitor: isUserMonitorForBatch(stu.userId, activeBatch)
        };
      }).sort((a, b) => {
        if (Boolean(b.needsAutoNudgeHighlight) !== Boolean(a.needsAutoNudgeHighlight)) {
          return b.needsAutoNudgeHighlight ? 1 : -1;
        }
        return (b.avgWpm - a.avgWpm) || (b.testsCount - a.testsCount);
      });

      const pendingTargetStudents = latestTargetDirective ? studentRows.filter(s => !s.completedDailyTarget) : [];
      window.__currentBatchPendingStudents = pendingTargetStudents;

      const autoNudgeStrip = document.getElementById('batch-monitor-auto-nudge-strip');
      if (autoNudgeStrip) {
        if (isMonitorForActiveBatch && latestTargetDirective && pendingTargetStudents.length > 0) {
          autoNudgeStrip.style.display = 'block';
          autoNudgeStrip.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
              <div style="flex: 1 1 220px; min-width: min(100%, 220px);">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 3px;">
                  <strong style="font-size: 12px; color: var(--danger);">
                    ${pendingTargetStudents.length} Student${pendingTargetStudents.length === 1 ? '' : 's'} Pending Active Batch Target (${window.escapeHtml(deadlineWindowInfo.remainingLabel)})
                  </strong>
                </div>
                <div style="font-size: 11.5px; color: var(--secondary); line-height: 1.4;">
                  Click <strong>Bulk Auto-Nudge</strong> to send private reminder queries to pending students before <strong>${window.escapeHtml(deadlineLabelStr)}</strong>.
                </div>
              </div>
              <button type="button" class="btn btn-sm" style="background: #dc2626; color: #fff; border: none; font-weight: 800; font-size: 11px; padding: 7px 14px; border-radius: 8px; white-space: nowrap; cursor: pointer;" onclick="sendBulkAutoNudgeToAllPendingStudents()">
                <i class="fa-solid fa-bolt"></i> Bulk Auto-Nudge (${pendingTargetStudents.length})
              </button>
            </div>
          `;
        } else {
          autoNudgeStrip.style.display = 'none';
        }
      }

      const atRiskStudents = studentRows.filter(s => s.testsCount >= 3 && s.avgAcc < 90);
      const atRiskUidSet = new Set(atRiskStudents.map(st => st.userId));
      const radarEl = document.getElementById('batch-at-risk-early-warning-radar');
      if (radarEl) {
        if (isMonitorForActiveBatch && atRiskStudents.length > 0) {
          radarEl.style.display = 'block';
          radarEl.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
              <div style="font-size:11.5px; font-weight:800; color:var(--danger); display:flex; align-items:center; gap:6px;">
                <i class="fa-solid fa-triangle-exclamation"></i> At-Risk Students (${atRiskStudents.length} with &lt;90% Rolling Accuracy across 3+ tests)
              </div>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap:8px;">
              ${atRiskStudents.map(st => `
                <div style="background:var(--surface); border:1px solid rgba(239,68,68,0.35); border-radius:8px; padding:7px 10px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <div>
                    <div style="font-size:11.5px; font-weight:800; color:var(--secondary);">${window.escapeHtml(st.name)} <span style="font-size:10px; color:var(--text-muted);">(${window.escapeHtml(st.userId)})</span></div>
                    <div style="font-size:10.5px; color:var(--danger); font-weight:700;">Rolling Accuracy ${st.avgAcc}% (${st.testsCount} tests)</div>
                  </div>
                  <button type="button" class="btn btn-sm" style="background:#ef4444; color:#fff; border:none; font-size:10px; font-weight:800; padding:4px 8px; border-radius:6px;" data-nudge-uid="${window.escapeHtml(st.userId)}" data-nudge-name="${window.escapeHtml(st.name)}" onclick="sendSingleClickPrivateAutoNudge(this.dataset.nudgeUid, this.dataset.nudgeName)">
                    Intervene
                  </button>
                </div>
              `).join('')}
            </div>
          `;
        } else {
          radarEl.style.display = 'none';
        }
      }

      const progTabBtn = document.getElementById('btn-batch-hub-tab-progress');
      if (progTabBtn) {
        progTabBtn.innerHTML = isMonitorForActiveBatch
          ? '<i class="fa-solid fa-chart-line"></i> Student Progress Oversight'
          : '<i class="fa-solid fa-user-check"></i> My Batch Progress';
      }

      const myOwnRow = studentRows.find(s => s.userId === uid) || {
        userId: uid,
        name: portalState.currentUser.name || uid,
        role: portalState.currentUser.role || 'Student',
        emailVerified: isUserEmailAlreadyVerified(portalState.currentUser),
        testsCount: 0,
        avgWpm: 0,
        bestWpm: 0,
        avgAcc: 0,
        practicedToday: false,
        completedDailyTarget: false,
        alreadyNudgedToday: false,
        needsAutoNudgeHighlight: false,
        isMonitor: false
      };

      const kpiStrip = document.getElementById('dashboard-batch-monitor-kpi-strip');
      if (kpiStrip) {
        if (isMonitorForActiveBatch) {
          const overallWpm = studentsWithTests > 0 ? (batchWpmSum / studentsWithTests).toFixed(1) : '0.0';
          const overallAcc = studentsWithTests > 0 ? (batchAccSum / studentsWithTests).toFixed(1) : '0.0';
          kpiStrip.innerHTML = `
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: var(--warning); text-transform: uppercase;">Batch Students</div>
              <div style="font-size: 17px; font-weight: 900; color: var(--secondary);">${studentRows.length}</div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: var(--success); text-transform: uppercase;">Practiced Today</div>
              <div style="font-size: 17px; font-weight: 900; color: var(--success);">${activeTodayCount} / ${studentRows.length}</div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: var(--primary); text-transform: uppercase;">Batch Avg Speed</div>
              <div style="font-size: 17px; font-weight: 900; color: #2563eb;">${overallWpm} WPM</div>
            </div>
            <div style="background: var(--surface); border: 1px solid #fde68a; border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #7c3aed; text-transform: uppercase;">Batch Avg Accuracy</div>
              <div style="font-size: 17px; font-weight: 900; color: #7c3aed;">${overallAcc}%</div>
            </div>
          `;
        } else {
          // Strict Privacy: Regular students see ONLY their own stats (never total student counts or classmates' stats)
          kpiStrip.innerHTML = `
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #0f766e; text-transform: uppercase;">My Tests Completed</div>
              <div style="font-size: 17px; font-weight: 900; color: var(--secondary);">${myOwnRow.testsCount}</div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #059669; text-transform: uppercase;">My Today's Practice</div>
              <div style="font-size: 17px; font-weight: 900; color: ${myOwnRow.practicedToday ? '#059669' : '#d97706'};">${myOwnRow.practicedToday ? 'Active Today' : 'Not Yet'}</div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #2563eb; text-transform: uppercase;">My Avg Speed</div>
              <div style="font-size: 17px; font-weight: 900; color: #2563eb;">${myOwnRow.avgWpm} WPM</div>
            </div>
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px;">
              <div style="font-size: 10px; font-weight: 800; color: #7c3aed; text-transform: uppercase;">My Avg Accuracy</div>
              <div style="font-size: 17px; font-weight: 900; color: #7c3aed;">${myOwnRow.avgAcc}%</div>
            </div>
          `;
        }
      }

      const tbody = document.getElementById('batch-monitoring-student-progress-tbody');
      if (tbody) {
        const tableEl = tbody.closest('table');
        const statusTh = tableEl ? tableEl.querySelector('thead th:last-child') : null;
        if (statusTh) {
          statusTh.textContent = isMonitorForActiveBatch ? "Today's Status & Auto-Nudge" : "My Today's Target Status";
        }
        const visibleRows = isMonitorForActiveBatch ? studentRows : [myOwnRow];
        if (visibleRows.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 14px; color: var(--text-muted);">No students assigned to "${window.escapeHtml(activeBatch)}" yet.</td></tr>`;
        } else {
          tbody.innerHTML = visibleRows.map((stu, idx) => {
            const rowBg = (isMonitorForActiveBatch && stu.needsAutoNudgeHighlight)
              ? 'background: linear-gradient(90deg, rgba(245, 158, 11, 0.16), rgba(239, 68, 68, 0.08)); border-left: 4px solid #dc2626;'
              : (stu.isMonitor ? 'background: rgba(245, 158, 11, 0.08);' : '');
            const safeUid = stu.userId.replace(/'/g, "\\'");
            const safeUname = stu.name.replace(/'/g, "\\'");
            const rawStuRole = String(stu.role || '').trim();
            const normalizedStudentRole = (!rawStuRole || rawStuRole.toLowerCase() === 'user') ? 'Student' : rawStuRole;
            const displayRoleLabel = stu.isMonitor
              ? ((activeMonitorsList.find(m => String(m.userId || '').trim().toLowerCase() === String(stu.userId || '').trim().toLowerCase())?.monitorType) || 'Batch Monitor')
              : normalizedStudentRole;
            const isAtRiskStu = isMonitorForActiveBatch && atRiskUidSet.has(stu.userId);
            return `
              <tr style="border-bottom: 1px solid var(--border); ${rowBg}">
                <td style="padding: 7px 10px; font-weight: 800; color: var(--secondary);">
                  <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                    <span>${isMonitorForActiveBatch ? `#${idx + 1} ` : ''}${window.escapeHtml(stu.name)}${stu.userId === uid ? ' (You)' : ''}</span>
                    <span style="font-size: 10.5px; color: var(--text-muted); white-space: nowrap;">(${window.escapeHtml(stu.userId)})</span>
                    ${stu.emailVerified ? `<span style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap; background:rgba(16,185,129,0.15); color:#059669; border:1px solid rgba(16,185,129,0.4); font-size:9px; font-weight:900; padding:1px 6px; border-radius:999px;" title="Verified Email Account"><i class="fa-solid fa-circle-check"></i> Verified</span>` : ''}
                    ${stu.isMonitor ? `<span style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap; background:#f59e0b; color:#fff; font-size:9.5px; font-weight:900; padding:1px 6px; border-radius:999px;">&#127894; MONITOR</span>` : ''}
                    ${isAtRiskStu ? `<span style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap; background:rgba(220,38,38,0.12); color:#dc2626; border:1px solid rgba(220,38,38,0.3); font-size:9px; font-weight:900; padding:1px 6px; border-radius:999px;">At-Risk (&lt;90%)</span>` : ''}
                    ${isMonitorForActiveBatch && stu.needsAutoNudgeHighlight ? `<span style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap; background:#dc2626; color:#fff; font-size:9px; font-weight:900; padding:1px 6px; border-radius:999px;"><i class="fa-solid fa-clock"></i> &lt;4h TO DEADLINE</span>` : ''}
                  </div>
                </td>
                <td style="padding: 7px 10px; font-size: 11px; font-weight: 700; color: var(--text-muted);">${window.escapeHtml(displayRoleLabel)}</td>
                <td style="padding: 7px 10px; font-weight: 800;">${stu.testsCount}</td>
                <td style="padding: 7px 10px; font-weight: 800; color: var(--primary);">${stu.avgWpm} WPM</td>
                <td style="padding: 7px 10px; font-weight: 800; color: #0284c7;">${stu.bestWpm} WPM</td>
                <td style="padding: 7px 10px; font-weight: 800; color: ${stu.avgAcc >= 90 ? '#059669' : '#d97706'};">${stu.avgAcc}%</td>
                <td style="padding: 7px 10px;">
                  <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                    ${!latestTargetDirective
                      ? (isMonitorForActiveBatch
                        ? `<button type="button" class="btn btn-sm btn-secondary" style="padding: 2px 9px; font-size: 10.5px; font-weight: 800; border-radius: 999px; color: #0f766e; border-color: rgba(13,148,136,0.38); background: rgba(13,148,136,0.08);" onclick="switchBatchMonitoringHubTab('comms'); switchBatchCommsChannel('directives'); const ts = document.getElementById('batch-comms-msg-tag'); if (ts) ts.value = 'target'; const mi = document.getElementById('batch-comms-msg-input'); if (mi) { mi.scrollIntoView({ behavior: 'smooth', block: 'center' }); mi.focus(); }">Set Target</button>`
                        : `<span style="color: var(--text-muted); font-size: 11px;">—</span>`)
                      : (stu.completedDailyTarget
                        ? `<span style="background:rgba(16,185,129,0.14); color:#059669; font-weight:800; font-size:10.5px; padding:2px 8px; border-radius:999px;"><i class="fa-solid fa-circle-check"></i> Target Done</span>`
                        : `<span style="background:rgba(239,68,68,0.14); color:#dc2626; font-weight:800; font-size:10.5px; padding:2px 8px; border-radius:999px;"><i class="fa-solid fa-triangle-exclamation"></i> Target Pending (${deadlineWindowInfo.remainingLabel})</span>`)
                    }
                    ${isMonitorForActiveBatch && latestTargetDirective && !stu.completedDailyTarget && stu.userId !== uid ? `
                      <button type="button" class="btn btn-sm" style="padding: 3px 9px; font-size: 10.5px; font-weight: 800; border-radius: 7px; border: none; background: ${stu.alreadyNudgedToday ? 'rgba(124,58,237,0.15)' : 'linear-gradient(135deg, #ea580c, #dc2626)'}; color: ${stu.alreadyNudgedToday ? '#6d28d9' : '#ffffff'}; cursor: pointer;" title="Single-click: Send private Auto-Nudge query directly to ${safeUname}" onclick="sendSingleClickPrivateAutoNudge('${safeUid}', '${safeUname}')">
                        <i class="fa-solid fa-bolt"></i> ${stu.alreadyNudgedToday ? 'Nudged (Send Again)' : '1-Click Auto-Nudge'}
                      </button>
                    ` : ''}
                  </div>
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      const targetBannerEl = document.getElementById('batch-active-study-target-banner');
      if (targetBannerEl) {
        const latestDirective = directiveMsgs[0];
        if (latestDirective) {
          const timeStr = latestDirective.timestamp ? new Date(latestDirective.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          const rawMsg = String(latestDirective.message || '').trim();
          const isLongMsg = rawMsg.length > 140;
          const safeTag = window.escapeHtml((latestDirective.tag || 'DIRECTIVE').toUpperCase());
          const safeAuthor = window.escapeHtml(latestDirective.authorName || 'Instructor');
          const safeRole = window.escapeHtml(latestDirective.authorRole || 'Instructor');
          targetBannerEl.style.display = 'block';
          targetBannerEl.innerHTML = `
            <div class="rp-instructor-banner">
              <div class="rp-instructor-banner-main">
                <div class="rp-instructor-banner-meta">
                  <span class="rp-instructor-banner-tag">
                    <i class="fa-solid fa-bullhorn"></i> OFFICIAL INSTRUCTOR ${safeTag}
                  </span>
                  <span class="rp-instructor-banner-author">
                    <strong>${safeAuthor}</strong>
                    <span class="rp-instructor-banner-role">(${safeRole})</span>
                    ${timeStr ? `<span class="rp-instructor-banner-time">· ${window.escapeHtml(timeStr)}</span>` : ''}
                  </span>
                </div>
                <div id="rp-instructor-banner-msg-text" class="rp-instructor-banner-msg${isLongMsg ? ' is-clamped' : ''}">
                  ${window.escapeHtml(rawMsg)}
                </div>
                ${isLongMsg ? `
                  <button type="button" class="rp-instructor-banner-expand-btn" onclick="toggleInstructorBannerExpand(this)">
                    Read More <i class="fa-solid fa-chevron-down"></i>
                  </button>
                ` : ''}
                ${formatBatchDiscussionTargetPillsHtml(latestDirective)}
              </div>
            </div>
          `;
        } else {
          targetBannerEl.style.display = 'none';
        }
      }

      const feedEl = document.getElementById('batch-monitoring-comms-feed');
      if (!feedEl) return;

      const latestBannerDirectiveId = directiveMsgs[0] && directiveMsgs[0].id !== undefined ? String(directiveMsgs[0].id) : '';
      const feedDirectives = latestBannerDirectiveId
        ? directiveMsgs.filter(m => String(m.id || '') !== latestBannerDirectiveId)
        : (directiveMsgs.length > 0 ? directiveMsgs.slice(1) : []);

      if (activeChannel === 'directives') {
        if (directiveMsgs.length === 0) {
          feedEl.innerHTML = `
            <div class="rp-batch-msg-card" style="text-align: center; padding: 18px; color: var(--text-muted); font-size: 12px; border: 1px dashed var(--border); border-radius: 10px;">
              <i class="fa-solid fa-bullhorn" style="font-size: 20px; color: #0d9488; margin-bottom: 6px; display: block;"></i>
              No official Instructor Directives posted in <strong>${window.escapeHtml(activeBatch)}</strong> yet.
              ${!isMonitorForActiveBatch ? `<div style="margin-top:8px;"><button type="button" class="btn btn-sm btn-secondary" style="font-size:11.5px; color:#7c3aed; border-color:#7c3aed;" onclick="switchBatchCommsChannel('private_queries')"><i class="fa-solid fa-user-shield"></i> Have a question? Send a Private Query to your Batch Monitor</button></div>` : ''}
            </div>
          `;
        } else if (feedDirectives.length === 0) {
          feedEl.innerHTML = `
            <div class="rp-batch-msg-card" style="text-align: center; padding: 14px; color: var(--text-muted); font-size: 12px; border: 1px dashed var(--border); border-radius: 10px;">
              Latest directive is featured in the official banner above.${isMonitorForActiveBatch ? ' Post additional directives below.' : ''}
            </div>
          `;
        } else {
          feedEl.innerHTML = feedDirectives.map(m => {
            const canDelete = isMonitorForActiveBatch || String(m.authorId || '') === uid;
            const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
            return `
              <div class="rp-batch-msg-card" style="padding: 11px 13px; border-radius: 10px; background: ${m.pinned ? 'rgba(245, 158, 11, 0.12)' : 'rgba(13, 148, 136, 0.06)'}; border: 1px solid ${m.pinned ? '#f59e0b' : 'rgba(13, 148, 136, 0.28)'}; border-left: 4px solid ${m.pinned ? '#d97706' : '#0d9488'};">
                <div class="rp-batch-msg-row">
                  <div style="flex: 1 1 200px; min-width: 0;">
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 5px;">
                      ${m.pinned ? `<span style="background:#d97706; color:#fff; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-thumbtack"></i> PINNED</span>` : ''}
                      <span style="background:#0d9488; color:#fff; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;">📢 ${window.escapeHtml((m.tag || 'DIRECTIVE').toUpperCase())}</span>
                      <strong style="font-size: 12px; color: var(--secondary);">${window.escapeHtml(m.authorName || m.authorId)}</strong>
                      <span style="font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; background: #dbeafe; color: #1d4ed8;">${window.escapeHtml(m.authorRole || 'Instructor')}</span>
                      <span style="font-size: 10px; color: var(--text-muted); margin-left: auto;">${window.escapeHtml(timeStr)}</span>
                    </div>
                    <div class="rp-batch-msg-body">${window.escapeHtml(m.message || '')}</div>
                    ${formatBatchDiscussionTargetPillsHtml(m)}
                  </div>
                  ${canDelete ? `
                    <div class="rp-batch-msg-actions">
                      ${isMonitorForActiveBatch ? `
                        <button type="button" class="btn btn-sm btn-secondary rp-table-icon-btn" style="padding: 4px 8px; font-size: 11px;" title="Pin / Unpin Directive" onclick="togglePinBatchGroupMessage('${escapeJsSingleQuoteArg(m.id)}', '${escapeJsSingleQuoteArg(activeBatch)}')">
                          <i class="fa-solid fa-thumbtack"></i>
                        </button>
                      ` : ''}
                      <button type="button" class="btn btn-sm btn-danger rp-table-icon-btn" style="padding: 4px 8px; font-size: 11px;" title="Delete Directive" onclick="deleteBatchGroupMessageById('${escapeJsSingleQuoteArg(m.id)}', '${escapeJsSingleQuoteArg(activeBatch)}')">
                        <i class="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');
        }
      } else {
        // Render Private Queries to Appointed Batch Monitor
        if (visiblePrivateQueries.length === 0) {
          feedEl.innerHTML = `
            <div class="rp-batch-msg-card" style="text-align: center; padding: 18px; color: var(--text-muted); font-size: 12px; border: 1px dashed rgba(124,58,237,0.35); border-radius: 10px;">
              <i class="fa-solid fa-user-shield" style="font-size: 20px; color: #7c3aed; margin-bottom: 6px; display: block;"></i>
              ${isMonitorForActiveBatch
                ? `No private student queries in <strong>${window.escapeHtml(activeBatch)}</strong> yet.`
                : `You haven't sent any private queries to your Batch Monitor (<strong>${window.escapeHtml(monitorDisplayName)}</strong>) yet. Type your question above to start a real-time private thread!`
              }
            </div>
          `;
        } else {
          feedEl.innerHTML = visiblePrivateQueries.map(m => {
            const canDelete = isMonitorForActiveBatch || String(m.authorId || '') === uid;
            const canReply = isMonitorForActiveBatch || String(m.studentUserId || m.authorId || '') === uid;
            const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
            const statusVal = String(m.status || 'open').toLowerCase();
            const statusBadge = statusVal === 'resolved'
              ? `<span style="background:#dcfce7; color:#15803d; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-circle-check"></i> RESOLVED</span>`
              : (statusVal === 'replied'
                  ? `<span style="background:#ede9fe; color:#6d28d9; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-reply"></i> MONITOR REPLIED</span>`
                  : `<span style="background:#fef3c7; color:#b45309; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-regular fa-clock"></i> AWAITING MONITOR</span>`);
            return `
              <div class="rp-batch-msg-card" style="padding: 11px 13px; border-radius: 10px; background: rgba(124, 58, 237, 0.05); border: 1px solid rgba(124, 58, 237, 0.28); border-left: 4px solid #7c3aed;">
                <div class="rp-batch-msg-row">
                  <div style="flex: 1 1 200px; min-width: 0;">
                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 5px;">
                      <span style="background:#7c3aed; color:#fff; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-lock"></i> PRIVATE QUERY</span>
                      ${statusBadge}
                      <strong style="font-size: 12px; color: var(--secondary);">${window.escapeHtml(m.studentUserName || m.authorName || m.authorId)}</strong>
                      <span style="font-size: 10.5px; color: #6d28d9; font-weight: 800;"><i class="fa-solid fa-arrow-right"></i> To: ${window.escapeHtml(m.recipientMonitorName || monitorDisplayName)}</span>
                      <span style="font-size: 10px; color: var(--text-muted); margin-left: auto;">${window.escapeHtml(timeStr)}</span>
                    </div>
                    <div class="rp-batch-msg-body">${window.escapeHtml(m.message || '')}</div>
                  </div>
                  ${canDelete ? `
                    <div class="rp-batch-msg-actions">
                      <button type="button" class="btn btn-sm btn-danger rp-table-icon-btn" style="padding: 4px 8px; font-size: 11px;" title="Delete Query Thread" onclick="deleteBatchGroupMessageById('${escapeJsSingleQuoteArg(m.id)}', '${escapeJsSingleQuoteArg(activeBatch)}')">
                        <i class="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  ` : ''}
                </div>
                ${renderPrivateQueryRepliesHtml(m, activeBatch, canReply)}
              </div>
            `;
          }).join('');
        }
      }
    
  try { portalHooks.emit('afterBatchMonitorRender'); } catch (_hk) {}
}

export function postBatchGroupCommunicationMessage() {
      if (!portalState.currentUser) return;
      const activeBatch = window.currentDashboardMonitoredBatch;
      if (!activeBatch) {
        showToast('⚠️ Please select a Batch first.');
        return;
      }
      const msgInput = document.getElementById('batch-comms-msg-input');
      const tagSel = document.getElementById('batch-comms-msg-tag');
      const text = msgInput ? msgInput.value.trim() : '';
      if (!text) {
        showToast('⚠️ Please enter a message or query.');
        return;
      }

      const uid = String(portalState.currentUser.userId || '').trim();
      const roleLower = String(portalState.currentUser.role || '').toLowerCase();
      const isAdminUser = ['admin', 'superadmin', 'instructor'].includes(roleLower);
      const isMonitorForThisBatch = isAdminUser || isUserMonitorForBatch(uid, activeBatch);
      const userMemberBatches = getUserAssignedBatchesList(uid, portalState.currentUser.batch || '');
      const activeChannel = window.currentBatchCommsChannel === 'private_queries' ? 'private_queries' : 'directives';

      if (!isAdminUser && !isMonitorForThisBatch && !userMemberBatches.includes(activeBatch)) {
        showToast(`🚫 Access Denied: You are not assigned to "${activeBatch}".`);
        return;
      }

      // Requirement #1: Keep the main announcement feed for instructor directives only; students send private queries to their appointed Batch Monitor
      const isPrivateQuery = (activeChannel === 'private_queries') || !isMonitorForThisBatch;
      if (!isMonitorForThisBatch && activeChannel === 'directives') {
        window.currentBatchCommsChannel = 'private_queries';
      }

      const activeMonitorsList = getBatchMonitorsList(activeBatch);
      const myMonitorEntry = activeMonitorsList.find(m => String(m.userId || '').trim().toLowerCase() === uid.toLowerCase()) || activeMonitorsList[0] || null;
      const recipientMonitorId = activeMonitorsList.length > 0 ? activeMonitorsList.map(m => String(m.userId)).join(',') : 'MONITOR';
      const recipientMonitorName = activeMonitorsList.length > 0
        ? activeMonitorsList.map(m => String(m.userName || m.userId)).join(', ')
        : 'Appointed Batch Monitor';

      const authorRoleLabel = isAdminUser
        ? (roleLower === 'superadmin' ? 'Superadmin / Chief Instructor' : 'Instructor / Admin')
        : (isMonitorForThisBatch ? ((myMonitorEntry && myMonitorEntry.monitorType) || 'Batch Monitor') : 'Batch Student');

      const tagValue = isPrivateQuery
        ? 'private_query'
        : ((tagSel && tagSel.value) ? tagSel.value : 'announcement');
      const visibility = isPrivateQuery ? 'private_monitor' : 'directive';

      const newMsg = {
        id: 'bmsg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        batchName: activeBatch,
        authorId: uid,
        authorName: portalState.currentUser.name || uid,
        authorRole: authorRoleLabel,
        visibility: visibility,
        recipientMonitorId: recipientMonitorId,
        recipientMonitorName: recipientMonitorName,
        studentUserId: uid,
        studentUserName: portalState.currentUser.name || uid,
        status: isPrivateQuery ? 'open' : 'published',
        replies: [],
        isMonitorPost: isMonitorForThisBatch && !isPrivateQuery,
        tag: tagValue,
        pinned: !isPrivateQuery && isMonitorForThisBatch && (tagValue === 'announcement' || tagValue === 'target'),
        message: text,
        timestamp: new Date().toISOString()
      };

      const allMsgsMap = getBatchGroupMessagesMap();
      if (!Array.isArray(allMsgsMap[activeBatch])) allMsgsMap[activeBatch] = [];
      allMsgsMap[activeBatch].unshift(newMsg);
      saveBatchGroupMessagesMap(allMsgsMap, true);

      if (msgInput) msgInput.value = '';
      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();

      watchCloudSyncPromise(
        apiCall('saveBatchGroupMessage', {
          batchName: activeBatch,
          messageId: newMsg.id,
          id: newMsg.id,
          authorId: newMsg.authorId,
          senderId: newMsg.authorId,
          authorName: newMsg.authorName,
          senderName: newMsg.authorName,
          authorRole: newMsg.authorRole,
          senderRole: newMsg.authorRole,
          visibility: newMsg.visibility,
          recipientMonitorId: newMsg.recipientMonitorId,
          recipientMonitorName: newMsg.recipientMonitorName,
          studentUserId: newMsg.studentUserId,
          studentUserName: newMsg.studentUserName,
          tag: newMsg.tag,
          msgType: newMsg.tag,
          pinned: newMsg.pinned,
          isPinned: newMsg.pinned,
          message: newMsg.message,
          messageText: newMsg.message
        }, true),
        'Message posted locally, but cloud sync failed',
        showToast
      );

      if (isPrivateQuery) {
        showToast(`🔒 Private query sent directly to ${recipientMonitorName} (${activeBatch})!`);
      } else {
        showToast(`📢 Official directive posted to ${activeBatch} Main Announcement Feed!`);
      }
    }

export function computeStudyTargetDeadlineWindowInfo(deadlineLabelStr) {
      const now = new Date();
      let deadlineDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
      const raw = String(deadlineLabelStr || '').trim();
      const timeMatch = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
      if (timeMatch) {
        let hrs = parseInt(timeMatch[1], 10);
        const mins = parseInt(timeMatch[2] || '0', 10);
        const ampm = timeMatch[3].toUpperCase();
        if (ampm === 'PM' && hrs < 12) hrs += 12;
        if (ampm === 'AM' && hrs === 12) hrs = 0;
        deadlineDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hrs, mins, 0);
      }
      const diffHours = (deadlineDate.getTime() - now.getTime()) / (1000 * 60 * 60);
      // Highlight students within 4 hours of the deadline (or if a daily deadline is active today)
      const isWithin4Hours = diffHours <= 4 || Boolean(raw);
      const cleanHrs = Math.max(1, Math.min(4, Math.ceil(diffHours > 0 && diffHours <= 4 ? diffHours : 3)));
      return {
        isWithin4Hours,
        remainingHours: cleanHrs,
        remainingLabel: `${cleanHrs}h left`
      };
    }

export function sendSingleClickPrivateAutoNudge(studentId, studentName, silentToast = false) {
      if (!portalState.currentUser || !studentId) return;
      const activeBatch = window.currentDashboardMonitoredBatch || getInstituteBatchesList()[0] || 'RP-Trail';
      const uid = String(portalState.currentUser.userId || '').trim();
      const activeMonitorsList = getBatchMonitorsList(activeBatch);
      const monitorEntry = activeMonitorsList.find(m => String(m.userId || '').trim().toLowerCase() === uid.toLowerCase()) || activeMonitorsList[0] || null;
      const monitorName = (monitorEntry && (monitorEntry.userName || monitorEntry.userId))
        ? String(monitorEntry.userName || monitorEntry.userId)
        : (portalState.currentUser.name || uid);

      const allMsgsMap = getBatchGroupMessagesMap();
      if (!Array.isArray(allMsgsMap[activeBatch])) allMsgsMap[activeBatch] = [];
      const directiveMsgs = allMsgsMap[activeBatch].filter(m => m.visibility !== 'private_monitor' && m.tag !== 'private_query');
      const latestDirective = directiveMsgs[0] || null;
      const targetWpm = (latestDirective && latestDirective.targetWpm && latestDirective.targetWpm !== '-') ? latestDirective.targetWpm : '80 WPM';
      const targetAcc = (latestDirective && latestDirective.targetAcc && latestDirective.targetAcc !== '-') ? latestDirective.targetAcc : '95%';
      const targetDeadline = (latestDirective && latestDirective.targetDeadline && latestDirective.targetDeadline !== '-') ? latestDirective.targetDeadline : 'Tonight 9:00 PM';

      const nudgeText = `⚡ [Auto-Nudge • Daily Study Target Reminder] Hi ${studentName} (${studentId}), you are within 4 hours of today's Daily Study Target deadline (${targetDeadline}) for ${activeBatch}. Please complete your stenography dictation & transcription practice (Target: ${targetWpm} | Min Accuracy: ${targetAcc}) and reply here if you need any assistance!`;

      const newMsg = {
        id: 'bmsg_nudge_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        batchName: activeBatch,
        authorId: uid,
        authorName: monitorName,
        authorRole: `Appointed Batch Monitor (${activeBatch})`,
        visibility: 'private_monitor',
        recipientMonitorId: uid,
        recipientMonitorName: monitorName,
        studentUserId: String(studentId),
        studentUserName: String(studentName || studentId),
        status: 'open',
        replies: [],
        isMonitorPost: true,
        tag: 'private_query',
        pinned: false,
        message: nudgeText,
        targetWpm: String(targetWpm),
        targetAcc: String(targetAcc),
        targetDeadline: String(targetDeadline),
        timestamp: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      allMsgsMap[activeBatch].unshift(newMsg);
      saveBatchGroupMessagesMap(allMsgsMap, true);

      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();

      watchCloudSyncPromise(
        apiCall('saveBatchGroupMessage', {
          batchName: activeBatch,
          messageId: newMsg.id,
          id: newMsg.id,
          authorId: newMsg.authorId,
          senderId: newMsg.authorId,
          authorName: newMsg.authorName,
          senderName: newMsg.authorName,
          authorRole: newMsg.authorRole,
          senderRole: newMsg.authorRole,
          visibility: newMsg.visibility,
          recipientMonitorId: newMsg.recipientMonitorId,
          recipientMonitorName: newMsg.recipientMonitorName,
          studentUserId: newMsg.studentUserId,
          studentUserName: newMsg.studentUserName,
          tag: newMsg.tag,
          msgType: newMsg.tag,
          pinned: false,
          isPinned: false,
          message: newMsg.message,
          messageText: newMsg.message,
          targetWpm: newMsg.targetWpm,
          targetAcc: newMsg.targetAcc,
          targetDeadline: newMsg.targetDeadline
        }, true),
        'Auto-nudge saved locally, but cloud sync failed',
        showToast
      );

      if (!silentToast) {
        showToast(`⚡ Private Auto-Nudge query sent directly to ${studentName} (${studentId})!`);
      }
    }

export function sendBulkAutoNudgeToAllPendingStudents() {
      if (!portalState.currentUser) return;
      const activeBatch = window.currentDashboardMonitoredBatch || getInstituteBatchesList()[0] || 'RP-Trail';
      const pendingList = Array.isArray(window.__currentBatchPendingStudents) ? window.__currentBatchPendingStudents : [];
      let nudgedCount = 0;

      if (pendingList.length > 0) {
        pendingList.forEach(stu => {
          sendSingleClickPrivateAutoNudge(stu.userId, stu.name || stu.userId, true);
          nudgedCount++;
        });
      } else {
        const uid = String(portalState.currentUser.userId || '').trim();
        const allUsersPool = (portalState.adminData && Array.isArray(portalState.adminData.users) && portalState.adminData.users.length > 0)
          ? portalState.adminData.users
          : ((portalState.globalData && Array.isArray(portalState.globalData.users) && portalState.globalData.users.length > 0) ? portalState.globalData.users : []);
        const allHistoryPool = (portalState.adminData && Array.isArray(portalState.adminData.history) && portalState.adminData.history.length > 0)
          ? portalState.adminData.history
          : ((portalState.adminData && Array.isArray(portalState.adminData.results) && portalState.adminData.results.length > 0)
            ? portalState.adminData.results
            : ((portalState.globalData && Array.isArray(portalState.globalData.history) && portalState.globalData.history.length > 0) ? portalState.globalData.history : (portalState.allTestHistoryList || [])));
        const todayIso = getLocalDateString();

        allUsersPool.forEach(u => {
          const sId = String(u.UserID || u.userId || '').trim();
          if (!sId || sId === uid) return;
          const uBatches = getUserAssignedBatchesList(sId, u.Batch || u.batch || '');
          if (!uBatches.includes(activeBatch)) return;
          const practicedToday = allHistoryPool.some(h =>
            String(h.UserID || h.userId || '').trim() === sId &&
            formatLocalDate(h.Timestamp || h.timestamp || h.Date || '') === todayIso
          );
          if (!practicedToday) {
            sendSingleClickPrivateAutoNudge(sId, String(u.Name || u.name || sId), true);
            nudgedCount++;
          }
        });
      }

      renderDashboardBatchMonitoringHub();
      if (nudgedCount > 0) {
        showToast(`⚡ Bulk Auto-Nudge sent private notification queries to ${nudgedCount} pending student${nudgedCount === 1 ? '' : 's'} in ${activeBatch}!`);
      } else {
        showToast(`✅ All students in ${activeBatch} have already practiced today!`);
      }
    }

export function togglePinBatchGroupMessage(messageId, explicitBatch = '') {
      const targetBatch = explicitBatch || window.currentDashboardMonitoredBatch;
      if (!targetBatch || !messageId) return;
      const uid = portalState.currentUser ? String(portalState.currentUser.userId || '').trim() : '';
      const roleLower = portalState.currentUser ? String(portalState.currentUser.role || '').toLowerCase() : '';
      const isAdminUser = ['admin', 'superadmin', 'instructor'].includes(roleLower);
      if (!isAdminUser && !isUserMonitorForBatch(uid, targetBatch)) {
        showToast(`🚫 Only the appointed Monitor for "${targetBatch}" or an Admin can pin/unpin messages in this group.`);
        return;
      }
      const allMsgsMap = getBatchGroupMessagesMap();
      const list = Array.isArray(allMsgsMap[targetBatch]) ? allMsgsMap[targetBatch] : [];
      const target = list.find(m => String(m.id) === String(messageId));
      if (!target) return;
      target.pinned = !target.pinned;
      saveBatchGroupMessagesMap(allMsgsMap, true);
      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
    }

export function deleteBatchGroupMessageById(messageId, explicitBatch = '', skipConfirm = false) {
      const targetBatch = explicitBatch || window.currentDashboardMonitoredBatch;
      if (!messageId) return;
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Batch Message?', 'Are you sure you want to permanently delete this batch message or poll?', () => deleteBatchGroupMessageById(messageId, explicitBatch, true));
        return;
      }
      const uid = portalState.currentUser ? String(portalState.currentUser.userId || '').trim() : '';
      const roleLower = portalState.currentUser ? String(portalState.currentUser.role || '').toLowerCase() : '';
      const isAdminUser = ['admin', 'superadmin', 'instructor'].includes(roleLower);
      const allMsgsMap = getBatchGroupMessagesMap();
      if (targetBatch && Array.isArray(allMsgsMap[targetBatch])) {
        const msgObj = allMsgsMap[targetBatch].find(m => String(m.id) === String(messageId));
        if (msgObj && !isAdminUser && !isUserMonitorForBatch(uid, targetBatch) && String(msgObj.authorId || '') !== uid) {
          showToast(`🚫 You can only delete messages in the batch group you monitor or your own posts.`);
          return;
        }
        allMsgsMap[targetBatch] = allMsgsMap[targetBatch].filter(m => String(m.id) !== String(messageId));
      } else {
        Object.keys(allMsgsMap).forEach(bKey => {
          if (Array.isArray(allMsgsMap[bKey])) {
            allMsgsMap[bKey] = allMsgsMap[bKey].filter(m => String(m.id) !== String(messageId));
          }
        });
      }
      saveBatchGroupMessagesMap(allMsgsMap, true);
      renderDashboardBatchMonitoringHub();
      if (typeof renderAdminBatchDiscussionBoard === 'function') renderAdminBatchDiscussionBoard();
      watchCloudSyncPromise(
        apiCall('deleteBatchGroupMessage', { batchName: targetBatch || 'ALL', messageId: messageId, msgId: messageId, id: messageId }, true),
        'Message deleted locally, but cloud sync failed',
        showToast
      );
      showToast('🗑️ Message removed from Batch Discussion Hub.');
    }

export function filterAdminBatchDiscussionCategory(category, btnEl) {
      window._activeAdminBatchDiscussionCategory = category || 'ALL';
      const sel = document.getElementById('admin-batch-discussion-filter-select');
      if (sel && sel.value !== window._activeAdminBatchDiscussionCategory) {
        sel.value = window._activeAdminBatchDiscussionCategory;
      }
      const bar = document.getElementById('admin-batch-discussion-filter-bar');
      if (bar) {
        bar.querySelectorAll('button[data-bdisc-cat]').forEach(b => {
          const isMatch = b.getAttribute('data-bdisc-cat') === window._activeAdminBatchDiscussionCategory;
          b.className = isMatch ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
        });
      }
      renderAdminBatchDiscussionBoard();
    }

export function postAdminBatchDiscussionMessage() {
      const batchSel = document.getElementById('admin-batch-discussion-batch-select');
      const tagSel = document.getElementById('admin-batch-discussion-tag-select');
      const wpmIn = document.getElementById('admin-batch-target-wpm');
      const accIn = document.getElementById('admin-batch-target-acc');
      const dlIn = document.getElementById('admin-batch-target-deadline');
      const pinChk = document.getElementById('admin-batch-discussion-pin-chk');
      const msgIn = document.getElementById('admin-batch-discussion-input');

      const selectedBatch = batchSel && batchSel.value ? batchSel.value : 'RP-Trail';
      const tagValue = tagSel && tagSel.value ? tagSel.value : 'target';
      const targetWpm = wpmIn ? wpmIn.value.trim() : '';
      const targetAcc = accIn ? accIn.value.trim() : '';
      const targetDeadline = dlIn ? dlIn.value.trim() : '';
      const isPinned = pinChk ? Boolean(pinChk.checked) : true;
      const text = msgIn ? msgIn.value.trim() : '';

      if (!text) {
        showToast('⚠️ Please enter an official instructor directive or study target for the batch.');
        if (msgIn) msgIn.focus();
        return;
      }

      const uid = portalState.currentUser ? String(portalState.currentUser.userId || 'ADMIN').trim() : 'ADMIN';
      const uName = portalState.currentUser ? String(portalState.currentUser.name || 'Instructor') : 'Instructor';
      const roleLower = portalState.currentUser ? String(portalState.currentUser.role || '').toLowerCase() : '';
      const isFullAdminOrSuper = roleLower === 'superadmin' || roleLower === 'admin';
      const userMonitorBatches = getUserMonitorBatchesList(uid);

      if (!isFullAdminOrSuper) {
        if (selectedBatch === 'ALL_BATCHES' || !isUserMonitorForBatch(uid, selectedBatch)) {
          showToast(`🚫 Monitor Permission Restricted: You can share directives ONLY for the group you monitor (${userMonitorBatches.join(', ') || 'None'}).`);
          return;
        }
      }

      const roleStr = roleLower === 'superadmin'
        ? 'Chief Instructor / Superadmin'
        : (isUserMonitorForBatch(uid, selectedBatch) && !isFullAdminOrSuper ? `Batch Monitor (${selectedBatch})` : 'Batch Instructor / Admin');

      const targetBatchesList = selectedBatch === 'ALL_BATCHES'
        ? getInstituteBatchesList()
        : [selectedBatch];

      const allMsgsMap = getBatchGroupMessagesMap();
      const baseTime = new Date().toISOString();

      targetBatchesList.forEach((bName, idx) => {
        const msgObj = {
          id: 'bdisc_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).substring(2, 6),
          batchName: bName,
          authorId: uid,
          authorName: uName,
          authorRole: roleStr,
          visibility: 'directive',
          isMonitorPost: true,
          tag: tagValue,
          pinned: isPinned,
          message: text,
          targetWpm,
          targetAcc,
          targetDeadline,
          timestamp: baseTime
        };
        if (!Array.isArray(allMsgsMap[bName])) allMsgsMap[bName] = [];
        allMsgsMap[bName].unshift(msgObj);

        watchCloudSyncPromise(
          apiCall('saveBatchGroupMessage', {
            batchName: bName,
            messageId: msgObj.id,
            id: msgObj.id,
            authorId: msgObj.authorId,
            senderId: msgObj.authorId,
            authorName: msgObj.authorName,
            senderName: msgObj.authorName,
            authorRole: msgObj.authorRole,
            senderRole: msgObj.authorRole,
            visibility: 'directive',
            tag: msgObj.tag,
            msgType: msgObj.tag,
            pinned: msgObj.pinned,
            isPinned: msgObj.pinned,
            targetWpm: msgObj.targetWpm,
            targetAcc: msgObj.targetAcc,
            targetDeadline: msgObj.targetDeadline,
            message: msgObj.message,
            messageText: msgObj.message
          }, true),
          'Directive posted locally, but cloud sync failed',
          showToast
        );
      });

      saveBatchGroupMessagesMap(allMsgsMap, true);
      if (batchDiscussionRealtimeChannel) {
        try {
          batchDiscussionRealtimeChannel.postMessage({
            type: 'BATCH_DISCUSSION_SYNC',
            toastText: `📢 New Instructor ${tagValue.toUpperCase()} posted for ${selectedBatch === 'ALL_BATCHES' ? 'All Batches' : selectedBatch}!`,
            timestamp: Date.now()
          });
        } catch (e) {}
      }

      if (msgIn) msgIn.value = '';
      if (wpmIn) wpmIn.value = '';
      if (accIn) accIn.value = '';
      if (dlIn) dlIn.value = '';

      renderAdminBatchDiscussionBoard();
      renderDashboardBatchMonitoringHub();
      pushPortalNotification(
        `📢 Batch ${tagValue === 'target' ? 'Study Target' : 'Instructor Directive'} (${selectedBatch === 'ALL_BATCHES' ? 'All Batches' : selectedBatch})`,
        text,
        tagValue === 'homework' ? 'homework' : 'info',
        'dashboard'
      );

      const notifySel = document.getElementById('admin-batch-discussion-notify-channel');
      const notifyChannel = notifySel ? String(notifySel.value || 'none').toLowerCase() : 'none';
      if (['email', 'telegram', 'both'].includes(notifyChannel)) {
        const metaParts = [
          targetWpm ? `Speed Target: ${targetWpm}` : '',
          targetAcc ? `Min Accuracy: ${targetAcc}` : '',
          targetDeadline ? `Deadline: ${targetDeadline}` : ''
        ].filter(Boolean);
        const alertTitle = `Batch ${tagValue === 'target' ? 'Study Target' : 'Directive'} (${selectedBatch === 'ALL_BATCHES' ? 'All Batches' : selectedBatch})`;
        const alertMsg = `📢 <b>${escapeHtml(alertTitle)}</b>\n`
          + `👤 <b>By:</b> ${escapeHtml(uName)} (${escapeHtml(roleStr)})\n`
          + (metaParts.length ? `🎯 ${escapeHtml(metaParts.join(' • '))}\n` : '')
          + `\n${escapeHtml(text)}`;
        apiCall('sendTelegramBatchWebhookAlert', {
          targetBatch: selectedBatch === 'ALL_BATCHES' ? 'ALL' : selectedBatch,
          deliveryChannel: notifyChannel,
          title: alertTitle,
          text: alertMsg,
          actorId: uid,
          actorName: uName
        }, true).catch(() => null);
      }

      logPortalAction('ADMIN_BATCH_DISCUSSION_POST', `Posted [${tagValue.toUpperCase()}] to "${selectedBatch}" (Channel: ${notifyChannel}): ${text.slice(0, 90)}`);
      const chSuffix = notifyChannel === 'both'
        ? ' + Email & Telegram'
        : (notifyChannel === 'email' ? ' + Email' : (notifyChannel === 'telegram' ? ' + Telegram' : ''));
      showToast(`✅ Official Instructor Directive Published To ${selectedBatch === 'ALL_BATCHES' ? 'All Batches' : selectedBatch}${chSuffix}!`);
    }

export function renderAdminBatchDiscussionBoard(showSyncToast = false) {
      if (showSyncToast) {
        pollRealtimeBatchDiscussionMessages(true);
      }
      const feedEl = document.getElementById('admin-batch-discussion-feed');
      const countPill = document.getElementById('admin-batch-discussion-count-pill');
      const batchSel = document.getElementById('admin-batch-discussion-batch-select');
      const searchIn = document.getElementById('admin-batch-discussion-search');
      if (!feedEl) return;

      const selectedBatch = batchSel && batchSel.value ? batchSel.value : 'RP-Trail';
      const activeCat = window._activeAdminBatchDiscussionCategory || 'ALL';
      const query = searchIn ? searchIn.value.toLowerCase().trim() : '';

      const allMsgsMap = getBatchGroupMessagesMap();
      const discRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const discAdminScope = discRoleLow === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
      let combinedPosts = [];
      if (selectedBatch === 'ALL_BATCHES') {
        Object.keys(allMsgsMap).forEach(bName => {
          if (discAdminScope.isRestricted && !isBatchAllowedForRestrictedAdmin(discAdminScope, bName)) return;
          const arr = Array.isArray(allMsgsMap[bName]) ? allMsgsMap[bName] : [];
          arr.forEach(m => combinedPosts.push({ ...m, batchName: m.batchName || bName }));
        });
      } else if (!discAdminScope.isRestricted || isBatchAllowedForRestrictedAdmin(discAdminScope, selectedBatch)) {
        const arr = Array.isArray(allMsgsMap[selectedBatch]) ? allMsgsMap[selectedBatch] : [];
        combinedPosts = arr.map(m => ({ ...m, batchName: m.batchName || selectedBatch }));
      }

      if (activeCat !== 'ALL') {
        combinedPosts = combinedPosts.filter(m => {
          const t = String(m.tag || 'announcement').toLowerCase();
          const vis = String(m.visibility || 'directive').toLowerCase();
          if (activeCat === 'directives') return vis !== 'private_monitor' && t !== 'private_query';
          if (activeCat === 'private_query' || activeCat === 'chat') return vis === 'private_monitor' || t === 'private_query';
          return t === activeCat.toLowerCase();
        });
      }

      if (query) {
        combinedPosts = combinedPosts.filter(m =>
          String(m.message || '').toLowerCase().includes(query) ||
          String(m.authorName || '').toLowerCase().includes(query) ||
          String(m.batchName || '').toLowerCase().includes(query) ||
          String(m.targetWpm || '').toLowerCase().includes(query)
        );
      }

      combinedPosts.sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        return new Date(b.timestamp || 0) - new Date(a.timestamp || 0);
      });

      if (countPill) {
        countPill.innerText = `${combinedPosts.length} Item${combinedPosts.length === 1 ? '' : 's'}`;
      }

      if (combinedPosts.length === 0) {
        feedEl.innerHTML = `
          <div style="text-align: center; padding: 22px 16px; background: var(--background); border: 1px dashed var(--border); border-radius: 10px; color: var(--text-muted); font-size: 12.5px;">
            <i class="fa-solid fa-bullhorn" style="font-size: 22px; color: #0d9488; margin-bottom: 6px; display: block;"></i>
            No batch directives or student private queries found for <strong>${selectedBatch === 'ALL_BATCHES' ? 'All Batches' : escapeHtml(selectedBatch)}</strong>.
          </div>
        `;
      } else {
        const tagBadgeMeta = {
          target: { label: '🎯 STUDY TARGET', bg: 'rgba(13,148,136,0.14)', color: '#0f766e' },
          announcement: { label: '📢 INSTRUCTOR DIRECTIVE', bg: 'rgba(245,158,11,0.16)', color: '#b45309' },
          homework: { label: '📚 HOMEWORK DRILL', bg: 'rgba(79,70,229,0.14)', color: '#4338ca' },
          discussion: { label: '💬 INSTRUCTOR NOTE', bg: 'rgba(2,132,199,0.14)', color: '#0369a1' },
          private_query: { label: '🔒 PRIVATE STUDENT QUERY TO MONITOR', bg: 'rgba(124,58,237,0.16)', color: '#6d28d9' }
        };

        const escJsAttrPost = (val) => escapeHtml(String(val ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        feedEl.innerHTML = combinedPosts.map(m => {
          const isPriv = m.visibility === 'private_monitor' || m.tag === 'private_query';
          const tKey = isPriv ? 'private_query' : String(m.tag || 'announcement').toLowerCase();
          const badge = tagBadgeMeta[tKey] || tagBadgeMeta.announcement;
          const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
          const safeId = escJsAttrPost(m.id || '');
          const safeBatch = escJsAttrPost(m.batchName || selectedBatch);
          return `
            <div class="rp-batch-msg-card" style="padding: 11px 14px; border-radius: 10px; background: ${isPriv ? 'rgba(124,58,237,0.06)' : (m.pinned ? 'rgba(245, 158, 11, 0.10)' : 'var(--background)')}; border: 1px solid ${isPriv ? 'rgba(124,58,237,0.32)' : (m.pinned ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)')}; border-left: 4px solid ${isPriv ? '#7c3aed' : (m.pinned ? '#f59e0b' : '#0d9488')};">
              <div class="rp-batch-msg-row">
                <div style="flex: 1 1 200px; min-width: 0;">
                  <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 5px;">
                    ${m.pinned && !isPriv ? `<span style="background:#d97706; color:#fff; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:6px;"><i class="fa-solid fa-thumbtack"></i> PINNED</span>` : ''}
                    <span style="font-size: 10px; font-weight: 900; padding: 2px 8px; border-radius: 6px; background: ${badge.bg}; color: ${badge.color};">${badge.label}</span>
                    <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 6px; background: var(--surface); border: 1px solid var(--border); color: var(--secondary);"><i class="fa-solid fa-users-rectangle" style="color:#0d9488;"></i> ${escapeHtml(m.batchName || 'RP-Trail')}</span>
                    <strong style="font-size: 12px; color: var(--secondary);">${escapeHtml(m.authorName || m.authorId || 'Instructor')}</strong>
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted);">(${escapeHtml(m.authorRole || 'Instructor')})</span>
                    ${isPriv ? `<span style="font-size: 10.5px; font-weight: 800; color: #6d28d9;"><i class="fa-solid fa-arrow-right"></i> To Monitor: ${escapeHtml(m.recipientMonitorName || 'Batch Monitor')}</span>` : ''}
                    <span class="tabular-nums" style="font-size: 10.5px; color: var(--text-muted); margin-left: auto;">${escapeHtml(timeStr)}</span>
                  </div>
                  <div class="rp-batch-msg-body">${escapeHtml(String(m.message || ''))}</div>
                  ${formatBatchDiscussionTargetPillsHtml(m)}
                </div>
                <div class="rp-batch-msg-actions">
                  ${!isPriv ? `
                    <button type="button" class="btn btn-sm btn-secondary rp-table-icon-btn" style="padding: 4px 8px; font-size: 11px;" title="Pin / Unpin Directive" onclick="togglePinBatchGroupMessage('${safeId}', '${safeBatch}')">
                      <i class="fa-solid fa-thumbtack" style="${m.pinned ? 'color:#d97706;' : ''}"></i>
                    </button>
                  ` : ''}
                  <button type="button" class="btn btn-sm rp-soft-danger-btn rp-table-icon-btn" style="padding: 4px 8px; font-size: 11px;" title="Delete Item" onclick="deleteBatchGroupMessageById('${safeId}', '${safeBatch}')">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </div>
              </div>
              ${isPriv ? renderPrivateQueryRepliesHtml(m, m.batchName || selectedBatch, true) : ''}
            </div>
          `;
        }).join('');
      }
    }

export function populateAllBatchSelectDropdowns(force = false) {
      const batches = getInstituteBatchesList();
      const monitorsMap = getBatchMonitorsMap();
      const totalBadge = document.getElementById('admin-total-batches-count-badge');
      if (totalBadge) {
        totalBadge.innerText = `${batches.length} Active Batch${batches.length === 1 ? '' : 'es'}`;
      }

      const monitorCountBadge = document.getElementById('admin-total-monitors-count-badge');
      const appointedMonitorAssignments = [];
      Object.keys(monitorsMap).forEach(b => {
        const list = getBatchMonitorsList(b, monitorsMap);
        list.forEach(entry => {
          appointedMonitorAssignments.push({ batchName: b, entry });
        });
      });
      if (monitorCountBadge) {
        monitorCountBadge.innerText = `${appointedMonitorAssignments.length} Monitor${appointedMonitorAssignments.length === 1 ? '' : 's'} Appointed (Max ${MAX_MONITORS_PER_BATCH}/Batch)`;
      }

      const chipSearchInput = document.getElementById('admin-batch-chip-search-input');
      const chipQuery = chipSearchInput ? chipSearchInput.value.toLowerCase().trim() : '';
      const visibleBatches = chipQuery
        ? batches.filter(b => b.toLowerCase().includes(chipQuery))
        : batches;

      const escJsAttr = (val) => escapeHtml(String(val ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const chipsBar = document.getElementById('admin-batches-chips-bar');
      if (chipsBar) {
        let allUsersRaw = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
        const vMap = (typeof window.getBatchValidityMap === 'function' ? window.getBatchValidityMap() : {}) || {};
        if (visibleBatches.length === 0) {
          chipsBar.innerHTML = `<span style="font-size:12px; color:var(--text-muted); padding:8px;">No batches match "${escapeHtml(chipQuery)}".</span>`;
        } else {
          // Precompute per-batch student counts in O(users + batches) instead of O(batches * users^2)
          const batchUserCounts = new Map();
          const allBatchLowerList = visibleBatches.map((b) => String(b || '').trim().toLowerCase());
          for (let ui = 0; ui < allUsersRaw.length; ui++) {
            const u = allUsersRaw[ui];
            if (!u) continue;
            const uid = u.UserID || u.userId;
            const assignedList = getUserAssignedBatchesList(uid, u.Batch || u.batch);
            const hasAll = assignedList.includes('ALL_BATCHES');
            const assignedSet = hasAll ? null : new Set(assignedList.map((x) => x.toLowerCase()));
            const isMemberRole = String(u.Role || u.role || '').toLowerCase() === 'member' || Boolean(u.IsMemberAllAccess || u.isMemberAllAccess);
            for (let bi = 0; bi < visibleBatches.length; bi++) {
              const bKey = allBatchLowerList[bi];
              if (hasAll || (assignedSet && assignedSet.has(bKey)) || (isMemberRole && evaluateClientMemberBatchAccess(u, visibleBatches[bi]))) {
                batchUserCounts.set(bKey, (batchUserCounts.get(bKey) || 0) + 1);
              }
            }
          }
          const formatBatchReadableDate = (raw) => {
            const s = String(raw || '').trim();
            if (!s) return '';
            const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (m) {
              const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
              if (!isNaN(dt.getTime())) return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            }
            const parsed = new Date(s);
            if (!isNaN(parsed.getTime())) return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            return s;
          };
          const countBadgeEl = document.getElementById('admin-total-batches-count-badge');
          if (countBadgeEl) {
            const openCnt = visibleBatches.filter(b => !getBatchAdmissionState(b).isClosed).length;
            countBadgeEl.textContent = `${visibleBatches.length} Total · ${openCnt} Open`;
          }
          chipsBar.innerHTML = visibleBatches.map(b => {
            const count = batchUserCounts.get(String(b || '').trim().toLowerCase()) || 0;
            const safeB = escJsAttr(b);
            const canDelete = b !== 'RP-Trail';
            const admState = getBatchAdmissionState(b);
            const isClosed = admState.isClosed;
            const closeDate = admState.admissionCloseDate;
            const validUntilDate = String(vMap[b] || '').trim();
            const fmtCloseDate = formatBatchReadableDate(closeDate);
            const fmtValidDate = formatBatchReadableDate(validUntilDate);
            const monList = getBatchMonitorsList(b, monitorsMap);
            const monSummary = monList.length > 0
              ? `Monitors (${monList.length}/${MAX_MONITORS_PER_BATCH}): ${monList.map(m => m.userName || m.userId).join(', ')}`
              : 'No monitor assigned';
            const statusLabel = isClosed
              ? (admState.reason === 'date' && fmtCloseDate ? `Closed (${fmtCloseDate})` : 'Closed Manually')
              : (fmtCloseDate ? `Open · Adm Closes ${fmtCloseDate}` : 'Admission Open');
            const toggleTitle = isClosed
              ? (admState.reason === 'date'
                  ? `Auto-Closed after ${fmtCloseDate} — Click to Reopen Admission Manually`
                  : 'Manually Closed — Click to Reopen Admission')
              : 'Admission Open — Click to Close Admission Manually';
            return `
              <div class="rp-admin-batch-dir-row ${isClosed ? 'is-closed' : ''}">
                <div class="rp-admin-batch-dir-info">
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <button type="button" onclick="quickFilterAdminUsersByBatch('${safeB}')" title="Filter students in ${escapeHtml(b)}" style="background:none; border:none; padding:0; font:inherit; font-size:13.5px; font-weight:800; color:var(--secondary); cursor:pointer; text-align:left; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                      ${escapeHtml(b)}
                    </button>
                    <span class="tabular-nums" style="font-size:11px; font-weight:800; color:#4f46e5; background:rgba(79,70,229,0.1); padding:2px 7px; border-radius:6px; white-space:nowrap;">
                      ${count} Student${count === 1 ? '' : 's'}
                    </span>
                    <span class="tabular-nums" style="font-size:11px; font-weight:800; color:${isClosed ? '#dc2626' : (closeDate ? '#b45309' : '#059669')}; background:${isClosed ? 'rgba(220,38,38,0.12)' : (closeDate ? 'rgba(217,119,6,0.12)' : 'rgba(16,185,129,0.12)')}; padding:2px 7px; border-radius:6px; white-space:nowrap;">
                      ${escapeHtml(statusLabel)}
                    </span>
                  </div>
                  <div class="tabular-nums" style="font-size:11.5px; color:var(--text-muted); margin-top:4px; display:flex; gap:10px; flex-wrap:wrap;">
                    <span style="white-space:nowrap;"><i class="fa-regular fa-calendar-check" style="color:var(--primary);"></i> Valid Until: <strong style="color:var(--secondary);">${escapeHtml(fmtValidDate || (b === 'RP-Trail' ? 'Permanent Free' : 'No Expiry'))}</strong></span>
                    <span><i class="fa-solid fa-user-shield" style="color:#d97706;"></i> ${escapeHtml(monSummary)}</span>
                  </div>
                </div>
                <div class="rp-admin-batch-dir-actions">
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" onclick="quickFilterAdminUsersByBatch('${safeB}')" title="Show students in this batch">
                    <i class="fa-solid fa-filter"></i> Filter
                  </button>
                  ${canDelete ? `
                    <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px; color:${isClosed ? '#059669' : '#b45309'}; border-color:${isClosed ? 'rgba(16,185,129,0.35)' : 'rgba(217,119,6,0.35)'};" title="${escapeHtml(toggleTitle)}" onclick="toggleInstituteBatchEnrollment('${safeB}')">
                      <i class="fa-solid ${isClosed ? 'fa-lock-open' : 'fa-lock'}"></i> ${isClosed ? 'Reopen' : 'Close Adm'}
                    </button>
                    <button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; min-height:28px;" title="Edit batch name, validity, admission close date & status" onclick="openRenameInstituteBatchInline('${safeB}')">
                      <i class="fa-solid fa-pen-to-square"></i> Edit
                    </button>
                    <button type="button" class="btn btn-sm rp-soft-danger-btn" style="padding:4px 9px; font-size:11px; min-height:28px;" title="Delete batch" onclick="deleteInstituteBatch('${safeB}')">
                      <i class="fa-solid fa-trash"></i> Delete
                    </button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');
        }
      }

      // Render Appointed Batch Monitors Bar (supports up to 3 monitors per batch)
      const monitorsChipsBar = document.getElementById('admin-monitors-chips-bar');
      if (monitorsChipsBar) {
        if (appointedMonitorAssignments.length === 0) {
          monitorsChipsBar.innerHTML = `<span style="font-size:11.5px; color:var(--text-muted); padding:2px 6px;">No Batch Monitor appointed yet — select a student &amp; batch above or click the 🎖️ Crown icon next to any user's batch chip below (Max ${MAX_MONITORS_PER_BATCH} monitors per batch).</span>`;
        } else {
          monitorsChipsBar.innerHTML = `<span style="font-size:11px; font-weight:800; color:#b45309; margin-right:4px;"><i class="fa-solid fa-user-shield"></i> Appointed Monitors (${appointedMonitorAssignments.length}):</span>` +
            appointedMonitorAssignments.map(({ batchName: b, entry }) => {
              const safeB = escJsAttr(b);
              const safeUid = escJsAttr(entry.userId || '');
              const batchTotal = getBatchMonitorsList(b, monitorsMap).length;
              return `
                <span style="display:inline-flex; align-items:center; gap:6px; padding:3px 10px; border-radius:999px; background:linear-gradient(135deg, rgba(245,158,11,0.16), rgba(217,119,6,0.12)); border:1px solid rgba(245,158,11,0.45); font-size:11px; font-weight:800; color:#b45309;">
                  <span>🎖️ <strong>${escapeHtml(entry.userName || entry.userId)}</strong> (${escapeHtml(b)} · ${batchTotal}/${MAX_MONITORS_PER_BATCH})</span>
                  <i class="fa-solid fa-xmark" style="cursor:pointer; color:#dc2626; font-size:10.5px;" title="Remove ${escapeHtml(entry.userName || entry.userId)} as Monitor for ${escapeHtml(b)}" onclick="removeBatchMonitorAppointment('${safeB}', '${safeUid}')"></i>
                </span>
              `;
            }).join('');
        }
      }

      // Memoize static select dropdown options so batch chip search or repeated subtab switches never rebuild large DOM <select> lists unnecessarily
      const _ddSig = [
        batches.join('|'),
        appointedMonitorAssignments.map(a => `${a.batchName}:${a.entry.userId}`).join(','),
        String(portalState.currentUser?.role || '').toLowerCase(),
        String(portalState.currentUser?.userId || ''),
        Array.isArray(portalState.adminData?.users) ? portalState.adminData.users.length : 0,
        JSON.stringify(getAllowedAdminUploadBatchesForCurrentUser())
      ].join('::');

      const monitorBatchSel = document.getElementById('admin-appoint-monitor-batch-select');
      const uploadGridCheck = document.getElementById('adm-upload-batches-checkbox-grid');
      const uploadScopeSigNow = JSON.stringify(getAllowedAdminUploadBatchesForCurrentUser());
      const uploadGridNeedsBuild = Boolean(
        uploadGridCheck && (!uploadGridCheck.children.length || uploadGridCheck.dataset.rpUploadScopeSig !== uploadScopeSigNow)
      );
      const _shouldRebuildDropdowns = Boolean(force === true) || uploadGridNeedsBuild || (monitorBatchSel ? monitorBatchSel.dataset.rpDdSig !== _ddSig : true);

      if (_shouldRebuildDropdowns) {
        if (monitorBatchSel) {
          monitorBatchSel.dataset.rpDdSig = _ddSig;
          const prevB = monitorBatchSel.value || '';
          monitorBatchSel.innerHTML = `<option value="">👥 Select Batch for Monitor...</option>` +
            batches.map(b => {
              const mList = getBatchMonitorsList(b, monitorsMap);
              const countTag = mList.length >= MAX_MONITORS_PER_BATCH
                ? ` (${mList.length}/${MAX_MONITORS_PER_BATCH} Full)`
                : (mList.length > 0 ? ` (${mList.length}/${MAX_MONITORS_PER_BATCH}: ${mList.map(m => m.userName || m.userId).join(', ')})` : ` (0/${MAX_MONITORS_PER_BATCH})`);
              return `<option value="${escapeHtml(b)}">${escapeHtml(b)}${escapeHtml(countTag)}</option>`;
            }).join('');
          if ([...monitorBatchSel.options].some(o => o.value === prevB)) monitorBatchSel.value = prevB;
        }

        // Populate Admin Real-Time Batch Discussion Dropdown (Restrict Monitor & Restricted Admin strictly to permitted batches)
        const adminDiscBatchSel = document.getElementById('admin-batch-discussion-batch-select');
        const curUidForScope = portalState.currentUser ? String(portalState.currentUser.userId || '').trim() : '';
        const curRoleForScope = portalState.currentUser ? String(portalState.currentUser.role || '').toLowerCase() : '';
        const rawAdminPermsForScope = curRoleForScope === 'admin' ? getEffectiveAdminRawPermissionsString(portalState.currentUser) : 'ALL';
        const adminBatchScope = curRoleForScope === 'admin' ? getRestrictedAdminBatchScope(rawAdminPermsForScope) : { isRestricted: false };
        if (adminDiscBatchSel) {
          const isSuper = curRoleForScope === 'superadmin';
          const isAdmin = curRoleForScope === 'admin';
          const userMonitoredBatches = getUserMonitorBatchesList(curUidForScope);
          let allowedDiscBatches = [];
          if (isSuper) {
            allowedDiscBatches = batches;
          } else if (isAdmin) {
            allowedDiscBatches = adminBatchScope.isRestricted
              ? batches.filter(b => isBatchAllowedForRestrictedAdmin(adminBatchScope, b))
              : batches;
          } else {
            allowedDiscBatches = userMonitoredBatches;
          }
          const allowBroadcastAll = isSuper || (isAdmin && !adminBatchScope.isRestricted);
          const prevD = adminDiscBatchSel.value || (allowedDiscBatches[0] || '');
          adminDiscBatchSel.innerHTML =
            (allowedDiscBatches.length > 0
              ? allowedDiscBatches.map(b => {
                  const mList = getBatchMonitorsList(b, monitorsMap);
                  const mNames = mList.length > 0 ? ` (Monitor${mList.length > 1 ? 's' : ''}: ${mList.map(m => m.userName || m.userId).join(', ')})` : '';
                  return `<option value="${escapeHtml(b)}">👥 ${escapeHtml(b)}${escapeHtml(mNames)}</option>`;
                }).join('')
              : `<option value="" disabled selected>⚠️ No Monitored Batches</option>`) +
            (allowBroadcastAll ? `<option value="ALL_BATCHES">🌐 All Batches (Broadcast to Every Batch)</option>` : '');
          if ([...adminDiscBatchSel.options].some(o => o.value === prevD)) {
            adminDiscBatchSel.value = prevD;
          }
        }

        const monitorUserSel = document.getElementById('admin-appoint-monitor-user-select');
        if (monitorUserSel) {
          const prevU = monitorUserSel.value || '';
          const allUsersRaw = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
          monitorUserSel.innerHTML = `<option value="">🎖️ Select Student / Member to Appoint as Monitor...</option>` +
            allUsersRaw.map(u => {
              const uid = String(u.UserID || '');
              const safeUid = escapeHtml(uid);
              const safeUname = escapeHtml(String(u.Name || uid));
              const safeUBatch = escapeHtml(String(getUserAssignedBatch(uid, u.Batch || u.batch) || ''));
              return `<option value="${safeUid}" data-uname="${safeUname}">${safeUname} (${safeUid} • ${safeUBatch})</option>`;
            }).join('');
          if ([...monitorUserSel.options].some(o => o.value === prevU)) monitorUserSel.value = prevU;
        }

        const userFilterSel = document.getElementById('admin-filter-user-batch');
        if (userFilterSel) {
          const prevVal = userFilterSel.value || 'ALL';
          const uniqueMonitorIds = new Set(appointedMonitorAssignments.map(a => String(a.entry.userId || '').trim().toLowerCase()));
          userFilterSel.innerHTML = `<option value="ALL">👥 Filter Batch: All Batches (${batches.length})</option>` +
            `<option value="MONITORS_ONLY">🎖️ Appointed Batch Monitors (${uniqueMonitorIds.size})</option>` +
            batches.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
          if ([...userFilterSel.options].some(o => o.value === prevVal)) userFilterSel.value = prevVal;
        }

        const uploadBatchHidden = document.getElementById('adm-upload-batch');
        const uploadBatchesGrid = document.getElementById('adm-upload-batches-checkbox-grid');
        const prevUploadBatchVal = uploadBatchHidden ? (uploadBatchHidden.value || 'ALL') : 'ALL';
        const allowedUploadBatches = getAllowedAdminUploadBatchesForCurrentUser();
        const canUseAllBatches = allowedUploadBatches === 'ALL';
        const normBatchKeyCi = (bName) => {
          const low = String(bName || '').trim().toLowerCase();
          if (low === 'rp-trial' || low === 'free tier' || low === 'general batch') return 'rp-trail';
          return low;
        };
        const permittedBatches = (() => {
          if (canUseAllBatches) return batches;
          if (!Array.isArray(allowedUploadBatches) || allowedUploadBatches.length === 0) return [];
          const out = [];
          const seen = new Set();
          const batchesByAlias = new Map();
          batches.forEach(b => {
            const k = normBatchKeyCi(b);
            if (k && !batchesByAlias.has(k)) batchesByAlias.set(k, b);
          });
          allowedUploadBatches.forEach(rawAb => {
            const cleanAb = String(rawAb || '').trim();
            const k = normBatchKeyCi(cleanAb);
            if (!k || k === '-' || seen.has(k)) return;
            seen.add(k);
            // Preserve explicitly permitted batches even if absent from batches list (e.g. RP-Trail or not-yet-synced batch)
            const display = batchesByAlias.get(k) || (k === 'rp-trail' ? 'RP-Trail' : cleanAb);
            out.push(display);
          });
          return out;
        })();

        if (uploadBatchesGrid) {
          const prevSelectedList = normalizeBatchList(prevUploadBatchVal);
          const prevIsAll = canUseAllBatches && (
            prevSelectedList.length === 0 ||
            prevSelectedList.some(b => ['all', 'all_batches'].includes(b.toLowerCase()))
          );
          const prevLowerSet = new Set(prevSelectedList.map(normBatchKeyCi));
          const selectableBatches = canUseAllBatches
            ? ['RP-Trail', ...permittedBatches.filter(b => normBatchKeyCi(b) !== 'rp-trail')]
            : permittedBatches;

          let chipsHtml = '';
          if (canUseAllBatches) {
            chipsHtml += `<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer; padding:5px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><input type="checkbox" class="adm-upload-batch-chk" value="ALL" ${prevIsAll ? 'checked' : ''} onchange="syncAdminUploadBatchCheckboxes(this)"> 🌐 All Batches (Everyone)</label>`;
          }
          if (selectableBatches.length === 0 && !canUseAllBatches) {
            chipsHtml += `<span style="font-size:12px; color:#dc2626; font-weight:700;"><i class="fa-solid fa-ban"></i> No upload batches permitted by Superadmin.</span>`;
          } else {
            chipsHtml += selectableBatches.map((b, idx) => {
              const safeB = escapeHtml(b);
              const bKey = normBatchKeyCi(b);
              const isFree = bKey === 'rp-trail';
              const checked = !prevIsAll && (prevLowerSet.has(bKey) || (!canUseAllBatches && prevLowerSet.size === 0 && idx === 0));
              return `<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer; padding:5px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><input type="checkbox" class="adm-upload-batch-chk" value="${safeB}" ${checked ? 'checked' : ''} onchange="syncAdminUploadBatchCheckboxes(this)"> ${isFree ? '🆓 RP-Trial (Free Tier)' : '👥 ' + safeB}</label>`;
            }).join('');
            if (canUseAllBatches && permittedBatches.length === 0) {
              chipsHtml += `<span style="font-size:11px; color:var(--text-muted); padding:4px 6px;">Create custom batches in <strong>Users &amp; Batches &rarr; Create &amp; Manage Batches</strong> to target specific paid batches.</span>`;
            }
          }
          uploadBatchesGrid.innerHTML = chipsHtml;
          uploadBatchesGrid.dataset.rpUploadScopeSig = uploadScopeSigNow;
          syncAdminUploadBatchCheckboxes(null);
        } else if (uploadBatchHidden && uploadBatchHidden.tagName === 'SELECT') {
          uploadBatchHidden.innerHTML = (canUseAllBatches ? `<option value="ALL">🌐 All Batches (Available to All Students)</option><option value="RP-Trail">🆓 RP-Trial (Free Tier)</option>` : '') +
            permittedBatches.map(b => `<option value="${escapeHtml(b)}">👥 ${escapeHtml(b)}</option>`).join('');
          if ([...uploadBatchHidden.options].some(o => o.value === prevUploadBatchVal)) uploadBatchHidden.value = prevUploadBatchVal;
        }

        const liveBatchSel = document.getElementById('live-test-target-batch');
        if (liveBatchSel) {
          const prevVal = liveBatchSel.value || '';
          const allowGlobalLive = curRoleForScope === 'superadmin' || (!adminBatchScope.isRestricted && canUseAllBatches);
          const permittedLiveBatches = curRoleForScope === 'admin' && (adminBatchScope.isRestricted || !canUseAllBatches)
            ? batches.filter(b => canAdminViewMaterialScope(rawAdminPermsForScope, { role: 'admin', accessLevel: 'user', targetBatch: b }).allowed)
            : batches;
          liveBatchSel.innerHTML = (allowGlobalLive ? `<option value="ALL">🌐 All Batches (All-India Open Window)</option>` : '') +
            (permittedLiveBatches.length > 0
              ? permittedLiveBatches.map(b => `<option value="${escapeHtml(b)}">👥 ${escapeHtml(b)}</option>`).join('')
              : (!allowGlobalLive ? `<option value="" disabled selected>No Permitted Batches</option>` : ''));
          if ([...liveBatchSel.options].some(o => o.value === prevVal)) liveBatchSel.value = prevVal;
        }

        const matBatchFilterSel = document.getElementById('admin-filter-material-batch');
        if (matBatchFilterSel) {
          const prevMatB = matBatchFilterSel.value || 'ALL';
          const canViewGlobalMats = curRoleForScope === 'superadmin' || canAdminViewMaterialScope(rawAdminPermsForScope, { role: 'admin', accessLevel: 'user', targetBatch: 'ALL' }).allowed;
          const permittedMatFilterBatches = curRoleForScope === 'admin'
            ? batches.filter(b => canAdminViewMaterialScope(rawAdminPermsForScope, { role: 'admin', accessLevel: 'user', targetBatch: b }).allowed)
            : batches;
          matBatchFilterSel.innerHTML = `<option value="ALL">All Permitted Batches</option>` +
            (canViewGlobalMats ? `<option value="GLOBAL_ALL">Global (All Batches)</option>` : '') +
            permittedMatFilterBatches.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
          if ([...matBatchFilterSel.options].some(o => o.value === prevMatB)) matBatchFilterSel.value = prevMatB;
        }

        const bulkAssignBatchSel = document.getElementById('admin-bulk-assign-target-batch-select');
        if (bulkAssignBatchSel) {
          const prevBa = bulkAssignBatchSel.value || '';
          const vMapBa = typeof window.getBatchValidityMap === 'function' ? window.getBatchValidityMap() : {};
          const permittedBulkBatches = curRoleForScope === 'admin' && adminBatchScope.isRestricted
            ? batches.filter(b => isBatchAllowedForRestrictedAdmin(adminBatchScope, b))
            : batches;
          bulkAssignBatchSel.innerHTML = '<option value="">-- 1. Select Target Batch --</option>' +
            permittedBulkBatches.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}${vMapBa[b] ? ' (Valid: ' + escapeHtml(vMapBa[b]) + ')' : ''}</option>`).join('');
          if ([...bulkAssignBatchSel.options].some((o) => o.value === prevBa)) bulkAssignBatchSel.value = prevBa;
        }
        if (typeof window.populateAdminMaterialsBulkEditControls === 'function') {
          try { window.populateAdminMaterialsBulkEditControls(); } catch (_bmeErr) {}
        }

        const suiteCsvBatchSel = document.getElementById('suite-csv-default-batch');
        if (suiteCsvBatchSel) {
          const prevCsvB = suiteCsvBatchSel.value || 'RP-Trail';
          const orderedBatches = ['RP-Trail', ...batches.filter(b => String(b).toLowerCase() !== 'rp-trail')];
          if (suiteCsvBatchSel.tagName === 'SELECT') {
            suiteCsvBatchSel.innerHTML = orderedBatches.map(b => {
              const isFree = String(b).toLowerCase() === 'rp-trail';
              return `<option value="${escapeHtml(b)}">${isFree ? 'RP-Trial (Free Tier)' : escapeHtml(b)}</option>`;
            }).join('');
            if ([...suiteCsvBatchSel.options].some(o => o.value === prevCsvB)) {
              suiteCsvBatchSel.value = prevCsvB;
            } else {
              suiteCsvBatchSel.value = 'RP-Trail';
            }
          }
        }
      }

      const bdiscBodyEl = document.getElementById('admin-sub-batch-discussion');
      if (bdiscBodyEl && bdiscBodyEl.style.display !== 'none' && typeof renderAdminBatchDiscussionBoard === 'function') {
        renderAdminBatchDiscussionBoard();
      }
      const schedAlertsBodyEl = document.getElementById('admin-sub-scheduled-alerts');
      if (schedAlertsBodyEl && schedAlertsBodyEl.style.display !== 'none' && typeof window.populateTelegramBatchDropdowns === 'function') {
        window.populateTelegramBatchDropdowns();
      }
    
  try { portalHooks.emit('afterBatchDropdownsPopulated'); } catch (_hk) {}
}

export function deleteInstituteBatch(batchName, skipConfirm = false) {
      if (!batchName || batchName === 'RP-Trail') return;
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Institute Batch?', `Delete batch "${batchName}"? Assigned students will fall back to RP-Trial.`, () => deleteInstituteBatch(batchName, true));
        return;
      }
      const list = getInstituteBatchesList().filter(b => b !== batchName);
      saveInstituteBatchesList(list, false);
      const map = getUserBatchAssignmentsMap();
      Object.keys(map).forEach(uid => {
        const curList = parseBatchListValue(map[uid]).filter(b => b !== batchName);
        map[uid] = curList.length > 0 ? curList : ['RP-Trail'];
      });
      saveUserBatchAssignmentsMap(map);
      const monMap = getBatchMonitorsMap();
      if (monMap[batchName]) {
        monMap[batchName] = [];
        saveBatchMonitorsMap(monMap);
      }
      let nextVMap = {};
      if (typeof window.getBatchValidityMap === 'function' && typeof window.saveBatchValidityMap === 'function') {
        const vMap = { ...window.getBatchValidityMap() };
        delete vMap[batchName];
        window.saveBatchValidityMap(vMap, false);
        nextVMap = vMap;
      }
      if (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object') {
        delete window.rpBatchMetaMap[batchName];
      }
      if (portalState.adminData?.batchMetaMap) delete portalState.adminData.batchMetaMap[batchName];
      if (portalState.globalData?.batchMetaMap) delete portalState.globalData.batchMetaMap[batchName];
      if (portalState.adminData?.feeConfig?.batchPlans) delete portalState.adminData.feeConfig.batchPlans[batchName];
      if (portalState.globalData?.feeConfig?.batchPlans) delete portalState.globalData.feeConfig.batchPlans[batchName];
      if (portalState.adminData?.feeConfig?.batchFees) delete portalState.adminData.feeConfig.batchFees[batchName];
      if (portalState.globalData?.feeConfig?.batchFees) delete portalState.globalData.feeConfig.batchFees[batchName];
      if (typeof apiCall === 'function') {
        watchCloudSyncPromise(
          apiCall('saveInstituteBatches', { batches: list, batchValidityMap: nextVMap }, true),
          'Batch removal saved locally, but cloud sync failed',
          showToast
        );
      }
      populateAllBatchSelectDropdowns();
      if (typeof window.renderAdminFeeBuildersOnly === 'function') {
        try { window.renderAdminFeeBuildersOnly(); } catch (_e) {}
      }
      renderAdminUsers();
      showToast(`🗑️ Removed Batch "${batchName}".`);
    }

let _pendingRenameOldBatchName = '';

window.setRenameBatchValidityPresetDays = function (days) {
      const inp = document.getElementById('admin-rename-batch-validity-input');
      if (!inp) return;
      const dNum = Number(days || 0);
      if (!dNum || dNum <= 0) {
        inp.value = '';
        return;
      }
      const dt = new Date(Date.now() + dNum * 86400000);
      inp.value = getLocalDateString(dt);
    };

export function getBatchEnrollmentStatusMap() {
      const metaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object' && Object.keys(window.rpBatchMetaMap).length > 0)
        ? window.rpBatchMetaMap
        : ((portalState.adminData && portalState.adminData.batchMetaMap) || (portalState.globalData && portalState.globalData.batchMetaMap) || {});
      const out = {};
      Object.keys(metaMap).forEach((k) => {
        const entry = metaMap[k] || {};
        const rawSt = String(entry.enrollmentStatus || entry.status || entry.Status || 'Open').trim().toLowerCase();
        out[k] = (rawSt === 'closed' || rawSt === 'enrollment_closed') ? 'Closed' : 'Open';
      });
      return out;
    }

export function getBatchAdmissionState(batchName) {
      const metaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object' && Object.keys(window.rpBatchMetaMap).length > 0)
        ? window.rpBatchMetaMap
        : ((portalState.adminData && portalState.adminData.batchMetaMap) || (portalState.globalData && portalState.globalData.batchMetaMap) || {});
      return getBatchAdmissionStateFromMeta(batchName, metaMap);
    }

export function isBatchEnrollmentClosed(batchName) {
      const metaMap = (window.rpBatchMetaMap && typeof window.rpBatchMetaMap === 'object' && Object.keys(window.rpBatchMetaMap).length > 0)
        ? window.rpBatchMetaMap
        : ((portalState.adminData && portalState.adminData.batchMetaMap) || (portalState.globalData && portalState.globalData.batchMetaMap) || {});
      return isBatchEnrollmentClosedFromMeta(batchName, metaMap);
    }

function _applyLocalBatchEnrollmentStatus(batchName, nextStatus, oldBatchName = '', admissionCloseDate = undefined) {
      const clean = String(batchName || '').trim();
      const normStatus = String(nextStatus || 'Open').trim().toLowerCase() === 'closed' ? 'Closed' : 'Open';
      const baseMeta = {
        ...((portalState.globalData && portalState.globalData.batchMetaMap) || {}),
        ...((portalState.adminData && portalState.adminData.batchMetaMap) || {}),
        ...(window.rpBatchMetaMap || {})
      };
      if (oldBatchName && oldBatchName !== clean && baseMeta[oldBatchName]) {
        const prev = baseMeta[oldBatchName];
        baseMeta[clean] = {
          ...prev,
          name: clean,
          status: normStatus,
          enrollmentStatus: normStatus,
          ...(admissionCloseDate !== undefined ? { admissionCloseDate: String(admissionCloseDate || '').trim() } : {})
        };
        delete baseMeta[oldBatchName];
      } else {
        const prev = baseMeta[clean] || { name: clean };
        baseMeta[clean] = {
          ...prev,
          name: clean,
          status: normStatus,
          enrollmentStatus: normStatus,
          ...(admissionCloseDate !== undefined ? { admissionCloseDate: String(admissionCloseDate || '').trim() } : {})
        };
      }
      window.rpBatchMetaMap = baseMeta;
      if (portalState.adminData) portalState.adminData.batchMetaMap = baseMeta;
      if (portalState.globalData) portalState.globalData.batchMetaMap = baseMeta;
    }

export async function toggleInstituteBatchEnrollment(batchName) {
      const cleanB = String(batchName || '').trim();
      if (!cleanB || cleanB.toLowerCase() === 'rp-trail') {
        showToast('RP-Trial is the permanent free tier and always stays Open.');
        return;
      }
      const prevAdmState = getBatchAdmissionState(cleanB);
      const currentlyClosed = prevAdmState.isClosed;
      const nextStatus = currentlyClosed ? 'Open' : 'Closed';
      const todayIso = getLocalDateString();
      const clearingExpiredDate = nextStatus === 'Open' && prevAdmState.admissionCloseDate && todayIso > prevAdmState.admissionCloseDate;
      const nextCloseDate = clearingExpiredDate ? '' : prevAdmState.admissionCloseDate;

      _applyLocalBatchEnrollmentStatus(cleanB, nextStatus, '', nextCloseDate);
      populateAllBatchSelectDropdowns();
      if (typeof window.renderAdminFeeBuildersOnly === 'function') {
        try { window.renderAdminFeeBuildersOnly(); } catch (_e) {}
      }
      showToast(nextStatus === 'Closed'
        ? `🔒 Closing new admissions for "${cleanB}"...`
        : `🔓 Reopening new admissions for "${cleanB}"...`);
      try {
        const res = await apiCall('toggleBatchEnrollment', {
          batchName: cleanB,
          enrollmentStatus: nextStatus,
          ...(clearingExpiredDate ? { admissionCloseDate: '' } : {})
        });
        if (res && res.success) {
          if (res.batchMetaMap && typeof res.batchMetaMap === 'object') {
            window.rpBatchMetaMap = { ...res.batchMetaMap };
            if (portalState.adminData) portalState.adminData.batchMetaMap = window.rpBatchMetaMap;
            if (portalState.globalData) portalState.globalData.batchMetaMap = window.rpBatchMetaMap;
          }
          populateAllBatchSelectDropdowns();
          if (typeof window.renderAdminFeeBuildersOnly === 'function') {
            try { window.renderAdminFeeBuildersOnly(); } catch (_e) {}
          }
          showToast(res.message || `✅ Batch "${cleanB}" admission is now ${nextStatus}.`);
        } else {
          _applyLocalBatchEnrollmentStatus(cleanB, prevAdmState.status, '', prevAdmState.admissionCloseDate);
          populateAllBatchSelectDropdowns();
          showToast(res?.message || '⚠️ Could not update batch admission status.');
        }
      } catch (_err) {
        _applyLocalBatchEnrollmentStatus(cleanB, prevAdmState.status, '', prevAdmState.admissionCloseDate);
        populateAllBatchSelectDropdowns();
        showToast('⚠️ Network error while updating batch admission status.');
      }
    }

window.getBatchEnrollmentStatusMap = getBatchEnrollmentStatusMap;
window.getBatchAdmissionState = getBatchAdmissionState;
window.isBatchEnrollmentClosed = isBatchEnrollmentClosed;
window.toggleInstituteBatchEnrollment = toggleInstituteBatchEnrollment;

export function openRenameInstituteBatchInline(oldBatchName) {
      const cleanOld = String(oldBatchName || '').trim();
      if (!cleanOld || cleanOld === 'RP-Trail') {
        showToast('RP-Trial is the default free batch and cannot be edited.');
        return;
      }
      _pendingRenameOldBatchName = cleanOld;
      const modal = document.getElementById('admin-rename-batch-modal') || document.getElementById('admin-rename-batch-inline-bar');
      const label = document.getElementById('admin-rename-batch-old-label');
      const inp = document.getElementById('admin-rename-batch-new-input');
      const valInp = document.getElementById('admin-rename-batch-validity-input');
      const acInp = document.getElementById('admin-rename-batch-admission-close-date-input');
      const statusSel = document.getElementById('admin-rename-batch-enrollment-select');
      const admState = getBatchAdmissionState(cleanOld);
      if (label) label.innerText = cleanOld;
      if (inp) inp.value = cleanOld;
      if (valInp) {
        const vMap = (typeof window.getBatchValidityMap === 'function' ? window.getBatchValidityMap() : {}) || {};
        const rawDate = vMap[cleanOld] || '';
        valInp.value = formatLocalDate ? formatLocalDate(rawDate) : String(rawDate || '').slice(0, 10);
      }
      if (acInp) {
        acInp.value = admState.admissionCloseDate || '';
      }
      if (statusSel) {
        statusSel.value = admState.isClosed ? 'Closed' : 'Open';
      }
      if (modal) modal.style.display = 'flex';
      if (inp) {
        setTimeout(() => { inp.focus(); inp.select(); }, 30);
      }
    }

export function cancelRenameInstituteBatch() {
      _pendingRenameOldBatchName = '';
      const modal = document.getElementById('admin-rename-batch-modal') || document.getElementById('admin-rename-batch-inline-bar');
      if (modal) modal.style.display = 'none';
    }

export async function confirmRenameInstituteBatch() {
      const oldName = String(_pendingRenameOldBatchName || '').trim();
      const inp = document.getElementById('admin-rename-batch-new-input');
      const valInp = document.getElementById('admin-rename-batch-validity-input');
      const acInp = document.getElementById('admin-rename-batch-admission-close-date-input');
      const statusSel = document.getElementById('admin-rename-batch-enrollment-select');
      const newName = String(inp ? inp.value : '').trim();
      const newValidity = String(valInp ? valInp.value : '').trim();
      const rawNewAcDate = String(acInp ? acInp.value : '').trim();
      const newEnrollmentStatus = String(statusSel ? statusSel.value : 'Open').trim() === 'Closed' ? 'Closed' : 'Open';
      if (!oldName || oldName === 'RP-Trail') {
        cancelRenameInstituteBatch();
        return;
      }
      if (!newName) {
        showToast('⚠️ Please enter a valid batch name.');
        return;
      }
      const currentVMap = (typeof window.getBatchValidityMap === 'function' ? window.getBatchValidityMap() : {}) || {};
      const oldValidity = String(currentVMap[oldName] || '').trim();
      const prevAdmState = getBatchAdmissionState(oldName);
      const oldAdmissionCloseDate = prevAdmState.admissionCloseDate || '';
      const oldEnrollmentStatus = prevAdmState.status;
      const todayIso = getLocalDateString();
      const effectiveCloseDate = (newEnrollmentStatus === 'Open' && rawNewAcDate && todayIso > rawNewAcDate && rawNewAcDate === oldAdmissionCloseDate)
        ? ''
        : rawNewAcDate;

      const isNameChanged = newName !== oldName;
      const isValidityChanged = newValidity !== oldValidity;
      const isAdmissionCloseChanged = effectiveCloseDate !== oldAdmissionCloseDate;
      const isEnrollmentChanged = newEnrollmentStatus !== oldEnrollmentStatus;

      if (!isNameChanged && !isValidityChanged && !isEnrollmentChanged && !isAdmissionCloseChanged) {
        cancelRenameInstituteBatch();
        return;
      }
      if (newName.toLowerCase() === 'rp-trail' || newName.toLowerCase() === 'all') {
        showToast('⚠️ Reserved batch name cannot be used.');
        return;
      }
      const existing = getInstituteBatchesList();
      if (isNameChanged && existing.some(b => b.toLowerCase() === newName.toLowerCase() && b !== oldName)) {
        showToast(`⚠️ Batch "${newName}" already exists.`);
        return;
      }

      if (isNameChanged) {
        const updatedList = existing.map(b => (b === oldName ? newName : b));
        saveInstituteBatchesList(updatedList, false);

        // Update local user batch assignments map
        const uMap = getUserBatchAssignmentsMap();
        Object.keys(uMap).forEach(uid => {
          const arr = parseBatchListValue(uMap[uid]);
          if (arr.includes(oldName)) {
            uMap[uid] = Array.from(new Set(arr.map(b => (b === oldName ? newName : b))));
          }
        });
        saveUserBatchAssignmentsMap(uMap);

        // Update local adminData.users
        if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
          portalState.adminData.users.forEach(u => {
            const arr = parseBatchListValue(u.Batch || u.batch);
            if (arr.includes(oldName)) {
              const nextStr = Array.from(new Set(arr.map(b => (b === oldName ? newName : b)))).join(', ');
              u.Batch = nextStr;
              u.batch = nextStr;
            }
          });
        }

        // Update local adminData.materials target batches
        if (portalState.adminData && Array.isArray(portalState.adminData.materials)) {
          portalState.adminData.materials.forEach(m => {
            const tb = String(m.TargetBatch || '').trim();
            if (tb && tb.toUpperCase() !== 'ALL') {
              const arr = tb.split(',').map(x => x.trim()).filter(Boolean);
              if (arr.includes(oldName)) {
                m.TargetBatch = Array.from(new Set(arr.map(b => (b === oldName ? newName : b)))).join(', ');
              }
            }
          });
        }

        // Update local monitors map
        const monMap = getBatchMonitorsMap();
        if (monMap[oldName]) {
          monMap[newName] = monMap[oldName];
          delete monMap[oldName];
          saveBatchMonitorsMap(monMap);
        }
      }

      // Always update local Batch Validity Map, Admission Close Date & Enrollment Status
      if (typeof window.getBatchValidityMap === 'function' && typeof window.saveBatchValidityMap === 'function') {
        const nextVMap = { ...window.getBatchValidityMap() };
        if (isNameChanged) delete nextVMap[oldName];
        if (newValidity) nextVMap[newName] = newValidity;
        else delete nextVMap[newName];
        window.saveBatchValidityMap(nextVMap, false);
      }
      _applyLocalBatchEnrollmentStatus(newName, newEnrollmentStatus, isNameChanged ? oldName : '', effectiveCloseDate);

      cancelRenameInstituteBatch();
      populateAllBatchSelectDropdowns();
      renderAdminUsers();
      if (typeof window.renderAdminFeeBuildersOnly === 'function') {
        try { window.renderAdminFeeBuildersOnly(); } catch (_e) {}
      }

      showToast(isNameChanged
        ? `⏳ Updating batch "${oldName}" → "${newName}" (${newEnrollmentStatus})...`
        : `⏳ Saving batch "${newName}" (${newEnrollmentStatus}${effectiveCloseDate ? ` · Adm Closes ${effectiveCloseDate}` : ''}${newValidity ? ` · Valid until ${newValidity}` : ''})...`);
      try {
        const res = await apiCall('renameInstituteBatch', {
          oldBatchName: oldName,
          newBatchName: newName,
          validityDate: newValidity,
          admissionCloseDate: effectiveCloseDate,
          enrollmentStatus: newEnrollmentStatus
        });
        if (res && res.success) {
          if (res.batchMetaMap && typeof res.batchMetaMap === 'object') {
            window.rpBatchMetaMap = { ...res.batchMetaMap };
            if (portalState.adminData) portalState.adminData.batchMetaMap = window.rpBatchMetaMap;
            if (portalState.globalData) portalState.globalData.batchMetaMap = window.rpBatchMetaMap;
          }
          if (res.batchValidityMap && typeof res.batchValidityMap === 'object' && typeof window.saveBatchValidityMap === 'function') {
            window.saveBatchValidityMap(res.batchValidityMap, false);
          }
          if (typeof window.renderBuyPlansCatalog === 'function' && document.getElementById('buy-plans-catalog-mount')) {
            try { window.renderBuyPlansCatalog('buy-plans-catalog-mount', false); } catch (_e) {}
          }
          showToast(res.message || `✅ Batch "${newName}" updated and synced to cloud.`);
          if (typeof loadAdminData === 'function') loadAdminData(true);
        } else {
          showToast(res?.message || `⚠️ Local update applied, server sync returned a warning.`);
        }
      } catch (e) {
        showToast(`⚠️ Batch updated locally; server sync will retry on next load.`);
      }
    }

export const renameInstituteBatch = openRenameInstituteBatchInline;

export function quickFilterAdminUsersByBatch(batchName) {
      if (typeof window.switchAdminInnerSubtab === 'function') {
        window.switchAdminInnerSubtab('users', 'directory');
      }
      const batchSel = document.getElementById('admin-filter-user-batch');
      if (batchSel) {
        batchSel.value = batchName || 'ALL';
        portalState.currentAdminUserPage = 1;
        renderAdminUsers();
      }
    }

export async function saveUserMultipleBatches(userId, batchesArray, userName = '') {
      const finalArr = ensureFreeBatchIncluded(batchesArray || []);
      const joinedBatchStr = finalArr.join(', ');

      const map = getUserBatchAssignmentsMap();
      const prevBatchesArr = Array.isArray(map[String(userId)]) ? map[String(userId)] : [];
      const prevSet = new Set(prevBatchesArr.map(b => String(b || '').trim().toLowerCase()));
      const newlyAddedBatches = finalArr.filter(b => {
        const lc = String(b || '').trim().toLowerCase();
        return lc && lc !== 'rp-trail' && lc !== 'free tier' && !prevSet.has(lc);
      });
      map[String(userId)] = finalArr;
      saveUserBatchAssignmentsMap(map);

      const resolvedBatchTabs = String(
        computeEffectiveTabsForUserFromFeeConfig({
          batch: joinedBatchStr,
          Batch: joinedBatchStr,
          studentTabPermissions: 'ALL',
          StudentTabPermissions: 'ALL'
        }) || 'ALL'
      );

      let matchedEmail = '';
      let matchedMobile = '';
      if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const uObj = portalState.adminData.users.find(u => String(u.UserID || u.userId) === String(userId));
        if (uObj) {
          uObj.Batch = joinedBatchStr;
          uObj.batch = joinedBatchStr;
          uObj.StudentTabPermissions = resolvedBatchTabs;
          uObj.studentTabPermissions = resolvedBatchTabs;
          matchedEmail = String(uObj.Email || uObj.email || '');
          matchedMobile = String(uObj.Mobile || uObj.mobile || '');
        }
      }
      if (portalState.currentUser && String(portalState.currentUser.userId) === String(userId)) {
        portalState.currentUser.batch = joinedBatchStr;
        portalState.currentUser.Batch = joinedBatchStr;
        portalState.currentUser.studentTabPermissions = resolvedBatchTabs;
        portalState.currentUser.StudentTabPermissions = resolvedBatchTabs;
        if (!matchedEmail) matchedEmail = String(portalState.currentUser.email || '');
        if (!matchedMobile) matchedMobile = String(portalState.currentUser.mobile || '');
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        if (typeof applyStudentPortalTabPermissions === 'function') applyStudentPortalTabPermissions();
        renderDailyPracticeGoalUI();
        if (typeof syncProfileTabUI === 'function') syncProfileTabUI();
      }

      if (newlyAddedBatches.length > 0 && typeof window.dispatchAutoCommunityJoinInvites === 'function') {
        window.dispatchAutoCommunityJoinInvites({
          reason: 'batch_added',
          userId: String(userId),
          userName: userName || String(userId),
          email: matchedEmail,
          mobile: matchedMobile,
          batches: newlyAddedBatches
        });
      }

      populateAllBatchSelectDropdowns();
      renderAdminUsers();
      logPortalAction('ASSIGN_USER_BATCH', `Updated batches for ${userName || userId}: ${joinedBatchStr}`);
      watchCloudSyncPromise(
        apiCall('updateUserBatch', { targetUserId: userId, batchName: joinedBatchStr, studentTabPermissions: resolvedBatchTabs }, true),
        'Batch assignment updated locally, but cloud sync failed',
        showToast
      );
    }

export async function createManualBatchZeroInvoice(userId, batchName, userName = '', validityDate = '', opts = {}) {
      const uid = String(userId || '').trim();
      const feeType = String(opts.feeType || 'Batch Fee').trim() === 'Member Fee' ? 'Member Fee' : 'Batch Fee';
      const normBatch = feeType === 'Member Fee'
        ? (String(batchName || '').trim() || 'ALL_BATCHES')
        : normalizeSingleBatchName(batchName);
      if (!uid || !normBatch) return null;
      if (feeType !== 'Member Fee' && normBatch.toLowerCase() === 'rp-trail') return null;

      let resolvedName = String(userName || '').trim();
      let resolvedValidUntil = String(validityDate || '').trim();
      if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const uObj = portalState.adminData.users.find(u => String(u.UserID || u.userId) === uid);
        if (uObj) {
          if (!resolvedName) resolvedName = uObj.Name || uObj.name || uid;
          if (!resolvedValidUntil && uObj.Validity && uObj.Validity !== '-') resolvedValidUntil = String(uObj.Validity);
        }
      }
      if (!resolvedValidUntil && feeType !== 'Member Fee' && typeof window.getBatchValidityMap === 'function') {
        const vMap = window.getBatchValidityMap() || {};
        if (vMap[normBatch]) resolvedValidUntil = String(vMap[normBatch]);
      }

      const nowIso = new Date().toISOString();
      const todayKey = nowIso.slice(0, 10);
      const randSuffix = Math.floor(100 + Math.random() * 900);
      const receiptNo = String(opts.receiptNo || `RP-MAN-${Date.now().toString().slice(-6)}-${randSuffix}`);
      const utr = `MANUAL-FREE-${uid.replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase() || 'USR'}-${randSuffix}`;
      const planName = String(opts.planName || (feeType === 'Member Fee' ? `${normBatch} (Manual Member Assignment)` : `${normBatch} (Manual Assignment)`));
      const remarks = String(opts.remarks || (feeType === 'Member Fee' ? 'Manual Member Assigned by Admin [₹0_FREE]' : 'Manual Batch Assigned by Admin [₹0_FREE]'));
      const installmentLabel = String(opts.installmentLabel || (feeType === 'Member Fee' ? 'Manual Member Assignment (₹0)' : 'Manual Batch Assignment (₹0)'));
      const paymentMode = String(opts.paymentMode || 'Manual Admin Assignment (₹0)');

      const existingLedger = (portalState.adminData && Array.isArray(portalState.adminData.feeLedger)) ? portalState.adminData.feeLedger : [];
      const existingDup = existingLedger.find((r) => {
        if (!r) return false;
        const rUid = String(r.UserID || r.userId || '').trim();
        const rBatch = String(r.Batch || r.batch || r.PlanName || r.planName || '').trim().toLowerCase();
        const rType = String(r.FeeType || r.feeType || 'Batch Fee').toLowerCase().includes('member') ? 'Member Fee' : 'Batch Fee';
        const rAmt = Number(r.AmountPaid ?? r.amountPaid ?? 0) || 0;
        const rDate = String(r.PaymentDate || r.Timestamp || '').slice(0, 10);
        return rUid === uid && rType === feeType && rBatch === normBatch.toLowerCase() && rAmt === 0 && rDate === todayKey;
      });
      if (existingDup && !opts.forceDuplicate) {
        return existingDup;
      }

      const invoiceRec = {
        ReceiptNo: receiptNo,
        ReceiptID: receiptNo,
        UserID: uid,
        StudentName: resolvedName || uid,
        UserName: resolvedName || uid,
        FeeType: feeType,
        Batch: normBatch,
        PlanName: planName,
        AmountPaid: 0,
        TotalPlanFee: 0,
        RemainingBalance: 0,
        DiscountAmount: 0,
        CouponCode: '',
        InstallmentLabel: installmentLabel,
        PaymentMode: paymentMode,
        UTR: utr,
        Status: 'Approved',
        Timestamp: nowIso,
        PaymentDate: todayKey,
        ValidUntil: resolvedValidUntil || '-',
        ValidityUntil: resolvedValidUntil || '-',
        ValidityDays: Number(opts.validityDays || (feeType === 'Member Fee' ? 365 : 90)) || 90,
        Remarks: remarks
      };

      if (typeof window.saveStoredManualZeroInvoice === 'function') {
        window.saveStoredManualZeroInvoice(invoiceRec);
      }

      portalState.adminData = portalState.adminData || {};
      if (!Array.isArray(portalState.adminData.feeLedger)) portalState.adminData.feeLedger = [];
      if (!portalState.adminData.feeLedger.some((x) => String(x?.ReceiptNo || x?.ReceiptID || '') === receiptNo)) {
        portalState.adminData.feeLedger.unshift(invoiceRec);
      }

      if (portalState.currentUser && String(portalState.currentUser.userId) === uid) {
        portalState.globalData = portalState.globalData || {};
        if (!Array.isArray(portalState.globalData.userFeeReceipts)) portalState.globalData.userFeeReceipts = [];
        if (!portalState.globalData.userFeeReceipts.some((x) => String(x?.ReceiptNo || x?.ReceiptID || '') === receiptNo)) {
          portalState.globalData.userFeeReceipts.unshift(invoiceRec);
        }
      }

      if (opts.skipServerPost) {
        return invoiceRec;
      }

      // Persist ₹0 manual invoice to Google Sheet in background & auto-approve it
      try {
        const basePayload = {
          userId: uid,
          studentName: resolvedName || uid,
          feeType: feeType,
          batch: normBatch,
          planName: planName,
          validityDays: invoiceRec.ValidityDays,
          validUntil: resolvedValidUntil || '',
          amountPaid: 0,
          totalPlanFee: 0,
          remainingBalance: 0,
          discountAmount: 0,
          couponCode: '',
          installmentNo: '1',
          installmentLabel: installmentLabel,
          utr: utr,
          paymentMode: paymentMode,
          remarks: remarks,
          status: 'Approved',
          autoApprove: true,
          isAdminDirectAllocation: true
        };
        const subRes = await apiCall('submitStudentFeePayment', basePayload, true);
        const serverReceiptNo = (subRes && (subRes.receiptNo || subRes.ReceiptNo)) ? String(subRes.receiptNo || subRes.ReceiptNo) : receiptNo;
        if (serverReceiptNo && serverReceiptNo !== receiptNo) {
          invoiceRec.ReceiptNo = serverReceiptNo;
          invoiceRec.ReceiptID = serverReceiptNo;
          if (typeof window.saveStoredManualZeroInvoice === 'function') {
            window.saveStoredManualZeroInvoice(invoiceRec);
          }
        }
        if (subRes && subRes.success && String(subRes.status || '').toLowerCase() !== 'approved') {
          await apiCall('verifyFeePayment', {
            receiptNo: serverReceiptNo,
            userId: uid,
            decision: 'approve',
            feeType: feeType,
            batch: normBatch,
            planName: planName,
            validityDays: invoiceRec.ValidityDays,
            remarks: remarks
          }, true);
        }
      } catch (e) {}
      return invoiceRec;
    }

export function quickFilterAdminUsersByKpi(roleVal, statusVal) {
      const roleSelect = document.getElementById('admin-filter-user-role');
      const statusSelect = document.getElementById('admin-filter-user-status');
      const batchSelect = document.getElementById('admin-filter-user-batch');
      const searchInput = document.getElementById('admin-search-users');
      if (searchInput) searchInput.value = '';
      if (roleSelect && roleVal !== null) roleSelect.value = roleVal;
      if (statusSelect && statusVal !== null) statusSelect.value = statusVal;
      if (batchSelect) batchSelect.value = 'ALL';
      portalState.currentAdminUserPage = 1;
      renderAdminUsers();
    }

export async function sendBulkVerificationRemindersNow() {
      if (!portalState.currentUser) return;
      showToast('📨 Sending Email verification reminders to pending students...');
      const res = await apiCall('sendBulkVerificationReminders', {});
      if (res && res.success) {
        showToast(res.message || `✅ Sent ${res.sentCount || 0} verification reminder emails!`);
      } else {
        showToast((res && res.message) || 'Could not send verification reminders.');
      }
    }

export function renderAdminUsers() {
      try {
        const curBatchSig = Array.isArray(portalState.adminData?.instituteBatches)
          ? portalState.adminData.instituteBatches.join('|')
          : String((portalState.globalData?.instituteBatches || []).length);
        if (window._rpLastAdminBatchSig !== curBatchSig && typeof populateAllBatchSelectDropdowns === 'function') {
          window._rpLastAdminBatchSig = curBatchSig;
          populateAllBatchSelectDropdowns();
        }
      } catch (e) {}
      const tbody = document.getElementById('admin-users-tbody');
      const pageIndicator = document.getElementById('admin-users-page-indicator');
      const kpiStrip = document.getElementById('admin-users-kpi-strip');
      if (!tbody) return;
      tbody.innerHTML = '';

      const safeEscape = (v) => (typeof escapeHtml === 'function') ? escapeHtml(String(v ?? '')) : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const safeGetValidity = (u) => {
        try {
          if (typeof window.getUserEnrollmentValidityLabel === 'function') return window.getUserEnrollmentValidityLabel(u);
          if (u && u.EnrollmentValidUntil) return 'Valid till ' + u.EnrollmentValidUntil;
        } catch (e) {}
        return 'Active Pass';
      };
      const safeEmailVer = (u) => {
        try {
          const r = String(u?.Role || u?.role || '').toLowerCase();
          if (r === 'superadmin') return true;
          if (u?.EmailVerified === true || u?.emailVerified === true) return true;
          if (typeof isUserEmailAlreadyVerified === 'function') return Boolean(isUserEmailAlreadyVerified(u));
        } catch (e) {}
        return false;
      };

      let allUsersRaw = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(u => {
        if (u && u._rpNorm === true) return u;
        try {
          const norm = normalizeUserRecord(u);
          if (norm && typeof norm === 'object') norm._rpNorm = true;
          return norm;
        } catch (e) { return u || {}; }
      }) : [];
      if (allUsersRaw.length === 0 && Array.isArray(portalState.globalData?.adminContacts) && portalState.globalData.adminContacts.length > 0) {
        allUsersRaw = portalState.globalData.adminContacts.map(c => normalizeUserRecord({
          UserID: c.userId || 'ADM',
          Name: c.name || 'Administrator',
          Email: c.email || '-',
          Mobile: c.mobile || '-',
          Role: c.role || 'admin',
          Status: c.status || 'active',
          AdminPermissions: 'ALL'
        }));
      }

      const monitorsMap = typeof getBatchMonitorsMap === 'function' ? getBatchMonitorsMap() : {};
      const appointedMonitorsCount = Object.keys(monitorsMap).reduce((sum, b) => sum + getBatchMonitorsList(b, monitorsMap).length, 0);

      const userBatchesCache = new Map();
      const getCachedUserBatches = (u) => {
        const uid = String(u?.UserID || u?.userId || '');
        if (uid && userBatchesCache.has(uid)) return userBatchesCache.get(uid);
        const resB = typeof getUserAssignedBatchesList === 'function'
          ? getUserAssignedBatchesList(uid, u?.Batch || u?.batch)
          : [String(u?.Batch || u?.batch || 'RP-Trail')];
        if (uid) userBatchesCache.set(uid, resB);
        return resB;
      };

      let superU = 0;
      let adminU = 0;
      let activeU = 0;
      let blockedU = 0;
      let unverifiedU = 0;
      let rpTrailAllU = 0;
      let freeOnlyU = 0;
      for (let ui = 0; ui < allUsersRaw.length; ui++) {
        const u = allUsersRaw[ui];
        const rLow = String(u.Role || u.role || '').toLowerCase();
        const sLow = String(u.Status || 'active').toLowerCase();
        if (rLow === 'superadmin') superU++;
        else if (rLow === 'admin') adminU++;
        if (sLow === 'active') activeU++;
        else if (sLow === 'blocked') blockedU++;
        if (!safeEmailVer(u)) unverifiedU++;
        const bList = getCachedUserBatches(u);
        if (bList.some(b => String(b || '').toLowerCase() === 'rp-trail')) rpTrailAllU++;
        if (Boolean(u.AutoSwitchedToFreeTier) || (bList.length === 1 && String(bList[0] || '').toLowerCase() === 'rp-trail')) freeOnlyU++;
      }

      if (kpiStrip) {
        const totalU = allUsersRaw.length;
        const paidBatchU = Math.max(0, totalU - freeOnlyU);
        const kpiSig = `${totalU}:${superU}:${adminU}:${appointedMonitorsCount}:${activeU}:${unverifiedU}:${rpTrailAllU}:${freeOnlyU}:${blockedU}`;
        if (kpiStrip.dataset.rpKpiSig !== kpiSig) {
          kpiStrip.dataset.rpKpiSig = kpiSig;
          kpiStrip.innerHTML = `
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByKpi('ALL', 'ALL')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Total Users</span>
            <span class="rp-saas-kpi-value mono-num">${totalU}</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByKpi('superadmin', 'ALL')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Super / Admin</span>
            <span class="rp-saas-kpi-value mono-num" style="color:var(--primary);">${superU} / ${adminU}</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByBatch('MONITORS_ONLY')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Monitors</span>
            <span class="rp-saas-kpi-value mono-num" style="color:#b45309;">${appointedMonitorsCount}</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByKpi('ALL', 'active')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Active</span>
            <span class="rp-saas-kpi-value mono-num" style="color:#059669;">${activeU}</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByKpi('ALL', 'unverified')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Pending Verify</span>
            <span class="rp-saas-kpi-value mono-num" style="color:#d97706;">${unverifiedU}</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByBatch('RP-Trail')" style="cursor:pointer;" title="All registered users have permanent RP-Trial access (${freeOnlyU} Free-Only, ${paidBatchU} also in Paid Batches)">
            <span class="rp-saas-kpi-label">RP-Trial / Free</span>
            <span class="rp-saas-kpi-value mono-num" style="color:#0284c7;">${rpTrailAllU}</span>
            <span class="rp-users-kpi-sub mono-num">${freeOnlyU} Free · ${paidBatchU} Paid</span>
          </div>
          <div class="rp-saas-kpi-card" onclick="quickFilterAdminUsersByKpi('ALL', 'blocked')" style="cursor:pointer;">
            <span class="rp-saas-kpi-label">Blocked</span>
            <span class="rp-saas-kpi-value mono-num" style="color:var(--danger);">${blockedU}</span>
          </div>
        `;
        }
      }

      const searchInput = document.getElementById('admin-search-users');
      const roleFilterSelect = document.getElementById('admin-filter-user-role');
      const statusFilterSelect = document.getElementById('admin-filter-user-status');
      const batchFilterSelect = document.getElementById('admin-filter-user-batch');

      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';

      if (search) {
        if (roleFilterSelect) roleFilterSelect.value = 'ALL';
        if (statusFilterSelect) statusFilterSelect.value = 'ALL';
        if (batchFilterSelect) batchFilterSelect.value = 'ALL';
      }

      const activeRole = roleFilterSelect ? roleFilterSelect.value : 'ALL';
      const activeStatus = statusFilterSelect ? statusFilterSelect.value : 'ALL';
      const activeBatch = batchFilterSelect ? batchFilterSelect.value : 'ALL';
      const activeRoleLow = activeRole !== 'ALL' ? activeRole.toLowerCase() : '';
      const activeStatusLow = activeStatus !== 'ALL' && activeStatus !== 'unverified' ? activeStatus.toLowerCase() : '';

      const modeFilterSelect = document.getElementById('admin-filter-user-work-mode');
      const activeMode = modeFilterSelect ? modeFilterSelect.value : 'ALL';

      const users = allUsersRaw.filter(u => {
        if (search) {
          const name = String(u.Name ?? '').toLowerCase();
          const email = String(u.Email ?? '').toLowerCase();
          const mobile = String(u.Mobile ?? '').toLowerCase();
          const userId = String(u.UserID ?? '').toLowerCase();
          const batchStr = getCachedUserBatches(u).join(', ').toLowerCase();
          if (!(name.includes(search) || email.includes(search) || mobile.includes(search) || userId.includes(search) || batchStr.includes(search))) {
            return false;
          }
        }
        const rowRoleLow = String(u.Role || u.role || '').toLowerCase();
        if (activeRoleLow && rowRoleLow !== activeRoleLow) return false;
        if (activeStatus === 'unverified') {
          if (safeEmailVer(u)) return false;
        } else if (activeStatusLow && String(u.Status ?? 'active').toLowerCase() !== activeStatusLow) {
          return false;
        }
        if (activeMode && activeMode !== 'ALL') {
          const uMode = normalizeStaffWorkMode(u.WorkMode || u.workMode || '');
          const isStaffUser = rowRoleLow === 'admin' || (typeof getUserMonitorBatchesList === 'function' && getUserMonitorBatchesList(u.UserID).length > 0);
          const hasPaidBatch = getCachedUserBatches(u).some(b => {
            const bl = String(b || '').trim().toLowerCase();
            return bl && bl !== 'rp-trail' && bl !== 'rp-trial' && bl !== 'free' && bl !== 'all';
          });
          if (activeMode === 'STAFF_FREE_ONLY' && (!isStaffUser || hasPaidBatch)) return false;
          if (activeMode === 'STAFF_PAID' && (!isStaffUser || !hasPaidBatch)) return false;
          const normFilterMode = normalizeStaffWorkMode(activeMode);
          if (normFilterMode && uMode !== normFilterMode) return false;
        }
        if (activeBatch === 'MONITORS_ONLY') {
          if (!(typeof getUserMonitorBatchesList === 'function' && getUserMonitorBatchesList(u.UserID).length > 0)) return false;
        } else if (activeBatch === 'RP-Trail' || activeBatch === 'Free Tier') {
          if (!getCachedUserBatches(u).some(b => String(b || '').toLowerCase() === 'rp-trail')) return false;
        } else if (activeBatch !== 'ALL') {
          const hasBatch = typeof userHasBatchAssigned === 'function'
            ? userHasBatchAssigned(u.UserID, activeBatch, u.Batch || u.batch)
            : getCachedUserBatches(u).some(b => String(b || '').toLowerCase() === activeBatch.toLowerCase());
          if (!hasBatch) return false;
        }
        return true;
      });

      const pageSizeSel = document.getElementById('admin-users-page-size');
      const rawPageSize = pageSizeSel ? String(pageSizeSel.value || '').trim().toUpperCase() : '';
      const isShowAll = rawPageSize === 'ALL';
      const effectivePerPage = isShowAll ? Math.max(1, users.length) : (parseInt(rawPageSize, 10) || ADMIN_USERS_PER_PAGE);
      const totalPages = isShowAll ? 1 : (Math.ceil(users.length / effectivePerPage) || 1);
      if (typeof portalState.currentAdminUserPage === 'undefined') portalState.currentAdminUserPage = 1;
      if (portalState.currentAdminUserPage > totalPages) portalState.currentAdminUserPage = totalPages;
      if (portalState.currentAdminUserPage < 1) portalState.currentAdminUserPage = 1;

      const startIndex = isShowAll ? 0 : (portalState.currentAdminUserPage - 1) * effectivePerPage;
      const paginatedUsers = isShowAll ? users : users.slice(startIndex, startIndex + effectivePerPage);

      if (pageIndicator) {
        pageIndicator.innerText = isShowAll
          ? `Showing All ${users.length} matching user${users.length === 1 ? '' : 's'}`
          : `Page ${portalState.currentAdminUserPage} of ${totalPages} (${users.length} matching users)`;
      }
      const usersPrevBtn = document.getElementById('admin-users-prev-btn');
      const usersNextBtn = document.getElementById('admin-users-next-btn');
      if (usersPrevBtn) usersPrevBtn.disabled = isShowAll || portalState.currentAdminUserPage <= 1;
      if (usersNextBtn) usersNextBtn.disabled = isShowAll || portalState.currentAdminUserPage >= totalPages;

      if (paginatedUsers.length === 0) {
        if (window._isLoadingAdminData && allUsersRaw.length === 0) {
          tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--primary); font-weight: 700;"><span class="mini-spin"></span> Syncing registered users &amp; role permissions from server...</td></tr>`;
        } else {
          tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">No users match the selected filters. <button type="button" class="btn btn-sm btn-secondary" style="margin-left:8px;" onclick="quickFilterAdminUsersByKpi('ALL', 'ALL')">Reset Filters</button></td></tr>`;
        }
        return;
      }

      const isSuperAdmin = portalState.currentUser && String(portalState.currentUser.role || '').toLowerCase() === 'superadmin';
      const currentActorId = String(portalState.currentUser?.userId || portalState.currentUser?.UserID || '').trim().toLowerCase();
      const isAdminOrSuper = portalState.currentUser && ['superadmin', 'admin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      window.__adminSessionPasswordCache = window.__adminSessionPasswordCache || {};
      let localLocksMap = {};
      try { localLocksMap = JSON.parse(localStorage.getItem('rp_global_device_locks_v1') || '{}') || {}; } catch (_e) {}
      const rowsFrag = document.createDocumentFragment();

      paginatedUsers.forEach(u => {
        try {
          const uId = String(u.UserID ?? '');
          const uName = String(u.Name ?? '');
          const _escUserJsAttr = (val) => String(val ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r/g, '\\r')
            .replace(/\n/g, '\\n')
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          const safeNameAttr = _escUserJsAttr(uName);
          const uEmail = String(u.Email ?? '-');
          const uMobile = String(u.Mobile ?? '-');
          const uRole = String(u.Role || u.role || 'user').toLowerCase();
          const uStatus = String(u.Status || 'active').toLowerCase();
          const uPerms = String(u.AdminPermissions || u.adminPermissions || (uRole === 'superadmin' || uRole === 'admin' ? 'ALL' : '')).replace(/'/g, '');
          const uStudentPerms = String(u.StudentTabPermissions || u.studentTabPermissions || 'ALL').replace(/'/g, '');
          const userBatchesList = getCachedUserBatches(u);
          const monitorBatchesForUser = typeof getUserMonitorBatchesList === 'function' ? getUserMonitorBatchesList(uId) : [];
          const canEditTarget = isAdminOrSuper && (isSuperAdmin || (uRole !== 'admin' && uRole !== 'superadmin'));
          const isAutoFreeTier = Boolean(u.AutoSwitchedToFreeTier || userBatchesList.every(b => String(b || '').toLowerCase() === 'rp-trail'));
          const safeUidAttr = _escUserJsAttr(uId);
          const safeStatusAttr = _escUserJsAttr(uStatus);
          const safePermsAttr = _escUserJsAttr(uPerms || 'ALL');
          const safeStudentPermsAttr = _escUserJsAttr(uStudentPerms || 'ALL');
          const feeStatusLabel = String(u.FeeStatus || u.feeStatus || '').trim();
          const hasAllAccess = Boolean(u.IsMemberAllAccess || u.isMemberAllAccess);

          const assignedBadgesHtml = userBatchesList.map(b => {
            const isMon = typeof isUserMonitorForBatch === 'function' && isUserMonitorForBatch(uId, b);
            const isFree = String(b).toLowerCase() === 'rp-trail';
            return `
              <span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:6px; background:${isFree ? 'rgba(245,158,11,0.14)' : (isMon ? 'rgba(245,158,11,0.18)' : 'rgba(79,70,229,0.08)')}; border:1px solid ${isFree ? 'rgba(245,158,11,0.45)' : (isMon ? 'rgba(245,158,11,0.55)' : 'rgba(79,70,229,0.22)')}; color:${isFree ? '#b45309' : (isMon ? '#b45309' : '#4f46e5')}; font-size:10.5px; font-weight:700; max-width:100%; white-space:normal; word-break:break-word;">
                <span>${isMon ? '🎖️' : (isFree ? '🆓' : '👥')} ${safeEscape(isFree ? 'RP-Trial' : b)}</span>
              </span>
            `;
          }).join('');

          const isEmailVer = safeEmailVer(u);

          const isRowLocked = Boolean(u.AllDevicesLocked || u.allDevicesLocked || uStatus === 'locked');
          const statusBadgeHtml = uStatus === 'blocked'
            ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:6px; font-size:10.5px; font-weight:800; background:rgba(220,38,38,0.12); color:#dc2626; border:1px solid rgba(220,38,38,0.28); margin-top:4px;" title="Account is suspended — student cannot sign in until unblocked"><i class="fa-solid fa-ban"></i> Blocked</span>`
            : (isRowLocked
                ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:6px; font-size:10.5px; font-weight:800; background:rgba(190,18,60,0.12); color:#be123c; border:1px solid rgba(190,18,60,0.3); margin-top:4px;" title="All devices locked & active sessions terminated until unlocked"><i class="fa-solid fa-lock"></i> Locked</span>`
                : `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:6px; font-size:10.5px; font-weight:800; background:rgba(5,150,105,0.12); color:#059669; border:1px solid rgba(5,150,105,0.28); margin-top:4px;" title="Account is active and can sign in normally"><i class="fa-solid fa-circle-check"></i> Active</span>`);

          const isSelfRow = Boolean(currentActorId && uId.toLowerCase() === currentActorId);
          const roleDisabled = (!isSuperAdmin && (uRole === 'admin' || uRole === 'superadmin')) || isSelfRow;
          const roleDisabledTitle = isSelfRow
            ? 'You cannot change your own role'
            : ((!isSuperAdmin && (uRole === 'admin' || uRole === 'superadmin')) ? 'Only Superadmin can modify Admin/Superadmin roles' : '');
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td class="rp-users-sticky-col" style="min-width: 185px; vertical-align: top;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong style="color:var(--secondary); font-size:13px;">${safeEscape(uName)}</strong>
                ${monitorBatchesForUser.length > 0 ? `<span style="background:rgba(245,158,11,0.16); color:#b45309; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800;">🎖️ Monitor</span>` : ''}
                ${hasAllAccess ? `<span style="background:rgba(16,185,129,0.15); color:#047857; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800;">★ All-Access</span>` : ''}
                ${(() => {
                  const wmNorm = normalizeStaffWorkMode(u.WorkMode || u.workMode || '');
                  const wsRaw = String(u.WorkShift || u.workShift || '').trim();
                  const parts = [];
                  if (wmNorm) {
                    parts.push(`<span style="background:rgba(2,132,199,0.12); color:#0284c7; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800;">${safeEscape(wmNorm)}</span>`);
                  }
                  if (wsRaw) {
                    parts.push(`<span style="background:rgba(15,23,42,0.08); color:var(--text-muted); padding:1px 6px; border-radius:4px; font-size:10px; font-weight:700;" title="Shift / Task">${safeEscape(wsRaw)}</span>`);
                  }
                  return parts.join(' ');
                })()}
                ${(() => {
                  const isStaffRow = uRole === 'admin' || monitorBatchesForUser.length > 0;
                  if (!isStaffRow) return '';
                  const hasPaidBatch = userBatchesList.some(b => {
                    const bl = String(b || '').trim().toLowerCase();
                    return bl && bl !== 'rp-trail' && bl !== 'rp-trial' && bl !== 'free' && bl !== 'all';
                  });
                  return hasPaidBatch
                    ? `<span style="background:rgba(16,185,129,0.14); color:#047857; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800;">Staff · Paid Batch</span>`
                    : `<span style="background:rgba(245,158,11,0.15); color:#b45309; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800;">Staff · RP-Trial Only</span>`;
                })()}
                ${feeStatusLabel ? `<span style="background:rgba(79,70,229,0.1); color:#4f46e5; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:700;">${safeEscape(feeStatusLabel)}</span>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:3px;">
                <span class="mono-num" style="font-size:11px; font-weight:700; color:var(--text-muted);">${safeEscape(uId)}</span>
                ${statusBadgeHtml.replace('margin-top:4px;', 'margin-top:0;')}
              </div>
              <div style="font-size:10.5px; color:${isAutoFreeTier ? '#d97706' : '#059669'}; font-weight:700; margin-top:4px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span><i class="fa-solid fa-calendar-check"></i> <strong id="user-validity-badge-${safeEscape(uId)}">${safeEscape(safeGetValidity(u))}</strong></span>
                <button type="button" class="rp-inline-link-btn" ${canEditTarget ? `onclick="promptAdminQuickExtendUserValidity('${safeUidAttr}', '${safeNameAttr}')"` : 'disabled style="opacity:0.45; cursor:not-allowed;" title="Only Superadmin can modify Admin/Superadmin accounts"'}>Edit Validity</button>
              </div>
            </td>
            <td style="min-width: 195px; vertical-align: top;">
              <div style="display:flex; flex-direction:column; gap:5px;">
                <div>
                  <div style="font-size:12px; font-weight:600; color:var(--secondary); white-space:nowrap;" title="${safeEscape(uEmail)}"><i class="fa-regular fa-envelope" style="color:var(--primary); font-size:11px; margin-right:4px;"></i>${safeEscape(uEmail)}</div>
                  <div style="font-size:10px; font-weight:700; margin-top:1px; color:${isEmailVer ? '#059669' : '#d97706'};">${isEmailVer ? '✓ Email Verified' : '⏳ Pending Email'}</div>
                </div>
                <div style="border-top:1px dashed var(--border); padding-top:4px;">
                  <div class="mono-num" style="font-size:12px; font-weight:700; color:var(--secondary); white-space:nowrap;"><i class="fa-solid fa-phone" style="color:#0284c7; font-size:10.5px; margin-right:4px;"></i>${safeEscape(uMobile)}</div>
                </div>
              </div>
            </td>
            <td style="min-width: 165px; vertical-align: top;">
              <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
                <div style="display:flex; flex-wrap:wrap; gap:4px;">${assignedBadgesHtml}</div>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 9px; min-height:26px; font-size:11px; font-weight:700; color:#4f46e5; border-color:rgba(79,70,229,0.35); white-space:nowrap;${canEditTarget ? '' : ' opacity:0.45; cursor:not-allowed;'}" ${canEditTarget ? `onclick="openAdminUserBatchManagerModal('${safeUidAttr}')"` : 'disabled title="Only Superadmin can modify Admin/Superadmin accounts"'}>
                  <i class="fa-solid fa-layer-group"></i> Manage Batches
                </button>
              </div>
            </td>
            <td style="min-width: 132px; vertical-align: top;">
              <select class="form-control" style="padding:4px 8px; min-height:30px; min-width:124px; font-size:12px; font-weight:700; margin:0;" onchange="handleUserRoleSelectChange('${safeUidAttr}', this.value, '${safeStatusAttr}', '${safeNameAttr}', '${safePermsAttr}', '${safeStudentPermsAttr}')" ${roleDisabled ? `disabled title="${safeEscape(roleDisabledTitle)}"` : ''}>
                <option value="user" ${uRole==='user'?'selected':''}>User</option>
                <option value="member" ${uRole==='member'?'selected':''}>Member</option>
                <option value="admin" ${uRole==='admin'?'selected':''}>Admin</option>
                ${isSuperAdmin || uRole==='superadmin' ? `<option value="superadmin" ${uRole==='superadmin'?'selected':''}>Superadmin</option>` : ''}
              </select>
              ${isSelfRow ? `<div style="font-size:10px; color:var(--text-muted); margin-top:3px;">Your account</div>` : ''}
              ${uRole === 'member' ? (() => {
                const sc = String(u.MemberAccessScope || u.memberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
                const scMap = {
                  'ALL_PAST_CURRENT_UPCOMING': 'All (Past+Curr+Upc)',
                  'ALL_EXISTING_ONLY': 'All Existing Only',
                  'CURRENT_AND_UPCOMING': 'Curr + Upcoming',
                  'CUSTOM_SELECTED': (u.MemberIncludeUpcoming ? 'Custom + Upcoming' : 'Custom Batches')
                };
                return `<div style="margin-top:4px; display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
                  <span style="font-size:10px; font-weight:800; color:#7c3aed; background:rgba(124,58,237,0.1); padding:2px 6px; border-radius:4px;">★ ${scMap[sc] || sc}</span>
                  <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 6px; font-size:10px; min-height:22px; white-space:nowrap;" onclick="openAdminMemberAccessModal('${safeUidAttr}', '${safeNameAttr}')" title="Configure which batches this Member can access"><i class="fa-solid fa-sliders"></i> Scope</button>
                </div>`;
              })() : ''}
            </td>
            <td style="min-width: 150px; vertical-align: top;">
              ${(() => {
                const isDevicesLocked = Boolean(u.AllDevicesLocked || u.allDevicesLocked || uStatus === 'locked' || (localLocksMap[uId] && localLocksMap[uId].locked));
                const canBlockOrLock = canEditTarget && uRole !== 'superadmin' && !isSelfRow;
                return `
                  <div style="display:flex; gap:5px; flex-wrap:nowrap; align-items:center; white-space:nowrap;">
                    ${canEditTarget ? `
                      <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap; flex-shrink:0;" onclick="openAdminEditUserModal('${safeUidAttr}', false)" title="Edit Name, Email, Mobile & Password"><i class="fa-solid fa-user-pen"></i> Edit</button>
                      ${isSuperAdmin ? `<button type="button" class="btn btn-primary btn-sm" style="white-space:nowrap; flex-shrink:0;" onclick="openSuperadminPermissionsModal('${safeUidAttr}', '${safeNameAttr}', '${uRole}', '${safeStatusAttr}', '${safePermsAttr}', '${safeStudentPermsAttr}')" title="${(uRole === 'admin' || uRole === 'superadmin') ? 'Superadmin Only: Configure Portal Tabs, Admin Subtabs & Material Scope' : 'Superadmin Only: Configure Student Portal Tabs & Special Course Access'}"><i class="fa-solid fa-key"></i> Tabs</button>` : ''}
                    ` : ''}
                    ${canBlockOrLock ? `
                      <details class="rp-action-menu">
                        <summary class="btn btn-secondary btn-sm" style="padding:4px 8px; min-height:28px;" title="More security actions" aria-label="More actions for ${safeEscape(uName)}"><i class="fa-solid fa-ellipsis-vertical"></i></summary>
                        <div class="rp-action-menu-list">
                          ${uStatus === 'blocked'
                            ? `<button type="button" onclick="this.closest('details').open=false; updateUserRole('${safeUidAttr}', '${uRole}', 'active', '${safePermsAttr}', '${safeStudentPermsAttr}')"><i class="fa-solid fa-unlock" style="color:#059669;"></i> Unblock Account</button>`
                            : `<button type="button" class="is-danger" onclick="this.closest('details').open=false; rpConfirmDelete('Block User Account?', 'Suspend ${safeNameAttr} (${safeUidAttr})? They will not be able to sign in until unblocked.', () => updateUserRole('${safeUidAttr}', '${uRole}', 'blocked', '${safePermsAttr}', '${safeStudentPermsAttr}'))"><i class="fa-solid fa-ban"></i> Block Account</button>`}
                          ${isDevicesLocked
                            ? `<button type="button" onclick="this.closest('details').open=false; window.lockUserAcrossAllDevices('${safeUidAttr}', 'UNLOCK')"><i class="fa-solid fa-unlock" style="color:#059669;"></i> Unlock Devices</button>`
                            : `<button type="button" class="is-danger" onclick="this.closest('details').open=false; rpConfirmDelete('Lock All Devices?', 'Log out every active session and lock device access for ${safeNameAttr}?', () => window.lockUserAcrossAllDevices('${safeUidAttr}', 'LOCK_ALL'))"><i class="fa-solid fa-mobile-screen-button"></i> Lock All Devices</button>`}
                        </div>
                      </details>
                    ` : ''}
                  </div>
                `;
              })()}
            </td>
          `;
          rowsFrag.appendChild(tr);
        } catch (rowErr) {
          console.error('renderAdminUsers row error:', rowErr);
        }
      });
      tbody.appendChild(rowsFrag);
      if (typeof window.__rpReapplyAdminPiiMask === 'function') window.__rpReapplyAdminPiiMask();
      if (typeof window.__rpSyncAdminEnhancements === 'function') window.__rpSyncAdminEnhancements();
    }

// Proactively remove any legacy plaintext passwords from browser localStorage
try { localStorage.removeItem('rp_admin_saved_passwords_v1'); } catch (_e) {}

export function getAdminSavedPassword(userId) {
      const uidKey = String(userId || '').trim();
      window.__adminSessionPasswordCache = window.__adminSessionPasswordCache || {};
      if (uidKey && window.__adminSessionPasswordCache[uidKey]) {
        return String(window.__adminSessionPasswordCache[uidKey]);
      }
      return '';
    }

export function saveAdminSavedPassword(userId, plainPassword) {
      const uidKey = String(userId || '').trim();
      const pass = String(plainPassword || '').trim();
      if (!uidKey || !pass) return;
      // Keep newly issued temporary passwords in volatile RAM only (auto-cleared on reload/logout; never written to disk/localStorage)
      window.__adminSessionPasswordCache = window.__adminSessionPasswordCache || {};
      window.__adminSessionPasswordCache[uidKey] = pass;
    }

window.quickResetAndCopyAdminUserPassword = async function(userId, userName = '') {
      const uidStr = String(userId || '').trim();
      if (!uidStr) return;
      window.__adminPassResetInFlight = window.__adminPassResetInFlight || {};
      if (window.__adminPassResetInFlight[uidStr]) return;
      window.__adminPassResetInFlight[uidStr] = true;
      try {
        const list = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
        const u = list.find(x => String(x.UserID || x.userId || '') === uidStr);
        if (!u) {
          showToast('User record not found. Please reload Admin data.');
          return;
        }
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
        const randBytes = new Uint32Array(7);
        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
          window.crypto.getRandomValues(randBytes);
        } else {
          for (let i = 0; i < randBytes.length; i++) randBytes[i] = Math.floor(Math.random() * 0xffffffff);
        }
        let tempPass = 'RP@';
        for (let i = 0; i < randBytes.length; i++) tempPass += chars[randBytes[i] % chars.length];

        const cleanName = String(u.Name || userName || uidStr).trim();
        const cleanEmail = String(u.Email || '').trim().toLowerCase();
        const cleanMob = String(u.Mobile || '').replace(/[^0-9]/g, '').slice(-10);
        const res = await apiCall('adminUpdateUserDetails', {
          targetUserId: String(u.UserID || uidStr),
          name: cleanName,
          email: cleanEmail,
          mobile: cleanMob,
          newPassword: tempPass,
          passwordOnlyReset: true
        });
        if (res && res.success) {
          saveAdminSavedPassword(String(u.UserID || uidStr), tempPass);
          if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
            const idx = portalState.adminData.users.findIndex(x => String(x.UserID || x.userId || '') === uidStr);
            if (idx !== -1 && res.updatedUser) {
              portalState.adminData.users[idx] = { ...portalState.adminData.users[idx], ...res.updatedUser, Password: '', VisiblePassword: '' };
            }
          }
          copyTextWithFallback_(tempPass);
          if (typeof window.renderAdminEditModalTempPasswordBox === 'function') {
            window.renderAdminEditModalTempPasswordBox(String(u.UserID || uidStr), true);
          }
          renderAdminUsers();
          showToast(`✅ Temporary password set & copied for ${cleanName}: ${tempPass} (active sessions revoked)`);
        } else {
          showToast(res?.message || 'Could not reset password.');
        }
      } catch (err) {
        console.error('quickResetAndCopyAdminUserPassword error:', err);
        showToast('⚠️ Error resetting user password.');
      } finally {
        delete window.__adminPassResetInFlight[uidStr];
      }
    };

function copyTextWithFallback_(text) {
      const val = String(text || '');
      if (!val) return Promise.resolve(false);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(val).then(() => true).catch(() => {
          try {
            const ta = document.createElement('textarea');
            ta.value = val;
            ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return Boolean(ok);
          } catch (_e) {
            return false;
          }
        });
      }
      try {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return Promise.resolve(Boolean(ok));
      } catch (_e) {
        return Promise.resolve(false);
      }
    }

export function openAdminUserBatchManagerModal(userId) {
      const list = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
      const u = list.find(x => String(x.UserID || x.userId || '') === String(userId || ''));
      if (!u) {
        showToast('Student record not found. Please click Sync Users.');
        return;
      }
      const uid = String(u.UserID || u.userId || '');
      const uName = String(u.Name || u.name || uid);
      const allBatches = getInstituteBatchesList();
      const assignedBatches = getUserAssignedBatchesList(uid, u.Batch || u.batch);
      const assignedLower = new Set(assignedBatches.map(b => String(b).toLowerCase()));
      const monitorsMap = getBatchMonitorsMap();

      let modal = document.getElementById('admin-user-batch-manager-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'admin-user-batch-manager-modal';
        modal.style.cssText = 'position:fixed; inset:0; z-index:999990; background:rgba(15,23,42,0.65); backdrop-filter:blur(4px); display:none; align-items:center; justify-content:center; padding:16px;';
        document.body.appendChild(modal);
      }

      const rowsHtml = allBatches.length === 0
        ? `<div style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px;">No custom batches created yet. Go to <strong>2. Create &amp; Manage Batches</strong> to create one first.</div>`
        : allBatches.map(b => {
            const safeB = escapeHtml(b);
            const inBatch = assignedLower.has(String(b).toLowerCase());
            const curMons = getBatchMonitorsList(b, monitorsMap);
            const isMon = curMons.some(m => String(m.userId || '').trim().toLowerCase() === uid.toLowerCase());
            const isFull = !isMon && curMons.length >= MAX_MONITORS_PER_BATCH;
            return `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border:1px solid ${inBatch ? 'rgba(79,70,229,0.4)' : 'var(--border)'}; background:${inBatch ? 'rgba(79,70,229,0.05)' : 'var(--background)'}; border-radius:9px;">
                <label style="display:flex; align-items:center; gap:9px; font-size:13px; font-weight:700; color:var(--secondary); cursor:pointer; margin:0; flex:1;">
                  <input type="checkbox" class="adm-ubm-batch-chk" value="${safeB}" ${inBatch ? 'checked' : ''} style="width:16px; height:16px; accent-color:#4f46e5;">
                  <span>👥 ${safeB}</span>
                </label>
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:11.5px; font-weight:700; color:${isMon ? '#b45309' : (isFull ? 'var(--text-muted)' : 'var(--secondary)')}; cursor:${isFull ? 'not-allowed' : 'pointer'}; margin:0; padding:4px 9px; border-radius:6px; background:${isMon ? 'rgba(245,158,11,0.16)' : 'var(--surface)'}; border:1px solid ${isMon ? 'rgba(245,158,11,0.45)' : 'var(--border)'};">
                  <input type="checkbox" class="adm-ubm-monitor-chk" value="${safeB}" ${isMon ? 'checked' : ''} ${isFull ? 'disabled' : ''} style="width:14px; height:14px; accent-color:#d97706;">
                  <span>🎖️ Monitor (${curMons.length}/${MAX_MONITORS_PER_BATCH})</span>
                </label>
              </div>
            `;
          }).join('');

      modal.innerHTML = `
        <div class="card" style="max-width:520px; width:100%; border-radius:16px; padding:20px 22px; max-height:88vh; overflow-y:auto; box-shadow:0 24px 60px rgba(15,23,42,0.45);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding-bottom:12px; margin-bottom:14px; border-bottom:1px solid var(--border);">
            <div>
              <h4 style="margin:0; font-size:16px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-layer-group" style="color:#4f46e5;"></i> Manage Student Batches &amp; Monitor Role</h4>
              <div style="font-size:12px; color:var(--text-muted); margin-top:3px;"><strong>${escapeHtml(uName)}</strong> (${escapeHtml(uid)}) · RP-Trial (Free Tier) stays included automatically.</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" onclick="closeAdminUserBatchManagerModal()" style="padding:4px 9px;"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <input type="hidden" id="adm-ubm-userid" value="${escapeHtml(uid)}">
          <input type="hidden" id="adm-ubm-username" value="${escapeHtml(uName)}">
          <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:16px; max-height:46vh; overflow-y:auto;">
            ${rowsHtml}
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; padding-top:12px; border-top:1px solid var(--border);">
            <button type="button" class="btn btn-secondary btn-sm" onclick="closeAdminUserBatchManagerModal()">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="saveAdminUserBatchManagerModal()"><i class="fa-solid fa-floppy-disk"></i> Save Batch Changes</button>
          </div>
        </div>
      `;
      modal.style.display = 'flex';
    }

export function closeAdminUserBatchManagerModal(_bypassUnsavedGuard = false) {
      const modal = document.getElementById('admin-user-batch-manager-modal');
      if (!modal) return;
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(modal, () => closeAdminUserBatchManagerModal(true));
        if (!ok) return;
      }
      modal.style.display = 'none';
    }

export async function saveAdminUserBatchManagerModal() {
      const uid = String(document.getElementById('adm-ubm-userid')?.value || '').trim();
      const uName = String(document.getElementById('adm-ubm-username')?.value || uid).trim();
      if (!uid) return;
      return rpWithActionLock(`admin_ubm_${uid}`, null, async () => {

      const selectedBatches = Array.from(document.querySelectorAll('.adm-ubm-batch-chk:checked'))
        .map(chk => String(chk.value || '').trim())
        .filter(Boolean);
      const selectedMonitorBatches = new Set(
        Array.from(document.querySelectorAll('.adm-ubm-monitor-chk:checked'))
          .map(chk => String(chk.value || '').trim())
          .filter(Boolean)
      );

      // Ensure any batch where student is marked Monitor is also assigned to the student
      selectedMonitorBatches.forEach(b => {
        if (!selectedBatches.some(x => x.toLowerCase() === b.toLowerCase())) {
          selectedBatches.push(b);
        }
      });

      const ubmRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const ubmAdminScope = ubmRoleLow === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
      const unauthorizedBatch = ubmAdminScope.isRestricted
        ? selectedBatches.find(b => !isBatchAllowedForRestrictedAdmin(ubmAdminScope, b))
        : null;
      if (unauthorizedBatch) {
        showToast(`Restricted Admin cannot assign batch "${unauthorizedBatch}".`, true);
        return;
      }

      await saveUserMultipleBatches(uid, selectedBatches, uName);

      // Sync monitor appointments cleanly across permitted institute batches
      const allBatches = getInstituteBatchesList();
      const monitorsMap = getBatchMonitorsMap();
      allBatches.forEach(b => {
        if (ubmAdminScope.isRestricted && !isBatchAllowedForRestrictedAdmin(ubmAdminScope, b)) return;
        const curList = getBatchMonitorsList(b, monitorsMap);
        const wasMon = curList.some(m => String(m.userId || '').trim().toLowerCase() === uid.toLowerCase());
        const wantsMon = selectedMonitorBatches.has(b);
        if (wantsMon && !wasMon) {
          appointBatchMonitor(b, uid, uName);
        } else if (!wantsMon && wasMon) {
          removeBatchMonitorAppointment(b, uid);
        }
      });

      if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#admin-user-batch-manager-modal', false);
      closeAdminUserBatchManagerModal(true);
      populateAllBatchSelectDropdowns();
      renderAdminUsers();
      showToast(`✅ Updated batches & monitor roles for ${uName}.`);
      });
    }

window.renderAdminEditModalTempPasswordBox = function(userId, autoReveal = false) {
      const uidStr = String(userId || document.getElementById('admin-edit-user-id')?.value || '').trim();
      const box = document.getElementById('admin-edit-temp-pass-box');
      const valEl = document.getElementById('admin-edit-temp-pass-val');
      const revBtn = document.getElementById('admin-edit-temp-pass-reveal-btn');
      if (!box || !valEl) return;
      const plain = getAdminSavedPassword(uidStr);
      if (!plain) {
        box.style.display = 'none';
        valEl.textContent = '••••••••';
        valEl.setAttribute('data-revealed', '0');
        return;
      }
      box.style.display = 'flex';
      if (autoReveal) {
        valEl.textContent = plain;
        valEl.setAttribute('data-revealed', '1');
        if (revBtn) revBtn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
      } else {
        valEl.textContent = '••••••••';
        valEl.setAttribute('data-revealed', '0');
        if (revBtn) revBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
      }
    };

window.resetAndCopyPasswordFromEditModal = async function() {
      const uidStr = String(document.getElementById('admin-edit-user-id')?.value || '').trim();
      const nameStr = String(document.getElementById('admin-edit-user-name')?.value || '').trim();
      if (!uidStr) {
        showToast('Missing User ID — please re-open the modal.');
        return;
      }
      const btn = document.getElementById('admin-edit-quick-reset-btn');
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mini-spin"></span> Resetting...'; }
      try {
        await window.quickResetAndCopyAdminUserPassword(uidStr, nameStr);
        window.renderAdminEditModalTempPasswordBox(uidStr, true);
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-bolt"></i> Reset &amp; Copy Temp Password'; }
      }
    };

window.toggleAdminEditModalTempPassReveal = function(btnEl) {
      const uidStr = String(document.getElementById('admin-edit-user-id')?.value || '').trim();
      const codeEl = document.getElementById('admin-edit-temp-pass-val');
      if (!codeEl) return;
      const revealed = codeEl.getAttribute('data-revealed') === '1';
      if (revealed) {
        codeEl.textContent = '••••••••';
        codeEl.setAttribute('data-revealed', '0');
        if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-eye"></i>';
      } else {
        const plain = getAdminSavedPassword(uidStr);
        if (!plain) return;
        codeEl.textContent = plain;
        codeEl.setAttribute('data-revealed', '1');
        if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
      }
    };

window.copyAdminEditModalTempPass = function() {
      const uidStr = String(document.getElementById('admin-edit-user-id')?.value || '').trim();
      const plain = getAdminSavedPassword(uidStr);
      if (!plain) return;
      copyTextWithFallback_(plain).then((ok) => {
        showToast(ok ? '📋 Temporary password copied to clipboard!' : '⚠️ Unable to copy automatically — click the eye icon to view.');
      });
    };

export function openAdminEditUserModal(userId, focusPassword) {
      try {
        const list = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
        const u = list.find(x => String(x.UserID || x.userId || '') === String(userId || ''));
        if (!u) {
          showToast('User record not found. Please reload Admin data.');
          return;
        }
        const modal = document.getElementById('admin-edit-user-modal');
        if (!modal) {
          showToast('Edit modal is unavailable in current view.');
          return;
        }
        const idIn = document.getElementById('admin-edit-user-id');
        const subEl = document.getElementById('admin-edit-user-id-subtitle');
        const nameEl = document.getElementById('admin-edit-user-name');
        const emailEl = document.getElementById('admin-edit-user-email');
        const mobEl = document.getElementById('admin-edit-user-mobile');
        const passInput = document.getElementById('admin-edit-user-password');
        const hint = document.getElementById('admin-edit-user-pass-hint');
        const ev = document.getElementById('admin-edit-user-email-ver');

        if (idIn) idIn.value = u.UserID || '';
        if (subEl) subEl.textContent = `UserID: ${u.UserID || '-'} · Role: ${String(u.Role || u.role || 'user').toUpperCase()}`;
        if (nameEl) nameEl.value = u.Name || '';
        if (emailEl) emailEl.value = u.Email || '';
        if (mobEl) mobEl.value = String(u.Mobile || '').replace(/[^0-9]/g, '').slice(-10);
        if (passInput) {
          passInput.value = '';
          passInput.type = 'password';
        }
        if (hint) {
          hint.textContent = 'Password is stored securely (hashed). Leave blank to keep unchanged.';
        }
        window.renderAdminEditModalTempPasswordBox(u.UserID || '', false);
        if (ev) {
          try { ev.checked = Boolean(u.EmailVerified === true || u.emailVerified === true || (typeof isUserEmailAlreadyVerified === 'function' && isUserEmailAlreadyVerified(u))); } catch (e) { ev.checked = false; }
        }
        const wmSel = document.getElementById('admin-edit-user-work-mode');
        if (wmSel) {
          wmSel.value = normalizeStaffWorkMode(u.WorkMode || u.workMode || '');
        }
        const wsInp = document.getElementById('admin-edit-user-work-shift');
        if (wsInp) {
          wsInp.value = String(u.WorkShift || u.workShift || '').trim();
        }
        modal.style.display = 'flex';
        setTimeout(() => {
          if (focusPassword && passInput) passInput.focus();
          else if (nameEl) nameEl.focus();
        }, 40);
      } catch (err) {
        console.error('openAdminEditUserModal error:', err);
        showToast('⚠️ Could not open Edit User modal. Please refresh and try again.');
      }
    }

export function closeAdminEditUserModal(_bypassUnsavedGuard = false) {
      const modal = document.getElementById('admin-edit-user-modal');
      if (!modal) return;
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(modal, () => closeAdminEditUserModal(true));
        if (!ok) return;
      }
      modal.style.display = 'none';
    }

export function generateAdminUserTempPassword() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
      const randBytes = new Uint32Array(7);
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        window.crypto.getRandomValues(randBytes);
      } else {
        for (let i = 0; i < randBytes.length; i++) randBytes[i] = Math.floor(Math.random() * 0xffffffff);
      }
      let out = 'RP@';
      for (let i = 0; i < randBytes.length; i++) out += chars[randBytes[i] % chars.length];
      const passInput = document.getElementById('admin-edit-user-password');
      if (passInput) {
        passInput.value = out;
        passInput.type = 'text';
      }
      showToast('Generated password: ' + out);
    }

export async function saveAdminEditedUserDetails() {
      const btn = document.getElementById('admin-edit-user-save-btn');
      return rpWithActionLock('admin_edit_user_save', btn, async () => {
      try {
        const userId = String(document.getElementById('admin-edit-user-id')?.value || '').trim();
        const name = String(document.getElementById('admin-edit-user-name')?.value || '').trim();
        const email = String(document.getElementById('admin-edit-user-email')?.value || '').trim().toLowerCase();
        const mobile = String(document.getElementById('admin-edit-user-mobile')?.value || '').replace(/[^0-9]/g, '').slice(-10);
        const newPassword = String(document.getElementById('admin-edit-user-password')?.value || '').trim();
        const emailVerified = Boolean(document.getElementById('admin-edit-user-email-ver')?.checked);

        const workMode = String(document.getElementById('admin-edit-user-work-mode')?.value || '').trim();
        const workShift = String(document.getElementById('admin-edit-user-work-shift')?.value || '').trim().slice(0, 60);

        if (!userId) return showToast('Missing User ID — please re-open the modal.');
        if (!name || name.length < 2) return showToast('Please enter a valid Full Name (at least 2 characters).');
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast('Please enter a valid Email ID.');
        if (!/^\d{10}$/.test(mobile)) return showToast('Please enter a valid 10-digit Mobile Number.');
        if (newPassword && newPassword.length < 8) return showToast('New password must be at least 8 characters long.');

        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mini-spin"></span> Saving...'; }
        const res = await apiCall('adminUpdateUserDetails', {
          targetUserId: userId,
          name,
          email,
          mobile,
          newPassword: newPassword || undefined,
          emailVerified,
          workMode,
          workShift
        });
        if (res && res.success) {
          if (newPassword) {
            saveAdminSavedPassword(userId, newPassword);
          }
          if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
            const idx = portalState.adminData.users.findIndex(x => String(x.UserID || x.userId) === String(userId));
            if (idx !== -1) {
              portalState.adminData.users[idx] = {
                ...portalState.adminData.users[idx],
                Name: name,
                Email: email,
                Mobile: mobile,
                Password: '',
                VisiblePassword: '',
                EmailVerified: emailVerified,
                emailVerified: emailVerified,
                WorkMode: workMode,
                workMode: workMode,
                WorkShift: workShift,
                workShift: workShift,
                PasswordIsHashed: true
              };
            }
          }
          const targetUidLower = String(userId || '').trim().toLowerCase();
          const syncNameRows = (arr) => {
            if (!Array.isArray(arr) || !targetUidLower) return;
            arr.forEach((r) => {
              if (!r) return;
              const rUid = String(r.UserID || r.userId || '').trim().toLowerCase();
              if (rUid === targetUidLower) {
                if ('Name' in r) r.Name = name;
                if ('name' in r) r.name = name;
                if ('UserName' in r) r.UserName = name;
                if ('userName' in r) r.userName = name;
                if ('StudentName' in r) r.StudentName = name;
              }
            });
          };
          syncNameRows(portalState.adminData?.testHistory);
          syncNameRows(portalState.adminData?.history);
          syncNameRows(portalState.globalData?.testHistory);
          syncNameRows(portalState.globalData?.history);
          syncNameRows(portalState.testHistoryData);
          if (portalState.currentUser && String(portalState.currentUser.userId || '').trim().toLowerCase() === targetUidLower) {
            portalState.currentUser.name = name;
            portalState.currentUser.email = email;
            portalState.currentUser.mobile = mobile;
            if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
            setupAuthenticatedUI();
          }
          if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#admin-edit-user-modal', false);
          renderAdminUsers();
          closeAdminEditUserModal(true);
          showToast(res.message || '✅ User & Parent details updated successfully!');
        } else {
          showToast(res?.message || 'Failed to update user details.');
        }
      } catch (err) {
        console.error('saveAdminEditedUserDetails error:', err);
        showToast('⚠️ Error saving user details. Please try again.');
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save User Details'; }
      }
      });
    }

export function handleUserRoleSelectChange(userId, newRole, status, userName, existingPerms, existingStudentPerms = 'ALL') {
      const isSuperAdmin = portalState.currentUser && String(portalState.currentUser.role || '').toLowerCase() === 'superadmin';
      if ((newRole === 'admin' || newRole === 'superadmin') && !isSuperAdmin) {
        showToast('🚫 Only Superadmin can assign Admin or Superadmin roles!');
        renderAdminUsers();
        return;
      }
      if (newRole === 'member') {
        openAdminMemberAccessModal(userId, userName);
        return;
      }
      if (newRole === 'admin' && isSuperAdmin) {
        openSuperadminPermissionsModal(userId, userName, newRole, status, existingPerms || '', existingStudentPerms || 'ALL');
      } else {
        updateUserRole(userId, newRole, status, newRole === 'superadmin' ? 'ALL' : '', existingStudentPerms || 'ALL');
      }
    }

export function openAdminMemberAccessModal(userId, userName, opts = {}) {
      const modal = document.getElementById('admin-member-access-modal');
      if (!modal) {
        showToast('Member access modal is not available in current view.');
        return;
      }
      const usersList = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
      const u = usersList.find(x => String(x.UserID || x.userId) === String(userId)) || {};

      const idEl = document.getElementById('admin-member-access-userid');
      const receiptEl = document.getElementById('admin-member-access-receipt-no');
      const subEl = document.getElementById('admin-member-access-subtitle');
      const planSelect = document.getElementById('admin-member-plan-select');
      const validInput = document.getElementById('admin-member-valid-until');
      const checklist = document.getElementById('admin-member-batches-checklist');
      const upcCb = document.getElementById('admin-member-include-upcoming-cb');

      if (idEl) idEl.value = String(userId || '');
      if (receiptEl) receiptEl.value = String(opts.pendingReceiptNo || '');
      if (subEl) {
        subEl.textContent = opts.pendingReceiptNo
          ? `Approving Receipt ${opts.pendingReceiptNo} for ${userName || u.Name || userId} (${userId}) — choose Member Batch Access Scope`
          : `Updating ${userName || u.Name || userId} (${userId}) to Member — choose which batches this member can access`;
      }

      // Populate Member Plan preset dropdown from feeConfig.memberPlans
      const feeCfg = (typeof window.getResolvedFeeConfig === 'function')
        ? window.getResolvedFeeConfig()
        : ((portalState.adminData && portalState.adminData.feeConfig) || (portalState.globalData && portalState.globalData.feeConfig) || {});
      const memberPlans = Array.isArray(feeCfg.memberPlans) ? feeCfg.memberPlans : [];
      if (planSelect) {
        planSelect.innerHTML = `<option value="">— Custom / Manual Member Assignment —</option>` + memberPlans.map((p, idx) => {
          const optsList = Array.isArray(p.billingOptions) && p.billingOptions.length > 0
            ? p.billingOptions
            : [{ label: 'Standard', amount: p.amount || 0, validityDays: p.validityDays || 365 }];
          const cycleSummary = optsList.length > 1
            ? optsList.map(o => `${o.label || o.cycle}: ₹${Number(o.amount || 0).toLocaleString('en-IN')}/${o.validityDays}d`).join(' | ')
            : `₹${Number(optsList[0].amount || 0).toLocaleString('en-IN')} · ${optsList[0].validityDays || 365}d`;
          const label = `${p.name || 'Member Plan'} (${cycleSummary})`;
          const batchesStr = Array.isArray(p.includedBatches) ? p.includedBatches.join(', ') : String(p.includedBatches || '');
          const modsStr = Array.isArray(p.allowedModules) && p.allowedModules.length > 0 ? p.allowedModules.join(',') : 'ALL';
          return `<option value="${idx}" data-name="${escapeHtml(String(p.name || ''))}" data-days="${Number(opts.validityDays || optsList[0].validityDays || 365)}" data-scope="${escapeHtml(String(p.accessScope || 'ALL_PAST_CURRENT_UPCOMING'))}" data-batches="${escapeHtml(batchesStr)}" data-modules="${escapeHtml(modsStr)}" data-upcoming="${p.includeUpcoming ? '1' : '0'}">${escapeHtml(label)}</option>`;
        }).join('');
        const targetPlanName = String(opts.mainPlanName || opts.planName || u.MembershipPlan || u.membershipPlan || '').trim().toLowerCase();
        if (targetPlanName) {
          const matchIdx = memberPlans.findIndex((p) => {
            const nm = String(p.name || '').trim().toLowerCase();
            return nm && (nm === targetPlanName || targetPlanName.startsWith(nm + ' —') || targetPlanName.startsWith(nm + ' -') || targetPlanName.startsWith(nm + ' ('));
          });
          if (matchIdx >= 0) planSelect.value = String(matchIdx);
        }
      }

      // Default validity date
      const defaultDays = Number(opts.validityDays || 365) || 365;
      let existingValid = formatLocalDate(u.MembershipValidUntil || u.membershipValidUntil || '');
      if (!existingValid || opts.pendingReceiptNo) {
        const dt = new Date(Date.now() + defaultDays * 86400000);
        existingValid = getLocalDateString(dt);
      }
      if (validInput) validInput.value = existingValid;

      // Populate custom batches checklist
      const allBatches = (typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [])
        .filter(b => b && b.toLowerCase() !== 'rp-trail' && b.toLowerCase() !== 'general batch' && b.toLowerCase() !== 'free tier');
      const existingIncluded = String(opts.includedBatches || u.MemberIncludedBatches || u.memberIncludedBatches || '')
        .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (checklist) {
        if (allBatches.length === 0) {
          checklist.innerHTML = '<div style="font-size:12px; color:var(--text-muted); padding:6px;">No custom batches created yet. Only permanent free batch <strong>RP-Trial</strong> exists.</div>';
        } else {
          checklist.innerHTML = allBatches.map(b => {
            const checked = existingIncluded.includes(b.toLowerCase()) ? 'checked' : '';
            const safeB = escapeHtml(b);
            return `<label style="display:inline-flex; align-items:center; gap:6px; padding:6px 10px; border-radius:8px; border:1px solid var(--border); background:var(--surface); font-size:12px; font-weight:700; cursor:pointer;">
              <input type="checkbox" class="adm-member-custom-batch-cb" value="${safeB}" ${checked}> ${safeB}
            </label>`;
          }).join('');
        }
      }

      const initScope = String(opts.accessScope || u.MemberAccessScope || u.memberAccessScope || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
      const radios = modal.querySelectorAll('input[name="admin-member-scope-mode"]');
      let matchedRadio = false;
      radios.forEach(r => {
        r.checked = (r.value === initScope);
        if (r.checked) matchedRadio = true;
      });
      if (!matchedRadio && radios[0]) radios[0].checked = true;

      if (upcCb) {
        upcCb.checked = opts.includeUpcoming !== undefined
          ? Boolean(opts.includeUpcoming)
          : Boolean(u.MemberIncludeUpcoming || u.memberIncludeUpcoming || initScope === 'ALL_PAST_CURRENT_UPCOMING' || initScope === 'CURRENT_AND_UPCOMING');
      }

      // Hydrate the 7 Special Courses checkboxes from existing user StudentTabPermissions (or plan preset)
      const studentPermsHidden = document.getElementById('admin-member-access-student-perms');
      const existingStudentTabs = String(opts.studentTabPermissions || u.StudentTabPermissions || u.studentTabPermissions || 'ALL').trim();
      if (studentPermsHidden) studentPermsHidden.value = existingStudentTabs;
      const permCheckUser = { role: 'member', studentTabPermissions: existingStudentTabs };
      modal.querySelectorAll('.adm-member-module-cb').forEach(cb => {
        cb.checked = isMaterialModuleAllowedForUser(permCheckUser, cb.value);
      });

      onAdminMemberScopeRadioChange();
      modal.style.display = 'flex';
    }

export function onAdminMemberPlanPresetChange() {
      const sel = document.getElementById('admin-member-plan-select');
      if (!sel || sel.value === '') return;
      const opt = sel.options[sel.selectedIndex];
      if (!opt) return;
      const days = Math.max(1, Number(opt.getAttribute('data-days') || 365) || 365);
      const scope = String(opt.getAttribute('data-scope') || 'ALL_PAST_CURRENT_UPCOMING').toUpperCase();
      const batches = String(opt.getAttribute('data-batches') || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const modulesRaw = String(opt.getAttribute('data-modules') || 'ALL').trim();
      const modulesArr = modulesRaw.toUpperCase() === 'ALL'
        ? []
        : modulesRaw.split(/[,;|]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
      const upcoming = opt.getAttribute('data-upcoming') === '1';

      const validInput = document.getElementById('admin-member-valid-until');
      if (validInput) {
        const dt = new Date(Date.now() + days * 86400000);
        validInput.value = getLocalDateString(dt);
      }
      document.querySelectorAll('input[name="admin-member-scope-mode"]').forEach(r => {
        r.checked = (r.value === scope);
      });
      document.querySelectorAll('.adm-member-custom-batch-cb').forEach(cb => {
        cb.checked = batches.includes(String(cb.value || '').trim().toLowerCase());
      });
      document.querySelectorAll('#admin-member-access-modal .adm-member-module-cb').forEach(cb => {
        cb.checked = modulesArr.length === 0 ? true : modulesArr.includes(String(cb.value || '').trim().toLowerCase());
      });
      const upcCb = document.getElementById('admin-member-include-upcoming-cb');
      if (upcCb) upcCb.checked = upcoming || scope === 'ALL_PAST_CURRENT_UPCOMING' || scope === 'CURRENT_AND_UPCOMING';
      onAdminMemberScopeRadioChange();
    }

export function onAdminMemberScopeRadioChange() {
      const selected = document.querySelector('input[name="admin-member-scope-mode"]:checked');
      const val = selected ? selected.value : 'ALL_PAST_CURRENT_UPCOMING';
      const customBox = document.getElementById('admin-member-custom-batches-box');
      if (customBox) {
        customBox.style.display = (val === 'CUSTOM_SELECTED' || val === 'CURRENT_AND_UPCOMING') ? 'flex' : 'none';
      }
      document.querySelectorAll('#admin-member-access-modal .rp-scope-option-card').forEach(card => {
        const r = card.querySelector('input[type="radio"]');
        card.classList.toggle('is-selected', Boolean(r && r.checked));
      });
    }

export function closeAdminMemberAccessModal(reRenderUsers = true, _bypassUnsavedGuard = false) {
      const modal = document.getElementById('admin-member-access-modal');
      if (!modal) return;
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(modal, () => closeAdminMemberAccessModal(reRenderUsers, true));
        if (!ok) return;
      }
      modal.style.display = 'none';
      if (reRenderUsers && typeof renderAdminUsers === 'function') renderAdminUsers();
    }

export async function saveAdminMemberAccessModal() {
      const btn = document.getElementById('admin-member-access-save-btn');
      return rpWithActionLock('admin_member_access_save', btn, async () => {
      const userId = String(document.getElementById('admin-member-access-userid')?.value || '').trim();
      const pendingReceiptNo = String(document.getElementById('admin-member-access-receipt-no')?.value || '').trim();
      const planSelect = document.getElementById('admin-member-plan-select');
      const selectedPlanOpt = planSelect && planSelect.value !== '' ? planSelect.options[planSelect.selectedIndex] : null;
      const planName = selectedPlanOpt ? (selectedPlanOpt.getAttribute('data-name') || 'Member Plan') : 'Member Access Pass';
      const validUntil = String(document.getElementById('admin-member-valid-until')?.value || '').trim();
      const selectedRadio = document.querySelector('input[name="admin-member-scope-mode"]:checked');
      const accessScope = selectedRadio ? selectedRadio.value : 'ALL_PAST_CURRENT_UPCOMING';
      const includeUpcoming = accessScope === 'ALL_PAST_CURRENT_UPCOMING' || accessScope === 'CURRENT_AND_UPCOMING'
        ? true
        : Boolean(document.getElementById('admin-member-include-upcoming-cb')?.checked);
      const selectedBatches = Array.from(document.querySelectorAll('.adm-member-custom-batch-cb:checked')).map(cb => cb.value).filter(Boolean);
      const selectedModules = Array.from(document.querySelectorAll('#admin-member-access-modal .adm-member-module-cb:checked')).map(cb => cb.value).filter(Boolean);
      const existingStudentTabs = String(document.getElementById('admin-member-access-student-perms')?.value || 'ALL').trim();
      const computedStudentTabs = buildStudentTabsWithSpecialCourses(selectedModules, existingStudentTabs);

      if (!userId) return showToast('Missing User ID.');
      if (accessScope === 'CUSTOM_SELECTED' && selectedBatches.length === 0 && !includeUpcoming) {
        return showToast('Please select at least one batch or enable "Also auto-grant all Upcoming/Future Batches".');
      }
      if (selectedModules.length === 0) {
        return showToast('Please select at least one Special Course / Module for this Member.');
      }

      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="mini-spin"></span> Saving...'; }
      try {
        let res;
        if (pendingReceiptNo) {
          res = await apiCall('verifyFeePayment', {
            receiptNo: pendingReceiptNo,
            decision: 'approve',
            remarks: `Approved (${accessScope})`,
            memberAccessScope: accessScope,
            memberIncludedBatches: selectedBatches.join(', '),
            memberIncludeUpcoming: includeUpcoming,
            membershipValidUntil: validUntil,
            membershipPlan: planName,
            studentTabPermissions: computedStudentTabs,
            memberAllowedModules: selectedModules.length >= SPECIAL_COURSE_MODULE_KEYS.length ? ['ALL'] : selectedModules
          });
        } else {
          res = await apiCall('updateMemberAccessScope', {
            targetUserId: userId,
            memberAccessScope: accessScope,
            memberIncludedBatches: selectedBatches.join(', '),
            memberIncludeUpcoming: includeUpcoming,
            membershipPlan: planName,
            membershipValidUntil: validUntil,
            studentTabPermissions: computedStudentTabs,
            memberAllowedModules: selectedModules.length >= SPECIAL_COURSE_MODULE_KEYS.length ? ['ALL'] : selectedModules
          });
        }

        if (res && res.success) {
          const finalSavedTabs = String(res.studentTabPermissions || computedStudentTabs || 'ALL').trim();
          if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
            const idx = portalState.adminData.users.findIndex(x => String(x.UserID || x.userId) === userId);
            if (idx !== -1) {
              portalState.adminData.users[idx] = {
                ...portalState.adminData.users[idx],
                Role: 'member',
                role: 'member',
                IsMemberAllAccess: accessScope === 'ALL_PAST_CURRENT_UPCOMING',
                isMemberAllAccess: accessScope === 'ALL_PAST_CURRENT_UPCOMING',
                MembershipPlan: planName,
                membershipPlan: planName,
                MembershipValidUntil: validUntil || portalState.adminData.users[idx].MembershipValidUntil || '',
                membershipValidUntil: validUntil || portalState.adminData.users[idx].membershipValidUntil || '',
                MemberAccessScope: accessScope,
                memberAccessScope: accessScope,
                MemberIncludedBatches: selectedBatches.join(', '),
                memberIncludedBatches: selectedBatches.join(', '),
                MemberIncludeUpcoming: includeUpcoming,
                memberIncludeUpcoming: includeUpcoming,
                StudentTabPermissions: finalSavedTabs,
                studentTabPermissions: finalSavedTabs
              };
            }
          }
          if (!pendingReceiptNo) {
            const targetUserObj = (portalState.adminData && Array.isArray(portalState.adminData.users))
              ? portalState.adminData.users.find(x => String(x.UserID || x.userId) === userId)
              : null;
            const resolvedMemberName = (targetUserObj && (targetUserObj.Name || targetUserObj.name)) || userId;
            const memberBatchScope = accessScope === 'ALL_PAST_CURRENT_UPCOMING'
              ? 'ALL_BATCHES'
              : (selectedBatches[0] || 'Member Pass');
            if (res.generatedInvoice && res.generatedInvoice.ReceiptNo) {
              if (typeof window.saveStoredManualZeroInvoice === 'function') {
                window.saveStoredManualZeroInvoice(res.generatedInvoice);
              }
              portalState.adminData = portalState.adminData || {};
              if (!Array.isArray(portalState.adminData.feeLedger)) portalState.adminData.feeLedger = [];
              if (!portalState.adminData.feeLedger.some((r) => String(r?.ReceiptNo || '') === String(res.generatedInvoice.ReceiptNo))) {
                portalState.adminData.feeLedger.unshift(res.generatedInvoice);
              }
              if (portalState.currentUser && String(portalState.currentUser.userId) === userId) {
                portalState.globalData = portalState.globalData || {};
                if (!Array.isArray(portalState.globalData.userFeeReceipts)) portalState.globalData.userFeeReceipts = [];
                portalState.globalData.userFeeReceipts.unshift(res.generatedInvoice);
              }
            } else {
              await createManualBatchZeroInvoice(userId, memberBatchScope, resolvedMemberName, validUntil, {
                feeType: 'Member Fee',
                planName: planName || 'Member Access Pass (Manual Assignment)',
                remarks: 'Manual Member Assigned by Admin [₹0_FREE]',
                paymentMode: 'Manual Admin Assignment (₹0)',
                installmentLabel: 'Manual Member Assignment (₹0)',
                validityDays: 365
              });
            }
          }
          if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#admin-member-access-modal', false);
          closeAdminMemberAccessModal(false, true);
          renderAdminUsers();
          if (typeof window.renderAdminFeesManager === 'function') {
            window.renderAdminFeesManager(true);
          }
          showToast(res.message || '✅ Member role & ₹0 invoice saved!');
        } else {
          showToast((res && res.message) || 'Failed to save member batch access scope.');
        }
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-double"></i> Save Member &amp; Batch Access'; }
      }
      });
    }

window.openAdminMemberAccessModal = openAdminMemberAccessModal;

window.closeAdminMemberAccessModal = closeAdminMemberAccessModal;

window.onAdminMemberScopeRadioChange = onAdminMemberScopeRadioChange;

window.onAdminMemberPlanPresetChange = onAdminMemberPlanPresetChange;

window.saveAdminMemberAccessModal = saveAdminMemberAccessModal;

export function syncAdminUploadBatchCheckboxes(changedChk = null) {
      const grid = document.getElementById('adm-upload-batches-checkbox-grid');
      const hiddenInp = document.getElementById('adm-upload-batch');
      const badgeEl = document.getElementById('adm-upload-batches-count-badge');
      if (!grid) return;

      const allChk = grid.querySelector('.adm-upload-batch-chk[value="ALL"]');
      const batchChks = Array.from(grid.querySelectorAll('.adm-upload-batch-chk')).filter(c => c.value !== 'ALL');

      const setBatchChkVisual = (chk, disabled) => {
        chk.disabled = disabled;
        const lbl = chk.closest('label');
        if (lbl) {
          lbl.style.opacity = disabled ? '0.6' : '1';
          lbl.style.cursor = disabled ? 'not-allowed' : 'pointer';
        }
      };

      if (changedChk && changedChk.value === 'ALL') {
        if (changedChk.checked) {
          batchChks.forEach(c => {
            c.checked = true;
            setBatchChkVisual(c, true);
          });
        } else {
          batchChks.forEach(c => {
            c.checked = false;
            setBatchChkVisual(c, false);
          });
        }
      } else if (changedChk && changedChk.value !== 'ALL') {
        if (changedChk.checked && allChk) {
          allChk.checked = false;
          batchChks.forEach(c => setBatchChkVisual(c, false));
        }
      } else {
        // Initial render / programmatic sync
        if (allChk && allChk.checked) {
          batchChks.forEach(c => {
            c.checked = true;
            setBatchChkVisual(c, true);
          });
        } else {
          batchChks.forEach(c => setBatchChkVisual(c, false));
        }
      }

      const isAllActive = Boolean(allChk && allChk.checked);
      const selectedBatches = isAllActive ? [] : batchChks.filter(c => c.checked).map(c => c.value);
      let finalVal = '';
      if (isAllActive) {
        finalVal = 'ALL';
      } else if (selectedBatches.length > 0) {
        finalVal = selectedBatches.join(', ');
      } else if (changedChk === null && allChk) {
        allChk.checked = true;
        batchChks.forEach(c => {
          c.checked = true;
          setBatchChkVisual(c, true);
        });
        finalVal = 'ALL';
      } else if (changedChk === null && batchChks.length > 0) {
        batchChks[0].checked = true;
        finalVal = batchChks[0].value;
      }

      if (hiddenInp) hiddenInp.value = finalVal;
      if (badgeEl) {
        if (finalVal === 'ALL') {
          badgeEl.innerText = '🌐 All Batches';
          badgeEl.style.color = 'var(--primary)';
        } else if (!finalVal) {
          badgeEl.innerText = 'Select at least 1 batch';
          badgeEl.style.color = '#dc2626';
        } else {
          const count = selectedBatches.length || 1;
          badgeEl.innerText = count === 1 ? `👥 1 Batch: ${finalVal}` : `👥 ${count} Batches Selected`;
          badgeEl.style.color = 'var(--primary)';
        }
      }
      if (typeof window.syncAdminUploadSubmitButtonState === 'function') {
        window.syncAdminUploadSubmitButtonState();
      }
    }

export function setAdminUploadSelectedBatches(rawBatchStr = 'ALL') {
      const grid = document.getElementById('adm-upload-batches-checkbox-grid');
      const hiddenInp = document.getElementById('adm-upload-batch');
      const cleanRaw = String(rawBatchStr || 'ALL').trim();
      if (hiddenInp) hiddenInp.value = cleanRaw || 'ALL';
      if (!grid) return;

      const allChk = grid.querySelector('.adm-upload-batch-chk[value="ALL"]');
      const batchChks = Array.from(grid.querySelectorAll('.adm-upload-batch-chk')).filter(c => c.value !== 'ALL');
      const targets = normalizeBatchList(cleanRaw);
      const isAll = targets.length === 0 || targets.some(b => ['all', 'all_batches'].includes(b.toLowerCase()));
      const targetLowerSet = new Set(targets.map(b => b.toLowerCase()));

      if (isAll && allChk) {
        allChk.checked = true;
        batchChks.forEach(c => { c.checked = true; c.disabled = true; });
      } else {
        if (allChk) allChk.checked = false;
        let matchedAny = false;
        batchChks.forEach(c => {
          c.disabled = false;
          const hit = targetLowerSet.has(c.value.toLowerCase());
          c.checked = hit;
          if (hit) matchedAny = true;
        });
        if (!matchedAny) {
          if (allChk) {
            allChk.checked = true;
            batchChks.forEach(c => { c.checked = true; c.disabled = true; });
          } else if (batchChks.length > 0) {
            batchChks[0].checked = true;
          }
        }
      }
      syncAdminUploadBatchCheckboxes(null);
    }

export function getAdminUploadSelectedBatchesValue() {
      const grid = document.getElementById('adm-upload-batches-checkbox-grid');
      if (grid) {
        const allChk = grid.querySelector('.adm-upload-batch-chk[value="ALL"]');
        if (allChk && allChk.checked) return 'ALL';
        const selected = Array.from(grid.querySelectorAll('.adm-upload-batch-chk'))
          .filter(c => c.value !== 'ALL' && !c.disabled && c.checked)
          .map(c => c.value);
        if (selected.length > 0) return selected.join(', ');
        return '';
      }
      return document.getElementById('adm-upload-batch')?.value || 'ALL';
    }

export function selectAllSuperadminPermUploadBatches(selectAll = true) {
      const grid = document.getElementById('superadmin-perm-upload-batches-grid');
      if (!grid) return;
      const allChk = grid.querySelector('.admin-upload-batch-perm-chk[value="ALL"]');
      const batchChks = Array.from(grid.querySelectorAll('.admin-upload-batch-perm-chk')).filter(c => c.value !== 'ALL');
      if (selectAll) {
        if (allChk) allChk.checked = true;
        batchChks.forEach(c => { c.checked = true; c.disabled = true; });
      } else {
        if (allChk) allChk.checked = false;
        batchChks.forEach(c => { c.checked = false; c.disabled = false; });
      }
    }

export function syncSuperadminPermUploadBatchChk(changedChk = null) {
      const grid = document.getElementById('superadmin-perm-upload-batches-grid');
      if (!grid || !changedChk) return;
      const allChk = grid.querySelector('.admin-upload-batch-perm-chk[value="ALL"]');
      const batchChks = Array.from(grid.querySelectorAll('.admin-upload-batch-perm-chk')).filter(c => c.value !== 'ALL');
      if (changedChk.value === 'ALL') {
        if (changedChk.checked) {
          batchChks.forEach(c => { c.checked = true; c.disabled = true; });
        } else {
          batchChks.forEach(c => { c.checked = false; c.disabled = false; });
        }
      } else if (changedChk.value !== 'ALL' && changedChk.checked && allChk) {
        allChk.checked = false;
        batchChks.forEach(c => { c.disabled = false; });
      }
    }

export function onSuperadminMatBatchModeChange() {
      const modeSel = document.getElementById('admin-mat-batch-mode');
      const wrap = document.getElementById('superadmin-perm-mat-batches-wrap');
      const hint = document.getElementById('superadmin-perm-mat-batches-hint');
      if (!modeSel || !wrap) return;
      const mode = String(modeSel.value || 'ALL').toUpperCase();
      if (mode === 'INCLUDE_ONLY' || mode === 'EXCLUDE_BLOCKED') {
        wrap.style.display = 'flex';
        if (hint) {
          hint.textContent = mode === 'INCLUDE_ONLY'
            ? '✅ Select ONLY the specific batch(es) this Admin is ALLOWED to view:'
            : '🚫 Select the specific batch(es) this Admin is BLOCKED from viewing:';
          hint.style.color = mode === 'INCLUDE_ONLY' ? '#059669' : '#dc2626';
        }
      } else {
        wrap.style.display = 'none';
      }
    }
window.onSuperadminMatBatchModeChange = onSuperadminMatBatchModeChange;

export function onSuperadminMatMemberToggleChange() {
      const allowMemberChk = document.getElementById('admin-mat-allow-member');
      const wrap = document.getElementById('superadmin-perm-mat-member-sections-wrap');
      if (!wrap) return;
      const isEnabled = !allowMemberChk || allowMemberChk.checked;
      wrap.style.display = isEnabled ? 'flex' : 'none';
    }
window.onSuperadminMatMemberToggleChange = onSuperadminMatMemberToggleChange;

export function openSuperadminPermissionsModal(userId, userName, role, status, permsStr = 'ALL', studentPermsStr = 'ALL') {
      const modal = document.getElementById('superadmin-permissions-modal');
      if (!modal) return;
      const uidInp = document.getElementById('superadmin-perm-target-userid');
      const roleInp = document.getElementById('superadmin-perm-target-role');
      const statusInp = document.getElementById('superadmin-perm-target-status');
      if (uidInp) uidInp.value = userId;
      if (roleInp) roleInp.value = role || 'user';
      if (statusInp) statusInp.value = status || 'active';

      const roleLower = String(role || 'user').toLowerCase();
      const isAdminRole = roleLower === 'admin' || roleLower === 'superadmin';
      const modalTitleEl = document.getElementById('superadmin-perm-modal-title');
      const modalSubtitleEl = document.getElementById('superadmin-perm-modal-subtitle');
      const label = document.getElementById('superadmin-perm-user-label');
      if (modalTitleEl) {
        modalTitleEl.innerHTML = isAdminRole
          ? `<i class="fa-solid fa-user-shield"></i> Portal &amp; Admin Access Control`
          : `<i class="fa-solid fa-compass"></i> Student Tabs &amp; Course Access`;
      }
      if (modalSubtitleEl) {
        modalSubtitleEl.innerText = isAdminRole
          ? 'Configure granular access across all 19 Portal Navigation Tabs, all 17 Admin Panel Subtabs, Upload Types, Upload Batches, and Material Viewing Scope.'
          : 'Configure which of the 7 Core Special Courses and Companion Portal Tabs are unlocked for this student. (Mistake Bank, Typing for Beginners & Saved MCQs remain available across all batches including Free Batch.)';
      }
      const lockedBanner = document.getElementById('superadmin-perm-locked-banner');
      if (lockedBanner) {
        lockedBanner.style.display = roleLower === 'superadmin' ? 'flex' : 'none';
      }
      if (label) {
        label.innerText = isAdminRole
          ? `Configure Portal Tabs, Admin Subtabs & Material Access/Upload Scope for: ${userName || userId} (${roleLower.toUpperCase()})`
          : `Configure Student Portal Tabs & Special Course Access for: ${userName || userId} (${roleLower.toUpperCase()})`;
      }
      const scrollBodyEl = document.getElementById('superadmin-perm-scroll-body');
      if (scrollBodyEl) scrollBodyEl.scrollTop = 0;

      // 1. Populate all Student / Portal Navigation Tabs
      // Weak Outline Vault ('weak-vault'), Touch-Typing Studio ('learningtyping'), and CBT Revision ('cbt-revision')
      // are always available for all users in Free Batch (RP-Trail) and all paid batches.
      const ALWAYS_FREE_OPEN_TABS = ['dashboard', 'weak-vault', 'learningtyping', 'cbt-revision', 'buy-plans'];
      const allStudentTabs = Array.from(new Set([...ALL_STUDENT_PORTAL_TABS, ...ALWAYS_FREE_OPEN_TABS]));
      const rawPermsVal = String(studentPermsStr || '').trim();
      const isStudentAll = !rawPermsVal || rawPermsVal === '-' || rawPermsVal.toUpperCase() === 'ALL' || rawPermsVal === '*';
      const parsedStudentList = isStudentAll
        ? allStudentTabs
        : rawPermsVal.split(/[,;|]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
      const studentSet = new Set([...parsedStudentList, ...ALWAYS_FREE_OPEN_TABS]);

      document.querySelectorAll('.student-portal-tab-chk').forEach(chk => {
        const valLow = String(chk.value || '').trim().toLowerCase();
        chk.checked = studentSet.has(valLow);
      });

      // Merge local saved granular upload permissions if present for this user
      const matchedUserRec = (portalState.adminData && Array.isArray(portalState.adminData.users))
        ? portalState.adminData.users.find(u => String(u.UserID || u.userId) === String(userId))
        : null;
      const mergedRawPerms = getEffectiveAdminRawPermissionsString({
        userId,
        adminPermissions: permsStr,
        adminUploadTypes: matchedUserRec?.AdminUploadTypes || matchedUserRec?.adminUploadTypes,
        adminUploadBatches: matchedUserRec?.AdminUploadBatches || matchedUserRec?.adminUploadBatches
      });
      const parsedPerms = parseAdminPermissionConfig(mergedRawPerms);

      // 2. Populate all Admin Panel Subtabs — completely hide Admin sections for non-admin (student/member) users
      const allAdminTabs = ['batch-discussion', 'content', 'livetests', 'books', 'users', 'fees', 'attendance-matrix', 'outline-replies', 'logs', 'subtabs', 'evaluation', 'banner', 'leaderboard', 'feedback-admin', 'scheduled-alerts', 'enterprise-ops', 'power-suite'];
      const adminList = parsedPerms.subtabs === 'ALL' ? allAdminTabs : parsedPerms.subtabs;

      ['superadmin-admin-subtabs-perm-box', 'superadmin-admin-upload-types-perm-box', 'superadmin-admin-upload-batches-perm-box', 'superadmin-admin-material-access-perm-box'].forEach(boxId => {
        const box = document.getElementById(boxId);
        if (box) {
          box.style.display = isAdminRole ? 'block' : 'none';
          box.style.opacity = '1';
        }
      });

      document.querySelectorAll('.admin-perm-chk').forEach(chk => {
        if (roleLower === 'superadmin') {
          chk.checked = true;
          chk.disabled = true;
        } else {
          chk.disabled = false;
          chk.checked = isAdminRole ? adminList.includes(chk.value.toLowerCase()) : false;
        }
      });

      // 3. Populate Allowed Material Types for Upload
      const allowedTypesList = parsedPerms.uploadTypes === 'ALL' ? Array.from(ALL_ADMIN_UPLOAD_TYPES) : parsedPerms.uploadTypes;
      document.querySelectorAll('.admin-upload-type-chk').forEach(chk => {
        const normVal = normalizeUploadMaterialTypeKey(chk.value);
        if (roleLower === 'superadmin') {
          chk.checked = true;
          chk.disabled = true;
        } else {
          chk.disabled = false;
          chk.checked = isAdminRole ? allowedTypesList.includes(normVal) : false;
        }
      });

      // 4. Populate Allowed Batches for Material Upload (include RP-Trail free tier + all custom batches)
      const rawInstBatches = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [];
      const instituteBatches = ['RP-Trail', ...rawInstBatches.filter(b => String(b || '').trim().toLowerCase() !== 'rp-trail')];
      const batchesGrid = document.getElementById('superadmin-perm-upload-batches-grid');
      if (batchesGrid) {
        const isAllBatchesAllowed = roleLower === 'superadmin' || parsedPerms.uploadBatches === 'ALL';
        const allowedBatchLowerSet = new Set(
          Array.isArray(parsedPerms.uploadBatches)
            ? parsedPerms.uploadBatches.map(b => {
                const l = String(b || '').trim().toLowerCase();
                return (l === 'rp-trial' || l === 'free tier' || l === 'general batch') ? 'rp-trail' : l;
              })
            : []
        );
        const allChip = `<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer; padding:4px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><input type="checkbox" class="admin-upload-batch-perm-chk" value="ALL" ${isAdminRole && isAllBatchesAllowed ? 'checked' : ''} ${roleLower === 'superadmin' ? 'disabled' : ''} onchange="syncSuperadminPermUploadBatchChk(this)"> 🌐 All Batches (Unrestricted)</label>`;
        const batchChips = instituteBatches.map(b => {
          const safeB = escapeHtml(b);
          const bLow = String(b).toLowerCase();
          const isFree = bLow === 'rp-trail';
          const isChecked = isAdminRole && (isAllBatchesAllowed || allowedBatchLowerSet.has(bLow));
          const isDis = roleLower === 'superadmin' || (isAdminRole && isAllBatchesAllowed);
          return `<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; cursor:${isDis ? 'not-allowed' : 'pointer'}; opacity:${isDis ? '0.72' : '1'}; padding:4px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><input type="checkbox" class="admin-upload-batch-perm-chk" value="${safeB}" ${isChecked ? 'checked' : ''} ${isDis ? 'disabled' : ''} onchange="syncSuperadminPermUploadBatchChk(this)"> ${isFree ? '🆓 RP-Trial (Free Tier)' : '👥 ' + safeB}</label>`;
        }).join('');
        batchesGrid.innerHTML = allChip + batchChips;
      }

      // 5. Populate Granular Material Viewing & Access Scope (Admin Only)
      const allowFreeChk = document.getElementById('admin-mat-allow-free');
      const allowMemberChk = document.getElementById('admin-mat-allow-member');
      const matModeSel = document.getElementById('admin-mat-batch-mode');
      const matBatchesGrid = document.getElementById('superadmin-perm-mat-batches-grid');
      if (allowFreeChk) allowFreeChk.checked = roleLower === 'superadmin' ? true : Boolean(parsedPerms.matAllowFree);
      if (allowMemberChk) allowMemberChk.checked = roleLower === 'superadmin' ? true : Boolean(parsedPerms.matAllowMember);

      const allowedMemberSecsSet = (roleLower === 'superadmin' || parsedPerms.matMemberSections === 'ALL')
        ? new Set(SPECIAL_COURSE_MODULE_KEYS)
        : new Set(Array.isArray(parsedPerms.matMemberSections) ? parsedPerms.matMemberSections : []);
      document.querySelectorAll('#superadmin-perm-mat-member-sections-wrap .admin-mat-member-sec-chk').forEach(chk => {
        const secKey = String(chk.value || '').trim().toLowerCase();
        chk.checked = roleLower === 'superadmin'
          ? true
          : (parsedPerms.matAllowMember ? allowedMemberSecsSet.has(secKey) : false);
      });
      onSuperadminMatMemberToggleChange();

      let initialMatMode = 'ALL';
      let checkedMatBatchLowerSet = new Set();
      if (roleLower === 'admin') {
        if (parsedPerms.matBlockedBatches && parsedPerms.matBlockedBatches.length > 0) {
          initialMatMode = 'EXCLUDE_BLOCKED';
          checkedMatBatchLowerSet = new Set(parsedPerms.matBlockedBatches.map(b => b.toLowerCase()));
        } else if (Array.isArray(parsedPerms.matBatches)) {
          if (parsedPerms.matBatches.length === 0) {
            initialMatMode = 'NONE';
          } else {
            initialMatMode = 'INCLUDE_ONLY';
            checkedMatBatchLowerSet = new Set(parsedPerms.matBatches.map(b => b.toLowerCase()));
          }
        }
      }
      if (matModeSel) matModeSel.value = initialMatMode;
      if (matBatchesGrid) {
        const paidBatchesList = instituteBatches.filter(b => String(b || '').trim().toLowerCase() !== 'rp-trail');
        const listToRender = paidBatchesList.length > 0 ? paidBatchesList : instituteBatches;
        matBatchesGrid.innerHTML = listToRender.map(b => {
          const safeB = escapeHtml(b);
          const isChecked = checkedMatBatchLowerSet.has(String(b).toLowerCase());
          return `<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; cursor:pointer; padding:4px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border);"><input type="checkbox" class="admin-mat-batch-chk" value="${safeB}" ${isChecked ? 'checked' : ''}> 👥 ${safeB}</label>`;
        }).join('');
      }
      onSuperadminMatBatchModeChange();
      if (allowFreeChk) allowFreeChk.disabled = (roleLower === 'superadmin');
      if (allowMemberChk) allowMemberChk.disabled = (roleLower === 'superadmin');
      if (matModeSel) matModeSel.disabled = (roleLower === 'superadmin');
      document.querySelectorAll('#superadmin-perm-mat-member-sections-wrap .admin-mat-member-sec-chk, #superadmin-perm-mat-batches-grid .admin-mat-batch-chk').forEach(chk => {
        chk.disabled = (roleLower === 'superadmin');
      });

      // 6. Populate Multi-Role & Duty Governance Controls (Owner Only — visible for ALL roles)
      const dutyFlags = parseDutyGovernanceFlags(mergedRawPerms);
      const dutyBox = document.getElementById('superadmin-duty-governance-box');
      if (dutyBox) dutyBox.style.display = 'block';
      const setDutyChk = (id, val, dis) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = Boolean(val);
        el.disabled = Boolean(dis);
      };
      const isSuperTarget = roleLower === 'superadmin';
      setDutyChk('duty-flag-upload-staff', isSuperTarget ? true : dutyFlags.dutyUploadStaff, isSuperTarget);
      setDutyChk('duty-flag-monitor-copy', isSuperTarget ? true : dutyFlags.dutyMonitorCopy, isSuperTarget);
      setDutyChk('duty-flag-require-draft', isSuperTarget ? false : dutyFlags.requireDraftApproval, isSuperTarget);
      setDutyChk('duty-flag-allow-pii', isSuperTarget ? true : dutyFlags.allowStudentPii, isSuperTarget);
      setDutyChk('duty-flag-free-access', isSuperTarget ? true : dutyFlags.dutyFreeAccess, isSuperTarget);
      setDutyChk('duty-flag-paused', isSuperTarget ? false : dutyFlags.dutyPaused, isSuperTarget);

      const updateDutyPreview = () => {
        const previewEl = document.getElementById('superadmin-duty-badges-preview');
        if (!previewEl) return;
        const previewPerms = serializeDutyGovernanceFlags({
          dutyUploadStaff: Boolean(document.getElementById('duty-flag-upload-staff')?.checked),
          dutyMonitorCopy: Boolean(document.getElementById('duty-flag-monitor-copy')?.checked),
          requireDraftApproval: Boolean(document.getElementById('duty-flag-require-draft')?.checked),
          allowStudentPii: Boolean(document.getElementById('duty-flag-allow-pii')?.checked),
          dutyFreeAccess: Boolean(document.getElementById('duty-flag-free-access')?.checked),
          dutyPaused: Boolean(document.getElementById('duty-flag-paused')?.checked),
        });
        const liveMonitorsMap = portalState.adminData?.batchMonitorsMap || portalState.globalData?.batchMonitorsMap || portalState.adminData?.batchMonitors || null;
        const resolved = resolveUserMultiRoles({
          userId,
          role: roleLower,
          adminPermissions: previewPerms,
          isBatchMonitor: Boolean(matchedUserRec?.isBatchMonitor || matchedUserRec?.isMonitor),
        }, liveMonitorsMap);
        previewEl.textContent = `Active single-login roles: ${resolved.dutyTags.join(' + ')} · Included in rankings: Yes`;
      };
      ['duty-flag-upload-staff', 'duty-flag-monitor-copy', 'duty-flag-require-draft', 'duty-flag-allow-pii', 'duty-flag-free-access', 'duty-flag-paused'].forEach(cid => {
        const el = document.getElementById(cid);
        if (el) el.onchange = updateDutyPreview;
      });
      const permExpiryInp = document.getElementById('rp-perm-expiry-input');
      if (permExpiryInp) {
        const existingExp = isSuperTarget ? '' : extractPermExpiryFromAdminPerms(matchedUserRec?.adminPermissions || matchedUserRec?.AdminPermissions || '');
        permExpiryInp.value = existingExp || '';
        permExpiryInp.disabled = isSuperTarget;
        if (typeof window.__rpUpdatePermExpiryBadge === 'function') window.__rpUpdatePermExpiryBadge();
      }
      updateDutyPreview();

      modal.style.display = 'flex';
    }

export async function saveSuperadminPermissionsModal() {
      const userId = document.getElementById('superadmin-perm-target-userid')?.value || '';
      const role = document.getElementById('superadmin-perm-target-role')?.value || 'user';
      const status = document.getElementById('superadmin-perm-target-status')?.value || 'active';
      if (!userId) return;
      return rpWithActionLock(`superadmin_perm_save_${userId}`, null, async () => {
      const roleLower = String(role || 'user').toLowerCase();

      const selectedStudentTabs = [];
      const totalStudentCheckboxes = document.querySelectorAll('.student-portal-tab-chk').length || 14;
      document.querySelectorAll('.student-portal-tab-chk').forEach(chk => {
        if (chk.checked) selectedStudentTabs.push(chk.value);
      });
      ['dashboard', 'weak-vault', 'learningtyping', 'cbt-revision', 'buy-plans'].forEach(reqTab => {
        if (!selectedStudentTabs.includes(reqTab)) selectedStudentTabs.push(reqTab);
      });

      if (selectedStudentTabs.length === 0) {
        showToast('⚠️ Please select at least one Student / Portal Navigation Tab.');
        return;
      }

      const selectedAdminSubtabs = [];
      const totalAdminCheckboxes = document.querySelectorAll('.admin-perm-chk').length || 14;
      document.querySelectorAll('.admin-perm-chk').forEach(chk => {
        if (chk.checked) selectedAdminSubtabs.push(chk.value);
      });

      if ((roleLower === 'admin' || roleLower === 'superadmin') && selectedAdminSubtabs.length === 0) {
        showToast('⚠️ Please select at least one Admin Panel Subtab permission for this Admin.');
        return;
      }

      // Collect granular upload material type permissions
      const typeChks = Array.from(document.querySelectorAll('.admin-upload-type-chk'));
      const selectedUploadTypes = typeChks.filter(c => c.checked).map(c => c.value);
      const uploadTypesArg = (roleLower === 'superadmin' || selectedUploadTypes.length >= typeChks.length)
        ? 'ALL'
        : selectedUploadTypes;

      // Collect granular upload batch permissions
      const batchPermAllChk = document.querySelector('#superadmin-perm-upload-batches-grid .admin-upload-batch-perm-chk[value="ALL"]');
      const selectedUploadBatches = Array.from(document.querySelectorAll('#superadmin-perm-upload-batches-grid .admin-upload-batch-perm-chk'))
        .filter(c => c.value !== 'ALL' && c.checked)
        .map(c => c.value);
      const uploadBatchesArg = (roleLower === 'superadmin' || (batchPermAllChk && batchPermAllChk.checked))
        ? 'ALL'
        : selectedUploadBatches;

      if (roleLower === 'admin' && selectedAdminSubtabs.includes('content') && Array.isArray(uploadTypesArg) && uploadTypesArg.length === 0) {
        showToast('⚠️ Please select at least one Material Type this Admin is allowed to upload (or uncheck Content Uploaded subtab).');
        return;
      }
      if (roleLower === 'admin' && selectedAdminSubtabs.includes('content') && Array.isArray(uploadBatchesArg) && uploadBatchesArg.length === 0) {
        showToast('⚠️ Please select All Batches or at least one specific Batch this Admin can upload into.');
        return;
      }

      // Collect Section 5: Material Viewing & Access Scope (Admin Only)
      const matAllowFree = roleLower === 'superadmin'
        ? true
        : Boolean(document.getElementById('admin-mat-allow-free')?.checked ?? true);
      const matAllowMemberChk = roleLower === 'superadmin'
        ? true
        : Boolean(document.getElementById('admin-mat-allow-member')?.checked ?? true);
      const checkedMemberSections = Array.from(document.querySelectorAll('#superadmin-perm-mat-member-sections-wrap .admin-mat-member-sec-chk:checked'))
        .map(c => String(c.value || '').trim().toLowerCase())
        .filter(Boolean);
      const matAllowMember = roleLower === 'superadmin'
        ? true
        : (matAllowMemberChk && checkedMemberSections.length > 0);
      const matMemberSections = (roleLower === 'superadmin' || !matAllowMember)
        ? (matAllowMember ? 'ALL' : [])
        : (checkedMemberSections.length >= SPECIAL_COURSE_MODULE_KEYS.length ? 'ALL' : checkedMemberSections);
      const matBatchMode = roleLower === 'superadmin'
        ? 'ALL'
        : String(document.getElementById('admin-mat-batch-mode')?.value || 'ALL').toUpperCase();
      const checkedMatBatches = Array.from(document.querySelectorAll('#superadmin-perm-mat-batches-grid .admin-mat-batch-chk:checked'))
        .map(c => String(c.value || '').trim())
        .filter(Boolean);

      if (roleLower === 'admin' && (matBatchMode === 'INCLUDE_ONLY' || matBatchMode === 'EXCLUDE_BLOCKED') && checkedMatBatches.length === 0) {
        showToast(matBatchMode === 'INCLUDE_ONLY'
          ? '⚠️ Please select at least one batch to allow (or switch Batch Viewing Policy to Block All Paid-Batch Materials).'
          : '⚠️ Please select at least one batch to block (or switch Batch Viewing Policy to Allow All Batch Materials).');
        return;
      }

      const materialScopeArg = {
        matAllowFree,
        matAllowMember,
        matMemberSections,
        matBatches: matBatchMode === 'INCLUDE_ONLY'
          ? checkedMatBatches
          : (matBatchMode === 'NONE' ? [] : 'ALL'),
        matBlockedBatches: matBatchMode === 'EXCLUDE_BLOCKED' ? checkedMatBatches : []
      };

      const dutyExtraSegments = roleLower === 'superadmin'
        ? ''
        : serializeDutyGovernanceFlags({
            dutyUploadStaff: Boolean(document.getElementById('duty-flag-upload-staff')?.checked),
            dutyMonitorCopy: Boolean(document.getElementById('duty-flag-monitor-copy')?.checked),
            requireDraftApproval: Boolean(document.getElementById('duty-flag-require-draft')?.checked),
            allowStudentPii: Boolean(document.getElementById('duty-flag-allow-pii')?.checked),
            dutyFreeAccess: Boolean(document.getElementById('duty-flag-free-access')?.checked),
            dutyPaused: Boolean(document.getElementById('duty-flag-paused')?.checked),
          });

      const permExpiryVal = roleLower === 'superadmin'
        ? ''
        : String(document.getElementById('rp-perm-expiry-input')?.value || '').trim();
      const studentPermsStr = selectedStudentTabs.length >= totalStudentCheckboxes ? 'ALL' : selectedStudentTabs.join(',');
      const subtabsArg = selectedAdminSubtabs.length >= totalAdminCheckboxes ? 'ALL' : selectedAdminSubtabs;
      const nonAdminBase = selectedAdminSubtabs.length > 0 ? selectedAdminSubtabs.join(',') : '';
      const rawAdminPermsStr = (roleLower === 'admin' || roleLower === 'superadmin')
        ? encodeAdminPermissionConfig(subtabsArg, uploadTypesArg, uploadBatchesArg, materialScopeArg, dutyExtraSegments)
        : [nonAdminBase, dutyExtraSegments].filter(Boolean).join(';');
      const adminPermsStr = roleLower === 'superadmin'
        ? rawAdminPermsStr
        : upsertPermExpiryInAdminPerms(rawAdminPermsStr, permExpiryVal);

      const uploadTypesStr = uploadTypesArg === 'ALL' ? 'ALL' : (uploadTypesArg.join(',') || 'NONE');
      const uploadBatchesStr = uploadBatchesArg === 'ALL' ? 'ALL' : (uploadBatchesArg.join(',') || 'NONE');

      if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#superadmin-permissions-modal', false);
      closeSuperadminPermissionsModal(true);
      await updateUserRole(userId, role, status, adminPermsStr, studentPermsStr, uploadTypesStr, uploadBatchesStr);
      });
    }

export function closeSuperadminPermissionsModal(_bypassUnsavedGuard = false) {
      const modal = document.getElementById('superadmin-permissions-modal');
      if (!modal) return;
      if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const ok = window.confirmDiscardUnsavedChanges(modal, () => closeSuperadminPermissionsModal(true));
        if (!ok) return;
      }
      modal.style.display = 'none';
    }

window.closeSuperadminPermissionsModal = closeSuperadminPermissionsModal;

export function paginateAdminUsers(direction) {
      let users = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users.map(normalizeUserRecord) : [];
      const searchInput = document.getElementById('admin-search-users');
      const roleFilterSelect = document.getElementById('admin-filter-user-role');
      const statusFilterSelect = document.getElementById('admin-filter-user-status');
      const batchFilterSelect = document.getElementById('admin-filter-user-batch');

      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      const activeRole = roleFilterSelect ? roleFilterSelect.value : 'ALL';
      const activeStatus = statusFilterSelect ? statusFilterSelect.value : 'ALL';
      const activeBatch = batchFilterSelect ? batchFilterSelect.value : 'ALL';

      if (search) {
        users = users.filter(u => 
          String(u.Name || '').toLowerCase().includes(search) ||
          String(u.Email || '').toLowerCase().includes(search) ||
          String(u.Mobile || '').toLowerCase().includes(search) ||
          String(u.UserID || '').toLowerCase().includes(search)
        );
      }
      if (activeRole !== 'ALL') {
        users = users.filter(u => String(u.Role || u.role || '').toLowerCase() === activeRole.toLowerCase());
      }
      if (activeStatus !== 'ALL') {
        users = users.filter(u => String(u.Status || '').toLowerCase() === activeStatus.toLowerCase());
      }
      if (activeBatch === 'MONITORS_ONLY') {
        users = users.filter(u => getUserMonitorBatchesList(u.UserID).length > 0);
      } else if (activeBatch !== 'ALL') {
        users = users.filter(u => userHasBatchAssigned(u.UserID, activeBatch, u.Batch || u.batch));
      }

      const pageSizeSel = document.getElementById('admin-users-page-size');
      const rawPageSize = pageSizeSel ? String(pageSizeSel.value || '').trim().toUpperCase() : '';
      if (rawPageSize === 'ALL') {
        portalState.currentAdminUserPage = 1;
        renderAdminUsers();
        return;
      }
      const perPage = parseInt(rawPageSize, 10) || ADMIN_USERS_PER_PAGE;
      const totalPages = Math.ceil(users.length / perPage) || 1;

      if (direction === 1 && portalState.currentAdminUserPage < totalPages) {
        portalState.currentAdminUserPage++;
      } else if (direction === -1 && portalState.currentAdminUserPage > 1) {
        portalState.currentAdminUserPage--;
      }
      renderAdminUsers();
    }

export async function updateUserRole(userId, role, status, adminPermissions = 'ALL', studentTabPermissions = 'ALL', adminUploadTypes = null, adminUploadBatches = null) {
      const parsedScope = parseAdminPermissionConfig(adminPermissions);
      const resolvedUploadTypes = adminUploadTypes !== null
        ? adminUploadTypes
        : (parsedScope.uploadTypes === 'ALL' ? 'ALL' : (parsedScope.uploadTypes.join(',') || 'NONE'));
      const resolvedUploadBatches = adminUploadBatches !== null
        ? adminUploadBatches
        : (parsedScope.uploadBatches === 'ALL' ? 'ALL' : (parsedScope.uploadBatches.join(',') || 'NONE'));

      saveAdminUploadPermsForUser(userId, adminPermissions, resolvedUploadTypes, resolvedUploadBatches);

      if (typeof logPortalAction === 'function') {
        logPortalAction('USER_PERMISSION_CHANGE', `Updated User ${userId} -> Role: ${role.toUpperCase()}, Status: ${status.toUpperCase()}, AdminTabs: ${adminPermissions || 'ALL'}, PortalTabs: ${studentTabPermissions || 'ALL'}`);
      }
      let prevSnapshot = null;
      if (portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const target = portalState.adminData.users.find(u => String(u.UserID) === String(userId));
        if (target) {
          prevSnapshot = { ...target };
          target.Role = role;
          target.Status = status;
          if (String(status).toLowerCase() === 'active') {
            target.AllDevicesLocked = false;
            target.allDevicesLocked = false;
          }
          target.AdminPermissions = adminPermissions;
          target.AdminUploadTypes = resolvedUploadTypes;
          target.AdminUploadBatches = resolvedUploadBatches;
          target.StudentTabPermissions = studentTabPermissions;
          target.studentTabPermissions = studentTabPermissions;
        }
      }
      if (portalState.currentUser && String(portalState.currentUser.userId) === String(userId)) {
        portalState.currentUser.role = role;
        portalState.currentUser.adminPermissions = adminPermissions;
        portalState.currentUser.adminUploadTypes = resolvedUploadTypes;
        portalState.currentUser.adminUploadBatches = resolvedUploadBatches;
        portalState.currentUser.studentTabPermissions = studentTabPermissions;
        portalState.currentUser.StudentTabPermissions = studentTabPermissions;
        if (typeof window.persistPortalUser === 'function') window.persistPortalUser(portalState.currentUser);
        setupAuthenticatedUI();
      }
      renderAdminUsers();
      if (typeof renderHelpAdminContacts === 'function') renderHelpAdminContacts();

      const res = await apiCall('updateUserRoleStatus', {
        requesterId: portalState.currentUser ? portalState.currentUser.userId : '',
        targetUserId: userId,
        newRole: role,
        newStatus: status,
        adminPermissions: adminPermissions,
        adminUploadTypes: resolvedUploadTypes,
        adminUploadBatches: resolvedUploadBatches,
        studentTabPermissions: studentTabPermissions
      });

      if (!res || !res.success) {
        if (prevSnapshot && portalState.adminData && Array.isArray(portalState.adminData.users)) {
          const idx = portalState.adminData.users.findIndex(u => String(u.UserID) === String(userId));
          if (idx !== -1) portalState.adminData.users[idx] = prevSnapshot;
        }
        renderAdminUsers();
        showToast(res?.message || 'Unable to update user status or permissions.');
        return;
      }

      // Immediately broadcast confirmed block / unblock across open tabs & clear stale lock map on unblock
      try {
        const blockedMap = JSON.parse(localStorage.getItem('rp_blocked_users_map') || '{}');
        if (String(status).toLowerCase() === 'blocked') {
          blockedMap[String(userId)] = { blockedAt: Date.now(), reason: 'Blocked by Administrator' };
          localStorage.setItem('rp_blocked_users_map', JSON.stringify(blockedMap));
          if (singleSessionChannel) {
            singleSessionChannel.postMessage({ type: 'USER_BLOCKED_IMMEDIATELY', userId: String(userId) });
          }
          if (portalState.currentUser && String(portalState.currentUser.userId) === String(userId)) {
            forceSingleDeviceLogout('🚫 Your account has been blocked by the Administrator. You have been logged out immediately.', true);
            return;
          }
        } else {
          delete blockedMap[String(userId)];
          localStorage.setItem('rp_blocked_users_map', JSON.stringify(blockedMap));
          try {
            const locksMap = JSON.parse(localStorage.getItem('rp_global_device_locks_v1') || '{}');
            if (locksMap && typeof locksMap === 'object' && locksMap[String(userId)]) {
              delete locksMap[String(userId)];
              localStorage.setItem('rp_global_device_locks_v1', JSON.stringify(locksMap));
            }
          } catch (_lockParseErr) {
            localStorage.removeItem('rp_global_device_locks_v1');
          }
        }
      } catch (e) {}

      showToast(String(status).toLowerCase() === 'blocked'
        ? `🚫 User ${userId} blocked & immediately logged out from all active sessions!`
        : (res.message || `Updated ${userId} (${role.toUpperCase()})`));
      loadAdminData(true);
    }

export const ADMIN_LOGS_PER_PAGE = 30;

export function getFilteredAdminLogs() {
      const rawLogs = (portalState.adminData && Array.isArray(portalState.adminData.logs)) ? portalState.adminData.logs : [];
      const searchEl = document.getElementById('admin-search-logs');
      const typeFilterEl = document.getElementById('admin-filter-log-type');
      const roleFilterEl = document.getElementById('admin-filter-log-role');
      const search = searchEl ? searchEl.value.toLowerCase().trim() : '';
      const typeFilter = typeFilterEl ? typeFilterEl.value.toUpperCase().trim() : 'ALL';
      const roleFilter = roleFilterEl ? roleFilterEl.value.toLowerCase().trim() : 'all';

      return rawLogs.filter(l => {
        if (roleFilter && roleFilter !== 'all') {
          const rStr = String(l.UserRole || l.Role || '').toLowerCase().trim();
          const uStr = String(l.UserName || '').toLowerCase();
          if (rStr !== roleFilter && !uStr.includes(roleFilter)) return false;
        }
        if (typeFilter !== 'ALL') {
          const act = String(l.ActivityType || '').toUpperCase();
          if (typeFilter === 'TEST_GIVEN') {
            if (!act.includes('TEST') && !act.includes('CBT') && !act.includes('SUBMIT')) return false;
          } else if (typeFilter === 'LOGIN') {
            if (!act.includes('LOGIN') && !act.includes('LOGOUT') && !act.includes('SESSION')) return false;
          } else if (!act.includes(typeFilter)) {
            return false;
          }
        }
        if (search) {
          const hay = `${l.UserName || ''} ${l.UserID || ''} ${l.UserRole || ''} ${l.ActivityType || ''} ${l.Details || ''} ${l.Timestamp || ''}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      });
    }

export function renderAdminStaffAccountabilitySummary() {
      const box = document.getElementById('admin-staff-accountability-summary');
      if (!box) return;
      const allLogs = (portalState.adminData && Array.isArray(portalState.adminData.logs)) ? portalState.adminData.logs : [];
      const summary = summarizeStaffAccountability(allLogs);
      if (!summary || summary.actors.length === 0) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      box.style.display = 'block';
      box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <div>
            <strong style="font-size:13px; color:var(--secondary);"><i class="fa-solid fa-user-check" style="color:#2563eb;"></i> Daily Online Staff Accountability Report</strong>
            <span style="font-size:11px; color:var(--text-muted); margin-left:6px;">Today: <strong class="mono-num" style="color:var(--secondary);">${summary.todayTotal}</strong> actions · Last 7d: <strong class="mono-num" style="color:var(--secondary);">${summary.weekTotal}</strong></span>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap:8px;">
          ${summary.actors.slice(0, 6).map((act) => `
            <div style="background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:8px 10px; font-size:11.5px;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
                <strong style="color:var(--secondary);">${escapeHtml(act.actorName)}</strong>
                <span class="subtab-badge" style="font-size:9.5px;">${escapeHtml(act.role)}</span>
              </div>
              <div class="mono-num" style="font-size:11px; font-weight:700; color:var(--primary); margin-bottom:3px;">
                Today: ${act.todayCount} · 7d Total: ${act.weekCount}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted);">
                Fees/Books: ${act.categories.feesAndOrders} · Content/Live: ${act.categories.materialsAndTests} · Users/Sec: ${act.categories.usersAndSecurity} · Support: ${act.categories.supportAndFeedback}
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }

export function renderAdminLogs() {
      const tbody = document.getElementById('admin-logs-tbody');
      const pageIndicator = document.getElementById('logs-page-indicator');
      const violationEl = document.getElementById('admin-violation-count');
      if (violationEl && portalState.adminData && Array.isArray(portalState.adminData.logs)) {
        const vCount = portalState.adminData.logs.filter(l => String(l.ActivityType || '').toUpperCase().includes('VIOLATION') || String(l.ActivityType || '').toUpperCase().includes('SESSION_CONFLICT')).length;
        violationEl.innerText = String(vCount);
      }
      renderAdminStaffAccountabilitySummary();
      refreshFreeHostQuotaBar();
      if (!tbody) return;
      tbody.innerHTML = '';
      
      const logs = getFilteredAdminLogs();

      const totalPages = Math.ceil(logs.length / ADMIN_LOGS_PER_PAGE) || 1;
      if (portalState.logsPage > totalPages) portalState.logsPage = totalPages;
      if (portalState.logsPage < 1) portalState.logsPage = 1;

      if (pageIndicator) {
        pageIndicator.innerText = `Page ${portalState.logsPage} of ${totalPages} (${logs.length} total logs)`;
        const logsPagerWrap = pageIndicator.parentElement;
        if (logsPagerWrap) {
          logsPagerWrap.querySelectorAll('button').forEach((b) => {
            const txt = (b.textContent || '').toLowerCase();
            if (txt.includes('prev')) b.disabled = portalState.logsPage <= 1 || logs.length === 0;
            if (txt.includes('next')) b.disabled = portalState.logsPage >= totalPages || logs.length === 0;
          });
        }
      }

      const startIndex = (portalState.logsPage - 1) * ADMIN_LOGS_PER_PAGE;
      const paginatedLogs = logs.slice(startIndex, startIndex + ADMIN_LOGS_PER_PAGE);

      if (paginatedLogs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted);">No security or activity logs match your filter.</td></tr>`;
        return;
      }

      const fmtSafeLogTs = (raw) => {
        if (!raw || raw === '-') return '-';
        const s = String(raw).trim();
        const d = new Date(s.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2'));
        if (isNaN(d.getTime())) return s;
        const dPart = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        const tPart = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        return `${dPart}, ${tPart}`;
      };

      const usersList = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
      const userByIdMap = new Map();
      for (let ui = 0; ui < usersList.length; ui++) {
        const uObj = usersList[ui];
        const uidKey = String(uObj?.UserID || uObj?.userId || '').trim();
        if (uidKey && !userByIdMap.has(uidKey)) userByIdMap.set(uidKey, uObj);
      }
      const logsFrag = document.createDocumentFragment();
      paginatedLogs.forEach(l => {
        const tr = document.createElement('tr');
        const logActorId = String(l.UserID || l.userId || '').trim();
        if (logActorId) tr.dataset.rpActorId = logActorId;
        const tsDisplay = fmtSafeLogTs(l.Timestamp);
        let rawName = String(l.UserName || '').trim();
        let roleLabel = String(l.UserRole || l.Role || '').trim().toUpperCase();
        const trailMatch = rawName.match(/\s*\(\s*(SUPERADMIN|ADMIN|MONITOR|USER|GUEST)\s*\)\s*$/i);
        if (trailMatch) {
          if (!roleLabel) roleLabel = trailMatch[1].toUpperCase();
          rawName = rawName.slice(0, rawName.length - trailMatch[0].length).trim();
        }
        rawName = rawName.replace(/^(?:\[\s*[A-Za-z0-9_\- ]+\s*\]\s*)+/, '').trim();
        const matchedUser = l.UserID ? userByIdMap.get(String(l.UserID).trim()) : null;
        if (!roleLabel && matchedUser && (matchedUser.Role || matchedUser.role)) {
          roleLabel = String(matchedUser.Role || matchedUser.role).trim().toUpperCase();
        }
        if (/^admin\/superadmin$/i.test(rawName) || !rawName) {
          rawName = matchedUser ? String(matchedUser.Name || matchedUser.Username || rawName || 'Admin') : (rawName || 'System');
        }
        const rawDetails = String(l.Details || '');
        const metaChips = [];
        let cleanedDetails = rawDetails;
        const ipMatches = rawDetails.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g);
        if (ipMatches) {
          Array.from(new Set(ipMatches)).forEach(ip => {
            metaChips.push(`<span class="rp-log-meta-chip"><i class="fa-solid fa-network-wired"></i> ${escapeHtml(ip)}</span>`);
            cleanedDetails = cleanedDetails.replace(ip, '').replace(/\(\s*IP\s*:\s*\)/gi, '').replace(/\bIP\s*:\s*(?=[,;|]|$)/gi, '');
          });
        }
        const idMatches = rawDetails.match(/\b(?:MAT|SUB|BOOK|ORD|LOG|PASS)-[A-Za-z0-9_-]{4,}\b/g);
        if (idMatches) {
          Array.from(new Set(idMatches)).forEach(mid => {
            metaChips.push(`<span class="rp-log-meta-chip mono-num"><i class="fa-solid fa-hashtag"></i> ${escapeHtml(mid)}</span>`);
          });
        }
        cleanedDetails = cleanedDetails.replace(/\s{2,}/g, ' ').replace(/^[,\s|·-]+|[,\s|·-]+$/g, '').trim() || rawDetails;
        tr.innerHTML = `
          <td><strong>${escapeHtml(rawName)}</strong>${roleLabel ? `<div style="font-size:10px; font-weight:800; color:${roleLabel === 'SUPERADMIN' ? '#7c3aed' : 'var(--primary)'}; text-transform:uppercase; margin-top:2px;">${escapeHtml(roleLabel)}</div>` : ''}</td>
          <td><span class="subtab-badge">${escapeHtml(l.ActivityType || '')}</span></td>
          <td>
            <div>${escapeHtml(cleanedDetails)}</div>
            ${metaChips.length ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">${metaChips.join('')}</div>` : ''}
          </td>
          <td class="mono-num" style="white-space:nowrap;">${escapeHtml(tsDisplay)}</td>
        `;
        logsFrag.appendChild(tr);
      });
      tbody.appendChild(logsFrag);
      if (typeof window.__rpSyncCompleteOpsPack === 'function') window.__rpSyncCompleteOpsPack();
    }

export function paginateLogs(direction) {
      const logs = getFilteredAdminLogs();
      const totalPages = Math.ceil(logs.length / ADMIN_LOGS_PER_PAGE) || 1;

      if (typeof portalState.logsPage === 'undefined') portalState.logsPage = 1;

      if (direction === 1 && portalState.logsPage < totalPages) {
        portalState.logsPage++;
      } else if (direction === -1 && portalState.logsPage > 1) {
        portalState.logsPage--;
      }
      renderAdminLogs();
    }

export function exportAdminLogsToCSV() {
      const logs = getFilteredAdminLogs();
      if (!logs || logs.length === 0) {
        showToast('No security or activity logs available to export.');
        return;
      }
      if (typeof logPortalAction === 'function') {
        logPortalAction('EXPORT_LOGS_CSV', `Exported ${logs.length} audit log records to CSV`);
      }
      const headers = ['UserID', 'UserName', 'UserRole', 'ActivityType', 'Details', 'Timestamp'];
      const escapeCsv = (val) => {
        let s = String(val ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      };
      const safeIsoTimestamp = (rawTs) => {
        if (!rawTs) return '';
        const d = new Date(rawTs);
        return isNaN(d.getTime()) ? String(rawTs) : d.toISOString();
      };
      const normActor = (rawVal, rawRole) => (typeof window.formatCanonicalActivityActor === 'function'
        ? window.formatCanonicalActivityActor(rawVal, rawRole || '')
        : String(rawVal || ''));
      const rows = logs.map(l => [
        escapeCsv(l.UserID || ''),
        escapeCsv(normActor(l.UserName || '', l.UserRole || '')),
        escapeCsv(l.UserRole || l.Role || ''),
        escapeCsv(l.ActivityType || ''),
        escapeCsv(l.Details || ''),
        escapeCsv(safeIsoTimestamp(l.Timestamp))
      ].join(','));

      const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `RP_Skill_Security_Audit_Logs_${getLocalDateString()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`✅ Exported ${logs.length} audit logs to CSV!`);
    }

/* ==========================================================================
   BULK STUDENT PROMOTION WIZARD & LIVE EXAM PROCTORING MONITOR
   ========================================================================== */
export function toggleBulkStudentPromotionWizard(forceState) {
      const card = document.getElementById('admin-bulk-promotion-wizard-card');
      if (!card) return;
      const show = forceState !== undefined ? Boolean(forceState) : (card.style.display === 'none' || !card.style.display);
      card.style.display = show ? 'block' : 'none';
      if (show) {
        const batches = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : ['RP-Trail'];
        const optsHtml = `<option value="">-- Select Batch --</option>` + batches.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
        const srcEl = document.getElementById('bulk-promote-source-batch');
        const tgtEl = document.getElementById('bulk-promote-target-batch');
        if (srcEl) srcEl.innerHTML = optsHtml;
        if (tgtEl) tgtEl.innerHTML = optsHtml;
        previewBulkStudentPromotionCount();
      }
    }
window.toggleBulkStudentPromotionWizard = toggleBulkStudentPromotionWizard;

export function previewBulkStudentPromotionCount() {
      const src = String(document.getElementById('bulk-promote-source-batch')?.value || '').trim().toLowerCase();
      const hint = document.getElementById('bulk-promote-preview-hint');
      if (!hint) return;
      if (!src) {
        hint.textContent = 'Select a source batch to preview eligible students.';
        return;
      }
      const users = Array.isArray(portalState.adminData?.users) ? portalState.adminData.users : [];
      const count = users.filter((u) => {
        const role = String(u.Role || u.role || 'user').toLowerCase();
        if (role === 'admin' || role === 'superadmin') return false;
        const bList = normalizeBatchList(u.Batch || u.batch || '').map((x) => x.toLowerCase());
        return bList.includes(src);
      }).length;
      hint.textContent = `📊 ${count} student account(s) currently enrolled in "${document.getElementById('bulk-promote-source-batch')?.value || ''}" will be promoted.`;
    }
window.previewBulkStudentPromotionCount = previewBulkStudentPromotionCount;

export async function executeBulkStudentPromotionWizard() {
      const sourceBatch = String(document.getElementById('bulk-promote-source-batch')?.value || '').trim();
      const targetBatch = String(document.getElementById('bulk-promote-target-batch')?.value || '').trim();
      const mode = String(document.getElementById('bulk-promote-mode')?.value || 'replace').trim();
      const newValidityDate = String(document.getElementById('bulk-promote-validity-date')?.value || '').trim();
      if (!sourceBatch || !targetBatch) return showToast('Please select both Source Batch and Target Batch.', 'warning');
      if (sourceBatch.toLowerCase() === targetBatch.toLowerCase()) return showToast('Source and Target batch must be different.', 'warning');
      const btn = document.getElementById('btn-run-bulk-promote');
      if (btn) btn.disabled = true;
      try {
        const res = await apiCall('bulkPromoteBatchUsers', { sourceBatch, targetBatch, mode, newValidityDate });
        if (res && res.success) {
          showToast(res.message || `✅ Promoted ${res.promotedCount || 0} student(s) to ${targetBatch}!`, 'success');
          toggleBulkStudentPromotionWizard(false);
          loadAdminData(true).then(() => renderAdminUsers());
        } else {
          showToast(res?.message || 'Could not complete bulk batch promotion.', 'error');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    }
window.executeBulkStudentPromotionWizard = executeBulkStudentPromotionWizard;

export function auditStaffBatchCompliance() {
  const box = document.getElementById('admin-staff-batch-audit-result');
  const allUsers = Array.isArray(portalState.adminData?.users) ? portalState.adminData.users : [];
  const feeLedger = Array.isArray(portalState.adminData?.feeLedger) ? portalState.adminData.feeLedger : (Array.isArray(portalState.globalData?.feeRecords) ? portalState.globalData.feeRecords : []);
  const approvedFeeUserIds = new Set(
    feeLedger
      .filter((r) => String(r?.Status || r?.status || '').toLowerCase().includes('approv'))
      .map((r) => String(r?.UserID || r?.userId || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const flagged = [];
  let totalStaff = 0;
  allUsers.forEach((u) => {
    const rLow = String(u?.Role || u?.role || '').toLowerCase().trim();
    const uid = String(u?.UserID || u?.userId || '').trim();
    const isMon = typeof getUserMonitorBatchesList === 'function' && getUserMonitorBatchesList(uid).length > 0;
    if (rLow !== 'admin' && !isMon) return;
    totalStaff += 1;
    const batches = typeof getUserAssignedBatchesList === 'function'
      ? getUserAssignedBatchesList(uid, u?.Batch || u?.batch)
      : [String(u?.Batch || u?.batch || 'RP-Trail')];
    const paidBatches = batches.filter((b) => {
      const bl = String(b || '').trim().toLowerCase();
      return bl && bl !== 'rp-trail' && bl !== 'rp-trial' && bl !== 'free' && bl !== 'all';
    });
    if (paidBatches.length > 0 && !approvedFeeUserIds.has(uid.toLowerCase())) {
      flagged.push({ uid, name: u?.Name || uid, role: rLow === 'admin' ? 'Admin' : 'Monitor', paidBatches });
    }
  });
  if (box) {
    box.style.display = 'block';
    if (flagged.length === 0) {
      box.style.background = 'rgba(16,185,129,0.08)';
      box.style.borderColor = 'rgba(16,185,129,0.35)';
      box.innerHTML = `<strong style="color:#047857;"><i class="fa-solid fa-circle-check"></i> All Clear:</strong> Checked ${totalStaff} staff account${totalStaff === 1 ? '' : 's'} — no Admin/Monitor holds an unpaid paid batch.`;
    } else {
      box.style.background = 'rgba(245,158,11,0.1)';
      box.style.borderColor = 'rgba(245,158,11,0.45)';
      const isSa = String(portalState.currentUser?.role || '').toLowerCase().trim() === 'superadmin';
      box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
          <strong style="color:#b45309;"><i class="fa-solid fa-triangle-exclamation"></i> ${flagged.length} staff account${flagged.length === 1 ? '' : 's'} hold paid batch(es) without an approved fee record:</strong>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-secondary" onclick="const m=document.getElementById('admin-filter-user-work-mode'); if(m){m.value='STAFF_PAID'; currentAdminUserPage=1; renderAdminUsers();}">Filter These Staff</button>
            ${isSa ? `<button type="button" class="btn btn-sm" style="background:#dc2626; color:#fff; border:none; font-weight:700;" onclick="revokeUnpaidStaffBatchesNow()">Revoke Unpaid Batches</button>` : ''}
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:3px;">
          ${flagged.map((f) => `<span>• <strong>${escapeHtml(f.name)}</strong> (${escapeHtml(f.role)}, ${escapeHtml(f.uid)}) — ${escapeHtml(f.paidBatches.join(', '))}</span>`).join('')}
        </div>`;
    }
  }
  if (typeof showToast === 'function') {
    showToast(flagged.length === 0
      ? `✅ Staff batch audit clean (${totalStaff} checked).`
      : `⚠️ Found ${flagged.length} staff with paid batch(es) & no approved fee record.`);
  }
}

export async function revokeUnpaidStaffBatchesNow() {
  if (!_requireSuperadminAction('revoke unpaid staff batches')) return;
  const ok = typeof window.rpConfirmAsync === 'function'
    ? await window.rpConfirmAsync('Reset all Admin/Monitor accounts holding paid batches without an approved fee record back to the free RP-Trail batch?', 'Revoke Unpaid Staff Batches')
    : true;
  if (!ok) return;
  const res = await apiCall('revokeUnpaidStaffBatches', {}, false);
  if (res && res.success) {
    if (typeof showToast === 'function') showToast(`✅ ${res.message || 'Done'}`);
    if (typeof loadAdminData === 'function') await loadAdminData(true);
    auditStaffBatchCompliance();
  } else if (typeof showToast === 'function') {
    showToast(`⚠️ ${res?.message || 'Could not revoke unpaid staff batches.'}`);
  }
}

let _lastFreeHostQuotaFetchAt = 0;
export function refreshFreeHostQuotaBar(forceLive = false) {
  const el = document.getElementById('admin-free-host-quota-summary');
  const verBadge = document.getElementById('admin-backend-version-badge');
  if (!el) return;
  const usersCount = Array.isArray(portalState.adminData?.users) ? portalState.adminData.users.length : 0;
  const logsCount = Array.isArray(portalState.adminData?.logs) ? portalState.adminData.logs.length : 0;
  const historyCount = Array.isArray(portalState.adminData?.testHistory) ? portalState.adminData.testHistory.length : 0;
  const matsCount = Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials.length : 0;
  el.innerHTML = `<i class="fa-solid fa-gauge-high" style="color:#059669;"></i> Free Hosting Sheet Load: <strong>${usersCount}</strong> users · <strong>${matsCount}</strong> materials · <strong>${logsCount}</strong> active logs · <strong>${historyCount}</strong> test records`;

  const shouldFetchLive = forceLive || (Date.now() - _lastFreeHostQuotaFetchAt > 60000);
  if (!shouldFetchLive || typeof apiCall !== 'function') return;
  const roleLow = String(portalState.currentUser?.role || '').toLowerCase().trim();
  if (roleLow !== 'admin' && roleLow !== 'superadmin') return;
  _lastFreeHostQuotaFetchAt = Date.now();
  apiCall('getFreeHostHealthAndQuota', {}, true).then((res) => {
    const mismatchBanner = document.getElementById('admin-schema-mismatch-banner');
    const mismatchText = document.getElementById('admin-schema-mismatch-text');
    const meterWrap = document.getElementById('admin-daily-email-quota-meter');
    const meterLabel = document.getElementById('admin-daily-email-quota-label');
    const meterPct = document.getElementById('admin-daily-email-quota-pct');
    const meterFill = document.getElementById('admin-daily-email-quota-fill');

    if (!res || !res.success) {
      if (verBadge) {
        verBadge.textContent = 'Update needed';
        verBadge.style.background = 'rgba(245,158,11,0.18)';
        verBadge.style.color = '#b45309';
      }
      if (mismatchBanner) mismatchBanner.style.display = 'flex';
      if (mismatchText) {
        mismatchText.innerHTML = `<i class="fa-solid fa-code-branch" style="color: #d97706; margin-right: 6px;"></i>Portal service needs updating to match this version.`;
      }
      return;
    }
    const mailRem = typeof res.mailRemainingQuota === 'number' && res.mailRemainingQuota >= 0 ? res.mailRemainingQuota : null;
    const mailLim = Number(res.emailDailyLimitHint) || (mailRem !== null && mailRem > 100 ? 1500 : 100);
    const mailStr = mailRem !== null ? ` · Email Quota: <strong>${mailRem}</strong>/~${mailLim} left` : '';
    const cellStr = typeof res.cellUsagePct === 'number' ? ` · Storage: <strong>${res.cellUsagePct}%</strong>` : '';
    const bkpStr = res.weeklyBackupTriggerActive
      ? ' · <span style="color:#047857;">Backup ✓</span>'
      : ' · <span style="color:#b45309;">Backup Trigger Off</span>';
    el.innerHTML = `<i class="fa-solid fa-gauge-high" style="color:#059669;"></i> <strong>${usersCount}</strong> users · <strong>${matsCount}</strong> mats · <strong>${logsCount}</strong> logs · <strong>${historyCount}</strong> tests${mailStr}${cellStr}${bkpStr}`;

    if (meterWrap && meterFill && meterLabel && meterPct && mailRem !== null) {
      const pctLeft = Math.min(100, Math.max(0, Math.round((mailRem / Math.max(1, mailLim)) * 100)));
      const qColor = pctLeft <= 15 ? '#dc2626' : (pctLeft <= 35 ? '#d97706' : '#059669');
      meterWrap.style.display = 'block';
      meterLabel.textContent = `Daily Email Quota: ${mailRem.toLocaleString('en-IN')} / ~${mailLim.toLocaleString('en-IN')} remaining (${mailLim >= 1000 ? 'Workspace tier' : 'Free Gmail tier'})`;
      meterPct.textContent = `${pctLeft}% left`;
      meterPct.style.color = qColor;
      meterFill.style.width = `${pctLeft}%`;
      meterFill.style.background = qColor;
    }

    const quotaAlert = evaluateEmailQuotaAlert(mailRem, 35, 60);
    const quotaWarnBanner = document.getElementById('admin-email-quota-warning-banner');
    const quotaWarnText = document.getElementById('admin-email-quota-warning-text');
    if (quotaWarnBanner) {
      quotaWarnBanner.style.display = quotaAlert.showBanner ? 'flex' : 'none';
      const isCrit = quotaAlert.level === 'critical';
      quotaWarnBanner.style.background = isCrit ? 'rgba(220,38,38,0.09)' : 'rgba(245,158,11,0.12)';
      quotaWarnBanner.style.borderColor = isCrit ? 'rgba(220,38,38,0.38)' : 'rgba(245,158,11,0.45)';
      quotaWarnBanner.style.borderLeftColor = isCrit ? '#dc2626' : '#d97706';
      if (quotaWarnText && quotaAlert.showBanner) {
        quotaWarnText.innerHTML = `<i class="fa-solid ${isCrit ? 'fa-triangle-exclamation' : 'fa-envelope'}" style="color:${isCrit ? '#dc2626' : '#d97706'}; margin-right:6px;"></i>${escapeHtml(quotaAlert.message)}`;
      }
    }

    const expectedVer = window.EXPECTED_BACKEND_SCHEMA_VERSION || '';
    const actualVer = String(res.backendSchemaVersion || '');
    const matched = Boolean(expectedVer && actualVer && actualVer === expectedVer);
    if (verBadge) {
      verBadge.textContent = matched ? `System: Up to date (${actualVer})` : `Update available (${actualVer || 'old'})`;
      verBadge.style.background = matched ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.18)';
      verBadge.style.color = matched ? '#047857' : '#b45309';
    }
    if (mismatchBanner) {
      mismatchBanner.style.display = (!matched && expectedVer) ? 'flex' : 'none';
      if (!matched && mismatchText) {
        mismatchText.innerHTML = `<i class="fa-solid fa-code-branch" style="color: #d97706; margin-right: 6px;"></i>System version mismatch: active <code>${escapeHtml(actualVer || 'old')}</code>, expected <code>${escapeHtml(expectedVer)}</code>. Please update the portal service.`;
      }
    }
  }).catch((err) => {
    console.warn('Could not refresh portal health status:', err);
    if (verBadge) {
      verBadge.textContent = 'Status unavailable';
      verBadge.style.background = 'rgba(239,68,68,0.12)';
      verBadge.style.color = '#b91c1c';
    }
  });
}

const ADMIN_JOB_PRESETS = {
  'content-uploader': {
    label: 'Content Uploader',
    subtabs: ['content'],
    uploadTypes: ['pdf', 'word', 'audio', 'pitman', 'typingtest', 'learningtyping', 'videocourse', 'cbttest', 'video', 'homework', 'announcement']
  },
  'outline-doubt': {
    label: 'Outline & Doubt Checker',
    subtabs: ['outline-replies', 'feedback-admin'],
    uploadTypes: []
  },
  'book-store': {
    label: 'Book Store & Dispatch',
    subtabs: ['books'],
    uploadTypes: []
  },
  'fee-verifier': {
    label: 'Fee Verifier',
    subtabs: ['fees'],
    uploadTypes: []
  },
  'live-test-mgr': {
    label: 'Live Test Manager',
    subtabs: ['livetests', 'evaluation'],
    uploadTypes: ['audio', 'typingtest', 'cbttest']
  },
  'attendance-hall': {
    label: 'Attendance & Student Activity Staff',
    subtabs: ['attendance-matrix'],
    uploadTypes: []
  }
};

export function applyAdminJobPreset(presetKey) {
  const preset = ADMIN_JOB_PRESETS[String(presetKey || '').trim()];
  if (!preset) return;
  const subSet = new Set(preset.subtabs.map((s) => s.toLowerCase()));
  document.querySelectorAll('#superadmin-permissions-modal .admin-perm-chk').forEach((chk) => {
    if (!chk.disabled) chk.checked = subSet.has(String(chk.value || '').trim().toLowerCase());
  });
  const typeSet = new Set((preset.uploadTypes || []).map((t) => normalizeUploadMaterialTypeKey(t)));
  document.querySelectorAll('#superadmin-permissions-modal .admin-upload-type-chk').forEach((chk) => {
    if (!chk.disabled) chk.checked = typeSet.has(normalizeUploadMaterialTypeKey(chk.value));
  });
  document.querySelectorAll('#superadmin-permissions-modal .admin-job-preset-btn').forEach((btn) => {
    const active = btn.getAttribute('data-preset') === presetKey;
    btn.style.background = active ? 'var(--primary)' : '';
    btn.style.color = active ? '#fff' : '';
    btn.style.borderColor = active ? 'var(--primary)' : '';
  });
  if (typeof showToast === 'function') {
    showToast(`Applied "${preset.label}" preset (${preset.subtabs.length} admin tab${preset.subtabs.length === 1 ? '' : 's'}). Review & save.`);
  }
}

function resolveCurrentStaffJobTag() {
  const u = portalState?.currentUser;
  if (!u) return 'General Shift';
  const roleLow = String(u.role || u.Role || '').toLowerCase().trim();
  if (roleLow === 'superadmin') return 'Superadmin (Owner)';
  if (roleLow === 'monitor' || roleLow === 'batch_monitor') return 'Batch Monitor';
  const rawPerms = String(u.adminPermissions || u.AdminPermissions || '').trim();
  if (!rawPerms || rawPerms.toUpperCase() === 'ALL') return 'Full Operations Admin';
  const permSet = new Set(rawPerms.split(/[,;|]+/).map((s) => s.trim().toLowerCase()).filter(Boolean));
  for (const preset of Object.values(ADMIN_JOB_PRESETS)) {
    if (preset.subtabs.length === permSet.size && preset.subtabs.every((s) => permSet.has(s))) {
      return preset.label;
    }
  }
  return Array.from(permSet).slice(0, 2).join(' + ') || 'Staff Duty';
}

function formatShiftMinutes(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

let _staffShiftsLoadedAt = 0;
let _lastStaffShiftLogs = [];

function syncStaffShiftWorkModeSelect(selectEl) {
  if (!selectEl) return;
  selectEl.value = 'WFH';
  selectEl.title = 'Online / Work From Home';
}

export async function openMyStaffShiftModal() {
  const modal = document.getElementById('staff-my-shift-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  const tagEl = document.getElementById('my-shift-tag');
  if (tagEl && !tagEl.value.trim()) tagEl.value = resolveCurrentStaffJobTag();
  syncStaffShiftWorkModeSelect(document.getElementById('my-shift-mode'));
  await loadStaffAttendanceLogs(true);
}

export function closeMyStaffShiftModal() {
  const modal = document.getElementById('staff-my-shift-modal');
  if (modal) modal.style.display = 'none';
}

export async function resolveOverdueStaffShift(logId, staffName = '') {
  if (!_requireSuperadminAction('resolve overdue staff shifts')) return null;
  const cleanId = String(logId || '').trim();
  if (!cleanId) return null;
  try {
    const res = await apiCall('resolveOverdueStaffShift', { logId: cleanId, durationMinutes: 480 }, true);
    if (res && res.success) {
      if (typeof showToast === 'function') showToast(res.message || `Resolved overdue shift for ${staffName || cleanId}.`, 'success');
      await loadStaffAttendanceLogs(true);
    } else {
      if (typeof showToast === 'function') showToast(res?.message || 'Could not resolve overdue shift.', 'error');
    }
    return res;
  } catch (_err) {
    if (typeof showToast === 'function') showToast('Network error resolving overdue shift.', 'error');
    return null;
  }
}

export async function loadStaffAttendanceLogs(force = false) {
  const box = document.getElementById('staff-shift-logs-container');
  const summaryBox = document.getElementById('staff-shift-monthly-summary');
  const activeBanner = document.getElementById('staff-shift-active-banner');
  const myBanner = document.getElementById('my-shift-active-banner');
  const btnIn = document.getElementById('btn-staff-checkin');
  const btnOut = document.getElementById('btn-staff-checkout');
  const myBtnIn = document.getElementById('btn-my-shift-checkin');
  const myBtnOut = document.getElementById('btn-my-shift-checkout');
  const panelTagEl = document.getElementById('staff-shift-tag');
  const myTagEl = document.getElementById('my-shift-tag');
  const defaultJobTag = resolveCurrentStaffJobTag();
  if (panelTagEl && !panelTagEl.value.trim()) panelTagEl.value = defaultJobTag;
  if (myTagEl && !myTagEl.value.trim()) myTagEl.value = defaultJobTag;
  syncStaffShiftWorkModeSelect(document.getElementById('staff-shift-mode'));
  syncStaffShiftWorkModeSelect(document.getElementById('my-shift-mode'));

  if (typeof apiCall !== 'function') return;
  if (!force && box && Date.now() - _staffShiftsLoadedAt < 25000 && box.dataset.loaded === '1') return;
  _staffShiftsLoadedAt = Date.now();
  if (box) box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:10px; text-align:center;"><i class="fa-solid fa-spinner fa-spin"></i> Loading shift log…</div>`;
  try {
    const res = await apiCall('getStaffAttendanceLogs', { limit: 60 }, true);
    if (!res || !res.success) {
      if (box) box.innerHTML = `<div style="font-size:12px; color:#b45309; padding:10px; text-align:center;">${escapeHtml(res?.message || 'Unable to load staff shifts right now.')}</div>`;
      return;
    }
    if (box) box.dataset.loaded = '1';
    const act = res.myActiveShift;
    const isActOverdue = Boolean(act && (act.isOverdue || (act.elapsedMinutes && act.elapsedMinutes > 720)));
    const activeMsg = act
      ? `Active Shift: ${act.workMode} (${act.shiftTag || defaultJobTag}) since ${new Date(act.checkInAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}${isActOverdue ? ' — Over 12h (forgot check-out?)' : ''}`
      : '';
    [activeBanner, myBanner].forEach((b) => {
      if (!b) return;
      if (act) {
        b.style.display = 'block';
        b.style.background = isActOverdue ? 'rgba(245,158,11,0.14)' : 'rgba(16,185,129,0.12)';
        b.style.border = isActOverdue ? '1px solid rgba(245,158,11,0.45)' : '1px solid rgba(16,185,129,0.35)';
        b.style.color = isActOverdue ? '#b45309' : '#047857';
        b.textContent = activeMsg;
      } else {
        b.style.display = 'none';
      }
    });
    if (btnIn) btnIn.disabled = Boolean(act);
    if (btnOut) btnOut.disabled = !act;
    if (myBtnIn) myBtnIn.disabled = Boolean(act);
    if (myBtnOut) myBtnOut.disabled = !act;

    const logs = Array.isArray(res.logs) ? res.logs : [];
    _lastStaffShiftLogs = logs;

    if (summaryBox) {
      const summary = Array.isArray(res.monthlySummary) ? res.monthlySummary : [];
      if (summary.length > 0 && res.isManager) {
        summaryBox.style.display = 'block';
        summaryBox.innerHTML = `<div style="font-size:11px; font-weight:800; color:var(--secondary); margin-bottom:6px;"><i class="fa-solid fa-calendar-check" style="color:#2563eb;"></i> Monthly Hours Summary (${escapeHtml(res.month || 'Current Month')})</div>
        <div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:11px; font-variant-numeric:tabular-nums;">
          <thead><tr style="text-align:left; border-bottom:1px solid var(--border); color:var(--text-muted);">
            <th style="padding:4px 6px;">Staff</th><th style="padding:4px 6px; text-align:right;">WFH Hours</th><th style="padding:4px 6px; text-align:right;">Total</th><th style="padding:4px 6px; text-align:right;">Shifts</th>
          </tr></thead>
          <tbody>${summary.map((s) => `<tr style="border-bottom:1px solid var(--border);">
            <td style="padding:4px 6px; font-weight:700;">${escapeHtml(s.name || s.userId)}${s.overdueCount ? ` <span style="color:#b45309; font-size:10px;" title="Open shift older than 12h">⚠ ${s.overdueCount}</span>` : ''}</td>
            <td style="padding:4px 6px; text-align:right;">${formatShiftMinutes(s.wfhMinutes ?? s.onlineMinutes ?? s.totalMinutes ?? 0)}</td>
            <td style="padding:4px 6px; text-align:right; font-weight:800; color:#047857;">${formatShiftMinutes(s.totalMinutes)}</td>
            <td style="padding:4px 6px; text-align:right;">${Number(s.shiftsCount || 0)}</td>
          </tr>`).join('')}</tbody>
        </table></div>`;
      } else {
        summaryBox.style.display = 'none';
      }
    }

    if (!box) return;
    if (logs.length === 0) {
      box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:12px; text-align:center;">No staff shifts logged yet. Use Check In to record your shift.</div>`;
      return;
    }
    const canResolveOverdue = String(portalState?.currentUser?.role || portalState?.currentUser?.Role || '').toLowerCase().trim() === 'superadmin';
    box.innerHTML = `<div style="overflow-x:auto; width:100%;"><table style="width:100%; border-collapse:collapse; font-size:11.5px; font-variant-numeric:tabular-nums; min-width:460px;">
      <thead><tr style="background:var(--background); text-align:left; border-bottom:1px solid var(--border);">
        <th style="padding:6px 8px;">Staff</th><th style="padding:6px 8px;">Mode</th><th style="padding:6px 8px;">Job / Shift</th><th style="padding:6px 8px;">In / Out</th><th style="padding:6px 8px;">Dur</th>
      </tr></thead>
      <tbody>${logs.map((l) => {
        const inTime = l.checkInAt ? new Date(l.checkInAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—';
        const overdueFlag = Boolean(l.isOverdue || (l.status === 'CHECKED_IN' && l.elapsedMinutes > 720));
        const resolveBtnHtml = (overdueFlag && canResolveOverdue && l.logId)
          ? ` <button type="button" class="btn btn-sm" style="padding:1px 6px; font-size:10px; background:#f59e0b; color:#fff; border:none; border-radius:5px; margin-left:4px;" onclick="resolveOverdueStaffShift('${escapeJsSingleQuoteArg(l.logId)}', '${escapeJsSingleQuoteArg(l.name || l.userId)}')">Resolve</button>`
          : '';
        const isAutoClosed = String(l.status || '').toUpperCase() === 'AUTO_CLOSED';
        const outTime = l.checkOutAt
          ? `${new Date(l.checkOutAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}${isAutoClosed ? ' <span style="font-size:10px; color:#b45309; font-weight:800;">(Auto)</span>' : ''}`
          : overdueFlag
            ? `<span style="color:#b45309; font-weight:800;">&gt;12h (forgot check-out?)</span>${resolveBtnHtml}`
            : '<span style="color:#059669; font-weight:800;">Active</span>';
        const modeLabel = normalizeStaffWorkMode(l.workMode) || 'WFH';
        const autoSummary = l.autoOutput && l.autoOutput.summary ? `<br><small style="color:#0284c7; font-weight:700;"><i class="fa-solid fa-bolt"></i> ${escapeHtml(l.autoOutput.summary)}</small>` : '';
        return `<tr style="border-bottom:1px solid var(--border);${overdueFlag ? ' background:rgba(245,158,11,0.06);' : ''}">
          <td style="padding:6px 8px;"><strong>${escapeHtml(l.name || l.userId)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(l.date)}</small></td>
          <td style="padding:6px 8px; font-weight:700;">${escapeHtml(modeLabel)}</td>
          <td style="padding:6px 8px;">${escapeHtml(l.shiftTag || '—')}${l.notes ? `<br><small style="color:var(--text-muted);">${escapeHtml(l.notes)}</small>` : ''}${autoSummary}</td>
          <td style="padding:6px 8px;">${inTime} → ${outTime}</td>
          <td style="padding:6px 8px;">${l.durationMinutes ? formatShiftMinutes(l.durationMinutes) : '—'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
  } catch (_err) {
    if (box) box.innerHTML = `<div style="font-size:12px; color:#dc2626; padding:10px; text-align:center;">Network error loading staff shifts.</div>`;
  }
}

export function exportStaffAttendanceCsv() {
  if (!_lastStaffShiftLogs.length) {
    if (typeof showToast === 'function') showToast('Load staff shift logs first before exporting.');
    return;
  }
  const safeCell = (v) => {
    const s = String(v ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const header = ['Date', 'UserID', 'Name', 'Role', 'WorkMode', 'JobOrShiftTag', 'CheckInAt', 'CheckOutAt', 'DurationMinutes', 'Status', 'Overdue', 'AutoOutput', 'Notes'];
  const rows = [header.join(',')];
  _lastStaffShiftLogs.forEach((l) => {
    rows.push([
      l.date, l.userId, l.name, l.role, normalizeStaffWorkMode(l.workMode) || 'WFH', l.shiftTag,
      l.checkInAt, l.checkOutAt, l.durationMinutes, l.status, l.isOverdue ? 'YES' : 'NO', (l.autoOutput && l.autoOutput.summary) || '', l.notes
    ].map(safeCell).join(','));
  });
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const todayStr = typeof getLocalDateString === 'function' ? getLocalDateString() : new Date().toISOString().slice(0, 10);
  a.download = `staff-shifts-${todayStr}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function submitStaffShiftAction(shiftAction = 'checkin', source = 'panel') {
  const prefix = source === 'my' ? 'my-shift' : 'staff-shift';
  const modeEl = document.getElementById(`${prefix}-mode`);
  const workMode = normalizeStaffWorkMode(modeEl?.value || 'WFH') || 'WFH';
  const shiftTag = (document.getElementById(`${prefix}-tag`)?.value || resolveCurrentStaffJobTag()).trim();
  const notesEl = document.getElementById(`${prefix}-notes`);
  const notes = (notesEl?.value || '').trim();

  if (shiftAction === 'checkout' && notes.length < 3) {
    if (notesEl) notesEl.focus();
    if (typeof showToast === 'function') showToast('Enter a brief Daily Work Summary / Output before checking out.', 'error');
    return;
  }

  try {
    const res = await apiCall('staffCheckInOut', { shiftAction, workMode, shiftTag, notes }, true);
    if (res && res.success) {
      if (typeof showToast === 'function') showToast(res.message || 'Shift updated.');
      if (notesEl) notesEl.value = '';
      await loadStaffAttendanceLogs(true);
    } else {
      if (typeof showToast === 'function') showToast(res?.message || 'Could not update shift.', 'error');
    }
  } catch (_err) {
    if (typeof showToast === 'function') showToast('Network error saving shift.');
  }
}

export async function checkDeployedBackendUrl() {
  const out = document.getElementById('admin-backend-url-check-result');
  const verBadge = document.getElementById('admin-backend-version-badge');
  const originStr = typeof location !== 'undefined' ? location.origin : '';
  const isStatic = typeof isKnownStaticHost === 'function' && isKnownStaticHost();
  const modeLabel = isStatic ? 'Direct Cloud Mode' : 'Standard Portal Mode';
  if (out) {
    out.style.display = 'block';
    out.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking live connection &amp; portal readiness…`;
  }
  const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  let manifestOk = false;
  let manifestNote = 'missing';
  let fallback404Ok = false;
  let fallback404Note = 'missing';
  try {
    const [mRes, fRes] = await Promise.all([
      fetch('./manifest.json', { cache: 'no-store' }),
      fetch('./404.html', { cache: 'no-store' }),
    ]);
    if (mRes && mRes.ok) {
      manifestOk = true;
      manifestNote = 'OK (200)';
    } else {
      manifestNote = `HTTP ${mRes?.status || 'err'}`;
    }
    if (fRes && fRes.ok) {
      fallback404Ok = true;
      fallback404Note = 'OK (200)';
    } else {
      fallback404Note = `HTTP ${fRes?.status || 'err'}`;
    }
  } catch (_mErr) {
    manifestNote = 'unreachable';
    fallback404Note = 'unreachable';
  }
  try {
    const res = await apiCall('getPublicStats', { forceFresh: true }, true);
    const ms = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
    const expectedVer = window.EXPECTED_BACKEND_SCHEMA_VERSION || '';
    const actualVer = String(res?.backendSchemaVersion || '');
    const matched = Boolean(expectedVer && actualVer && actualVer === expectedVer);
    if (verBadge) {
      verBadge.textContent = matched ? `System: Up to date (${actualVer})` : `Update available (${actualVer || 'old'})`;
      verBadge.style.background = matched ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.18)';
      verBadge.style.color = matched ? '#047857' : '#b45309';
    }
    const mismatchBanner = document.getElementById('admin-schema-mismatch-banner');
    if (mismatchBanner) mismatchBanner.style.display = (!matched && expectedVer) ? 'flex' : 'none';
    const readyLine = ` · Origin: <code>${escapeHtml(originStr || 'n/a')}</code> · manifest.json: <strong style="color:${manifestOk ? '#047857' : '#b45309'};">${escapeHtml(manifestNote)}</strong> · 404.html: <strong style="color:${fallback404Ok ? '#047857' : '#b45309'};">${escapeHtml(fallback404Note)}</strong>`;
    if (out) {
      if (res && res.success) {
        out.innerHTML = `<span style="color:${matched ? '#047857' : '#b45309'}; font-weight:700;">${matched ? '✅ Connected & Synced' : '⚠️ Connected — Update Available'}</span> · <strong>${ms} ms</strong> · Mode: ${escapeHtml(modeLabel)} · Version: <strong>${escapeHtml(actualVer || 'unversioned')}</strong> (expected <code>${escapeHtml(expectedVer)}</code>)${readyLine}`;
      } else {
        out.innerHTML = `<span style="color:#dc2626; font-weight:700;">❌ Connection Error (${ms} ms):</span> ${escapeHtml(res?.message || 'Unexpected response')}${readyLine}`;
      }
    }
  } catch (err) {
    const ms = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
    if (out) {
      out.innerHTML = `<span style="color:#dc2626; font-weight:700;">❌ Connection Failed (${ms} ms):</span> ${escapeHtml(err?.message || 'Network error')} · Please check your internet connection and try again.`;
    }
  }
}

if (typeof window !== 'undefined') {
  window.auditStaffBatchCompliance = auditStaffBatchCompliance;
  window.revokeUnpaidStaffBatchesNow = revokeUnpaidStaffBatchesNow;
  window.refreshFreeHostQuotaBar = refreshFreeHostQuotaBar;
  window.checkDeployedBackendUrl = checkDeployedBackendUrl;
  window.loadStaffAttendanceLogs = loadStaffAttendanceLogs;
  window.submitStaffShiftAction = submitStaffShiftAction;
  window.openMyStaffShiftModal = openMyStaffShiftModal;
  window.closeMyStaffShiftModal = closeMyStaffShiftModal;
  window.exportStaffAttendanceCsv = exportStaffAttendanceCsv;
  window.applyAdminJobPreset = applyAdminJobPreset;
}

function _resolveFeedbackTicketStudentBatch(ticket) {
  if (!ticket || typeof ticket !== 'object') return '';
  const direct = String(ticket.Batch || ticket.batch || ticket.StudentBatch || ticket.studentBatch || '').trim();
  if (direct && direct !== '-') return direct;
  const users = Array.isArray(portalState.adminData?.users) ? portalState.adminData.users : [];
  const tUid = String(ticket.UserID || ticket.userId || '').trim().toLowerCase();
  const tEmail = String(ticket.Email || ticket.email || ticket.UserEmail || '').trim().toLowerCase();
  const tName = String(ticket.UserName || ticket.userName || ticket.user || '').trim().toLowerCase();
  const matched = users.find((u) => {
    const uId = String(u.UserID || u.userId || '').trim().toLowerCase();
    const uEm = String(u.Email || u.email || '').trim().toLowerCase();
    const uNm = String(u.Name || u.name || '').trim().toLowerCase();
    return (tUid && uId === tUid) || (tEmail && uEm === tEmail) || (tName && uNm === tName);
  });
  return matched ? String(matched.Batch || matched.batch || 'RP-Trail').trim() : '';
}

function getBatchScopedAdminFeedbackList(rawFeedback) {
  if (!Array.isArray(rawFeedback)) return [];
  const scope = getRestrictedAdminBatchScope(portalState.currentUser);
  if (!scope.isRestricted) return [...rawFeedback];
  return rawFeedback.filter((ticket) => {
    const ticketBatch = _resolveFeedbackTicketStudentBatch(ticket);
    return isBatchAllowedForRestrictedAdmin(scope, ticketBatch);
  });
}

export function getFilteredAdminFeedbackList() {
  const rawFeedback = portalState.adminData ? (portalState.adminData.feedback || portalState.adminData.feedbackList || []) : [];
  if (!Array.isArray(rawFeedback)) return [];

  let feedbackList = getBatchScopedAdminFeedbackList(rawFeedback);
  const searchInput = document.getElementById('admin-search-feedback');
  const statusFilterSelect = document.getElementById('admin-filter-feedback-status');
  const catFilterSelect = document.getElementById('admin-filter-feedback-category');

  const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
  const statusFilter = statusFilterSelect ? statusFilterSelect.value : 'ALL';
  const catFilter = catFilterSelect ? catFilterSelect.value : 'ALL';

  if (search) {
    feedbackList = feedbackList.filter(f => {
      const user = String(f.UserName || f.userName || f.user || '').toLowerCase();
      const msg = String(f.Message || f.message || '').toLowerCase();
      const cat = String(f.Category || f.category || '').toLowerCase();
      const id = String(f.ID || f.id || '').toLowerCase();
      const dispId = formatSupportTicketId(f.ID || f.id, f.SubmittedDate || f.submittedDate).toLowerCase();
      return user.includes(search) || msg.includes(search) || cat.includes(search) || id.includes(search) || dispId.includes(search);
    });
  }

  if (catFilter !== 'ALL') {
    const FEEDBACK_CATEGORY_GROUPS = [
      ['need help regarding site', 'bug', 'technical', 'ui', 'error', 'issue'],
      ['general query', 'general', 'doubt', 'feedback', 'suggestion', 'other'],
      ['course / dictation material request', 'content', 'material', 'course', 'dictation', 'audio', 'video', 'pdf'],
      ['exam / evaluation rule query', 'exam', 'evaluation', 'rule', 'cbt', 'typing', 'live']
    ];
    const filterLow = catFilter.toLowerCase().trim();
    const matchedGroup = FEEDBACK_CATEGORY_GROUPS.find(grp => grp.some(tok => filterLow === tok || filterLow.includes(tok)));
    feedbackList = feedbackList.filter(f => {
      const catLow = String(f.Category || f.category || '').toLowerCase().trim();
      if (!catLow) return false;
      if (catLow === filterLow || catLow.includes(filterLow) || filterLow.includes(catLow)) return true;
      return Boolean(matchedGroup && matchedGroup.some(tok => catLow === tok || catLow.includes(tok)));
    });
  }

  if (statusFilter === 'replied') {
    feedbackList = feedbackList.filter(f => {
      const st = normalizeTicketStatus(f.TicketStatus || f.ticketStatus, Boolean(f.AdminResponse && String(f.AdminResponse).trim() !== '' && String(f.AdminResponse).trim() !== '-'));
      return st === 'Resolved';
    });
  } else if (statusFilter === 'in_progress') {
    feedbackList = feedbackList.filter(f => {
      const st = normalizeTicketStatus(f.TicketStatus || f.ticketStatus, Boolean(f.AdminResponse && String(f.AdminResponse).trim() !== '' && String(f.AdminResponse).trim() !== '-'));
      return st === 'In Progress';
    });
  } else if (statusFilter === 'pending') {
    feedbackList = feedbackList.filter(f => {
      const st = normalizeTicketStatus(f.TicketStatus || f.ticketStatus, Boolean(f.AdminResponse && String(f.AdminResponse).trim() !== '' && String(f.AdminResponse).trim() !== '-'));
      return st === 'Open';
    });
  }

  return feedbackList;
}

export function renderAdminFeedback() {
  const tbody = document.getElementById('admin-feedback-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const rawFeedbackAll = portalState.adminData ? (portalState.adminData.feedback || portalState.adminData.feedbackList || []) : [];
  const rawFeedback = getBatchScopedAdminFeedbackList(rawFeedbackAll);
  const adminBatchScope = getRestrictedAdminBatchScope(portalState.currentUser);
  const totalAll = Array.isArray(rawFeedback) ? rawFeedback.length : 0;
  const repliedAll = Array.isArray(rawFeedback)
    ? rawFeedback.filter(f => {
        const r = f.AdminResponse || f.adminResponse || f.response;
        const hasR = Boolean(r && String(r).trim() !== '' && String(r).trim() !== '-');
        return normalizeTicketStatus(f.TicketStatus || f.ticketStatus, hasR) === 'Resolved';
      }).length
    : 0;
  const pendingAll = Math.max(0, totalAll - repliedAll);
  const resRateText = totalAll > 0 ? `${Math.round((repliedAll / totalAll) * 100)}%` : '—';

  const kpiTotal = document.getElementById('adm-fb-kpi-total');
  const kpiPending = document.getElementById('adm-fb-kpi-pending');
  const kpiReplied = document.getElementById('adm-fb-kpi-replied');
  const kpiRate = document.getElementById('adm-fb-kpi-rate');
  if (kpiTotal) kpiTotal.innerText = String(totalAll);
  if (kpiPending) kpiPending.innerText = String(pendingAll);
  if (kpiReplied) kpiReplied.innerText = String(repliedAll);
  if (kpiRate) kpiRate.innerText = resRateText;

  const exportFbBtn = document.getElementById('admin-feedback-export-csv-btn');
  if (exportFbBtn) exportFbBtn.disabled = totalAll === 0;
  const pageIndicator = document.getElementById('admin-feedback-page-indicator');
  const syncFbPagerDisabled = (curPage, totPages, count) => {
    if (!pageIndicator) return;
    const wrap = pageIndicator.parentElement;
    if (!wrap) return;
    wrap.querySelectorAll('button').forEach((b) => {
      const t = (b.textContent || '').toLowerCase();
      if (t.includes('prev')) b.disabled = curPage <= 1 || count === 0;
      if (t.includes('next')) b.disabled = curPage >= totPages || count === 0;
    });
  };

  if (totalAll === 0) {
    if (pageIndicator) pageIndicator.innerText = 'Page 1 of 1 (0 tickets)';
    syncFbPagerDisabled(1, 1, 0);
    const scopeHint = adminBatchScope.isRestricted && adminBatchScope.allowedBatches.length > 0
      ? ` for your allowed batch${adminBatchScope.allowedBatches.length > 1 ? 'es' : ''} (${escapeHtml(adminBatchScope.allowedBatches.join(', '))})`
      : '';
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 24px; color: var(--text-muted);">No student feedback or support tickets submitted yet${scopeHint}.</td></tr>`;
    return;
  }

  const feedbackList = getFilteredAdminFeedbackList();
  const ADMIN_FEEDBACK_PER_PAGE = 30;
  const totalPages = Math.ceil(feedbackList.length / ADMIN_FEEDBACK_PER_PAGE) || 1;
  
  if (typeof portalState.currentAdminFeedbackPage === 'undefined') portalState.currentAdminFeedbackPage = 1;
  if (portalState.currentAdminFeedbackPage > totalPages) portalState.currentAdminFeedbackPage = totalPages;
  if (portalState.currentAdminFeedbackPage < 1) portalState.currentAdminFeedbackPage = 1;

  const startIndex = (portalState.currentAdminFeedbackPage - 1) * ADMIN_FEEDBACK_PER_PAGE;
  const paginatedFeedback = feedbackList.slice(startIndex, startIndex + ADMIN_FEEDBACK_PER_PAGE);

  if (pageIndicator) {
    pageIndicator.innerText = `Page ${portalState.currentAdminFeedbackPage} of ${totalPages} (${feedbackList.length} matching tickets)`;
  }
  syncFbPagerDisabled(portalState.currentAdminFeedbackPage, totalPages, feedbackList.length);

  if (paginatedFeedback.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 20px; color: var(--text-muted);">No support tickets match your active filters.</td></tr>`;
    return;
  }

  const fbFrag = document.createDocumentFragment();
  paginatedFeedback.forEach(f => {
    const feedbackId = String(f.ID || f.id || '');
    const userName = String(f.UserName || f.userName || f.user || 'Student');
    const category = String(f.Category || f.category || 'General');
    const message = String(f.Message || f.message || '');
    const rawDate = f.SubmittedDate || f.submittedDate || f.date;
    
    let formattedDate = '-';
    if (rawDate) {
      try {
        formattedDate = new Date(rawDate).toLocaleDateString();
      } catch (e) {
        formattedDate = String(rawDate).split('T')[0];
      }
    }

    const rawResp = f.AdminResponse || f.adminResponse || f.response || '';
    const adminResponse = (String(rawResp).trim() !== '-' && String(rawResp).trim() !== '') ? String(rawResp).trim() : '';
    const sla = computeSupportTicketSla({
      id: feedbackId,
      submittedDate: rawDate,
      status: f.TicketStatus || f.ticketStatus,
      adminResponse,
      priority: category
    });
    const rawAttachUrl = String(f.AttachmentUrl || f.attachmentUrl || '').trim();
    const safeAttachUrl = (rawAttachUrl && rawAttachUrl !== '-' && typeof rpSanitizeUrl === 'function') ? rpSanitizeUrl(rawAttachUrl, { allowDataImage: true }) : ((rawAttachUrl && rawAttachUrl !== '-' && /^(https?:\/\/|data:image\/)/i.test(rawAttachUrl)) ? rawAttachUrl : '');
    const attachName = String(f.AttachmentName || f.attachmentName || 'Attachment').trim();
    const safeIdJs = escapeHtml(feedbackId.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));

    const tr = document.createElement('tr');
    const fbUid = String(f.UserID || f.userId || '').trim().toLowerCase();
    const fbEmail = String(f.Email || f.email || f.UserEmail || '').trim().toLowerCase();
    const fbUsers = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
    const fbUserMatch = fbUsers.find((u) => {
      const uid = String(u.UserID || u.userId || '').trim().toLowerCase();
      const em = String(u.Email || u.email || '').trim().toLowerCase();
      return (fbUid && uid && uid === fbUid) || (fbEmail && em && em === fbEmail);
    });
    const fbPhone = String(f.Mobile || f.Phone || f.UserMobile || fbUserMatch?.Mobile || fbUserMatch?.mobile || fbUserMatch?.Phone || '').trim();
    if (fbPhone) tr.dataset.rpPhone = fbPhone;
    tr.dataset.rpName = userName;
    tr.style.borderBottom = '1px solid var(--border)';
    tr.innerHTML = `
      <td class="mono-num" style="padding:10px; font-weight:700; color:var(--secondary);">
        <code>${escapeHtml(sla.ticketId)}</code>
        <div style="margin-top:4px; font-size:10px; font-weight:800; color:${sla.slaColor};">${escapeHtml(sla.slaLabel)}</div>
      </td>
      <td style="padding:10px; font-weight:700; color:var(--secondary);">${escapeHtml(userName)}</td>
      <td style="padding:10px;"><span class="subtab-badge">${escapeHtml(category)}</span></td>
      <td style="padding:10px; max-width:320px; line-height:1.45;">
        <div>${escapeHtml(message)}</div>
        ${safeAttachUrl
          ? (safeAttachUrl.startsWith('data:image/')
              ? `<div style="margin-top:6px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;"><img src="${escapeHtml(safeAttachUrl)}" alt="${escapeHtml(attachName !== '-' ? attachName : 'Attachment')}" style="width:44px; height:44px; object-fit:cover; border-radius:6px; border:1px solid var(--border); cursor:pointer;" onclick="if(typeof window.openShorthandPadLightbox==='function') window.openShorthandPadLightbox(this.src, '${escapeJsSingleQuoteArg(attachName !== '-' ? attachName : 'Feedback Attachment')}');"><button type="button" class="rp-inline-link-btn" style="font-size:11.5px; font-weight:700;" onclick="const img=this.previousElementSibling; if(img && typeof window.openShorthandPadLightbox==='function') window.openShorthandPadLightbox(img.src, '${escapeJsSingleQuoteArg(attachName !== '-' ? attachName : 'Feedback Attachment')}');"><i class="fa-solid fa-image"></i> ${escapeHtml(attachName !== '-' ? attachName : 'Preview Image')}</button></div>`
              : `<div style="margin-top:6px;"><a href="${escapeHtml(safeAttachUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; color:var(--primary); text-decoration:none;"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(attachName !== '-' ? attachName : 'View Attachment')}</a></div>`)
          : ''}
      </td>
      <td class="mono-num" style="padding:10px; font-size:11.5px; color:var(--text-muted);">${escapeHtml(formattedDate)}</td>
      <td style="padding:10px; max-width:260px;">
        <div style="margin-bottom:4px; font-size:10.5px; font-weight:800; color:${sla.status === 'Resolved' ? '#059669' : (sla.status === 'In Progress' ? '#2563eb' : '#d97706')};">
          ● ${escapeHtml(sla.status)}
        </div>
        ${adminResponse
          ? `<div style="background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); color:#059669; padding:6px 10px; border-radius:8px; font-size:11.5px; font-weight:700;"><i class="fa-solid fa-circle-check"></i> ${escapeHtml(adminResponse)}</div>`
          : `<span style="display:inline-flex; align-items:center; gap:5px; color:#d97706; font-size:11.5px; font-weight:700;"><i class="fa-solid fa-clock"></i> Open / Pending Reply</span>`
        }
      </td>
      <td style="padding:10px;">
        <button type="button" class="btn btn-sm ${adminResponse ? 'btn-secondary' : 'btn-primary'}" onclick="promptAdminReply('${safeIdJs}')">
          <i class="fa-solid fa-reply"></i> ${adminResponse ? 'Edit Reply' : 'Reply'}
        </button>
      </td>
    `;
    fbFrag.appendChild(tr);
  });
  tbody.appendChild(fbFrag);
  if (typeof window.__rpReapplyAdminPiiMask === 'function') window.__rpReapplyAdminPiiMask();
  if (typeof window.__rpSyncAdminEnhancements === 'function') window.__rpSyncAdminEnhancements();
}

export function paginateAdminFeedback(direction) {
      const feedbackList = getFilteredAdminFeedbackList();
      const ADMIN_FEEDBACK_PER_PAGE = 30;
      const totalPages = Math.ceil(feedbackList.length / ADMIN_FEEDBACK_PER_PAGE) || 1;

      if (typeof portalState.currentAdminFeedbackPage === 'undefined') portalState.currentAdminFeedbackPage = 1;

      if (direction === 1 && portalState.currentAdminFeedbackPage < totalPages) {
        portalState.currentAdminFeedbackPage++;
      } else if (direction === -1 && portalState.currentAdminFeedbackPage > 1) {
        portalState.currentAdminFeedbackPage--;
      }
      renderAdminFeedback();
    }

export function applyAdminFeedbackCannedReply(presetId) {
      const found = CANNED_SUPPORT_REPLIES.find(c => c.id === presetId);
      if (!found) return;
      const inputEl = document.getElementById('adm-fb-reply-textarea') || document.getElementById('admin-feedback-reply-input');
      const statusEl = document.getElementById('adm-fb-reply-status');
      if (inputEl) {
        inputEl.value = found.text;
        inputEl.focus();
      }
      if (statusEl && found.recommendedStatus) {
        statusEl.value = found.recommendedStatus;
      }
    }
if (typeof window !== 'undefined') window.applyAdminFeedbackCannedReply = applyAdminFeedbackCannedReply;

export function promptAdminReply(feedbackId) {
      const rawFeedback = portalState.adminData ? (portalState.adminData.feedback || portalState.adminData.feedbackList || []) : [];
      const scopedFeedback = getBatchScopedAdminFeedbackList(rawFeedback);
      const item = Array.isArray(scopedFeedback) ? scopedFeedback.find(f => String(f.ID || f.id) === String(feedbackId)) : null;
      const scope = getRestrictedAdminBatchScope(portalState.currentUser);
      if (scope.isRestricted && !item) {
        showToast('🔒 Restricted: You can only view and reply to Help Desk tickets from your allowed batch(es).');
        return;
      }
      const drawer = document.getElementById('admin-feedback-reply-drawer');
      const targetIdEl = document.getElementById('adm-fb-reply-id-input') || document.getElementById('admin-feedback-reply-target-id');
      const badgeEl = document.getElementById('adm-fb-reply-target-badge');
      const metaEl = document.getElementById('adm-fb-reply-student-msg') || document.getElementById('admin-feedback-reply-meta');
      const inputEl = document.getElementById('adm-fb-reply-textarea') || document.getElementById('admin-feedback-reply-input');
      const statusEl = document.getElementById('adm-fb-reply-status');
      const cannedBar = document.getElementById('adm-fb-canned-replies-bar');

      if (!drawer || !targetIdEl || !inputEl) return;
      targetIdEl.value = feedbackId;
      const dispTicketId = formatSupportTicketId(feedbackId, item ? (item.SubmittedDate || item.submittedDate) : '');
      if (badgeEl) badgeEl.innerText = `(${dispTicketId})`;
      const existingResp = item ? String(item.AdminResponse || item.adminResponse || item.response || '') : '';
      inputEl.value = (existingResp && existingResp !== '-') ? existingResp : '';
      if (statusEl) {
        const curStatus = normalizeTicketStatus(item ? (item.TicketStatus || item.ticketStatus) : '', Boolean(existingResp && existingResp !== '-'));
        statusEl.value = curStatus === 'In Progress' ? 'In Progress' : (curStatus === 'Open' ? 'Resolved' : 'Resolved');
      }
      if (cannedBar) {
        cannedBar.innerHTML = `<span style="font-size:11px; font-weight:800; color:var(--text-muted);"><i class="fa-solid fa-bolt" style="color:#0d9488;"></i> Quick Replies:</span>` +
          CANNED_SUPPORT_REPLIES.map((preset) => `<button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="if(typeof window.applyAdminFeedbackCannedReply==='function') window.applyAdminFeedbackCannedReply('${escapeJsSingleQuoteArg(preset.id)}')">${escapeHtml(preset.label)}</button>`).join('');
      }
      if (metaEl) {
        if (item) {
          const rawAttach = String(item.AttachmentUrl || item.attachmentUrl || '').trim();
          const safeAttach = rawAttach && rawAttach !== '-' ? rpSanitizeUrl(rawAttach, { allowDataImage: true }) : '';
          const attachName = String(item.AttachmentName || item.attachmentName || 'View attachment').trim();
          const summaryTxt = `Student: ${item.UserName || item.userName || 'Student'} · Category: ${item.Category || 'General'} — "${String(item.Message || item.message || '')}"`;
          metaEl.innerHTML = safeAttach
            ? `<div>${escapeHtml(summaryTxt)}</div><div style="margin-top:6px;"><a href="${escapeHtml(safeAttach)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:5px; font-weight:700; color:var(--primary); text-decoration:none;"><i class="fa-solid fa-paperclip"></i> ${escapeHtml(attachName !== '-' ? attachName : 'View attachment')}</a></div>`
            : escapeHtml(summaryTxt);
        } else {
          metaEl.textContent = `Ticket ${dispTicketId}`;
        }
      }
      drawer.style.display = 'block';
      drawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      inputEl.focus();
    }

export async function submitAdminFeedbackInlineReply() {
      return rpWithActionLock('admin_feedback_reply', null, async () => {
      const targetIdEl = document.getElementById('adm-fb-reply-id-input') || document.getElementById('admin-feedback-reply-target-id');
      const inputEl = document.getElementById('adm-fb-reply-textarea') || document.getElementById('admin-feedback-reply-input');
      const statusEl = document.getElementById('adm-fb-reply-status');
      const drawer = document.getElementById('admin-feedback-reply-drawer');
      const feedbackId = targetIdEl ? targetIdEl.value.trim() : '';
      const replyText = inputEl ? inputEl.value.trim() : '';
      const ticketStatus = statusEl ? statusEl.value : 'Resolved';

      if (!feedbackId || !replyText) {
        showToast('⚠️ Please enter an official response before sending.');
        if (inputEl) inputEl.focus();
        return;
      }
      const scopeCheck = getRestrictedAdminBatchScope(portalState.currentUser);
      if (scopeCheck.isRestricted) {
        const rawFb = portalState.adminData ? (portalState.adminData.feedback || portalState.adminData.feedbackList || []) : [];
        const allowedMatch = getBatchScopedAdminFeedbackList(rawFb).some(f => String(f.ID || f.id) === String(feedbackId));
        if (!allowedMatch) {
          showToast('🔒 Restricted: This ticket belongs to a batch outside your allowed Admin batch scope.');
          return;
        }
      }

      try {
        const res = await apiCall('adminReplyFeedback', {
          feedbackId: feedbackId,
          adminResponse: replyText,
          ticketStatus: ticketStatus
        });

        if (portalState.adminData && Array.isArray(portalState.adminData.feedback)) {
          const found = portalState.adminData.feedback.find(f => String(f.ID || f.id) === String(feedbackId));
          if (found) {
            found.AdminResponse = replyText;
            found.TicketStatus = (res && res.ticketStatus) ? res.ticketStatus : ticketStatus;
          }
        }
        if (drawer) drawer.style.display = 'none';
        renderAdminFeedback();
        showToast((res && res.message) || '✅ Official reply saved and published to student!');
        if (res && res.success) loadAdminData(true);
      } finally {
        if (inputEl) inputEl.value = '';
        if (targetIdEl) targetIdEl.value = '';
      }
      });
    }

export function exportAdminFeedbacksCSV() {
      const list = getFilteredAdminFeedbackList();
      if (!list || list.length === 0) {
        showToast('⚠️ No feedback records available to export.');
        return;
      }
      const headers = ['FeedbackID', 'UserName', 'Category', 'Message', 'SubmittedDate', 'AdminResponse'];
      const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
      const rows = list.map(f => [
        escapeCsv(f.ID || f.id || ''),
        escapeCsv(f.UserName || f.userName || ''),
        escapeCsv(f.Category || f.category || ''),
        escapeCsv(f.Message || f.message || ''),
        escapeCsv(f.SubmittedDate || f.submittedDate || f.date || ''),
        escapeCsv(f.AdminResponse || f.adminResponse || 'Pending')
      ].join(','));
      const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `RP_Skill_Feedback_Support_${getLocalDateString()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`✅ Exported ${list.length} feedback records to CSV!`);
    }

function _computeCbtRuleSectionStats(r) {
      const secGroups = Array.isArray(r?.cbtSectionGroups) ? r.cbtSectionGroups : [];
      const fallbackPerSecQ = Number(r?.cbtQuestionsPerSection) || 25;
      const fallbackPerSecT = Number(r?.cbtPerSectionTiming || r?.cbtDefaultSectionTime) || 15;
      if (secGroups.length > 0) {
        let cursor = 1;
        let totalQs = 0;
        let totalMins = 0;
        const ranges = secGroups.map((g, i) => {
          const qCount = Math.max(1, Number(g.questionCount) || fallbackPerSecQ);
          const mins = Math.max(0, Number(g.timeMinutes) || fallbackPerSecT);
          const qStart = cursor;
          const qEnd = cursor + qCount - 1;
          cursor = qEnd + 1;
          totalQs += qCount;
          totalMins += mins;
          return {
            index: i + 1,
            displayName: g.displayName || g.sec1 || `Section ${i + 1}`,
            sec1: g.sec1 || '',
            sec2: g.sec2 || '',
            questionCount: qCount,
            timeMinutes: mins,
            qStart,
            qEnd
          };
        });
        return { numSections: secGroups.length, totalQs, totalMins, ranges };
      }
      const numSec = Math.max(1, Number(r?.cbtNumSections) || 4);
      const totalQs = numSec * fallbackPerSecQ;
      const totalMins = (r?.cbtTimerMode === 'sectional')
        ? (numSec * fallbackPerSecT)
        : (Number(r?.timeLimit) || 60);
      return { numSections: numSec, totalQs, totalMins, ranges: [] };
    }

export function populateUploadCbtEvalRulesDropdown(selectedKey = '') {
      const sel = document.getElementById('adm-upload-cbt-eval-rule');
      if (!sel) return;

      const cbtKeys = Object.keys(portalState.allEvaluationRules || {}).filter(k => {
        if (k === 'default' || k === 'ephemeral_learning_once') return false;
        const r = portalState.allEvaluationRules[k] || {};
        return (r.tabType && r.tabType.toLowerCase() === 'cbttest') || k === 'cbttest' || k.startsWith('cbttest_');
      });

      const currentVal = selectedKey || sel.value || '';
      sel.innerHTML = '';

      if (cbtKeys.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.innerText = 'No CBT evaluation rule configured yet';
        sel.appendChild(opt);
      } else {
        sel.innerHTML = '<option value="">-- Select Set CBT Evaluation Rule & Exam Pattern --</option>';
        cbtKeys.forEach(k => {
          const r = portalState.allEvaluationRules[k] || {};
          const name = r.examDisplayName || k.replace(/^cbttest_?/, '').replace(/_/g, ' ') || k;
          const stats = _computeCbtRuleSectionStats(r);
          const totalTimeLabel = (r.cbtTimerMode === 'sectional')
            ? `${stats.totalMins}m total (Sectional)`
            : `${r.timeLimit || stats.totalMins || 60}m total (Full)`;
          const uiBadge = (String(r.cbtInterfaceMode || 'ssc').toLowerCase() === 'tcs') ? 'TCS iON UI' : 'SSC UI';
          const opt = document.createElement('option');
          opt.value = k;
          opt.innerText = `${name} [ ${uiBadge} | +${r.cbtCorrectMarks ?? 1} / -${r.cbtWrongMarks ?? 0.25} | Pass: ${r.cbtPassingMarks ?? r.passingMarks ?? 40} | ${stats.numSections} Sec · ${stats.totalQs} Qs | ${totalTimeLabel} ]`;
          sel.appendChild(opt);
        });
      }

      if (currentVal && cbtKeys.includes(currentVal)) {
        sel.value = currentVal;
      } else if (cbtKeys.length > 0) {
        sel.value = cbtKeys[0];
      }
      previewUploadSelectedCbtEvalRule(sel.value);
    }

export function previewUploadSelectedCbtEvalRule(ruleKey) {
      const previewEl = document.getElementById('adm-upload-cbt-eval-rule-preview');
      if (!previewEl) return;
      if (!ruleKey || !portalState.allEvaluationRules[ruleKey]) {
        previewEl.innerHTML = `<span style="color:#dc2626; font-weight:800;"><i class="fa-solid fa-triangle-exclamation"></i> No CBT evaluation rule configured yet</span>`;
        return;
      }
      const r = portalState.allEvaluationRules[ruleKey] || {};
      const uiModeLabel = String(r.cbtInterfaceMode || 'ssc').toLowerCase() === 'tcs' ? 'TCS iON Exam Interface' : 'SSC Official Exam Interface';
      const stats = _computeCbtRuleSectionStats(r);
      const secSummary = stats.ranges.length > 0
        ? stats.ranges.map((g) => `<span style="display:inline-block; background:rgba(2,132,199,0.1); color:#0284c7; padding:2px 8px; border-radius:999px; font-weight:700; font-size:10.5px; margin:2px 4px 2px 0;">Section ${g.index}: ${escapeHtml(g.displayName)}${g.sec2 ? ` (${escapeHtml(g.sec1)} + ${escapeHtml(g.sec2)})` : ''} (Q${g.qStart}–Q${g.qEnd}) • ${g.questionCount} Qs • ${g.timeMinutes}m</span>`).join('')
        : `<span>Auto-split into <strong>${stats.numSections} Sections</strong> (${stats.totalQs} Qs total, <strong>${r.cbtQuestionsPerSection || 25} Qs</strong>/sec, <strong>${r.cbtPerSectionTiming || r.cbtDefaultSectionTime || 15} Mins</strong> each)</span>`;
      const timerBadge = (r.cbtTimerMode === 'sectional')
        ? `🧩 Sectional Timer (${stats.totalMins}m total)`
        : `⏱️ Full Timer (${r.timeLimit || stats.totalMins || 60} Mins)`;

      previewEl.innerHTML = `
        <div style="display: flex; flex-wrap: wrap; gap: 6px 14px; margin-bottom: 4px;">
          <span><strong>Pattern:</strong> <span style="color:var(--primary); font-weight:800;">${escapeHtml(r.examDisplayName || ruleKey)}</span></span>
          <span><strong>Interface:</strong> <span style="color:#0284c7; font-weight:800;">${uiModeLabel}</span></span>
          <span><strong>Correct:</strong> <span style="color:#059669; font-weight:800;">+${r.cbtCorrectMarks ?? 1.0}</span></span>
          <span><strong>Wrong:</strong> <span style="color:#dc2626; font-weight:800;">-${r.cbtWrongMarks ?? 0.25}</span></span>
          <span><strong>Total Marks:</strong> ${r.totalMarks ?? 100}</span>
          <span><strong>Total Qs:</strong> ${stats.totalQs}</span>
          <span><strong>Passing Marks:</strong> <span style="color:var(--primary); font-weight:800;">${r.cbtPassingMarks ?? r.passingMarks ?? 40}</span></span>
          <span><strong>Timer Mode:</strong> ${timerBadge}</span>
        </div>
        <div style="margin-top: 4px;"><strong>Section Arrangement:</strong> ${secSummary}</div>
      `;
    }

function _enforceSingleLineUrlEnterGuard() {
      const urlEl = document.getElementById('adm-upload-url');
      if (!urlEl || urlEl.dataset.singleLineGuardWired) return;
      urlEl.dataset.singleLineGuardWired = '1';
      urlEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && urlEl.classList.contains('rp-single-line-url')) {
          e.preventDefault();
        }
      });
    }

export function syncAdminUploadSubmitButtonState() {
      const btn = document.getElementById('adm-upload-submit-btn');
      if (!btn) return;
      const type = String(document.getElementById('adm-upload-type')?.value || '').toLowerCase().replace(/[-_\s]/g, '').trim();
      const title = String(document.getElementById('adm-upload-title')?.value || '').trim();
      const url = String(document.getElementById('adm-upload-url')?.value || '').trim();
      const hwDate = String(document.getElementById('adm-upload-date')?.value || '').trim();
      const audioPassage = String(document.getElementById('adm-upload-audio-passage')?.value || '').trim();
      const batchVal = getAdminUploadSelectedBatchesValue();
      const extraTracksCount = (type === 'audio' && typeof window.getNormalizedAdminMergedAudioTracks === 'function')
        ? window.getNormalizedAdminMergedAudioTracks().length
        : 0;

      let ready = Boolean(type && title);
      if (ready && type === 'homework' && !hwDate) ready = false;
      if (ready && type === 'audio' && !url && !audioPassage && extraTracksCount === 0) ready = false;
      if (ready && !['homework', 'announcement', 'announcements', 'audio'].includes(type) && !url) ready = false;
      if (ready && !batchVal) ready = false;

      btn.disabled = !ready;
    }
window.syncAdminUploadSubmitButtonState = syncAdminUploadSubmitButtonState;

window.admMergedAudioTracksDraft = Array.isArray(window.admMergedAudioTracksDraft) ? window.admMergedAudioTracksDraft : [];

window._parseMergedAudioTracksArray = function(raw) {
      let arr = [];
      if (Array.isArray(raw)) {
        arr = raw;
      } else if (typeof raw === 'string') {
        const s = raw.trim();
        if (s.startsWith('[')) {
          try {
            const parsed = JSON.parse(s);
            if (Array.isArray(parsed)) arr = parsed;
          } catch (_e) {}
        }
      }
      return arr.filter(t => t && typeof t === 'object');
    };

window.syncAdminMergedAudioTracksFromDom = function() {
      const container = document.getElementById('adm-merged-tracks-list');
      if (!container) return window.admMergedAudioTracksDraft;
      const rows = Array.from(container.querySelectorAll('.adm-merged-track-row'));
      window.admMergedAudioTracksDraft = rows.map((row, idx) => {
        const title = String(row.querySelector('[data-field="title"]')?.value || `Voice ${idx + 2}`).trim();
        const url = String(row.querySelector('[data-field="url"]')?.value || '').trim();
        const startTime = normalizeMediaClipTimeValue(row.querySelector('[data-field="startTime"]')?.value || '') || '';
        const endTime = normalizeMediaClipTimeValue(row.querySelector('[data-field="endTime"]')?.value || '') || '';
        return { title, url, startTime, endTime };
      });
      return window.admMergedAudioTracksDraft;
    };

window.getNormalizedAdminMergedAudioTracks = function() {
      if (document.getElementById('adm-merged-tracks-list')) {
        window.syncAdminMergedAudioTracksFromDom();
      }
      const raw = Array.isArray(window.admMergedAudioTracksDraft) ? window.admMergedAudioTracksDraft : [];
      return raw
        .map((tr, idx) => ({
          title: String(tr?.title || `Voice ${idx + 2}`).trim() || `Voice ${idx + 2}`,
          url: String(tr?.url || '').trim(),
          startTime: normalizeMediaClipTimeValue(tr?.startTime || '') || '',
          endTime: normalizeMediaClipTimeValue(tr?.endTime || '') || ''
        }))
        .filter((tr) => tr.url && (/^https?:\/\//i.test(tr.url) || tr.url.startsWith('data:audio') || tr.url.startsWith('blob:')));
    };

window.renderAdminMergedAudioTracksEditor = function() {
      const container = document.getElementById('adm-merged-tracks-list');
      if (!container) return;
      const list = Array.isArray(window.admMergedAudioTracksDraft) ? window.admMergedAudioTracksDraft : [];
      if (list.length === 0) {
        container.innerHTML = `<div style="font-size: 11.5px; color: var(--text-muted); padding: 8px 10px; border: 1px dashed var(--border); border-radius: 8px; background: var(--background);">Only 1 voice/part currently. Click <strong>+ Add Voice / Part</strong> above to chain multiple voices back-to-back at the same speed.</div>`;
        return;
      }
      container.innerHTML = list.map((tr, idx) => {
        const partNum = idx + 2;
        return `
          <div class="adm-merged-track-row" data-track-idx="${idx}" style="display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--border); border-radius: 9px; background: var(--background);">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;">
              <strong style="font-size: 11.5px; color: var(--primary);">Part ${partNum} (plays after Part ${partNum - 1})</strong>
              <div style="display: inline-flex; gap: 4px; align-items: center;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding: 2px 7px; min-height: 26px; font-size: 11px;" ${idx === 0 ? 'disabled' : ''} onclick="window.moveAdminMergedAudioTrackRow(${idx}, -1)" title="Move up"><i class="fa-solid fa-arrow-up"></i></button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding: 2px 7px; min-height: 26px; font-size: 11px;" ${idx === list.length - 1 ? 'disabled' : ''} onclick="window.moveAdminMergedAudioTrackRow(${idx}, 1)" title="Move down"><i class="fa-solid fa-arrow-down"></i></button>
                <button type="button" class="btn btn-danger btn-sm" style="padding: 2px 7px; min-height: 26px; font-size: 11px;" onclick="window.removeAdminMergedAudioTrackRow(${idx})" title="Remove voice track"><i class="fa-solid fa-trash"></i></button>
              </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 6px;">
              <input type="text" data-field="title" class="form-control" value="${escapeHtml(tr.title || `Voice ${partNum}`)}" placeholder="Speaker / Part Label (e.g. Voice 2)" oninput="window.syncAdminMergedAudioTracksFromDom()" style="margin: 0; font-size: 12px; min-height: 32px;">
              <input type="text" data-field="url" class="form-control" value="${escapeHtml(tr.url || '')}" placeholder="Direct MP3 / Drive / YouTube URL" oninput="window.syncAdminMergedAudioTracksFromDom(); window.syncAdminUploadSubmitButtonState && window.syncAdminUploadSubmitButtonState();" style="margin: 0; font-size: 12px; min-height: 32px;">
              <input type="text" data-field="startTime" class="form-control" value="${escapeHtml(tr.startTime || '')}" placeholder="Start MM:SS (opt)" oninput="window.syncAdminMergedAudioTracksFromDom()" style="margin: 0; font-size: 12px; min-height: 32px;">
              <input type="text" data-field="endTime" class="form-control" value="${escapeHtml(tr.endTime || '')}" placeholder="End MM:SS (opt)" oninput="window.syncAdminMergedAudioTracksFromDom()" style="margin: 0; font-size: 12px; min-height: 32px;">
            </div>
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <input type="file" id="adm-merged-track-file-${idx}" accept="audio/*" class="form-control" style="flex: 1; min-width: min(100%, 180px); margin: 0; padding: 4px 6px; font-size: 11px;">
              <button type="button" id="adm-merged-track-upload-btn-${idx}" class="btn btn-secondary btn-sm" style="font-size: 11px; min-height: 28px;" onclick="window.uploadExtraVoiceTrackToDriveVault(${idx})">
                <i class="fa-solid fa-cloud-arrow-up"></i> Upload Voice ${partNum}
              </button>
              <span id="adm-merged-track-status-${idx}" style="font-size: 11px; color: var(--text-muted);"></span>
            </div>
          </div>
        `;
      }).join('');
    };

window.addAdminMergedAudioTrackRow = function() {
      window.syncAdminMergedAudioTracksFromDom();
      const nextNum = (window.admMergedAudioTracksDraft?.length || 0) + 2;
      window.admMergedAudioTracksDraft.push({
        title: `Voice ${nextNum}`,
        url: '',
        startTime: '',
        endTime: ''
      });
      window.renderAdminMergedAudioTracksEditor();
      syncAdminUploadSubmitButtonState();
    };

window.removeAdminMergedAudioTrackRow = function(idx) {
      window.syncAdminMergedAudioTracksFromDom();
      if (idx >= 0 && idx < window.admMergedAudioTracksDraft.length) {
        window.admMergedAudioTracksDraft.splice(idx, 1);
      }
      window.renderAdminMergedAudioTracksEditor();
      syncAdminUploadSubmitButtonState();
    };

window.moveAdminMergedAudioTrackRow = function(idx, delta) {
      window.syncAdminMergedAudioTracksFromDom();
      const targetIdx = idx + delta;
      if (idx < 0 || idx >= window.admMergedAudioTracksDraft.length) return;
      if (targetIdx < 0 || targetIdx >= window.admMergedAudioTracksDraft.length) return;
      const arr = window.admMergedAudioTracksDraft;
      const tmp = arr[idx];
      arr[idx] = arr[targetIdx];
      arr[targetIdx] = tmp;
      window.renderAdminMergedAudioTracksEditor();
    };

window.uploadExtraVoiceTrackToDriveVault = async function(idx) {
      const fileInput = document.getElementById(`adm-merged-track-file-${idx}`);
      const statusEl = document.getElementById(`adm-merged-track-status-${idx}`);
      const btn = document.getElementById(`adm-merged-track-upload-btn-${idx}`);
      const fileObj = fileInput && fileInput.files && fileInput.files[0];
      if (!fileObj) {
        showToast('Please choose an audio file (MP3 / WAV / M4A / OGG) for this voice track first.', true);
        return;
      }
      const maxBytes = Math.round(10.5 * 1024 * 1024);
      if (fileObj.size > maxBytes) {
        showToast('Audio file exceeds the 10.5 MB direct upload limit.', true);
        return;
      }
      if (btn) btn.disabled = true;
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--primary); font-weight:700;"><i class="fa-solid fa-spinner fa-spin"></i> Uploading...</span>`;
      try {
        const base64Data = await readFileAsDataUrlSafe(fileObj);
        const titleBase = document.getElementById('adm-upload-title')?.value?.trim() || 'Dictation';
        const res = await apiCall('uploadAudioToDrive', {
          base64Data,
          fileName: fileObj.name || `voice_${idx + 2}_${Date.now()}.mp3`,
          mimeType: fileObj.type || 'audio/mpeg',
          title: `${titleBase} - Part ${idx + 2}`
        }, true);
        if (res && res.success && res.streamUrl) {
          window.syncAdminMergedAudioTracksFromDom();
          if (window.admMergedAudioTracksDraft[idx]) {
            window.admMergedAudioTracksDraft[idx].url = res.streamUrl;
          }
          window.renderAdminMergedAudioTracksEditor();
          syncAdminUploadSubmitButtonState();
          showToast(`Voice Part ${idx + 2} uploaded and added to sequence!`);
        } else {
          throw new Error((res && res.message) || 'Upload failed');
        }
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<span style="color:#dc2626; font-weight:700;">Failed: ${escapeHtml(err?.message || err)}</span>`;
        showToast('Voice upload failed: ' + (err?.message || err), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    };

export function adjustAdminUploadForm() {
      applyAdminUploadScopeRestrictions();
      _enforceSingleLineUrlEnterGuard();
      const typeElem = document.getElementById('adm-upload-type');
      if (!typeElem) return;

      const type = typeElem.value;
      const normalizedType = type ? type.toLowerCase().replace(/[-_\s]/g, '').trim() : '';
      const isEditing = Boolean(editingMaterialId);

      const headingEl = document.getElementById('admin-content-upload-heading');
      const hintEl = document.getElementById('adm-upload-select-type-hint');
      const titleLabel = document.getElementById('adm-title-label');
      const titleInput = document.getElementById('adm-upload-title');
      const subtabLabel = document.getElementById('adm-subtab-label');
      const urlLabel = document.getElementById('adm-url-label');
      const urlInput = document.getElementById('adm-upload-url');
      const thumbLabel = document.querySelector('#group-adm-thumb > label');
      const thumbInput = document.getElementById('adm-upload-thumb');
      const driveUploaderLabel = document.getElementById('adm-drive-content-uploader-label');
      const timeLimitNote = document.getElementById('adm-time-limit-rule-note');
      const autoFetchVideoBtn = document.getElementById('adm-auto-fetch-video-dur-btn');

      const groupAudioPassage = document.getElementById('group-adm-audio-passage');
      const groupMediaClipMerge = document.getElementById('group-adm-media-clip-merge');
      const groupAudioVaultUpload = document.getElementById('group-adm-audio-vault-upload');
      const groupLogo = document.getElementById('group-adm-logo');
      const groupSubtab = document.getElementById('group-adm-subtab');
      const groupTitle = document.getElementById('group-adm-title-container');
      const groupContentUrl = document.getElementById('group-adm-content-url');
      const groupThumb = document.getElementById('group-adm-thumb');
      const groupVideoPdf = document.getElementById('group-adm-video-pdf');
      const groupTimeLimit = document.getElementById('group-adm-time-limit');
      const groupCategory = document.getElementById('group-adm-category');
      const groupTargetDate = document.getElementById('group-adm-target-date');
      const groupTargetBatch = document.getElementById('group-adm-target-batch');
      const groupScheduleWrap = document.getElementById('group-adm-schedule-wrapper');
      const groupMedium = document.getElementById('group-adm-medium');
      const groupDifficulty = document.getElementById('group-adm-difficulty');
      const groupExamDate = document.getElementById('group-adm-exam-date');
      const groupAccess = document.getElementById('group-adm-access');
      const groupCbtEvalRule = document.getElementById('group-adm-cbt-eval-rule');
      const groupLearningStudioCfg = document.getElementById('group-adm-learning-studio-config');

      const typeHeadingMap = {
        pdf: 'PDF Document',
        word: 'Word & Outline Material',
        audio: 'Audio Dictation (RP Skill Mode)',
        pitman: 'Pitman Book Exercise',
        typingtest: 'Typing Test Exam',
        learningtyping: 'Touch-Typing Studio Drill',
        videocourse: 'Video Course Lecture',
        cbttest: 'CBT Mock Test',
        video: 'Reference Video',
        homework: 'Homework Assignment',
        announcement: 'Portal Announcement',
        announcements: 'Portal Announcement'
      };
      if (headingEl) {
        headingEl.textContent = normalizedType
          ? `${isEditing ? 'Edit' : 'Upload'} ${typeHeadingMap[normalizedType] || type}`
          : 'Upload / Edit Material Studio';
      }

      // Unconditionally reset Thumbnail label & placeholder so Pitman text never leaks to other types
      if (thumbLabel) thumbLabel.textContent = 'Thumbnail / Cover Image URL (Optional)';
      if (thumbInput) thumbInput.placeholder = 'Optional cover / thumbnail image URL (https://...)';

      // Unconditionally reset Drive uploader label
      if (driveUploaderLabel) {
        if (normalizedType === 'homework' || normalizedType === 'announcement' || normalizedType === 'announcements') {
          driveUploaderLabel.innerHTML = '<i class="fa-solid fa-cloud-arrow-up" style="color: #2563eb;"></i> Optional Attachment Upload (Cloud Vault):';
        } else {
          driveUploaderLabel.innerHTML = '<i class="fa-solid fa-cloud-arrow-up" style="color: #2563eb;"></i> Direct Cloud File Upload (PDF / Audio / Image):';
        }
      }

      // Empty initial state: hide all type-specific fields until a Material Type is chosen
      if (!normalizedType) {
        if (hintEl) hintEl.style.display = 'block';
        [groupSubtab, groupCategory, groupTitle, groupTargetDate, groupContentUrl, groupThumb, groupLogo, groupAccess, groupTargetBatch, groupScheduleWrap, groupMedium, groupDifficulty, groupExamDate, groupAudioPassage, groupMediaClipMerge, groupAudioVaultUpload, groupVideoPdf, groupTimeLimit, groupCbtEvalRule, groupLearningStudioCfg].forEach(el => {
          if (el) el.style.display = 'none';
        });
        syncAdminUploadDownloadPermVisibility('');
        if (autoFetchVideoBtn) autoFetchVideoBtn.style.display = 'none';
        if (timeLimitNote) timeLimitNote.style.display = 'none';
        syncAdminUploadSubmitButtonState();
        return;
      }

      if (hintEl) hintEl.style.display = 'none';
      if (groupTitle) groupTitle.style.display = 'block';
      if (groupContentUrl) groupContentUrl.style.display = 'block';
      if (groupTargetBatch) groupTargetBatch.style.display = 'block';
      if (groupScheduleWrap) groupScheduleWrap.style.display = 'block';

      const isAudioOrVideoType = ['audio', 'videocourse', 'video', 'videos'].includes(normalizedType);
      const isSingleLineUrlType = ['pdf', 'audio', 'videocourse', 'video', 'videos'].includes(normalizedType);
      if (urlInput) {
        urlInput.classList.toggle('rp-single-line-url', isSingleLineUrlType);
        urlInput.rows = isSingleLineUrlType ? 1 : 3;
      }

      if (groupAudioPassage) groupAudioPassage.style.display = (normalizedType === 'audio') ? 'block' : 'none';
      if (groupMediaClipMerge) groupMediaClipMerge.style.display = isAudioOrVideoType ? 'block' : 'none';
      if (groupAudioVaultUpload) {
        groupAudioVaultUpload.style.display = (normalizedType === 'audio') ? 'block' : 'none';
        if (normalizedType === 'audio' && typeof window.renderAdminMergedAudioTracksEditor === 'function') {
          window.renderAdminMergedAudioTracksEditor();
        }
      }
      if (groupLogo) groupLogo.style.display = (normalizedType === 'pitman') ? 'block' : 'none';
      if (groupVideoPdf) groupVideoPdf.style.display = ['videocourse', 'video', 'videos'].includes(normalizedType) ? 'block' : 'none';
      if (groupLearningStudioCfg) groupLearningStudioCfg.style.display = (normalizedType === 'learningtyping') ? 'block' : 'none';
      if (groupCbtEvalRule) {
        groupCbtEvalRule.style.display = (normalizedType === 'cbttest') ? 'block' : 'none';
        if (normalizedType === 'cbttest') {
          populateUploadCbtEvalRulesDropdown();
        }
      }

      if (groupAccess) {
        const hideAccessForTypes = ['homework', 'announcement', 'announcements', 'video', 'videos'];
        const shouldHide = hideAccessForTypes.includes(normalizedType);
        groupAccess.style.display = shouldHide ? 'none' : 'block';
      }
      syncAdminUploadDownloadPermVisibility(normalizedType);

      if (autoFetchVideoBtn) autoFetchVideoBtn.style.display = 'none';
      if (groupTimeLimit) groupTimeLimit.style.display = 'none';
      if (timeLimitNote) timeLimitNote.style.display = 'none';

      // Restrict Thumbnail field strictly to Pitman (plate image) and relevant media/document types
      const showThumbTypes = ['pitman', 'audio', 'videocourse', 'video', 'videos', 'pdf', 'word'];
      if (groupThumb) groupThumb.style.display = showThumbTypes.includes(normalizedType) ? 'block' : 'none';

      if (normalizedType === 'typingtest' || normalizedType === 'learningtyping') {
        if (titleLabel) titleLabel.innerHTML = (normalizedType === 'learningtyping' ? 'Touch-Typing Studio / Lesson Drill Title' : 'Master Passage / Title') + ' <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = normalizedType === 'learningtyping' ? 'e.g. Home Row Keys (ASDF JKL;) Drill #1' : 'e.g. SSC CGL 2025 Dest Set 1';
        if (urlLabel) urlLabel.innerHTML = (normalizedType === 'learningtyping' ? 'Drill Text / Lesson Passage' : 'Master Passage Text') + ' <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = normalizedType === 'learningtyping' ? 'Paste drill characters, words, or practice sentences...' : 'Paste complete typing exam master passage text here...';
        if (subtabLabel) subtabLabel.innerHTML = normalizedType === 'learningtyping' ? 'Touch-Typing Target Section / Subtab' : 'Subtab / Exam Name';
        if (groupSubtab) groupSubtab.style.display = 'block';
        if (groupMedium) groupMedium.style.display = 'block';
        if (groupDifficulty) groupDifficulty.style.display = 'block';
        // Exam date is relevant for Typing Test Exams, hidden for Touch-Typing beginner drills
        if (groupExamDate) groupExamDate.style.display = (normalizedType === 'typingtest') ? 'block' : 'none';
      } else if (normalizedType === 'videocourse' || normalizedType === 'video' || normalizedType === 'videos') {
        if (titleLabel) titleLabel.innerHTML = (normalizedType === 'videocourse' ? 'Video Course Lecture Title' : 'Reference Video Title') + ' <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = normalizedType === 'videocourse' ? 'e.g. Lecture 01 — Strokes & Vowels Basics' : 'e.g. How to Hold a Steno Pencil';
        if (subtabLabel) subtabLabel.innerHTML = 'Course Subtab / Batch <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'Video URL (YouTube / Cloud / MP4) <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'https://www.youtube.com/watch?v=... or Cloud / MP4 URL';
        if (groupSubtab) groupSubtab.style.display = (normalizedType === 'videocourse') ? 'block' : 'none';
        if (groupTimeLimit) groupTimeLimit.style.display = 'block';
        if (autoFetchVideoBtn) autoFetchVideoBtn.style.display = 'inline-flex';
        const tlInput = document.getElementById('adm-upload-time-limit');
        if (tlInput && (!editingMaterialId || tlInput.value === '5')) {
          tlInput.value = '';
          tlInput.placeholder = 'Auto-fetched from Video';
        }
      } else if (normalizedType === 'cbttest') {
        if (titleLabel) titleLabel.innerHTML = 'CBT Exam Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. SSC Steno Grade C & D Mock #1';
        if (subtabLabel) subtabLabel.innerHTML = 'CBT Exam Category / Subtab <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'CBT Questions JSON Array or Public JSON URL <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Paste CBT questions JSON array [...] or public .json URL...';
        if (groupSubtab) groupSubtab.style.display = 'block';
      } else if (normalizedType === 'audio') {
        if (titleLabel) titleLabel.innerHTML = 'Dictation Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. KC Vol 1 — Transcription No. 4 (80 WPM)';
        if (subtabLabel) subtabLabel.innerHTML = 'Subtab <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'Audio Link / URL <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'https://... direct MP3 / WAV / Cloud Storage audio URL';
        if (groupSubtab) groupSubtab.style.display = 'block';
      } else if (normalizedType === 'pitman') {
        if (titleLabel) titleLabel.innerHTML = 'Exercise Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. Pitman Exercise 12 — Straight Strokes';
        if (subtabLabel) subtabLabel.innerHTML = 'Subtab <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'Master Passage / Transcription Text <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Paste complete Pitman exercise transcription key...';
        if (groupSubtab) groupSubtab.style.display = 'block';
        const logoLabel = document.querySelector('#group-adm-logo > label');
        const logoInput = document.getElementById('adm-upload-logo');
        if (logoLabel) logoLabel.textContent = 'Card Thumbnail / Cover Logo URL (Optional — defaults to Portal Logo)';
        if (thumbLabel) thumbLabel.textContent = 'Pitman Material / Shorthand Plate Image URL (Shown inside Test)';
        if (logoInput) logoInput.placeholder = 'Optional Card Cover Thumbnail / Book Logo URL (shown on Pitman card)';
        if (thumbInput) thumbInput.placeholder = 'Pitman Shorthand Exercise Plate Image URL (shown inside Test workspace)';
      } else if (normalizedType === 'pdf') {
        if (titleLabel) titleLabel.innerHTML = 'PDF Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. SSC Steno Previous Year Paper (PDF)';
        if (subtabLabel) subtabLabel.innerHTML = 'Subtab <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'PDF URL <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'https://... Cloud Storage or direct PDF link';
        if (groupSubtab) groupSubtab.style.display = 'block';
      } else if (normalizedType === 'word') {
        if (titleLabel) titleLabel.innerHTML = 'Word & Outline Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. Legal Vocabulary & Outlines — Set 4';
        if (urlLabel) urlLabel.innerHTML = 'Vocabulary / Outline Content or URL <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Paste words, outlines, notes, or image/PDF link...';
        if (groupSubtab) groupSubtab.style.display = 'none';
      } else if (normalizedType === 'homework') {
        if (titleLabel) titleLabel.innerHTML = 'Homework Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. Daily Transcribe & Outline Drill — 18 Dec';
        if (urlLabel) urlLabel.innerHTML = 'Homework Instructions / Content <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Write homework tasks, passage instructions, or paste an optional Cloud file link...';
        if (groupSubtab) groupSubtab.style.display = 'none';
      } else if (normalizedType === 'announcement' || normalizedType === 'announcements') {
        if (titleLabel) titleLabel.innerHTML = 'Announcement Headline <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'e.g. Holiday Notice — Classes Resume Monday';
        if (urlLabel) urlLabel.innerHTML = 'Announcement Message <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Write the full announcement message for students...';
        if (groupSubtab) groupSubtab.style.display = 'none';
      } else {
        if (titleLabel) titleLabel.innerHTML = 'Title <span class="required-star">*</span>';
        if (titleInput) titleInput.placeholder = 'Enter title';
        if (subtabLabel) subtabLabel.innerHTML = 'Subtab <span class="required-star">*</span>';
        if (urlLabel) urlLabel.innerHTML = 'Material Passage / Transcription Text / URL <span class="required-star">*</span>';
        if (urlInput) urlInput.placeholder = 'Paste content or URL here...';
        if (groupSubtab) groupSubtab.style.display = ['pdf', 'audio', 'pitman', 'videocourse', 'cbttest', 'learningtyping'].includes(normalizedType) ? 'block' : 'none';
      }

      if (groupCategory) groupCategory.style.display = (normalizedType === 'word') ? 'block' : 'none';
      if (groupTargetDate) groupTargetDate.style.display = (normalizedType === 'homework') ? 'block' : 'none';
      
      if (normalizedType !== 'typingtest' && normalizedType !== 'learningtyping') {
        if (groupMedium) groupMedium.style.display = 'none';
        if (groupDifficulty) groupDifficulty.style.display = 'none';
        if (groupExamDate) groupExamDate.style.display = 'none';
      }

      populateAdminSubtabsDropdown();
      syncAdminUploadSubmitButtonState();
    }

export let _videoDurationProbeTimer = null;

export function autoCalculateWordsAndStrokes() {
      const text = document.getElementById('adm-upload-url')?.value || '';
      const statsElem = document.getElementById('adm-auto-stats');
      if (statsElem) {
        const words = text.split(/\s+/).filter(Boolean).length;
        const strokes = text.length;
        statsElem.innerText = `Auto Count - Words: ${words} | Strokes (Characters): ${strokes} | 5-Stroke Words: ${Math.round(strokes / 5)}`;
      }

      const typeElem = document.getElementById('adm-upload-type');
      const normalizedType = typeElem ? typeElem.value.toLowerCase().replace(/[-_\s]/g, '').trim() : '';
      if ((normalizedType === 'videocourse' || normalizedType === 'video') && text.trim().startsWith('http')) {
        if (_videoDurationProbeTimer) clearTimeout(_videoDurationProbeTimer);
        _videoDurationProbeTimer = setTimeout(() => {
          autoDetectVideoDurationFromUrl(false);
        }, 500);
      }
    }

export function autoDetectVideoDurationFromUrl(showFeedback = true) {
      const urlInput = document.getElementById('adm-upload-url');
      const timeLimitInput = document.getElementById('adm-upload-time-limit');
      if (!urlInput || !timeLimitInput) return;

      const rawUrl = urlInput.value.trim();
      if (!rawUrl || !rawUrl.startsWith('http')) {
        if (showFeedback) showToast('Please enter a valid Video URL first to auto-fetch duration.');
        return;
      }

      let probeUrl = rawUrl;
      if (probeUrl.includes('github.com') && probeUrl.includes('/blob/')) {
        probeUrl = probeUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
      }

      if (probeUrl.match(/\.(mp4|webm|ogg|mov)(\?.*)?$/i) || probeUrl.includes('raw.githubusercontent.com') || probeUrl.includes('commondatastorage.googleapis.com')) {
        if (showFeedback) showToast('⏳ Probing video stream for exact duration...');
        const tempVid = document.createElement('video');
        tempVid.preload = 'metadata';
        tempVid.muted = true;
        tempVid.onloadedmetadata = () => {
          if (tempVid.duration && isFinite(tempVid.duration) && tempVid.duration > 0) {
            const mins = Math.max(1, Math.round(tempVid.duration / 60));
            timeLimitInput.value = String(mins);
            showToast(`✅ Auto-Fetched Video Duration: ${mins} Mins (${Math.round(tempVid.duration)}s)`);
          }
          tempVid.remove();
        };
        tempVid.onerror = () => {
          tempVid.remove();
          if (showFeedback) showToast('ℹ️ Duration will auto-sync when video starts playing.');
        };
        tempVid.src = probeUrl;
        return;
      }

      if (probeUrl.includes('youtube.com') || probeUrl.includes('youtu.be')) {
        const videoId = extractYouTubeVideoId(probeUrl);
        if (videoId) {
          if (showFeedback) showToast('⏳ Fetching YouTube video duration automatically...');
          probeYouTubeVideoDuration(videoId, (durationSec) => {
            if (durationSec && durationSec > 0) {
              const mins = Math.max(1, Math.round(durationSec / 60));
              timeLimitInput.value = String(mins);
              showToast(`✅ Auto-Fetched YouTube Video Duration: ${mins} Mins`);
            } else if (showFeedback) {
              showToast('ℹ️ YouTube duration will auto-populate on video playback.');
            }
          });
          return;
        }
      }

      if (showFeedback) {
        showToast('ℹ️ Video duration will be auto-detected upon playback.');
      }
    }

export function probeYouTubeVideoDuration(videoId, callback) {
      if (!videoId) { callback(0); return; }
      const applyYtProbe = () => {
        try {
          let holder = document.getElementById('yt-duration-probe-holder');
          if (!holder) {
            holder = document.createElement('div');
            holder.id = 'yt-duration-probe-holder';
            holder.style.cssText = 'position:fixed; left:-9999px; top:-9999px; width:1px; height:1px; opacity:0; pointer-events:none;';
            document.body.appendChild(holder);
          }
          const divId = 'yt-probe-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          const probeEl = document.createElement('div');
          probeEl.id = divId;
          holder.appendChild(probeEl);
          const cleanupNode = () => {
            try { if (probeEl && probeEl.parentNode) probeEl.parentNode.removeChild(probeEl); } catch (_e) {}
          };
          new window.YT.Player(divId, {
            height: '1',
            width: '1',
            videoId: videoId,
            events: {
              onReady: (ev) => {
                try {
                  const dur = ev.target && typeof ev.target.getDuration === 'function' ? ev.target.getDuration() : 0;
                  callback(dur || 0);
                  setTimeout(() => {
                    try { ev.target.destroy(); } catch (e) {}
                    cleanupNode();
                  }, 500);
                } catch (e) { cleanupNode(); callback(0); }
              },
              onError: () => { cleanupNode(); callback(0); }
            }
          });
        } catch (err) {
          callback(0);
        }
      };

      if (window.YT && window.YT.Player) {
        applyYtProbe();
      } else {
        if (!document.getElementById('yt-iframe-api-script')) {
          const tag = document.createElement('script');
          tag.id = 'yt-iframe-api-script';
          tag.src = 'https://www.youtube.com/iframe_api';
          document.head.appendChild(tag);
        }
        let checks = 0;
        const waitInt = setInterval(() => {
          checks++;
          if (window.YT && window.YT.Player) {
            clearInterval(waitInt);
            applyYtProbe();
          } else if (checks > 20) {
            clearInterval(waitInt);
            callback(0);
          }
        }, 250);
      }
    }

export function populateAdminSubtabsDropdown() {
      const select = document.getElementById('adm-upload-subtab');
      const typeElem = document.getElementById('adm-upload-type');
      if (!select || !typeElem) return;
      
      const currentType = typeElem.value;
      const lowerType = String(currentType || '').toLowerCase().trim();
      select.innerHTML = '<option value="" disabled selected>-- Select Subtab / Exam Name --</option>';

      if (lowerType === 'typingtest') {
        const allOpt = document.createElement('option');
        allOpt.value = 'ALL';
        allOpt.innerText = 'ALL (Available Across All Typing Subtabs)';
        select.appendChild(allOpt);
      }

      // Only include built-in Studio target option; uploaded passages should use real Admin-created subtabs
      if (lowerType === 'learningtyping') {
        const studioOpt = document.createElement('option');
        studioOpt.value = 'Touch-Typing Studio & Finger Guide';
        studioOpt.innerText = '1. Touch-Typing Studio & Finger Guide (Interactive Key Deck)';
        select.appendChild(studioOpt);
      }

      const sourceSubtabs = (portalState.adminData && Array.isArray(portalState.adminData.subtabs) && portalState.adminData.subtabs.length > 0) ? portalState.adminData.subtabs : (portalState.subtabsData || []);
      sourceSubtabs.filter(stb => stb && stb.Type !== undefined && stb.Type !== null && String(stb.Type).toLowerCase() === lowerType).forEach(stb => {
        if ([...select.options].some(o => o.value === stb.SubtabName)) return;
        const opt = document.createElement('option');
        opt.value = stb.SubtabName;
        opt.innerText = stb.SubtabName;
        select.appendChild(opt);
      });
    }

export function syncLearningStudioUploadTargetChange() {
      const targetSec = document.getElementById('adm-upload-learning-target-sec')?.value || 'both';
      const subtabSelect = document.getElementById('adm-upload-subtab');
      if (!subtabSelect) return;
      if (targetSec === 'studio') {
        subtabSelect.value = 'Touch-Typing Studio & Finger Guide';
      } else if (targetSec === 'passages') {
        const firstRealSub = Array.from(subtabSelect.options).find(o => o.value && o.value !== 'Touch-Typing Studio & Finger Guide' && o.value !== 'ALL');
        subtabSelect.value = firstRealSub ? firstRealSub.value : '';
      }
    }

export function applyLearningFingerRowTemplatePreset(focusVal) {
      const catInput = document.getElementById('adm-upload-category');
      if (catInput && focusVal) {
        catInput.value = focusVal;
      }
    }

export function syncAdminUploadDownloadPermVisibility(explicitType = '') {
      const rawType = explicitType || document.getElementById('adm-upload-type')?.value || '';
      const normalizedType = String(rawType).toLowerCase().replace(/[-_\s]/g, '').trim();
      const groupDlPerm = document.getElementById('group-adm-download-perm');
      if (!groupDlPerm) return;
      const hideDlPermForTypes = ['', 'homework', 'announcement', 'announcements', 'cbttest', 'typingtest', 'learningtyping'];
      const accessLevel = String(document.getElementById('adm-upload-access')?.value || 'user').toLowerCase().trim();
      // Public materials & non-downloadable interactive types hide the role-based Download Permission selector
      const shouldHideDl = hideDlPermForTypes.includes(normalizedType) || accessLevel === 'public';
      groupDlPerm.style.display = shouldHideDl ? 'none' : 'block';
    }
window.syncAdminUploadDownloadPermVisibility = syncAdminUploadDownloadPermVisibility;

export function toggleAdminScheduleOptions(forceOpen) {
      const body = document.getElementById('adm-schedule-controls-body');
      const btn = document.getElementById('adm-schedule-toggle-btn');
      const chev = document.getElementById('adm-schedule-toggle-chevron');
      const clearBtn = document.getElementById('adm-schedule-clear-btn');
      if (!body) return;
      const isOpen = body.style.display !== 'none' && body.style.display !== '';
      const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !isOpen;
      body.style.display = nextOpen ? 'grid' : 'none';
      if (btn) btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      if (chev) chev.className = nextOpen ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down';
      if (clearBtn) clearBtn.style.display = nextOpen ? 'inline-flex' : 'none';
    }
window.toggleAdminScheduleOptions = toggleAdminScheduleOptions;

export async function handleAdminMaterialUpload() {
      return rpWithActionLock('admin_material_upload', null, async () => {
      const type = document.getElementById('adm-upload-type')?.value || '';
      const title = (document.getElementById('adm-upload-title')?.value || '').trim();
      const medium = document.getElementById('adm-upload-medium')?.value || 'English';

      if (!type) {
        showToast('Please select a valid Material Type.');
        return;
      }

      if (!title) {
        showToast('Error: Title / Master Passage is required (*).');
        return;
      }

      const normalizedType = type ? type.toLowerCase().replace(/[-_\s]/g, '').trim() : '';
      let subtabVal = '-';
      if (normalizedType === 'typingtest') {
        subtabVal = document.getElementById('adm-upload-subtab')?.value || 'ALL';
      } else if (normalizedType === 'learningtyping') {
        const studioTargetSec = document.getElementById('adm-upload-learning-target-sec')?.value || 'both';
        const explicitSub = String(document.getElementById('adm-upload-subtab')?.value || '').trim();
        const explicitLower = explicitSub.toLowerCase();
        const isGenericOrStudioSub = !explicitSub || explicitSub === '-' || explicitLower === 'all' || explicitLower === 'uploaded learning passages' || /touch[\s-]*typing\s*studio|10[\s-]*finger|ten[\s-]*finger|finger\s*(guide|placement|chart|map|drill|practice|lesson|material)/i.test(explicitLower);
        if (studioTargetSec === 'studio') {
          subtabVal = 'Touch-Typing Studio & Finger Guide';
        } else {
          subtabVal = isGenericOrStudioSub ? '-' : explicitSub;
        }
      } else {
        subtabVal = document.getElementById('adm-upload-subtab')?.value || '-';
      }

      const audioPassage = document.getElementById('adm-upload-audio-passage')?.value.trim() || '-';
      const logoUrl = document.getElementById('adm-upload-logo')?.value.trim() || '-';

      const selectedCbtEvalRuleKey = (normalizedType === 'cbttest')
        ? (document.getElementById('adm-upload-cbt-eval-rule')?.value || '')
        : '';

      const rawTimeLimit = document.getElementById('adm-upload-time-limit')?.value;
      const contentUrlForProbe = document.getElementById('adm-upload-url')?.value.trim() || '';
      let cachedVideoDur = '';
      if (normalizedType === 'videocourse' || normalizedType === 'video') {
        try {
          const durCache = JSON.parse(localStorage.getItem('rp_video_durations_cache_v1') || '{}');
          if (contentUrlForProbe && durCache[contentUrlForProbe]) {
            cachedVideoDur = String(durCache[contentUrlForProbe]);
          }
        } catch (e) {}
      }
      let timeLimitVal = (rawTimeLimit !== undefined && rawTimeLimit !== '' && !isNaN(rawTimeLimit)) ? String(rawTimeLimit) : '';
      if (normalizedType === 'videocourse' || normalizedType === 'video') {
        if (rawTimeLimit && !isNaN(rawTimeLimit) && Number(rawTimeLimit) > 0) {
          timeLimitVal = String(rawTimeLimit);
        } else if (cachedVideoDur) {
          timeLimitVal = cachedVideoDur;
        } else {
          timeLimitVal = '';
        }
      } else if (normalizedType === 'learningtyping') {
        timeLimitVal = '0';
      } else if (normalizedType === 'cbttest' && selectedCbtEvalRuleKey && portalState.allEvaluationRules[selectedCbtEvalRuleKey]) {
        const ruleTl = Number(portalState.allEvaluationRules[selectedCbtEvalRuleKey].timeLimit || 0);
        timeLimitVal = ruleTl > 0 ? String(ruleTl) : '';
      } else if (['audio', 'pitman', 'typingtest', 'cbttest'].includes(normalizedType)) {
        const cleanSub = (subtabVal && subtabVal !== '-' && subtabVal !== 'ALL') ? subtabVal.toLowerCase().replace(/\s+/g, '_') : '';
        const evalRuleObj = (cleanSub && portalState.allEvaluationRules[`${normalizedType}_${cleanSub}`])
          ? portalState.allEvaluationRules[`${normalizedType}_${cleanSub}`]
          : getEvaluationRulesForTab(normalizedType);
        const ruleTl = Number(evalRuleObj?.timeLimit || 0);
        if (!timeLimitVal && ruleTl > 0) timeLimitVal = String(ruleTl);
      }

      const isAccessHidden = ['homework', 'announcement', 'announcements', 'video', 'videos'].includes(normalizedType);
      const accessVal = isAccessHidden ? 'public' : (document.getElementById('adm-upload-access')?.value || 'user');
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();

      const curEditIdPre = editingMaterialId ? String(editingMaterialId).trim() : '';
      const origSnapPre = (curEditIdPre && window.__rpEditingOriginalMaterial && String(window.__rpEditingOriginalMaterial.ID || window.__rpEditingOriginalMaterial.id || '').trim() === curEditIdPre)
        ? window.__rpEditingOriginalMaterial
        : null;
      const rawPermsCur = getEffectiveAdminRawPermissionsString(portalState.currentUser);
      const roleCur = portalState.currentUser ? portalState.currentUser.role : '';
      if (origSnapPre) {
        const origEditCheck = canAdminEditMaterialItem(rawPermsCur, origSnapPre, roleCur);
        if (!origEditCheck.allowed) {
          showToast(`🚫 ${origEditCheck.reason}`);
          return;
        }
      }
      const targetBatchVal = getAdminUploadSelectedBatchesValue() || 'ALL';
      const uploadScopeCheck = canAdminUploadMaterialScope(
        rawPermsCur,
        type,
        targetBatchVal,
        roleCur
      );
      if (!uploadScopeCheck.allowed) {
        showToast(`🚫 ${uploadScopeCheck.reason}`);
        return;
      }

      const learningFingerZone = document.getElementById('adm-upload-finger-row-focus')?.value || 'Full Keyboard Speed & Rhythm';
      const rawTargetSec = document.getElementById('adm-upload-learning-target-sec')?.value || 'both';
      const rawLearningSubForTarget = normalizedType === 'learningtyping' ? String(document.getElementById('adm-upload-subtab')?.value || '').trim().toLowerCase() : '';
      const isExplicitStudioSubSelected = /touch[\s-]*typing\s*studio|10[\s-]*finger|ten[\s-]*finger|finger\s*(guide|placement|chart|map|drill|practice|lesson|material)/i.test(rawLearningSubForTarget);
      const learningTargetSec = (rawTargetSec === 'studio' || (isExplicitStudioSubSelected && rawTargetSec !== 'passages'))
        ? 'studio_only'
        : (rawTargetSec === 'passages' ? 'passages_only' : 'studio_and_passages');
      if (normalizedType === 'learningtyping' && learningTargetSec === 'studio_only') {
        subtabVal = 'Touch-Typing Studio & Finger Guide';
      }
      const categoryVal = (normalizedType === 'cbttest' && selectedCbtEvalRuleKey)
        ? selectedCbtEvalRuleKey
        : (normalizedType === 'learningtyping'
            ? `${learningTargetSec}::${learningFingerZone}`
            : (document.getElementById('adm-upload-category')?.value || '-'));

      const publishAtVal = document.getElementById('adm-upload-publish-at')?.value || '';
      const expireAtVal = document.getElementById('adm-upload-expire-at')?.value || '';
      const autoDeleteDaysVal = document.getElementById('adm-upload-autodelete-days')?.value || '';
      let autoDeleteAtVal = document.getElementById('adm-upload-autodelete-at')?.value || '';
      if (!autoDeleteAtVal && autoDeleteDaysVal && autoDeleteDaysVal !== 'custom' && !isNaN(Number(autoDeleteDaysVal))) {
        const dt = new Date(nowMs + Number(autoDeleteDaysVal) * 24 * 60 * 60 * 1000);
        autoDeleteAtVal = dt.toISOString();
      }
      if (publishAtVal && expireAtVal) {
        const pubMs = new Date(publishAtVal).getTime();
        const expMs = new Date(expireAtVal).getTime();
        if (Number.isFinite(pubMs) && Number.isFinite(expMs) && expMs <= pubMs) {
          showToast('⚠️ Expiry Date/Time must be after the Publish Date/Time.');
          return;
        }
      }
      if (publishAtVal && autoDeleteAtVal) {
        const pubMs = new Date(publishAtVal).getTime();
        const delMs = new Date(autoDeleteAtVal).getTime();
        if (Number.isFinite(pubMs) && Number.isFinite(delMs) && delMs <= pubMs) {
          showToast('⚠️ Auto-Delete Date/Time must be after the Publish Date/Time.');
          return;
        }
      }

      const mediaStartTimeVal = normalizeMediaClipTimeValue(document.getElementById('adm-upload-media-start')?.value.trim() || '');
      const mediaEndTimeVal = normalizeMediaClipTimeValue(document.getElementById('adm-upload-media-end')?.value.trim() || '');
      const parsedStartCheck = typeof window.parseMediaClipTimeSec === 'function' ? window.parseMediaClipTimeSec(mediaStartTimeVal) : null;
      const parsedEndCheck = typeof window.parseMediaClipTimeSec === 'function' ? window.parseMediaClipTimeSec(mediaEndTimeVal) : null;
      if (parsedStartCheck !== null && parsedEndCheck !== null && parsedEndCheck <= parsedStartCheck) {
        showToast('⚠️ End Time must be greater than Start Time.');
        return;
      }

      const cbtJsonLinkVal = (normalizedType === 'cbttest')
        ? String(document.getElementById('adm-cbt-json-link-input')?.value || '').trim()
        : '';
      const rawUrlInputVal = String(document.getElementById('adm-upload-url')?.value || '').trim();
      const rawContentVal = rawUrlInputVal || cbtJsonLinkVal || '-';
      const rawThumbInput = document.getElementById('adm-upload-thumb')?.value.trim() || '';
      if (
        type.toLowerCase() !== 'audio' &&
        rawThumbInput &&
        rawThumbInput !== '-' &&
        rawContentVal &&
        rawContentVal !== '-' &&
        /^https?:\/\//i.test(rawContentVal) &&
        rawThumbInput.toLowerCase() === rawContentVal.toLowerCase()
      ) {
        showToast('⚠️ Thumbnail URL and Video / Material URL must be different. Please enter a separate cover image URL.');
        return;
      }
      if (
        type.toLowerCase() !== 'audio' &&
        rawThumbInput &&
        (/\.(mp4|webm|mkv|mov|avi|m3u8)(\?.*)?$/i.test(rawThumbInput) || /youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts/i.test(rawThumbInput))
      ) {
        showToast('⚠️ Please paste an image URL in the Thumbnail field (not a video link).');
        return;
      }
      const editIdSnapshot = editingMaterialId ? String(editingMaterialId).trim() : '';
      let preservedMergedTracks = [];
      if (editIdSnapshot) {
        const matchByEditId = (m) => String(m.ID || m.id || '').trim() === editIdSnapshot;
        const prevEditMat =
          (Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials.find(matchByEditId) : null) ||
          (Array.isArray(portalState.materialsData) ? portalState.materialsData.find(matchByEditId) : null);
        if (prevEditMat) {
          const parsedDirectTracks = window._parseMergedAudioTracksArray(prevEditMat.MergedAudioTracks);
          if (parsedDirectTracks.length > 0) {
            preservedMergedTracks = parsedDirectTracks;
          } else {
            try {
              const pm = prevEditMat.ExtraMetaJson && prevEditMat.ExtraMetaJson !== '-'
                ? (typeof prevEditMat.ExtraMetaJson === 'object' ? prevEditMat.ExtraMetaJson : JSON.parse(String(prevEditMat.ExtraMetaJson)))
                : {};
              const parsedMetaTracks = window._parseMergedAudioTracksArray(pm && pm.MergedAudioTracks);
              if (parsedMetaTracks.length > 0) preservedMergedTracks = parsedMetaTracks;
            } catch (_e) {}
          }
        }
      }
      const isAudioUploadSubmit = String(type || '').toLowerCase().replace(/[-_\s]/g, '').trim() === 'audio';
      const editedMergedTracks = (isAudioUploadSubmit && typeof window.getNormalizedAdminMergedAudioTracks === 'function')
        ? window.getNormalizedAdminMergedAudioTracks()
        : null;
      const mergedAudioTracksVal = Array.isArray(editedMergedTracks) ? editedMergedTracks : preservedMergedTracks;
      const origSnap = (editIdSnapshot && window.__rpEditingOriginalMaterial && String(window.__rpEditingOriginalMaterial.ID || window.__rpEditingOriginalMaterial.id || '').trim() === editIdSnapshot)
        ? window.__rpEditingOriginalMaterial
        : null;
      const safeClean = (v) => {
        const s = String(v ?? '').trim();
        return (!s || s === '-') ? '' : s;
      };
      const promotedPrimaryFromExtra = (isAudioUploadSubmit && !safeClean(rawContentVal) && mergedAudioTracksVal.length > 0)
        ? String(mergedAudioTracksVal[0].url || '').trim()
        : '';
      const resolvedContentOrUrl = safeClean(rawContentVal) || promotedPrimaryFromExtra || (origSnap ? safeClean(origSnap.ContentOrUrl || origSnap.MasterPassage || origSnap.ReferenceText || origSnap.Passage) : '') || rawContentVal;
      const resolvedThumbOrPassage = (type.toLowerCase() === 'audio')
        ? (safeClean(audioPassage) || (origSnap ? safeClean(origSnap.ThumbnailUrl || origSnap.MasterPassage || origSnap.ReferenceText || origSnap.Passage) : '') || audioPassage)
        : (safeClean(rawThumbInput) || (origSnap ? safeClean(origSnap.ThumbnailUrl) : '') || DEFAULT_LOGO_URL);
      const resolvedLogoUrl = safeClean(logoUrl) || (origSnap ? safeClean(origSnap.LogoUrl) : '') || logoUrl;
      const rawAttachedPdfInput = document.getElementById('adm-upload-attached-pdf')?.value.trim() || '';
      const isVideoUploadType = ['videocourse', 'video', 'videos'].includes(String(type || '').toLowerCase().replace(/[-_\s]/g, '').trim());
      const resolvedAttachedPdfUrl = isVideoUploadType ? (rawAttachedPdfInput || '') : '';
      const generalDlSpec = getAdminUploadDownloadableSpec();
      const rawPdfDlInput = String(document.getElementById('adm-upload-attached-pdf-downloadable')?.value || 'No').trim();
      const resolvedPdfDownloadable = (String(accessVal || '').toLowerCase().trim() === 'public')
        ? 'Yes'
        : ((generalDlSpec && generalDlSpec !== 'No')
            ? generalDlSpec
            : ((isVideoUploadType && resolvedAttachedPdfUrl && rawPdfDlInput.toLowerCase() !== 'no') ? rawPdfDlInput : 'No'));

      const preservedCreatedAt = (editIdSnapshot && origSnap && (origSnap.CreatedAt || origSnap.UploadedDate || origSnap.CreatedDate || origSnap.PostedDate))
        ? String(origSnap.CreatedAt || origSnap.UploadedDate || origSnap.CreatedDate || origSnap.PostedDate)
        : nowIso;
      const preservedUploadTs = (editIdSnapshot && origSnap && Number(origSnap._uploadTimestamp) > 0)
        ? Number(origSnap._uploadTimestamp)
        : (editIdSnapshot ? (Date.parse(preservedCreatedAt) || nowMs) : nowMs);

      const rawAudioBaseWpmInput = Number(document.getElementById('adm-upload-audio-base-wpm')?.value || 0);
      const origAudioBaseWpm = origSnap
        ? Number(origSnap.AudioBaseWpm || origSnap.audioBaseWpm || origSnap.BaseWpm || 0)
        : 0;
      const audioBaseWpmVal = type.toLowerCase() === 'audio'
        ? (Number.isFinite(rawAudioBaseWpmInput) && rawAudioBaseWpmInput >= 40 && rawAudioBaseWpmInput <= 250
            ? Math.round(rawAudioBaseWpmInput * 100) / 100
            : (Number.isFinite(origAudioBaseWpm) && origAudioBaseWpm >= 40 && origAudioBaseWpm <= 250 ? Math.round(origAudioBaseWpm * 100) / 100 : ''))
        : '';

      const payload = {
        id: editIdSnapshot || undefined,
        materialType: type,
        title: title,
        subtab: subtabVal,
        category: categoryVal,
        cbtEvalRuleKey: selectedCbtEvalRuleKey || undefined,
        contentOrUrl: resolvedContentOrUrl,
        thumbnailUrl: resolvedThumbOrPassage,
        logoUrl: resolvedLogoUrl,
        attachedPdfUrl: resolvedAttachedPdfUrl,
        pdfDownloadable: resolvedPdfDownloadable,
        accessLevel: accessVal,
        targetBatch: targetBatchVal,
        timeLimit: timeLimitVal,
        targetDate: document.getElementById('adm-upload-date')?.value || '-',
        medium: medium,
        difficulty: document.getElementById('adm-upload-difficulty')?.value || 'Medium',
        examDate: document.getElementById('adm-upload-exam-date')?.value || getLocalDateString(),
        publishAt: publishAtVal,
        expireAt: expireAtVal,
        autoDeleteDays: autoDeleteDaysVal,
        autoDeleteAt: autoDeleteAtVal,
        mediaStartTime: mediaStartTimeVal,
        mediaEndTime: mediaEndTimeVal,
        audioBaseWpm: audioBaseWpmVal,
        mergedAudioTracks: mergedAudioTracksVal,
        createdAt: preservedCreatedAt,
        _uploadTimestamp: preservedUploadTs
      };

      const action = editIdSnapshot ? 'updateMaterial' : 'uploadMaterial';
      let res = null;
      try {
        res = await apiCall(action, payload);
        if (editIdSnapshot && res && !res.success && String(res.message || '').toLowerCase().includes('not found')) {
          res = await apiCall('uploadMaterial', payload);
        }
        showToast((res && res.message) || (res && res.success ? (editIdSnapshot ? 'Material updated successfully!' : 'Material saved successfully!') : 'Could not save material. Your entered details have been kept so you can retry.'));

        if (res && !res.success) {
          if (res.sessionInvalid || /authentication\s*required|not\s*authori[sz]ed|session\s*expired/i.test(String(res.message || ''))) {
            showToast('⚠️ Session check failed while saving. Your form inputs were NOT cleared — please sign in again or retry in a moment.');
          }
          return res;
        }

        if (res && res.success) {
          const resolvedMatId = String(res.id || res.materialId || editIdSnapshot || ('MAT-' + nowMs)).trim();
          const finalContentUrl = res.contentOrUrl || payload.contentOrUrl;
          const finalThumbUrl = res.thumbnailUrl || payload.thumbnailUrl;
          const finalAttachedPdfUrl = (res.attachedPdfUrl && res.attachedPdfUrl !== '-') ? res.attachedPdfUrl : (resolvedAttachedPdfUrl || '-');
          const finalPdfDownloadable = res.pdfDownloadable ? String(res.pdfDownloadable).trim() : resolvedPdfDownloadable;
          const newMatObj = {
            ID: resolvedMatId,
            Type: type,
            Title: payload.title,
            Subtab: payload.subtab,
            Category: payload.category,
            CbtEvalRuleKey: selectedCbtEvalRuleKey || '',
            ContentOrUrl: finalContentUrl,
            ThumbnailUrl: finalThumbUrl,
            LogoUrl: res.logoUrl || payload.logoUrl,
            AttachedPdfUrl: finalAttachedPdfUrl,
            PdfDownloadable: finalPdfDownloadable,
            HasAttachedPdf: Boolean(finalAttachedPdfUrl && finalAttachedPdfUrl !== '-'),
            AccessLevel: payload.accessLevel,
            TargetBatch: payload.targetBatch,
            TimeLimit: payload.timeLimit,
            TargetDate: payload.targetDate,
            Medium: payload.medium,
            Difficulty: payload.difficulty,
            ExamDate: payload.examDate,
            PublishAt: publishAtVal || '-',
            ExpireAt: expireAtVal || '-',
            AutoDeleteDays: autoDeleteDaysVal || '-',
            AutoDeleteAt: autoDeleteAtVal || '-',
            MediaStartTime: mediaStartTimeVal,
            MediaEndTime: mediaEndTimeVal,
            AudioBaseWpm: audioBaseWpmVal,
            MergedAudioTracks: mergedAudioTracksVal,
            ExtraMetaJson: JSON.stringify({
              TargetBatch: payload.targetBatch,
              CbtEvalRuleKey: selectedCbtEvalRuleKey || '',
              PublishAt: publishAtVal,
              ExpireAt: expireAtVal,
              AutoDeleteDays: autoDeleteDaysVal,
              AutoDeleteAt: autoDeleteAtVal,
              MediaStartTime: mediaStartTimeVal,
              MediaEndTime: mediaEndTimeVal,
              AudioBaseWpm: audioBaseWpmVal,
              MergedAudioTracks: mergedAudioTracksVal,
              PdfDownloadable: finalPdfDownloadable
            }),
            CreatedAt: preservedCreatedAt,
            UploadedDate: preservedCreatedAt,
            _uploadTimestamp: preservedUploadTs
          };
          if (editIdSnapshot) {
            const replaceInArr = (arr, itemObj = newMatObj) => {
              if (!Array.isArray(arr)) return;
              const idx = arr.findIndex(x => String(x.ID || x.id || '').trim() === editIdSnapshot || String(x.ID || x.id || '').trim() === resolvedMatId);
              if (idx !== -1) {
                const prev = arr[idx] || {};
                arr[idx] = {
                  ...prev,
                  ...itemObj,
                  CreatedAt: prev.CreatedAt || itemObj.CreatedAt,
                  UploadedDate: prev.UploadedDate || itemObj.UploadedDate,
                  CreatedDate: prev.CreatedDate || itemObj.CreatedDate,
                  PostedDate: prev.PostedDate || itemObj.PostedDate,
                  _uploadTimestamp: prev._uploadTimestamp || itemObj._uploadTimestamp
                };
              } else {
                arr.unshift(itemObj);
              }
            };
            replaceInArr(portalState.materialsData);
            if (portalState.globalData) replaceInArr(portalState.globalData.materials);
            if (portalState.adminData) replaceInArr(portalState.adminData.materials);
            if (normalizedType === 'homework' && portalState.globalData && Array.isArray(portalState.globalData.homework)) {
              replaceInArr(portalState.globalData.homework, {
                ID: resolvedMatId,
                Title: payload.title,
                Details: finalContentUrl,
                TargetDate: payload.targetDate,
                TargetBatch: payload.targetBatch || 'ALL_BATCHES',
                CreatedDate: preservedCreatedAt,
                PublishAt: publishAtVal || '-',
                ExpireAt: expireAtVal || '-',
                AutoDeleteDays: autoDeleteDaysVal || '-',
                AutoDeleteAt: autoDeleteAtVal || '-'
              });
            }
            if ((normalizedType === 'announcement' || normalizedType === 'announcements') && portalState.globalData && Array.isArray(portalState.globalData.announcements)) {
              replaceInArr(portalState.globalData.announcements, {
                ID: resolvedMatId,
                Title: payload.title,
                Content: finalContentUrl,
                PostedDate: preservedCreatedAt,
                TargetBatch: payload.targetBatch || 'ALL_BATCHES',
                PublishAt: publishAtVal || '-',
                ExpireAt: expireAtVal || '-',
                AutoDeleteDays: autoDeleteDaysVal || '-',
                AutoDeleteAt: autoDeleteAtVal || '-'
              });
            }
          } else {
            const targetPools = new Set();
            if (Array.isArray(portalState.materialsData)) targetPools.add(portalState.materialsData);
            if (portalState.globalData && Array.isArray(portalState.globalData.materials)) targetPools.add(portalState.globalData.materials);
            if (portalState.adminData) {
              if (!Array.isArray(portalState.adminData.materials)) portalState.adminData.materials = [];
              targetPools.add(portalState.adminData.materials);
            }
            targetPools.forEach((arr) => {
              const dupIdx = arr.findIndex(x => String(x.ID || x.id || '').trim() === resolvedMatId);
              if (dupIdx === -1) arr.unshift(newMatObj);
              else arr[dupIdx] = { ...arr[dupIdx], ...newMatObj };
            });
            if (normalizedType === 'homework' && portalState.globalData && Array.isArray(portalState.globalData.homework)) {
              portalState.globalData.homework.unshift({
                ID: resolvedMatId,
                Title: payload.title,
                Details: finalContentUrl,
                TargetDate: payload.targetDate,
                TargetBatch: payload.targetBatch || 'ALL_BATCHES',
                CreatedDate: nowIso,
                PublishAt: publishAtVal || '-',
                ExpireAt: expireAtVal || '-',
                AutoDeleteDays: autoDeleteDaysVal || '-',
                AutoDeleteAt: autoDeleteAtVal || '-'
              });
            }
            if ((normalizedType === 'announcement' || normalizedType === 'announcements') && portalState.globalData && Array.isArray(portalState.globalData.announcements)) {
              portalState.globalData.announcements.unshift({
                ID: resolvedMatId,
                Title: payload.title,
                Content: finalContentUrl,
                PostedDate: nowIso,
                TargetBatch: payload.targetBatch || 'ALL_BATCHES',
                PublishAt: publishAtVal || '-',
                ExpireAt: expireAtVal || '-',
                AutoDeleteDays: autoDeleteDaysVal || '-',
                AutoDeleteAt: autoDeleteAtVal || '-'
              });
            }
          }
          _lastAdminDataLoadedAt = 0;
          saveFastPortalCache();
          saveAdminDataToFastCache(portalState.adminData);
          if (typeof renderAdminMaterialsTable === 'function') renderAdminMaterialsTable();
          if (normalizedType === 'homework' && typeof window.renderHomework === 'function') window.renderHomework();
          if ((normalizedType === 'announcement' || normalizedType === 'announcements') && typeof window.renderAnnouncements === 'function') window.renderAnnouncements();
          if (typeof populateLiveTestMaterialOptions === 'function') populateLiveTestMaterialOptions();
          // Render only the uploaded material type (and active tab if it differs) so uploads stay instantaneous
          const runTypeRender = (tKey) => {
            try {
              if (tKey === 'pitman' && typeof renderPitmanList === 'function') renderPitmanList();
              else if ((tKey === 'word' || tKey === 'words') && typeof renderWords === 'function') renderWords();
              else if ((tKey === 'video' || tKey === 'videos' || tKey === 'videocourse') && typeof renderVideoCourseList === 'function') renderVideoCourseList();
              else if (typeof renderMaterialsList === 'function' && ['pdf', 'audio', 'typingtest', 'cbttest'].includes(tKey)) renderMaterialsList(tKey);
            } catch (e) {}
          };
          runTypeRender(normalizedType);
          const activeTabNorm = String(portalState.activeTab || '').toLowerCase().trim();
          if (activeTabNorm && activeTabNorm !== normalizedType && activeTabNorm !== 'admin') {
            requestAnimationFrame(() => runTypeRender(activeTabNorm));
          }

          if (typeof pushPortalNotification === 'function') {
            const tabRouteMap = {
              pdf: 'pdf',
              audio: 'audio',
              pitman: 'pitman',
              word: 'words',
              words: 'words',
              typingtest: 'typingtest',
              learningtyping: 'learningtyping',
              cbttest: 'cbttest',
              video: 'videocourse',
              videos: 'videocourse',
              homework: 'dashboard',
              announcement: 'dashboard',
              announcements: 'dashboard'
            };
            const typeLabelMap = {
              pdf: 'PDF Material',
              audio: 'Audio Dictation',
              pitman: 'Pitman Exercise',
              word: 'Shorthand Word',
              words: 'Shorthand Word',
              typingtest: 'Typing Test',
              learningtyping: 'Learning Passage',
              cbttest: 'CBT Exam',
              video: 'Video Lecture',
              videos: 'Video Lecture',
              homework: 'Homework',
              announcement: 'Live Alert',
              announcements: 'Live Alert'
            };
            const targetTab = tabRouteMap[normalizedType] || 'dashboard';
            const cleanTypeLabel = typeLabelMap[normalizedType] || 'Study Material';
            const matIdStr = String(newMatObj.ID || '').trim();
            if (!editIdSnapshot && matIdStr) {
              try {
                const nm = JSON.parse(localStorage.getItem('steno_notified_upload_ids_24h') || '{}') || {};
                nm[matIdStr] = nowMs;
                localStorage.setItem('steno_notified_upload_ids_24h', JSON.stringify(nm));
              } catch (_nmErr) {}
            }
            const cleanCategory = (payload.subtab && payload.subtab !== '-') ? String(payload.subtab).trim() : 'General';
            const cleanMedium = (payload.medium && payload.medium !== '-') ? String(payload.medium).trim() : '';
            const metaLine = [cleanCategory, cleanMedium].filter(Boolean).join(' · ');
            pushPortalNotification({
              id: editIdSnapshot ? `UP-EDIT-${matIdStr}-${nowMs}` : `UP-${matIdStr}`,
              type: 'upload',
              icon: 'fa-cloud-arrow-up',
              color: '#2563eb',
              title: editIdSnapshot ? `Updated ${cleanTypeLabel}: ${payload.title}` : `New ${cleanTypeLabel}: ${payload.title}`,
              body: metaLine || 'Available now',
              targetTab: targetTab,
              createdAtMs: nowMs
            });
          }
          if (normalizedType === 'learningtyping' && typeof initLearningTypingTutor === 'function') {
            initLearningTypingTutor();
          }
          if (typeof window.autoDispatchTelegramPortalData === 'function' && !editIdSnapshot) {
            window.autoDispatchTelegramPortalData(
              `NEW ${type.toUpperCase()}`,
              `${payload.title} (${payload.subtab || 'General'} · ${payload.medium || 'English'})`,
              payload.targetBatch || ''
            );
          }
          // Only clear form fields after a confirmed successful save so failed/busy uploads never wipe user input
          cancelEditingMaterial(true, true);
          setTimeout(() => { try { loadAdminData(true); } catch (_adReloadErr) {} }, 1500);
        }
      } catch (uploadErr) {
        console.error('Material upload error:', uploadErr);
        showToast('⚠️ Upload failed due to a temporary error. Your entered details have been kept — please try again.');
      }
      });
    }

export function editMaterialItem(id) {
      const targetId = String(id || '').trim();
      const pools = [
        ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : []),
        ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
        ...(Array.isArray(portalState.globalData?.materials) ? portalState.globalData.materials : [])
      ];
      const matches = pools.filter(m => String(m.ID || m.id || '').trim() === targetId);
      if (!matches.length) {
        showToast('Could not locate this material for editing. Refreshing catalog...');
        loadAdminData(true, { forceFresh: true });
        return;
      }

      // Merge all pool copies preferring the longest/non-empty value for every field so original master passages are NEVER missed!
      const cleanVal = (v) => {
        const s = String(v ?? '').trim();
        return (!s || s === '-' || s === 'undefined' || s === 'null') ? '' : s;
      };
      const item = matches.reduce((acc, cur) => {
        const merged = { ...acc };
        for (const [k, v] of Object.entries(cur || {})) {
          const curStr = cleanVal(v);
          const prevStr = cleanVal(merged[k]);
          if (Array.isArray(v) && v.length > (Array.isArray(merged[k]) ? merged[k].length : 0)) {
            merged[k] = v;
          } else if (curStr.length > prevStr.length) {
            merged[k] = v;
          } else if (merged[k] === undefined) {
            merged[k] = v;
          }
        }
        return merged;
      }, {});
      const curEditRole = String(portalState.currentUser?.role || '').toLowerCase().trim();
      if (curEditRole === 'admin') {
        const rawEditPerms = getEffectiveAdminRawPermissionsString(portalState.currentUser);
        const editCheck = canAdminEditMaterialItem(rawEditPerms, item, curEditRole);
        if (!editCheck.allowed) {
          showToast(`🔒 View-Only: ${editCheck.reason || 'You can only edit materials inside your entitled batch & upload type scope.'}`, true);
          return;
        }
      } else if (curEditRole !== 'superadmin') {
        showToast('Forbidden: Only Admin or Superadmin can edit materials.', true);
        return;
      }
      window.__rpEditingOriginalMaterial = { ...item };

      // Ensure the Upload / Edit Material Studio panel is visible when clicking Edit from Existing Materials Directory
      if (typeof window.switchAdminInnerSubtab === 'function') {
        window.switchAdminInnerSubtab('content', 'upload');
      }

      editingMaterialId = String(item.ID || item.id || targetId).trim();
      const typeSelect = document.getElementById('adm-upload-type');
      if (typeSelect) {
        const rawItemType = String(item.Type || 'pdf').trim();
        const matchOpt = Array.from(typeSelect.options).find(o => o.value.toLowerCase() === rawItemType.toLowerCase());
        typeSelect.value = matchOpt ? matchOpt.value : rawItemType;
      }
      adjustAdminUploadForm();

      let parsedMetaEarly = {};
      try {
        if (item.ExtraMetaJson && item.ExtraMetaJson !== '-') parsedMetaEarly = JSON.parse(String(item.ExtraMetaJson));
      } catch (_e) {}

      const normalizedType = (item && item.Type !== undefined && item.Type !== null) ? String(item.Type).toLowerCase().replace(/[-_\s]/g, '').trim() : '';
      const titleEl = document.getElementById('adm-upload-title');
      const urlEl = document.getElementById('adm-upload-url');
      if (titleEl) titleEl.value = item.Title || '';
      if (urlEl) {
        let loadedContent = cleanVal(item.ContentOrUrl)
          || cleanVal(item.Content)
          || cleanVal(item.Url)
          || cleanVal(item.AudioUrl)
          || cleanVal(item.MasterPassage)
          || cleanVal(item.ReferenceText)
          || cleanVal(item.Passage)
          || cleanVal(parsedMetaEarly.contentOrUrl)
          || cleanVal(parsedMetaEarly.masterPassage)
          || '';
        if (normalizedType === 'cbttest' && Array.isArray(item.CbtQuestions) && item.CbtQuestions.length > 0 && (!loadedContent || String(loadedContent).startsWith('CBT_SHEET:'))) {
          loadedContent = JSON.stringify(item.CbtQuestions, null, 2);
        }
        urlEl.value = loadedContent === '-' ? '' : loadedContent;
        const cbtLinkInp = document.getElementById('adm-cbt-json-link-input');
        const cbtLinkStatus = document.getElementById('adm-cbt-json-link-status');
        if (cbtLinkInp) {
          const isRemoteCbtLink = normalizedType === 'cbttest' && /^https?:\/\//i.test(String(loadedContent || '').trim());
          cbtLinkInp.value = isRemoteCbtLink ? String(loadedContent).trim() : '';
          if (cbtLinkStatus) {
            cbtLinkStatus.style.color = isRemoteCbtLink ? '#059669' : 'var(--text-muted)';
            cbtLinkStatus.textContent = isRemoteCbtLink
              ? 'Linked remote JSON URL loaded. Click "Verify & Use JSON Link" to test it.'
              : 'Paste any public JSON file URL above (or directly in the Questions box below). Questions will load automatically when students launch this test.';
          }
        }
      }

      const isAudioType = normalizedType === 'audio';
      const resolvedAudioPassage = cleanVal(item.ThumbnailUrl)
        || cleanVal(item.MasterPassage)
        || cleanVal(item.ReferenceText)
        || cleanVal(item.Passage)
        || cleanVal(item.AudioPassage)
        || cleanVal(parsedMetaEarly.masterPassage)
        || cleanVal(parsedMetaEarly.referenceText)
        || '';
      if (document.getElementById('adm-upload-thumb')) document.getElementById('adm-upload-thumb').value = isAudioType ? '' : (cleanVal(item.ThumbnailUrl) || '');
      if (document.getElementById('adm-upload-audio-passage')) document.getElementById('adm-upload-audio-passage').value = isAudioType ? resolvedAudioPassage : '';
      if (document.getElementById('adm-upload-logo')) document.getElementById('adm-upload-logo').value = cleanVal(item.LogoUrl) || '';
      if (document.getElementById('adm-upload-attached-pdf')) document.getElementById('adm-upload-attached-pdf').value = cleanVal(item.AttachedPdfUrl || item.attachedPdfUrl || parsedMetaEarly.AttachedPdfUrl) || '';
      const rawDl = cleanVal(item.PdfDownloadable || item.pdfDownloadable || parsedMetaEarly.PdfDownloadable || parsedMetaEarly.pdfDownloadable);
      setAdminUploadDownloadableSpec(rawDl || 'No');

      // If content or audio master passage is streamed/missing locally, hydrate full record directly from backend!
      const needsStreamHydrate = (
        !cleanVal(urlEl?.value) ||
        String(urlEl?.value || '').startsWith('STREAM_REF:') ||
        String(urlEl?.value || '').startsWith('CBT_SHEET:') ||
        (isAudioType && !cleanVal(document.getElementById('adm-upload-audio-passage')?.value))
      );
      if (needsStreamHydrate && typeof apiCall === 'function') {
        apiCall('getStreamRecord', { collection: 'materials', id: editingMaterialId, includeScheduled: true }, true).then((sRes) => {
          const rec = (sRes && (sRes.record || sRes.material || sRes.data)) || null;
          if (!rec || editingMaterialId !== String(item.ID || item.id || targetId).trim()) return;
          const freshContent = cleanVal(rec.ContentOrUrl || rec.MasterPassage || rec.ReferenceText || rec.Passage);
          if (urlEl && freshContent && (!cleanVal(urlEl.value) || String(urlEl.value).startsWith('STREAM_REF:') || String(urlEl.value).startsWith('CBT_SHEET:'))) {
            urlEl.value = freshContent;
          }
          if (isAudioType) {
            const apEl = document.getElementById('adm-upload-audio-passage');
            const freshPass = cleanVal(rec.ThumbnailUrl || rec.MasterPassage || rec.ReferenceText || rec.Passage);
            if (apEl && freshPass && !cleanVal(apEl.value)) apEl.value = freshPass;
          }
          const pdfEl = document.getElementById('adm-upload-attached-pdf');
          if (pdfEl && !cleanVal(pdfEl.value)) {
            const freshPdf = cleanVal(rec.AttachedPdfUrl || rec.attachedPdfUrl);
            if (freshPdf) pdfEl.value = freshPdf;
          }
          const freshDl = cleanVal(rec.PdfDownloadable || rec.pdfDownloadable);
          if (freshDl) {
            setAdminUploadDownloadableSpec(freshDl);
          }
          window.__rpEditingOriginalMaterial = { ...window.__rpEditingOriginalMaterial, ...rec };
          if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
          if (isAudioType && typeof autoCalculateAudioWordsAndStrokes === 'function') autoCalculateAudioWordsAndStrokes();
        }).catch(() => {});
      }

      const subtabEl = document.getElementById('adm-upload-subtab');
      if (subtabEl) {
        const savedSub = String(item.Subtab || '').trim();
        if (savedSub && savedSub !== '-') {
          let matchSubOpt = Array.from(subtabEl.options).find(o => o.value === savedSub || o.value.toLowerCase() === savedSub.toLowerCase());
          if (!matchSubOpt) {
            matchSubOpt = document.createElement('option');
            matchSubOpt.value = savedSub;
            matchSubOpt.textContent = savedSub;
            subtabEl.appendChild(matchSubOpt);
          }
          subtabEl.value = matchSubOpt.value;
        } else {
          subtabEl.value = '';
        }
      }

      if (document.getElementById('adm-upload-category')) document.getElementById('adm-upload-category').value = (item.Category && item.Category !== '-') ? item.Category : '';

      if (normalizedType === 'learningtyping') {
        const rawCat = String(item.Category || '');
        const [secPart, zonePart] = rawCat.split('::');
        const targetSecEl = document.getElementById('adm-upload-learning-target-sec');
        if (targetSecEl) {
          if (secPart === 'studio_only') targetSecEl.value = 'studio';
          else if (secPart === 'passages_only') targetSecEl.value = 'passages';
          else targetSecEl.value = 'both';
        }
        const focusEl = document.getElementById('adm-upload-finger-row-focus');
        if (focusEl && zonePart) {
          if (!Array.from(focusEl.options).some(o => o.value === zonePart)) {
            const zOpt = document.createElement('option');
            zOpt.value = zonePart;
            zOpt.textContent = zonePart;
            focusEl.appendChild(zOpt);
          }
          focusEl.value = zonePart;
        }
      }

      if (normalizedType === 'cbttest') {
        const savedCbtRule = item.CbtEvalRuleKey || item.cbtEvalRuleKey || (String(item.Category || '').startsWith('cbttest') ? item.Category : '');
        populateUploadCbtEvalRulesDropdown(savedCbtRule);
      }
      setAdminUploadSelectedBatches(item.TargetBatch || item.targetBatch || 'ALL');

      const isAccessHidden = ['homework', 'announcement', 'announcements', 'video', 'videos'].includes(normalizedType);
      if (document.getElementById('adm-upload-access')) {
        document.getElementById('adm-upload-access').value = isAccessHidden ? 'public' : (item.AccessLevel || 'user');
      }
      syncAdminUploadDownloadPermVisibility(normalizedType);

      if (document.getElementById('adm-upload-time-limit')) document.getElementById('adm-upload-time-limit').value = item.TimeLimit && item.TimeLimit !== '-' ? item.TimeLimit : '';
      if (document.getElementById('adm-upload-medium')) document.getElementById('adm-upload-medium').value = (item.Medium && item.Medium !== '-') ? item.Medium : 'English';
      if (document.getElementById('adm-upload-difficulty')) document.getElementById('adm-upload-difficulty').value = (item.Difficulty && item.Difficulty !== '-') ? item.Difficulty : 'Medium';
      if (document.getElementById('adm-upload-exam-date')) document.getElementById('adm-upload-exam-date').value = formatLocalDate(item.ExamDate) || '';
      if (document.getElementById('adm-upload-date')) {
        const hwDateSource = (item.TargetDate && item.TargetDate !== '-') ? item.TargetDate : (normalizedType === 'homework' ? item.Subtab : '');
        document.getElementById('adm-upload-date').value = formatLocalDate(hwDateSource) || '';
      }
      let parsedMeta = {};
      try {
        if (item.ExtraMetaJson && item.ExtraMetaJson !== '-') parsedMeta = JSON.parse(String(item.ExtraMetaJson));
      } catch (e) {}
      const toLocalInput = (val) => {
        if (!val || val === '-') return '';
        const s = String(val).trim();
        const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(s);
        const isoLike = !hasTz && s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
        if (isoLike) return `${isoLike[1]}T${isoLike[2]}`;
        const d = new Date(s);
        if (isNaN(d.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };
      const editPubVal = toLocalInput(parsedMeta.PublishAt || item.PublishAt);
      const editExpVal = toLocalInput(parsedMeta.ExpireAt || item.ExpireAt);
      const editAutoDelDays = (parsedMeta.AutoDeleteDays && parsedMeta.AutoDeleteDays !== '-') ? parsedMeta.AutoDeleteDays : ((item.AutoDeleteDays && item.AutoDeleteDays !== '-') ? item.AutoDeleteDays : (parsedMeta.AutoDeleteAt || item.AutoDeleteAt ? 'custom' : ''));
      const editAutoDelAt = toLocalInput(parsedMeta.AutoDeleteAt || item.AutoDeleteAt);
      if (document.getElementById('adm-upload-publish-at')) document.getElementById('adm-upload-publish-at').value = editPubVal;
      if (document.getElementById('adm-upload-expire-at')) document.getElementById('adm-upload-expire-at').value = editExpVal;
      if (document.getElementById('adm-upload-autodelete-days')) document.getElementById('adm-upload-autodelete-days').value = editAutoDelDays;
      const editAutoDelAtEl = document.getElementById('adm-upload-autodelete-at');
      if (editAutoDelAtEl) {
        editAutoDelAtEl.value = editAutoDelAt;
        editAutoDelAtEl.disabled = Boolean(editAutoDelDays && editAutoDelDays !== 'custom');
      }
      toggleAdminScheduleOptions(Boolean(editPubVal || editExpVal || editAutoDelDays || editAutoDelAt));
      if (document.getElementById('adm-upload-media-start')) {
        document.getElementById('adm-upload-media-start').value = normalizeMediaClipTimeValue(parsedMeta.MediaStartTime) || normalizeMediaClipTimeValue(item.MediaStartTime) || '';
      }
      if (document.getElementById('adm-upload-media-end')) {
        document.getElementById('adm-upload-media-end').value = normalizeMediaClipTimeValue(parsedMeta.MediaEndTime) || normalizeMediaClipTimeValue(item.MediaEndTime) || '';
      }
      const editAudioBaseWpmEl = document.getElementById('adm-upload-audio-base-wpm');
      if (editAudioBaseWpmEl) {
        const wpmRaw = Number(parsedMeta.AudioBaseWpm || item.AudioBaseWpm || item.audioBaseWpm || item.BaseWpm || 0);
        editAudioBaseWpmEl.value = (Number.isFinite(wpmRaw) && wpmRaw >= 40 && wpmRaw <= 250) ? String(Math.round(wpmRaw * 100) / 100) : '';
      }

      const directEditTracks = window._parseMergedAudioTracksArray(item.MergedAudioTracks);
      const existingMergedTracks = directEditTracks.length > 0
        ? directEditTracks
        : window._parseMergedAudioTracksArray(parsedMeta && parsedMeta.MergedAudioTracks);
      const primaryAudioUrlForDedup = String(urlEl ? urlEl.value : (item.VoiceUrl || item.AudioUrl || item.ContentOrUrl || '')).trim().toLowerCase();
      const primaryStartForDedup = normalizeMediaClipTimeValue(item.MediaStartTime || parsedMeta.MediaStartTime) || '';
      const primaryEndForDedup = normalizeMediaClipTimeValue(item.MediaEndTime || parsedMeta.MediaEndTime) || '';
      const filteredExistingMergedTracks = existingMergedTracks.filter((tr, idx) => {
        if (!tr || !tr.url) return false;
        const trUrl = String(tr.url || '').trim().toLowerCase();
        const trStart = normalizeMediaClipTimeValue(tr.startTime !== undefined && tr.startTime !== '' ? tr.startTime : tr.startSec) || '';
        const trEnd = normalizeMediaClipTimeValue(tr.endTime !== undefined && tr.endTime !== '' ? tr.endTime : tr.endSec) || '';
        if (idx === 0 && primaryAudioUrlForDedup && trUrl === primaryAudioUrlForDedup && trStart === primaryStartForDedup && trEnd === primaryEndForDedup) {
          return false;
        }
        return true;
      });
      window.admMergedAudioTracksDraft = isAudioType
        ? filteredExistingMergedTracks.map((tr, idx) => ({
            title: String(tr.title || `Voice ${idx + 2}`).trim(),
            url: String(tr.url || '').trim(),
            startTime: normalizeMediaClipTimeValue(tr.startTime !== undefined && tr.startTime !== '' ? tr.startTime : tr.startSec) || '',
            endTime: normalizeMediaClipTimeValue(tr.endTime !== undefined && tr.endTime !== '' ? tr.endTime : tr.endSec) || ''
          }))
        : [];
      if (isAudioType && typeof window.renderAdminMergedAudioTracksEditor === 'function') {
        window.renderAdminMergedAudioTracksEditor();
      }

      const submitBtn = document.getElementById('adm-upload-submit-btn');
      if (submitBtn) submitBtn.innerText = 'Update Material';
      const cancelBtn = document.getElementById('adm-upload-cancel-btn');
      if (cancelBtn) cancelBtn.innerHTML = '<i class="fa-solid fa-xmark"></i> Cancel Edit';
      autoCalculateWordsAndStrokes();
      if (isAudioType && typeof autoCalculateAudioWordsAndStrokes === 'function') autoCalculateAudioWordsAndStrokes();
      syncAdminUploadSubmitButtonState();
      document.getElementById('admin-content-upload-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast(`Editing Material: ${item.Title || item.ID}`);
    }

function _updateAdminUploadDlLiveBadgeAndSyncVideoPdf(specStr) {
      const badge = document.getElementById('adm-upload-dl-live-badge');
      const parsed = parseMaterialDownloadRolesSpec(specStr || 'No');
      if (badge) {
        if (parsed.mode === 'YES') {
          badge.innerHTML = '<i class="fa-solid fa-download"></i> Download Enabled (All Roles)';
          badge.style.background = 'rgba(5,150,105,0.12)';
          badge.style.color = '#059669';
          badge.style.borderColor = 'rgba(5,150,105,0.35)';
        } else if (parsed.mode === 'ROLES') {
          const roleLabels = parsed.roles.map(r => r.charAt(0).toUpperCase() + r.slice(1)).join(', ');
          badge.innerHTML = `<i class="fa-solid fa-download"></i> Download Enabled (${escapeHtml(roleLabels)})`;
          badge.style.background = 'rgba(2,132,199,0.12)';
          badge.style.color = '#0284c7';
          badge.style.borderColor = 'rgba(2,132,199,0.35)';
        } else {
          badge.innerHTML = '<i class="fa-solid fa-lock"></i> Default: View-Only (No Download)';
          badge.style.background = 'rgba(220,38,38,0.1)';
          badge.style.color = '#dc2626';
          badge.style.borderColor = 'rgba(220,38,38,0.28)';
        }
      }
      const pdfDlSel = document.getElementById('adm-upload-attached-pdf-downloadable');
      if (pdfDlSel) {
        const matchOpt = Array.from(pdfDlSel.options).find(o => o.value === specStr);
        pdfDlSel.value = matchOpt ? matchOpt.value : (parsed.mode === 'YES' ? 'Yes' : (parsed.mode === 'ROLES' ? `ROLES:${parsed.roles.join(',')}` : 'No'));
      }
    }

export function onAdminUploadDownloadableChange() {
      const sel = document.getElementById('adm-upload-downloadable');
      const wrap = document.getElementById('adm-upload-download-roles-wrap');
      const val = String(sel?.value || 'No').trim();
      if (wrap) wrap.style.display = (val === 'No') ? 'none' : 'flex';
      const chks = document.querySelectorAll('#adm-upload-download-roles-wrap .adm-upload-dl-role-chk');
      if (val === 'No') {
        chks.forEach(c => { c.checked = false; });
      } else if (val === 'Yes') {
        chks.forEach(c => { c.checked = true; });
      } else if (val.toUpperCase().startsWith('ROLES:')) {
        const parsed = parseMaterialDownloadRolesSpec(val);
        const roleSet = new Set(parsed.roles);
        chks.forEach(c => {
          c.checked = roleSet.has(String(c.value || '').trim().toLowerCase());
        });
      }
      _updateAdminUploadDlLiveBadgeAndSyncVideoPdf(getAdminUploadDownloadableSpec());
    }
window.onAdminUploadDownloadableChange = onAdminUploadDownloadableChange;

export function onAdminUploadDlRoleCheckboxChange() {
      const sel = document.getElementById('adm-upload-downloadable');
      const roles = Array.from(document.querySelectorAll('#adm-upload-download-roles-wrap .adm-upload-dl-role-chk:checked'))
        .map(c => String(c.value || '').trim().toLowerCase())
        .filter(r => r === 'user' || r === 'member' || r === 'admin');
      let spec = 'No';
      if (roles.length === 3) {
        spec = 'Yes';
      } else if (roles.length > 0) {
        const ordered = ['user', 'member', 'admin'].filter(r => roles.includes(r));
        spec = (ordered.length === 2 && ordered[0] === 'member' && ordered[1] === 'admin')
          ? 'ROLES:member,admin'
          : `ROLES:${ordered.join(',')}`;
      }
      if (sel) {
        const matchOpt = Array.from(sel.options).find(o => o.value === spec);
        sel.value = matchOpt ? matchOpt.value : 'custom';
      }
      _updateAdminUploadDlLiveBadgeAndSyncVideoPdf(spec);
    }
window.onAdminUploadDlRoleCheckboxChange = onAdminUploadDlRoleCheckboxChange;

export function syncVideoPdfDownloadPermToMain(val) {
      setAdminUploadDownloadableSpec(val || 'No');
    }
window.syncVideoPdfDownloadPermToMain = syncVideoPdfDownloadPermToMain;

export function getAdminUploadDownloadableSpec() {
      const sel = document.getElementById('adm-upload-downloadable');
      const mode = String(sel?.value || 'No').trim();
      const roles = Array.from(document.querySelectorAll('#adm-upload-download-roles-wrap .adm-upload-dl-role-chk:checked'))
        .map(c => String(c.value || '').trim().toLowerCase())
        .filter(r => r === 'user' || r === 'member' || r === 'admin');
      if (mode === 'Yes' || roles.length === 3) return 'Yes';
      if (mode === 'No' && roles.length === 0) return 'No';
      if (mode.toUpperCase().startsWith('ROLES:')) {
        const parsed = parseMaterialDownloadRolesSpec(mode);
        if (parsed.roles.length === 3) return 'Yes';
        if (parsed.roles.length > 0) return `ROLES:${parsed.roles.join(',')}`;
      }
      if (roles.length > 0) {
        if (roles.length === 3) return 'Yes';
        return `ROLES:${roles.join(',')}`;
      }
      return 'No';
    }

export function setAdminUploadDownloadableSpec(rawSpec) {
      const sel = document.getElementById('adm-upload-downloadable');
      const parsed = parseMaterialDownloadRolesSpec(rawSpec);
      const chks = document.querySelectorAll('#adm-upload-download-roles-wrap .adm-upload-dl-role-chk');
      if (parsed.mode === 'YES') {
        if (sel) sel.value = 'Yes';
        chks.forEach(chk => { chk.checked = true; });
      } else if (parsed.mode === 'ROLES') {
        const roleSet = new Set(parsed.roles);
        chks.forEach(chk => {
          chk.checked = roleSet.has(String(chk.value || '').trim().toLowerCase());
        });
        const canonicalSpec = (parsed.roles.length === 2 && roleSet.has('member') && roleSet.has('admin'))
          ? 'ROLES:member,admin'
          : `ROLES:${parsed.roles.join(',')}`;
        if (sel) {
          const matchOpt = Array.from(sel.options).find(o => o.value === canonicalSpec);
          sel.value = matchOpt ? matchOpt.value : 'custom';
        }
      } else {
        if (sel) sel.value = 'No';
        chks.forEach(chk => { chk.checked = false; });
      }
      const wrap = document.getElementById('adm-upload-download-roles-wrap');
      if (wrap) wrap.style.display = (parsed.mode === 'NO') ? 'none' : 'flex';
      _updateAdminUploadDlLiveBadgeAndSyncVideoPdf(getAdminUploadDownloadableSpec());
    }

export function cancelEditingMaterial(silent = false, _bypassUnsavedGuard = false) {
      if (!silent && !_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
        const uploadCard = document.getElementById('admin-content-upload-card');
        if (uploadCard) {
          const ok = window.confirmDiscardUnsavedChanges(uploadCard, () => cancelEditingMaterial(silent, true));
          if (!ok) return;
        }
      }
      if (typeof window.markPortalScopeClean === 'function') window.markPortalScopeClean('#admin-content-upload-card', false);
      editingMaterialId = null;
      const typeSel = document.getElementById('adm-upload-type');
      if (typeSel) typeSel.selectedIndex = 0;
      const subtabSel = document.getElementById('adm-upload-subtab');
      if (subtabSel) subtabSel.value = '';
      if (document.getElementById('adm-upload-title')) document.getElementById('adm-upload-title').value = '';
      if (document.getElementById('adm-upload-url')) document.getElementById('adm-upload-url').value = '';
      if (document.getElementById('adm-upload-thumb')) document.getElementById('adm-upload-thumb').value = '';
      if (document.getElementById('adm-upload-audio-passage')) document.getElementById('adm-upload-audio-passage').value = '';
      if (document.getElementById('adm-upload-logo')) document.getElementById('adm-upload-logo').value = '';
      if (document.getElementById('adm-upload-attached-pdf')) document.getElementById('adm-upload-attached-pdf').value = '';
      if (document.getElementById('adm-upload-attached-pdf-downloadable')) document.getElementById('adm-upload-attached-pdf-downloadable').value = 'No';
      if (document.getElementById('adm-drive-video-pdf-file-input')) document.getElementById('adm-drive-video-pdf-file-input').value = '';
      const vidPdfStatusEl = document.getElementById('adm-drive-video-pdf-upload-status');
      if (vidPdfStatusEl) vidPdfStatusEl.textContent = '';
      if (document.getElementById('adm-upload-category')) document.getElementById('adm-upload-category').value = '';
      if (document.getElementById('adm-upload-cbt-eval-rule')) document.getElementById('adm-upload-cbt-eval-rule').value = '';
      if (document.getElementById('adm-cbt-json-link-input')) document.getElementById('adm-cbt-json-link-input').value = '';
      const cbtJsonSt = document.getElementById('adm-cbt-json-link-status');
      if (cbtJsonSt) {
        cbtJsonSt.style.color = 'var(--text-muted)';
        cbtJsonSt.textContent = 'Paste any public JSON file URL above (or directly in the Questions box below). Questions will load automatically when students launch this test.';
      }
      if (document.getElementById('adm-upload-access')) document.getElementById('adm-upload-access').value = 'user';
      setAdminUploadDownloadableSpec('No');
      setAdminUploadSelectedBatches('ALL');
      if (document.getElementById('adm-upload-medium')) document.getElementById('adm-upload-medium').value = '';
      if (document.getElementById('adm-upload-difficulty')) document.getElementById('adm-upload-difficulty').value = '';
      if (document.getElementById('adm-upload-exam-date')) document.getElementById('adm-upload-exam-date').value = '';
      if (document.getElementById('adm-upload-date')) document.getElementById('adm-upload-date').value = '';
      if (document.getElementById('adm-upload-time-limit')) document.getElementById('adm-upload-time-limit').value = '';
      if (document.getElementById('adm-upload-publish-at')) document.getElementById('adm-upload-publish-at').value = '';
      if (document.getElementById('adm-upload-expire-at')) document.getElementById('adm-upload-expire-at').value = '';
      if (document.getElementById('adm-upload-autodelete-days')) document.getElementById('adm-upload-autodelete-days').value = '';
      const resetAutoDelAt = document.getElementById('adm-upload-autodelete-at');
      if (resetAutoDelAt) { resetAutoDelAt.value = ''; resetAutoDelAt.disabled = false; }
      if (document.getElementById('adm-upload-media-start')) document.getElementById('adm-upload-media-start').value = '';
      if (document.getElementById('adm-upload-media-end')) document.getElementById('adm-upload-media-end').value = '';
      if (document.getElementById('adm-upload-audio-base-wpm')) document.getElementById('adm-upload-audio-base-wpm').value = '';
      if (document.getElementById('adm-drive-audio-file-input')) document.getElementById('adm-drive-audio-file-input').value = '';
      if (document.getElementById('adm-drive-audio-upload-status')) document.getElementById('adm-drive-audio-upload-status').innerHTML = '';
      if (document.getElementById('adm-drive-content-file-input')) document.getElementById('adm-drive-content-file-input').value = '';
      if (document.getElementById('adm-drive-content-upload-status')) document.getElementById('adm-drive-content-upload-status').innerHTML = '';
      if (document.getElementById('adm-drive-thumb-file-input')) document.getElementById('adm-drive-thumb-file-input').value = '';
      if (document.getElementById('adm-drive-thumb-upload-status')) document.getElementById('adm-drive-thumb-upload-status').innerHTML = '';
      window.admMergedAudioTracksDraft = [];
      if (typeof window.renderAdminMergedAudioTracksEditor === 'function') window.renderAdminMergedAudioTracksEditor();
      const submitBtn = document.getElementById('adm-upload-submit-btn');
      if (submitBtn) submitBtn.innerText = 'Upload Item';
      const cancelBtn = document.getElementById('adm-upload-cancel-btn');
      if (cancelBtn) cancelBtn.innerText = 'Clear / Reset';
      toggleAdminScheduleOptions(false);
      adjustAdminUploadForm();
      if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
      if (!silent) showToast('Edit cancelled / form reset successfully.');
    }

window.syncCbtJsonLinkToContentField = function(rawVal) {
      const clean = String(rawVal || '').trim();
      const urlField = document.getElementById('adm-upload-url');
      const statusEl = document.getElementById('adm-cbt-json-link-status');
      if (urlField && /^https?:\/\//i.test(clean)) {
        urlField.value = clean;
        if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
      }
      if (statusEl) {
        if (!clean) {
          statusEl.style.color = 'var(--text-muted)';
          statusEl.textContent = 'Paste any public JSON file URL above (or directly in the Questions box below). Questions will load automatically when students launch this test.';
        } else if (/^https?:\/\//i.test(clean)) {
          statusEl.style.color = '#0284c7';
          statusEl.textContent = 'JSON link linked to Questions field. Click "Verify & Use JSON Link" to confirm question count before uploading.';
        } else {
          statusEl.style.color = '#d97706';
          statusEl.textContent = 'Please enter a valid http:// or https:// JSON file URL.';
        }
      }
    };

window.verifyAndBindCbtJsonLink = async function() {
      const linkInp = document.getElementById('adm-cbt-json-link-input');
      const urlField = document.getElementById('adm-upload-url');
      const statusEl = document.getElementById('adm-cbt-json-link-status');
      const rawUrl = String((linkInp && linkInp.value) || (urlField && urlField.value) || '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        if (statusEl) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = 'Please paste a valid public HTTPS link to a .json CBT question file first.';
        }
        showToast('Please paste a valid HTTPS link to your CBT JSON file.');
        return;
      }
      let parsedUrl = null;
      try {
        parsedUrl = new URL(rawUrl);
      } catch (_uErr) {
        if (statusEl) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = 'Invalid URL format. Please check the link and try again.';
        }
        showToast('Invalid JSON link format.');
        return;
      }
      const hostLow = parsedUrl.hostname.toLowerCase();
      if (
        hostLow === 'localhost' ||
        hostLow === '127.0.0.1' ||
        hostLow === '::1' ||
        hostLow === '0.0.0.0' ||
        /^10\./.test(hostLow) ||
        /^192\.168\./.test(hostLow) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(hostLow) ||
        hostLow.endsWith('.local')
      ) {
        if (statusEl) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = 'Private or local network links are not allowed. Use a public cloud storage or HTTPS JSON link.';
        }
        showToast('Private or local network links are not allowed.');
        return;
      }

      if (statusEl) {
        statusEl.style.color = '#0284c7';
        statusEl.textContent = 'Verifying JSON file link and checking questions...';
      }

      try {
        let rawText = '';
        const driveMatch = rawUrl.match(/\/d\/([a-zA-Z0-9_-]{10,})/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
        let normalized = rawUrl;
        if (!driveMatch) {
          if (hostLow === 'github.com' || hostLow === 'www.github.com') {
            const ghMatch = parsedUrl.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
            if (ghMatch) normalized = `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${ghMatch[3]}`;
          } else if (hostLow.includes('dropbox.com')) {
            const dbUrl = new URL(rawUrl);
            dbUrl.searchParams.set('dl', '1');
            normalized = dbUrl.toString();
          }
        }

        if (window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
          const fetchTarget = driveMatch && driveMatch[1]
            ? `/api/media-proxy?driveId=${encodeURIComponent(driveMatch[1])}&kind=raw`
            : `/api/media-proxy?url=${encodeURIComponent(normalized)}&kind=raw`;
          const pCtrl = new AbortController();
          const pTimer = setTimeout(() => { try { pCtrl.abort(); } catch (_a) {} }, 18000);
          try {
            const resp = await fetch(fetchTarget, { cache: 'no-store', signal: pCtrl.signal });
            if (resp.ok) rawText = await resp.text();
          } catch (_proxyErr) {} finally {
            clearTimeout(pTimer);
          }
        }

        if (!rawText && driveMatch && driveMatch[1] && typeof apiCall === 'function') {
          const gasRes = await apiCall('getDriveFileBase64', { fileUrl: rawUrl, url: rawUrl, fileId: driveMatch[1] }, true);
          if (gasRes && gasRes.success && gasRes.base64) {
            let cleanB64 = String(gasRes.base64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
            while (cleanB64.length % 4 !== 0) cleanB64 += '=';
            const binStr = atob(cleanB64);
            const bytes = Uint8Array.from(binStr, (c) => c.charCodeAt(0));
            rawText = new TextDecoder('utf-8').decode(bytes);
          }
        }

        if (!rawText && !driveMatch) {
          const dCtrl = new AbortController();
          const dTimer = setTimeout(() => { try { dCtrl.abort(); } catch (_a) {} }, 18000);
          try {
            const directResp = await fetch(normalized, { cache: 'no-store', signal: dCtrl.signal });
            if (!directResp.ok) {
              throw new Error(`Could not download JSON file (HTTP ${directResp.status}). Ensure link sharing is set to public.`);
            }
            rawText = await directResp.text();
          } finally {
            clearTimeout(dTimer);
          }
        }

        if (!rawText || !rawText.trim()) {
          throw new Error('The linked file is empty or inaccessible. Ensure link sharing is set to public.');
        }
        const parsedPayload = parseCbtQuestionsPayload(rawText);
        const parsedQuestions = Array.isArray(parsedPayload)
          ? parsedPayload
          : (Array.isArray(parsedPayload && parsedPayload.questions) ? parsedPayload.questions : []);
        if (parsedQuestions.length === 0) {
          throw new Error('No valid CBT questions found in the linked JSON file.');
        }
        if (urlField) {
          urlField.value = rawUrl;
          if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
        }
        if (linkInp) linkInp.value = rawUrl;
        if (statusEl) {
          statusEl.style.color = '#059669';
          statusEl.textContent = `Verified ${parsedQuestions.length} CBT question${parsedQuestions.length === 1 ? '' : 's'} from JSON link. Ready to upload!`;
        }
        showToast(`Verified ${parsedQuestions.length} CBT questions from JSON link!`);
      } catch (err) {
        const msg = (err && err.message) ? err.message : 'Unable to verify JSON link.';
        if (statusEl) {
          statusEl.style.color = '#dc2626';
          statusEl.textContent = msg;
        }
        showToast(msg);
      }
    };

window.parseMediaClipTimeSec = function(rawVal) {
      if (rawVal === undefined || rawVal === null) return null;
      const str = normalizeMediaClipTimeValue(rawVal);
      if (!str || str === '-') return null;
      if (/^\d+(\.\d+)?$/.test(str)) {
        const n = parseFloat(str);
        return isFinite(n) && n >= 0 ? Math.floor(n) : null;
      }
      const parts = str.split(':').map(p => parseFloat(p.trim()));
      if (parts.some(isNaN)) return null;
      if (parts.length === 2) return Math.max(0, Math.floor(parts[0] * 60 + parts[1]));
      if (parts.length === 3) return Math.max(0, Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]));
      return null;
    };

window.formatMediaClipSec = function(sec) {
      if (sec === null || sec === undefined || !isFinite(Number(sec))) return '';
      const s = Math.max(0, Math.floor(Number(sec)));
      const hrs = Math.floor(s / 3600);
      const mins = Math.floor((s % 3600) / 60);
      const rem = s % 60;
      if (hrs > 0) return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
      return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    };

window.buildYouTubeClipQueryParams = function(startSec, endSec) {
      let q = '';
      const hasS = startSec !== null && startSec !== undefined && Number(startSec) > 0;
      const hasE = endSec !== null && endSec !== undefined && Number(endSec) > 0;
      const sFloor = hasS ? Math.floor(Number(startSec)) : 0;
      const eFloor = hasE ? Math.floor(Number(endSec)) : 0;
      if (hasS) q += `&start=${sFloor}`;
      if (hasE && (!hasS || eFloor > sFloor)) q += `&end=${eFloor}`;
      return q;
    };

window.bindHtml5MediaClipBounds = function(mediaEl, startSec, endSec, onClipComplete) {
      if (!mediaEl) return;
      if (typeof mediaEl._cleanupClipBounds === 'function') {
        try { mediaEl._cleanupClipBounds(); } catch (e) {}
      }
      const parsedStart = (startSec !== null && startSec !== undefined && startSec !== '') ? Number(startSec) : 0;
      const parsedEnd = (endSec !== null && endSec !== undefined && endSec !== '') ? Number(endSec) : NaN;
      const safeStartSec = (isFinite(parsedStart) && parsedStart > 0) ? parsedStart : 0;
      const safeEndSec = (isFinite(parsedEnd) && parsedEnd > safeStartSec) ? parsedEnd : null;
      const hasStart = safeStartSec > 0;
      const hasEnd = safeEndSec !== null && safeEndSec > safeStartSec;
      let clipEndedTriggered = false;

      const getEffectiveStart = () => {
        const curTrackIdx = Number(window.activeDictationTrackIndex || 0);
        const st = mediaEl.id === 'stenoshala-dictation-audio' ? window.__rpWordPauseState : null;
        const hasTrackMatchedWordStart = Boolean(
          st &&
          isFinite(st.startAtSec) &&
          st.startAtSec > 0 &&
          (st.startTrackIdx === undefined || st.startTrackIdx === null || Number(st.startTrackIdx) === curTrackIdx)
        );
        const activeWordStart = hasTrackMatchedWordStart
          ? Number(st.startAtSec)
          : ((mediaEl.dataset.pendingWordRangeSeekSec && (!st || st.startTrackIdx === undefined || Number(st.startTrackIdx) === curTrackIdx))
              ? Number(mediaEl.dataset.pendingWordRangeSeekSec)
              : null);
        if (activeWordStart !== null && isFinite(activeWordStart) && activeWordStart > safeStartSec) {
          return activeWordStart;
        }
        return hasStart ? safeStartSec : 0;
      };

      const seekToStartIfNeeded = () => {
        const effStart = getEffectiveStart();
        const cur = Number(mediaEl.currentTime || 0);
        const hitEndBoundary = hasEnd && cur >= safeEndSec - 0.05;
        if (effStart <= 0 && !hasStart && !hitEndBoundary) return;
        const needsSeek = mediaEl.readyState === 0 || cur < effStart - 0.25 || hitEndBoundary;
        if (needsSeek) {
          if (cur < effStart - 0.25 && mediaEl.dataset.rpClipSeekMuted !== 'true' && mediaEl.dataset.rpSeekMuted !== 'true') {
            mediaEl.dataset.rpPrevMuted = mediaEl.muted ? 'true' : 'false';
            mediaEl.muted = true;
            mediaEl.dataset.rpClipSeekMuted = 'true';
          }
          try {
            if (mediaEl.readyState >= 1) {
              mediaEl.currentTime = effStart;
            }
          } catch (e) {}
        } else if (mediaEl.dataset.rpClipSeekMuted === 'true' && cur >= effStart - 0.25) {
          if (mediaEl.dataset.rpSeekMuted !== 'true') {
            mediaEl.muted = mediaEl.dataset.rpPrevMuted === 'true';
          }
          delete mediaEl.dataset.rpClipSeekMuted;
          delete mediaEl.dataset.rpPrevMuted;
        }
      };
      const syncClipHud = () => {
        if (mediaEl.id === 'stenoshala-dictation-audio' && typeof window.updateDictationClipDurationDisplay === 'function') {
          window.updateDictationClipDurationDisplay(mediaEl);
        }
      };
      const onLoaded = () => {
        clipEndedTriggered = false;
        seekToStartIfNeeded();
        syncClipHud();
      };
      const onCanPlay = () => {
        seekToStartIfNeeded();
      };
      const onPlay = () => {
        clipEndedTriggered = false;
        seekToStartIfNeeded();
        syncClipHud();
      };
      const onPlaying = () => {
        seekToStartIfNeeded();
      };
      const onSeeked = () => {
        if (mediaEl.dataset.rpClipSeekMuted === 'true') {
          const effStart = getEffectiveStart();
          if (Number(mediaEl.currentTime || 0) >= effStart - 0.35) {
            if (mediaEl.dataset.rpSeekMuted !== 'true') {
              mediaEl.muted = mediaEl.dataset.rpPrevMuted === 'true';
            }
            delete mediaEl.dataset.rpClipSeekMuted;
            delete mediaEl.dataset.rpPrevMuted;
          }
        }
        syncClipHud();
      };
      const onTimeUpdate = () => {
        const effStart = getEffectiveStart();
        if (effStart > 0) {
          if (Number(mediaEl.currentTime || 0) < effStart - 0.35 && !mediaEl.paused) {
            seekToStartIfNeeded();
            return;
          }
          if (mediaEl.dataset.rpClipSeekMuted === 'true' && Number(mediaEl.currentTime || 0) >= effStart - 0.25) {
            if (mediaEl.dataset.rpSeekMuted !== 'true') {
              mediaEl.muted = mediaEl.dataset.rpPrevMuted === 'true';
            }
            delete mediaEl.dataset.rpClipSeekMuted;
            delete mediaEl.dataset.rpPrevMuted;
          }
        }
        syncClipHud();
        if (hasEnd && Number(mediaEl.currentTime || 0) >= safeEndSec - 0.12 && !clipEndedTriggered) {
          clipEndedTriggered = true;
          try { mediaEl.pause(); } catch (e) {}
          try { mediaEl.currentTime = safeEndSec; } catch (e) {}
          if (typeof onClipComplete === 'function') {
            onClipComplete();
          } else {
            syncClipHud();
            if (typeof showToast === 'function') {
              showToast(`⏹️ Reached configured clip end time (${window.formatMediaClipSec(safeEndSec)}).`);
            }
          }
        }
      };
      const onEnded = () => {
        if (!clipEndedTriggered) {
          // If this was a partial word range whose stopTrackIdx is the current track, let word-range completion win instead of jumping to next track
          const wpSt = mediaEl.id === 'stenoshala-dictation-audio' ? window.__rpWordPauseState : null;
          const curIdx = Number(window.activeDictationTrackIndex || 0);
          if (wpSt && wpSt.stopAtSec !== null && isFinite(wpSt.stopAtSec) && wpSt.stopTrackIdx !== undefined && curIdx >= Number(wpSt.stopTrackIdx)) {
            clipEndedTriggered = true;
            wpSt.pausedAtLimit = true;
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
            if (typeof window.updateDictationWordPauseStatusUI === 'function') {
              window.updateDictationWordPauseStatusUI(`⏸ Paused at Word ${wpSt.toWord || wpSt.targetWords || ''}`, true);
            }
            return;
          }
          clipEndedTriggered = true;
          if (typeof onClipComplete === 'function') onClipComplete();
        }
      };

      mediaEl.addEventListener('loadedmetadata', onLoaded);
      mediaEl.addEventListener('canplay', onCanPlay);
      mediaEl.addEventListener('play', onPlay);
      mediaEl.addEventListener('playing', onPlaying);
      mediaEl.addEventListener('seeked', onSeeked);
      mediaEl.addEventListener('timeupdate', onTimeUpdate);
      mediaEl.addEventListener('ended', onEnded);
      mediaEl.dataset.clipStartSec = hasStart ? String(safeStartSec) : '0';
      mediaEl.dataset.clipEndSec = hasEnd ? String(safeEndSec) : '';
      if (hasStart || getEffectiveStart() > 0) seekToStartIfNeeded();
      syncClipHud();

      mediaEl._cleanupClipBounds = () => {
        if (mediaEl.dataset.rpClipSeekMuted === 'true') {
          if (mediaEl.dataset.rpSeekMuted !== 'true') {
            mediaEl.muted = mediaEl.dataset.rpPrevMuted === 'true';
          }
          delete mediaEl.dataset.rpClipSeekMuted;
          delete mediaEl.dataset.rpPrevMuted;
        }
        mediaEl.removeEventListener('loadedmetadata', onLoaded);
        mediaEl.removeEventListener('canplay', onCanPlay);
        mediaEl.removeEventListener('play', onPlay);
        mediaEl.removeEventListener('playing', onPlaying);
        mediaEl.removeEventListener('seeked', onSeeked);
        mediaEl.removeEventListener('timeupdate', onTimeUpdate);
        mediaEl.removeEventListener('ended', onEnded);
      };
    };

window.resolveMaterialMediaClipConfig = function(rawUrl, title, explicitItem) {
      let item = explicitItem || null;
      if (!item && typeof portalState.materialsData !== 'undefined' && Array.isArray(portalState.materialsData)) {
        const cleanUrl = String(rawUrl || '').trim();
        const cleanTitle = String(title || '').trim();
        item = portalState.materialsData.find(m =>
          (cleanUrl && (String(m.ContentOrUrl || '').trim() === cleanUrl || String(m.VoiceUrl || '').trim() === cleanUrl)) ||
          (cleanTitle && String(m.Title || '').trim() === cleanTitle)
        ) || null;
      }
      let extraMeta = {};
      if (item && item.ExtraMetaJson && item.ExtraMetaJson !== '-') {
        if (typeof item.ExtraMetaJson === 'object') extraMeta = item.ExtraMetaJson;
        else {
          try { extraMeta = JSON.parse(String(item.ExtraMetaJson)); } catch (e) {}
        }
      }
      const rawStart = normalizeMediaClipTimeValue(item && item.MediaStartTime) || normalizeMediaClipTimeValue(extraMeta.MediaStartTime) || '';
      const rawEnd = normalizeMediaClipTimeValue(item && item.MediaEndTime) || normalizeMediaClipTimeValue(extraMeta.MediaEndTime) || '';
      const rawStartSec = window.parseMediaClipTimeSec(rawStart);
      const rawEndSec = window.parseMediaClipTimeSec(rawEnd);
      const startSec = (rawStartSec !== null && rawStartSec > 0) ? rawStartSec : null;
      const endSec = (rawEndSec !== null && rawEndSec > (startSec || 0)) ? rawEndSec : null;
      const directClipTracks = window._parseMergedAudioTracksArray(item && item.MergedAudioTracks);
      const rawTracks = directClipTracks.length > 0
        ? directClipTracks
        : window._parseMergedAudioTracksArray(extraMeta && extraMeta.MergedAudioTracks);

      const primaryUrl = String(rawUrl || (item && (item.VoiceUrl || item.AudioUrl || item.ContentOrUrl)) || '').trim();
      const primaryUrlNorm = primaryUrl.toLowerCase();
      const tracks = [];
      const isPrimaryUrlValid = /^https?:\/\//i.test(primaryUrl) || primaryUrl.startsWith('data:audio') || primaryUrl.startsWith('blob:');
      if (isPrimaryUrlValid) {
        tracks.push({
          title: (item && item.Title) ? `${item.Title} (Part 1)` : 'Part 1',
          url: primaryUrl,
          startSec,
          endSec,
          startLabel: startSec !== null ? window.formatMediaClipSec(startSec) : '',
          endLabel: endSec !== null ? window.formatMediaClipSec(endSec) : ''
        });
      }
      let primaryTrackDeduped = false;
      rawTracks.forEach((tr) => {
        const u = String(tr && tr.url || '').trim();
        if (!u) return;
        const rawTStart = tr.startTime !== undefined && tr.startTime !== '' ? tr.startTime : tr.startSec;
        const rawTEnd = tr.endTime !== undefined && tr.endTime !== '' ? tr.endTime : tr.endSec;
        const parsedTStart = window.parseMediaClipTimeSec(rawTStart);
        const parsedTEnd = window.parseMediaClipTimeSec(rawTEnd);
        const tStart = (parsedTStart !== null && parsedTStart > 0) ? parsedTStart : null;
        const tEnd = (parsedTEnd !== null && parsedTEnd > (tStart || 0)) ? parsedTEnd : null;
        const customTitle = String(tr.title || '').trim();
        if (
          !primaryTrackDeduped &&
          isPrimaryUrlValid &&
          tracks.length > 0 &&
          u.toLowerCase() === primaryUrlNorm &&
          tStart === startSec &&
          tEnd === endSec
        ) {
          primaryTrackDeduped = true;
          if (customTitle) {
            tracks[0].title = customTitle;
          }
          return;
        }
        tracks.push({
          title: customTitle || `Part ${tracks.length + 1}`,
          url: u,
          startSec: tStart,
          endSec: tEnd,
          startLabel: tStart !== null ? window.formatMediaClipSec(tStart) : '',
          endLabel: tEnd !== null ? window.formatMediaClipSec(tEnd) : ''
        });
      });

      return {
        startSec,
        endSec,
        startLabel: startSec !== null ? window.formatMediaClipSec(startSec) : '',
        endLabel: endSec !== null ? window.formatMediaClipSec(endSec) : '',
        tracks
      };
    };

export function syncAdminAutoDeleteDaysPreset(daysVal) {
      const dtInput = document.getElementById('adm-upload-autodelete-at');
      if (!dtInput) return;
      if (!daysVal) {
        dtInput.value = '';
        dtInput.disabled = false;
        return;
      }
      if (daysVal === 'custom') {
        dtInput.disabled = false;
        dtInput.focus();
        return;
      }
      const days = parseInt(daysVal, 10);
      if (!isNaN(days) && days > 0) {
        const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        const pad = n => String(n).padStart(2, '0');
        dtInput.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        dtInput.disabled = true;
      }
    }

window.syncAdminAutoDeleteExactDateChange = function(val) {
      const presetSel = document.getElementById('adm-upload-autodelete-days');
      const dtInput = document.getElementById('adm-upload-autodelete-at');
      if (dtInput) dtInput.disabled = false;
      if (!presetSel) return;
      if (String(val || '').trim()) {
        presetSel.value = 'custom';
      } else if (presetSel.value === 'custom') {
        presetSel.value = '';
      }
    };

portalState.currentAdminMaterialPage = 1;

export const ADMIN_MATERIALS_PER_PAGE = 30;

export const selectedAdminMaterialIds = new Set();

export let lastFilteredAdminMaterialIds = [];

export let lastPageAdminMaterialIds = [];

function _isSuperAdminRoleNow() {
      return String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() === 'superadmin';
    }

export function populateAdminMaterialsBulkEditControls() {
      const isSuper = _isSuperAdminRoleNow();
      const accessSel = document.getElementById('admin-mat-bulk-access');
      if (accessSel) {
        const superOpt = accessSel.querySelector('option[value="superadmin"]');
        if (superOpt) {
          superOpt.hidden = !isSuper;
          superOpt.disabled = !isSuper;
          if (!isSuper && accessSel.value === 'superadmin') accessSel.value = '';
        }
      }
      const subtabSel = document.getElementById('admin-mat-bulk-subtab');
      if (subtabSel) {
        const prevSub = subtabSel.value || '';
        const seenSubs = new Map();
        const addSub = (val) => {
          const clean = String(val || '').trim();
          const low = clean.toLowerCase();
          if (!clean || low === '-' || low === 'all' || seenSubs.has(low)) return;
          seenSubs.set(low, clean);
        };
        const subObj = portalState.subtabsData || portalState.adminData?.subtabs || portalState.globalData?.subtabs || {};
        if (Array.isArray(subObj)) {
          subObj.forEach((s) => addSub(s?.Name || s?.name || s?.Subtab || s));
        } else if (subObj && typeof subObj === 'object') {
          Object.values(subObj).forEach((arr) => {
            if (Array.isArray(arr)) arr.forEach((s) => addSub(typeof s === 'string' ? s : (s?.Name || s?.name || s?.Subtab)));
          });
        }
        (portalState.adminData?.materials || []).forEach((m) => addSub(m?.Subtab));
        const sortedSubs = Array.from(seenSubs.values()).sort((a, b) => a.localeCompare(b));
        subtabSel.innerHTML = '<option value="">-- Keep Unchanged --</option>' +
          sortedSubs.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        if ([...subtabSel.options].some((o) => o.value === prevSub)) subtabSel.value = prevSub;
      }
      const batchSel = document.getElementById('admin-mat-bulk-batch');
      if (batchSel) {
        const prevB = batchSel.value || '';
        const allowedUploadBatches = getAllowedAdminUploadBatchesForCurrentUser();
        const canUseAll = isSuper || allowedUploadBatches === 'ALL';
        const rawInst = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [];
        const normKey = (b) => {
          const l = String(b || '').trim().toLowerCase();
          return (l === 'rp-trial' || l === 'free tier' || l === 'general batch') ? 'rp-trail' : l;
        };
        const batchOpts = [];
        const seenB = new Set();
        const pushB = (b) => {
          const c = String(b || '').trim();
          const k = normKey(c);
          if (!k || k === '-' || seenB.has(k)) return;
          seenB.add(k);
          batchOpts.push(k === 'rp-trail' ? 'RP-Trail' : c);
        };
        if (canUseAll) {
          pushB('RP-Trail');
          rawInst.forEach(pushB);
        } else if (Array.isArray(allowedUploadBatches)) {
          allowedUploadBatches.forEach(pushB);
        }
        batchSel.innerHTML = '<option value="">-- Keep Unchanged --</option>' +
          (canUseAll ? '<option value="ALL_BATCHES">🌐 All Batches (Everyone)</option>' : '') +
          batchOpts.map((b) => `<option value="${escapeHtml(b)}">${normKey(b) === 'rp-trail' ? '🆓 RP-Trial (Free Tier)' : '👥 ' + escapeHtml(b)}</option>`).join('');
        if ([...batchSel.options].some((o) => o.value === prevB)) batchSel.value = prevB;
      }
    }
window.populateAdminMaterialsBulkEditControls = populateAdminMaterialsBulkEditControls;

export function updateAdminMaterialsBulkBarUI() {
      const count = selectedAdminMaterialIds.size;
      const isSuper = _isSuperAdminRoleNow();
      const countEl = document.getElementById('admin-mat-selected-count');
      const btnCountEl = document.getElementById('admin-mat-bulk-delete-count');
      const applyCountEl = document.getElementById('admin-mat-bulk-apply-count');
      const delBtn = document.getElementById('admin-mat-bulk-delete-btn');
      const applyBtn = document.getElementById('admin-mat-bulk-apply-btn');
      const editRow = document.getElementById('admin-materials-bulk-edit-row');
      const toggleDelToolsBtn = document.getElementById('btn-toggle-admin-delete-tools');
      const delToolsDrawer = document.getElementById('admin-delete-materials-tools-drawer');
      const headerChk = document.getElementById('admin-mat-select-all-page');
      if (countEl) countEl.textContent = String(count);
      if (btnCountEl) btnCountEl.textContent = String(count);
      if (applyCountEl) applyCountEl.textContent = String(count);
      if (delBtn) {
        delBtn.style.display = isSuper ? 'inline-flex' : 'none';
        delBtn.disabled = !isSuper || count === 0;
      }
      if (toggleDelToolsBtn) toggleDelToolsBtn.style.display = isSuper ? 'inline-flex' : 'none';
      if (!isSuper && delToolsDrawer) delToolsDrawer.style.display = 'none';
      if (applyBtn) applyBtn.disabled = count === 0;
      if (editRow) {
        const shouldShow = count > 0;
        if (shouldShow && editRow.style.display === 'none') {
          populateAdminMaterialsBulkEditControls();
        }
        editRow.style.display = shouldShow ? 'grid' : 'none';
      }
      if (headerChk) {
        headerChk.checked = lastPageAdminMaterialIds.length > 0 && lastPageAdminMaterialIds.every(id => selectedAdminMaterialIds.has(id));
      }
    }

export async function applyBulkUpdateSelectedMaterials() {
      const ids = Array.from(selectedAdminMaterialIds);
      if (!ids.length) {
        showToast('Select at least one material using the checkboxes first.', true);
        return;
      }
      const accessLevel = String(document.getElementById('admin-mat-bulk-access')?.value || '').trim();
      const subtab = String(document.getElementById('admin-mat-bulk-subtab')?.value || '').trim();
      const pdfDownloadable = String(document.getElementById('admin-mat-bulk-download')?.value || '').trim();
      const targetBatch = String(document.getElementById('admin-mat-bulk-batch')?.value || '').trim();
      const batchMode = String(document.getElementById('admin-mat-bulk-batch-mode')?.value || 'replace').trim();
      if (!accessLevel && !subtab && !pdfDownloadable && !targetBatch) {
        showToast('Choose at least one field to update (Access Level, Subtab, Download Permission, or Batch).', true);
        return;
      }
      if (accessLevel === 'superadmin' && !_isSuperAdminRoleNow()) {
        showToast('Forbidden: Only Superadmin can assign Superadmin-only access level.', true);
        return;
      }
      const bulkRole = String(portalState.currentUser?.role || '').toLowerCase().trim();
      if (bulkRole === 'admin') {
        const rawBulkPerms = getEffectiveAdminRawPermissionsString(portalState.currentUser);
        const allMatPool = [
          ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : []),
          ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
        ];
        const byId = new Map();
        allMatPool.forEach((m) => {
          const mid = String(m?.ID || m?.id || '').trim();
          if (mid && !byId.has(mid)) byId.set(mid, m);
        });
        for (const id of ids) {
          const matRec = byId.get(String(id).trim());
          if (matRec) {
            const editCheck = canAdminEditMaterialItem(rawBulkPerms, matRec, bulkRole);
            if (!editCheck.allowed) {
              showToast(`🚫 Locked item (${matRec.Title || id}): ${editCheck.reason}`, true);
              return;
            }
            if (targetBatch) {
              const targetCheck = canAdminUploadMaterialScope(rawBulkPerms, matRec.Type || matRec.materialType || 'pdf', targetBatch, bulkRole);
              if (!targetCheck.allowed) {
                showToast(`🚫 Cannot move to target batch: ${targetCheck.reason}`, true);
                return;
              }
            }
          }
        }
      }
      const payload = { ids };
      if (accessLevel) payload.accessLevel = accessLevel;
      if (subtab) payload.subtab = subtab;
      if (pdfDownloadable) payload.pdfDownloadable = pdfDownloadable;
      if (targetBatch) {
        payload.targetBatch = targetBatch;
        payload.batchMode = batchMode;
      }
      const applyBtn = document.getElementById('admin-mat-bulk-apply-btn');
      if (applyBtn) { applyBtn.disabled = true; applyBtn.innerHTML = '<span class="mini-spin"></span> Updating...'; }
      try {
        const res = await apiCall('bulkUpdateMaterials', payload);
        showToast(res?.message || 'Bulk update finished.');
        if (res && res.success) {
          const patches = res.updatedPatches || {};
          const patchArr = (arr) => {
            if (!Array.isArray(arr)) return;
            arr.forEach((m) => {
              const id = String(m?.ID || m?.id || '').trim();
              const p = patches[id];
              if (!p) return;
              if (p.AccessLevel !== undefined) m.AccessLevel = p.AccessLevel;
              if (p.Subtab !== undefined) m.Subtab = p.Subtab;
              if (p.PdfDownloadable !== undefined) {
                m.PdfDownloadable = p.PdfDownloadable;
                m.pdfDownloadable = p.PdfDownloadable;
              }
              if (p.TargetBatch !== undefined) m.TargetBatch = p.TargetBatch;
              if (p.ExtraMetaJson !== undefined) {
                m.ExtraMetaJson = p.ExtraMetaJson;
                delete m._parsedExtraMeta;
                delete m._parsedExtraMetaSrc;
              }
            });
          };
          new Set([portalState.adminData?.materials, portalState.materialsData, portalState.globalData?.materials].filter(Array.isArray)).forEach(patchArr);
          ['admin-mat-bulk-access', 'admin-mat-bulk-subtab', 'admin-mat-bulk-download', 'admin-mat-bulk-batch'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
          });
          selectedAdminMaterialIds.clear();
          _lastAdminDataLoadedAt = 0;
          saveFastPortalCache();
          saveAdminDataToFastCache(portalState.adminData);
          renderAdminMaterialsTable();
          loadAdminData(true, { forceFresh: true });
        }
      } finally {
        if (applyBtn) {
          applyBtn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Apply (<span id="admin-mat-bulk-apply-count">${selectedAdminMaterialIds.size}</span>)</span>`;
          applyBtn.disabled = selectedAdminMaterialIds.size === 0;
        }
      }
    }
window.applyBulkUpdateSelectedMaterials = applyBulkUpdateSelectedMaterials;

export function toggleAdminMaterialRowSelect(id, checked) {
      const key = String(id || '').trim();
      if (!key) return;
      if (checked) selectedAdminMaterialIds.add(key);
      else selectedAdminMaterialIds.delete(key);
      updateAdminMaterialsBulkBarUI();
    }

export function toggleAdminMaterialsSelectAllPage(forceChecked) {
      const allSelected = lastPageAdminMaterialIds.length > 0 && lastPageAdminMaterialIds.every(id => selectedAdminMaterialIds.has(id));
      const targetState = typeof forceChecked === 'boolean' ? forceChecked : !allSelected;
      lastPageAdminMaterialIds.forEach(id => {
        if (targetState) selectedAdminMaterialIds.add(id);
        else selectedAdminMaterialIds.delete(id);
      });
      document.querySelectorAll('.admin-mat-row-chk').forEach(chk => {
        chk.checked = targetState;
      });
      updateAdminMaterialsBulkBarUI();
    }

export function selectAllFilteredAdminMaterials() {
      lastFilteredAdminMaterialIds.forEach(id => selectedAdminMaterialIds.add(id));
      document.querySelectorAll('.admin-mat-row-chk').forEach(chk => { chk.checked = true; });
      updateAdminMaterialsBulkBarUI();
      showToast(`Selected all ${selectedAdminMaterialIds.size} filtered content item(s).`);
    }

export function clearAdminMaterialSelection() {
      selectedAdminMaterialIds.clear();
      document.querySelectorAll('.admin-mat-row-chk').forEach(chk => { chk.checked = false; });
      const conf = document.getElementById('admin-materials-bulk-confirm');
      if (conf) conf.style.display = 'none';
      updateAdminMaterialsBulkBarUI();
    }

export function promptBulkDeleteSelectedMaterials() {
      if (!_isSuperAdminRoleNow()) {
        showToast('Forbidden: Only Superadmin can delete uploaded materials.', true);
        return;
      }
      const count = selectedAdminMaterialIds.size;
      if (count === 0) {
        showToast('Select at least one material using the checkboxes first.');
        return;
      }
      const conf = document.getElementById('admin-materials-bulk-confirm');
      const txt = document.getElementById('admin-materials-bulk-confirm-text');
      if (txt) txt.textContent = `Permanently delete ${count} selected content item(s)? This cannot be undone.`;
      if (conf) conf.style.display = 'flex';
    }

export async function confirmBulkDeleteSelectedMaterials() {
      if (!_isSuperAdminRoleNow()) {
        showToast('Forbidden: Only Superadmin can delete uploaded materials.', true);
        return;
      }
      const ids = Array.from(selectedAdminMaterialIds);
      if (!ids.length) return;
      const conf = document.getElementById('admin-materials-bulk-confirm');
      if (conf) conf.style.display = 'none';
      const delBtn = document.getElementById('admin-mat-bulk-delete-btn');
      if (delBtn) { delBtn.disabled = true; delBtn.innerHTML = '<span class="mini-spin"></span> Deleting...'; }
      try {
        const res = await apiCall('bulkDeleteMaterials', { ids });
        showToast(res?.message || `Deleted ${ids.length} selected item(s).`);
        if (res && res.success) {
          const delSet = new Set((res.deletedIds || ids).map(String));
          if (portalState.adminData && Array.isArray(portalState.adminData.materials)) {
            portalState.adminData.materials = portalState.adminData.materials.filter(m => !delSet.has(String(m.ID)));
          }
          if (Array.isArray(portalState.materialsData)) {
            portalState.materialsData = portalState.materialsData.filter(m => !delSet.has(String(m.ID)));
          }
          if (portalState.globalData && Array.isArray(portalState.globalData.materials)) {
            portalState.globalData.materials = portalState.globalData.materials.filter(m => !delSet.has(String(m.ID)));
          }
          selectedAdminMaterialIds.clear();
          _lastAdminDataLoadedAt = 0;
          saveFastPortalCache();
          saveAdminDataToFastCache(portalState.adminData);
          renderAdminMaterialsTable();
          loadAdminData(true, { forceFresh: true });
        }
      } finally {
        if (delBtn) {
          delBtn.innerHTML = `<i class="fa-solid fa-trash-can"></i> Delete Selected (<span id="admin-mat-bulk-delete-count">${selectedAdminMaterialIds.size}</span>)`;
          delBtn.disabled = !_isSuperAdminRoleNow() || selectedAdminMaterialIds.size === 0;
        }
      }
    }

function getParsedMaterialExtraMeta(m) {
      if (!m || !m.ExtraMetaJson || m.ExtraMetaJson === '-') return {};
      const raw = String(m.ExtraMetaJson);
      if (m._parsedExtraMeta && m._parsedExtraMetaSrc === raw) return m._parsedExtraMeta;
      let parsed = {};
      try { parsed = JSON.parse(raw) || {}; } catch (_e) { parsed = {}; }
      m._parsedExtraMeta = parsed;
      m._parsedExtraMetaSrc = raw;
      return parsed;
    }

export function hydrateAdminAutoDeletePolicyUI() {
      const p = (portalState.adminData && portalState.adminData.contentAutoDeletePolicy) || {};
      const en = document.getElementById('admin-autodelete-enable-chk');
      const days = document.getElementById('admin-autodelete-days-input');
      const typeSel = document.getElementById('admin-autodelete-type-select');
      const expChk = document.getElementById('admin-autodelete-expired-chk');
      const timeInp = document.getElementById('admin-autodelete-time-input');
      const sum = document.getElementById('admin-autodelete-due-summary');
      if (en && !en.dataset.userTouched) en.checked = Boolean(p.enabled);
      if (days && !days.dataset.userTouched) days.value = p.defaultDays ? String(p.defaultDays) : '';
      if (typeSel && !typeSel.dataset.userTouched) typeSel.value = (Array.isArray(p.targetTypes) && p.targetTypes[0]) ? p.targetTypes[0] : 'all';
      if (expChk && !expChk.dataset.userTouched) expChk.checked = Boolean(p.deleteExpiredAutomatically);
      if (timeInp && !timeInp.dataset.userTouched) timeInp.value = /^\d{2}:\d{2}$/.test(String(p.scheduleTime || '')) ? String(p.scheduleTime) : '01:00';

      const allMats = (portalState.adminData && Array.isArray(portalState.adminData.materials)) ? portalState.adminData.materials : [];
      let scheduledCount = 0;
      let dueCount = 0;
      const nowMs = Date.now();
      allMats.forEach(m => {
        const meta = getParsedMaterialExtraMeta(m);
        const autoDelAt = (m.AutoDeleteAt && m.AutoDeleteAt !== '-') ? m.AutoDeleteAt : (meta.AutoDeleteAt || '');
        const autoDelDays = parseInt((m.AutoDeleteDays && m.AutoDeleteDays !== '-') ? m.AutoDeleteDays : (meta.AutoDeleteDays || ''), 10) || 0;
        const createdRaw = m.UploadedDate || m.CreatedDate || m.PostedDate || m.CreatedAt || '';
        const expAt = (m.ExpireAt && m.ExpireAt !== '-') ? m.ExpireAt : (meta.ExpireAt || '');
        let itemScheduled = false;
        let itemDue = false;
        if (autoDelAt && autoDelAt !== '-') {
          itemScheduled = true;
          const ms = new Date(autoDelAt).getTime();
          if (!isNaN(ms) && nowMs >= ms) itemDue = true;
        }
        if (!itemDue && autoDelDays > 0 && createdRaw && createdRaw !== '-') {
          itemScheduled = true;
          const cMs = new Date(createdRaw).getTime();
          if (!isNaN(cMs) && (nowMs - cMs) >= (autoDelDays * 86400000)) itemDue = true;
        }
        if (!itemDue && p.deleteExpiredAutomatically && expAt && expAt !== '-') {
          itemScheduled = true;
          const eMs = new Date(expAt).getTime();
          if (!isNaN(eMs) && nowMs >= eMs) itemDue = true;
        }
        if (itemScheduled) scheduledCount++;
        if (itemDue) dueCount++;
      });
      if (sum) {
        const parts = [];
        if (p.enabled && p.defaultDays > 0) parts.push(`Policy: >${p.defaultDays}d`);
        if (p.deleteExpiredAutomatically) parts.push('Auto-purge expired ON');
        if (p.scheduleTime) parts.push(`Daily: ${p.scheduleTime}`);
        if (scheduledCount > 0) parts.push(`${scheduledCount} scheduled (${dueCount} due now)`);
        sum.textContent = parts.length ? parts.join(' · ') : 'No auto-delete rules active';
        sum.style.color = dueCount > 0 ? '#dc2626' : 'var(--text-muted)';
      }
    }

function _countCurrentlyDueAutoDeleteMaterials() {
      const enabled = Boolean(document.getElementById('admin-autodelete-enable-chk')?.checked);
      const defaultDays = Math.max(0, parseInt(document.getElementById('admin-autodelete-days-input')?.value || '0', 10) || 0);
      const targetType = String(document.getElementById('admin-autodelete-type-select')?.value || 'all').toLowerCase();
      const includeExpired = Boolean(document.getElementById('admin-autodelete-expired-chk')?.checked);
      const allMats = (portalState.adminData && Array.isArray(portalState.adminData.materials)) ? portalState.adminData.materials : [];
      const nowMs = Date.now();
      let dueCount = 0;
      allMats.forEach(m => {
        const meta = getParsedMaterialExtraMeta(m);
        const mType = String(m.Type || '').toLowerCase();
        const typeMatch = targetType === 'all' || mType === targetType;
        const autoDelAt = (m.AutoDeleteAt && m.AutoDeleteAt !== '-') ? m.AutoDeleteAt : (meta.AutoDeleteAt || '');
        const autoDelDays = parseInt((m.AutoDeleteDays && m.AutoDeleteDays !== '-') ? m.AutoDeleteDays : (meta.AutoDeleteDays || ''), 10) || 0;
        const createdRaw = m.UploadedDate || m.CreatedDate || m.PostedDate || m.CreatedAt || '';
        const expAt = (m.ExpireAt && m.ExpireAt !== '-') ? m.ExpireAt : (meta.ExpireAt || '');
        let itemDue = false;
        if (autoDelAt && autoDelAt !== '-') {
          const ms = new Date(autoDelAt).getTime();
          if (!isNaN(ms) && nowMs >= ms) itemDue = true;
        }
        if (!itemDue && autoDelDays > 0 && createdRaw && createdRaw !== '-') {
          const cMs = new Date(createdRaw).getTime();
          if (!isNaN(cMs) && (nowMs - cMs) >= (autoDelDays * 86400000)) itemDue = true;
        }
        if (!itemDue && enabled && defaultDays > 0 && typeMatch && createdRaw && createdRaw !== '-') {
          const cMs = new Date(createdRaw).getTime();
          if (!isNaN(cMs) && (nowMs - cMs) >= (defaultDays * 86400000)) itemDue = true;
        }
        if (!itemDue && includeExpired && typeMatch && expAt && expAt !== '-') {
          const eMs = new Date(expAt).getTime();
          if (!isNaN(eMs) && nowMs >= eMs) itemDue = true;
        }
        if (itemDue) dueCount++;
      });
      return dueCount;
    }

function _requireSuperadminAction(label = 'perform this action') {
      const r = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      if (r !== 'superadmin') {
        showToast(`Only Superadmin can ${label}.`, true);
        return false;
      }
      return true;
    }

export async function saveAdminContentAutoDeletePolicy(skipToast = false) {
      if (!_requireSuperadminAction('update auto-delete policy')) return null;
      const enabled = Boolean(document.getElementById('admin-autodelete-enable-chk')?.checked);
      const defaultDays = Math.max(0, parseInt(document.getElementById('admin-autodelete-days-input')?.value || '0', 10) || 0);
      const targetType = document.getElementById('admin-autodelete-type-select')?.value || 'all';
      const deleteExpiredAutomatically = Boolean(document.getElementById('admin-autodelete-expired-chk')?.checked);
      const rawTime = String(document.getElementById('admin-autodelete-time-input')?.value || '01:00').trim();
      const scheduleTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '01:00';
      const res = await apiCall('saveContentAutoDeletePolicy', {
        enabled,
        defaultDays,
        targetTypes: [targetType],
        deleteExpiredAutomatically,
        scheduleTime
      });
      if (res && res.success) {
        if (!portalState.adminData) portalState.adminData = {};
        portalState.adminData.contentAutoDeletePolicy = res.policy || { enabled, defaultDays, targetTypes: [targetType], deleteExpiredAutomatically, scheduleTime };
        ['admin-autodelete-enable-chk', 'admin-autodelete-days-input', 'admin-autodelete-type-select', 'admin-autodelete-expired-chk', 'admin-autodelete-time-input'].forEach((elId) => {
          const el = document.getElementById(elId);
          if (el) delete el.dataset.userTouched;
        });
        saveFastPortalCache();
        hydrateAdminAutoDeletePolicyUI();
      }
      if (!skipToast) {
        showToast(res?.message || (res?.success ? 'Auto-Delete policy saved.' : 'Failed to save Auto-Delete policy.'), !res?.success);
      }
      return res;
    }

export async function runAutoDeleteExpiredMaterialsNow(skipConfirm = false) {
      if (!_requireSuperadminAction('purge expired materials')) return;
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        const dueCount = _countCurrentlyDueAutoDeleteMaterials();
        const confirmMsg = dueCount > 0
          ? `Permanently delete ${dueCount} material${dueCount === 1 ? '' : 's'} currently due under your auto-delete / expiry policy? This cannot be undone.`
          : 'No local items appear due right now, but running a server check may purge expired items. Run check now?';
        window.rpConfirmDelete(
          dueCount > 0 ? `Delete ${dueCount} Due Material${dueCount === 1 ? '' : 's'}?` : 'Run Auto-Delete Check?',
          confirmMsg,
          () => runAutoDeleteExpiredMaterialsNow(true)
        );
        return;
      }
      const enabled = Boolean(document.getElementById('admin-autodelete-enable-chk')?.checked);
      const defaultDays = Math.max(0, parseInt(document.getElementById('admin-autodelete-days-input')?.value || '0', 10) || 0);
      const targetType = document.getElementById('admin-autodelete-type-select')?.value || 'all';
      const includeExpired = Boolean(document.getElementById('admin-autodelete-expired-chk')?.checked);
      const res = await apiCall('purgeExpiredMaterials', {
        includeExpired,
        maxAgeDays: enabled ? defaultDays : 0,
        targetTypes: [targetType]
      });
      showToast(res?.message || 'Auto-delete check finished.', !res?.success);
      if (res && res.success && res.deletedCount > 0) {
        const delSet = new Set((res.deletedIds || []).map(x => String(x || '').trim()).filter(Boolean));
        if (delSet.size > 0) {
          if (portalState.adminData && Array.isArray(portalState.adminData.materials)) {
            portalState.adminData.materials = portalState.adminData.materials.filter(m => !delSet.has(String(m.ID || m.id || '').trim()));
          }
          if (Array.isArray(portalState.materialsData)) {
            portalState.materialsData = portalState.materialsData.filter(m => !delSet.has(String(m.ID || m.id || '').trim()));
          }
          if (portalState.globalData) {
            if (Array.isArray(portalState.globalData.materials)) {
              portalState.globalData.materials = portalState.globalData.materials.filter(m => !delSet.has(String(m.ID || m.id || '').trim()));
            }
            if (Array.isArray(portalState.globalData.homework)) {
              portalState.globalData.homework = portalState.globalData.homework.filter(h => !delSet.has(String(h.ID || h.id || '').trim()));
            }
            if (Array.isArray(portalState.globalData.announcements)) {
              portalState.globalData.announcements = portalState.globalData.announcements.filter(a => !delSet.has(String(a.ID || a.id || '').trim()));
            }
          }
          saveFastPortalCache();
          renderAdminMaterialsTable();
          if (typeof window.renderAnnouncements === 'function') window.renderAnnouncements();
          if (typeof window.renderHomework === 'function') window.renderHomework();
        }
        selectedAdminMaterialIds.clear();
        loadAdminData(true);
      }
    }

export async function scheduleDailyAutoDeleteTrigger(skipToast = false) {
      const rawTime = String(document.getElementById('admin-autodelete-time-input')?.value || '01:00').trim();
      const scheduleTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '01:00';
      const res = await apiCall('setupAutoDeleteMaterialsTrigger', { scheduleTime });
      if (res && res.success) {
        if (!portalState.adminData) portalState.adminData = {};
        portalState.adminData.contentAutoDeletePolicy = {
          ...(portalState.adminData.contentAutoDeletePolicy || {}),
          scheduleTime
        };
        saveFastPortalCache();
        hydrateAdminAutoDeletePolicyUI();
      }
      if (!skipToast) {
        showToast(res?.message || `Daily Auto-Delete trigger scheduled for ${scheduleTime}.`);
      }
      return res;
    }

window.saveAndScheduleAutoDeletePolicy = async function() {
      const btn = document.getElementById('btn-save-schedule-autodelete');
      if (btn) btn.disabled = true;
      try {
        const rawTime = String(document.getElementById('admin-autodelete-time-input')?.value || '01:00').trim();
        const scheduleTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '01:00';
        const saveRes = await saveAdminContentAutoDeletePolicy(true);
        if (!saveRes || !saveRes.success) {
          showToast(saveRes?.message || 'Failed to save Auto-Delete policy.', true);
          return;
        }
        const trigRes = await scheduleDailyAutoDeleteTrigger(true);
        if (trigRes && trigRes.success) {
          showToast(`✅ Auto-Delete policy saved & scheduled daily at ${scheduleTime}.`);
        } else {
          showToast(trigRes?.message || `Policy saved, but failed to update daily trigger for ${scheduleTime}.`, true);
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    };

export function toggleAdminDeleteMaterialsTools() {
      if (!_isSuperAdminRoleNow()) {
        showToast('Forbidden: Only Superadmin can delete or auto-purge materials.', true);
        return;
      }
      const drawer = document.getElementById('admin-delete-materials-tools-drawer');
      const chevron = document.getElementById('admin-delete-tools-chevron');
      if (!drawer) return;
      const isHidden = drawer.style.display === 'none' || !drawer.style.display;
      drawer.style.display = isHidden ? 'block' : 'none';
      if (chevron) {
        chevron.className = isHidden ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down';
      }
      if (isHidden) {
        hydrateAdminAutoDeletePolicyUI();
      }
    }

export function getFilteredAdminMaterials() {
      const searchInput = document.getElementById('admin-search-materials');
      const typeFilterSelect = document.getElementById('admin-filter-material-type');
      const batchFilterSelect = document.getElementById('admin-filter-material-batch');
      const accessFilterSelect = document.getElementById('admin-filter-material-access');

      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      const typeFilter = typeFilterSelect ? typeFilterSelect.value : 'ALL';
      const batchFilter = batchFilterSelect ? batchFilterSelect.value : 'ALL';
      const accessFilter = accessFilterSelect ? accessFilterSelect.value : 'ALL';
      const allMaterials = sortMaterialsLatestFirst(portalState.adminData?.materials || []);
      const curRoleForMats = String(portalState.currentUser?.role || '').toLowerCase();
      const rawPermsForMats = curRoleForMats === 'admin' ? getEffectiveAdminRawPermissionsString(portalState.currentUser) : 'ALL';
      const admMatBatchScope = curRoleForMats === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };

      let filtered = curRoleForMats === 'admin'
        ? allMaterials.filter(m => {
            const viewAllowed = canAdminViewMaterialScope(rawPermsForMats, {
              role: 'admin',
              accessLevel: m.AccessLevel || 'user',
              targetBatch: m.TargetBatch || m.Batch || 'ALL',
              materialType: m.Type || m.materialType || ''
            }).allowed;
            if (!viewAllowed) return false;
            if (admMatBatchScope.isRestricted) {
              const tbRaw = String(m.TargetBatch || m.Batch || '').trim();
              const isAllB = !tbRaw || ['all', 'all_batches', '-', 'none', 'public', 'everyone', 'global'].includes(tbRaw.toLowerCase());
              if (!isAllB && !isBatchAllowedForRestrictedAdmin(admMatBatchScope, tbRaw)) return false;
            }
            return true;
          })
        : [...allMaterials];
      if (search) {
        filtered = filtered.filter(m => {
          const title = String(m.Title || '').toLowerCase();
          const subtab = String(m.Subtab || '').toLowerCase();
          const cat = String(m.Category || '').toLowerCase();
          const id = String(m.ID || '').toLowerCase();
          const tb = String(m.TargetBatch || '').toLowerCase();
          return title.includes(search) || subtab.includes(search) || cat.includes(search) || id.includes(search) || tb.includes(search);
        });
      }
      if (typeFilter && typeFilter !== 'ALL') {
        filtered = filtered.filter(m => String(m.Type || '').toLowerCase() === typeFilter.toLowerCase());
      }
      if (batchFilter && batchFilter !== 'ALL') {
        filtered = filtered.filter(m => {
          const tbRaw = String(m.TargetBatch || '').trim();
          const isGlobal = !tbRaw || ['all', 'all_batches', '-', 'none'].includes(tbRaw.toLowerCase());
          if (batchFilter === 'GLOBAL_ALL') return isGlobal;
          if (isGlobal) return false;
          return normalizeBatchList(tbRaw).some(b => b.toLowerCase() === batchFilter.toLowerCase());
        });
      }
      if (accessFilter && accessFilter !== 'ALL') {
        filtered = filtered.filter(m => String(m.AccessLevel || 'user').toLowerCase() === accessFilter.toLowerCase());
      }
      return { filtered, search };
    }

window.resetAdminMaterialsFilters = function () {
      const s = document.getElementById('admin-search-materials');
      const t = document.getElementById('admin-filter-material-type');
      const b = document.getElementById('admin-filter-material-batch');
      const a = document.getElementById('admin-filter-material-access');
      if (s) s.value = '';
      if (t) t.value = 'ALL';
      if (b) b.value = 'ALL';
      if (a) a.value = 'ALL';
      portalState.currentAdminMaterialPage = 1;
      renderAdminMaterialsTable();
    };

window.previewAdminMaterialItem = async function (id) {
      const targetId = String(id || '').trim();
      const startTabEpoch = window._rpTabActionEpoch || 0;
      const allSources = [
        ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : []),
        ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
        ...(Array.isArray(portalState.globalData?.materials) ? portalState.globalData.materials : [])
      ];
      const matches = allSources.filter(m => m && String(m.ID || m.id || '').trim() === targetId);
      if (matches.length === 0) {
        showToast('Material record not found for preview.');
        return;
      }
      // Merge all local copies preferring the longest/non-empty value for every field
      let item = {};
      matches.forEach(src => {
        Object.keys(src).forEach(k => {
          const val = src[k];
          const cur = item[k];
          const valStr = (val === null || val === undefined) ? '' : (typeof val === 'string' ? val.trim() : JSON.stringify(val));
          const curStr = (cur === null || cur === undefined) ? '' : (typeof cur === 'string' ? cur.trim() : JSON.stringify(cur));
          if (!curStr || curStr === '-' || (valStr && valStr !== '-' && valStr.length > curStr.length)) {
            item[k] = val;
          }
        });
      });

      const normTypeInitial = String(item.Type || '').toLowerCase().replace(/[-_\s]/g, '').trim();
      let contentStr = String(item.ContentOrUrl || item.ContentText || item.AudioUrl || item.FileUrl || '').trim();
      const needsHydrate = Boolean(
        typeof apiCall === 'function' && (
          !contentStr ||
          contentStr.startsWith('STREAM_REF:') ||
          contentStr.startsWith('CBT_SHEET:') ||
          normTypeInitial === 'cbttest' ||
          normTypeInitial === 'audio' ||
          normTypeInitial === 'dictation' ||
          !item.ExtraMetaJson
        )
      );
      if (needsHydrate) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Material Preview…', String(item.Title || item.Name || 'Fetching Full Record'), 4000);
        }
        try {
          const sRes = await apiCall('getStreamRecord', { collection: 'materials', id: targetId, includeScheduled: true }, true);
          if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
          const rec = sRes && (sRes.record || sRes.material || sRes.data);
          if (rec && typeof rec === 'object') {
            Object.keys(rec).forEach(k => {
              const val = rec[k];
              const cur = item[k];
              const valStr = (val === null || val === undefined) ? '' : (typeof val === 'string' ? val.trim() : JSON.stringify(val));
              const curStr = (cur === null || cur === undefined) ? '' : (typeof cur === 'string' ? cur.trim() : JSON.stringify(cur));
              if (valStr && valStr !== '-' && (!curStr || curStr === '-' || curStr.startsWith('STREAM_REF:') || curStr.startsWith('CBT_SHEET:') || valStr.length >= curStr.length)) {
                item[k] = val;
              }
            });
            contentStr = String(item.ContentOrUrl || item.ContentText || item.AudioUrl || item.FileUrl || '').trim();
          }
        } catch (_e) {}
      }
      if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;

      let meta = {};
      try {
        if (item.ExtraMetaJson && item.ExtraMetaJson !== '-') {
          meta = typeof item.ExtraMetaJson === 'string' ? JSON.parse(item.ExtraMetaJson) : item.ExtraMetaJson;
        }
      } catch (_e) {}

      const normType = String(item.Type || '').toLowerCase().replace(/[-_\s]/g, '').trim();
      const isAudioType = normType === 'audio' || normType === 'dictation';
      const isCbtType = normType === 'cbttest' || normType === 'cbt';
      const isImageLikeVal = (v) => /^(https?:\/\/|data:image\/|\/api\/|\.?\/)/i.test(String(v || '').trim());

      const title = String(item.Title || item.Name || 'Material Preview');
      const access = String(item.AccessLevel || 'user').toUpperCase();
      const targetBatch = (item.TargetBatch && String(item.TargetBatch).trim() !== '' && String(item.TargetBatch).trim() !== '-' && String(item.TargetBatch).trim().toUpperCase() !== 'ALL')
        ? String(item.TargetBatch).trim()
        : 'All Batches';
      const categoryVal = String(item.Category || meta.Category || '').trim();
      const subtabVal = String(item.Subtab || '-').trim() || '-';
      const mediumVal = String(item.Medium || meta.Medium || meta.medium || '').trim();
      const difficultyVal = String(item.Difficulty || meta.Difficulty || meta.difficulty || '').trim();
      const timeLimitVal = String(item.TimeLimit || meta.TimeLimit || meta.timeLimit || '').trim();
      const examDateVal = String(item.ExamDate || item.TargetDate || meta.ExamDate || meta.TargetDate || '').trim();
      const cbtEvalRuleVal = String(item.CbtEvalRuleKey || item.cbtEvalRuleKey || meta.CbtEvalRuleKey || '').trim();
      const rawThumbVal = String(item.ThumbnailUrl || item.ThumbUrl || meta.ThumbnailUrl || '').trim();
      const logoUrlVal = String(item.LogoUrl || meta.LogoUrl || '').trim();
      const thumbImageUrl = (rawThumbVal && rawThumbVal !== '-' && (!isAudioType || isImageLikeVal(rawThumbVal))) ? rawThumbVal : '';
      const attachedPdfUrl = String(item.AttachedPdfUrl || meta.AttachedPdfUrl || '').trim();
      const descriptionVal = String(item.Description || item.Details || meta.Description || meta.description || '').trim();
      const hardWordsVal = String(item.HardWords || meta.HardWords || meta.hardWords || '').trim();
      const publishAtVal = String((item.PublishAt && item.PublishAt !== '-') ? item.PublishAt : (meta.PublishAt || '')).trim();
      const expireAtVal = String((item.ExpireAt && item.ExpireAt !== '-') ? item.ExpireAt : (meta.ExpireAt || '')).trim();
      const autoDeleteAtVal = String((item.AutoDeleteAt && item.AutoDeleteAt !== '-') ? item.AutoDeleteAt : (meta.AutoDeleteAt || '')).trim();
      const autoDeleteDaysVal = Number(item.AutoDeleteDays ?? meta.AutoDeleteDays ?? 0) || 0;
      const clipStartSec = Number(item.ClipStartSec ?? item.MediaStartTime ?? meta.ClipStartSec ?? meta.clipStartSec ?? meta.MediaStartTime ?? 0) || 0;
      const clipEndSec = Number(item.ClipEndSec ?? item.MediaEndTime ?? meta.ClipEndSec ?? meta.clipEndSec ?? meta.MediaEndTime ?? 0) || 0;
      const rawPdfDl = String(item.PdfDownloadable ?? item.pdfDownloadable ?? meta.PdfDownloadable ?? 'No').trim();
      const parsedDlSpec = parseMaterialDownloadRolesSpec(rawPdfDl || 'No');
      const dlLabel = parsedDlSpec.mode === 'YES'
        ? 'Downloadable (All Roles)'
        : (parsedDlSpec.mode === 'ROLES'
            ? `Downloadable (${parsedDlSpec.roles.join(', ')})`
            : 'View-Only (No Download)');

      // Parse structured audio/passage or CBT JSON payloads (including remote CBT JSON links!)
      let parsedJsonPayload = null;
      if (contentStr && (contentStr.startsWith('{') || contentStr.startsWith('['))) {
        try { parsedJsonPayload = JSON.parse(contentStr); } catch (_j) {}
      }
      let mergedTracks = [];
      try {
        const rawTracks = item.MergedAudioTracks || meta.MergedAudioTracks || parsedJsonPayload?.tracks || meta.tracks;
        if (Array.isArray(rawTracks)) mergedTracks = rawTracks;
        else if (typeof rawTracks === 'string' && rawTracks.trim().startsWith('[')) mergedTracks = JSON.parse(rawTracks);
      } catch (_trErr) {}

      let cbtQuestions = Array.isArray(item.CbtQuestions) && item.CbtQuestions.length > 0
        ? item.CbtQuestions
        : (Array.isArray(item.questions) && item.questions.length > 0
            ? item.questions
            : (Array.isArray(parsedJsonPayload)
                ? parsedJsonPayload
                : (Array.isArray(parsedJsonPayload?.questions) ? parsedJsonPayload.questions : [])));

      const primaryMediaUrl = typeof parsedJsonPayload?.audioUrl === 'string'
        ? parsedJsonPayload.audioUrl
        : (typeof parsedJsonPayload?.url === 'string' ? parsedJsonPayload.url : (/^https?:\/\//i.test(contentStr) ? contentStr : ''));

      // If CBT questions live at a remote JSON URL, fetch & parse them so preview shows the full paper
      let remoteCbtLoadError = '';
      if (isCbtType && cbtQuestions.length === 0 && primaryMediaUrl && /^https?:\/\//i.test(primaryMediaUrl)) {
        try {
          let fetchUrl = primaryMediaUrl;
          if (fetchUrl.includes('github.com') && fetchUrl.includes('/blob/')) {
            fetchUrl = fetchUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
          }
          const driveMatch = fetchUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || fetchUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
          let remoteText = '';
          let lastErrStatus = 0;
          const timedPreviewFetch = async (url, init = {}, ms = 12000) => {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_a) {} }, ms) : null;
            try {
              return await fetch(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
            } finally {
              if (timer) clearTimeout(timer);
            }
          };
          if (window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
            const proxyUrl = driveMatch && driveMatch[1]
              ? `/api/media-proxy?driveId=${encodeURIComponent(driveMatch[1])}&kind=file`
              : `/api/media-proxy?url=${encodeURIComponent(fetchUrl)}&kind=file`;
            try {
              const resp = await timedPreviewFetch(proxyUrl, { credentials: 'same-origin' });
              lastErrStatus = resp.status;
              const pCt = String(resp.headers.get('content-type') || '').toLowerCase();
              if (resp.ok && !pCt.includes('text/html')) remoteText = await resp.text();
            } catch (_previewProxyErr) {}
          }
          if (!remoteText && (window._rpTabActionEpoch || 0) === startTabEpoch && driveMatch && driveMatch[1] && typeof apiCall === 'function') {
            const gasRes = await apiCall('getDriveFileBase64', { fileUrl: primaryMediaUrl, url: primaryMediaUrl, fileId: driveMatch[1] }, true);
            if (gasRes && gasRes.success && gasRes.base64) {
              let cleanB64 = String(gasRes.base64 || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
              while (cleanB64.length % 4 !== 0) cleanB64 += '=';
              const binStr = atob(cleanB64);
              const bytes = Uint8Array.from(binStr, (c) => c.charCodeAt(0));
              remoteText = new TextDecoder('utf-8').decode(bytes);
            }
          }
          if (!remoteText && (window._rpTabActionEpoch || 0) === startTabEpoch && !driveMatch) {
            const directResp = await timedPreviewFetch(fetchUrl, { cache: 'no-store' });
            lastErrStatus = directResp.status;
            if (directResp.ok) remoteText = await directResp.text();
          }
          if (remoteText) {
            if (remoteText.trim().startsWith('[') || remoteText.trim().startsWith('{')) {
              const rp = JSON.parse(remoteText);
              cbtQuestions = Array.isArray(rp) ? rp : (Array.isArray(rp?.questions) ? rp.questions : []);
              if (cbtQuestions.length === 0) {
                remoteCbtLoadError = 'The linked CBT JSON file loaded successfully but contains 0 questions.';
              }
            } else {
              remoteCbtLoadError = 'The linked CBT URL did not return valid JSON (check sharing permissions or raw file link).';
            }
          } else {
            remoteCbtLoadError = `Could not fetch linked CBT JSON${lastErrStatus ? ` (HTTP ${lastErrStatus})` : ''}. Verify the link is publicly readable.`;
          }
        } catch (_rcbtErr) {
          remoteCbtLoadError = 'Network or JSON parsing error while loading remote CBT questions. Verify the file format and link.';
        }
      }
      if (typeof window.hideInstantPortalActionLoader === 'function') {
        window.hideInstantPortalActionLoader();
      }
      if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;

      const dictationText = String(
        item.MasterPassage ||
        item.ReferenceText ||
        item.Passage ||
        meta.MasterPassage ||
        meta.masterPassage ||
        (typeof parsedJsonPayload?.passage === 'string' ? parsedJsonPayload.passage : '') ||
        (typeof parsedJsonPayload?.text === 'string' ? parsedJsonPayload.text : '') ||
        (isAudioType && rawThumbVal && rawThumbVal !== '-' && !isImageLikeVal(rawThumbVal) ? rawThumbVal : '')
      ).trim();

      const textForStats = dictationText || (!primaryMediaUrl && cbtQuestions.length === 0 && !contentStr.startsWith('STREAM_REF:') && !contentStr.startsWith('CBT_SHEET:') ? contentStr : '');
      const wordCount = textForStats ? textForStats.trim().split(/\s+/).filter(Boolean).length : 0;
      const strokeCount = textForStats ? textForStats.length : 0;

      // Build comprehensive, responsive Complete Material Preview Modal
      let overlay = document.getElementById('rp-admin-material-preview-overlay');
      if (overlay) overlay.remove();
      overlay = document.createElement('div');
      overlay.id = 'rp-admin-material-preview-overlay';
      overlay.style.cssText = 'position:fixed; inset:0; z-index:9950; background:rgba(15,23,42,0.74); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:14px;';
      overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

      const box = document.createElement('div');
      box.style.cssText = 'width:100%; max-width:860px; max-height:90vh; display:flex; flex-direction:column; background:var(--surface,#fff); color:var(--secondary,#0f172a); border-radius:14px; border:1px solid var(--border,#e2e8f0); overflow:hidden; box-shadow:0 24px 60px rgba(0,0,0,0.38);';

      // Header
      const hdr = document.createElement('div');
      hdr.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:10px; padding:13px 18px; border-bottom:1px solid var(--border,#e2e8f0); background:var(--background,#f8fafc); flex-shrink:0;';
      const hdrLeft = document.createElement('div');
      hdrLeft.style.cssText = 'display:flex; align-items:center; gap:8px; min-width:0; flex:1;';
      if (logoUrlVal && logoUrlVal !== '-' && isImageLikeVal(logoUrlVal)) {
        const logoThumb = document.createElement('img');
        logoThumb.src = typeof getUniversalUrl === 'function' ? getUniversalUrl(logoUrlVal, 'image') : logoUrlVal;
        logoThumb.alt = '';
        logoThumb.style.cssText = 'width:26px; height:26px; border-radius:6px; object-fit:contain; background:#fff; border:1px solid var(--border,#e2e8f0); flex-shrink:0;';
        logoThumb.onerror = () => { logoThumb.style.display = 'none'; };
        hdrLeft.appendChild(logoThumb);
      }
      const typePill = document.createElement('span');
      typePill.style.cssText = 'font-size:10.5px; font-weight:800; text-transform:uppercase; padding:3px 8px; border-radius:6px; background:rgba(37,99,235,0.12); color:var(--primary,#2563eb); flex-shrink:0;';
      typePill.textContent = String(item.Type || 'MATERIAL').toUpperCase();
      const hdrTitle = document.createElement('strong');
      hdrTitle.style.cssText = 'font-size:15px; font-weight:800; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
      hdrTitle.textContent = title;
      hdrLeft.append(typePill, hdrTitle);
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn btn-secondary btn-sm';
      closeBtn.textContent = 'Close';
      closeBtn.onclick = () => overlay.remove();
      hdr.append(hdrLeft, closeBtn);

      // Scrollable Body
      const body = document.createElement('div');
      body.style.cssText = 'padding:16px 18px; overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:14px; font-size:13px; line-height:1.55;';

      // 1. Complete Metadata Grid (Every configured parameter)
      const metaGrid = document.createElement('div');
      metaGrid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:8px;';
      const metaEntries = [
        ['Material Type', String(item.Type || '-').toUpperCase()],
        ['Subtab', subtabVal],
        ['Target Batch', targetBatch],
        ['Access Level', access],
        ['Download Permission', dlLabel],
        ['Publish Schedule', publishAtVal || 'Immediate'],
        ['Expiry / Auto-Delete', autoDeleteAtVal ? `Auto-Del: ${autoDeleteAtVal}` : (expireAtVal ? `Expires: ${expireAtVal}` : (autoDeleteDaysVal > 0 ? `Auto-Del in ${autoDeleteDaysVal} day(s)` : 'Permanent'))]
      ];
      if (categoryVal && categoryVal !== '-' && categoryVal.toLowerCase() !== subtabVal.toLowerCase()) {
        metaEntries.push(['Category', categoryVal]);
      }
      if (mediumVal && mediumVal !== '-') metaEntries.push(['Medium / Language', mediumVal]);
      if (difficultyVal && difficultyVal !== '-') metaEntries.push(['Difficulty', difficultyVal]);
      if (timeLimitVal && timeLimitVal !== '-' && timeLimitVal !== '0') metaEntries.push(['Time Limit', `${timeLimitVal} min`]);
      if (examDateVal && examDateVal !== '-') metaEntries.push(['Exam / Target Date', examDateVal]);
      if (cbtEvalRuleVal && cbtEvalRuleVal !== '-') metaEntries.push(['CBT Evaluation Rule', cbtEvalRuleVal]);
      if (clipStartSec > 0 || clipEndSec > 0) {
        metaEntries.push(['Media Clip Range', `${clipStartSec}s to ${clipEndSec > 0 ? clipEndSec + 's' : 'End'}`]);
      }
      if (wordCount > 0) {
        metaEntries.push(['Word / Stroke Count', `${wordCount.toLocaleString()} Words · ${strokeCount.toLocaleString()} Strokes`]);
      }
      if (mergedTracks.length > 0) {
        metaEntries.push(['Audio Tracks', `${mergedTracks.length} Track${mergedTracks.length === 1 ? '' : 's'}`]);
      }
      if (cbtQuestions.length > 0) {
        const secs = [...new Set(cbtQuestions.map(q => String(q?.section || 'General').trim() || 'General'))];
        metaEntries.push(['CBT Questions & Sections', `${cbtQuestions.length} Questions (${secs.length} Section${secs.length === 1 ? '' : 's'})`]);
      }
      metaEntries.forEach(([lbl, val]) => {
        const cell = document.createElement('div');
        cell.style.cssText = 'background:var(--background,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:9px; padding:8px 10px; min-width:0;';
        const lEl = document.createElement('div');
        lEl.style.cssText = 'font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.03em; color:var(--text-muted,#64748b);';
        lEl.textContent = lbl;
        const vEl = document.createElement('div');
        vEl.style.cssText = 'font-size:12.5px; font-weight:700; color:var(--secondary,#0f172a); margin-top:2px; overflow-wrap:anywhere;';
        vEl.textContent = val;
        cell.append(lEl, vEl);
        metaGrid.appendChild(cell);
      });
      body.appendChild(metaGrid);

      // 2. Quick Media / Document Launchers (PDF, Video, Audio, Attached Lecture PDF)
      const launchRow = document.createElement('div');
      launchRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; align-items:center;';
      if (normType === 'pdf' && primaryMediaUrl) {
        const openPdfBtn = document.createElement('button');
        openPdfBtn.type = 'button';
        openPdfBtn.className = 'btn btn-primary btn-sm';
        openPdfBtn.innerHTML = '<i class="fa-solid fa-file-pdf"></i> Open Full PDF Reader';
        openPdfBtn.onclick = () => {
          overlay.remove();
          openPdfModal(primaryMediaUrl, title, access.toLowerCase(), targetBatch === 'All Batches' ? '' : targetBatch, { materialId: targetId });
        };
        launchRow.appendChild(openPdfBtn);
      }
      if ((normType === 'videocourse' || normType === 'video' || normType === 'videos') && primaryMediaUrl) {
        const openVidBtn = document.createElement('button');
        openVidBtn.type = 'button';
        openVidBtn.className = 'btn btn-primary btn-sm';
        openVidBtn.innerHTML = '<i class="fa-solid fa-circle-play"></i> Open Video Player';
        openVidBtn.onclick = () => {
          overlay.remove();
          openReferenceVideoModal(primaryMediaUrl, title, attachedPdfUrl);
        };
        launchRow.appendChild(openVidBtn);
      }
      if (isAudioType && primaryMediaUrl && typeof window.openUniversalMediaViewer === 'function') {
        const openAudBtn = document.createElement('button');
        openAudBtn.type = 'button';
        openAudBtn.className = 'btn btn-primary btn-sm';
        openAudBtn.innerHTML = '<i class="fa-solid fa-headphones"></i> Open Audio Player';
        openAudBtn.onclick = () => {
          overlay.remove();
          window.openUniversalMediaViewer(primaryMediaUrl, title, false);
        };
        launchRow.appendChild(openAudBtn);
      }
      if (attachedPdfUrl && attachedPdfUrl !== '-') {
        const openAttPdfBtn = document.createElement('button');
        openAttPdfBtn.type = 'button';
        openAttPdfBtn.className = 'btn btn-secondary btn-sm';
        openAttPdfBtn.innerHTML = '<i class="fa-solid fa-paperclip"></i> Open Attached Lecture PDF';
        openAttPdfBtn.onclick = () => {
          overlay.remove();
          openPdfModal(attachedPdfUrl, `${title} — Lecture PDF`, access.toLowerCase(), targetBatch === 'All Batches' ? '' : targetBatch, { materialId: targetId });
        };
        launchRow.appendChild(openAttPdfBtn);
      }
      if (launchRow.childNodes.length > 0) body.appendChild(launchRow);

      // 2b. Inline Audio Preview Player for Audio / Dictation materials
      if (isAudioType && primaryMediaUrl) {
        const audioWrap = document.createElement('div');
        audioWrap.style.cssText = 'border:1px solid rgba(37,99,235,0.28); border-radius:10px; padding:10px 12px; background:rgba(37,99,235,0.04);';
        const aLbl = document.createElement('div');
        aLbl.style.cssText = 'font-size:11px; font-weight:800; color:var(--primary,#2563eb); margin-bottom:6px; text-transform:uppercase;';
        aLbl.textContent = 'Inline Dictation Audio Preview';
        const audioEl = document.createElement('audio');
        audioEl.controls = true;
        audioEl.preload = 'metadata';
        audioEl.style.cssText = 'width:100%; height:36px;';
        audioEl.src = typeof getUniversalUrl === 'function' ? getUniversalUrl(primaryMediaUrl, 'audio') : primaryMediaUrl;
        audioWrap.append(aLbl, audioEl);
        body.appendChild(audioWrap);
      }

      // 3. Thumbnail / Pitman Shorthand Plate Image Preview (only when actual image URL)
      if (thumbImageUrl) {
        const imgBox = document.createElement('div');
        imgBox.style.cssText = 'border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:10px; background:var(--background,#f8fafc);';
        const imgLbl = document.createElement('div');
        imgLbl.style.cssText = 'font-size:11px; font-weight:800; color:var(--text-muted,#475569); margin-bottom:6px; text-transform:uppercase;';
        imgLbl.textContent = normType === 'pitman' ? 'Pitman Shorthand Plate Image' : 'Thumbnail / Attached Image';
        const imgEl = document.createElement('img');
        imgEl.src = typeof getUniversalUrl === 'function' ? getUniversalUrl(thumbImageUrl, 'image') : thumbImageUrl;
        imgEl.alt = title;
        imgEl.style.cssText = 'max-width:100%; max-height:280px; object-fit:contain; border-radius:8px; display:block; background:#fff; border:1px solid var(--border,#e2e8f0);';
        imgEl.onerror = () => { imgEl.style.display = 'none'; };
        imgBox.append(imgLbl, imgEl);
        body.appendChild(imgBox);
      }

      // 4. Description & Hard Words
      if (descriptionVal && descriptionVal !== '-') {
        const descBox = document.createElement('div');
        descBox.style.cssText = 'border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:10px 12px; background:var(--background,#f8fafc);';
        const dLbl = document.createElement('div');
        dLbl.style.cssText = 'font-size:11px; font-weight:800; color:var(--text-muted,#475569); margin-bottom:4px; text-transform:uppercase;';
        dLbl.textContent = 'Description / Instructions';
        const dTxt = document.createElement('div');
        dTxt.style.cssText = 'white-space:pre-wrap; overflow-wrap:anywhere;';
        dTxt.textContent = descriptionVal;
        descBox.append(dLbl, dTxt);
        body.appendChild(descBox);
      }
      if (hardWordsVal && hardWordsVal !== '-') {
        const hwBox = document.createElement('div');
        hwBox.style.cssText = 'border:1px solid rgba(245,158,11,0.35); border-radius:10px; padding:10px 12px; background:rgba(245,158,11,0.06);';
        const hLbl = document.createElement('div');
        hLbl.style.cssText = 'font-size:11px; font-weight:800; color:#b45309; margin-bottom:4px; text-transform:uppercase;';
        hLbl.textContent = 'Hard Words / Outlines';
        const hTxt = document.createElement('div');
        hTxt.style.cssText = 'white-space:pre-wrap; overflow-wrap:anywhere;';
        hTxt.textContent = hardWordsVal;
        hwBox.append(hLbl, hTxt);
        body.appendChild(hwBox);
      }

      // 5. Audio Tracks / Source URL Summary
      if (primaryMediaUrl || mergedTracks.length > 0 || (attachedPdfUrl && attachedPdfUrl !== '-') || (logoUrlVal && logoUrlVal !== '-')) {
        const srcBox = document.createElement('div');
        srcBox.style.cssText = 'border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:10px 12px; background:var(--background,#f8fafc);';
        const sLbl = document.createElement('div');
        sLbl.style.cssText = 'font-size:11px; font-weight:800; color:var(--text-muted,#475569); margin-bottom:6px; text-transform:uppercase;';
        sLbl.textContent = 'Source Links & Media Tracks';
        srcBox.appendChild(sLbl);
        if (primaryMediaUrl) {
          const uLine = document.createElement('div');
          uLine.style.cssText = 'font-size:12px; overflow-wrap:anywhere; margin-bottom:4px;';
          uLine.textContent = `Primary Source: ${primaryMediaUrl}`;
          srcBox.appendChild(uLine);
        }
        if (attachedPdfUrl && attachedPdfUrl !== '-') {
          const aLine = document.createElement('div');
          aLine.style.cssText = 'font-size:12px; overflow-wrap:anywhere; margin-bottom:4px;';
          aLine.textContent = `Attached Lecture PDF: ${attachedPdfUrl}`;
          srcBox.appendChild(aLine);
        }
        if (mergedTracks.length > 0) {
          mergedTracks.forEach((tr, idx) => {
            const tLine = document.createElement('div');
            tLine.style.cssText = 'font-size:12px; overflow-wrap:anywhere; margin-top:4px; padding:5px 8px; border-radius:7px; background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0);';
            const trUrl = tr.url || tr.audioUrl || '';
            tLine.textContent = `Track ${idx + 1}: ${tr.label || tr.title || tr.speed || 'Audio'} — ${trUrl || '-'}`;
            srcBox.appendChild(tLine);
          });
        }
        body.appendChild(srcBox);
      }

      // 6. Complete Bilingual CBT Question Paper Preview OR Full Master Passage / Dictation Passage
      if (cbtQuestions.length > 0) {
        const qBox = document.createElement('div');
        qBox.style.cssText = 'border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:12px; background:var(--background,#f8fafc); display:flex; flex-direction:column; gap:10px;';
        const qHdr = document.createElement('div');
        qHdr.style.cssText = 'font-size:11.5px; font-weight:800; color:var(--primary,#2563eb); text-transform:uppercase;';
        qHdr.textContent = `Complete CBT Question Paper (${cbtQuestions.length} Questions)`;
        qBox.appendChild(qHdr);
        cbtQuestions.forEach((q, qIdx) => {
          const qCard = document.createElement('div');
          qCard.style.cssText = 'background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0); border-radius:8px; padding:9px 11px;';
          const qEnText = String(q?.qEn || q?.question || q?.text || q?.q || '-').trim();
          const qHiText = String(q?.qHi || q?.questionHi || '').trim();
          const passageTxt = String(q?.passageEn || q?.passage || q?.context || '').trim();
          const secTag = q?.section ? `[${q.section}] ` : '';
          if (passageTxt) {
            const pEl = document.createElement('div');
            pEl.style.cssText = 'font-size:11.5px; color:var(--text-muted,#475569); background:var(--background,#f8fafc); border-left:3px solid var(--primary,#2563eb); padding:5px 8px; border-radius:4px; margin-bottom:6px; white-space:pre-wrap; overflow-wrap:anywhere;';
            pEl.textContent = passageTxt;
            qCard.appendChild(pEl);
          }
          const qTitle = document.createElement('div');
          qTitle.style.cssText = 'font-weight:700; color:var(--secondary,#0f172a); margin-bottom:4px; overflow-wrap:anywhere; white-space:pre-wrap;';
          qTitle.textContent = `Q${qIdx + 1}. ${secTag}${qEnText}`;
          qCard.appendChild(qTitle);
          if (qHiText && qHiText !== qEnText) {
            const qHiEl = document.createElement('div');
            qHiEl.style.cssText = 'font-size:12.5px; color:var(--text-muted,#334155); margin-bottom:5px; overflow-wrap:anywhere; white-space:pre-wrap;';
            qHiEl.textContent = qHiText;
            qCard.appendChild(qHiEl);
          }
          const optsEn = Array.isArray(q?.optionsEn) ? q.optionsEn : (Array.isArray(q?.options) ? q.options : [q?.optionA, q?.optionB, q?.optionC, q?.optionD].filter(Boolean));
          const optsHi = Array.isArray(q?.optionsHi) ? q.optionsHi : [];
          const correctIdx = typeof q?.correctIndex === 'number' ? q.correctIndex : (typeof q?.answer === 'number' ? q.answer : -1);
          if (optsEn.length > 0) {
            const optList = document.createElement('div');
            optList.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:4px 10px; font-size:12px; color:var(--text-muted,#475569); margin-top:4px;';
            optsEn.forEach((opt, oIdx) => {
              const oEl = document.createElement('div');
              const isCorrectOpt = oIdx === correctIdx;
              oEl.style.cssText = `overflow-wrap:anywhere; padding:3px 6px; border-radius:6px; ${isCorrectOpt ? 'background:rgba(22,163,74,0.12); color:#15803d; font-weight:800; border:1px solid rgba(22,163,74,0.3);' : ''}`;
              const enTxt = typeof opt === 'object' ? (opt.text || opt.label || JSON.stringify(opt)) : String(opt);
              const hiTxt = optsHi[oIdx] && String(optsHi[oIdx]).trim() !== enTxt ? ` / ${optsHi[oIdx]}` : '';
              oEl.textContent = `${String.fromCharCode(65 + oIdx)}) ${enTxt}${hiTxt}`;
              optList.appendChild(oEl);
            });
            qCard.appendChild(optList);
          }
          const ansDisplay = correctIdx >= 0
            ? `Option ${String.fromCharCode(65 + correctIdx)}${optsEn[correctIdx] ? ` — ${typeof optsEn[correctIdx] === 'object' ? (optsEn[correctIdx].text || '') : optsEn[correctIdx]}` : ''}`
            : String(q?.answer ?? q?.correctAnswer ?? q?.correct ?? '').trim();
          if (ansDisplay) {
            const ansEl = document.createElement('div');
            ansEl.style.cssText = 'font-size:11.5px; font-weight:800; color:#059669; margin-top:5px;';
            ansEl.textContent = `Correct Answer: ${ansDisplay}`;
            qCard.appendChild(ansEl);
          }
          const expTxt = String(q?.explanation || q?.explanationEn || q?.solution || '').trim();
          if (expTxt) {
            const expEl = document.createElement('div');
            expEl.style.cssText = 'font-size:11.5px; color:var(--text-muted,#475569); margin-top:4px; padding-top:4px; border-top:1px dashed var(--border,#e2e8f0); white-space:pre-wrap; overflow-wrap:anywhere;';
            expEl.textContent = `Explanation: ${expTxt}`;
            qCard.appendChild(expEl);
          }
          qBox.appendChild(qCard);
        });
        body.appendChild(qBox);
      } else if (remoteCbtLoadError) {
        const errBox = document.createElement('div');
        errBox.style.cssText = 'border:1px solid rgba(220,38,38,0.35); border-radius:10px; padding:11px 13px; background:rgba(220,38,38,0.06); color:#b91c1c; font-size:12.5px; font-weight:700;';
        errBox.textContent = `CBT Question Preview Unavailable: ${remoteCbtLoadError}`;
        body.appendChild(errBox);
      }
      if (textForStats) {
        const txtBox = document.createElement('div');
        txtBox.style.cssText = 'border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:12px; background:var(--background,#f8fafc);';
        const tLbl = document.createElement('div');
        tLbl.style.cssText = 'font-size:11px; font-weight:800; color:var(--text-muted,#475569); margin-bottom:6px; text-transform:uppercase;';
        tLbl.textContent = `${isAudioType ? 'Complete Audio Master Dictation Passage' : 'Complete Content / Master Passage'} (${wordCount.toLocaleString()} Words · ${strokeCount.toLocaleString()} Strokes)`;
        const tBody = document.createElement('div');
        tBody.style.cssText = 'white-space:pre-wrap; word-break:break-word; font-size:13px; line-height:1.68; color:var(--secondary,#0f172a); max-height:380px; overflow-y:auto;';
        tBody.textContent = textForStats;
        txtBox.append(tLbl, tBody);
        body.appendChild(txtBox);
      }

      // Footer
      const ftr = document.createElement('div');
      ftr.style.cssText = 'padding:11px 18px; border-top:1px solid var(--border,#e2e8f0); background:var(--background,#f8fafc); display:flex; justify-content:flex-end; flex-wrap:wrap; gap:8px; flex-shrink:0;';
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'btn btn-secondary btn-sm';
      dlBtn.innerHTML = '<i class="fa-solid fa-download"></i> Download';
      dlBtn.onclick = () => {
        if (typeof window.downloadAdminMaterialItem === 'function') window.downloadAdminMaterialItem(targetId);
      };
      const curPrevRole = String(portalState.currentUser?.role || '').toLowerCase().trim();
      const curPrevPerms = curPrevRole === 'admin' ? getEffectiveAdminRawPermissionsString(portalState.currentUser) : 'ALL';
      const canEditInPreview = curPrevRole === 'superadmin' || canAdminEditMaterialItem(curPrevPerms, item, curPrevRole).allowed;
      if (canEditInPreview) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-primary btn-sm';
        editBtn.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Edit Material';
        editBtn.onclick = () => {
          overlay.remove();
          editMaterialItem(targetId);
        };
        ftr.append(dlBtn, editBtn);
      } else {
        const lockNote = document.createElement('span');
        lockNote.style.cssText = 'font-size:11.5px; font-weight:700; color:#b45309; display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:8px; background:rgba(245,158,11,0.12);';
        lockNote.innerHTML = '<i class="fa-solid fa-lock"></i> View-Only (Outside Your Edit Scope)';
        ftr.append(dlBtn, lockNote);
      }

      box.append(hdr, body, ftr);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
    };

export function renderAdminMaterialsTable() {
      const container = document.getElementById('admin-materials-table-container');
      const pageIndicator = document.getElementById('admin-materials-page-indicator');
      const prevBtn = document.getElementById('admin-materials-prev-btn');
      const nextBtn = document.getElementById('admin-materials-next-btn');

      if (!container) return;
      if (!window._rpAutoDeleteUiHydratedOnce) {
        window._rpAutoDeleteUiHydratedOnce = true;
        hydrateAdminAutoDeletePolicyUI();
      }

      const curTableRole = String(portalState.currentUser?.role || '').toLowerCase().trim();
      const rawTablePerms = curTableRole === 'admin' ? getEffectiveAdminRawPermissionsString(portalState.currentUser) : 'ALL';
      const isMatEditableByMe = (mat) => curTableRole === 'superadmin' || canAdminEditMaterialItem(rawTablePerms, mat, curTableRole).allowed;

      const { filtered, search } = getFilteredAdminMaterials();
      lastFilteredAdminMaterialIds = filtered.filter(isMatEditableByMe).map(m => String(m.ID || '')).filter(Boolean);

      const totalPages = Math.ceil(filtered.length / ADMIN_MATERIALS_PER_PAGE) || 1;
      if (portalState.currentAdminMaterialPage > totalPages) portalState.currentAdminMaterialPage = totalPages;
      if (portalState.currentAdminMaterialPage < 1) portalState.currentAdminMaterialPage = 1;

      const startIndex = (portalState.currentAdminMaterialPage - 1) * ADMIN_MATERIALS_PER_PAGE;
      const paginatedList = filtered.slice(startIndex, startIndex + ADMIN_MATERIALS_PER_PAGE);
      lastPageAdminMaterialIds = paginatedList.filter(isMatEditableByMe).map(m => String(m.ID || '')).filter(Boolean);

      if (pageIndicator) {
        pageIndicator.innerText = `Page ${portalState.currentAdminMaterialPage} of ${totalPages} (${filtered.length} total items)`;
      }
      if (prevBtn) prevBtn.disabled = portalState.currentAdminMaterialPage <= 1;
      if (nextBtn) nextBtn.disabled = portalState.currentAdminMaterialPage >= totalPages;

      if (paginatedList.length === 0) {
        updateAdminMaterialsBulkBarUI();
        if (window._isLoadingAdminData && !search) {
          container.innerHTML = `<div class="rp-catalog-loading-state" style="padding:36px 20px; text-align:center; color:var(--text-muted);"><span class="mini-spin" style="display:inline-block; margin-right:8px;"></span>Loading uploaded study materials…</div>`;
          return;
        }
        container.innerHTML = window.buildRpEmptyStateHtml(
          'No materials match filters',
          search ? `No materials matched "${search}". Clear or reset filters to view all items.` : 'Upload your first audio dictation, typing passage, PDF, Pitman plate, Video Course, or CBT exam above.',
          'Reset Filters',
          'window.resetAdminMaterialsFilters && window.resetAdminMaterialsFilters()'
        );
        return;
      }

      const allPageSelected = lastPageAdminMaterialIds.length > 0 && lastPageAdminMaterialIds.every(id => selectedAdminMaterialIds.has(id));
      let html = `<div class="table-container rp-admin-materials-scroll-wrap" style="width:100%; max-width:100%; min-width:0; overflow-x:auto; -webkit-overflow-scrolling:touch;"><table class="rp-admin-clean-table rp-admin-materials-table" border="1" borderColor="var(--border)" cellpadding="7" style="width:100%; border-collapse:collapse; font-size:12px;">
        <colgroup>
          <col style="width:36px;">
          <col style="width:118px; min-width:108px;">
          <col style="width:24%;">
          <col style="width:15%;">
          <col style="width:12%;">
          <col style="width:15%;">
          <col style="width:20%; min-width:185px;">
        </colgroup>
        <thead>
          <tr style="background:var(--background); color:var(--secondary);">
            <th style="width:36px; text-align:center;"><input type="checkbox" id="admin-mat-select-all-page" ${allPageSelected ? 'checked' : ''} onchange="toggleAdminMaterialsSelectAllPage(this.checked)" title="Select all materials on this page" style="width:16px; height:16px; cursor:pointer;"></th>
            <th style="white-space:nowrap;">Type</th><th>Title / Master Passage</th><th>Subtab &amp; Batch</th><th>Schedule</th><th>Access</th><th>Actions</th>
          </tr>
        </thead><tbody>`;

      const fmtMatDate = (raw) => {
        if (!raw || raw === '-') return '-';
        const d = new Date(String(raw).trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2'));
        if (isNaN(d.getTime())) return String(raw);
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      };

      const nonDownloadableTypes = new Set(['homework', 'announcement', 'announcements', 'cbttest', 'typingtest', 'learningtyping']);
      const downloadableTypes = new Set(['pdf', 'word', 'audio', 'pitman', 'videocourse', 'video', 'videos']);

      paginatedList.forEach(m => {
        const mId = String(m.ID || '');
        const normType = String(m.Type || '').toLowerCase().replace(/[-_\s]/g, '').trim();
        const isDownloadableType = downloadableTypes.has(normType);
        const showDlDropdown = !nonDownloadableTypes.has(normType);
        const isChecked = selectedAdminMaterialIds.has(mId);
        const meta = getParsedMaterialExtraMeta(m);
        const autoDeleteAtVal = (m.AutoDeleteAt && m.AutoDeleteAt !== '-') ? m.AutoDeleteAt : meta.AutoDeleteAt;
        const expireAtVal = (m.ExpireAt && m.ExpireAt !== '-') ? m.ExpireAt : meta.ExpireAt;
        const publishAtVal = (m.PublishAt && m.PublishAt !== '-') ? m.PublishAt : meta.PublishAt;
        let scheduleLabel = '<span style="color:var(--text-muted);">Permanent</span>';
        if (autoDeleteAtVal) {
          const d = new Date(autoDeleteAtVal);
          const isDue = !isNaN(d.getTime()) && Date.now() >= d.getTime();
          scheduleLabel = `<span style="color:${isDue ? '#dc2626' : '#d97706'}; font-weight:700; white-space:nowrap;">${isDue ? 'Due Now' : ('Auto-Del: ' + escapeHtml(fmtMatDate(autoDeleteAtVal)))}</span>`;
        } else if (expireAtVal) {
          scheduleLabel = `<span style="color:#64748b; font-weight:600; white-space:nowrap;">Expires: ${escapeHtml(fmtMatDate(expireAtVal))}</span>`;
        } else if (publishAtVal) {
          scheduleLabel = `<span style="color:#0284c7; font-weight:600; white-space:nowrap;">Publishes: ${escapeHtml(fmtMatDate(publishAtVal))}</span>`;
        }

        const hasAttachedPdf = Boolean((m.AttachedPdfUrl && String(m.AttachedPdfUrl).trim() !== '' && String(m.AttachedPdfUrl).trim() !== '-') || m.HasAttachedPdf);
        const rawPdfDl = String(m.PdfDownloadable ?? m.pdfDownloadable ?? meta.PdfDownloadable ?? '').trim();
        const parsedDlSpec = parseMaterialDownloadRolesSpec(rawPdfDl || 'No');
        const isPdfDl = parsedDlSpec.mode === 'YES' || parsedDlSpec.mode === 'ROLES';
        const dlBadgeLabel = parsedDlSpec.mode === 'YES'
          ? 'Downloadable (User, Member, Admin)'
          : (parsedDlSpec.mode === 'ROLES'
              ? `Downloadable (${parsedDlSpec.roles.map(r => r.charAt(0).toUpperCase() + r.slice(1)).join(', ')})`
              : 'View-Only (No Download)');
        const currentDlSelectVal = parsedDlSpec.mode === 'YES'
          ? 'Yes'
          : (parsedDlSpec.mode === 'ROLES'
              ? ((parsedDlSpec.roles.length === 2 && parsedDlSpec.roles.includes('member') && parsedDlSpec.roles.includes('admin'))
                  ? 'ROLES:member,admin'
                  : `ROLES:${parsedDlSpec.roles.join(',')}`)
              : 'No');
        const targetBatchDisplay = (m.TargetBatch && String(m.TargetBatch).trim() !== '' && String(m.TargetBatch).trim() !== '-' && String(m.TargetBatch).trim().toUpperCase() !== 'ALL')
          ? String(m.TargetBatch).trim()
          : 'All Batches';
        const safeMidAttr = escapeHtml(String(mId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const knownDlOpts = ['No', 'Yes', 'ROLES:member,admin', 'ROLES:admin', 'ROLES:member', 'ROLES:user'];
        const extraDlOptHtml = !knownDlOpts.includes(currentDlSelectVal)
          ? `<option value="${escapeHtml(currentDlSelectVal)}" selected>${escapeHtml(dlBadgeLabel)}</option>`
          : '';
        const canEditRow = isMatEditableByMe(m);
        if (!canEditRow && isChecked) {
          selectedAdminMaterialIds.delete(mId);
        }
        const editBlockTitle = !canEditRow
          ? escapeHtml(canAdminEditMaterialItem(rawTablePerms, m, curTableRole).reason || 'Outside your entitled batch/type scope')
          : 'Edit material';
        html += `<tr>
          <td style="text-align:center;">${canEditRow ? `<input type="checkbox" class="admin-mat-row-chk" value="${escapeHtml(mId)}" ${isChecked ? 'checked' : ''} onchange="toggleAdminMaterialRowSelect('${safeMidAttr}', this.checked)" style="width:16px; height:16px; cursor:pointer;">` : `<span title="${editBlockTitle}" style="color:var(--text-muted); opacity:0.65;"><i class="fa-solid fa-lock"></i></span>`}</td>
          <td style="white-space:nowrap;"><span class="rp-mat-type-badge">${escapeHtml(m.Type || '-')}</span></td>
          <td style="overflow-wrap:anywhere; word-break:break-word;">
            <div style="font-weight:700; color:var(--secondary); overflow-wrap:anywhere;">${escapeHtml(m.Title || '-')}</div>
            ${hasAttachedPdf ? `<div style="margin-top:3px; font-size:10px; font-weight:700; color:${isPdfDl ? '#059669' : '#b91c1c'};"><i class="fa-solid fa-file-pdf"></i> Lecture PDF (${escapeHtml(dlBadgeLabel)})</div>` : ''}
          </td>
          <td style="overflow-wrap:anywhere;">
            <div>${escapeHtml(m.Subtab || '-')}</div>
            <div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">Batch: <strong style="color:var(--secondary);">${escapeHtml(targetBatchDisplay)}</strong></div>
          </td>
          <td class="mono-num" style="font-size:11px; white-space:nowrap;">${scheduleLabel}</td>
          <td style="min-width:0;">
            <span style="font-weight:700; font-size:10.5px; text-transform:uppercase;">${escapeHtml(m.AccessLevel || 'user')}</span>
            ${showDlDropdown ? (canEditRow ? `<div style="margin-top:4px;">
              <select class="form-control" style="padding:3px 5px; font-size:10.5px; font-weight:700; height:auto; width:100%; max-width:100%; min-width:0; box-sizing:border-box; border-color:${isPdfDl ? 'rgba(5,150,105,0.45)' : 'var(--border)'}; color:${isPdfDl ? '#059669' : 'var(--text-muted)'};" onchange="window.quickUpdateAdminMaterialDownloadPerm('${safeMidAttr}', this.value)" title="1-Click Change Download Permission">
                <option value="No" ${currentDlSelectVal === 'No' ? 'selected' : ''}>🔒 View-Only</option>
                <option value="Yes" ${currentDlSelectVal === 'Yes' ? 'selected' : ''}>⬇️ All Roles</option>
                <option value="ROLES:member,admin" ${currentDlSelectVal === 'ROLES:member,admin' ? 'selected' : ''}>⬇️ Member &amp; Admin</option>
                <option value="ROLES:admin" ${currentDlSelectVal === 'ROLES:admin' ? 'selected' : ''}>⬇️ Admin Only</option>
                <option value="ROLES:member" ${currentDlSelectVal === 'ROLES:member' ? 'selected' : ''}>⬇️ Member Only</option>
                <option value="ROLES:user" ${currentDlSelectVal === 'ROLES:user' ? 'selected' : ''}>⬇️ User Only</option>
                ${extraDlOptHtml}
              </select>
            </div>` : `<div style="margin-top:4px; font-size:10.5px; font-weight:700; color:var(--text-muted);">${escapeHtml(dlBadgeLabel)}</div>`) : ''}
          </td>
          <td style="vertical-align:middle; padding:6px;">
            <div class="rp-admin-content-actions">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.previewAdminMaterialItem('${safeMidAttr}')" title="Preview complete material"><i class="fa-solid fa-eye"></i> Preview</button>
              ${isDownloadableType ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:4px 8px; color:#059669; border-color:rgba(5,150,105,0.35);" onclick="window.downloadAdminMaterialItem('${safeMidAttr}')" title="Download file" aria-label="Download material"><i class="fa-solid fa-download"></i></button>` : ''}
              ${canEditRow ? `<button type="button" class="btn btn-sm rp-outline-action-btn" onclick="editMaterialItem('${safeMidAttr}')" title="Edit material"><i class="fa-solid fa-pen"></i> Edit</button>` : `<span title="${editBlockTitle}" style="display:inline-flex; align-items:center; gap:4px; padding:4px 8px; border-radius:7px; border:1px dashed var(--border); font-size:10.5px; font-weight:700; color:var(--text-muted);"><i class="fa-solid fa-lock"></i> View-Only</span>`}
              ${_isSuperAdminRoleNow() ? `<button type="button" class="btn btn-sm rp-soft-danger-btn" onclick="deleteMaterialItem('${safeMidAttr}')" title="Delete material (Superadmin only)" aria-label="Delete material"><i class="fa-solid fa-trash"></i></button>` : ''}
            </div>
          </td>
        </tr>`;
      });

      html += `</tbody></table></div>`;
      container.innerHTML = html;
      updateAdminMaterialsBulkBarUI();
    }

export async function quickUpdateAdminMaterialDownloadPerm(id, newSpec) {
      const targetId = String(id || '').trim();
      if (!targetId) return;
      const cleanSpec = String(newSpec || 'No').trim() || 'No';
      const distinctLists = new Set([portalState.adminData?.materials, portalState.materialsData, portalState.globalData?.materials].filter(Array.isArray));
      let existingItem = null;
      distinctLists.forEach((arr) => {
        if (!existingItem) existingItem = arr.find(m => String(m.ID || m.id || '').trim() === targetId) || null;
      });
      if (!existingItem) return;

      const curRoleQ = String(portalState.currentUser?.role || '').toLowerCase().trim();
      if (curRoleQ === 'admin') {
        const rawPermsQ = getEffectiveAdminRawPermissionsString(portalState.currentUser);
        const editCheck = canAdminEditMaterialItem(rawPermsQ, existingItem, curRoleQ);
        if (!editCheck.allowed) {
          showToast(`🚫 ${editCheck.reason}`, true);
          renderAdminMaterialsTable();
          return;
        }
      } else if (curRoleQ !== 'superadmin') {
        showToast('Forbidden: Only Admin or Superadmin can update material download permissions.', true);
        renderAdminMaterialsTable();
        return;
      }

      const prevPdfDownloadable = existingItem.PdfDownloadable;
      const prevPdfDownloadableLow = existingItem.pdfDownloadable;
      const prevExtraMetaJson = existingItem.ExtraMetaJson;
      const applySpecToList = (arr, specVal, metaJsonOverride = undefined) => {
        if (!Array.isArray(arr)) return;
        const found = arr.find(m => String(m.ID || m.id || '').trim() === targetId);
        if (found) {
          found.PdfDownloadable = specVal;
          found.pdfDownloadable = specVal;
          if (metaJsonOverride !== undefined) {
            found.ExtraMetaJson = metaJsonOverride;
          } else {
            try {
              const rawMetaVal = found.ExtraMetaJson;
              const parsedMetaObj = (rawMetaVal && rawMetaVal !== '-')
                ? (typeof rawMetaVal === 'object' ? { ...rawMetaVal } : JSON.parse(String(rawMetaVal)))
                : {};
              const metaObj = (parsedMetaObj && typeof parsedMetaObj === 'object' && !Array.isArray(parsedMetaObj))
                ? parsedMetaObj
                : {};
              metaObj.PdfDownloadable = specVal;
              found.ExtraMetaJson = JSON.stringify(metaObj);
            } catch (_e) {}
          }
          delete found._parsedExtraMeta;
          delete found._parsedExtraMetaSrc;
        }
      };

      distinctLists.forEach((arr) => applySpecToList(arr, cleanSpec));
      saveFastPortalCache();
      renderAdminMaterialsTable();

      let meta = {};
      try { if (existingItem.ExtraMetaJson && existingItem.ExtraMetaJson !== '-') meta = JSON.parse(String(existingItem.ExtraMetaJson)); } catch (_e) {}
      const payload = {
        id: targetId,
        materialType: existingItem.Type || 'pdf',
        title: existingItem.Title || '',
        subtab: existingItem.Subtab || '-',
        category: existingItem.Category || '-',
        cbtEvalRuleKey: existingItem.CbtEvalRuleKey || meta.CbtEvalRuleKey || undefined,
        contentOrUrl: existingItem.ContentOrUrl || '',
        thumbnailUrl: existingItem.ThumbnailUrl || '',
        logoUrl: existingItem.LogoUrl || '',
        attachedPdfUrl: existingItem.AttachedPdfUrl || meta.AttachedPdfUrl || '',
        pdfDownloadable: cleanSpec,
        accessLevel: existingItem.AccessLevel || 'user',
        targetBatch: existingItem.TargetBatch || meta.TargetBatch || 'ALL',
        timeLimit: existingItem.TimeLimit || '-',
        targetDate: existingItem.TargetDate || '-',
        medium: existingItem.Medium || 'English',
        difficulty: existingItem.Difficulty || 'Medium',
        examDate: existingItem.ExamDate || getLocalDateString(),
        publishAt: existingItem.PublishAt || meta.PublishAt || '',
        expireAt: existingItem.ExpireAt || meta.ExpireAt || '',
        autoDeleteDays: existingItem.AutoDeleteDays || meta.AutoDeleteDays || '',
        autoDeleteAt: existingItem.AutoDeleteAt || meta.AutoDeleteAt || '',
        mediaStartTime: existingItem.MediaStartTime || meta.MediaStartTime || '',
        mediaEndTime: existingItem.MediaEndTime || meta.MediaEndTime || '',
        mergedAudioTracks: existingItem.MergedAudioTracks || meta.MergedAudioTracks || []
      };
      try {
        const res = await apiCall('updateMaterial', payload, true);
        if (res && !res.success) {
          distinctLists.forEach((arr) => applySpecToList(arr, prevPdfDownloadable, prevExtraMetaJson));
          existingItem.pdfDownloadable = prevPdfDownloadableLow;
          saveFastPortalCache();
          renderAdminMaterialsTable();
          showToast(res.message || 'Forbidden: Could not update download permission.', true);
          return;
        }
        _lastAdminDataLoadedAt = 0;
        saveFastPortalCache();
        saveAdminDataToFastCache(portalState.adminData);
        showToast(`Download permission updated to ${cleanSpec === 'No' ? 'View-Only (No Download)' : cleanSpec}!`);
      } catch (_err) {
        distinctLists.forEach((arr) => applySpecToList(arr, prevPdfDownloadable, prevExtraMetaJson));
        existingItem.pdfDownloadable = prevPdfDownloadableLow;
        saveFastPortalCache();
        renderAdminMaterialsTable();
        showToast('Failed to update download permission.', true);
      }
    }
window.quickUpdateAdminMaterialDownloadPerm = quickUpdateAdminMaterialDownloadPerm;

export function downloadAdminMaterialItem(id) {
      const targetId = String(id || '').trim();
      const pools = [
        ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : []),
        ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
        ...(Array.isArray(portalState.globalData?.materials) ? portalState.globalData.materials : [])
      ];
      const item = pools.find(m => String(m.ID || m.id || '').trim() === targetId);
      if (!item) {
        showToast('Material not found.');
        return;
      }
      const tLower = String(item.Type || '').toLowerCase();
      let meta = {};
      try { if (item.ExtraMetaJson && item.ExtraMetaJson !== '-') meta = JSON.parse(String(item.ExtraMetaJson)); } catch (_e) {}
      const attachedPdf = String(item.AttachedPdfUrl || item.attachedPdfUrl || meta.AttachedPdfUrl || '').trim();
      const rawUrl = ((tLower === 'video' || tLower === 'videos' || tLower === 'videocourse') && attachedPdf && attachedPdf !== '-')
        ? attachedPdf
        : String(item.ContentOrUrl || item.Url || item.AudioUrl || '').trim();
      if (!rawUrl || rawUrl === '-') {
        showToast('No downloadable file or content found for this item.');
        return;
      }
      if (/^https?:\/\//i.test(rawUrl) && typeof window.downloadItem === 'function') {
        const dlKind = (tLower === 'audio') ? 'audio' : ((tLower === 'pitman' || tLower === 'word' || tLower === 'words') ? 'image' : 'pdf');
        window.downloadItem(rawUrl, dlKind, item.AccessLevel || 'user', item.TargetBatch || 'ALL', item.Type || 'pdf', targetId);
        return;
      }
      const blob = new Blob([rawUrl], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${String(item.Title || targetId || 'Material').replace(/[^a-zA-Z0-9_-]/g, '_')}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
      showToast(`Downloading "${item.Title || targetId}"...`);
    }
window.downloadAdminMaterialItem = downloadAdminMaterialItem;

export function paginateAdminMaterials(direction) {
      const { filtered } = getFilteredAdminMaterials();
      const totalPages = Math.ceil(filtered.length / ADMIN_MATERIALS_PER_PAGE) || 1;

      if (direction === 1 && portalState.currentAdminMaterialPage < totalPages) {
        portalState.currentAdminMaterialPage++;
      } else if (direction === -1 && portalState.currentAdminMaterialPage > 1) {
        portalState.currentAdminMaterialPage--;
      }
      renderAdminMaterialsTable();
    }

export async function deleteMaterialItem(id, skipConfirm = false) {
      if (!_isSuperAdminRoleNow()) {
        showToast('Forbidden: Only Superadmin can delete uploaded materials.', true);
        return;
      }
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Material?', 'Are you sure you want to permanently delete this material?', () => deleteMaterialItem(id, true));
        return;
      }
      return rpWithActionLock(`del_mat_${String(id || '').trim()}`, null, async () => {
      const res = await apiCall('deleteMaterial', { id: id });
      const outcome = resolveMutationOutcome(res, 'Material deleted.', 'Could not delete material.');
      if (outcome.ok) {
        showToast(outcome.message, 'success');
        const delId = String(id || '').trim();
        selectedAdminMaterialIds.delete(delId);
        if (portalState.adminData && Array.isArray(portalState.adminData.materials)) {
          portalState.adminData.materials = portalState.adminData.materials.filter(m => String(m.ID || m.id || '').trim() !== delId);
        }
        if (Array.isArray(portalState.materialsData)) {
          portalState.materialsData = portalState.materialsData.filter(m => String(m.ID || m.id || '').trim() !== delId);
        }
        if (portalState.globalData && Array.isArray(portalState.globalData.materials)) {
          portalState.globalData.materials = portalState.globalData.materials.filter(m => String(m.ID || m.id || '').trim() !== delId);
        }
        _lastAdminDataLoadedAt = 0;
        saveFastPortalCache();
        saveAdminDataToFastCache(portalState.adminData);
        renderAdminMaterialsTable();
        loadAdminData(true, { forceFresh: true });
      } else {
        showToast(outcome.message, 'error');
      }
      });
    }

export async function handleAddSubtab() {
      if (!_requireSuperadminAction('manage subtab categories')) return;
      return rpWithActionLock('admin_add_subtab', null, async () => {
      const type = document.getElementById('new-subtab-type')?.value || '';
      const name = document.getElementById('new-subtab-name')?.value || '';

      if (!type || !name.trim()) {
        showToast('Please select material type and enter subtab name (*).');
        return;
      }
      const cleanName = name.trim();

      try {
        const res = await apiCall('manageSubtab', { subAction: 'add', type: type, subtabName: cleanName });
        showToast((res && res.message) || 'Subtab processed.');
        if (res && res.success) {
          const newStb = { ID: res.id || ('STB-' + Date.now()), Type: type, SubtabName: cleanName };
          if (portalState.adminData && Array.isArray(portalState.adminData.subtabs)) {
            if (!portalState.adminData.subtabs.some(s => String(s.Type || '').toLowerCase() === type.toLowerCase() && String(s.SubtabName || '').toLowerCase() === cleanName.toLowerCase())) {
              portalState.adminData.subtabs.unshift(newStb);
            }
          }
          if (Array.isArray(portalState.subtabsData)) {
            if (!portalState.subtabsData.some(s => String(s.Type || '').toLowerCase() === type.toLowerCase() && String(s.SubtabName || '').toLowerCase() === cleanName.toLowerCase())) {
              portalState.subtabsData.unshift(newStb);
            }
          }
          saveFastPortalCache();
          renderAdminSubtabsTable();
          adjustAdminUploadForm();
          loadAdminData(true);
        }
      } finally {
        // Requirement #1: Always clear textbox & dropdown selection on success OR failure
        const nameEl = document.getElementById('new-subtab-name');
        if (nameEl) nameEl.value = '';
        const typeEl = document.getElementById('new-subtab-type');
        if (typeEl) typeEl.selectedIndex = 0;
      }
      });
    }

export function resetSubtabForm() {
      const form = document.getElementById('admin-subtab-form');
      if (form) form.reset();
      showToast('Subtab form reset.');
    }

portalState.currentAdminSubtabPage = 1;

export const ADMIN_SUBTABS_PER_PAGE = 30;

export function renderAdminSubtabsTable() {
      const container = document.getElementById('admin-subtabs-table-container');
      const pageIndicator = document.getElementById('admin-subtabs-page-indicator');
      const searchInput = document.getElementById('admin-search-subtabs');
      const typeFilterSelect = document.getElementById('admin-filter-subtab-type');
      
      if (!container) return;

      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      if (search && typeFilterSelect) {
        typeFilterSelect.value = 'ALL';
      }

      const typeFilter = typeFilterSelect ? typeFilterSelect.value : 'ALL';
      const adminSubtabs = Array.isArray(portalState.adminData?.subtabs) ? portalState.adminData.subtabs : [];
      const fallbackSubtabs = Array.isArray(portalState.subtabsData) && portalState.subtabsData.length > 0
        ? portalState.subtabsData
        : (Array.isArray(portalState.globalData?.subtabs) ? portalState.globalData.subtabs : []);
      const allSubtabs = adminSubtabs.length > 0 ? adminSubtabs : fallbackSubtabs;
      
      let filtered = [];
      if (search) {
        filtered = allSubtabs.filter(stb => {
          const name = String(stb.SubtabName || '').toLowerCase();
          const type = String(stb.Type || '').toLowerCase();
          return name.includes(search) || type.includes(search);
        });
      } else {
        filtered = [...allSubtabs];
      }

      if (typeFilter !== 'ALL') {
        filtered = filtered.filter(stb => String(stb.Type || '').toLowerCase() === typeFilter.toLowerCase());
      }

      const totalPages = Math.ceil(filtered.length / ADMIN_SUBTABS_PER_PAGE) || 1;
      if (portalState.currentAdminSubtabPage > totalPages) portalState.currentAdminSubtabPage = totalPages;
      if (portalState.currentAdminSubtabPage < 1) portalState.currentAdminSubtabPage = 1;

      const startIndex = (portalState.currentAdminSubtabPage - 1) * ADMIN_SUBTABS_PER_PAGE;
      const paginatedList = filtered.slice(startIndex, startIndex + ADMIN_SUBTABS_PER_PAGE);

      if (pageIndicator) {
        pageIndicator.innerText = `Page ${portalState.currentAdminSubtabPage} of ${totalPages} (${filtered.length} total subtabs)`;
        const stPagerWrap = pageIndicator.parentElement;
        if (stPagerWrap) {
          stPagerWrap.querySelectorAll('button').forEach((b) => {
            const t = (b.textContent || '').toLowerCase();
            if (t.includes('prev')) b.disabled = portalState.currentAdminSubtabPage <= 1 || filtered.length === 0;
            if (t.includes('next')) b.disabled = portalState.currentAdminSubtabPage >= totalPages || filtered.length === 0;
          });
        }
      }

      if (paginatedList.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: var(--text-muted);">No matching subtabs found${search ? ' for search: ' + escapeHtml(search) : ''}.</div>`;
        return;
      }

      const SUBTAB_TYPE_META = {
        pdf: { label: 'PDF Library', color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
        audio: { label: 'Audio Dictation', color: '#0284c7', bg: 'rgba(2,132,199,0.1)' },
        pitman: { label: 'Pitman Shorthand', color: '#7c3aed', bg: 'rgba(124,58,237,0.1)' },
        cbttest: { label: 'CBT Exam', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
        cbt: { label: 'CBT Exam', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
        videocourse: { label: 'Video Course', color: '#db2777', bg: 'rgba(219,39,119,0.1)' },
        video: { label: 'Video Course', color: '#db2777', bg: 'rgba(219,39,119,0.1)' },
        learningtyping: { label: 'Learning Typing', color: '#0d9488', bg: 'rgba(13,148,136,0.1)' },
        typingtest: { label: 'Skill Typing', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
        typing: { label: 'Skill Typing', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
        words: { label: 'Words & Outlines', color: '#4f46e5', bg: 'rgba(79,70,229,0.1)' }
      };
      const allMats = [
        ...((portalState.adminData && Array.isArray(portalState.adminData.materials)) ? portalState.adminData.materials : []),
        ...((!portalState.adminData?.materials && Array.isArray(portalState.materialsData)) ? portalState.materialsData : [])
      ];
      const countSubtabItems = (t, sName) => {
        const tk = String(t || '').toLowerCase().trim();
        const sk = String(sName || '').toLowerCase().trim();
        if (!sk) return 0;
        return allMats.filter(m => {
          const mt = String(m.Type || m.type || '').toLowerCase().trim();
          const ms = String(m.Subtab || m.SubtabName || m.subtab || m.Category || m.category || '').toLowerCase().trim();
          return ms === sk && (!tk || !mt || mt === tk || (tk === 'cbttest' && mt === 'cbt') || (tk === 'videocourse' && mt === 'video'));
        }).length;
      };

      window._adminPaginatedSubtabsRef = paginatedList;
      let html = `<div class="table-container"><table class="rp-admin-clean-table" style="min-width:520px;">
        <thead><tr><th>Category</th><th>Subtab Name</th><th style="text-align:center;">Items</th><th style="text-align:right;">Actions</th></tr></thead><tbody>`;

      paginatedList.forEach((stb, idx) => {
        const tRaw = String(stb.Type || '-').trim().toLowerCase();
        const meta = SUBTAB_TYPE_META[tRaw] || { label: String(stb.Type || '-').replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), color: 'var(--primary)', bg: 'rgba(37,99,235,0.1)' };
        const itemCount = countSubtabItems(stb.Type, stb.SubtabName);
        html += `<tr>
          <td><span style="display:inline-flex; align-items:center; padding:3px 9px; border-radius:6px; font-size:11px; font-weight:800; color:${meta.color}; background:${meta.bg}; white-space:nowrap;">${escapeHtml(meta.label)}</span></td>
          <td style="font-weight:700; color:var(--secondary);">${escapeHtml(stb.SubtabName || '-')}</td>
          <td style="text-align:center;" class="mono-num"><strong>${itemCount}</strong></td>
          <td style="text-align:right;">
            <div style="display:inline-flex; gap:6px; flex-wrap:nowrap;">
              <button type="button" class="btn rp-outline-action-btn btn-sm" onclick="promptEditSubtabByIndex(${idx})"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
              <button type="button" class="btn rp-soft-danger-btn btn-sm" onclick="deleteSubtabByIndex(${idx})" ${itemCount > 0 ? `title="Contains ${itemCount} item(s) — move or delete them first"` : ''}><i class="fa-solid fa-trash-can"></i> Delete</button>
            </div>
          </td>
        </tr>`;
      });
      html += `</tbody></table></div>`;
      container.innerHTML = html;
    }

export function promptEditSubtabByIndex(idx) {
      const list = Array.isArray(window._adminPaginatedSubtabsRef) ? window._adminPaginatedSubtabsRef : [];
      const stb = list[idx];
      if (!stb) {
        showToast('Subtab record not found. Please refresh the list.');
        return;
      }
      promptEditSubtab(stb.Type, stb.SubtabName, stb.ID || '');
    }
window.promptEditSubtabByIndex = promptEditSubtabByIndex;

export function deleteSubtabByIndex(idx) {
      const list = Array.isArray(window._adminPaginatedSubtabsRef) ? window._adminPaginatedSubtabsRef : [];
      const stb = list[idx];
      if (!stb) {
        showToast('Subtab record not found. Please refresh the list.');
        return;
      }
      deleteSubtabItem(stb.Type, stb.SubtabName);
    }
window.deleteSubtabByIndex = deleteSubtabByIndex;

export function paginateAdminSubtabs(direction) {
      const searchInput = document.getElementById('admin-search-subtabs');
      const typeFilterSelect = document.getElementById('admin-filter-subtab-type');
      
      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      const typeFilter = typeFilterSelect ? typeFilterSelect.value : 'ALL';
      const allSubtabs = portalState.adminData.subtabs || [];

      let filtered = [];
      if (search) {
        filtered = allSubtabs.filter(stb => 
          String(stb.SubtabName || '').toLowerCase().includes(search) ||
          String(stb.Type || '').toLowerCase().includes(search)
        );
      } else {
        filtered = [...allSubtabs];
      }

      if (typeFilter !== 'ALL') {
        filtered = filtered.filter(stb => String(stb.Type || '').toLowerCase() === typeFilter.toLowerCase());
      }

      const totalPages = Math.ceil(filtered.length / ADMIN_SUBTABS_PER_PAGE) || 1;

      if (direction === 1 && portalState.currentAdminSubtabPage < totalPages) {
        portalState.currentAdminSubtabPage++;
      } else if (direction === -1 && portalState.currentAdminSubtabPage > 1) {
        portalState.currentAdminSubtabPage--;
      }
      renderAdminSubtabsTable();
    }

export function promptEditSubtab(oldType, oldSubtabName, oldId = '') {
      let modal = document.getElementById('inline-edit-subtab-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'inline-edit-subtab-modal';
        modal.className = 'modal-backdrop';
        modal.style.cssText = 'z-index: 9500; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15,23,42,0.75);';
        document.body.appendChild(modal);
      }
      const rawType = String(oldType || '');
      const rawOld = String(oldSubtabName || '');
      const rawId = String(oldId || '').trim();
      window._editingSubtabTarget = { id: rawId, oldType: rawType, oldSubtabName: rawOld };
      modal.innerHTML = `
        <div class="modal-content" style="max-width: 440px; width: 100%; border-radius: 14px; padding: 20px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 20px 45px rgba(0,0,0,0.35);">
          <h4 style="margin: 0 0 8px 0; font-size: 15px; font-weight: 800; color: var(--secondary);"><i class="fa-solid fa-pen-to-square" style="color: var(--primary);"></i> Edit Subtab Name [${escapeHtml(rawType)}]</h4>
          <p style="margin: 0 0 10px 0; font-size: 12px; color: var(--text-muted);">Renaming this subtab will also update materials assigned to "${escapeHtml(rawOld)}".</p>
          <input type="text" id="inline-edit-subtab-input" class="form-control" style="margin-bottom: 14px;">
          <div style="display: flex; justify-content: flex-end; gap: 8px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="cancelInlineEditSubtab()">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="confirmInlineEditSubtab()"><i class="fa-solid fa-check"></i> Save Subtab</button>
          </div>
        </div>
      `;
      modal.style.display = 'flex';
      const inpEl = document.getElementById('inline-edit-subtab-input');
      if (inpEl) {
        inpEl.value = rawOld;
        inpEl.onkeydown = (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); confirmInlineEditSubtab(); }
          else if (ev.key === 'Escape') { ev.preventDefault(); cancelInlineEditSubtab(); }
        };
        setTimeout(() => inpEl.focus(), 50);
      }
    }

export function cancelInlineEditSubtab() {
      window._editingSubtabTarget = null;
      const modal = document.getElementById('inline-edit-subtab-modal');
      if (modal) modal.style.display = 'none';
    }
window.cancelInlineEditSubtab = cancelInlineEditSubtab;

export async function confirmInlineEditSubtab(oldTypeArg, oldSubtabNameArg) {
      if (!_requireSuperadminAction('rename subtab categories')) return;
      const target = window._editingSubtabTarget || {};
      const oldType = (oldTypeArg !== undefined && oldTypeArg !== null) ? String(oldTypeArg) : String(target.oldType || '');
      const oldSubtabName = (oldSubtabNameArg !== undefined && oldSubtabNameArg !== null) ? String(oldSubtabNameArg) : String(target.oldSubtabName || '');
      const subtabId = String(target.id || '').trim();
      const inp = document.getElementById('inline-edit-subtab-input');
      const newName = inp ? inp.value.trim() : '';
      if (!newName) {
        showToast('Please enter a valid subtab name.');
        return;
      }
      window._editingSubtabTarget = null;
      const modal = document.getElementById('inline-edit-subtab-modal');
      if (modal) modal.style.display = 'none';
      const res = await apiCall('manageSubtab', {
        subAction: 'edit',
        id: subtabId || undefined,
        type: oldType,
        oldSubtabName: oldSubtabName,
        newSubtabName: newName
      });
      const outcome = resolveMutationOutcome(res, `Renamed subtab to "${newName}".`, 'Could not rename subtab.');
      if (outcome.ok) {
        showToast(outcome.message, 'success');
        const updateStbList = (arr) => {
          if (!Array.isArray(arr)) return;
          arr.forEach(s => {
            if (String(s.Type || '').toLowerCase() === oldType.toLowerCase() && String(s.SubtabName || '').toLowerCase() === oldSubtabName.toLowerCase()) {
              s.SubtabName = newName;
            }
          });
        };
        updateStbList(portalState.adminData?.subtabs);
        updateStbList(portalState.subtabsData);
        saveFastPortalCache();
        renderAdminSubtabsTable();
        adjustAdminUploadForm();
        loadAdminData(true);
      } else {
        showToast(outcome.message, 'error');
      }
    }

export async function deleteSubtabItem(type, subtabName, skipConfirm = false) {
      if (!_requireSuperadminAction('delete subtab categories')) return;
      const allMats = [
        ...((portalState.adminData && Array.isArray(portalState.adminData.materials)) ? portalState.adminData.materials : []),
        ...((!portalState.adminData?.materials && Array.isArray(portalState.materialsData)) ? portalState.materialsData : [])
      ];
      const tk = String(type || '').toLowerCase().trim();
      const sk = String(subtabName || '').toLowerCase().trim();
      const attachedCount = allMats.filter(m => {
        const mt = String(m.Type || m.type || '').toLowerCase().trim();
        const ms = String(m.Subtab || m.SubtabName || m.subtab || m.Category || m.category || '').toLowerCase().trim();
        return ms === sk && (!tk || !mt || mt === tk || (tk === 'cbttest' && mt === 'cbt') || (tk === 'videocourse' && mt === 'video'));
      }).length;
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        const warnText = attachedCount > 0
          ? `⚠️ "${subtabName}" currently contains ${attachedCount} uploaded file(s). Move or reassign them first, or confirm to delete this category anyway.`
          : `Delete category "${subtabName}"?`;
        window.rpConfirmDelete(attachedCount > 0 ? 'Subtab Still Contains Files' : 'Delete Subtab Category?', warnText, () => deleteSubtabItem(type, subtabName, true));
        return;
      }
      return rpWithActionLock(`del_subtab_${String(type || '')}_${String(subtabName || '')}`, null, async () => {
      const res = await apiCall('manageSubtab', { subAction: 'delete', type: type, subtabName: subtabName });
      const outcome = resolveMutationOutcome(res, `Deleted subtab "${subtabName}".`, `Could not delete subtab "${subtabName}".`);
      if (outcome.ok) {
        showToast(outcome.message, 'success');
        const filterStbList = (arr) => {
          if (!Array.isArray(arr)) return [];
          return arr.filter(s => !(String(s.Type || '').toLowerCase() === String(type || '').toLowerCase() && String(s.SubtabName || '').toLowerCase() === String(subtabName || '').toLowerCase()));
        };
        if (portalState.adminData && Array.isArray(portalState.adminData.subtabs)) {
          portalState.adminData.subtabs = filterStbList(portalState.adminData.subtabs);
        }
        if (Array.isArray(portalState.subtabsData)) {
          portalState.subtabsData = filterStbList(portalState.subtabsData);
        }
        saveFastPortalCache();
        renderAdminSubtabsTable();
        adjustAdminUploadForm();
        loadAdminData(true);
      } else {
        showToast(outcome.message, 'error');
      }
      });
    }

window.toggleAdminBannerSameModeUI = function() {
      const sameChk = document.getElementById('banner-same-for-both-chk');
      const loggedOutWrap = document.getElementById('banner-logged-out-input-wrap');
      const loggedInLabel = document.getElementById('banner-logged-in-label');
      const isSame = Boolean(sameChk && sameChk.checked);
      if (loggedOutWrap) loggedOutWrap.style.display = isSame ? 'none' : '';
      if (loggedInLabel) {
        loggedInLabel.innerHTML = isSame
          ? '<i class="fa-solid fa-bullhorn"></i> Top Scrolling Banner Text (Shown for Both Logged-In &amp; Logged-Out) <span class="required-star">*</span>'
          : '<i class="fa-solid fa-user-check"></i> Logged-In Student Top Scrolling Banner Text <span class="required-star">*</span>';
      }
    };

window.copyLoggedInBannerToLoggedOut = function() {
      const textInput = document.getElementById('banner-text-input');
      const loggedOutTextInput = document.getElementById('banner-logged-out-text-input');
      if (textInput && loggedOutTextInput) {
        loggedOutTextInput.value = textInput.value;
        showToast('Copied Logged-In banner text to Logged-Out banner.');
      }
    };

export async function handleSaveBannerSettings() {
      return rpWithActionLock('admin_save_banner', null, async () => {
      const enableChk = document.getElementById('banner-enable-chk');
      const sameChk = document.getElementById('banner-same-for-both-chk');
      const startInput = document.getElementById('banner-start-input');
      const stopInput = document.getElementById('banner-stop-input');
      const textInput = document.getElementById('banner-text-input');

      const loggedOutTextInput = document.getElementById('banner-logged-out-text-input');
      let enabledState = enableChk ? enableChk.checked : false;
      const sameForBoth = Boolean(sameChk && sameChk.checked);
      const stopVal = stopInput ? stopInput.value : '';
      let isExpired = false;

      if (stopVal) {
        const stopDate = new Date(stopVal);
        if (!isNaN(stopDate.getTime()) && new Date() > stopDate) {
          enabledState = false;
          isExpired = true;
          if (enableChk) enableChk.checked = false;
        }
      }

      const loggedInTextVal = textInput ? textInput.value.trim() : '';
      const rawLoggedOutVal = loggedOutTextInput ? loggedOutTextInput.value.trim() : '';
      const effectiveLoggedOutVal = sameForBoth ? loggedInTextVal : rawLoggedOutVal;

      const bannerPayload = {
        enabled: enabledState,
        expiredAutoDisabled: isExpired,
        startTime: startInput ? startInput.value : '',
        stopTime: stopVal,
        text: loggedInTextVal,
        loggedOutText: effectiveLoggedOutVal,
        sameForBoth,
        bannerMode: sameForBoth ? 'same' : 'different'
      };

      const res = await apiCall('updateBannerSettings', bannerPayload);
      const outcome = resolveMutationOutcome(
        res,
        sameForBoth ? 'Same scrolling banner saved for both Logged-In & Logged-Out users.' : 'Logged-In & Logged-Out top banners updated successfully.',
        'Could not save top banner settings.'
      );
      if (!outcome.ok) {
        showToast(outcome.message, 'error');
        return;
      }
      // Mirror Logged-Out scrolling banner text + mode/schedule into dateSpecificBanners cloud store so getPublicStats delivers it on every device before login
      try {
        const dbMap = getDateSpecificBannersMap();
        if (bannerPayload.loggedOutText || sameForBoth) {
          dbMap['__LOGGED_OUT_BANNER__'] = {
            date: '__LOGGED_OUT_BANNER__',
            text: bannerPayload.loggedOutText,
            enabled: bannerPayload.enabled,
            startTime: bannerPayload.startTime,
            stopTime: bannerPayload.stopTime,
            sameForBoth: bannerPayload.sameForBoth,
            bannerMode: bannerPayload.bannerMode,
            updatedAt: new Date().toISOString()
          };
        } else {
          delete dbMap['__LOGGED_OUT_BANNER__'];
        }
        saveDateSpecificBannersMap(dbMap, true);
      } catch (e) {}
      showToast(
        isExpired
          ? 'Stop Time has already passed — Banner automatically marked as Disabled.'
          : outcome.message,
        'success'
      );
      if (!portalState.adminData) portalState.adminData = {};
      portalState.adminData.banner = bannerPayload;
      if (portalState.globalData) portalState.globalData.banner = bannerPayload;
      try { localStorage.setItem('steno_public_top_banner', JSON.stringify(bannerPayload)); } catch (e) {}
      // Clear input boxes after saving so saved banner values don't remain stuck in the composer
      if (startInput) startInput.value = '';
      if (stopInput) stopInput.value = '';
      if (textInput) textInput.value = '';
      if (loggedOutTextInput) loggedOutTextInput.value = '';
      const cancelTopBtn = document.getElementById('top-banner-cancel-edit-btn');
      if (cancelTopBtn) cancelTopBtn.style.display = 'none';
      renderAdminBannersTable();
      renderPromoBanner();
      });
    }

function getResolvedAdminActiveBanner() {
      let banner = { enabled: false, startTime: '', stopTime: '', text: '', loggedOutText: '', sameForBoth: false, bannerMode: 'different' };
      try {
        if (portalState.adminData && portalState.adminData.banner) {
          banner = (typeof portalState.adminData.banner === 'string') ? JSON.parse(portalState.adminData.banner) : { ...portalState.adminData.banner };
        }
        const cached = JSON.parse(localStorage.getItem('steno_public_top_banner') || '{}') || {};
        const dbMap = getDateSpecificBannersMap();
        const cloudLoggedOut = dbMap['__LOGGED_OUT_BANNER__'];
        const cloudLoggedOutTxt = cloudLoggedOut ? (typeof cloudLoggedOut === 'object' ? (cloudLoggedOut.text || '') : String(cloudLoggedOut)) : '';
        if (!banner.loggedOutText && cloudLoggedOutTxt) banner.loggedOutText = cloudLoggedOutTxt;
        if (!banner.loggedOutText && cached.loggedOutText) banner.loggedOutText = cached.loggedOutText;
        if (banner.sameForBoth === undefined) {
          if (cloudLoggedOut && typeof cloudLoggedOut === 'object' && typeof cloudLoggedOut.sameForBoth === 'boolean') {
            banner.sameForBoth = cloudLoggedOut.sameForBoth;
          } else if (typeof cached.sameForBoth === 'boolean') {
            banner.sameForBoth = cached.sameForBoth;
          } else {
            banner.sameForBoth = Boolean(banner.text && banner.loggedOutText && String(banner.text).trim() === String(banner.loggedOutText).trim());
          }
        }
      } catch (e) {
        console.error("Error parsing banner data:", e);
      }
      return banner;
    }

export function editActiveTopBanner() {
      if (!bannerSelectedCards.has('topbanner')) {
        bannerSelectedCards.clear();
        bannerSelectedCards.add('topbanner');
        renderBannerPromoCardSelectionState();
      }
      const banner = getResolvedAdminActiveBanner();
      const enableChk = document.getElementById('banner-enable-chk');
      const sameChk = document.getElementById('banner-same-for-both-chk');
      const startInput = document.getElementById('banner-start-input');
      const stopInput = document.getElementById('banner-stop-input');
      const textInput = document.getElementById('banner-text-input');
      const loggedOutTextInput = document.getElementById('banner-logged-out-text-input');
      const cancelBtn = document.getElementById('top-banner-cancel-edit-btn');
      const isBannerActive = banner.enabled === true || String(banner.enabled).toLowerCase() === 'true';
      const isSameMode = Boolean(banner.sameForBoth || banner.bannerMode === 'same');
      const toLocalDT = (v) => {
        if (!v || v === '-') return '';
        const s = String(v).trim();
        const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(s);
        const isoLike = !hasTz && s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
        if (isoLike) return `${isoLike[1]}T${isoLike[2]}`;
        const d = new Date(s);
        if (isNaN(d.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };

      if (enableChk) enableChk.checked = isBannerActive;
      if (sameChk) sameChk.checked = isSameMode;
      if (startInput) startInput.value = toLocalDT(banner.startTime);
      if (stopInput) stopInput.value = toLocalDT(banner.stopTime);
      if (textInput) textInput.value = (banner.text && banner.text !== '-') ? banner.text : '';
      if (loggedOutTextInput) {
        const rawOut = isSameMode ? banner.text : banner.loggedOutText;
        loggedOutTextInput.value = (rawOut && rawOut !== '-') ? rawOut : '';
      }
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';
      if (typeof window.toggleAdminBannerSameModeUI === 'function') window.toggleAdminBannerSameModeUI();
      if (textInput) {
        textInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        textInput.focus();
      }
      showToast('Saved Top Banner loaded into editor. Modify and click Save, or click Cancel Edit.');
    }
window.editActiveTopBanner = editActiveTopBanner;

export function cancelEditActiveTopBanner(silent = false) {
      const startInput = document.getElementById('banner-start-input');
      const stopInput = document.getElementById('banner-stop-input');
      const textInput = document.getElementById('banner-text-input');
      const loggedOutTextInput = document.getElementById('banner-logged-out-text-input');
      const cancelBtn = document.getElementById('top-banner-cancel-edit-btn');
      if (startInput) startInput.value = '';
      if (stopInput) stopInput.value = '';
      if (textInput) textInput.value = '';
      if (loggedOutTextInput) loggedOutTextInput.value = '';
      if (cancelBtn) cancelBtn.style.display = 'none';
      renderAdminBannersTable();
      if (!silent) showToast('Top Banner edit cancelled.');
    }
window.cancelEditActiveTopBanner = cancelEditActiveTopBanner;

export function renderAdminBannersTable() {
      const container = document.getElementById('admin-banners-table-container');
      if (!container) return;

      const banner = getResolvedAdminActiveBanner();

      // 👉 Check if stopTime has passed right now!
      let isExpiredNow = false;
      if (banner.stopTime) {
        const stopDate = new Date(banner.stopTime);
        if (!isNaN(stopDate.getTime()) && new Date() > stopDate) {
          isExpiredNow = true;
          banner.enabled = false;
        }
      }

      const enableChk = document.getElementById('banner-enable-chk');
      const sameChk = document.getElementById('banner-same-for-both-chk');
      const isBannerActive = !isExpiredNow && (banner.enabled === true || String(banner.enabled).toLowerCase() === 'true');
      const isSameMode = Boolean(banner.sameForBoth || banner.bannerMode === 'same');

      if (enableChk) enableChk.checked = isBannerActive;
      if (sameChk) sameChk.checked = isSameMode;
      if (typeof window.toggleAdminBannerSameModeUI === 'function') window.toggleAdminBannerSameModeUI();

      const statusBadgeText = isExpiredNow
        ? 'Disabled (Time Expired)'
        : (isBannerActive ? 'Active' : 'Disabled');
      const modeBadgeText = isSameMode ? 'Same for Both' : 'Different';

      const fmtBannerDt = (raw) => {
        if (!raw || raw === '-') return '-';
        const d = new Date(String(raw).trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2'));
        if (isNaN(d.getTime())) return String(raw);
        return `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
      };

      // Pre-populate active banner values into the form inputs when not already being edited
      const startInput = document.getElementById('banner-start-input');
      const stopInput = document.getElementById('banner-stop-input');
      const textInput = document.getElementById('banner-text-input');
      const loggedOutTextInput = document.getElementById('banner-logged-out-text-input');
      if (textInput && !textInput.value && banner.text && textInput !== document.activeElement) {
        textInput.value = String(banner.text);
      }
      if (loggedOutTextInput && !loggedOutTextInput.value && banner.loggedOutText && loggedOutTextInput !== document.activeElement) {
        loggedOutTextInput.value = String(banner.loggedOutText);
      }
      if (startInput && !startInput.value && banner.startTime && startInput !== document.activeElement) {
        startInput.value = formatIsoForDatetimeLocal(banner.startTime);
      }
      if (stopInput && !stopInput.value && banner.stopTime && stopInput !== document.activeElement) {
        stopInput.value = formatIsoForDatetimeLocal(banner.stopTime);
      }

      container.innerHTML = `
        <div class="table-container" style="margin-top:10px; border:1px solid var(--border); border-radius:10px; overflow-x:auto;">
        <table class="rp-admin-clean-table">
          <thead>
            <tr>
              <th>Status</th><th>Mode</th><th>Start Time</th><th>Stop Time</th><th>Logged-In Banner</th><th>Logged-Out Banner</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <span style="color: ${isBannerActive ? '#16a34a' : '#dc2626'}; font-weight: 800;">
                  ${statusBadgeText}
                </span>
              </td>
              <td><span style="font-weight: 800; color: var(--primary); white-space:nowrap;">${modeBadgeText}</span></td>
              <td class="mono-num" style="white-space:nowrap;">${escapeHtml(fmtBannerDt(banner.startTime))}</td>
              <td class="mono-num" style="white-space:nowrap;">${escapeHtml(fmtBannerDt(banner.stopTime))}</td>
              <td style="min-width:170px;">${banner.text ? escapeHtml(String(banner.text)).replace(/\r?\n|\s*\|\|\s*/g, ' &nbsp;◆&nbsp; ') : '-'}</td>
              <td style="min-width:170px;">${isSameMode ? (banner.text ? escapeHtml(String(banner.text)).replace(/\r?\n|\s*\|\|\s*/g, ' &nbsp;◆&nbsp; ') : '-') : (banner.loggedOutText ? escapeHtml(String(banner.loggedOutText)).replace(/\r?\n|\s*\|\|\s*/g, ' &nbsp;◆&nbsp; ') : '-')}</td>
              <td>
                <div style="display:flex; gap:6px; flex-wrap:nowrap;">
                  <button type="button" class="btn rp-outline-action-btn btn-sm" onclick="editActiveTopBanner()"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
                  <button type="button" class="btn rp-soft-danger-btn btn-sm" onclick="deleteBannerItem('active')">Reset</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      `;
    }

export async function deleteBannerItem(id, skipConfirm = false) {
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Top Banner?', 'Clear and disable the active website top banner?', () => deleteBannerItem(id, true));
        return;
      }
      const emptyBanner = { enabled: false, startTime: '', stopTime: '', text: '', loggedOutText: '' };
      const res = await apiCall('updateBannerSettings', emptyBanner);
      const outcome = resolveMutationOutcome(res, 'Top Banners reset.', 'Could not reset top banner.');
      if (!outcome.ok) {
        showToast(outcome.message, 'error');
        return;
      }
      try {
        const dbMap = getDateSpecificBannersMap();
        if (dbMap['__LOGGED_OUT_BANNER__']) {
          delete dbMap['__LOGGED_OUT_BANNER__'];
          saveDateSpecificBannersMap(dbMap, true);
        }
      } catch (e) {}
      showToast(outcome.message, 'success');
      if (!portalState.adminData) portalState.adminData = {};
      portalState.adminData.banner = emptyBanner;
      if (portalState.globalData) portalState.globalData.banner = emptyBanner;
      try { localStorage.setItem('steno_public_top_banner', JSON.stringify(emptyBanner)); } catch (e) {}
      renderAdminBannersTable();
      renderPromoBanner();
    }

export function handleSaveDateSpecificBanner() {
      return rpWithActionLock('admin_save_date_banner', null, async () => {
      const dateEl = document.getElementById('date-banner-date-input') || document.getElementById('banner-specific-date-input');
      const textEl = document.getElementById('date-banner-text-input') || document.getElementById('banner-specific-text-input');
      const dateVal = dateEl ? dateEl.value.trim() : '';
      const textVal = textEl ? textEl.value.trim() : '';

      if (!dateVal || !textVal) {
        showToast('Please select a specific date and enter the banner matter (*).');
        return;
      }

      const map = getDateSpecificBannersMap();
      if (window._editingDateBannerKey && window._editingDateBannerKey !== dateVal && map[window._editingDateBannerKey]) {
        delete map[window._editingDateBannerKey];
      }
      map[dateVal] = {
        date: dateVal,
        text: textVal,
        enabled: true,
        updatedBy: portalState.currentUser?.name || 'Admin',
        updatedAt: new Date().toISOString()
      };
      await saveDateSpecificBannersMap(map);
      if (typeof logPortalAction === 'function') {
        logPortalAction('DATE_BANNER_SAVE', `Saved Date-Specific Top Banner for ${dateVal}: "${textVal}"`);
      }
      cancelEditDateSpecificBanner(true);
      renderAdminDateBannersTable();
      renderPromoBanner();
      showToast(`✅ Date-Specific Top Banner saved for ${dateVal}!`);
      });
    }

export function editDateSpecificBanner(dateKey) {
      if (!bannerSelectedCards.has('topbanner')) {
        bannerSelectedCards.clear();
        bannerSelectedCards.add('topbanner');
        renderBannerPromoCardSelectionState();
      }
      const map = getDateSpecificBannersMap();
      const entry = map[dateKey];
      if (!entry) return;
      const dateEl = document.getElementById('date-banner-date-input') || document.getElementById('banner-specific-date-input');
      const textEl = document.getElementById('date-banner-text-input') || document.getElementById('banner-specific-text-input');
      const saveBtn = document.getElementById('date-banner-save-btn');
      const cancelBtn = document.getElementById('date-banner-cancel-edit-btn');
      window._editingDateBannerKey = dateKey;
      if (dateEl) dateEl.value = dateKey;
      if (textEl) {
        textEl.value = entry.text || '';
        textEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        textEl.focus();
      }
      if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Update Date Banner';
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';
      showToast(`✏️ Editing Date-Specific Banner for ${dateKey}`);
    }
window.editDateSpecificBanner = editDateSpecificBanner;

export function cancelEditDateSpecificBanner(silent = false) {
      window._editingDateBannerKey = null;
      const dateEl = document.getElementById('date-banner-date-input') || document.getElementById('banner-specific-date-input');
      const textEl = document.getElementById('date-banner-text-input') || document.getElementById('banner-specific-text-input');
      const saveBtn = document.getElementById('date-banner-save-btn');
      const cancelBtn = document.getElementById('date-banner-cancel-edit-btn');
      if (dateEl) dateEl.value = '';
      if (textEl) textEl.value = '';
      if (saveBtn) saveBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Add Date Banner';
      if (cancelBtn) cancelBtn.style.display = 'none';
      if (!silent) showToast('Date banner edit cancelled.');
    }
window.cancelEditDateSpecificBanner = cancelEditDateSpecificBanner;

export function deleteDateSpecificBanner(dateKey, skipConfirm = false) {
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Scheduled Banner?', `Remove the date-specific banner scheduled for ${dateKey}?`, () => deleteDateSpecificBanner(dateKey, true));
        return;
      }
      const map = getDateSpecificBannersMap();
      delete map[dateKey];
      saveDateSpecificBannersMap(map);
      if (window._editingDateBannerKey === dateKey) cancelEditDateSpecificBanner(true);
      renderAdminDateBannersTable();
      renderPromoBanner();
      showToast(`Removed Date-Specific Banner for ${dateKey}.`);
    }

export function renderAdminDateBannersTable() {
      const container = document.getElementById('admin-date-banners-table-container');
      if (!container) return;
      const map = getDateSpecificBannersMap();
      const keys = Object.keys(map).filter(k => !String(k).startsWith('__')).sort();
      const todayIso = getLocalDateString();

      if (keys.length === 0) {
        container.innerHTML = `<div style="padding:10px; font-size:12px; color:var(--text-muted); background:var(--surface); border-radius:6px; border:1px dashed var(--border);">No date-specific top website banners scheduled yet. Add a date above (e.g. Today: <strong>${todayIso}</strong>) to automatically display that matter on that date.</div>`;
        return;
      }

      let html = `<div class="table-container" style="border:1px solid var(--border); border-radius:10px; overflow-x:auto;"><table class="rp-admin-clean-table">
        <thead>
          <tr>
            <th>Target Date</th><th>Status</th><th>Banner Matter Text</th><th>Actions</th>
          </tr>
        </thead><tbody>`;
      keys.forEach(k => {
        const entry = map[k];
        const isToday = k === todayIso;
        const safeKey = String(k).replace(/'/g, "\\'");
        const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(k) ? new Date(`${k}T00:00:00`) : null;
        const cleanDateLabel = (parsedDate && !isNaN(parsedDate.getTime()))
          ? parsedDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
          : k;
        html += `<tr>
          <td class="mono-num" style="white-space:nowrap;"><strong>${escapeHtml(cleanDateLabel)}</strong> ${isToday ? '<span class="subtab-badge" style="background:#10b981; color:#fff;">TODAY</span>' : ''}</td>
          <td style="white-space:nowrap;"><span style="color:${isToday ? '#16a34a' : 'var(--primary)'}; font-weight:800;">${isToday ? '🟢 Live Today' : '📅 Scheduled'}</span></td>
          <td style="min-width:190px;">${escapeHtml(entry.text || '-')}</td>
          <td>
            <div style="display:flex; gap:6px; flex-wrap:nowrap;">
              <button type="button" class="btn rp-outline-action-btn btn-sm" onclick="editDateSpecificBanner('${safeKey}')"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
              <button type="button" class="btn rp-soft-danger-btn btn-sm" onclick="deleteDateSpecificBanner('${safeKey}')">Delete</button>
            </div>
          </td>
        </tr>`;
      });
      html += `</tbody></table></div>`;
      container.innerHTML = html;
    }

export function updateDashboardBannerAdminLivePreview() {
      const imgIn = document.getElementById('dash-banner-image-url');
      const previewBox = document.getElementById('dash-banner-admin-photo-preview');
      if (!imgIn || !previewBox) return;
      const rawUrl = String(imgIn.value || '').trim();
      if (!rawUrl) {
        previewBox.style.display = 'none';
        previewBox.innerHTML = '';
        return;
      }
      const resolved = rpSanitizeUrl(getUniversalUrl(rawUrl, 'image'));
      if (!resolved) {
        previewBox.style.display = 'none';
        previewBox.innerHTML = '';
        return;
      }
      previewBox.style.display = 'block';
      previewBox.innerHTML = `<img src="${escapeHtml(resolved)}" alt="Preview" style="width:100%; max-height:110px; object-fit:cover; display:block;">`;
      const prevImg = previewBox.querySelector('img');
      if (prevImg) prevImg.addEventListener('error', () => { previewBox.style.display = 'none'; }, { once: true });
    }

window._adminDashBannerSlidesDraft = window._adminDashBannerSlidesDraft || [];
window._editingDashBannerSlideIdx = -1;

export function editAdminDashBannerSlide(idx) {
      if (!bannerSelectedCards.has('dashpromo')) {
        bannerSelectedCards.clear();
        bannerSelectedCards.add('dashpromo');
        renderBannerPromoCardSelectionState();
      }
      const slides = Array.isArray(window._adminDashBannerSlidesDraft) ? window._adminDashBannerSlidesDraft : [];
      const slide = slides[idx];
      if (!slide) return;
      window._editingDashBannerSlideIdx = idx;
      const imgIn = document.getElementById('dash-banner-image-url') || document.getElementById('dash-banner-img-input');
      const titleIn = document.getElementById('dash-banner-title-input');
      const textIn = document.getElementById('dash-banner-text-input');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaTextIn = document.getElementById('dash-banner-cta-text');
      const ctaLinkIn = document.getElementById('dash-banner-cta-link');
      const addBtn = document.getElementById('dash-banner-add-slide-btn');
      const cancelBtn = document.getElementById('dash-banner-cancel-slide-edit-btn');

      if (imgIn) imgIn.value = slide.imageUrl || '';
      if (titleIn) titleIn.value = slide.title || '';
      if (textIn) textIn.value = slide.text || '';
      const hasCta = Boolean((slide.ctaText && slide.ctaText.trim()) || (slide.ctaLink && slide.ctaLink.trim()));
      if (ctaChk) ctaChk.checked = hasCta;
      if (ctaTextIn) ctaTextIn.value = slide.ctaText || '';
      if (ctaLinkIn) ctaLinkIn.value = slide.ctaLink || '';
      if (addBtn) addBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Update Slide #' + (idx + 1);
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';
      adjustDashboardBannerFormColumns();
      if (titleIn) titleIn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`✏️ Editing Slide #${idx + 1}. Modify fields and click "Update Slide #${idx + 1}".`);
    }
window.editAdminDashBannerSlide = editAdminDashBannerSlide;

export function cancelEditAdminDashBannerSlide(silent = false) {
      window._editingDashBannerSlideIdx = -1;
      const imgIn = document.getElementById('dash-banner-image-url') || document.getElementById('dash-banner-img-input');
      const fileIn = document.getElementById('dash-banner-image-file-input');
      const titleIn = document.getElementById('dash-banner-title-input');
      const textIn = document.getElementById('dash-banner-text-input');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaTextIn = document.getElementById('dash-banner-cta-text');
      const ctaLinkIn = document.getElementById('dash-banner-cta-link');
      const addBtn = document.getElementById('dash-banner-add-slide-btn');
      const cancelBtn = document.getElementById('dash-banner-cancel-slide-edit-btn');
      const previewBox = document.getElementById('dash-banner-admin-photo-preview');
      if (imgIn) imgIn.value = '';
      if (fileIn) fileIn.value = '';
      if (titleIn) titleIn.value = '';
      if (textIn) textIn.value = '';
      if (ctaChk) ctaChk.checked = false;
      if (ctaTextIn) ctaTextIn.value = '';
      if (ctaLinkIn) ctaLinkIn.value = '';
      if (previewBox) { previewBox.style.display = 'none'; previewBox.innerHTML = ''; }
      if (addBtn) addBtn.innerHTML = '<i class="fa-solid fa-plus-circle"></i> Add Slide to Carousel';
      if (cancelBtn) cancelBtn.style.display = 'none';
      adjustDashboardBannerFormColumns();
      if (!silent) showToast('Slide edit cancelled.');
    }
window.cancelEditAdminDashBannerSlide = cancelEditAdminDashBannerSlide;

export function renderAdminDashBannerSlidesList() {
      const listEl = document.getElementById('admin-dash-banner-slides-list');
      const countEl = document.getElementById('admin-dash-slides-count-label');
      const slides = Array.isArray(window._adminDashBannerSlidesDraft) ? window._adminDashBannerSlidesDraft : [];
      if (countEl) countEl.textContent = `${slides.length} Slide${slides.length === 1 ? '' : 's'} Active`;
      if (!listEl) return;
      if (slides.length === 0) {
        listEl.innerHTML = `<div style="padding:14px; text-align:center; font-size:12px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px;">No carousel slides added yet. Enter an Image URL or upload a photo above and click <strong>Add Slide to Carousel</strong>.</div>`;
        return;
      }
      listEl.innerHTML = slides.map((s, idx) => {
        const thumb = s.imageUrl ? rpSanitizeUrl(getUniversalUrl(s.imageUrl, 'image')) : '';
        const safeThumbAttr = escapeHtml(thumb.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; background:var(--surface); flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:10px; flex:1; min-width:min(100%, 220px);">
              <span class="mono-num" style="font-size:11px; font-weight:800; color:var(--primary); width:22px;">#${idx + 1}</span>
              ${thumb ? `<img src="${escapeHtml(thumb)}" alt="Slide ${idx + 1}" style="width:74px; height:42px; object-fit:cover; border-radius:6px; border:1px solid var(--border); cursor:pointer;" onclick="openEmbeddedImageModal('${safeThumbAttr}', 'Banner Slide #${idx + 1}')" onerror="this.style.opacity='0.25'">` : `<div style="width:74px; height:42px; border-radius:6px; border:1px dashed var(--border); display:flex; align-items:center; justify-content:center; font-size:10px; color:var(--text-muted);">Text Only</div>`}
              <div style="min-width:0;">
                <div style="font-size:12.5px; font-weight:700; color:var(--secondary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:280px;">${escapeHtml(s.title || ('Carousel Slide ' + (idx + 1)))}</div>
                <div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:280px;">${escapeHtml(s.text || (thumb ? 'Image slide uploaded (click thumbnail to preview)' : 'Text slide'))}</div>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:5px;">
              <button type="button" class="btn rp-outline-action-btn btn-sm" style="padding:3px 8px;" onclick="editAdminDashBannerSlide(${idx})" title="Edit Slide"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 7px;" onclick="moveAdminDashBannerSlide(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:3px 7px;" onclick="moveAdminDashBannerSlide(${idx}, 1)" ${idx === slides.length - 1 ? 'disabled' : ''} title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
              <button type="button" class="btn rp-soft-danger-btn btn-sm" style="padding:3px 8px;" onclick="removeAdminDashBannerSlide(${idx})" title="Remove Slide"><i class="fa-solid fa-trash-can"></i></button>
            </div>
          </div>
        `;
      }).join('');
    }

export function addSlideToDashboardCarouselDraft() {
      const imgIn = document.getElementById('dash-banner-image-url') || document.getElementById('dash-banner-img-input');
      const titleIn = document.getElementById('dash-banner-title-input');
      const textIn = document.getElementById('dash-banner-text-input');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaTextIn = document.getElementById('dash-banner-cta-text');
      const ctaLinkIn = document.getElementById('dash-banner-cta-link');

      const imageUrl = imgIn ? imgIn.value.trim() : '';
      const title = titleIn ? titleIn.value.trim() : '';
      const text = textIn ? textIn.value.trim() : '';
      const ctaText = (ctaChk && ctaChk.checked && ctaTextIn) ? ctaTextIn.value.trim() : '';
      const ctaLink = (ctaChk && ctaChk.checked && ctaLinkIn) ? ctaLinkIn.value.trim() : '';

      if (!imageUrl && !title && !text) {
        showToast('⚠️ Enter an Image URL (or upload a photo) or Slide Heading/Text first.');
        return;
      }
      if (!Array.isArray(window._adminDashBannerSlidesDraft)) window._adminDashBannerSlidesDraft = [];
      const editIdx = Number.isInteger(window._editingDashBannerSlideIdx) ? window._editingDashBannerSlideIdx : -1;
      if (editIdx >= 0 && editIdx < window._adminDashBannerSlidesDraft.length) {
        window._adminDashBannerSlidesDraft[editIdx] = { imageUrl, title, text, ctaText, ctaLink };
        cancelEditAdminDashBannerSlide(true);
        renderAdminDashBannerSlidesList();
        showToast(`✅ Slide #${editIdx + 1} updated! Click "Save & Publish Carousel" to make it live.`);
        return;
      }
      if (window._adminDashBannerSlidesDraft.length >= 15) {
        showToast('⚠️ Maximum 15 slides allowed in the Dashboard Carousel.');
        return;
      }
      window._adminDashBannerSlidesDraft.push({ imageUrl, title, text, ctaText, ctaLink });
      cancelEditAdminDashBannerSlide(true);
      renderAdminDashBannerSlidesList();
      showToast(`✅ Slide #${window._adminDashBannerSlidesDraft.length} added! Click "Save & Publish Carousel" to make it live.`);
    }

export async function handleDashboardBannerFileUpload(event) {
      const fileInput = event && event.target ? event.target : null;
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!file) return;
      showToast('☁️ Uploading banner photo to cloud storage...');
      try {
        const dataUrlRaw = await readFileAsDataUrlSafe(file, 'image/jpeg');
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = async function() {
            try {
              const maxW = 1280;
              const scale = img.width > maxW ? (maxW / img.width) : 1;
              const canvas = document.createElement('canvas');
              canvas.width = Math.round(img.width * scale);
              canvas.height = Math.round(img.height * scale);
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.84);

              const upRes = await apiCall('uploadImageToDrive', {
                imageDataUrl: dataUrl,
                fileName: file.name || ('banner_' + Date.now() + '.jpg'),
                folderName: 'Dashboard_Banners'
              });
              if (upRes && upRes.success && upRes.imageUrl) {
                const imgIn = document.getElementById('dash-banner-image-url');
                if (imgIn) imgIn.value = upRes.imageUrl;
                updateDashboardBannerAdminLivePreview();
                showToast('✅ Banner photo uploaded! Click "+ Add Slide to Carousel" to include it.');
              } else {
                showToast('❌ ' + ((upRes && upRes.message) || 'Cloud image upload failed. Please paste a direct image URL instead.'));
              }
            } catch (_err) {
              showToast('❌ Could not upload banner photo. Please paste a direct image link.');
            } finally {
              resolve();
            }
          };
          img.onerror = function() {
            showToast('❌ Invalid image file selected.');
            resolve();
          };
          img.src = dataUrlRaw;
        });
      } catch (readErr) {
        showToast('❌ ' + ((readErr && readErr.message) || 'Failed to read selected banner image.'));
      } finally {
        if (fileInput) fileInput.value = '';
      }
    }

export function moveAdminDashBannerSlide(idx, dir) {
      const arr = window._adminDashBannerSlidesDraft || [];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return;
      const tmp = arr[idx];
      arr[idx] = arr[target];
      arr[target] = tmp;
      renderAdminDashBannerSlidesList();
    }

export function removeAdminDashBannerSlide(idx, skipConfirm = false) {
      if (!Array.isArray(window._adminDashBannerSlidesDraft)) return;
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Remove Promo Slide?', 'Remove this promotional slide from the carousel draft?', () => removeAdminDashBannerSlide(idx, true));
        return;
      }
      window._adminDashBannerSlidesDraft.splice(idx, 1);
      renderAdminDashBannerSlidesList();
      showToast('Slide removed from draft. Click "Save & Publish Carousel" to apply.');
    }

export function adjustDashboardBannerFormColumns() {
      const modeSel = document.getElementById('dash-banner-mode-select');
      const schedSel = document.getElementById('dash-banner-schedule-type');
      const schedCol = document.getElementById('dash-banner-schedule-col');
      const dateCol = document.getElementById('dash-banner-date-col');
      const fieldsWrapper = document.getElementById('dash-banner-dynamic-fields-wrapper');
      const photoCol = document.getElementById('dash-banner-photo-col');
      const textGroup = document.getElementById('dash-banner-text-cols-group');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaCols = document.getElementById('dash-banner-cta-cols');
      const disabledNotice = document.getElementById('dash-banner-disabled-notice');

      const mode = modeSel ? modeSel.value : 'both';
      const sched = schedSel ? schedSel.value : 'always';

      if (mode === 'hidden') {
        if (fieldsWrapper) fieldsWrapper.style.display = 'none';
        if (schedCol) schedCol.style.display = 'none';
        if (dateCol) dateCol.style.display = 'none';
        if (disabledNotice) disabledNotice.style.display = 'block';
        return;
      }

      if (disabledNotice) disabledNotice.style.display = 'none';
      if (schedCol) schedCol.style.display = 'block';
      if (dateCol) dateCol.style.display = (sched === 'specific_date') ? 'block' : 'none';
      if (fieldsWrapper) fieldsWrapper.style.display = 'grid';

      if (photoCol) photoCol.style.display = (mode === 'photo' || mode === 'both') ? 'block' : 'none';
      if (textGroup) textGroup.style.display = (mode === 'text' || mode === 'both') ? 'flex' : 'none';
      if (ctaCols) ctaCols.style.display = (ctaChk && ctaChk.checked) ? 'grid' : 'none';
      updateDashboardBannerAdminLivePreview();
    }

export function loadDashboardBannerIntoAdminForm() {
      const cfg = getDashboardCustomBannerConfig();
      const modeSel = document.getElementById('dash-banner-mode-select');
      const schedSel = document.getElementById('dash-banner-schedule-type');
      const dateIn = document.getElementById('dash-banner-target-date');
      const autoSecIn = document.getElementById('dash-banner-autoscroll-sec');
      const imgIn = document.getElementById('dash-banner-image-url') || document.getElementById('dash-banner-img-input');
      const titleIn = document.getElementById('dash-banner-title-input');
      const textIn = document.getElementById('dash-banner-text-input');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaTextIn = document.getElementById('dash-banner-cta-text');
      const ctaLinkIn = document.getElementById('dash-banner-cta-link');

      const resolvedMode = (cfg && cfg.mode) ? cfg.mode : 'both';
      const resolvedSched = (cfg && cfg.scheduleType) ? cfg.scheduleType : (cfg && cfg.targetDate ? 'specific_date' : 'always');

      if (modeSel) modeSel.value = resolvedMode;
      if (schedSel) schedSel.value = resolvedSched;
      if (dateIn) dateIn.value = formatLocalDate(cfg.targetDate) || '';
      if (autoSecIn) autoSecIn.value = String(cfg.autoScrollSeconds || 4);

      // Hydrate draft slides list from cfg.slides or legacy top-level fields
      if (Array.isArray(cfg.slides) && cfg.slides.length > 0) {
        window._adminDashBannerSlidesDraft = cfg.slides.map(s => ({ ...s }));
      } else if (cfg.imageUrl || cfg.title || cfg.text) {
        window._adminDashBannerSlidesDraft = [{
          imageUrl: cfg.imageUrl || '',
          title: cfg.title || '',
          text: cfg.text || '',
          ctaText: cfg.ctaText || '',
          ctaLink: cfg.ctaLink || ''
        }];
      } else {
        window._adminDashBannerSlidesDraft = [];
      }

      if (imgIn) imgIn.value = '';
      if (titleIn) titleIn.value = '';
      if (textIn) textIn.value = '';
      if (ctaTextIn) ctaTextIn.value = '';
      if (ctaLinkIn) ctaLinkIn.value = '';
      if (ctaChk) ctaChk.checked = false;
      window._editingDashBannerSlideIdx = -1;
      const addBtn = document.getElementById('dash-banner-add-slide-btn');
      const cancelBtn = document.getElementById('dash-banner-cancel-slide-edit-btn');
      if (addBtn) addBtn.innerHTML = '<i class="fa-solid fa-plus-circle"></i> + Add Slide to Carousel';
      if (cancelBtn) cancelBtn.style.display = 'none';

      renderAdminDashBannerSlidesList();
      adjustDashboardBannerFormColumns();
      renderAdminDashboardBannersTable();
    }

export function handleSaveDashboardCustomBanner() {
      return rpWithActionLock('admin_save_dash_banner', null, async () => {
      const modeSel = document.getElementById('dash-banner-mode-select');
      const schedSel = document.getElementById('dash-banner-schedule-type');
      const dateIn = document.getElementById('dash-banner-target-date');
      const autoSecIn = document.getElementById('dash-banner-autoscroll-sec');
      const imgIn = document.getElementById('dash-banner-image-url') || document.getElementById('dash-banner-img-input');
      const titleIn = document.getElementById('dash-banner-title-input');
      const textIn = document.getElementById('dash-banner-text-input');
      const ctaChk = document.getElementById('dash-banner-cta-enable');
      const ctaTextIn = document.getElementById('dash-banner-cta-text');
      const ctaLinkIn = document.getElementById('dash-banner-cta-link');

      const mode = modeSel ? modeSel.value : 'both';
      const scheduleType = schedSel ? schedSel.value : 'always';
      const targetDate = (scheduleType === 'specific_date' && dateIn) ? dateIn.value.trim() : '';
      const autoScrollSeconds = Math.max(2, Math.min(30, parseInt(autoSecIn ? autoSecIn.value : '4', 10) || 4));

      // If admin typed into the composer fields directly without clicking "+ Add Slide", auto-append or update edited slide
      const typedImg = imgIn ? imgIn.value.trim() : '';
      const typedTitle = titleIn ? titleIn.value.trim() : '';
      const typedText = textIn ? textIn.value.trim() : '';
      const typedCtaText = (ctaChk && ctaChk.checked && ctaTextIn) ? ctaTextIn.value.trim() : '';
      const typedCtaLink = (ctaChk && ctaChk.checked && ctaLinkIn) ? ctaLinkIn.value.trim() : '';

      let slides = Array.isArray(window._adminDashBannerSlidesDraft) ? window._adminDashBannerSlidesDraft.slice() : [];
      if (typedImg || typedTitle || typedText) {
        const editIdx = Number.isInteger(window._editingDashBannerSlideIdx) ? window._editingDashBannerSlideIdx : -1;
        if (editIdx >= 0 && editIdx < slides.length) {
          slides[editIdx] = { imageUrl: typedImg, title: typedTitle, text: typedText, ctaText: typedCtaText, ctaLink: typedCtaLink };
        } else {
          slides.push({ imageUrl: typedImg, title: typedTitle, text: typedText, ctaText: typedCtaText, ctaLink: typedCtaLink });
        }
        window._adminDashBannerSlidesDraft = slides;
      }

      if (mode !== 'hidden') {
        if (scheduleType === 'specific_date' && !targetDate) {
          showToast('⚠️ Please select a Target Date for the date-specific Dashboard Banner.');
          return;
        }
        if (slides.length === 0) {
          showToast('⚠️ Please add at least one banner slide (Image URL or Heading/Text).');
          return;
        }
      }

      const firstSlide = slides[0] || {};
      const cfg = {
        mode: mode,
        scheduleType: scheduleType,
        targetDate: targetDate,
        autoScrollSeconds: autoScrollSeconds,
        slides: slides,
        imageUrl: firstSlide.imageUrl || '',
        title: firstSlide.title || '',
        text: firstSlide.text || '',
        ctaText: firstSlide.ctaText || typedCtaText || '',
        ctaLink: firstSlide.ctaLink || typedCtaLink || '',
        updatedAt: new Date().toISOString()
      };
      saveDashboardCustomBannerConfig(cfg);
      watchCloudSyncPromise(
        apiCall('updateDashboardCustomBanner', cfg, true),
        'Dashboard carousel saved locally, but cloud sync failed',
        showToast
      );
      if (typeof logPortalAction === 'function') {
        logPortalAction('DASHBOARD_BANNER_UPDATE', `Updated Dashboard Carousel (${slides.length} slides, ${autoScrollSeconds}s auto-scroll, Mode: ${mode})`);
      }
      cancelEditAdminDashBannerSlide(true);
      const dashCancelBtn = document.getElementById('dash-banner-cancel-edit-btn');
      if (dashCancelBtn) dashCancelBtn.style.display = 'none';
      renderAdminDashBannerSlidesList();
      renderDashboardCustomBanner();
      renderAdminDashboardBannersTable();
      showToast(`✅ Dashboard Carousel saved with ${slides.length} slide${slides.length === 1 ? '' : 's'} (auto-scroll ${autoScrollSeconds}s)!`);
      });
    }


export function cancelEditDashboardCustomBanner(silent = false) {
      cancelEditAdminDashBannerSlide(true);
      loadDashboardBannerIntoAdminForm();
      const dashCancelBtn = document.getElementById('dash-banner-cancel-edit-btn');
      if (dashCancelBtn) dashCancelBtn.style.display = 'none';
      if (!silent) showToast('Dashboard Carousel edit cancelled — saved slides restored.');
    }
window.cancelEditDashboardCustomBanner = cancelEditDashboardCustomBanner;

export function resetDashboardCustomBanner() {
      window._adminDashBannerSlidesDraft = [];
      const dashCancelBtn = document.getElementById('dash-banner-cancel-edit-btn');
      if (dashCancelBtn) dashCancelBtn.style.display = 'none';
      const emptyCfg = { mode: 'hidden', scheduleType: 'always', targetDate: '', autoScrollSeconds: 4, slides: [], title: '', text: '', imageUrl: '', ctaText: '', ctaLink: '' };
      saveDashboardCustomBannerConfig(emptyCfg);
      watchCloudSyncPromise(
        apiCall('updateDashboardCustomBanner', emptyCfg, true),
        'Dashboard carousel cleared locally, but cloud sync failed',
        showToast
      );
      loadDashboardBannerIntoAdminForm();
      renderDashboardCustomBanner();
      renderAdminDashboardBannersTable();
      showToast('Dashboard Banner Carousel disabled and cleared.');
    }

export function renderAdminDashboardBannersTable() {
      const container = document.getElementById('admin-dashboard-banners-table-container');
      if (!container) return;
      const cfg = getDashboardCustomBannerConfig();
      const slidesCount = Array.isArray(cfg.slides) && cfg.slides.length > 0 ? cfg.slides.length : ((cfg.imageUrl || cfg.title || cfg.text) ? 1 : 0);
      const isConfigured = cfg && cfg.mode !== 'hidden' && slidesCount > 0;
      if (!isConfigured) {
        container.innerHTML = `<div style="padding:10px; font-size:12px; color:var(--text-muted); background:var(--surface); border-radius:8px; border:1px dashed var(--border);">No active Dashboard Carousel configured. Add slides above and click Save & Publish.</div>`;
        return;
      }
      const modeLabels = { both: 'Photos + Caption Overlay', photo: 'Full-Bleed Photos Only', text: 'Announcement Cards', hidden: 'Hidden' };
      const todayIso = getLocalDateString();
      const isDateActive = !cfg.targetDate || cfg.targetDate === todayIso;
      const statusBadge = isDateActive
        ? `<span style="color:#059669; font-weight:800;">● Live on Dashboard</span>`
        : `<span style="color:#d97706; font-weight:800;">⏳ Scheduled (${escapeHtml(cfg.targetDate)})</span>`;

      container.innerHTML = `
        <div class="table-responsive">
          <table class="rp-admin-clean-table">
            <thead>
              <tr><th>Status</th><th>Mode</th><th>Slides &amp; Auto-Scroll</th><th>Schedule</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>${statusBadge}</td>
                <td><strong>${escapeHtml(modeLabels[cfg.mode] || cfg.mode)}</strong></td>
                <td class="mono-num"><strong>${slidesCount} Slide${slidesCount === 1 ? '' : 's'}</strong> • Every ${Number(cfg.autoScrollSeconds) || 4}s</td>
                <td>${cfg.targetDate ? `📅 ${escapeHtml(cfg.targetDate)}` : 'Every Day'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `;
    }

export function toggleMaintenanceModeFieldsUI() {
      const modeSel = document.getElementById('maint-mode-select');
      const box = document.getElementById('maint-tabs-selection-box');
      const lbl = document.getElementById('maint-tabs-selection-label');
      const mode = modeSel ? modeSel.value : 'full_site';
      if (box) {
        box.style.display = mode === 'full_site' ? 'none' : 'block';
      }
      if (lbl) {
        lbl.innerText = mode === 'only_selected_tabs_work'
          ? '✅ Select Tabs That Will WORK During Maintenance (Unchecked tabs will show Maintenance Message):'
          : '🛠️ Select Tabs That Are UNDER MAINTENANCE (Unchecked tabs will work normally):';
      }
    }

export function setAllMaintenanceTabCheckboxes(checked) {
      document.querySelectorAll('.maint-tab-chk').forEach(chk => {
        chk.checked = Boolean(checked);
      });
    }

export function formatIsoForDatetimeLocal(isoStr) {
      if (!isoStr || isoStr === '-') return '';
      const raw = String(isoStr).trim();
      const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(raw);
      if (!hasTz && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw)) {
        return raw.slice(0, 16).replace(' ', 'T');
      }
      const d = new Date(raw);
      if (isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

export function loadMaintenanceSettingsIntoAdminForm() {
      const cfg = getMaintenanceConfig();
      const enableChk = document.getElementById('maint-enable-chk');
      const modeSel = document.getElementById('maint-mode-select');
      const msgIn = document.getElementById('maint-message-input');
      const startIn = document.getElementById('maint-scheduled-start');
      const endIn = document.getElementById('maint-scheduled-end');

      if (enableChk) enableChk.checked = Boolean(cfg.manualEnabled);
      if (modeSel) modeSel.value = cfg.mode || 'full_site';
      if (msgIn) msgIn.value = cfg.message || '🚧 Our portal is currently undergoing scheduled maintenance and upgrades. Please check back shortly!';
      if (startIn) startIn.value = formatIsoForDatetimeLocal(cfg.scheduledStart);
      if (endIn) endIn.value = formatIsoForDatetimeLocal(cfg.scheduledEnd);

      const targetTabs = cfg.mode === 'selected_tabs_under_maintenance'
        ? (cfg.maintenanceTabs || [])
        : (cfg.workingTabs || ['dashboard']);
      document.querySelectorAll('.maint-tab-chk').forEach(chk => {
        chk.checked = targetTabs.includes(chk.value);
      });

      toggleMaintenanceModeFieldsUI();
      renderAdminMaintenanceStatusTable();
    }

export async function handleSaveMaintenanceSettings() {
      if (!_requireSuperadminAction('change maintenance mode settings')) return;
      return rpWithActionLock('admin_save_maintenance', null, async () => {
      const enableChk = document.getElementById('maint-enable-chk');
      const modeSel = document.getElementById('maint-mode-select');
      const msgIn = document.getElementById('maint-message-input');
      const startIn = document.getElementById('maint-scheduled-start');
      const endIn = document.getElementById('maint-scheduled-end');

      const manualEnabled = enableChk ? enableChk.checked : false;
      const mode = modeSel ? modeSel.value : 'full_site';
      const message = (msgIn && msgIn.value.trim())
        ? msgIn.value.trim()
        : '🚧 Our portal is currently undergoing scheduled maintenance and upgrades. Please check back shortly!';
      const scheduledStart = startIn && startIn.value ? startIn.value.trim() : '';
      const scheduledEnd = endIn && endIn.value ? endIn.value.trim() : '';

      if (scheduledStart && scheduledEnd && Date.parse(scheduledEnd) <= Date.parse(scheduledStart)) {
        showToast('Scheduled End time must be after Scheduled Start time.');
        return;
      }

      const selectedTabs = [];
      document.querySelectorAll('.maint-tab-chk').forEach(chk => {
        if (chk.checked) selectedTabs.push(chk.value);
      });

      const win = evaluateMaintenanceWindowClient({ manualEnabled, scheduledStart, scheduledEnd });
      if ((manualEnabled || win.active) && mode === 'only_selected_tabs_work' && selectedTabs.length === 0) {
        showToast('Please select at least 1 tab to keep working, or choose "Full Site Under Maintenance".');
        return;
      }

      const cfg = {
        enabled: win.active,
        manualEnabled,
        mode,
        message,
        scheduledStart,
        scheduledEnd,
        windowState: win.state,
        workingTabs: mode === 'only_selected_tabs_work' ? selectedTabs : ALL_STUDENT_PORTAL_TABS.filter(t => !selectedTabs.includes(t)),
        maintenanceTabs: mode === 'selected_tabs_under_maintenance' ? selectedTabs : (mode === 'full_site' ? ALL_STUDENT_PORTAL_TABS : ALL_STUDENT_PORTAL_TABS.filter(t => !selectedTabs.includes(t))),
        updatedAt: new Date().toISOString()
      };

      saveMaintenanceConfigToStorage(cfg, true);
      renderAdminMaintenanceStatusTable();

      const res = await apiCall('updateMaintenanceSettings', cfg);
      if (res && res.success === false) {
        showToast(res.message || 'Could not save maintenance settings to the server.', 'error');
        return;
      }
      logPortalAction('MAINTENANCE_SETTINGS_UPDATE', `Updated Maintenance Mode: ${cfg.enabled ? 'ACTIVE (' + mode + ')' : 'SCHEDULED/OFF'}${scheduledStart ? ' [' + scheduledStart + ' -> ' + (scheduledEnd || 'open') + ']' : ''}`);
      showToast(res && res.message ? res.message : (cfg.enabled ? '🚧 Maintenance settings saved & active!' : (scheduledStart ? '🗓️ Scheduled maintenance window saved!' : '✅ Maintenance Mode disabled!')));
      });
    }

export async function resetMaintenanceSettings() {
      if (!_requireSuperadminAction('reset maintenance mode settings')) return;
      const cfg = {
        enabled: false,
        manualEnabled: false,
        mode: 'full_site',
        message: '🚧 Our portal is currently undergoing scheduled maintenance and upgrades. Please check back shortly!',
        scheduledStart: '',
        scheduledEnd: '',
        windowState: 'inactive',
        workingTabs: ['dashboard'],
        maintenanceTabs: []
      };
      const res = await apiCall('updateMaintenanceSettings', cfg);
      if (res && res.success === false) {
        showToast(res.message || 'Could not reset maintenance settings on the server.', 'error');
        return;
      }
      saveMaintenanceConfigToStorage(cfg, true);
      loadMaintenanceSettingsIntoAdminForm();
      showToast('✅ Maintenance Mode & scheduled windows cleared — All tabs are now working normally!');
    }

export function renderAdminMaintenanceStatusTable() {
      const container = document.getElementById('admin-maintenance-status-container');
      if (!container) return;
      const cfg = getMaintenanceConfig();
      const workingTabs = getWorkingTabsUnderMaintenance().map(t => TAB_DISPLAY_META[t]?.label || t);
      const blockedTabs = ALL_STUDENT_PORTAL_TABS.filter(t => isTabUnderMaintenance(t)).map(t => TAB_DISPLAY_META[t]?.label || t);

      const modeLabels = {
        full_site: '🛑 Full Site Under Maintenance',
        only_selected_tabs_work: '✅ Only Selected Tabs Work',
        selected_tabs_under_maintenance: '🛠️ Selected Tabs Under Maintenance'
      };
      const statusBadge = cfg.enabled
        ? `<span style="font-weight:800; color:#d97706;">🚧 ACTIVE (${cfg.windowState === 'scheduled_active' ? 'Scheduled Window' : 'Manual'})</span>`
        : (cfg.windowState === 'scheduled_upcoming'
          ? `<span style="font-weight:800; color:#2563eb;">🗓️ SCHEDULED UPCOMING</span>`
          : `<span style="font-weight:800; color:#16a34a;">🟢 NORMAL (OFF)</span>`);
      const fmtMaintWin = (raw) => {
        if (!raw) return '';
        const d = new Date(String(raw).trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2'));
        if (isNaN(d.getTime())) return String(raw).replace('T', ' ');
        return `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
      };
      const windowLabel = (cfg.scheduledStart || cfg.scheduledEnd)
        ? `${cfg.scheduledStart ? fmtMaintWin(cfg.scheduledStart) : 'Immediate'} → ${cfg.scheduledEnd ? fmtMaintWin(cfg.scheduledEnd) : 'Manual Exit'}`
        : 'Manual Toggle Only';

      const blockedSummaryHtml = !cfg.enabled
        ? '<span style="color:var(--text-muted);">None</span>'
        : (cfg.mode === 'full_site' || blockedTabs.length >= ALL_STUDENT_PORTAL_TABS.length
          ? `<span class="rp-soft-danger-badge">All ${ALL_STUDENT_PORTAL_TABS.length} Student Tabs</span>`
          : escapeHtml(blockedTabs.join(', ') || 'None'));
      container.innerHTML = `
        <div class="table-container" style="border:1px solid var(--border); border-radius:10px; overflow-x:auto;">
        <table class="rp-admin-clean-table">
          <thead>
            <tr>
              <th>Status</th><th>Mode</th><th>Scheduled Window</th><th>Custom Message</th><th>Working Tabs</th><th>Under Maintenance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="white-space:nowrap;">${statusBadge}</td>
              <td><strong>${escapeHtml(modeLabels[cfg.mode] || cfg.mode)}</strong></td>
              <td class="mono-num" style="font-size:11.5px; font-weight:700; color:var(--secondary); white-space:nowrap;">${escapeHtml(windowLabel)}</td>
              <td style="max-width:240px; min-width:160px;">${escapeHtml(cfg.message || '-')}</td>
              <td style="color:#16a34a; font-weight:700; min-width:140px;">${cfg.enabled ? escapeHtml(workingTabs.join(', ') || 'Admin Panel Only') : 'All Tabs Working'}</td>
              <td style="color:#dc2626; font-weight:700; min-width:140px;">${blockedSummaryHtml}</td>
            </tr>
          </tbody>
        </table>
        </div>
      `;
    }

window.dispatchTelegramBatchAlert = async function() {
    const msgEl = document.getElementById('suite-telegram-msg');
    const targetSel = document.getElementById('suite-telegram-broadcast-target');
    const stEl = document.getElementById('suite-telegram-status');
    const rawMsg = ((msgEl || {}).value || '').trim();
    if (!rawMsg) {
      if (typeof showToast === 'function') showToast('⚠️ Please type a message to broadcast on Telegram.');
      return;
    }
    const targetVal = targetSel ? String(targetSel.value || 'COMMON') : 'COMMON';
    const isBatchTarget = targetVal.startsWith('BATCH:');
    const targetScope = isBatchTarget ? 'BATCH' : (targetVal === 'ALL_CHANNELS' ? 'ALL_CHANNELS' : 'COMMON');
    const targetBatchName = isBatchTarget ? targetVal.slice(6) : 'COMMON';

    const cfg = window._rpTelegramChannelConfig || {};
    if (stEl) stEl.innerHTML = '<span class="mini-spin"></span> Sending message to Telegram channel(s)...';
    let res = null;
    try {
      if (typeof apiCall === 'function') {
        res = await apiCall('sendTelegramBatchWebhookAlert', {
          targetScope,
          batchName: targetBatchName,
          messageText: rawMsg,
          channelLink: cfg.channelLink || '',
          chatId: cfg.chatId || ''
        }, true);
      }
      if (res && res.success) {
        if (stEl) {
          stEl.innerHTML = `✅ Dispatched to Telegram (${escapeHtml(String(res.targetChatId || (isBatchTarget ? targetBatchName : targetScope)))}) at ${new Date().toLocaleTimeString()}: <em>"${escapeHtml(rawMsg)}"</em>`;
        }
        if (typeof showToast === 'function') showToast(res.message || '✈️ Telegram Alert Delivered!');
      } else {
        const errMsg = (res && res.message) ? res.message : 'Telegram delivery failed. Verify Bot Token, Chat ID & ensure Bot is Admin in channel/group.';
        if (stEl) {
          stEl.innerHTML = `❌ <span style="color:#dc2626; font-weight:700;">${escapeHtml(errMsg)}</span>`;
        }
        if (typeof showToast === 'function') showToast('❌ ' + errMsg);
      }
    } catch (_err) {
      if (stEl) stEl.innerHTML = '❌ <span style="color:#dc2626; font-weight:700;">Network error dispatching Telegram alert.</span>';
      if (typeof showToast === 'function') showToast('❌ Telegram broadcast error.');
    } finally {
      // Requirement #1: Always clear broadcast textbox on success OR failure
      if (msgEl) msgEl.value = '';
    }
  };

function _parseAndValidateBulkCsvRows(rawCsvText) {
    const defaultBatch = (document.getElementById('suite-csv-default-batch')?.value || 'RP-Trail').trim() || 'RP-Trail';
    const existingUsers = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
    const existingEmails = new Set(existingUsers.map(u => String(u.Email || u.email || '').trim().toLowerCase()).filter(Boolean));
    const existingMobiles = new Set(existingUsers.map(u => String(u.Mobile || u.mobile || '').replace(/\D/g, '').slice(-10)).filter(m => m.length === 10));
    const seenEmails = new Set();
    const seenMobiles = new Set();

    const lines = String(rawCsvText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const parsed = [];
    lines.forEach((line, idx) => {
      // Skip header row automatically
      if (idx === 0 && /full\s*name|student\s*name|email/i.test(line) && !line.includes('@')) return;
      const p = line.split(',').map(x => x.trim().replace(/^["']|["']$/g, ''));
      let row;
      if (p[2] && p[2].includes('@') && !(p[1] && p[1].includes('@'))) {
        row = {
          userId: p[0],
          name: p[1],
          email: p[2],
          mobile: p[4] ? p[4].replace(/\D/g, '').slice(-10) : '',
          batch: p[3] || defaultBatch,
          password: p[5] || ''
        };
      } else {
        row = {
          userId: 'STU-' + String(Date.now() + idx).slice(-6),
          name: p[0] || '',
          email: p[1] || '',
          mobile: (p[2] || '').replace(/\D/g, '').slice(-10),
          batch: p[3] || defaultBatch,
          password: p[4] || p[5] || ''
        };
      }
      const emailLow = row.email.toLowerCase();
      const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLow);
      const mobileOk = !row.mobile || /^\d{10}$/.test(row.mobile);
      const issues = [];
      if (!row.name) issues.push('Missing Name');
      if (!emailOk) issues.push('Invalid Email');
      if (!mobileOk) issues.push('Mobile Must Be 10 Digits');
      const isDuplicate = Boolean(
        (emailOk && (existingEmails.has(emailLow) || seenEmails.has(emailLow))) ||
        (row.mobile.length === 10 && (existingMobiles.has(row.mobile) || seenMobiles.has(row.mobile)))
      );
      if (emailOk) seenEmails.add(emailLow);
      if (row.mobile.length === 10) seenMobiles.add(row.mobile);
      parsed.push({
        ...row,
        status: issues.length > 0 ? 'invalid' : (isDuplicate ? 'duplicate' : 'valid'),
        issues
      });
    });
    return parsed;
  }

window.downloadBulkStudentSampleCsv = function() {
    const sample = 'Full Name,Email,Mobile,BatchName,Password\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'RP_Skill_Bulk_Student_Sample.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (typeof showToast === 'function') showToast('Sample CSV Template Downloaded.');
  };

window.handleBulkCsvFileUpload = async function(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    try {
      const txt = await readFileAsTextSafe(file);
      const csvInp = document.getElementById('suite-csv-onboard-input');
      if (csvInp) csvInp.value = String(txt || '').trim();
      window.previewBulkCsvStudents();
      if (typeof showToast === 'function') showToast(`Loaded CSV File "${file.name}" For Validation Preview.`);
    } catch (readErr) {
      if (typeof showToast === 'function') showToast('❌ ' + ((readErr && readErr.message) || 'Could not read CSV file.'));
    } finally {
      if (inputEl) inputEl.value = '';
    }
  };

window.previewBulkCsvStudents = function() {
    const csvInp = document.getElementById('suite-csv-onboard-input');
    const box = document.getElementById('suite-csv-preview-box');
    if (!box) return;
    const raw = ((csvInp || {}).value || '').trim();
    if (!raw) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const parsed = _parseAndValidateBulkCsvRows(raw);
    const valid = parsed.filter(r => r.status === 'valid');
    const dupes = parsed.filter(r => r.status === 'duplicate');
    const invalid = parsed.filter(r => r.status === 'invalid');
    box.style.display = 'block';
    const previewRows = parsed.slice(0, 6).map(r => {
      const color = r.status === 'valid' ? '#059669' : (r.status === 'duplicate' ? '#d97706' : '#dc2626');
      const badge = r.status === 'valid' ? 'READY' : (r.status === 'duplicate' ? 'DUPLICATE' : r.issues.join(', '));
      return `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; padding:3px 0; border-top:1px dashed var(--border);">
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>${window.escapeHtml(r.name || '(No Name)')}</strong> · ${window.escapeHtml(r.email || '-')} · ${window.escapeHtml(r.batch)}</span>
        <span style="color:${color}; font-weight:800; font-size:10px; white-space:nowrap;">${window.escapeHtml(badge)}</span>
      </div>`;
    }).join('');
    box.innerHTML = `
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:5px; font-weight:800;">
        <span style="color:#059669;">✔ ${valid.length} Valid</span>
        <span style="color:#d97706;">⚠ ${dupes.length} Duplicate</span>
        <span style="color:#dc2626;">✖ ${invalid.length} Invalid</span>
        <span style="color:var(--text-muted); margin-left:auto;">Total: ${parsed.length} rows</span>
      </div>
      ${previewRows}
      ${parsed.length > 6 ? `<div style="font-size:10px; color:var(--text-muted); margin-top:4px;">+ ${parsed.length - 6} more row(s)...</div>` : ''}
    `;
  };

window.runBulkCsvStudentOnboarding = async function() {
    const csvInp = document.getElementById('suite-csv-onboard-input');
    const csv = ((csvInp || {}).value || '').trim();
    const outEl = document.getElementById('suite-csv-onboard-status');
    const requireVerification = document.getElementById('suite-csv-require-verification-chk')
      ? document.getElementById('suite-csv-require-verification-chk').checked
      : true;
    const sendWelcomeEmail = document.getElementById('suite-csv-send-welcome-chk')
      ? document.getElementById('suite-csv-send-welcome-chk').checked
      : true;
    const skipDuplicates = document.getElementById('suite-csv-skip-duplicates-chk')
      ? document.getElementById('suite-csv-skip-duplicates-chk').checked
      : true;

    if (!csv) {
      if (typeof showToast === 'function') showToast('⚠️ Paste CSV lines or upload a .CSV file first.');
      return;
    }

    const parsed = _parseAndValidateBulkCsvRows(csv);
    const invalidCount = parsed.filter(r => r.status === 'invalid').length;
    const dupCount = parsed.filter(r => r.status === 'duplicate').length;
    const rows = parsed
      .filter(r => r.status === 'valid' || (!skipDuplicates && r.status === 'duplicate'))
      .map(r => ({
        userId: r.userId,
        name: r.name,
        email: r.email,
        mobile: r.mobile,
        batch: r.batch,
        password: r.password
      }));

    if (rows.length === 0) {
      if (typeof showToast === 'function') showToast(`⚠️ No Valid New Students To Onboard (${dupCount} Duplicates, ${invalidCount} Invalid).`);
      window.previewBulkCsvStudents();
      return;
    }

    if (outEl) outEl.innerHTML = `<span class="mini-spin"></span> Onboarding <strong>${rows.length}</strong> validated students...`;

    if (typeof apiCall === 'function') {
      const res = await apiCall('bulkOnboardStudentsCsv', {
        students: rows,
        requireVerification: requireVerification,
        sendWelcomeEmail: sendWelcomeEmail
      });
      if (res && res.success) {
        if (csvInp) csvInp.value = '';
        window.previewBulkCsvStudents();
        rows.forEach((r) => {
          const bName = String(r.batch || '').trim();
          if (bName && bName.toLowerCase() !== 'rp-trail' && bName.toLowerCase() !== 'free tier') {
            createManualBatchZeroInvoice(r.userId, bName, r.name || r.userId, '', {
              remarks: 'CSV Onboarding Manual Batch Assignment [₹0_FREE]',
              skipServerPost: true
            });
          }
          if (typeof window.dispatchAutoCommunityJoinInvites === 'function') {
            window.dispatchAutoCommunityJoinInvites({
              reason: 'new_user',
              userId: r.userId,
              userName: r.name,
              email: r.email,
              mobile: r.mobile,
              batches: bName ? [bName] : []
            });
          }
        });
        const totalSkipped = Number(res.skippedCount || 0) + (skipDuplicates ? dupCount : 0) + invalidCount;
        if (outEl) {
          outEl.innerHTML = `✅ <strong>${res.createdCount || rows.length}</strong> onboarded · ${totalSkipped} skipped (${invalidCount} invalid). ${requireVerification ? 'OTP Verification Enforced On First Login.' : 'Pre-Verified.'}`;
        }
        if (typeof window.renderAdminFeesManager === 'function') window.renderAdminFeesManager(true);
        if (typeof showToast === 'function') showToast(res.message || `🎓 Onboarded ${res.createdCount || rows.length} Students Successfully!`);
        if (typeof loadAdminData === 'function') loadAdminData(true);
        return;
      }
      if (outEl) outEl.innerHTML = `❌ ${escapeHtml((res && res.message) || 'Bulk onboarding failed.')}`;
      if (typeof showToast === 'function') showToast((res && res.message) || 'Bulk onboarding failed.');
    }
  };

window.switchCbtWorkspaceSubView = function(mode) {
    const subtabsBar = document.getElementById('cbttest-subtabs');
    const catalogGrid = document.getElementById('cbttest-grid');
    if (mode === 'notebook') {
      if (typeof window.openCbtSavedMcqsNotebookModal === 'function') {
        window.openCbtSavedMcqsNotebookModal();
      }
      return;
    }
    if (subtabsBar) subtabsBar.style.display = 'flex';
    if (catalogGrid) catalogGrid.style.display = 'grid';
  };

window.renderAdminEnterpriseOpsSubtab = function() {
    const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
    const isAdminSession = Boolean(portalState.currentUser && portalState.currentUser.userId && (roleLow === 'admin' || roleLow === 'superadmin'));
    if (!isAdminSession) return;
    if (typeof window.renderAdminSharingAlertsPanel === 'function') {
      window.renderAdminSharingAlertsPanel();
    }
    if (typeof window.loadAdminStaffSecurityStatus === 'function') {
      window.loadAdminStaffSecurityStatus(false);
    }
    if (typeof window.loadAdminLiveClasses === 'function') {
      window.loadAdminLiveClasses(false);
    }
    if (document.getElementById('admin-telegram-bot-token') || document.getElementById('admin-telegram-config-summary')) {
      if (typeof window.loadAdminTelegramChannelConfig === 'function') {
        window.loadAdminTelegramChannelConfig();
      } else if (typeof window.renderSavedTelegramConfigSummary === 'function') {
        window.renderSavedTelegramConfigSummary();
      }
    }
  };

window.renderAdminSharingAlertsPanel = function() {
    const listEl = document.getElementById('admin-sharing-alerts-list');
    if (!listEl) return;
    const logs = (portalState.adminData && Array.isArray(portalState.adminData.logs)) ? portalState.adminData.logs : [];
    const users = (portalState.adminData && Array.isArray(portalState.adminData.users)) ? portalState.adminData.users : [];
    const alerts = detectSuspiciousAccountSharing(logs, users, 24);
    if (!alerts || alerts.length === 0) {
      listEl.innerHTML = `<div style="padding:12px; border-radius:8px; background:var(--surface); border:1px dashed var(--border); color:#059669; font-size:12px; font-weight:700; text-align:center;"><i class="fa-solid fa-shield-check"></i> No suspicious multi-IP or session displacement alerts in the last 24h.</div>`;
      return;
    }
    listEl.innerHTML = alerts.map((al) => {
      const uidJs = escapeHtml(String(al.userId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const isHigh = al.riskLevel === 'High';
      const isLocked = String(al.status || '').toLowerCase() === 'locked';
      return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 12px; border-radius:10px; background:var(--surface); border:1px solid var(--border); border-left:4px solid ${isHigh ? '#dc2626' : '#d97706'};">
          <div style="min-width:210px; flex:1;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:3px;">
              <strong style="font-size:13px; color:var(--secondary);">${escapeHtml(al.userName)}</strong>
              <code class="mono-num" style="font-size:11px; color:var(--text-muted);">${escapeHtml(al.userId)}</code>
              <span style="font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px; background:${isHigh ? 'rgba(220,38,38,0.12)' : 'rgba(217,119,6,0.12)'}; color:${isHigh ? '#dc2626' : '#d97706'};">${escapeHtml(al.riskLevel)} Risk</span>
              ${isLocked ? `<span style="font-size:10px; font-weight:800; color:#dc2626;">🔒 Locked</span>` : ''}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted);">
              ${escapeHtml(al.reasons.join(' · '))}${al.batch ? ` · Batch: ${escapeHtml(al.batch)}` : ''}
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-secondary" onclick="if(typeof window.lockUserAcrossAllDevices==='function') window.lockUserAcrossAllDevices('${uidJs}', 'FORCE_LOGOUT')">⚡ Force Logout</button>
            ${isLocked
              ? `<button type="button" class="btn btn-sm btn-success" onclick="if(typeof window.lockUserAcrossAllDevices==='function') window.lockUserAcrossAllDevices('${uidJs}', 'UNLOCK')">🔓 Unlock</button>`
              : `<button type="button" class="btn btn-sm btn-danger" onclick="if(typeof window.lockUserAcrossAllDevices==='function') window.lockUserAcrossAllDevices('${uidJs}', 'LOCK_ALL')">🔒 Suspend</button>`}
          </div>
        </div>
      `;
    }).join('');
  };

let _adminLiveClassesCache = null;

window.renderAdminLiveClassesList = function(listInput) {
    const listEl = document.getElementById('admin-live-classes-list');
    const pillEl = document.getElementById('admin-live-class-count-pill');
    const raw = Array.isArray(listInput)
      ? listInput
      : (Array.isArray(portalState.adminData?.liveClasses) ? portalState.adminData.liveClasses : (Array.isArray(_adminLiveClassesCache) ? _adminLiveClassesCache : []));
    const items = raw.map(c => normalizeLiveClassEntry(c)).filter(Boolean);
    _adminLiveClassesCache = items;
    if (portalState.adminData) portalState.adminData.liveClasses = items;
    if (pillEl) pillEl.textContent = `${items.length} Class${items.length === 1 ? '' : 'es'}`;
    if (!listEl) return;
    if (items.length === 0) {
      listEl.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:10px; text-align:center;">No live online classes scheduled yet.</div>`;
      return;
    }
    listEl.innerHTML = items.map((cls) => {
      const cidJs = escapeHtml(String(cls.classId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const stColor = cls.status === 'Live Now' ? '#dc2626' : (cls.status === 'Completed' ? '#64748b' : '#2563eb');
      const recUrl = sanitizeLiveClassUrl(cls.recordingUrl || '');
      return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:10px; background:var(--surface); border:1px solid var(--border);">
          <div style="min-width:210px; flex:1;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:2px;">
              <strong style="font-size:12.5px; color:var(--secondary);">${escapeHtml(cls.title)}</strong>
              <span style="font-size:10px; font-weight:800; color:${stColor}; background:var(--background); border:1px solid var(--border); padding:1px 7px; border-radius:999px;">${escapeHtml(cls.status)}</span>
              <span class="subtab-badge" style="font-size:10px;">${escapeHtml(cls.platform)} · ${escapeHtml(cls.batchName)}</span>
              ${recUrl ? `<span style="font-size:10px; font-weight:800; color:#059669; background:rgba(16,185,129,0.12); padding:1px 6px; border-radius:999px;">Replay Ready</span>` : ''}
            </div>
            <div style="font-size:11px; color:var(--text-muted);">
              ${escapeHtml(cls.instructorName)}${cls.scheduledDate || cls.startTime ? ` · <span class="mono-num">${escapeHtml([cls.scheduledDate, cls.startTime].filter(Boolean).join(' '))}</span>` : ''} · ${cls.durationMins}m
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${recUrl ? `<a href="${escapeHtml(recUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary" style="text-decoration:none;"><i class="fa-solid fa-play"></i> Recording</a>` : ''}
            <a href="${escapeHtml(cls.meetingUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary" style="text-decoration:none;"><i class="fa-solid fa-up-right-from-square"></i> Test Link</a>
            <button type="button" class="btn btn-sm btn-secondary" onclick="if(typeof window.editAdminLiveClassEntry==='function') window.editAdminLiveClassEntry('${cidJs}')"><i class="fa-solid fa-pen"></i> Edit</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="if(typeof window.deleteAdminLiveClassEntry==='function') window.deleteAdminLiveClassEntry('${cidJs}')"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
      `;
    }).join('');
  };

let _lastAdminLiveClassesFetchAtMs = 0;

window.loadAdminLiveClasses = async function(forceFresh = false) {
    if (!forceFresh && Array.isArray(portalState.adminData?.liveClasses)) {
      window.renderAdminLiveClassesList(portalState.adminData.liveClasses);
    }
    if (!forceFresh && _lastAdminLiveClassesFetchAtMs > 0 && (Date.now() - _lastAdminLiveClassesFetchAtMs) < 45000) {
      return;
    }
    try {
      const res = await apiCall('getLiveClasses', { forceFresh: Boolean(forceFresh) }, !forceFresh);
      if (res && res.success && Array.isArray(res.liveClasses)) {
        _lastAdminLiveClassesFetchAtMs = Date.now();
        window.renderAdminLiveClassesList(res.liveClasses);
      }
    } catch (_e) {}
  };

window.cancelEditAdminLiveClass = function() {
    const ids = ['adm-liveclass-edit-id', 'adm-liveclass-title', 'adm-liveclass-batch', 'adm-liveclass-instructor', 'adm-liveclass-date', 'adm-liveclass-time', 'adm-liveclass-url', 'adm-liveclass-recording-url'];
    ids.forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    const durEl = document.getElementById('adm-liveclass-duration'); if (durEl) durEl.value = '60';
    const platEl = document.getElementById('adm-liveclass-platform'); if (platEl) platEl.value = 'Zoom';
    const stEl = document.getElementById('adm-liveclass-status'); if (stEl) stEl.value = 'Scheduled';
    const btn = document.getElementById('adm-liveclass-save-btn'); if (btn) btn.innerHTML = '<i class="fa-solid fa-plus"></i> Publish Class';
    const cBtn = document.getElementById('adm-liveclass-cancel-btn'); if (cBtn) cBtn.style.display = 'none';
  };

window.editAdminLiveClassEntry = function(classId) {
    const items = Array.isArray(_adminLiveClassesCache) ? _adminLiveClassesCache : [];
    const found = items.find(c => String(c.classId) === String(classId));
    if (!found) return;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    setVal('adm-liveclass-edit-id', found.classId);
    setVal('adm-liveclass-title', found.title);
    setVal('adm-liveclass-batch', found.batchName);
    setVal('adm-liveclass-instructor', found.instructorName);
    setVal('adm-liveclass-platform', found.platform);
    setVal('adm-liveclass-date', found.scheduledDate);
    setVal('adm-liveclass-time', found.startTime);
    setVal('adm-liveclass-duration', String(found.durationMins || 60));
    setVal('adm-liveclass-status', found.status);
    setVal('adm-liveclass-url', found.meetingUrl);
    setVal('adm-liveclass-recording-url', found.recordingUrl || '');
    const btn = document.getElementById('adm-liveclass-save-btn'); if (btn) btn.innerHTML = '<i class="fa-solid fa-save"></i> Update Class';
    const cBtn = document.getElementById('adm-liveclass-cancel-btn'); if (cBtn) cBtn.style.display = 'inline-flex';
  };

window.saveAdminLiveClassEntry = async function() {
    return rpWithActionLock('save_live_class', 'adm-liveclass-save-btn', async () => {
      const editId = String(document.getElementById('adm-liveclass-edit-id')?.value || '').trim();
      const title = String(document.getElementById('adm-liveclass-title')?.value || '').trim();
      const batchName = String(document.getElementById('adm-liveclass-batch')?.value || '').trim() || 'ALL';
      const instructorName = String(document.getElementById('adm-liveclass-instructor')?.value || '').trim() || (portalState.currentUser?.name || 'RP Faculty');
      const platform = String(document.getElementById('adm-liveclass-platform')?.value || 'Zoom').trim();
      const scheduledDate = String(document.getElementById('adm-liveclass-date')?.value || '').trim();
      const startTime = String(document.getElementById('adm-liveclass-time')?.value || '').trim();
      const durationMins = Math.max(10, Math.min(360, Number(document.getElementById('adm-liveclass-duration')?.value || 60) || 60));
      const status = String(document.getElementById('adm-liveclass-status')?.value || 'Scheduled').trim();
      const rawUrl = String(document.getElementById('adm-liveclass-url')?.value || '').trim();
      const meetingUrl = sanitizeLiveClassUrl(rawUrl);
      const rawRecUrl = String(document.getElementById('adm-liveclass-recording-url')?.value || '').trim();
      const recordingUrl = rawRecUrl ? sanitizeLiveClassUrl(rawRecUrl) : '';

      if (!title) {
        showToast('⚠️ Please enter a Live Class / Doubt Session title.');
        return;
      }
      if (!meetingUrl && !recordingUrl) {
        showToast('⚠️ Please enter a valid https:// meeting or recording URL (Zoom, Google Meet, or YouTube).');
        return;
      }
      if (rawRecUrl && !recordingUrl) {
        showToast('⚠️ Recording URL must start with https:// or http://.');
        return;
      }

      const current = Array.isArray(_adminLiveClassesCache) ? [..._adminLiveClassesCache] : [];
      const entry = {
        classId: editId || `LC-${Date.now()}`,
        title,
        batchName,
        instructorName,
        platform,
        meetingUrl: meetingUrl || recordingUrl,
        recordingUrl,
        scheduledDate,
        startTime,
        durationMins,
        status,
        updatedAt: new Date().toISOString()
      };
      const idx = current.findIndex(c => String(c.classId) === String(entry.classId));
      if (idx >= 0) current[idx] = entry;
      else current.unshift(entry);

      const res = await apiCall('saveLiveClasses', { liveClasses: current });
      if (res && res.success) {
        window.renderAdminLiveClassesList(res.liveClasses || current);
        if (portalState.globalData) portalState.globalData.liveClasses = res.liveClasses || current;
        window.cancelEditAdminLiveClass();
        showToast(res.message || '✅ Live Online Class saved and published!');
      } else {
        showToast((res && res.message) || '⚠️ Could not save Live Online Class.');
      }
    });
  };

let _lastStaffSecurityFetchedAtMs = 0;

window.loadAdminStaffSecurityStatus = async function(forceFresh = false) {
    if (!forceFresh && _lastStaffSecurityFetchedAtMs > 0 && (Date.now() - _lastStaffSecurityFetchedAtMs) < 60000) {
      return;
    }
    try {
      const res = await apiCall('getStaffSecuritySettings', {}, true);
      if (res && res.success) {
        _lastStaffSecurityFetchedAtMs = Date.now();
        const chk = document.getElementById('admin-require-staff-2fa-chk');
        const badge = document.getElementById('admin-require-staff-2fa-badge');
        const isOn = Boolean(res.requireStaff2fa);
        if (chk) chk.checked = isOn;
        if (badge) {
          badge.textContent = isOn ? 'ENFORCED' : 'OPTIONAL';
          badge.style.color = isOn ? '#059669' : '#d97706';
          badge.style.background = isOn ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)';
        }
        const bkEl = document.getElementById('admin-backup-readiness-label');
        if (bkEl) {
          const bk = res.backupStatus || {};
          bkEl.textContent = bk.enabled
            ? `Auto Backup: ${String(bk.frequency || 'weekly').toUpperCase()}${bk.lastRunAt ? ` · Last: ${String(bk.lastRunAt).slice(0, 10)}` : ''}`
            : 'Auto Backup: Off — enable in System Automation';
        }
      }
    } catch (_e) {}
  };

window.toggleAdminRequireStaff2fa = async function(enabled) {
    if (!_requireSuperadminAction('change Staff 2FA enforcement')) {
      const chk = document.getElementById('admin-require-staff-2fa-chk');
      if (chk) chk.checked = !Boolean(enabled);
      return;
    }
    try {
      const res = await apiCall('saveStaffSecuritySettings', { requireStaff2fa: Boolean(enabled) });
      if (res && res.success) {
        showToast(enabled ? '🛡️ Staff 2FA enforcement enabled for Admin/Superadmin logins.' : 'ℹ️ Staff 2FA requirement set to optional.');
        window.loadAdminStaffSecurityStatus(true);
      } else {
        const chk = document.getElementById('admin-require-staff-2fa-chk');
        if (chk) chk.checked = !Boolean(enabled);
        showToast((res && res.message) || '⚠️ Could not update Staff 2FA setting.');
      }
    } catch (_e) {
      const chk = document.getElementById('admin-require-staff-2fa-chk');
      if (chk) chk.checked = !Boolean(enabled);
      showToast('⚠️ Failed to save Staff 2FA preference.');
    }
  };

window.sendPlanExpiryRemindersNow = async function() {
    return rpWithActionLock('send_expiry_reminders', 'admin-send-expiry-reminders-btn', async () => {
      const res = await apiCall('sendPlanExpiryRemindersNow', {});
      const statusEl = document.getElementById('admin-plan-expiry-reminders-status');
      if (res && res.success) {
        const msg = res.message || `Sent ${res.sentCount || 0} plan expiry reminder email(s).`;
        if (statusEl) statusEl.textContent = msg;
        showToast('✅ ' + msg);
      } else {
        showToast((res && res.message) || '⚠️ Could not dispatch plan expiry reminders.');
      }
    });
  };

window.configureSystemAutomation = async function(task, frequency = 'daily') {
    if (!_requireSuperadminAction('configure system automation triggers')) return;
    try {
      const res = await apiCall('configureSystemAutomationTriggers', { task, enabled: frequency !== 'off', frequency }, false);
      const statusEl = task === 'planExpiryReminders' ? document.getElementById('admin-plan-expiry-reminders-status') : null;
      if (res && res.success) {
        const msg = res.message || `Scheduled ${task} (${frequency}).`;
        if (statusEl) statusEl.textContent = msg;
        showToast('✅ ' + msg);
      } else {
        showToast((res && res.message) || '⚠️ Could not update schedule.');
      }
    } catch (_e) {
      showToast('⚠️ Failed to update automation schedule.');
    }
  };

window.deleteAdminLiveClassEntry = async function(classId) {
    return rpWithActionLock(`del_live_class_${classId}`, null, async () => {
      const next = (Array.isArray(_adminLiveClassesCache) ? _adminLiveClassesCache : []).filter(c => String(c.classId) !== String(classId));
      const res = await apiCall('saveLiveClasses', { liveClasses: next });
      if (res && res.success) {
        window.renderAdminLiveClassesList(res.liveClasses || next);
        if (portalState.globalData) portalState.globalData.liveClasses = res.liveClasses || next;
        showToast('🗑️ Live Online Class link removed.');
      } else {
        showToast((res && res.message) || '⚠️ Could not remove class link.');
      }
    });
  };

// Paid WhatsApp/SMS OTP webhook configuration code removed for free-hosting (Email OTP via Apps Script is active).


'use strict';

export const PINNED_RULES_KEY = 'rp_pinned_eval_rules_v1';

export const BATCH_VALIDITY_MAP_KEY = 'rp_batch_validity_map_v1';

export const PAD_ANNOTATIONS_KEY = 'rp_shorthand_pad_annotations_v1';

export const safeNotify = (msg) => {
    if (typeof window.showToast === 'function') window.showToast(msg);
  };

window.toggleAutoScrollBehaviorField = function () {
    const modeSel = document.getElementById('eval-autoscroll-mode');
    const grp = document.getElementById('group-eval-autoscroll-behavior');
    if (!grp) return;
    const isOn = !modeSel || String(modeSel.value || 'on').toLowerCase() === 'on';
    grp.style.display = isOn ? '' : 'none';
  };

window.getPinnedEvaluationRules = function () {
    try {
      const rawV1 = localStorage.getItem(PINNED_RULES_KEY);
      const rawLegacy = localStorage.getItem('steno_pinned_eval_rules');
      const parsed = JSON.parse(rawV1 || rawLegacy || '[]');
      return Array.isArray(parsed) ? parsed.filter(Boolean).slice(0, 3) : [];
    } catch (e) {
      return [];
    }
  };

window.togglePinEvaluationRule = function (ruleKey) {
    const cleanKey = String(ruleKey || '').trim();
    if (!cleanKey) return [];
    let list = window.getPinnedEvaluationRules();
    const idx = list.indexOf(cleanKey);
    if (idx !== -1) {
      list.splice(idx, 1);
      safeNotify('Unpinned evaluation rule from favourites.');
    } else {
      if (list.length >= 3) {
        safeNotify('You can pin up to 3 favourite rules. Unpin one first to add another.');
        return list;
      }
      list.unshift(cleanKey);
      safeNotify('Pinned evaluation rule to top of selector.');
    }
    try {
      const serialized = JSON.stringify(list);
      localStorage.setItem(PINNED_RULES_KEY, serialized);
      localStorage.setItem('steno_pinned_eval_rules', serialized);
    } catch (e) {}
    if (typeof window.syncExtendedCloudStateToSheets === 'function') window.syncExtendedCloudStateToSheets();
    return list;
  };

export const bannerSelectedCards = new Set(['topbanner']);

export function renderBannerPromoCardSelectionState() {
    const map = {
      dashpromo: 'admin-banner-dashpromo-card',
      topbanner: 'admin-banner-top-card',
      maintenance: 'admin-banner-maintenance-card',
      automation: 'admin-banner-automation-card'
    };
    const labelMap = {
      topbanner: 'Top Banners & Dates',
      dashpromo: 'Dashboard Carousel',
      maintenance: 'Maintenance Mode',
      automation: 'Backup & Archive'
    };

    if (bannerSelectedCards.size === 0) {
      bannerSelectedCards.add('topbanner');
    }

    let activeKey = 'topbanner';
    Object.keys(map).forEach((key) => {
      const isSelected = bannerSelectedCards.has(key);
      if (isSelected) activeKey = key;
      const cardBtn = document.getElementById(`banner-select-card-${key}`);
      const panelEl = document.getElementById(map[key]);
      if (cardBtn) {
        cardBtn.classList.toggle('is-active', isSelected);
        cardBtn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        cardBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      }
      if (panelEl) {
        panelEl.style.display = isSelected ? 'block' : 'none';
      }
    });

    if (bannerSelectedCards.has('automation') && typeof loadAdminSystemAutomationStatus === 'function') {
      loadAdminSystemAutomationStatus(true);
    }

    const countEl = document.getElementById('admin-banner-selected-count');
    if (countEl) {
      countEl.textContent = labelMap[activeKey] || 'Top Banners';
    }
  }

window.toggleBannerPromoCardSelection = function (cardKey, _bypassUnsavedGuard = false) {
    if (!['dashpromo', 'topbanner', 'maintenance', 'automation'].includes(cardKey)) return;
    if (bannerSelectedCards.has(cardKey) && bannerSelectedCards.size === 1) {
      renderBannerPromoCardSelectionState();
      return;
    }
    if (!_bypassUnsavedGuard && typeof window.confirmDiscardUnsavedChanges === 'function') {
      const panelMap = {
        dashpromo: 'admin-banner-dashpromo-card',
        topbanner: 'admin-banner-top-card',
        maintenance: 'admin-banner-maintenance-card',
        automation: 'admin-banner-automation-card'
      };
      const dirtyPanelKey = Array.from(bannerSelectedCards).find((k) => {
        if (k === cardKey) return false;
        const pEl = document.getElementById(panelMap[k]);
        return pEl && pEl.style.display !== 'none' && typeof window.getDirtyScopesInside === 'function' && window.getDirtyScopesInside(pEl, true).length > 0;
      });
      if (dirtyPanelKey) {
        const ok = window.confirmDiscardUnsavedChanges(document.getElementById(panelMap[dirtyPanelKey]), () => {
          window.toggleBannerPromoCardSelection(cardKey, true);
        });
        if (!ok) return;
      }
    }
    bannerSelectedCards.clear();
    bannerSelectedCards.add(cardKey);
    renderBannerPromoCardSelectionState();
  };

window.resetBannerPromoCardSelection = function () {
    bannerSelectedCards.clear();
    bannerSelectedCards.add('topbanner');
    renderBannerPromoCardSelectionState();
  };

window.switchWordsSubtab = function (sub, _bypassUnsavedGuard = false) {
    const isReplies = sub === 'replies';
    if (!_bypassUnsavedGuard && isReplies && typeof window.confirmDiscardUnsavedChanges === 'function') {
      const dictCtrl = document.getElementById('words-subpanel-dict-controls');
      if (dictCtrl) {
        const ok = window.confirmDiscardUnsavedChanges(dictCtrl, () => window.switchWordsSubtab(sub, true));
        if (!ok) return;
      }
    }
    const btnDict = document.getElementById('words-subtab-btn-dict');
    const btnRep = document.getElementById('words-subtab-btn-replies');
    const ctrlDict = document.getElementById('words-subpanel-dict-controls');
    const bodyDict = document.getElementById('words-subpanel-dictionary');
    const bodyRep = document.getElementById('words-subpanel-replies');

    if (btnDict) btnDict.classList.toggle('active', !isReplies);
    if (btnRep) btnRep.classList.toggle('active', isReplies);
    if (ctrlDict) ctrlDict.style.display = isReplies ? 'none' : 'flex';
    if (bodyDict) bodyDict.style.display = isReplies ? 'none' : 'block';
    if (bodyRep) bodyRep.style.display = isReplies ? 'block' : 'none';

    if (isReplies && typeof window.loadAndRenderOutlineRequestsTracker === 'function') {
      window.loadAndRenderOutlineRequestsTracker(false, true);
    }
  };

window.renderOutlineRepliesFiltered = function () {
    const filterVal = document.getElementById('words-outline-reply-filter')?.value || 'all';
    const listEl = document.getElementById('words-outline-requests-list');
    if (!listEl) return;
    listEl.querySelectorAll('[data-outline-status]').forEach((row) => {
      const st = String(row.getAttribute('data-outline-status') || '').toLowerCase();
      if (filterVal === 'all') row.style.display = '';
      else if (filterVal === 'answered') row.style.display = st === 'answered' ? '' : 'none';
      else row.style.display = st !== 'answered' ? '' : 'none';
    });
  };

export let cachedAdminOutlineRequests = [];
let _adminOutlineRequestsLastFetchedAt = 0;

function scheduleAdminSubtabsBackgroundPreload() {
  if (!portalState.currentUser || !portalState.currentUser.userId) return;
  const role = String(portalState.currentUser.role || portalState.currentUser.Role || '').toLowerCase().trim();
  if (role !== 'admin' && role !== 'superadmin') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (window.isCbtExamActive || (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())) return;
  try {
    const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    const eff = String(conn?.effectiveType || '').toLowerCase();
    if (conn?.saveData || eff === 'slow-2g' || eff === '2g') return;
  } catch (_cErr) {}
  const scopeKey = `${String(portalState.currentUser.userId).trim()}::${role}`;
  const now = Date.now();
  if (window._rpAdminSubtabsPreloadedKey === scopeKey && window._rpAdminSubtabsPreloadedAt && (now - window._rpAdminSubtabsPreloadedAt) < 180000) {
    return;
  }
  window._rpAdminSubtabsPreloadedKey = scopeKey;
  window._rpAdminSubtabsPreloadedAt = now;
  const canPreloadRun = () => Boolean(
    portalState.currentUser &&
    !document.hidden &&
    !window.isCbtExamActive &&
    !(typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())
  );
  const runIdle = (fn, delay) => {
    setTimeout(() => {
      if (!canPreloadRun()) return;
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => { if (canPreloadRun()) { try { fn(); } catch (_e) {} } }, { timeout: 2500 });
      } else {
        try { fn(); } catch (_e) {}
      }
    }, delay);
  };
  runIdle(() => { if (typeof window.preloadAdminBooksDataIdle === 'function') window.preloadAdminBooksDataIdle(); }, 250);
  runIdle(() => { if (typeof loadShorthandPadsFromServer === 'function') loadShorthandPadsFromServer('admin', false); }, 700);
  runIdle(() => { if (typeof loadAdminSystemAutomationStatus === 'function') loadAdminSystemAutomationStatus(true); }, 1150);
  runIdle(() => {
    if (_adminOutlineRequestsLastFetchedAt > 0 && (Date.now() - _adminOutlineRequestsLastFetchedAt) < 120000) return;
    apiCall('getWordOutlineRequests', {}, true).then((res) => {
      if (res && res.success && Array.isArray(res.requests)) {
        cachedAdminOutlineRequests = res.requests;
        _adminOutlineRequestsLastFetchedAt = Date.now();
      }
    }).catch(() => {});
  }, 1600);
  runIdle(() => { if (typeof window.loadAdminLiveClasses === 'function') window.loadAdminLiveClasses(false); }, 2050);
  runIdle(() => { if (typeof window.loadAdminStaffSecurityStatus === 'function') window.loadAdminStaffSecurityStatus(false); }, 2450);
}

let _inFlightAdminOutlineFetch = null;

window.renderAdminOutlineRepliesDesk = async function (fetchServer = false) {
    const listEl = document.getElementById('admin-outline-replies-list');
    const kpiEl = document.getElementById('admin-outline-replies-kpi-strip');
    if (!listEl) return;

    const isFresh = _adminOutlineRequestsLastFetchedAt > 0 && (Date.now() - _adminOutlineRequestsLastFetchedAt) < 60000;
    if (fetchServer || (!isFresh && cachedAdminOutlineRequests.length === 0)) {
      if (cachedAdminOutlineRequests.length === 0) {
        listEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:8px; padding:12px;"><div class="rp-skel rp-skel-box" style="height:54px;"></div><div class="rp-skel rp-skel-box" style="height:54px;"></div></div>`;
      }
      if (typeof apiCall === 'function') {
        if (!_inFlightAdminOutlineFetch || fetchServer) {
          const reqPromise = apiCall('getWordOutlineRequests', {}, true)
            .then((res) => {
              if (res && res.success && Array.isArray(res.requests)) {
                cachedAdminOutlineRequests = res.requests;
                _adminOutlineRequestsLastFetchedAt = Date.now();
              }
            })
            .catch((err) => {
              console.warn('Outline requests fetch failed:', err);
              if (fetchServer && typeof showToast === 'function') {
                showToast('⚠️ Could not refresh outline requests. Showing saved entries.', 'warning');
              }
            })
            .finally(() => {
              if (_inFlightAdminOutlineFetch === reqPromise) _inFlightAdminOutlineFetch = null;
            });
          _inFlightAdminOutlineFetch = reqPromise;
        }
        await _inFlightAdminOutlineFetch;
      }
      if (cachedAdminOutlineRequests.length === 0 && typeof window.getLocalOutlineRequests === 'function') {
        cachedAdminOutlineRequests = window.getLocalOutlineRequests() || [];
      }
    }

    const total = cachedAdminOutlineRequests.length;
    const answered = cachedAdminOutlineRequests.filter((r) => String(r.status || r.Status || '').toLowerCase() === 'answered').length;
    const pending = total - answered;

    if (kpiEl) {
      kpiEl.innerHTML = `
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Total Asked Words</div>
          <div style="font-size: 20px; font-weight: 800; color: var(--secondary); font-variant-numeric: tabular-nums;">${total}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Pending Replies</div>
          <div style="font-size: 20px; font-weight: 800; color: #d97706; font-variant-numeric: tabular-nums;">${pending}</div>
        </div>
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
          <div style="font-size: 11px; color: var(--text-muted); font-weight: 700;">Answered</div>
          <div style="font-size: 20px; font-weight: 800; color: #059669; font-variant-numeric: tabular-nums;">${answered}</div>
        </div>
      `;
    }

    const statusFilter = String(document.getElementById('admin-outline-replies-status-filter')?.value || 'ALL').trim().toUpperCase();
    const q = (document.getElementById('admin-outline-replies-search')?.value || '').trim().toLowerCase();

    const filtered = cachedAdminOutlineRequests.filter((r) => {
      const st = String(r.status || r.Status || 'PENDING').trim().toUpperCase();
      const isAnswered = st === 'ANSWERED' || st === 'RESOLVED';
      if (statusFilter === 'PENDING' && isAnswered) return false;
      if (statusFilter === 'ANSWERED' && !isAnswered) return false;
      if (q) {
        const hay = `${r.word || r.Word || ''} ${r.requestedByName || r.studentName || ''} ${r.requestedById || r.userId || ''} ${r.batch || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const emptyMsg = cachedAdminOutlineRequests.length === 0
        ? 'No outline requests submitted yet.'
        : 'No student outline requests match this filter.';
      listEl.innerHTML = `<div style="padding: 28px; text-align: center; border: 1.5px dashed var(--border); border-radius: 10px; color: var(--text-muted); font-size: 13px;">${emptyMsg}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((r) => {
      const rid = String(r.id || r.ID || r.requestId || '');
      const word = String(r.word || r.Word || '-');
      const isAns = String(r.status || r.Status || '').toUpperCase() === 'ANSWERED';
      const student = `${r.requestedByName || r.studentName || 'Student'} (${r.requestedById || r.userId || '-'})`;
      const batch = r.batch || r.Batch || 'RP-Trail';
      const existingNote = String(r.replyNote || r.ReplyNote || r.answer || '');
      const existingImg = String(r.outlineImageUrl || r.OutlineImageUrl || '');
      const safeId = escapeJsSingleQuoteArg(rid);

      return `
        <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap;">
            <div>
              <div style="font-size: 15px; font-weight: 800; color: var(--secondary);">${escapeHtml(word)}</div>
              <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">Asked by <strong>${escapeHtml(student)}</strong> · Batch: ${escapeHtml(batch)}</div>
            </div>
            <span style="font-size: 11.5px; font-weight: 800; color: ${isAns ? '#059669' : '#d97706'};">${isAns ? '✓ Answered' : 'Pending Reply'}</span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; align-items: center;">
            <input type="text" id="adm-reply-note-${escapeHtml(rid)}" class="form-control" value="${escapeHtml(existingNote)}" placeholder="Type stroke explanation / Pitman rule reply..." style="font-size: 12px; min-height: 34px; margin: 0;">
            <div style="display:flex; gap:6px; align-items:center;">
              <input type="text" id="adm-reply-img-${escapeHtml(rid)}" class="form-control" value="${escapeHtml(existingImg)}" placeholder="Outline Image URL (optional)" style="font-size: 12px; min-height: 34px; margin: 0; flex:1;">
              <label class="btn btn-secondary btn-sm" style="margin:0; white-space:nowrap; min-height:34px; cursor:pointer;" title="Upload outline image file from device">
                <i class="fa-solid fa-upload"></i> Upload
                <input type="file" accept="image/*" style="display:none;" onchange="window.handleOutlineReplyImageFileUpload('${safeId}', this)">
              </label>
            </div>
          </div>
          <div id="adm-reply-img-preview-${escapeHtml(rid)}" style="${existingImg ? '' : 'display:none;'}">
            ${existingImg ? `<img src="${escapeHtml(existingImg)}" alt="Outline preview" style="max-height:84px; border-radius:8px; border:1px solid var(--border); background:#fff; padding:3px;">` : ''}
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
            <label style="font-size: 11.5px; color: var(--text-muted); display: inline-flex; align-items: center; gap: 6px; cursor: pointer;">
              <input type="checkbox" id="adm-reply-pub-${escapeHtml(rid)}"> Also publish outline image to Words Dictionary
            </label>
            <button type="button" class="btn btn-primary btn-sm" style="background: #0d9488; border-color: #0d9488;" onclick="window.submitAdminOutlineReplyToSheet('${safeId}', '${escapeJsSingleQuoteArg(word)}')">
              <i class="fa-solid fa-paper-plane"></i> ${isAns ? 'Update Reply' : 'Post Official Reply'}
            </button>
          </div>
        </div>
      `;
    }).join('');
  };

window.handleOutlineReplyImageFileUpload = function (reqId, inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    if (!/^image\//i.test(file.type)) {
      if (typeof showToast === 'function') showToast('Please select a valid image file (PNG, JPG, or WebP).', true);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      if (typeof showToast === 'function') showToast('Outline image must be under 2 MB.', true);
      return;
    }
    const applyPreview = (dataUrl, sizeNote) => {
      const urlInput = document.getElementById(`adm-reply-img-${reqId}`);
      if (urlInput) urlInput.value = dataUrl;
      const prev = document.getElementById(`adm-reply-img-preview-${reqId}`);
      if (prev) {
        prev.style.display = 'block';
        prev.innerHTML = `<img src="${escapeHtml(dataUrl)}" alt="Outline preview" style="max-height:84px; border-radius:8px; border:1px solid var(--border); background:#fff; padding:3px;"> <span style="font-size:11px; color:#059669; font-weight:700; margin-left:6px;"><i class="fa-solid fa-check"></i> ${escapeHtml(file.name)}${sizeNote ? ` (${escapeHtml(sizeNote)})` : ''}</span>`;
      }
    };
    compressImageFileToDataUrl(file, { maxDimension: 1200, quality: 0.8, minBytesToCompress: 220 * 1024 })
      .then((cmp) => {
        if (cmp && cmp.dataUrl) {
          applyPreview(cmp.dataUrl, `${Math.max(1, Math.round(cmp.compressedBytes / 1024))} KB`);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => applyPreview(String(reader.result || ''), '');
        reader.readAsDataURL(file);
      })
      .catch(() => {
        const reader = new FileReader();
        reader.onload = () => applyPreview(String(reader.result || ''), '');
        reader.readAsDataURL(file);
      });
  };

window.submitAdminOutlineReplyToSheet = async function (reqId, wordText) {
    return rpWithActionLock(`adm_outline_reply_${reqId}`, null, async () => {
    const noteEl = document.getElementById(`adm-reply-note-${reqId}`);
    const imgEl = document.getElementById(`adm-reply-img-${reqId}`);
    const pubEl = document.getElementById(`adm-reply-pub-${reqId}`);
    const replyNote = (noteEl ? noteEl.value : '').trim();
    const outlineImageUrl = (imgEl ? imgEl.value : '').trim();
    const publishToDictionary = Boolean(pubEl && pubEl.checked);

    if (!replyNote && !outlineImageUrl) {
      safeNotify('Please enter either a stroke explanation or an outline image URL.');
      return;
    }

    const cu = typeof portalState.currentUser !== 'undefined' ? portalState.currentUser : null;
    if (typeof apiCall === 'function') {
      const res = await apiCall('replyWordOutlineRequest', {
        id: reqId,
        requestId: reqId,
        word: wordText,
        replyNote: replyNote,
        outlineImageUrl: outlineImageUrl,
        repliedByName: cu ? cu.name : 'Faculty',
        repliedByRole: cu ? cu.role : 'admin',
        publishToDictionary: publishToDictionary
      }, true);
      if (res && res.success) {
        safeNotify(`Reply posted for "${wordText}" & saved.`);
        await window.renderAdminOutlineRepliesDesk(true);
        if (typeof window.loadAndRenderOutlineRequestsTracker === 'function') {
          window.loadAndRenderOutlineRequestsTracker(false, true);
        }
        return;
      }
    }

    // Local fallback update
    const target = cachedAdminOutlineRequests.find((r) => String(r.id || r.ID || r.requestId) === String(reqId));
    if (target) {
      target.status = 'ANSWERED';
      target.replyNote = replyNote;
      target.outlineImageUrl = outlineImageUrl;
      target.repliedByName = cu ? cu.name : 'Faculty';
    }
    safeNotify(`Reply saved for "${wordText}".`);
    window.renderAdminOutlineRepliesDesk(false);
    });
  };

window.getBatchValidityMap = function () {
    const out = {};
    try {
      const raw = JSON.parse(localStorage.getItem(BATCH_VALIDITY_MAP_KEY) || '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        Object.keys(raw).forEach((k) => {
          const ymd = formatLocalDate(raw[k]);
          if (ymd) out[k] = ymd;
        });
      }
    } catch (_e) {}
    const metaSources = [
      window.rpBatchMetaMap,
      portalState.adminData?.batchMetaMap,
      portalState.globalData?.batchMetaMap
    ];
    for (const mp of metaSources) {
      if (!mp || typeof mp !== 'object') continue;
      Object.keys(mp).forEach((k) => {
        const ymd = formatLocalDate(mp[k]?.validityDate);
        if (ymd) out[k] = ymd;
      });
    }
    return out;
  };

window.saveBatchValidityMap = function (mapObj, syncToServer = true) {
    const raw = (mapObj && typeof mapObj === 'object') ? mapObj : {};
    const clean = {};
    Object.keys(raw).forEach((k) => {
      const ymd = formatLocalDate(raw[k]);
      if (ymd) clean[k] = ymd;
    });
    try { localStorage.setItem(BATCH_VALIDITY_MAP_KEY, JSON.stringify(clean)); } catch (e) {}
    if (syncToServer && typeof apiCall === 'function') {
      watchCloudSyncPromise(
        apiCall('saveBatchValidityMap', { batchValidityMap: clean }, true),
        'Batch validity saved locally, but cloud sync failed',
        showToast
      );
    }
  };

window.setNewBatchValidityPresetDays = function (daysCount) {
    const inp = document.getElementById('admin-new-batch-validity-date');
    if (!inp) return;
    const target = new Date(Date.now() + (Number(daysCount) || 30) * 86400000);
    inp.value = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  };

window.createNewInstituteBatch = function () {
    const nameInp = document.getElementById('admin-new-batch-name-input');
    const valInp = document.getElementById('admin-new-batch-validity-date');
    const acInp = document.getElementById('admin-new-batch-admission-close-date');
    const newName = nameInp ? nameInp.value.trim() : '';
    const validityDate = valInp ? valInp.value.trim() : '';
    const admissionCloseDate = acInp ? acInp.value.trim() : '';

    if (!newName) {
      safeNotify('Please enter a Batch name.');
      return;
    }
    if (newName.toLowerCase() === 'rp-trail' || newName.toLowerCase() === 'all') {
      safeNotify('Reserved batch name ("RP-Trial" or "ALL") cannot be created.');
      return;
    }
    if (!validityDate) {
      safeNotify('Please select a Batch Validity expiry date before creating the batch.');
      if (valInp) valInp.focus();
      return;
    }

    const list = typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [];
    if (list.some((b) => String(b).toLowerCase() === newName.toLowerCase())) {
      safeNotify('This Batch name already exists.');
      return;
    }

    const vMap = window.getBatchValidityMap();
    vMap[newName] = validityDate;
    window.saveBatchValidityMap(vMap, false);

    list.push(newName);
    if (typeof saveInstituteBatchesList === 'function') {
      saveInstituteBatchesList(list, false);
    }
    _applyLocalBatchEnrollmentStatus(newName, 'Open', '', admissionCloseDate);
    const acMap = admissionCloseDate ? { [newName]: admissionCloseDate } : {};
    if (typeof apiCall === 'function') {
      apiCall('saveInstituteBatches', { batches: list, batchValidityMap: vMap, batchAdmissionCloseMap: acMap }, true).then((saveRes) => {
        if (saveRes && saveRes.success && saveRes.batchMetaMap && typeof saveRes.batchMetaMap === 'object') {
          window.rpBatchMetaMap = { ...saveRes.batchMetaMap };
          if (portalState.adminData) portalState.adminData.batchMetaMap = window.rpBatchMetaMap;
          if (portalState.globalData) portalState.globalData.batchMetaMap = window.rpBatchMetaMap;
        } else if (saveRes && saveRes.success === false) {
          safeNotify(`⚠️ Batch "${newName}" added locally, but cloud save failed${saveRes.message ? ': ' + saveRes.message : '.'}`);
        }
      }).catch((err) => {
        console.warn('saveInstituteBatches failed:', err);
        safeNotify(`⚠️ Batch "${newName}" added locally, but cloud save failed. Please check your connection.`);
      });
    }

    if (nameInp) nameInp.value = '';
    if (valInp) valInp.value = '';
    if (acInp) acInp.value = '';

    if (typeof populateAllBatchSelectDropdowns === 'function') populateAllBatchSelectDropdowns();
    if (typeof renderAdminUsers === 'function') renderAdminUsers();
    if (typeof logPortalAction === 'function') {
      logPortalAction('CREATE_BATCH', `Created batch "${newName}" with validity until ${validityDate}${admissionCloseDate ? `, admission closes ${admissionCloseDate}` : ''}`);
    }
    safeNotify(`Created Batch "${newName}" (Valid until ${validityDate}${admissionCloseDate ? `, Adm Closes ${admissionCloseDate}` : ''}) & syncing…`);
  };

window.syncBulkAssignAndMonitorButtons = function () {
    const targetBatch = String(document.getElementById('admin-bulk-assign-target-batch-select')?.value || '').trim();
    const bulkBtn = document.getElementById('btn-bulk-assign-submit');
    if (bulkBtn) bulkBtn.disabled = !targetBatch || selectedBulkUserIds.size === 0;

    const monBatch = String(document.getElementById('admin-appoint-monitor-batch-select')?.value || '').trim();
    const monUser = String(document.getElementById('admin-appoint-monitor-user-select')?.value || '').trim();
    const appointBtn = document.getElementById('btn-appoint-monitor-submit');
    const autoPickBtn = document.getElementById('btn-auto-pick-monitor');
    if (appointBtn) appointBtn.disabled = !monBatch || !monUser;
    if (autoPickBtn) autoPickBtn.disabled = !monBatch;
  };

window.populateMonitorCandidatesForSelectedBatch = function () {
    const batchSel = document.getElementById('admin-appoint-monitor-batch-select');
    const userSel = document.getElementById('admin-appoint-monitor-user-select');
    if (!batchSel || !userSel) return;

    const chosenBatch = String(batchSel.value || '').trim();
    if (!chosenBatch) {
      userSel.disabled = true;
      userSel.innerHTML = '<option value="">-- Choose a Batch First --</option>';
      window.syncBulkAssignAndMonitorButtons();
      return;
    }

    const existingMons = getBatchMonitorsList(chosenBatch);
    if (existingMons.length >= MAX_MONITORS_PER_BATCH) {
      userSel.disabled = true;
      userSel.innerHTML = `<option value="">Max ${MAX_MONITORS_PER_BATCH}/${MAX_MONITORS_PER_BATCH} Monitors already appointed for "${escapeHtml(chosenBatch)}"</option>`;
      window.syncBulkAssignAndMonitorButtons();
      return;
    }
    const existingMonIds = new Set(existingMons.map(m => String(m.userId || '').trim().toLowerCase()));

    const allUsersRaw = (typeof portalState.adminData !== 'undefined' && portalState.adminData && Array.isArray(portalState.adminData.users))
      ? portalState.adminData.users.map((u) => (typeof normalizeUserRecord === 'function' ? normalizeUserRecord(u) : u))
      : [];

    const inBatch = allUsersRaw.filter((u) => {
      const uid = String(u.UserID || u.userId || '').trim();
      if (!uid || existingMonIds.has(uid.toLowerCase())) return false;
      if (typeof userHasBatchAssigned === 'function') {
        return userHasBatchAssigned(uid, chosenBatch, u.Batch || u.batch || '');
      }
      const list = String(u.Batch || u.batch || '').split(',').map((b) => b.trim().toLowerCase());
      return list.includes(chosenBatch.toLowerCase());
    });

    if (inBatch.length === 0) {
      userSel.disabled = true;
      userSel.innerHTML = `<option value="">No remaining candidates enrolled in "${escapeHtml(chosenBatch)}" (${existingMons.length}/${MAX_MONITORS_PER_BATCH} Monitors)</option>`;
      window.syncBulkAssignAndMonitorButtons();
      return;
    }

    userSel.disabled = false;
    userSel.innerHTML = `<option value="">-- Select Candidate for ${escapeHtml(chosenBatch)} (${existingMons.length}/${MAX_MONITORS_PER_BATCH} Monitors • ${inBatch.length} eligible) --</option>` +
      inBatch.map((u) => {
        const uid = String(u.UserID || u.userId || '');
        const uname = String(u.Name || u.name || uid);
        return `<option value="${escapeHtml(uid)}" data-uname="${escapeHtml(uname)}">${escapeHtml(uname)} (${escapeHtml(uid)})</option>`;
      }).join('');
    window.syncBulkAssignAndMonitorButtons();
  };

export const selectedBulkUserIds = new Set();

window.toggleBulkAssignSingleUser = function (uid, checked) {
    if (!uid) return;
    if (checked) selectedBulkUserIds.add(String(uid));
    else selectedBulkUserIds.delete(String(uid));
    const badge = document.getElementById('admin-bulk-assign-selected-count');
    if (badge) badge.textContent = `${selectedBulkUserIds.size} Selected`;
    if (typeof window.syncBulkAssignAndMonitorButtons === 'function') window.syncBulkAssignAndMonitorButtons();
  };

window.renderBulkAssignMultiUserChecklist = function () {
    const container = document.getElementById('admin-bulk-assign-users-checklist');
    const searchEl = document.getElementById('admin-bulk-assign-user-search');
    const targetBatchSel = document.getElementById('admin-bulk-assign-target-batch-select');
    const countBadge = document.getElementById('admin-bulk-assign-selected-count');
    const hintEl = document.getElementById('admin-bulk-assign-hint');
    if (!container) return;

    if (targetBatchSel && typeof getInstituteBatchesList === 'function') {
      const prev = targetBatchSel.value;
      const batches = getInstituteBatchesList() || [];
      const curRoleBu = String(portalState.currentUser?.role || '').toLowerCase().trim();
      const admScopeBu = curRoleBu === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
      const permittedBatches = admScopeBu.isRestricted
        ? batches.filter((b) => isBatchAllowedForRestrictedAdmin(admScopeBu, b))
        : batches;
      const vMap = window.getBatchValidityMap();
      targetBatchSel.innerHTML = '<option value="">-- Select Target Batch --</option>' +
        permittedBatches.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}${vMap[b] ? ' (Valid: ' + escapeHtml(vMap[b]) + ')' : ''}</option>`).join('');
      if ([...targetBatchSel.options].some((o) => o.value === prev)) targetBatchSel.value = prev;
    }

    const q = (searchEl ? searchEl.value : '').trim().toLowerCase();
    const hasLoadedAdminUsers = Boolean(
      portalState.adminData &&
      Array.isArray(portalState.adminData.users) &&
      (portalState.adminData.users.length > 0 || _hasLoadedAdminDataOnce)
    );
    const previewGlobalUsers = (!hasLoadedAdminUsers && Array.isArray(portalState.globalData?.users) && portalState.globalData.users.length > 0)
      ? portalState.globalData.users
      : null;
    if (!hasLoadedAdminUsers && typeof loadAdminData === 'function') {
      if (_inFlightAdminDataPromise && !window._bulkAssignAwaitInFlight) {
        window._bulkAssignAwaitInFlight = true;
        _inFlightAdminDataPromise.finally(() => {
          window._bulkAssignAwaitInFlight = false;
          if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
            window.renderBulkAssignMultiUserChecklist();
          }
        });
      } else if (!window._isLoadingAdminData && !window._bulkAssignAutoFetchPending) {
        window._bulkAssignAutoFetchPending = true;
        loadAdminData(true).finally(() => {
          window._bulkAssignAutoFetchPending = false;
          if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
            window.renderBulkAssignMultiUserChecklist();
          }
        });
      }
      if (!previewGlobalUsers) {
        container.innerHTML = '<div style="grid-column: 1/-1; padding: 14px; text-align: center; font-size: 12px; color: var(--primary); font-weight: 700;"><span class="mini-spin"></span> Loading students &amp; batches...</div>';
        if (hintEl) hintEl.textContent = 'Fetching latest student directory...';
        window.syncBulkAssignAndMonitorButtons();
        return;
      }
    }
    const sourceUsers = hasLoadedAdminUsers ? portalState.adminData.users : (previewGlobalUsers || []);
    const bulkRoleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
    const bulkAdminScope = bulkRoleLow === 'admin' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };
    const users = sourceUsers
      .map((u) => (typeof normalizeUserRecord === 'function' ? normalizeUserRecord(u) : u))
      .filter((u) => {
        if (String(u.Role || u.role || '').toLowerCase() === 'superadmin') return false;
        if (bulkAdminScope.isRestricted) {
          const bList = parseBatchListValue(u.Batch || u.batch || '');
          return bList.some((b) => isBatchAllowedForRestrictedAdmin(bulkAdminScope, b));
        }
        return true;
      });

    const visible = users.filter((u) => {
      if (!q) return true;
      return `${u.Name || ''} ${u.UserID || ''} ${u.Email || ''} ${u.Batch || ''}`.toLowerCase().includes(q);
    });

    if (countBadge) countBadge.textContent = `${selectedBulkUserIds.size} Selected`;
    if (hintEl) {
      const baseHint = visible.length > 12
        ? `Showing ${visible.length} students — scroll inside the list or filter by name/ID.`
        : `${visible.length} student${visible.length === 1 ? '' : 's'} shown (Superadmin accounts excluded).`;
      hintEl.textContent = hasLoadedAdminUsers ? baseHint : `${baseHint} Syncing latest roster...`;
    }

    if (visible.length === 0) {
      container.innerHTML = '<div style="grid-column: 1/-1; padding: 14px; text-align: center; font-size: 12px; color: var(--text-muted);">No students found to select.</div>';
      window.syncBulkAssignAndMonitorButtons();
      return;
    }

    container.innerHTML = visible.map((u) => {
      const uid = String(u.UserID || u.userId || '');
      const checked = selectedBulkUserIds.has(uid);
      const curBatch = typeof getUserAssignedBatch === 'function' ? getUserAssignedBatch(uid, u.Batch || u.batch) : (u.Batch || 'RP-Trail');
      return `
        <label style="display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; border-radius: 7px; border: 1px solid ${checked ? 'var(--primary)' : 'var(--border)'}; background: ${checked ? 'rgba(37, 99, 235, 0.06)' : 'var(--background)'}; cursor: pointer; font-size: 11.5px; margin: 0;">
          <input type="checkbox" class="rp-bulk-assign-user-chk" value="${escapeHtml(uid)}" ${checked ? 'checked' : ''} onchange="window.toggleBulkAssignSingleUser('${escapeJsSingleQuoteArg(uid)}', this.checked)" style="margin-top: 2px;">
          <span style="min-width: 0; overflow: hidden;">
            <strong style="display: block; color: var(--secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(u.Name || uid)}</strong>
            <span style="font-size: 10.5px; color: var(--text-muted);">${escapeHtml(uid)} · ${escapeHtml(curBatch)}</span>
          </span>
        </label>
      `;
    }).join('');
    window.syncBulkAssignAndMonitorButtons();
  };

window.toggleAllBulkAssignUsers = function (selectVisible) {
    if (!selectVisible) {
      selectedBulkUserIds.clear();
      window.renderBulkAssignMultiUserChecklist();
      return;
    }
    document.querySelectorAll('.rp-bulk-assign-user-chk').forEach((chk) => {
      selectedBulkUserIds.add(String(chk.value));
    });
    window.renderBulkAssignMultiUserChecklist();
  };

window.executeBulkAssignSelectedUsers = async function () {
    const targetBatch = (document.getElementById('admin-bulk-assign-target-batch-select')?.value || '').trim();
    const applyValidity = Boolean(document.getElementById('admin-bulk-assign-apply-validity-chk')?.checked);
    const uids = Array.from(selectedBulkUserIds);

    if (!targetBatch) {
      safeNotify('Please select a Target Batch first.');
      return;
    }
    if (uids.length === 0) {
      safeNotify('Please check at least one student from the checklist first.');
      return;
    }

    const vMap = window.getBatchValidityMap();
    const batchExpiry = applyValidity ? (vMap[targetBatch] || '') : '';

    const keepFreeBatchOrdered = (arr) => {
      if (typeof ensureFreeBatchIncluded === 'function') return ensureFreeBatchIncluded(arr);
      const custom = Array.from(new Set((arr || []).map((b) => String(b || '').trim()).filter((b) => b && b.toLowerCase() !== 'general batch' && b.toLowerCase() !== 'free tier' && b.toLowerCase() !== 'rp-trail')));
      return [...custom, 'RP-Trail'];
    };

    if (typeof getUserBatchAssignmentsMap === 'function' && typeof saveUserBatchAssignmentsMap === 'function') {
      const bMap = getUserBatchAssignmentsMap();
      uids.forEach((uid) => {
        const cur = typeof parseBatchListValue === 'function' ? parseBatchListValue(bMap[uid]) : [];
        bMap[uid] = keepFreeBatchOrdered([targetBatch, ...cur]);
      });
      saveUserBatchAssignmentsMap(bMap);
    }

    const newlyAssignedForInvoice = [];
    if (typeof portalState.adminData !== 'undefined' && portalState.adminData && Array.isArray(portalState.adminData.users)) {
      portalState.adminData.users.forEach((u) => {
        const uid = String(u.UserID || u.userId || '');
        if (!uids.includes(uid)) return;
        const curList = String(u.Batch || u.batch || '').split(',').map((b) => b.trim()).filter(Boolean);
        const alreadyHas = curList.some(b => b.toLowerCase() === targetBatch.toLowerCase());
        const ordered = keepFreeBatchOrdered([targetBatch, ...curList]);
        u.Batch = ordered.join(', ');
        u.batch = u.Batch;
        if (batchExpiry) u.Validity = batchExpiry;
        if (!alreadyHas && targetBatch.toLowerCase() !== 'rp-trail') {
          newlyAssignedForInvoice.push({ userId: uid, name: u.Name || u.name || uid, validity: batchExpiry || u.Validity || '' });
        }
      });
    }

    let bulkRes = null;
    if (typeof apiCall === 'function') {
      bulkRes = await apiCall('bulkUpdateUserBatches', {
        batch: targetBatch,
        batchName: targetBatch,
        userIds: uids,
        validityDate: batchExpiry
      }, true);
    }

    const serverGeneratedInvoices = (bulkRes && Array.isArray(bulkRes.generatedInvoices)) ? bulkRes.generatedInvoices : [];
    if (serverGeneratedInvoices.length > 0) {
      serverGeneratedInvoices.forEach((inv) => {
        if (inv && inv.ReceiptNo) {
          if (typeof window.saveStoredManualZeroInvoice === 'function') window.saveStoredManualZeroInvoice(inv);
          portalState.adminData = portalState.adminData || {};
          if (!Array.isArray(portalState.adminData.feeLedger)) portalState.adminData.feeLedger = [];
          if (!portalState.adminData.feeLedger.some(r => String(r?.ReceiptNo || '') === String(inv.ReceiptNo))) {
            portalState.adminData.feeLedger.unshift(inv);
          }
          if (portalState.currentUser && String(portalState.currentUser.userId) === String(inv.UserID || '')) {
            portalState.globalData = portalState.globalData || {};
            if (!Array.isArray(portalState.globalData.userFeeReceipts)) portalState.globalData.userFeeReceipts = [];
            portalState.globalData.userFeeReceipts.unshift(inv);
          }
        }
      });
    } else {
      newlyAssignedForInvoice.forEach((nu) => {
        createManualBatchZeroInvoice(nu.userId, targetBatch, nu.name, nu.validity);
      });
    }

    selectedBulkUserIds.clear();
    const bulkTargetSel = document.getElementById('admin-bulk-assign-target-batch-select');
    const bulkSearchInp = document.getElementById('admin-bulk-assign-user-search');
    if (bulkTargetSel) bulkTargetSel.value = '';
    if (bulkSearchInp) bulkSearchInp.value = '';
    window.renderBulkAssignMultiUserChecklist();
    if (typeof populateAllBatchSelectDropdowns === 'function') populateAllBatchSelectDropdowns();
    if (typeof renderAdminUsers === 'function') renderAdminUsers();
    if (typeof window.renderAdminFeesManager === 'function') window.renderAdminFeesManager(true);
    safeNotify(`Assigned ${uids.length} selected user${uids.length === 1 ? '' : 's'} to "${targetBatch}"${batchExpiry ? ' (Valid until ' + batchExpiry + ')' : ''} & generated ₹0 manual invoices!`);
  };

function setAdminSystemHealthStatus(htmlMessage, tone = 'info') {
  const box = document.getElementById('admin-system-health-status');
  if (!box) return;
  const palettes = {
    success: { bg: 'rgba(16,185,129,0.1)', border: 'rgba(16,185,129,0.35)', color: '#047857' },
    error: { bg: 'rgba(239,68,68,0.1)', border: 'rgba(239,68,68,0.35)', color: '#b91c1c' },
    info: { bg: 'rgba(2,132,199,0.1)', border: 'rgba(2,132,199,0.35)', color: '#0369a1' }
  };
  const p = palettes[tone] || palettes.info;
  box.style.display = 'block';
  box.style.background = p.bg;
  box.style.border = `1px solid ${p.border}`;
  box.style.color = p.color;
  box.innerHTML = htmlMessage;
}

export async function runAdminCloudSpreadsheetBackup() {
  if (!_requireSuperadminAction('run cloud database backups')) return null;
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Creating Cloud Backup…', 'Copying master portal database safely to secure cloud storage');
  }
  try {
    const res = await apiCall('createSpreadsheetBackup', {}, false);
    if (res && res.success) {
      const safeName = escapeHtml(res.backupName || 'Portal Backup');
      const safeUrl = res.backupUrl ? rpSanitizeUrl(res.backupUrl) : '';
      const linkHtml = safeUrl
        ? ` <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline; font-weight:900; color:inherit;">Open Backup File</a>`
        : '';
      setAdminSystemHealthStatus(`✅ Cloud Backup created: <strong>${safeName}</strong>.${linkHtml}`, 'success');
      if (typeof showToast === 'function') showToast('✅ Cloud database backup created successfully!');
    } else {
      const msg = (res && res.message) || 'Could not create cloud backup.';
      setAdminSystemHealthStatus(`⚠️ ${escapeHtml(msg)}`, 'error');
      if (typeof showToast === 'function') showToast(msg, true);
    }
    return res;
  } catch (err) {
    const msg = 'Failed to create cloud backup.';
    setAdminSystemHealthStatus(`⚠️ ${msg}`, 'error');
    if (typeof showToast === 'function') showToast(msg, true);
    return null;
  } finally {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  }
}

export async function runAdminTestHistoryArchival() {
  if (!_requireSuperadminAction('archive old test history rows')) return null;
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Archiving Old Test History…', 'Moving test attempts older than 90 days to archive sheet');
  }
  try {
    const res = await apiCall('archiveOldTestHistoryRows', { daysThreshold: 90, olderThanDays: 90 }, false);
    if (res && res.success) {
      const msg = res.message || `Archived ${res.archivedCount || 0} old test history records.`;
      setAdminSystemHealthStatus(`✅ ${escapeHtml(msg)}`, 'success');
      if (typeof showToast === 'function') showToast(`✅ ${msg}`);
    } else {
      const msg = (res && res.message) || 'Could not archive old test history.';
      setAdminSystemHealthStatus(`⚠️ ${escapeHtml(msg)}`, 'error');
      if (typeof showToast === 'function') showToast(msg, true);
    }
    return res;
  } catch (err) {
    setAdminSystemHealthStatus('⚠️ Failed to archive test history rows.', 'error');
    if (typeof showToast === 'function') showToast('Failed to archive test history rows.', true);
    return null;
  } finally {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  }
}

export async function runAdminActivityLogArchival() {
  if (!_requireSuperadminAction('archive old activity logs')) return null;
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Archiving Activity Logs…', 'Compacting old portal activity logs into monthly archive');
  }
  try {
    const res = await apiCall('archiveOldActivityLogs', { retentionDays: 90, keepRecentDays: 90 }, false);
    if (res && res.success) {
      const msg = res.message || `Archived ${res.archivedCount || 0} old activity log rows.`;
      setAdminSystemHealthStatus(`✅ ${escapeHtml(msg)}`, 'success');
      if (typeof showToast === 'function') showToast(`✅ ${msg}`);
    } else {
      const msg = (res && res.message) || 'Could not archive activity logs.';
      setAdminSystemHealthStatus(`⚠️ ${escapeHtml(msg)}`, 'error');
      if (typeof showToast === 'function') showToast(msg, true);
    }
    return res;
  } catch (err) {
    setAdminSystemHealthStatus('⚠️ Failed to archive activity logs.', 'error');
    if (typeof showToast === 'function') showToast('Failed to archive activity logs.', true);
    return null;
  } finally {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  }
}

export function toggleSystemAutomationManualDatetimeUI(task) {
  const sel = document.getElementById(`auto-freq-${task}`);
  const wrap = document.getElementById(`auto-manual-dt-wrap-${task}`);
  const dateEl = document.getElementById(`auto-manual-date-${task}`);
  const timeEl = document.getElementById(`auto-manual-time-${task}`);
  if (!sel || !wrap) return;
  const isManual = String(sel.value || '') === 'manual_datetime';
  wrap.style.display = isManual ? 'flex' : 'none';
  if (isManual) {
    if (dateEl && !dateEl.value) {
      const now = new Date();
      dateEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    if (timeEl && !timeEl.value) {
      const soon = new Date(Date.now() + 15 * 60000);
      timeEl.value = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
    }
  }
}
window.toggleSystemAutomationManualDatetimeUI = toggleSystemAutomationManualDatetimeUI;

function renderAdminAutomationBadges(automations) {
  if (!automations || typeof automations !== 'object') return;
  const freqLabels = {
    off: 'Auto: OFF',
    weekly: 'Auto: Weekly',
    monthly: 'Auto: Monthly',
    every_15m: 'Auto: Every 15m',
    every_30m: 'Auto: Every 30m',
    manual_datetime: 'Manual Scheduled'
  };
  ['cloudBackup', 'testHistoryArchival', 'activityLogArchival', 'liveTestReminders'].forEach((task) => {
    const cfg = automations[task] || { enabled: false, frequency: 'off', manualDateTime: '', lastRunAt: '' };
    const isOn = Boolean((cfg.enabled || cfg.savedInSheets) && cfg.frequency && cfg.frequency !== 'off');
    const isTriggerPending = Boolean(isOn && cfg.triggerActive === false);
    const badge = document.getElementById(`auto-status-${task}`);
    const lastRunEl = document.getElementById(`auto-lastrun-${task}`);
    const sel = document.getElementById(`auto-freq-${task}`);
    const dateEl = document.getElementById(`auto-manual-date-${task}`);
    const timeEl = document.getElementById(`auto-manual-time-${task}`);

    if (badge) {
      let badgeTxt = isOn ? (freqLabels[cfg.frequency] || 'Auto: ON') : 'Auto: OFF';
      if (isOn && cfg.frequency === 'manual_datetime' && cfg.manualDateTime) {
        const d = new Date(String(cfg.manualDateTime));
        if (!isNaN(d.getTime())) {
          badgeTxt = `Run: ${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
        }
      }
      if (isTriggerPending) badgeTxt += ' (Saved)';
      badge.textContent = badgeTxt;
      badge.style.background = isOn
        ? (isTriggerPending ? 'rgba(245,158,11,0.16)' : 'rgba(16,185,129,0.16)')
        : 'rgba(148,163,184,0.18)';
      badge.style.color = isOn
        ? (isTriggerPending ? '#b45309' : '#047857')
        : 'var(--text-muted)';
    }
    if (lastRunEl) {
      let lastTxt = 'Last run: Not yet';
      if (cfg.lastRunAt) {
        const ld = new Date(String(cfg.lastRunAt));
        lastTxt = !isNaN(ld.getTime())
          ? `Last run: ${ld.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ${ld.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
          : `Last run: ${String(cfg.lastRunAt).slice(0, 16).replace('T', ' ')}`;
      }
      let nextTxt = 'Next scheduled run: Not scheduled';
      if (isOn) {
        if (cfg.nextRunAt) {
          const nd = new Date(String(cfg.nextRunAt));
          nextTxt = !isNaN(nd.getTime())
            ? `Next scheduled run: ${nd.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ${nd.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
            : `Next scheduled run: ${String(cfg.nextRunAt).slice(0, 16).replace('T', ' ')}`;
        } else if (cfg.frequency === 'manual_datetime' && cfg.manualDateTime) {
          const md = new Date(String(cfg.manualDateTime));
          nextTxt = !isNaN(md.getTime())
            ? `Next scheduled run: ${md.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ${md.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
            : `Next scheduled run: ${String(cfg.manualDateTime).replace('T', ' ')}`;
        } else if (cfg.frequency === 'weekly') {
          nextTxt = 'Next scheduled run: Within 7 days';
        } else if (cfg.frequency === 'monthly') {
          nextTxt = 'Next scheduled run: Next monthly cycle';
        } else if (cfg.frequency === 'every_15m') {
          nextTxt = 'Next scheduled run: Within 15 min';
        } else if (cfg.frequency === 'every_30m') {
          nextTxt = 'Next scheduled run: Within 30 min';
        }
      }
      lastRunEl.textContent = `${lastTxt} · ${nextTxt}`;
    }
    if (sel) {
      sel.value = isOn ? (cfg.frequency || 'monthly') : 'off';
    }
    if (cfg.manualDateTime && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(cfg.manualDateTime))) {
      const [dPart, tPart] = String(cfg.manualDateTime).split('T');
      if (dateEl) dateEl.value = dPart;
      if (timeEl) timeEl.value = (tPart || '').slice(0, 5);
    }
    toggleSystemAutomationManualDatetimeUI(task);
  });
}

let _lastAutomationStatusFetchAtMs = 0;
let _cachedSystemAutomationMap = null;

export async function loadAdminSystemAutomationStatus(silent = false) {
  if (silent && _lastAutomationStatusFetchAtMs > 0 && (Date.now() - _lastAutomationStatusFetchAtMs) < 60000) {
    if (_cachedSystemAutomationMap) {
      renderAdminAutomationBadges(_cachedSystemAutomationMap);
    }
    return null;
  }
  if (!silent && typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Checking Auto-Schedule Status…', 'Reading active automated schedules');
  }
  try {
    const res = await apiCall('getSystemAutomationStatus', {}, Boolean(silent));
    if (res && res.automations) {
      _lastAutomationStatusFetchAtMs = Date.now();
      _cachedSystemAutomationMap = res.automations;
      renderAdminAutomationBadges(res.automations);
      if (res.triggerWarning) {
        setAdminSystemHealthStatus(`ℹ️ Schedules loaded from cloud. ${escapeHtml(res.triggerWarning)}`, 'info');
      } else if (!silent && res.success) {
        setAdminSystemHealthStatus('✅ Synced live Auto-Schedule status from server.', 'info');
      }
    } else if (!silent) {
      setAdminSystemHealthStatus(`⚠️ ${escapeHtml((res && res.message) || 'Could not load auto-schedule status.')}`, 'error');
    }
    return res;
  } catch (_err) {
    if (!silent) setAdminSystemHealthStatus('⚠️ Failed to check auto-schedule status.', 'error');
    return null;
  } finally {
    if (!silent && typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  }
}

export async function saveAdminSystemAutomationSelect(task) {
  if (!_requireSuperadminAction('update auto-schedule triggers')) return null;
  return rpWithActionLock(`adm_sys_auto_${task}`, null, async () => {
  const sel = document.getElementById(`auto-freq-${task}`);
  const frequency = sel ? String(sel.value || 'off') : 'off';
  const enabled = frequency !== 'off';
  let manualDateTime = '';
  let manualDateTimeIso = '';
  if (frequency === 'manual_datetime') {
    const dVal = document.getElementById(`auto-manual-date-${task}`)?.value?.trim() || '';
    const tVal = document.getElementById(`auto-manual-time-${task}`)?.value?.trim() || '';
    if (!dVal || !tVal) {
      showToast('⚠️ Please choose both Date and Time for manual scheduling.', 'error');
      return null;
    }
    manualDateTime = `${dVal}T${tVal}`;
    const parsedDt = new Date(manualDateTime);
    if (isNaN(parsedDt.getTime()) || parsedDt.getTime() <= Date.now() + 30000) {
      showToast('⚠️ Please choose a future Date & Time (at least 1 minute ahead).', 'error');
      return null;
    }
    manualDateTimeIso = parsedDt.toISOString();
  }
  if (typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader('Updating Auto-Schedule…', enabled ? 'Saving & installing automatic schedule' : 'Disabling automatic schedule');
  }
  try {
    const res = await apiCall('configureSystemAutomationTriggers', { task, enabled, frequency, manualDateTime, manualDateTimeIso }, false);
    if (res && res.automations) renderAdminAutomationBadges(res.automations);
    if (res && res.success) {
      const msg = res.message || 'Auto-schedule updated successfully.';
      setAdminSystemHealthStatus(res.triggerWarning ? `ℹ️ ${escapeHtml(msg)}` : `✅ ${escapeHtml(msg)}`, res.triggerWarning ? 'info' : 'success');
      if (typeof showToast === 'function') showToast(`${res.triggerWarning ? 'ℹ️' : '✅'} ${msg}`);
    } else {
      const msg = (res && res.message) || 'Could not update auto-schedule.';
      setAdminSystemHealthStatus(`⚠️ ${escapeHtml(msg)}`, 'error');
      if (typeof showToast === 'function') showToast(msg, true);
    }
    return res;
  } catch (_err) {
    setAdminSystemHealthStatus('⚠️ Failed to update auto-schedule.', 'error');
    if (typeof showToast === 'function') showToast('Failed to update auto-schedule.', true);
    return null;
  } finally {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
  }
  });
}

export function toggleInstructorBannerExpand(btnEl) {
  const banner = btnEl?.closest('.rp-instructor-banner');
  const msgEl = banner ? banner.querySelector('.rp-instructor-banner-msg') : document.getElementById('rp-instructor-banner-msg-text');
  if (!msgEl) return;
  const isNowExpanded = !msgEl.classList.toggle('is-clamped');
  if (btnEl) {
    btnEl.innerHTML = isNowExpanded
      ? 'Show Less <i class="fa-solid fa-chevron-up"></i>'
      : 'Read More <i class="fa-solid fa-chevron-down"></i>';
  }
}
window.toggleInstructorBannerExpand = toggleInstructorBannerExpand;

// ============================================================================
// ONLINE TEAM GOVERNANCE & COPY-CHECK QUEUE UI HANDLERS
// ============================================================================
function renderTeamCopyRubricChips() {
  const container = document.getElementById('team-copy-rubric-chips');
  if (!container || container.dataset.rendered === '1') return;
  container.dataset.rendered = '1';
  container.innerHTML = COPY_CHECK_RUBRIC_TAGS.map(tag => (
    `<button type="button" class="btn btn-secondary btn-sm" style="font-size:11px; padding:3px 8px;" data-rubric-remark="${escapeHtml(tag.remark)}">${escapeHtml(tag.label)}</button>`
  )).join('');
  container.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('button[data-rubric-remark]') : null;
    if (!btn) return;
    const remark = btn.getAttribute('data-rubric-remark') || '';
    if (!remark) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(remark)
        .then(() => showToast('Copied rubric remark to clipboard.'))
        .catch(() => showToast(`Remark: ${remark}`));
    } else {
      showToast(`Remark: ${remark}`);
    }
  });
}

onDomReady(renderTeamCopyRubricChips);
window.renderTeamCopyRubricChips = renderTeamCopyRubricChips;

export function openStaffTrashBinShortcut() {
  if (typeof window.switchAdminTab === 'function') window.switchAdminTab('power-suite', null);
  setTimeout(() => {
    if (typeof window.asJumpToSuiteTool === 'function') {
      window.asJumpToSuiteTool('helpdesk-safety', 'Soft-Delete Trash Bin');
    } else if (typeof window.renderAdminPowerSuite === 'function') {
      window.renderAdminPowerSuite('helpdesk-safety');
    }
    if (typeof window.asRefreshPowerSuiteCloudSync === 'function') {
      window.asRefreshPowerSuiteCloudSync();
    }
  }, 150);
}
window.openStaffTrashBinShortcut = openStaffTrashBinShortcut;

export async function checkTeamConfidentialityPledgeUI() {
  const el = document.getElementById('team-pledge-status-text');
  if (el) el.textContent = 'Checking pledge status…';
  try {
    const res = await apiCall('getStaffConfidentialityPledge', {}, false);
    if (!el) return;
    if (res && res.success && res.accepted && res.record) {
      el.innerHTML = `<strong style="color:#059669;">Accepted (v${escapeHtml(res.currentVersion || '2026.1')})</strong> on ${escapeHtml(String(res.record.acceptedAt || '').slice(0, 10))}.`;
    } else if (res && res.success) {
      el.innerHTML = `<strong style="color:#d97706;">Pending signature (v${escapeHtml(res.currentVersion || '2026.1')})</strong> · Click Accept Pledge.`;
    } else {
      el.textContent = (res && res.message) || 'Could not load pledge status.';
    }
  } catch (_err) {
    if (el) el.textContent = 'Could not check pledge status right now.';
  }
}
window.checkTeamConfidentialityPledgeUI = checkTeamConfidentialityPledgeUI;

export async function acceptTeamConfidentialityPledgeUI() {
  const el = document.getElementById('team-pledge-status-text');
  const actorName = portalState.currentUser?.name || portalState.currentUser?.Name || '';
  try {
    const res = await apiCall('acceptStaffConfidentialityPledge', { actorName }, false);
    if (res && res.success) {
      if (el) el.innerHTML = `<strong style="color:#059669;">Accepted (v${escapeHtml(res.currentVersion || '2026.1')})</strong> · Thank you.`;
      showToast('Confidentiality pledge recorded.');
    } else {
      showToast((res && res.message) || 'Could not record pledge.', true);
    }
  } catch (_err) {
    showToast('Network error while recording pledge.', true);
  }
}
window.acceptTeamConfidentialityPledgeUI = acceptTeamConfidentialityPledgeUI;

export function checkTeamMediaLinkUI() {
  const inp = document.getElementById('team-link-sanity-input');
  const out = document.getElementById('team-link-sanity-result');
  if (!inp || !out) return;
  const check = validateOnlineMediaLinkBasic(inp.value);
  if (!check.valid) {
    out.innerHTML = `<span style="color:#dc2626; font-weight:700;">${escapeHtml(check.warning)}</span>`;
  } else if (check.warning) {
    out.innerHTML = `<span style="color:#d97706; font-weight:700;">Valid (${escapeHtml(check.hostKind.toUpperCase())}) · ${escapeHtml(check.warning)}</span>`;
  } else {
    out.innerHTML = `<span style="color:#059669; font-weight:700;">Valid ${escapeHtml(check.hostKind.toUpperCase())} link — ready to publish.</span>`;
  }
}
window.checkTeamMediaLinkUI = checkTeamMediaLinkUI;

export async function claimCopyForReviewUI() {
  const padId = String(document.getElementById('team-copy-claim-padid')?.value || '').trim();
  const statusEl = document.getElementById('team-copy-claim-status');
  if (!padId) {
    showToast('Enter a Pad ID to lock for review.', true);
    return;
  }
  const actorName = portalState.currentUser?.name || portalState.currentUser?.Name || '';
  try {
    const res = await apiCall('claimCopyForReview', { padId, actorName }, false);
    if (statusEl) statusEl.textContent = (res && res.message) || '';
    showToast((res && res.message) || 'Updated lock status.', !(res && res.success));
  } catch (_err) {
    showToast('Could not lock copy right now.', true);
  }
}
window.claimCopyForReviewUI = claimCopyForReviewUI;

export async function releaseCopyReviewClaimUI() {
  const padId = String(document.getElementById('team-copy-claim-padid')?.value || '').trim();
  const statusEl = document.getElementById('team-copy-claim-status');
  if (!padId) {
    showToast('Enter a Pad ID to release.', true);
    return;
  }
  try {
    const res = await apiCall('releaseCopyReviewClaim', { padId }, false);
    if (statusEl) statusEl.textContent = (res && res.message) || '';
    showToast((res && res.message) || 'Lock released.', !(res && res.success));
  } catch (_err) {
    showToast('Could not release copy lock right now.', true);
  }
}
window.releaseCopyReviewClaimUI = releaseCopyReviewClaimUI;

export async function loadTeamAccountabilityUI() {
  const tableEl = document.getElementById('team-accountability-table');
  if (!tableEl) return;
  tableEl.textContent = 'Loading 30-day team accountability…';
  try {
    const res = await apiCall('getTeamAccountabilitySummary', { windowDays: 30 }, false);
    if (!res || !res.success) {
      tableEl.innerHTML = `<span style="color:#d97706;">${escapeHtml((res && res.message) || 'Owner access required to view accountability report.')}</span>`;
      return;
    }
    const rows = Array.isArray(res.rows) ? res.rows : [];
    if (rows.length === 0) {
      tableEl.textContent = 'No uploads or checked copies recorded in the last 30 days.';
      return;
    }
    tableEl.innerHTML = `<table style="width:100%; border-collapse:collapse; font-size:11.5px;">
      <thead><tr style="text-align:left; border-bottom:1px solid var(--border);">
        <th style="padding:5px 6px;">Team Member</th>
        <th style="padding:5px 6px;">Uploads</th>
        <th style="padding:5px 6px;">Copies Checked</th>
        <th style="padding:5px 6px;">Pledge</th>
      </tr></thead>
      <tbody>${rows.map(r => `<tr style="border-bottom:1px solid var(--border);">
        <td style="padding:5px 6px; font-weight:700;">${escapeHtml(r.actorName || r.actorId)}</td>
        <td style="padding:5px 6px;">${Number(r.uploadsCount || 0)}</td>
        <td style="padding:5px 6px;">${Number(r.copiesCheckedCount || 0)}</td>
        <td style="padding:5px 6px; color:${r.pledgeAccepted ? '#059669' : '#d97706'}; font-weight:700;">${r.pledgeAccepted ? 'Signed' : 'Pending'}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch (_err) {
    tableEl.textContent = 'Failed to load accountability summary.';
  }
}
window.loadTeamAccountabilityUI = loadTeamAccountabilityUI;
