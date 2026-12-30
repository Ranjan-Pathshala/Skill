// @ts-nocheck
/**
 * RP Skill Portal — Core API Client, Caching, Offline Retry Queues, Streaming & Rule Pinning
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { onDomReady, yieldToMainFrame } from '../core/domReady.ts';
import { _activeStreamTokens, carouselAutoTimers, getOrCreateStreamFooterEl, getUserCustomPreferences, isUserEmailAlreadyVerified, navigateTo, pruneExpiredNotifications24h, pushPortalNotification, pushPortalNotificationsBatch, renderAuthView, saveMaintenanceConfigToStorage, switchAuthTab, updateNavTabsMaintenanceBadges } from './authAndNavigation.js';
import { ensureFreeBatchIncluded, getBatchMonitorsMap, getUserBatchAssignmentsMap, mergeBatchMonitorsMaps, parseBatchListValue, populateUploadCbtEvalRulesDropdown, renderAdminLogs, renderAdminMaterialsTable, renderAdminPerformanceDashboard, safeNotify, saveBatchMonitorsMap, saveInstituteBatchesList, saveUserBatchAssignmentsMap } from './adminPanel.js';
import { initLearningTypingTutor, renderVideoCourseView, toggleKeystrokeLatencyHeatmap } from './videoAndTutor.js';
import { renderCbtTestCatalog, updateCbtRevisionCountsUI } from './cbtArena.js';
import { getDateSpecificBannersMap, getWatermarkText, refreshVisibleDataLoadFooters, renderDashboardFreeTierNotice, renderDashboardUI, renderHelpAdminContacts, renderPitmanSubtabs, renderPromoBanner, renderSubtabs, saveDashboardCustomBannerConfig, saveDateSpecificBannersMap, setupAuthenticatedUI, syncProfileTabUI } from './dashboardAndProfile.js';
import { classifyAndConvertVoiceMediaUrl, deleteEvaluationRuleByKey, populateLiveTestMaterialOptions, renderAdminEvaluationRulesTable, saveScheduledLiveTestsList } from './mediaAndDictation.js';
import { buildAlphabetBar, initTypingTestWizard, mergeHistoryTranscriptsPreservingCache, populateWordsCategoryDropdown, renderMaterialsList, renderPitmanList, renderTestHistoryTable, renderWords } from './typingAndEvaluation.js';
import { DEFAULT_APPS_SCRIPT_URL, isKnownStaticHost, resolveStandaloneBackendUrl } from '../core/config.ts';
import {
  clearPortalUserStorage,
  hasActivePortalSession,
  hydratePortalUserFromStorage,
  persistPortalUser,
} from '../core/sessionStoragePolicy.ts';
import { escapeHtml, formatAlertTitleCase, normalizeMediaClipTimeValue } from '../utils/formatting.ts';
import { normalizePunctRuleMode } from '../utils/evaluationEngine.ts';
import { resolveAuthoritativeFooterStats } from '../utils/portalStats.ts';
import { resolveInitialPortalTab } from '../utils/performanceHelpers.ts';
import {
  buildCompactMaterialSignature,
  canReuseInFlightReadEntry,
  clearAllMemoizedJsonStorage,
  computeApiTimeoutBudget,
  computeLoaderWatchdogConfig,
  sanitizeFastCacheValue,
  sanitizeMaterialForStorage,
  shouldMarkGasProxyUnavailable,
  shouldNotifyNewBuildId,
  shouldRetryFailedApiRequest,
  shouldShowBackendHealthBanner
} from '../utils/loadingStability.ts';
import { clearAllMaterialBytesCache } from '../utils/materialCache.ts';
import { computeBusyRetryWithJitterMs, computeLiveSubmitJitterMs } from '../utils/offlineDraftQueue.ts';
if (typeof window !== 'undefined') window.formatAlertTitleCase = formatAlertTitleCase;

const _rpDebouncedActionTimers = new Map();
export function debouncePortalAction(key, fn, delayMs = 140) {
  if (typeof fn !== 'function') return;
  const cleanKey = String(key || 'default');
  const prev = _rpDebouncedActionTimers.get(cleanKey);
  if (prev) clearTimeout(prev);
  const timerId = setTimeout(() => {
    _rpDebouncedActionTimers.delete(cleanKey);
    try { fn(); } catch (_err) {}
  }, Math.max(0, Number(delayMs) || 0));
  _rpDebouncedActionTimers.set(cleanKey, timerId);
}
if (typeof window !== 'undefined') {
  window.debouncePortalAction = debouncePortalAction;
  window.debounceAdminAction = debouncePortalAction;
}

const _rpInFlightActionLocks = new Map();

function _resolveLockButtonElement(btnOrEvent) {
  if (typeof document === 'undefined') return null;
  try {
    if (!btnOrEvent) {
      const ae = document.activeElement;
      if (ae && typeof ae.closest === 'function') {
        const b = ae.closest('button, input[type="submit"], [role="button"]');
        if (b && !b.hasAttribute('data-allow-rapid')) return b;
      }
      return null;
    }
    if (typeof btnOrEvent === 'string') {
      const byId = document.getElementById(btnOrEvent) || document.querySelector(btnOrEvent);
      return byId || null;
    }
    if (btnOrEvent instanceof Element) return btnOrEvent;
    const target = btnOrEvent.currentTarget || btnOrEvent.target;
    if (target && typeof target.closest === 'function') {
      return target.closest('button, input[type="submit"], [role="button"]') || null;
    }
  } catch (_err) {}
  return null;
}

export async function rpWithActionLock(lockKey, btnOrEvent, fn) {
  let actionFn = fn;
  let btnArg = btnOrEvent;
  if (typeof btnOrEvent === 'function' && fn === undefined) {
    actionFn = btnOrEvent;
    btnArg = null;
  }
  if (typeof actionFn !== 'function') return undefined;
  const cleanKey = String(lockKey || 'portal_action').trim() || 'portal_action';
  if (_rpInFlightActionLocks.has(cleanKey)) {
    return undefined;
  }
  const btnEl = _resolveLockButtonElement(btnArg);
  const wasAlreadyDisabled = Boolean(btnEl && 'disabled' in btnEl && btnEl.disabled);
  const taskPromise = (async () => {
    try {
      if (btnEl) {
        if ('disabled' in btnEl && !wasAlreadyDisabled) {
          btnEl.disabled = true;
          btnEl.dataset.rpActionLockOwned = '1';
        }
        btnEl.setAttribute('aria-busy', 'true');
      }
      return await actionFn();
    } finally {
      _rpInFlightActionLocks.delete(cleanKey);
      if (btnEl) {
        btnEl.removeAttribute('aria-busy');
        if (btnEl.dataset && btnEl.dataset.rpActionLockOwned === '1') {
          delete btnEl.dataset.rpActionLockOwned;
          if ('disabled' in btnEl) btnEl.disabled = false;
        }
      }
    }
  })();
  _rpInFlightActionLocks.set(cleanKey, taskPromise);
  return taskPromise;
}

if (typeof window !== 'undefined') {
  window.rpWithActionLock = rpWithActionLock;
  if (typeof document !== 'undefined' && !window.__rpGlobalDoubleClickGuardInstalled) {
    window.__rpGlobalDoubleClickGuardInstalled = true;
    const MUTATION_ACTION_RE = /\b(?:save|submit|delete|remove|send|upload|verify|approve|reject|publish|create|vote|dispatch|confirm|purge|request|clearAll|clearMastered|addSubtab|updateBanner|updateMaintenance|applyFee|placeOrder)[A-Za-z0-9_$]*\s*\(/i;
    const EXEMPT_RAPID_RE = /\b(?:Prev|Next|Page|Zoom|FontSize|Scroll|Toggle|Switch|Filter|Rewind|Seek|Close|Cancel|Play|Pause|ClearResponse|MarkForReview|adjustTest|adjustPdf|navigateEmbedded|navigatePrev|navigateNext)\b/i;
    document.addEventListener('click', (ev) => {
      try {
        const target = ev && ev.target;
        const btn = target && typeof target.closest === 'function'
          ? target.closest('button, input[type="submit"]')
          : null;
        if (!btn || btn.disabled || btn.hasAttribute('data-allow-rapid')) return;
        const onclickStr = String(btn.getAttribute('onclick') || '');
        const isSubmitBtn = String(btn.type || '').toLowerCase() === 'submit';
        const isExplicitLock = btn.hasAttribute('data-action-lock');
        const isMutating = isExplicitLock || isSubmitBtn || (MUTATION_ACTION_RE.test(onclickStr) && !EXEMPT_RAPID_RE.test(onclickStr));
        if (!isMutating) return;
        if (btn.getAttribute('aria-busy') === 'true') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          return;
        }
        const now = Date.now();
        const lockUntil = Number(btn.dataset?.rpClickLockUntil || 0);
        if (lockUntil > now) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          return;
        }
        if (btn.dataset) {
          btn.dataset.rpClickLockUntil = String(now + 550);
        }
      } catch (_guardErr) {}
    }, true);

    document.addEventListener('submit', (ev) => {
      try {
        const form = ev && ev.target;
        if (!form || !form.dataset) return;
        const now = Date.now();
        const lockUntil = Number(form.dataset.rpSubmitLockUntil || 0);
        if (lockUntil > now) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          return;
        }
        form.dataset.rpSubmitLockUntil = String(now + 650);
      } catch (_fErr) {}
    }, true);
  }
}

export const READ_ONLY_ACTIONS = {
  'getDashboardData': true,
  'getPublicStats': true,
  'getMaterials': true,
  'getFeedbackHistory': true,
  'getAdminData': true,
  'getTestHistory': true,
  'getUserHistory': true,
  'getTestHistoryDetail': true,
  'getEvaluationRules': true,
  'getBatchGroupMessages': true,
  'getHelpContacts': true,
  'getDailyGoalProgress': true,
  'getFeeConfig': true,
  'getFeeLedger': true,
  'getStreamRecord': true,
  'getOutlineRequests': true,
  'getWordOutlineRequests': true,
  'getActivityArchivalStatus': true,
  'getDriveFileBase64': true,
  'getVideoCourses': true,
  'getLiveTests': true,
  'getBatchLeaderboard': true,
  'validateFeeCoupon': true,
  'verifySessionToken': true,
  'getFreeHostHealthAndQuota': true,
  'getAdminLiveTestRanks': true,
  'getShorthandPads': true,
  'getShorthandPadAnnotations': true,
  'getFeeInstallmentLedger': true,
  'getBooks': true,
  'getBookCoupons': true,
  'validateBookCoupon': true,
  'getBookOrders': true,
  'getBookReviews': true,
  'getWeeklyErrorTrend': true,
  'getLiveTestReminders': true,
  'getStaffAttendanceLogs': true,
  'getSharedHolidays': true,
  'getServerTrashBin': true,
  'getSharedQuickReplies': true,
  'getLiveClasses': true,
  'getAdminSuitePrefs': true,
  'getStaffSecuritySettings': true,
  'getSystemAutomationStatus': true,
  'getSheetHealthStats': true,
  'getPeriodicEmailSettings': true,
  'getShiftHandoverNotes': true,
  'getEmailQueueStatus': true,
  'getStudentFxPrefs': true
};

export const NON_CACHEABLE_READ_ACTIONS = {
  'getStreamRecord': true,
  'getDriveFileBase64': true,
  'logActivity': true,
  'verifySessionToken': true,
  'getBatchGroupMessages': true,
  'validateFeeCoupon': true,
  'validateBookCoupon': true
};

export const AUTH_NON_RETRY_ACTIONS = {
  'signup': true,
  'login': true,
  'verifyMfaOtp': true,
  'sendMfaOtp': true,
  'forgetPassword': true,
  'updateProfile': true
};

export const _inFlightReadRequests = new Map();
export const _inFlightWriteRequests = new Map();
export const _shortReadCache = new Map();
let _shortReadCacheGen = 0;
export const SHORT_READ_CACHE_TTL_MS = 120000;
export const SHORT_READ_CACHE_SWR_MS = 600000;
export const SWR_READ_ACTIONS = {
  getPublicStats: true,
  getEvaluationRules: true,
  getFeeConfig: true,
  getHelpContacts: true,
  getBooks: true,
  getBookCoupons: true,
  getBookReviews: true,
  getVideoCourses: true,
  getLiveTests: true,
  getLiveClasses: true,
  getAdminSuitePrefs: true,
  getStaffSecuritySettings: true,
  getFreeHostHealthAndQuota: true,
  getSystemAutomationStatus: true,
  getActivityArchivalStatus: true,
  getSheetHealthStats: true,
  getPeriodicEmailSettings: true,
  getShiftHandoverNotes: true,
  getStaffAttendanceLogs: true,
  getSharedHolidays: true,
  getServerTrashBin: true,
  getSharedQuickReplies: true
};

export const QUEUEABLE_WRITE_ACTIONS = {
  'uploadMaterial': true,
  'updateMaterial': true,
  'bulkUpdateMaterials': true,
  'deleteMaterial': true,
  'bulkDeleteMaterials': true,
  'purgeExpiredMaterials': true,
  'saveContentAutoDeletePolicy': true,
  'adminUpdateUserDetails': true,
  'saveFeeConfig': true,
  'submitStudentFeePayment': true,
  'verifyFeePayment': true,
  'updateMemberAccessScope': true,
  'replyWordOutlineRequest': true,
  'resolveOutlineRequest': true,
  'saveTestHistory': true,
  'saveEvaluationRules': true,
  'saveDailyGoalProgress': true,
  'saveBatchGroupMessage': true,
  'replyBatchGroupMessage': true,
  'deleteBatchGroupMessage': true,
  'appointBatchMonitor': true,
  'updateUserRoleStatus': true,
  'updateUserBatch': true,
  'saveBook': true,
  'saveBookCoupons': true,
  'deleteBook': true,
  'submitBookOrder': true,
  'updateBookOrderStatus': true,
  'bulkUpdateUserBatches': true,
  'manageSubtab': true,
  'updateBannerSettings': true,
  'updateDashboardCustomBanner': true,
  'updateDateSpecificBanners': true,
  'saveScheduledLiveTests': true,
  'saveInstituteBatches': true,
  'renameInstituteBatch': true,
  'toggleBatchEnrollment': true,
  'updateMaintenanceSettings': true,
  'submitFeedback': true,
  'adminReplyFeedback': true,
  'syncUserCloudState': true,
  'acceptStaffConfidentialityPledge': true,
  'claimCopyForReview': true,
  'releaseCopyReviewClaim': true
};


if (typeof window !== 'undefined') {
  window.persistPortalUser = persistPortalUser;
  window.clearPortalUserStorage = clearPortalUserStorage;
  window.hasActivePortalSession = hasActivePortalSession;
}

try {
  const savedUser = hydratePortalUserFromStorage();
  if (savedUser) {
    portalState.currentUser = savedUser;
  }
} catch (e) {
  clearPortalUserStorage();
}

export const HISTORY_PER_PAGE = 30;

portalState.currentHistoryPage = 1;

export const ADMIN_FEEDBACK_PER_PAGE = 30;

portalState.currentAdminFeedbackPage = 1;

export const ADMIN_LEADERBOARD_PER_PAGE = 30;

portalState.currentAdminLeaderboardPage = 1;

export const ADMIN_USERS_PER_PAGE = 30;

portalState.currentAdminUserPage = 1;

try {
  const savedRulesRaw = localStorage.getItem('steno_all_eval_rules') || localStorage.getItem('rp_eval_rules_cache_v1');
  if (savedRulesRaw && savedRulesRaw !== 'undefined') {
    const parsedRules = JSON.parse(savedRulesRaw);
    if (parsedRules && typeof parsedRules === 'object' && !Array.isArray(parsedRules)) {
      portalState.allEvaluationRules = parsedRules;
      window.allEvaluationRules = portalState.allEvaluationRules;
    }
  }
} catch (e) {
  try { localStorage.removeItem('steno_all_eval_rules'); } catch (_e) {}
  try { localStorage.removeItem('rp_eval_rules_cache_v1'); } catch (_e2) {}
  portalState.allEvaluationRules = {};
}

export let announcementPage = 1;

portalState.logsPage = 1;

portalState.selectedAlphabet = 'ALL';

portalState.selectedCategoryFilter = 'ALL';

portalState.testPhotoZoom = 1;

portalState.currentSubtabFilter = { pdf: 'ALL', audio: 'ALL', pitman: 'ALL', typingtest: 'ALL', videocourse: 'ALL', cbttest: 'ALL' };

portalState.testBackspaces = 0;

portalState.testStartTime = 0;

portalState.currentExamName = '';

portalState.testDurationMinutes = 5;

portalState.testTimerInterval = null;

portalState.currentReferenceText = '';

portalState.activeTestSubtabKey = 'default';

portalState.isTestPaused = false;

portalState.secondsRemainingGlobal = 0;

portalState.isTypingTimerStarted = false;

portalState.selectedTypingMedium = null;

portalState.selectedTypingExam = null;

portalState.selectedTypingDate = null;

portalState.selectedTypingPassage = null;

portalState.currentTypingPassagesCache = [];

export const SITE_NAME = 'RP Skill';

export const DEFAULT_LOGO_DRIVE_ID = '1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_';

export const DEFAULT_LOGO_CDN_URL = `https://lh3.googleusercontent.com/d/${DEFAULT_LOGO_DRIVE_ID}=s512`;

export const DEFAULT_LOGO_URL = './logo.png';

export const FAST_CACHE_KEY = 'steno_fast_cache_v3';

function extractAnyDriveFileId(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m = s.match(/[?&]driveId=([a-zA-Z0-9_-]{10,120})/) || s.match(/\/d\/([a-zA-Z0-9_-]{10,120})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
  return (m && m[1]) ? m[1] : '';
}

window.rpHandleImageError = function(imgEl, allowLogoFallback = true) {
  if (!imgEl || imgEl.tagName !== 'IMG') return;
  const stage = parseInt(imgEl.dataset.rpImgStage || '0', 10) || 0;
  const currentSrc = String(imgEl.getAttribute('src') || imgEl.src || '').trim();
  const origSrc = imgEl.dataset.rpOrigSrc || currentSrc;
  if (!imgEl.dataset.rpOrigSrc && origSrc) imgEl.dataset.rpOrigSrc = origSrc;

  const driveId = String(imgEl.dataset.driveId || extractAnyDriveFileId(origSrc) || extractAnyDriveFileId(currentSrc) || '').trim();
  imgEl.referrerPolicy = 'no-referrer';

  // Stage 0 -> Stage 1: Zero-footprint Googleusercontent CDN (credential-free, never creates Drive "Shared with me" footprint)
  if (stage < 1 && driveId) {
    imgEl.dataset.rpImgStage = '1';
    try { imgEl.crossOrigin = 'anonymous'; } catch (_ce) {}
    imgEl.src = `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=s1600`;
    return;
  }

  // Stage 1 -> Stage 2: Skip direct drive.google.com/thumbnail (prevents Google cookie / Drive "Shared with me" footprint)
  // and proceed directly to external fallback or server-side Apps Script base64 relay below.

  // Stage 2 -> Stage 3: If original was an external URL wrapped in /api/media-proxy?url=..., try direct URL
  if (stage < 3 && origSrc.includes('/api/media-proxy') && origSrc.includes('url=')) {
    try {
      const u = new URL(origSrc, window.location.origin);
      const rawExternal = u.searchParams.get('url');
      if (rawExternal && /^https?:\/\//i.test(rawExternal)) {
        imgEl.dataset.rpImgStage = '3';
        imgEl.src = rawExternal;
        return;
      }
    } catch (_e) {}
  }

  // Stage 3 -> Stage 4: Apps Script DriveApp base64 fetch (works even for private/restricted Drive images)
  if (stage < 4 && driveId && typeof apiCall === 'function') {
    imgEl.dataset.rpImgStage = '4';
    apiCall('getDriveFileBase64', { fileId: driveId }, true).then((res) => {
      if (res && res.success && res.base64) {
        const mime = res.mimeType || 'image/png';
        imgEl.src = `data:${mime};base64,${res.base64}`;
      } else if (allowLogoFallback && driveId !== DEFAULT_LOGO_DRIVE_ID) {
        imgEl.dataset.rpImgStage = '5';
        imgEl.src = DEFAULT_LOGO_URL;
      }
    }).catch(() => {
      if (allowLogoFallback && driveId !== DEFAULT_LOGO_DRIVE_ID) {
        imgEl.dataset.rpImgStage = '5';
        imgEl.src = DEFAULT_LOGO_URL;
      }
    });
    return;
  }

  // Stage 5: Final instant local brand logo fallback (or CDN if local failed)
  if (stage < 5 && allowLogoFallback) {
    imgEl.dataset.rpImgStage = '5';
    imgEl.src = currentSrc.endsWith('logo.png') ? DEFAULT_LOGO_CDN_URL : DEFAULT_LOGO_URL;
    return;
  }

  imgEl.onerror = null;
};

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Global capture-phase fallback for ANY <img> tag across the entire portal
  document.addEventListener('error', (ev) => {
    const target = ev && ev.target;
    if (target && target.tagName === 'IMG') {
      window.rpHandleImageError(target, true);
    }
  }, true);

  const swapBrokenProxyMediaForStaticHost = () => {
    document.querySelectorAll('img[src*="/api/media-proxy"]').forEach((img) => {
      if (window.__RP_MEDIA_PROXY_AVAILABLE__ === false || !img.complete || img.naturalWidth === 0) {
        window.rpHandleImageError(img, true);
      }
    });
    const examAudio = document.getElementById('exam-hall-audio');
    if (examAudio && window.__RP_MEDIA_PROXY_AVAILABLE__ === false) {
      const aSrc = String(examAudio.getAttribute('src') || '');
      const m = aSrc.match(/[?&]driveId=([a-zA-Z0-9_-]{10,120})/);
      if (m && m[1] && typeof apiCall === 'function') {
        examAudio.removeAttribute('src');
        apiCall('getDriveFileBase64', { fileId: m[1] }, true).then((res) => {
          if (res && res.success && res.base64) {
            const mime = res.mimeType || 'audio/mpeg';
            examAudio.setAttribute('src', `data:${mime};base64,${res.base64}`);
          }
        }).catch(() => {});
      }
    }
  };

  const markGasProxyUnavailableForOrigin = (persistToSession = false) => {
    window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
    window._rpGasProxyUnavailable = true;
    if (persistToSession) {
      try {
        const origin = String(window.location?.origin || '').trim();
        if (origin) {
          sessionStorage.setItem('rp_gas_proxy_unavail_v1', origin);
          localStorage.setItem('rp_gas_proxy_unavail_v1', JSON.stringify({ origin, exp: Date.now() + 24 * 60 * 60 * 1000 }));
        }
      } catch (_stErr) {}
    }
  };

  const ensureGasPreconnectLinks = () => {
    try {
      if (typeof document === 'undefined' || !document.head || window._rpGasPreconnected) return;
      window._rpGasPreconnected = true;
      ['https://script.google.com', 'https://script.googleusercontent.com'].forEach((href) => {
        if (!document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) {
          const link = document.createElement('link');
          link.rel = 'preconnect';
          link.href = href;
          link.crossOrigin = 'anonymous';
          document.head.appendChild(link);
        }
      });
    } catch (_pcErr) {}
  };

  if (isKnownStaticHost()) {
    markGasProxyUnavailableForOrigin(true);
    ensureGasPreconnectLinks();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', swapBrokenProxyMediaForStaticHost, { once: true });
    } else {
      swapBrokenProxyMediaForStaticHost();
    }
  } else {
    // Non-blocking startup probe: auto-detect static hosts (including custom domains) & cookie-blocked embedded iframes
    window.__RP_MEDIA_PROXY_AVAILABLE__ = true;
    const warmBootCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const warmBootTimer = warmBootCtrl ? setTimeout(() => { try { warmBootCtrl.abort(); } catch (_a) {} }, 2500) : null;
    window._rpGasWarmSent = true;
    fetch('/api/gas-warm', { method: 'GET', credentials: 'same-origin', cache: 'no-store', ...(warmBootCtrl ? { signal: warmBootCtrl.signal } : {}) })
      .then((r) => {
        if (warmBootTimer) clearTimeout(warmBootTimer);
        const ct = String(r.headers.get('content-type') || '').toLowerCase();
        const isMissingStaticRoute = r.status === 404 || r.status === 405;
        const isProxyBlockedOrStatic =
          isMissingStaticRoute ||
          r.status === 401 ||
          r.status === 403 ||
          !ct.includes('application/json');
        if (isProxyBlockedOrStatic) {
          markGasProxyUnavailableForOrigin(isMissingStaticRoute);
          ensureGasPreconnectLinks();
          swapBrokenProxyMediaForStaticHost();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((j) => {
        if (j && (j.ok || j.proxyReady)) {
          window.__RP_MEDIA_PROXY_AVAILABLE__ = true;
          window._rpGasProxyReady = Boolean(j.proxyReady);
          window._rpGasWarmSent = true;
        }
      })
      .catch(() => {
        if (warmBootTimer) clearTimeout(warmBootTimer);
        // In an embedded iframe with blocked third-party cookies, cross-origin auth redirects throw TypeError — fall back directly to Apps Script
        let isEmbeddedFrame = false;
        try {
          isEmbeddedFrame = window.self !== window.top;
        } catch (_e) {
          isEmbeddedFrame = true;
        }
        if (isEmbeddedFrame) {
          window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
          window._rpGasProxyUnavailable = true;
          swapBrokenProxyMediaForStaticHost();
        }
      });
  }
}

export function applyAppTheme(theme) {
      const normalized = theme === 'dark' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', normalized);
      document.documentElement.style.background = normalized === 'dark' ? '#0f172a' : '#f8fafc';
      document.documentElement.style.color = normalized === 'dark' ? '#f8fafc' : '#0f172a';
      if (normalized === 'dark') {
        document.body.classList.add('dark-mode');
      } else {
        document.body.classList.remove('dark-mode');
      }
      try { localStorage.setItem('steno_theme', normalized); } catch (_lsThemeErr) {}

      ['header-theme-toggle-icon', 'auth-theme-toggle-icon', 'header-public-theme-icon', 'nav-public-theme-toggle-icon'].forEach(id => {
        const icon = document.getElementById(id);
        if (icon) {
          icon.className = normalized === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
          icon.style.color = normalized === 'dark' ? '#fbbf24' : '#d97706';
        }
      });
      const menuThemeIcon = document.getElementById('theme-toggle-icon');
      if (menuThemeIcon) {
        menuThemeIcon.className = normalized === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        menuThemeIcon.style.color = normalized === 'dark' ? '#60a5fa' : '#d97706';
      }
      ['theme-toggle-label', 'header-theme-toggle-label'].forEach(id => {
        const label = document.getElementById(id);
        if (label) {
          label.innerText = normalized === 'dark' ? 'Dark Theme' : 'Light Theme';
        }
      });
      const menuThemeBtn = document.getElementById('menu-theme-toggle-btn');
      if (menuThemeBtn) {
        menuThemeBtn.setAttribute('aria-checked', normalized === 'dark' ? 'true' : 'false');
      }
      ['auth-theme-toggle-label', 'header-public-theme-label', 'nav-public-theme-toggle-label'].forEach(id => {
        const label = document.getElementById(id);
        if (label) {
          label.textContent = normalized === 'dark' ? 'Light' : 'Dark';
        }
      });
      const metaTheme = document.getElementById('meta-theme-color');
      if (metaTheme) {
        metaTheme.setAttribute('content', normalized === 'dark' ? '#0b1120' : '#1d4ed8');
      }

      // Notify parent wrapper if embedded
      try {
        window.parent.postMessage({ type: 'RP_SKILL_THEME_CHANGED', theme: normalized }, '*');
      } catch (e) {}
    }

export function initAppTheme() {
      let savedPref = 'light';
      try {
        savedPref = localStorage.getItem('rp_theme_pref_v1')
          || localStorage.getItem('steno_theme_preference')
          || localStorage.getItem('steno_theme')
          || 'light';
      } catch (_lsThemeReadErr) {}
      const resolved = savedPref === 'auto'
        ? ((typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light')
        : (savedPref === 'dark' ? 'dark' : 'light');
      applyAppTheme(resolved);
    }

export function syncPublicHeaderThemeToggle(themeName) {
      const isDark = themeName === 'dark';
      ['header-public-theme-icon', 'auth-theme-toggle-icon', 'nav-public-theme-toggle-icon'].forEach(id => {
        const iconEl = document.getElementById(id);
        if (iconEl) iconEl.className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      });
      const menuIconEl = document.getElementById('theme-toggle-icon');
      if (menuIconEl) {
        menuIconEl.className = isDark ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        menuIconEl.style.color = isDark ? '#60a5fa' : '#d97706';
      }
      ['header-public-theme-label', 'auth-theme-toggle-label', 'nav-public-theme-toggle-label'].forEach(id => {
        const labelEl = document.getElementById(id);
        if (labelEl) labelEl.textContent = isDark ? 'Light' : 'Dark';
      });
      const menuLabel = document.getElementById('theme-toggle-label');
      if (menuLabel) menuLabel.textContent = isDark ? 'Dark Theme' : 'Light Theme';
      const menuThemeBtn = document.getElementById('menu-theme-toggle-btn');
      if (menuThemeBtn) menuThemeBtn.setAttribute('aria-checked', isDark ? 'true' : 'false');
    }

export function toggleAppTheme() {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('rp_theme_pref_v1', next); } catch (_lsPrefErr) {}
      const autoBtn = document.getElementById('rp-auto-theme-btn');
      if (autoBtn) {
        autoBtn.classList.remove('is-active');
        autoBtn.setAttribute('aria-pressed', 'false');
        autoBtn.textContent = 'Auto';
      }
      applyAppTheme(next);
      syncPublicHeaderThemeToggle(next);
      if (typeof syncUserCloudStateToBackend === 'function') {
        syncUserCloudStateToBackend({ theme: next });
      }
      showToast(next === 'dark' ? '🌙 Dark Mode Enabled' : '☀️ Light Mode Enabled');
    }

export let deferredPwaPrompt = null;

export function isRunningAsInstalledPwa() {
      try {
        const dm = (q) => Boolean(window.matchMedia && window.matchMedia(q).matches);
        return Boolean(
          dm('(display-mode: standalone)') ||
          dm('(display-mode: minimal-ui)') ||
          dm('(display-mode: fullscreen)') ||
          dm('(display-mode: window-controls-overlay)') ||
          window.navigator.standalone === true ||
          String(document.referrer || '').startsWith('android-app://')
        );
      } catch (e) {
        return false;
      }
    }

export async function isPwaAlreadyInstalledOnDevice() {
      if (isRunningAsInstalledPwa()) return true;
      try {
        if (localStorage.getItem('rp_pwa_installed_on_device') === '1' && !deferredPwaPrompt) {
          return true;
        }
      } catch (_e) {}
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
          const related = await navigator.getInstalledRelatedApps();
          if (Array.isArray(related) && related.length > 0) return true;
        }
      } catch (_e) {}
      return false;
    }

export function syncPwaInstallButtonVisibility() {
      const standalone = isRunningAsInstalledPwa();
      const drawerBtn = document.getElementById('pwa-install-btn');
      if (!drawerBtn) return;
      if (standalone) {
        drawerBtn.style.display = 'none';
        return;
      }
      drawerBtn.style.display = 'inline-flex';
      const setBtnLabel = (alreadyInstalled) => {
        if (deferredPwaPrompt || !alreadyInstalled) {
          drawerBtn.innerHTML = '<i class="fa-solid fa-download"></i><span>Install App</span>';
          drawerBtn.title = 'Install RP Skill Portal as a Desktop / Mobile App';
        } else {
          drawerBtn.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i><span>App Installed · Guide</span>';
          drawerBtn.title = 'RP Skill App is installed on this device — tap for quick open guide';
        }
      };
      let storedInstalled = false;
      try {
        storedInstalled = localStorage.getItem('rp_pwa_installed_on_device') === '1';
      } catch (_e) {}
      setBtnLabel(storedInstalled);
      if (!deferredPwaPrompt && typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
        navigator.getInstalledRelatedApps()
          .then((apps) => {
            if (Array.isArray(apps) && apps.length > 0) {
              try { localStorage.setItem('rp_pwa_installed_on_device', '1'); } catch (_e) {}
              setBtnLabel(true);
            }
          })
          .catch(() => {});
      }
    }

window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPwaPrompt = e;
      try { localStorage.removeItem('rp_pwa_installed_on_device'); } catch (_e) {}
      syncPwaInstallButtonVisibility();
    });

window.addEventListener('appinstalled', () => {
      deferredPwaPrompt = null;
      try { localStorage.setItem('rp_pwa_installed_on_device', '1'); } catch (_e) {}
      syncPwaInstallButtonVisibility();
      const drawerBtn = document.getElementById('pwa-install-btn');
      if (drawerBtn && isRunningAsInstalledPwa()) drawerBtn.style.display = 'none';
      showToast('✅ RP Skill Portal installed! Open it anytime from your Home Screen or Apps menu.');
    });

export function showGuidedPwaInstallModal(alreadyInstalled = false) {
      const existing = document.getElementById('rp-pwa-install-guide-modal');
      if (existing) existing.remove();
      try {
        if (window.innerWidth < 1024 && typeof window.closeAllDeviceNavMenu === 'function') {
          window.closeAllDeviceNavMenu(true, false);
        }
      } catch (_e) {}
      const ua = navigator.userAgent || '';
      const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
      const isAndroid = /Android/i.test(ua);
      const isEmbedded = (() => { try { return window.parent && window.parent !== window; } catch { return true; } })();
      const stepsHtml = alreadyInstalled
        ? `<ol style="margin:0; padding-left:18px; line-height:1.7; font-size:13px; color:var(--text-main);">
             <li><strong>RP Skill is already installed</strong> on this device, so browsers hide the second install prompt.</li>
             <li>${isAndroid
               ? 'Open <strong>RP Skill</strong> directly from your phone <strong>Home Screen / App Drawer</strong>, or tap Chrome Menu <strong>(⋮) → Open in RP Skill</strong>.'
               : 'Click the <strong>Open in RP Skill</strong> monitor icon on the right side of Chrome / Edge address bar, or open it from your Desktop / Applications menu.'}</li>
             <li>If the Home Screen shortcut was deleted and won’t reinstall, clear site app data or tap <strong>Browser Menu (⋮) → Open / Install App</strong> after refreshing this page.</li>
           </ol>`
        : (isIos
          ? `<ol style="margin:0; padding-left:18px; line-height:1.7; font-size:13px; color:var(--text-main);">
               <li>Open this portal directly in <strong>Safari</strong>.</li>
               <li>Tap the <strong>Share</strong> icon <span style="font-weight:800;">(↑)</span> at the bottom toolbar.</li>
               <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
             </ol>`
          : (isAndroid
            ? `<ol style="margin:0; padding-left:18px; line-height:1.7; font-size:13px; color:var(--text-main);">
                 ${isEmbedded ? '<li>Open this portal in a regular <strong>Chrome / Edge</strong> tab (outside preview frames).</li>' : ''}
                 <li>Tap the <strong>Browser Menu (⋮)</strong> at the top-right corner of Chrome / Edge.</li>
                 <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                 <li>Confirm <strong>Install</strong> to add the RP Skill app icon to your Home Screen.</li>
               </ol>`
            : `<ol style="margin:0; padding-left:18px; line-height:1.7; font-size:13px; color:var(--text-main);">
                 ${isEmbedded ? '<li>Open the portal directly in a standalone <strong>Chrome, Edge, or Brave</strong> browser tab (browsers block app install inside embedded preview frames).</li>' : ''}
                 <li>Click the <strong>Install App</strong> icon <i class="fa-solid fa-download"></i> on the right side of the browser address bar.</li>
                 <li>Or open Browser Menu <strong>(⋮) → Cast, save, and share → Install RP Skill</strong>.</li>
               </ol>`));
      const overlay = document.createElement('div');
      overlay.id = 'rp-pwa-install-guide-modal';
      overlay.style.cssText = 'position:fixed; inset:0; z-index:100020; background:rgba(15,23,42,0.72); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:16px;';
      overlay.innerHTML = `
        <div style="background:var(--surface); border:1px solid var(--border); border-radius:14px; max-width:460px; width:100%; max-height:90dvh; overflow-y:auto; padding:20px 22px; box-shadow:0 20px 50px rgba(0,0,0,0.35);">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px;">
            <div style="display:flex; align-items:center; gap:10px;">
              <img src="./pwa-192x192.png" alt="RP Skill" style="width:40px; height:40px; border-radius:10px; border:1px solid var(--border); object-fit:contain; background:#fff;">
              <div>
                <h4 style="margin:0; font-size:16px; font-weight:800; color:var(--secondary);">${alreadyInstalled ? 'RP Skill App Installed' : 'Install RP Skill App'}</h4>
                <div style="font-size:11.5px; color:var(--text-muted);">${alreadyInstalled ? 'How to open your installed app window' : 'Fast offline-ready desktop &amp; mobile app'}</div>
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-rp-close-pwa-guide="1" aria-label="Close">✕</button>
          </div>
          <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:12px 14px; margin-bottom:14px;">
            ${stepsHtml}
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-primary btn-sm" data-rp-close-pwa-guide="1">Got It</button>
          </div>
        </div>
      `;
      overlay.querySelectorAll('[data-rp-close-pwa-guide="1"]').forEach((btn) => {
        btn.addEventListener('click', () => overlay.remove());
      });
      overlay.addEventListener('click', (ev) => {
        if (ev.target === overlay) overlay.remove();
      });
      document.body.appendChild(overlay);
    }

export async function triggerPwaInstall() {
      if (isRunningAsInstalledPwa()) {
        showToast('✅ RP Skill App is already installed and running in standalone mode.');
        syncPwaInstallButtonVisibility();
        return;
      }
      if (deferredPwaPrompt) {
        try {
          await deferredPwaPrompt.prompt();
          const choice = await deferredPwaPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            deferredPwaPrompt = null;
            try { localStorage.setItem('rp_pwa_installed_on_device', '1'); } catch (_e) {}
            syncPwaInstallButtonVisibility();
            return;
          }
          if (choice && choice.outcome === 'dismissed') {
            return;
          }
        } catch (e) {}
      }
      const alreadyInstalled = await isPwaAlreadyInstalledOnDevice();
      // Notify same-origin parent if present, and show tailored install vs already-installed open guide
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'TRIGGER_PWA_INSTALL' }, window.location.origin);
        }
      } catch (e) {}
      showGuidedPwaInstallModal(alreadyInstalled);
    }

window.addEventListener('message', (ev) => {
      if (!ev || ev.origin !== window.location.origin) return;
      if (ev.data && ev.data.type === 'PWA_INSTALL_FALLBACK_GUIDE') {
        isPwaAlreadyInstalledOnDevice().then((installed) => showGuidedPwaInstallModal(installed));
      }
    });

export function applyPendingSwUpdateIfReady() {
      if (!window.__rpPendingSwUpdateReload) return false;
      if (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning()) return false;
      window.__rpPendingSwUpdateReload = false;
      if (typeof showToast === 'function') {
        showToast('🔄 Updating RP Skill app to the latest version…');
      }
      setTimeout(() => window.location.reload(), 650);
      return true;
    }
if (typeof window !== 'undefined') {
  window.applyPendingSwUpdateIfReady = applyPendingSwUpdateIfReady;
}

export function registerPwaServiceWorker() {
      syncPwaInstallButtonVisibility();
      if (typeof window === 'undefined') return;
      // Strictly online-only mode (GitHub Pages + Apps Script): unregister any legacy service worker and clear stale caches
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
        navigator.serviceWorker.getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
          .catch(() => {});
      }
      if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
        caches.keys()
          .then((keys) => Promise.all(keys.filter((k) => /^rp-skill-/i.test(k)).map((k) => caches.delete(k).catch(() => false))))
          .catch(() => {});
      }
      // Single authoritative online version check using meta[name="rp-build-id"] so users only get notified on genuinely newer deployments
      if (!window.__rpOnlineBuildCheckBound && typeof document !== 'undefined' && !window.__RP_PREVIEW_PROXY__) {
        window.__rpOnlineBuildCheckBound = true;
        const DISMISSED_BUILD_KEY = 'rp_dismissed_build_id_v1';
        const activeBuildId = String(document.querySelector('meta[name="rp-build-id"]')?.getAttribute('content') || '').trim();
        const hostname = String((window.location && window.location.hostname) || '');
        if (activeBuildId && hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '[::1]') {
          let lastBuildCheckAt = Date.now();
          let updateToastEl = null;

          const showSingleUpdateBanner = (remoteBuildId) => {
            if (window.__rpNewBuildNotified || document.getElementById('rp-app-update-toast')) return;
            window.__rpNewBuildNotified = true;
            const bar = document.createElement('div');
            bar.id = 'rp-app-update-toast';
            bar.setAttribute('role', 'status');
            bar.style.cssText = 'position:fixed; left:50%; bottom:18px; transform:translateX(-50%); z-index:10050; background:#0f172a; color:#f8fafc; border:1px solid #334155; padding:10px 14px; border-radius:12px; display:flex; align-items:center; gap:10px; box-shadow:0 10px 28px rgba(15,23,42,0.35); font-size:12.5px; font-weight:700; max-width:92vw;';
            const msg = document.createElement('span');
            msg.innerHTML = '<i class="fa-solid fa-sparkles" style="color:#38bdf8;"></i> A new version is available.';
            const refreshBtn = document.createElement('button');
            refreshBtn.type = 'button';
            refreshBtn.textContent = 'Refresh';
            refreshBtn.style.cssText = 'background:#2563eb; color:#fff; border:none; border-radius:8px; padding:5px 11px; font-size:12px; font-weight:800; cursor:pointer;';
            refreshBtn.addEventListener('click', () => {
              try { localStorage.removeItem(DISMISSED_BUILD_KEY); } catch (_e) {}
              window.location.reload();
            });
            const dismissBtn = document.createElement('button');
            dismissBtn.type = 'button';
            dismissBtn.setAttribute('aria-label', 'Dismiss');
            dismissBtn.textContent = '×';
            dismissBtn.style.cssText = 'background:transparent; color:#94a3b8; border:none; font-size:16px; cursor:pointer; line-height:1;';
            dismissBtn.addEventListener('click', () => {
              try { localStorage.setItem(DISMISSED_BUILD_KEY, remoteBuildId); } catch (_e) {}
              bar.remove();
            });
            bar.appendChild(msg);
            bar.appendChild(refreshBtn);
            bar.appendChild(dismissBtn);
            document.body.appendChild(bar);
            updateToastEl = bar;
          };

          const runBuildCheck = () => {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
            if (window.__rpNewBuildNotified || (updateToastEl && updateToastEl.isConnected)) return;
            const now = Date.now();
            if ((now - lastBuildCheckAt) < 300000) return;
            lastBuildCheckAt = now;
            const buildCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const buildTimer = buildCtrl ? setTimeout(() => { try { buildCtrl.abort(); } catch (_a) {} }, 8000) : null;
            fetch(`./index.html?v=${now}`, { cache: 'no-store', ...(buildCtrl ? { signal: buildCtrl.signal } : {}) })
              .then((r) => (r.ok ? r.text() : ''))
              .finally(() => { if (buildTimer) clearTimeout(buildTimer); })
              .then((html) => {
                const m = html && html.match(/name=["']rp-build-id["']\s+content=["']([^"']+)["']/i);
                const remoteBuildId = m && m[1] ? String(m[1]).trim() : '';
                if (!remoteBuildId) return;
                if (remoteBuildId === activeBuildId) {
                  try { localStorage.removeItem(DISMISSED_BUILD_KEY); } catch (_e) {}
                  return;
                }
                let dismissedBuildId = '';
                try { dismissedBuildId = String(localStorage.getItem(DISMISSED_BUILD_KEY) || '').trim(); } catch (_e) {}
                if (shouldNotifyNewBuildId({
                  activeBuildId,
                  remoteBuildId,
                  dismissedBuildId,
                  hostname,
                  isPreviewProxy: Boolean(window.__RP_PREVIEW_PROXY__)
                })) {
                  showSingleUpdateBanner(remoteBuildId);
                }
              })
              .catch(() => {});
          };

          document.addEventListener('visibilitychange', () => {
            if (!document.hidden) runBuildCheck();
          });
        }
      }
    }

const _inFlightMaterialHydrations = new Map();
const _activeMaterialOpenLocks = new Map();

export function acquireMaterialOpenLock(lockKey, ttlMs = 15000) {
      const k = String(lockKey || '').trim();
      if (!k) return true;
      const prev = _activeMaterialOpenLocks.get(k);
      if (prev && (Date.now() - prev.ts) < ttlMs) return false;
      _activeMaterialOpenLocks.set(k, { ts: Date.now() });
      return true;
    }

export function releaseMaterialOpenLock(lockKey) {
      const k = String(lockKey || '').trim();
      if (k) _activeMaterialOpenLocks.delete(k);
    }

const _isDeferredPayloadRef = (v) => {
      const s = String(v ?? '').trim();
      return s.startsWith('STREAM_REF:') || s.startsWith('CBT_SHEET:');
    };

export function isMaterialPayloadHydrated(item, typeHint = '', opts = null) {
      if (!item || typeof item !== 'object') return false;
      const ignoreLocked = Boolean(opts && opts.ignoreLocked);
      if (item.Locked === true) return !ignoreLocked;
      const t = String(typeHint || item.Type || item.type || '').toLowerCase().trim();
      const rawFields = [
        item.ContentOrUrl,
        item.AttachedPdfUrl || item.attachedPdfUrl,
        item.ThumbnailUrl,
        item.VoiceUrl || item.AudioUrl,
        item.QuestionsUrl
      ];
      if (rawFields.some(_isDeferredPayloadRef)) {
        // For CBT, if parsed questions array is already hydrated, allow it even if ContentOrUrl holds a CBT_SHEET pointer
        if (t === 'cbttest' || t === 'cbt') {
          const hasParsedQs = (Array.isArray(item.Questions) && item.Questions.length > 0) ||
            (Array.isArray(item.CbtQuestions) && item.CbtQuestions.length > 0);
          if (hasParsedQs && !_isDeferredPayloadRef(item.QuestionsUrl)) return true;
        }
        return false;
      }
      const cleanStr = (v) => {
        const s = String(v ?? '').trim();
        if (!s || s === '-' || _isDeferredPayloadRef(s)) return '';
        return s;
      };
      const cUrl = cleanStr(item.ContentOrUrl);
      const aPdf = cleanStr(item.AttachedPdfUrl || item.attachedPdfUrl);
      const thumb = cleanStr(item.ThumbnailUrl);
      const logo = cleanStr(item.LogoUrl);
      const voice = cleanStr(item.VoiceUrl || item.AudioUrl);
      const extraUrl = cleanStr(item.Url || item.PDFUrl || item.FileURL);

      if (t === 'cbttest' || t === 'cbt') {
        return Boolean(
          (Array.isArray(item.Questions) && item.Questions.length > 0) ||
          (Array.isArray(item.CbtQuestions) && item.CbtQuestions.length > 0) ||
          cUrl ||
          cleanStr(item.QuestionsUrl)
        );
      }
      if (t === 'pitman' || t === 'pitmanbook') {
        return Boolean(cUrl || thumb);
      }
      if (t === 'audio' || t === 'audios') {
        let hasMergedTracks = Array.isArray(item.MergedAudioTracks) && item.MergedAudioTracks.length > 0;
        if (!hasMergedTracks && item.ExtraMetaJson && item.ExtraMetaJson !== '-') {
          try {
            const em = typeof item.ExtraMetaJson === 'string' ? JSON.parse(item.ExtraMetaJson) : item.ExtraMetaJson;
            hasMergedTracks = Boolean(em && Array.isArray(em.MergedAudioTracks) && em.MergedAudioTracks.length > 0);
          } catch (_emErr) {}
        }
        return Boolean(cUrl || thumb || voice || hasMergedTracks);
      }
      if (t === 'word' || t === 'words') {
        return Boolean(thumb || cUrl);
      }
      if (t === 'videocourse' || t === 'videocourses' || t === 'video' || t === 'videos' || t === 'referencevideo') {
        return Boolean(cUrl || aPdf || extraUrl);
      }
      if (t === 'typingtest' || t === 'typing' || t === 'learningtyping' || t === 'learning') {
        return Boolean(cUrl);
      }
      return Boolean(cUrl || aPdf || extraUrl);
    }

let _inFlightEvalRulesHydration = null;

function _syncEvalRulesCaches(rulesMap) {
      const safeRules = (rulesMap && typeof rulesMap === 'object' && !Array.isArray(rulesMap)) ? rulesMap : {};
      portalState.allEvaluationRules = safeRules;
      window.allEvaluationRules = safeRules;
      try {
        const serialized = JSON.stringify(safeRules);
        if (localStorage.getItem('steno_all_eval_rules') !== serialized) {
          localStorage.setItem('steno_all_eval_rules', serialized);
        }
        if (localStorage.getItem('rp_eval_rules_cache_v1') !== serialized) {
          localStorage.setItem('rp_eval_rules_cache_v1', serialized);
        }
      } catch (_lsErr) {
        console.warn('[RP Skill] Failed to persist evaluation rules cache:', _lsErr);
      }
    }

function _hydrateEvalRulesFromLocalCachesIntoState() {
      if (!portalState.allEvaluationRules || typeof portalState.allEvaluationRules !== 'object' || Array.isArray(portalState.allEvaluationRules)) {
        portalState.allEvaluationRules = {};
      }
      try {
        let chosen = null;
        for (const k of ['steno_all_eval_rules', 'rp_eval_rules_cache_v1']) {
          const raw = localStorage.getItem(k);
          if (!raw || raw === 'undefined') continue;
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
            chosen = parsed;
            break;
          }
        }
        if (chosen) {
          portalState.allEvaluationRules = { ...chosen, ...portalState.allEvaluationRules };
        }
        window.allEvaluationRules = portalState.allEvaluationRules;
      } catch (_hrErr) {}
    }

export async function ensureEvaluationRulesHydrated(requiredRuleKey = '') {
      _hydrateEvalRulesFromLocalCachesIntoState();
      const rules = portalState.allEvaluationRules;
      const hasRules = Boolean(rules && typeof rules === 'object' && Object.keys(rules).length > 0);
      const reqKey = String(requiredRuleKey || '').trim();
      const hasRequired = !reqKey || Boolean(hasRules && (
        rules[reqKey] ||
        Object.keys(rules).some((k) => String(k).toLowerCase() === reqKey.toLowerCase())
      ));
      if (hasRules && hasRequired) return portalState.allEvaluationRules;

      if (_inFlightEvalRulesHydration) return _inFlightEvalRulesHydration;
      _inFlightEvalRulesHydration = (async () => {
        try {
          const directFetch = apiCall('getEvaluationRules', {}, true, 1, 450);
          const raceList = [directFetch.catch(() => null)];
          if (_inFlightDashboardSyncPromise) {
            raceList.push(_inFlightDashboardSyncPromise.catch(() => null));
          }
          const res = await Promise.race(raceList);
          const incomingMap = (res && res.success)
            ? (res.rulesMap || res.evaluationRulesMap || res.rules || (res.data && !Array.isArray(res.data) ? res.data : null))
            : null;
          if (incomingMap && typeof incomingMap === 'object' && Object.keys(incomingMap).length > 0) {
            _syncEvalRulesCaches({ ...(portalState.allEvaluationRules || {}), ...incomingMap });
          } else {
            const finalRes = await directFetch.catch(() => null);
            const finalMap = (finalRes && finalRes.success)
              ? (finalRes.rulesMap || finalRes.evaluationRulesMap || finalRes.rules || (finalRes.data && !Array.isArray(finalRes.data) ? finalRes.data : null))
              : null;
            if (finalMap && typeof finalMap === 'object' && Object.keys(finalMap).length > 0) {
              _syncEvalRulesCaches({ ...(portalState.allEvaluationRules || {}), ...finalMap });
            }
          }
          try {
            if (typeof window.renderTypingRuleQuickPresets === 'function') window.renderTypingRuleQuickPresets();
            if (portalState.activeTab === 'admin') {
              const curNameEl = document.getElementById('eval-custom-exam-name');
              const editingNow = Boolean(curNameEl && (curNameEl.dataset.editingRuleKey || (curNameEl.dataset.createNewMode === 'true' && String(curNameEl.value || '').trim())));
              if (!editingNow && typeof window.handleEvalCategoryChange === 'function') window.handleEvalCategoryChange();
              if (typeof window.renderAdminEvaluationRulesTable === 'function') window.renderAdminEvaluationRulesTable();
            }
          } catch (_notifyErr) {}
        } catch (_erErr) {
        } finally {
          _inFlightEvalRulesHydration = null;
        }
        return portalState.allEvaluationRules || {};
      })();
      return _inFlightEvalRulesHydration;
    }

export async function resolveOrHydrateMaterialRecord(idOrItem, opts = {}) {
      const startTab = String(portalState.activeTab || '').trim();
      const ignoreEpoch = Boolean(opts && opts.ignoreEpoch);
      const liveTestIdClean = String((opts && opts.liveTestId) || '').replace(/__STAGE_\d+$/i, '').trim();
      const itemObj = (idOrItem && typeof idOrItem === 'object') ? idOrItem : null;
      const matId = String(
        (itemObj && (itemObj.ID || itemObj.id || itemObj.MaterialID)) ||
        (typeof idOrItem === 'string' ? idOrItem : '') ||
        opts.materialId ||
        ''
      ).trim();
      const matIdLow = matId.toLowerCase();
      const hintType = String(opts.type || (itemObj && (itemObj.Type || itemObj.type)) || '').toLowerCase().trim();
      const titleHint = String((itemObj && (itemObj.Title || itemObj.Name)) || opts.title || '').trim().toLowerCase();

      const hasSwitchedAwayTab = () => {
        if (ignoreEpoch || !startTab) return false;
        const curr = String(portalState.activeTab || '').trim();
        return Boolean(curr && curr !== startTab);
      };

      const isHydratedEnough = (rec) => {
        if (!rec || typeof rec !== 'object') return false;
        return isMaterialPayloadHydrated(rec, hintType, { ignoreLocked: Boolean(liveTestIdClean) });
      };

      const findInState = () => {
        const pools = [
          Array.isArray(portalState.materialsData) ? portalState.materialsData : [],
          Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : [],
          Array.isArray(portalState.globalData?.materials) ? portalState.globalData.materials : []
        ];
        if (matIdLow) {
          for (const arr of pools) {
            const hit = arr.find((m) => m && String(m.ID || m.id || m.MaterialID || '').trim().toLowerCase() === matIdLow);
            if (hit) return hit;
          }
        }
        if (titleHint) {
          for (const arr of pools) {
            const hit = arr.find((m) => {
              if (!m) return false;
              const tOk = !hintType || isMaterialTypeMatch(m.Type || m.type, hintType);
              return tOk && String(m.Title || m.Name || '').trim().toLowerCase() === titleHint;
            });
            if (hit) return hit;
          }
        }
        if (itemObj) return itemObj;
        return null;
      };

      const mergeHydratedIntoState = (rec) => {
        if (!rec || typeof rec !== 'object') return null;
        const norm = normalizeMaterialRecord({ ...rec });
        const resolvedId = String(norm.ID || norm.id || matId || '').trim();
        const resolvedIdLow = resolvedId.toLowerCase();
        if (!Array.isArray(portalState.materialsData)) portalState.materialsData = [];
        if (resolvedIdLow) {
          const idx = portalState.materialsData.findIndex((m) => m && String(m.ID || m.id || '').trim().toLowerCase() === resolvedIdLow);
          if (idx >= 0) portalState.materialsData[idx] = _mergeSingleMaterialPreservingHydrated(portalState.materialsData[idx], norm);
          else portalState.materialsData.push(norm);
        }
        if (portalState.globalData) portalState.globalData.materials = portalState.materialsData;
        saveFastPortalCache();
        return norm;
      };

      let current = findInState();
      if (current && isHydratedEnough(current)) {
        return current;
      }

      const hydKey = `${matIdLow || `${hintType}:${titleHint}`}${liveTestIdClean ? `::lt:${liveTestIdClean.toLowerCase()}` : ''}`;
      if (hydKey && _inFlightMaterialHydrations.has(hydKey)) {
        const shared = await _inFlightMaterialHydrations.get(hydKey);
        if (hasSwitchedAwayTab()) return null;
        return shared || findInState();
      }

      const fetchPromise = (async () => {
        try {
          // 1. Fast single-record hydration via getStreamRecord (no 4.5s wait behind full dashboard sync)
          if (matId) {
            const streamPayload = { collection: 'materials', id: matId };
            if (liveTestIdClean) streamPayload.liveTestId = liveTestIdClean;
            if (ignoreEpoch || liveTestIdClean) streamPayload._keepAliveOnNav = true;
            const singleRes = await apiCall('getStreamRecord', streamPayload, true, 2, 400).catch(() => null);
            const rec = (singleRes && singleRes.success)
              ? (singleRes.record || singleRes.item || (Array.isArray(singleRes.items) ? singleRes.items[0] : null))
              : null;
            if (rec && typeof rec === 'object') {
              const norm = mergeHydratedIntoState(rec);
              if (norm && isHydratedEnough(norm)) {
                return norm;
              }
            }
          }

          // 2. If full background sync is in progress, await it briefly to pick up hydrated materials
          if (_inFlightDashboardSyncPromise && !opts.skipSyncWait) {
            try {
              await Promise.race([
                _inFlightDashboardSyncPromise.catch(() => null),
                new Promise((resolve) => setTimeout(resolve, 6000))
              ]);
            } catch (_swErr) {}
            const afterSync = findInState();
            if (afterSync && isHydratedEnough(afterSync)) {
              return afterSync;
            }
          }

          // 3. Fallback: fetch the material list for this type directly so the item opens without requiring a page refresh
          if (hintType || matId) {
            const matReqPayload = { type: hintType || '' };
            if (liveTestIdClean) {
              matReqPayload.liveTestId = liveTestIdClean;
              matReqPayload.includeScheduled = true;
            }
            if (ignoreEpoch || liveTestIdClean) matReqPayload._keepAliveOnNav = true;
            const matRes = await apiCall('getMaterials', matReqPayload, true, 1, 500).catch(() => null);
            const list = (matRes && matRes.success && Array.isArray(matRes.materials)) ? matRes.materials : [];
            if (list.length > 0) {
              if (hintType && !liveTestIdClean) {
                mergeMaterialsByType(hintType, list);
              } else {
                list.forEach((rawM) => mergeHydratedIntoState(rawM));
              }
              const hit = findInState();
              if (hit && isHydratedEnough(hit)) {
                return hit;
              }
            }
          }
          return findInState();
        } catch (_err) {
          return findInState();
        } finally {
          if (hydKey) _inFlightMaterialHydrations.delete(hydKey);
        }
      })();

      if (hydKey) _inFlightMaterialHydrations.set(hydKey, fetchPromise);
      const resolved = await fetchPromise;
      if (hasSwitchedAwayTab()) return null;
      return resolved || findInState();
    }

export function notifyPortalDownload(title, status = 'started', detail = '', opts = null) {
      const cleanTitle = String(title || 'File').trim().slice(0, 90);
      const rawDetail = String(detail || '').trim();
      const isSilentStart = rawDetail.toLowerCase() === 'silent' || Boolean(opts && opts.silentToast);
      const cleanDetail = rawDetail.toLowerCase() === 'silent' ? '' : rawDetail;
      const st = String(status || 'started').toLowerCase();
      let toastMsg = '';
      let notifTitle = '';
      let notifMsg = '';
      let notifCat = 'info';
      if (st === 'done' || st === 'success' || st === 'completed') {
        toastMsg = `✅ Downloaded: ${cleanTitle}${cleanDetail ? ` (${cleanDetail})` : ''}`;
        notifTitle = `Download Complete: ${cleanTitle}`;
        notifMsg = cleanDetail ? `Saved to your device (${cleanDetail}).` : 'File saved to your device.';
        notifCat = 'success';
      } else if (st === 'error' || st === 'failed') {
        toastMsg = `⚠️ Download failed: ${cleanTitle}${cleanDetail ? ` — ${cleanDetail}` : ''}`;
        notifTitle = `Download Failed: ${cleanTitle}`;
        notifMsg = cleanDetail || 'Could not download file. Please retry.';
        notifCat = 'warning';
      } else {
        toastMsg = `⬇️ Downloading: ${cleanTitle}${cleanDetail ? ` (${cleanDetail})` : '...'}`;
        notifTitle = `Downloading: ${cleanTitle}`;
        notifMsg = cleanDetail || 'Preparing file for download...';
        notifCat = 'info';
      }
      if (!isSilentStart) {
        showToast(toastMsg, { allowInViewer: true });
      }
      if (st !== 'started' || !isSilentStart) {
        try {
          if (typeof window.pushPortalNotification === 'function') {
            window.pushPortalNotification(notifTitle, notifMsg, notifCat, portalState.activeTab || 'dashboard');
          }
        } catch (_nErr) {}
      }
    }

if (typeof window !== 'undefined') {
  window.acquireMaterialOpenLock = acquireMaterialOpenLock;
  window.releaseMaterialOpenLock = releaseMaterialOpenLock;
  window.isMaterialPayloadHydrated = isMaterialPayloadHydrated;
  window.resolveOrHydrateMaterialRecord = resolveOrHydrateMaterialRecord;
  window.ensureEvaluationRulesHydrated = ensureEvaluationRulesHydrated;
  window.notifyPortalDownload = notifyPortalDownload;
}

export function isRecordOwnedByCurrentUser(rec, user = portalState.currentUser) {
      if (!rec || typeof rec !== 'object' || !user) return false;
      const cuId = String(user.userId || user.UserID || '').trim().toLowerCase();
      const cuEmail = String(user.email || user.Email || '').trim().toLowerCase();
      const cuMobile = String(user.mobile || user.Mobile || '').replace(/\D/g, '').slice(-10);

      const recUid = String(rec.UserID || rec.userId || rec.StudentID || rec.studentId || '').trim().toLowerCase();
      if (recUid && recUid !== '-' && recUid !== 'guest') {
        return Boolean(cuId) && recUid === cuId;
      }
      const recEmail = String(rec.Email || rec.email || rec.UserEmail || rec.userEmail || '').trim().toLowerCase();
      if (recEmail && recEmail !== '-') {
        return Boolean(cuEmail) && recEmail === cuEmail;
      }
      const recMobile = String(rec.Mobile || rec.mobile || rec.UserMobile || rec.userMobile || '').replace(/\D/g, '').slice(-10);
      if (recMobile && recMobile.length >= 10) {
        return Boolean(cuMobile) && recMobile === cuMobile;
      }
      return false;
    }

export function filterRecordsForCurrentUser(list, user = portalState.currentUser) {
      if (!Array.isArray(list) || !user || !(user.userId || user.UserID)) return [];
      return list.filter((rec) => isRecordOwnedByCurrentUser(rec, user));
    }

export function normalizeMaterialRecord(m) {
      if (!m || typeof m !== 'object') return m;
      if (m._rpNormalizedDone) return m;
      const strFields = ['ID', 'id', 'Type', 'type', 'Subtab', 'Category', 'Title', 'Name', 'Word', 'ContentOrUrl', 'ThumbnailUrl', 'LogoUrl', 'AttachedPdfUrl', 'attachedPdfUrl', 'PdfDownloadable', 'pdfDownloadable', 'AccessLevel', 'Medium', 'Difficulty', 'ExamDate', 'TargetDate', 'Details', 'Content'];
      for (let idx = 0; idx < strFields.length; idx++) {
        const k = strFields[idx];
        const v = m[k];
        if (v !== undefined && v !== null && typeof v !== 'string') {
          m[k] = String(v);
        }
      }
      let extraMeta = null;
      const rawExtra = m.ExtraMetaJson;
      if (rawExtra && rawExtra !== '-') {
        if (typeof rawExtra === 'object') {
          extraMeta = rawExtra;
        } else {
          const extraStr = String(rawExtra);
          if (
            extraStr.includes('MediaStartTime') ||
            extraStr.includes('MediaEndTime') ||
            extraStr.includes('BaseWpm') ||
            extraStr.includes('baseWpm') ||
            extraStr.includes('MergedAudioTracks')
          ) {
            try { extraMeta = JSON.parse(extraStr); } catch (e) {}
          }
        }
      }
      const rawMetaStart = extraMeta && extraMeta.MediaStartTime !== undefined ? extraMeta.MediaStartTime : '';
      const rawMetaEnd = extraMeta && extraMeta.MediaEndTime !== undefined ? extraMeta.MediaEndTime : '';
      const cleanMetaStart = normalizeMediaClipTimeValue(rawMetaStart);
      const cleanMetaEnd = normalizeMediaClipTimeValue(rawMetaEnd);
      const cleanColStart = normalizeMediaClipTimeValue(m.MediaStartTime);
      const cleanColEnd = normalizeMediaClipTimeValue(m.MediaEndTime);
      if (cleanMetaStart || cleanColStart || m.MediaStartTime !== undefined) {
        m.MediaStartTime = cleanMetaStart || cleanColStart || '';
      }
      if (cleanMetaEnd || cleanColEnd || m.MediaEndTime !== undefined) {
        m.MediaEndTime = cleanMetaEnd || cleanColEnd || '';
      }
      if (extraMeta && typeof extraMeta === 'object') {
        if (m.MediaStartTime) extraMeta.MediaStartTime = m.MediaStartTime;
        if (m.MediaEndTime) extraMeta.MediaEndTime = m.MediaEndTime;
        const rawBaseWpm = Number(m.AudioBaseWpm || m.audioBaseWpm || m.BaseWpm || 0);
        const metaBaseWpm = Number(extraMeta.AudioBaseWpm || extraMeta.audioBaseWpm || extraMeta.BaseWpm || 0);
        if ((!Number.isFinite(rawBaseWpm) || rawBaseWpm < 40) && Number.isFinite(metaBaseWpm) && metaBaseWpm >= 40 && metaBaseWpm <= 250) {
          m.AudioBaseWpm = Math.round(metaBaseWpm * 100) / 100;
        } else if (Number.isFinite(rawBaseWpm) && rawBaseWpm >= 40 && rawBaseWpm <= 250) {
          m.AudioBaseWpm = Math.round(rawBaseWpm * 100) / 100;
          extraMeta.AudioBaseWpm = m.AudioBaseWpm;
        }
        if (Array.isArray(extraMeta.MergedAudioTracks)) {
          extraMeta.MergedAudioTracks = extraMeta.MergedAudioTracks.map((tr) => (
            tr && typeof tr === 'object'
              ? {
                  ...tr,
                  startTime: normalizeMediaClipTimeValue(tr.startTime),
                  endTime: normalizeMediaClipTimeValue(tr.endTime)
                }
              : tr
          ));
        }
        if (typeof m.ExtraMetaJson === 'string') {
          try { m.ExtraMetaJson = JSON.stringify(extraMeta); } catch (e) {}
        }
      }
      try {
        Object.defineProperty(m, '_rpNormalizedDone', { value: true, enumerable: false, configurable: true });
      } catch (_defErr) {}
      return m;
    }

export function normalizeSubtabRecord(s) {
      if (!s || typeof s !== 'object') return s;
      if (s.ID !== undefined && s.ID !== null) s.ID = String(s.ID);
      if (s.Type !== undefined && s.Type !== null) s.Type = String(s.Type);
      if (s.SubtabName !== undefined && s.SubtabName !== null) s.SubtabName = String(s.SubtabName);
      return s;
    }

export function normalizeUserRecord(u) {
      if (!u || typeof u !== 'object') return u;
      const strFields = [
        'UserID', 'userId', 'Name', 'name', 'Email', 'email', 'Mobile', 'mobile',
        'Role', 'role', 'Status', 'status', 'Batch', 'batch',
        'Password', 'password', 'VisiblePassword', 'visiblePassword',
        'PlainPassword', 'plainPassword', 'RawPassword', 'rawPassword',
        'UserPassword', 'userPassword', 'Pass', 'pass',
        'BatchValidUntil', 'EnrollmentValidUntil', 'enrollmentValidUntil',
        'MembershipPlan', 'membershipPlan', 'MembershipValidUntil', 'membershipValidUntil',
        'MemberAccessScope', 'memberAccessScope', 'MemberIncludedBatches', 'memberIncludedBatches',
        'MemberJoinDate', 'memberJoinDate',
        'FeeStatus', 'feeStatus', 'AdminPermissions', 'adminPermissions',
        'StudentTabPermissions', 'studentTabPermissions'
      ];
      strFields.forEach(k => {
        if (u[k] !== undefined && u[k] !== null) {
          u[k] = String(u[k]);
        }
      });
      u.Password = '';
      u.VisiblePassword = '';
      u.PasswordIsHashed = true;
      if (u.EmailVerified === true || u.emailVerified === true || isUserEmailAlreadyVerified(u)) {
        u.EmailVerified = true;
        u.emailVerified = true;
      }
      if (u.IsMemberAllAccess === true || u.isMemberAllAccess === true) {
        u.IsMemberAllAccess = true;
        u.isMemberAllAccess = true;
      }
      if (u.MemberIncludeUpcoming === true || u.memberIncludeUpcoming === true || String(u.MemberIncludeUpcoming || '').toLowerCase() === 'true') {
        u.MemberIncludeUpcoming = true;
        u.memberIncludeUpcoming = true;
      }
      return u;
    }

export function normalizeAllPortalCollections() {
      if (Array.isArray(portalState.materialsData)) portalState.materialsData = portalState.materialsData.map(normalizeMaterialRecord);
      if (Array.isArray(portalState.subtabsData)) portalState.subtabsData = portalState.subtabsData.map(normalizeSubtabRecord);
      if (portalState.globalData && typeof portalState.globalData === 'object') {
        if (Array.isArray(portalState.globalData.materials)) portalState.globalData.materials = portalState.globalData.materials.map(normalizeMaterialRecord);
        if (Array.isArray(portalState.globalData.subtabs)) portalState.globalData.subtabs = portalState.globalData.subtabs.map(normalizeSubtabRecord);
      }
      if (portalState.adminData && typeof portalState.adminData === 'object') {
        if (Array.isArray(portalState.adminData.users)) portalState.adminData.users = portalState.adminData.users.map(normalizeUserRecord);
        if (Array.isArray(portalState.adminData.materials)) portalState.adminData.materials = portalState.adminData.materials.map(normalizeMaterialRecord);
        if (Array.isArray(portalState.adminData.subtabs)) portalState.adminData.subtabs = portalState.adminData.subtabs.map(normalizeSubtabRecord);
      }
    }

export function runOneTimeZeroSeedPurge() {
      try {
        if (!localStorage.getItem('steno_clean_zero_seed_v10')) {
          localStorage.removeItem('steno_all_eval_rules');
          localStorage.removeItem('rp_eval_rules_cache_v1');
          localStorage.removeItem('steno_live_scheduled_tests');
          localStorage.removeItem('steno_dashboard_custom_banner');
          localStorage.removeItem('steno_date_specific_banners');
          localStorage.removeItem('steno_portal_notifications_v1');
          localStorage.removeItem('steno_admin_realtime_notifs_v1');
          localStorage.removeItem('steno_fast_cache_v3');
          localStorage.removeItem('rp_portal_fast_cache_v1');
          localStorage.removeItem(FAST_CACHE_KEY);
          localStorage.removeItem('rp_institute_batches_v2');
          localStorage.removeItem('steno_institute_batches_v1');
          localStorage.removeItem('rp_batch_validity_map_v1');

          // Clean any residual legacy starter MCQs and mistake bank entries
          ['rp_skill_cbt_saved_mcqs_v1', 'rp_skill_cbt_mistake_bank_v1'].forEach(k => {
            try {
              const arr = JSON.parse(localStorage.getItem(k) || '[]');
              if (Array.isArray(arr)) {
                const cleaned = arr.filter(item => !window.isLegacySeededCbtMcqGlobal(item));
                localStorage.setItem(k, JSON.stringify(cleaned));
              }
            } catch (e) { localStorage.removeItem(k); }
          });

          // Clean any residual legacy starter weak outline words
          try {
            const arrW = JSON.parse(localStorage.getItem('rp_skill_weak_outlines_vault_v1') || '[]');
            if (Array.isArray(arrW)) {
              const cleanedW = arrW.filter(item => !window.isLegacySeededWeakWordGlobal(item));
              localStorage.setItem('rp_skill_weak_outlines_vault_v1', JSON.stringify(cleanedW));
            }
          } catch (e) { localStorage.removeItem('rp_skill_weak_outlines_vault_v1'); }

          localStorage.setItem('steno_clean_zero_seed_v10', 'true');
        }
      } catch (e) {}
    }

export function hydrateFastPortalCache() {
      if (typeof window !== 'undefined') window.__rpFastCacheHydratedOnce = true;
      runOneTimeZeroSeedPurge();
      try {
        const raw = localStorage.getItem(FAST_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const currentUid = String(portalState.currentUser?.userId || '').trim().toLowerCase();
          const cachedOwner = String(parsed?.ownerUserId || '').trim().toLowerCase();
          // Never hydrate another user's or previous unowned session's cache
          const ownerMatches = Boolean(currentUid && cachedOwner && currentUid === cachedOwner);
          const ageMs = Date.now() - Number(parsed && parsed.savedAt ? parsed.savedAt : 0);
          const maxStaleMs = 6 * 60 * 60 * 1000; // 6 hours warm window
          if (parsed && ownerMatches && ageMs >= 0 && ageMs < maxStaleMs) {
            if (parsed.globalData && typeof parsed.globalData === 'object') {
              portalState.globalData = { ...portalState.globalData, ...parsed.globalData };
            }
            if (Array.isArray(parsed.materialsData)) {
              portalState.materialsData = parsed.materialsData;
              if (portalState.globalData) portalState.globalData.materials = portalState.materialsData;
            }
            if (Array.isArray(parsed.subtabsData)) {
              portalState.subtabsData = parsed.subtabsData;
              if (portalState.globalData) portalState.globalData.subtabs = portalState.subtabsData;
            }
            if (Array.isArray(parsed.allTestHistoryList)) {
              portalState.allTestHistoryList = portalState.currentUser
                ? filterRecordsForCurrentUser(parsed.allTestHistoryList, portalState.currentUser)
                : [];
              if (portalState.globalData) {
                portalState.globalData.userHistory = portalState.allTestHistoryList;
                if (!Array.isArray(portalState.globalData.history) || portalState.globalData.history.length === 0) {
                  portalState.globalData.history = portalState.allTestHistoryList;
                }
              }
            }
            if (portalState.globalData && Array.isArray(portalState.globalData.userFeeReceipts) && portalState.currentUser) {
              portalState.globalData.userFeeReceipts = filterRecordsForCurrentUser(portalState.globalData.userFeeReceipts, portalState.currentUser);
            }
            if (Array.isArray(parsed.adminUsers) && parsed.adminUsers.length > 0) {
              const roleLow = String(portalState.currentUser?.role || '').toLowerCase();
              if (roleLow === 'admin' || roleLow === 'superadmin') {
                portalState.adminData = portalState.adminData || {};
                portalState.adminData.users = parsed.adminUsers;
              }
            }
          } else if (parsed && currentUid && cachedOwner && currentUid !== cachedOwner) {
            try { localStorage.removeItem(FAST_CACHE_KEY); } catch (_rmErr) {}
          }
        }
      } catch (e) {}
      normalizeAllPortalCollections();
    }

let _fastCacheSaveTimer = null;
let _fastCacheIdleId = null;
let _fastCacheDirty = false;

function cancelPendingFastPortalCacheSave() {
      _fastCacheDirty = false;
      if (_fastCacheSaveTimer) {
        clearTimeout(_fastCacheSaveTimer);
        _fastCacheSaveTimer = null;
      }
      if (_fastCacheIdleId !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        try { window.cancelIdleCallback(_fastCacheIdleId); } catch (e) {}
        _fastCacheIdleId = null;
      }
    }

function flushFastPortalCacheNow() {
      _fastCacheDirty = false;
      _fastCacheSaveTimer = null;
      _fastCacheIdleId = null;
      try {
        // Avoid duplicating heavy arrays (materials, subtabs, history, leaderboardHistory, batchStudentRoster) inside globalData
        const slimGlobal = portalState.globalData ? { ...portalState.globalData } : {};
        delete slimGlobal.materials;
        delete slimGlobal.subtabs;
        delete slimGlobal.history;
        delete slimGlobal.userHistory;
        delete slimGlobal.leaderboardHistory;
        delete slimGlobal.batchStudentRoster;
        delete slimGlobal.users;
        if (Array.isArray(slimGlobal.announcements) && slimGlobal.announcements.length > 30) {
          slimGlobal.announcements = slimGlobal.announcements.slice(0, 30);
        }
        if (Array.isArray(slimGlobal.homework) && slimGlobal.homework.length > 40) {
          slimGlobal.homework = slimGlobal.homework.slice(0, 40);
        }

        const currentUid = String(portalState.currentUser?.userId || '').trim();
        if (!currentUid) return;
        const compactMaterials = (Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
          .slice(0, 650)
          .map(sanitizeMaterialForStorage)
          .filter(Boolean);
        const payload = {
          ownerUserId: currentUid,
          globalData: slimGlobal,
          materialsData: compactMaterials,
          subtabsData: (portalState.subtabsData || []).slice(0, 150),
          allTestHistoryList: (portalState.allTestHistoryList || []).slice(0, 60),
          savedAt: Date.now()
        };

        // Strip oversized inline base64 data URIs & multi-KB raw passage blobs from localStorage cache so mobile devices never stutter on stringify/write
        const serialized = JSON.stringify(payload, sanitizeFastCacheValue);
        if (serialized.length <= 550000) {
          localStorage.setItem(FAST_CACHE_KEY, serialized);
        }
      } catch (e) {}
    }

if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        if (_fastCacheDirty) flushFastPortalCacheNow();
      });
    }

export function saveFastPortalCache(immediate = false) {
      if (immediate) {
        cancelPendingFastPortalCacheSave();
        flushFastPortalCacheNow();
        return;
      }
      _fastCacheDirty = true;
      if (_fastCacheSaveTimer) clearTimeout(_fastCacheSaveTimer);
      if (_fastCacheIdleId !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        try { window.cancelIdleCallback(_fastCacheIdleId); } catch (e) {}
        _fastCacheIdleId = null;
      }
      _fastCacheSaveTimer = setTimeout(() => {
        _fastCacheSaveTimer = null;
        if (!_fastCacheDirty) return;
        if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
          _fastCacheIdleId = window.requestIdleCallback(() => {
            if (_fastCacheDirty) flushFastPortalCacheNow();
          }, { timeout: 1500 });
        } else {
          flushFastPortalCacheNow();
        }
      }, 900);
    }

window.buildRpEmptyStateHtml = function(title, description, actionLabel, actionOnClick) {
      const safeTitle = window.escapeHtml(title || 'No records yet');
      const safeDesc = window.escapeHtml(description || 'Items will appear here once added.');
      const ctaHtml = (actionLabel && actionOnClick)
        ? `<button type="button" class="btn btn-primary btn-sm" onclick="${window.escapeHtml(actionOnClick)}" style="margin-top:4px;">${window.escapeHtml(actionLabel)}</button>`
        : '';
      return `
        <div class="rp-saas-empty-state" style="grid-column: 1 / -1;">
          <div class="rp-empty-svg-badge" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>
              <path d="M8 7h8"/><path d="M8 11h5"/>
            </svg>
          </div>
          <div class="rp-empty-title">${safeTitle}</div>
          <p class="rp-empty-desc">${safeDesc}</p>
          ${ctaHtml}
        </div>
      `;
    };

export let _cloudSyncDebounceTimer = null;
let _pendingCloudPartialState = {};

function _buildFullCloudStatePayload(extraPartial = {}) {
      const cu = portalState.currentUser || {};
      const uidRaw = String(cu.userId || cu.UserID || '').trim();
      const scopeUid = String(cu.userId || cu.UserID || cu.email || cu.Email || '').trim().toLowerCase();
      if (!uidRaw || !scopeUid || scopeUid === 'guest') return null;

      const prefs = typeof getUserCustomPreferences === 'function' ? getUserCustomPreferences() : {};
      const theme = localStorage.getItem('steno_theme') || 'light';
      const heatmapOn = window.isKeystrokeLatencyHeatmapEnabled !== false;
      const dailyGoalRaw = localStorage.getItem(`rp_daily_goal_${uidRaw}`);
      const dailyGoalTarget = dailyGoalRaw ? (parseInt(dailyGoalRaw, 10) || 0) : 0;
      const bestStreakRaw = localStorage.getItem(`rp_best_streak_${uidRaw}`);
      const bestStreak = bestStreakRaw ? (parseInt(bestStreakRaw, 10) || 0) : 0;
      let pinnedRules = null;
      try {
        const rawPins = localStorage.getItem('rp_pinned_eval_rules_v1') || localStorage.getItem('steno_pinned_eval_rules');
        if (rawPins) {
          const parsedPins = JSON.parse(rawPins);
          if (Array.isArray(parsedPins)) pinnedRules = parsedPins.slice(0, 60);
        }
      } catch (e) {}

      let weakOutlinesVault = null;
      let cbtBookmarkedMcqs = null;
      let cbtMistakeBank = null;
      let weeklyStudyPlanner = null;
      try {
        const rawV = localStorage.getItem(`rp_skill_weak_outlines_vault_v1::${scopeUid}`);
        if (rawV) {
          const parsedV = JSON.parse(rawV);
          if (Array.isArray(parsedV)) {
            weakOutlinesVault = parsedV
              .filter(item => !item?.ownerUserId || String(item.ownerUserId).toLowerCase().trim() === scopeUid)
              .sort((a, b) => {
                const aScore = Math.max(Number(a?.updatedAtMs) || 0, Number(a?.masteredAtMs) || 0, Number(a?.lastMissedAtMs) || 0);
                const bScore = Math.max(Number(b?.updatedAtMs) || 0, Number(b?.masteredAtMs) || 0, Number(b?.lastMissedAtMs) || 0);
                return bScore - aScore;
              })
              .slice(0, 1000);
          }
        }
      } catch (e) {}
      try {
        const rawB = localStorage.getItem(`rp_skill_cbt_saved_mcqs_v1::${scopeUid}`);
        if (rawB) {
          const parsedB = JSON.parse(rawB);
          if (Array.isArray(parsedB)) {
            cbtBookmarkedMcqs = parsedB
              .filter(item => !item?.ownerUserId || String(item.ownerUserId).toLowerCase().trim() === scopeUid)
              .slice(0, 120);
          }
        }
      } catch (e) {}
      try {
        const rawM = localStorage.getItem(`rp_skill_cbt_mistake_bank_v1::${scopeUid}`);
        if (rawM) {
          const parsedM = JSON.parse(rawM);
          if (Array.isArray(parsedM)) {
            cbtMistakeBank = parsedM
              .filter(item => !item?.ownerUserId || String(item.ownerUserId).toLowerCase().trim() === scopeUid)
              .slice(0, 150);
          }
        }
      } catch (e) {}
      try {
        const rawP = localStorage.getItem(`rp_skill_weekly_study_planner_v1::${scopeUid}`);
        if (rawP) {
          const parsedP = JSON.parse(rawP);
          if (parsedP && typeof parsedP === 'object') weeklyStudyPlanner = parsedP;
        }
      } catch (e) {}

      let bookWishlist = null;
      let savedCatalogBookmarks = null;
      let recentCatalogItems = null;
      let videoResumeMap = null;
      let pdfLastPageMap = null;
      let pyramidConfig = null;
      let portalEnhancementPrefs = null;
      try {
        const rawW = localStorage.getItem('rp_book_wishlist_v1');
        if (rawW) {
          const parsedW = JSON.parse(rawW);
          if (Array.isArray(parsedW)) bookWishlist = parsedW.map(String).slice(-100);
        }
      } catch (_e) {}
      try {
        const rawSb = localStorage.getItem('rp_saved_bookmarks_v1');
        if (rawSb) {
          const parsedSb = JSON.parse(rawSb);
          if (Array.isArray(parsedSb)) savedCatalogBookmarks = parsedSb.map(String).slice(-300);
        }
      } catch (_e) {}
      try {
        const rawRc = localStorage.getItem('rp_recent_items_v1');
        if (rawRc) {
          const parsedRc = JSON.parse(rawRc);
          if (Array.isArray(parsedRc)) recentCatalogItems = parsedRc.slice(0, 25);
        }
      } catch (_e) {}
      try {
        const rawVr = localStorage.getItem('rp_video_resume_v1');
        if (rawVr) {
          const parsedVr = JSON.parse(rawVr);
          if (parsedVr && typeof parsedVr === 'object') {
            videoResumeMap = Object.fromEntries(Object.entries(parsedVr).slice(-60));
          }
        }
      } catch (_e) {}
      try {
        const rawPp = localStorage.getItem('rp_pdf_last_page_v1');
        if (rawPp) {
          const parsedPp = JSON.parse(rawPp);
          if (parsedPp && typeof parsedPp === 'object') {
            pdfLastPageMap = Object.fromEntries(Object.entries(parsedPp).slice(-60));
          }
        }
      } catch (_e) {}
      try {
        const rawPyr = localStorage.getItem('rp_pyramid_config_v1');
        if (rawPyr) {
          const parsedPyr = JSON.parse(rawPyr);
          if (parsedPyr && typeof parsedPyr === 'object') pyramidConfig = parsedPyr;
        }
      } catch (_e) {}
      try {
        const enh = {};
        const safeReadJsonPref = (key) => {
          try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
          } catch (_jsonErr) {
            return null;
          }
        };
        const ap = safeReadJsonPref('rp_audio_prefs_v1');
        if (ap !== null) enh.audioPrefs = ap;
        const c321 = localStorage.getItem('rp_dictation_321_cue_v1');
        if (c321 !== null) enh.cue321 = c321 === '1';
        const vs = localStorage.getItem('rp_video_speed_pref_v1');
        if (vs !== null && Number.isFinite(parseFloat(vs))) enh.videoSpeed = parseFloat(vs);
        const rp = safeReadJsonPref('rp_reading_preset_v1');
        if (rp !== null) enh.readingPreset = rp;
        const aod = localStorage.getItem('rp_vc_audio_only_default_v1');
        if (aod !== null) enh.videoAudioOnlyDefault = aod === '1';
        const cg = safeReadJsonPref('rp_daily_goal_v1');
        if (cg !== null) enh.catalogDailyGoal = cg;
        if (Object.keys(enh).length > 0) portalEnhancementPrefs = enh;
      } catch (_e) {}

      const safePartial = (extraPartial && typeof extraPartial === 'object') ? extraPartial : {};
      return {
        userId: uidRaw,
        cloudState: {
          theme: theme,
          heatmapOn: heatmapOn,
          customPrefs: prefs,
          ownerUserId: scopeUid,
          ...(dailyGoalTarget >= 50 ? { dailyGoalTarget } : {}),
          ...(bestStreak > 0 ? { bestStreak } : {}),
          ...(pinnedRules !== null ? { pinnedRules } : {}),
          ...(weakOutlinesVault !== null ? { weakOutlinesVault } : {}),
          ...(cbtBookmarkedMcqs !== null ? { cbtBookmarkedMcqs } : {}),
          ...(cbtMistakeBank !== null ? { cbtMistakeBank } : {}),
          ...(weeklyStudyPlanner !== null ? { weeklyStudyPlanner } : {}),
          ...(bookWishlist !== null ? { bookWishlist } : {}),
          ...(savedCatalogBookmarks !== null ? { savedCatalogBookmarks } : {}),
          ...(recentCatalogItems !== null ? { recentCatalogItems } : {}),
          ...(videoResumeMap !== null ? { videoResumeMap } : {}),
          ...(pdfLastPageMap !== null ? { pdfLastPageMap } : {}),
          ...(pyramidConfig !== null ? { pyramidConfig } : {}),
          ...(portalEnhancementPrefs !== null ? { portalEnhancementPrefs } : {}),
          updatedAtMs: Date.now(),
          ...safePartial
        }
      };
    }

export function flushUserCloudStateSyncNow() {
      if (_cloudSyncDebounceTimer) {
        clearTimeout(_cloudSyncDebounceTimer);
        _cloudSyncDebounceTimer = null;
      }
      const extra = _pendingCloudPartialState;
      _pendingCloudPartialState = {};
      try {
        const req = _buildFullCloudStatePayload(extra);
        if (!req) return null;
        return apiCall('syncUserCloudState', req, true);
      } catch (e) {
        return null;
      }
    }

export function syncUserCloudStateToBackend(partialState = {}, immediate = false) {
      if (!portalState.currentUser || !portalState.currentUser.userId || portalState.currentUser.userId === 'GUEST') return;
      let isImmediate = Boolean(immediate);
      let safeObj = {};
      if (partialState === true) {
        isImmediate = true;
      } else if (partialState && typeof partialState === 'object') {
        safeObj = partialState;
      }
      _pendingCloudPartialState = { ..._pendingCloudPartialState, ...safeObj };
      if (_cloudSyncDebounceTimer) {
        clearTimeout(_cloudSyncDebounceTimer);
        _cloudSyncDebounceTimer = null;
      }
      if (isImmediate) {
        return flushUserCloudStateSyncNow();
      }
      _cloudSyncDebounceTimer = setTimeout(() => {
        flushUserCloudStateSyncNow();
      }, 450);
    }

if (typeof window !== 'undefined') {
  window.syncUserCloudStateToBackend = syncUserCloudStateToBackend;
}

if (typeof window !== 'undefined' && !window.__rpCloudSyncUnloadBound) {
      window.__rpCloudSyncUnloadBound = true;
      window.addEventListener('pagehide', () => {
        if (_cloudSyncDebounceTimer) {
          flushUserCloudStateSyncNow();
        }
      });
    }

export function applyUserCloudStateFromBackend(cloudState) {
      if (!cloudState || typeof cloudState !== 'object') return;
      try {
        const cu = portalState.currentUser || {};
        const uidRaw = String(cu.userId || cu.UserID || '').trim();
        const scopeUid = String(cu.userId || cu.UserID || cu.email || cu.Email || '').trim().toLowerCase();
        if (cloudState.theme && (cloudState.theme === 'dark' || cloudState.theme === 'light')) {
          const currentTheme = localStorage.getItem('steno_theme');
          if (currentTheme !== cloudState.theme) {
            applyAppTheme(cloudState.theme);
          }
        }
        if (typeof cloudState.heatmapOn === 'boolean' && typeof toggleKeystrokeLatencyHeatmap === 'function') {
          window.isKeystrokeLatencyHeatmapEnabled = cloudState.heatmapOn;
          localStorage.setItem('steno_latency_heatmap_on', cloudState.heatmapOn ? 'true' : 'false');
        }
        const topDismissed = Array.isArray(cloudState.dismissedCommunityInvites) ? cloudState.dismissedCommunityInvites : [];
        if ((cloudState.customPrefs && typeof cloudState.customPrefs === 'object') || topDismissed.length > 0) {
          const existing = typeof getUserCustomPreferences === 'function' ? getUserCustomPreferences() : {};
          const existingDismissed = Array.isArray(existing.dismissedCommunityInvites) ? existing.dismissedCommunityInvites : [];
          const incomingDismissed = Array.isArray(cloudState.customPrefs?.dismissedCommunityInvites) ? cloudState.customPrefs.dismissedCommunityInvites : [];
          const mergedDismissed = Array.from(new Set([...existingDismissed, ...incomingDismissed, ...topDismissed].map(String).filter(Boolean))).slice(-180);
          const merged = {
            ...existing,
            ...(cloudState.customPrefs && typeof cloudState.customPrefs === 'object' ? cloudState.customPrefs : {}),
            dismissedCommunityInvites: mergedDismissed
          };
          localStorage.setItem('steno_user_custom_prefs', JSON.stringify(merged));
          if (mergedDismissed.length > 0) {
            try {
              const emailLow = String(cu.email || cu.Email || '').trim().toLowerCase();
              const targetDismissKeys = [
                scopeUid ? `rp_dismissed_community_invites_v1::${scopeUid}` : '',
                emailLow ? `rp_dismissed_community_invites_v1::${emailLow}` : '',
                'rp_dismissed_community_invites_v1::all'
              ].filter(Boolean);
              targetDismissKeys.forEach((dk) => {
                try {
                  const prev = JSON.parse(localStorage.getItem(dk) || '[]');
                  const next = Array.from(new Set([...(Array.isArray(prev) ? prev.map(String) : []), ...mergedDismissed])).slice(-180);
                  localStorage.setItem(dk, JSON.stringify(next));
                } catch (_de) {}
              });
            } catch (_de2) {}
          }
          if (portalState.currentUser) {
            portalState.currentUser.preferences = merged;
            portalState.currentUser.dismissedCommunityInvites = mergedDismissed;
            persistPortalUser(portalState.currentUser);
          }
          if (typeof window.renderStudentCommunityInviteBanner === 'function') {
            window.renderStudentCommunityInviteBanner();
          }
        }
        if (Array.isArray(cloudState.pinnedRules)) {
          try {
            const jsonPins = JSON.stringify(cloudState.pinnedRules);
            localStorage.setItem('steno_pinned_eval_rules', jsonPins);
            localStorage.setItem('rp_pinned_eval_rules_v1', jsonPins);
          } catch (e) {}
        }
        if (!scopeUid || scopeUid === 'guest') return;
        // Guard against applying another user's cloud state payload
        if (cloudState.ownerUserId && String(cloudState.ownerUserId).toLowerCase().trim() !== scopeUid) return;

        // Hydrate Daily Practice Goal target from Google Sheets so it persists across re-login
        const serverDailyGoal = parseInt(
          cloudState.dailyGoalTarget ?? cloudState.DailyGoalTarget ?? (cloudState.customPrefs && cloudState.customPrefs.dailyGoalTarget) ?? 0,
          10
        );
        if (uidRaw && serverDailyGoal >= 50 && serverDailyGoal <= 25000) {
          localStorage.setItem(`rp_daily_goal_${uidRaw}`, String(serverDailyGoal));
          if (typeof window.renderDailyPracticeGoalUI === 'function') {
            window.renderDailyPracticeGoalUI();
          }
        }

        // Hydrate Best Streak from Google Sheets
        const serverBestStreak = parseInt(cloudState.bestStreak || 0, 10);
        if (uidRaw && serverBestStreak > 0) {
          const localBest = parseInt(localStorage.getItem(`rp_best_streak_${uidRaw}`) || '0', 10) || 0;
          if (serverBestStreak > localBest) {
            localStorage.setItem(`rp_best_streak_${uidRaw}`, String(serverBestStreak));
          }
        }

        const _isLegacySeedWeak = (item) => typeof window.isLegacySeededWeakWordGlobal === 'function' ? window.isLegacySeededWeakWordGlobal(item) : false;
        const _isLegacySeedMcq = (b) => typeof window.isLegacySeededCbtMcqGlobal === 'function' ? window.isLegacySeededCbtMcqGlobal(b) : false;
        let _needsCloudCleanSync = false;

        if (Array.isArray(cloudState.weakOutlinesVault)) {
          const weakKey = `rp_skill_weak_outlines_vault_v1::${scopeUid}`;
          let localVault = [];
          try { localVault = JSON.parse(localStorage.getItem(weakKey) || '[]'); } catch (e) {}
          const rawCloudCount = cloudState.weakOutlinesVault.length;
          const cleanCloudWeak = cloudState.weakOutlinesVault.filter(x =>
            x && !_isLegacySeedWeak(x) && (!x.ownerUserId || String(x.ownerUserId).toLowerCase().trim() === scopeUid)
          );
          if (cleanCloudWeak.length !== rawCloudCount) _needsCloudCleanSync = true;
          const isGenericTyped = (t) => {
            const s = String(t || '').trim().toLowerCase();
            return !s || s === '-' || s === 'omitted' || s === 'omitted / wrong';
          };
          const getWeakKey = (item) => {
            const wLow = String(item.word || '').trim().toLowerCase();
            const rawSrc = String(item.sourceType || (Array.isArray(item.sourceTypes) && item.sourceTypes[0]) || '').trim().toLowerCase();
            const srcNorm = (rawSrc === 'audio' || rawSrc === 'pitman' || rawSrc === 'typing') ? rawSrc : '';
            return srcNorm ? `${wLow}::${srcNorm}` : wLow;
          };
          const resolveMasterStateByTs = (a, b) => {
            const aMasterMs = Number(a?.masteredAtMs) || (a?.mastered ? (Number(a?.updatedAtMs) || 1) : 0);
            const bMasterMs = Number(b?.masteredAtMs) || (b?.mastered ? (Number(b?.updatedAtMs) || 1) : 0);
            const aUpdMs = Math.max(Number(a?.updatedAtMs) || 0, aMasterMs, Number(a?.lastMissedAtMs) || 0);
            const bUpdMs = Math.max(Number(b?.updatedAtMs) || 0, bMasterMs, Number(b?.lastMissedAtMs) || 0);
            if (bUpdMs > aUpdMs) {
              return {
                mastered: Boolean(b?.mastered),
                masteredAtMs: b?.mastered ? Math.max(aMasterMs, bMasterMs) : 0,
                updatedAtMs: bUpdMs
              };
            }
            if (aUpdMs > bUpdMs) {
              return {
                mastered: Boolean(a?.mastered),
                masteredAtMs: a?.mastered ? Math.max(aMasterMs, bMasterMs) : 0,
                updatedAtMs: aUpdMs
              };
            }
            const mastered = Boolean(a?.mastered || b?.mastered);
            return {
              mastered,
              masteredAtMs: mastered ? Math.max(aMasterMs, bMasterMs) : 0,
              updatedAtMs: Math.max(aUpdMs, bUpdMs)
            };
          };
          const mergedMap = new Map();
          cleanCloudWeak.forEach(item => {
            if (item && item.word) {
              const k = getWeakKey(item);
              const wCount = Number(item.wrongCount ?? item.count) || 1;
              const cCount = Number(item.correctCount) || 0;
              mergedMap.set(k, { ...item, count: wCount, wrongCount: wCount, correctCount: cCount, ownerUserId: scopeUid });
            }
          });
          (Array.isArray(localVault) ? localVault : []).filter(x => !_isLegacySeedWeak(x)).forEach(item => {
            if (item && item.word) {
              const exactKey = getWeakKey(item);
              const fallbackWordKey = String(item.word).trim().toLowerCase();
              const matchedKey = mergedMap.has(exactKey) ? exactKey : (mergedMap.has(fallbackWordKey) ? fallbackWordKey : exactKey);
              const prev = mergedMap.get(matchedKey);
              if (!prev) {
                const wCount = Number(item.wrongCount ?? item.count) || 1;
                mergedMap.set(exactKey, { ...item, count: wCount, wrongCount: wCount, correctCount: Number(item.correctCount) || 0, ownerUserId: scopeUid });
              } else {
                const maxWrong = Math.max(Number(prev.wrongCount ?? prev.count) || 1, Number(item.wrongCount ?? item.count) || 1);
                const maxCorrect = Math.max(Number(prev.correctCount) || 0, Number(item.correctCount) || 0);
                const mergedSources = Array.from(new Set([
                  ...(Array.isArray(prev.sourceTypes) ? prev.sourceTypes : (prev.sourceType ? [prev.sourceType] : [])),
                  ...(Array.isArray(item.sourceTypes) ? item.sourceTypes : (item.sourceType ? [item.sourceType] : []))
                ]));
                const bestTyped = !isGenericTyped(item.typed) ? item.typed : (!isGenericTyped(prev.typed) ? prev.typed : (item.typed || prev.typed || 'Omitted'));
                const resolvedMaster = resolveMasterStateByTs(prev, item);
                const nextKey = exactKey.includes('::') ? exactKey : matchedKey;
                if (matchedKey !== nextKey) mergedMap.delete(matchedKey);
                mergedMap.set(nextKey, {
                  ...prev,
                  ...item,
                  count: maxWrong,
                  wrongCount: maxWrong,
                  correctCount: maxCorrect,
                  mastered: resolvedMaster.mastered,
                  masteredAtMs: resolvedMaster.masteredAtMs,
                  updatedAtMs: resolvedMaster.updatedAtMs,
                  lastMissedAtMs: Math.max(Number(prev.lastMissedAtMs) || 0, Number(item.lastMissedAtMs) || 0),
                  typed: bestTyped,
                  ...(mergedSources.length > 0 ? { sourceType: item.sourceType || prev.sourceType || mergedSources[0], sourceTypes: mergedSources } : {}),
                  ownerUserId: scopeUid
                });
              }
            }
          });
          localStorage.setItem(weakKey, JSON.stringify(Array.from(mergedMap.values()).slice(0, 1000)));
          if (typeof window.invalidateWeakVaultMemoCache === 'function') window.invalidateWeakVaultMemoCache();
          if (portalState.activeTab === 'weak-vault' && typeof window.renderDashboardWeakOutlinesVault === 'function') {
            window.renderDashboardWeakOutlinesVault();
          }
          if (portalState.activeTab === 'dashboard' && !_inFlightDashboardSyncPromise && typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') {
            window.renderDashboardWeeklyErrorTrendSummary(true);
          }
        }
        if (Array.isArray(cloudState.cbtBookmarkedMcqs)) {
          const bmKey = `rp_skill_cbt_saved_mcqs_v1::${scopeUid}`;
          let localBm = [];
          try { localBm = JSON.parse(localStorage.getItem(bmKey) || '[]'); } catch (e) {}
          const rawCloudBmCount = cloudState.cbtBookmarkedMcqs.length;
          const cleanCloudBm = cloudState.cbtBookmarkedMcqs.filter(b =>
            !_isLegacySeedMcq(b) && (!b?.ownerUserId || String(b.ownerUserId).toLowerCase().trim() === scopeUid)
          );
          if (cleanCloudBm.length !== rawCloudBmCount) _needsCloudCleanSync = true;
          const normalizeMcqKey = (item) => {
            if (!item || typeof item !== 'object') return '';
            const qStr = String(item.q || item.qEn || item.question || item.qHi || '').trim().toLowerCase();
            if (qStr) return `q::${qStr}`;
            const idStr = String(item.id || '').trim().toLowerCase();
            return idStr ? `id::${idStr}` : '';
          };
          const normalizeMcqShape = (item) => {
            const qText = String(item.q || item.qEn || item.question || item.qHi || '').trim();
            const rawAns = item.answer !== undefined ? item.answer : (item.correctIndex !== undefined ? item.correctIndex : item.correctOption);
            const parsedAns = (rawAns !== undefined && rawAns !== null && rawAns !== '' && Number.isFinite(Number(rawAns))) ? Number(rawAns) : 0;
            return {
              ...item,
              q: qText,
              qEn: item.qEn || qText,
              testTitle: item.testTitle || item.examTitle || 'CBT Mock',
              answer: parsedAns,
              correctIndex: parsedAns,
              ownerUserId: scopeUid
            };
          };
          const bmMap = new Map();
          cleanCloudBm.forEach(b => {
            const k = normalizeMcqKey(b);
            if (k) bmMap.set(k, normalizeMcqShape(b));
          });
          (Array.isArray(localBm) ? localBm : []).filter(b => !_isLegacySeedMcq(b)).forEach(b => {
            const k = normalizeMcqKey(b);
            if (k) bmMap.set(k, { ...(bmMap.get(k) || {}), ...normalizeMcqShape(b) });
          });
          localStorage.setItem(bmKey, JSON.stringify(Array.from(bmMap.values()).slice(0, 300)));
          if (typeof updateCbtRevisionCountsUI === 'function') updateCbtRevisionCountsUI();
        }
        if (Array.isArray(cloudState.cbtMistakeBank)) {
          const mbKey = `rp_skill_cbt_mistake_bank_v1::${scopeUid}`;
          let localMb = [];
          try { localMb = JSON.parse(localStorage.getItem(mbKey) || '[]'); } catch (e) {}
          const normalizeMbKey = (item) => {
            if (!item || typeof item !== 'object') return '';
            const qStr = String(item.q || item.qEn || item.question || item.qHi || '').trim().toLowerCase();
            if (qStr) return `q::${qStr}`;
            const idStr = String(item.id || '').trim().toLowerCase();
            return idStr ? `id::${idStr}` : '';
          };
          const normalizeMbShape = (item) => {
            const qText = String(item.q || item.qEn || item.question || item.qHi || '').trim();
            const rawAns = item.answer !== undefined ? item.answer : (item.correctIndex !== undefined ? item.correctIndex : item.correctOption);
            const parsedAns = (rawAns !== undefined && rawAns !== null && rawAns !== '' && Number.isFinite(Number(rawAns))) ? Number(rawAns) : 0;
            return {
              ...item,
              q: qText,
              qEn: item.qEn || qText,
              testTitle: item.testTitle || item.examTitle || 'CBT Mock',
              answer: parsedAns,
              correctIndex: parsedAns,
              wrongCount: Number(item.wrongCount ?? item.count ?? 1) || 1,
              ownerUserId: scopeUid
            };
          };
          const mbMap = new Map();
          cloudState.cbtMistakeBank
            .filter(m => m && (!m.ownerUserId || String(m.ownerUserId).toLowerCase().trim() === scopeUid))
            .forEach(m => {
              const k = normalizeMbKey(m);
              if (k) mbMap.set(k, normalizeMbShape(m));
            });
          (Array.isArray(localMb) ? localMb : []).forEach(m => {
            const k = normalizeMbKey(m);
            if (k) mbMap.set(k, { ...(mbMap.get(k) || {}), ...normalizeMbShape(m) });
          });
          localStorage.setItem(mbKey, JSON.stringify(Array.from(mbMap.values()).slice(0, 300)));
          if (typeof updateCbtRevisionCountsUI === 'function') updateCbtRevisionCountsUI();
        }
        if (_needsCloudCleanSync && typeof syncUserCloudStateToBackend === 'function') {
          syncUserCloudStateToBackend();
        }
        if (cloudState.weeklyStudyPlanner && typeof cloudState.weeklyStudyPlanner === 'object') {
          const planKey = `rp_skill_weekly_study_planner_v1::${scopeUid}`;
          const srvPlan = cloudState.weeklyStudyPlanner;
          let localPlan = null;
          try {
            const rawLocal = localStorage.getItem(planKey);
            if (rawLocal) localPlan = JSON.parse(rawLocal);
          } catch (e) {}
          const srvTs = Number(srvPlan.updatedAt || 0);
          const locTs = Number(localPlan?.updatedAt || 0);
          const preferLocal = Boolean(localPlan && locTs > srvTs);
          const mergedCustomByDay = {};
          const srvCustom = (srvPlan.customTasksByDay && typeof srvPlan.customTasksByDay === 'object') ? srvPlan.customTasksByDay : {};
          const locCustom = (localPlan && localPlan.customTasksByDay && typeof localPlan.customTasksByDay === 'object') ? localPlan.customTasksByDay : {};
          const allDays = new Set([...Object.keys(srvCustom), ...Object.keys(locCustom)]);
          allDays.forEach(dKey => {
            const byId = new Map();
            (Array.isArray(srvCustom[dKey]) ? srvCustom[dKey] : []).forEach(t => { if (t && t.id) byId.set(String(t.id), t); });
            (Array.isArray(locCustom[dKey]) ? locCustom[dKey] : []).forEach(t => { if (t && t.id) byId.set(String(t.id), t); });
            const arr = Array.from(byId.values());
            if (arr.length > 0) mergedCustomByDay[dKey] = arr;
          });
          const mergedPlan = preferLocal
            ? {
                ...srvPlan,
                ...localPlan,
                presetLoaded: Boolean(localPlan.presetLoaded || srvPlan.presetLoaded),
                customTasksByDay: mergedCustomByDay,
                completedMap: { ...(srvPlan.completedMap || {}), ...(localPlan.completedMap || {}) }
              }
            : {
                ...(localPlan || {}),
                ...srvPlan,
                presetLoaded: Boolean(srvPlan.presetLoaded || (localPlan && localPlan.presetLoaded)),
                customTasksByDay: mergedCustomByDay,
                completedMap: { ...((localPlan && localPlan.completedMap) || {}), ...(srvPlan.completedMap || {}) }
              };
          localStorage.setItem(planKey, JSON.stringify(mergedPlan));
          if (typeof window.renderWeeklyStudyPlanner === 'function') window.renderWeeklyStudyPlanner();
        }
        if (Array.isArray(cloudState.bookWishlist)) {
          try {
            const locW = JSON.parse(localStorage.getItem('rp_book_wishlist_v1') || '[]');
            const mergedW = Array.from(new Set([...cloudState.bookWishlist.map(String), ...(Array.isArray(locW) ? locW.map(String) : [])])).slice(-100);
            localStorage.setItem('rp_book_wishlist_v1', JSON.stringify(mergedW));
            const wb = document.getElementById('books-wishlist-count');
            if (wb) wb.textContent = String(mergedW.length);
          } catch (_e) {}
        }
        if (Array.isArray(cloudState.savedCatalogBookmarks)) {
          try {
            const locSb = JSON.parse(localStorage.getItem('rp_saved_bookmarks_v1') || '[]');
            const mergedSb = Array.from(new Set([...cloudState.savedCatalogBookmarks.map(String), ...(Array.isArray(locSb) ? locSb.map(String) : [])])).slice(-300);
            localStorage.setItem('rp_saved_bookmarks_v1', JSON.stringify(mergedSb));
          } catch (_e) {}
        }
        if (Array.isArray(cloudState.recentCatalogItems) && cloudState.recentCatalogItems.length > 0) {
          try {
            const locRc = JSON.parse(localStorage.getItem('rp_recent_items_v1') || '[]');
            if (!Array.isArray(locRc) || locRc.length === 0) {
              localStorage.setItem('rp_recent_items_v1', JSON.stringify(cloudState.recentCatalogItems.slice(0, 25)));
            }
          } catch (_e) {}
        }
        if (cloudState.videoResumeMap && typeof cloudState.videoResumeMap === 'object' && !Array.isArray(cloudState.videoResumeMap)) {
          try {
            const rawVr = JSON.parse(localStorage.getItem('rp_video_resume_v1') || '{}');
            const locVr = (rawVr && typeof rawVr === 'object' && !Array.isArray(rawVr)) ? rawVr : {};
            const mergedVr = { ...cloudState.videoResumeMap, ...locVr };
            Object.keys(cloudState.videoResumeMap).forEach((k) => {
              mergedVr[k] = Math.max(Number(cloudState.videoResumeMap[k] || 0), Number(locVr[k] || 0));
            });
            localStorage.setItem('rp_video_resume_v1', JSON.stringify(Object.fromEntries(Object.entries(mergedVr).slice(-60))));
          } catch (_e) {}
        }
        if (cloudState.pdfLastPageMap && typeof cloudState.pdfLastPageMap === 'object' && !Array.isArray(cloudState.pdfLastPageMap)) {
          try {
            const rawPp = JSON.parse(localStorage.getItem('rp_pdf_last_page_v1') || '{}');
            const locPp = (rawPp && typeof rawPp === 'object' && !Array.isArray(rawPp)) ? rawPp : {};
            const mergedPp = { ...cloudState.pdfLastPageMap, ...locPp };
            localStorage.setItem('rp_pdf_last_page_v1', JSON.stringify(Object.fromEntries(Object.entries(mergedPp).slice(-60))));
          } catch (_e) {}
        }
        if (cloudState.pyramidConfig && typeof cloudState.pyramidConfig === 'object') {
          try {
            if (!localStorage.getItem('rp_pyramid_config_v1')) {
              localStorage.setItem('rp_pyramid_config_v1', JSON.stringify(cloudState.pyramidConfig));
            }
          } catch (_e) {}
        }
        if (cloudState.portalEnhancementPrefs && typeof cloudState.portalEnhancementPrefs === 'object') {
          const ep = cloudState.portalEnhancementPrefs;
          try {
            if (ep.audioPrefs && typeof ep.audioPrefs === 'object') localStorage.setItem('rp_audio_prefs_v1', JSON.stringify(ep.audioPrefs));
            if (typeof ep.cue321 === 'boolean') localStorage.setItem('rp_dictation_321_cue_v1', ep.cue321 ? '1' : '0');
            if (Number.isFinite(Number(ep.videoSpeed))) localStorage.setItem('rp_video_speed_pref_v1', String(ep.videoSpeed));
            if (ep.readingPreset && typeof ep.readingPreset === 'object') localStorage.setItem('rp_reading_preset_v1', JSON.stringify(ep.readingPreset));
            if (typeof ep.videoAudioOnlyDefault === 'boolean') localStorage.setItem('rp_vc_audio_only_default_v1', ep.videoAudioOnlyDefault ? '1' : '0');
            if (ep.catalogDailyGoal && typeof ep.catalogDailyGoal === 'object' && !localStorage.getItem('rp_daily_goal_v1')) {
              localStorage.setItem('rp_daily_goal_v1', JSON.stringify(ep.catalogDailyGoal));
            }
          } catch (_e) {}
        }
      } catch (e) {}
    }

export const NOTIFICATION_TTL_24H_MS = 7 * 24 * 60 * 60 * 1000;

export const NOTIFICATION_TTL_7D_MS = NOTIFICATION_TTL_24H_MS;

export function scanAndNotifyRecentUploads24h(dashRes) {
      if (!dashRes || typeof pushPortalNotification !== 'function') return;
      const nowMs = Date.now();
      let notifiedMap = {};
      try {
        notifiedMap = JSON.parse(localStorage.getItem('steno_notified_upload_ids_24h') || '{}') || {};
      } catch (e) { notifiedMap = {}; }

      // Prune notified IDs older than 7 days
      Object.keys(notifiedMap).forEach(k => {
        if (nowMs - Number(notifiedMap[k] || 0) > NOTIFICATION_TTL_7D_MS) {
          delete notifiedMap[k];
        }
      });

      const parseItemTimeMs = (item) => {
        const raw = item._uploadTimestamp || item.UploadedDate || item.CreatedDate || item.PostedDate || item.CreatedAt || item.createdAt || item.timestamp;
        if (!raw || raw === '-') return 0;
        if (typeof raw === 'number') return raw;
        const parsed = new Date(raw).getTime();
        return isNaN(parsed) ? 0 : parsed;
      };

      const mapTypeToTab = (t) => {
        const norm = String(t || '').toLowerCase().replace(/[-_\s]/g, '');
        if (norm.includes('audio')) return 'audio';
        if (norm.includes('pitman')) return 'pitman';
        if (norm.includes('typingtest') || norm === 'typing') return 'typingtest';
        if (norm.includes('learning')) return 'learningtyping';
        if (norm.includes('cbt')) return 'cbttest';
        if (norm.includes('videocourse')) return 'videocourse';
        if (norm.includes('word')) return 'words';
        if (norm.includes('pdf')) return 'pdf';
        return 'dashboard';
      };

      let addedNew = false;
      const pendingAlerts = [];

      const formatMaterialTypeLabel = (t) => {
        const norm = String(t || '').toLowerCase().replace(/[-_\s]/g, '');
        if (norm.includes('audio')) return 'Audio Dictation';
        if (norm.includes('pitman')) return 'Pitman Exercise';
        if (norm.includes('learning')) return 'Learning Passage';
        if (norm.includes('typing')) return 'Typing Test';
        if (norm.includes('cbt')) return 'CBT Exam';
        if (norm.includes('video')) return 'Video Lecture';
        if (norm.includes('word')) return 'Shorthand Word';
        if (norm.includes('pdf')) return 'PDF Material';
        return 'Study Material';
      };

      // 1. Check uploaded Materials (within last 7 days)
      if (Array.isArray(dashRes.materials)) {
        dashRes.materials.forEach(m => {
          const id = String(m.ID || m.id || '');
          if (!id || notifiedMap[id]) return;
          const tMs = parseItemTimeMs(m);
          if (tMs > 0 && (nowMs - tMs) <= NOTIFICATION_TTL_7D_MS) {
            notifiedMap[id] = tMs;
            addedNew = true;
            const typeLabel = formatMaterialTypeLabel(m.Type || m.type);
            const categoryLabel = (m.Subtab && m.Subtab !== '-') ? String(m.Subtab).trim() : 'General';
            const mediumLabel = (m.Medium && m.Medium !== '-') ? String(m.Medium).trim() : '';
            const metaParts = [categoryLabel, mediumLabel].filter(Boolean).join(' · ');
            pendingAlerts.push({
              id: 'UP-' + id,
              type: 'upload',
              icon: 'fa-cloud-arrow-up',
              color: '#2563eb',
              title: `New ${typeLabel}: ${m.Title || 'Study Material'}`,
              body: metaParts || 'Available now',
              targetTab: mapTypeToTab(m.Type || m.type),
              createdAtMs: tMs
            });
          }
        });
      }

      // 2. Check uploaded Homework (within last 7 days)
      if (Array.isArray(dashRes.homework)) {
        dashRes.homework.forEach(h => {
          const id = String(h.ID || h.id || '');
          if (!id || notifiedMap[id]) return;
          const tMs = parseItemTimeMs(h);
          if (tMs > 0 && (nowMs - tMs) <= NOTIFICATION_TTL_7D_MS) {
            notifiedMap[id] = tMs;
            addedNew = true;
            pendingAlerts.push({
              id: 'HW-' + id,
              type: 'homework',
              icon: 'fa-book-open',
              color: '#10b981',
              title: `New Homework: ${h.Title || 'Daily Practice'}`,
              body: `${h.Details && h.Details !== '-' ? String(h.Details).slice(0, 90) : 'Check Dashboard Homework Tracer.'}`,
              targetTab: 'dashboard',
              createdAtMs: tMs
            });
          }
        });
      }

      // 3. Check uploaded Announcements & Live Alerts (within last 7 days)
      if (Array.isArray(dashRes.announcements)) {
        dashRes.announcements.forEach(a => {
          const id = String(a.ID || a.id || '');
          if (!id || notifiedMap[id]) return;
          const tMs = parseItemTimeMs(a);
          if (tMs > 0 && (nowMs - tMs) <= NOTIFICATION_TTL_7D_MS) {
            notifiedMap[id] = tMs;
            addedNew = true;
            pendingAlerts.push({
              id: 'ANN-' + id,
              type: 'announcement',
              icon: 'fa-bullhorn',
              color: '#f59e0b',
              title: `Live Alert: ${a.Title || 'Notice'}`,
              body: `${a.Content && a.Content !== '-' ? String(a.Content).slice(0, 90) : 'View on Dashboard Notice Board.'}`,
              targetTab: 'dashboard',
              createdAtMs: tMs
            });
          }
        });
      }

      // 4. Check Scheduled Live Tests (Upcoming, Live Now, or Ended within 7 days)
      const cu = portalState.currentUser || {};
      const isAdminUser = ['admin', 'superadmin'].includes(String(cu.role || '').toLowerCase());
      const myBatchList = String(cu.batch || cu.Batch || 'RP-Trail')
        .split(/[,;|]+/)
        .map(b => b.trim().toLowerCase())
        .filter(Boolean);
      const monBatches = (typeof window.getUserMonitorBatchesList === 'function' && cu.userId)
        ? window.getUserMonitorBatchesList(cu.userId).map(b => String(b || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const myBatchSet = new Set([...myBatchList, ...monBatches]);
      const rawLiveTests = Array.isArray(dashRes.scheduledLiveTests) && dashRes.scheduledLiveTests.length > 0
        ? dashRes.scheduledLiveTests
        : (typeof window.getScheduledLiveTestsList === 'function' ? window.getScheduledLiveTestsList() : []);
      if (Array.isArray(rawLiveTests) && rawLiveTests.length > 0) {
        rawLiveTests.forEach((lt) => {
          const ltId = String(lt && lt.id || '').trim();
          if (!ltId) return;
          const tb = String(lt.targetBatch || 'ALL').trim();
          if (!isAdminUser && tb && tb.toUpperCase() !== 'ALL' && !myBatchSet.has(tb.toLowerCase())) return;
          const sMs = new Date(lt.startTime).getTime();
          const eMs = new Date(lt.endTime).getTime();
          if (isNaN(sMs) || isNaN(eMs)) return;
          if ((nowMs - eMs) > NOTIFICATION_TTL_7D_MS) return;
          const phase = nowMs < sMs ? 'UPCOMING' : (nowMs < eMs ? 'LIVE' : 'ENDED');
          const notifKey = `LT-${ltId}-${phase}`;
          if (notifiedMap[notifKey]) return;
          notifiedMap[notifKey] = nowMs;
          addedNew = true;
          const startStr = new Date(sMs).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          const endStr = new Date(eMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const batchTag = (!tb || tb.toUpperCase() === 'ALL') ? 'All-India Open' : `Batch: ${tb}`;
          const titlePrefix = phase === 'LIVE' ? 'LIVE NOW' : (phase === 'UPCOMING' ? 'Upcoming Live Test' : 'Live Test Ended');
          pendingAlerts.push({
            id: notifKey,
            type: 'livetest',
            icon: 'fa-satellite-dish',
            color: phase === 'LIVE' ? '#dc2626' : (phase === 'UPCOMING' ? '#d97706' : '#059669'),
            title: `${titlePrefix}: ${lt.title || 'Scheduled Live Test'}`,
            body: `${batchTag} • Window: ${startStr} – ${endStr}. Tap to open Live Tests.`,
            targetTab: 'livetests',
            createdAtMs: Math.min(nowMs, Math.max(sMs - 3600000, nowMs - 60000))
          });
        });
      }

      // Telegram links are displayed compactly in the notification drawer footer bar instead of flooding the alert list.

      if (pendingAlerts.length > 0) {
        if (typeof pushPortalNotificationsBatch === 'function') {
          pushPortalNotificationsBatch(pendingAlerts);
        } else {
          pendingAlerts.forEach(alert => pushPortalNotification(alert));
        }
      }

      if (addedNew) {
        try {
          localStorage.setItem('steno_notified_upload_ids_24h', JSON.stringify(notifiedMap));
        } catch (e) {}
      }
    }

export function isMaterialTypeMatch(mType, targetType) {
      const m = String(mType || '').toLowerCase().replace(/[-_\s]/g, '');
      const t = String(targetType || '').toLowerCase().replace(/[-_\s]/g, '');
      if (m === t) return true;
      if ((t === 'videocourse' || t === 'videocourses') &&
          (m === 'videocourse' || m === 'videocourses')) {
        return true;
      }
      if ((t === 'video' || t === 'videos' || t === 'referencevideo') &&
          (m === 'video' || m === 'videos' || m === 'referencevideo')) {
        return true;
      }
      if ((t === 'pdf' || t === 'pdfs') && (m === 'pdf' || m === 'pdfs')) return true;
      if ((t === 'audio' || t === 'audios') && (m === 'audio' || m === 'audios')) return true;
      if ((t === 'word' || t === 'words') && (m === 'word' || m === 'words')) return true;
      if ((t === 'pitman' || t === 'pitmanbook' || t === 'pitmanbooks') && (m === 'pitman' || m === 'pitmanbook' || m === 'pitmanbooks')) return true;
      if ((t === 'typingtest' || t === 'typing') && (m === 'typingtest' || m === 'typing')) return true;
      if ((t === 'learningtyping' || t === 'learning') && (m === 'learningtyping' || m === 'learning')) return true;
      if ((t === 'cbttest' || t === 'cbt') && (m === 'cbttest' || m === 'cbt')) return true;
      return false;
    }

export function isMaterialPublishedAndVisible(item, nowMsInput) {
      if (!item || typeof item !== 'object') return false;
      const nowMs = (typeof nowMsInput === 'number' && Number.isFinite(nowMsInput)) ? nowMsInput : Date.now();
      const rawStatus = String(item.Status || item.status || item.PublishStatus || item.publishStatus || '').trim().toLowerCase();
      if (
        rawStatus === 'draft' ||
        rawStatus === 'unpublished' ||
        rawStatus === 'hidden' ||
        rawStatus === 'archived' ||
        rawStatus === 'deleted' ||
        rawStatus === 'inactive' ||
        rawStatus === 'scheduled'
      ) {
        return false;
      }
      const isFalseFlag = (v) => {
        if (v === false || v === 0) return true;
        if (typeof v === 'string') {
          const s = v.trim().toLowerCase();
          return s === 'false' || s === '0' || s === 'no' || s === 'off';
        }
        return false;
      };
      if (isFalseFlag(item.Published) || isFalseFlag(item.published) || isFalseFlag(item.IsPublished) || isFalseFlag(item.isPublished)) {
        return false;
      }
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
      const autoDays = parseInt(String(item.AutoDeleteDays || item.autoDeleteDays || '').trim(), 10) || 0;
      const createdStr = String(item.CreatedDate || item.PostedDate || item.UploadedDate || item.createdAt || '').trim();
      if (autoDays > 0 && createdStr && createdStr !== '-') {
        const cMs = new Date(createdStr).getTime();
        if (!isNaN(cMs) && (nowMs - cMs) >= (autoDays * 86400000)) return false;
      }
      return true;
    }
if (typeof window !== 'undefined') {
  window.isMaterialPublishedAndVisible = isMaterialPublishedAndVisible;
}

export function _mergeSingleMaterialPreservingHydrated(prevMat, normMat) {
      if (!normMat || typeof normMat !== 'object') return prevMat || normMat;
      if (!prevMat || typeof prevMat !== 'object') return normMat;
      const merged = { ...normMat };
      const isBlankOrPlaceholder = (v) => {
        const s = String(v ?? '').trim();
        return !s || s === '-' || _isDeferredPayloadRef(s);
      };
      ['ContentOrUrl', 'ThumbnailUrl', 'VoiceUrl', 'AudioUrl', 'AttachedPdfUrl', 'QuestionsUrl'].forEach((fld) => {
        if (isBlankOrPlaceholder(merged[fld]) && !isBlankOrPlaceholder(prevMat[fld])) {
          merged[fld] = prevMat[fld];
        }
      });
      if (!Number(merged.AudioBaseWpm) && Number(prevMat.AudioBaseWpm) >= 40) {
        merged.AudioBaseWpm = Number(prevMat.AudioBaseWpm);
      }
      if ((!Array.isArray(merged.Questions) || !merged.Questions.length) && Array.isArray(prevMat.Questions) && prevMat.Questions.length) {
        merged.Questions = prevMat.Questions;
      }
      if ((!Array.isArray(merged.CbtQuestions) || !merged.CbtQuestions.length) && Array.isArray(prevMat.CbtQuestions) && prevMat.CbtQuestions.length) {
        merged.CbtQuestions = prevMat.CbtQuestions;
      }
      if ((!Array.isArray(merged.MergedAudioTracks) || !merged.MergedAudioTracks.length) && Array.isArray(prevMat.MergedAudioTracks) && prevMat.MergedAudioTracks.length) {
        merged.MergedAudioTracks = prevMat.MergedAudioTracks;
      }
      const incExtra = String(merged.ExtraMetaJson ?? '').trim();
      const prevExtra = String(prevMat.ExtraMetaJson ?? '').trim();
      if ((!incExtra || incExtra === '-') && prevExtra && prevExtra !== '-') {
        merged.ExtraMetaJson = prevMat.ExtraMetaJson;
      }
      // Never revert an unredacted live/unlocked material back to Locked: true during catalog sync
      const prevWasUnlocked = prevMat.Locked === false || prevMat.Locked === 'false';
      const hasRichPayload = !isBlankOrPlaceholder(merged.ContentOrUrl) ||
        !isBlankOrPlaceholder(merged.ThumbnailUrl) ||
        !isBlankOrPlaceholder(merged.VoiceUrl || merged.AudioUrl) ||
        (Array.isArray(merged.MergedAudioTracks) && merged.MergedAudioTracks.length > 0) ||
        (Array.isArray(merged.Questions) && merged.Questions.length > 0);
      if (prevWasUnlocked && hasRichPayload) {
        merged.Locked = false;
      }
      return merged;
    }

export function mergeMaterialsByType(type, incomingMaterials, incomingSubtabs, options = {}) {
      const normType = String(type || '').toLowerCase().trim();
      if (Array.isArray(incomingMaterials)) {
        const prevById = new Map();
        (portalState.materialsData || []).forEach((pm) => {
          const pid = String((pm && (pm.ID || pm.id)) || '').trim().toLowerCase();
          if (pid) prevById.set(pid, pm);
        });
        const normalizedIncoming = incomingMaterials.map((rawM) => {
          const norm = normalizeMaterialRecord(rawM);
          const pid = String((norm && (norm.ID || norm.id)) || '').trim().toLowerCase();
          return (pid && prevById.has(pid))
            ? _mergeSingleMaterialPreservingHydrated(prevById.get(pid), norm)
            : norm;
        });
        if (!normType || normType === 'all') {
          portalState.materialsData = normalizedIncoming;
        } else {
          const incomingIds = new Set(
            normalizedIncoming
              .map((m) => String((m && (m.ID || m.id)) || '').trim().toLowerCase())
              .filter(Boolean)
          );
          const others = (portalState.materialsData || []).filter((m) => {
            if (!m) return false;
            const pid = String(m.ID || m.id || '').trim().toLowerCase();
            if (!isMaterialTypeMatch(m.Type || m.type, normType)) return true;
            // Only preserve live-test-hydrated items of the same type if excluded from redacted catalog response
            return Boolean(pid && !incomingIds.has(pid) && (m._isLiveTestHydrated || m.liveTestId));
          });
          portalState.materialsData = [...others, ...normalizedIncoming];
        }
        if (portalState.globalData) portalState.globalData.materials = portalState.materialsData;
      }
      if (Array.isArray(incomingSubtabs)) {
        const normalizedSubs = incomingSubtabs.map(normalizeSubtabRecord);
        if (!normType || normType === 'all') {
          portalState.subtabsData = normalizedSubs;
        } else {
          const otherSubs = (portalState.subtabsData || []).filter(s => !isMaterialTypeMatch(s.Type || s.type, normType));
          portalState.subtabsData = [...otherSubs, ...normalizedSubs];
        }
        if (portalState.globalData) portalState.globalData.subtabs = portalState.subtabsData;
      }
      if (!options || !options.skipCache) {
        saveFastPortalCache();
      }
    }

onDomReady(() => {
      const safeBoot = (fn) => { try { fn(); } catch (err) { console.warn('[RP Skill boot]', err); } };
      safeBoot(() => initAppTheme());
      safeBoot(() => registerPwaServiceWorker());
      safeBoot(() => hydrateFastPortalCache());
      safeBoot(() => initApp());
      safeBoot(() => {
        const hasVisibleView = Array.from(document.querySelectorAll('.app-view')).some((el) => {
          const st = el.style?.display;
          return el.classList.contains('active-view') || (st && st !== 'none');
        });
        if (!hasVisibleView) {
          if (typeof renderAuthView === 'function') {
            renderAuthView();
          } else {
            const authEl = document.getElementById('view-auth');
            if (authEl) {
              authEl.classList.add('active-view');
              authEl.style.display = 'block';
            }
          }
        }
      });
      if (!hasActivePortalSession(portalState.currentUser)) {
        safeBoot(() => fetchPublicFooterStats());
      } else {
        // Hydrate cached footer stats immediately for 0ms paint; getDashboardData (already in flight) updates authoritative counts without a redundant Apps Script call
        safeBoot(() => fetchPublicFooterStats(false, true));
      }
      requestAnimationFrame(() => {
        setTimeout(() => {
          safeBoot(() => injectClearIconsToInputs());
          safeBoot(() => renderGlobalWatermark());
        }, 0);
      });

      window.addEventListener('online', () => updateOnlineStatus(false));
      window.addEventListener('offline', () => updateOnlineStatus(false));
      safeBoot(() => updateOnlineStatus(true));

      const syncFsStatusAndTaskbar = () => {
        const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
        document.body.classList.toggle('rp-native-fs-active', isFs);
        const stillInExamOrViewer = document.body.classList.contains('immersive-fullscreen-lock')
          || document.body.classList.contains('cbt-exam-fullscreen-lock')
          || document.body.classList.contains('rp-learning-practice-active');
        if (!isFs && !stillInExamOrViewer) {
          document.body.style.overflow = 'auto';
        }
        if (typeof window.__syncRpTaskbarSafePadding === 'function') {
          window.__syncRpTaskbarSafePadding();
        }
      };
      document.addEventListener('fullscreenchange', syncFsStatusAndTaskbar);
      document.addEventListener('webkitfullscreenchange', syncFsStatusAndTaskbar);
      let _rpTaskbarResizeRaf = 0;
      window.addEventListener('resize', () => {
        if (_rpTaskbarResizeRaf) return;
        _rpTaskbarResizeRaf = requestAnimationFrame(() => {
          _rpTaskbarResizeRaf = 0;
          if (typeof window.__syncRpTaskbarSafePadding === 'function') {
            window.__syncRpTaskbarSafePadding();
          }
        });
      }, { passive: true });
      safeBoot(() => window.__syncRpTaskbarSafePadding?.());
    });

window.addEventListener("popstate", (event) => {
      if (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning()) {
        if (typeof window.captureActiveExamAutosave === 'function') window.captureActiveExamAutosave();
        if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard(true);
        if (typeof window.promptSaveOrStayBeforeExamExit === 'function') {
          window.promptSaveOrStayBeforeExamExit(() => {
            const learnPractice = document.getElementById('learning-studio-screen-practice');
            const isLearnOpen = Boolean(learnPractice && learnPractice.style.display !== 'none' && (learnPractice.classList.contains('rp-practice-fs-on') || document.body.classList.contains('rp-learning-practice-active')));
            if (window.isCbtExamActive && typeof window.exitCbtExam === 'function') {
              window.exitCbtExam(true);
            } else if (isLearnOpen && typeof window.openLearningStudioSetupScreen === 'function') {
              window.openLearningStudioSetupScreen();
            } else if (typeof window.cancelStenoTest === 'function') {
              window.cancelStenoTest(true);
            } else {
              const targetTab = (event.state && event.state.tab) || 'dashboard';
              navigateTo(targetTab, false);
            }
          });
        }
        return;
      }
      // Close any non-exam viewer/comparison modal when navigating via browser Back/Forward history
      const openReaderModal = document.getElementById('reader-modal');
      if (openReaderModal && openReaderModal.style.display !== 'none') {
        openReaderModal.style.display = 'none';
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
        if (typeof window.exitImmersiveFullscreenLock === 'function') {
          window.exitImmersiveFullscreenLock();
        }
      }
      if (!portalState.currentUser) {
        renderAuthView();
        switchAuthTab('login');
        return;
      }
      const availableTabs = Array.from(document.querySelectorAll('.app-view[id^="view-"]')).map(v => v.id.replace(/^view-/, ''));
      const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const isAdminRole = roleLow === 'admin' || roleLow === 'superadmin';
      const rawHashOrState = (event.state && event.state.tab) ? String(event.state.tab) : String(window.location.hash || '');
      const resolvedPop = resolveInitialPortalTab(rawHashOrState, '', availableTabs, isAdminRole);
      const targetTab = resolvedPop.tab;
      const hasDirty = typeof window.getDirtyScopesInside === 'function' && window.getDirtyScopesInside(null, true).length > 0;
      if (hasDirty && typeof window.confirmDiscardUnsavedChanges === 'function' && targetTab !== portalState.activeTab) {
        const curTab = portalState.activeTab || 'dashboard';
        try { history.pushState({ tab: curTab }, "", `#${curTab}`); } catch (_hs) {}
        window.confirmDiscardUnsavedChanges(null, () => {
          navigateTo(targetTab, false, false, true);
        });
        return;
      }
      navigateTo(targetTab, false);
      if (resolvedPop.profileSubtab && typeof window.switchProfileSubtab === 'function') {
        window.switchProfileSubtab(resolvedPop.profileSubtab);
      }
    });

window.addEventListener("hashchange", () => {
      if (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning()) {
        if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard(true);
        return;
      }
      if (!portalState.currentUser) {
        renderAuthView();
        switchAuthTab('login');
        return;
      }
      const availableTabs = Array.from(document.querySelectorAll('.app-view[id^="view-"]')).map(v => v.id.replace(/^view-/, ''));
      const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
      const isAdminRole = roleLow === 'admin' || roleLow === 'superadmin';
      const resolvedHash = resolveInitialPortalTab(window.location.hash || '', '', availableTabs, isAdminRole);
      if (resolvedHash.tab && resolvedHash.tab !== portalState.activeTab) {
        navigateTo(resolvedHash.tab, false);
      }
      if (resolvedHash.profileSubtab && typeof window.switchProfileSubtab === 'function') {
        window.switchProfileSubtab(resolvedHash.profileSubtab);
      }
    });

export function updateOnlineStatus(isInitialBoot = false) {
      const indicator = document.getElementById('offline-status-indicator');
      if (!navigator.onLine) {
        if (indicator) indicator.style.display = 'flex';
        showToast('⚠️ You are currently offline. Changes are saved locally.');
      } else {
        if (indicator) indicator.style.display = 'none';
        if (isInitialBoot) return;
        try {
          if (typeof flushPendingCloudWrites === 'function') flushPendingCloudWrites();
          if (typeof window.retryFailedTestSubmissionsNow === 'function') {
            window.retryFailedTestSubmissionsNow(true);
          } else if (typeof window.flushFailedTestSubmissionsQueue === 'function') {
            window.flushFailedTestSubmissionsQueue(true);
          }
          if (portalState.currentUser && typeof syncPortalDataInBackground === 'function') {
            syncPortalDataInBackground(false);
          }
        } catch (_syncErr) {}
      }
    }

export function renderGlobalWatermark() {
      const layers = document.querySelectorAll('.global-watermark-layer');
      const text = getWatermarkText();
      
      layers.forEach(layer => {
        layer.setAttribute('aria-hidden', 'true');
        const targetCount = layer.id === 'global-watermark-layer' ? 36 : 25;
        if (layer.dataset && layer.dataset.rpWmText === text && layer.childElementCount === targetCount) {
          return;
        }
        const frag = document.createDocumentFragment();
        for (let i = 0; i < targetCount; i++) {
          const span = document.createElement('span');
          span.className = 'watermark-item';
          span.innerText = text;
          frag.appendChild(span);
        }
        layer.innerHTML = '';
        layer.appendChild(frag);
        if (layer.dataset) {
          layer.dataset.rpWmText = text;
        }
      });
    }

export let activeBgSyncCount = 0;
let _bgSyncWatchdogTimer = null;
let _bgSyncDoneHideTimer = null;

window.isPortalDataLoading = false;

export function setBackgroundSyncIndicator(active, labelText = 'Syncing latest data in background...', forceReset = false) {
      const bar = document.getElementById('top-sync-progress-bar');
      const pill = document.getElementById('bg-sync-status-pill');
      const txt = document.getElementById('bg-sync-status-text');
      if (active) {
        if (_bgSyncDoneHideTimer) {
          clearTimeout(_bgSyncDoneHideTimer);
          _bgSyncDoneHideTimer = null;
        }
        activeBgSyncCount = Math.min(25, activeBgSyncCount + 1);
        window.isPortalDataLoading = true;
        if (txt) txt.innerText = labelText;
        if (pill) {
          const iconEl = pill.querySelector('i');
          if (iconEl) iconEl.className = 'fa-solid fa-arrows-rotate fa-spin';
          pill.style.display = portalState.currentUser ? 'inline-flex' : 'none';
        }
        if (bar) {
          bar.style.opacity = '1';
          bar.style.width = '72%';
        }
        if (_bgSyncWatchdogTimer) clearTimeout(_bgSyncWatchdogTimer);
        _bgSyncWatchdogTimer = setTimeout(() => {
          _bgSyncWatchdogTimer = null;
          if (activeBgSyncCount > 0) {
            setBackgroundSyncIndicator(false, '', true);
          }
        }, 18000);
      } else {
        activeBgSyncCount = forceReset ? 0 : Math.max(0, activeBgSyncCount - 1);
        if (activeBgSyncCount === 0) {
          if (_bgSyncWatchdogTimer) {
            clearTimeout(_bgSyncWatchdogTimer);
            _bgSyncWatchdogTimer = null;
          }
          window.isPortalDataLoading = false;
          if (bar) {
            bar.style.width = '100%';
            setTimeout(() => {
              if (activeBgSyncCount === 0 && bar) {
                bar.style.opacity = '0';
                bar.style.width = '0%';
              }
            }, 200);
          }
          if (pill) {
            pill.style.pointerEvents = 'none';
            if (!forceReset && portalState.currentUser && pill.style.display !== 'none') {
              const iconEl = pill.querySelector('i');
              if (iconEl) iconEl.className = 'fa-solid fa-circle-check';
              if (txt) txt.innerText = 'All data loaded';
              if (_bgSyncDoneHideTimer) clearTimeout(_bgSyncDoneHideTimer);
              _bgSyncDoneHideTimer = setTimeout(() => {
                _bgSyncDoneHideTimer = null;
                if (activeBgSyncCount === 0 && pill) {
                  pill.style.display = 'none';
                }
              }, 900);
            } else {
              pill.style.display = 'none';
            }
          }
        }
      }
      if (typeof refreshVisibleDataLoadFooters === 'function') {
        refreshVisibleDataLoadFooters();
      }
    }

export let _inFlightDashboardSyncPromise = null;

export let _lastDashboardSyncOkTs = 0;

let _consecutiveDashSyncFailures = 0;
let _retryBannerAutoHideTimer = null;
let _dashQuietRecoveryTimer = null;

export function showPortalLoadRetryBanner(show, message) {
      let banner = document.getElementById('rp-load-retry-banner');
      if (_retryBannerAutoHideTimer) {
        clearTimeout(_retryBannerAutoHideTimer);
        _retryBannerAutoHideTimer = null;
      }
      if (!show) {
        if (banner) banner.remove();
        return;
      }
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'rp-load-retry-banner';
        banner.style.cssText = 'position:fixed; bottom:18px; right:18px; z-index:99990; background:#0f172a; color:#f8fafc; border:1px solid rgba(56,189,248,0.45); border-left:4px solid #38bdf8; border-radius:12px; padding:11px 14px; box-shadow:0 12px 28px rgba(15,23,42,0.32); display:flex; align-items:center; gap:10px; font-size:12px; max-width:min(390px, calc(100vw - 24px));';
        document.body.appendChild(banner);
      }
      const safeMsg = window.escapeHtml(message || 'Sync will continue automatically in background.');
      banner.innerHTML = `
        <i class="fa-solid fa-wifi" style="color:#38bdf8; font-size:15px;"></i>
        <div style="flex:1; min-width:0;">
          <div style="font-weight:800; color:#e0f2fe;">Offline / Slow Connection</div>
          <div style="font-size:11px; color:#cbd5e1;">${safeMsg}</div>
        </div>
        <button type="button" onclick="syncPortalDataInBackground(true)" style="background:#2563eb; color:#fff; border:none; border-radius:8px; padding:6px 11px; font-size:11px; font-weight:800; cursor:pointer; white-space:nowrap;">Retry</button>
        <button type="button" onclick="const b=document.getElementById('rp-load-retry-banner'); if(b) b.remove();" aria-label="Dismiss" style="background:transparent; color:#94a3b8; border:none; padding:4px; font-size:13px; cursor:pointer; line-height:1;"><i class="fa-solid fa-xmark"></i></button>
      `;
      _retryBannerAutoHideTimer = setTimeout(() => {
        const cur = document.getElementById('rp-load-retry-banner');
        if (cur) cur.remove();
        _retryBannerAutoHideTimer = null;
      }, 7500);
    }

export async function syncPortalDataInBackground(force = false, _isQuietRecoveryPass = false) {
      if (!hasActivePortalSession(portalState.currentUser)) {
        if (typeof fetchPublicFooterStats === 'function') {
          fetchPublicFooterStats();
        }
        return null;
      }
      if (
        !force &&
        typeof document !== 'undefined' &&
        document.body &&
        (document.body.classList.contains('cbt-exam-fullscreen-lock') ||
          document.body.classList.contains('immersive-fullscreen-lock'))
      ) {
        return null;
      }
      // Deduplicate concurrent dashboard syncs & apply 45-second cooldown for non-forced tab switches
      if (_inFlightDashboardSyncPromise) {
        return _inFlightDashboardSyncPromise;
      }
      const _isLowDataSync = (() => {
        try {
          const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
          if (!conn) return false;
          const eff = String(conn.effectiveType || '').toLowerCase();
          return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
        } catch (_cErr) {
          return false;
        }
      })();
      const syncCooldownMs = _isLowDataSync ? 240000 : 90000;
      if (!force && _lastDashboardSyncOkTs > 0 && (Date.now() - _lastDashboardSyncOkTs) < syncCooldownMs) {
        return null;
      }

      const buildQuickListSig = (list, keyPicker) => {
        if (!Array.isArray(list)) return '0';
        const len = list.length;
        if (len === 0) return '0';
        let parts = [];
        for (let i = 0; i < len; i++) {
          const item = list[i];
          if (!item) continue;
          parts.push(keyPicker(item));
        }
        return `${len}|${parts.join('~')}`;
      };

      const prevMatsSig = buildCompactMaterialSignature(portalState.materialsData);
      const prevSubtabsSig = buildQuickListSig(portalState.subtabsData, s => `${s.ID || ''}:${s.Type || ''}:${s.SubtabName || ''}`);
      const prevUserHistSig = buildQuickListSig(portalState.allTestHistoryList, h => `${h.TestID || h.testId || ''}:${h.Date || h.date || ''}:${h.Accuracy || h.accuracy || ''}:${h.NetWPM || h.netWpm || h.score || ''}`);
      const prevGlobalHistSig = buildQuickListSig(portalState.globalData?.leaderboardHistory || portalState.globalData?.history, h => `${h.TestID || h.testId || ''}:${h.UserID || h.userId || ''}:${h.Accuracy || h.accuracy || ''}`);
      const prevLiveSig = JSON.stringify((portalState.globalData?.scheduledLiveTests || []).map(t => `${t.id || t.ID || ''}:${t.category || t.type || ''}:${t.title || ''}:${t.materialId || ''}:${t.evalRuleKey || ''}:${t.targetBatch || ''}:${t.startTime || ''}:${t.endTime || ''}:${t.resultAnnounced ? 1 : 0}:${t.customOverrides ? JSON.stringify(t.customOverrides) : ''}`));
      const prevAnnSig = buildQuickListSig(portalState.globalData?.announcements, a => `${a.ID || a.id || ''}:${a.Title || a.title || ''}:${a.Message || a.message || ''}`);
      const prevHwSig = buildQuickListSig(portalState.globalData?.homework, h => `${h.ID || h.id || ''}:${h.Title || h.title || ''}:${h.TargetDate || h.date || ''}:${h.Details || h.details || ''}`);
      const prevReceiptsSig = buildQuickListSig(portalState.globalData?.userFeeReceipts, r => `${r.ReceiptID || r.receiptId || ''}:${r.Amount || r.amount || ''}:${r.Status || r.status || ''}`);
      const prevBatchStr = String(portalState.currentUser?.batch || '') + '|' + String(portalState.currentUser?.membershipPlan || '') + '|' + String(portalState.currentUser?.feeStatus || '');

      _inFlightDashboardSyncPromise = (async () => {
        const hasLoadedHomeworkOnce = Array.isArray(portalState.globalData?.homework) && Boolean(portalState.globalData?._dashboardDataLoadedAtMs);
        const alreadyHasCachedData = Boolean(
          portalState.globalData &&
          hasLoadedHomeworkOnce &&
          ((Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0) ||
           (Array.isArray(portalState.allTestHistoryList) && portalState.allTestHistoryList.length > 0))
        );
        let syncIndicatorReleased = false;
        const releaseSyncIndicatorOnce = () => {
          if (!syncIndicatorReleased) {
            syncIndicatorReleased = true;
            if (!alreadyHasCachedData && !_isQuietRecoveryPass) {
              setBackgroundSyncIndicator(false);
            }
          }
        };
        if (!alreadyHasCachedData && !_isQuietRecoveryPass) {
          setBackgroundSyncIndicator(true, 'Checking for latest portal updates...');
        }
        try {
          if (typeof flushPendingCloudWrites === 'function') {
            flushPendingCloudWrites();
          }
          if (typeof window.retryFailedTestSubmissionsNow === 'function') {
            window.retryFailedTestSubmissionsNow(true);
          }
          const uid = portalState.currentUser ? (portalState.currentUser.userId || '') : '';
          const dashRes = await apiCall('getDashboardData', { userId: uid, _quietBackground: alreadyHasCachedData || _isQuietRecoveryPass }, true, 1, 500);
          if (dashRes && dashRes.success) {
            _consecutiveDashSyncFailures = 0;
            if (_dashQuietRecoveryTimer) {
              clearTimeout(_dashQuietRecoveryTimer);
              _dashQuietRecoveryTimer = null;
            }
            _lastDashboardSyncOkTs = Date.now();
            showPortalLoadRetryBanner(false);
            portalState.globalData = { ...portalState.globalData, ...dashRes };
            if (dashRes.stats && typeof dashRes.stats === 'object') {
              const resolvedDashStats = resolveAuthoritativeFooterStats({
                serverStats: dashRes.stats,
                hasAuthoritativeServerStats: true
              });
              portalState.globalData._authoritativeServerStats = true;
              portalState.globalData.activeUsers = resolvedDashStats.activeUsers;
              portalState.globalData.totalUsers = resolvedDashStats.totalUsers;
              portalState.globalData.totalVisits = resolvedDashStats.totalVisits;
              portalState.globalData.stats = {
                ...dashRes.stats,
                activeUsers: resolvedDashStats.activeUsers,
                totalUsers: resolvedDashStats.totalUsers,
                totalVisits: resolvedDashStats.totalVisits
              };
              window._rpFooterStatsMemCache = resolvedDashStats;
              try {
                localStorage.setItem('rp_public_footer_stats_cache_v1', JSON.stringify(resolvedDashStats));
              } catch (_fsCacheErr) {}
              const actEl = document.getElementById('footer-active-users');
              const usrEl = document.getElementById('footer-total-users');
              const visEl = document.getElementById('footer-total-visits');
              if (actEl) actEl.textContent = Number(resolvedDashStats.activeUsers || 0).toLocaleString('en-US');
              if (usrEl) usrEl.textContent = Number(resolvedDashStats.totalUsers || 0).toLocaleString('en-US');
              if (visEl) visEl.textContent = Number(resolvedDashStats.totalVisits || 0).toLocaleString('en-US');
            }
            if (Array.isArray(dashRes.examDrafts)) {
              portalState.cloudExamDrafts = dashRes.examDrafts;
              if (typeof window.hydrateCloudExamDraftsToLocal === 'function') {
                try { window.hydrateCloudExamDraftsToLocal(dashRes.examDrafts); } catch (_d) {}
              }
            }
            if (dashRes.feeConfig && typeof dashRes.feeConfig === 'object') {
              portalState.globalData.feeConfig = dashRes.feeConfig;
            }
            if (Array.isArray(dashRes.userFeeReceipts)) {
              const ownReceipts = portalState.currentUser
                ? filterRecordsForCurrentUser(dashRes.userFeeReceipts, portalState.currentUser)
                : dashRes.userFeeReceipts;
              portalState.globalData.userFeeReceipts = typeof window.mergeManualZeroInvoicesForUser === 'function'
                ? window.mergeManualZeroInvoicesForUser(ownReceipts, portalState.currentUser?.userId)
                : ownReceipts;
            }
            if (dashRes.dailyGoal && typeof dashRes.dailyGoal === 'object') {
              const goalVal = parseInt(dashRes.dailyGoal.targetWords || dashRes.dailyGoal.TargetWords || 0, 10);
              if (uid && goalVal >= 50 && goalVal <= 25000) {
                try { localStorage.setItem(`rp_daily_goal_${uid}`, String(goalVal)); } catch (e) {}
              }
            }
            if (typeof window.hydrateAdminAutoSendSchedulesFromServer === 'function') {
              window.hydrateAdminAutoSendSchedulesFromServer(dashRes);
            }
            if (dashRes.userCloudState && typeof applyUserCloudStateFromBackend === 'function') {
              applyUserCloudStateFromBackend(dashRes.userCloudState);
            }
            if (typeof window.renderDailyPracticeGoalUI === 'function') {
              try { window.renderDailyPracticeGoalUI(); } catch (e) {}
            }
            if (Array.isArray(dashRes.materials)) {
              const prevHydratedById = new Map();
              (portalState.materialsData || []).forEach((pm) => {
                const pid = String(pm && (pm.ID || pm.id) || '').trim().toLowerCase();
                if (pid) prevHydratedById.set(pid, pm);
              });
              const incomingMats = dashRes.materials.map((rawMat) => {
                const norm = normalizeMaterialRecord(rawMat);
                const idKey = String(norm && (norm.ID || norm.id) || '').trim().toLowerCase();
                const prevMat = idKey ? prevHydratedById.get(idKey) : null;
                return prevMat ? _mergeSingleMaterialPreservingHydrated(prevMat, norm) : norm;
              });
              portalState.materialsData = incomingMats;
              portalState.globalData.materials = portalState.materialsData;
            }
            if (Array.isArray(dashRes.subtabs)) {
              portalState.subtabsData = dashRes.subtabs.map(normalizeSubtabRecord);
              portalState.globalData.subtabs = portalState.subtabsData;
            }
            if (Array.isArray(dashRes.materials) && dashRes.materials.length > 0 && typeof window.markAllMaterialTabsLoadedFromSnapshot === 'function') {
              try { window.markAllMaterialTabsLoadedFromSnapshot(portalState.materialsData, portalState.subtabsData); } catch (_mkErr) {}
            }
            if (dashRes.evaluationRulesMap && typeof dashRes.evaluationRulesMap === 'object') {
              _syncEvalRulesCaches({ ...dashRes.evaluationRulesMap });
            }
            if (dashRes.maintenance && typeof dashRes.maintenance === 'object') {
              saveMaintenanceConfigToStorage(dashRes.maintenance, false);
            }
            if (dashRes.dashboardCustomBanner && typeof dashRes.dashboardCustomBanner === 'object') {
              saveDashboardCustomBannerConfig(dashRes.dashboardCustomBanner);
            }
            if (Array.isArray(dashRes.dateSpecificBanners)) {
              const dbMap = {};
              dashRes.dateSpecificBanners.forEach(b => {
                if (b && b.date) dbMap[b.date] = b;
              });
              saveDateSpecificBannersMap(dbMap, false);
            }
            if (Array.isArray(dashRes.scheduledLiveTests)) {
              saveScheduledLiveTestsList(dashRes.scheduledLiveTests, false);
            }
            if (Array.isArray(dashRes.instituteBatches)) {
              const cleanServerBatches = dashRes.instituteBatches.filter(b => {
                const low = String(b || '').trim().toLowerCase();
                return low && low !== 'general batch' && low !== 'free tier' && low !== 'rp-trail';
              });
              portalState.globalData.instituteBatches = cleanServerBatches;
              if (portalState.adminData) portalState.adminData.instituteBatches = cleanServerBatches;
              saveInstituteBatchesList(cleanServerBatches, false);
            }
            const srvMonitorsMap = (dashRes.batchMonitorsMap && typeof dashRes.batchMonitorsMap === 'object')
              ? dashRes.batchMonitorsMap
              : ((dashRes.batchMonitors && typeof dashRes.batchMonitors === 'object') ? dashRes.batchMonitors : null);
            if (srvMonitorsMap) {
              portalState.globalData.batchMonitors = srvMonitorsMap;
              portalState.globalData.batchMonitorsMap = srvMonitorsMap;
              saveBatchMonitorsMap(srvMonitorsMap);
            }
            if (!Array.isArray(dashRes.batchStudentRoster) && Array.isArray(dashRes.users)) {
              portalState.globalData.batchStudentRoster = dashRes.users;
            }
            if (Array.isArray(dashRes.batchGroupMessages)) {
              portalState.globalData.batchGroupMessages = dashRes.batchGroupMessages;
            }
            if (Array.isArray(dashRes.leaderboardHistory)) {
              portalState.globalData.leaderboardHistory = dashRes.leaderboardHistory;
              portalState.globalData.history = dashRes.leaderboardHistory;
            } else if (Array.isArray(dashRes.history)) {
              portalState.globalData.leaderboardHistory = dashRes.history;
              portalState.globalData.history = dashRes.history;
            }
            if (Array.isArray(dashRes.userHistory)) {
              const reversed = dashRes.userHistory.slice().reverse();
              const filteredOwn = portalState.currentUser
                ? filterRecordsForCurrentUser(reversed, portalState.currentUser)
                : reversed;
              portalState.allTestHistoryList = mergeHistoryTranscriptsPreservingCache(
                filteredOwn,
                portalState.allTestHistoryList
              );
              portalState.globalData.userHistory = portalState.allTestHistoryList;
              if (!Array.isArray(portalState.globalData.history) || portalState.globalData.history.length === 0) {
                portalState.globalData.history = portalState.allTestHistoryList;
              }
            }
            if (dashRes.weeklyErrorTrend && typeof dashRes.weeklyErrorTrend === 'object') {
              portalState.globalData.weeklyErrorTrend = dashRes.weeklyErrorTrend;
            }
            if (Array.isArray(dashRes.overallTopWords)) {
              portalState.globalData.overallTopWords = dashRes.overallTopWords;
            }
            portalState.globalData._dashboardDataLoadedAtMs = Date.now();
            if (dashRes.telegramConfig && typeof dashRes.telegramConfig === 'object' && typeof window.hydrateTelegramConfigFromServer === 'function') {
              try { window.hydrateTelegramConfigFromServer(dashRes.telegramConfig); } catch (e) {}
            }
            if (dashRes.batchMetaMap && typeof dashRes.batchMetaMap === 'object') {
              window.rpBatchMetaMap = { ...dashRes.batchMetaMap };
              portalState.globalData.batchMetaMap = window.rpBatchMetaMap;
              if (portalState.adminData) portalState.adminData.batchMetaMap = window.rpBatchMetaMap;
              if (typeof window.saveBatchValidityMap === 'function') {
                const nextVMap = {};
                Object.keys(dashRes.batchMetaMap).forEach((k) => {
                  if (dashRes.batchMetaMap[k]?.validityDate) nextVMap[k] = dashRes.batchMetaMap[k].validityDate;
                });
                window.saveBatchValidityMap(nextVMap, false);
              }
            }
            if (dashRes.currentUserBatchStatus && portalState.currentUser) {
              const bs = dashRes.currentUserBatchStatus;
              if (bs.batch) {
                const canonicalBatches = ensureFreeBatchIncluded(parseBatchListValue(bs.batch));
                const joined = canonicalBatches.join(', ');
                portalState.currentUser.batch = joined;
                portalState.currentUser.Batch = joined;
                const bMap = getUserBatchAssignmentsMap();
                bMap[String(portalState.currentUser.userId)] = canonicalBatches;
                saveUserBatchAssignmentsMap(bMap);
              }
              portalState.currentUser.autoSwitchedToFreeTier = Boolean(bs.autoSwitchedToFreeTier || (bs.expired && (bs.batch === 'RP-Trail' || bs.batch === 'Free Tier')));
              portalState.currentUser.enrollmentValidUntil = bs.validUntil || '';
              portalState.currentUser.previousBatch = bs.previousBatch || portalState.currentUser.previousBatch || '';
              portalState.currentUser.isMemberAllAccess = Boolean(bs.isMemberAllAccess || dashRes.isMemberAllAccess);
              portalState.currentUser.membershipPlan = bs.membershipPlan || portalState.currentUser.membershipPlan || '';
              portalState.currentUser.membershipValidUntil = bs.membershipValidUntil || portalState.currentUser.membershipValidUntil || '';
              portalState.currentUser.memberAccessScope = bs.memberAccessScope || portalState.currentUser.memberAccessScope || '';
              portalState.currentUser.memberIncludedBatches = bs.memberIncludedBatches !== undefined ? bs.memberIncludedBatches : (portalState.currentUser.memberIncludedBatches || '');
              portalState.currentUser.memberIncludeUpcoming = bs.memberIncludeUpcoming !== undefined ? Boolean(bs.memberIncludeUpcoming) : Boolean(portalState.currentUser.memberIncludeUpcoming);
              portalState.currentUser.memberJoinDate = bs.memberJoinDate || portalState.currentUser.memberJoinDate || '';
              portalState.currentUser.feeStatus = bs.feeStatus || portalState.currentUser.feeStatus || '';
              if (bs.parentName) portalState.currentUser.parentName = bs.parentName;
              if (bs.parentMobile) portalState.currentUser.parentMobile = bs.parentMobile;
              if (bs.parentEmail) portalState.currentUser.parentEmail = bs.parentEmail;
              portalState.currentUser.isBatchMonitor = Boolean(
                dashRes.isBatchMonitor === true ||
                bs.isBatchMonitor === true ||
                (Array.isArray(dashRes.monitoredBatches) && dashRes.monitoredBatches.length > 0)
              );
              portalState.currentUser.monitoredBatches = Array.isArray(dashRes.monitoredBatches)
                ? dashRes.monitoredBatches.slice()
                : (Array.isArray(bs.monitoredBatches) ? bs.monitoredBatches.slice() : []);
              persistPortalUser(portalState.currentUser);
              if (typeof renderDashboardFreeTierNotice === 'function') renderDashboardFreeTierNotice();
              if (portalState.activeTab === 'profile' && typeof syncProfileTabUI === 'function') syncProfileTabUI();
            }
            saveFastPortalCache();
            updateNavTabsMaintenanceBadges();
            if (portalState.activeTab === 'admin' && typeof window.populateAllBatchSelectDropdowns === 'function') {
              try { window.populateAllBatchSelectDropdowns(); } catch (_bErr) {}
            }
            // Defer non-critical background scans (Weak Vault diffing & 24h notification scan) until after active view paints
            const _postSyncDashRef = dashRes;
            const _runPostSyncBackgroundChores = () => {
              try {
                if (typeof window.seedWeakVaultFromHistoryOrMaterials === 'function') {
                  window.seedWeakVaultFromHistoryOrMaterials();
                }
              } catch (_e1) {}
              try { scanAndNotifyRecentUploads24h(_postSyncDashRef); } catch (_e2) {}
              try {
                if (typeof pruneExpiredNotifications24h === 'function') pruneExpiredNotifications24h();
              } catch (_e3) {}
              try { scheduleOtherTabsBackgroundPreload(); } catch (_e4) {}
            };
            if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
              window.requestIdleCallback(_runPostSyncBackgroundChores, { timeout: 1500 });
            } else {
              setTimeout(_runPostSyncBackgroundChores, 180);
            }

            // Compute post-sync signatures so already-loaded tabs only re-render when new/updated data arrives
            const nextMatsSig = buildCompactMaterialSignature(portalState.materialsData);
            const nextSubtabsSig = buildQuickListSig(portalState.subtabsData, s => `${s.ID || ''}:${s.Type || ''}:${s.SubtabName || ''}`);
            const nextUserHistSig = buildQuickListSig(portalState.allTestHistoryList, h => `${h.TestID || h.testId || ''}:${h.Date || h.date || ''}:${h.Accuracy || h.accuracy || ''}:${h.NetWPM || h.netWpm || h.score || ''}`);
            const nextGlobalHistSig = buildQuickListSig(portalState.globalData?.leaderboardHistory || portalState.globalData?.history, h => `${h.TestID || h.testId || ''}:${h.UserID || h.userId || ''}:${h.Accuracy || h.accuracy || ''}`);
            const nextLiveSig = JSON.stringify((portalState.globalData?.scheduledLiveTests || []).map(t => `${t.id || t.ID || ''}:${t.category || t.type || ''}:${t.title || ''}:${t.materialId || ''}:${t.evalRuleKey || ''}:${t.targetBatch || ''}:${t.startTime || ''}:${t.endTime || ''}:${t.resultAnnounced ? 1 : 0}:${t.customOverrides ? JSON.stringify(t.customOverrides) : ''}`));
            const nextAnnSig = buildQuickListSig(portalState.globalData?.announcements, a => `${a.ID || a.id || ''}:${a.Title || a.title || ''}:${a.Message || a.message || ''}`);
            const nextHwSig = buildQuickListSig(portalState.globalData?.homework, h => `${h.ID || h.id || ''}:${h.Title || h.title || ''}:${h.TargetDate || h.date || ''}:${h.Details || h.details || ''}`);
            const nextReceiptsSig = buildQuickListSig(portalState.globalData?.userFeeReceipts, r => `${r.ReceiptID || r.receiptId || ''}:${r.Amount || r.amount || ''}:${r.Status || r.status || ''}`);
            const nextBatchStr = String(portalState.currentUser?.batch || '') + '|' + String(portalState.currentUser?.membershipPlan || '') + '|' + String(portalState.currentUser?.feeStatus || '');

            // Clear global loading flag ONCE BEFORE re-rendering views so "Syncing…" badges immediately flip to ready actions
            releaseSyncIndicatorOnce();

            const hasPendingSyncingCards = Boolean(typeof document !== 'undefined' && document.querySelector('[data-rp-syncing="1"]'));
            const materialsChanged = force || hasPendingSyncingCards || nextMatsSig !== prevMatsSig || nextSubtabsSig !== prevSubtabsSig;
            const userHistoryChanged = force || nextUserHistSig !== prevUserHistSig;
            const globalHistoryChanged = force || nextGlobalHistSig !== prevGlobalHistSig;
            const liveChanged = force || nextLiveSig !== prevLiveSig;
            const dashChanged = force || materialsChanged || liveChanged || userHistoryChanged || nextAnnSig !== prevAnnSig || nextHwSig !== prevHwSig || nextBatchStr !== prevBatchStr;
            const profileChanged = force || nextBatchStr !== prevBatchStr || nextReceiptsSig !== prevReceiptsSig;

            // Yield a frame before re-rendering the active view so taps, scrolling, and menu clicks never stall when cloud data arrives
            await yieldToMainFrame();

            if (portalState.activeTab === 'dashboard') {
              if (dashChanged) {
                renderDashboardUI();
              } else if (typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') {
                try { window.renderDashboardWeeklyErrorTrendSummary(true); } catch (_wtErr) {}
              }
            } else if (portalState.activeTab === 'profile') {
              if (profileChanged) {
                if (typeof syncProfileTabUI === 'function') syncProfileTabUI();
                if (typeof window.renderProfileFeesSection === 'function') window.renderProfileFeesSection(false);
                if (typeof window.refreshBuyPlansView === 'function') window.refreshBuyPlansView(false);
              }
            } else if (portalState.activeTab === 'buy-plans') {
              if (profileChanged && typeof window.refreshBuyPlansView === 'function') window.refreshBuyPlansView(false);
            } else if (portalState.activeTab === 'videocourse') {
              if (materialsChanged && typeof renderVideoCourseView === 'function') renderVideoCourseView();
            } else if (portalState.activeTab === 'pdf') {
              if (materialsChanged) {
                renderSubtabs('pdf');
              }
            } else if (portalState.activeTab === 'pitman') {
              if (materialsChanged) {
                renderPitmanSubtabs();
              }
            } else if (portalState.activeTab === 'words') {
              if (materialsChanged) {
                if (typeof buildAlphabetBar === 'function') buildAlphabetBar();
                if (typeof populateWordsCategoryDropdown === 'function') populateWordsCategoryDropdown();
                renderWords();
              }
            } else if (portalState.activeTab === 'audio') {
              if (materialsChanged) {
                renderSubtabs('audio');
              }
            } else if (portalState.activeTab === 'learningtyping') {
              if (materialsChanged && typeof initLearningTypingTutor === 'function') initLearningTypingTutor();
            } else if (portalState.activeTab === 'typingtest') {
              if (materialsChanged && typeof initTypingTestWizard === 'function') initTypingTestWizard();
            } else if (portalState.activeTab === 'cbttest') {
              if (materialsChanged && !window.isCbtExamActive && typeof renderCbtTestCatalog === 'function') renderCbtTestCatalog();
            } else if (portalState.activeTab === 'livetests') {
              if (liveChanged || materialsChanged) {
                const ltGrid = document.getElementById('dedicated-livetests-grid');
                if (ltGrid && ltGrid.dataset) ltGrid.dataset.rpRenderSig = '';
                if (typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab();
                if (typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere();
              }
            } else if (portalState.activeTab === 'test') {
              if (userHistoryChanged && typeof window.renderTestHistoryTable === 'function') window.renderTestHistoryTable();
            } else if (portalState.activeTab === 'weak-vault') {
              if (userHistoryChanged && typeof window.renderDashboardWeakOutlinesVault === 'function') window.renderDashboardWeakOutlinesVault();
            } else if (portalState.activeTab === 'cbt-revision') {
              if (userHistoryChanged && typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
            } else if (portalState.activeTab === 'attendance-matrix') {
              if (userHistoryChanged && typeof window.renderStudentAttendanceMatrixView === 'function') window.renderStudentAttendanceMatrixView();
            } else if (portalState.activeTab === 'planner-goals') {
              if (userHistoryChanged && typeof window.refreshPlannerAndGoalsTab === 'function') window.refreshPlannerAndGoalsTab();
            } else if (portalState.activeTab === 'batch-leaderboard') {
              if (globalHistoryChanged && typeof window.renderBatchLeaderboardTab === 'function') window.renderBatchLeaderboardTab(false);
            } else if (portalState.activeTab === 'batchhub') {
              if (dashChanged) {
                if (typeof window.renderDashboardBatchMonitoringHub === 'function') window.renderDashboardBatchMonitoringHub();
                if (typeof window.renderBatchPollsWidget === 'function') window.renderBatchPollsWidget();
                if (typeof window.renderBatchShorthandDoubtWall === 'function') window.renderBatchShorthandDoubtWall();
              }
            } else if (portalState.activeTab === 'feedback' && typeof renderHelpAdminContacts === 'function') {
              if (dashChanged) renderHelpAdminContacts();
            } else if (portalState.activeTab === 'admin') {
              if (materialsChanged) {
                renderAdminMaterialsTable();
                if (typeof window.renderAdminSubtabsTable === 'function') window.renderAdminSubtabsTable();
              }
            }
            return dashRes;
          } else if (dashRes && dashRes.networkError && !dashRes.aborted) {
            _consecutiveDashSyncFailures += 1;
            const hasCachedContent = Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0;
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            const isLowData = (() => {
              try {
                const conn = typeof navigator !== 'undefined' && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
                if (!conn) return false;
                if (conn.saveData) return true;
                const eff = String(conn.effectiveType || '').toLowerCase();
                return eff === 'slow-2g' || eff === '2g';
              } catch (_cErr) {
                return false;
              }
            })();
            const isTimedOut = Boolean(dashRes && dashRes.timedOut);
            if (!_isQuietRecoveryPass && !isOffline && !(isTimedOut && isLowData)) {
              if (_dashQuietRecoveryTimer) clearTimeout(_dashQuietRecoveryTimer);
              _dashQuietRecoveryTimer = setTimeout(() => {
                _dashQuietRecoveryTimer = null;
                if (portalState.currentUser && portalState.currentUser.userId) {
                  syncPortalDataInBackground(true, true);
                }
              }, isLowData ? 6000 : 2400);
            } else if (isOffline || (isTimedOut && isLowData) || (!hasCachedContent && _consecutiveDashSyncFailures >= 2)) {
              showPortalLoadRetryBanner(
                true,
                isOffline
                  ? 'You appear offline. Cached data remains available.'
                  : (isTimedOut && isLowData
                      ? 'Slow connection detected. Showing cached data — tap Retry to refresh.'
                      : 'Connection is taking longer than usual. Tap Retry to refresh.')
              );
            }
          }
          return dashRes;
        } finally {
          releaseSyncIndicatorOnce();
          _inFlightDashboardSyncPromise = null;
          if (typeof document !== 'undefined' && document.querySelector('[data-rp-syncing="1"]')) {
            if (portalState.activeTab === 'pdf') renderSubtabs('pdf');
            else if (portalState.activeTab === 'audio') renderSubtabs('audio');
            else if (portalState.activeTab === 'pitman' && typeof renderPitmanSubtabs === 'function') renderPitmanSubtabs();
            else if (portalState.activeTab === 'words' && typeof renderWords === 'function') renderWords();
            else if (portalState.activeTab === 'videocourse' && typeof renderVideoCourseView === 'function') renderVideoCourseView();
            else if (portalState.activeTab === 'cbttest' && !window.isCbtExamActive && typeof renderCbtTestCatalog === 'function') renderCbtTestCatalog();
            else if (portalState.activeTab === 'typingtest' && typeof initTypingTestWizard === 'function') initTypingTestWizard();
            else if (portalState.activeTab === 'learningtyping' && typeof initLearningTypingTutor === 'function') initLearningTypingTutor();
            else if (portalState.activeTab === 'livetests') {
              const ltGrid = document.getElementById('dedicated-livetests-grid');
              if (ltGrid && ltGrid.dataset) ltGrid.dataset.rpRenderSig = '';
              if (typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab();
              if (typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere();
            }
            else if (portalState.activeTab === 'dashboard' && typeof renderDashboardUI === 'function') renderDashboardUI();
          }
        }
      })();
      return _inFlightDashboardSyncPromise;
    }

let _tabLastHiddenAtMs = 0;
let _tabLastVisibleAtMs = 0;
document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        _tabLastHiddenAtMs = Date.now();
        return;
      }
      const hiddenDurationMs = _tabLastHiddenAtMs > 0 ? (Date.now() - _tabLastHiddenAtMs) : 0;
      _tabLastVisibleAtMs = Date.now();
      if (portalState.currentUser && portalState.currentUser.userId) {
        if (typeof pruneExpiredNotifications24h === 'function') pruneExpiredNotifications24h();
        // Skip redundant background syncs on brief tab switches or during active exams
        const isExamLive = Boolean(window.isCbtExamActive || (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning()));
        if (!isExamLive && (!_lastDashboardSyncOkTs || hiddenDurationMs >= 30000)) {
          syncPortalDataInBackground(false);
        }
      }
    });

function scheduleOtherTabsBackgroundPreload() {
  if (!portalState.currentUser || !portalState.currentUser.userId) return;
  const uid = String(portalState.currentUser.userId).trim();
  if (!uid || uid.toUpperCase() === 'GUEST') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (window.isCbtExamActive || (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())) return;
  try {
    const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    const eff = String(conn?.effectiveType || '').toLowerCase();
    if (conn?.saveData || eff === 'slow-2g' || eff === '2g') return;
  } catch (_cErr) {}
  const role = String(portalState.currentUser.role || portalState.currentUser.Role || '').toLowerCase().trim();
  const scopeKey = `${uid}::${role}`;
  const now = Date.now();
  if (window._rpTabsPreloadedKey === scopeKey && window._rpTabsPreloadedAt && (now - window._rpTabsPreloadedAt) < 120000) {
    return;
  }
  window._rpTabsPreloadedKey = scopeKey;
  window._rpTabsPreloadedAt = now;

  const canPreloadRun = () => Boolean(
    portalState.currentUser &&
    portalState.currentUser.userId &&
    String(portalState.currentUser.userId).trim().toUpperCase() !== 'GUEST' &&
    !(typeof document !== 'undefined' && document.hidden) &&
    !window.isCbtExamActive &&
    !(typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())
  );

  const runIdle = (fn, delay) => {
    setTimeout(() => {
      if (!canPreloadRun()) return;
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => {
          if (canPreloadRun()) {
            try { fn(); } catch (_e) {}
          }
        }, { timeout: 2500 });
      } else {
        try { fn(); } catch (_e) {}
      }
    }, delay);
  };

  runIdle(() => {
    if (typeof window.preloadBookStoreDataIdle === 'function') window.preloadBookStoreDataIdle();
  }, 150);

  runIdle(() => {
    if (typeof window.preloadSupportAndFeedbackDataIdle === 'function') window.preloadSupportAndFeedbackDataIdle();
  }, 550);

  runIdle(() => {
    if (typeof window.loadShorthandPadsFromServer === 'function') {
      window.loadShorthandPadsFromServer('batchhub', false);
    }
    if (!portalState.globalData || !Array.isArray(portalState.globalData.liveClasses)) {
      apiCall('getLiveClasses', {}, true).then((res) => {
        if (res && res.success && Array.isArray(res.liveClasses)) {
          if (portalState.globalData) portalState.globalData.liveClasses = res.liveClasses;
          if (portalState.adminData) portalState.adminData.liveClasses = res.liveClasses;
          if (portalState.activeTab === 'dashboard' && typeof window.renderDashboardLiveClassesCard === 'function') {
            window.renderDashboardLiveClassesCard(false);
          }
        }
      }).catch(() => {});
    }
  }, 950);

  runIdle(() => {
    if (typeof window.fetchWeeklyErrorTrendFromBackendOnce === 'function') {
      window.fetchWeeklyErrorTrendFromBackendOnce();
    }
  }, 1350);

  runIdle(() => {
    if ((role === 'admin' || role === 'superadmin') && !window._rpAdminDataLoadedOnce && !window._isLoadingAdminData && typeof window.loadAdminData === 'function') {
      window.loadAdminData(true);
    }
  }, 1800);
}

export function warmGasProxyOnce() {
      if (window._rpGasWarmSent || window._rpGasProxyUnavailable || isKnownStaticHost()) return;
      if (!window.location || !/^https?:$/i.test(window.location.protocol)) return;
      window._rpGasWarmSent = true;
      const warmCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const warmTimer = warmCtrl ? setTimeout(() => { try { warmCtrl.abort(); } catch (_a) {} }, 2500) : null;
      fetch('/api/gas-warm', { credentials: 'same-origin', ...(warmCtrl ? { signal: warmCtrl.signal } : {}) })
        .then(r => {
          if (warmTimer) clearTimeout(warmTimer);
          const ct = String(r.headers.get('content-type') || '').toLowerCase();
          if (r.status === 404 || r.status === 405 || !ct.includes('application/json')) {
            window._rpGasProxyUnavailable = true;
            window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
            if (r.status === 404 || r.status === 405) {
              try {
                const origin = String(window.location?.origin || '').trim();
                if (origin) {
                  sessionStorage.setItem('rp_gas_proxy_unavail_v1', origin);
                  localStorage.setItem('rp_gas_proxy_unavail_v1', JSON.stringify({ origin, exp: Date.now() + 24 * 60 * 60 * 1000 }));
                }
              } catch (_sErr) {}
            }
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then(d => {
          if (d && d.ok && d.proxyReady) {
            window._rpGasProxyReady = true;
          }
        })
        .catch(() => {
          if (warmTimer) clearTimeout(warmTimer);
          // Transient network error — do not permanently disable same-origin /api/gas-proxy
        });
    }

export async function initApp() {
      // Probe & warm server-side GAS proxy once on http(s) origins (auto-detects static hosts like GitHub Pages)
      warmGasProxyOnce();
      // Stale-while-revalidate: hydrate warm cache once for instant non-blocking UI, then sync fresh data from Google Sheets
      if (!window.__rpFastCacheHydratedOnce) {
        window.__rpFastCacheHydratedOnce = true;
        hydrateFastPortalCache();
      }
      try {
        const cachedRulesRaw = localStorage.getItem('steno_all_eval_rules') || localStorage.getItem('rp_eval_rules_cache_v1');
        const parsedCached = (cachedRulesRaw && cachedRulesRaw !== 'undefined') ? JSON.parse(cachedRulesRaw) : null;
        portalState.allEvaluationRules = (parsedCached && typeof parsedCached === 'object' && !Array.isArray(parsedCached)) ? parsedCached : {};
      } catch (e) {
        portalState.allEvaluationRules = {};
      }
      window.allEvaluationRules = portalState.allEvaluationRules;

      if (portalState.currentUser && hasActivePortalSession(portalState.currentUser)) {
        setupAuthenticatedUI();
        const availableTabs = Array.from(document.querySelectorAll('.app-view[id^="view-"]')).map(v => v.id.replace(/^view-/, ''));
        const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
        const isAdminRole = roleLow === 'admin' || roleLow === 'superadmin';
        let sessionLastTab = '';
        try {
          sessionLastTab = sessionStorage.getItem("rp_skill_last_active_tab") || '';
          localStorage.removeItem("rp_skill_last_active_tab");
        } catch (_stErr) {}
        const resolvedInit = resolveInitialPortalTab(
          window.location.hash || '',
          sessionLastTab,
          availableTabs,
          isAdminRole
        );
        const initialRestoreTab = resolvedInit.tab;
        // Start network sync immediately in parallel with first paint so fresh Sheets data arrives sooner
        syncPortalDataInBackground(false);
        // Yield a frame before rendering heavy views so the shell & header paint immediately with zero freeze
        await yieldToMainFrame();
        navigateTo(initialRestoreTab, false);
        if (resolvedInit.profileSubtab && typeof window.switchProfileSubtab === 'function') {
          window.switchProfileSubtab(resolvedInit.profileSubtab);
        }
        if (initialRestoreTab === 'dashboard') {
          requestAnimationFrame(() => renderDashboardUI());
        }
        if (initialRestoreTab !== 'admin') {
          const _warmPortalResourcesIdle = () => {
            try {
              const hasRulesAlready = Boolean(portalState.allEvaluationRules && Object.keys(portalState.allEvaluationRules).length > 0);
              if (portalState.currentUser && !hasRulesAlready && !_inFlightDashboardSyncPromise && typeof ensureEvaluationRulesHydrated === 'function') {
                ensureEvaluationRulesHydrated('').catch(() => {});
              }
            } catch (_evalWarmErr) {}
            if (isAdminRole) {
              try {
                if (typeof window.prewarmAdminViewChunk === 'function') {
                  window.prewarmAdminViewChunk();
                }
                if (portalState.currentUser && typeof window.loadAdminData === 'function') {
                  window.loadAdminData(true);
                }
              } catch (_admWarmErr) {}
            }
          };
          setTimeout(() => {
            if (typeof window.requestIdleCallback === 'function') {
              window.requestIdleCallback(_warmPortalResourcesIdle, { timeout: 2500 });
            } else {
              _warmPortalResourcesIdle();
            }
          }, 1800);
        }
      } else {
        if (portalState.currentUser && !hasActivePortalSession(portalState.currentUser)) {
          portalState.currentUser = null;
          try { clearPortalUserStorage(); } catch (_csErr) {}
        }
        const notifBtn = document.getElementById('header-notification-bell-btn');
        const notifDrawer = document.getElementById('notification-center-drawer');
        if (notifBtn) notifBtn.style.display = 'none';
        if (notifDrawer) notifDrawer.style.display = 'none';
        renderAuthView();
        // Logged-out visitors already get public banners/maintenance/stats via fetchPublicFooterStats() — never fire unauthenticated getDashboardData!
      }
    }

let _publicFooterStatsInFlight = null;
let _lastPublicFooterStatsFetchAt = 0;

export async function fetchPublicFooterStats(force = false, cacheHydrateOnly = false) {
      const activeElement = document.getElementById('footer-active-users');
      const userElement = document.getElementById('footer-total-users');
      const visitElement = document.getElementById('footer-total-visits');

      // Hydrate optimistically from cached public stats ONLY before authoritative server stats arrive
      if (!portalState.globalData?._authoritativeServerStats) {
        try {
          const cachedRaw = localStorage.getItem('rp_public_footer_stats_cache_v1');
          if (cachedRaw) {
            const cachedStats = JSON.parse(cachedRaw);
            if (cachedStats && typeof cachedStats === 'object') {
              if (!portalState.globalData) portalState.globalData = {};
              const hydrated = resolveAuthoritativeFooterStats({
                topLevelState: portalState.globalData,
                cachedStats,
                hasAuthoritativeServerStats: false
              });
              portalState.globalData.stats = { ...(portalState.globalData.stats || {}), ...cachedStats, ...hydrated };
              portalState.globalData.activeUsers = hydrated.activeUsers;
              portalState.globalData.totalUsers = hydrated.totalUsers;
              portalState.globalData.totalVisits = hydrated.totalVisits;
              if (activeElement) activeElement.textContent = Number(hydrated.activeUsers || 0).toLocaleString('en-US');
              if (userElement) userElement.textContent = Number(hydrated.totalUsers || 0).toLocaleString('en-US');
              if (visitElement) visitElement.textContent = Number(hydrated.totalVisits || 0).toLocaleString('en-US');
            }
          }
        } catch (e) {}
      }

      if (cacheHydrateOnly) {
        if (typeof renderPromoBanner === 'function') renderPromoBanner();
        return null;
      }

      if (_publicFooterStatsInFlight) {
        return _publicFooterStatsInFlight;
      }
      if (!force && _lastPublicFooterStatsFetchAt > 0 && (Date.now() - _lastPublicFooterStatsFetchAt) < 12000) {
        if (typeof renderPromoBanner === 'function') renderPromoBanner();
        return null;
      }

      if (typeof window !== 'undefined' && !window.__rpFooterStatsIntervalStarted) {
        window.__rpFooterStatsIntervalStarted = true;
        if (window._rpFooterStatsIntervalId) clearInterval(window._rpFooterStatsIntervalId);
        window._rpFooterStatsIntervalId = setInterval(() => {
          if (
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            navigator.onLine !== false &&
            !document.body.classList.contains('cbt-exam-fullscreen-lock') &&
            !document.body.classList.contains('immersive-fullscreen-lock')
          ) {
            fetchPublicFooterStats(false);
          }
        }, 120000);
      }

      _lastPublicFooterStatsFetchAt = Date.now();
      _publicFooterStatsInFlight = (async () => {
        try {
          const statsPayload = force ? { forceFresh: true, _quietBackground: true } : { _quietBackground: true };
          const res = await apiCall('getPublicStats', statsPayload, true);
      if (res && res.success) {
        const rawStats = (res.stats && typeof res.stats === 'object') ? res.stats : res;
        const authoritative = resolveAuthoritativeFooterStats({
          serverStats: rawStats,
          hasAuthoritativeServerStats: true
        });
        if (!portalState.globalData) portalState.globalData = {};
        portalState.globalData._authoritativeServerStats = true;
        portalState.globalData._authoritativeServerStatsAt = Date.now();
        portalState.globalData.stats = {
          ...(portalState.globalData.stats || {}),
          ...(res.stats && typeof res.stats === 'object' ? res.stats : {}),
          activeUsers: authoritative.activeUsers,
          totalUsers: authoritative.totalUsers,
          totalVisits: authoritative.totalVisits
        };
        portalState.globalData.activeUsers = authoritative.activeUsers;
        portalState.globalData.totalUsers = authoritative.totalUsers;
        portalState.globalData.totalVisits = authoritative.totalVisits;
        window._rpFooterStatsMemCache = authoritative;
        try {
          localStorage.setItem('rp_public_footer_stats_cache_v1', JSON.stringify(authoritative));
        } catch (e) {}
        if (activeElement) activeElement.textContent = Number(authoritative.activeUsers || 0).toLocaleString('en-US');
        if (userElement) userElement.textContent = Number(authoritative.totalUsers || 0).toLocaleString('en-US');
        if (visitElement) visitElement.textContent = Number(authoritative.totalVisits || 0).toLocaleString('en-US');

        const contacts = res.adminContacts || (res.stats && res.stats.adminContacts);
        if (Array.isArray(contacts) && contacts.length > 0) {
          portalState.globalData.adminContacts = contacts;
        }
        const topBanner = res.banner || (res.stats && res.stats.banner);
        if (topBanner && typeof topBanner === 'object') {
          let cachedTop = {};
          try { cachedTop = JSON.parse(localStorage.getItem('steno_public_top_banner') || '{}') || {}; } catch (e) {}
          const mergedBanner = { ...cachedTop, ...topBanner };
          portalState.globalData.banner = mergedBanner;
          try { localStorage.setItem('steno_public_top_banner', JSON.stringify(mergedBanner)); } catch (e) {}
        }
        const dashBanner = res.dashboardCustomBanner || (res.stats && res.stats.dashboardCustomBanner);
        if (dashBanner && typeof dashBanner === 'object') {
          saveDashboardCustomBannerConfig(dashBanner);
        }
        if (res.maintenance && typeof res.maintenance === 'object') {
          saveMaintenanceConfigToStorage(res.maintenance, false);
        }
        if (Array.isArray(res.dateSpecificBanners) && res.dateSpecificBanners.length > 0) {
          const dbMap = getDateSpecificBannersMap();
          res.dateSpecificBanners.forEach(b => {
            if (b && b.date) dbMap[b.date] = b;
          });
          saveDateSpecificBannersMap(dbMap, false);
        }
        if (Array.isArray(res.scheduledLiveTests) && res.scheduledLiveTests.length > 0) {
          saveScheduledLiveTestsList(res.scheduledLiveTests, false);
        }
        const tgCfg = res.telegramConfig || (res.stats && res.stats.telegramConfig);
        if (tgCfg && typeof tgCfg === 'object' && typeof window.hydrateTelegramConfigFromServer === 'function') {
          try { window.hydrateTelegramConfigFromServer(tgCfg); } catch (e) {}
        }
      }
      if (typeof renderPromoBanner === 'function') renderPromoBanner();
      if (typeof window.renderWebsiteTelegramChannelBanner === 'function') {
        try { window.renderWebsiteTelegramChannelBanner(); } catch (e) {}
      }
        } finally {
          _publicFooterStatsInFlight = null;
        }
      })();
      return _publicFooterStatsInFlight;
    }

export const CLIENT_DEVICE_ID = (() => {
      let id = '';
      try { id = localStorage.getItem('rp_skill_device_id') || ''; } catch (e) {}
      if (!id) {
        id = 'DEV-' + Math.random().toString(36).substring(2, 10).toUpperCase() + '-' + Date.now().toString(36).toUpperCase();
        try { localStorage.setItem('rp_skill_device_id', id); } catch (e) {}
      }
      return id;
    })();

export function getHumanReadableDeviceName(uaOverride) {
      const ua = String(uaOverride || (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '');
      if (!ua) return 'Web Browser';
      let browser = 'Browser';
      if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
      else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
      else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
      else if (/Firefox\//i.test(ua)) browser = 'Firefox';
      else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
      else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';

      let osLabel = 'Device';
      if (/iPhone/i.test(ua)) osLabel = 'iPhone (iOS)';
      else if (/iPad/i.test(ua)) osLabel = 'iPad (iPadOS)';
      else if (/Android/i.test(ua)) {
        const modelMatch = ua.match(/Android\s[^;]+;\s*([^;)]+)/i);
        const rawModel = modelMatch && modelMatch[1] ? modelMatch[1].replace(/\s*Build\/.*$/i, '').trim() : '';
        osLabel = (rawModel && rawModel.length <= 28 && !/^K$/i.test(rawModel)) ? `${rawModel} (Android)` : 'Android Mobile';
      } else if (/Windows NT/i.test(ua)) osLabel = 'Windows PC';
      else if (/Macintosh|Mac OS X/i.test(ua)) osLabel = 'Mac';
      else if (/CrOS/i.test(ua)) osLabel = 'Chromebook';
      else if (/Linux/i.test(ua)) osLabel = 'Linux PC';

      return `${browser} on ${osLabel}`;
    }

export const CLIENT_DEVICE_NAME = getHumanReadableDeviceName();
if (typeof window !== 'undefined') {
      window.getHumanReadableDeviceName = getHumanReadableDeviceName;
      window.CLIENT_DEVICE_NAME = CLIENT_DEVICE_NAME;
    }

export const singleSessionChannel = (() => {
      try {
        return (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('rp_skill_single_session_channel') : null;
      } catch (e) {
        return null;
      }
    })();

if (singleSessionChannel) {
      singleSessionChannel.onmessage = (ev) => {
        if (!ev.data || !portalState.currentUser) return;
        if (ev.data.type === 'NEW_DEVICE_LOGIN') {
          if (String(ev.data.userId) === String(portalState.currentUser.userId) && ev.data.sessionToken !== portalState.currentUser.token) {
            forceSingleDeviceLogout('⚠️ Security Alert: Your account was signed in on another device or browser. You have been immediately logged out on this device.', false);
          }
        }
        if (ev.data.type === 'USER_BLOCKED_IMMEDIATELY' && String(ev.data.userId) === String(portalState.currentUser.userId)) {
          forceSingleDeviceLogout('🚫 Your account has been blocked by the Administrator. You have been immediately logged out.', true);
        }
      };
    }

window.addEventListener('storage', (ev) => {
      if (ev.key === 'rp_skill_active_session_map' && ev.newValue && portalState.currentUser) {
        try {
          const map = JSON.parse(ev.newValue);
          const activeTok = map[portalState.currentUser.userId];
          if (activeTok && portalState.currentUser.token && activeTok !== portalState.currentUser.token) {
            forceSingleDeviceLogout('⚠️ Security Alert: Your account was signed in on another device or browser. You have been immediately logged out.', false);
          }
        } catch (e) {}
      }
      if (ev.key === 'rp_blocked_users_map' && ev.newValue && portalState.currentUser) {
        try {
          const blockedMap = JSON.parse(ev.newValue || '{}');
          if (blockedMap[String(portalState.currentUser.userId)]) {
            forceSingleDeviceLogout('🚫 Your account has been blocked by the Administrator. You have been immediately logged out.', true);
          }
        } catch (e) {}
      }
    });

export function registerSingleDeviceSession(userObj) {
      if (!userObj || !userObj.userId) return;
      if (userObj.sessionToken && !userObj.token) {
        userObj.token = userObj.sessionToken;
      }
      if (!userObj.token) {
        let randPart = '';
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          randPart = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
        } else if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          const buf = new Uint32Array(2);
          crypto.getRandomValues(buf);
          randPart = Array.from(buf, (n) => n.toString(36)).join('');
        } else {
          randPart = Math.random().toString(36).substring(2, 10);
        }
        userObj.token = 'SESS_' + userObj.userId + '_' + Date.now() + '_' + randPart;
      }
      if (!userObj.sessionToken) {
        userObj.sessionToken = userObj.token;
      }
      userObj.deviceId = CLIENT_DEVICE_ID;
      try {
        const map = JSON.parse(localStorage.getItem('rp_skill_active_session_map') || '{}');
        map[userObj.userId] = userObj.token;
        localStorage.setItem('rp_skill_active_session_map', JSON.stringify(map));
      } catch (e) {}
      if (singleSessionChannel) {
        singleSessionChannel.postMessage({
          type: 'NEW_DEVICE_LOGIN',
          userId: userObj.userId,
          sessionToken: userObj.token,
          deviceId: CLIENT_DEVICE_ID
        });
      }
    }

window._activeApiControllers = new Set();

window._rpTabActionEpoch = 1;

export function cancelPendingTabOpenActions() {
      window._rpTabActionEpoch = (window._rpTabActionEpoch || 0) + 1;
      window._rpComparisonHydrationToken = (window._rpComparisonHydrationToken || 0) + 1;
      if (typeof window.abortActivePdfLoading === 'function') {
        try { window.abortActivePdfLoading(); } catch (_e) {}
      }
      if (!window._rpLiveTestLaunchInProgress && typeof hideInstantPortalActionLoader === 'function') {
        try { hideInstantPortalActionLoader(); } catch (_e) {}
      }
      // Invalidate any lingering tab material streams from the previous tab before new streams start
      try {
        if (typeof _activeStreamTokens === 'object' && _activeStreamTokens) {
          Object.keys(_activeStreamTokens).forEach((k) => {
            _activeStreamTokens[k] = (_activeStreamTokens[k] || 0) + 1;
          });
        }
        document.querySelectorAll('.rp-stream-status-footer.is-loading').forEach((el) => {
          el.style.display = 'none';
        });
      } catch (_stErr) {}
      // Abort foreground modal/preview/tab-read fetches triggered on the previous tab
      if (window._activeApiControllers && window._activeApiControllers.size > 0) {
        Array.from(window._activeApiControllers).forEach((ctrl) => {
          if (ctrl && ctrl._rpCancelOnNav === true) {
            try {
              ctrl._rpUserCancelled = true;
              ctrl._rpNavAborted = true;
              ctrl.abort();
            } catch (_e) {}
            window._activeApiControllers.delete(ctrl);
          }
        });
      }
      // Immediately evict any aborted/nav-cancelled entries from _inFlightReadRequests so the new tab never inherits a dead promise
      try {
        for (const [rk, entry] of _inFlightReadRequests.entries()) {
          if (!canReuseInFlightReadEntry(entry, true)) {
            if (entry && typeof entry === 'object') entry.aborted = true;
            _inFlightReadRequests.delete(rk);
          }
        }
      } catch (_evErr) {}
    }

window.cancelPendingTabOpenActions = cancelPendingTabOpenActions;

window._sessionVerifyIntervalId = null;

window._liveTestsRefreshIntervalId = null;

window._sharedWarningAudioCtx = null;

export function cleanupAllAuthAndSessionResources() {
      // 1. Abort all in-flight authenticated fetch requests
      if (window._activeApiControllers && window._activeApiControllers.size > 0) {
        window._activeApiControllers.forEach(ctrl => {
          try { ctrl.abort(); } catch (e) {}
        });
        window._activeApiControllers.clear();
      }
      // 2. Clear session engagement tracker timer
      if (typeof portalState._sessionEngagementTimer !== 'undefined' && portalState._sessionEngagementTimer) {
        clearInterval(portalState._sessionEngagementTimer);
        portalState._sessionEngagementTimer = null;
      }
      // 3. Clear dashboard carousel auto-timers
      if (typeof carouselAutoTimers === 'object' && carouselAutoTimers) {
        Object.keys(carouselAutoTimers).forEach(k => {
          if (carouselAutoTimers[k]) {
            clearInterval(carouselAutoTimers[k]);
            delete carouselAutoTimers[k];
          }
        });
      }
      // 4. Clear dashboard banner, toppers scroll, live-test countdown, and batch comms poll timers
      if (typeof window.stopDashboardAutoTimers === 'function') {
        try { window.stopDashboardAutoTimers(); } catch (_dtErr) {}
      }
      if (window._dashBannerCycleTimer) {
        clearInterval(window._dashBannerCycleTimer);
        window._dashBannerCycleTimer = null;
      }
      if (window._toppersAutoScrollTimer) {
        clearInterval(window._toppersAutoScrollTimer);
        window._toppersAutoScrollTimer = null;
      }
      if (window._rpLiveTestSecondTicker) {
        clearInterval(window._rpLiveTestSecondTicker);
        window._rpLiveTestSecondTicker = null;
      }
      if (window._batchCommsRealtimePollId) {
        clearInterval(window._batchCommsRealtimePollId);
        window._batchCommsRealtimePollId = null;
      }
      // 5. Clear active exam / typing / CBT / dictation timers
      if (typeof portalState.testTimerInterval !== 'undefined' && portalState.testTimerInterval) {
        clearInterval(portalState.testTimerInterval);
        portalState.testTimerInterval = null;
      }
      if (typeof portalState.cbtTimerInterval !== 'undefined' && portalState.cbtTimerInterval) {
        clearInterval(portalState.cbtTimerInterval);
        portalState.cbtTimerInterval = null;
      }
      if (typeof portalState.learningTimerInterval !== 'undefined' && portalState.learningTimerInterval) {
        clearInterval(portalState.learningTimerInterval);
        portalState.learningTimerInterval = null;
      }
      if (typeof portalState.variableSpeedIntervalId !== 'undefined' && portalState.variableSpeedIntervalId) {
        clearInterval(portalState.variableSpeedIntervalId);
        portalState.variableSpeedIntervalId = null;
      }
      // 6. Stop any active speech synthesis, dictation audio, or exam-hall WebAudio synth
      try {
        if (typeof window.stopAllPortalAudioAndMediaPlayback === 'function') {
          window.stopAllPortalAudioAndMediaPlayback();
        } else if (window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
      } catch (e) {}
      // 6b. Stop live lobby countdown, dictation ticker, and pyramid drill intervals
      if (window._liveLobbyIntervalId) {
        clearInterval(window._liveLobbyIntervalId);
        window._liveLobbyIntervalId = null;
      }
      if (window._rpDictationProgressTicker) {
        clearInterval(window._rpDictationProgressTicker);
        window._rpDictationProgressTicker = null;
      }
      if (window.__rpPyramidDrillInterval) {
        clearInterval(window.__rpPyramidDrillInterval);
        window.__rpPyramidDrillInterval = null;
      }
      // 7. Close shared Web AudioContext if open
      if (window._sharedWarningAudioCtx && typeof window._sharedWarningAudioCtx.close === 'function') {
        try { window._sharedWarningAudioCtx.close(); } catch (e) {}
        window._sharedWarningAudioCtx = null;
      }
      // 8. Immediately close & purge ALL open modals/viewers (comparison, PDF, test, CBT, video, etc.)
      closeAllOpenPortalModalsOnLogout(true);
    }

export function closeAllOpenPortalModalsOnLogout(preserveSecurityAlert = true) {
      try {
        window.isCbtExamActive = false;
        window.activeTestMaterial = null;
        window.activeScheduledLiveTestObj = null;
        window.activeScheduledLiveTestEndTime = null;
        window._rpActiveCombinedLiveTestState = null;
        window._rpLiveTestLaunchInProgress = false;

        // Pause and unload any active audio/video players
        document.querySelectorAll('audio, video').forEach((mediaEl) => {
          try {
            mediaEl.pause();
            mediaEl.removeAttribute('src');
            mediaEl.load();
          } catch (_mErr) {}
        });

        // Exit fullscreen if active
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          try { document.exitFullscreen().catch(() => {}); } catch (_fsErr) {}
        }

        // Hide every open modal backdrop/overlay without breaking display-toggled .modal-backdrop modals with .hidden (!important)
        document.querySelectorAll('.modal-backdrop, .modal-overlay, .rp-pro-modal-backdrop, [role="dialog"]').forEach((el) => {
          if (preserveSecurityAlert && el.id === 'session-termination-alert-modal') return;
          const usesHiddenClassToggle = el.classList.contains('rp-pro-modal-backdrop') || el.id === 'session-termination-alert-modal';
          if (usesHiddenClassToggle) {
            el.classList.add('hidden');
            if (el.style && el.style.display && el.style.display !== 'none') {
              el.style.display = 'none';
            }
          } else {
            el.classList.remove('hidden');
            el.style.display = 'none';
          }
        });

        // Explicitly close and clear sensitive comparison / reader / exam modal bodies so nothing stays visible underneath
        const sensitiveModalIds = [
          'comparison-modal',
          'reader-modal',
          'active-test-modal',
          'embedded-image-modal',
          'reference-video-modal',
          'universal-media-modal',
          'transcribe-exam-select-modal',
          'test-modal',
          'cbt-exam-modal',
          'video-modal',
          'image-lightbox-modal',
          'book-checkout-modal',
          'live-batch-contest-lobby-modal',
          'live-batch-merit-list-modal'
        ];
        sensitiveModalIds.forEach((mid) => {
          const m = document.getElementById(mid);
          if (m) {
            m.classList.remove('hidden');
            m.style.display = 'none';
          }
        });

        const sensitiveBodyIds = [
          'comparison-modal-body',
          'reader-modal-body',
          'modal-viewport',
          'ref-video-modal-viewport',
          'universal-modal-viewport',
          'test-main-body-container',
          'video-player-container'
        ];
        sensitiveBodyIds.forEach((bid) => {
          const b = document.getElementById(bid);
          if (b) b.innerHTML = '';
        });

        document.documentElement.classList.remove('rp-modal-scroll-locked');
        document.documentElement.style.overflow = '';
        document.body.classList.remove('modal-open', 'rp-modal-scroll-locked', 'cbt-fullscreen-active', 'immersive-fullscreen-lock', 'cbt-exam-fullscreen-lock', 'rp-learning-practice-active');
        document.body.style.overflow = '';
        if (typeof showLoader === 'function') showLoader(false, true);
      } catch (_closeErr) {}
    }

export function restorePortalModalsForAuthenticatedSession() {
      try {
        document.querySelectorAll('.modal-backdrop').forEach((el) => {
          if (el.classList.contains('rp-pro-modal-backdrop') || el.id === 'session-termination-alert-modal') return;
          el.classList.remove('hidden');
          if (!el.style.display || el.style.display === '') {
            el.style.display = 'none';
          }
        });
        document.documentElement.classList.remove('rp-modal-scroll-locked');
        document.documentElement.style.overflow = '';
        document.body.classList.remove('modal-open', 'rp-modal-scroll-locked', 'cbt-fullscreen-active', 'immersive-fullscreen-lock', 'cbt-exam-fullscreen-lock', 'rp-learning-practice-active');
        document.body.style.overflow = '';
      } catch (_restoreErr) {}
    }

export function resetMaterialSessionLocksAndSyncState() {
      try { _activeMaterialOpenLocks.clear(); } catch (_e) {}
      try { _inFlightMaterialHydrations.clear(); } catch (_e) {}
      try { _shortReadCache.clear(); _inFlightReadRequests.clear(); } catch (_e) {}
      _inFlightDashboardSyncPromise = null;
      _lastDashboardSyncOkTs = 0;
      activeBgSyncCount = 0;
      window.isPortalDataLoading = false;
      if (_bgSyncDoneHideTimer) {
        clearTimeout(_bgSyncDoneHideTimer);
        _bgSyncDoneHideTimer = null;
      }
      window._rpLiveTestLaunchInProgress = false;
      window.isCbtExamActive = false;
      const bar = document.getElementById('top-sync-progress-bar');
      if (bar) {
        bar.style.opacity = '0';
        bar.style.width = '0%';
      }
      const pill = document.getElementById('bg-sync-status-pill');
      if (pill) pill.style.display = 'none';
      if (typeof window.invalidateWeakVaultMemoCache === 'function') {
        try { window.invalidateWeakVaultMemoCache(); } catch (_wvErr) {}
      }
      if (typeof window.resetLoadedMaterialTabsCache === 'function') {
        try { window.resetLoadedMaterialTabsCache(); } catch (_rErr) {}
      }
    }

if (typeof window !== 'undefined') {
      window.closeAllOpenPortalModalsOnLogout = closeAllOpenPortalModalsOnLogout;
      window.restorePortalModalsForAuthenticatedSession = restorePortalModalsForAuthenticatedSession;
      window.resetMaterialSessionLocksAndSyncState = resetMaterialSessionLocksAndSyncState;
    }

export function clearAllPortalCacheOnLogout() {
      try {
        const keysToRemove = [
          'steno_user',
          'steno_fast_cache_v3',
          'steno_user_custom_prefs',
          'steno_public_top_banner',
          'steno_dashboard_custom_banner',
          'steno_date_specific_banners',
          'steno_portal_notifications_v1',
          'steno_user_engagement_analytics_v1',
          'steno_all_eval_rules',
          'rp_skill_last_active_tab',
          'rp_skill_active_session_map',
          'rp_skill_weak_outlines_vault_v1',
          'rp_skill_cbt_saved_mcqs_v1',
          'rp_skill_cbt_mistake_bank_v1',
          'rp_active_test_autosave_v1',
          'rp_active_cbt_autosave_v1',
          'rp_active_typing_offline_bundle_v1',
          'rp_active_cbt_offline_bundle_v1',
          'rp_test_transcript_cache_v1',
          'rp_pitman_layout_mode_v1',
          'rp_pyramid_config_v1',
          'rp_book_store_fast_cache_v1',
          'rp_book_wishlist_v1',
          'rp_attempt_latency_cache_v1',
          'rp_eval_rules_cache_v1',
          'rp_live_scheduled_tests_v1',
          'rp_saved_bookmarks_v1',
          'rp_recent_items_v1',
          'rp_video_resume_v1',
          'rp_pdf_last_page_v1',
          'rp_audio_prefs_v1',
          'rp_video_speed_pref_v1',
          'rp_reading_preset_v1',
          'rp_vc_audio_only_default_v1',
          'rp_pinned_eval_rules_v1',
          'rp_blocked_users_map',
          'rp_global_device_locks_v1',
          'rp_triggered_live_reminders_v1',
          'rp_dismissed_live_reminders_v1',
          'steno_test_history',
          'steno_login_attempts',
          'rp_static_session_tok_v1',
          'rp_static_login_ts_v1'
        ];
        keysToRemove.forEach(k => {
          try { localStorage.removeItem(k); } catch (e) {}
        });
        // Preserve user's UI theme (steno_theme), browser device binding ID, and dismissed build ID; wipe all user/session caches
        const preservedKeys = new Set(['steno_theme', 'rp_client_device_id_v1', 'rp_dismissed_build_id_v1']);
        const allLocalKeys = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || preservedKeys.has(k)) continue;
          if (
            k.startsWith('rp_skill_') ||
            k.startsWith('rp_daily_goal') ||
            k.startsWith('rp_live_test_attempts_') ||
            k.startsWith('rp_active_') ||
            k.startsWith('rp_portal_') ||
            k.startsWith('rp_best_streak_') ||
            k.startsWith('rp_dictation_') ||
            k.startsWith('rp_triggered_') ||
            k.startsWith('rp_dismissed_') ||
            k.startsWith('rp_cbt_') ||
            k.startsWith('steno_')
          ) {
            allLocalKeys.push(k);
          }
        }
        allLocalKeys.forEach(k => {
          try { localStorage.removeItem(k); } catch (e) {}
        });
      } catch (e) {}
      try { sessionStorage.clear(); } catch (e) {}
      try { clearAllMemoizedJsonStorage(); } catch (e) {}
      try { clearAllMaterialBytesCache(); } catch (e) {}
      try { resetMaterialSessionLocksAndSyncState(); } catch (e) {}
      try { _shortReadCache.clear(); _inFlightReadRequests.clear(); } catch (e) {}
      try { _inFlightEvalRulesHydration = null; _inFlightMaterialHydrations.clear(); } catch (e) {}
      try {
        if ('caches' in window && window.caches && typeof window.caches.keys === 'function') {
          window.caches.keys().then(names => {
            names.forEach(name => { try { window.caches.delete(name); } catch (e) {} });
          }).catch(() => {});
        }
      } catch (e) {}
      // Reset in-memory cached state & transient subtab/mode filters so no previous session state persists
      portalState.currentSubtabFilter = { audio: 'ALL', pdf: 'ALL', pitman: 'ALL', typingtest: 'ALL', videocourse: 'ALL', cbttest: 'ALL' };
      portalState.allEvaluationRules = {};
      window.allEvaluationRules = {};
      window.activeScheduledLiveTestObj = null;
      window._rpActiveCombinedLiveTestState = null;
      window._rpActiveTypingSplitLayout = '';
      window.__rpDriveFallbackCache = {};
      window.__rpPrebufferedTrackMap = {};
      window.__rpMergedTrackRawDurations = [];
      window.__rpMergedTrackDurations = [];
      window.activeDictationTrackQueue = [];
      window.activeDictationTrackIndex = 0;
      if (window.rpAudioCacheManager && typeof window.rpAudioCacheManager.clearBlobUrls === 'function') {
        try { window.rpAudioCacheManager.clearBlobUrls(); } catch (_cbErr) {}
      }
      portalState.globalData = {
        stats: { activeUsers: 0, materialsCount: 0, testsTaken: 0 },
        homework: [],
        announcements: [],
        leaderboard: [],
        userHistory: [],
        banner: { enabled: false, text: '', startTime: '', stopTime: '' },
        dashboardBanner: { mode: 'hidden', imageUrl: '', title: '', text: '' }
      };
      portalState.adminData = { users: [], logs: [], subtabs: [], feedbacks: [], banner: { enabled: false, text: '' } };
      portalState.materialsData = [];
      portalState.subtabsData = [];
      portalState.allTestHistoryList = [];
      try {
        [
          'dedicated-livetests-grid',
          'pdf-grid',
          'audio-grid',
          'pitman-grid',
          'words-grid',
          'videocourse-grid',
          'cbt-catalog-grid',
          'typing-passage-grid',
          'homework-list',
          'announcement-list'
        ].forEach((gid) => {
          const el = document.getElementById(gid);
          if (!el) return;
          delete el.dataset.rpRenderSig;
          delete el.dataset.renderedSig;
          delete el.dataset.renderedCount;
          delete el.dataset.renderedFirstKey;
          delete el.dataset.renderedLoadingState;
          el.innerHTML = '';
        });
      } catch (_gridResetErr) {}
      if (window.__selectedWeakVaultWords && typeof window.__selectedWeakVaultWords.clear === 'function') {
        try { window.__selectedWeakVaultWords.clear(); } catch (_e) {}
      }
      if (typeof window.clearHelpFeedbackClientCaches === 'function') {
        try { window.clearHelpFeedbackClientCaches(); } catch (_hfErr) {}
      }
      if (typeof window.resetWeeklyErrorTrendMemoryState === 'function') {
        try { window.resetWeeklyErrorTrendMemoryState(); } catch (_wtErr) {}
      }
    }

export function showSecurityTerminationWarning(reasonMsg, isBlockedAccount, isDifferentDeviceFlag) {
      const lowerReason = String(reasonMsg || '').toLowerCase();
      const isOtherDevice = !isBlockedAccount && Boolean(
        isDifferentDeviceFlag === true ||
        lowerReason.includes('another device') ||
        lowerReason.includes('different device') ||
        lowerReason.includes('single active device') ||
        lowerReason.includes('other browser')
      );
      const msg = reasonMsg || (isBlockedAccount
        ? '🚫 Your account has been blocked by the Administrator. You have been immediately logged out.'
        : (isOtherDevice
          ? '⚠️ Security Alert: Your account was signed in on another device or browser. You have been immediately logged out on this device.'
          : 'Your session has expired. Please sign in again to continue.'));

      const banner = document.getElementById('auth-security-termination-banner');
      const bannerIcon = document.getElementById('auth-security-termination-icon');
      const bannerTitle = document.getElementById('auth-security-termination-title');
      const bannerMsg = document.getElementById('auth-security-termination-msg');
      if (banner) {
        banner.classList.remove('hidden');
        if (bannerIcon) bannerIcon.textContent = isBlockedAccount ? '🚫' : (isOtherDevice ? '⚠️' : '🔐');
        if (bannerTitle) {
          bannerTitle.textContent = isBlockedAccount
            ? 'Account Blocked by Administrator — Logged Out Immediately'
            : (isOtherDevice ? 'Signed In on Another Device — Logged Out Immediately' : 'Session Expired — Please Sign In Again');
        }
        if (bannerMsg) bannerMsg.textContent = msg;
      }

      const modal = document.getElementById('session-termination-alert-modal');
      const modalIcon = document.getElementById('session-termination-modal-icon');
      const modalTitle = document.getElementById('session-termination-modal-title');
      const modalDesc = document.getElementById('session-termination-modal-desc');
      const modalMeta = document.getElementById('session-termination-modal-meta');
      if (modal) {
        if (modalIcon) modalIcon.textContent = isBlockedAccount ? '🚫' : (isOtherDevice ? '📲' : '🔐');
        if (modalTitle) {
          modalTitle.textContent = isBlockedAccount
            ? 'Account Blocked — Immediate Logout'
            : (isOtherDevice ? 'Signed In on Another Device' : 'Session Expired — Sign In Again');
        }
        if (modalDesc) modalDesc.textContent = msg;
        if (modalMeta) {
          modalMeta.textContent = isBlockedAccount
            ? 'Status: BLOCKED • Please contact the Institute Administrator if you need assistance.'
            : (isOtherDevice
              ? 'Policy: Single Active Device Enforced • Previous session terminated automatically.'
              : 'Your secure portal session expired. Sign in again to restore your workspace.');
        }
        modal.classList.remove('hidden');
      }
    }

export function acknowledgeSessionTerminationModal() {
      const modal = document.getElementById('session-termination-alert-modal');
      if (modal) modal.classList.add('hidden');
    }

export function forceSingleDeviceLogout(reasonMsg, isBlockedAccount, isDifferentDeviceFlag) {
      if (!portalState.currentUser) return;
      const uid = portalState.currentUser.userId;
      const uname = portalState.currentUser.name;
      closeAllOpenPortalModalsOnLogout(true);
      cleanupAllAuthAndSessionResources();
      portalState.currentUser = null;
      clearAllPortalCacheOnLogout();
      logPortalAction(isBlockedAccount ? 'ACCOUNT_BLOCKED_LOGOUT' : 'SINGLE_DEVICE_LOGOUT', reasonMsg || 'Logged out due to security policy.', uid, uname);
      renderAuthView();
      switchAuthTab('login');
      if (typeof renderPromoBanner === 'function') renderPromoBanner();
      if (typeof fetchPublicFooterStats === 'function') fetchPublicFooterStats();
      showSecurityTerminationWarning(reasonMsg, Boolean(isBlockedAccount), isDifferentDeviceFlag);
      showToast((isBlockedAccount ? '🚫 ' : '🔒 ') + (reasonMsg || 'Your session was logged out.'));
    }

let _sessionVerifyInFlightPromise = null;
let _lastRemoteSessionVerifyAtMs = 0;

export async function verifyUserSession(forceRemote = false) {
      if (!portalState.currentUser || !portalState.currentUser.userId) return;
      try {
        const uidStr = String(portalState.currentUser.userId).trim();
        const blockedMap = JSON.parse(localStorage.getItem('rp_blocked_users_map') || '{}');
        if (blockedMap[uidStr]) {
          forceSingleDeviceLogout('🚫 Your account has been blocked by the Administrator. You have been immediately logged out across all devices.', true);
          return;
        }
        const globalLocks = JSON.parse(localStorage.getItem('rp_global_device_locks_v1') || '{}');
        const lockEntry = globalLocks[uidStr];
        if (lockEntry && lockEntry.locked) {
          if (lockEntry.mode === 'ALL_DEVICES' || (lockEntry.allowedDeviceId && lockEntry.allowedDeviceId !== CLIENT_DEVICE_ID)) {
            forceSingleDeviceLogout(lockEntry.reason || '🔒 Security Lock: Your account has been locked across all devices by the Administrator.', true);
            return;
          }
        }
      } catch (e) {}
      if (document.hidden) return;
      // Give freshly established logins an 8s propagation grace window before polling session token
      if (window._lastSuccessfulLoginAt && (Date.now() - window._lastSuccessfulLoginAt) < 8000) return;
      const nowMs = Date.now();
      if (!forceRemote && _lastRemoteSessionVerifyAtMs > 0 && (nowMs - _lastRemoteSessionVerifyAtMs) < 60000) {
        return;
      }
      if (_sessionVerifyInFlightPromise) {
        return _sessionVerifyInFlightPromise;
      }
      const sessToken = portalState.currentUser.sessionToken || portalState.currentUser.token || '';
      if (hasActivePortalSession(portalState.currentUser)) {
        _lastRemoteSessionVerifyAtMs = nowMs;
        _sessionVerifyInFlightPromise = (async () => {
          try {
            const verifyPayload = {
              userId: portalState.currentUser.userId,
              deviceId: CLIENT_DEVICE_ID
            };
            if (sessToken) verifyPayload.sessionToken = sessToken;
            const checkRes = await apiCall('verifySessionToken', verifyPayload, true);
            if (checkRes && (checkRes.valid === false || checkRes.sessionInvalid === true || checkRes.blocked === true || checkRes.lockedAcrossDevices === true || checkRes.differentDevice === true)) {
              const curTokNow = (portalState.currentUser && (portalState.currentUser.sessionToken || portalState.currentUser.token)) || '';
              if (!portalState.currentUser || (sessToken && curTokNow !== sessToken)) return;
              const isBlocked = Boolean(checkRes.blocked || checkRes.lockedAcrossDevices || checkRes.reason === 'ACCOUNT_BLOCKED' || checkRes.reason === 'DEVICE_LOCKED');
              const msg = checkRes.message || (isBlocked
                ? '🔒 Your account has been locked across all devices by the Administrator.'
                : '⚠️ Security Alert: Your account was signed in on another device. Cross-device lock is active (only 1 device allowed).');
              forceSingleDeviceLogout(msg, isBlocked, Boolean(checkRes.differentDevice || checkRes.reason === 'DIFFERENT_DEVICE_LOGIN'));
            } else if (checkRes && checkRes.valid === true && portalState.currentUser) {
              let userChanged = false;
              if (checkRes.adminPermissions && String(portalState.currentUser.adminPermissions || '') !== String(checkRes.adminPermissions)) {
                portalState.currentUser.adminPermissions = String(checkRes.adminPermissions);
                portalState.currentUser.AdminPermissions = String(checkRes.adminPermissions);
                userChanged = true;
              }
              if (checkRes.userRole && String(portalState.currentUser.role || '').toLowerCase() !== String(checkRes.userRole).toLowerCase()) {
                portalState.currentUser.role = String(checkRes.userRole).toLowerCase();
                userChanged = true;
              }
              if (userChanged) {
                persistPortalUser(portalState.currentUser);
                if (typeof window.applyAdminTabPermissions === 'function') window.applyAdminTabPermissions();
              }
              return true;
            }
            return false;
          } finally {
            _sessionVerifyInFlightPromise = null;
          }
        })();
        return _sessionVerifyInFlightPromise;
      }
      return false;
    }

export function ensureSessionVerifyLoopRunning() {
      if (window._sessionVerifyIntervalId) clearInterval(window._sessionVerifyIntervalId);
      window._sessionVerifyIntervalId = setInterval(() => {
        if (
          portalState.currentUser &&
          portalState.currentUser.userId &&
          !document.hidden &&
          (typeof navigator === 'undefined' || navigator.onLine !== false) &&
          !document.body.classList.contains('cbt-exam-fullscreen-lock') &&
          !document.body.classList.contains('immersive-fullscreen-lock')
        ) {
          Promise.resolve(verifyUserSession(false)).catch(() => {});
          if (typeof checkStaticSessionRenewalReminder === 'function') checkStaticSessionRenewalReminder();
        }
      }, 45000);
    }

ensureSessionVerifyLoopRunning();

window.addEventListener('focus', () => {
      if (!portalState.currentUser || document.hidden) return;
      if (_tabLastVisibleAtMs > 0 && (Date.now() - _tabLastVisibleAtMs) < 1500) return;
      if (window.isCbtExamActive || (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())) return;
      verifyUserSession(false);
    });

document.addEventListener('visibilitychange', () => {
      if (!document.hidden && portalState.currentUser) {
        if (window.isCbtExamActive || (typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning())) return;
        verifyUserSession(false);
      }
    });

window.addEventListener('storage', (ev) => {
      if (!portalState.currentUser || !portalState.currentUser.userId) return;
      if (ev.key === 'rp_blocked_users_map' || ev.key === 'rp_global_device_locks_v1' || ev.key === 'steno_user') {
        verifyUserSession(true);
      }
    });

const LOCAL_ONLY_NOISY_ACTIVITY_TYPES = {
      TAB_SWITCH: true,
      SUBTAB_SWITCH: true,
      ADMIN_SUBTAB_SWITCH: true,
      VIEW_TAB: true,
      NAVIGATE: true,
      SEARCH_FILTER: true
    };

export function formatCanonicalActivityActor(rawName, rawRole = '') {
      let name = String(rawName || '').trim();
      let role = String(rawRole || '').trim().toUpperCase();
      // Extract and strip leading [ROLE] tags (e.g., "[USER] Abhi kashyap" -> "Abhi kashyap", role "USER")
      const leadMatch = name.match(/^\[\s*([A-Za-z0-9_\- ]+)\s*\]\s*/);
      if (leadMatch) {
        if (!role) role = String(leadMatch[1] || '').trim().toUpperCase();
        name = name.slice(leadMatch[0].length).trim();
      }
      // Extract and strip trailing (ROLE) tags (e.g., "Abhi kashyap (USER)" -> "Abhi kashyap", role "USER")
      const trailMatch = name.match(/\s*\(\s*([A-Za-z0-9_\- ]+)\s*\)\s*$/);
      if (trailMatch) {
        if (!role) role = String(trailMatch[1] || '').trim().toUpperCase();
        name = name.slice(0, name.length - trailMatch[0].length).trim();
      }
      // Clean any remaining repeated leading/trailing role tags
      name = name.replace(/^(?:\[\s*[A-Za-z0-9_\- ]+\s*\]\s*)+/, '').replace(/(?:\s*\(\s*[A-Za-z0-9_\- ]+\s*\))+$/, '').trim();
      if (!name) name = 'Guest';
      if (role) return `${name} (${role})`;
      return name;
    }
window.formatCanonicalActivityActor = formatCanonicalActivityActor;

export function logPortalAction(activityType, details, overrideUserId = null, overrideUserName = null, overrideUserRole = null) {
      const uid = overrideUserId || (portalState.currentUser ? portalState.currentUser.userId : 'GUEST');
      const currentRoleUpper = portalState.currentUser && (portalState.currentUser.role || portalState.currentUser.Role)
        ? String(portalState.currentUser.role || portalState.currentUser.Role).trim().toUpperCase()
        : '';
      // Resolve true role from override, matching user record, or current session
      let resolvedRole = String(overrideUserRole || '').trim().toUpperCase();
      if (!resolvedRole && overrideUserId && portalState.adminData && Array.isArray(portalState.adminData.users)) {
        const matched = portalState.adminData.users.find(u => String(u.UserID || u.userId || '').trim() === String(overrideUserId).trim());
        if (matched && (matched.Role || matched.role)) resolvedRole = String(matched.Role || matched.role).trim().toUpperCase();
      }
      if (!resolvedRole && (!overrideUserId || String(overrideUserId).trim() === String(portalState.currentUser?.userId || '').trim())) {
        resolvedRole = currentRoleUpper;
      }
      const rawActorInput = String(overrideUserName || (portalState.currentUser ? (portalState.currentUser.name || portalState.currentUser.Name || 'User') : 'Guest')).trim();
      const actorStripMatch = rawActorInput.match(/\s*\(\s*(SUPERADMIN|ADMIN|MONITOR|USER|GUEST)\s*\)\s*$/i);
      if (!resolvedRole && actorStripMatch) resolvedRole = actorStripMatch[1].toUpperCase();
      const cleanName = rawActorInput
        .replace(/^(?:\[\s*[A-Za-z0-9_\- ]+\s*\]\s*)+/, '')
        .replace(/(?:\s*\(\s*[A-Za-z0-9_\- ]+\s*\))+$/, '')
        .trim();
      const finalName = (!cleanName || /^admin\/superadmin$/i.test(cleanName))
        ? (portalState.currentUser ? String(portalState.currentUser.name || portalState.currentUser.Name || 'Admin').trim() : 'Guest')
        : cleanName;
      const finalRole = resolvedRole || (uid === 'GUEST' ? 'GUEST' : 'USER');
      const entry = {
        LogID: 'LOG-' + Date.now() + '-' + Math.floor(Math.random() * 900 + 100),
        UserID: uid,
        UserName: finalName,
        UserRole: finalRole,
        ActivityType: activityType,
        Details: details,
        Timestamp: new Date().toISOString()
      };
      if (!portalState.adminData) portalState.adminData = {};
      if (!Array.isArray(portalState.adminData.logs)) portalState.adminData.logs = [];
      portalState.adminData.logs.unshift(entry);
      if (portalState.adminData.logs.length > 500) portalState.adminData.logs.length = 500;
      try {
        if (!Array.isArray(window._rpAuditLogsMemCache)) {
          window._rpAuditLogsMemCache = JSON.parse(localStorage.getItem('rp_skill_audit_logs') || '[]');
          if (!Array.isArray(window._rpAuditLogsMemCache)) window._rpAuditLogsMemCache = [];
        }
        window._rpAuditLogsMemCache.unshift(entry);
        if (window._rpAuditLogsMemCache.length > 500) window._rpAuditLogsMemCache.length = 500;
        if (!window._rpAuditLogsFlushTimer) {
          window._rpAuditLogsFlushTimer = setTimeout(() => {
            window._rpAuditLogsFlushTimer = 0;
            try {
              localStorage.setItem('rp_skill_audit_logs', JSON.stringify(window._rpAuditLogsMemCache || []));
            } catch (_lsErr) {}
          }, 600);
        }
      } catch (e) {}
      if (portalState.activeTab === 'admin' && typeof renderAdminLogs === 'function') {
        const logsPane = document.getElementById('admin-sub-logs');
        if (logsPane && logsPane.style.display !== 'none') {
          renderAdminLogs();
        }
      }
      const normType = String(activityType || '').toUpperCase().trim();
      if (
        !LOCAL_ONLY_NOISY_ACTIVITY_TYPES[normType] &&
        hasActivePortalSession(portalState.currentUser)
      ) {
        apiCall('logActivity', {
          userId: uid,
          userName: finalName,
          userRole: finalRole,
          activityType: activityType,
          details: details
        }, true);
      }
    }

export function buildReadCacheKey(action, payload) {
      try {
        const clean = {};
        if (payload && typeof payload === 'object') {
          Object.keys(payload).sort().forEach((k) => {
            if (
              k === 'authSessionToken' ||
              k === 'sessionToken' ||
              k === 'authDeviceId' ||
              k === 'deviceId' ||
              k === '_isSwrBgRefresh' ||
              k === '_quietBackground' ||
              k === '_quietPrefetch' ||
              k === '_keepAliveOnNav'
            ) return;
            clean[k] = payload[k];
          });
        }
        const curUser = (typeof portalState !== 'undefined' && portalState && portalState.currentUser) ? portalState.currentUser : null;
        if (curUser && curUser.userId && !clean.authUserId) {
          clean.__ctxUid = String(curUser.userId);
          clean.__ctxRole = String(curUser.role || curUser.Role || 'user').toLowerCase();
        }
        return action + '::' + JSON.stringify(clean);
      } catch (e) {
        return action;
      }
    }

export function clearShortReadApiCache() {
      _shortReadCache.clear();
      _shortReadCacheGen += 1;
      _lastDashboardSyncOkTs = 0;
    }

window.clearShortReadApiCache = clearShortReadApiCache;

export const PENDING_CLOUD_WRITES_KEY = 'rp_pending_cloud_writes_v1';

export let _isFlushingPendingWrites = false;

export function enqueuePendingCloudWrite(action, payload) {
      if (!QUEUEABLE_WRITE_ACTIONS[action]) return;
      try {
        const list = JSON.parse(localStorage.getItem(PENDING_CLOUD_WRITES_KEY) || '[]');
        list.push({
          id: 'PW-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          action,
          payload,
          queuedAt: Date.now()
        });
        if (list.length > 40) list.splice(0, list.length - 40);
        localStorage.setItem(PENDING_CLOUD_WRITES_KEY, JSON.stringify(list));
      } catch (e) {}
    }

export async function flushPendingCloudWrites() {
      if (_isFlushingPendingWrites || !navigator.onLine) return;
      let list = [];
      try {
        list = JSON.parse(localStorage.getItem(PENDING_CLOUD_WRITES_KEY) || '[]');
      } catch (e) {
        list = [];
      }
      if (!Array.isArray(list) || list.length === 0) return;
      _isFlushingPendingWrites = true;
      try {
        const remaining = [];
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!item || !item.action) continue;
          const res = await apiCall(item.action, item.payload || {}, true, 0, 500, true);
          if (!res || (!res.success && res.networkError)) {
            remaining.push(item);
          }
        }
        localStorage.setItem(PENDING_CLOUD_WRITES_KEY, JSON.stringify(remaining));
      } catch (e) {
      } finally {
        _isFlushingPendingWrites = false;
      }
    }

export const FAILED_TEST_QUEUE_KEY = 'rp_failed_test_submissions_queue_v1';

export let _isFlushingFailedTests = false;

export function getFailedTestSubmissionQueue() {
      try {
        const raw = localStorage.getItem(FAILED_TEST_QUEUE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }

export function saveFailedTestSubmissionQueue(list) {
      try {
        localStorage.setItem(FAILED_TEST_QUEUE_KEY, JSON.stringify((list || []).slice(-30)));
      } catch (e) {}
      renderUnsyncedTestRetryBanner();
    }

export function enqueueFailedTestSubmission(payload) {
      if (!payload || typeof payload !== 'object') return;
      const queue = getFailedTestSubmissionQueue();
      const fingerprint = `${payload.userId || ''}|${payload.examName || ''}|${payload.timestamp || payload.date || ''}|${payload.wpm || payload.netSpeed || payload.score || ''}`;
      if (!queue.some(item => item.fingerprint === fingerprint)) {
        queue.push({
          id: 'FTQ-' + Date.now() + '-' + Math.floor(Math.random() * 999),
          action: 'saveTestHistory',
          fingerprint,
          queuedAt: new Date().toISOString(),
          payload: { ...payload }
        });
        saveFailedTestSubmissionQueue(queue);
      } else {
        renderUnsyncedTestRetryBanner();
      }
    }

export function renderUnsyncedTestRetryBanner() {
      const queue = getFailedTestSubmissionQueue();
      let bar = document.getElementById('rp-unsynced-test-retry-bar');
      if (!queue.length) {
        if (bar) bar.remove();
        return;
      }
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'rp-unsynced-test-retry-bar';
        bar.style.cssText = 'position:fixed; bottom:18px; left:18px; z-index:99999; background:#0f172a; color:#f8fafc; border:1px solid rgba(245,158,11,0.65); border-left:4px solid #f59e0b; border-radius:12px; padding:10px 14px; box-shadow:0 12px 28px rgba(15,23,42,0.35); display:flex; align-items:center; gap:10px; font-size:12px; max-width:420px;';
        document.body.appendChild(bar);
      }
      bar.innerHTML = `
        <i class="fa-solid fa-cloud-arrow-up" style="color:#fbbf24; font-size:15px;"></i>
        <div style="flex:1; min-width:0;">
          <div style="font-weight:800; color:#fef3c7;">Unsynced Test Result${queue.length === 1 ? '' : 's'} (${queue.length})</div>
          <div style="font-size:11px; color:#cbd5e1;">Saved safely on this device while offline.</div>
        </div>
        <button type="button" onclick="window.retryFailedTestSubmissionsNow(false)" style="background:#f59e0b; color:#0f172a; border:none; border-radius:8px; padding:6px 11px; font-size:11px; font-weight:900; cursor:pointer; white-space:nowrap;">
          Retry Now
        </button>
      `;
    }

window.retryFailedTestSubmissionsNow = async function(silent = false) {
      if (_isFlushingFailedTests || !portalState.currentUser || !portalState.currentUser.userId) return;
      const queue = getFailedTestSubmissionQueue();
      if (!queue.length) return;
      _isFlushingFailedTests = true;
      const remaining = [];
      let syncedCount = 0;
      for (const entry of queue) {
        try {
          const res = await apiCall('saveTestHistory', { ...entry.payload }, true, 0, 500, true);
          if (res && res.success) {
            syncedCount++;
          } else {
            remaining.push(entry);
          }
        } catch (e) {
          remaining.push(entry);
        }
      }
      _isFlushingFailedTests = false;
      saveFailedTestSubmissionQueue(remaining);
      if (!silent && typeof showToast === 'function') {
        if (syncedCount > 0 && remaining.length === 0) {
          showToast(`✅ Synced ${syncedCount} pending test result(s) to your account!`);
        } else if (syncedCount > 0) {
          showToast(`✅ Synced ${syncedCount} test result(s); ${remaining.length} still pending.`);
        } else {
          showToast('⚠️ Still offline or server busy — results remain safely queued on this device.');
        }
      }
    };

onDomReady(() => {
      renderUnsyncedTestRetryBanner();
    });

const STANDALONE_ENV_BROKEN_KEY = 'rp_env_gas_broken_v1';
const isStandaloneEnvGasBroken = (envUrl) => {
  const cleanUrl = String(envUrl || '').trim();
  if (!cleanUrl) return false;
  if (typeof window !== 'undefined' && window._rpStandaloneEnvGasBroken === cleanUrl) return true;
  if (typeof window !== 'undefined' && window._rpStandaloneEnvGasBroken === true) return true;
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STANDALONE_ENV_BROKEN_KEY) === cleanUrl) {
      return true;
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STANDALONE_ENV_BROKEN_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.url === cleanUrl && Number(parsed.exp) > Date.now()) {
            return true;
          }
          if (parsed && parsed.url === cleanUrl && Number(parsed.exp) <= Date.now()) {
            localStorage.removeItem(STANDALONE_ENV_BROKEN_KEY);
          }
        } catch (_parseErr) {
          localStorage.removeItem(STANDALONE_ENV_BROKEN_KEY);
        }
      }
    }
  } catch (_sErr) {}
  return false;
};
const markStandaloneEnvGasBroken = (envUrl) => {
  const cleanUrl = String(envUrl || '').trim();
  if (typeof window !== 'undefined') window._rpStandaloneEnvGasBroken = cleanUrl || true;
  if (!cleanUrl) return;
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(STANDALONE_ENV_BROKEN_KEY, cleanUrl);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STANDALONE_ENV_BROKEN_KEY, JSON.stringify({ url: cleanUrl, exp: Date.now() + 24 * 60 * 60 * 1000 }));
    }
  } catch (_sErr) {}
};

if (typeof window !== 'undefined' && !window._rpPendingSubBeaconWired) {
  window._rpPendingSubBeaconWired = true;
  window.addEventListener('pagehide', () => {
    try {
      if (!navigator || typeof navigator.sendBeacon !== 'function') return;
      const pendingList = getFailedTestSubmissionQueue().filter(p => p && p.action === 'saveTestHistory' && p.payload);
      if (!pendingList.length) return;
      const isStaticDeploy = isKnownStaticHost();
      const configuredStandaloneUrl = typeof resolveStandaloneBackendUrl === 'function' ? resolveStandaloneBackendUrl() : '';
      const defaultGasUrl = String(DEFAULT_APPS_SCRIPT_URL || '').trim();
      const standaloneUrl = (configuredStandaloneUrl && defaultGasUrl && configuredStandaloneUrl !== defaultGasUrl && isStandaloneEnvGasBroken(configuredStandaloneUrl))
        ? defaultGasUrl
        : (configuredStandaloneUrl || defaultGasUrl);
      const targetUrl = (!isStaticDeploy && !window._rpGasProxyUnavailable) ? '/api/gas-proxy' : standaloneUrl;
      if (!targetUrl) return;
      const isProxy = targetUrl === '/api/gas-proxy';
      pendingList.slice(0, 2).forEach(entry => {
        const clonePayload = { ...entry.payload };
        if (portalState.currentUser && portalState.currentUser.userId && !clonePayload.authSessionToken) {
          clonePayload.authUserId = portalState.currentUser.userId;
          clonePayload.authSessionToken = String(portalState.currentUser.sessionToken || portalState.currentUser.token || '');
        }
        let bodyJson = JSON.stringify({ action: 'saveTestHistory', payload: clonePayload });
        if (bodyJson.length > 58000) {
          delete clonePayload.cbtQuestionsReview;
          if (typeof clonePayload.referenceText === 'string' && clonePayload.referenceText.length > 12000) {
            clonePayload.referenceText = clonePayload.referenceText.slice(0, 12000);
          }
          if (typeof clonePayload.userTranscription === 'string' && clonePayload.userTranscription.length > 12000) {
            clonePayload.userTranscription = clonePayload.userTranscription.slice(0, 12000);
          }
          bodyJson = JSON.stringify({ action: 'saveTestHistory', payload: clonePayload });
        }
        if (bodyJson.length <= 62000) {
          const blob = new Blob([bodyJson], { type: isProxy ? 'application/json' : 'text/plain;charset=utf-8' });
          navigator.sendBeacon(targetUrl, blob);
        }
      });
    } catch (_beaconErr) {}
  });
}

const NON_IDEMPOTENT_NO_RETRY_ACTIONS = {
  sendScorecardPdf: true,
  sendTelegramBatchWebhookAlert: true,
  sendTelegramAlert: true,
  publishLiveTestRankList: true,
  dispatchLiveTestAutoReminder: true,
  sendDailyCategoryTestReport: true,
  sendBatchDigestEmail: true,
  uploadMaterial: true,
  bulkUpdateMaterials: true,
  deleteMaterial: true,
  bulkDeleteMaterials: true,
  purgeExpiredMaterials: true,
  saveScheduledLiveTests: true,
  saveBatchGroupMessage: true,
  submitOutlineRequest: true,
  submitStudentFeePayment: true,
  submitBookOrder: true,
  saveBookOrderTracking: true,
  bulkSaveBookOrderTracking: true,
  requestBookRefund: true,
  submitFeedback: true,
  manageSubtab: true,
  saveFeeInstallmentRecord: true,
  saveBook: true,
  saveBookCoupons: true,
  uploadShorthandPad: true,
  saveSettings: true,
  applyEnrollmentValidity: true,
  bulkOnboardStudentsCsv: true,
  sendBulkVerificationReminders: true,
  createSpreadsheetBackup: true
};

const NON_CATALOG_INVALIDATING_WRITES = {
  logActivity: true,
  saveExamDraft: true,
  clearExamDraft: true,
  syncUserCloudState: true,
  saveDailyGoalProgress: true,
  saveWeeklyStudyPlanner: true,
  saveWeeklyErrorTrend: true,
  sendScorecardPdf: true,
  sendMfaOtp: true,
  forgetPassword: true
};

function _buildWriteInFlightSignature(action, rawPayload) {
  try {
    const clean = {};
    if (rawPayload && typeof rawPayload === 'object') {
      Object.keys(rawPayload).sort().forEach((k) => {
        if (k === '_requestId' || k === '_quietBackground' || k === '_quietPrefetch' || k === 'authSessionToken' || k === 'sessionToken' || k === 'deviceId' || k === 'authDeviceId') return;
        clean[k] = rawPayload[k];
      });
    }
    return `${action}::${JSON.stringify(clean)}`;
  } catch (_e) {
    return '';
  }
}

export async function _coreApiCall(action, payload = {}, silent = false, retries = null, delay = 750, skipQueue = false) {
      const isReadAction = !!READ_ONLY_ACTIONS[action];
      let writeInFlightKey = '';
      if (!isReadAction) {
        if (!NON_CATALOG_INVALIDATING_WRITES[action]) {
          clearShortReadApiCache();
        }
        // Coalesce identical concurrent mutating requests so rapid double-clicks cannot create duplicate records
        if (action !== 'logActivity' && action !== 'saveExamDraft' && action !== 'syncUserCloudState') {
          writeInFlightKey = _buildWriteInFlightSignature(action, payload);
          if (writeInFlightKey && _inFlightWriteRequests.has(writeInFlightKey)) {
            return _inFlightWriteRequests.get(writeInFlightKey);
          }
        }
        if (payload && typeof payload === 'object' && !payload._requestId) {
          payload._requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
        }
      }
      if (retries === null || retries === undefined) {
        if (action === 'saveTestHistory') {
          retries = 2;
          if (delay === 750) delay = 550;
        } else {
          // Never auto-retry non-idempotent mutating writes (only read actions retry once by default)
          retries = (AUTH_NON_RETRY_ACTIONS[action] || NON_IDEMPOTENT_NO_RETRY_ACTIONS[action]) ? 0 : (isReadAction ? 1 : 0);
        }
      }

      // Spread simultaneous Live Test submissions across a short random window so Apps Script locks stay responsive
      if (
        action === 'saveTestHistory' &&
        !skipQueue &&
        payload &&
        !payload._liveJitterApplied &&
        (payload.isLiveTest === true || payload.isLive === true || Boolean(payload.liveTestId))
      ) {
        payload._liveJitterApplied = true;
        const jitterMs = computeLiveSubmitJitterMs(6500);
        if (jitterMs > 0) {
          await new Promise(resolve => setTimeout(resolve, jitterMs));
        }
      }

      const isSwrBgRefresh = Boolean(payload && payload._isSwrBgRefresh);
      const canShortCache = isReadAction && !NON_CACHEABLE_READ_ACTIONS[action] && !payload._bypassCache;
      const readCacheGen = _shortReadCacheGen;
      const keepAliveEarly = Boolean(payload && payload._keepAliveOnNav);
      const cacheKey = canShortCache ? buildReadCacheKey(action, payload) : '';
      if (canShortCache) {
        const cached = _shortReadCache.get(cacheKey);
        if (cached && !isSwrBgRefresh) {
          const cacheAge = Date.now() - cached.ts;
          if (cacheAge < SHORT_READ_CACHE_TTL_MS) {
            return cached.data;
          }
          if (cacheAge < SHORT_READ_CACHE_SWR_MS && SWR_READ_ACTIONS[action] && !payload.forceFresh) {
            if (!_inFlightReadRequests.has(cacheKey)) {
              const bgPayload = { ...(payload || {}), _isSwrBgRefresh: true, _quietBackground: true, _keepAliveOnNav: true };
              _coreApiCall(action, bgPayload, true, 0, 500, true).catch(() => {});
            }
            return cached.data;
          }
        }
        const existingInFlight = _inFlightReadRequests.get(cacheKey);
        if (existingInFlight) {
          if (canReuseInFlightReadEntry(existingInFlight, !keepAliveEarly)) {
            return existingInFlight.promise;
          }
          _inFlightReadRequests.delete(cacheKey);
        }
      }

      const ALWAYS_SILENT_ACTIONS = {
        logActivity: true,
        verifySessionToken: true,
        getPublicStats: true,
        getEvaluationRules: true,
        getHelpContacts: true,
        getBatchGroupMessages: true,
        getStreamRecord: true,
        syncUserCloudState: true,
        saveWeeklyStudyPlanner: true,
        getWeeklyStudyPlanner: true,
        saveDailyPracticeGoal: true,
        getBlockedPinZones: true
      };
      const isExplicitSilent = Boolean(
        silent === true ||
        (silent && typeof silent === 'object' && silent.silent === true) ||
        ALWAYS_SILENT_ACTIONS[action]
      );
      const useSilent = isExplicitSilent;
      const quietBackground = Boolean(payload && payload._quietBackground);
      const didShowBgSync = Boolean(useSilent && portalState.currentUser && !ALWAYS_SILENT_ACTIONS[action] && !quietBackground);
      const isQuietPrefetchCall = Boolean(payload && payload._quietPrefetch);
      if (payload && ('_quietBackground' in payload || '_quietPrefetch' in payload || '_isSwrBgRefresh' in payload)) {
        payload = { ...payload };
        delete payload._quietBackground;
        delete payload._quietPrefetch;
        delete payload._isSwrBgRefresh;
      }
      let bgSyncIncremented = false;
      if (!useSilent) {
        const friendlyApiLabels = {
          login: 'Signing you in…',
          signup: 'Creating your account…',
          verifyMfaOtp: 'Verifying security code…',
          saveTestHistory: 'Saving official test result…',
          saveEvaluationRules: 'Saving evaluation rule…',
          uploadMaterial: 'Uploading study material…',
          updateMaterial: 'Updating study material…',
          bulkUpdateMaterials: 'Updating selected materials…',
          deleteMaterial: 'Removing study material…',
          bulkDeleteMaterials: 'Removing selected materials…',
          manageSubtab: 'Updating subtab directory…',
          uploadShorthandPad: 'Uploading shorthand pad photo…',
          saveShorthandPadAnnotation: 'Saving pad annotation…',
          sendTelegramAlert: 'Sending Telegram alert…',
          dispatchLiveTestAutoReminder: 'Dispatching Live Test reminder…',
          getAdminData: 'Loading Admin Control Center…',
          getTestHistoryDetail: 'Fetching detailed transcript & result…',
          getUserHistory: 'Loading test history…',
          getTestHistory: 'Loading test history…',
          getMaterials: 'Loading study materials…',
          getDashboardData: 'Loading workspace dashboard…',
          getBooks: 'Loading RP Book Store…',
          getBookOrders: 'Loading book orders…',
          getBookCoupons: 'Loading book coupons…',
          submitBookOrder: 'Submitting your book order…',
          saveBook: 'Saving book to RP Book Store…',
          deleteBook: 'Removing book from store…',
          updateBookOrderStatus: 'Updating book order status…',
          saveBookCoupons: 'Saving book coupon…',
          requestBookRefund: 'Submitting refund request…',
          saveBookOrderTracking: 'Saving courier tracking details…',
          bulkSaveBookOrderTracking: 'Updating bulk courier tracking…',
          reviewBookRefund: 'Updating refund decision…'
        };
        showLoader(true, false, friendlyApiLabels[action] || 'Working on your request…', false);
      } else if (didShowBgSync && !isQuietPrefetchCall) {
        setBackgroundSyncIndicator(true, 'Syncing portal data...');
        bgSyncIncremented = true;
      }

      const requestSessionToken = (portalState.currentUser && (portalState.currentUser.sessionToken || portalState.currentUser.token)) ? String(portalState.currentUser.sessionToken || portalState.currentUser.token) : '';
      if (!payload.deviceName) payload.deviceName = CLIENT_DEVICE_NAME;
      if (!payload.deviceId) payload.deviceId = CLIENT_DEVICE_ID;
      if (portalState.currentUser && portalState.currentUser.userId) {
        if (!payload.requesterId) payload.requesterId = portalState.currentUser.userId;
        if (!payload.requesterName) payload.requesterName = portalState.currentUser.name;
        if (!payload.sessionToken) payload.sessionToken = requestSessionToken;
        payload.authUserId = portalState.currentUser.userId;
        payload.authSessionToken = requestSessionToken;
        payload.authDeviceId = CLIENT_DEVICE_ID;
        payload.authDeviceName = CLIENT_DEVICE_NAME;
      }

      const NAV_CANCELLABLE_READ_ACTIONS = {
        getMaterials: true,
        getStreamRecord: true,
        getEvaluationRules: true,
        getTestDetail: true,
        getTestHistoryDetail: true,
        getUserHistory: true,
        getTestHistory: true,
        getBookReviews: true,
        getDriveFileBase64: true,
        getAdminLiveTestRanks: true,
        getAdminData: true,
        getFeeConfig: true,
        getFeeLedger: true,
        getBookOrders: true,
        getBookCoupons: true,
        getFeedbackHistory: true,
        getShorthandPads: true,
        getShorthandPadAnnotations: true,
        getHelpContacts: true
      };
      const HEAVY_TIMEOUT_ACTIONS = {
        getDashboardData: true,
        getAdminData: true,
        getDriveFileBase64: true,
        saveTestHistory: true,
        uploadMaterial: true,
        uploadAudioToDrive: true,
        uploadImageToDrive: true,
        uploadFileToDrive: true,
        uploadShorthandPad: true,
        sendScorecardPdf: true
      };

      const keepAliveOnNav = Boolean(payload && payload._keepAliveOnNav);
      if (payload && Object.prototype.hasOwnProperty.call(payload, '_keepAliveOnNav')) {
        delete payload._keepAliveOnNav;
      }

      const controller = new AbortController();
      controller._rpUserCancelled = false;
      controller._rpNavAborted = false;
      controller._rpTimedOut = false;
      controller._rpCancelOnNav = !keepAliveOnNav && Boolean(NAV_CANCELLABLE_READ_ACTIONS[action]);
      const timeoutBudget = computeApiTimeoutBudget({
        action,
        isReadAction,
        isHeavyAction: Boolean(HEAVY_TIMEOUT_ACTIONS[action]),
        keepAliveOnNav
      });

      const execPromise = (async () => {
        if (window._activeApiControllers && action !== 'logout' && action !== 'logActivity' && !keepAliveOnNav) {
          window._activeApiControllers.add(controller);
        }
        const timeoutMs = timeoutBudget.primaryTimeoutMs;
        const timeoutId = setTimeout(() => {
          controller._rpTimedOut = true;
          controller.abort();
        }, timeoutMs);
        let willRetry = false;

        try {
          let result = null;
          {
            const configuredStandaloneUrl = typeof resolveStandaloneBackendUrl === 'function' ? resolveStandaloneBackendUrl() : '';
            const defaultGasUrl = String(DEFAULT_APPS_SCRIPT_URL || '').trim();
            const standaloneUrl = (configuredStandaloneUrl && defaultGasUrl && configuredStandaloneUrl !== defaultGasUrl && isStandaloneEnvGasBroken(configuredStandaloneUrl))
              ? defaultGasUrl
              : (configuredStandaloneUrl || defaultGasUrl);
            const isFileProtocol = Boolean(window.location && window.location.protocol === 'file:');
            const isStaticDeploy = isKnownStaticHost();
            const isInEmbeddedIframe = (() => {
              try {
                return typeof window !== 'undefined' && window.self !== window.top;
              } catch (_e) {
                return true;
              }
            })();
            if (isStaticDeploy) {
              window._rpGasProxyUnavailable = true;
              window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
            }
            const hasCookieSessionMarker = Boolean(!requestSessionToken && portalState.currentUser && portalState.currentUser._cookieSession === true);
            const isLocalOrHostedOrigin = Boolean(
              !isFileProtocol &&
              !isStaticDeploy &&
              window.location &&
              /^https?:$/i.test(window.location.protocol) &&
              !window._rpGasProxyUnavailable &&
              (!isInEmbeddedIframe || window._rpGasProxyReady === true || hasCookieSessionMarker)
            );
            // Always prefer same-origin /api/gas-proxy on verified Node/Express origins; use direct cookie-free Google Apps Script on GitHub Pages, static hosts, or cookie-restricted embedded iframes
            const preferProxy = isLocalOrHostedOrigin || hasCookieSessionMarker || !standaloneUrl;
            const primaryEndpoint = preferProxy ? '/api/gas-proxy' : standaloneUrl;

            if (primaryEndpoint === '/api/gas-proxy' && isFileProtocol) {
              clearTimeout(timeoutId);
              if (window._activeApiControllers) window._activeApiControllers.delete(controller);
              return {
                success: false,
                networkError: true,
                message: 'Please open this portal via the official web URL to connect and sync your data.'
              };
            }

            const callParentApiProxy = (reqAction, reqPayload, abortSignal) => {
              return new Promise((resolve, reject) => {
                if (!window.parent || window.parent === window) {
                  reject(new Error('No parent proxy host available'));
                  return;
                }
                const requestId = 'rp_px_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
                let settled = false;
                const relayTimeout = setTimeout(() => {
                  if (!settled) {
                    settled = true;
                    cleanup();
                    reject(new Error('Parent proxy timeout'));
                  }
                }, 4000);
                const cleanup = () => {
                  clearTimeout(relayTimeout);
                  window.removeEventListener('message', onMsg);
                  if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
                };
                const onAbort = () => {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  const ae = new Error('Request aborted');
                  ae.name = 'AbortError';
                  reject(ae);
                };
                const onMsg = (ev) => {
                  if (ev.origin !== window.location.origin) return;
                  if (!ev.data || ev.data.type !== 'RP_API_PROXY_RESULT' || ev.data.requestId !== requestId) return;
                  if (settled) return;
                  settled = true;
                  cleanup();
                  if (ev.data.error && !ev.data.text) {
                    reject(new Error(String(ev.data.error)));
                    return;
                  }
                  resolve({
                    ok: Boolean(ev.data.ok),
                    status: Number(ev.data.status || 0),
                    contentType: String(ev.data.contentType || ''),
                    url: String(ev.data.url || ''),
                    rawText: String(ev.data.text || '')
                  });
                };
                window.addEventListener('message', onMsg);
                if (abortSignal) {
                  if (abortSignal.aborted) {
                    onAbort();
                    return;
                  }
                  abortSignal.addEventListener('abort', onAbort, { once: true });
                }
                try {
                  window.parent.postMessage({
                    type: 'RP_API_PROXY_CALL',
                    requestId: requestId,
                    action: reqAction,
                    payload: reqPayload
                  }, window.location.origin);
                } catch (postErr) {
                  settled = true;
                  cleanup();
                  reject(postErr);
                }
              });
            };

            const classifyNonJsonProxyReply = (statusCode, contentType, rawBody, finalUrl) => {
              const trimmedBody = String(rawBody || '').trim();
              const ctLower = String(contentType || '').toLowerCase();
              const urlLower = String(finalUrl || '').toLowerCase();
              const looksLikeHtml =
                ctLower.indexOf('text/html') !== -1 ||
                trimmedBody.startsWith('<!DOCTYPE') ||
                trimmedBody.startsWith('<!doctype') ||
                trimmedBody.startsWith('<html') ||
                trimmedBody.startsWith('<HTML');
              const isInIframe = isInEmbeddedIframe;
              const isMissingStaticRoute = statusCode === 404 || statusCode === 405;
              const hasExplicitCookieGateMarker = Boolean(
                urlLower.indexOf('__cookie_check') !== -1 ||
                urlLower.indexOf('accounts.google.com') !== -1 ||
                trimmedBody.indexOf('__cookie_check') !== -1 ||
                trimmedBody.indexOf('aistudio_auth_flow') !== -1
              );
              const isPreviewCookieGate = Boolean(
                !isMissingStaticRoute &&
                (hasExplicitCookieGateMarker || (isInIframe && (statusCode === 302 || statusCode === 401 || statusCode === 403 || looksLikeHtml)))
              );
              if (isPreviewCookieGate) {
                return 'Browser blocked the preview session cookie inside the embedded iframe. Click "Open in New Tab" at the top-right of the preview or allow third-party cookies for this preview to sign in.';
              }
              if (isMissingStaticRoute) {
                return 'Backend proxy route is unavailable on this static host (HTTP ' + statusCode + ').';
              }
              return 'Non-JSON response from backend server (HTTP ' + (statusCode || 'unknown') + ').';
            };

            const executeHttpPost = async (targetUrl, overrideSignal) => {
              const isProxyMode = targetUrl === '/api/gas-proxy';
              const bodyStr = JSON.stringify({ action: action, payload: payload });
              // Keep keepalive strictly for small payloads so large saveTestHistory POSTs never hit the shared 64KB browser quota or fail on GAS cross-origin 302 redirects
              const useKeepalive = (keepAliveOnNav || action === 'logActivity') && bodyStr.length <= 8192;
              const response = await fetch(targetUrl, {
                method: 'POST',
                redirect: 'follow',
                credentials: isProxyMode ? 'include' : 'omit',
                cache: 'no-store',
                keepalive: useKeepalive,
                headers: { 'Content-Type': isProxyMode ? 'application/json' : 'text/plain;charset=utf-8' },
                body: bodyStr,
                signal: overrideSignal || controller.signal
              });
              const rawText = await response.text();
              return {
                ok: response.ok,
                status: response.status,
                contentType: response.headers.get('content-type') || '',
                url: response.url || targetUrl,
                rawText: rawText
              };
            };

            const runStandaloneGasFallback = async (overrideGasUrl, maxTimeoutOverrideMs = 0) => {
              const targetGas = String(overrideGasUrl || standaloneUrl || defaultGasUrl || '').trim();
              if (!targetGas) throw new Error('No backend endpoint configured');
              const fbCtrl = new AbortController();
              const fbTimeoutMs = (maxTimeoutOverrideMs > 0)
                ? Math.min(timeoutBudget.fallbackTimeoutMs, maxTimeoutOverrideMs)
                : timeoutBudget.fallbackTimeoutMs;
              const fbTimer = setTimeout(() => { try { fbCtrl.abort(); } catch (_a) {} }, fbTimeoutMs);
              const onParentCancel = () => {
                if (controller._rpUserCancelled) {
                  try { fbCtrl.abort(); } catch (_a) {}
                }
              };
              controller.signal.addEventListener('abort', onParentCancel, { once: true });
              try {
                const firstReply = await executeHttpPost(targetGas, fbCtrl.signal);
                const firstParsed = firstReply ? parseJsonSafe(firstReply.rawText) : null;
                if (firstParsed || !defaultGasUrl || targetGas === defaultGasUrl) {
                  return firstReply;
                }
                const defReply = await executeHttpPost(defaultGasUrl, fbCtrl.signal);
                if (defReply && parseJsonSafe(defReply.rawText)) {
                  markStandaloneEnvGasBroken(targetGas);
                  return defReply;
                }
                return firstReply;
              } catch (firstErr) {
                if (
                  defaultGasUrl &&
                  targetGas !== defaultGasUrl &&
                  !(firstErr && firstErr.name === 'AbortError' && controller._rpUserCancelled)
                ) {
                  const defReply = await executeHttpPost(defaultGasUrl, fbCtrl.signal);
                  if (defReply && parseJsonSafe(defReply.rawText)) {
                    markStandaloneEnvGasBroken(targetGas);
                    return defReply;
                  }
                }
                throw firstErr;
              } finally {
                clearTimeout(fbTimer);
                controller.signal.removeEventListener('abort', onParentCancel);
              }
            };

            const parseJsonSafe = (txt) => {
              const s = String(txt || '').trim();
              if (!s) return null;
              try {
                const p = JSON.parse(s);
                return (p && typeof p === 'object') ? p : null;
              } catch (_pe) {
                return null;
              }
            };

            let replyObj = null;
            let directErr = null;
            let parsedJson = null;
            try {
              replyObj = await executeHttpPost(primaryEndpoint);
              parsedJson = replyObj ? parseJsonSafe(replyObj.rawText) : null;
              if (!parsedJson && primaryEndpoint !== '/api/gas-proxy' && defaultGasUrl && primaryEndpoint !== defaultGasUrl) {
                try {
                  const defReply = await runStandaloneGasFallback(defaultGasUrl);
                  const defParsed = defReply ? parseJsonSafe(defReply.rawText) : null;
                  if (defParsed) {
                    markStandaloneEnvGasBroken(primaryEndpoint);
                    replyObj = defReply;
                    parsedJson = defParsed;
                  }
                } catch (_defErr) {}
              }
              const isProxyHttpNetworkFailure = Boolean(
                primaryEndpoint === '/api/gas-proxy' &&
                replyObj &&
                !replyObj.ok &&
                parsedJson &&
                parsedJson.networkError === true
              );
              const isCookieSessionWithoutClientToken = Boolean(!requestSessionToken && portalState.currentUser && portalState.currentUser._cookieSession);
              if ((!parsedJson || isProxyHttpNetworkFailure) && primaryEndpoint === '/api/gas-proxy' && (standaloneUrl || defaultGasUrl)) {
                const proxyReply = replyObj;
                const isMissingProxyRoute = Boolean(proxyReply && (proxyReply.status === 404 || proxyReply.status === 405));
                const isHtmlProxyReply = Boolean(proxyReply && String(proxyReply.contentType || '').toLowerCase().includes('text/html') && !isCookieSessionWithoutClientToken);
                // Only disable /api/gas-proxy on missing routes (404/405) or static-host HTML responses — NEVER on 401/403 auth/rate-limit replies!
                if (isMissingProxyRoute || isHtmlProxyReply) {
                  window._rpGasProxyUnavailable = true;
                  window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
                  if (isMissingProxyRoute) {
                    try {
                      const origin = String(window.location?.origin || '').trim();
                      if (origin) {
                        sessionStorage.setItem('rp_gas_proxy_unavail_v1', origin);
                        localStorage.setItem('rp_gas_proxy_unavail_v1', JSON.stringify({ origin, exp: Date.now() + 24 * 60 * 60 * 1000 }));
                      }
                    } catch (_sErr) {}
                  }
                }
                // Never downgrade an authenticated HttpOnly cookie-session call to direct cookie-free GAS (which drops auth and returns "Authentication Required")
                const canFallbackToDirectGas = Boolean(!isCookieSessionWithoutClientToken || isMissingProxyRoute);
                if (canFallbackToDirectGas) {
                  const proxyTimedOut = Boolean(proxyReply && (proxyReply.status === 502 || proxyReply.status === 504));
                  try {
                    const standaloneReply = await runStandaloneGasFallback(standaloneUrl || defaultGasUrl, proxyTimedOut ? 10000 : 0);
                    const standaloneParsed = standaloneReply ? parseJsonSafe(standaloneReply.rawText) : null;
                    if (standaloneParsed) {
                      replyObj = standaloneReply;
                      parsedJson = standaloneParsed;
                    } else if (isMissingProxyRoute) {
                      replyObj = standaloneReply;
                    }
                  } catch (standaloneErr) {
                    if (isMissingProxyRoute) {
                      directErr = standaloneErr;
                      replyObj = null;
                    }
                  }
                }
              }
            } catch (fetchErr) {
              directErr = fetchErr;
              const isUserCancelAbort = Boolean(fetchErr && fetchErr.name === 'AbortError' && controller._rpUserCancelled);
              // If direct configured VITE_APPS_SCRIPT_URL failed (e.g. broken GAS deployment missing doPost -> CORS TypeError), fail over to DEFAULT_APPS_SCRIPT_URL first
              if (primaryEndpoint !== '/api/gas-proxy' && defaultGasUrl && primaryEndpoint !== defaultGasUrl && !isUserCancelAbort) {
                try {
                  const defReply = await runStandaloneGasFallback(defaultGasUrl);
                  const defParsed = defReply ? parseJsonSafe(defReply.rawText) : null;
                  if (defParsed) {
                    markStandaloneEnvGasBroken(primaryEndpoint);
                    replyObj = defReply;
                    parsedJson = defParsed;
                    directErr = null;
                  }
                } catch (_defCatchErr) {}
              }
              // If /api/gas-proxy failed (e.g. blocked iframe cookie CORS redirect or unavailable route), fall back directly to cookie-free Google Apps Script
              const isProxyAbortOrTimeout = Boolean(fetchErr && fetchErr.name === 'AbortError');
              const isCookieSessionWithoutClientTokenCatch = Boolean(!requestSessionToken && portalState.currentUser && portalState.currentUser._cookieSession);
              if (!parsedJson && primaryEndpoint === '/api/gas-proxy' && standaloneUrl && !isUserCancelAbort && !controller._rpTimedOut && !isCookieSessionWithoutClientTokenCatch) {
                if (shouldMarkGasProxyUnavailable({ isStaticHost: isStaticDeploy, isAbortOrTimeout: isProxyAbortOrTimeout })) {
                  window._rpGasProxyUnavailable = true;
                  window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
                }
                try {
                  const standaloneReply = await runStandaloneGasFallback(standaloneUrl);
                  const standaloneParsed = standaloneReply ? parseJsonSafe(standaloneReply.rawText) : null;
                  if (standaloneParsed) {
                    replyObj = standaloneReply;
                    parsedJson = standaloneParsed;
                    directErr = null;
                  } else if (standaloneReply) {
                    replyObj = standaloneReply;
                  }
                } catch (standaloneErr) {
                  directErr = standaloneErr;
                }
              } else if (!parsedJson) {
                // If direct standalone fetch failed due to CORS/network (e.g. GAS HTML error page), fall back to same-origin /api/gas-proxy on any non-static http(s) origin
                const canTrySameOriginProxy = Boolean(
                  primaryEndpoint !== '/api/gas-proxy' &&
                  !isFileProtocol &&
                  !isStaticDeploy &&
                  !window._rpGasProxyUnavailable &&
                  window.location &&
                  /^https?:$/i.test(window.location.protocol) &&
                  !(fetchErr && fetchErr.name === 'AbortError')
                );
                if (canTrySameOriginProxy) {
                  try {
                    replyObj = await executeHttpPost('/api/gas-proxy');
                    parsedJson = replyObj ? parseJsonSafe(replyObj.rawText) : null;
                    if (parsedJson) directErr = null;
                  } catch (_proxyFallbackErr) {}
                }
              }
            }

            const canUseParentRelay = Boolean(
              primaryEndpoint === '/api/gas-proxy' &&
              window.parent &&
              window.parent !== window &&
              !(directErr && directErr.name === 'AbortError')
            );

            if (!parsedJson && canUseParentRelay) {
              try {
                const parentReply = await callParentApiProxy(action, payload, controller.signal);
                const parentParsed = parseJsonSafe(parentReply.rawText);
                if (parentParsed) {
                  replyObj = parentReply;
                  parsedJson = parentParsed;
                  directErr = null;
                } else if (!replyObj) {
                  replyObj = parentReply;
                }
              } catch (_relayErr) {
                // Keep direct error or reply classification below
              }
            }

            clearTimeout(timeoutId);
            if (window._activeApiControllers) window._activeApiControllers.delete(controller);

            if (parsedJson) {
              result = parsedJson;
            } else if (replyObj) {
              throw new Error(classifyNonJsonProxyReply(replyObj.status, replyObj.contentType, replyObj.rawText, replyObj.url));
            } else if (directErr) {
              throw directErr;
            } else {
              throw new Error('Non-JSON response from backend server');
            }
          }

          if (result && result.sessionInvalid) {
            const activeTokNow = (portalState.currentUser && (portalState.currentUser.sessionToken || portalState.currentUser.token)) ? String(portalState.currentUser.sessionToken || portalState.currentUser.token) : '';
            const isHardSecurityLock = Boolean(result.blocked || result.lockedAcrossDevices || result.differentDevice);
            const pastLoginGrace = !window._lastSuccessfulLoginAt || (Date.now() - window._lastSuccessfulLoginAt) > 8000;
            const isMissingSessionAuthError = Boolean(
              !requestSessionToken &&
              result.unauthorized === true &&
              portalState.currentUser &&
              portalState.currentUser.userId
            );
            const shouldForceLogout = Boolean(
              portalState.currentUser &&
              (requestSessionToken ? (activeTokNow === requestSessionToken) : isMissingSessionAuthError) &&
              !AUTH_NON_RETRY_ACTIONS[action] &&
              action !== 'logActivity' &&
              (isHardSecurityLock || pastLoginGrace)
            );
            if (shouldForceLogout) {
              forceSingleDeviceLogout(result.message, Boolean(result.blocked || result.lockedAcrossDevices), Boolean(result.differentDevice || result.reason === 'DIFFERENT_DEVICE_LOGIN'));
            }
            return result;
          }

          const isServerBusyReply = Boolean(
            result &&
            !result.success &&
            (
              result.busy === true ||
              result.skipped === true ||
              (result.message && /server\s*busy|busy\s*now|busy\s*saving|try\s*again\s*shortly/i.test(String(result.message)))
            )
          );
          const isSafeBusyRetryAction = action === 'uploadMaterial' || action === 'updateMaterial';
          const isSafeBusyOpAction = isSafeBusyRetryAction || action === 'staffCheckInOut' || action === 'submitBookOrder' || action === 'saveEvaluationRules' || action === 'saveBook';
          const canRetryBusy = retries > 0 || (isSafeBusyOpAction && !(payload && payload._busyRetried));
          if (isServerBusyReply && canRetryBusy) {
            willRetry = true;
            if (!useSilent) showLoader(false);
            else if (bgSyncIncremented) {
              setBackgroundSyncIndicator(false);
              bgSyncIncremented = false;
            }
            const nextPayload = isSafeBusyOpAction ? { ...(payload || {}), _busyRetried: true } : payload;
            const waitMs = computeBusyRetryWithJitterMs(delay, Number(result?.retryAfterMs || 0));
            await new Promise(resolve => setTimeout(resolve, waitMs));
            return _coreApiCall(action, nextPayload, useSilent, Math.max(0, retries - 1), Math.round(delay * 1.4), skipQueue);
          }

          if (canShortCache && result && result.success && readCacheGen === _shortReadCacheGen) {
            _shortReadCache.set(cacheKey, { ts: Date.now(), data: result });
            if (_shortReadCache.size > 120) {
              const oldestKey = _shortReadCache.keys().next().value;
              if (oldestKey) _shortReadCache.delete(oldestKey);
            }
            if (isSwrBgRefresh) {
              try { portalHooks.emit('afterSwrRefresh', action, payload, result); } catch (_swrHk) {}
            }
          }

          if (action === 'saveTestHistory' && !skipQueue && (!result || !result.success)) {
            enqueueFailedTestSubmission(payload);
          }

          if (result && result.success && !skipQueue && QUEUEABLE_WRITE_ACTIONS[action]) {
            setTimeout(() => flushPendingCloudWrites(), 1200);
          }
          if (result && result.success) {
            hideBackendHealthRetryBanner();
            try { portalHooks.emit('afterApiSuccess', action, payload, result); } catch (_hk) {}
          }
          return result;
        } catch (err) {
          clearTimeout(timeoutId);
          if (window._activeApiControllers) window._activeApiControllers.delete(controller);
          // Immediately honor user Cancel across ALL roles & actions — never retry, never re-open loader, never enqueue duplicates!
          if (controller._rpUserCancelled || (err && err.name === 'AbortError' && !controller._rpTimedOut)) {
            return { success: false, aborted: true, cancelled: true, message: 'Request cancelled by user.' };
          }
          if (err && err.name === 'AbortError' && !portalState.currentUser && action !== 'login' && action !== 'signup' && action !== 'verifyMfaOtp') {
            return { success: false, aborted: true, message: 'Request cancelled after session logout.' };
          }
          const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
          const shouldRetry = !isBrowserOffline && shouldRetryFailedApiRequest({
            retriesLeft: retries,
            isNonIdempotent: Boolean(NON_IDEMPOTENT_NO_RETRY_ACTIONS[action]),
            userCancelled: Boolean(controller._rpUserCancelled),
            navAborted: Boolean(controller._rpNavAborted),
            timedOut: Boolean(controller._rpTimedOut),
            useSilent,
            isReadAction
          });
          if (shouldRetry) {
            willRetry = true;
            if (!useSilent) showLoader(false);
            else if (bgSyncIncremented) {
              setBackgroundSyncIndicator(false);
              bgSyncIncremented = false;
            }
            await new Promise(resolve => setTimeout(resolve, delay));
            return _coreApiCall(action, payload, useSilent, retries - 1, Math.round(delay * 1.4), skipQueue);
          }
          if (action === 'saveTestHistory' && !skipQueue) {
            enqueueFailedTestSubmission(payload);
            return {
              success: false,
              queuedForRetry: true,
              networkError: true,
              message: 'Connection lost — test result saved locally and queued for automatic retry!'
            };
          }
          if (!skipQueue && QUEUEABLE_WRITE_ACTIONS[action]) {
            enqueuePendingCloudWrite(action, payload);
            const queuedRes = {
              success: true,
              queuedForCloudSync: true,
              networkError: true,
              message: 'Saved locally & queued for automatic cloud sync!'
            };
            try { portalHooks.emit('afterApiSuccess', action, payload, queuedRes); } catch (_hk) {}
            return queuedRes;
          }
          if (AUTH_NON_RETRY_ACTIONS[action]) {
            const isTimeout = err && err.name === 'AbortError';
            const detail = isTimeout
              ? 'Server request timed out. Please try again.'
              : ((err && err.message) ? ('Unable to reach server: ' + err.message) : 'Unable to reach server. Please check your internet connection and try again.');
            return { success: false, networkError: true, message: detail };
          }
          if (!isBrowserOffline && !controller._rpCancelledByNav && !controller._rpNavAborted) {
            _consecutiveBackendFailures = Math.min(20, _consecutiveBackendFailures + 1);
          }
          if (
            !willRetry &&
            typeof window !== 'undefined' &&
            typeof window.showBackendHealthRetryBanner === 'function' &&
            shouldShowBackendHealthBanner({
              isOffline: isBrowserOffline,
              isSilent: Boolean(useSilent),
              isCancelled: Boolean(controller._rpCancelledByNav || controller._rpUserCancelled),
              isNavAborted: Boolean(controller._rpNavAborted),
              action,
              consecutiveFailures: _consecutiveBackendFailures,
              lastSuccessAtMs: _lastBackendSuccessAtMs,
              nowMs: Date.now()
            })
          ) {
            window.showBackendHealthRetryBanner(controller._rpTimedOut ? 'timeout' : 'rate_limit');
          }
          const netMsg = isBrowserOffline
            ? 'You appear to be offline — showing cached data.'
            : (controller._rpTimedOut ? 'Connection timed out — working in fast cached mode.' : 'Working in fast local/cached mode.');
          return { success: false, networkError: true, timedOut: Boolean(controller._rpTimedOut), message: netMsg };
        } finally {
          if (!willRetry) {
            if (!useSilent) showLoader(false);
            else if (bgSyncIncremented) {
              setBackgroundSyncIndicator(false);
              bgSyncIncremented = false;
            }
          }
          if (canShortCache) {
            const curEntry = _inFlightReadRequests.get(cacheKey);
            if (!curEntry || curEntry.promise === execPromise) {
              _inFlightReadRequests.delete(cacheKey);
            }
          }
          if (writeInFlightKey) {
            if (_inFlightWriteRequests.get(writeInFlightKey) === execPromise) {
              _inFlightWriteRequests.delete(writeInFlightKey);
            }
          }
        }
      })();

      if (canShortCache) {
        _inFlightReadRequests.set(cacheKey, { promise: execPromise, controller, aborted: false });
      }
      if (writeInFlightKey) {
        _inFlightWriteRequests.set(writeInFlightKey, execPromise);
      }
      return execPromise;
    }

const IDEMPOTENT_PUBLIC_RETRY_ACTIONS = new Set(['getBooks', 'lookupBookOrderTrackingPublic', 'getDispatchPauseNotice']);

export async function apiCall(action, payload = {}, silent = false, retries = null, delay = 750, skipQueue = false) {
      const canRetryTransient = IDEMPOTENT_PUBLIC_RETRY_ACTIONS.has(String(action || ''));
      if (!canRetryTransient) {
        return _coreApiCall(action, payload, silent, retries, delay, skipQueue);
      }
      try {
        const res = await _coreApiCall(action, payload, silent, retries, delay, skipQueue);
        const msg = String((res && (res.message || res.error)) || '');
        if (res && !res.success && /\b(502|503|504|bad gateway|service unavailable|timed? out)\b/i.test(msg)) {
          await new Promise((r) => setTimeout(r, 900));
          return _coreApiCall(action, payload, true, 0, delay, skipQueue);
        }
        return res;
      } catch (err) {
        const errMsg = String((err && err.message) || err || '');
        if (/\b(502|503|504|network|fetch|timed? out|abort)\b/i.test(errMsg)) {
          await new Promise((r) => setTimeout(r, 900));
          return _coreApiCall(action, payload, silent, 0, delay, skipQueue);
        }
        throw err;
      }
    }

export let _loaderShowDelayTimer = null;

export let _loaderCancelBtnTimer = null;

export let _loaderFailsafeTimer = null;

let _activeLoaderCount = 0;

let _loaderStageTimer = null;

let _instantActionLoaderTimer = null;
let _instantActionCancelTimer = null;
let _instantActionLoaderActive = false;
let _loaderEscapeBound = false;

function _ensureGlobalLoaderEscapeHandlers() {
      if (_loaderEscapeBound || typeof document === 'undefined') return;
      _loaderEscapeBound = true;
      document.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        const loader = document.getElementById('global-loader');
        if (loader && loader.style.display === 'flex') {
          ev.preventDefault();
          if (typeof window.cancelGlobalLoaderAndRequests === 'function') {
            window.cancelGlobalLoaderAndRequests();
          } else {
            showLoader(false, true);
          }
        }
      });
      document.addEventListener('click', (ev) => {
        const loader = document.getElementById('global-loader');
        if (!loader || loader.style.display !== 'flex' || ev.target !== loader) return;
        const cancelBtn = document.getElementById('global-loader-cancel-btn');
        if (cancelBtn && cancelBtn.style.display !== 'none') {
          if (typeof window.cancelGlobalLoaderAndRequests === 'function') {
            window.cancelGlobalLoaderAndRequests();
          } else {
            showLoader(false, true);
          }
        }
      });
    }

export function showInstantPortalActionLoader(title = 'Opening Workspace…', subtitle = 'RP Skill & Ranjan Pathshala Studio', maxMs = 1600) {
      _ensureGlobalLoaderEscapeHandlers();
      const loader = document.getElementById('global-loader');
      const textEl = document.getElementById('global-loader-text');
      const subEl = document.getElementById('global-loader-subtext');
      const cancelBtn = document.getElementById('global-loader-cancel-btn');
      if (!loader) return;
      const clampedRequestedMs = Math.max(160, Math.min(35000, Number(maxMs) || 1600));
      const watchdog = computeLoaderWatchdogConfig({
        mode: 'instant',
        requestedMaxMs: clampedRequestedMs,
        allowLongOperation: clampedRequestedMs >= 20000
      });
      _instantActionLoaderActive = true;
      if (textEl) textEl.textContent = String(title || 'Opening Workspace…');
      if (subEl) subEl.textContent = String(subtitle || 'RP Skill & Ranjan Pathshala Studio');
      if (cancelBtn) cancelBtn.style.display = 'none';
      loader.classList.add('rp-loader-instant-active');
      loader.style.display = 'flex';
      if (_instantActionLoaderTimer) clearTimeout(_instantActionLoaderTimer);
      if (_instantActionCancelTimer) clearTimeout(_instantActionCancelTimer);
      // Always reveal Cancel promptly if the action takes >1.5s so the user is NEVER trapped
      _instantActionCancelTimer = setTimeout(() => {
        _instantActionCancelTimer = null;
        if (!_instantActionLoaderActive && _activeLoaderCount <= 0) return;
        const btn = document.getElementById('global-loader-cancel-btn');
        if (btn) btn.style.display = 'inline-flex';
      }, watchdog.cancelRevealMs);
      _instantActionLoaderTimer = setTimeout(() => {
        hideInstantPortalActionLoader();
      }, watchdog.hardFailsafeMs);
    }

export function hideInstantPortalActionLoader() {
      _instantActionLoaderActive = false;
      if (_instantActionLoaderTimer) {
        clearTimeout(_instantActionLoaderTimer);
        _instantActionLoaderTimer = null;
      }
      if (_instantActionCancelTimer) {
        clearTimeout(_instantActionCancelTimer);
        _instantActionCancelTimer = null;
      }
      if (_activeLoaderCount > 0) return;
      const cancelBtn = document.getElementById('global-loader-cancel-btn');
      if (cancelBtn) cancelBtn.style.display = 'none';
      const loader = document.getElementById('global-loader');
      if (loader) {
        loader.classList.remove('rp-loader-instant-active');
        loader.style.display = 'none';
      }
    }

window.showInstantPortalActionLoader = showInstantPortalActionLoader;
window.hideInstantPortalActionLoader = hideInstantPortalActionLoader;

export function showLoader(show, forceReset = false, customLabel = '', instant = true) {
      _ensureGlobalLoaderEscapeHandlers();
      const loader = document.getElementById('global-loader');
      const cancelBtn = document.getElementById('global-loader-cancel-btn');
      const textEl = document.getElementById('global-loader-text');
      const subEl = document.getElementById('global-loader-subtext');

      if (show) {
        const watchdog = computeLoaderWatchdogConfig({ mode: 'standard' });
        const resolvedLabel = (typeof customLabel === 'string' && customLabel.trim())
          ? customLabel.trim()
          : ((typeof forceReset === 'string' && forceReset.trim()) ? forceReset.trim() : 'Working on your request…');
        _activeLoaderCount = Math.min(20, _activeLoaderCount + 1);
        if (textEl) {
          textEl.textContent = resolvedLabel;
        }
        if (subEl) {
          subEl.textContent = 'RP Skill & Ranjan Pathshala Studio';
        }
        if (_loaderFailsafeTimer) { clearTimeout(_loaderFailsafeTimer); _loaderFailsafeTimer = null; }
        _loaderFailsafeTimer = setTimeout(() => {
          showLoader(false, true);
        }, watchdog.hardFailsafeMs);
        if (loader && loader.style.display === 'flex' && !_instantActionLoaderActive) {
          // Ensure cancel button is ALWAYS scheduled even when loader was already visible
          if (!_loaderCancelBtnTimer && (!cancelBtn || cancelBtn.style.display === 'none')) {
            _loaderCancelBtnTimer = setTimeout(() => {
              _loaderCancelBtnTimer = null;
              if (_activeLoaderCount <= 0 && !_instantActionLoaderActive) return;
              const btn = document.getElementById('global-loader-cancel-btn');
              if (btn) btn.style.display = 'inline-flex';
            }, watchdog.cancelRevealMs);
          }
          return;
        }
        if (_loaderShowDelayTimer) { clearTimeout(_loaderShowDelayTimer); _loaderShowDelayTimer = null; }
        if (_loaderCancelBtnTimer) { clearTimeout(_loaderCancelBtnTimer); _loaderCancelBtnTimer = null; }
        if (_loaderStageTimer) { clearInterval(_loaderStageTimer); _loaderStageTimer = null; }
        if (cancelBtn) cancelBtn.style.display = 'none';

        const revealLoaderNow = () => {
          _loaderShowDelayTimer = null;
          if (_activeLoaderCount <= 0) return;
          const el = document.getElementById('global-loader');
          if (el) el.style.display = 'flex';
          const stageNotes = [
            'Connecting securely to portal cloud…',
            'Synchronizing your workspace data…',
            'Press Esc or Cancel anytime to return immediately'
          ];
          let stageIdx = 0;
          if (_loaderStageTimer) { clearInterval(_loaderStageTimer); _loaderStageTimer = null; }
          _loaderStageTimer = setInterval(() => {
            if (_activeLoaderCount <= 0) {
              clearInterval(_loaderStageTimer);
              _loaderStageTimer = null;
              return;
            }
            const sEl = document.getElementById('global-loader-subtext');
            if (sEl) sEl.textContent = stageNotes[stageIdx % stageNotes.length];
            stageIdx++;
          }, 1600);
          _loaderCancelBtnTimer = setTimeout(() => {
            _loaderCancelBtnTimer = null;
            if (_activeLoaderCount <= 0 && !_instantActionLoaderActive) return;
            const btn = document.getElementById('global-loader-cancel-btn');
            if (btn) btn.style.display = 'inline-flex';
          }, watchdog.cancelRevealMs);
        };

        if (instant !== false) {
          revealLoaderNow();
        } else {
          _loaderShowDelayTimer = setTimeout(revealLoaderNow, 280);
        }
      } else {
        const isForce = Boolean(forceReset === true);
        _activeLoaderCount = isForce ? 0 : Math.max(0, _activeLoaderCount - 1);
        if (_activeLoaderCount > 0 && !isForce) return;
        _instantActionLoaderActive = false;
        if (_instantActionLoaderTimer) { clearTimeout(_instantActionLoaderTimer); _instantActionLoaderTimer = null; }
        if (_instantActionCancelTimer) { clearTimeout(_instantActionCancelTimer); _instantActionCancelTimer = null; }
        if (_loaderShowDelayTimer) { clearTimeout(_loaderShowDelayTimer); _loaderShowDelayTimer = null; }
        if (_loaderCancelBtnTimer) { clearTimeout(_loaderCancelBtnTimer); _loaderCancelBtnTimer = null; }
        if (_loaderFailsafeTimer) { clearTimeout(_loaderFailsafeTimer); _loaderFailsafeTimer = null; }
        if (_loaderStageTimer) { clearInterval(_loaderStageTimer); _loaderStageTimer = null; }
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (loader) {
          loader.classList.remove('rp-loader-instant-active');
          loader.style.display = 'none';
        }
      }
    }

window.cancelGlobalLoaderAndRequests = function() {
      try {
        if (window._activeApiControllers && typeof window._activeApiControllers.forEach === 'function') {
          window._activeApiControllers.forEach((ctrl) => {
            try {
              ctrl._rpUserCancelled = true;
              ctrl.abort();
            } catch (e) {}
          });
          window._activeApiControllers.clear();
        }
      } catch (e) {}
      try {
        for (const [, entry] of _inFlightReadRequests.entries()) {
          if (entry && typeof entry === 'object') entry.aborted = true;
        }
        _inFlightReadRequests.clear();
      } catch (_rfErr) {}
      if (typeof window.abortActivePdfLoading === 'function') {
        try { window.abortActivePdfLoading(); } catch (_pdfAbortErr) {}
      }
      window._rpLiveTestLaunchInProgress = false;
      setBackgroundSyncIndicator(false, '', true);
      portalState._signupInProgress = false;
      portalState._loginInProgress = false;
      portalState._mfaVerifyInProgress = false;
      portalState._forgetPasswordInProgress = false;
      const signupBtn = document.getElementById('btn-signup-submit');
      if (signupBtn) { signupBtn.disabled = false; signupBtn.innerHTML = '<i class="fa-solid fa-user-plus"></i> Sign Up'; }
      const loginBtn = document.getElementById('btn-login-submit');
      if (loginBtn) { loginBtn.disabled = false; loginBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Log In'; }
      const mfaBtn = document.getElementById('btn-mfa-verify-submit');
      if (mfaBtn) { mfaBtn.disabled = false; }
      const forgetBtn = document.getElementById('btn-forget-submit');
      if (forgetBtn) { forgetBtn.disabled = false; }
      showLoader(false, true);
      if (typeof showToast === 'function') showToast('Loading cancelled — workspace unlocked.');
    };

export let _toastHideTimer = null;


export function showToast(msg, opts = null) {
  const toast = document.getElementById("center-toast");
  if (!toast) return;
  const allowInViewer = Boolean(opts && typeof opts === 'object' && opts.allowInViewer === true);
  // Never display non-download/non-critical toast popups while any test, PDF, Words viewer, CBT exam, or Touch-Typing studio is open
  const isViewerOrExamOpen = (id) => {
    const el = document.getElementById(id);
    return Boolean(el && (el.style.display === 'flex' || el.style.display === 'block') && !el.classList.contains('hidden'));
  };
  if (
    !allowInViewer && (
      document.body.classList.contains('immersive-fullscreen-lock') ||
      document.body.classList.contains('cbt-exam-fullscreen-lock') ||
      document.body.classList.contains('rp-media-viewer-open') ||
      document.body.classList.contains('rp-learning-practice-active') ||
      isViewerOrExamOpen('active-test-modal') ||
      isViewerOrExamOpen('reader-modal') ||
      isViewerOrExamOpen('embedded-image-modal') ||
      isViewerOrExamOpen('cbt-active-interface')
    )
  ) {
    toast.style.display = "none";
    return;
  }
  toast.innerText = formatAlertTitleCase(msg);
  toast.style.display = "block";
  if (_toastHideTimer) clearTimeout(_toastHideTimer);
  _toastHideTimer = setTimeout(() => {
    toast.style.display = "none";
    _toastHideTimer = null;
  }, 3500);
}

const SKIP_LEGACY_CLEAR_ICON_IDS = new Set([
  'words-search',
  'pdf-search-input',
  'audio-search-input',
  'pitman-search-input',
  'typing-passage-search-input',
  'typing-rule-search-input',
  'typing-step4-search-input',
  'transcribe-exam-rule-search-input',
  'cbt-search-input',
  'cbttest-search-input',
  'videocourse-search-input',
  'learning-search-input',
  'livetests-search-input',
  'history-search-input',
  'weak-vault-search-input',
  'cbt-revision-search-input',
  'leaderboard-search-input',
  'admin-mat-search-input',
  'admin-materials-search-input',
  'admin-user-search-input',
  'admin-users-search',
  'admin-feedback-search-input',
  'admin-fee-search-input',
  'admin-batch-search-input',
  'admin-eval-search-input',
  'admin-livetest-search-input',
  'admin-subtab-search-input',
  'admin-logs-search-input'
]);

export function injectClearIconsToInputs() {
  const inputs = document.querySelectorAll('input[type="text"], input[type="email"], input[type="url"]');
  inputs.forEach(input => {
    if (!input.id || input.dataset.clearInjected) return;
    // Skip inputs managed by expandable search controls (which already provide a dedicated close/clear cross button)
    if (
      SKIP_LEGACY_CLEAR_ICON_IDS.has(input.id) ||
      input.dataset.expandSearchInit === 'true' ||
      input.closest('.rp-expand-search-wrap') ||
      input.closest('.rp-expand-search-box') ||
      /search/i.test(input.id)
    ) {
      input.dataset.clearInjected = "true";
      const strayClear = document.getElementById(`clear-${input.id}`);
      if (strayClear) strayClear.remove();
      return;
    }
    input.dataset.clearInjected = "true";

    const origWidth = input.style.width;
    const origMaxWidth = input.style.maxWidth;
    const origMinWidth = input.style.minWidth;
    const origFlex = input.style.flex;

    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'position: relative; display: inline-flex; align-items: center;';
    wrapper.style.width = origWidth || '100%';
    if (origMaxWidth) wrapper.style.maxWidth = origMaxWidth;
    if (origMinWidth) wrapper.style.minWidth = origMinWidth;
    if (origFlex) wrapper.style.flex = origFlex;

    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    input.style.width = '100%';
    input.style.maxWidth = '100%';
    input.style.paddingRight = '28px';

    const clearBtn = document.createElement('span');
    clearBtn.id = `clear-${input.id}`;
    clearBtn.innerHTML = '&times;';
    clearBtn.style.cssText = 'position: absolute; right: 8px; cursor: pointer; color: #94a3b8; font-weight: bold; font-size: 16px; display: none; user-select: none; z-index: 5;';
    
    clearBtn.onclick = () => {
      input.value = '';
      clearBtn.style.display = 'none';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    };
    wrapper.appendChild(clearBtn);

    input.addEventListener('input', () => {
      clearBtn.style.display = input.value ? 'inline' : 'none';
    });
  });
}

if (!portalState.allEvaluationRules || typeof portalState.allEvaluationRules !== 'object') {
  portalState.allEvaluationRules = {};
}

export function populateEvalCategoryDropdown() {
  const select = document.getElementById('eval-category-select');
  if (!select) return;
  
  const currentVal = select.value;
  select.innerHTML = `
    <option value="audio">🎧 Audio Dictation Tab (Shown on Audio "Transcribe Now")</option>
    <option value="pitman">📖 Pitman Book Tab (Shown on Pitman "Transcribe Now")</option>
    <option value="typingtest">⌨️ Typing Test Tab (Shown on Typing Test)</option>
    <option value="cbttest">🖥️ CBT Exam Tab (Shown on SSC / CBT Exams)</option>
  `;
  
  if (currentVal && (currentVal === 'audio' || currentVal === 'pitman' || currentVal === 'typingtest' || currentVal === 'cbttest')) {
    select.value = currentVal;
  } else {
    select.selectedIndex = 0;
  }
  handleEvalCategoryChange();
}

export function loadSpecificSavedRule(ruleKey) {
  if (!ruleKey || !portalState.allEvaluationRules[ruleKey]) {
    showToast('Saved evaluation rule not found. Refreshing list...');
    return;
  }

  if (typeof window.switchAdminInnerSubtab === 'function') {
    window.switchAdminInnerSubtab('evaluation', 'builder');
  }
  if (typeof window.toggleAdminEvalFullParameters === 'function') {
    window.toggleAdminEvalFullParameters(true);
  }

  const customExamInput = document.getElementById('eval-custom-exam-name');
  if (customExamInput) {
    delete customExamInput.dataset.createNewMode;
    customExamInput.value = '';
  }

  const ruleObj = portalState.allEvaluationRules[ruleKey] || {};
  let cat = String(ruleObj.tabType || (ruleKey.includes('_') ? ruleKey.split('_')[0] : ruleKey) || 'audio').toLowerCase().trim();
  if (cat === 'exam') cat = 'audio';
  if (cat === 'cbt') cat = 'cbttest';
  if (cat === 'typing') cat = 'typingtest';

  const catSelect = document.getElementById('eval-category-select');
  if (catSelect) {
    const matchedCatOpt = Array.from(catSelect.options).find(o => String(o.value).toLowerCase() === cat);
    if (matchedCatOpt) catSelect.value = matchedCatOpt.value;
    handleEvalCategoryChange();

    const subtabSelect = document.getElementById('eval-subtab-select');
    if (subtabSelect) {
      let existingOpt = Array.from(subtabSelect.options).find(o => o.value === ruleKey || o.value.toLowerCase() === String(ruleKey).toLowerCase());
      if (!existingOpt) {
        existingOpt = document.createElement('option');
        existingOpt.value = ruleKey;
        existingOpt.innerText = ruleObj.examDisplayName || ruleObj.examTitle || ruleKey;
        subtabSelect.appendChild(existingOpt);
      }
      subtabSelect.value = existingOpt.value;
    }
  }
  loadSelectedEvaluationRulesIntoForm();
  const builderCard = document.getElementById('admin-eval-builder-card');
  if (builderCard) builderCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast(`Loaded rule "${ruleObj.examDisplayName || ruleKey}" ready for editing.`);
}

export function handleEvalCategoryChange() {
  const catSelect = document.getElementById('eval-category-select');
  const subtabGroup = document.getElementById('group-eval-subtab');
  const subtabSelect = document.getElementById('eval-subtab-select');
  if (!catSelect || !subtabGroup || !subtabSelect) return;

  const cat = catSelect.value || 'audio';
  subtabGroup.style.display = 'block';
  subtabSelect.innerHTML = '';

  const isCbt = cat === 'cbttest';
  const cbtSec = document.getElementById('eval-cbt-specific-section');
  const stenoDedSec = document.getElementById('eval-steno-deduction-section');
  const stenoWcSec = document.getElementById('eval-steno-wordcount-section');
  const stenoSecSec = document.getElementById('eval-steno-security-section');
  const stenoDispSec = document.getElementById('eval-steno-display-section');
  const stenoGenExtra = document.getElementById('eval-steno-general-extra-row');
  const bsModeCol = document.getElementById('group-eval-backspace-mode-col');
  const passAccGrp = document.getElementById('group-eval-passing-accuracy');
  const customExamInput = document.getElementById('eval-custom-exam-name');
  const step1bLabel = document.getElementById('label-eval-step-1b');
  const step1bNote = document.getElementById('eval-step-1b-helper-note');

  if (cbtSec) cbtSec.style.display = isCbt ? 'block' : 'none';
  if (stenoDedSec) stenoDedSec.style.display = isCbt ? 'none' : 'block';
  if (stenoWcSec) stenoWcSec.style.display = isCbt ? 'none' : 'block';
  if (stenoSecSec) stenoSecSec.style.display = isCbt ? 'none' : 'block';
  if (stenoDispSec) stenoDispSec.style.display = isCbt ? 'none' : 'block';
  if (stenoGenExtra) stenoGenExtra.style.display = isCbt ? 'none' : 'grid';
  if (bsModeCol) bsModeCol.style.display = isCbt ? 'none' : 'block';
  if (passAccGrp) passAccGrp.style.display = isCbt ? 'none' : 'block';

  // Keep custom rule name input visible when creating a new rule (including CBT), or for non-CBT tabs
  if (customExamInput) {
    const isCreatingNewNow = customExamInput.dataset.createNewMode === 'true';
    if (isCbt && !isCreatingNewNow) {
      customExamInput.value = '';
      customExamInput.style.display = 'none';
    } else {
      customExamInput.style.display = 'block';
    }
  }
  if (step1bLabel) {
    step1bLabel.innerText = isCbt
      ? 'Step 1B. Select CBT Subtab Name (CBT Rule is Fixed with Subtab) *'
      : 'Step 1B. Select Existing Rule or Type New Exam Pattern Name *';
  }
  if (step1bNote) {
    step1bNote.innerText = isCbt
      ? 'In CBT Exam Tab, the Evaluation Rule is fixed directly to the selected CBT Subtab Name.'
      : 'Select a saved rule for this tab or type a new Exam Pattern Name to create a rule that users can choose.';
  }

  const seenRuleKeys = new Set();
  const addRuleOption = (val, label) => {
    if (!val || seenRuleKeys.has(val)) return;
    seenRuleKeys.add(val);
    const opt = document.createElement('option');
    opt.value = val;
    opt.innerText = label;
    subtabSelect.appendChild(opt);
  };

  const tabTitles = {
    audio: 'Audio Dictation Tab',
    pitman: 'Pitman Book Tab',
    typingtest: 'Typing Test Exam Tab',
    cbttest: 'CBT Exam Tab'
  };

  const allSubs = [
    ...(Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []),
    ...((portalState.adminData && Array.isArray(portalState.adminData.subtabs)) ? portalState.adminData.subtabs : [])
  ];

  if (isCbt) {
    // For CBT: list CBT Subtabs first so CBT rules are strictly bound to CBT Subtab Names
    const cbtSubs = [];
    allSubs.forEach(s => {
      const pTab = String(s.ParentTab || s.parentTab || s.Type || s.type || '').toLowerCase().trim();
      const sName = String(s.SubtabName || s.subtabName || s.Name || s.name || '').trim();
      if (pTab === 'cbttest' && sName && !cbtSubs.includes(sName)) {
        cbtSubs.push(sName);
      }
    });
    (portalState.materialsData || []).forEach(m => {
      if (String(m.Type || m.type || '').toLowerCase() === 'cbttest') {
        const sName = String(m.Subtab || m.subtab || m.examCategory || '').trim();
        if (sName && sName !== '-' && !cbtSubs.includes(sName)) cbtSubs.push(sName);
      }
    });
    // Do not inject default CBT subtabs when none are created yet
    cbtSubs.forEach(sName => {
      const safeSub = sName.replace(/[^a-zA-Z0-9_]/g, '_');
      const subKey = `cbttest_${safeSub}`;
      const existingSubRule = portalState.allEvaluationRules && portalState.allEvaluationRules[subKey];
      addRuleOption(
        subKey,
        existingSubRule
          ? `📂 CBT Subtab: ${sName} (Rule Active)`
          : `📂 CBT Subtab: ${sName} (Configure Fixed Subtab Rule)`
      );
    });
    if (portalState.allEvaluationRules && portalState.allEvaluationRules['cbttest']) {
      const cbtMaster = portalState.allEvaluationRules['cbttest'];
      addRuleOption('cbttest', `⚙️ ${cbtMaster.examDisplayName || 'CBT Master Rule'} (cbttest)`);
    }
  } else {
    // 1. Include base rule key ONLY if Admin has actually saved one for this Target Tab (zero default/pre-loaded rules)
    const baseExisting = portalState.allEvaluationRules && portalState.allEvaluationRules[cat];
    if (baseExisting) {
      addRuleOption(
        cat,
        `⚙️ ${baseExisting.examDisplayName || (tabTitles[cat] || cat.toUpperCase())} (${cat})`
      );
    }

    // 2. Include all saved rules matching ONLY this Target Tab (Requirement #15)
    Object.keys(portalState.allEvaluationRules || {}).forEach(k => {
      if (k === 'default' || k === 'ephemeral_learning_once') return;
      const r = portalState.allEvaluationRules[k] || {};
      const rTab = String(r.tabType || '').toLowerCase();
      const matchesCat =
        rTab === cat.toLowerCase() ||
        k === cat ||
        k.startsWith(`${cat}_`) ||
        (cat === 'audio' && k.startsWith('exam_') && (!rTab || rTab === 'audio'));
      if (matchesCat) {
        const cleanName = r.examDisplayName || k.replace(/^(audio|pitman|typingtest|cbttest|exam)_/, '').replace(/_/g, ' ');
        addRuleOption(k, `⚙️ ${cleanName} (${k})`);
      }
    });

    // 3. Include configured Subtabs for this Target Tab
    allSubs.forEach(s => {
      const pTab = String(s.ParentTab || s.parentTab || s.Type || s.type || '').toLowerCase().trim();
      const sName = String(s.SubtabName || s.subtabName || s.Name || s.name || '').trim();
      if (pTab === cat.toLowerCase() && sName) {
        const safeSub = sName.replace(/[^a-zA-Z0-9_]/g, '_');
        const subKey = `${cat}_${safeSub}`;
        const existingSubRule = portalState.allEvaluationRules && portalState.allEvaluationRules[subKey];
        addRuleOption(
          subKey,
          existingSubRule
            ? `📂 Subtab Rule: ${sName} (Saved)`
            : `📂 Subtab: ${sName} (Configure Rule)`
        );
      }
    });
  }

  if (typeof window.startNewEvaluationRuleDraft === 'function') {
    window.startNewEvaluationRuleDraft({ silent: true, skipScroll: true });
  } else {
    loadSelectedEvaluationRulesIntoForm();
  }
}

export function getSelectedEvalKey() {
  const catSelect = document.getElementById('eval-category-select');
  const cat = (catSelect && catSelect.value) ? catSelect.value : 'audio';
  const customInput = document.getElementById('eval-custom-exam-name');
  const customExam = customInput?.value.trim() || '';
  const isCreatingNew = Boolean(customInput && customInput.dataset.createNewMode === 'true');
  const editingExistingKey = customInput ? String(customInput.dataset.editingRuleKey || '').trim() : '';
  const subtabSelect = document.getElementById('eval-subtab-select');
  const selectedDropdownKey = (subtabSelect && subtabSelect.value) ? subtabSelect.value : '';

  if (isCreatingNew) {
    if (!customExam) return '';
    const safeCustom = customExam.replace(/[^a-zA-Z0-9_]/g, '_');
    return `${cat}_${safeCustom}`;
  }
  if (editingExistingKey && selectedDropdownKey && editingExistingKey === selectedDropdownKey) {
    return editingExistingKey;
  }
  if (!selectedDropdownKey && customExam) {
    const safeCustom = customExam.replace(/[^a-zA-Z0-9_]/g, '_');
    return `${cat}_${safeCustom}`;
  }
  return selectedDropdownKey || cat;
}

window.resetEvaluationRuleFormBlank = function(keepNewMode = false) {
  const numericAndTextIds = [
    'eval-time-limit', 'eval-total-marks', 'eval-passing-accuracy', 'eval-passing-marks',
    'eval-min-gross-stroke-pct', 'eval-min-time', 'eval-reading-time-mins',
    'eval-backspace-limit', 'eval-default-text-size', 'eval-initial-words',
    'eval-ignore-error-pct', 'eval-penalty-value',
    'eval-deduct-wrong', 'eval-deduct-omission', 'eval-deduct-extra-word',
    'eval-deduct-verb-form', 'eval-deduct-singular-plural', 'eval-deduct-punctuation',
    'eval-deduct-capital', 'eval-deduct-para-not-changed',
    'eval-cbt-correct-marks', 'eval-cbt-wrong-marks', 'eval-cbt-unattempted-marks',
    'eval-cbt-passing-marks', 'eval-cbt-default-sec-time', 'eval-cbt-num-sections',
    'eval-cbt-questions-per-section', 'eval-cbt-per-section-timing'
  ];
  numericAndTextIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const resetSelectDefaults = {
    'eval-backspace-mode': 'on',
    'eval-copypaste-mode': 'no',
    'eval-func-keys-mode': 'yes',
    'eval-word-count-rule': '1word',
    'eval-cbt-interface-mode': 'ssc',
    'eval-autoscroll-mode': 'on',
    'eval-autoscroll-behavior': 'line',
    'eval-highlight-mode': 'on',
    'eval-layout-position': 'top',
    'eval-initial-words-mode': 'all',
    'eval-ignore-paragraph-change': 'yes',
    'eval-repeat-passage': 'yes',
    'eval-punct-rule-mode': 'fullstop_only',
    'eval-cbt-timer-mode': 'full',
    'eval-cbt-section-lock-mode': 'locked',
    'eval-cbt-section-timing-option': 'no_section_timing'
  };
  Object.entries(resetSelectDefaults).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  });
  const bsLimitGrp = document.getElementById('group-eval-backspace-limit');
  if (bsLimitGrp) bsLimitGrp.style.display = 'none';
  if (typeof syncInitialWordsOrStrokesFieldUI === 'function') syncInitialWordsOrStrokesFieldUI();
  if (typeof toggleCbtSectionalTimerConfigUI === 'function') toggleCbtSectionalTimerConfigUI();
  if (typeof toggleCbtPerSectionTimingField === 'function') toggleCbtPerSectionTimingField();
  if (typeof renderCbtSectionArrangementRows === 'function') renderCbtSectionArrangementRows([]);

  const customInput = document.getElementById('eval-custom-exam-name');
  if (customInput) {
    customInput.value = '';
    delete customInput.dataset.editingRuleKey;
    if (keepNewMode) {
      customInput.dataset.createNewMode = 'true';
    } else {
      delete customInput.dataset.createNewMode;
    }
  }
  const subtabSelect = document.getElementById('eval-subtab-select');
  if (subtabSelect) {
    let blankOpt = Array.from(subtabSelect.options).find(o => o.value === '');
    if (!blankOpt) {
      blankOpt = document.createElement('option');
      blankOpt.value = '';
      blankOpt.textContent = keepNewMode ? '-- Creating Brand-New Rule --' : '-- Select Saved Rule or Click + New Rule --';
      subtabSelect.insertBefore(blankOpt, subtabSelect.firstChild);
    } else {
      blankOpt.textContent = keepNewMode ? '-- Creating Brand-New Rule --' : '-- Select Saved Rule or Click + New Rule --';
    }
    subtabSelect.value = '';
  }
  const cancelBtn = document.getElementById('eval-rule-cancel-edit-btn');
  if (cancelBtn) {
    cancelBtn.style.display = keepNewMode ? 'inline-flex' : 'none';
  }
  const delBtn = document.getElementById('btn-eval-delete-rule');
  if (delBtn) {
    delBtn.disabled = true;
    delBtn.title = 'Select a saved rule to delete it';
  }
};

window.startNewEvaluationRuleDraft = function(opts = {}) {
  const silent = Boolean(opts && opts.silent);
  const skipScroll = Boolean(opts && opts.skipScroll);
  if (!silent && typeof window.switchAdminInnerSubtab === 'function') {
    const builderCard = document.getElementById('admin-eval-builder-card');
    if (builderCard && builderCard.style.display === 'none') {
      window.switchAdminInnerSubtab('evaluation', 'builder');
    }
  }
  if (typeof window.toggleAdminEvalFullParameters === 'function') {
    window.toggleAdminEvalFullParameters(true);
  }
  if (typeof window.resetEvaluationRuleFormBlank === 'function') {
    window.resetEvaluationRuleFormBlank(true);
  }

  const customInput = document.getElementById('eval-custom-exam-name');
  if (customInput) {
    customInput.style.display = 'block';
    customInput.dataset.createNewMode = 'true';
    delete customInput.dataset.editingRuleKey;
    customInput.value = '';
    customInput.placeholder = 'Enter brand-new Evaluation Rule Name (e.g. SSC Steno 2026)...';
    if (!skipScroll) {
      customInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      customInput.focus();
    }
  }
  const newBtn = document.getElementById('btn-eval-create-new-rule');
  if (newBtn) {
    newBtn.className = 'btn btn-secondary btn-sm';
    newBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Creating New Rule';
    newBtn.style.borderStyle = 'dashed';
  }
  const delBtnNew = document.getElementById('btn-eval-delete-rule');
  if (delBtnNew) {
    delBtnNew.disabled = true;
    delBtnNew.title = 'Select a saved rule to delete it';
  }
  const cancelBtn = document.getElementById('eval-rule-cancel-edit-btn');
  if (cancelBtn) {
    cancelBtn.style.display = 'inline-flex';
  }
  if (!silent) {
    showToast('Creating New Evaluation Rule — Enter Rule Name & Parameters below, then click Save.');
  }
};

export function cancelEditEvaluationRule(silent = false) {
  const newBtn = document.getElementById('btn-eval-create-new-rule');
  if (newBtn) {
    newBtn.className = 'btn btn-secondary btn-sm';
    newBtn.innerHTML = '<i class="fa-solid fa-plus"></i> New Rule';
  }
  if (typeof window.resetEvaluationRuleFormBlank === 'function') {
    window.resetEvaluationRuleFormBlank(false);
  }
  const cancelBtn = document.getElementById('eval-rule-cancel-edit-btn');
  if (cancelBtn) cancelBtn.style.display = 'none';
  if (!silent) showToast('Evaluation rule edit cancelled — no changes were saved or deleted.');
}
window.cancelEditEvaluationRule = cancelEditEvaluationRule;

window.hydrateAdminAutoSendSchedulesFromServer = function(res) {
  if (!res || typeof res !== 'object') return;
  try {
    const dAuto = res.dailyAutoConfig || null;
    if (dAuto || res.dailyDigestTime || res.dailyDigestChannel) {
      const dailyTgTime = (dAuto && /^\d{2}:\d{2}$/.test(String(dAuto.telegramTime || ''))) ? String(dAuto.telegramTime) : (/^\d{2}:\d{2}$/.test(String(res.dailyDigestTime || '')) ? String(res.dailyDigestTime) : (localStorage.getItem('rp_admin_daily_report_time') || '23:50'));
      const dailyEmailTime = (dAuto && /^\d{2}:\d{2}$/.test(String(dAuto.emailTime || ''))) ? String(dAuto.emailTime) : (localStorage.getItem('rp_admin_daily_report_email_time') || '23:55');
      const dailyCh = (dAuto && dAuto.channel) || res.dailyDigestChannel || localStorage.getItem('rp_admin_daily_report_channel') || 'both';
      const dTimeEl = document.getElementById('admin-daily-report-time-input');
      const dEmailTimeEl = document.getElementById('admin-daily-report-email-time-input');
      const dTgChk = document.getElementById('admin-daily-report-tg-chk');
      const dEmChk = document.getElementById('admin-daily-report-email-chk');
      const dChEl = document.getElementById('admin-daily-report-channel-select');
      if (dTimeEl && /^\d{2}:\d{2}$/.test(dailyTgTime)) dTimeEl.value = dailyTgTime;
      if (dEmailTimeEl && /^\d{2}:\d{2}$/.test(dailyEmailTime)) dEmailTimeEl.value = dailyEmailTime;
      if (dTgChk && dAuto && dAuto.telegramEnabled !== undefined) dTgChk.checked = Boolean(dAuto.telegramEnabled);
      if (dEmChk && dAuto && dAuto.emailEnabled !== undefined) dEmChk.checked = Boolean(dAuto.emailEnabled);
      if (dChEl && ['both', 'telegram', 'email'].includes(dailyCh)) dChEl.value = dailyCh;
      if (typeof window.syncAdminDailyReportBadgesOnly === 'function') window.syncAdminDailyReportBadgesOnly();
    }
  } catch (_e) {}
  try {
    let fallbackLr = {};
    try { fallbackLr = JSON.parse(localStorage.getItem('rp_admin_live_rank_auto_cfg') || '{}') || {}; } catch (_p) {}
    const lrAuto = (res.liveRankAutoConfig && typeof res.liveRankAutoConfig === 'object') ? res.liveRankAutoConfig : fallbackLr;
    if (lrAuto && Object.keys(lrAuto).length > 0) {
      const lrTgChk = document.getElementById('admin-live-rank-tg-chk');
      const lrEmChk = document.getElementById('admin-live-rank-email-chk');
      const lrStuEmChk = document.getElementById('admin-livetest-student-email-toggle');
      const lrTgTm = document.getElementById('admin-live-rank-tg-time-input');
      const lrEmTm = document.getElementById('admin-live-rank-email-time-input');
      if (lrTgChk && lrAuto.telegramEnabled !== undefined) lrTgChk.checked = Boolean(lrAuto.telegramEnabled);
      if (lrStuEmChk && lrAuto.studentEmailNotificationsEnabled !== undefined) lrStuEmChk.checked = Boolean(lrAuto.studentEmailNotificationsEnabled);
      if (lrEmChk && lrAuto.emailEnabled !== undefined) lrEmChk.checked = Boolean(lrAuto.emailEnabled);
      if (lrTgTm && typeof lrAuto.telegramTime === 'string') lrTgTm.value = /^\d{2}:\d{2}$/.test(lrAuto.telegramTime) ? lrAuto.telegramTime : '';
      if (lrEmTm && typeof lrAuto.emailTime === 'string') lrEmTm.value = /^\d{2}:\d{2}$/.test(lrAuto.emailTime) ? lrAuto.emailTime : '';
      try { localStorage.setItem('rp_admin_live_rank_auto_cfg', JSON.stringify(lrAuto)); } catch (_s) {}
      if (typeof window.syncLiveRankAutoBadgesUI === 'function') window.syncLiveRankAutoBadgesUI();
    }
  } catch (_e) {}
  try {
    if (res.roleAlertConfig && typeof res.roleAlertConfig === 'object') {
      try { localStorage.setItem('rp_role_alert_config_v1', JSON.stringify(res.roleAlertConfig)); } catch (_rs) {}
      if (typeof window.applyRoleAlertConfigToUI === 'function') window.applyRoleAlertConfigToUI(res.roleAlertConfig);
    } else if (typeof window.applyRoleAlertConfigToUI === 'function') {
      window.applyRoleAlertConfigToUI();
    }
  } catch (_e) {}
};

export function syncUnifiedPassingAccuracyAndMarks() {
  const accEl = document.getElementById('eval-passing-accuracy');
  const marksEl = document.getElementById('eval-passing-marks');
  const totalEl = document.getElementById('eval-total-marks');
  if (!accEl || !marksEl) return;
  const acc = parseFloat(accEl.value);
  const total = totalEl ? (parseFloat(totalEl.value) || 100) : 100;
  if (!isNaN(acc)) {
    marksEl.value = String(Number(((acc / 100) * total).toFixed(2)));
  }
}

export function syncInitialWordsOrStrokesFieldUI() {
  const wcRule = document.getElementById('eval-word-count-rule')?.value || '1word';
  const is5Stroke = wcRule === '5stroke';
  const labelEl = document.getElementById('eval-initial-words-label');
  const badgeEl = document.getElementById('eval-initial-words-unit-badge');
  const modeEl = document.getElementById('eval-initial-words-mode');
  const numEl = document.getElementById('eval-initial-words');
  const helpEl = document.getElementById('eval-initial-words-help-note') || document.getElementById('eval-initial-words-helper');

  if (labelEl) {
    labelEl.innerText = is5Stroke
      ? 'q. Min Initial Strokes Shown to User (5 Strokes = 1 Word Mode)'
      : 'q. Min Initial Words Shown to User (1 Space = 1 Word Mode)';
  }
  if (badgeEl) {
    badgeEl.innerText = is5Stroke ? 'Strokes' : 'Words';
    badgeEl.style.background = is5Stroke ? 'rgba(16,185,129,0.14)' : 'rgba(79,70,229,0.12)';
    badgeEl.style.color = is5Stroke ? '#059669' : 'var(--primary)';
  }
  if (modeEl && modeEl.options.length >= 2) {
    modeEl.options[0].text = 'Show All / Complete Passage (Default)';
    modeEl.options[1].text = is5Stroke
      ? 'Show Custom Initial Strokes Count (Entered by Admin)'
      : 'Show Custom Initial Words Count (Entered by Admin)';
  }
  if (numEl) {
    numEl.placeholder = is5Stroke ? 'Strokes' : 'Words';
  }
  if (helpEl) {
    helpEl.innerText = is5Stroke
      ? '5 Strokes = 1 Word active: Enter the exact number of initial STROKES (characters) to show to the user.'
      : '1 Space = 1 Word active: Enter the exact number of initial space-separated WORDS to show to the user.';
  }
}

export function handleEvalInitialWordsModeChange() {
  syncInitialWordsOrStrokesFieldUI();
  const modeEl = document.getElementById('eval-initial-words-mode');
  const numEl = document.getElementById('eval-initial-words');
  const wrapEl = document.getElementById('eval-initial-words-input-wrap');
  const wcRule = document.getElementById('eval-word-count-rule')?.value || '1word';
  if (!modeEl || !numEl) return;
  if (modeEl.value === 'all') {
    numEl.value = '0';
    numEl.style.opacity = '0.6';
    if (wrapEl) wrapEl.style.display = 'none';
  } else {
    if (!parseInt(numEl.value, 10) || parseInt(numEl.value, 10) <= 0) {
      numEl.value = wcRule === '5stroke' ? '500' : '100';
    }
    numEl.style.opacity = '1';
    if (wrapEl) wrapEl.style.display = 'flex';
  }
}

export function toggleCbtSectionalTimerConfigUI() {
  const mode = document.getElementById('eval-cbt-timer-mode')?.value || 'full';
  const isSectional = mode === 'sectional';
  const defTimeGrp = document.getElementById('group-eval-cbt-default-sec-time');
  const lockGrp = document.getElementById('group-eval-cbt-sec-nav-mode') || document.getElementById('group-eval-cbt-sec-lock-mode');
  if (defTimeGrp) {
    defTimeGrp.style.display = isSectional ? 'block' : 'none';
    defTimeGrp.style.opacity = isSectional ? '1' : '0.65';
  }
  if (lockGrp) {
    lockGrp.style.display = 'block';
    lockGrp.style.opacity = '1';
  }
  const secTimingOptEl = document.getElementById('eval-cbt-section-timing-option');
  if (secTimingOptEl) {
    secTimingOptEl.value = isSectional ? 'with_section_timing' : secTimingOptEl.value;
    toggleCbtPerSectionTimingField();
  }
}

export function toggleCbtPerSectionTimingField() {
  const opt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  const timingWrap = document.getElementById('group-eval-cbt-per-section-timing');
  const timingInput = document.getElementById('eval-cbt-per-section-timing');
  const timerModeEl = document.getElementById('eval-cbt-timer-mode');
  const lockGrp = document.getElementById('group-eval-cbt-sec-nav-mode') || document.getElementById('group-eval-cbt-sec-lock-mode');
  if (lockGrp) {
    lockGrp.style.display = 'block';
    lockGrp.style.opacity = '1';
  }
  if (opt === 'no_section_timing') {
    if (timingWrap) timingWrap.style.display = 'none';
    if (timingInput) timingInput.value = '0';
    if (timerModeEl && timerModeEl.value === 'sectional') {
      timerModeEl.value = 'full';
      const defTimeGrp = document.getElementById('group-eval-cbt-default-sec-time');
      if (defTimeGrp) defTimeGrp.style.display = 'none';
    }
  } else {
    if (timingWrap) timingWrap.style.display = 'block';
    if (timingInput && (!parseInt(timingInput.value, 10) || parseInt(timingInput.value, 10) <= 0)) {
      timingInput.value = '15';
    }
    if (timerModeEl) {
      timerModeEl.value = 'sectional';
      const defTimeGrp = document.getElementById('group-eval-cbt-default-sec-time');
      if (defTimeGrp) defTimeGrp.style.display = 'block';
    }
  }
}

export function getCbtSectionGroupsContainer() {
  return document.getElementById('eval-cbt-section-groups-container') || document.getElementById('eval-cbt-section-groups-list');
}

export function renderCbtSectionArrangementRows(groups = []) {
  const container = getCbtSectionGroupsContainer();
  if (!container) return;
  if (!Array.isArray(groups) || groups.length === 0) {
    container.innerHTML = `<div style="font-size: 11.5px; color: var(--text-muted); padding: 10px 12px; border: 1px dashed var(--border); border-radius: 8px; text-align: center;">No section rows added yet. Choose <strong>How Many Sections</strong>, <strong>After N Questions</strong> &amp; <strong>Section Timing Option (With or Without Section Timing)</strong> above and click <strong>"⚡ Generate Sections"</strong>, or click <strong>"+ Add Section / Merge 2 Sections"</strong>.</div>`;
    return;
  }
  const defaultQCount = parseInt(document.getElementById('eval-cbt-questions-per-section')?.value, 10) || 25;
  const timingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  const defaultTime = timingOpt === 'no_section_timing'
    ? 0
    : (parseInt(document.getElementById('eval-cbt-per-section-timing')?.value || document.getElementById('eval-cbt-default-sec-time')?.value, 10) || 15);
  container.innerHTML = groups.map((g, idx) => {
    const rowTimeVal = (g.timeMinutes !== undefined && g.timeMinutes !== null) ? Number(g.timeMinutes) : defaultTime;
    return `
    <div class="cbt-sec-group-row" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)) auto; gap: 8px; align-items: end; background: var(--background); padding: 9px 10px; border-radius: 8px; border: 1px solid var(--border);">
      <div>
        <label style="font-size: 10.5px; font-weight: 800; color: var(--secondary);">Section / Combined Title</label>
        <input type="text" class="form-control cbt-grp-display" value="${String(g.displayName || '').replace(/"/g, '&quot;')}" placeholder="e.g. Section ${idx + 1}" style="margin: 0; padding: 6px 8px; font-size: 12px;">
      </div>
      <div>
        <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted);">1st Section Name</label>
        <input type="text" class="form-control cbt-grp-sec1" value="${String(g.sec1 || '').replace(/"/g, '&quot;')}" placeholder="e.g. Reasoning" style="margin: 0; padding: 6px 8px; font-size: 12px;">
      </div>
      <div>
        <label style="font-size: 10.5px; font-weight: 800; color: #0284c7;">Combine 2nd Section (As 1)</label>
        <input type="text" class="form-control cbt-grp-sec2" value="${String(g.sec2 || '').replace(/"/g, '&quot;')}" placeholder="Optional 2nd Section to Merge" style="margin: 0; padding: 6px 8px; font-size: 12px;">
      </div>
      <div>
        <label style="font-size: 10.5px; font-weight: 800; color: #059669;">Questions in Section</label>
        <input type="number" class="form-control cbt-grp-qcount" value="${g.questionCount || defaultQCount}" min="1" max="500" style="margin: 0; padding: 6px 8px; font-size: 12px;">
      </div>
      <div>
        <label style="font-size: 10.5px; font-weight: 800; color: #7c3aed;">Section Timing (0 = No Timer)</label>
        <input type="number" class="form-control cbt-grp-time" value="${rowTimeVal}" min="0" max="180" placeholder="0 = Full Exam Timer" style="margin: 0; padding: 6px 8px; font-size: 12px;">
      </div>
      <button type="button" class="btn btn-sm btn-danger" style="padding: 6px 10px; min-height: 32px;" onclick="this.closest('.cbt-sec-group-row').remove();" title="Remove Section Row">
        <i class="fa-solid fa-trash"></i>
      </button>
    </div>
  `}).join('');
}

export function collectCbtSectionArrangementRows() {
  const container = getCbtSectionGroupsContainer();
  if (!container) return [];
  const rows = container.querySelectorAll('.cbt-sec-group-row');
  const list = [];
  const defaultQCount = parseInt(document.getElementById('eval-cbt-questions-per-section')?.value, 10) || 25;
  const timingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  rows.forEach((r, idx) => {
    const sec1 = r.querySelector('.cbt-grp-sec1')?.value.trim() || '';
    const sec2 = r.querySelector('.cbt-grp-sec2')?.value.trim() || '';
    const disp = r.querySelector('.cbt-grp-display')?.value.trim() || (sec1 && sec2 ? `${sec1} + ${sec2}` : (sec1 || sec2 || `Section ${idx + 1}`));
    const questionCount = parseInt(r.querySelector('.cbt-grp-qcount')?.value, 10) || defaultQCount;
    const rawTimeVal = parseInt(r.querySelector('.cbt-grp-time')?.value, 10);
    const timeMinutes = timingOpt === 'no_section_timing' ? 0 : (isNaN(rawTimeVal) ? 0 : Math.max(0, rawTimeVal));
    if (sec1 || sec2 || disp) {
      list.push({ displayName: disp, sec1: sec1 || disp, sec2, questionCount, timeMinutes, noSectionTiming: timeMinutes === 0 });
    }
  });
  return list;
}

export function addCbtSectionArrangementRow(defaultObj = null) {
  const current = collectCbtSectionArrangementRows();
  const nextIdx = current.length + 1;
  const qPerSec = parseInt(document.getElementById('eval-cbt-questions-per-section')?.value, 10) || 25;
  const timingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  const secTime = timingOpt === 'no_section_timing'
    ? 0
    : (parseInt(document.getElementById('eval-cbt-per-section-timing')?.value || document.getElementById('eval-cbt-default-sec-time')?.value, 10) || 15);
  current.push(defaultObj || {
    displayName: `Section ${nextIdx}`,
    sec1: `Section ${nextIdx}`,
    sec2: '',
    questionCount: qPerSec,
    timeMinutes: secTime
  });
  renderCbtSectionArrangementRows(current);
}

export function autoGenerateCbtSectionsByQuestionCount() {
  const numSections = Math.max(1, Math.min(20, parseInt(document.getElementById('eval-cbt-num-sections')?.value, 10) || 4));
  const qPerSection = Math.max(1, parseInt(document.getElementById('eval-cbt-questions-per-section')?.value, 10) || 25);
  const timingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  const secTiming = timingOpt === 'no_section_timing'
    ? 0
    : Math.max(1, parseInt(document.getElementById('eval-cbt-per-section-timing')?.value, 10) || 15);
  const generated = [];
  for (let i = 0; i < numSections; i++) {
    const startQ = i * qPerSection + 1;
    const endQ = (i + 1) * qPerSection;
    generated.push({
      displayName: `Section ${i + 1} (Q${startQ}–Q${endQ})`,
      sec1: `Section ${i + 1}`,
      sec2: '',
      questionCount: qPerSection,
      timeMinutes: secTiming,
      noSectionTiming: secTiming === 0
    });
  }
  const defSecTimeEl = document.getElementById('eval-cbt-default-sec-time');
  if (defSecTimeEl && secTiming > 0) defSecTimeEl.value = String(secTiming);
  renderCbtSectionArrangementRows(generated);
  if (secTiming === 0) {
    showToast(`✅ Generated ${numSections} sections (${qPerSection} questions per section • No Individual Section Timer — Uses Full Exam Timer)!`);
  } else {
    showToast(`✅ Generated ${numSections} sections (${qPerSection} questions per section • ${secTiming} mins per section)!`);
  }
}

export function autoPopulateCbtSectionsFromUploadedTests() {
  const cbtItems = (portalState.materialsData || []).filter(m => isMaterialTypeMatch(m.Type || m.type, 'cbttest'));
  const secCounts = {};
  cbtItems.forEach(item => {
    try {
      const qs = JSON.parse(item.ContentOrUrl || '[]');
      if (Array.isArray(qs)) {
        qs.forEach(q => {
          if (q && q.section) {
            const sName = String(q.section).trim();
            secCounts[sName] = (secCounts[sName] || 0) + 1;
          }
        });
      }
    } catch (e) {}
  });
  const secs = Object.keys(secCounts);
  const timingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';
  const defTime = timingOpt === 'no_section_timing'
    ? 0
    : (parseInt(document.getElementById('eval-cbt-per-section-timing')?.value || document.getElementById('eval-cbt-default-sec-time')?.value, 10) || 15);
  const defQCount = parseInt(document.getElementById('eval-cbt-questions-per-section')?.value, 10) || 25;
  if (secs.length === 0) {
    renderCbtSectionArrangementRows([]);
    showToast('ℹ️ No uploaded CBT exam sections found yet. Upload a CBT exam first or add section rows manually.');
    return;
  }
  const rows = secs.map(s => ({ displayName: s, sec1: s, sec2: '', questionCount: secCounts[s] || defQCount, timeMinutes: defTime }));
  renderCbtSectionArrangementRows(rows);
  showToast(`Auto-detected ${rows.length} section(s) from uploaded CBT Exams! You can merge any two sections by typing the 2nd section name.`);
}

export function getEvaluationRulesForTab(subtabKey) {
  if (!subtabKey || !portalState.allEvaluationRules) return null;
  const allRules = portalState.allEvaluationRules;
  const rawKey = String(subtabKey).trim();
  if (!rawKey) return null;

  if (allRules[rawKey]) return allRules[rawKey];

  const cleanUnderscore = rawKey.replace(/[^a-zA-Z0-9_]/g, '_');
  if (allRules[cleanUnderscore]) return allRules[cleanUnderscore];

  const lowerKey = rawKey.toLowerCase();
  const strippedPrefix = rawKey.replace(/^(exam|audio|pitman|typingtest|typing|cbttest|cbt|learningtyping|learning)_/i, '');
  const cleanStripped = strippedPrefix.replace(/[^a-zA-Z0-9_]/g, '_');

  const candidateKeys = [
    `exam_${cleanStripped}`,
    `audio_${cleanStripped}`,
    `pitman_${cleanStripped}`,
    `typingtest_${cleanStripped}`,
    `cbttest_${cleanStripped}`,
    cleanStripped
  ];
  for (const ck of candidateKeys) {
    if (ck && allRules[ck]) return allRules[ck];
  }

  for (const rk of Object.keys(allRules)) {
    const rObj = allRules[rk];
    if (!rObj || typeof rObj !== 'object') continue;
    const rkLow = rk.toLowerCase();
    const rkStripped = rkLow.replace(/^(exam|audio|pitman|typingtest|typing|cbttest|cbt|learningtyping|learning)_/i, '');
    const dispLow = String(rObj.examDisplayName || '').trim().toLowerCase();
    if (
      rkLow === lowerKey ||
      rkStripped === cleanStripped.toLowerCase() ||
      (dispLow && (dispLow === lowerKey || dispLow === strippedPrefix.toLowerCase()))
    ) {
      return rObj;
    }
  }

  const baseCat = rawKey.split('_')[0];
  if (allRules[baseCat]) return allRules[baseCat];

  return null;
}

export function loadSelectedEvaluationRulesIntoForm() {
  const subtabSelect = document.getElementById('eval-subtab-select');
  const customInput = document.getElementById('eval-custom-exam-name');
  const newBtn = document.getElementById('btn-eval-create-new-rule');
  const selectedDropdownKey = (subtabSelect && subtabSelect.value) ? subtabSelect.value : '';
  if (customInput) {
    delete customInput.dataset.createNewMode;
    customInput.placeholder = 'Rule Display Name (edit to rename selected rule, or type new name)...';
  }
  if (newBtn) {
    newBtn.className = 'btn btn-secondary btn-sm';
    newBtn.innerHTML = '<i class="fa-solid fa-plus"></i> New Rule';
    newBtn.style.borderStyle = '';
  }
  const cancelEditBtn = document.getElementById('eval-rule-cancel-edit-btn');
  const delRuleBtn = document.getElementById('btn-eval-delete-rule');
  if (!selectedDropdownKey) {
    if (typeof window.resetEvaluationRuleFormBlank === 'function') {
      window.resetEvaluationRuleFormBlank(false);
    }
    if (cancelEditBtn) cancelEditBtn.style.display = 'none';
    if (delRuleBtn) {
      delRuleBtn.disabled = true;
      delRuleBtn.title = 'Select a saved rule to delete it';
    }
    return;
  }
  if (cancelEditBtn) cancelEditBtn.style.display = 'inline-flex';
  if (delRuleBtn) {
    delRuleBtn.disabled = false;
    delRuleBtn.title = 'Permanently delete this saved evaluation rule';
  }
  const key = selectedDropdownKey;
  if (!key) return;
  if (typeof window.toggleAdminEvalFullParameters === 'function') {
    window.toggleAdminEvalFullParameters(true);
  }

  const existingRule = getEvaluationRulesForTab(key);
  const allNumericRuleIds = [
    'eval-time-limit', 'eval-total-marks', 'eval-passing-accuracy', 'eval-passing-marks',
    'eval-min-gross-stroke-pct', 'eval-min-time', 'eval-reading-time-mins', 'eval-reading-time-secs',
    'eval-backspace-limit', 'eval-default-text-size', 'eval-initial-words',
    'eval-ignore-error-pct', 'eval-penalty-value',
    'eval-deduct-wrong', 'eval-deduct-omission', 'eval-deduct-extra-word',
    'eval-deduct-verb-form', 'eval-deduct-singular-plural', 'eval-deduct-punctuation',
    'eval-deduct-capital', 'eval-deduct-para-not-changed',
    'eval-cbt-correct-marks', 'eval-cbt-wrong-marks', 'eval-cbt-unattempted-marks',
    'eval-cbt-passing-marks', 'eval-cbt-default-sec-time', 'eval-cbt-num-sections',
    'eval-cbt-questions-per-section', 'eval-cbt-per-section-timing'
  ];
  if (!existingRule) {
    if (customInput) {
      customInput.dataset.editingRuleKey = key;
      customInput.value = key.replace(/^(exam|audio|pitman|typingtest|cbttest)_/, '').replace(/_/g, ' ');
    }
    allNumericRuleIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    renderCbtSectionArrangementRows([]);
    return;
  }
  const rules = existingRule;
  if (customInput) {
    customInput.dataset.editingRuleKey = key;
    customInput.value = rules.examDisplayName || rules.examTitle || key.replace(/^(exam|audio|pitman|typingtest|cbttest)_/, '').replace(/_/g, ' ');
  }

  const setVal = (id, val, fallback = '') => {
    const elem = document.getElementById(id);
    if (elem) {
      elem.value = (val !== undefined && val !== null && val !== '') ? val : fallback;
    }
  };

  setVal('eval-time-limit', rules.timeLimit, '');
  setVal('eval-backspace-mode', rules.backspaceMode, 'on');
  setVal('eval-backspace-limit', rules.backspaceLimit, '');
  const bsLimitGroup = document.getElementById('group-eval-backspace-limit');
  if (bsLimitGroup) {
    bsLimitGroup.style.display = (rules.backspaceMode === 'limited') ? 'block' : 'none';
  }
  const unifiedPassing = rules.passingAccuracy !== undefined ? rules.passingAccuracy : (rules.passingMarks !== undefined ? rules.passingMarks : '');
  setVal('eval-total-marks', rules.totalMarks, '');
  setVal('eval-passing-accuracy', unifiedPassing, '');
  setVal('eval-passing-marks', rules.cbtPassingMarks !== undefined ? rules.cbtPassingMarks : unifiedPassing, '');
  syncUnifiedPassingAccuracyAndMarks();
  setVal('eval-min-gross-stroke-pct', rules.minGrossStrokePct, '');
  setVal('eval-ignore-paragraph-change', rules.ignoreParagraphChange, 'yes');
  setVal('eval-repeat-passage', rules.repeatPassage, 'yes');
  setVal('eval-default-text-size', rules.defaultTextSize, '');
  setVal('eval-deduct-punctuation', rules.deductPunctuation, '');
  setVal('eval-punct-rule-mode', normalizePunctRuleMode(rules.punctRuleMode, true), 'fullstop_only');
  setVal('eval-deduct-capital', rules.deductCapital, '');
  setVal('eval-deduct-omission', rules.deductOmission, '');
  setVal('eval-deduct-wrong', rules.deductWrong, '');
  setVal('eval-deduct-extra-word', rules.deductExtraWord, '');
  setVal('eval-deduct-para-not-changed', rules.deductParaNotChanged, '');
  setVal('eval-deduct-verb-form', rules.deductVerbForm, '');
  setVal('eval-deduct-singular-plural', rules.deductSingularPlural, '');
  setVal('eval-copypaste-mode', rules.copyPasteMode, 'no');
  setVal('eval-func-keys-mode', rules.funcKeysMode, 'yes');
  setVal('eval-word-count-rule', rules.wordCountRule, '1word');
  setVal('eval-autoscroll-mode', rules.autoScrollMode, 'on');
  setVal('eval-autoscroll-behavior', rules.autoScrollBehavior || 'line', 'line');
  if (typeof window.toggleAutoScrollBehaviorField === 'function') window.toggleAutoScrollBehaviorField();
  setVal('eval-highlight-mode', rules.highlightMode, 'on');
  setVal('eval-layout-position', rules.layoutPosition, 'top');
  const initWordsVal = Number(rules.initialWords || 0);
  const initWordsMode = rules.initialWordsMode || (initWordsVal > 0 ? 'custom' : 'all');
  setVal('eval-initial-words-mode', initWordsMode, 'all');
  setVal('eval-initial-words', initWordsMode === 'all' ? '' : initWordsVal, '');
  syncInitialWordsOrStrokesFieldUI();
  setVal('eval-min-time', rules.minTimeSeconds, '');
  const totalEvalReadSec = (rules.readingTimeSeconds !== undefined && rules.readingTimeSeconds !== '' && !isNaN(Number(rules.readingTimeSeconds)))
    ? Math.max(0, Math.round(Number(rules.readingTimeSeconds)))
    : ((rules.readingTimeMinutes !== undefined && rules.readingTimeMinutes !== '' && !isNaN(Number(rules.readingTimeMinutes)))
      ? Math.max(0, Math.round(Number(rules.readingTimeMinutes) * 60))
      : null);
  if (totalEvalReadSec !== null) {
    setVal('eval-reading-time-mins', Math.floor(totalEvalReadSec / 60), '');
    setVal('eval-reading-time-secs', totalEvalReadSec % 60, '');
  } else {
    setVal('eval-reading-time-mins', '', '');
    setVal('eval-reading-time-secs', '', '');
  }
  const evalSkipChk = document.getElementById('eval-allow-skip-reading');
  if (evalSkipChk) {
    evalSkipChk.checked = rules.allowSkipReadingTime !== false;
  }
  setVal('eval-ignore-error-pct', rules.ignoreErrorPct, '');
  setVal('eval-penalty-value', rules.penaltyValue, '');

  // CBT Exam Specific Fields (No hardcoded default fallback numbers)
  setVal('eval-cbt-correct-marks', rules.cbtCorrectMarks, '');
  setVal('eval-cbt-wrong-marks', rules.cbtWrongMarks, '');
  setVal('eval-cbt-unattempted-marks', rules.cbtUnattemptedMarks, '');
  setVal('eval-cbt-passing-marks', rules.cbtPassingMarks !== undefined ? rules.cbtPassingMarks : (rules.passingMarks !== undefined ? rules.passingMarks : ''), '');
  setVal('eval-cbt-timer-mode', rules.cbtTimerMode, 'full');
  setVal('eval-cbt-default-sec-time', rules.cbtDefaultSectionTime, '');
  setVal('eval-cbt-section-lock-mode', rules.cbtSectionLockMode, 'locked');
  setVal('eval-cbt-num-sections', rules.cbtNumSections, '');
  setVal('eval-cbt-questions-per-section', rules.cbtQuestionsPerSection, '');
  const secTimingOptVal = rules.cbtSectionTimingOption || ((Number(rules.cbtPerSectionTiming) > 0 && rules.cbtTimerMode === 'sectional') ? 'with_section_timing' : 'no_section_timing');
  setVal('eval-cbt-section-timing-option', secTimingOptVal, 'no_section_timing');
  setVal('eval-cbt-per-section-timing', secTimingOptVal === 'no_section_timing' ? '' : (rules.cbtPerSectionTiming !== undefined ? rules.cbtPerSectionTiming : rules.cbtDefaultSectionTime), '');
  setVal('eval-cbt-interface-mode', rules.cbtInterfaceMode || 'ssc', 'ssc');
  toggleCbtSectionalTimerConfigUI();
  toggleCbtPerSectionTimingField();
  renderCbtSectionArrangementRows(Array.isArray(rules.cbtSectionGroups) ? rules.cbtSectionGroups : []);
}

export async function saveEvaluationRulesSettings() {
  return rpWithActionLock('eval_rules_save', null, async () => {
    const selectedTabType = document.getElementById('eval-category-select')?.value || 'audio';
    const customExamInput = document.getElementById('eval-custom-exam-name');
    const customDisplayName = customExamInput?.value.trim() || '';
  const isCreatingNew = Boolean(customExamInput && customExamInput.dataset.createNewMode === 'true');

  if (isCreatingNew && !customDisplayName) {
    if (typeof window.toggleAdminEvalFullParameters === 'function') window.toggleAdminEvalFullParameters(true);
    showToast('Please enter a New Evaluation Rule Name before saving.');
    if (customExamInput) {
      customExamInput.style.display = 'block';
      customExamInput.focus();
    }
    return;
  }

  let key = getSelectedEvalKey();
  if (!key) {
    if (typeof window.toggleAdminEvalFullParameters === 'function') window.toggleAdminEvalFullParameters(true);
    showToast('Please select a Target Tab and enter a Rule Name.');
    if (customExamInput) {
      customExamInput.style.display = 'block';
      customExamInput.focus();
    }
    return;
  }

  if (key.includes('_')) {
    const parts = key.split('_');
    const cat = parts[0];
    const sub = parts.slice(1).join('_').replace(/[^a-zA-Z0-9_]/g, '_');
    key = `${cat}_${sub}`;
  }

  const getOptionalNumVal = (id) => {
    const raw = document.getElementById(id)?.value;
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const n = Number(raw);
    return isNaN(n) ? null : n;
  };
  const getNumVal = (id, zeroFallback = 0) => {
    const n = getOptionalNumVal(id);
    return n !== null ? n : zeroFallback;
  };
  const focusInvalidField = (id, message) => {
    if (typeof window.toggleAdminEvalFullParameters === 'function') window.toggleAdminEvalFullParameters(true);
    showToast(message);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    }
  };

  syncUnifiedPassingAccuracyAndMarks();
  const isCbtRule = selectedTabType === 'cbttest';
  const timeLimitRaw = getOptionalNumVal('eval-time-limit');
  const totalMarksRaw = getOptionalNumVal('eval-total-marks');
  const cbtSecTimingOpt = document.getElementById('eval-cbt-section-timing-option')?.value || 'no_section_timing';

  if (timeLimitRaw === null || timeLimitRaw <= 0) {
    focusInvalidField('eval-time-limit', 'Please enter a valid Exam Time Limit (Minutes) before saving this rule.');
    return;
  }
  if (totalMarksRaw === null || totalMarksRaw <= 0) {
    focusInvalidField('eval-total-marks', 'Please enter valid Total Marks before saving this rule.');
    return;
  }

  if (isCbtRule) {
    const cbtCorrectRaw = getOptionalNumVal('eval-cbt-correct-marks');
    const cbtWrongRaw = getOptionalNumVal('eval-cbt-wrong-marks');
    const cbtPassRaw = getOptionalNumVal('eval-cbt-passing-marks');
    if (cbtCorrectRaw === null || cbtCorrectRaw <= 0) {
      focusInvalidField('eval-cbt-correct-marks', 'Please enter Marks for Correct Answer (+) for this CBT evaluation rule.');
      return;
    }
    if (cbtWrongRaw === null || cbtWrongRaw < 0) {
      focusInvalidField('eval-cbt-wrong-marks', 'Please enter Marks Deducted for Wrong Answer (0 or higher) for this CBT rule.');
      return;
    }
    if (cbtPassRaw === null || cbtPassRaw < 0) {
      focusInvalidField('eval-cbt-passing-marks', 'Please enter CBT Passing Marks before saving this CBT evaluation rule.');
      return;
    }
    if (cbtSecTimingOpt === 'with_section_timing') {
      const perSecTimeRaw = getOptionalNumVal('eval-cbt-per-section-timing') ?? getOptionalNumVal('eval-cbt-default-sec-time');
      if (perSecTimeRaw === null || perSecTimeRaw <= 0) {
        focusInvalidField('eval-cbt-per-section-timing', 'Please enter Timing per Section (Minutes) when Sectional Timing is enabled.');
        return;
      }
    }
  } else {
    const passAccRaw = getOptionalNumVal('eval-passing-accuracy');
    if (passAccRaw === null || passAccRaw <= 0) {
      focusInvalidField('eval-passing-accuracy', 'Please enter Passing Accuracy (%) before saving this evaluation rule.');
      return;
    }
  }

  const totalMarksVal = totalMarksRaw;
  const cbtPassingMarksVal = getNumVal('eval-cbt-passing-marks', 0);
  const passingAccVal = isCbtRule
    ? Number(((cbtPassingMarksVal / Math.max(1, totalMarksVal)) * 100).toFixed(2))
    : getNumVal('eval-passing-accuracy', 0);
  const unifiedPassingMarks = isCbtRule
    ? cbtPassingMarksVal
    : Number(((passingAccVal / 100) * totalMarksVal).toFixed(2));
  const initialWordsModeVal = document.getElementById('eval-initial-words-mode')?.value || 'all';
  const rawInitialWords = getNumVal('eval-initial-words', 0);
  const effectiveInitialWords = initialWordsModeVal === 'all' ? 0 : Math.max(0, rawInitialWords);
  const cbtSectionGroups = collectCbtSectionArrangementRows();

  const ruleData = {
    tabType: selectedTabType,
    examDisplayName: customDisplayName || portalState.allEvaluationRules[key]?.examDisplayName || key.replace(/^(exam|audio|pitman|typingtest|cbttest)_/, '').replace(/_/g, ' '),
    timeLimit: timeLimitRaw,
    backspaceMode: document.getElementById('eval-backspace-mode')?.value || 'on',
    backspaceLimit: getNumVal('eval-backspace-limit', 0),
    totalMarks: totalMarksVal,
    passingMarks: unifiedPassingMarks,
    passingAccuracy: passingAccVal,
    minGrossStrokePct: getNumVal('eval-min-gross-stroke-pct', 0),
    ignoreParagraphChange: document.getElementById('eval-ignore-paragraph-change')?.value || 'yes',
    repeatPassage: document.getElementById('eval-repeat-passage')?.value || 'yes',
    defaultTextSize: getNumVal('eval-default-text-size', 15),
    deductPunctuation: getNumVal('eval-deduct-punctuation', 0),
    punctRuleMode: normalizePunctRuleMode(document.getElementById('eval-punct-rule-mode')?.value, true),
    deductCapital: getNumVal('eval-deduct-capital', 0),
    deductWrong: getNumVal('eval-deduct-wrong', 0),
    deductOmission: getNumVal('eval-deduct-omission', 0),
    deductExtraWord: getNumVal('eval-deduct-extra-word', 0),
    deductParaNotChanged: getNumVal('eval-deduct-para-not-changed', 0),
    deductVerbForm: getNumVal('eval-deduct-verb-form', 0),
    deductSingularPlural: getNumVal('eval-deduct-singular-plural', 0),
    copyPasteMode: document.getElementById('eval-copypaste-mode')?.value || 'no',
    funcKeysMode: document.getElementById('eval-func-keys-mode')?.value || 'yes',
    wordCountRule: document.getElementById('eval-word-count-rule')?.value || '1word',
    autoScrollMode: document.getElementById('eval-autoscroll-mode')?.value || 'on',
    autoScrollBehavior: document.getElementById('eval-autoscroll-behavior')?.value || 'line',
    highlightMode: document.getElementById('eval-highlight-mode')?.value || 'on',
    layoutPosition: document.getElementById('eval-layout-position')?.value || 'top',
    initialWordsMode: initialWordsModeVal,
    initialWords: effectiveInitialWords,
    minTimeSeconds: getNumVal('eval-min-time', 0),
    readingTimeSeconds: Math.max(0, Math.round((getNumVal('eval-reading-time-mins', 0) * 60) + getNumVal('eval-reading-time-secs', 0))),
    readingTimeMinutes: Number((((getNumVal('eval-reading-time-mins', 0) * 60) + getNumVal('eval-reading-time-secs', 0)) / 60).toFixed(4)),
    allowSkipReadingTime: document.getElementById('eval-allow-skip-reading') ? Boolean(document.getElementById('eval-allow-skip-reading').checked) : true,
    ignoreErrorPct: getNumVal('eval-ignore-error-pct', 0),
    penaltyValue: getNumVal('eval-penalty-value', 0),
    cbtCorrectMarks: getNumVal('eval-cbt-correct-marks', 0),
    cbtWrongMarks: getNumVal('eval-cbt-wrong-marks', 0),
    cbtUnattemptedMarks: getNumVal('eval-cbt-unattempted-marks', 0),
    cbtPassingMarks: cbtPassingMarksVal,
    cbtTimerMode: cbtSecTimingOpt === 'no_section_timing' ? 'full' : (document.getElementById('eval-cbt-timer-mode')?.value || 'full'),
    cbtDefaultSectionTime: cbtSecTimingOpt === 'no_section_timing' ? 0 : getNumVal('eval-cbt-default-sec-time', 0),
    cbtSectionLockMode: document.getElementById('eval-cbt-section-lock-mode') ? document.getElementById('eval-cbt-section-lock-mode').value : 'locked',
    cbtNumSections: getNumVal('eval-cbt-num-sections', 0),
    cbtQuestionsPerSection: getNumVal('eval-cbt-questions-per-section', 0),
    cbtSectionTimingOption: cbtSecTimingOpt,
    cbtPerSectionTiming: cbtSecTimingOpt === 'no_section_timing' ? 0 : getNumVal('eval-cbt-per-section-timing', 0),
    cbtInterfaceMode: (document.getElementById('eval-cbt-interface-mode')?.value === 'tcs') ? 'tcs' : 'ssc',
    cbtSectionGroups: cbtSectionGroups
  };

  try {
    portalState.allEvaluationRules[key] = ruleData;
    _syncEvalRulesCaches(portalState.allEvaluationRules);

    const res = await apiCall('saveEvaluationRules', {
      ruleKey: key,
      ruleJson: JSON.stringify(ruleData)
    });

    if (res && res.success) {
      showToast(`✅ Saved "${ruleData.examDisplayName}" under ${selectedTabType.toUpperCase()} tab rules!`);
    } else {
      showToast(`⚠️ Saved "${ruleData.examDisplayName}" locally (cloud sync failed — retry when online).`);
    }
  } finally {
    const newBtnAfterSave = document.getElementById('btn-eval-create-new-rule');
    if (newBtnAfterSave) {
      newBtnAfterSave.className = 'btn btn-secondary btn-sm';
      newBtnAfterSave.innerHTML = '<i class="fa-solid fa-plus"></i> New Rule';
      newBtnAfterSave.style.borderStyle = '';
    }
    if (customExamInput) {
      delete customExamInput.dataset.createNewMode;
      delete customExamInput.dataset.editingRuleKey;
    }
    handleEvalCategoryChange();
    if (typeof window.resetEvaluationRuleFormBlank === 'function') {
      window.resetEvaluationRuleFormBlank(false);
    }
    if (typeof renderAdminEvaluationRulesTable === 'function') {
      renderAdminEvaluationRulesTable();
    }
    if (typeof populateLiveTestMaterialOptions === 'function') {
      populateLiveTestMaterialOptions();
    }
    if (typeof populateUploadCbtEvalRulesDropdown === 'function') {
      populateUploadCbtEvalRulesDropdown();
    }
  }
  });
}

export function deleteSelectedEvaluationRules() {
  const key = getSelectedEvalKey();
  if (!key) return;
  deleteEvaluationRuleByKey(key);
}

export async function handleUploadEvaluationRuleJsonFile(event) {
  return rpWithActionLock('eval_rules_upload_json', null, async () => {
    const fileInput = event && event.target ? event.target : document.getElementById('eval-rule-json-upload-input');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
      showToast('⚠️ Invalid JSON file: Expected an Evaluation Rule object.');
      fileInput.value = '';
      return;
    }
    const selectedTabType = document.getElementById('eval-category-select')?.value || 'audio';
    const customNameInput = document.getElementById('eval-custom-exam-name');
    const customTypedName = customNameInput ? customNameInput.value.trim() : '';

    // Case A: Uploaded JSON is asingle rule object (contains timeLimit, totalMarks, cbtCorrectMarks, etc.)
    const isSingleRule =
      parsed.timeLimit !== undefined ||
      parsed.totalMarks !== undefined ||
      parsed.deductWrong !== undefined ||
      parsed.cbtCorrectMarks !== undefined ||
      parsed.examDisplayName !== undefined ||
      parsed.tabType !== undefined;

    const importedKeys = [];
    if (isSingleRule) {
      const cat = String(parsed.tabType || selectedTabType || 'audio').toLowerCase();
      const baseName = customTypedName || parsed.examDisplayName || file.name.replace(/\.json$/i, '').trim() || 'Uploaded_Rule';
      const safeSlug = baseName.replace(/[^a-zA-Z0-9_]/g, '_');
      const ruleKey = parsed.ruleKey || `${cat}_${safeSlug}`;
      const normalizedRule = {
        ...parsed,
        tabType: cat,
        examDisplayName: baseName
      };
      portalState.allEvaluationRules[ruleKey] = normalizedRule;
      importedKeys.push({ key: ruleKey, data: normalizedRule });
    } else {
      // Case B: Uploaded JSON is a map of multiple rules { "audio_SSC_Steno": { ... }, ... }
      Object.keys(parsed).forEach(k => {
        if (!parsed[k] || typeof parsed[k] !== 'object') return;
        const ruleObj = parsed[k];
        const cat = String(ruleObj.tabType || k.split('_')[0] || selectedTabType || 'audio').toLowerCase();
        const normalizedRule = {
          ...ruleObj,
          tabType: ['audio', 'pitman', 'typingtest', 'cbttest'].includes(cat) ? cat : selectedTabType,
          examDisplayName: ruleObj.examDisplayName || k.replace(/^(audio|pitman|typingtest|cbttest|exam)_/, '').replace(/_/g, ' ')
        };
        portalState.allEvaluationRules[k] = normalizedRule;
        importedKeys.push({ key: k, data: normalizedRule });
      });
    }

    if (importedKeys.length === 0) {
      showToast('⚠️ No valid evaluation rules found in the uploaded JSON file.');
      fileInput.value = '';
      return;
    }

    _syncEvalRulesCaches(portalState.allEvaluationRules);
    if (customNameInput) customNameInput.value = '';

    // Load the first imported rule into the form immediately
    const firstImported = importedKeys[0];
    const catSelect = document.getElementById('eval-category-select');
    if (catSelect && firstImported.data.tabType) {
      catSelect.value = firstImported.data.tabType;
    }
    handleEvalCategoryChange();
    const subSelect = document.getElementById('eval-subtab-select');
    if (subSelect) {
      subSelect.value = firstImported.key;
    }
    loadSelectedEvaluationRulesIntoForm();
    if (typeof renderAdminEvaluationRulesTable === 'function') renderAdminEvaluationRulesTable();
    if (typeof populateLiveTestMaterialOptions === 'function') populateLiveTestMaterialOptions();
    if (typeof populateUploadCbtEvalRulesDropdown === 'function') populateUploadCbtEvalRulesDropdown();

    // Sync each imported rule to cloud storage
    let savedCount = 0;
    let failedCount = 0;
    for (const item of importedKeys) {
      try {
        const res = await apiCall('saveEvaluationRules', {
          ruleKey: item.key,
          ruleJson: JSON.stringify(item.data)
        }, true);
        if (res && res.success === false) failedCount++;
        else savedCount++;
      } catch (_syncErr) {
        failedCount++;
      }
    }

    if (failedCount === 0) {
      showToast(`✅ Uploaded & saved ${savedCount} Evaluation Rule(s) (${firstImported.data.examDisplayName})!`);
    } else if (savedCount > 0) {
      showToast(`⚠️ Saved ${savedCount} Evaluation Rule(s), but ${failedCount} failed to sync. Please retry.`, 'warning');
    } else {
      showToast(`❌ Could not save imported Evaluation Rule(s) to cloud. Please check your connection.`, 'error');
    }
  } catch (err) {
    showToast('❌ Failed to parse Evaluation Rule JSON file: ' + (err.message || 'Invalid JSON'));
  } finally {
    if (fileInput) fileInput.value = '';
  }
  });
}

export function exportCurrentEvaluationRuleJson() {
  const key = getSelectedEvalKey() || 'audio';
  const rule = (portalState.allEvaluationRules && portalState.allEvaluationRules[key]) ? portalState.allEvaluationRules[key] : {
    tabType: document.getElementById('eval-category-select')?.value || 'audio',
    examDisplayName: document.getElementById('eval-custom-exam-name')?.value.trim() || key
  };
  const payload = { [key]: rule };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const objUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = `Evaluation_Rule_${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (e) {} }, 2500);
  showToast(`📥 Exported Evaluation Rule "${rule.examDisplayName || key}" as JSON.`);
}

window._rpServerPaginationState = {
    page: 1,
    pageSize: 100,
    daysWindow: 90,
    logsCursor: 0,
    historyCursor: 0,
    logsNextCursor: null,
    historyNextCursor: null,
    startDate: '',
    endDate: ''
  };

window._rpUserHistoryCursorState = {
    nextCursor: null,
    hasMore: false,
    startDate: '',
    endDate: ''
  };

function updateHistoryDateRangeBadgeUi() {
    const startInput = document.getElementById('history-start-date');
    const endInput = document.getElementById('history-end-date');
    const badge = document.getElementById('history-date-range-badge');
    const statusEl = document.getElementById('history-date-range-status');
    const startDate = startInput ? String(startInput.value || '').trim() : '';
    const endDate = endInput ? String(endInput.value || '').trim() : '';
    const hasFilter = Boolean(startDate || endDate);
    if (badge) badge.style.display = hasFilter ? 'inline-block' : 'none';
    if (statusEl) {
      if (hasFilter) {
        const rangeLabel = `${startDate || 'Beginning'} → ${endDate || 'Today'}`;
        statusEl.innerHTML = `<i class="fa-solid fa-filter" style="color: var(--primary);"></i> Active date filter: <strong>${escapeHtml(rangeLabel)}</strong>. Click <strong>Fetch Range</strong> to pull older server records.`;
      } else {
        statusEl.innerHTML = 'Pick a start and/or end date to filter immediately, or click <strong>Fetch Range</strong> to load records directly from the server.';
      }
    }
  }

window.toggleHistoryDateRangePanel = function (forceState) {
    const panel = document.getElementById('history-date-range-group');
    const btn = document.getElementById('btn-toggle-history-date-range');
    const chev = document.getElementById('history-date-range-chevron');
    if (!panel) return;
    const isCurrentlyOpen = panel.style.display !== 'none';
    const nextOpen = typeof forceState === 'boolean' ? forceState : !isCurrentlyOpen;
    panel.style.display = nextOpen ? 'block' : 'none';
    if (btn) btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    if (chev) {
      chev.classList.toggle('fa-chevron-down', !nextOpen);
      chev.classList.toggle('fa-chevron-up', nextOpen);
    }
    updateHistoryDateRangeBadgeUi();
  };

window.onHistoryDateFilterChange = function () {
    const startInput = document.getElementById('history-start-date');
    const endInput = document.getElementById('history-end-date');
    const startDate = startInput ? String(startInput.value || '').trim() : '';
    const endDate = endInput ? String(endInput.value || '').trim() : '';
    if (startDate && endDate && startDate > endDate) {
      if (endInput) endInput.value = startDate;
    }
    portalState.currentHistoryPage = 1;
    updateHistoryDateRangeBadgeUi();
    if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable();
  };

window.applyHistoryDatePreset = function (daysBack) {
    const toLocalIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const today = new Date();
    const startDt = new Date(today.getTime() - Math.max(0, Number(daysBack) || 0) * 86400000);
    const startInput = document.getElementById('history-start-date');
    const endInput = document.getElementById('history-end-date');
    if (startInput) startInput.value = toLocalIso(startDt);
    if (endInput) endInput.value = toLocalIso(today);
    portalState.currentHistoryPage = 1;
    updateHistoryDateRangeBadgeUi();
    if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable();
    window.loadUserHistoryServerPage(true);
  };

window.clearHistoryDateRange = function () {
    const startInput = document.getElementById('history-start-date');
    const endInput = document.getElementById('history-end-date');
    if (startInput) startInput.value = '';
    if (endInput) endInput.value = '';
    portalState.currentHistoryPage = 1;
    updateHistoryDateRangeBadgeUi();
    if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable();
    window.loadUserHistoryServerPage(true);
  };

window.loadUserHistoryServerPage = async function (resetCursor = true) {
    if (typeof portalState.currentUser === 'undefined' || !portalState.currentUser || !portalState.currentUser.userId || typeof apiCall !== 'function') return;
    const startInput = document.getElementById('history-start-date');
    const endInput = document.getElementById('history-end-date');
    let startDate = startInput ? String(startInput.value || '').trim() : '';
    let endDate = endInput ? String(endInput.value || '').trim() : '';

    if (startDate && endDate && startDate > endDate) {
      const swap = startDate;
      startDate = endDate;
      endDate = swap;
      if (startInput) startInput.value = startDate;
      if (endInput) endInput.value = endDate;
    }

    updateHistoryDateRangeBadgeUi();

    if (resetCursor) {
      portalState.currentHistoryPage = 1;
      window._rpUserHistoryCursorState = { nextCursor: null, hasMore: false, startDate, endDate };
    }
    const cursorVal = resetCursor ? 0 : (window._rpUserHistoryCursorState.nextCursor || 0);
    const res = await apiCall('getUserHistory', {
      userId: portalState.currentUser.userId,
      cursor: cursorVal,
      limit: 100,
      startDate,
      endDate
    }, true);

    if (res && res.success && Array.isArray(res.historyList)) {
      const ownRows = mergeHistoryTranscriptsPreservingCache(
        filterRecordsForCurrentUser(res.historyList, portalState.currentUser),
        portalState.allTestHistoryList
      );
      if (resetCursor) {
        portalState.allTestHistoryList = ownRows;
      } else {
        const seenIds = new Set(portalState.allTestHistoryList.map(h => String(h.HistoryID || h.historyId || h.TestID || h.testId || '')));
        ownRows.forEach(item => {
          const tid = String(item.HistoryID || item.historyId || item.TestID || item.testId || '');
          if (!tid || !seenIds.has(tid)) portalState.allTestHistoryList.push(item);
        });
      }
      if (typeof portalState.globalData !== 'undefined' && portalState.globalData) {
        portalState.globalData.userHistory = portalState.allTestHistoryList;
      }
      window._rpUserHistoryCursorState.nextCursor = res.nextCursor !== undefined ? res.nextCursor : (cursorVal + res.historyList.length);
      window._rpUserHistoryCursorState.hasMore = Boolean(res.hasMore);
      const moreBtn = document.getElementById('btn-user-history-load-more');
      if (moreBtn) moreBtn.style.display = res.hasMore ? 'inline-flex' : 'none';
      if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable();
      const rangeMsg = (startDate || endDate)
        ? `Loaded ${ownRows.length} record${ownRows.length === 1 ? '' : 's'} (${startDate || 'Start'} to ${endDate || 'Today'}).`
        : `Loaded ${ownRows.length} history record${ownRows.length === 1 ? '' : 's'}.`;
      safeNotify(rangeMsg);
    } else if (res && res.message) {
      safeNotify(res.message);
    }
  };

window.loadPaginatedAdminSheetWindow = async function (pageDelta = 0) {
    const st = window._rpServerPaginationState;
    const winSel = document.getElementById('rp-admin-server-days-window');
    const startEl = document.getElementById('rp-admin-server-start-date');
    const endEl = document.getElementById('rp-admin-server-end-date');
    if (winSel) st.daysWindow = Number(winSel.value) || 0;
    st.startDate = startEl ? String(startEl.value || '').trim() : '';
    st.endDate = endEl ? String(endEl.value || '').trim() : '';

    if (pageDelta === 0) {
      st.page = 1;
      st.logsCursor = 0;
      st.historyCursor = 0;
    } else if (pageDelta > 0) {
      st.page += 1;
      st.logsCursor = st.logsNextCursor !== null ? Number(st.logsNextCursor) : (st.page - 1) * st.pageSize;
      st.historyCursor = st.historyNextCursor !== null ? Number(st.historyNextCursor) : (st.page - 1) * st.pageSize;
    } else {
      st.page = Math.max(1, st.page - 1);
      st.logsCursor = Math.max(0, (st.page - 1) * st.pageSize);
      st.historyCursor = Math.max(0, (st.page - 1) * st.pageSize);
    }

    let computedStart = st.startDate;
    if (!computedStart && st.daysWindow > 0) {
      const d = new Date(Date.now() - st.daysWindow * 86400000);
      computedStart = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    if (typeof apiCall !== 'function') return;
    safeNotify(`Loading Page ${st.page} (${computedStart ? 'From ' + computedStart : 'All Dates'})...`);
    try {
      const res = await apiCall('getAdminData', {
        logsCursor: st.logsCursor,
        historyCursor: st.historyCursor,
        logsLimit: st.pageSize,
        historyLimit: st.pageSize,
        startDate: computedStart,
        endDate: st.endDate
      }, true);
      if (res && res.success && typeof portalState.adminData !== 'undefined') {
        if (Array.isArray(res.logs)) portalState.adminData.logs = res.logs;
        if (Array.isArray(res.results)) portalState.adminData.results = res.results;
        if (Array.isArray(res.history)) portalState.adminData.history = res.history;
        st.logsNextCursor = res.logsNextCursor !== undefined ? res.logsNextCursor : null;
        st.historyNextCursor = res.historyNextCursor !== undefined ? res.historyNextCursor : null;
        if (typeof renderAdminLogs === 'function') renderAdminLogs();
        if (typeof window.renderAdminHistory === 'function') window.renderAdminHistory();
        else if (typeof window.renderAdminLeaderboard === 'function') window.renderAdminLeaderboard();
        const lbl = document.getElementById('rp-admin-server-page-label');
        if (lbl) lbl.textContent = `Page ${st.page} · ${res.logs ? res.logs.length : 0}/${res.totalLogsCount || 0} logs`;
      }
    } catch (e) {}
  };

export function mountServerPaginationToolbar() {
    const logsTab = document.getElementById('admin-sub-logs');
    if (!logsTab || document.getElementById('rp-admin-server-pagination-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'rp-admin-server-pagination-bar';
    bar.style.cssText = 'display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 10px 14px; margin-bottom: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; font-size: 12px;';
    bar.innerHTML = `
      <div style="font-weight: 700; color: var(--secondary);">
        <i class="fa-solid fa-database" style="color: var(--primary);"></i> Server-Side Cursor &amp; Date-Range Pagination
      </div>
      <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap; width: 100%; max-width: 100%;">
        <select id="rp-admin-server-days-window" class="form-control" style="flex: 1 1 130px; min-width: min(100%, 130px); width: auto; min-height: 34px; font-size: 11.5px; margin: 0;" onchange="window.loadPaginatedAdminSheetWindow(0)">
          <option value="30">Last 30 Days</option>
          <option value="90" selected>Last 90 Days</option>
          <option value="365">Last 1 Year</option>
          <option value="0">All Dates</option>
        </select>
        <input type="date" id="rp-admin-server-start-date" class="form-control" title="Custom Start Date" style="flex: 1 1 140px; min-width: min(100%, 140px); max-width: 100%; min-height: 36px; font-size: 12.5px; margin: 0;" onchange="window.loadPaginatedAdminSheetWindow(0)">
        <input type="date" id="rp-admin-server-end-date" class="form-control" title="Custom End Date" style="flex: 1 1 140px; min-width: min(100%, 140px); max-width: 100%; min-height: 36px; font-size: 12.5px; margin: 0;" onchange="window.loadPaginatedAdminSheetWindow(0)">
        <div style="display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.loadPaginatedAdminSheetWindow(-1)">Prev Page</button>
          <span id="rp-admin-server-page-label" style="font-weight: 800; color: var(--primary); font-variant-numeric: tabular-nums;">Page 1 · 90d window</span>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.loadPaginatedAdminSheetWindow(1)">Next Page</button>
        </div>
      </div>
    `;
    logsTab.insertBefore(bar, logsTab.firstChild);
  }

window.rpAudioCacheManager = (function () {
    const CACHE_NAME = 'rp-skill-dictation-audio-v1';
    const MAX_BLOB_URLS = 8;
    const blobUrlMap = new Map();
    const inFlightMap = new Map();

    function _detachMediaUsingBlobUrl(targetUrl) {
      try {
        const matchUrl = String(targetUrl || '').trim();
        const detachEl = (m) => {
          if (!m) return;
          const cur = String(m.currentSrc || m.src || (m.getAttribute && m.getAttribute('src')) || '').trim();
          const hasSourceMatch = (typeof m.querySelectorAll === 'function')
            ? Array.from(m.querySelectorAll('source')).some((s) => {
                const su = String(s.src || (s.getAttribute && s.getAttribute('src')) || '').trim();
                return matchUrl ? su === matchUrl : su.startsWith('blob:');
              })
            : false;
          const curMatches = matchUrl ? (cur === matchUrl) : cur.startsWith('blob:');
          if (curMatches || hasSourceMatch) {
            try { m.pause(); } catch (_p) {}
            try { m.removeAttribute('src'); } catch (_r) {}
            if (typeof m.querySelectorAll === 'function') {
              m.querySelectorAll('source').forEach((s) => { try { s.removeAttribute('src'); } catch (_sr) {} });
            }
            try { m.load(); } catch (_l) {}
          }
        };
        if (typeof document !== 'undefined') {
          document.querySelectorAll('audio, video').forEach(detachEl);
        }
        if (typeof window !== 'undefined' && window.__rpPrebufferedTrackMap && typeof window.__rpPrebufferedTrackMap === 'object') {
          Object.values(window.__rpPrebufferedTrackMap).forEach((entry) => {
            if (entry && entry.el) detachEl(entry.el);
          });
        }
      } catch (_detErr) {}
    }

    function setBoundedBlobUrl(key, objUrl) {
      if (blobUrlMap.has(key)) {
        const prev = blobUrlMap.get(key);
        blobUrlMap.delete(key);
        if (prev && prev !== objUrl) {
          _detachMediaUsingBlobUrl(prev);
          try { URL.revokeObjectURL(prev); } catch (_r) {}
        }
      }
      while (blobUrlMap.size >= MAX_BLOB_URLS) {
        const oldestKey = blobUrlMap.keys().next().value;
        if (!oldestKey) break;
        const oldestUrl = blobUrlMap.get(oldestKey);
        blobUrlMap.delete(oldestKey);
        if (oldestUrl) {
          _detachMediaUsingBlobUrl(oldestUrl);
          try { URL.revokeObjectURL(oldestUrl); } catch (_r) {}
        }
      }
      blobUrlMap.set(key, objUrl);
    }

    function clearBlobUrls(ev) {
      _detachMediaUsingBlobUrl('');
      const urlsToRevoke = Array.from(blobUrlMap.values());
      blobUrlMap.clear();
      if (typeof window !== 'undefined') {
        window.__rpPrebufferedTrackMap = {};
      }
      const revokeAll = () => {
        urlsToRevoke.forEach((objUrl) => {
          try { URL.revokeObjectURL(objUrl); } catch (_r) {}
        });
      };
      if (ev && ev.type === 'pagehide') {
        revokeAll();
      } else {
        setTimeout(revokeAll, 150);
      }
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', clearBlobUrls);
    }

    function isCacheableHttpAudio(url) {
      const s = String(url || '').trim();
      if (!s) return false;
      if (/youtube\.com|youtu\.be/i.test(s)) return false;
      return /^https?:\/\//i.test(s) || s.startsWith('/api/media-proxy');
    }

    function isLowDataConnection() {
      try {
        const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
        if (!conn) return false;
        if (conn.saveData) return true;
        const eff = String(conn.effectiveType || '').toLowerCase();
        return eff === 'slow-2g' || eff === '2g';
      } catch (_cErr) {
        return false;
      }
    }

    const MAX_PREBUFFER_BYTES = 60 * 1024 * 1024;

    async function readResponseWithProgress(resp, onProgress) {
      const total = parseInt(resp.headers && resp.headers.get ? (resp.headers.get('content-length') || '0') : '0', 10) || 0;
      if (total > MAX_PREBUFFER_BYTES) {
        try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch (_c) {}
        return null;
      }
      if (!resp.body || typeof resp.body.getReader !== 'function') {
        const b = await resp.blob();
        if (b.size > MAX_PREBUFFER_BYTES) return null;
        if (typeof onProgress === 'function') onProgress(100, b.size, b.size);
        return b;
      }
      const reader = resp.body.getReader();
      const chunks = [];
      let received = 0;
      let lastPct = -1;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength || value.length || 0;
          if (received > MAX_PREBUFFER_BYTES) {
            try { await reader.cancel(); } catch (_rc) {}
            return null;
          }
          chunks.push(value);
          if (total > 0 && typeof onProgress === 'function') {
            const pct = Math.min(99, Math.max(0, Math.round((received / total) * 100)));
            if (pct !== lastPct) {
              lastPct = pct;
              onProgress(pct, received, total);
            }
          }
        }
      }
      const mime = (resp.headers && resp.headers.get ? resp.headers.get('content-type') : '') || 'audio/mpeg';
      const blob = new Blob(chunks, { type: mime });
      if (typeof onProgress === 'function') onProgress(100, blob.size, total || blob.size);
      return blob;
    }

    async function prebufferUrl(url, onProgress) {
      if (!isCacheableHttpAudio(url)) return null;
      if (String(url).startsWith('/api/media-proxy') && window.__RP_MEDIA_PROXY_AVAILABLE__ === false) return null;
      if (blobUrlMap.has(url)) {
        const hitUrl = blobUrlMap.get(url);
        blobUrlMap.delete(url);
        blobUrlMap.set(url, hitUrl);
        if (typeof onProgress === 'function') onProgress(100, 0, 0);
        return hitUrl;
      }
      if (inFlightMap.has(url)) return inFlightMap.get(url);

      const job = (async () => {
        const prebufCtrl = new AbortController();
        const prebufTimer = setTimeout(() => { try { prebufCtrl.abort(); } catch (_a) {} }, 45000);
        try {
          const isSameOriginProxy = String(url).startsWith('/api/media-proxy');
          const fetchOpts = isSameOriginProxy
            ? { credentials: 'same-origin', signal: prebufCtrl.signal }
            : { mode: 'cors', signal: prebufCtrl.signal };
          let blob = null;
          if (typeof caches !== 'undefined' && caches && typeof caches.open === 'function') {
            const cache = await caches.open(CACHE_NAME);
            const cachedResp = await cache.match(url);
            if (cachedResp) {
              blob = await cachedResp.blob();
              if (blob.size > MAX_PREBUFFER_BYTES) {
                cache.delete(url).catch(() => {});
                blob = null;
              } else if (typeof onProgress === 'function') {
                onProgress(100, blob.size, blob.size);
              }
            } else {
              const fetched = await fetch(url, fetchOpts);
              if (fetched && fetched.ok) {
                blob = await readResponseWithProgress(fetched, onProgress);
                if (blob && blob.size > 0 && blob.size <= MAX_PREBUFFER_BYTES && typeof Response === 'function') {
                  const cachedCopy = new Response(blob, {
                    headers: { 'content-type': blob.type || 'audio/mpeg' },
                  });
                  cache.put(url, cachedCopy).catch(() => {});
                }
              }
            }
          } else {
            const fetched = await fetch(url, fetchOpts);
            if (fetched && fetched.ok) {
              blob = await readResponseWithProgress(fetched, onProgress);
            }
          }
          if (blob && blob.size > 0) {
            const objUrl = URL.createObjectURL(blob);
            setBoundedBlobUrl(url, objUrl);
            return objUrl;
          }
        } catch (_e) {
          // Cross-origin audio without CORS headers falls back to the single visible <audio> element
          // (never create a duplicate hidden probe element that double-downloads mobile data!)
        } finally {
          clearTimeout(prebufTimer);
          inFlightMap.delete(url);
        }
        return null;
      })();

      inFlightMap.set(url, job);
      return job;
    }

    function resolveTrackStreamUrl(trUrl) {
      const raw = String(trUrl || '').trim();
      if (!raw) return '';
      if (typeof window.classifyAndConvertVoiceMediaUrl === 'function') {
        const info = window.classifyAndConvertVoiceMediaUrl(raw);
        return (info && !info.isYouTube && info.streamUrl) ? info.streamUrl : '';
      }
      return raw;
    }

    return {
      clearBlobUrls,
      CACHE_NAME,
      isLowDataConnection,
      getCachedBlobUrl: (url) => blobUrlMap.get(url) || null,
      prebufferUrl,
      prepareAndPrebuffer: async function (item, activeStreamUrl, trackQueue, trackIndex) {
        const queue = Array.isArray(trackQueue) ? trackQueue : [];
        const activeIdx = Math.max(0, Number(trackIndex || 0));
        const canPrebufferStream = (sUrl) => {
          if (!sUrl || !isCacheableHttpAudio(sUrl)) return false;
          if (String(sUrl).startsWith('/api/media-proxy') && window.__RP_MEDIA_PROXY_AVAILABLE__ === false) return false;
          return true;
        };

        window.__rpTrackPreloadDone = window.__rpTrackPreloadDone || {};
        window.__rpTrackPreloadFallback = window.__rpTrackPreloadFallback || {};

        const probeBlobDurationAndWarm = (idx, origUrl, objUrl, isBlob = true) => new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = setTimeout(finish, isBlob ? 2500 : 4000);
          try {
            const warm = new Audio();
            warm.preload = 'auto';
            warm.src = objUrl;
            const onReadyMeta = () => {
              if (isFinite(warm.duration) && warm.duration > 0.5) {
                if (!Array.isArray(window.__rpMergedTrackRawDurations)) {
                  window.__rpMergedTrackRawDurations = queue.map(() => null);
                }
                window.__rpMergedTrackRawDurations[idx] = warm.duration;
                if (typeof window._syncWordPauseStateToUnifiedWindow === 'function') {
                  try { window._syncWordPauseStateToUnifiedWindow(); } catch (_swErr) {}
                }
                if (typeof window.updateDictationClipDurationDisplay === 'function') {
                  try { window.updateDictationClipDurationDisplay(); } catch (_udErr) {}
                }
              }
              clearTimeout(timer);
              finish();
            };
            warm.addEventListener('loadedmetadata', onReadyMeta, { once: true });
            warm.addEventListener('error', () => { clearTimeout(timer); finish(); }, { once: true });
            try { warm.load(); } catch (_wldErr) {}
            window.__rpPrebufferedTrackMap = window.__rpPrebufferedTrackMap || {};
            window.__rpPrebufferedTrackMap[idx] = { idx, url: origUrl, streamUrl: objUrl, el: warm, isDrive: false, isBlob };
          } catch (_pErr) {
            clearTimeout(timer);
            finish();
          }
        });

        // Single-track fast path
        if (queue.length <= 1) {
          const activeTr = queue[activeIdx] || null;
          const primaryUrl = activeStreamUrl || (activeTr && activeTr.url ? resolveTrackStreamUrl(activeTr.url) : '');
          if (!canPrebufferStream(primaryUrl)) return;

          const alreadyCached = Boolean((activeTr && activeTr._cachedDataUrl) || blobUrlMap.get(primaryUrl));
          const initialAudioEl = document.getElementById('stenoshala-dictation-audio');
          const alreadyPlayable = Boolean(
            initialAudioEl && (initialAudioEl.dataset.useTtsFallback === 'true' || (!initialAudioEl.paused && !initialAudioEl.ended))
          );
          if (!alreadyCached && !alreadyPlayable && !window.__rpYtDictationPlaying) {
            if (typeof window.setDictationAudioLoadingState === 'function') {
              window.setDictationAudioLoadingState(true, 'Loading Audio...', 0);
            }
          }

          const primaryObjUrl = await prebufferUrl(primaryUrl, (pct) => {
            if (activeIdx !== Number(window.activeDictationTrackIndex || 0)) return;
            if (typeof window.setDictationAudioLoadingState === 'function' && !alreadyPlayable) {
              window.setDictationAudioLoadingState(true, pct > 0 ? `Loading Audio (${pct}%)...` : 'Loading Audio...', pct);
            }
          });

          if (primaryObjUrl) {
            if (activeTr) activeTr._cachedDataUrl = primaryObjUrl;
            window.__rpTrackPreloadDone[activeIdx] = true;
            if (activeIdx === Number(window.activeDictationTrackIndex || 0)) {
              const dictAudio = document.getElementById('stenoshala-dictation-audio');
              if (dictAudio && dictAudio.paused && (dictAudio.currentTime || 0) < 0.1 && dictAudio.dataset.rpSessionStarted !== 'true') {
                const prevSeek = dictAudio.dataset.pendingWordRangeSeekSec || '';
                dictAudio.dataset.rpFullyBufferedBlob = 'true';
                dictAudio.src = primaryObjUrl;
                if (prevSeek) dictAudio.dataset.pendingWordRangeSeekSec = prevSeek;
                delete dictAudio.dataset.useTtsFallback;
                try { dictAudio.load(); } catch (_ldErr) {}
              }
              if (typeof window.setDictationAudioLoadingState === 'function') {
                window.setDictationAudioLoadingState(false, 'Audio Ready (Cached)', 100);
              }
            }
          } else {
            window.__rpTrackPreloadFallback[activeIdx] = true;
            const dictAudio = document.getElementById('stenoshala-dictation-audio');
            if (dictAudio && dictAudio.dataset.useTtsFallback !== 'true') {
              if (dictAudio.readyState >= 2 || (dictAudio.duration > 0 && dictAudio.buffered && dictAudio.buffered.length > 0 && dictAudio.buffered.end(dictAudio.buffered.length - 1) >= dictAudio.duration - 1)) {
                if (typeof window.setDictationAudioLoadingState === 'function') {
                  window.setDictationAudioLoadingState(false, 'Audio Ready', 100);
                }
              }
            }
          }
          return;
        }

        // Combined multi-track mode: download & probe ALL audio tracks BEFORE unlocking Play
        const totalTracks = queue.length;
        const trackPcts = queue.map(() => 0);
        const sessionTokenAtStart = window.__rpAudioPrepSessionToken || 0;
        const reportAggregateProgress = (currentIdxLabel) => {
          if ((window.__rpAudioPrepSessionToken || 0) !== sessionTokenAtStart) return;
          if (window.__rpDictationUserWantsPlaying || window.__rpYtDictationPlaying) return;
          const sumPct = trackPcts.reduce((a, b) => a + b, 0);
          const avgPct = Math.min(99, Math.max(0, Math.round(sumPct / totalTracks)));
          if (typeof window.setDictationAudioLoadingState === 'function') {
            window.setDictationAudioLoadingState(
              true,
              `Loading Part ${currentIdxLabel}/${totalTracks} (${avgPct}%)...`,
              avgPct
            );
          }
        };

        const downloadableJobs = queue.map((tr, idx) => async () => {
          if (!tr || !tr.url) {
            trackPcts[idx] = 100;
            window.__rpTrackPreloadDone[idx] = true;
            return;
          }
          const rawUrl = String(tr.url).trim();
          const info = typeof window.classifyAndConvertVoiceMediaUrl === 'function'
            ? window.classifyAndConvertVoiceMediaUrl(rawUrl)
            : { isYouTube: /youtube\.com|youtu\.be/i.test(rawUrl), isDrive: false, streamUrl: rawUrl };

          if (info.isYouTube) {
            trackPcts[idx] = 100;
            window.__rpTrackPreloadDone[idx] = true;
            return;
          }
          if (tr._cachedDataUrl) {
            trackPcts[idx] = 100;
            window.__rpTrackPreloadDone[idx] = true;
            if (idx > 0) await probeBlobDurationAndWarm(idx, rawUrl, tr._cachedDataUrl, true);
            return;
          }
          if (info.isDrive) {
            const m = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
            if (m && m[1] && typeof window.apiCall === 'function') {
              reportAggregateProgress(idx + 1);
              try {
                const res = await window.apiCall('getDriveFileBase64', { fileId: m[1] }, true);
                if (res && res.success && res.dataUrl) {
                  tr._cachedDataUrl = res.dataUrl;
                  window.__rpTrackPreloadDone[idx] = true;
                  trackPcts[idx] = 100;
                  if (idx === activeIdx) {
                    const dictAudio = document.getElementById('stenoshala-dictation-audio');
                    if (dictAudio && dictAudio.paused && (dictAudio.currentTime || 0) < 0.1 && dictAudio.dataset.rpSessionStarted !== 'true') {
                      dictAudio.dataset.rpFullyBufferedBlob = 'true';
                      dictAudio.src = res.dataUrl;
                      delete dictAudio.dataset.useTtsFallback;
                      try { dictAudio.load(); } catch (_dLd) {}
                    }
                  } else {
                    await probeBlobDurationAndWarm(idx, rawUrl, res.dataUrl, true);
                  }
                  return;
                }
              } catch (_drErr) {}
            }
            window.__rpTrackPreloadFallback[idx] = true;
            trackPcts[idx] = 100;
            return;
          }

          const sUrl = info.streamUrl || resolveTrackStreamUrl(rawUrl);
          if (!canPrebufferStream(sUrl)) {
            if (sUrl && idx > 0) {
              await probeBlobDurationAndWarm(idx, rawUrl, sUrl, false);
            }
            window.__rpTrackPreloadFallback[idx] = true;
            trackPcts[idx] = 100;
            return;
          }

          const objUrl = await prebufferUrl(sUrl, (pct) => {
            trackPcts[idx] = Math.max(trackPcts[idx], Math.min(100, Number(pct) || 0));
            reportAggregateProgress(idx + 1);
          });

          if ((window.__rpAudioPrepSessionToken || 0) !== sessionTokenAtStart) return;
          if (objUrl) {
            tr._cachedDataUrl = objUrl;
            window.__rpTrackPreloadDone[idx] = true;
            trackPcts[idx] = 100;
            if (idx === activeIdx) {
              const dictAudio = document.getElementById('stenoshala-dictation-audio');
              if (dictAudio && dictAudio.paused && (dictAudio.currentTime || 0) < 0.1 && dictAudio.dataset.rpSessionStarted !== 'true') {
                const prevSeek = dictAudio.dataset.pendingWordRangeSeekSec || '';
                dictAudio.dataset.rpFullyBufferedBlob = 'true';
                dictAudio.src = objUrl;
                if (prevSeek) dictAudio.dataset.pendingWordRangeSeekSec = prevSeek;
                delete dictAudio.dataset.useTtsFallback;
                try { dictAudio.load(); } catch (_ld2Err) {}
              }
            } else {
              await probeBlobDurationAndWarm(idx, rawUrl, objUrl, true);
            }
          } else {
            if (sUrl && idx > 0) {
              await probeBlobDurationAndWarm(idx, rawUrl, sUrl, false);
            }
            window.__rpTrackPreloadFallback[idx] = true;
            trackPcts[idx] = 100;
          }
          reportAggregateProgress(Math.min(totalTracks, idx + 1));
        });

        // Show loading gate immediately before starting downloads
        if (!window.__rpDictationUserWantsPlaying && !window.__rpYtDictationPlaying) {
          reportAggregateProgress(1);
        }
        // Download & duration-probe ALL tracks in parallel so combined audio plays seamlessly without gaps
        await Promise.allSettled(downloadableJobs.map((job) => job()));

        if ((window.__rpAudioPrepSessionToken || 0) !== sessionTokenAtStart) return;
        const activeAudioAfterAll = document.getElementById('stenoshala-dictation-audio');
        // Wait briefly on existing active <audio> metadata (zero extra download) so Track 0 duration is known before showing total time & unlocking Play
        if (activeAudioAfterAll && activeAudioAfterAll.dataset.useTtsFallback !== 'true' && !(isFinite(activeAudioAfterAll.duration) && activeAudioAfterAll.duration > 0.4)) {
          await new Promise((resolve) => {
            let done = false;
            const fin = () => { if (!done) { done = true; resolve(); } };
            const t = setTimeout(fin, 1800);
            activeAudioAfterAll.addEventListener('loadedmetadata', () => { clearTimeout(t); fin(); }, { once: true });
            activeAudioAfterAll.addEventListener('error', () => { clearTimeout(t); fin(); }, { once: true });
          });
          if ((window.__rpAudioPrepSessionToken || 0) !== sessionTokenAtStart) return;
        }
        if (activeAudioAfterAll && isFinite(activeAudioAfterAll.duration) && activeAudioAfterAll.duration > 0.4) {
          if (!Array.isArray(window.__rpMergedTrackRawDurations) || window.__rpMergedTrackRawDurations.length !== queue.length) {
            window.__rpMergedTrackRawDurations = queue.map(() => null);
          }
          window.__rpMergedTrackRawDurations[activeIdx] = activeAudioAfterAll.duration;
        }
        if (typeof window._syncWordPauseStateToUnifiedWindow === 'function') {
          try { window._syncWordPauseStateToUnifiedWindow(); } catch (_swFinErr) {}
        }
        if (typeof window.updateDictationClipDurationDisplay === 'function') {
          try { window.updateDictationClipDurationDisplay(activeAudioAfterAll); } catch (_udFin) {}
        }
        const activeCanUnlock = Boolean(
          !activeAudioAfterAll ||
          activeAudioAfterAll.dataset.useTtsFallback === 'true' ||
          activeAudioAfterAll.dataset.rpFullyBufferedBlob === 'true' ||
          activeAudioAfterAll.readyState >= 4 ||
          (activeAudioAfterAll.readyState >= 2 && window.__rpTrackPreloadFallback[activeIdx]) ||
          window.__rpTrackPreloadFallback[activeIdx] ||
          window.__rpYtDictationPlaying
        );
        if (activeCanUnlock && typeof window.setDictationAudioLoadingState === 'function') {
          window.setDictationAudioLoadingState(false, `All ${totalTracks} Audio Parts Ready`, 100);
        }
        if (typeof window.updateDictationClipDurationDisplay === 'function') {
          try { window.updateDictationClipDurationDisplay(activeAudioAfterAll); } catch (_udFin2) {}
        }
      }
    };
  })();

window.syncExtendedCloudStateToSheets = function () {
    return syncUserCloudStateToBackend({}, true);
  };

window.renderStaticStreamDoneFooter = function (anchorId) {
    const footer = getOrCreateStreamFooterEl(anchorId, anchorId);
    if (!footer) return;
    footer.style.display = 'none';
    footer.innerHTML = '';
  };

window.streamCollectionOneByOne = async function (opts) {
    const {
      streamKey,
      collection,
      extraParams = {},
      anchorId = '',
      labelSingular = 'item',
      fallbackAction = '',
      fallbackParams = {},
      extractFallbackItems = null,
      onMeta = null,
      onBatch = null,
      onRecord = null,
      onDone = null
    } = opts || {};

    const key = String(streamKey || collection || 'default');
    const token = (_activeStreamTokens[key] || 0) + 1;
    _activeStreamTokens[key] = token;

    const footer = anchorId ? getOrCreateStreamFooterEl(anchorId, key) : null;
    const setFooterLoading = (_nextIndex, _loadedCount, _totalHint) => {
      if (!footer || _activeStreamTokens[key] !== token) return;
      footer.style.display = 'flex';
      footer.className = 'rp-stream-status-footer is-loading';
      footer.innerHTML = `
        <span class="rp-stream-status-text">
          <span class="mini-spin" style="display:inline-block; vertical-align:middle; margin-right:6px;"></span>
          Loading...
        </span>
      `;
    };
    const setFooterDone = (_loadedCount) => {
      if (!footer || _activeStreamTokens[key] !== token) return;
      footer.style.display = 'none';
      footer.innerHTML = '';
    };
    const setFooterError = (msg, resumeOffset) => {
      if (!footer || _activeStreamTokens[key] !== token) return;
      footer.style.display = 'flex';
      footer.className = 'rp-stream-status-footer is-error';
      footer.innerHTML = `
        <span class="rp-stream-status-text" style="color:var(--danger);">
          <i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(msg || 'Could not load material.')}
        </span>
        <button type="button" class="btn btn-primary btn-sm rp-stream-retry-btn" style="padding:3px 10px; font-size:11px; min-height:26px;">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button>
      `;
      const btn = footer.querySelector('.rp-stream-retry-btn');
      if (btn) btn.onclick = () => runLoop(resumeOffset);
    };

    let loadedCount = 0;
    let totalHint = 0;
    const maxSafetySteps = 600;
    const chunkSize = 120;

    async function deliverChunk(batchItems, startIdx) {
      if (!batchItems || batchItems.length === 0) return;
      if (_activeStreamTokens[key] !== token) return;
      loadedCount += batchItems.length;
      if (typeof onBatch === 'function') {
        onBatch(batchItems, loadedCount, totalHint);
      } else if (typeof onRecord === 'function') {
        for (let b = 0; b < batchItems.length; b++) {
          if (_activeStreamTokens[key] !== token) return;
          onRecord(batchItems[b], startIdx + b, totalHint);
        }
      }
      setFooterLoading(Math.min(totalHint || loadedCount, loadedCount), loadedCount, totalHint);
      await yieldToMainFrame();
    }

    async function runFallbackDrip() {
      if (!fallbackAction || typeof apiCall !== 'function') {
        setFooterDone(loadedCount);
        if (typeof onDone === 'function') onDone(loadedCount);
        return;
      }
      setFooterLoading(loadedCount + 1, loadedCount, 0);
      const fbRes = await apiCall(fallbackAction, fallbackParams, true, 1, 700);
      if (_activeStreamTokens[key] !== token) return;
      if (!fbRes || !fbRes.success) {
        setFooterError((fbRes && fbRes.message) || 'Network error while loading data.', loadedCount);
        return;
      }
      if (typeof onMeta === 'function') onMeta(fbRes);
      const items = typeof extractFallbackItems === 'function' ? (extractFallbackItems(fbRes) || []) : [];
      totalHint = items.length;
      for (let i = 0; i < items.length; i += chunkSize) {
        if (_activeStreamTokens[key] !== token) return;
        const slice = items.slice(i, i + chunkSize);
        await deliverChunk(slice, i);
      }
      if (_activeStreamTokens[key] !== token) return;
      setFooterDone(loadedCount);
      if (typeof onDone === 'function') onDone(loadedCount);
    }

    async function runLoop(startOffset) {
      let offset = startOffset;
      let steps = 0;
      while (steps < maxSafetySteps) {
        if (_activeStreamTokens[key] !== token) return;
        setFooterLoading(offset + 1, loadedCount, totalHint);
        const res = await apiCall('getStreamRecord', {
          collection,
          offset,
          batchSize: chunkSize,
          ...extraParams
        }, true, 1, 500);
        if (_activeStreamTokens[key] !== token) return;

        if (!res || !res.success) {
          const msg = String((res && res.message) || '');
          if (offset === 0 && fallbackAction && /invalid server action|unknown action|not found/i.test(msg)) {
            await runFallbackDrip();
            return;
          }
          setFooterError(msg || 'Connection interrupted while loading.', offset);
          return;
        }

        if (offset === 0 && typeof onMeta === 'function') onMeta(res);
        if (typeof res.total === 'number') totalHint = res.total;
        else if (typeof res.totalCount === 'number') totalHint = res.totalCount;

        // Support both chunked items[] and legacy single record/item responses
        const batchItems = Array.isArray(res.items)
          ? res.items
          : (res.record ? [res.record] : (res.item ? [res.item] : []));

        if (batchItems.length > 0) {
          await deliverChunk(batchItems, offset);
          if (_activeStreamTokens[key] !== token) return;
        }

        if (!res.hasMore || batchItems.length === 0) {
          setFooterDone(loadedCount);
          if (typeof onDone === 'function') onDone(loadedCount);
          return;
        }
        offset = typeof res.nextOffset === 'number' ? res.nextOffset : (offset + batchItems.length);
        steps++;
      }
      setFooterDone(loadedCount);
      if (typeof onDone === 'function') onDone(loadedCount);
    }

    await runLoop(0);
  };

// Global cross-portal state propagation: whenever any material, rule, live test, or batch is updated,
// immediately clear stale caches and refresh every dependent view across the portal.
if (portalHooks && typeof portalHooks.on === 'function' && !window._rpCrossPortalSyncHookWired) {
  window._rpCrossPortalSyncHookWired = true;
  const CROSS_PORTAL_MUTATION_ACTIONS = new Set([
    'uploadMaterial', 'updateMaterial', 'bulkUpdateMaterials', 'deleteMaterial', 'bulkDeleteMaterials', 'purgeExpiredMaterials',
    'manageSubtab',
    'saveEvaluationRules',
    'saveScheduledLiveTests', 'saveLiveRankAutoConfig', 'dispatchLiveTestAutoReminder',
    'saveInstituteBatches', 'renameInstituteBatch', 'toggleBatchEnrollment', 'saveBatchValidityMap',
    'updateUserBatch', 'bulkUpdateUserBatches', 'bulkPromoteBatchUsers', 'updateUserRoleStatus', 'updateStudentTabPermissions', 'appointBatchMonitor', 'updateMemberAccessScope', 'bulkOnboardStudentsCsv', 'applyEnrollmentValidity', 'lockUserDevices',
    'updateMaintenanceSettings', 'updateBannerSettings', 'updateDashboardCustomBanner', 'updateDateSpecificBanners',
    'saveSettings', 'saveStaffSecuritySettings', 'saveTelegramWebhookConfig', 'saveContentAutoDeletePolicy', 'revokeUnpaidStaffBatches',
    'saveLiveClasses', 'restoreServerTrashItem',
    'saveBook', 'saveBookCoupons', 'deleteBook', 'submitBookOrder', 'updateBookOrderStatus', 'saveBookOrderTracking', 'bulkSaveBookOrderTracking', 'requestBookRefund', 'reviewBookRefund', 'saveBookReview',
    'saveFeeConfig', 'saveFeeInstallmentRecord', 'submitStudentFeePayment', 'verifyFeePayment',
    'submitFeedback', 'adminReplyFeedback',
    'submitOutlineRequest', 'resolveOutlineRequest', 'replyWordOutlineRequest',
    'uploadShorthandPad', 'saveShorthandPadAnnotation', 'reviewShorthandPad', 'deleteShorthandPad',
    'saveBatchGroupMessage', 'replyBatchGroupMessage', 'deleteBatchGroupMessage',
    'updateProfile', 'updateOwnContactBeforeVerify'
  ]);
  const MATERIAL_MUTATION_ACTIONS = new Set([
    'uploadMaterial', 'updateMaterial', 'bulkUpdateMaterials', 'deleteMaterial', 'bulkDeleteMaterials', 'purgeExpiredMaterials',
    'manageSubtab'
  ]);
  const ADMIN_CORE_MUTATION_ACTIONS = new Set([
    'uploadMaterial', 'updateMaterial', 'bulkUpdateMaterials', 'deleteMaterial', 'bulkDeleteMaterials', 'purgeExpiredMaterials',
    'manageSubtab',
    'saveEvaluationRules', 'saveScheduledLiveTests', 'saveLiveRankAutoConfig',
    'saveInstituteBatches', 'renameInstituteBatch', 'toggleBatchEnrollment', 'saveBatchValidityMap',
    'updateUserBatch', 'bulkUpdateUserBatches', 'bulkPromoteBatchUsers', 'updateUserRoleStatus', 'updateStudentTabPermissions', 'appointBatchMonitor', 'updateMemberAccessScope', 'bulkOnboardStudentsCsv', 'applyEnrollmentValidity', 'lockUserDevices',
    'updateMaintenanceSettings', 'updateBannerSettings', 'updateDashboardCustomBanner', 'updateDateSpecificBanners',
    'saveSettings', 'saveStaffSecuritySettings', 'saveTelegramWebhookConfig', 'saveContentAutoDeletePolicy', 'revokeUnpaidStaffBatches',
    'saveFeeConfig', 'saveFeeInstallmentRecord', 'submitStudentFeePayment', 'verifyFeePayment',
    'adminReplyFeedback', 'resolveOutlineRequest', 'replyWordOutlineRequest', 'reviewShorthandPad', 'restoreServerTrashItem'
  ]);
  portalHooks.on('afterApiSuccess', (action) => {
    if (!CROSS_PORTAL_MUTATION_ACTIONS.has(action)) return;
    // Synchronously invalidate all in-memory & persistent caches so no stale snapshot survives or blocks the next load
    try { clearShortReadApiCache(); } catch (_e) {}
    try { localStorage.removeItem(FAST_CACHE_KEY); } catch (_e) {}
    try {
      if (typeof window.resetLoadedMaterialTabsCache === 'function') {
        window.resetLoadedMaterialTabsCache({ clearSwr: MATERIAL_MUTATION_ACTIONS.has(action) });
      }
    } catch (_e) {}
    try {
      if (typeof window.invalidateAdminCachesAndCooldowns === 'function') {
        window.invalidateAdminCachesAndCooldowns(action);
      }
    } catch (_e) {}
    try {
      const ltGrid = document.getElementById('dedicated-livetests-grid');
      if (ltGrid) delete ltGrid.dataset.rpRenderSig;
    } catch (_e) {}
    // Debounce cross-portal refresh so rapid edits coalesce cleanly
    if (window._rpCrossPortalSyncTimer) clearTimeout(window._rpCrossPortalSyncTimer);
    window._rpCrossPortalSyncTimer = setTimeout(() => {
      const curTab = String(portalState.activeTab || '').toLowerCase();
      try { if (curTab === 'dashboard' && typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere(); } catch (_e) {}
      try { if (curTab === 'livetests' && typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab(); } catch (_e) {}
      try { if (curTab === 'cbttest' && typeof renderCbtTestCatalog === 'function' && !window.isCbtExamActive) renderCbtTestCatalog(); } catch (_e) {}
      try { if (curTab === 'pitman' && typeof renderPitmanList === 'function') renderPitmanList(portalState.currentSubtabFilter?.pitman || 'ALL'); } catch (_e) {}
      try { if ((curTab === 'pdf' || curTab === 'audio') && typeof renderMaterialsList === 'function') renderMaterialsList(curTab, portalState.currentSubtabFilter?.[curTab] || 'ALL'); } catch (_e) {}
      try { if (curTab === 'words' && typeof renderWords === 'function') renderWords(); } catch (_e) {}
      try { if (curTab === 'videocourse' && typeof renderVideoCourseView === 'function') renderVideoCourseView(); } catch (_e) {}
      try {
        if (curTab === 'admin' && ADMIN_CORE_MUTATION_ACTIONS.has(action) && !window._isLoadingAdminData && typeof window.loadAdminData === 'function') {
          window.loadAdminData(true, { forceFresh: true });
        }
      } catch (_e) {}
      try { syncPortalDataInBackground(true); } catch (_e) {}
    }, 350);
  });

  // Notify active views whenever a silent background SWR refresh completes so stale values update without manual reload
  portalHooks.on('afterSwrRefresh', (action, _payload, res) => {
    if (!res || !res.success) return;
    try {
      const curTab = String(portalState.activeTab || '').toLowerCase();
      if (action === 'getPublicStats' && typeof window.applyPublicFooterStats === 'function') {
        window.applyPublicFooterStats(res);
      } else if (action === 'getEvaluationRules') {
        const incomingRules = res.rulesMap || res.evaluationRulesMap || res.rules;
        if (incomingRules && typeof incomingRules === 'object' && !Array.isArray(incomingRules)) {
          _syncEvalRulesCaches({ ...(portalState.allEvaluationRules || {}), ...incomingRules });
          if (typeof window.renderTypingRuleQuickPresets === 'function') window.renderTypingRuleQuickPresets();
          if (curTab === 'admin') {
            const curNameEl = document.getElementById('eval-custom-exam-name');
            const editingNow = Boolean(curNameEl && (curNameEl.dataset.editingRuleKey || (curNameEl.dataset.createNewMode === 'true' && String(curNameEl.value || '').trim())));
            if (!editingNow && typeof window.handleEvalCategoryChange === 'function') window.handleEvalCategoryChange();
            if (typeof window.renderAdminEvaluationRulesTable === 'function') window.renderAdminEvaluationRulesTable();
          }
        }
      } else if (action === 'getLiveClasses' && curTab === 'admin' && typeof window.loadAdminLiveClasses === 'function') {
        window._rpAdminLiveClassesLastFetchedAt = Date.now();
      } else if (action === 'getBooks' && curTab === 'books' && typeof window.renderBookStoreView === 'function') {
        window.renderBookStoreView();
      } else if (action === 'getHelpContacts' && curTab === 'feedback' && typeof renderHelpAdminContacts === 'function') {
        renderHelpAdminContacts();
      }
    } catch (_swrUiErr) {}
  });
}

export const EXPECTED_BACKEND_SCHEMA_VERSION = '2026.12.26-schema-clean-v4';
let _rpHealthBannerDismissedAt = 0;
let _consecutiveBackendFailures = 0;
let _lastBackendSuccessAtMs = 0;

export function hideBackendHealthRetryBanner() {
  _consecutiveBackendFailures = 0;
  _lastBackendSuccessAtMs = Date.now();
  if (typeof document === 'undefined') return;
  const el = document.getElementById('rp-gas-health-banner');
  if (el) el.style.display = 'none';
}

export function showBackendHealthRetryBanner(reason = 'timeout') {
  if (typeof document === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (Date.now() - _rpHealthBannerDismissedAt < 45000) return;
  let el = document.getElementById('rp-gas-health-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'rp-gas-health-banner';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed; bottom:14px; left:50%; transform:translateX(-50%); z-index:9998; max-width:min(94vw,540px); width:max-content; padding:10px 14px; border-radius:12px; background:#0f172a; color:#f8fafc; box-shadow:0 10px 28px rgba(15,23,42,0.32); display:flex; flex-wrap:wrap; align-items:center; gap:10px; font-size:12.5px; font-weight:600; border:1px solid rgba(251,191,36,0.45);';
    el.innerHTML = `
      <span id="rp-gas-health-banner-text"></span>
      <button type="button" id="rp-gas-health-retry-btn" style="padding:4px 10px; border-radius:8px; border:none; background:#f59e0b; color:#0f172a; font-weight:800; font-size:11.5px; cursor:pointer;">Retry Sync</button>
      <button type="button" id="rp-gas-health-dismiss-btn" aria-label="Dismiss" style="padding:2px 6px; border:none; background:transparent; color:#cbd5e1; font-size:15px; cursor:pointer; line-height:1;">&times;</button>
    `;
    document.body.appendChild(el);
    el.querySelector('#rp-gas-health-retry-btn')?.addEventListener('click', () => {
      el.style.display = 'none';
      _rpHealthBannerDismissedAt = 0;
      if (typeof syncPortalDataInBackground === 'function') syncPortalDataInBackground(true);
    });
    el.querySelector('#rp-gas-health-dismiss-btn')?.addEventListener('click', () => {
      el.style.display = 'none';
      _rpHealthBannerDismissedAt = Date.now();
    });
  }
  const msgEl = el.querySelector('#rp-gas-health-banner-text');
  if (msgEl) {
    msgEl.textContent = reason === 'timeout'
      ? 'Cloud backend is waking up or slow — showing cached data.'
      : 'Temporary rate limit or network pause — showing cached data.';
  }
  el.style.display = 'flex';
}

const STATIC_SESSION_RENEW_WARN_MS = 23 * 60 * 60 * 1000;
let _rpRenewBannerDismissedAt = 0;

export function hideStaticSessionRenewalBanner() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('rp-session-renew-banner');
  if (el) el.style.display = 'none';
}

export function checkStaticSessionRenewalReminder(forceShow = false) {
  if (typeof document === 'undefined' || !portalState.currentUser || !portalState.currentUser.userId) {
    hideStaticSessionRenewalBanner();
    return false;
  }
  const isStatic = typeof isKnownStaticHost === 'function' && isKnownStaticHost();
  if (!isStatic && !forceShow) return false;
  let loginTs = Number(window._lastSuccessfulLoginAt || 0);
  if (!loginTs) {
    try {
      loginTs = Number(localStorage.getItem('rp_static_login_ts_v1') || sessionStorage.getItem('rp_static_login_ts_v1') || 0);
      if (loginTs && !localStorage.getItem('rp_static_login_ts_v1')) {
        localStorage.setItem('rp_static_login_ts_v1', String(loginTs));
      }
    } catch (_e) {}
  }
  if (!forceShow && (!loginTs || (Date.now() - loginTs) < STATIC_SESSION_RENEW_WARN_MS)) {
    return false;
  }
  if (!forceShow && (Date.now() - _rpRenewBannerDismissedAt) < 15 * 60 * 1000) {
    return false;
  }
  let el = document.getElementById('rp-session-renew-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'rp-session-renew-banner';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed; top:12px; left:50%; transform:translateX(-50%); z-index:9999; max-width:min(94vw,560px); width:max-content; padding:9px 14px; border-radius:12px; background:#0f172a; color:#f8fafc; box-shadow:0 10px 28px rgba(15,23,42,0.34); display:flex; flex-wrap:wrap; align-items:center; gap:9px; font-size:12px; font-weight:600; border:1px solid rgba(56,189,248,0.5);';
    el.innerHTML = `
      <span><i class="fa-solid fa-clock-rotate-left" style="color:#38bdf8;"></i> Session has been open ~24h — verify now to prevent interruption.</span>
      <button type="button" id="rp-session-renew-verify-btn" style="padding:4px 10px; border-radius:7px; border:none; background:#38bdf8; color:#0f172a; font-weight:800; font-size:11px; cursor:pointer;">Verify Now</button>
      <button type="button" id="rp-session-renew-signin-btn" style="padding:4px 10px; border-radius:7px; border:1px solid rgba(248,250,252,0.3); background:transparent; color:#f8fafc; font-weight:700; font-size:11px; cursor:pointer;">Sign In Again</button>
      <button type="button" id="rp-session-renew-dismiss-btn" aria-label="Dismiss" style="padding:2px 6px; border:none; background:transparent; color:#cbd5e1; font-size:15px; cursor:pointer; line-height:1;">&times;</button>
    `;
    document.body.appendChild(el);
    el.querySelector('#rp-session-renew-verify-btn')?.addEventListener('click', async () => {
      try {
        const verified = await verifyUserSession(true);
        if (verified === true && portalState.currentUser && portalState.currentUser.userId) {
          const tsNow = String(Date.now());
          try { localStorage.setItem('rp_static_login_ts_v1', tsNow); } catch (_lsE) {}
          try { sessionStorage.removeItem('rp_static_login_ts_v1'); } catch (_ssE) {}
          window._lastSuccessfulLoginAt = Date.now();
          hideStaticSessionRenewalBanner();
          if (typeof showToast === 'function') showToast('✅ Session verified and still active.');
        } else if (portalState.currentUser && portalState.currentUser.userId) {
          if (typeof showToast === 'function') showToast('⚠️ Could not verify session right now. Please try again or sign in again.', true);
        }
      } catch (_vErr) {
        if (typeof showToast === 'function') showToast('⚠️ Could not verify session right now. Check your connection and retry.', true);
      }
    });
    el.querySelector('#rp-session-renew-signin-btn')?.addEventListener('click', () => {
      hideStaticSessionRenewalBanner();
      forceSingleDeviceLogout('Please sign in again to start a fresh 24-hour session.', false, false);
    });
    el.querySelector('#rp-session-renew-dismiss-btn')?.addEventListener('click', () => {
      el.style.display = 'none';
      _rpRenewBannerDismissedAt = Date.now();
    });
  }
  el.style.display = 'flex';
  return true;
}

if (typeof window !== 'undefined') {
  window.EXPECTED_BACKEND_SCHEMA_VERSION = EXPECTED_BACKEND_SCHEMA_VERSION;
  window.showBackendHealthRetryBanner = showBackendHealthRetryBanner;
  window.hideBackendHealthRetryBanner = hideBackendHealthRetryBanner;
  window.checkStaticSessionRenewalReminder = checkStaticSessionRenewalReminder;
  window.hideStaticSessionRenewalBanner = hideStaticSessionRenewalBanner;
}
