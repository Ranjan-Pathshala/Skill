// @ts-nocheck
/**
 * RP Skill Portal — Typing Test Wizard, Active Exam Engine, Comparison & Diagnostics
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { buildComparisonHeatmapHtml, countMasterPassageStrokes, countMasterPassageWords, createInlineDataLoadStatusEl, getThumbnailUrl, getWatermarkText, renderDailyPracticeGoalUI, renderDashboardUI, streamRenderCardsToContainer, updateTypingWizardStepPills } from './dashboardAndProfile.js';
import { DEFAULT_LOGO_URL, HISTORY_PER_PAGE, acquireMaterialOpenLock, apiCall, filterRecordsForCurrentUser, getEvaluationRulesForTab, isMaterialPayloadHydrated, isMaterialPublishedAndVisible, isMaterialTypeMatch, logPortalAction, mergeMaterialsByType, releaseMaterialOpenLock, renderGlobalWatermark, resolveOrHydrateMaterialRecord, saveFastPortalCache, showToast } from './apiAndCore.js';
import { escapeHtml, formatHumanReadableDate, formatLocalDate, getLocalDateString, rpSanitizeUrl } from '../utils/formatting.ts';
import { escapeJsSingleQuoteArg } from '../utils/htmlSafe.ts';
import { isActionBlockedByUnverifiedEmail, navigateTo, sortMaterialsLatestFirst } from './authAndNavigation.js';
import { configureActiveTestModalChrome, getActiveEvaluationRules, getScheduledLiveTestsList, openPdfModal, stopExamHallSynth, triggerRuleReadingTimeBeforeTest } from './mediaAndDictation.js';
import { checkAndTriggerHighScoreNotification, getEffectiveAdminRawPermissionsString, pushAdminRealtimeNotification, userHasBatchAssigned } from './adminPanel.js';
import { applySavedRuleToEphemeralModal, purgeFakeInjectedRules, resetEphemeralRuleModalDefaults } from './videoAndTutor.js';
import { buildCompleteRuleDetailsGridHtml } from './cbtArena.js';
import { buildDirectNativeDownloadUrl, buildDriveImageCdnUrl, buildProtectedMediaProxyUrl, extractGoogleDriveFileId, isGoogleDriveOrDocsUrl, unwrapProxyAndNormalizeDownloadUrl } from '../utils/mediaProxy.ts';
import { canAdminViewMaterialScope, evaluateTestReattemptPermission, getRestrictedAdminBatchScope, getSpecialCourseLabel, isBatchAllowedForRestrictedAdmin, isMaterialModuleAllowedForUser, isMemberAllowedForMaterialBatch, normalizeBatchList, resolveAttachedPdfDownloadPermission, resolveMaterialRoleDownloadPermission } from '../utils/permissions.ts';
import { IRREGULAR_VERB_MAP, areHomophones, buildEvaluationTokens, computeStenoAlignmentDpAsync, computeStenoAlignmentDpFlat, computeTypingLookaheadBound, extractTokenPunctuation, findOptimalReachedRefCount, formatVerbFormsV1ToV5Label, getPunctRuleModeLabel, getVerbRoot, hasExplicitTypingWordLimit, isAudioOrPitmanEquivalenceEnabled, isSingularPluralPairFast, isSpellingMistake, isStrictAudioDictationReport, isVerbFormPair, normalizePunctRuleMode, resolveMasterPassageEvaluationPolicy, stripAllTokenPunctuation, stripTokenEdgePunctuation } from '../utils/evaluationEngine.ts';
import { cleanPdfAsciiText, computeTypingHighlightSegments, hasUnsupportedPdfScript, shouldFetchHistoryDetail, shouldRecordProctoringViolation, shouldTryDirectCorsBeforeGasRelay } from '../utils/performanceHelpers.ts';
import { ensurePdfLib } from '../utils/lazyScripts.ts';
import { computeBatchAndAllIndiaPercentile, computeSkillTypingMinGrossStrokes, computeTopMistakeAndAccuracySummary, computeWordsQuickJumpIntervals, extractPureDurationLabel, formatCleanSubmissionTimestamp, formatSingleSubmissionDateTime, formatTypingPassageOptionLabel, formatTypingWizardDateLabel, normalizeUniversalSourceUrl, reconcileScorecardErrors, stripRedundantWeakSourcePrefix } from '../utils/enterpriseHelpers.ts';
import { aggregateMinuteTelemetryCheckpoints, computeCompletionRateSummary, computeDualTimeSpeedSummary, formatCleanDurationLabel } from '../utils/portalStats.ts';
import { hasPdfMagic, stampTopWatermarkOnImageBytes, stampTopWatermarkOnPdfBytes } from '../utils/pdfWatermark.ts';
import { createSmoothSubmissionProgressController } from '../utils/submissionProgress.ts';
import { getCachedMaterialBytes, putCachedMaterialBytes } from '../utils/materialCache.ts';
import { HINDI_SELFCHECK_SAMPLES, applyTypingExamDisciplineOverrides, checkHindiFontGlyphReadiness, computeKdphAndDestTarget, normalizeHindiLayoutCheckMode } from '../utils/examDiagnostics2026.ts';
import { getHindiLayoutSummary, normalizeHindiKeyboardLayout, remapHindiKey } from '../utils/hindiKeyboardRemapper.ts';
import { computeSscMistakeBreakdown } from '../utils/sscMistakeBreakdown.ts';
import { computeScorecardPreviousDelta, formatSignedDelta } from '../utils/scorecardDelta.ts';
import { buildDynamicEvalRulePresets, normalizeScorecardDrillWords } from '../utils/uxEnhancements.ts';
import { buildEvalRuleComparisonRows, computeWeakKeyHeatmap } from '../utils/featurePack2026.ts';
import {
  WARMUP_SPRINT_TEXTS,
  computePassagePersonalBest,
  computeWarmupSprintStats,
  findSimilarDictionaryWords,
} from '../utils/featurePack2026B.ts';
import { evaluateExamQualification } from '../utils/scorecardQualification.ts';

const openTranscribeExamSelector = (...args) => (typeof window.openTranscribeExamSelector === 'function' ? window.openTranscribeExamSelector(...args) : undefined);
const enterImmersiveFullscreenLock = (...args) => (typeof window.enterImmersiveFullscreenLock === 'function' ? window.enterImmersiveFullscreenLock(...args) : undefined);
const exitImmersiveFullscreenLock = (...args) => (typeof window.exitImmersiveFullscreenLock === 'function' ? window.exitImmersiveFullscreenLock(...args) : undefined);

const TEST_TRANSCRIPT_CACHE_KEY = 'rp_test_transcript_cache_v1';

const cleanCachedTranscriptValue = (v) => {
  const s = String(v ?? '').trim();
  if (!s || s === '-' || s === 'N/A' || s === 'undefined' || s === 'null') return '';
  return s;
};

function buildHistoryRecordSignatureKeys(rec) {
  if (!rec || typeof rec !== 'object') return [];
  const keys = [];
  const hid = cleanCachedTranscriptValue(rec.HistoryID || rec.historyId || rec.TestID || rec.testId);
  if (hid) keys.push(`id:${hid}`);
  const uid = String(rec.UserID || rec.userId || '').trim().toLowerCase();
  const exam = String(rec.ExamName || rec.examName || '').trim().toLowerCase();
  const dRaw = String(rec.Date || rec.date || rec.TypingDate || rec.typingDate || '').trim();
  const datePart = (typeof formatLocalDate === 'function' ? formatLocalDate(dRaw) : dRaw).trim().toLowerCase();
  const subTime = String(rec.submissionTime || rec.SubmissionTime || rec.TimeUsed || rec.timeUsed || '').trim().toLowerCase();
  const marks = String(rec.MarksObtained ?? rec.marksObtained ?? '');
  const typedW = String(rec.TotalTypedWords ?? rec.totalTypedWords ?? '');
  if (exam && datePart && subTime) keys.push(`sig1:${uid}|${exam}|${datePart}|${subTime}`);
  if (exam && datePart) keys.push(`sig2:${uid}|${exam}|${datePart}|${marks}|${typedW}`);
  if (exam && dRaw) keys.push(`sig3:${uid}|${exam}|${dRaw.slice(0, 10)}|${marks}`);
  return keys;
}

let _transcriptCacheMem = null;
let _transcriptCacheFlushTimer = null;

function _getTranscriptCacheObject() {
  if (_transcriptCacheMem && typeof _transcriptCacheMem === 'object') return _transcriptCacheMem;
  try {
    const parsed = JSON.parse(localStorage.getItem(TEST_TRANSCRIPT_CACHE_KEY) || '{}');
    _transcriptCacheMem = (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_e) {
    _transcriptCacheMem = {};
  }
  return _transcriptCacheMem;
}

function _flushTranscriptCacheToStorage(cache) {
  try {
    const allKeys = Object.keys(cache);
    if (allKeys.length > 120) {
      allKeys
        .sort((a, b) => (cache[a]?.savedAt || 0) - (cache[b]?.savedAt || 0))
        .slice(0, allKeys.length - 120)
        .forEach((k) => delete cache[k]);
    }
    const serialized = JSON.stringify(cache);
    if (serialized.length > 650000) {
      // Keep most recent 40 entries compact so localStorage never stalls or hits quota
      const keysByAge = Object.keys(cache).sort((a, b) => (cache[b]?.savedAt || 0) - (cache[a]?.savedAt || 0));
      keysByAge.slice(40).forEach((k) => delete cache[k]);
    }
    try {
      localStorage.setItem(TEST_TRANSCRIPT_CACHE_KEY, JSON.stringify(cache));
    } catch (_quotaErr) {
      Object.keys(cache).forEach((k) => {
        if (cache[k] && typeof cache[k].shorthandPadUrl === 'string' && cache[k].shorthandPadUrl.startsWith('data:')) {
          cache[k].shorthandPadUrl = '';
        }
      });
      localStorage.setItem(TEST_TRANSCRIPT_CACHE_KEY, JSON.stringify(cache));
    }
  } catch (_e) {}
}

function _scheduleTranscriptCacheFlush() {
  if (_transcriptCacheFlushTimer) clearTimeout(_transcriptCacheFlushTimer);
  _transcriptCacheFlushTimer = setTimeout(() => {
    _transcriptCacheFlushTimer = null;
    if (_transcriptCacheMem) _flushTranscriptCacheToStorage(_transcriptCacheMem);
  }, 450);
}

function _upsertTranscriptCacheEntry(cache, rec) {
  if (!rec || typeof rec !== 'object') return false;
  const refText = cleanCachedTranscriptValue(rec.ReferenceText ?? rec.referenceText ?? rec.OriginalText ?? rec.originalText);
  const userText = cleanCachedTranscriptValue(rec.UserTranscription ?? rec.userTranscription ?? rec.TypedText ?? rec.typedText);
  const padUrl = cleanCachedTranscriptValue(rec.shorthandPadUrl ?? rec.ShorthandPadUrl ?? rec.padImageUrl ?? rec.PhotoUrl ?? rec.photoUrl);
  const hasCbtReview = Array.isArray(rec.cbtQuestionsReview) && rec.cbtQuestionsReview.length > 0;
  if (!refText && !userText && !padUrl && !hasCbtReview) return false;
  const keys = buildHistoryRecordSignatureKeys(rec);
  if (keys.length === 0) return false;

  const safePadForCache = padUrl && !padUrl.startsWith('data:') ? padUrl : (padUrl && padUrl.length <= 180000 ? padUrl : '');
  const trimmedRef = refText.slice(0, 44000);
  const trimmedUser = userText.slice(0, 44000);
  const existingFirst = cache[keys[0]];
  if (
    existingFirst &&
    existingFirst.referenceText === trimmedRef &&
    existingFirst.userTranscription === trimmedUser &&
    existingFirst.shorthandPadUrl === safePadForCache &&
    !hasCbtReview
  ) {
    return false;
  }
  const entry = {
    historyId: cleanCachedTranscriptValue(rec.HistoryID || rec.historyId || rec.TestID || rec.testId),
    referenceText: trimmedRef,
    userTranscription: trimmedUser,
    passageTitle: cleanCachedTranscriptValue(rec.PassageTitle || rec.passageTitle),
    examName: cleanCachedTranscriptValue(rec.ExamName || rec.examName),
    shorthandPadUrl: safePadForCache,
    shorthandPadId: cleanCachedTranscriptValue(rec.shorthandPadId || rec.ShorthandPadId),
    audioUrl: cleanCachedTranscriptValue(rec.audioUrl || rec.AudioUrl),
    tabType: cleanCachedTranscriptValue(rec.tabType || rec.TabType || (rec.evaluationRules && rec.evaluationRules.tabType)),
    liveTestCategory: cleanCachedTranscriptValue(rec.liveTestCategory || rec.LiveTestCategory),
    evaluationRules: (rec.evaluationRules && typeof rec.evaluationRules === 'object') ? rec.evaluationRules : null,
    cbtAnalytics: (rec.cbtAnalytics && typeof rec.cbtAnalytics === 'object') ? rec.cbtAnalytics : null,
    cbtQuestionsReview: hasCbtReview ? rec.cbtQuestionsReview.slice(0, 220) : null,
    savedAt: Date.now()
  };
  keys.forEach((k) => {
    cache[k] = entry;
  });
  return true;
}

export function cacheTestAttemptTranscripts(rec) {
  try {
    const cache = _getTranscriptCacheObject();
    if (_upsertTranscriptCacheEntry(cache, rec)) {
      _flushTranscriptCacheToStorage(cache);
    }
  } catch (e) {}
}
window.cacheTestAttemptTranscripts = cacheTestAttemptTranscripts;

function _applyTranscriptCacheHit(rec, cache) {
  if (!rec || typeof rec !== 'object' || !cache) return rec;
  const existingRef = cleanCachedTranscriptValue(rec.ReferenceText ?? rec.referenceText ?? rec.OriginalText ?? rec.originalText);
  const existingUser = cleanCachedTranscriptValue(rec.UserTranscription ?? rec.userTranscription ?? rec.TypedText ?? rec.typedText);
  const existingPad = cleanCachedTranscriptValue(rec.shorthandPadUrl ?? rec.ShorthandPadUrl ?? rec.padImageUrl ?? rec.PhotoUrl);
  const keys = buildHistoryRecordSignatureKeys(rec);
  for (let i = 0; i < keys.length; i++) {
    const hit = cache[keys[i]];
    if (hit) {
      if (!existingRef && hit.referenceText) {
        rec.ReferenceText = hit.referenceText;
        rec.referenceText = hit.referenceText;
      }
      if (!existingUser && hit.userTranscription) {
        rec.UserTranscription = hit.userTranscription;
        rec.userTranscription = hit.userTranscription;
      }
      if (!existingPad && hit.shorthandPadUrl) {
        rec.shorthandPadUrl = hit.shorthandPadUrl;
        rec.ShorthandPadUrl = hit.shorthandPadUrl;
      }
      if (!rec.shorthandPadId && hit.shorthandPadId) {
        rec.shorthandPadId = hit.shorthandPadId;
      }
      if (!rec.audioUrl && !rec.AudioUrl && hit.audioUrl) {
        rec.audioUrl = hit.audioUrl;
        rec.AudioUrl = hit.audioUrl;
      }
      if (!rec.tabType && !rec.TabType && hit.tabType) {
        rec.tabType = hit.tabType;
        rec.TabType = hit.tabType;
      }
      if (!rec.liveTestCategory && !rec.LiveTestCategory && hit.liveTestCategory) {
        rec.liveTestCategory = hit.liveTestCategory;
        rec.LiveTestCategory = hit.liveTestCategory;
      }
      if (!rec.evaluationRules && hit.evaluationRules && typeof hit.evaluationRules === 'object') {
        rec.evaluationRules = hit.evaluationRules;
      }
      if (!rec.cbtAnalytics && hit.cbtAnalytics && typeof hit.cbtAnalytics === 'object') {
        rec.cbtAnalytics = hit.cbtAnalytics;
      }
      if ((!Array.isArray(rec.cbtQuestionsReview) || rec.cbtQuestionsReview.length === 0) && Array.isArray(hit.cbtQuestionsReview) && hit.cbtQuestionsReview.length > 0) {
        rec.cbtQuestionsReview = hit.cbtQuestionsReview;
      }
      if (!rec.HistoryID && !rec.historyId && hit.historyId) {
        rec.HistoryID = hit.historyId;
        rec.historyId = hit.historyId;
      }
      if ((!rec.PassageTitle || rec.PassageTitle === '-') && (!rec.passageTitle || rec.passageTitle === '-') && hit.passageTitle && hit.passageTitle !== '-') {
        rec.PassageTitle = hit.passageTitle;
        rec.passageTitle = hit.passageTitle;
      }
      break;
    }
  }
  return rec;
}

export function hydrateRecordFromTranscriptCache(rec) {
  if (!rec || typeof rec !== 'object') return rec;
  try {
    const cache = _getTranscriptCacheObject();
    return _applyTranscriptCacheHit(rec, cache);
  } catch (e) {}
  return rec;
}

export function mergeHistoryTranscriptsPreservingCache(incomingList, existingList = []) {
  const existingByKey = new Map();
  (Array.isArray(existingList) ? existingList : []).forEach((oldRec) => {
    if (!oldRec || typeof oldRec !== 'object') return;
    buildHistoryRecordSignatureKeys(oldRec).forEach((k) => {
      if (!existingByKey.has(k)) existingByKey.set(k, oldRec);
    });
  });

  // Read transcript cache ONCE for the entire batch and defer a single write if anything changed (prevents O(N^2) localStorage freeze)
  const cache = _getTranscriptCacheObject();
  let cacheMutated = false;

  const merged = (Array.isArray(incomingList) ? incomingList : []).map((rawRec) => {
    if (!rawRec || typeof rawRec !== 'object') return rawRec;
    const rec = { ...rawRec };
    const keys = buildHistoryRecordSignatureKeys(rec);
    let old = null;
    for (let i = 0; i < keys.length; i++) {
      if (existingByKey.has(keys[i])) {
        old = existingByKey.get(keys[i]);
        break;
      }
    }
    if (old) {
      const inRef = cleanCachedTranscriptValue(rec.ReferenceText ?? rec.referenceText);
      const inUser = cleanCachedTranscriptValue(rec.UserTranscription ?? rec.userTranscription);
      const oldRef = cleanCachedTranscriptValue(old.ReferenceText ?? old.referenceText);
      const oldUser = cleanCachedTranscriptValue(old.UserTranscription ?? old.userTranscription);
      if (!inRef && oldRef) { rec.ReferenceText = oldRef; rec.referenceText = oldRef; }
      if (!inUser && oldUser) { rec.UserTranscription = oldUser; rec.userTranscription = oldUser; }
      const oldPassage = cleanCachedTranscriptValue(old.PassageTitle ?? old.passageTitle);
      if ((!rec.PassageTitle || rec.PassageTitle === '-') && (!rec.passageTitle || rec.passageTitle === '-') && oldPassage) {
        rec.PassageTitle = oldPassage; rec.passageTitle = oldPassage;
      }
      if (!rec.HistoryID && !rec.historyId && (old.HistoryID || old.historyId)) {
        rec.HistoryID = old.HistoryID || old.historyId; rec.historyId = rec.HistoryID;
      }
      const oldPad = cleanCachedTranscriptValue(old.shorthandPadUrl ?? old.ShorthandPadUrl ?? old.padImageUrl ?? old.PhotoUrl);
      if (!cleanCachedTranscriptValue(rec.shorthandPadUrl ?? rec.ShorthandPadUrl) && oldPad) {
        rec.shorthandPadUrl = oldPad; rec.ShorthandPadUrl = oldPad;
      }
      if (!rec.evaluationRules && old.evaluationRules) rec.evaluationRules = old.evaluationRules;
      if (!rec.audioUrl && !rec.AudioUrl && (old.audioUrl || old.AudioUrl)) {
        rec.audioUrl = old.audioUrl || old.AudioUrl; rec.AudioUrl = rec.audioUrl;
      }
      if (!rec.tabType && !rec.TabType && (old.tabType || old.TabType)) {
        rec.tabType = old.tabType || old.TabType; rec.TabType = rec.tabType;
      }
      if (!rec.liveTestCategory && !rec.LiveTestCategory && (old.liveTestCategory || old.LiveTestCategory)) {
        rec.liveTestCategory = old.liveTestCategory || old.LiveTestCategory; rec.LiveTestCategory = rec.liveTestCategory;
      }
      if (!rec.cbtAnalytics && old.cbtAnalytics) rec.cbtAnalytics = old.cbtAnalytics;
      if ((!Array.isArray(rec.cbtQuestionsReview) || rec.cbtQuestionsReview.length === 0) && Array.isArray(old.cbtQuestionsReview) && old.cbtQuestionsReview.length > 0) {
        rec.cbtQuestionsReview = old.cbtQuestionsReview;
      }
    }
    _applyTranscriptCacheHit(rec, cache);
    if (cleanCachedTranscriptValue(rec.ReferenceText ?? rec.referenceText) || cleanCachedTranscriptValue(rec.UserTranscription ?? rec.userTranscription)) {
      if (_upsertTranscriptCacheEntry(cache, rec)) cacheMutated = true;
    }
    return rec;
  });

  if (cacheMutated) _scheduleTranscriptCacheFlush();
  return merged;
}

function _syncTypingMediumQuickPills(selectedMedium = '') {
      const selLow = String(selectedMedium || '').toLowerCase().trim();
      document.querySelectorAll('#typing-medium-quick-pills button[data-medium]').forEach((btn) => {
        const isMatch = selLow && String(btn.dataset.medium || '').toLowerCase() === selLow;
        btn.classList.toggle('btn-primary', Boolean(isMatch));
        btn.classList.toggle('btn-secondary', !isMatch);
      });
    }

function _setTypingWizardCentreBadge(stepOrText, isReady = false) {
      const badge = document.getElementById('typing-centre-available-badge');
      if (!badge) return;
      if (isReady) {
        badge.style.background = 'rgba(16,185,129,0.12)';
        badge.style.color = '#059669';
        badge.style.borderColor = 'rgba(16,185,129,0.28)';
        badge.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${escapeHtml(stepOrText)}`;
      } else {
        badge.style.background = 'rgba(37,99,235,0.1)';
        badge.style.color = 'var(--primary)';
        badge.style.borderColor = 'rgba(37,99,235,0.24)';
        badge.innerHTML = `<i class="fa-solid fa-list-check"></i> ${escapeHtml(stepOrText)}`;
      }
    }

export function selectTypingMediumQuick(medium) {
      const mediumSelect = document.getElementById('typing-select-medium');
      if (mediumSelect) {
        mediumSelect.value = medium;
      }
      onTypingMediumSelected();
    }
window.selectTypingMediumQuick = selectTypingMediumQuick;

export function filterTypingWizardPassagesDropdown() {
      const searchEl = document.getElementById('typing-passage-quick-search');
      const query = searchEl ? searchEl.value.toLowerCase().trim() : '';
      const passageSelect = document.getElementById('typing-select-passage');
      const list = Array.isArray(portalState.currentTypingPassagesCache) ? portalState.currentTypingPassagesCache : [];
      let visibleCount = 0;
      if (passageSelect) {
        passageSelect.innerHTML = '<option value="" disabled selected>-- Select Passage Material --</option>';
        list.forEach((item, index) => {
          const titleStr = String(item.Title || '').toLowerCase();
          const diffStr = String(item.Difficulty || 'Medium').toLowerCase();
          if (query && !titleStr.includes(query) && !diffStr.includes(query)) return;
          visibleCount++;
          const opt = document.createElement('option');
          opt.value = index;
          const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
          const passageWordsCount = countMasterPassageWords(item.ContentOrUrl);
          const passageStrokesCount = countMasterPassageStrokes(item.ContentOrUrl);
          const lockPrefix = perms.canView ? '' : `🔒 [Locked: ${perms.requiredRoleLabel}] `;
          opt.innerText = formatTypingPassageOptionLabel(item.Title, passageWordsCount, passageStrokesCount, item.Difficulty || 'Medium', lockPrefix);
          passageSelect.appendChild(opt);
        });
      }
      const countPill = document.getElementById('typing-passage-count-pill');
      if (countPill) {
        countPill.innerText = `${visibleCount} ${visibleCount === 1 ? 'Passage' : 'Passages'}`;
      }
      const legacyStep4Cards = document.getElementById('typing-step-4-passage-cards');
      if (legacyStep4Cards) legacyStep4Cards.remove();
    }

export async function initTypingTestWizard() {
      if (portalState.materialsData.filter(m => isMaterialTypeMatch(m.Type || m.type, 'typingtest')).length === 0) {
        const res = await apiCall('getMaterials', { type: 'typingtest' }, true);
        if (res && res.success) {
          mergeMaterialsByType('typingtest', res.materials, res.subtabs);
        }
      }

      if (typeof window.closeTypingStep2RuleFullscreen === 'function') {
        window.closeTypingStep2RuleFullscreen();
      }
      ['typing-step-2', 'typing-step-3', 'typing-step-4', 'typing-step-5', 'typing-reset-wizard-btn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const previewBox = document.getElementById('typing-passage-preview-box');
      if (previewBox) previewBox.style.display = 'none';
      const hindiBar = document.getElementById('typing-centre-hindi-keymap-bar');
      if (hindiBar) hindiBar.style.display = 'none';

      const mediumSelect = document.getElementById('typing-select-medium');
      if (mediumSelect) mediumSelect.selectedIndex = 0;
      _syncTypingMediumQuickPills('');
      const searchEl = document.getElementById('typing-passage-quick-search');
      if (searchEl) searchEl.value = '';
      const countPill = document.getElementById('typing-passage-count-pill');
      if (countPill) countPill.innerText = '0 Passages';
      const dateLbl = document.getElementById('typing-date-picker-label');
      if (dateLbl) {
        dateLbl.innerHTML = `<i class="fa-regular fa-calendar" style="color: var(--primary); margin-right: 6px;"></i> Choose Date from Calendar...`;
      }

      portalState.selectedTypingMedium = null;
      portalState.selectedTypingExam = null;
      portalState.selectedTypingDate = null;
      portalState.selectedTypingPassage = null;
      renderTypingRuleQuickPresets();
      _setTypingWizardCentreBadge('Step 1 of 5', false);
      updateTypingWizardStepPills(1);
    }

export function renderTypingRuleQuickPresets() {
      const wrap = document.getElementById('typing-rule-quick-presets-wrap');
      const box = document.getElementById('typing-rule-quick-presets');
      if (!wrap || !box) return;
      const presets = buildDynamicEvalRulePresets(portalState.allEvaluationRules, 8);
      if (!presets.length) {
        wrap.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      wrap.style.display = 'block';
      box.innerHTML = presets.map((p) => {
        const safeName = escapeHtml(p.displayName);
        const safeSum = escapeHtml(p.summary);
        const argName = escapeJsSingleQuoteArg(p.displayName);
        const argMed = escapeJsSingleQuoteArg(p.medium);
        return `<button type="button" class="btn btn-secondary btn-sm" style="padding:5px 10px; font-size:11px; font-weight:800; display:inline-flex; flex-direction:column; align-items:flex-start; gap:1px; line-height:1.25; border-color:rgba(37,99,235,0.28);" onclick="window.applyTypingRuleQuickPreset('${argName}', '${argMed}')" title="Use your configured rule: ${safeName} (${safeSum})">
          <span style="color:var(--secondary);">${safeName}</span>
          <span style="font-size:10px; font-weight:600; color:var(--text-muted);">${safeSum}</span>
        </button>`;
      }).join('');
    }
window.renderTypingRuleQuickPresets = renderTypingRuleQuickPresets;

export function applyTypingRuleQuickPreset(displayName, medium) {
      const targetName = String(displayName || '').trim();
      if (!targetName) return;
      const targetMed = String(medium || 'English').trim();
      const mediumSelect = document.getElementById('typing-select-medium');
      if (mediumSelect) mediumSelect.value = targetMed;
      onTypingMediumSelected();
      const examSelect = document.getElementById('typing-select-exam');
      if (examSelect) {
        const matchOpt = Array.from(examSelect.options).find(
          (o) => String(o.value || '').trim().toLowerCase() === targetName.toLowerCase(),
        );
        if (matchOpt) {
          examSelect.value = matchOpt.value;
          onTypingExamSelected();
          if (typeof showToast === 'function') {
            showToast(`Loaded your rule: ${matchOpt.value}`, 'success');
          }
        }
      }
    }
window.applyTypingRuleQuickPreset = applyTypingRuleQuickPreset;

export function onTypingMediumSelected() {
      const mediumSelect = document.getElementById('typing-select-medium');
      portalState.selectedTypingMedium = mediumSelect ? mediumSelect.value : '';
      if (!portalState.selectedTypingMedium) return;
      _syncTypingMediumQuickPills(portalState.selectedTypingMedium);

      const hindiBar = document.getElementById('typing-centre-hindi-keymap-bar');
      if (hindiBar) {
        hindiBar.style.display = portalState.selectedTypingMedium.toLowerCase() === 'hindi' ? 'block' : 'none';
      }

      // Only show saved Admin Typing Evaluation Rules; if none exist, show "No evaluation rules available"
      const examSelect = document.getElementById('typing-select-exam');
      const uniqueNamesSet = new Set();

      Object.keys(portalState.allEvaluationRules || {}).forEach(k => {
        if (k === 'default' || k === 'ephemeral_learning_once') return;
        const r = portalState.allEvaluationRules[k] || {};
        if ((r.tabType && r.tabType.toLowerCase() === 'typingtest') || k.startsWith('typingtest_')) {
          const disp = r.examDisplayName || k.replace(/^typingtest_/, '').replace(/_/g, ' ');
          if (disp && disp.toLowerCase() !== 'typingtest') uniqueNamesSet.add(disp.trim());
        }
      });

      const mergedExamNames = Array.from(uniqueNamesSet);
      if (examSelect) {
        if (mergedExamNames.length === 0) {
          const canHydrate = typeof window.ensureEvaluationRulesHydrated === 'function' && !window._rpTypingRulesHydratedOnce;
          if (canHydrate) {
            window._rpTypingRulesHydratedOnce = true;
            examSelect.innerHTML = '<option value="" disabled selected>Loading evaluation rules...</option>';
            window.ensureEvaluationRulesHydrated('').then(() => {
              const hasAnyNow = Object.keys(portalState.allEvaluationRules || {}).length > 0;
              if (!hasAnyNow) {
                window._rpTypingRulesHydratedOnce = false;
              }
              if (typeof window.renderTypingRuleQuickPresets === 'function') {
                window.renderTypingRuleQuickPresets();
              }
              if (portalState.selectedTypingMedium && !portalState.selectedTypingExam) {
                onTypingMediumSelected();
              }
            }).catch(() => {
              window._rpTypingRulesHydratedOnce = false;
              const selNow = document.getElementById('typing-select-exam');
              if (selNow && selNow.options.length <= 1) {
                selNow.innerHTML = '<option value="" disabled selected>No evaluation rules available</option>';
              }
            });
          } else {
            examSelect.innerHTML = '<option value="" disabled selected>No evaluation rules available</option>';
          }
        } else {
          examSelect.innerHTML = '<option value="" disabled selected>-- Select Exam Rule --</option>';
          mergedExamNames.forEach(name => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.innerText = name;
            examSelect.appendChild(opt);
          });
        }
      }

      const tStep2 = document.getElementById('typing-step-2');
      if (tStep2) tStep2.style.display = 'block';
      ['typing-step-3', 'typing-step-4', 'typing-step-5'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const resetBtn = document.getElementById('typing-reset-wizard-btn');
      if (resetBtn) resetBtn.style.display = 'inline-flex';
      _setTypingWizardCentreBadge('Step 2 of 5', false);
      updateTypingWizardStepPills(2);
    
  try { portalHooks.emit('afterTypingMediumSelected'); } catch (_hk) {}
}

let _typingCalYear = new Date().getFullYear();
let _typingCalMonth = new Date().getMonth();

function _getTypingDateUploadCountMap() {
      const selMedium = (portalState.selectedTypingMedium || 'English').toLowerCase();
      const selExam = (portalState.selectedTypingExam || '').trim();
      const todayStr = getLocalDateString();

      const matchingAllDates = (portalState.materialsData || []).filter(m => {
        if ((m.Type || '').toLowerCase() !== 'typingtest') return false;
        if (((m.Medium || 'English').toLowerCase()) !== selMedium) return false;
        const mSub = (m.Subtab || 'General').trim();
        const matchesSubtab = !selExam || mSub === 'ALL' || mSub === '-' || !mSub || mSub === selExam || selExam.includes(mSub) || mSub.toLowerCase().includes('general') || selExam.toLowerCase().includes('general');
        if (!matchesSubtab) return false;
        const d = formatLocalDate(m.ExamDate || m.date || '');
        if (!d || d === '-' || d > todayStr) return false;
        return true;
      });

      const dateCountMap = new Map();
      matchingAllDates.forEach(m => {
        const d = formatLocalDate(m.ExamDate || m.date || '');
        if (!d || d === '-' || d > todayStr) return;
        dateCountMap.set(d, (dateCountMap.get(d) || 0) + 1);
      });
      return { dateCountMap, totalCount: matchingAllDates.length, todayStr };
    }

export function renderTypingDateCalendarPopover() {
      const pop = document.getElementById('typing-date-calendar-popover');
      if (!pop) return;
      const { dateCountMap, totalCount, todayStr } = _getTypingDateUploadCountMap();
      const chosenDate = (document.getElementById('typing-select-date')?.value || portalState.selectedTypingDate || '').trim();

      const now = new Date();
      const maxYear = now.getFullYear();
      const maxMonth = now.getMonth();
      if (_typingCalYear > maxYear || (_typingCalYear === maxYear && _typingCalMonth > maxMonth)) {
        _typingCalYear = maxYear;
        _typingCalMonth = maxMonth;
      }

      const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      // Monday-first week layout (Mo = 0 ... Su = 6)
      const firstDayOfMonth = (new Date(_typingCalYear, _typingCalMonth, 1).getDay() + 6) % 7;
      const daysInMonth = new Date(_typingCalYear, _typingCalMonth + 1, 0).getDate();
      const isAtMaxMonth = (_typingCalYear === maxYear && _typingCalMonth === maxMonth);

      let monthUploadTotal = 0;
      const monthPrefix = `${_typingCalYear}-${String(_typingCalMonth + 1).padStart(2, '0')}-`;
      dateCountMap.forEach((cnt, dKey) => {
        if (dKey.startsWith(monthPrefix)) monthUploadTotal += cnt;
      });

      const cells = [];
      for (let e = 0; e < firstDayOfMonth; e++) {
        cells.push('<div></div>');
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const dKey = `${_typingCalYear}-${String(_typingCalMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const readableDKey = formatTypingWizardDateLabel(dKey);
        const count = dateCountMap.get(dKey) || 0;
        const isFuture = dKey > todayStr;
        const isSelectable = !isFuture && count > 0;
        const isSelected = dKey === chosenDate;
        const isToday = dKey === todayStr;

        if (!isSelectable) {
          cells.push(`
            <button type="button" disabled title="${isFuture ? 'Future dates cannot be selected' : 'No material uploaded on this date'}" style="padding:6px 2px; border-radius:8px; border:1px solid transparent; background:var(--background); color:var(--text-muted); opacity:${isFuture ? '0.32' : '0.45'}; cursor:not-allowed; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:42px;">
              <span class="mono-num" style="font-size:12px; font-weight:700;">${day}</span>
              <span style="font-size:9px; opacity:0.6;">—</span>
            </button>
          `);
        } else {
          const bg = isSelected ? 'var(--primary)' : 'rgba(16,185,129,0.10)';
          const border = isSelected ? 'var(--primary)' : (isToday ? '#2563eb' : 'rgba(16,185,129,0.38)');
          const txtColor = isSelected ? '#ffffff' : 'var(--secondary)';
          const badgeBg = isSelected ? 'rgba(255,255,255,0.22)' : '#059669';
          const badgeTxt = '#ffffff';
          cells.push(`
            <button type="button" onclick="selectTypingCalendarDate('${dKey}')" title="${count} uploaded ${count === 1 ? 'material' : 'materials'} on ${readableDKey}" style="padding:5px 2px; border-radius:8px; border:1.5px solid ${border}; background:${bg}; color:${txtColor}; cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; min-height:42px; transition:transform 0.12s ease;">
              <span class="mono-num" style="font-size:12px; font-weight:800; line-height:1;">${day}</span>
              <span class="mono-num" style="font-size:9.5px; font-weight:800; padding:1px 5px; border-radius:999px; background:${badgeBg}; color:${badgeTxt}; line-height:1.2;">${count}</span>
            </button>
          `);
        }
      }

      pop.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid var(--border);">
          <button type="button" class="btn btn-secondary btn-sm" onclick="shiftTypingCalendarMonth(-1)" style="padding:4px 10px; min-height:28px;" title="Previous Month">
            <i class="fa-solid fa-chevron-left"></i>
          </button>
          <div style="text-align:center;">
            <div style="font-size:13px; font-weight:900; color:var(--secondary);">${monthNames[_typingCalMonth]} ${_typingCalYear}</div>
            <div style="font-size:10.5px; font-weight:700; color:#059669;">${monthUploadTotal} in this month • ${totalCount} total uploaded</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" ${isAtMaxMonth ? 'disabled' : ''} onclick="shiftTypingCalendarMonth(1)" style="padding:4px 10px; min-height:28px; ${isAtMaxMonth ? 'opacity:0.4; cursor:not-allowed;' : ''}" title="${isAtMaxMonth ? 'Future months disabled' : 'Next Month'}">
            <i class="fa-solid fa-chevron-right"></i>
          </button>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:4px; margin-bottom:6px; text-align:center; font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">
          <div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div><div>Su</div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:5px;">
          ${cells.join('')}
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-top:10px; padding-top:8px; border-top:1px dashed var(--border); font-size:10.5px; color:var(--text-muted);">
          <span><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#059669; margin-right:4px;"></span>Green badge = Uploaded materials count</span>
          <span>Disabled = No material / Future date</span>
        </div>
      `;
    }
window.renderTypingDateCalendarPopover = renderTypingDateCalendarPopover;

export function toggleTypingDateCalendarPopover(forceOpen) {
      const pop = document.getElementById('typing-date-calendar-popover');
      if (!pop) return;
      const shouldOpen = forceOpen !== undefined ? Boolean(forceOpen) : (pop.style.display === 'none' || !pop.style.display);
      if (shouldOpen) {
        renderTypingDateCalendarPopover();
        pop.style.display = 'block';
      } else {
        pop.style.display = 'none';
      }
    }
window.toggleTypingDateCalendarPopover = toggleTypingDateCalendarPopover;

export function shiftTypingCalendarMonth(delta) {
      let nextM = _typingCalMonth + Number(delta || 0);
      let nextY = _typingCalYear;
      while (nextM < 0) { nextM += 12; nextY -= 1; }
      while (nextM > 11) { nextM -= 12; nextY += 1; }
      const now = new Date();
      if (nextY > now.getFullYear() || (nextY === now.getFullYear() && nextM > now.getMonth())) {
        return;
      }
      _typingCalYear = nextY;
      _typingCalMonth = nextM;
      renderTypingDateCalendarPopover();
    }
window.shiftTypingCalendarMonth = shiftTypingCalendarMonth;

export function selectTypingCalendarDate(dateStr) {
      const { dateCountMap, todayStr } = _getTypingDateUploadCountMap();
      if (!dateStr || dateStr > todayStr || !(dateCountMap.get(dateStr) > 0)) {
        showToast('Only past/today dates with uploaded materials can be selected.');
        return;
      }
      const dateInput = document.getElementById('typing-select-date');
      if (dateInput) dateInput.value = dateStr;
      const lbl = document.getElementById('typing-date-picker-label');
      if (lbl) {
        lbl.innerHTML = `<i class="fa-solid fa-calendar-check" style="color:#059669; margin-right:6px;"></i> ${escapeHtml(formatTypingWizardDateLabel(dateStr))}`;
      }
      const pop = document.getElementById('typing-date-calendar-popover');
      if (pop) pop.style.display = 'none';
      onTypingDateSelected();
    }
window.selectTypingCalendarDate = selectTypingCalendarDate;

export function onTypingExamSelected() {
      const examSelect = document.getElementById('typing-select-exam');
      portalState.selectedTypingExam = examSelect.value;
      if (!portalState.selectedTypingExam) return;

      const dateInput = document.getElementById('typing-select-date');
      if (dateInput) dateInput.value = '';
      portalState.selectedTypingDate = '';
      const lbl = document.getElementById('typing-date-picker-label');
      if (lbl) {
        lbl.innerHTML = `<i class="fa-regular fa-calendar" style="color: var(--primary); margin-right: 6px;"></i> Choose Date from Calendar...`;
      }

      // Position calendar to the month of the latest uploaded material (or current month if none)
      const { dateCountMap } = _getTypingDateUploadCountMap();
      const latestDate = Array.from(dateCountMap.keys()).sort((a, b) => b.localeCompare(a))[0];
      if (latestDate && /^\d{4}-\d{2}-\d{2}$/.test(latestDate)) {
        const parts = latestDate.split('-');
        _typingCalYear = parseInt(parts[0], 10);
        _typingCalMonth = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
      } else {
        const now = new Date();
        _typingCalYear = now.getFullYear();
        _typingCalMonth = now.getMonth();
      }

      const tStep3 = document.getElementById('typing-step-3');
      if (tStep3) tStep3.style.display = 'block';
      const tStep4 = document.getElementById('typing-step-4');
      if (tStep4) tStep4.style.display = 'none';
      const tStep5 = document.getElementById('typing-step-5');
      if (tStep5) tStep5.style.display = 'none';
      toggleTypingDateCalendarPopover(true);
      _setTypingWizardCentreBadge('Step 3 of 5', false);
      updateTypingWizardStepPills(3);
    }

export function onTypingDateSelected() {
      const dateInput = document.getElementById('typing-select-date');
      const chosenDate = dateInput ? dateInput.value : '';
      const { dateCountMap, todayStr } = _getTypingDateUploadCountMap();

      if (chosenDate && chosenDate > todayStr) {
        showToast('Future date test exams cannot be selected.');
        if (dateInput) dateInput.value = '';
        return;
      }
      if (chosenDate && !(dateCountMap.get(chosenDate) > 0)) {
        showToast('No exam material is uploaded on this date. Please select a date with uploaded content.');
        if (dateInput) dateInput.value = '';
        return;
      }

      portalState.selectedTypingDate = chosenDate;
      if (!portalState.selectedTypingDate) return;

      const quickSearch = document.getElementById('typing-passage-quick-search');
      if (quickSearch) quickSearch.value = '';

      const passageSelect = document.getElementById('typing-select-passage');
      
      const typingItems = portalState.materialsData.filter(m => {
        const isTypingTest = (m.Type || '').toLowerCase() === 'typingtest';
        const matchesMedium = ((m.Medium || 'English').toLowerCase() === (portalState.selectedTypingMedium || 'English').toLowerCase());
        const itemDate = formatLocalDate(m.ExamDate || m.date || '');
        
        const mSub = (m.Subtab || 'General').trim();
        const selExam = (portalState.selectedTypingExam || '').trim();
        const matchesSubtab = !selExam || 
                              mSub === 'ALL' || 
                              mSub === '-' || 
                              !mSub || 
                              mSub === selExam || 
                              selExam.includes(mSub) || 
                              mSub.toLowerCase().includes('general') ||
                              selExam.toLowerCase().includes('general');

        return isTypingTest && matchesMedium && itemDate === portalState.selectedTypingDate && matchesSubtab;
      });

      // Sort latest uploaded passages on top
      const sortedTypingItems = sortMaterialsLatestFirst(typingItems);
      portalState.currentTypingPassagesCache = sortedTypingItems;

      const countPill = document.getElementById('typing-passage-count-pill');
      if (countPill) {
        const cnt = sortedTypingItems.length;
        countPill.innerText = `${cnt} ${cnt === 1 ? 'Passage' : 'Passages'}`;
      }

      let singleAutoSelectAllowed = false;
      if (passageSelect) {
        passageSelect.innerHTML = '<option value="" disabled selected>-- Select Passage Material --</option>';
        
        if (sortedTypingItems.length === 0) {
          passageSelect.innerHTML = '<option value="" disabled selected>-- No passages found for this date & rule --</option>';
          showToast('No exam materials found for the selected date and exam rule.');
        } else {
          sortedTypingItems.forEach((item, index) => {
            const opt = document.createElement('option');
            opt.value = index;
            const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
            if (sortedTypingItems.length === 1 && perms.canView) singleAutoSelectAllowed = true;
            const passageWordsCount = countMasterPassageWords(item.ContentOrUrl) || Number(item.WordCount ?? item.wordCount ?? 0) || 0;
            const passageStrokesCount = countMasterPassageStrokes(item.ContentOrUrl) || Number(item.StrokeCount ?? item.strokeCount ?? 0) || 0;
            const lockPrefix = perms.canView ? '' : `🔒 [Locked: ${perms.requiredRoleLabel}] `;
            opt.innerText = formatTypingPassageOptionLabel(item.Title, passageWordsCount, passageStrokesCount, item.Difficulty || 'Medium', lockPrefix);
            passageSelect.appendChild(opt);
          });
        }
      }

      // Dropdown-only Step 4 passage selection (no duplicate card grid below dropdown)
      const legacyStep4Cards = document.getElementById('typing-step-4-passage-cards');
      if (legacyStep4Cards) legacyStep4Cards.remove();

      const tStep4El = document.getElementById('typing-step-4');
      if (tStep4El) tStep4El.style.display = 'block';
      const tStep5El = document.getElementById('typing-step-5');
      if (tStep5El) tStep5El.style.display = 'none';
      _setTypingWizardCentreBadge('Step 4 of 5', false);
      updateTypingWizardStepPills(4);

      if (singleAutoSelectAllowed && passageSelect) {
        passageSelect.value = '0';
        onTypingPassageSelected();
      }
    }

export function onTypingPassageSelected() {
      const passageSelect = document.getElementById('typing-select-passage');
      const rawVal = passageSelect ? passageSelect.value : '';
      if (rawVal === '' || rawVal === null || rawVal === undefined) return;
      
      const idx = parseInt(rawVal, 10);
      if (isNaN(idx) || idx < 0) return;

      portalState.selectedTypingPassage = (typeof portalState.currentTypingPassagesCache !== 'undefined') ? portalState.currentTypingPassagesCache[idx] : null;
      
      if (!portalState.selectedTypingPassage) {
        showToast('Selected passage could not be loaded.');
        return;
      }

      const passagePerms = checkMaterialAccessPermissions(portalState.selectedTypingPassage.AccessLevel, portalState.selectedTypingPassage);
      if (!passagePerms.canView) {
        const curRoleLow = String(portalState.currentUser?.role || '').toLowerCase().trim();
        const isStaffLocked = curRoleLow === 'admin' || (typeof window.getUserMonitorBatchesList === 'function' && window.getUserMonitorBatchesList(portalState.currentUser?.userId).length > 0);
        if (isStaffLocked && typeof window.rpConfirmAsync === 'function') {
          window.rpConfirmAsync(
            `Staff accounts use the free RP-Trail batch by default. ${passagePerms.requiredRoleLabel}. Open Buy Plans / UPI now?`,
            'Buy Batch Required'
          ).then((goBuy) => {
            if (goBuy && typeof navigateTo === 'function') navigateTo('buy-plans');
          });
        } else {
          showToast(`Access Denied: Restricted to ${passagePerms.requiredRoleLabel}.`);
        }
        const step5El = document.getElementById('typing-step-5');
        if (step5El) step5El.style.display = 'none';
        return;
      }

      const cleanExamName = portalState.selectedTypingExam ? portalState.selectedTypingExam.replace(/[^a-zA-Z0-9_]/g, '_') : 'General';
      const evaluationKey = `typingtest_${cleanExamName}`;
      
      let rules = getEvaluationRulesForTab(evaluationKey);
      if (!rules) {
        const matchedRuleKey = Object.keys(portalState.allEvaluationRules || {}).find(k => {
          const r = portalState.allEvaluationRules[k] || {};
          return ((r.tabType && r.tabType.toLowerCase() === 'typingtest') || k.startsWith('typingtest_')) &&
                 (r.examDisplayName === portalState.selectedTypingExam || k.toLowerCase() === evaluationKey.toLowerCase());
        });
        if (matchedRuleKey) rules = portalState.allEvaluationRules[matchedRuleKey];
      }
      const step5Badge = document.getElementById('typing-step5-status-badge');
      const manualBox = document.getElementById('typing-manual-limit-box');
      const launchBtn = document.getElementById('typing-launch-exam-btn');
      if (!rules || Object.keys(rules).length === 0) {
        const summaryDiv = document.getElementById('typing-rules-summary');
        if (summaryDiv) {
          summaryDiv.innerHTML = `<div style="padding:14px; border-radius:8px; background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.3); color:#dc2626; font-weight:800; text-align:center;"><i class="fa-solid fa-triangle-exclamation"></i> No evaluation rule is configured for this exam.</div>`;
        }
        if (step5Badge) {
          step5Badge.innerText = 'Rule Missing';
          step5Badge.style.background = 'rgba(239,68,68,0.14)';
          step5Badge.style.color = '#dc2626';
        }
        if (manualBox) manualBox.style.display = 'none';
        if (launchBtn) launchBtn.style.display = 'none';
        _setTypingWizardCentreBadge('Rule Missing', false);
        const step5 = document.getElementById('typing-step-5');
        if (step5) step5.style.display = 'flex';
        updateTypingWizardStepPills(5);
        return;
      }

      if (step5Badge) {
        step5Badge.innerText = 'Ready to Start';
        step5Badge.style.background = 'rgba(16,185,129,0.14)';
        step5Badge.style.color = '#059669';
      }
      if (manualBox) manualBox.style.display = 'flex';
      if (launchBtn) launchBtn.style.display = 'inline-flex';
      _setTypingWizardCentreBadge('Ready to Start', true);
      
      const text = portalState.selectedTypingPassage.ContentOrUrl || '';
      const totalWords = text.split(/\s+/).filter(Boolean).length;
      const totalDuration = parseInt(rules.timeLimit) || 10;
      const bsLabel = rules.backspaceMode === 'until_space'
        ? 'Current Word Only'
        : (rules.backspaceMode === 'limited' ? `Limited (${rules.backspaceLimit ?? 15})` : ((rules.backspaceMode || 'on') === 'off' ? 'Blocked' : 'Allowed (Unlimited)'));
      const is5StrokeRule = rules.wordCountRule === '5stroke';
      const initWordsLabel = (rules.initialWordsMode === 'custom' && parseInt(rules.initialWords) > 0)
        ? (is5StrokeRule
            ? `First ${rules.initialWords} Strokes`
            : `First ${rules.initialWords} Words`)
        : `Complete Passage (${totalWords} W / ${text.length} Str)`;
      const punctModeLabel = getPunctRuleModeLabel(rules.punctRuleMode, false);
      const minGrossSummary = computeSkillTypingMinGrossStrokes(text.length, rules, totalDuration);
      const cleanPassageTitle = String(portalState.selectedTypingPassage.Title || '').replace(/^Master\s+Passage:\s*/i, '').trim();
      const readableDate = formatTypingWizardDateLabel(portalState.selectedTypingPassage.ExamDate || portalState.selectedTypingDate || '');

      const cpRaw = String(rules.copyPasteMode || (rules.copyPasteRestricted === true ? 'no' : 'yes')).toLowerCase();
      const cpLabel = cpRaw === 'no'
        ? 'Blocked'
        : (cpRaw === 'copy_only' ? 'Copy Only (Paste Blocked)' : (cpRaw === 'paste_only' ? 'Paste Only (Copy Blocked)' : 'Allowed'));
      const fkLabel = String(rules.funcKeysMode || 'yes').toLowerCase() === 'no' ? 'Blocked' : 'Allowed';

      const previewBox = document.getElementById('typing-passage-preview-box');
      if (previewBox) previewBox.style.display = 'none';

      // Group Step 5 Summary into 3 clean mini-cards + optional Personal Best (PB) banner
      const passagePb = computePassagePersonalBest(
        String(portalState.selectedTypingPassage.ID || portalState.selectedTypingPassage.id || ''),
        cleanPassageTitle,
        portalState.allTestHistoryList || [],
      );
      const pbBannerHtml = passagePb ? `
        <div id="typing-passage-pb-banner" style="background: linear-gradient(135deg, rgba(16,185,129,0.12), rgba(14,165,233,0.08)); border: 1.5px solid rgba(16,185,129,0.35); border-radius: 10px; padding: 9px 12px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 11.5px;">
          <span style="font-weight: 800; color: #047857; display: inline-flex; align-items: center; gap: 6px;"><i class="fa-solid fa-trophy"></i> Your Personal Best (${passagePb.attempts} attempt${passagePb.attempts === 1 ? '' : 's'})</span>
          <span class="mono-num" style="display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; font-weight: 800; color: var(--secondary);">
            <span>⚡ ${passagePb.bestWpm} WPM</span>
            <span style="color: #059669;">🎯 ${passagePb.bestAccuracy}%</span>
            <span style="color: #b45309;">${passagePb.minMistakes} err</span>
          </span>
        </div>` : '';
      const summaryDiv = document.getElementById('typing-rules-summary');
      if (summaryDiv) {
        summaryDiv.innerHTML = `
          <div style="display: flex; flex-direction: column; gap: 10px;">
            ${pbBannerHtml}
            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: var(--primary); margin-bottom: 6px;">
                <i class="fa-solid fa-file-lines"></i> Passage &amp; Timing
              </div>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 5px 12px; font-size: 12px; word-break: normal; overflow-wrap: break-word;">
                <div><strong>Rule:</strong> <span style="color:var(--primary); font-weight:800;">${escapeHtml(rules.examDisplayName || portalState.selectedTypingExam || 'General Typing')}</span></div>
                <div><strong>Medium:</strong> ${escapeHtml(portalState.selectedTypingPassage.Medium || 'English')}</div>
                <div style="grid-column: 1 / -1;"><strong>Passage:</strong> ${escapeHtml(cleanPassageTitle)}</div>
                <div><strong>Date:</strong> ${escapeHtml(readableDate)}</div>
                <div><strong>Length:</strong> ${totalWords.toLocaleString()} Words · ${text.length.toLocaleString()} Chars</div>
                <div><strong>Duration:</strong> ${totalDuration} Mins (Lock: ${rules.minTimeSeconds || 0}s)</div>
                <div><strong>Initial View:</strong> ${initWordsLabel}</div>
              </div>
            </div>

            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #059669; margin-bottom: 6px;">
                <i class="fa-solid fa-scale-balanced"></i> Scoring &amp; Passing Criteria
              </div>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 5px 12px; font-size: 12px; word-break: normal; overflow-wrap: break-word;">
                <div><strong>Word Formula:</strong> <span style="color:#059669; font-weight:800;">${is5StrokeRule ? '5 Strokes = 1 Word' : '1 Space = 1 Word'}</span></div>
                <div><strong>Passing Cutoff:</strong> ${rules.passingAccuracy ?? rules.passingMarks ?? 85}% (${rules.totalMarks ?? 100} Marks)</div>
                <div><strong>Min Gross Strokes:</strong> ${escapeHtml(minGrossSummary.label)}</div>
                <div><strong>Grace / Penalty:</strong> ${rules.ignoreErrorPct ?? 5}% Ignored • ${rules.penaltyValue ?? 1.0}x</div>
                <div style="grid-column: 1 / -1;"><strong>Deductions:</strong> Wrong -${rules.deductWrong ?? 1.0} • Omission -${rules.deductOmission ?? 1.0} • Extra -${rules.deductExtraWord ?? 0.5} • Verb -${rules.deductVerbForm ?? 0.5} • Punct -${rules.deductPunctuation ?? 0.5} (${punctModeLabel}) • Caps -${rules.deductCapital ?? 0.25} • Para -${rules.deductParaNotChanged ?? 1.0} (${(rules.ignoreParagraphChange || 'yes') === 'yes' ? 'Ignored' : 'Checked'})</div>
              </div>
            </div>

            <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #6d28d9; margin-bottom: 6px;">
                <i class="fa-solid fa-keyboard"></i> Keyboard &amp; Display Policies
              </div>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 5px 12px; font-size: 12px; word-break: normal; overflow-wrap: break-word;">
                <div><strong>Backspace:</strong> ${bsLabel}</div>
                <div><strong>Copy-Paste:</strong> ${cpLabel}</div>
                <div><strong>Function Keys:</strong> ${fkLabel}</div>
                <div><strong>Highlight / Scroll:</strong> ${(rules.highlightMode || 'on').toUpperCase()} • ${(rules.autoScrollMode || 'on').toUpperCase()}</div>
                <div><strong>Repeat Passage:</strong> ${(rules.repeatPassage || 'yes') === 'yes' ? 'Enabled' : 'Disabled'}</div>
                <div><strong>Text Size:</strong> ${rules.defaultTextSize || 16}px</div>
              </div>
            </div>
          </div>
        `;
      }

      // Sync manual Target Words / Strokes input with active rule's configured initial words / strokes minimum limit
      const manualLbl = document.getElementById('typing-manual-limit-label');
      const manualHint = document.getElementById('typing-manual-limit-max-hint');
      const manualInp = document.getElementById('typing-manual-target-limit');
      if (manualLbl && manualInp) {
        const unitName = is5StrokeRule ? 'Strokes' : 'Words';
        const maxAvailable = is5StrokeRule ? text.length : totalWords;
        const ruleInitVal = Number(rules.initialWords ?? rules.minInitialWords) || 0;
        const ruleInitFloor = ruleInitVal > 0 ? ruleInitVal : 0;
        const minAllowed = Math.min(Math.max(1, maxAvailable), ruleInitFloor > 0 ? ruleInitFloor : 10);
        const lblSpan = manualLbl.querySelector('span:first-child');
        if (lblSpan) {
          lblSpan.innerHTML = `<i class="fa-solid fa-sliders" style="color: var(--primary);"></i> Custom Target ${unitName} (Optional)`;
        }
        if (manualHint) {
          manualHint.innerText = `${minAllowed} – ${maxAvailable} ${unitName} (blank = default)`;
        }
        manualInp.value = '';
        manualInp.min = String(minAllowed);
        manualInp.max = String(Math.max(minAllowed, maxAvailable));
        manualInp.dataset.minAllowed = String(minAllowed);
        manualInp.dataset.maxAvailable = String(maxAvailable);
        manualInp.dataset.unitName = unitName;
        manualInp.placeholder = `Enter ${unitName.toLowerCase()} (${minAllowed} – ${maxAvailable}) or leave blank`;
      }

      const step5 = document.getElementById('typing-step-5');
      if (step5) {
        step5.style.display = 'flex';
        step5.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      updateTypingWizardStepPills(5);
    }

export function resetTypingWizard() {
      initTypingTestWizard();
    }

window.validateTypingManualTargetLimit = function(inp) {
      if (!inp) return;
      const raw = String(inp.value || '').trim();
      if (!raw) return;
      const mn = parseInt(inp.dataset.minAllowed || inp.min || '10', 10) || 10;
      const mx = parseInt(inp.dataset.maxAvailable || inp.max || '0', 10) || 0;
      const unitName = inp.dataset.unitName || 'Words';
      const v = parseInt(raw, 10);
      if (!Number.isFinite(v) || v < mn) {
        inp.value = String(mn);
        if (typeof showToast === 'function') showToast(`Minimum allowed is ${mn} ${unitName}.`);
      } else if (mx > 0 && v > mx) {
        inp.value = String(mx);
      }
    };

window.updateHindiFontSelfCheckSample = function() {
      const sel = document.getElementById('typing-hindi-selfcheck-layout');
      const sampleEl = document.getElementById('typing-hindi-selfcheck-sample');
      const statusEl = document.getElementById('typing-hindi-selfcheck-status');
      const inp = document.getElementById('typing-hindi-selfcheck-input');
      const mode = normalizeHindiLayoutCheckMode(sel ? sel.value : 'mangal');
      const spec = HINDI_SELFCHECK_SAMPLES[mode];
      if (sampleEl && spec) sampleEl.textContent = `Sample: ${spec.sample}`;
      if (inp) inp.value = '';
      if (statusEl && spec) {
        statusEl.style.color = 'var(--text-muted)';
        statusEl.textContent = spec.altHint;
      }
    };

window.runHindiFontSelfCheck = function() {
      const sel = document.getElementById('typing-hindi-selfcheck-layout');
      const inp = document.getElementById('typing-hindi-selfcheck-input');
      const statusEl = document.getElementById('typing-hindi-selfcheck-status');
      if (!inp || !statusEl) return;
      const mode = normalizeHindiLayoutCheckMode(sel ? sel.value : 'mangal');
      const res = checkHindiFontGlyphReadiness(inp.value, mode);
      statusEl.style.color = res.ready ? '#059669' : '#b45309';
      statusEl.textContent = `${res.ready ? '✓' : '⚠'} ${res.statusLabel} — ${res.hint}`;
    };

window.fullMasterPassageText = '';

window.showingCompletePassageOverride = false;

export function preparePassageForInitialWordsRule(fullPassage, rules) {
      const cleanFull = String(fullPassage || '').trim();
      window.fullMasterPassageText = cleanFull;
      const mode = rules && rules.initialWordsMode ? rules.initialWordsMode : ((rules && parseInt(rules.initialWords) > 0) ? 'custom' : 'all');
      const limitVal = rules ? (parseInt(rules.initialWords) || 0) : 0;
      const is5Stroke = rules && rules.wordCountRule === '5stroke';
      if (mode === 'custom' && limitVal > 0 && !window.showingCompletePassageOverride) {
        if (is5Stroke) {
          if (cleanFull.length > limitVal) {
            return cleanFull.slice(0, limitVal);
          }
        } else {
          const wordsArr = cleanFull.split(/\s+/).filter(Boolean);
          if (wordsArr.length > limitVal) {
            return wordsArr.slice(0, limitVal).join(' ');
          }
        }
      }
      return cleanFull;
    }

export function toggleCompletePassageInActiveTest() {
      window.showingCompletePassageOverride = !window.showingCompletePassageOverride;
      const rules = window.currentExamRules || {};
      if (window.showingCompletePassageOverride) {
        const initMode = String(rules.initialWordsMode || '').trim().toLowerCase();
        const ruleInit = (initMode === 'all') ? 0 : (parseInt(rules.initialWords || rules.minInitialWords || 0, 10) || 0);
        if (!rules._adminMinInitialWords && ruleInit > 0) {
          rules._adminMinInitialWords = ruleInit;
        }
        rules._userModifiedLimit = true;
      }
      const is5Stroke = rules.wordCountRule === '5stroke';
      portalState.currentReferenceText = preparePassageForInitialWordsRule(window.fullMasterPassageText || portalState.currentReferenceText, rules);
      const passageEl = document.getElementById('test-material-passage-text');
      if (passageEl) {
        passageEl.innerText = portalState.currentReferenceText;
      }
      const toggleBtn = document.getElementById('btn-toggle-complete-passage');
      if (toggleBtn) {
        const fullTxt = window.fullMasterPassageText || '';
        const totalWordsCount = fullTxt.split(/\s+/).filter(Boolean).length;
        const totalStrokesCount = fullTxt.length;
        const initUnitLabel = is5Stroke ? `${rules.initialWords || 0} Strokes` : `${rules.initialWords || 0} Words`;
        toggleBtn.innerHTML = window.showingCompletePassageOverride
          ? `<i class="fa-solid fa-compress"></i> Show Initial ${initUnitLabel} Only`
          : `<i class="fa-solid fa-expand"></i> Show Complete Passage (${totalWordsCount} Words • ${totalStrokesCount} Strokes)`;
      }
      handleTypingInputProgress();
    }

export function updateTestSubmitMinTimeLockUI(elapsedSeconds = 0) {
      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
      const minTimeSec = Math.max(0, parseInt(rules.minTimeSeconds) || 0);
      const submitBtn = document.getElementById('test-submit-btn');
      const footerBar = document.getElementById('active-test-footer-bar');
      const isStep1DictationRoomOpen = footerBar && footerBar.style.display === 'none';
      const lockBadge = document.getElementById('test-min-time-lock-badge');
      const countdownEl = document.getElementById('test-min-time-countdown');

      if (isStep1DictationRoomOpen) {
        if (submitBtn) submitBtn.style.display = 'none';
        return;
      }

      if (minTimeSec > 0 && elapsedSeconds < minTimeSec) {
        const remainingLock = Math.max(1, Math.ceil(minTimeSec - elapsedSeconds));
        if (submitBtn) {
          submitBtn.style.display = 'none';
          submitBtn.disabled = true;
        }
        if (lockBadge) lockBadge.style.display = 'inline-flex';
        if (countdownEl) countdownEl.innerText = `${remainingLock}s`;
      } else {
        if (submitBtn) {
          submitBtn.style.display = 'inline-flex';
          submitBtn.disabled = false;
        }
        if (lockBadge) lockBadge.style.display = 'none';
      }
    }

export function startConfiguredTypingExam() {
  if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('starting a Typing Skill Test')) return;
  if (!portalState.selectedTypingPassage) {
    showToast('Please select medium, exam, date, and passage first.');
    return;
  }

  const perms = checkMaterialAccessPermissions(portalState.selectedTypingPassage.AccessLevel, portalState.selectedTypingPassage);
  if (!perms.canView) {
    showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
    return;
  }

  const subtabName = portalState.selectedTypingExam || portalState.selectedTypingPassage.Subtab || portalState.selectedTypingPassage.subtab || 'General';
  let rules = getActiveEvaluationRules(subtabName, 'typingtest');
  if (!rules) {
    const matchedKey = Object.keys(portalState.allEvaluationRules || {}).find(k => {
      const r = portalState.allEvaluationRules[k] || {};
      return ((r.tabType && r.tabType.toLowerCase() === 'typingtest') || k.startsWith('typingtest_')) &&
             (r.examDisplayName === subtabName || k.toLowerCase() === `typingtest_${subtabName.replace(/[^a-zA-Z0-9_]/g, '_')}`.toLowerCase());
    });
    if (matchedKey) rules = portalState.allEvaluationRules[matchedKey];
  }
  if (!rules) {
    showToast('No evaluation rules available');
    return;
  }

  const effectiveRules = { ...rules };
  const adminInitModeLow = String(effectiveRules.initialWordsMode || '').trim().toLowerCase();
  const adminInitVal = adminInitModeLow === 'all' ? 0 : (Number(effectiveRules.initialWords ?? effectiveRules.minInitialWords) || 0);
  const adminInitFloor = adminInitVal > 0 ? adminInitVal : 0;
  effectiveRules._adminMinInitialWords = adminInitFloor;
  effectiveRules._userModifiedLimit = false;
  let passageToLaunch = { ...portalState.selectedTypingPassage };
  const manualInp = document.getElementById('typing-manual-target-limit');
  const rawManualStr = manualInp ? String(manualInp.value || '').trim() : '';
  const manualVal = rawManualStr !== '' ? parseInt(rawManualStr, 10) : 0;
  if (rawManualStr !== '') {
    const rawFull = String(passageToLaunch.ContentOrUrl || '').trim();
    const is5Stroke = effectiveRules.wordCountRule === '5stroke';
    const unitName = is5Stroke ? 'Strokes' : 'Words';
    const maxAvail = is5Stroke ? rawFull.length : rawFull.split(/\s+/).filter(Boolean).length;
    const datasetFloor = parseInt(manualInp?.dataset?.minAllowed || '0', 10) || 0;
    const baseMin = adminInitFloor > 0 ? adminInitFloor : (datasetFloor > 0 ? datasetFloor : 10);
    const minAllowed = Math.min(Math.max(1, maxAvail), baseMin);
    if (!Number.isFinite(manualVal) || manualVal < minAllowed) {
      showToast(`Desired ${unitName} cannot be less than the initial ${minAllowed} ${unitName} limit.`);
      if (manualInp) {
        manualInp.value = String(minAllowed);
        manualInp.focus();
      }
      return;
    }
    const clampedManualVal = Math.min(manualVal, Math.max(minAllowed, maxAvail));
    if (is5Stroke) {
      if (rawFull.length > clampedManualVal) {
        passageToLaunch.ContentOrUrl = rawFull.slice(0, clampedManualVal).trim();
      }
    } else {
      const wordsList = rawFull.split(/\s+/).filter(Boolean);
      if (wordsList.length > clampedManualVal) {
        passageToLaunch.ContentOrUrl = wordsList.slice(0, clampedManualVal).join(' ');
      }
    }
    effectiveRules.initialWordsMode = 'custom';
    effectiveRules.initialWords = clampedManualVal;
    effectiveRules._manualUserLimitApplied = clampedManualVal;
    effectiveRules._userModifiedLimit = true;
    if (manualInp) manualInp.value = '';
  }

  const strictLockChecked = Boolean(document.getElementById('typing-strict-exam-lock-chk')?.checked);
  const strictPunctChecked = Boolean(document.getElementById('typing-strict-punct-chk')?.checked);
  window._rpBlindTypingModeEnabled = Boolean(document.getElementById('typing-blind-mode-chk')?.checked);
  window._rpBlindTypingArmedFromWizard = true;
  const disciplinedRules = applyTypingExamDisciplineOverrides(effectiveRules, {
    strictExamLock: strictLockChecked,
    strictPunctuation: strictPunctChecked,
  });

  window.currentExamRules = disciplinedRules;
  window.isBackspaceAllowed = (disciplinedRules.backspaceMode !== 'off');
  window.isCopyPasteBlocked = disciplinedRules.copyPasteRestricted !== false;

  if (typeof window.requestExamNativeFullscreen === 'function') {
    window.requestExamNativeFullscreen(true);
  }
  startTypingExam(passageToLaunch, '', disciplinedRules);
}

export function normalizeTypingSplitLayoutMode(rawLayout) {
  const s = String(rawLayout || 'top').trim().toLowerCase();
  if (s === 'left' || s === 'side' || s === 'left-right' || s === 'left_right' || s === 'horizontal' || s.includes('left')) {
    return 'left';
  }
  return 'top';
}

export function applyTypingSplitLayoutMode(mode = 'top', isUserToggle = false) {
  const resolved = normalizeTypingSplitLayoutMode(mode);
  const typingSplitEl = document.querySelector('#test-main-body-container .rp-typing-equal-split');
  if (typingSplitEl) {
    typingSplitEl.classList.toggle('rp-typing-split-side', resolved === 'left');
    typingSplitEl.dataset.layoutMode = resolved;
  }
  const pitmanSplitEl = document.querySelector('#test-main-body-container .rp-pitman-equal-split');
  if (pitmanSplitEl) {
    pitmanSplitEl.classList.toggle('rp-pitman-split-side', resolved === 'left');
    pitmanSplitEl.classList.toggle('rp-pitman-split-top', resolved !== 'left');
    pitmanSplitEl.dataset.layoutMode = resolved;
    if (isUserToggle) {
      try { sessionStorage.setItem('rp_pitman_layout_mode_v1', resolved); } catch (_e) {}
    }
  }
  window._rpActiveTypingSplitLayout = resolved;
  const btn = document.getElementById('test-split-layout-toggle-btn');
  const lbl = document.getElementById('test-split-layout-toggle-label');
  if (btn) {
    btn.title = resolved === 'left'
      ? 'Currently: Material Left / Typing Right (Click to switch to Top / Bottom)'
      : 'Currently: Material Top / Typing Bottom (Click to switch to Left / Right)';
    const icon = btn.querySelector('i');
    if (icon) {
      icon.className = resolved === 'left' ? 'fa-solid fa-table-columns' : 'fa-solid fa-bars';
    }
  }
  if (lbl) {
    lbl.textContent = resolved === 'left' ? 'Left / Right' : 'Top / Bottom';
  }
  if (isUserToggle && typeof showToast === 'function') {
    showToast(resolved === 'left' ? 'Layout switched: Material Left, Typing Box Right' : 'Layout switched: Material Top, Typing Box Bottom');
  }
}

export function toggleTypingSplitLayoutMode() {
  const typingSplitEl = document.querySelector('#test-main-body-container .rp-typing-equal-split');
  const pitmanSplitEl = document.querySelector('#test-main-body-container .rp-pitman-equal-split');
  let isCurrentlySide = window._rpActiveTypingSplitLayout === 'left';
  if (typingSplitEl) {
    isCurrentlySide = typingSplitEl.classList.contains('rp-typing-split-side');
  } else if (pitmanSplitEl) {
    isCurrentlySide = pitmanSplitEl.classList.contains('rp-pitman-split-side');
  }
  applyTypingSplitLayoutMode(isCurrentlySide ? 'top' : 'left', true);
}

export function setActiveExamSplitRatio(rawPct) {
  let pct = Number(rawPct);
  const wasExplicit = rawPct !== undefined && rawPct !== null && String(rawPct).trim() !== '' && Number.isFinite(pct);
  if (!wasExplicit) {
    // Session-only per-test split: always start at default 50% whenever any test opens
    pct = 50;
  }
  try { localStorage.removeItem('rp_exam_split_ratio_v1'); } catch (_e) {}
  const clamped = Math.max(30, Math.min(70, Math.round(pct)));
  document.documentElement.style.setProperty('--rp-exam-split-pct', `${clamped}%`);
  const slider = document.getElementById('test-split-ratio-slider');
  if (slider) slider.value = String(clamped);
  const badge = document.getElementById('test-split-ratio-badge');
  if (badge) badge.textContent = `${clamped}%`;
}
window.setActiveExamSplitRatio = setActiveExamSplitRatio;

export function refreshActiveTestAvailableTotals() {
  const pendingItem = portalState.pendingAudioDictationItem || portalState.pendingEphemeralLearningItem || null;
  const pendingRaw = pendingItem && pendingItem.ContentOrUrl && !/^https?:\/\//i.test(String(pendingItem.ContentOrUrl).trim())
    ? String(pendingItem.ContentOrUrl)
    : '';
  const refStr = String(portalState.currentReferenceText || window.fullMasterPassageText || pendingRaw || '').trim();
  const totalWords = refStr ? refStr.split(/\s+/).filter(Boolean).length : 0;
  const totalStrokes = refStr.length;
  const wEl = document.getElementById('live-stat-total-words');
  const sEl = document.getElementById('live-stat-total-strokes');
  if (wEl) wEl.innerText = String(totalWords);
  if (sEl) sEl.innerText = String(totalStrokes);
}
window.refreshActiveTestAvailableTotals = refreshActiveTestAvailableTotals;

export function isUserFreeTierOnly(userObj = null) {
  const cu = userObj || portalState.currentUser;
  if (!cu) return true;
  const roleLow = String(cu.role || cu.Role || 'user').toLowerCase().trim();
  if (roleLow === 'admin' || roleLow === 'superadmin') return false;
  let activeBatches = [];
  if (typeof window.getCurrentUserAssignedBatchesList === 'function') {
    activeBatches = window.getCurrentUserAssignedBatchesList(false) || [];
  } else {
    activeBatches = String(cu.batch || cu.Batch || '').split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
  }
  const hasPaidBatch = activeBatches.some((b) => {
    const low = String(b || '').toLowerCase().trim();
    return low && low !== '-' && low !== 'rp-trail' && low !== 'rp-trial' && low !== 'free tier' && low !== 'general batch';
  });
  if (hasPaidBatch) return false;
  if (roleLow === 'member') {
    const validTillRaw = String(
      cu.membershipValidUntil ||
      cu.MembershipValidUntil ||
      (cu.preferences && cu.preferences.membershipValidUntil) ||
      cu.validUntil ||
      cu.ValidUntil ||
      cu.BatchValidUntil ||
      ''
    ).trim();
    if (!validTillRaw || validTillRaw === '-') return true;
    const normIsoMatch = validTillRaw.match(/^(\d{4}-\d{2}-\d{2})/);
    const validMs = normIsoMatch
      ? new Date(`${normIsoMatch[1]}T23:59:59`).getTime()
      : new Date(validTillRaw).getTime();
    if (!Number.isNaN(validMs) && validMs >= Date.now()) return false;
  }
  return true;
}

const LOCAL_SUBMITTED_ATTEMPTS_KEY = 'rp_local_submitted_attempts_v1';
const _submittedAttemptTokens = new Set();

function _normAttemptTitleKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/^(typing test|audio dictation|pitman shorthand|pitman test|pitman|cbt mock exam|cbt mock|cbt|live test|learning):\s*/i, '')
    .replace(/\(\d{4}-\d{2}-\d{2}\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function assignFreshAttemptToken(meta = {}) {
  const token = `ATT-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  window._rpActiveExamAttemptToken = token;
  window._rpActiveExamAttemptMeta = meta && typeof meta === 'object' ? { ...meta } : {};
  return token;
}
window.assignFreshAttemptToken = assignFreshAttemptToken;

export function markAttemptSubmittedLocally(meta = {}) {
  try {
    const cu = portalState.currentUser;
    const uid = String(meta.userId || (cu && cu.userId) || '').toLowerCase().trim() || 'guest';
    const matId = String(meta.materialId || meta.id || '').toLowerCase().trim();
    const titleNorm = _normAttemptTitleKey(meta.title || meta.passageTitle || meta.examName || '');
    const store = JSON.parse(localStorage.getItem(LOCAL_SUBMITTED_ATTEMPTS_KEY) || '{}') || {};
    const now = Date.now();
    if (matId) store[`${uid}|id:${matId}`] = now;
    if (titleNorm) store[`${uid}|title:${titleNorm}`] = now;
    const entries = Object.entries(store);
    if (entries.length > 300) {
      entries
        .sort((a, b) => Number(a[1] || 0) - Number(b[1] || 0))
        .slice(0, entries.length - 300)
        .forEach(([k]) => delete store[k]);
    }
    localStorage.setItem(LOCAL_SUBMITTED_ATTEMPTS_KEY, JSON.stringify(store));
  } catch (_e) {}
}
window.markAttemptSubmittedLocally = markAttemptSubmittedLocally;

export function isLocallyLockedForReattempt(opts = {}) {
  try {
    const cu = portalState.currentUser;
    if (!cu) return false;
    const uid = String(cu.userId || '').toLowerCase().trim() || 'guest';
    const matId = String(opts.materialId || opts.id || '').toLowerCase().trim();
    const titleNorm = _normAttemptTitleKey(opts.title || opts.examName || '');
    const store = JSON.parse(localStorage.getItem(LOCAL_SUBMITTED_ATTEMPTS_KEY) || '{}') || {};
    if (matId && store[`${uid}|id:${matId}`]) return true;
    if (titleNorm && store[`${uid}|title:${titleNorm}`]) return true;
  } catch (_e) {}
  return false;
}

export function hasUserAttemptedTestMaterial(opts = {}) {
  const cu = portalState.currentUser;
  if (!cu) return false;
  if (isLocallyLockedForReattempt(opts)) return true;
  const uidLow = String(cu.userId || '').toLowerCase().trim();
  const targetMatId = String(opts.materialId || opts.id || '').toLowerCase().trim();
  const targetTitle = _normAttemptTitleKey(opts.title || opts.examName || '');
  if (!targetMatId && !targetTitle) return false;

  const pool = [];
  const seen = new Set();
  const addRows = (arr, ownerFallback) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((row) => {
      if (!row || typeof row !== 'object') return;
      const rUid = String(row.UserID || row.userId || '').toLowerCase().trim();
      if (!ownerFallback && uidLow && rUid && rUid !== uidLow) return;
      const sig = String(row.HistoryID || row.historyId || row.ID || row.id || `${rUid}|${row.Date || row.date || ''}|${row.ExamName || row.examName || ''}`);
      if (seen.has(sig)) return;
      seen.add(sig);
      pool.push(row);
    });
  };
  addRows(portalState.allTestHistoryList, true);
  addRows(portalState.globalData && portalState.globalData.userHistory, true);
  addRows(portalState.globalData && portalState.globalData.history, false);

  return pool.some((row) => {
    const rMatId = String(row.MaterialID || row.materialId || '').toLowerCase().trim();
    if (targetMatId && rMatId && rMatId === targetMatId) return true;
    const candidates = [
      row.PassageTitle, row.passageTitle,
      row.ExerciseTitle, row.exerciseTitle,
      row.Title, row.title,
      row.ExamName, row.examName
    ];
    return Boolean(targetTitle && candidates.some((c) => _normAttemptTitleKey(c) === targetTitle));
  });
}

export function canUserStartOrReattemptTest(opts = {}) {
  const cu = portalState.currentUser;
  const matId = String(opts.materialId || opts.id || '').trim();
  let matObj = opts.material && typeof opts.material === 'object' ? opts.material : null;
  if (!matObj && matId && Array.isArray(portalState.materialsData)) {
    matObj = portalState.materialsData.find((m) => String(m.ID || m.id || '').trim() === matId) || null;
  }
  const activeBatches = typeof window.getCurrentUserAssignedBatchesList === 'function'
    ? (window.getCurrentUserAssignedBatchesList(false) || [])
    : (cu ? (cu.batch || cu.Batch || '') : '');
  const batchCreatedMap =
    (portalState.globalData && portalState.globalData.batchCreatedAtMap) ||
    (portalState.adminData && portalState.adminData.batchCreatedAtMap) ||
    null;

  const decision = evaluateTestReattemptPermission({
    userObj: cu,
    userAssignedBatches: activeBatches,
    material: matObj,
    materialTargetBatch: opts.targetBatch || opts.TargetBatch,
    moduleType: opts.moduleType || opts.tabType || (matObj && (matObj.TabType || matObj.tabType || matObj.Type)) || '',
    hasAttempted: hasUserAttemptedTestMaterial(opts),
    batchCreatedAtMap: batchCreatedMap,
  });

  if (!decision.allowed) {
    if (!opts.silent && typeof showToast === 'function') {
      showToast(decision.reason || 'Free Tier / All-Batch tests allow 1 attempt. Upgrade to a paid batch covering this test to unlock reattempts.');
    }
    return false;
  }
  return true;
}
window.canUserStartOrReattemptTest = canUserStartOrReattemptTest;

export function isReattemptLockedAfterAttempt(opts = {}) {
  const activeLive = opts.liveTest || null;
  const cu = portalState.currentUser;
  if (!cu) return false;
  if (activeLive) {
    return !(
      activeLive.reattemptScope === 'all' ||
      (Boolean(activeLive.allowReattempt) && !isUserFreeTierOnly(cu))
    );
  }
  const matId = String(opts.materialId || opts.id || '').trim();
  let matObj = opts.material && typeof opts.material === 'object' ? opts.material : null;
  if (!matObj && matId && Array.isArray(portalState.materialsData)) {
    matObj = portalState.materialsData.find((m) => String(m.ID || m.id || '').trim() === matId) || null;
  }
  const activeBatches = typeof window.getCurrentUserAssignedBatchesList === 'function'
    ? (window.getCurrentUserAssignedBatchesList(false) || [])
    : (cu.batch || cu.Batch || '');
  const batchCreatedMap =
    (portalState.globalData && portalState.globalData.batchCreatedAtMap) ||
    (portalState.adminData && portalState.adminData.batchCreatedAtMap) ||
    null;
  return !evaluateTestReattemptPermission({
    userObj: cu,
    userAssignedBatches: activeBatches,
    material: matObj,
    materialTargetBatch: opts.targetBatch || opts.TargetBatch,
    moduleType: opts.moduleType || opts.tabType || (matObj && (matObj.TabType || matObj.tabType || matObj.Type)) || '',
    hasAttempted: true,
    batchCreatedAtMap: batchCreatedMap,
  }).allowed;
}
window.isReattemptLockedAfterAttempt = isReattemptLockedAfterAttempt;

export async function startTypingExam(item, overrideRuleKey = '', overrideRuleObj = null, _bypassDraftPrompt = false) {
      if (window._rpBlindTypingArmedFromWizard) {
        window._rpBlindTypingArmedFromWizard = false;
      } else {
        window._rpBlindTypingModeEnabled = false;
      }
      if (!item || typeof item !== 'object') {
        if (typeof showToast === 'function') showToast('Typing passage not found.');
        return;
      }
      if (typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }
      const isLiveTypingLaunch = Boolean(window.activeScheduledLiveTestObj);
      const startTabEpoch = window._rpTabActionEpoch || 0;
      const itemMatId = String(item.ID || item.id || '').trim();
      const lockKey = `typing:${itemMatId || 'generic'}:${_bypassDraftPrompt ? 'fresh' : 'init'}`;
      if (typeof window.acquireMaterialOpenLock === 'function' && !window.acquireMaterialOpenLock(lockKey, 12000)) return;
      try {
      const rawPassageVal = String(item.ContentOrUrl || '').trim();
      if ((!rawPassageVal || rawPassageVal === '-' || rawPassageVal.startsWith('STREAM_REF:')) && itemMatId) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Typing Passage…', item.Title || 'Syncing passage text', 12000);
        }
        try {
          const activeLiveIdForTyping = String(item._liveTestObj?._combinedParentId || item._liveTestObj?.id || window.activeScheduledLiveTestObj?._combinedParentId || window.activeScheduledLiveTestObj?.id || '').trim();
          const hydrated = await resolveOrHydrateMaterialRecord(item, { type: 'typingtest', materialId: itemMatId, liveTestId: activeLiveIdForTyping, ignoreEpoch: isLiveTypingLaunch });
          if (!isLiveTypingLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
          if (hydrated && isMaterialPayloadHydrated(hydrated, 'typingtest')) {
            item = { ...hydrated, ...(item._liveTestObj ? { _liveTestId: item._liveTestId, _liveTestObj: item._liveTestObj } : {}) };
          }
        } finally {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        }
      }
      if (!String(item.ContentOrUrl || '').trim() || String(item.ContentOrUrl || '').trim() === '-' || String(item.ContentOrUrl || '').trim().startsWith('STREAM_REF:')) {
        if (isLiveTypingLaunch && typeof window.clearStuckLiveTestState === 'function') window.clearStuckLiveTestState();
        if (typeof showToast === 'function') {
          showToast(window.isPortalDataLoading ? 'This typing passage is still syncing. Please try again in a moment.' : 'Master passage is not loaded yet — test launch blocked so your attempt is not wasted at 0%.', 'warning');
        }
        return;
      }
      const _resetTypingInp = document.getElementById('test-user-input');
      if (_resetTypingInp) {
        _resetTypingInp.readOnly = false;
        _resetTypingInp.disabled = false;
      }
      const _oldTypingPauseOv = document.getElementById('test-paused-input-overlay');
      if (_oldTypingPauseOv) _oldTypingPauseOv.remove();
      if (!window.activeScheduledLiveTestObj) {
        const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
        if (!perms.canView) {
          if (typeof showToast === 'function') showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
          return;
        }
        if (!canUserStartOrReattemptTest({ materialId: item.ID || item.id, title: item.Title || item.title, material: item, moduleType: 'typingtest' })) {
          return;
        }
      }
      if (!_bypassDraftPrompt && !window.activeScheduledLiveTestObj && typeof window.promptResumeOrStartFreshDraft === 'function') {
        try {
          const itemId = String(item.ID || item.id || '').trim();
          const itemTitle = String(item.Title || item.title || '').trim();
          const matchDraft = (d) => {
            if (!d || typeof d !== 'object') return false;
            const hasContent = Boolean((d.typedText && String(d.typedText).trim().length > 0) || Number(d.wordCount || 0) > 0);
            if (!hasContent) return false;
            if (itemId && String(d.materialId || '').trim() === itemId) return true;
            if (itemTitle && (String(d.passageTitle || '').trim() === itemTitle || String(d.title || '').trim() === itemTitle)) return true;
            return false;
          };
          let foundDraft = null;
          try {
            const loc = JSON.parse(localStorage.getItem('rp_active_test_autosave_v1') || 'null');
            if (matchDraft(loc)) foundDraft = loc;
          } catch (_e) {}
          if (!foundDraft && Array.isArray(portalState.cloudExamDrafts)) {
            for (const cRec of portalState.cloudExamDrafts) {
              if (String(cRec.draftType || cRec.DraftType || '').toLowerCase() !== 'typing') continue;
              try {
                const p = typeof cRec.draftData === 'string' ? JSON.parse(cRec.draftData) : cRec.draftData;
                if (matchDraft(p)) {
                  foundDraft = p;
                  try { localStorage.setItem('rp_active_test_autosave_v1', JSON.stringify(p)); } catch (_lsErr) {}
                  break;
                }
              } catch (_parseErr) {}
            }
          }
          if (foundDraft) {
            const wordsSaved = Number(foundDraft.wordCount || 0);
            const detail = `Paused progress found (${wordsSaved} typed word(s) saved across your devices). Resume where you left off or start a fresh attempt?`;
            window.promptResumeOrStartFreshDraft(
              itemTitle || foundDraft.title || 'Typing Exam',
              detail,
              () => {
                if (typeof window.requestExamNativeFullscreen === 'function') {
                  window.requestExamNativeFullscreen(true);
                }
                if (typeof window.restoreExamCrashRecoveryDraft === 'function') {
                  window.restoreExamCrashRecoveryDraft('typing');
                }
              },
              () => {
                if (typeof window.requestExamNativeFullscreen === 'function') {
                  window.requestExamNativeFullscreen(true);
                }
                if (typeof window.clearActiveTypingExamDraft === 'function') {
                  window.clearActiveTypingExamDraft(foundDraft.examKey || '');
                }
                startTypingExam(item, overrideRuleKey, overrideRuleObj, true);
              }
            );
            return;
          }
        } catch (_tDraftErr) {}
      }
      const liveRuleKey = overrideRuleKey
        || (window.activeScheduledLiveTestObj && (window.activeScheduledLiveTestObj._resolvedEvalRuleKey || window.activeScheduledLiveTestObj.evalRuleKey))
        || '';
      const cleanExamNameKey = portalState.selectedTypingExam ? portalState.selectedTypingExam.replace(/[^a-zA-Z0-9_]/g, '_') : 'General';
      const evaluationKey = liveRuleKey || `typingtest_${cleanExamNameKey}`;
      
      let baseRules = overrideRuleObj
        || (window.activeScheduledLiveTestObj && window.activeScheduledLiveTestObj._clonedRule)
        || (liveRuleKey ? getEvaluationRulesForTab(liveRuleKey) : null)
        || getEvaluationRulesForTab(evaluationKey)
        || window.currentExamRules;
      if (!baseRules && typeof window.ensureEvaluationRulesHydrated === 'function') {
        await window.ensureEvaluationRulesHydrated(evaluationKey);
        baseRules = (liveRuleKey ? getEvaluationRulesForTab(liveRuleKey) : null)
          || getEvaluationRulesForTab(evaluationKey)
          || window.currentExamRules;
      }
      if (!baseRules) {
        showToast('No evaluation rule is configured for this exam yet.');
        return;
      }
      if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard();
      const rules = { ...baseRules };

      // Ensure any prior audio dictation session cannot leak into a Typing Skill Test submission
      portalState.pendingAudioDictationItem = null;
      portalState.currentAudioId = null;
      portalState.currentTestMaterialType = 'typingtest';
      window.lastOriginTabBeforeTest = window.activeScheduledLiveTestObj
        ? (window.activeScheduledLiveTestObj._originTab || window.lastOriginTabBeforeTest || 'livetests')
        : (portalState.activeTab || 'typingtest');
      window.isCountUpTimerMode = false;
      window.currentExamRules = rules;
      window.isBackspaceAllowed = (rules.backspaceMode !== 'off');
      const _cpStartMode = String(rules.copyPasteMode || (rules.copyPasteRestricted === false ? 'yes' : 'no')).toLowerCase();
      window.isCopyPasteBlocked = (_cpStartMode === 'no');
      window.showingCompletePassageOverride = false;
      // Preload & cache active test snapshot locally so the test completes reliably even offline
      try {
        localStorage.setItem('rp_active_typing_offline_bundle_v1', JSON.stringify({
          title: item?.Title || '',
          referenceText: item?.ContentOrUrl || '',
          ruleName: rules.examDisplayName || evaluationKey,
          timeLimit: rules.timeLimit || 10,
          savedAt: Date.now()
        }));
      } catch (_preErr) {}
      const cleanExamDate = item.ExamDate ? formatLocalDate(item.ExamDate) : '';
      const cleanTitle = String(item.Title || '').trim();

      // 👉 Requirement #5: Keep Exam Title (Exam Pattern / Rule Name) distinct from Passage Title (Material Title)
      window.currentActiveExamRuleTitle = rules.examDisplayName || portalState.selectedTypingExam || 'Typing Skill Test';
      window.currentActivePassageTitle = cleanTitle || 'Typing Passage';
      portalState.currentExamName = `Typing Test: ${window.currentActiveExamRuleTitle}`;
      
      const ruleDurationMins = Math.max(1, parseFloat(rules.timeLimit) || 10);
      portalState.testDurationMinutes = ruleDurationMins;
      if (window.activeScheduledLiveTestEndTime && Date.now() < window.activeScheduledLiveTestEndTime) {
        const windowRemMins = (window.activeScheduledLiveTestEndTime - Date.now()) / 60000;
        if (windowRemMins > 0 && windowRemMins < ruleDurationMins) {
          portalState.testDurationMinutes = Math.max(0.5, Number(windowRemMins.toFixed(2)));
        }
      }
      portalState.testBackspaces = 0;
      portalState.testStartTime = 0;
      resetTypingStaminaTracker(0);
      assignFreshAttemptToken({ materialId: item.ID || item.id, title: item.Title || item.title, moduleType: 'typingtest' });
      if (typeof window.resetActiveTestKeystrokeTelemetry === 'function') {
        window.resetActiveTestKeystrokeTelemetry();
      }

      const rawFullPassage = item.ContentOrUrl || '';
      const totalFullWords = rawFullPassage.trim().split(/\s+/).filter(Boolean).length;
      const totalFullStrokes = rawFullPassage.trim().length;
      portalState.currentReferenceText = preparePassageForInitialWordsRule(rawFullPassage, rules);
      
      portalState.activeTestSubtabKey = evaluationKey;
      portalState.isTestPaused = false;
      portalState.isTypingTimerStarted = false;

      portalState.currentPassageFontSize = parseInt(rules.defaultTextSize, 10) || 16;

      const titleElem = document.getElementById('test-modal-title');
      if (titleElem) titleElem.innerText = `${portalState.currentExamName}${cleanExamDate ? ' (' + formatTypingWizardDateLabel(cleanExamDate) + ')' : ''}`;
      const timerEl = document.getElementById('test-timer');
      if (timerEl) {
        const initSec = Math.max(1, Math.round(portalState.testDurationMinutes * 60));
        timerEl.innerText = `${String(Math.floor(initSec / 60)).padStart(2, '0')}:${String(initSec % 60).padStart(2, '0')}`;
      }
      const footerBar = document.getElementById('active-test-footer-bar');
      if (footerBar) footerBar.style.display = 'flex';
      updateTestSubmitMinTimeLockUI(0);

      const mainBody = document.getElementById('test-main-body-container');
      const layoutPos = normalizeTypingSplitLayoutMode(rules.layoutPosition || 'top');
      const splitClass = layoutPos === 'left' ? 'rp-typing-equal-split rp-typing-split-side' : 'rp-typing-equal-split';

      if (mainBody) {
        mainBody.classList.add('rp-typing-exam-body');
        mainBody.innerHTML = `
          ${window.activeScheduledLiveTestObj ? `
            <div style="background:rgba(220,38,38,0.1); border:1px solid rgba(220,38,38,0.42); color:#dc2626; padding:7px 12px; border-radius:9px; font-size:11.5px; font-weight:800; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:6px; flex-shrink:0;">
              <span><i class="fa-solid fa-lock"></i> LIVE TYPING EXAM — Passage &amp; Evaluation Rule Locked By Admin</span>
              <span style="font-size:11px; color:var(--text-muted);">No Manual Settings Allowed</span>
            </div>
          ` : ''}
          <div class="${splitClass}">
            <div id="test-reference-display">
              <div class="rp-typing-pane-head" style="font-weight: 700; font-size: 12px; color: var(--secondary); border-bottom: 1px solid var(--border); padding-bottom: 5px; display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-shrink: 0; flex-wrap: wrap; min-width: 0;">
                <span style="min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"><i class="fa-solid fa-file-lines" style="color: var(--primary);"></i> Master Passage</span>
                <div style="display: inline-flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; max-width: 100%; flex-wrap: wrap;">
                  <button type="button" id="test-live-highlight-toggle-btn" class="btn btn-sm btn-secondary" onclick="toggleActiveTestWordHighlight()" style="padding: 2px 8px; min-height: 24px; font-size: 11px; font-weight: 700;" title="Toggle live word highlight On/Off">
                    Highlight: ${rules.highlightMode === 'on' ? 'On' : 'Off'}
                  </button>
                  <div class="rp-pane-font-ctrl" title="Adjust Master Passage Font Size Only">
                    <span class="rp-pane-font-label">Master</span>
                    <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(-2)" aria-label="Decrease master passage text size">A-</button>
                    <span id="test-master-font-size-badge" class="rp-pane-font-badge mono-num">${portalState.currentPassageFontSize}px</span>
                    <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(2)" aria-label="Increase master passage text size">A+</button>
                    <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustMasterPassageFontSize(0)" title="Reset Master passage text size" aria-label="Reset master passage text size">↺</button>
                  </div>
                </div>
              </div>
              <div id="test-material-passage-text" style="flex: 1 1 0%; min-height: 0; overflow-y: auto; overscroll-behavior: contain; font-size: ${portalState.currentPassageFontSize}px; line-height: 1.68; white-space: pre-wrap; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; padding-right: 4px;">${escapeHtml(portalState.currentReferenceText)}</div>
            </div>

            <div class="rp-typing-input-pane">
              <div class="rp-typing-pane-head" style="display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11.5px; color: var(--text-muted); font-weight: 700; flex-shrink: 0; padding: 0 2px; flex-wrap: wrap; min-width: 0;">
                <span><i class="fa-solid fa-keyboard" style="color: var(--primary);"></i> Your Typing Area</span>
                <div style="display: inline-flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; max-width: 100%; flex-wrap: wrap;">
                  <span id="test-para-align-warning" style="display: none; font-size: 10.5px; font-weight: 800; color: #b45309; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.35); padding: 1px 7px; border-radius: 999px;"></span>
                  <select id="test-hindi-keyboard-layout-select" class="form-control" onchange="setActiveHindiKeyboardLayout(this.value)" aria-label="Keyboard layout mode" title="In-browser Hindi keyboard layout remapper (SSC Remington GAIL / Kruti Dev 010 / InScript)" style="width: auto; max-width: 100%; min-width: 0; min-height: 24px; height: 26px; padding: 1px 7px; font-size: 11px; font-weight: 700; margin: 0;">
                    <option value="system" ${normalizeHindiKeyboardLayout(portalState.activeHindiKeyboardLayout) === 'system' ? 'selected' : ''}>KB: System IME</option>
                    <option value="remington_gail" ${normalizeHindiKeyboardLayout(portalState.activeHindiKeyboardLayout) === 'remington_gail' ? 'selected' : ''}>KB: Remington GAIL (हिंदी)</option>
                    <option value="krutidev_010" ${normalizeHindiKeyboardLayout(portalState.activeHindiKeyboardLayout) === 'krutidev_010' ? 'selected' : ''}>KB: Kruti Dev 010 (हिंदी)</option>
                    <option value="inscript" ${normalizeHindiKeyboardLayout(portalState.activeHindiKeyboardLayout) === 'inscript' ? 'selected' : ''}>KB: InScript (हिंदी)</option>
                  </select>
                  <span class="rp-typing-start-hint" style="font-size: 11px;">Timer starts on first keypress</span>
                  <button type="button" id="test-blind-mode-toggle-btn" class="rp-pane-font-btn" style="width:auto; padding:0 8px; font-size:10.5px; font-weight:800; display:inline-flex; align-items:center; gap:4px;" onclick="window.toggleBlindTypingFocusMode && window.toggleBlindTypingFocusMode()" title="Blur/Hide typed text visually to train pure touch-typing (submitted text is never altered)">
                    <i class="fa-solid ${window._rpBlindTypingModeEnabled ? 'fa-eye' : 'fa-eye-slash'}"></i> ${window._rpBlindTypingModeEnabled ? 'Peek Text' : 'Hide Text'}
                  </button>
                  <div class="rp-pane-font-ctrl" title="Adjust Your Typing Text Size Only">
                    <span class="rp-pane-font-label">Your Text</span>
                    <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(-2)" aria-label="Decrease your typing text size">A-</button>
                    <span id="test-user-font-size-badge" class="rp-pane-font-badge mono-num">${portalState.currentPassageFontSize}px</span>
                    <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(2)" aria-label="Increase your typing text size">A+</button>
                    <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustUserInputFontSize(0)" title="Reset your typing text size" aria-label="Reset your typing text size">↺</button>
                  </div>
                </div>
              </div>
              <div id="test-hindi-keymap-hint-bar" style="display: ${normalizeHindiKeyboardLayout(portalState.activeHindiKeyboardLayout) !== 'system' ? 'flex' : 'none'}; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 4px 9px; border-radius: 7px; background: rgba(2,132,199,0.08); border: 1px solid rgba(2,132,199,0.25); font-size: 11px; color: var(--secondary); margin-bottom: 4px;"></div>
              <textarea id="test-user-input" 
                        class="form-control rp-exam-no-assist" 
                        spellcheck="false" 
                        autocorrect="off" 
                        autocapitalize="none" 
                        autocomplete="off"
                        writingsuggestions="false"
                        translate="no"
                        data-gramm="false"
                        data-gramm_editor="false"
                        data-enable-grammarly="false"
                        inputmode="text"
                        style="width: 100%; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; line-height: 1.68; border-radius: var(--radius); box-shadow: inset 0 1px 3px var(--shadow);" 
                        placeholder="Start typing the master passage here (Timer starts on first keypress)..." 
                        oninput="handleTypingInputProgress()" 
                        onkeydown="handleTestKeyDown(event)" 
                        onpaste="handleTestPaste(event)" 
                        oncopy="handleTestCopy(event)" 
                        oncut="handleTestCut(event)"
                        oncontextmenu="${rules.strictExamLockApplied ? 'return false;' : ''}"
                        title="${rules.strictExamLockApplied ? 'Strict Exam Lock Mode active' : ''}"></textarea>
            </div>
          </div>
        `;
      }

      const initTypingFontSize = parseInt(rules.defaultTextSize, 10) || 16;
      portalState.currentTestFontSize = initTypingFontSize;
      portalState.currentPassageFontSize = initTypingFontSize;
      portalState.currentMasterFontSize = initTypingFontSize;
      portalState.currentUserFontSize = initTypingFontSize;
      document.documentElement.style.setProperty('--test-active-font-size', initTypingFontSize + 'px');
      document.documentElement.style.setProperty('--master-passage-font-size', initTypingFontSize + 'px');
      document.documentElement.style.setProperty('--user-passage-font-size', initTypingFontSize + 'px');
      document.documentElement.style.setProperty('--mobile-test-font-size', initTypingFontSize + 'px');
      const userInputElem = document.getElementById('test-user-input');
      if (userInputElem) {
        userInputElem.style.setProperty('font-size', initTypingFontSize + 'px', 'important');
        userInputElem.style.setProperty('overflow-y', 'scroll', 'important');
        userInputElem.style.scrollbarWidth = 'auto';
        userInputElem.classList.add('rp-visible-scrollbar');
        if (typeof window.hardenExamInputAgainstMobileAssist === 'function') {
          window.hardenExamInputAgainstMobileAssist(userInputElem);
        }
        if (typeof window.applyBlindTypingMaskToInput === 'function') {
          window.applyBlindTypingMaskToInput(Boolean(window._rpBlindTypingModeEnabled));
        }
      }
      const refDispElem = document.getElementById('test-reference-display');
      if (refDispElem) refDispElem.style.removeProperty('font-size');
      const passageBoxEl = document.getElementById('test-material-passage-text');
      if (passageBoxEl) {
        passageBoxEl.style.setProperty('font-size', initTypingFontSize + 'px', 'important');
        passageBoxEl.style.setProperty('overflow-y', 'scroll', 'important');
        passageBoxEl.style.scrollbarWidth = 'auto';
        passageBoxEl.classList.add('rp-visible-scrollbar');
      }
      const fontSizeBadgeTop = document.getElementById('test-header-font-size-badge');
      if (fontSizeBadgeTop) fontSizeBadgeTop.textContent = initTypingFontSize + 'px';

      // Unified active-exam scrollbar-only mode: disables mouse-wheel scrolling once exam starts, preserving draggable scrollbar
      enableActiveExamScrollbarOnlyMode([userInputElem, passageBoxEl]);
      if (typeof configureActiveTestModalChrome === 'function') {
        configureActiveTestModalChrome('typing_exam');
      }
      applyTypingSplitLayoutMode(layoutPos, false);
      setActiveExamSplitRatio();
      refreshActiveTestAvailableTotals();
      const testModal = document.getElementById('active-test-modal');
      if (testModal) {
        testModal.classList.remove('hidden');
        testModal.style.display = 'flex';
      }
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('active-test-modal');
      updateLiveTypingStatusBar('Ready - Press any key');
      } finally {
        if (typeof window.releaseMaterialOpenLock === 'function') window.releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      }
    }

export function enableActiveExamScrollbarOnlyMode(scrollTargets = []) {
      window._rpTypingScrollbarOnlyActive = true;
      (Array.isArray(scrollTargets) ? scrollTargets : []).forEach((el) => {
        if (!el) return;
        el.style.setProperty('overflow-y', 'scroll', 'important');
        el.style.scrollbarWidth = 'auto';
        el.classList.add('rp-visible-scrollbar');
      });
      const modalRootEl = document.getElementById('active-test-modal');
      if (modalRootEl && !modalRootEl.dataset.wheelGuardBound) {
        modalRootEl.dataset.wheelGuardBound = '1';
        modalRootEl.addEventListener('wheel', (ev) => {
          if (!window._rpTypingScrollbarOnlyActive) return;
          if (modalRootEl.style.display === 'none') return;
          // Allow wheel scrolling only inside the Audio Dictation playback room (before transcription typing starts)
          const isAudioPlaybackRoom = Boolean(document.getElementById('stenoshala-dictation-audio') || document.getElementById('stenoshala-youtube-audio')) && !document.getElementById('test-user-input');
          if (isAudioPlaybackRoom) return;
          const examStarted = Boolean(
            portalState.isTypingTimerStarted ||
            portalState.testTimerInterval ||
            (portalState.testStartTime > 0 && !portalState.isReadingPhaseActive)
          );
          if (examStarted) {
            ev.preventDefault();
            ev.stopPropagation();
          }
        }, { passive: false, capture: true });
      }
    }
window.enableActiveExamScrollbarOnlyMode = enableActiveExamScrollbarOnlyMode;

window.toggleWordsFullscreenMode = function() {
      const wordsView = document.getElementById('view-words');
      if (wordsView) wordsView.classList.remove('rp-view-fs-on');
      document.body.classList.remove('rp-words-fullscreen-active');
    };

export let typingStatusIdleTimeout = null;

let _rpStaminaTracker = { startTime: 0, lastMinuteRecorded: 0, lastWords: 0, lastChars: 0, samples: [] };
let _rpLastTypingStamina = null;
const _rpTypingStaminaByAttempt = new Map();

function resetTypingStaminaTracker(startTime = 0) {
  _rpStaminaTracker = {
    startTime: Number(startTime) || 0,
    lastMinuteRecorded: 0,
    lastWords: 0,
    lastChars: 0,
    samples: []
  };
  if (typeof window !== 'undefined') {
    window._rpTypingMinuteSamples = _rpStaminaTracker.samples;
  }
}

function recordTypingStaminaProgress(words, chars) {
  const startMs = Number(portalState.testStartTime || 0);
  if (startMs <= 0 || portalState.isTestPaused) return;
  if (_rpStaminaTracker.startTime !== startMs) {
    resetTypingStaminaTracker(startMs);
  }
  const elapsedSec = Math.max(0, (Date.now() - startMs) / 1000);
  const completedMins = Math.floor(elapsedSec / 60);
  if (completedMins <= _rpStaminaTracker.lastMinuteRecorded) return;
  const minsSpan = completedMins - _rpStaminaTracker.lastMinuteRecorded;
  const deltaWords = Math.max(0, Number(words || 0) - _rpStaminaTracker.lastWords);
  const deltaChars = Math.max(0, Number(chars || 0) - _rpStaminaTracker.lastChars);
  const perMinWords = deltaWords / minsSpan;
  const perMinChars = deltaChars / minsSpan;
  for (let m = _rpStaminaTracker.lastMinuteRecorded + 1; m <= completedMins; m++) {
    _rpStaminaTracker.samples.push({
      minute: m,
      wpm: Math.max(0, Math.round(perMinWords)),
      chars: Math.max(0, Math.round(perMinChars))
    });
  }
  _rpStaminaTracker.lastMinuteRecorded = completedMins;
  _rpStaminaTracker.lastWords = Number(words || 0);
  _rpStaminaTracker.lastChars = Number(chars || 0);
  if (typeof window !== 'undefined') {
    window._rpTypingMinuteSamples = _rpStaminaTracker.samples.slice();
  }
}

function finalizeTypingStaminaSummary(finalWords, finalChars, totalElapsedSec, attemptKeys = [], submissionTime = '') {
  const startMs = Number(_rpStaminaTracker.startTime || portalState.testStartTime || 0);
  if (startMs <= 0) return null;
  const elapsedSec = Math.max(0, Number(totalElapsedSec || 0));
  const fullMins = Math.floor(elapsedSec / 60);
  if (fullMins > _rpStaminaTracker.lastMinuteRecorded) {
    recordTypingStaminaProgress(finalWords, finalChars);
  }
  const samples = _rpStaminaTracker.samples.slice();
  const remSec = elapsedSec - (_rpStaminaTracker.lastMinuteRecorded * 60);
  if (remSec >= 20) {
    const remWords = Math.max(0, Number(finalWords || 0) - _rpStaminaTracker.lastWords);
    const remChars = Math.max(0, Number(finalChars || 0) - _rpStaminaTracker.lastChars);
    samples.push({
      minute: _rpStaminaTracker.lastMinuteRecorded + 1,
      wpm: Math.max(0, Math.round((remWords / remSec) * 60)),
      chars: Math.max(0, Math.round((remChars / remSec) * 60)),
      partial: true
    });
  }
  if (samples.length < 2) {
    _rpLastTypingStamina = null;
    if (typeof window !== 'undefined') window._rpLastTypingStamina = null;
    return null;
  }
  let fastest = samples[0];
  let slowest = samples[0];
  let sumWpm = 0;
  for (const s of samples) {
    sumWpm += s.wpm;
    if (s.wpm > fastest.wpm) fastest = s;
    if (s.wpm < slowest.wpm) slowest = s;
  }
  const summary = {
    minutesCount: samples.length,
    fastestMin: fastest.minute,
    fastestWpm: fastest.wpm,
    slowestMin: slowest.minute,
    slowestWpm: slowest.wpm,
    dropOff: fastest.wpm - slowest.wpm,
    avgWpm: Math.round(sumWpm / samples.length),
    submissionTime: String(submissionTime || ''),
    samples
  };
  _rpLastTypingStamina = summary;
  if (typeof window !== 'undefined') window._rpLastTypingStamina = summary;
  if (_rpTypingStaminaByAttempt.size > 50) {
    const oldestKey = _rpTypingStaminaByAttempt.keys().next().value;
    if (oldestKey !== undefined) _rpTypingStaminaByAttempt.delete(oldestKey);
  }
  for (const k of attemptKeys) {
    const cleanK = String(k || '').trim();
    if (cleanK) _rpTypingStaminaByAttempt.set(cleanK, summary);
  }
  return summary;
}

export function updateLiveTypingStatusBar(statusText = 'Typing...') {
      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
      const userInput = document.getElementById('test-user-input');
      const typed = userInput ? userInput.value : '';
      const strokes = typed.length;
      // 👉 Requirement #12: 5 Strokes as One Word vs One Space as One Word
      const is5Stroke = rules.wordCountRule === '5stroke';
      const spaceCountWords = typed.trim().length > 0 ? typed.trim().split(/\s+/).filter(Boolean).length : 0;
      const words = is5Stroke ? Number((strokes / 5).toFixed(1)) : spaceCountWords;

      const elapsedMins = portalState.testStartTime > 0 ? Math.max(0.05, (Date.now() - portalState.testStartTime) / 60000) : 0.05;
      const liveWpm = portalState.testStartTime > 0 ? Math.round(words / elapsedMins) : 0;
      if (portalState.testStartTime > 0 && typed.length > 0 && !portalState.isTestPaused) {
        recordTypingStaminaProgress(words, strokes);
      }

      const ind = document.getElementById('live-typing-indicator');
      if (ind) {
        if (statusText === 'Typing...') {
          ind.style.background = '#dcfce7';
          ind.style.color = '#15803d';
          ind.innerHTML = `<i class="fa-solid fa-keyboard fa-fade"></i> Typing Active`;
        } else if (statusText === 'Paused') {
          ind.style.background = '#fef3c7';
          ind.style.color = '#b45309';
          ind.innerHTML = `<i class="fa-solid fa-pause"></i> Paused`;
        } else {
          ind.style.background = '#dbeafe';
          ind.style.color = '#1d4ed8';
          ind.innerHTML = `<i class="fa-solid fa-circle" style="font-size: 8px;"></i> ${window.escapeHtml ? window.escapeHtml(statusText) : statusText}`;
        }
      }

      const ruleBadge = document.getElementById('live-exam-rule-badge');
      if (ruleBadge) {
        // 👉 Requirement #13: Remove "(1 Space = 1 Word | Full Stop (.) Only)" from status bar when test is open
        const ruleName = rules.examDisplayName || portalState.activeTestSubtabKey || 'Standard';
        ruleBadge.innerText = `${ruleName}`;
      }

      const wEl = document.getElementById('live-stat-words');
      if (wEl) wEl.innerText = `${Math.round(words)}`;
      const allowLiveWpm = !(rules.strictExamLockApplied || rules.showLiveWpm === false || rules.hideLiveWpm === true || rules.liveWpmMode === 'off' || Boolean(window.activeScheduledLiveTestObj));
      const wpmWrapEl = document.getElementById('live-stat-wpm-wrap');
      if (wpmWrapEl) wpmWrapEl.style.display = allowLiveWpm ? 'inline-flex' : 'none';
      const sEl = document.getElementById('live-stat-strokes');
      if (sEl) sEl.innerText = strokes;
      const wpmEl = document.getElementById('live-stat-wpm');
      if (wpmEl) wpmEl.innerText = `${liveWpm} WPM`;

      const bsEl = document.getElementById('live-stat-backspaces');
      if (bsEl) {
        if (rules.backspaceMode === 'off') {
          bsEl.innerText = `${portalState.testBackspaces} (Blocked)`;
        } else if (rules.backspaceMode === 'until_space') {
          bsEl.innerText = `${portalState.testBackspaces} (Word Only)`;
        } else if (rules.backspaceMode === 'limited') {
          const lim = parseInt(rules.backspaceLimit) || 15;
          const rem = Math.max(0, lim - portalState.testBackspaces);
          bsEl.innerText = `${portalState.testBackspaces} / ${lim} (${rem} left)`;
        } else {
          bsEl.innerText = `${portalState.testBackspaces} / Unlim`;
        }
      }
      refreshActiveTestAvailableTotals();
    }

export function setActiveHindiKeyboardLayout(layoutVal) {
  const normalized = normalizeHindiKeyboardLayout(layoutVal);
  portalState.activeHindiKeyboardLayout = normalized;
  try { window.localStorage?.setItem('rp_hindi_kb_layout', normalized); } catch (_lsErr) {}
  const sel = document.getElementById('test-hindi-keyboard-layout-select');
  if (sel && sel.value !== normalized) sel.value = normalized;
  const bar = document.getElementById('test-hindi-keymap-hint-bar');
  if (bar) {
    const info = getHindiLayoutSummary(normalized);
    if (normalized === 'system') {
      bar.style.display = 'none';
      bar.innerHTML = '';
    } else {
      const chips = info.cheatSheet.map((c) => `<span style="background:var(--surface); border:1px solid var(--border); padding:1px 6px; border-radius:4px;"><code>${escapeHtml(c.key)}</code> → <strong>${escapeHtml(c.out)}</strong></span>`).join(' ');
      bar.style.display = 'flex';
      bar.innerHTML = `<span><strong>${escapeHtml(info.label)}:</strong> ${escapeHtml(info.hint)}</span><span style="display:inline-flex; gap:4px; flex-wrap:wrap;">${chips}</span>`;
    }
  }
}
window.setActiveHindiKeyboardLayout = setActiveHindiKeyboardLayout;

export function toggleActiveTestWordHighlight() {
  const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
  const nextMode = rules.highlightMode === 'on' ? 'off' : 'on';
  rules.highlightMode = nextMode;
  window.currentExamRules = rules;
  const btn = document.getElementById('test-live-highlight-toggle-btn');
  if (btn) btn.textContent = `Highlight: ${nextMode === 'on' ? 'On' : 'Off'}`;
  handleTypingInputProgress();
  showToast(nextMode === 'on' ? 'Passage word highlight turned On.' : 'Passage word highlight turned Off (Real Exam look).');
}
window.toggleActiveTestWordHighlight = toggleActiveTestWordHighlight;

export function handleTestKeyDown(event) {
  if (!event) return;
  if (portalState.isTestPaused) {
    event.preventDefault();
    updateLiveTypingStatusBar('Paused');
    return;
  }
  if (event.isComposing || event.keyCode === 229 || event.key === 'Unidentified' || (event.target && event.target.dataset && event.target.dataset.rpComposing === '1')) {
    return;
  }

  const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};

  const isBackspaceOrDelete = 
    event.key === 'Backspace' || event.key === 'Delete' || 
    event.code === 'Backspace' || event.code === 'Delete' || 
    event.keyCode === 8 || event.keyCode === 46;

  if (isBackspaceOrDelete) {
    if (rules.backspaceMode === 'off') {
      event.preventDefault();
      showToast('🚫 Backspace and Delete keys are disabled for this exam.');
      return;
    } else if (rules.backspaceMode === 'until_space') {
      const targetEl = event.target;
      if (targetEl && typeof targetEl.value === 'string') {
        const val = targetEl.value;
        const selStart = typeof targetEl.selectionStart === 'number' ? targetEl.selectionStart : val.length;
        const selEnd = typeof targetEl.selectionEnd === 'number' ? targetEl.selectionEnd : val.length;
        const lastSpaceIdx = Math.max(val.lastIndexOf(' '), val.lastIndexOf('\n'), val.lastIndexOf('\t'));
        if (selStart !== selEnd) {
          if (selStart <= lastSpaceIdx) {
            event.preventDefault();
            showToast('🚫 Backspace works only on the current word (locked once Spacebar is pressed).');
            return;
          }
        } else if (event.key === 'Backspace' || event.code === 'Backspace' || event.keyCode === 8) {
          const charBeforeCursor = selStart > 0 ? val[selStart - 1] : '';
          if (selStart <= lastSpaceIdx + 1 || /\s/.test(charBeforeCursor)) {
            event.preventDefault();
            showToast('🚫 Backspace is locked for previous words once Spacebar is clicked!');
            return;
          }
        } else if (event.key === 'Delete' || event.code === 'Delete' || event.keyCode === 46) {
          if (selStart <= lastSpaceIdx) {
            event.preventDefault();
            showToast('🚫 Modifying previous words before Spacebar is disabled.');
            return;
          }
        }
      }
      portalState.testBackspaces++;
    } else if (rules.backspaceMode === 'limited') {
      const maxAllowed = parseInt(rules.backspaceLimit) || 15;
      if (portalState.testBackspaces >= maxAllowed) {
        event.preventDefault();
        showToast(`🚫 Limited Backspace reached (${maxAllowed}/${maxAllowed} used). Further backspaces are blocked!`);
        updateLiveTypingStatusBar('Backspace Limit Reached');
        return;
      }
      portalState.testBackspaces++;
    } else {
      portalState.testBackspaces++;
    }
  }

  if (rules.funcKeysMode === 'no' && event.key && /^F([1-9]|1[0-2])$/.test(event.key)) {
    event.preventDefault();
    showToast('🚫 Function keys (F1–F12) are disabled under current exam rules.');
    return;
  }

  const activeKbLayout = normalizeHindiKeyboardLayout(
    portalState.activeHindiKeyboardLayout ||
    document.getElementById('test-hindi-keyboard-layout-select')?.value ||
    'system'
  );
  if (activeKbLayout !== 'system' && event.target && typeof event.target.value === 'string') {
    const mapped = remapHindiKey(event.key, event.code, event.shiftKey, activeKbLayout, Boolean(event.ctrlKey || event.metaKey || event.altKey));
    if (mapped && mapped.text) {
      event.preventDefault();
      const el = event.target;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
      el.value = el.value.slice(0, start) + mapped.text + el.value.slice(end);
      const nextCaret = start + mapped.text.length;
      if (typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(nextCaret, nextCaret);
      }
      if (typeof window.recordKeystrokeLatencyForHeatmap === 'function') {
        window.recordKeystrokeLatencyForHeatmap(event, 'test');
      }
      if (typeof window.triggerExamHallKeyClick === 'function') {
        window.triggerExamHallKeyClick();
      }
      handleTypingInputProgress();
      return;
    }
  }

  if (typeof window.recordKeystrokeLatencyForHeatmap === 'function') {
    window.recordKeystrokeLatencyForHeatmap(event, 'test');
  }

  if (typeof window.triggerExamHallKeyClick === 'function') {
    window.triggerExamHallKeyClick();
  }
}

export function setTestPhotoZoomPercent(zoomFactor) {
      const safeZoom = Math.max(0.5, Math.min(4.0, +(Number(zoomFactor) || 1).toFixed(2)));
      portalState.testPhotoZoom = safeZoom;
      const stage = document.getElementById('test-photo-stage');
      const wrapper = document.getElementById('test-photo-zoom-wrapper');
      const img = document.getElementById('test-pitman-img');
      const badge = document.getElementById('pitman-photo-zoom-badge');
      const pct = Math.round(safeZoom * 100);
      if (stage) {
        stage.style.textAlign = safeZoom > 1 ? 'left' : 'center';
      }
      if (wrapper) {
        wrapper.style.transform = 'none';
        wrapper.style.width = safeZoom > 1 ? `${pct}%` : '100%';
        wrapper.style.minWidth = safeZoom > 1 ? `${pct}%` : '100%';
        wrapper.style.margin = '0 auto';
      }
      if (img) {
        img.style.width = safeZoom > 1 ? '100%' : `${pct}%`;
        img.style.height = 'auto';
        img.style.maxWidth = 'none';
        img.style.maxHeight = 'none';
        img.style.margin = safeZoom > 1 ? '0' : '0 auto';
      }
      if (badge) badge.innerText = `${pct}%`;
    }
window.setTestPhotoZoomPercent = setTestPhotoZoomPercent;

export function adjustTestPhotoZoom(amount) {
      const curZoom = Number.isFinite(Number(portalState.testPhotoZoom)) && Number(portalState.testPhotoZoom) > 0
        ? Number(portalState.testPhotoZoom)
        : 1;
      setTestPhotoZoomPercent(curZoom + Number(amount || 0));
    }

export function resetTestPhotoZoom(opts = {}) {
      portalState.testPhotoZoom = 1;
      const wrapper = document.getElementById('test-photo-zoom-wrapper');
      const img = document.getElementById('test-pitman-img');
      const stage = document.getElementById('test-photo-stage');
      const badge = document.getElementById('pitman-photo-zoom-badge');
      if (wrapper) {
        wrapper.style.transform = 'none';
        wrapper.style.width = '100%';
        wrapper.style.minWidth = '100%';
      }
      if (img) {
        img.style.width = '100%';
        img.style.height = 'auto';
        img.style.maxWidth = '100%';
        img.style.maxHeight = 'none';
        img.style.objectFit = 'contain';
      }
      if (stage) {
        stage.scrollTop = 0;
        stage.scrollLeft = 0;
      }
      if (badge) badge.innerText = 'Fit Width';
      if (!opts || opts.silent !== true) {
        showToast('Pitman plate fitted to width.');
      }
    }

export function handleTypingInputProgress() {
      if (!portalState.isTypingTimerStarted) {
        portalState.isTypingTimerStarted = true;
        portalState.testStartTime = Date.now();
        resetTypingStaminaTracker(portalState.testStartTime);
        startTestTimer(portalState.testDurationMinutes * 60);
      }

      updateLiveTypingStatusBar('Typing...');
      if (typingStatusIdleTimeout) clearTimeout(typingStatusIdleTimeout);
      typingStatusIdleTimeout = setTimeout(() => {
        if (!portalState.isTestPaused) updateLiveTypingStatusBar('Idle');
      }, 2200);

      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey);
      if (!rules) return;

      const userInput = document.getElementById('test-user-input');
      const passageContainer = document.getElementById('test-material-passage-text');
      if (!userInput || !passageContainer) return;

      const typed = userInput.value;
      if (typeof window.recordInputCharLatencyFallback === 'function') {
        window.recordInputCharLatencyFallback(typed);
      }
      const ref = String(portalState.currentReferenceText || '');
      const activeIdx = Math.min(typed.length, Math.max(0, ref.length - 1));

      if (rules.highlightMode === 'on') {
        const seg = computeTypingHighlightSegments(ref, typed.length);
        let beforeSpan = passageContainer.firstElementChild;
        let activeSpan = beforeSpan ? beforeSpan.nextElementSibling : null;
        let afterSpan = activeSpan ? activeSpan.nextElementSibling : null;
        const hasFastTriple = Boolean(
          passageContainer.dataset.rpFastHighlight === '1' &&
          beforeSpan &&
          activeSpan &&
          activeSpan.id === 'rp-active-typing-char' &&
          afterSpan &&
          passageContainer.childElementCount === 3
        );
        if (!hasFastTriple) {
          passageContainer.textContent = '';
          beforeSpan = document.createElement('span');
          beforeSpan.style.color = 'var(--text-muted)';
          activeSpan = document.createElement('span');
          activeSpan.id = 'rp-active-typing-char';
          afterSpan = document.createElement('span');
          passageContainer.append(beforeSpan, activeSpan, afterSpan);
          passageContainer.dataset.rpFastHighlight = '1';
        }
        if (beforeSpan.textContent !== seg.beforeText) beforeSpan.textContent = seg.beforeText;
        if (activeSpan.textContent !== seg.activeChar) activeSpan.textContent = seg.activeChar;
        const nextActiveStyle = seg.activeIsCompleted
          ? 'color: var(--text-muted);'
          : 'border-bottom: 2px solid var(--primary); font-weight: 700;';
        if (activeSpan.getAttribute('style') !== nextActiveStyle) {
          activeSpan.setAttribute('style', nextActiveStyle);
        }
        if (afterSpan.textContent !== seg.afterText) afterSpan.textContent = seg.afterText;
      } else if (passageContainer.dataset.rpFastHighlight === '1') {
        passageContainer.dataset.rpFastHighlight = '';
        passageContainer.textContent = ref;
      }

      const paraWarnEl = document.getElementById('test-para-align-warning');
      if (paraWarnEl && ref.includes('\n')) {
        const expectedParas = (ref.slice(0, typed.length).match(/\n+/g) || []).length;
        const typedParas = (typed.match(/\n+/g) || []).length;
        const missingParas = Math.max(0, expectedParas - typedParas);
        if (missingParas > 0) {
          paraWarnEl.style.display = 'inline-block';
          paraWarnEl.textContent = `Missing ${missingParas} Para Break (↵ Enter)`;
        } else {
          paraWarnEl.style.display = 'none';
        }
      } else if (paraWarnEl) {
        paraWarnEl.style.display = 'none';
      }

      if (rules.autoScrollMode === 'on') {
        if (window.__rpTypingAutoScrollRaf) {
          cancelAnimationFrame(window.__rpTypingAutoScrollRaf);
        }
        window.__rpTypingAutoScrollRaf = requestAnimationFrame(() => {
          window.__rpTypingAutoScrollRaf = 0;
          const behavior = String(rules.autoScrollBehavior || 'line').toLowerCase();
          const activeSpan = document.getElementById('rp-active-typing-char');
          if (activeSpan) {
            const cRect = passageContainer.getBoundingClientRect();
            const sRect = activeSpan.getBoundingClientRect();
            const relTop = (sRect.top - cRect.top) + passageContainer.scrollTop;
            const lineH = Math.max(18, Math.round(sRect.height || parseFloat(getComputedStyle(passageContainer).lineHeight) || 26));
            const viewH = passageContainer.clientHeight || 200;

            if (behavior === 'screen') {
              const cursorScreenBottom = sRect.bottom - cRect.top;
              const cursorScreenTop = sRect.top - cRect.top;
              if (cursorScreenBottom > viewH - Math.round(lineH * 1.1)) {
                const targetTop = Math.max(0, relTop - Math.round(lineH * 0.6));
                passageContainer.scrollTo({ top: targetTop, behavior: 'smooth' });
              } else if (cursorScreenTop < 0) {
                passageContainer.scrollTo({ top: Math.max(0, relTop - Math.round(viewH * 0.5)), behavior: 'smooth' });
              }
            } else {
              const currentLineNum = Math.floor(relTop / lineH);
              if (window.__rpLastAutoScrollLine !== currentLineNum) {
                window.__rpLastAutoScrollLine = currentLineNum;
                const desiredTop = Math.max(0, relTop - Math.round(lineH * 1.4));
                passageContainer.scrollTo({ top: desiredTop, behavior: 'smooth' });
              }
            }
          } else if (ref.length > 0) {
            const progress = Math.min(1, typed.length / ref.length);
            const maxScroll = Math.max(0, passageContainer.scrollHeight - passageContainer.clientHeight);
            if (behavior === 'screen') {
              const pageH = Math.max(80, passageContainer.clientHeight - 28);
              const targetScreen = Math.floor((progress * maxScroll) / pageH) * pageH;
              if (Math.abs(passageContainer.scrollTop - targetScreen) >= pageH * 0.85) {
                passageContainer.scrollTo({ top: targetScreen, behavior: 'smooth' });
              }
            } else {
              passageContainer.scrollTo({ top: Math.round(progress * maxScroll), behavior: 'smooth' });
            }
          }
        });
      }
    }

const _RP_ENROLL_FILTER_STORE_KEY = 'rp_enroll_filters_v1';

function _loadEnrollFilterStore() {
      if (portalState.enrollmentFilterByTab && typeof portalState.enrollmentFilterByTab === 'object') {
        return portalState.enrollmentFilterByTab;
      }
      let parsed = {};
      try {
        const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(_RP_ENROLL_FILTER_STORE_KEY) : '';
        if (raw) {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') parsed = obj;
        }
      } catch (_e) {}
      portalState.enrollmentFilterByTab = parsed;
      return parsed;
    }

function _saveEnrollFilterStore(store) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(_RP_ENROLL_FILTER_STORE_KEY, JSON.stringify(store || {}));
        }
      } catch (_e) {}
    }

export function getCatalogEnrollmentFilter(tabKey) {
      const store = _loadEnrollFilterStore();
      const val = String(store[String(tabKey || '').toLowerCase()] || 'ALL').toUpperCase();
      return ['ALL', 'ENROLLED', 'FREE', 'NOT_ENROLLED'].includes(val) ? val : 'ALL';
    }

export function getEnrollmentFilterBucket(accessLevel, perms) {
      const acc = String(accessLevel || 'public').toLowerCase().trim();
      if (acc === 'public' || acc === 'free') return 'FREE';
      if (perms && perms.canView) return 'ENROLLED';
      return 'NOT_ENROLLED';
    }

export function openEnrollForBatch(batchName, fallbackRoleLabel = 'this content') {
      const isLoggedIn = typeof portalState.currentUser === 'object' && Boolean(portalState.currentUser);
      if (!isLoggedIn) {
        showToast(`Please log in to enroll and access ${fallbackRoleLabel || 'this content'}.`);
        return;
      }
      const cleanBatch = String(batchName || '').replace(/^batch\s*:\s*/i, '').trim();
      window._rpPendingEnrollBatch = cleanBatch;
      if (typeof navigateTo === 'function') {
        navigateTo('buy-plans');
      } else if (typeof window.navigateTo === 'function') {
        window.navigateTo('buy-plans');
      }
    }

export function renderCatalogEmptyState(tabKey, titleText = 'No matching items found', subtitleText = 'Try adjusting your search keyword, category, or access filter.') {
      const key = String(tabKey || '').toLowerCase().trim();
      return `<div class="card rp-catalog-empty-card" style="grid-column: 1 / -1; text-align: center; padding: 30px 18px; border: 1.5px dashed var(--border); background: var(--background);">
        <div style="font-size: 14.5px; font-weight: 800; color: var(--secondary); margin-bottom: 4px;">${escapeHtml(titleText)}</div>
        <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 12px;">${escapeHtml(subtitleText)}</div>
        <button type="button" class="btn btn-secondary btn-sm" style="font-weight: 700;" onclick="resetCatalogFilters('${escapeHtml(key)}')">
          <i class="fa-solid fa-rotate-left"></i> Reset Search &amp; Filters
        </button>
      </div>`;
    }

export function resetCatalogFilters(tabKey) {
      const key = String(tabKey || '').toLowerCase().trim();
      const store = _loadEnrollFilterStore();
      store[key] = 'ALL';
      _saveEnrollFilterStore(store);

      if (key === 'audio' || key === 'pdf' || key === 'pitman' || key === 'videocourse' || key === 'cbttest') {
        const searchEl = document.getElementById(`${key}-search-input`);
        if (searchEl) { searchEl.value = ''; syncCatalogSearchClearBtn(searchEl); }
      } else if (key === 'words') {
        const ws = document.getElementById('words-search');
        if (ws) { ws.value = ''; syncCatalogSearchClearBtn(ws); }
        const wc = document.getElementById('words-category-filter');
        if (wc) wc.value = 'ALL';
        portalState.selectedAlphabet = 'ALL';
        portalState.selectedCategoryFilter = 'ALL';
        const wl = document.getElementById('words-letter-select');
        if (wl) wl.value = 'ALL';
        document.querySelectorAll('#alphabet-bar .alpha-btn').forEach((b) => {
          b.classList.toggle('active', String(b.textContent || '').trim().toUpperCase() === 'ALL');
        });
      } else if (key === 'learningtyping') {
        const ls = document.getElementById('learning-passages-search-input');
        if (ls) { ls.value = ''; syncCatalogSearchClearBtn(ls); }
        const ll = document.getElementById('learning-passages-category-select');
        if (ll) ll.value = 'ALL';
        window.__activeLearningPassagesSubtab = 'ALL';
      }

      if (portalState.currentSubtabFilter && (key === 'audio' || key === 'pdf' || key === 'pitman' || key === 'videocourse')) {
        portalState.currentSubtabFilter[key] = 'ALL';
        const subBar = document.getElementById(`${key}-subtabs`);
        if (subBar) {
          subBar.querySelectorAll('.subtab-btn').forEach((b, idx) => b.classList.toggle('active', idx === 0));
        }
      }
      if (typeof window.clearExtraCatalogToggleFilters === 'function') {
        window.clearExtraCatalogToggleFilters(key);
      }
      const sortEl = document.getElementById(key === 'learningtyping' ? 'learning-passages-sort-select' : `${key}-sort-select`);
      if (sortEl && sortEl.options && sortEl.options.length > 0) {
        sortEl.selectedIndex = 0;
      }
      if (key === 'cbttest' && typeof window.filterCbtCatalogByCategory === 'function') {
        window.filterCbtCatalogByCategory('ALL');
        return;
      }
      setCatalogEnrollmentFilter(key, 'ALL');
    }

const _RP_SEARCH_INPUT_MAP = {
      audio: 'audio-search-input',
      pdf: 'pdf-search-input',
      pitman: 'pitman-search-input',
      words: 'words-search',
      learningtyping: 'learning-passages-search-input',
      cbttest: 'cbttest-search-input',
      videocourse: 'videocourse-search-input'
    };

export function syncCatalogSearchClearBtn(inputEl) {
      if (!inputEl) return;
      const wrap = inputEl.closest ? inputEl.closest('.rp-search-wrap') : null;
      if (!wrap) return;
      const hasVal = String(inputEl.value || '').length > 0;
      wrap.classList.toggle('has-value', hasVal);
      const clearBtn = wrap.querySelector('.rp-search-clear-btn');
      if (clearBtn) clearBtn.hidden = !hasVal;
    }

export function clearCatalogSearch(inputId, tabKey) {
      const inputEl = document.getElementById(inputId);
      if (!inputEl) return;
      inputEl.value = '';
      syncCatalogSearchClearBtn(inputEl);
      const key = String(tabKey || '').toLowerCase().trim();
      if (key === 'audio' || key === 'pdf' || key === 'pitman' || key === 'videocourse') {
        if (typeof window.activateAllSubtabs === 'function') {
          window.activateAllSubtabs(key);
        } else if (key === 'audio' || key === 'pdf') {
          renderMaterialsList(key, (portalState.currentSubtabFilter && portalState.currentSubtabFilter[key]) || 'ALL');
        } else if (key === 'pitman') {
          renderPitmanList((portalState.currentSubtabFilter && portalState.currentSubtabFilter.pitman) || 'ALL');
        } else if (typeof window.renderVideoCourseList === 'function') {
          window.renderVideoCourseList((portalState.currentSubtabFilter && portalState.currentSubtabFilter.videocourse) || 'ALL');
        }
      } else if (key === 'words') {
        if (typeof window.activateAllSubtabs === 'function') window.activateAllSubtabs('word');
        else renderWords(false, false);
      } else if (key === 'learningtyping' && typeof window.renderLearningUploadedExercisesGrid === 'function') {
        window.renderLearningUploadedExercisesGrid();
      } else if (key === 'cbttest' && typeof window.renderCbtTestCatalog === 'function') {
        window.renderCbtTestCatalog();
      }
      try { inputEl.focus(); } catch (_e) {}
    }

export function toggleCatalogFiltersDrawer(tabKey, btnEl, forceOpen) {
      const key = String(tabKey || '').toLowerCase().trim();
      const card = document.querySelector(`.rp-catalog-header-card[data-catalog-tab="${key}"]`);
      if (!card) return false;
      const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : !card.classList.contains('is-filters-open');
      card.classList.toggle('is-filters-open', shouldOpen);
      const toggleBtn = btnEl || document.getElementById(`${key}-filters-toggle-btn`);
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
      return shouldOpen;
    }

export function updateCatalogMobileFilterCount(tabKey) {
      const key = String(tabKey || '').toLowerCase().trim();
      const badgeEl = document.getElementById(`${key}-filters-active-count`);
      if (!badgeEl) return 0;
      let count = 0;
      const searchId = _RP_SEARCH_INPUT_MAP[key];
      const searchEl = searchId ? document.getElementById(searchId) : null;
      if (searchEl && String(searchEl.value || '').trim().length > 0) count++;
      if (getCatalogEnrollmentFilter(key) !== 'ALL') count++;
      if (key === 'words') {
        const catVal = document.getElementById('words-category-filter')?.value || 'ALL';
        if (catVal && catVal !== 'ALL') count++;
        if (portalState.selectedAlphabet && portalState.selectedAlphabet !== 'ALL') count++;
      } else if (key === 'learningtyping') {
        const ltSub = String(window.__activeLearningPassagesSubtab || 'ALL').toUpperCase();
        if (ltSub !== 'ALL') count++;
      } else if (key === 'cbttest') {
        const cbtSub = String(window.__activeCbtCategoryFilter || portalState.currentSubtabFilter?.cbttest || 'ALL').toUpperCase();
        if (cbtSub !== 'ALL') count++;
      } else if (portalState.currentSubtabFilter && portalState.currentSubtabFilter[key] && String(portalState.currentSubtabFilter[key]).toUpperCase() !== 'ALL') {
        count++;
      }
      if (typeof window.isUnattemptedOnlyFilterActive === 'function' && window.isUnattemptedOnlyFilterActive(key)) {
        count++;
      }
      if (typeof window.isSavedOnlyFilterActive === 'function' && window.isSavedOnlyFilterActive(key)) {
        count++;
      }
      badgeEl.textContent = String(count);
      badgeEl.style.display = count > 0 ? 'inline-flex' : 'none';
      if (typeof window.renderMobileActiveFilterChips === 'function') {
        window.renderMobileActiveFilterChips(key);
      }
      return count;
    }

let _rpSrAnnounceTimer = null;
const _rpSrLastMessageByTab = {};
const _RP_TAB_NOUN_MAP = {
      audio: 'audio dictations',
      pdf: 'PDFs',
      pitman: 'Pitman exercises',
      words: 'words',
      learningtyping: 'typing passages',
      cbttest: 'CBT mock exams',
      videocourse: 'video courses'
    };

export function announceCatalogResultCount(tabKey, visibleCount, totalCount) {
      if (typeof document === 'undefined') return;
      const key = String(tabKey || '').toLowerCase().trim();
      const noun = _RP_TAB_NOUN_MAP[key] || 'items';
      const vis = Math.max(0, Number(visibleCount) || 0);
      const tot = Math.max(vis, Number(totalCount) || 0);
      const msg = vis === 0
        ? `No ${noun} match the current filters.`
        : (vis === tot
            ? `Showing all ${vis.toLocaleString()} ${noun}.`
            : `Showing ${vis.toLocaleString()} of ${tot.toLocaleString()} ${noun}.`);
      if (_rpSrLastMessageByTab[key] === msg) return;
      _rpSrLastMessageByTab[key] = msg;
      let region = document.getElementById('rp-sr-catalog-announcer');
      if (!region && document.body) {
        region = document.createElement('div');
        region.id = 'rp-sr-catalog-announcer';
        region.className = 'rp-sr-only';
        region.setAttribute('role', 'status');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
        document.body.appendChild(region);
      }
      if (!region) return;
      if (_rpSrAnnounceTimer) clearTimeout(_rpSrAnnounceTimer);
      _rpSrAnnounceTimer = setTimeout(() => {
        region.textContent = '';
        requestAnimationFrame(() => { region.textContent = msg; });
      }, 180);
    }

export function getBatchEnrollPreviewHint(batchName, fallbackRoleLabel = '') {
      const cfg = (typeof window !== 'undefined' && typeof window.getResolvedFeeConfig === 'function')
        ? window.getResolvedFeeConfig()
        : (portalState.globalData && portalState.globalData.feeConfig ? portalState.globalData.feeConfig : null);
      if (!cfg || typeof cfg !== 'object') return '';
      const cleanBatch = String(batchName || fallbackRoleLabel || '').replace(/^batch\s*:\s*/i, '').trim();
      const cleanKey = cleanBatch.toLowerCase();
      let minPlan = null;
      const batchPlansObj = cfg.batchPlans && typeof cfg.batchPlans === 'object' ? cfg.batchPlans : {};
      const planKeys = Object.keys(batchPlansObj);
      let matchedPlans = [];
      if (cleanKey) {
        const exactKey = planKeys.find((k) => k.trim().toLowerCase() === cleanKey);
        const fuzzyKey = exactKey || planKeys.find((k) => k.trim().toLowerCase().includes(cleanKey) || cleanKey.includes(k.trim().toLowerCase()));
        if (fuzzyKey && Array.isArray(batchPlansObj[fuzzyKey])) matchedPlans = batchPlansObj[fuzzyKey];
      }
      for (let i = 0; i < matchedPlans.length; i++) {
        const p = matchedPlans[i];
        const amt = Math.max(0, Number(p && p.amount) || 0);
        if (!minPlan || (amt > 0 && (minPlan.amount <= 0 || amt < minPlan.amount))) {
          minPlan = { amount: amt, days: Math.max(1, Number(p && p.validityDays) || 0) };
        }
      }
      const memberPlans = Array.isArray(cfg.memberPlans) ? cfg.memberPlans : [];
      const includedInMemberPass = memberPlans.some((mp) => {
        const scope = String(mp && mp.accessScope || '').toUpperCase();
        if (scope === 'ALL_PAST_CURRENT_UPCOMING' || scope === 'CURRENT_AND_UPCOMING') return true;
        if (!cleanKey) return false;
        const incList = Array.isArray(mp && mp.includedBatchesList) ? mp.includedBatchesList : [];
        return incList.some((b) => String(b || '').trim().toLowerCase() === cleanKey);
      });
      const formatValidity = (days) => {
        if (!days || days <= 0) return '';
        if (days === 365 || days === 366) return '1 Yr';
        if (days % 30 === 0 && days >= 30 && days < 360) return `${days / 30} Mo`;
        return `${days}d`;
      };
      const parts = [];
      if (minPlan && minPlan.amount > 0) {
        const valStr = formatValidity(minPlan.days);
        parts.push(`From \u20B9${minPlan.amount.toLocaleString('en-IN')}${valStr ? ' · ' + valStr : ''}`);
      } else if (minPlan && minPlan.amount === 0 && matchedPlans.length > 0) {
        parts.push('Free Trial Available');
      }
      if (includedInMemberPass) {
        parts.push(parts.length > 0 ? 'or Member Pass' : 'Included in Member Pass');
      }
      if (parts.length === 0) return '';
      return `<div class="rp-batch-preview-hint"><i class="fa-solid fa-tag" aria-hidden="true"></i><span>${escapeHtml(parts.join(' · '))}</span></div>`;
    }

function _ensureCatalogSearchSlashShortcut() {
      if (typeof document === 'undefined' || window._rpCatalogSlashBound) return;
      window._rpCatalogSlashBound = true;
      document.addEventListener('keydown', (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229 || !ev.key) return;
        const target = ev.target;
        const tag = target && target.tagName ? target.tagName.toUpperCase() : '';
        // #15 Smart catalog "Reset Only Search": Escape inside any of the 7 catalog search boxes clears only search text
        if (ev.key === 'Escape' && tag === 'INPUT' && target && target.id) {
          const matchedEntry = Object.entries(_RP_SEARCH_INPUT_MAP).find(([, id]) => id === target.id);
          if (matchedEntry && String(target.value || '').length > 0) {
            ev.preventDefault();
            ev.stopPropagation();
            clearCatalogSearch(target.id, matchedEntry[0]);
            return;
          }
        }
        if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;
        if (window.isCbtExamActive || document.body.classList.contains('cbt-exam-fullscreen-lock') || document.body.classList.contains('rp-modal-scroll-locked')) return;
        const activeTab = String(portalState.activeTab || '').toLowerCase().trim();
        const inputId = _RP_SEARCH_INPUT_MAP[activeTab];
        if (!inputId) return;
        const inputEl = document.getElementById(inputId);
        if (!inputEl) return;
        // On mobile with collapsed Filters drawer, open it before focusing
        const headerCard = document.querySelector(`.rp-catalog-header-card[data-catalog-tab="${activeTab}"]`);
        if (headerCard && window.innerWidth <= 640 && !headerCard.classList.contains('is-filters-open')) {
          toggleCatalogFiltersDrawer(activeTab, null, true);
        }
        // On Touch-Typing, skip if Uploaded Passages section is hidden
        if (activeTab === 'learningtyping') {
          const sec = document.getElementById('learning-section-passages-card');
          if (!sec || sec.style.display === 'none') return;
        }
        ev.preventDefault();
        try {
          inputEl.focus({ preventScroll: false });
          inputEl.select();
        } catch (_e) {}
      });
    }
if (typeof window !== 'undefined') {
      window.syncCatalogSearchClearBtn = syncCatalogSearchClearBtn;
      window.clearCatalogSearch = clearCatalogSearch;
      window.toggleCatalogFiltersDrawer = toggleCatalogFiltersDrawer;
      window.updateCatalogMobileFilterCount = updateCatalogMobileFilterCount;
      window.announceCatalogResultCount = announceCatalogResultCount;
      window.getBatchEnrollPreviewHint = getBatchEnrollPreviewHint;
      window.openEnrollForBatch = openEnrollForBatch;
      window.resetCatalogFilters = resetCatalogFilters;
      window.getAttemptSummaryForItem = getAttemptSummaryForItem;
      window.getCatalogEnrollmentFilter = getCatalogEnrollmentFilter;
      window.setCatalogEnrollmentFilter = setCatalogEnrollmentFilter;
      _ensureCatalogSearchSlashShortcut();
    }

let _rpAttemptIndexCache = { len: -1, lastSig: '', byId: new Map(), byTitle: new Map() };

function _ensureAttemptIndex() {
      const hist = Array.isArray(portalState.globalData?.testHistory)
        ? portalState.globalData.testHistory
        : (Array.isArray(portalState.testHistoryData) ? portalState.testHistoryData : []);
      const last = hist.length > 0 ? hist[hist.length - 1] : null;
      const lastSig = last ? `${last.HistoryID || last.historyId || ''}|${last.Date || last.date || ''}|${last.AccuracyPercentage || last.Accuracy || ''}` : '';
      if (_rpAttemptIndexCache.len === hist.length && _rpAttemptIndexCache.lastSig === lastSig) {
        return _rpAttemptIndexCache;
      }
      const byId = new Map();
      const byTitle = new Map();
      const upsert = (map, k, acc, spd) => {
        if (!k) return;
        const prev = map.get(k);
        if (!prev) {
          map.set(k, { count: 1, bestAccuracy: acc, bestSpeed: spd });
        } else {
          prev.count += 1;
          if (acc !== null && (prev.bestAccuracy === null || acc > prev.bestAccuracy)) prev.bestAccuracy = acc;
          if (spd !== null && (prev.bestSpeed === null || spd > prev.bestSpeed)) prev.bestSpeed = spd;
        }
      };
      for (let i = 0; i < hist.length; i++) {
        const h = hist[i];
        if (!h) continue;
        const rawAcc = parseFloat(String(h.AccuracyPercentage ?? h.accuracyPercentage ?? h.Accuracy ?? h.accuracy ?? '').replace(/[^0-9.\-]/g, ''));
        const acc = Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 100 ? Math.round(rawAcc * 10) / 10 : null;
        const rawSpd = parseFloat(String(h.NetSpeed ?? h.netSpeed ?? h.NetWPM ?? h.netWpm ?? '').replace(/[^0-9.\-]/g, ''));
        const spd = Number.isFinite(rawSpd) && rawSpd >= 0 ? Math.round(rawSpd) : null;
        const mId = String(h.MaterialID || h.materialId || '').trim().toLowerCase();
        if (mId && mId !== '-') upsert(byId, mId, acc, spd);
        const titleKey = String(h.PassageTitle || h.passageTitle || h.Title || '').replace(/^master\s+passage:\s*/i, '').trim().toLowerCase();
        if (titleKey && titleKey !== '-') upsert(byTitle, titleKey, acc, spd);
      }
      _rpAttemptIndexCache = { len: hist.length, lastSig, byId, byTitle };
      return _rpAttemptIndexCache;
    }

export function getAttemptSummaryForItem(item) {
      if (!item) return null;
      const idx = _ensureAttemptIndex();
      const idKey = String(item.ID || item.id || '').trim().toLowerCase();
      const titleKey = String(item.Title || item.title || item.Name || '').replace(/^master\s+passage:\s*/i, '').trim().toLowerCase();
      const rec = (idKey && idx.byId.get(idKey)) || (titleKey && idx.byTitle.get(titleKey)) || null;
      if (!rec || rec.count <= 0) return null;
      const label = rec.bestAccuracy !== null
        ? `Attempted · ${rec.bestAccuracy}%`
        : (rec.count > 1 ? `Attempted (${rec.count}×)` : 'Attempted');
      return {
        count: rec.count,
        bestAccuracy: rec.bestAccuracy,
        bestSpeed: rec.bestSpeed,
        label,
        html: `<span class="rp-attempted-badge" title="Best Accuracy: ${rec.bestAccuracy !== null ? rec.bestAccuracy + '%' : 'N/A'} · Attempts: ${rec.count}"><i class="fa-solid fa-circle-check"></i> ${escapeHtml(label)}</span>`
      };
    }

export function applyCatalogEnrollmentFilter(tabKey, list, getBucketFn) {
      const key = String(tabKey || '').toLowerCase();
      const activeFilter = getCatalogEnrollmentFilter(key);
      const arr = Array.isArray(list) ? list : [];
      const counts = { ALL: arr.length, ENROLLED: 0, FREE: 0, NOT_ENROLLED: 0 };
      const filtered = [];
      for (let i = 0; i < arr.length; i++) {
        const entry = arr[i];
        const bucket = getBucketFn(entry);
        if (bucket === 'FREE') counts.FREE++;
        else if (bucket === 'ENROLLED') counts.ENROLLED++;
        else counts.NOT_ENROLLED++;
        if (activeFilter === 'ALL' || activeFilter === bucket) {
          filtered.push(entry);
        }
      }
      const bar = document.getElementById(`${key}-enroll-filter-bar`);
      if (bar) {
        bar.querySelectorAll('.rp-enroll-filter-pill').forEach((btn) => {
          const f = String(btn.dataset.enrollFilter || 'ALL').toUpperCase();
          btn.classList.toggle('active', f === activeFilter);
          const countEl = btn.querySelector('.rp-ef-count');
          if (countEl && typeof counts[f] === 'number') {
            countEl.textContent = `(${counts[f].toLocaleString()})`;
          }
        });
      }
      const sel = document.getElementById(`${key}-enroll-filter-select`);
      if (sel) {
        const labels = {
          ALL: `Access: All (${counts.ALL.toLocaleString()})`,
          ENROLLED: `Enrolled (${counts.ENROLLED.toLocaleString()})`,
          FREE: `Free (${counts.FREE.toLocaleString()})`,
          NOT_ENROLLED: `Not Enrolled (${counts.NOT_ENROLLED.toLocaleString()})`
        };
        Array.from(sel.options).forEach((opt) => {
          const k = String(opt.value || 'ALL').toUpperCase();
          if (labels[k]) opt.textContent = labels[k];
        });
        if (sel.value !== activeFilter) sel.value = activeFilter;
      }
      updateCatalogMobileFilterCount(key);
      announceCatalogResultCount(key, filtered.length, arr.length);
      return filtered;
    }

export function setCatalogEnrollmentFilter(tabKey, filterVal, btnEl) {
      const key = String(tabKey || '').toLowerCase().trim();
      const val = String(filterVal || 'ALL').toUpperCase().trim();
      const normalized = ['ALL', 'ENROLLED', 'FREE', 'NOT_ENROLLED'].includes(val) ? val : 'ALL';
      const store = _loadEnrollFilterStore();
      store[key] = normalized;
      _saveEnrollFilterStore(store);
      const bar = document.getElementById(`${key}-enroll-filter-bar`);
      if (bar) {
        bar.querySelectorAll('.rp-enroll-filter-pill').forEach((b) => {
          b.classList.toggle('active', String(b.dataset.enrollFilter || '').toUpperCase() === normalized);
        });
      } else if (btnEl) {
        btnEl.classList.add('active');
      }
      const sel = document.getElementById(`${key}-enroll-filter-select`);
      if (sel && sel.value !== normalized) sel.value = normalized;
      if (key === 'audio' || key === 'pdf') {
        const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter[key]) || 'ALL';
        renderMaterialsList(key, sub);
      } else if (key === 'pitman') {
        const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter.pitman) || 'ALL';
        renderPitmanList(sub);
      } else if (key === 'words') {
        renderWords(false, false);
      } else if (key === 'videocourse' && typeof window.renderVideoCourseList === 'function') {
        const sub = (portalState.currentSubtabFilter && portalState.currentSubtabFilter.videocourse) || 'ALL';
        window.renderVideoCourseList(sub);
      } else if (key === 'learningtyping' && typeof window.renderLearningUploadedExercisesGrid === 'function') {
        window.renderLearningUploadedExercisesGrid();
      } else if (key === 'cbttest' && typeof window.renderCbtTestCatalog === 'function') {
        window.renderCbtTestCatalog();
      }
    }

export function renderPitmanList(filterSubtab = 'ALL') {
      const grid = document.getElementById('pitman-grid');
      if (!grid) return;

      let items = (portalState.materialsData || []).filter(m => m && isMaterialPublishedAndVisible(m) && isMaterialTypeMatch(m.Type || m.type, 'pitman'));
      const searchInput = document.getElementById('pitman-search-input');
      const searchQuery = searchInput ? searchInput.value.toLowerCase().trim() : '';

      if (filterSubtab !== 'ALL' && !searchQuery) {
        const normFilter = String(filterSubtab).trim().toLowerCase();
        items = items.filter(m => {
          const subRaw = String(m.Subtab || m.subtab || '').trim();
          const catRaw = String(m.Category || m.category || '').trim();
          const resolved = (subRaw && subRaw !== '-') ? subRaw : ((catRaw && catRaw !== '-') ? catRaw : 'General');
          return resolved.toLowerCase() === normFilter;
        });
      }

      if (searchQuery) {
        items = items.filter(m => 
          String(m.Title ?? '').toLowerCase().includes(searchQuery) ||
          String(m.Subtab ?? '').toLowerCase().includes(searchQuery) ||
          String(m.Category ?? '').toLowerCase().includes(searchQuery)
        );
      }

      items = sortMaterialsLatestFirst(items);
      items = applyCatalogEnrollmentFilter('pitman', items, (m) => {
        const acc = String(m.AccessLevel || 'public').toLowerCase();
        return getEnrollmentFilterBucket(acc, checkMaterialAccessPermissions(acc, m));
      });
      if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
        items = window.applyCatalogExtraFiltersAndSort('pitman', items, {
          sortSelectId: 'pitman-sort-select',
          getLengthFn: (m) => countMasterPassageWords(m.ContentOrUrl) || Number(m.WordCount ?? m.wordCount ?? 0) || 0
        });
      }
      grid.classList.toggle('rp-single-card-grid', items.length === 1);
      if (items.length === 0) {
        const isPitLoading = (typeof window.isMaterialTypeLoading === 'function')
          ? window.isMaterialTypeLoading('pitman', { itemCount: 0, hasActiveFilter: Boolean(searchQuery || filterSubtab !== 'ALL') })
          : Boolean(window.isPortalDataLoading);
        if (isPitLoading) {
          grid.innerHTML = `<div class="rp-catalog-loading-state" style="grid-column: 1 / -1; text-align:center; padding:36px 18px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-spinner fa-spin" style="color:var(--primary); margin-right:8px;"></i> Loading Pitman exercises…</div>`;
          return;
        }
        const pitEmptyOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
        const hasAnyMaterials = Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0;
        if (pitEmptyOffline && !hasAnyMaterials && typeof window.renderCatalogRetryState === 'function') {
          grid.innerHTML = window.renderCatalogRetryState('pitman');
        } else {
          grid.innerHTML = renderCatalogEmptyState('pitman', 'No matching Pitman exercises found', 'Try adjusting your search, category, or access filter.');
        }
        return;
      }

      streamRenderCardsToContainer(grid, items, (item) => {
        const card = document.createElement('div');
        card.className = 'card';
        
        const rawLogo = String(item.LogoUrl || '').trim();
        const isVideoLink = (u) => /\.(mp4|webm|mkv|mov|avi|m3u8)(\?.*)?$/i.test(u) || /youtube\.com|youtu\.be|vimeo\.com/i.test(u);
        const isImageUrlLike = (u) => Boolean(u && u !== '-' && (/^https?:\/\/|^data:image\/|^\/|^\./i.test(u)) && !isVideoLink(u));
        // Pitman card thumbnail uses optional Book Cover / LogoUrl, defaulting to the official portal logo so it never duplicates the exercise plate (ThumbnailUrl)
        const logoTarget = isImageUrlLike(rawLogo) ? rawLogo : DEFAULT_LOGO_URL;
        
        const thumbUrl = getUniversalUrl(logoTarget, 'image');
        const subtabStr = (item.Subtab !== undefined && item.Subtab !== null && String(item.Subtab).trim() !== '' && String(item.Subtab).trim() !== '-')
          ? String(item.Subtab).trim()
          : 'General';
        const escPitmanJsAttr = (val) => escapeHtml(String(val ?? '')
          .replace(/\\/g, '\\\\')
          .replace(/'/g, "\\'")
          .replace(/\r/g, '\\r')
          .replace(/\n/g, '\\n')
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029'));
        const displayTitle = String(item.Title ?? item.Name ?? item.Word ?? '-');
        const safeTitleHtml = escapeHtml(displayTitle);
        const safeSubtabHtml = escapeHtml(subtabStr);
        const safeTitle = escPitmanJsAttr(displayTitle);
        const pitmanWordsCount = countMasterPassageWords(item.ContentOrUrl) || Number(item.WordCount ?? item.wordCount ?? 0) || 0;
        const pitmanStrokesCount = countMasterPassageStrokes(item.ContentOrUrl) || Number(item.StrokeCount ?? item.strokeCount ?? 0) || 0;
        const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
        const batchBadgeStr = perms.targetBatch ? ` • ${escapeHtml(perms.targetBatch)}` : '';
        const safeRoleLabelHtml = escapeHtml(perms.requiredRoleLabel || '');
        const safeRoleLabelJs = escPitmanJsAttr(perms.requiredRoleLabel || '');
        const pitmanMatId = escPitmanJsAttr(item.ID || item.id || '');
        const rawPitmanDlUrl = String(item.ThumbnailUrl || item.ContentOrUrl || item.Url || '').trim();
        const sanitizedPitmanDlUrl = (rawPitmanDlUrl && typeof window.rpSanitizeUrl === 'function')
          ? window.rpSanitizeUrl(rawPitmanDlUrl)
          : rawPitmanDlUrl;
        const safeUrl = escPitmanJsAttr(sanitizedPitmanDlUrl);
        const safeBatchJs = escPitmanJsAttr(perms.targetBatch || '');
        const isPitmanSyncing = Boolean(window.isPortalDataLoading) && !isMaterialPayloadHydrated(item, 'pitman');

        const pitmanEnrollLabel = getStudentMaterialAccessLabel(item.AccessLevel, perms);
        const pitmanEnrollClass = pitmanEnrollLabel === 'Free' ? 'is-free' : (pitmanEnrollLabel === 'Enrolled' ? 'is-enrolled' : (pitmanEnrollLabel === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'));
        const pitmanEnrollIcon = pitmanEnrollLabel === 'Free' ? 'fa-circle-check' : (pitmanEnrollLabel === 'Enrolled' ? 'fa-user-check' : 'fa-lock');

        const pitmanAttempt = getAttemptSummaryForItem(item);
        const pitmanPracticed = Boolean(pitmanAttempt && pitmanAttempt.count > 0);
        if (pitmanPracticed) card.classList.add('is-practiced');
        const pitmanDoneCheckHtml = pitmanPracticed
          ? `<span class="rp-pitman-done-check" title="Practiced ${pitmanAttempt.count} time${pitmanAttempt.count === 1 ? '' : 's'}" aria-label="Completed"><i class="fa-solid fa-circle-check" aria-hidden="true"></i></span>`
          : '';
        card.innerHTML = `
          <div class="rp-thumb-frame" style="${perms.canView ? '' : 'cursor:pointer; position:relative;'}" ${perms.canView ? '' : `onclick="showToast('Access Denied: Restricted to ${safeRoleLabelJs}')"`}>
            <img src="${escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(thumbUrl, 'image') : thumbUrl)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="card-thumb" style="${perms.canView ? '' : 'filter:blur(6px); opacity:0.65;'}" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
            ${perms.canView ? '' : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:4px; background:rgba(15,23,42,0.42);"><span style="color:#fff; font-weight:700; font-size:10px; line-height:1.2; text-align:center; max-width:100%; white-space:normal; background:rgba(220,38,68,0.92); padding:3px 7px; border-radius:6px;"><i class="fa-solid fa-lock"></i> ${safeRoleLabelHtml}</span></div>`}
          </div>
          <strong class="rp-mat-card-title" style="margin: 2px 0; color: var(--secondary); font-size: 13.5px; line-height: 1.35; display: flex; align-items: flex-start; gap: 5px;">${pitmanDoneCheckHtml}<span style="display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${safeTitleHtml}</span></strong>
          <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px 6px;">
            <span class="subtab-badge" style="font-size: 10.5px; padding: 2px 8px;">${safeSubtabHtml}${batchBadgeStr}</span>
            <span class="rp-enroll-badge ${pitmanEnrollClass}"><i class="fa-solid ${pitmanEnrollIcon}"></i> ${escapeHtml(pitmanEnrollLabel)}</span>
            ${pitmanAttempt ? pitmanAttempt.html : ''}
            ${typeof window.renderSaveBookmarkButtonHtml === 'function' ? window.renderSaveBookmarkButtonHtml('pitman', item.ID || item.id) : ''}
          </div>
          <span class="subtab-badge" style="margin-top: 2px; font-size: 10.5px; padding: 2px 8px; background: rgba(16, 185, 129, 0.12); color: #059669; font-weight: 800;">${pitmanWordsCount.toLocaleString()} W · ${pitmanStrokesCount.toLocaleString()} Chars</span>
          <div class="rp-mat-card-actions" style="display:flex; gap:6px; flex-wrap:wrap; margin-top: 6px; width: 100%;">
            ${perms.canView
              ? `<button class="btn btn-primary btn-sm" ${isPitmanSyncing ? 'data-rp-syncing="1"' : ''} style="flex: 1; font-size: 11.5px; padding: 6px 10px;" onclick="startPitmanTestById('${pitmanMatId}')"><i class="fa-solid fa-book-open"></i> Transcribe</button>
                 ${perms.canDownload ? `<button class="btn btn-secondary btn-sm" style="font-size: 11.5px; padding: 6px 10px;" title="Download Shorthand Plate" aria-label="Download Shorthand Plate" onclick="downloadItem('${safeUrl}', '${safeTitle}', '${escPitmanJsAttr(String(item.AccessLevel || 'public').toLowerCase())}', '${safeBatchJs}', 'image', { materialId: '${pitmanMatId}' })"><i class="fa-solid fa-download"></i></button>` : ''}`
              : (pitmanEnrollLabel === 'Faculty Only'
                  ? `<button class="btn btn-secondary btn-sm" style="flex: 1; width: 100%; font-size: 11.5px; padding: 6px 10px; background: var(--border); color: var(--text-muted);" onclick="showToast('Access Denied: Restricted to ${safeRoleLabelJs}')"><i class="fa-solid fa-lock"></i> Faculty Only</button>`
                  : `${getBatchEnrollPreviewHint(perms.targetBatch, perms.requiredRoleLabel)}<button type="button" class="btn btn-primary btn-sm" style="flex: 1; width: 100%; font-size: 11.5px; padding: 6px 10px; font-weight: 700;" onclick="openEnrollForBatch('${safeBatchJs}', '${safeRoleLabelJs}')"><i class="fa-solid fa-graduation-cap"></i> Enroll</button>`)}
          </div>
        `;
        return card;
      });
    }

export async function startPitmanTestById(id) {
      if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('starting a Pitman Shorthand Test')) return;
      const cleanId = String(id || '').trim();
      const lockKey = `pitman:${cleanId || 'generic'}`;
      if (!acquireMaterialOpenLock(lockKey, 12000)) return;
      const startTab = String(portalState.activeTab || '').trim();
      let item = (portalState.materialsData || []).find(m => m && String(m.ID || m.id) === cleanId) || null;
      try {
        const prelimAllowed = !item || checkMaterialAccessPermissions(item.AccessLevel, item).canView;
        if (prelimAllowed && typeof window.requestExamNativeFullscreen === 'function') {
          window._rpUserExitedCbtFullscreen = false;
          window.requestExamNativeFullscreen(true);
        }
        if (!item || !isMaterialPayloadHydrated(item, 'pitman')) {
          if (typeof window.showInstantPortalActionLoader === 'function') {
            window.showInstantPortalActionLoader('Loading Shorthand Exercise…', item?.Title || 'Preparing Pitman Exercise', 25000);
          }
          item = await resolveOrHydrateMaterialRecord(item || cleanId, { type: 'pitman', materialId: cleanId }) || item;
          if (startTab && portalState.activeTab && portalState.activeTab !== startTab) return;
        }
        if (!item || !isMaterialPayloadHydrated(item, 'pitman')) {
          showToast(window.isPortalDataLoading ? 'This Pitman exercise is loading. Please try again in a moment.' : 'Pitman exercise material not found.');
          return;
        }
        const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
        if (!perms.canView) {
          showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
          return;
        }
        if (!window.activeScheduledLiveTestObj && !canUserStartOrReattemptTest({ materialId: item.ID || item.id, title: item.Title || item.title, material: item, moduleType: 'pitman' })) {
          return;
        }
        if (typeof window.captureOriginTabForModal === 'function') window.captureOriginTabForModal('pitman');
        else window.lastOriginTabBeforeTest = portalState.activeTab || 'pitman';
        if (typeof window.resetViewerAndExamScrollPositions === 'function') window.resetViewerAndExamScrollPositions();
        portalState.pendingAudioDictationItem = item;
        window.pendingPitmanDirectLaunch = true;
        if (typeof window.recordRecentOpenedItem === 'function') {
          window.recordRecentOpenedItem({ type: 'pitman', id: cleanId, title: item?.Title || 'Pitman Exercise' });
        }
        openTranscribeExamSelector('pitman');
      } finally {
        releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

export async function startPitmanTest(item, overrideRuleKey) {
      if (!item || typeof item !== 'object') {
        if (typeof showToast === 'function') showToast('Pitman exercise not found.');
        return;
      }
      if (typeof window.requestExamNativeFullscreen === 'function') {
        window._rpUserExitedCbtFullscreen = false;
        window.requestExamNativeFullscreen(true);
      }
      if (typeof window.enterImmersiveFullscreenLock === 'function') {
        window.enterImmersiveFullscreenLock('active-test-modal');
      }
      const isLivePitmanLaunch = Boolean(window.activeScheduledLiveTestObj);
      const pitMatId = String(item.ID || item.id || '').trim();
      if (pitMatId && typeof isMaterialPayloadHydrated === 'function' && !isMaterialPayloadHydrated(item, 'pitman') && typeof resolveOrHydrateMaterialRecord === 'function') {
        const activeLiveIdForPit = String(item._liveTestObj?._combinedParentId || item._liveTestObj?.id || window.activeScheduledLiveTestObj?._combinedParentId || window.activeScheduledLiveTestObj?.id || '').trim();
        const hydratedPit = await resolveOrHydrateMaterialRecord(item, { type: 'pitman', materialId: pitMatId, liveTestId: activeLiveIdForPit, ignoreEpoch: isLivePitmanLaunch });
        if (hydratedPit && isMaterialPayloadHydrated(hydratedPit, 'pitman')) {
          item = { ...hydratedPit, ...(item._liveTestObj ? { _liveTestId: item._liveTestId, _liveTestObj: item._liveTestObj } : {}) };
        }
      }
      if (!window.activeScheduledLiveTestObj && !canUserStartOrReattemptTest({ materialId: item.ID || item.id, title: item.Title || item.title, material: item, moduleType: 'pitman' })) {
        return;
      }
      const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
      if (!perms.canView && !window.activeScheduledLiveTestObj) {
        showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
        return;
      }

      window.lastOriginTabBeforeTest = window.activeScheduledLiveTestObj
        ? (window.activeScheduledLiveTestObj._originTab || window.lastOriginTabBeforeTest || 'livetests')
        : (portalState.activeTab || 'pitman');
      window.isCountUpTimerMode = false;
      window.showingCompletePassageOverride = false;
      portalState.pendingAudioDictationItem = item;
      portalState.currentAudioId = null;
      portalState.currentTestMaterialType = 'pitman';
      const cleanPitmanSubtab = item.Subtab ? String(item.Subtab).replace(/[^a-zA-Z0-9_]/g, '_') : 'General';
      portalState.activeTestSubtabKey = overrideRuleKey
        ? overrideRuleKey
        : (item.Subtab && portalState.allEvaluationRules[`pitman_${cleanPitmanSubtab}`]
            ? `pitman_${cleanPitmanSubtab}`
            : '');

      let basePitmanRules = (window.activeScheduledLiveTestObj && window.activeScheduledLiveTestObj._clonedRule)
        || (portalState.activeTestSubtabKey ? getEvaluationRulesForTab(portalState.activeTestSubtabKey) : null);
      if (!basePitmanRules && typeof window.ensureEvaluationRulesHydrated === 'function') {
        await window.ensureEvaluationRulesHydrated(portalState.activeTestSubtabKey || '');
        basePitmanRules = (portalState.activeTestSubtabKey ? getEvaluationRulesForTab(portalState.activeTestSubtabKey) : null);
      }
      const rules = basePitmanRules ? { ...basePitmanRules } : null;
      if (!rules) {
        if (isLivePitmanLaunch && typeof window.clearStuckLiveTestState === 'function') window.clearStuckLiveTestState();
        showToast('No evaluation rule is configured for this Pitman exercise yet.');
        return;
      }
      if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard();
      if (typeof logPortalAction === 'function') {
        logPortalAction('START_PITMAN_TEST', `Started Pitman Test: ${item.Title} [Rule: ${portalState.activeTestSubtabKey}]`);
      }

      window.currentExamRules = rules;
      window.isBackspaceAllowed = (rules.backspaceMode !== 'off');
      window.isCopyPasteBlocked = rules.copyPasteRestricted !== false;

      // 👉 Requirement #5: Keep Exam Title (Rule Name) distinct from Passage Title (Material Title)
      window.currentActiveExamRuleTitle = rules.examDisplayName || portalState.activeTestSubtabKey || 'Pitman Shorthand';
      window.currentActivePassageTitle = String(item.Title || item.title || 'Pitman Exercise').trim();
      portalState.currentExamName = window.currentActivePassageTitle.toLowerCase().includes('pitman')
        ? window.currentActivePassageTitle
        : `Pitman Book: ${window.currentActivePassageTitle}`;
      const pitmanRuleMins = Math.max(1, parseFloat(rules.timeLimit) || 15);
      portalState.testDurationMinutes = pitmanRuleMins;
      if (window.activeScheduledLiveTestEndTime && Date.now() < window.activeScheduledLiveTestEndTime) {
        const windowRemMins = (window.activeScheduledLiveTestEndTime - Date.now()) / 60000;
        if (windowRemMins > 0 && windowRemMins < pitmanRuleMins) {
          portalState.testDurationMinutes = Math.max(0.5, Number(windowRemMins.toFixed(2)));
        }
      }
      portalState.testBackspaces = 0;
      portalState.testStartTime = Date.now();
      resetTypingStaminaTracker(portalState.testStartTime);
      assignFreshAttemptToken({ materialId: item.ID || item.id, title: item.Title || item.title, moduleType: 'pitman' });
      if (typeof window.resetActiveTestKeystrokeTelemetry === 'function') {
        window.resetActiveTestKeystrokeTelemetry();
      }
      const rawPassageRef = (item.ContentOrUrl && !String(item.ContentOrUrl).startsWith('http'))
        ? item.ContentOrUrl
        : ((item.ThumbnailUrl && item.ThumbnailUrl !== '-' && !String(item.ThumbnailUrl).startsWith('http')) ? item.ThumbnailUrl : '');
      const cleanRawPitmanRef = String(rawPassageRef || '').trim();
      if (!cleanRawPitmanRef || cleanRawPitmanRef === '-' || /^STREAM_REF:/i.test(cleanRawPitmanRef)) {
        if (isLivePitmanLaunch && typeof window.clearStuckLiveTestState === 'function') window.clearStuckLiveTestState();
        showToast('Master passage for this Pitman Test is not loaded yet — test launch blocked so your attempt is not wasted at 0%.', 'warning');
        return;
      }
      // Pitman Shorthand: Full passage stays full passage; Live Test selected range is already sliced into item
      window.fullMasterPassageText = cleanRawPitmanRef;
      portalState.currentReferenceText = cleanRawPitmanRef;

      portalState.isTestPaused = false;
      const _resetPitInp = document.getElementById('test-user-input');
      if (_resetPitInp) {
        _resetPitInp.readOnly = false;
        _resetPitInp.disabled = false;
      }
      const _oldPitPauseOv = document.getElementById('test-paused-input-overlay');
      if (_oldPitPauseOv) _oldPitPauseOv.remove();
      portalState.isTypingTimerStarted = true;

      const titleEl = document.getElementById('test-modal-title');
      if (titleEl) titleEl.innerText = portalState.currentExamName;
      configureActiveTestModalChrome('pitman_transcription');
      updateTestSubmitMinTimeLockUI(0);
      
      const mainBody = document.getElementById('test-main-body-container');
      if (!mainBody) return;
      portalState.testPhotoZoom = 1;

      const isUrlStr = (v) => Boolean(v && v !== '-' && (/^https?:\/\/|^data:image\/|^\/|^\./i.test(String(v).trim())));
      const photoTarget = isUrlStr(item.ThumbnailUrl)
        ? String(item.ThumbnailUrl).trim()
        : (isUrlStr(item.LogoUrl)
            ? String(item.LogoUrl).trim()
            : (isUrlStr(item.ContentOrUrl) ? String(item.ContentOrUrl).trim() : DEFAULT_LOGO_URL));
      
      const pitmanThumbUrl = getUniversalUrl(photoTarget, 'image');
      portalState.currentPitmanImageUrl = photoTarget;
      portalState.currentPitmanThumbUrl = pitmanThumbUrl;

      // Compact Responsive Pitman Split-Screen Workspace: full-height side-by-side in landscape/desktop, balanced stack in portrait
      mainBody.classList.add('rp-pitman-exam-body');
      mainBody.innerHTML = `
        <div class="rp-pitman-equal-split">
          <div class="rp-pitman-plate-pane">
            <div class="rp-pitman-plate-head">
              <div class="rp-pitman-plate-title-group">
                <strong class="rp-pitman-plate-label"><i class="fa-solid fa-image" style="color: var(--primary);"></i> Plate</strong>
                <span id="pitman-photo-zoom-badge" class="mono-num rp-pitman-zoom-badge">Fit Width</span>
              </div>
              <div class="rp-pitman-zoom-controls" role="group" aria-label="Shorthand Plate Zoom Controls">
                <button type="button" class="btn btn-sm btn-secondary rp-pitman-zoom-btn" onclick="adjustTestPhotoZoom(-0.2)" title="Zoom Out Shorthand Plate" aria-label="Zoom Out">-</button>
                <button type="button" class="btn btn-sm btn-secondary rp-pitman-zoom-btn" onclick="window.setTestPhotoZoomPercent && window.setTestPhotoZoomPercent(1)" title="Reset Zoom to 100%">100%</button>
                <button type="button" class="btn btn-sm btn-secondary rp-pitman-zoom-btn" onclick="adjustTestPhotoZoom(0.2)" title="Zoom In Shorthand Plate" aria-label="Zoom In">+</button>
                <button type="button" class="btn btn-sm btn-secondary rp-pitman-zoom-btn" onclick="resetTestPhotoZoom()" title="Fit Plate Width to Pane">Fit</button>
              </div>
            </div>
            <div id="test-photo-stage">
              <div id="test-photo-zoom-wrapper">
                <img id="test-pitman-img" src="${escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(pitmanThumbUrl, 'image') : pitmanThumbUrl)}" referrerpolicy="no-referrer" alt="Pitman Shorthand Plate" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
              </div>
            </div>
          </div>

          <div class="rp-pitman-input-pane">
            <textarea id="test-user-input" 
                    class="form-control rp-exam-no-assist" 
                    spellcheck="false" 
                    autocorrect="off" 
                    autocapitalize="none" 
                    autocomplete="off" 
                    writingsuggestions="false"
                    translate="no"
                    data-gramm="false"
                    data-gramm_editor="false"
                    data-enable-grammarly="false"
                    inputmode="text"
                    style="font-family: 'Segoe UI', monospace;" 
                    placeholder="Type your shorthand transcription here..." 
                    oninput="handleTypingInputProgress()"
                    onkeydown="handleTestKeyDown(event)" 
                    onpaste="handleTestPaste(event)" 
                    oncopy="handleTestCopy(event)" 
                    oncut="handleTestCut(event)"></textarea>
          </div>
        </div>
      `;

      const initPitmanFontSize = parseInt(rules.defaultTextSize, 10) || 15;
      portalState.currentTestFontSize = initPitmanFontSize;
      portalState.currentPassageFontSize = initPitmanFontSize;
      document.documentElement.style.setProperty('--test-active-font-size', initPitmanFontSize + 'px');
      document.documentElement.style.setProperty('--mobile-test-font-size', initPitmanFontSize + 'px');
      const pitmanInputEl = document.getElementById('test-user-input');
      const pitmanStageEl = document.getElementById('test-photo-stage');
      if (pitmanInputEl) {
        pitmanInputEl.style.setProperty('font-size', initPitmanFontSize + 'px', 'important');
        if (typeof window.hardenExamInputAgainstMobileAssist === 'function') {
          window.hardenExamInputAgainstMobileAssist(pitmanInputEl);
        }
      }
      enableActiveExamScrollbarOnlyMode([pitmanStageEl, pitmanInputEl]);
      resetTestPhotoZoom({ silent: true });
      const fontSizeBadge = document.getElementById('test-header-font-size-badge');
      if (fontSizeBadge) fontSizeBadge.textContent = initPitmanFontSize + 'px';
      let savedPitmanLayout = '';
      try { savedPitmanLayout = sessionStorage.getItem('rp_pitman_layout_mode_v1') || ''; } catch (_e) {}
      const isMobilePortraitNow = window.innerWidth <= 768 && window.innerHeight > window.innerWidth;
      const defaultPitmanLayout = savedPitmanLayout
        || (isMobilePortraitNow
            ? 'top'
            : (rules.layoutPosition ? normalizeTypingSplitLayoutMode(rules.layoutPosition) : (window.innerWidth <= 768 ? 'top' : 'left')));
      applyTypingSplitLayoutMode(defaultPitmanLayout, false);
      setActiveExamSplitRatio();
      refreshActiveTestAvailableTotals();
      const pitmanModalEl = document.getElementById('active-test-modal');
      if (pitmanModalEl) {
        pitmanModalEl.classList.remove('hidden');
        pitmanModalEl.style.display = 'flex';
      }
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('active-test-modal');
      updateLiveTypingStatusBar('Ready');
      if (typeof renderGlobalWatermark === 'function') {
        renderGlobalWatermark();
      }
      triggerRuleReadingTimeBeforeTest(rules, () => {
        portalState.isTypingTimerStarted = true;
        portalState.testStartTime = Date.now();
        resetTypingStaminaTracker(portalState.testStartTime);
        startTestTimer(portalState.testDurationMinutes * 60);
        updateLiveTypingStatusBar('Live');
        const inputEl = document.getElementById('test-user-input');
        if (inputEl) {
          inputEl.disabled = false;
          inputEl.placeholder = 'Type your shorthand transcription here...';
          inputEl.focus();
        }
      });
    }

let _rpWordsCacheStamp = '';
let _rpWordsSortedCache = [];
let _rpWordsCategoriesCache = [];
let _rpWordsRenderDebounceTimer = null;

function _getMemoizedSortedWords() {
    const mats = Array.isArray(portalState.materialsData) ? portalState.materialsData : [];
    const firstId = mats.length > 0 ? String(mats[0]?.ID || mats[0]?.Title || '') : '';
    const lastId = mats.length > 1 ? String(mats[mats.length - 1]?.ID || mats[mats.length - 1]?.Title || '') : '';
    const minuteBucket = Math.floor(Date.now() / 60000);
    const stamp = `${mats.length}|${firstId}|${lastId}|${minuteBucket}`;
    if (stamp !== _rpWordsCacheStamp) {
      const onlyWords = [];
      const catSet = new Set();
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m || !isMaterialPublishedAndVisible(m) || String(m.Type || '').toLowerCase() !== 'word') continue;
        onlyWords.push(m);
        catSet.add(String(m.Category || 'General').trim() || 'General');
      }
      _rpWordsSortedCache = sortMaterialsLatestFirst(onlyWords);
      _rpWordsCategoriesCache = Array.from(catSet).filter(Boolean);
      _rpWordsCacheStamp = stamp;
    }
    return _rpWordsSortedCache;
  }

export function setWordsAlphabetFilter(letter) {
    const clean = String(letter || 'ALL').trim() || 'ALL';
    portalState.selectedAlphabet = clean;
    const bar = document.getElementById('alphabet-bar');
    if (bar) {
      bar.querySelectorAll('.alpha-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.alpha === clean);
      });
    }
    const sel = document.getElementById('words-letter-select');
    if (sel && sel.value !== clean) sel.value = clean;
    renderWords();
  }
if (typeof window !== 'undefined') window.setWordsAlphabetFilter = setWordsAlphabetFilter;

export function buildAlphabetBar() {
    const bar = document.getElementById('alphabet-bar');
    const sel = document.getElementById('words-letter-select');
    const alphabets = ['ALL', '0-9', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
    const activeAlpha = portalState.selectedAlphabet || 'ALL';
    if (sel) {
      if (sel.dataset.built !== 'true') {
        sel.innerHTML = alphabets.map((letter) => {
          const label = letter === 'ALL' ? 'Letter: All' : (letter === '0-9' ? '0-9 (Numbers)' : (letter === '#' ? '# (Symbols)' : `Letter: ${letter}`));
          return `<option value="${letter}">${label}</option>`;
        }).join('');
        sel.dataset.built = 'true';
      }
      if (sel.value !== activeAlpha) sel.value = activeAlpha;
    }
    if (!bar) return;
    if (bar.dataset.built === 'true' && bar.children.length >= 28) {
      bar.querySelectorAll('.alpha-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.alpha === activeAlpha);
      });
      return;
    }
    const frag = document.createDocumentFragment();
    alphabets.forEach(letter => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.alpha = letter;
      btn.className = `alpha-btn ${activeAlpha === letter ? 'active' : ''}`;
      btn.innerText = letter;
      if (letter === '0-9') btn.title = 'Filter words starting with Numbers (0-9)';
      if (letter === '#') btn.title = 'Filter words starting with Special Characters / Symbols';
      btn.onclick = () => setWordsAlphabetFilter(letter);
      frag.appendChild(btn);
    });
    bar.replaceChildren(frag);
    bar.dataset.built = 'true';
  }

export function populateWordsCategoryDropdown() {
    const select = document.getElementById('words-category-filter');
    if (!select) return;
    _getMemoizedSortedWords();
    const sig = _rpWordsCategoriesCache.join('|');
    if (select.dataset.catSig === sig) {
      select.value = portalState.selectedCategoryFilter || 'ALL';
      return;
    }
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.innerText = 'All Categories';
    frag.appendChild(allOpt);
    _rpWordsCategoriesCache.forEach(cat => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.innerText = cat;
      frag.appendChild(opt);
    });
    select.replaceChildren(frag);
    select.dataset.catSig = sig;
    select.value = portalState.selectedCategoryFilter || 'ALL';
  }

export function renderWords(debounced = false, preserveWindow = false) {
    if (debounced) {
      clearTimeout(_rpWordsRenderDebounceTimer);
      _rpWordsRenderDebounceTimer = setTimeout(() => renderWords(false, preserveWindow), 110);
      return;
    }
    const grid = document.getElementById('words-grid');
    if (!grid) return;

    const searchInput = document.getElementById('words-search');
    const catSelect = document.getElementById('words-category-filter');
    
    const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
    portalState.selectedCategoryFilter = catSelect ? catSelect.value : 'ALL';

    let words = _getMemoizedSortedWords();
    const alpha = portalState.selectedAlphabet || 'ALL';
    const catFilterRaw = String(portalState.selectedCategoryFilter ?? '').trim();
    const catFilter = catFilterRaw && catFilterRaw.toUpperCase() !== 'ALL'
      ? catFilterRaw.toLowerCase()
      : '';

    const filterSig = `${alpha}|${catFilter}|${search}`;
    if (!preserveWindow || window._rpWordsLastFilterSig !== filterSig) {
      window._rpWordsWindowStartIndex = 0;
      window._rpWordsHighlightSerial = null;
      window._rpWordsLastFilterSig = filterSig;
    }

    if (alpha !== 'ALL' || catFilter || search) {
      const filtered = [];
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const titleRaw = String(w.Title || w.Word || '').trim();
        if (alpha !== 'ALL') {
          if (alpha === '0-9') {
            if (!/^[0-9]/.test(titleRaw)) continue;
          } else if (alpha === '#') {
            if (!titleRaw || !/^[^A-Za-z0-9]/.test(titleRaw)) continue;
          } else if (!titleRaw.toUpperCase().startsWith(alpha)) {
            continue;
          }
        }
        if (catFilter && String(w.Category || 'General').toLowerCase() !== catFilter) continue;
        if (search && !titleRaw.toLowerCase().includes(search)) continue;
        filtered.push(w);
      }
      words = filtered;
    }

    // Always place UNLOCKED (accessible) words first on top, followed by locked words below
    if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
      words = window.applyCatalogExtraFiltersAndSort('words', words, { sortSelectId: 'words-sort-select' });
    }
    const unlockedEntries = [];
    const lockedEntries = [];
    const wordPermsMemo = new Map();
    for (let i = 0; i < words.length; i++) {
      const wItem = words[i];
      const aLevel = (wItem.AccessLevel || 'public').toLowerCase();
      const tbKey = String(wItem.TargetBatch || wItem.targetBatch || wItem.Batch || '').trim();
      const memoKey = `${aLevel}|${tbKey}|${wItem.Locked === true || wItem.locked === true ? 1 : 0}|${wItem.Downloadable === false || wItem.downloadable === false ? 0 : 1}`;
      let perms = wordPermsMemo.get(memoKey);
      if (!perms) {
        perms = checkMaterialAccessPermissions(aLevel, wItem);
        wordPermsMemo.set(memoKey, perms);
      }
      const entry = { item: wItem, accessLevel: aLevel, perms };
      if (perms.canView) unlockedEntries.push(entry);
      else lockedEntries.push(entry);
    }
    const orderedEntries = applyCatalogEnrollmentFilter(
      'words',
      [...unlockedEntries, ...lockedEntries],
      (entry) => getEnrollmentFilterBucket(entry.accessLevel, entry.perms)
    );
    const totalWordsCount = orderedEntries.length;
    const unlockedCount = orderedEntries.filter(e => e.perms.canView).length;
    const lockedCount = totalWordsCount - unlockedCount;
    window._rpWordsFilteredTotalCount = totalWordsCount;

    // Update Jump-to-Word toolbar stats & dynamic quick jump range chips
    const summaryBadge = document.getElementById('words-count-summary-badge');
    if (summaryBadge) {
      summaryBadge.textContent = `${totalWordsCount.toLocaleString()} Word${totalWordsCount === 1 ? '' : 's'}`;
    }
    const wordsSavedBtn = document.getElementById('words-saved-toggle-btn');
    if (wordsSavedBtn) {
      try {
        const rawSb = JSON.parse(localStorage.getItem('rp_saved_bookmarks_v1') || '[]');
        const savedWordsCount = Array.isArray(rawSb)
          ? rawSb.filter((k) => String(k || '').startsWith('words::')).length
          : 0;
        wordsSavedBtn.innerHTML = `<i class="fa-solid fa-bookmark"></i> Saved${savedWordsCount > 0 ? ` (${savedWordsCount})` : ''}`;
      } catch (_sbErr) {}
    }
    const jumpInput = document.getElementById('words-jump-input');
    if (jumpInput) {
      jumpInput.max = String(Math.max(1, totalWordsCount));
      jumpInput.placeholder = totalWordsCount > 0 ? `1 – ${totalWordsCount}` : '1';
    }
    const quickChipsHost = document.getElementById('words-quick-jump-chips');
    if (quickChipsHost) {
      const candidates = computeWordsQuickJumpIntervals(totalWordsCount);
      if (candidates.length === 0) {
        quickChipsHost.innerHTML = '';
      } else {
        const curWinStart = (window._rpWordsWindowStartIndex || 0) + 1;
        quickChipsHost.innerHTML = candidates.map((n) => {
          const isCur = Math.abs(curWinStart - n) <= 2;
          return `<button type="button" class="btn btn-sm ${isCur ? 'btn-primary' : 'btn-secondary'}" style="min-height:26px; padding:2px 8px; font-size:11px; font-weight:800;" onclick="window.jumpToWordNumber(${n})">#${n}</button>`;
        }).join('');
      }
    }

    const isVidUrl = (u) => /\.(mp4|webm|mkv|mov|avi|m3u8)(\?.*)?$/i.test(u) || /youtube\.com|youtu\.be|vimeo\.com/i.test(u);
    const isImgCandidate = (u) => Boolean(u && u !== '-' && (/^https?:\/\/|^data:image\/|^\/|^\./i.test(u)) && !isVidUrl(u));

    if (typeof window !== 'undefined') {
      // Build lightweight candidate shells with lazy URL resolution so opening Words with 1,000+ entries never blocks the main thread
      window.__rpWordsViewerCandidates = orderedEntries.map((entry, idx) => {
        const wItem = entry.item;
        const dTitle = wItem.Title || wItem.Word || '-';
        let cachedResolvedUrl = null;
        return {
          serialIndex: idx,
          item: wItem,
          get url() {
            if (cachedResolvedUrl !== null) return cachedResolvedUrl;
            const rawThumb = String(wItem.ThumbnailUrl || '').trim();
            const rawLogo = String(wItem.LogoUrl || '').trim();
            const rawContent = String(wItem.ContentOrUrl || '').trim();
            const tTarget = isImgCandidate(rawThumb)
              ? rawThumb
              : (isImgCandidate(rawLogo) ? rawLogo : (isImgCandidate(rawContent) ? rawContent : DEFAULT_LOGO_URL));
            const fTarget = isImgCandidate(rawContent) ? rawContent : tTarget;
            cachedResolvedUrl = getUniversalUrl(fTarget, 'image') || DEFAULT_LOGO_URL;
            return cachedResolvedUrl;
          },
          title: `Sl. No. ${idx + 1} - ${dTitle}`,
          accessLevel: entry.accessLevel,
          targetBatch: String(wItem.TargetBatch || wItem.Batch || '')
        };
      });
    }

    // Windowed start index so jumping to Word #500 or #2000 renders instantly without building 2000 preceding cards
    const startIndex = Math.max(0, Math.min(Math.max(0, totalWordsCount - 1), Number(window._rpWordsWindowStartIndex || 0)));
    window._rpWordsWindowStartIndex = startIndex;
    const winBanner = document.getElementById('words-window-nav-banner');
    const winLabel = document.getElementById('words-window-nav-label');
    if (winBanner) {
      if (startIndex > 0 && totalWordsCount > 0) {
        winBanner.style.display = 'flex';
        if (winLabel) {
          winLabel.innerHTML = `<i class="fa-solid fa-location-dot" style="color:var(--primary);"></i> Jumped to <strong>Word #${startIndex + 1}</strong> of ${totalWordsCount.toLocaleString()} (Unlocked words shown first)`;
        }
      } else {
        winBanner.style.display = 'none';
      }
    }

    const visibleEntries = startIndex > 0 ? orderedEntries.slice(startIndex) : orderedEntries;
    const highlightSerial = Number(window._rpWordsHighlightSerial || 0);
    if (visibleEntries.length === 0) {
      const hasWordFilter = Boolean(
        (document.getElementById('words-search')?.value || document.getElementById('word-search')?.value || '').trim() ||
        (document.getElementById('words-category-filter')?.value || document.getElementById('word-category-filter')?.value || 'ALL') !== 'ALL'
      );
      const isWordsLoading = (typeof window.isMaterialTypeLoading === 'function')
        ? window.isMaterialTypeLoading('word', { itemCount: 0, hasActiveFilter: hasWordFilter })
        : Boolean(window.isPortalDataLoading);
      if (isWordsLoading) {
        grid.innerHTML = `<div class="rp-catalog-loading-state" style="grid-column: 1 / -1; text-align:center; padding:36px 18px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-spinner fa-spin" style="color:var(--primary); margin-right:8px;"></i> Loading Words &amp; Outlines…</div>`;
        return;
      }
      const wordsOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
      const hasAnyWords = Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0;
      if (wordsOffline && !hasAnyWords && typeof window.renderCatalogRetryState === 'function') {
        grid.innerHTML = window.renderCatalogRetryState('words');
      } else {
        grid.innerHTML = renderCatalogEmptyState('words', 'No matching words or outlines found', 'Try adjusting your letter, category, search, or access filter.');
      }
      return;
    }

    // Stream cards progressively in lightweight chunks (16 initially, bottom-loaded via IntersectionObserver)
    streamRenderCardsToContainer(grid, visibleEntries, (entry, relIndex) => {
      const w = entry.item;
      const index = startIndex + relIndex;
      const serialNo = index + 1;
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.wordSerial = String(serialNo);
      card.style.position = 'relative';
      if (highlightSerial === serialNo) {
        card.classList.add('rp-word-jump-highlight');
      }

      const displayTitle = String(w.Title ?? w.Word ?? '-').trim() || '-';
      const safeTitleHtml = escapeHtml(displayTitle);
      const safeTitle = escapeJsSingleQuoteArg(displayTitle);
      const accessLevel = entry.accessLevel;
      const perms = entry.perms;
      const canView = perms.canView;
      const canDownload = perms.canDownload;

      const rawWordThumb = String(w.ThumbnailUrl || '').trim();
      const rawWordLogo = String(w.LogoUrl || '').trim();
      const rawWordContent = String(w.ContentOrUrl || '').trim();
      // For Word outlines, display ThumbnailUrl, else LogoUrl, else the actual uploaded outline image (ContentOrUrl)
      const thumbTarget = isImgCandidate(rawWordThumb)
        ? rawWordThumb
        : (isImgCandidate(rawWordLogo) ? rawWordLogo : (isImgCandidate(rawWordContent) ? rawWordContent : DEFAULT_LOGO_URL));
      const fullTarget = isImgCandidate(rawWordContent) ? rawWordContent : thumbTarget;

      const thumbUrl = getUniversalUrl(thumbTarget, 'image') || DEFAULT_LOGO_URL;
      const fullContentUrl = getUniversalUrl(fullTarget, 'image') || DEFAULT_LOGO_URL;

      const isAdminOnlyWord = accessLevel === 'admin' || accessLevel === 'superadmin';
      const studentWordAccessLabel = getStudentMaterialAccessLabel(accessLevel, perms);
      const safeRoleJs = escapeHtml(String(perms.requiredRoleLabel || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeThumbSrc = escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(thumbUrl, 'image') : thumbUrl);
      const safeAccessAttr = escapeHtml(String(accessLevel || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const wordBadgeClass = studentWordAccessLabel === 'Free' ? 'is-free' : (studentWordAccessLabel === 'Enrolled' ? 'is-enrolled' : (studentWordAccessLabel === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'));
      const wordBadgeIcon = studentWordAccessLabel === 'Free' ? 'fa-circle-check' : (studentWordAccessLabel === 'Enrolled' ? 'fa-user-check' : 'fa-lock');
      const wordStatusBadgeHtml = `<span class="rp-enroll-badge ${wordBadgeClass}"><i class="fa-solid ${wordBadgeIcon}"></i> ${escapeHtml(studentWordAccessLabel)}</span>`;
      const wordBatchMetaHtml = perms.targetBatch
        ? `<div style="font-size:10.5px; color:var(--text-muted); font-weight:600; margin-bottom:4px; position:relative; z-index:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><i class="fa-solid fa-layer-group" style="margin-right:3px; opacity:0.8;"></i>${escapeHtml(perms.targetBatch)}</div>`
        : '';

      let thumbHtml = '';
      let actionBtnHtml = '';
      if (canView) {
        const sanitizedFullContentUrl = (typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(fullContentUrl, 'image') : fullContentUrl) || DEFAULT_LOGO_URL;
        const safeFullUrlForJs = escapeHtml(String(sanitizedFullContentUrl).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeWordBatch = escapeHtml(String(perms.targetBatch || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeWordMatId = escapeHtml(String(w.ID || w.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const isWordSyncing = Boolean(window.isPortalDataLoading) && !isMaterialPayloadHydrated(w, 'word');
        thumbHtml = `
          <div class="rp-thumb-frame" style="background: #fff !important;">
            <img src="${safeThumbSrc}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="card-thumb" style="cursor: pointer;" onerror="window.rpHandleImageError && window.rpHandleImageError(this)" onclick="openEmbeddedImageModal('${safeFullUrlForJs}', 'Sl. No. ${serialNo} - ${safeTitle}', '${safeAccessAttr}', '${safeWordBatch}', { playlistSource: 'words', candidateIndex: ${index}, materialId: '${safeWordMatId}' })">
          </div>
        `;
        actionBtnHtml = `
          <div class="rp-mat-card-actions" style="display:flex; gap:6px; margin-top:auto; padding-top:4px; position:relative; z-index:1;">
            <button type="button" class="btn btn-primary btn-sm" ${isWordSyncing ? 'data-rp-syncing="1"' : ''} style="flex: 1; font-size: 11px; padding: 5px 8px;" onclick="openEmbeddedImageModal('${safeFullUrlForJs}', 'Sl. No. ${serialNo} - ${safeTitle}', '${safeAccessAttr}', '${safeWordBatch}', { playlistSource: 'words', candidateIndex: ${index}, materialId: '${safeWordMatId}' })">
              <i class="fa-solid fa-magnifying-glass-plus"></i> Inspect
            </button>
            ${canDownload ? `<button type="button" class="btn btn-secondary btn-sm" style="font-size: 11px; padding: 5px 9px;" title="Download Outline Image" aria-label="Download Outline Image" onclick="downloadItem('${safeFullUrlForJs}', '${safeTitle}', '${safeAccessAttr}', '${safeWordBatch}', 'image', { materialId: '${safeWordMatId}' })"><i class="fa-solid fa-download"></i></button>` : ''}
          </div>
        `;
      } else {
        thumbHtml = `
          <div class="rp-thumb-frame" style="cursor: pointer;" onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')">
            <img src="${safeThumbSrc}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="card-thumb" style="filter: blur(6px); opacity: 0.7;" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
            <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; padding: 4px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.34);">
              <span style="color: #fff; font-weight: 700; font-size: 10px; line-height: 1.2; text-align: center; max-width: 100%; white-space: normal; background: rgba(239,68,68,0.9); padding: 3px 7px; border-radius: 6px; display: inline-flex; align-items: center; gap: 4px;">
                <i class="fa-solid fa-lock"></i> ${escapeHtml(perms.requiredRoleLabel || 'Not Enrolled')}
              </span>
            </div>
          </div>
        `;
        actionBtnHtml = isAdminOnlyWord
          ? `
          <div class="rp-mat-card-actions" style="margin-top: auto; position: relative; z-index: 1;">
            <button type="button" class="btn btn-secondary btn-sm" style="width: 100%; padding: 5px 8px; font-size: 11px;" onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')">
              <i class="fa-solid fa-lock"></i> Faculty Only
            </button>
          </div>
        `
          : `
          <div class="rp-mat-card-actions" style="display:flex; flex-direction:column; margin-top: auto; padding-top:4px; position: relative; z-index: 1;">
            ${getBatchEnrollPreviewHint(perms.targetBatch, perms.requiredRoleLabel)}
            <button type="button" class="btn btn-primary btn-sm" style="flex: 1; width: 100%; padding: 5px 8px; font-size: 11px; font-weight: 700;" onclick="openEnrollForBatch('${escapeJsSingleQuoteArg(perms.targetBatch || '')}', '${safeRoleJs}')">
              <i class="fa-solid fa-graduation-cap"></i> Enroll
            </button>
          </div>
        `;
      }

      card.innerHTML = `
        ${thumbHtml}
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px 6px; margin-bottom:3px; position:relative; z-index:1;">
          <span class="mono-num" style="font-size: 10.5px; font-weight: 800; color: var(--primary);">#${serialNo}</span>
          ${wordStatusBadgeHtml}
          <span class="subtab-badge" style="font-size: 9.5px; padding: 1px 6px; margin-left:auto;">${escapeHtml(w.Category || 'General')}</span>
          ${typeof window.renderSaveBookmarkButtonHtml === 'function' ? window.renderSaveBookmarkButtonHtml('words', w.ID || w.id) : ''}
        </div>
        <strong style="font-size: 13px; margin-bottom: 3px; line-height: 1.32; min-height: 34px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; position: relative; z-index: 1; color: var(--secondary);">${safeTitleHtml}</strong>
        ${wordBatchMetaHtml}
        ${actionBtnHtml}
      `;
      return card;
    });

    if (highlightSerial > 0) {
      requestAnimationFrame(() => {
        const targetCard = grid.querySelector(`[data-word-serial="${highlightSerial}"]`);
        if (targetCard && typeof targetCard.scrollIntoView === 'function') {
          targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }
  }

window.jumpToWordNumber = function(rawNum) {
    const total = Number(window._rpWordsFilteredTotalCount || 0);
    if (total <= 0) {
      showToast('No words available in the current filter.');
      return;
    }
    const parsed = parseInt(String(rawNum || '').trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      showToast(`Enter a valid word number between 1 and ${total}.`);
      return;
    }
    const clamped = Math.max(1, Math.min(total, parsed));
    const inp = document.getElementById('words-jump-input');
    if (inp) inp.value = String(clamped);
    window._rpWordsWindowStartIndex = clamped - 1;
    window._rpWordsHighlightSerial = clamped;
    const grid = document.getElementById('words-grid');
    if (grid) {
      delete grid.dataset.renderedSig;
      delete grid.dataset.renderedCount;
    }
    renderWords(false, true);
    showToast(`Jumped directly to Word #${clamped} of ${total.toLocaleString()}.`);
  };

window.resetWordsWindowStart = function() {
    window._rpWordsWindowStartIndex = 0;
    window._rpWordsHighlightSerial = null;
    const inp = document.getElementById('words-jump-input');
    if (inp) inp.value = '';
    const grid = document.getElementById('words-grid');
    if (grid) {
      delete grid.dataset.renderedSig;
      delete grid.dataset.renderedCount;
    }
    renderWords(false, true);
  };

export function checkMaterialAccessPermissions(accessLevelRaw, itemOrTargetBatch = null) {
    // Strictly evaluate base role ONLY — Batch Monitors receive ZERO extra material view/download rights
    const isLoggedIn = Boolean(portalState.currentUser && (portalState.currentUser.userId || portalState.currentUser.email || portalState.currentUser.role));
    const rawRole = isLoggedIn ? String(portalState.currentUser.role || 'user').toLowerCase().trim() : 'guest';
    const _nowLocal = new Date();
    const todayIsoLocal = `${_nowLocal.getFullYear()}-${String(_nowLocal.getMonth() + 1).padStart(2, '0')}-${String(_nowLocal.getDate()).padStart(2, '0')}`;
    const isDateExpired = (rawDateStr) => {
      const s = String(rawDateStr || '').trim();
      if (!s || s === '-') return false;
      const iso = formatLocalDate(s);
      return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso < todayIsoLocal : false;
    };
    const isMemberExpired = rawRole === 'member' && isDateExpired(portalState.currentUser?.membershipValidUntil || portalState.currentUser?.MembershipValidUntil);
    const role = isMemberExpired ? 'user' : rawRole;
    const access = String(accessLevelRaw || 'public').toLowerCase().trim();

    let rawTargetBatch = '';
    if (itemOrTargetBatch && typeof itemOrTargetBatch === 'object') {
      rawTargetBatch = String(itemOrTargetBatch.TargetBatch || itemOrTargetBatch.targetBatch || itemOrTargetBatch.Batch || '').trim();
    } else if (typeof itemOrTargetBatch === 'string') {
      rawTargetBatch = itemOrTargetBatch.trim();
    }
    const targetBatchesList = normalizeBatchList(rawTargetBatch);
    const isAllBatchesTarget =
      targetBatchesList.length === 0 ||
      targetBatchesList.some(b => ['all', 'all_batches', '-', 'none', 'public', 'everyone', 'global'].includes(b.toLowerCase()));
    const isBatchRestricted = !isAllBatchesTarget;

    // Check if logged-in user is allotted to ANY of the material's target batches (supports multi-batch uploads & Member multi-batch scopes)
    let isInAllottedBatch = false;
    let isFreeTrailMat = false;
    if (isBatchRestricted && isLoggedIn) {
      isFreeTrailMat = targetBatchesList.some(tb => ['rp-trail', 'rp-trial', 'free tier', 'free batch', 'free'].includes(tb.toLowerCase()));
      const enrollExpired = isDateExpired(portalState.currentUser?.enrollmentValidUntil || portalState.currentUser?.EnrollmentValidUntil || portalState.currentUser?.BatchValidUntil);
      const directBatches = enrollExpired
        ? ['rp-trail']
        : normalizeBatchList(portalState.currentUser.batch || portalState.currentUser.Batch || '').map(b => b.toLowerCase());
      if (!directBatches.includes('rp-trail')) directBatches.push('rp-trail');
      const memberIncBatches = (role === 'member')
        ? normalizeBatchList(portalState.currentUser.memberIncludedBatches || portalState.currentUser.MemberIncludedBatches || '').map(b => b.toLowerCase())
        : [];
      if (isFreeTrailMat || targetBatchesList.some(tb => directBatches.includes(tb.toLowerCase()) || memberIncBatches.includes(tb.toLowerCase()))) {
        isInAllottedBatch = true;
      } else if (role === 'member' && isMemberAllowedForMaterialBatch(portalState.currentUser, targetBatchesList, portalState.globalData?.batchCreatedAtMap || null)) {
        isInAllottedBatch = true;
      } else if (!enrollExpired && typeof userHasBatchAssigned === 'function' && portalState.currentUser.userId) {
        try {
          isInAllottedBatch = targetBatchesList.some(tb =>
            Boolean(userHasBatchAssigned(portalState.currentUser.userId, tb, portalState.currentUser.batch || ''))
          );
        } catch (e) {}
      }
    }

    const batchTag = isBatchRestricted ? targetBatchesList.join(', ') : '';
    const isServerRedactedLock = Boolean(itemOrTargetBatch && typeof itemOrTargetBatch === 'object' && (itemOrTargetBatch.Locked === true || itemOrTargetBatch.locked === true));
    const materialTypeRaw = itemOrTargetBatch && typeof itemOrTargetBatch === 'object'
      ? (itemOrTargetBatch.Type || itemOrTargetBatch.type || itemOrTargetBatch.materialType || '')
      : '';
    let rawItemPdfDownloadable = '';
    if (itemOrTargetBatch && typeof itemOrTargetBatch === 'object') {
      rawItemPdfDownloadable = String(
        itemOrTargetBatch.PdfDownloadable ??
        itemOrTargetBatch.pdfDownloadable ??
        itemOrTargetBatch.DownloadAllowedRoles ??
        itemOrTargetBatch.downloadAllowedRoles ??
        ''
      ).trim();
      if ((!rawItemPdfDownloadable || rawItemPdfDownloadable === '-') && itemOrTargetBatch.ExtraMetaJson && itemOrTargetBatch.ExtraMetaJson !== '-') {
        try {
          const pm = JSON.parse(String(itemOrTargetBatch.ExtraMetaJson));
          rawItemPdfDownloadable = String(pm.PdfDownloadable ?? pm.pdfDownloadable ?? '').trim();
        } catch (_e) {}
      }
    }
    const evalCanDownload = (canViewFlag, fallbackFlag = false) =>
      resolveMaterialRoleDownloadPermission({
        canView: Boolean(canViewFlag),
        role,
        isSuperadmin: role === 'superadmin',
        pdfDownloadable: rawItemPdfDownloadable,
        fallbackCanDownload: Boolean(fallbackFlag)
      });

    // 1. SUPERADMIN ACCESS: Full access to non-batch-restricted (ALL / RP-Trail / Admin / Superadmin) materials.
    // For batch-restricted paid materials, Superadmin MUST have approved, non-expired batch assignment from Admin Panel.
    if (role === 'superadmin') {
      if (isBatchRestricted && !isFreeTrailMat && !isInAllottedBatch) {
        return {
          canView: false,
          canDownload: false,
          requiredRoleLabel: `Batch Approval Required (Admin Panel): ${rawTargetBatch}`,
          targetBatch: batchTag
        };
      }
      return { canView: true, canDownload: true, requiredRoleLabel: 'Superadmin Access', targetBatch: batchTag };
    }

    // 1A. ADMIN ACCESS SCOPE CHECK:
    // Every promoted User -> Admin retains personal Free Batch (RP-Trail), open ALL, Touch-Typing Studio, and any personally bought active batches.
    // Outside personal Free Batch / bought batches, enforce Superadmin MAT_* view scope AND restricted admin batch scope strictly.
    if (role === 'admin') {
      if (access === 'superadmin' || access === 'superadmin_only') {
        return {
          canView: false,
          canDownload: false,
          requiredRoleLabel: 'Superadmin Only',
          targetBatch: batchTag
        };
      }
      const normAdminMatType = String(materialTypeRaw || '').toLowerCase().replace(/[-_\s]/g, '').trim();
      if (normAdminMatType === 'learningtyping' && !isServerRedactedLock && access !== 'admin' && access !== 'admin_only') {
        return {
          canView: true,
          canDownload: evalCanDownload(true, false),
          requiredRoleLabel: 'Touch-Typing Studio (All Batches)',
          targetBatch: batchTag
        };
      }
      const isFreeBatchOrOpenAllForAdmin =
        (!isBatchRestricted || isFreeTrailMat) &&
        (access === 'public' || access === 'user' || access === 'user_viewable' || access === '');
      const isPersonallyBoughtActiveBatch =
        isBatchRestricted && !isFreeTrailMat && isInAllottedBatch;
      if (!isServerRedactedLock && (isFreeBatchOrOpenAllForAdmin || isPersonallyBoughtActiveBatch)) {
        return {
          canView: true,
          canDownload: evalCanDownload(true, false),
          requiredRoleLabel: isPersonallyBoughtActiveBatch ? `Batch: ${rawTargetBatch} (Enrolled)` : 'Free Tier (RP-Trial)',
          targetBatch: batchTag
        };
      }

      const isAdminTabContext = String(portalState.activeTab || '').toLowerCase() === 'admin';
      if (!isAdminTabContext) {
        return {
          canView: false,
          canDownload: false,
          requiredRoleLabel: isBatchRestricted && !isFreeTrailMat
            ? `Buy Batch to Access: ${rawTargetBatch}`
            : 'Restricted Material (Buy Batch or Admin Tab)',
          targetBatch: batchTag
        };
      }

      const effAdminPerms = typeof getEffectiveAdminRawPermissionsString === 'function'
        ? getEffectiveAdminRawPermissionsString(portalState.currentUser)
        : (portalState.currentUser?.adminPermissions || portalState.currentUser?.AdminPermissions || 'ALL');
      const adminViewCheck = canAdminViewMaterialScope(effAdminPerms, {
        role: 'admin',
        accessLevel: access,
        targetBatch: rawTargetBatch,
        materialType: materialTypeRaw
      });
      if (!adminViewCheck.allowed) {
        return {
          canView: false,
          canDownload: false,
          requiredRoleLabel: adminViewCheck.reason || 'Restricted by Superadmin',
          targetBatch: batchTag
        };
      }
      if (isBatchRestricted && !isFreeTrailMat) {
        const admBatchScope = getRestrictedAdminBatchScope(portalState.currentUser);
        if (admBatchScope.isRestricted && !isBatchAllowedForRestrictedAdmin(admBatchScope, rawTargetBatch)) {
          return {
            canView: false,
            canDownload: false,
            requiredRoleLabel: `Restricted: Outside Entitled Batch (${rawTargetBatch})`,
            targetBatch: batchTag
          };
        }
      }
    }

    // 1A-2. TOUCH-TYPING STUDIO (learningtyping) OPEN ACCESS:
    // Touch-Typing Studio exercises & passages are available to all logged-in students in Free Batch (RP-Trail) and all batches
    const normMatType = String(materialTypeRaw || '').toLowerCase().replace(/[-_\s]/g, '').trim();
    if (
      isLoggedIn &&
      normMatType === 'learningtyping' &&
      !isServerRedactedLock &&
      access !== 'admin' &&
      access !== 'admin_only' &&
      access !== 'superadmin' &&
      access !== 'superadmin_only'
    ) {
      return {
        canView: true,
        canDownload: evalCanDownload(true, false),
        requiredRoleLabel: 'Touch-Typing Studio (All Batches)',
        targetBatch: batchTag
      };
    }

    // 1B. SPECIAL COURSE / MODULE PERMISSION CHECK (for Students & Members allowed specific courses)
    // Free / RP-Trail / ALL public-or-user materials remain accessible for 1 attempt in other tabs
    // until the student enrolls in a batch covering that module (reattempts remain blocked by evaluateTestReattemptPermission).
    const isOpenFreeTrailInOtherModule = Boolean(
      isLoggedIn &&
      (access === 'public' || access === 'user' || access === 'user_viewable') &&
      (!isBatchRestricted || isFreeTrailMat)
    );
    if (
      isLoggedIn &&
      role !== 'admin' &&
      materialTypeRaw &&
      !isMaterialModuleAllowedForUser(portalState.currentUser, materialTypeRaw) &&
      !isOpenFreeTrailInOtherModule
    ) {
      return {
        canView: false,
        canDownload: false,
        requiredRoleLabel: `Course Locked: ${getSpecialCourseLabel(materialTypeRaw)}`,
        targetBatch: batchTag
      };
    }

    if (isServerRedactedLock) {
      const lockLbl = isBatchRestricted
        ? `Batch: ${rawTargetBatch}`
        : (access === 'superadmin' || access === 'superadmin_only' ? 'Superadmin Only'
          : (access === 'admin' || access === 'admin_only' ? 'Admins & Superadmin Only'
            : (access === 'member' || access === 'member_viewable' ? 'Members & Admins Only' : 'Authorized Users Only')));
      return { canView: false, canDownload: false, requiredRoleLabel: lockLbl, targetBatch: batchTag };
    }

    // 2. PUBLIC MATERIAL: All can open; download controlled by material Download Permission (default No, or Yes / Role-specific)
    if (access === 'public') {
      if (isBatchRestricted && !isInAllottedBatch && role !== 'admin') {
        return { canView: false, canDownload: false, requiredRoleLabel: `Batch: ${rawTargetBatch}`, targetBatch: batchTag };
      }
      return { canView: true, canDownload: evalCanDownload(true, false), requiredRoleLabel: 'Public (All Users)', targetBatch: batchTag };
    }

    // 3. USER MATERIAL: User, Member, Admin, Superadmin, and Allotted Batch User can open; download controlled by per-material Download Permission
    if (access === 'user' || access === 'user_viewable') {
      const canView = isBatchRestricted
        ? (isLoggedIn && (isInAllottedBatch || role === 'admin'))
        : (isLoggedIn && ['user', 'member', 'admin'].includes(role));
      return {
        canView,
        canDownload: evalCanDownload(canView, false),
        requiredRoleLabel: isBatchRestricted ? `Batch: ${rawTargetBatch} (User+)` : 'Registered Users',
        targetBatch: batchTag
      };
    }

    // 4. MEMBER MATERIAL: Member, Admin, Superadmin, and Allotted Paid-Batch Student can open; download controlled by per-material Download Permission
    if (access === 'member' || access === 'member_viewable') {
      const canView = isBatchRestricted
        ? (((role === 'member' || !isFreeTrailMat) && isLoggedIn && isInAllottedBatch) || role === 'admin')
        : (role === 'member' || role === 'admin');
      return {
        canView,
        canDownload: evalCanDownload(canView, false),
        requiredRoleLabel: isBatchRestricted ? `Batch: ${rawTargetBatch} (Members Only)` : 'Members & Admins Only',
        targetBatch: batchTag
      };
    }

    // 5. ADMIN MATERIAL: Admin, Superadmin, and Allotted Batch User can open; download controlled by per-material Download Permission
    if (access === 'admin' || access === 'admin_only') {
      const canView = (role === 'admin') || (isBatchRestricted && isLoggedIn && isInAllottedBatch);
      return {
        canView,
        canDownload: evalCanDownload(canView, false),
        requiredRoleLabel: isBatchRestricted ? `Admin / Batch: ${rawTargetBatch}` : 'Admins & Superadmin Only',
        targetBatch: batchTag
      };
    }

    // 6. SUPERADMIN MATERIAL: Superadmin ONLY can open & download
    if (access === 'superadmin' || access === 'superadmin_only') {
      return {
        canView: false,
        canDownload: false,
        requiredRoleLabel: 'Superadmin Only',
        targetBatch: batchTag
      };
    }

    // Default safe fallback: logged-in view only, download controlled by per-material Download Permission
    const fallbackCanView = isLoggedIn && (!isBatchRestricted || isInAllottedBatch || role === 'admin');
    return {
      canView: fallbackCanView,
      canDownload: evalCanDownload(fallbackCanView, false),
      requiredRoleLabel: isBatchRestricted ? `Batch: ${rawTargetBatch}` : 'Registered Users',
      targetBatch: batchTag
    };
  }

function getStudentMaterialAccessLabel(accessLevel, perms) {
    const acc = String(accessLevel || 'public').toLowerCase().trim();
    if (acc === 'public' || acc === 'free') return 'Free';
    if (acc === 'admin' || acc === 'superadmin') return 'Faculty Only';
    if (perms && perms.canView) return 'Enrolled';
    return 'Not Enrolled';
  }

function getMaterialCategoryTint(categoryLabel, materialType) {
    const palettes = [
      { bg: 'linear-gradient(135deg, rgba(37, 99, 235, 0.10), rgba(59, 130, 246, 0.04))', border: 'rgba(37, 99, 235, 0.22)', accent: '#1d4ed8', icon: 'fa-file-pdf' },
      { bg: 'linear-gradient(135deg, rgba(13, 148, 136, 0.10), rgba(20, 184, 166, 0.04))', border: 'rgba(13, 148, 136, 0.22)', accent: '#0f766e', icon: 'fa-newspaper' },
      { bg: 'linear-gradient(135deg, rgba(124, 58, 237, 0.10), rgba(139, 92, 246, 0.04))', border: 'rgba(124, 58, 237, 0.22)', accent: '#6d28d9', icon: 'fa-book-open' },
      { bg: 'linear-gradient(135deg, rgba(217, 119, 6, 0.10), rgba(245, 158, 11, 0.04))', border: 'rgba(217, 119, 6, 0.22)', accent: '#b45309', icon: 'fa-scale-balanced' },
      { bg: 'linear-gradient(135deg, rgba(225, 29, 72, 0.09), rgba(244, 63, 94, 0.04))', border: 'rgba(225, 29, 72, 0.20)', accent: '#be123c', icon: 'fa-file-lines' }
    ];
    const seed = String(categoryLabel || materialType || 'General').trim().toLowerCase();
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash * 31) + seed.charCodeAt(i)) >>> 0;
    }
    const base = palettes[hash % palettes.length];
    if (materialType === 'audio') {
      return { ...base, icon: 'fa-headphones', kindHint: 'Audio Dictation' };
    }
    return { ...base, kindHint: 'Study PDF' };
  }

export function renderMaterialsList(type, filterSubtab) {
    const grid = document.getElementById(`${type}-grid`);
    if (!grid) return;

    const normalizedTargetType = String(type || '').toLowerCase().trim();
    const resolveMatCategory = (m) => {
      const rawSub = String(m.Subtab || m.subtab || '').trim();
      if (rawSub && rawSub !== '-') return rawSub;
      const rawCat = String(m.Category || m.category || '').trim();
      if (rawCat && rawCat !== '-') return rawCat;
      return 'General';
    };
    const extractAudioTranscriptText = (m) => (m.ThumbnailUrl && m.ThumbnailUrl !== '-' && !/^https?:\/\//i.test(String(m.ThumbnailUrl).trim()))
      ? m.ThumbnailUrl
      : ((!(/^https?:\/\//i.test(String(m.ContentOrUrl || '').trim()))) ? (m.ContentOrUrl || '') : '');

    let items = (portalState.materialsData || []).filter(m => m && isMaterialPublishedAndVisible(m) && isMaterialTypeMatch(m.Type || m.type, normalizedTargetType));

    const searchInput =
      document.getElementById(`${type}-search-input`) ||
      document.getElementById(`${normalizedTargetType}-search-input`) ||
      document.getElementById(`${normalizedTargetType}-search`);
    const searchQuery = searchInput ? searchInput.value.toLowerCase().trim() : '';

    if (filterSubtab && filterSubtab !== 'ALL' && !searchQuery) {
      const normalizedFilterSubtab = String(filterSubtab).toLowerCase().trim();
      items = items.filter(m => resolveMatCategory(m).toLowerCase() === normalizedFilterSubtab);
    }

    if (searchQuery) {
      items = items.filter(m => 
        String(m.Title ?? '').toLowerCase().includes(searchQuery) ||
        String(m.Category ?? '').toLowerCase().includes(searchQuery) ||
        String(m.Subtab ?? '').toLowerCase().includes(searchQuery)
      );
    }

    const audioSortVal = normalizedTargetType === 'audio' ? (document.getElementById('audio-sort-select')?.value || 'newest') : 'newest';
    if (audioSortVal === 'asc') {
      items = [...items].sort((a, b) => String(a.Title ?? a.Name ?? '').localeCompare(String(b.Title ?? b.Name ?? ''), undefined, { numeric: true, sensitivity: 'base' }));
    } else {
      items = sortMaterialsLatestFirst(items);
    }
    if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
      items = window.applyCatalogExtraFiltersAndSort(normalizedTargetType, items, {
        sortSelectId: normalizedTargetType === 'audio' ? 'audio-sort-select' : 'pdf-sort-select',
        getLengthFn: (m) => Number(m.WordCount ?? m.wordCount ?? 0) || countMasterPassageWords(extractAudioTranscriptText(m))
      });
    }
    // Always display EVERY card irrespective of locked/open, showing accessible items before locked ones
    const permsByItem = new Map();
    const getCachedPerms = (m) => {
      if (!permsByItem.has(m)) {
        permsByItem.set(m, checkMaterialAccessPermissions(String(m.AccessLevel || 'public').toLowerCase(), m));
      }
      return permsByItem.get(m);
    };
    items = [...items].sort((a, b) => {
      const aOpen = getCachedPerms(a).canView ? 1 : 0;
      const bOpen = getCachedPerms(b).canView ? 1 : 0;
      return bOpen - aOpen;
    });
    items = applyCatalogEnrollmentFilter(normalizedTargetType, items, (m) => {
      const acc = String(m.AccessLevel || 'public').toLowerCase();
      return getEnrollmentFilterBucket(acc, getCachedPerms(m));
    });
    if (items.length === 0) {
      const isMatLoading = (typeof window.isMaterialTypeLoading === 'function')
        ? window.isMaterialTypeLoading(normalizedTargetType, { itemCount: 0, hasActiveFilter: Boolean(searchQuery) })
        : Boolean(window.isPortalDataLoading);
      if (isMatLoading) {
        const label = normalizedTargetType === 'audio' ? 'audio dictations' : 'PDFs';
        grid.innerHTML = `<div class="rp-catalog-loading-state" style="grid-column: 1 / -1; text-align:center; padding:36px 18px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-spinner fa-spin" style="color:var(--primary); margin-right:8px;"></i> Loading ${label}…</div>`;
        return;
      }
      const matOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
      const hasAnyMats = Array.isArray(portalState.materialsData) && portalState.materialsData.length > 0;
      if (matOffline && !hasAnyMats && typeof window.renderCatalogRetryState === 'function') {
        grid.innerHTML = window.renderCatalogRetryState(normalizedTargetType);
      } else {
        grid.innerHTML = renderCatalogEmptyState(
          normalizedTargetType,
          `No matching ${normalizedTargetType === 'audio' ? 'audio dictations' : 'PDFs'} found`,
          'Try adjusting your search, category, or access filter.'
        );
      }
      return;
    }

    streamRenderCardsToContainer(grid, items, (item) => {
      const accessLevel = String(item.AccessLevel || 'public').toLowerCase();
      const perms = getCachedPerms(item);
      const canView = perms.canView;
      const canDownload = perms.canDownload;
      const escJsAttr = (val) => escapeHtml(String(val ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029'));
      const batchTagSafe = escJsAttr(perms.targetBatch || '');

      const materialType = String(item.Type || '').toLowerCase();

      const card = document.createElement('div');
      card.className = 'card';
      card.style.position = 'relative';

      const defaultThumb = getThumbnailUrl(item);
      const isFallbackLogoThumb = !defaultThumb || defaultThumb === DEFAULT_LOGO_URL || /(?:^|\/)logo\.png(?:$|[?#])/i.test(String(defaultThumb));
      const categoryLabel = resolveMatCategory(item);
      const tint = getMaterialCategoryTint(categoryLabel, materialType);
      const studentAccessLabel = getStudentMaterialAccessLabel(accessLevel, perms);
      const displayTitle = String(item.Title ?? item.Name ?? item.Word ?? '-');
      const safeTitleHtml = escapeHtml(displayTitle);
      const safeTitle = escJsAttr(displayTitle);
      const rawMaterialUrl = String(
        (item.ContentOrUrl && item.ContentOrUrl !== '-')
          ? item.ContentOrUrl
          : ((item.AttachedPdfUrl && item.AttachedPdfUrl !== '-')
            ? item.AttachedPdfUrl
            : (item.Url || item.PDFUrl || item.FileURL || ''))
      ).trim();
      const safeUrl = escJsAttr(rawMaterialUrl);
      const safeItemId = escJsAttr(item.ID || item.id || '');
      const safeType = escJsAttr(type || materialType || 'pdf');
      const safeAccess = escJsAttr(accessLevel);
      const safeRoleHtml = escapeHtml(perms.requiredRoleLabel || '');
      const safeRoleJs = escJsAttr(perms.requiredRoleLabel || '');
      const safeThumbUrl = escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(defaultThumb, 'image') : defaultThumb);
      const safeLogoUrl = escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(DEFAULT_LOGO_URL, 'image') : DEFAULT_LOGO_URL);

      const audioMasterText = materialType === 'audio' ? extractAudioTranscriptText(item) : '';
      const audioMasterWordsCount = materialType === 'audio'
        ? (countMasterPassageWords(audioMasterText) || Number(item.WordCount ?? item.wordCount ?? 0) || 0)
        : 0;
      const audioMasterStrokesCount = materialType === 'audio'
        ? (countMasterPassageStrokes(audioMasterText) || Number(item.StrokeCount ?? item.strokeCount ?? 0) || 0)
        : 0;
      const isPendingAudioDraft = materialType === 'audio' && canView && audioMasterWordsCount === 0 && audioMasterStrokesCount === 0;

      const isPdfTarget = materialType === 'pdf' || /\.pdf(\?|$|#)/i.test(rawMaterialUrl) || (item.AttachedPdfUrl && item.AttachedPdfUrl !== '-' && !item.VoiceUrl && !item.AudioUrl);
      const downloadTooltip = materialType === 'audio'
        ? (isPdfTarget ? 'Download Script PDF' : 'Download MP3 Audio')
        : 'Download PDF';

      let actionButtonsHtml = '';
      let thumbHtml = '';

      if (canView) {
        if (isFallbackLogoThumb) {
          thumbHtml = `
            <div class="rp-thumb-frame rp-thumb-fallback-branded" style="--rp-cat-bg:${tint.bg}; --rp-cat-border:${tint.border}; --rp-cat-accent:${tint.accent};">
              <span class="rp-thumb-cat-chip"><i class="fa-solid ${tint.icon}" aria-hidden="true"></i> ${escapeHtml(categoryLabel)}</span>
              ${materialType === 'audio' ? '' : `<span class="rp-thumb-kind-hint">${escapeHtml(tint.kindHint)}</span>`}
              <img src="${safeLogoUrl}" alt="" aria-hidden="true" loading="lazy" decoding="async" class="rp-thumb-watermark-logo">
            </div>
          `;
        } else {
          thumbHtml = `
            <div class="rp-thumb-frame" style="background: #fff !important;">
              <img src="${safeThumbUrl}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="card-thumb" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
            </div>
          `;
        }

        const isMatSyncing = Boolean(window.isPortalDataLoading) && !isMaterialPayloadHydrated(item, normalizedTargetType || materialType);
        if (materialType === 'audio') {
          actionButtonsHtml = `
            <div class="rp-mat-card-actions">
              ${isPendingAudioDraft
                ? `<button type="button" class="btn btn-secondary btn-sm" disabled style="flex:1; font-size:11px; padding:6px 10px; opacity:0.72; cursor:not-allowed;" title="Transcript is being prepared"><i class="fa-regular fa-clock"></i> Transcript Pending</button>`
                : `<button type="button" class="btn btn-primary btn-sm" ${isMatSyncing ? 'data-rp-syncing="1"' : ''} style="flex:1; font-size:11px; padding:6px 10px;" onclick="startAudioDictationTestById('${safeItemId}')">
                    <i class="fa-solid fa-headphones"></i> Dictation &amp; Transcribe
                  </button>`}
              ${canDownload ? `<button type="button" class="btn btn-secondary btn-sm" style="font-size:12px; padding:6px 11px; min-width:34px;" title="${downloadTooltip}" aria-label="${downloadTooltip}" onclick="downloadItem('${safeUrl}', '${safeTitle}', '${safeAccess}', '${batchTagSafe}', 'audio', { materialId: '${safeItemId}' })"><i class="fa-solid fa-download" aria-hidden="true"></i></button>` : ''}
            </div>
          `;
        } else {
          actionButtonsHtml = `
            <div class="rp-mat-card-actions">
              <button type="button" class="btn btn-primary btn-sm" ${isMatSyncing ? 'data-rp-syncing="1"' : ''} style="flex:1; font-size:11px; padding:6px 10px;" onclick="viewItem('${safeType}', '${safeUrl}', '${safeTitle}', '${safeAccess}', '${batchTagSafe}', '${safeItemId}')"><i class="fa-solid fa-eye"></i> View</button>
              ${canDownload ? `<button type="button" class="btn btn-secondary btn-sm" style="font-size:12px; padding:6px 11px; min-width:34px;" title="${downloadTooltip}" aria-label="${downloadTooltip}" onclick="downloadItem('${safeUrl}', '${safeTitle}', '${safeAccess}', '${batchTagSafe}', '${safeType}', { materialId: '${safeItemId}' })"><i class="fa-solid fa-download" aria-hidden="true"></i></button>` : ''}
            </div>
          `;
        }
      } else {
        thumbHtml = `
          <div class="rp-thumb-frame" style="cursor: pointer;" onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')">
            <img src="${safeThumbUrl}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="card-thumb" style="filter: blur(6px); opacity: 0.7;" onerror="window.rpHandleImageError && window.rpHandleImageError(this)">
            <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; padding: 4px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.34);">
              <span style="color: #fff; font-weight: 700; font-size: 10px; line-height: 1.2; text-align: center; max-width: 100%; white-space: normal; background: rgba(239,68,68,0.9); padding: 3px 7px; border-radius: 6px; display: inline-flex; align-items: center; gap: 4px;">
                <i class="fa-solid fa-lock"></i> ${safeRoleHtml}
              </span>
            </div>
          </div>
        `;
        actionButtonsHtml = studentAccessLabel === 'Faculty Only'
          ? `
          <div class="rp-mat-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" style="width:100%; font-size:11px; padding:6px 10px; background: var(--border); color: var(--text-muted); cursor: pointer;" onclick="showToast('Access Denied: Restricted to ${safeRoleJs}')">
              <i class="fa-solid fa-lock"></i> Faculty Only
            </button>
          </div>
        `
          : `
          <div class="rp-mat-card-actions" style="flex-direction:column;">
            ${getBatchEnrollPreviewHint(perms.targetBatch, perms.requiredRoleLabel)}
            <button type="button" class="btn btn-primary btn-sm" style="width:100%; font-size:11px; padding:6px 10px; font-weight:700;" onclick="openEnrollForBatch('${batchTagSafe}', '${safeRoleJs}')">
              <i class="fa-solid fa-graduation-cap"></i> Enroll
            </button>
          </div>
        `;
      }

      let audioMasterWordsBadgeHtml = '';
      if (materialType === 'audio') {
        audioMasterWordsBadgeHtml = `<span class="subtab-badge" style="position:relative; z-index:1; margin-top:2px; font-size:10px; padding:2px 7px; background:rgba(37,99,235,0.12); color:var(--primary); font-weight:800;"><i class="fa-solid fa-keyboard" style="margin-right:4px;"></i>${audioMasterWordsCount.toLocaleString()} W · ${audioMasterStrokesCount.toLocaleString()} Chars</span>`;
      }
      const matAttempt = materialType === 'audio' ? getAttemptSummaryForItem(item) : null;

      const accessIcon = studentAccessLabel === 'Free' ? 'fa-circle-check' : (studentAccessLabel === 'Enrolled' ? 'fa-user-check' : 'fa-lock');
      const accessClass = studentAccessLabel === 'Free' ? 'is-free' : (studentAccessLabel === 'Enrolled' ? 'is-enrolled' : (studentAccessLabel === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'));
      const batchMetaHtml = perms.targetBatch ? `<span>&middot;</span><span><i class="fa-solid fa-layer-group" style="margin-right:3px;"></i>${escapeHtml(perms.targetBatch)}</span>` : '';
      const categoryMetaHtml = ((materialType === 'audio' || materialType === 'pdf') && isFallbackLogoThumb)
        ? ''
        : `<span><i class="fa-solid fa-folder-open" style="margin-right:3px; opacity:0.75;"></i>${escapeHtml(categoryLabel)}</span><span>&middot;</span>`;

      card.innerHTML = `
        <div class="rp-mat-card-body">
          ${thumbHtml}
          <strong class="rp-mat-card-title">${safeTitleHtml}</strong>
          <div class="rp-mat-card-meta">
            ${categoryMetaHtml}
            <span class="rp-enroll-badge ${accessClass}"><i class="fa-solid ${accessIcon}"></i> ${escapeHtml(studentAccessLabel)}</span>
            ${matAttempt ? matAttempt.html : ''}
            ${batchMetaHtml}
            ${materialType === 'audio' && typeof window.renderSaveBookmarkButtonHtml === 'function' ? window.renderSaveBookmarkButtonHtml('audio', item.ID || item.id) : ''}
          </div>
          ${audioMasterWordsBadgeHtml}
        </div>
        ${actionButtonsHtml}
      `;
      return card;
    });
  }

export async function viewItem(type, url, title, accessLevel = 'public', targetBatch = '', materialId = '') {
    const cleanMatId = String(materialId || '').trim();
    const lockKey = `view:${cleanMatId || String(type || 'pdf') + ':' + String(title || url || '').slice(0, 48)}`;
    if (!acquireMaterialOpenLock(lockKey, 12000)) return;
    const startTab = String(portalState.activeTab || '').trim();
    if (typeof window.captureOriginTabForModal === 'function') window.captureOriginTabForModal(startTab);
    if (typeof window.resetViewerAndExamScrollPositions === 'function') window.resetViewerAndExamScrollPositions();
    try {
      const findMatchedMat = () => {
        const allMats = [
          ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
          ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : [])
        ];
        return (cleanMatId && allMats.find(m => m && String(m.ID || m.id || '').trim() === cleanMatId))
          || allMats.find(m => m && String(m.Type || '').toLowerCase() === String(type || 'pdf').toLowerCase() && (
            (url && String(m.ContentOrUrl || m.AttachedPdfUrl || '').trim() === String(url).trim()) ||
            (title && String(m.Title || m.Name || '').trim() === String(title).trim())
          ))
          || null;
      };

      let matchedMat = findMatchedMat();
      const rawArgUrl = String(url || '').trim();
      const hasValidArgUrl = Boolean(rawArgUrl && rawArgUrl !== '-' && !rawArgUrl.startsWith('STREAM_REF:') && !rawArgUrl.startsWith('CBT_SHEET:'));
      if (!hasValidArgUrl && (!matchedMat || !isMaterialPayloadHydrated(matchedMat, type || 'pdf'))) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Material…', title || 'Preparing document', 15000);
        }
        matchedMat = await resolveOrHydrateMaterialRecord(matchedMat || { ID: cleanMatId, Title: title, Type: type || 'pdf' }, { type: type || 'pdf', materialId: cleanMatId, title }) || findMatchedMat();
        if (startTab && portalState.activeTab && portalState.activeTab !== startTab) return;
      }

      const matContext = matchedMat
        ? { ...matchedMat, Type: matchedMat.Type || type, TargetBatch: matchedMat.TargetBatch || targetBatch }
        : { ID: cleanMatId, Type: type, TargetBatch: targetBatch };
      const perms = checkMaterialAccessPermissions(accessLevel, matContext);
      if (!perms.canView) {
        showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
        return;
      }

      const matUrl = matchedMat
        ? String(matchedMat.ContentOrUrl || matchedMat.AttachedPdfUrl || matchedMat.Url || matchedMat.PDFUrl || matchedMat.FileURL || '').trim()
        : '';
      const effectiveUrl = hasValidArgUrl
        ? rawArgUrl
        : ((matUrl && matUrl !== '-' && !matUrl.startsWith('STREAM_REF:') && !matUrl.startsWith('CBT_SHEET:')) ? matUrl : '');
      const effectiveMatId = cleanMatId || (matchedMat ? String(matchedMat.ID || matchedMat.id || '').trim() : '');
      if (!effectiveUrl) {
        showToast(window.isPortalDataLoading ? 'Material is still loading — please tap View again in a moment.' : 'Material link or content is not available yet.');
        return;
      }
      logPortalAction('VIEW_MATERIAL', `Opened & viewed ${String(type || 'PDF').toUpperCase()} material: ${title} [Access: ${accessLevel}${targetBatch ? ' | Batch: ' + targetBatch : ''}]`);
      await openPdfModal(effectiveUrl, title, accessLevel, targetBatch, { type: type || 'pdf', materialId: effectiveMatId });
    } catch (viewErr) {
      console.error('viewItem open failed:', viewErr);
      showToast('Could not open material right now. Please try again.');
    } finally {
      releaseMaterialOpenLock(lockKey);
      if (typeof window.hideInstantPortalActionLoader === 'function') {
        window.hideInstantPortalActionLoader();
      }
    }
  }

function _looksLikeHtmlBytes(bytes) {
    if (!bytes || bytes.byteLength < 6) return false;
    const len = Math.min(bytes.byteLength, 256);
    let head = '';
    for (let i = 0; i < len; i++) head += String.fromCharCode(bytes[i]);
    const clean = head.trimStart().toLowerCase();
    return clean.startsWith('<!doctype html') || clean.startsWith('<html') || clean.startsWith('<head') || clean.startsWith('<script');
  }

function _isPdfBytes(bytes) {
    if (!bytes || bytes.byteLength < 5) return false;
    const lim = Math.min(bytes.byteLength - 4, 1024);
    for (let i = 0; i <= lim; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) return true;
    }
    return false;
  }

function _detectDownloadMimeAndExt(bytes, contentType, urlStr, kindHint) {
    const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
    const u = String(urlStr || '').toLowerCase();
    const hint = String(kindHint || '').toLowerCase();

    // 1. Magic byte inspection (most reliable!)
    if (bytes && bytes.byteLength >= 4) {
      if (_isPdfBytes(bytes)) return { mime: 'application/pdf', ext: 'pdf', isPdf: true };
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', ext: 'png', isPdf: false };
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg', isPdf: false };
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { mime: 'image/gif', ext: 'gif', isPdf: false };
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes.byteLength >= 12) {
        if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return { mime: 'image/webp', ext: 'webp', isPdf: false };
        if (bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) return { mime: 'audio/wav', ext: 'wav', isPdf: false };
      }
      if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
        return { mime: 'audio/mpeg', ext: 'mp3', isPdf: false };
      }
      if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return { mime: 'audio/ogg', ext: 'ogg', isPdf: false };
      if (bytes.byteLength >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        return { mime: 'video/mp4', ext: 'mp4', isPdf: false };
      }
    }

    // 2. Content-Type header mapping
    const ctMap = {
      'application/pdf': { mime: 'application/pdf', ext: 'pdf', isPdf: true },
      'image/png': { mime: 'image/png', ext: 'png', isPdf: false },
      'image/jpeg': { mime: 'image/jpeg', ext: 'jpg', isPdf: false },
      'image/jpg': { mime: 'image/jpeg', ext: 'jpg', isPdf: false },
      'image/webp': { mime: 'image/webp', ext: 'webp', isPdf: false },
      'image/gif': { mime: 'image/gif', ext: 'gif', isPdf: false },
      'image/svg+xml': { mime: 'image/svg+xml', ext: 'svg', isPdf: false },
      'audio/mpeg': { mime: 'audio/mpeg', ext: 'mp3', isPdf: false },
      'audio/mp3': { mime: 'audio/mpeg', ext: 'mp3', isPdf: false },
      'audio/wav': { mime: 'audio/wav', ext: 'wav', isPdf: false },
      'audio/ogg': { mime: 'audio/ogg', ext: 'ogg', isPdf: false },
      'audio/mp4': { mime: 'audio/mp4', ext: 'm4a', isPdf: false },
      'video/mp4': { mime: 'video/mp4', ext: 'mp4', isPdf: false },
      'video/webm': { mime: 'video/webm', ext: 'webm', isPdf: false },
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { mime: ct, ext: 'docx', isPdf: false },
      'application/msword': { mime: ct, ext: 'doc', isPdf: false },
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { mime: ct, ext: 'xlsx', isPdf: false },
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': { mime: ct, ext: 'pptx', isPdf: false },
      'application/zip': { mime: 'application/zip', ext: 'zip', isPdf: false },
      'text/plain': { mime: 'text/plain', ext: 'txt', isPdf: false },
      'text/csv': { mime: 'text/csv', ext: 'csv', isPdf: false }
    };
    if (ct && ctMap[ct]) return ctMap[ct];

    // 3. URL extension mapping
    const extMatch = u.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
    if (extMatch) {
      const ext = extMatch[1].toLowerCase();
      if (ext === 'pdf') return { mime: 'application/pdf', ext: 'pdf', isPdf: true };
      if (ext === 'png') return { mime: 'image/png', ext: 'png', isPdf: false };
      if (ext === 'jpg' || ext === 'jpeg') return { mime: 'image/jpeg', ext: 'jpg', isPdf: false };
      if (ext === 'webp') return { mime: 'image/webp', ext: 'webp', isPdf: false };
      if (ext === 'gif') return { mime: 'image/gif', ext: 'gif', isPdf: false };
      if (ext === 'svg') return { mime: 'image/svg+xml', ext: 'svg', isPdf: false };
      if (ext === 'mp3') return { mime: 'audio/mpeg', ext: 'mp3', isPdf: false };
      if (ext === 'wav') return { mime: 'audio/wav', ext: 'wav', isPdf: false };
      if (ext === 'm4a') return { mime: 'audio/mp4', ext: 'm4a', isPdf: false };
      if (ext === 'ogg') return { mime: 'audio/ogg', ext: 'ogg', isPdf: false };
      if (ext === 'mp4') return { mime: 'video/mp4', ext: 'mp4', isPdf: false };
      if (['docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'zip', 'txt', 'csv'].includes(ext)) {
        return { mime: 'application/octet-stream', ext, isPdf: false };
      }
    }

    // 4. Kind hint fallback
    if (hint === 'image') return { mime: 'image/png', ext: 'png', isPdf: false };
    if (hint === 'audio') return { mime: 'audio/mpeg', ext: 'mp3', isPdf: false };
    if (hint === 'video') return { mime: 'video/mp4', ext: 'mp4', isPdf: false };
    return { mime: 'application/pdf', ext: 'pdf', isPdf: false };
  }

function _triggerBrowserBlobDownload(blob, fileName) {
    const objUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (_e) {} }, 30000);
  }

async function _tryExportRenderedImageToBlob(rawUrl) {
    try {
      const candidates = [];
      const modalImg = document.getElementById('embedded-modal-img');
      if (modalImg && modalImg.complete && modalImg.naturalWidth > 0) {
        candidates.push(modalImg);
      }
      const driveId = extractGoogleDriveFileId(rawUrl);
      document.querySelectorAll('img').forEach((img) => {
        if (img === modalImg || !img.complete || img.naturalWidth <= 0) return;
        const src = String(img.currentSrc || img.src || '');
        if ((rawUrl && src === rawUrl) || (driveId && src.includes(driveId))) {
          candidates.push(img);
        }
      });
      for (const imgEl of candidates) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = imgEl.naturalWidth;
          canvas.height = imgEl.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(imgEl, 0, 0);
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
          if (blob && blob.size > 64) return blob;
        } catch (_taintErr) {
          // Cross-origin tainted canvas; skip to next candidate
        }
      }
    } catch (_e) {}
    return null;
  }

let _rpDownloadHudHideTimer = null;

function _updateDownloadProgressHud({ title = 'Study Material', stage = 'Preparing download...', pct = null, kind = 'pdf', status = 'loading' } = {}) {
  try {
    if (_rpDownloadHudHideTimer) {
      clearTimeout(_rpDownloadHudHideTimer);
      _rpDownloadHudHideTimer = null;
    }
    let hud = document.getElementById('rp-download-progress-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'rp-download-progress-hud';
      hud.setAttribute('role', 'status');
      hud.setAttribute('aria-live', 'polite');
      document.body.appendChild(hud);
    }
    const iconByKind = kind === 'image'
      ? 'fa-image'
      : (kind === 'audio' ? 'fa-headphones' : (kind === 'video' ? 'fa-film' : 'fa-file-pdf'));
    const finalIcon = status === 'done'
      ? 'fa-circle-check'
      : (status === 'error' ? 'fa-triangle-exclamation' : iconByKind);
    const hasPct = typeof pct === 'number' && !isNaN(pct) && pct >= 0;
    const clampedPct = hasPct ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
    const safeTitle = escapeHtml(String(title || 'Study Material').slice(0, 64));
    const safeStage = escapeHtml(String(stage || 'Downloading...'));

    hud.className = `rp-dl-hud is-visible is-${status} is-kind-${kind}`;
    hud.innerHTML = `
      <div class="rp-dl-hud-icon"><i class="fa-solid ${finalIcon}"></i></div>
      <div class="rp-dl-hud-body">
        <div class="rp-dl-hud-top">
          <strong class="rp-dl-hud-title">${safeTitle}</strong>
          <span class="rp-dl-hud-pct mono-num">${status === 'done' ? '100%' : (status === 'error' ? '!' : (hasPct ? clampedPct + '%' : 'LIVE'))}</span>
        </div>
        <div class="rp-dl-hud-stage">${safeStage}</div>
        <div class="rp-dl-hud-track">
          <div class="rp-dl-hud-fill${hasPct || status === 'done' || status === 'error' ? '' : ' is-indeterminate'}" style="${status === 'done' ? 'width:100%;' : (status === 'error' ? 'width:100%;' : (hasPct ? `width:${clampedPct}%;` : ''))}"></div>
        </div>
      </div>
      <button type="button" class="rp-dl-hud-close" aria-label="Close download indicator" onclick="var el=document.getElementById('rp-download-progress-hud'); if(el){el.classList.remove('is-visible');}">&times;</button>
    `;
    if (status === 'done' || status === 'error') {
      _rpDownloadHudHideTimer = setTimeout(() => {
        const el = document.getElementById('rp-download-progress-hud');
        if (el) el.classList.remove('is-visible');
      }, status === 'done' ? 3000 : 4800);
    }
  } catch (_hudErr) {}
}

async function _readResponseBytesWithProgress(resp, onProgress, maxBytes = 0) {
  const totalBytes = Number(resp.headers.get('content-length') || 0);
  if (maxBytes > 0 && totalBytes > maxBytes) {
    try { await resp.body?.cancel(); } catch (_c) {}
    return { overflowed: true, bytes: null, receivedBytes: totalBytes };
  }
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks = [];
    let received = 0;
    let lastTick = 0;
    let lastReportedPct = -1;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.byteLength;
        if (maxBytes > 0 && received > maxBytes) {
          try { await reader.cancel(); } catch (_c) {}
          return { overflowed: true, bytes: null, receivedBytes: received };
        }
        chunks.push(value);
        const now = Date.now();
        const curPct = totalBytes > 0 ? Math.min(100, Math.round((received / totalBytes) * 100)) : -1;
        const pctChanged = curPct >= 0 && curPct !== lastReportedPct;
        if (typeof onProgress === 'function' && (pctChanged || (totalBytes <= 0 && now - lastTick > 70) || (totalBytes > 0 && received >= totalBytes))) {
          lastTick = now;
          if (curPct >= 0) lastReportedPct = curPct;
          onProgress(received, totalBytes);
        }
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { overflowed: false, bytes: merged, receivedBytes: received };
  }
  const ab = await resp.arrayBuffer();
  const arr = new Uint8Array(ab);
  return { overflowed: false, bytes: arr, receivedBytes: arr.byteLength };
}

function _triggerNativeStreamingDownload(targetUrl, fileName, sameTabAttachment = true) {
  const cleanHref = String(targetUrl || '').trim();
  if (!cleanHref) return false;
  if (!cleanHref.startsWith('/api/media-proxy') && !/^https?:\/\//i.test(cleanHref)) return false;
  const link = document.createElement('a');
  link.href = cleanHref;
  if (fileName) link.download = fileName;
  link.rel = 'noopener noreferrer';
  link.referrerPolicy = 'no-referrer';
  if (!sameTabAttachment) {
    link.target = '_blank';
  }
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => { try { link.remove(); } catch (_e) {} }, 150);
  return true;
}

export async function downloadItem(url, title, accessLevel = 'public', targetBatch = '', kindHint = '', opts = null) {
    if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('downloading study materials')) return;
    const matId = opts && opts.materialId ? String(opts.materialId).trim() : '';
    const unwrappedTargetUrl = unwrapProxyAndNormalizeDownloadUrl(String(url || '').trim());
    const allKnownMaterials = [
      ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
      ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : [])
    ];
    const matchedItem = (matId
      ? (allKnownMaterials.find((m) => m && String(m.ID || m.id || '').trim() === matId) || null)
      : null) ||
      (allKnownMaterials.find((m) => {
        if (!m) return false;
        const cUrl = String(m.ContentOrUrl || '').trim();
        const aUrl = String(m.AttachedPdfUrl || m.attachedPdfUrl || '').trim();
        const tUrl = String(m.ThumbnailUrl || '').trim();
        const lUrl = String(m.LogoUrl || '').trim();
        const candidates = [cUrl, aUrl, tUrl, lUrl].filter(Boolean);
        return candidates.some((cand) => cand === url || (unwrappedTargetUrl && unwrapProxyAndNormalizeDownloadUrl(cand) === unwrappedTargetUrl));
      }) || null);
    const effectiveDownloadTarget = matchedItem || {
      Type: kindHint || 'pdf',
      TargetBatch: targetBatch || ''
    };
    const perms = checkMaterialAccessPermissions(accessLevel, effectiveDownloadTarget);
    const roleLower = String(portalState.currentUser?.role || '').toLowerCase().trim();
    const hasExplicitOverride = Boolean(
      opts &&
      opts.allowDownloadOverride !== undefined &&
      opts.allowDownloadOverride !== null &&
      String(opts.allowDownloadOverride).trim() !== ''
    );
    const effectiveCanDownload = hasExplicitOverride
      ? resolveAttachedPdfDownloadPermission({
          canView: perms.canView,
          role: roleLower,
          isSuperadmin: roleLower === 'superadmin',
          pdfDownloadable: opts.allowDownloadOverride,
          fallbackCanDownload: perms.canDownload
        })
      : perms.canDownload;
    if (!effectiveCanDownload) {
      showToast(perms.canView
        ? 'Download Disabled: This file is set to Protected View-Only by Admin.'
        : 'Download Denied: You do not have access permission for this material.');
      return;
    }
    logPortalAction('DOWNLOAD_MATERIAL', `Downloaded material: ${title} [Access: ${accessLevel}${targetBatch ? ' | Batch: ' + targetBatch : ''}]`);

    let originalInput = String(url || '').trim();
    if ((!originalInput || originalInput === '-' || originalInput.startsWith('STREAM_REF:')) && (matId || matchedItem)) {
      try {
        const hydratedForDl = await resolveOrHydrateMaterialRecord(matchedItem || matId, {
          type: kindHint || matchedItem?.Type || 'pdf',
          materialId: matId || String(matchedItem?.ID || matchedItem?.id || '')
        });
        if (hydratedForDl) {
          const picked = String(
            (opts && opts.preferAttachedPdf
              ? (hydratedForDl.AttachedPdfUrl || hydratedForDl.attachedPdfUrl || '')
              : (hydratedForDl.ContentOrUrl || hydratedForDl.Url || hydratedForDl.FileURL || hydratedForDl.AttachedPdfUrl || ''))
          ).trim();
          if (picked && picked !== '-' && !picked.startsWith('STREAM_REF:')) {
            originalInput = picked;
          }
        }
      } catch (_hydrateDlErr) {}
    }

    const rawUrl = unwrapProxyAndNormalizeDownloadUrl(originalInput);
    const baseName = String(title || 'Study_Material')
      .replace(/\.([a-z0-9]{2,5})$/i, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 72) || 'Study_Material';

    const matchedTypeLow = String(matchedItem?.Type || '').toLowerCase().trim();
    const rawKindHint = String(kindHint || '').toLowerCase().trim();
    const inferredKind = (rawKindHint === 'video' || rawKindHint === 'videocourse')
      ? 'video'
      : (rawKindHint || (
          /^data:image\/|\.(png|jpe?g|webp|gif|svg)(\?.*)?$|lh\d\.googleusercontent\.com/i.test(rawUrl) || /[?&]kind=image\b/i.test(originalInput)
            ? 'image'
            : (/\.(mp4|webm|mov|mkv|m4v)(\?.*)?$/i.test(rawUrl) || /[?&]kind=video\b/i.test(originalInput) || matchedTypeLow === 'video' || matchedTypeLow === 'videocourse'
                ? 'video'
                : (/\.(mp3|wav|m4a|ogg|aac)(\?.*)?$/i.test(rawUrl) || /[?&]kind=audio\b/i.test(originalInput) || matchedTypeLow === 'audio' ? 'audio' : 'pdf'))
        ));
    const displayLabel = String(title || baseName);
    const formatSizeMb = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
    const _hasPdfMagicHeader = hasPdfMagic;
    const _isValidDownloadedPayload = (bytes, ctStr) => {
      if (!bytes || bytes.byteLength < 32) return false;
      if (_looksLikeHtmlBytes(bytes)) return false;
      if (inferredKind === 'pdf' && !/^image\/|^audio\/|^video\//i.test(ctStr || '')) {
        const metaCheck = _detectDownloadMimeAndExt(bytes, ctStr, rawUrl, inferredKind);
        if (metaCheck.ext === 'pdf' && !_hasPdfMagicHeader(bytes)) return false;
      }
      return true;
    };

    let currentHudPct = 8;
    let currentHudStage = 'Connecting to secure download...';
    let trickleTimer = null;
    let _notifiedDownloadStart = false;
    let _notifiedDownloadFinal = false;
    const pushHud = (stage, pct = null, status = 'loading', titleOverride = '') => {
      if (typeof stage === 'string' && stage) currentHudStage = stage;
      if (typeof pct === 'number' && !isNaN(pct)) {
        currentHudPct = Math.max(currentHudPct, Math.min(100, Math.round(pct)));
      }
      const hudTitle = titleOverride || displayLabel;
      _updateDownloadProgressHud({
        title: hudTitle,
        stage: currentHudStage,
        pct: currentHudPct,
        kind: inferredKind,
        status
      });
      if (typeof window.notifyPortalDownload === 'function') {
        if (status === 'loading' && !_notifiedDownloadStart) {
          _notifiedDownloadStart = true;
          window.notifyPortalDownload(hudTitle, 'started', '', { silentToast: true });
        } else if ((status === 'done' || status === 'error') && !_notifiedDownloadFinal) {
          _notifiedDownloadFinal = true;
          window.notifyPortalDownload(hudTitle, status === 'done' ? 'done' : 'error', currentHudStage, { silentToast: true });
        }
      }
    };
    const startProgressTrickle = (capPct = 78, stepPct = 3) => {
      if (trickleTimer) clearInterval(trickleTimer);
      trickleTimer = setInterval(() => {
        if (currentHudPct < capPct) {
          currentHudPct = Math.min(capPct, currentHudPct + stepPct);
          _updateDownloadProgressHud({
            title: displayLabel,
            stage: currentHudStage,
            pct: currentHudPct,
            kind: inferredKind,
            status: 'loading'
          });
        }
      }, 320);
    };
    const stopProgressTrickle = () => {
      if (trickleTimer) {
        clearInterval(trickleTimer);
        trickleTimer = null;
      }
    };

    if (!rawUrl || rawUrl === '-' || rawUrl.startsWith('STREAM_REF:')) {
      pushHud('Material link is still syncing — please retry in a moment.', 100, 'error');
      return;
    }

    if (/(?:^https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(rawUrl)) {
      pushHud('YouTube videos stream online and cannot be saved directly as MP4. Use a cloud storage or direct MP4 link for downloads.', 100, 'error');
      showToast('YouTube links cannot be downloaded directly as MP4. Upload a cloud storage or direct MP4 video link to enable downloads.');
      return;
    }

    // Check IndexedDB / in-memory cache first so recently opened materials NEVER re-download!
    const cacheMatId = String(matId || matchedItem?.ID || matchedItem?.id || '').trim();
    const cachedHit = await getCachedMaterialBytes(rawUrl, cacheMatId).catch(() => null);
    if (cachedHit && cachedHit.bytes && cachedHit.bytes.byteLength > 32) {
      pushHud('Preparing cached document...', 82, 'loading');
    } else {
      pushHud('Preparing download...', 8, 'loading');
      startProgressTrickle(36, 3);
    }
    // Prewarm pdf-lib in parallel while PDF bytes download so watermarking has zero extra CDN wait
    const pdfLibWarmPromise = inferredKind === 'pdf' ? ensurePdfLib().catch(() => false) : null;
    try {
      let downloadedBytes = (cachedHit && cachedHit.bytes && cachedHit.bytes.byteLength > 32) ? cachedHit.bytes : null;
      let detectedContentType = (cachedHit && cachedHit.mimeType) ? cachedHit.mimeType : '';
      let knownTooLargeForMemory = false;
      const MAX_MEDIA_STREAM_BYTES = 40 * 1024 * 1024;
      const MAX_PDF_IN_MEMORY_BYTES = 420 * 1024 * 1024;
      const MAX_IN_MEMORY_DOWNLOAD_BYTES = inferredKind === 'pdf' ? MAX_PDF_IN_MEMORY_BYTES : MAX_MEDIA_STREAM_BYTES;

      const _decodeBase64ToUint8 = (b64Raw) => {
        const cleaned = String(b64Raw || '').replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
        const bin = atob(cleaned);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      };

      const _downloadLargePdfViaGasRangeChunks = async (totalBytesExpected, preferredChunkSize) => {
        const totalSize = Number(totalBytesExpected || 0);
        if (!Number.isFinite(totalSize) || totalSize <= 0 || totalSize > MAX_PDF_IN_MEMORY_BYTES) return null;
        const chunkLen = Math.max(2 * 1024 * 1024, Math.min(8 * 1024 * 1024, Number(preferredChunkSize) || (8 * 1024 * 1024)));
        const tasks = [];
        for (let start = 0; start < totalSize; start += chunkLen) {
          tasks.push({ start, end: Math.min(totalSize - 1, start + chunkLen - 1) });
        }
        const assembled = new Uint8Array(totalSize);
        let completedBytes = 0;
        let nextIdx = 0;
        let failed = false;
        let detectedChunkMime = 'application/pdf';
        const concurrency = Math.min(4, tasks.length);

        const fetchOneRangeWithRetry = async (task) => {
          for (let attempt = 0; attempt < 2; attempt++) {
            const res = await apiCall('getDriveFileBase64', {
              fileUrl: rawUrl,
              url: rawUrl,
              fileId: driveId || '',
              rangeStart: task.start,
              rangeEnd: task.end,
              _keepAliveOnNav: true,
              _bypassCache: true
            }, true);
            if (res && res.success && res.base64) {
              const part = _decodeBase64ToUint8(res.base64);
              if (part.byteLength > 0) {
                if (res.mimeType) detectedChunkMime = String(res.mimeType);
                return part;
              }
            }
            if (res && res.rangeUnsupported) return null;
          }
          return null;
        };

        const worker = async () => {
          while (!failed) {
            const idx = nextIdx++;
            if (idx >= tasks.length) break;
            const task = tasks[idx];
            const partBytes = await fetchOneRangeWithRetry(task);
            if (!partBytes) {
              failed = true;
              return;
            }
            const copyLen = Math.min(partBytes.byteLength, totalSize - task.start);
            assembled.set(partBytes.subarray(0, copyLen), task.start);
            completedBytes += copyLen;
            const pctVal = Math.min(86, 16 + Math.round((completedBytes / totalSize) * 70));
            pushHud(
              `Downloading PDF ${formatSizeMb(completedBytes)} / ${formatSizeMb(totalSize)}...`,
              pctVal,
              'loading'
            );
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));
        if (failed || completedBytes < Math.min(totalSize, 64)) return null;
        return { bytes: assembled.subarray(0, completedBytes), mimeType: detectedChunkMime };
      };

      // 1. Handle Data URI directly (image, PDF, audio, etc.)
      if (rawUrl.startsWith('data:')) {
        const match = rawUrl.match(/^data:([^;]+);base64,(.*)$/i);
        if (match) {
          detectedContentType = match[1] || '';
          downloadedBytes = _decodeBase64ToUint8(match[2] || '');
        }
      }

      // 2. Handle Blob URI directly
      if (!downloadedBytes && rawUrl.startsWith('blob:')) {
        const blobCtrl = new AbortController();
        const blobTimer = setTimeout(() => { try { blobCtrl.abort(); } catch (_a) {} }, 25000);
        try {
          const resp = await fetch(rawUrl, { signal: blobCtrl.signal });
          if (resp.ok) {
            detectedContentType = String(resp.headers.get('content-type') || '');
            downloadedBytes = new Uint8Array(await resp.arrayBuffer());
          }
        } catch (_blobErr) {} finally {
          clearTimeout(blobTimer);
        }
      }

      // 3. Primary path for HTTP/HTTPS URLs: protected stream proxy or native disk streaming for videos & large files (up to 400 MB+)
      const isHttp = /^https?:\/\//i.test(rawUrl);
      const driveId = isHttp ? extractGoogleDriveFileId(rawUrl) : '';
      const proxyBase = isHttp ? buildProtectedMediaProxyUrl(rawUrl, inferredKind) : '';
      const defaultFileExt = inferredKind === 'image'
        ? 'png'
        : (inferredKind === 'audio' ? 'mp3' : (inferredKind === 'video' ? 'mp4' : 'pdf'));
      const urlExtMatch = rawUrl.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
      const safeUrlExt = (urlExtMatch && !/^html?$/i.test(urlExtMatch[1])) ? urlExtMatch[1].toLowerCase() : defaultFileExt;
      const safeFileNameWithExt = /\.[a-z0-9]{2,5}$/i.test(baseName) && !/\.html?$/i.test(baseName)
        ? baseName
        : `${baseName.replace(/\.html?$/i, '')}.${safeUrlExt}`;
      const proxyDownloadUrl = (proxyBase && proxyBase.startsWith('/api/media-proxy'))
        ? `${proxyBase}${proxyBase.includes('?') ? '&' : '?'}download=1&filename=${encodeURIComponent(safeFileNameWithExt)}`
        : '';
      const directNative = isHttp ? buildDirectNativeDownloadUrl(rawUrl, inferredKind) : { url: '', sameTabAttachment: false };

      // 3a. Video files (MP4/WebM/Drive/GitHub/Gov, up to 400 MB+): immediately stream via browser's native disk download manager (0 RAM, survives tab switching)
      if (!downloadedBytes && isHttp && inferredKind === 'video') {
        stopProgressTrickle();
        if (proxyDownloadUrl && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
          _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
          pushHud('Video download started (streaming directly to device)...', 100, 'done', safeFileNameWithExt);
          return;
        }
        if (directNative.url) {
          _triggerNativeStreamingDownload(directNative.url, safeFileNameWithExt, directNative.sameTabAttachment);
          pushHud('Video download started in browser download manager...', 100, 'done', safeFileNameWithExt);
          return;
        }
      }

      if (!downloadedBytes && isHttp && proxyDownloadUrl && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
        const proxyCtrl = new AbortController();
        let proxyTimer = setTimeout(() => { try { proxyCtrl.abort(); } catch (_a) {} }, 60000);
        const bumpProxyWatchdog = () => {
          clearTimeout(proxyTimer);
          proxyTimer = setTimeout(() => { try { proxyCtrl.abort(); } catch (_a) {} }, 60000);
        };
        try {
          const resp = await fetch(proxyDownloadUrl, { credentials: 'same-origin', signal: proxyCtrl.signal });
          if (resp.ok) {
            bumpProxyWatchdog();
            const ct = String(resp.headers.get('content-type') || '').toLowerCase();
            const cLen = Number(resp.headers.get('content-length') || 0);
            const isHtmlOrJson = ct.includes('text/html') || ct.includes('application/json');
            if (!isHtmlOrJson) {
              const isPdfResp = inferredKind === 'pdf' || ct.includes('application/pdf');
              const activeByteCap = isPdfResp ? MAX_PDF_IN_MEMORY_BYTES : MAX_MEDIA_STREAM_BYTES;
              const STREAM_IMMEDIATE_PDF_BYTES = 400 * 1024 * 1024;
              if (cLen > activeByteCap || (isPdfResp && cLen > STREAM_IMMEDIATE_PDF_BYTES)) {
                stopProgressTrickle();
                try { await resp.body?.cancel(); } catch (_c) {}
                if (isPdfResp) {
                  pushHud(`PDF exceeds 400 MB browser watermark limit — saving original...`, 92, 'warning', safeFileNameWithExt);
                  _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
                  pushHud(`Saved unwatermarked PDF (${formatSizeMb(cLen)}) — exceeds 400 MB browser limit`, 100, 'done', safeFileNameWithExt);
                  return;
                }
                _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
                pushHud(`Streaming ${formatSizeMb(cLen)} directly to your device...`, 100, 'done', safeFileNameWithExt);
                return;
              }
              stopProgressTrickle();
              let unknownChunkStep = Math.max(currentHudPct, 1);
              const readRes = await _readResponseBytesWithProgress(resp, (rec, tot) => {
                bumpProxyWatchdog();
                let pctVal;
                if (tot > 0) {
                  pctVal = Math.max(1, Math.min(92, Math.round((rec / tot) * 92)));
                } else {
                  unknownChunkStep = Math.min(90, unknownChunkStep + 1);
                  pctVal = unknownChunkStep;
                }
                pushHud(
                  tot > 0 ? `Downloading ${pctVal}% · ${formatSizeMb(rec)} / ${formatSizeMb(tot)}` : `Downloading ${formatSizeMb(rec)}...`,
                  pctVal,
                  'loading'
                );
              }, activeByteCap);
              if (readRes.overflowed) {
                knownTooLargeForMemory = true;
                if (isPdfResp) {
                  _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
                  pushHud(`Saved unwatermarked large PDF (exceeds 400 MB browser limit)`, 100, 'done', safeFileNameWithExt);
                  return;
                }
                _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
                pushHud('Large file streaming directly to your device...', 100, 'done', safeFileNameWithExt);
                return;
              }
              if (readRes.bytes && _isValidDownloadedPayload(readRes.bytes, ct)) {
                downloadedBytes = readRes.bytes;
                detectedContentType = ct;
              }
            }
          }
        } catch (_proxyErr) {} finally {
          clearTimeout(proxyTimer);
        }
      }

      // Helper for direct CORS download (handles up to 420 MB PDFs in memory for watermarking; streams non-PDF media >25 MB directly)
      const tryDirectCorsDownload = async () => {
        const corsCandidates = [];
        if (driveId && inferredKind === 'image') {
          const fullCdn = buildDriveImageCdnUrl(driveId, 0);
          const hdCdn = buildDriveImageCdnUrl(driveId, 1600);
          if (fullCdn) corsCandidates.push(fullCdn);
          if (hdCdn) corsCandidates.push(hdCdn);
        }
        if (!isGoogleDriveOrDocsUrl(rawUrl) || !driveId) {
          const normDownload = normalizeUniversalSourceUrl(rawUrl, inferredKind);
          if (normDownload && normDownload.normalizedUrl) {
            corsCandidates.push(normDownload.normalizedUrl);
          }
          if (!corsCandidates.includes(rawUrl)) {
            corsCandidates.push(rawUrl);
          }
        }
        for (const candUrl of corsCandidates) {
          const corsCtrl = new AbortController();
          let corsTimer = setTimeout(() => { try { corsCtrl.abort(); } catch (_a) {} }, 45000);
          const bumpCorsWatchdog = () => {
            clearTimeout(corsTimer);
            corsTimer = setTimeout(() => { try { corsCtrl.abort(); } catch (_a) {} }, 60000);
          };
          try {
            const directResp = await fetch(candUrl, { mode: 'cors', signal: corsCtrl.signal });
            if (directResp.ok) {
              bumpCorsWatchdog();
              const ct = String(directResp.headers.get('content-type') || '').toLowerCase();
              const cLen = Number(directResp.headers.get('content-length') || 0);
              if (!ct.includes('text/html')) {
                const isPdfCors = inferredKind === 'pdf' || ct.includes('application/pdf');
                const activeByteCap = isPdfCors ? MAX_PDF_IN_MEMORY_BYTES : MAX_MEDIA_STREAM_BYTES;
                if (cLen > activeByteCap) {
                  stopProgressTrickle();
                  try { await directResp.body?.cancel(); } catch (_c) {}
                  if (isPdfCors) {
                    _triggerNativeStreamingDownload(candUrl, safeFileNameWithExt, false);
                    pushHud(`Saved unwatermarked PDF (${formatSizeMb(cLen)}) — exceeds 400 MB browser limit`, 100, 'done', safeFileNameWithExt);
                    return 'STREAMED';
                  }
                  _triggerNativeStreamingDownload(candUrl, safeFileNameWithExt, false);
                  pushHud(`Large file (${formatSizeMb(cLen)}) download started...`, 100, 'done', safeFileNameWithExt);
                  return 'STREAMED';
                }
                stopProgressTrickle();
                let directStep = Math.max(currentHudPct, 1);
                const readRes = await _readResponseBytesWithProgress(directResp, (rec, tot) => {
                  bumpCorsWatchdog();
                  const pctVal = tot > 0 ? Math.max(1, Math.min(92, Math.round((rec / tot) * 92))) : (directStep = Math.min(90, directStep + 1));
                  pushHud(
                    tot > 0 ? `Downloading ${pctVal}% · ${formatSizeMb(rec)} / ${formatSizeMb(tot)}` : `Downloading ${formatSizeMb(rec)}...`,
                    pctVal,
                    'loading'
                  );
                }, activeByteCap);
                if (readRes.overflowed) {
                  if (isPdfCors) {
                    _triggerNativeStreamingDownload(candUrl, safeFileNameWithExt, false);
                    pushHud('Saved unwatermarked large PDF — exceeds 400 MB browser limit', 100, 'done', safeFileNameWithExt);
                    return 'STREAMED';
                  }
                  _triggerNativeStreamingDownload(candUrl, safeFileNameWithExt, false);
                  pushHud('Large file download started...', 100, 'done', safeFileNameWithExt);
                  return 'STREAMED';
                }
                if (readRes.bytes && _isValidDownloadedPayload(readRes.bytes, ct)) {
                  downloadedBytes = readRes.bytes;
                  detectedContentType = ct;
                  return 'DOWNLOADED';
                }
              }
            }
          } catch (_corsErr) {} finally {
            clearTimeout(corsTimer);
          }
        }
        return 'NONE';
      };

      // On static hosts (GitHub Pages), try direct CORS download FIRST for non-Drive public URLs (GitHub/CDNs/govt sites)
      // so public PDFs up to 400 MB download at full browser bandwidth and receive top-of-every-page watermarks!
      const directFirst = shouldTryDirectCorsBeforeGasRelay(
        rawUrl,
        isGoogleDriveOrDocsUrl(rawUrl),
        window.__RP_MEDIA_PROXY_AVAILABLE__ !== false
      );
      if (!downloadedBytes && isHttp && !knownTooLargeForMemory && directFirst) {
        const directRes = await tryDirectCorsDownload();
        if (directRes === 'STREAMED') return;
      }

      // 4. Cloud Relay fallback (handles Drive & CORS-restricted .gov.in PDFs <=18 MB in 1 shot, and 18-400 MB PDFs via parallel Range chunks!)
      if (!downloadedBytes && isHttp && !knownTooLargeForMemory) {
        try {
          pushHud('Preparing document download...', Math.max(currentHudPct, 42), 'loading');
          startProgressTrickle(76, 3);
          const proxyRes = await apiCall('getDriveFileBase64', {
            fileUrl: rawUrl,
            url: rawUrl,
            fileId: driveId || '',
            _keepAliveOnNav: true
          }, true);
          stopProgressTrickle();
          if (proxyRes && proxyRes.success && proxyRes.base64) {
            const bytes = _decodeBase64ToUint8(proxyRes.base64);
            const relayCt = String(proxyRes.mimeType || '');
            if (_isValidDownloadedPayload(bytes, relayCt)) {
              downloadedBytes = bytes;
              detectedContentType = relayCt;
              pushHud(`Document ready (${formatSizeMb(bytes.byteLength)})`, 84, 'loading');
            }
          } else if (proxyRes && proxyRes.tooLargeForRelay) {
            const declaredTotal = Number(proxyRes.sizeBytes || 0);
            const isPdfLarge = inferredKind === 'pdf' || String(proxyRes.mimeType || '').toLowerCase().includes('pdf');
            if (isPdfLarge && proxyRes.supportsRangeChunks && declaredTotal > 0 && declaredTotal <= MAX_PDF_IN_MEMORY_BYTES) {
              pushHud(`Preparing watermarked download (${formatSizeMb(declaredTotal)})...`, 16, 'loading');
              const chunked = await _downloadLargePdfViaGasRangeChunks(declaredTotal, proxyRes.chunkSizeBytes);
              if (chunked && chunked.bytes && _isValidDownloadedPayload(chunked.bytes, chunked.mimeType)) {
                downloadedBytes = chunked.bytes;
                detectedContentType = chunked.mimeType || 'application/pdf';
              } else {
                knownTooLargeForMemory = true;
              }
            } else {
              knownTooLargeForMemory = true;
            }
          }
        } catch (_gasErr) {
          stopProgressTrickle();
        }
      }

      // 5. Fallback: Direct CORS fetch (if not already tried first)
      if (!downloadedBytes && isHttp && !knownTooLargeForMemory && !directFirst) {
        const directRes = await tryDirectCorsDownload();
        if (directRes === 'STREAMED') return;
      }

      stopProgressTrickle();

      // 5b. In-DOM rendered <img> canvas fallback (stamped with top-of-page watermark)
      if (!downloadedBytes && inferredKind === 'image') {
        const renderedBlob = await _tryExportRenderedImageToBlob(rawUrl);
        if (renderedBlob) {
          let finalImgBlob = renderedBlob;
          try {
            const rawImgBytes = new Uint8Array(await renderedBlob.arrayBuffer());
            const wmImg = await stampTopWatermarkOnImageBytes(rawImgBytes, renderedBlob.type || 'image/png', String(getWatermarkText() || 'RP Skill Portal'));
            if (wmImg && wmImg.bytes && wmImg.bytes.byteLength > 0) {
              finalImgBlob = new Blob([wmImg.bytes], { type: wmImg.mime || 'image/png' });
            }
          } catch (_imgFallbackWmErr) {}
          _triggerBrowserBlobDownload(finalImgBlob, `${baseName}.png`);
          pushHud('Saved with watermark to your device', 100, 'done', `${baseName}.png`);
          return;
        }
      }

      // 6. Save downloaded bytes cleanly with top-of-every-page watermark (NEVER corrupt encrypted or complex PDFs!)
      if (downloadedBytes && downloadedBytes.byteLength > 0) {
        const isActualPdfBytes = _hasPdfMagicHeader(downloadedBytes);
        const meta = _detectDownloadMimeAndExt(downloadedBytes, detectedContentType, rawUrl, isActualPdfBytes ? 'pdf' : inferredKind);
        if (!cachedHit && downloadedBytes.byteLength <= 40 * 1024 * 1024) {
          putCachedMaterialBytes(rawUrl, downloadedBytes, isActualPdfBytes ? 'application/pdf' : meta.mime, cacheMatId).catch(() => {});
        }
        const finalFileName = `${baseName}.${isActualPdfBytes ? 'pdf' : meta.ext}`;
        const rawWatermarkStr = String(getWatermarkText(isActualPdfBytes ? { omitMobile: true } : { maskMobile: false }) || 'RP Skill Portal');

        if (isActualPdfBytes) {
          const MAX_IN_PAGE_WATERMARK_PDF_BYTES = 400 * 1024 * 1024;
          if (downloadedBytes.byteLength > MAX_IN_PAGE_WATERMARK_PDF_BYTES) {
            pushHud(`Finalizing large PDF (${formatSizeMb(downloadedBytes.byteLength)})...`, 96, 'loading', finalFileName);
            _triggerBrowserBlobDownload(new Blob([downloadedBytes], { type: 'application/pdf' }), finalFileName);
            pushHud(`Large PDF saved (${formatSizeMb(downloadedBytes.byteLength)}) — exceeds 400 MB browser watermark limit`, 100, 'done', finalFileName);
            return;
          }
          if (pdfLibWarmPromise) await pdfLibWarmPromise;
          else await ensurePdfLib();
          const isVeryHugePdf = downloadedBytes.byteLength > 150 * 1024 * 1024;
          const isHugePdf = downloadedBytes.byteLength > 80 * 1024 * 1024;
          if (isVeryHugePdf && typeof showToast === 'function') {
            showToast(`⚠️ Large PDF (${formatSizeMb(downloadedBytes.byteLength)}): Desktop/laptop browser RAM is recommended while watermarking. Keep this tab open.`);
          }
          pushHud(
            isHugePdf
              ? `Watermarking large PDF in browser (${formatSizeMb(downloadedBytes.byteLength)}) — desktop RAM recommended, keep tab open...`
              : `Applying top watermark (${formatSizeMb(downloadedBytes.byteLength)})...`,
            88,
            'securing',
            finalFileName
          );
          let wmResult = null;
          try {
            wmResult = await stampTopWatermarkOnPdfBytes(downloadedBytes, rawWatermarkStr, {
              includeDiagonal: false,
              onProgress: (stage, pct) => pushHud(stage, pct, 'securing', finalFileName)
            });
          } catch (_browserWmErr) {
            wmResult = null;
          }
          if (wmResult && wmResult.watermarked && wmResult.pageCount > 0 && wmResult.bytes && wmResult.bytes.byteLength > 0) {
            _triggerBrowserBlobDownload(new Blob([wmResult.bytes], { type: 'application/pdf' }), finalFileName);
            pushHud(`Watermarked PDF saved (${wmResult.pageCount} page${wmResult.pageCount === 1 ? '' : 's'})`, 100, 'done', finalFileName);
            return;
          }
          const outPdfBytes = (wmResult && wmResult.bytes && wmResult.bytes.byteLength > 0) ? wmResult.bytes : downloadedBytes;
          _triggerBrowserBlobDownload(new Blob([outPdfBytes], { type: 'application/pdf' }), finalFileName);
          pushHud(`PDF saved (${formatSizeMb(outPdfBytes.byteLength)}) — browser could not watermark (locked PDF or low RAM)`, 100, 'done', finalFileName);
          return;
        }

        if (meta.mime && /^image\/(png|jpeg|jpg|webp)$/i.test(meta.mime)) {
          pushHud('Applying top watermark to image...', 92, 'securing', finalFileName);
          const imgWm = await stampTopWatermarkOnImageBytes(downloadedBytes, meta.mime, rawWatermarkStr);
          const outImgBytes = (imgWm && imgWm.bytes && imgWm.bytes.byteLength > 0) ? imgWm.bytes : downloadedBytes;
          const outImgMime = (imgWm && imgWm.mime) ? imgWm.mime : meta.mime;
          _triggerBrowserBlobDownload(new Blob([outImgBytes], { type: outImgMime }), finalFileName);
          pushHud(imgWm && imgWm.watermarked ? 'Watermarked image saved' : `Saved (${formatSizeMb(outImgBytes.byteLength)})`, 100, 'done', finalFileName);
          return;
        }

        _triggerBrowserBlobDownload(new Blob([downloadedBytes], { type: meta.mime }), finalFileName);
        pushHud(`Saved (${formatSizeMb(downloadedBytes.byteLength)})`, 100, 'done', finalFileName);
        return;
      }

      // 7. Plain text content: synthesize a clean multi-page PDF
      const looksLikePathOrUrl = /^(\/|\.\/|\.\.\/|https?:|blob:|data:|api\/)/i.test(rawUrl);
      if (rawUrl && !isHttp && !looksLikePathOrUrl) {
        await ensurePdfLib();
      }
      const pdfLibRef = window.PDFLib;
      if (rawUrl && !isHttp && !looksLikePathOrUrl && pdfLibRef && pdfLibRef.PDFDocument) {
        _updateDownloadProgressHud({
          title: `${baseName}.pdf`,
          stage: 'Generating formatted study PDF...',
          pct: 86,
          kind: 'pdf',
          status: 'securing'
        });
        const pdfDoc = await pdfLibRef.PDFDocument.create();
        const fontBold = await pdfDoc.embedFont(pdfLibRef.StandardFonts.HelveticaBold);
        const fontReg = await pdfDoc.embedFont(pdfLibRef.StandardFonts.Helvetica);
        const words = rawUrl.split(/\s+/);
        const lines = [];
        let curLine = '';
        words.forEach(w => {
          if ((curLine + ' ' + w).trim().length > 82) {
            lines.push(curLine.trim());
            curLine = w;
          } else {
            curLine = (curLine + ' ' + w).trim();
          }
        });
        if (curLine.trim()) lines.push(curLine.trim());

        const safeAscii = (s) => String(s || '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
        const watermarkText = safeAscii(getWatermarkText({ omitMobile: true })) || 'RP Skill Portal';
        const wmSize = 10;
        const wmWidth = fontBold.widthOfTextAtSize(watermarkText, wmSize);
        const linesPerPage = 36;
        const totalPages = Math.max(1, Math.ceil(lines.length / linesPerPage));
        for (let p = 0; p < totalPages; p++) {
          if (p > 0 && p % 4 === 0) {
            await new Promise(resolve => setTimeout(resolve, 0));
            _updateDownloadProgressHud({
              title: `${baseName}.pdf`,
              stage: `Generating page ${p + 1} of ${totalPages}...`,
              pct: Math.min(96, 86 + Math.round((p / totalPages) * 10)),
              kind: 'pdf',
              status: 'securing'
            });
          }
          const page = pdfDoc.addPage([595.28, 841.89]);
          page.drawText(watermarkText, {
            x: Math.max(20, (595.28 - wmWidth) / 2),
            y: 822,
            size: wmSize,
            font: fontBold,
            color: pdfLibRef.rgb(0.75, 0.12, 0.12),
            opacity: 0.32
          });
          page.drawText(safeAscii(`${title || 'Study Material'} (Page ${p + 1} of ${totalPages})`), { x: 45, y: 795, size: 13, font: fontBold, color: pdfLibRef.rgb(0.1, 0.15, 0.35) });
          const slice = lines.slice(p * linesPerPage, (p + 1) * linesPerPage);
          let y = 760;
          slice.forEach(ln => {
            const cleanLn = safeAscii(ln);
            if (cleanLn) {
              page.drawText(cleanLn, { x: 45, y, size: 10.5, font: fontReg, color: pdfLibRef.rgb(0.1, 0.1, 0.1) });
            }
            y -= 19;
          });
        }
        const pdfBytes = await pdfDoc.save();
        _triggerBrowserBlobDownload(new Blob([pdfBytes], { type: 'application/pdf' }), `${baseName}.pdf`);
        pushHud(`PDF generated (${totalPages} page${totalPages === 1 ? '' : 's'})`, 100, 'done', `${baseName}.pdf`);
        return;
      }

      // 8. Final verified streaming attachment fallback (handles up to 400 MB files on both server proxy and GitHub Pages static hosting!)
      if (proxyDownloadUrl && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
        const headCtrl = new AbortController();
        const headTimer = setTimeout(() => { try { headCtrl.abort(); } catch (_a) {} }, 12000);
        try {
          const headCheck = await fetch(proxyDownloadUrl, { method: 'HEAD', credentials: 'same-origin', signal: headCtrl.signal });
          const headCt = String(headCheck.headers.get('content-type') || '').toLowerCase();
          if (headCheck.ok && !headCt.includes('text/html') && !headCt.includes('application/json')) {
            const isPdfHead = inferredKind === 'pdf' || headCt.includes('application/pdf');
            if (isPdfHead) {
              _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
              pushHud('Verified PDF download started', 100, 'done', safeFileNameWithExt);
              return;
            }
            _triggerNativeStreamingDownload(proxyDownloadUrl, safeFileNameWithExt, true);
            pushHud('Verified file download started', 100, 'done', safeFileNameWithExt);
            return;
          }
        } catch (_headErr) {} finally {
          clearTimeout(headTimer);
        }
      }

      // 8b. Direct native streaming fallback (browser-only free hosting)
      if (isHttp && directNative.url) {
        _triggerNativeStreamingDownload(directNative.url, safeFileNameWithExt, directNative.sameTabAttachment);
        pushHud('Download started in browser download manager...', 100, 'done', safeFileNameWithExt);
        return;
      }

      _updateDownloadProgressHud({
        title: displayLabel,
        stage: 'Could not download — check file access permissions.',
        pct: 100,
        kind: inferredKind,
        status: 'error'
      });
    } catch (e) {
      _updateDownloadProgressHud({
        title: displayLabel,
        stage: 'Download failed: ' + (e && e.message ? e.message : 'Unknown error'),
        pct: 100,
        kind: inferredKind,
        status: 'error'
      });
    } finally {
      stopProgressTrickle();
    }
  }

export function getUniversalUrl(url, type = 'default') {
    const rawStr = (url !== undefined && url !== null) ? String(url).trim() : '';
    if (!rawStr || rawStr === '' || rawStr === '-') {
      return (typeof window !== 'undefined' && window.__RP_MEDIA_PROXY_AVAILABLE__ === false)
        ? buildDriveImageCdnUrl('1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_', 512)
        : DEFAULT_LOGO_URL;
    }
    let processedUrl = rawStr;

    if (processedUrl.startsWith('/api/media-proxy')) {
      return buildProtectedMediaProxyUrl(processedUrl, (type === 'image' || type === 'zoom') ? 'image' : 'file');
    }

    if (processedUrl.includes('youtube.com') || processedUrl.includes('youtu.be')) {
      let videoId = '';
      if (processedUrl.includes('watch?v=')) {
        videoId = processedUrl.split('watch?v=')[1]?.split('&')[0];
      } else if (processedUrl.includes('youtu.be/')) {
        videoId = processedUrl.split('youtu.be/')[1]?.split('?')[0];
      } else if (processedUrl.includes('embed/')) {
        videoId = processedUrl.split('embed/')[1]?.split('?')[0];
      } else if (processedUrl.includes('shorts/')) {
        videoId = processedUrl.split('shorts/')[1]?.split('?')[0];
      }
      if (videoId) {
        const rawTrim = String(videoId).trim();
        const cleanId = rawTrim.split(/[/?#&]/)[0];
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(cleanId)) {
          return type === 'image' ? DEFAULT_LOGO_URL : '';
        }
        if (type === 'image') {
          return `https://img.youtube.com/vi/${cleanId}/hqdefault.jpg`;
        }
        return `https://www.youtube-nocookie.com/embed/${cleanId}?autoplay=1&enablejsapi=1&modestbranding=1&rel=0&iv_load_policy=3`;
      }
    }

    if (isGoogleDriveOrDocsUrl(processedUrl)) {
      const proxyKind = (type === 'image' || type === 'zoom')
        ? 'image'
        : (type === 'audio' ? 'audio' : (type === 'video' ? 'video' : (type === 'download' ? 'pdf' : 'file')));
      return buildProtectedMediaProxyUrl(processedUrl, proxyKind);
    }

    if (processedUrl.includes('github.com')) {
      if (processedUrl.includes('/blob/')) {
        processedUrl = processedUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
      }
    }

    const safeFinal = rpSanitizeUrl(processedUrl);
    if (!safeFinal) {
      return type === 'image' ? DEFAULT_LOGO_URL : '';
    }
    return safeFinal;
  }

export function closeModal() {
    hideTestSubmissionProgressOverlay();
    if (typeof window.hideInstantPortalActionLoader === 'function') {
      try { window.hideInstantPortalActionLoader(); } catch (_hl) {}
    }
    if (typeof window.abortActivePdfLoading === 'function') {
      try { window.abortActivePdfLoading(); } catch (e) {}
    }
    const modal = document.getElementById('reader-modal');
    if (modal) {
      modal.querySelectorAll('audio, video').forEach(el => {
        try {
          el.pause();
          el.currentTime = 0;
          el.removeAttribute('src');
          el.load();
        } catch (e) {}
      });
      modal.querySelectorAll('iframe').forEach(ifr => {
        try { ifr.src = 'about:blank'; } catch (e) {}
      });
      modal.classList.remove('rp-reader-audio-dark-mode');
      modal.style.removeProperty('color-scheme');
      modal.style.removeProperty('background');
      modal.style.display = 'none';
    }
    const globalWm = document.getElementById('reader-modal-global-watermark');
    if (globalWm) globalWm.style.display = 'flex';
    const viewport = document.getElementById('modal-viewport');
    if (viewport) viewport.innerHTML = '';
    const inlineControls = document.getElementById('reader-modal-inline-controls');
    if (inlineControls) inlineControls.innerHTML = '';
    if (typeof window.toggleCompactViewerChrome === 'function') {
      window.toggleCompactViewerChrome('reader', false);
    }

    const refVidModal = document.getElementById('reference-video-modal');
    const isRefVideoStillOpen = Boolean(refVidModal && refVidModal.style.display && refVidModal.style.display !== 'none');

    if (typeof exitImmersiveFullscreenLock === 'function') {
      exitImmersiveFullscreenLock('pdf-modal');
      exitImmersiveFullscreenLock('reader-modal');
    }

    if (!isRefVideoStillOpen && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if (isRefVideoStillOpen && typeof enterImmersiveFullscreenLock === 'function') {
      enterImmersiveFullscreenLock('reference-video');
    }
    const viewportElReset = document.getElementById('modal-viewport');
    if (viewportElReset) {
      viewportElReset.style.display = '';
      viewportElReset.style.overflow = '';
      viewportElReset.style.overflowY = '';
      viewportElReset.style.overflowX = '';
      try { viewportElReset.scrollTop = 0; viewportElReset.scrollLeft = 0; } catch (_sErr) {}
    }
    if (window._returnToOriginTabOnCloseComparison) {
      const originTab = window.lastOriginTabBeforeTest || window.currentActiveViewName || portalState.activeTab || 'dashboard';
      window._returnToOriginTabOnCloseComparison = false;
      if (portalState.activeTab !== originTab && originTab !== 'auth') {
        navigateTo(originTab, false, false);
      }
    }
  }

export let timerWarningTriggered = false;

export function toggleMobileExamFocusMode() {
      // Compact mode button removed — always ensure full test view stays unobstructed
      document.body.classList.remove('mobile-exam-focus-mode');
    }

export function updateVisualTimerDisplayAndProgressBar(secondsLeft, totalSeconds, isCountUpMode = false) {
      const timerElem = document.getElementById('test-timer');
      const progressWrap = document.getElementById('test-timer-visual-progress-wrap');
      const progressFill = document.getElementById('test-timer-visual-progress-fill');
      const pillWrap = document.getElementById('test-timer-pill-wrap');
      const iconElem = document.getElementById('test-timer-icon');

      if (isCountUpMode) {
        const mins = Math.floor(secondsLeft / 60);
        const secs = secondsLeft % 60;
        if (timerElem) {
          timerElem.innerText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} (User Time)`;
          timerElem.style.color = '#f8fafc';
        }
        if (iconElem) iconElem.style.color = '#38bdf8';
        if (pillWrap) {
          pillWrap.style.background = '#0f172a';
          pillWrap.style.borderColor = '#38bdf8';
          pillWrap.style.animation = 'none';
        }
        if (progressFill) {
          progressFill.style.width = '100%';
          progressFill.style.background = 'linear-gradient(90deg, #38bdf8, #818cf8)';
        }
        return;
      }

      const safeLeft = Math.max(0, Math.floor(Number(secondsLeft) || 0));
      const safeTotal = Math.max(1, Math.floor(Number(totalSeconds) || 1));
      const pctRemaining = Math.max(0, Math.min(100, (safeLeft / safeTotal) * 100));

      const mins = Math.floor(safeLeft / 60);
      const secs = safeLeft % 60;
      const formattedTime = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

      if (timerElem) {
        timerElem.innerText = formattedTime;
        if (safeLeft <= 60) {
          timerElem.style.color = '#ffffff';
        } else if (safeLeft <= 120) {
          timerElem.style.color = '#fffbeb';
        } else {
          timerElem.style.color = '#f8fafc';
        }
      }

      if (iconElem) {
        if (safeLeft <= 60) {
          iconElem.style.color = '#fecaca';
        } else if (safeLeft <= 120) {
          iconElem.style.color = '#fde68a';
        } else {
          iconElem.style.color = '#60a5fa';
        }
      }

      if (progressWrap) progressWrap.style.display = 'block';
      if (progressFill) {
        progressFill.style.width = `${pctRemaining.toFixed(1)}%`;
        if (safeLeft <= 60) {
          progressFill.style.background = 'linear-gradient(90deg, #ef4444, #dc2626)';
        } else if (safeLeft <= 120) {
          progressFill.style.background = 'linear-gradient(90deg, #f59e0b, #ea580c)';
        } else {
          progressFill.style.background = 'linear-gradient(90deg, #10b981, #fbbf24)';
        }
      }

      if (pillWrap) {
        if (safeLeft <= 60 && safeLeft > 0) {
          pillWrap.style.background = '#991b1b';
          pillWrap.style.borderColor = '#ef4444';
          pillWrap.style.animation = 'visualPulse 0.85s infinite alternate';
        } else if (safeLeft <= 120 && safeLeft > 60) {
          pillWrap.style.background = '#92400e';
          pillWrap.style.borderColor = '#f59e0b';
          pillWrap.style.animation = 'none';
        } else {
          pillWrap.style.background = '#0f172a';
          pillWrap.style.borderColor = '#3b82f6';
          pillWrap.style.animation = 'none';
        }
      }
    }

export function startTestTimer(secondsRemaining) {
      if (portalState.testTimerInterval) clearInterval(portalState.testTimerInterval);
      const isCountUp = Boolean(window.isCountUpTimerMode);
      const totalInitialSeconds = Math.max(0, Math.round(Number(secondsRemaining) || 0));
      portalState.secondsRemainingGlobal = totalInitialSeconds;
      timerWarningTriggered = false;
      updateTestSubmitMinTimeLockUI(0);

      // Immediately render the starting countdown state on #test-timer and visual progress bar
      updateVisualTimerDisplayAndProgressBar(isCountUp ? 0 : portalState.secondsRemainingGlobal, totalInitialSeconds || 1, isCountUp);

      // Monotonic performance.now() timer: completely immune to OS clock/NTP time changes and offline transitions!
      const getMonotonicMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const timerStartPerfMs = getMonotonicMs();
      let pausedAccumulatedMs = 0;
      let pauseStartedPerfMs = 0;
      let lastRenderedSec = -1;
      const liveEndRemainingAtStartMs = (window.activeScheduledLiveTestEndTime && window.activeScheduledLiveTestEndTime > Date.now())
        ? (window.activeScheduledLiveTestEndTime - Date.now())
        : null;

      if (portalState.testTimerInterval) {
        clearInterval(portalState.testTimerInterval);
        portalState.testTimerInterval = null;
      }
      portalState.testTimerInterval = setInterval(() => {
        const nowPerf = getMonotonicMs();
        if (portalState.isTestPaused) {
          if (pauseStartedPerfMs === 0) pauseStartedPerfMs = nowPerf;
          return;
        }
        if (pauseStartedPerfMs > 0) {
          pausedAccumulatedMs += Math.max(0, nowPerf - pauseStartedPerfMs);
          pauseStartedPerfMs = 0;
        }

        const activeElapsedMs = Math.max(0, nowPerf - timerStartPerfMs - pausedAccumulatedMs);
        const activeElapsedSec = Math.floor(activeElapsedMs / 1000);

        if (liveEndRemainingAtStartMs !== null && (nowPerf - timerStartPerfMs) >= liveEndRemainingAtStartMs) {
          clearInterval(portalState.testTimerInterval);
          portalState.testTimerInterval = null;
          portalState.secondsRemainingGlobal = 0;
          updateVisualTimerDisplayAndProgressBar(0, totalInitialSeconds || 1, false);
          showToast('⏰ Scheduled Live Test End Time Reached! Submitting test automatically.');
          submitStenoTest();
          return;
        }

        if (activeElapsedSec === lastRenderedSec) return;
        lastRenderedSec = activeElapsedSec;

        if (isCountUp) {
          updateTestSubmitMinTimeLockUI(activeElapsedSec);
          updateVisualTimerDisplayAndProgressBar(activeElapsedSec, totalInitialSeconds || 1, true);
          return;
        }

        portalState.secondsRemainingGlobal = Math.max(0, totalInitialSeconds - activeElapsedSec);
        updateTestSubmitMinTimeLockUI(activeElapsedSec);

        checkTimerWarning(portalState.secondsRemainingGlobal);
        updateVisualTimerDisplayAndProgressBar(portalState.secondsRemainingGlobal, totalInitialSeconds || 1, false);

        if (portalState.secondsRemainingGlobal <= 0) {
          clearInterval(portalState.testTimerInterval);
          portalState.testTimerInterval = null;
          showToast('⏰ Time is up! Submitting test automatically.');
          submitStenoTest();
        }
      }, 250);
    
  try { portalHooks.emit('afterTestTimerStart', ...arguments); } catch (_hk) {}
}

export function checkTimerWarning(secondsRemaining) {
      const modalHeader = document.querySelector('#active-test-modal .modal-header');
      if (secondsRemaining <= 60 && secondsRemaining > 0) {
        if (modalHeader) {
          modalHeader.style.animation = 'visualPulse 1s infinite alternate';
        }
        if (!timerWarningTriggered && secondsRemaining === 60) {
          playWarningBeep();
          showToast('⚠️ Warning: Only 1 minute remaining!');
          timerWarningTriggered = true;
        }
      } else {
        if (modalHeader) modalHeader.style.animation = 'none';
      }
    }

export function playWarningBeep() {
      try {
        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtxClass) return;
        if (!window._sharedWarningAudioCtx || window._sharedWarningAudioCtx.state === 'closed') {
          window._sharedWarningAudioCtx = new AudioCtxClass();
        }
        const audioCtx = window._sharedWarningAudioCtx;
        if (audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 800;
        gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
        osc.onended = () => {
          try { osc.disconnect(); gain.disconnect(); } catch (e) {}
        };
      } catch (e) {}
    }

let _rpSubmitOverlayFailsafeTimer = null;

function _renderTestSubmissionProgressDom({ pct, title, subtext }) {
  const clampedPct = Math.max(1, Math.min(100, Math.round(Number(pct) || 1)));
  const tEl = document.getElementById('rp-submit-prog-title');
  const sEl = document.getElementById('rp-submit-prog-sub');
  const bEl = document.getElementById('rp-submit-prog-bar');
  const pEl = document.getElementById('rp-submit-prog-pct');
  const stEl = document.getElementById('rp-submit-prog-step');
  const icEl = document.getElementById('rp-submit-prog-icon');
  if (tEl && title) tEl.innerText = title;
  if (sEl && subtext) sEl.innerText = subtext;
  if (bEl) bEl.style.width = clampedPct + '%';
  if (pEl) pEl.innerText = clampedPct + '%';
  if (stEl) {
    stEl.innerText = clampedPct >= 100
      ? 'Completed!'
      : (clampedPct >= 85
          ? 'Opening scorecard...'
          : (clampedPct >= 65
              ? 'Calculating accuracy & marks...'
              : (clampedPct >= 15 ? 'Evaluating script...' : 'Locking script...')));
  }
  if (icEl) {
    icEl.className = clampedPct >= 100 ? 'fa-solid fa-circle-check' : 'fa-solid fa-paper-plane fa-beat-fade';
  }
}

const _rpSmoothSubmitProgress = createSmoothSubmissionProgressController(_renderTestSubmissionProgressDom, {
  stepMs: 4,
  fastFinishMs: 3,
  maxFinishWaitMs: 650
});

export function showTestSubmissionProgressOverlay(stageTitle = 'Submitting Your Test...', pct = 1, subtext = 'Please wait while your response is evaluated and saved.') {
  let overlay = document.getElementById('rp-test-submit-progress-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'rp-test-submit-progress-overlay';
    overlay.style.cssText = 'position:fixed; inset:0; z-index:2147483600; background:rgba(15,23,42,0.76); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); display:flex; align-items:center; justify-content:center; padding:20px;';
    overlay.innerHTML = `
      <div class="rp-submit-progress-card" style="width:100%; max-width:440px; background:var(--surface, #ffffff); color:var(--text, #0f172a); border:1px solid var(--border, #e2e8f0); border-radius:18px; padding:26px 24px; box-shadow:0 24px 60px rgba(2,6,23,0.45); text-align:center;">
        <div style="width:58px; height:58px; margin:0 auto 14px auto; border-radius:16px; background:linear-gradient(135deg, #2563eb, #0284c7); color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:24px; box-shadow:0 10px 24px rgba(37,99,235,0.35);">
          <i id="rp-submit-prog-icon" class="fa-solid fa-paper-plane fa-beat-fade"></i>
        </div>
        <h3 id="rp-submit-prog-title" style="margin:0 0 6px 0; font-size:17px; font-weight:900; color:var(--secondary, #0f172a);">Submitting Your Test...</h3>
        <p id="rp-submit-prog-sub" style="margin:0 0 12px 0; font-size:12.5px; color:var(--text-muted, #64748b); line-height:1.5;">Please wait while your response is evaluated and saved.</p>
        <div id="rp-submit-prog-stats" class="mono-num" style="display:none; margin:0 auto 14px auto; padding:5px 12px; border-radius:999px; background:rgba(37,99,235,0.1); border:1px solid rgba(37,99,235,0.24); color:var(--primary,#2563eb); font-size:12px; font-weight:800; width:fit-content; max-width:100%;"></div>
        <div style="width:100%; height:11px; border-radius:999px; background:rgba(148,163,184,0.22); overflow:hidden; margin-bottom:8px; border:1px solid rgba(148,163,184,0.25);">
          <div id="rp-submit-prog-bar" style="height:100%; width:1%; border-radius:999px; background:linear-gradient(90deg, #2563eb, #06b6d4, #10b981); transition:width 45ms linear;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; font-weight:800; color:var(--primary, #2563eb);">
          <span id="rp-submit-prog-step">Starting...</span>
          <span id="rp-submit-prog-pct" class="tabular-nums">1%</span>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  overlay.style.display = 'flex';
  if (_rpSubmitOverlayFailsafeTimer) clearTimeout(_rpSubmitOverlayFailsafeTimer);
  _rpSubmitOverlayFailsafeTimer = setTimeout(() => {
    hideTestSubmissionProgressOverlay();
  }, 15000);
  _rpSmoothSubmitProgress.update(stageTitle, pct, subtext);
}
window.showTestSubmissionProgressOverlay = showTestSubmissionProgressOverlay;

export async function finishTestSubmissionProgressOverlay(stageTitle = 'Scorecard Ready!', subtext = 'Your evaluation is complete.', holdMs = 35) {
  await _rpSmoothSubmitProgress.completeAndWait(stageTitle, subtext, holdMs);
}
window.finishTestSubmissionProgressOverlay = finishTestSubmissionProgressOverlay;

export function hideTestSubmissionProgressOverlay() {
  if (_rpSubmitOverlayFailsafeTimer) {
    clearTimeout(_rpSubmitOverlayFailsafeTimer);
    _rpSubmitOverlayFailsafeTimer = null;
  }
  _rpSmoothSubmitProgress.reset();
  const overlay = document.getElementById('rp-test-submit-progress-overlay');
  if (overlay) overlay.style.display = 'none';
  const statsEl = document.getElementById('rp-submit-prog-stats');
  if (statsEl) {
    statsEl.textContent = '';
    statsEl.style.display = 'none';
  }
}
window.hideTestSubmissionProgressOverlay = hideTestSubmissionProgressOverlay;

export function computeRuleMistakeTotals(counts = {}, weights = {}) {
  const hasSeparateSpelling = counts.spelling !== undefined;
  const wSpelling = weights.deductWrong !== undefined ? Number(weights.deductWrong) : 1.0;
  const wExtra = weights.deductExtraWord !== undefined ? Number(weights.deductExtraWord) : 0.5;
  const entries = [
    ...(hasSeparateSpelling
      ? [
          [Number(counts.spelling) || 0, wSpelling],
          [Number(counts.wrong) || 0, wExtra]
        ]
      : [[Number(counts.wrong) || 0, wSpelling]]),
    [Number(counts.omission) || 0, weights.deductOmission !== undefined ? Number(weights.deductOmission) : 1.0],
    [Number(counts.extra) || 0, wExtra],
    [Number(counts.verbForm) || 0, weights.deductVerbForm !== undefined ? Number(weights.deductVerbForm) : 0.5],
    [Number(counts.singularPlural) || 0, weights.deductSingularPlural !== undefined ? Number(weights.deductSingularPlural) : 0.5],
    [Number(counts.capital) || 0, weights.deductCapital !== undefined ? Number(weights.deductCapital) : 0.25],
    [Number(counts.para) || 0, weights.deductParaNotChanged !== undefined ? Number(weights.deductParaNotChanged) : 1.0],
    [Number(counts.punct) || 0, weights.deductPunctuation !== undefined ? Number(weights.deductPunctuation) : 0.5]
  ];
  let fullMistakes = 0;
  let halfMistakes = 0;
  let rawCount = 0;
  let weightedSum = 0;
  entries.forEach(([cnt, wt]) => {
    const safeCnt = Math.max(0, isFinite(cnt) ? cnt : 0);
    const safeWt = Math.max(0, isFinite(wt) ? wt : 0);
    if (safeCnt <= 0 || safeWt <= 0) return;
    rawCount += safeCnt;
    weightedSum += safeCnt * safeWt;
    if (safeWt >= 1) {
      fullMistakes += safeCnt;
    } else {
      halfMistakes += safeCnt;
    }
  });
  return {
    fullMistakes: Math.round(fullMistakes * 100) / 100,
    halfMistakes: Math.round(halfMistakes * 100) / 100,
    rawMistakeCount: Math.round(rawCount * 100) / 100,
    totalWeightedMistakes: Math.round(weightedSum * 100) / 100
  };
}
if (typeof window !== 'undefined') window.computeRuleMistakeTotals = computeRuleMistakeTotals;

function closePreSubmitSummaryModal() {
  if (typeof window !== 'undefined' && window._rpPreSubmitKeyGuard) {
    document.removeEventListener('keydown', window._rpPreSubmitKeyGuard, true);
    window._rpPreSubmitKeyGuard = null;
  }
  const modal = document.getElementById('rp-pre-submit-confirm-modal');
  if (modal) modal.style.display = 'none';
}

function openPreSubmitSummaryModal({ words, chars, elapsedSec, backspaces, onConfirm }) {
  let modal = document.getElementById('rp-pre-submit-confirm-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rp-pre-submit-confirm-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'rp-pre-submit-title');
    modal.style.cssText = 'position:fixed; inset:0; z-index:100005; display:none; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,0.72); backdrop-filter:blur(4px);';
    document.body.appendChild(modal);
  }
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const elapsedLabel = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const zeroWarnHtml = words === 0
    ? `<div style="margin-bottom:12px; padding:8px 11px; border-radius:9px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.4); color:#b45309; font-size:12px; font-weight:700;"><i class="fa-solid fa-triangle-exclamation"></i> You have not typed any words yet. Are you sure you want to submit?</div>`
    : '';
  modal.innerHTML = `
    <div style="width:100%; max-width:430px; background:var(--surface, #fff); color:var(--text, #0f172a); border:1px solid var(--border, #e2e8f0); border-radius:18px; padding:20px; box-shadow:0 24px 60px rgba(15,23,42,0.42);">
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
        <div style="width:38px; height:38px; border-radius:11px; background:rgba(37,99,235,0.12); color:var(--primary, #2563eb); display:flex; align-items:center; justify-content:center; font-size:16px; flex-shrink:0;">
          <i class="fa-solid fa-clipboard-check"></i>
        </div>
        <div>
          <h3 id="rp-pre-submit-title" style="margin:0; font-size:16px; font-weight:900; color:var(--secondary, #0f172a);">Confirm Test Submission</h3>
          <div style="font-size:12px; color:var(--text-muted, #64748b);">Review your progress before locking in this attempt.</div>
        </div>
      </div>
      ${zeroWarnHtml}
      <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; margin-bottom:16px;">
        <div style="background:var(--background, #f8fafc); border:1px solid var(--border, #e2e8f0); border-radius:10px; padding:10px 12px;">
          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted, #64748b); text-transform:uppercase;">Words Typed</div>
          <div class="mono-num" style="font-size:18px; font-weight:900; color:var(--primary, #2563eb); margin-top:2px;">${words.toLocaleString()}</div>
        </div>
        <div style="background:var(--background, #f8fafc); border:1px solid var(--border, #e2e8f0); border-radius:10px; padding:10px 12px;">
          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted, #64748b); text-transform:uppercase;">Characters Typed</div>
          <div class="mono-num" style="font-size:18px; font-weight:900; color:var(--secondary, #0f172a); margin-top:2px;">${chars.toLocaleString()}</div>
        </div>
        <div style="background:var(--background, #f8fafc); border:1px solid var(--border, #e2e8f0); border-radius:10px; padding:10px 12px;">
          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted, #64748b); text-transform:uppercase;">Time Elapsed</div>
          <div class="mono-num" style="font-size:18px; font-weight:900; color:#0284c7; margin-top:2px;">${elapsedLabel}</div>
        </div>
        <div style="background:var(--background, #f8fafc); border:1px solid var(--border, #e2e8f0); border-radius:10px; padding:10px 12px;">
          <div style="font-size:10.5px; font-weight:800; color:var(--text-muted, #64748b); text-transform:uppercase;">Backspaces Used</div>
          <div class="mono-num" style="font-size:18px; font-weight:900; color:#dc2626; margin-top:2px;">${backspaces.toLocaleString()}</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">
        <button type="button" id="rp-pre-submit-cancel-btn" class="btn btn-secondary" style="flex:1 1 130px; justify-content:center; font-weight:700;">
          <i class="fa-solid fa-pen"></i> Keep Typing
        </button>
        <button type="button" id="rp-pre-submit-confirm-btn" class="btn btn-primary" style="flex:1 1 150px; justify-content:center; font-weight:800;">
          <i class="fa-solid fa-paper-plane"></i> Confirm &amp; Submit
        </button>
      </div>
    </div>
  `;
  modal.style.display = 'flex';
  const cancelBtn = modal.querySelector('#rp-pre-submit-cancel-btn');
  const confirmBtn = modal.querySelector('#rp-pre-submit-confirm-btn');
  const keyGuard = (ev) => {
    if (modal.style.display === 'none') return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      document.removeEventListener('keydown', keyGuard, true);
      if (window._rpPreSubmitKeyGuard === keyGuard) window._rpPreSubmitKeyGuard = null;
      closePreSubmitSummaryModal();
      const inputEl = document.getElementById('test-user-input');
      if (inputEl && !inputEl.disabled && !inputEl.readOnly) {
        try { inputEl.focus(); } catch (_e) {}
      }
    } else if (ev.key === 'Enter' && document.activeElement !== confirmBtn) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };
  if (window._rpPreSubmitKeyGuard) {
    document.removeEventListener('keydown', window._rpPreSubmitKeyGuard, true);
  }
  window._rpPreSubmitKeyGuard = keyGuard;
  document.addEventListener('keydown', keyGuard, true);
  const cleanupAndClose = () => {
    document.removeEventListener('keydown', keyGuard, true);
    if (window._rpPreSubmitKeyGuard === keyGuard) window._rpPreSubmitKeyGuard = null;
    closePreSubmitSummaryModal();
  };
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      cleanupAndClose();
      const inputEl = document.getElementById('test-user-input');
      if (inputEl && !inputEl.disabled && !inputEl.readOnly) {
        try { inputEl.focus(); } catch (_e) {}
      }
    };
    setTimeout(() => { try { cancelBtn.focus({ preventScroll: true }); } catch (_e) {} }, 20);
  }
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      cleanupAndClose();
      if (typeof onConfirm === 'function') onConfirm();
    };
  }
}

export async function submitStenoTest(event) {
  try { portalHooks.emit('beforeStenoTestSubmit', ...arguments); } catch (_hk) {}

  if (event) event.preventDefault();
  const bypassConfirm = Boolean(window._rpBypassPreSubmitConfirm);
  window._rpBypassPreSubmitConfirm = false;
  if (!event) closePreSubmitSummaryModal();
  if (window._rpStenoSubmitting) {
    showToast('⏳ Submission already in progress, please wait...');
    return;
  }
  const activeAttemptToken = String(window._rpActiveExamAttemptToken || '').trim();
  if (activeAttemptToken && _submittedAttemptTokens.has(activeAttemptToken)) {
    showToast('🔒 This attempt has already been submitted.');
    return;
  }

  const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey);
  if (!rules) {
    showToast('⚠️ No evaluation rule is configured. An administrator must configure an Evaluation Rule before submitting.');
    return;
  }
  const currentElapsedSec = portalState.testStartTime > 0 ? Math.max(0, Math.floor((Date.now() - portalState.testStartTime) / 1000)) : 0;
  const minTimeRequiredSec = Math.max(0, parseInt(rules.minTimeSeconds) || 0);

  // 👉 Requirement #10: Block manual submission before Min Time Period (Seconds) is over
  if (event && minTimeRequiredSec > 0 && currentElapsedSec < minTimeRequiredSec) {
    const waitSec = Math.max(1, minTimeRequiredSec - currentElapsedSec);
    showToast(`🔒 Cannot submit yet! Minimum Time Period is ${minTimeRequiredSec}s (${waitSec}s remaining).`);
    updateTestSubmitMinTimeLockUI(currentElapsedSec);
    return;
  }

  const userInputElem = document.getElementById('test-user-input');
  const typedText = userInputElem ? userInputElem.value.trim() : '';
  const referenceText = String(portalState.currentReferenceText || '').trim();
  if (!referenceText || referenceText === '-' || /^STREAM_REF:/i.test(referenceText)) {
    showToast('Master passage was not loaded — submission blocked so your attempt is not wasted at 0%. Please reopen the test after it loads.', 'warning');
    return;
  }

  const attemptMatObj = portalState.pendingAudioDictationItem || portalState.selectedTypingPassage || portalState.pendingEphemeralLearningItem || null;
  const attemptMatId = String(
    (attemptMatObj && (attemptMatObj.ID || attemptMatObj.id)) ||
    (window.activeScheduledLiveTestObj && (window.activeScheduledLiveTestObj.materialId || window.activeScheduledLiveTestObj.MaterialID)) ||
    ''
  ).trim();
  const attemptTitleStr = String(
    window.currentActivePassageTitle || (attemptMatObj && (attemptMatObj.Title || attemptMatObj.title)) || ''
  ).trim();
  if (!window.activeScheduledLiveTestObj && !canUserStartOrReattemptTest({
    materialId: attemptMatId,
    title: attemptTitleStr,
    material: attemptMatObj,
    moduleType: portalState.currentTestMaterialType || portalState.activeTab || '',
  })) {
    return;
  }

  // Show pre-submit summary confirmation on manual click so students don't accidentally submit early
  if (event && !bypassConfirm) {
    const preRawTyped = userInputElem ? String(userInputElem.value || '').replace(/\r\n/g, '\n') : '';
    const preWords = typedText ? typedText.split(/\s+/).filter(Boolean).length : 0;
    const preChars = preRawTyped.length;
    const preBackspaces = Number(portalState.testBackspaces || 0) || 0;
    openPreSubmitSummaryModal({
      words: preWords,
      chars: preChars,
      elapsedSec: currentElapsedSec,
      backspaces: preBackspaces,
      onConfirm: () => {
        window._rpBypassPreSubmitConfirm = true;
        submitStenoTest();
      }
    });
    return;
  }

  if (activeAttemptToken) _submittedAttemptTokens.add(activeAttemptToken);
  markAttemptSubmittedLocally({ materialId: attemptMatId, title: attemptTitleStr });
  const _subBtnNow = document.getElementById('test-submit-btn');
  if (_subBtnNow) _subBtnNow.disabled = true;

  window._rpStenoSubmitting = true;
  let _rpSubReachedFinalize = false;
  const _yieldFrame = () => new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
  const rawTypedForStats = userInputElem ? String(userInputElem.value || '').replace(/\r\n/g, '\n') : '';
  const submitTypedCharsCount = rawTypedForStats.length;
  const submitTypedWordsCount = typedText ? typedText.split(/\s+/).filter(Boolean).length : 0;
  try {
  showTestSubmissionProgressOverlay('Submitting Your Test...', 1, 'Locking your script and preparing commission evaluation...');
  const submitStatsEl = document.getElementById('rp-submit-prog-stats');
  if (submitStatsEl) {
    submitStatsEl.textContent = `Typed: ${submitTypedWordsCount.toLocaleString()} Words · ${submitTypedCharsCount.toLocaleString()} Characters`;
    submitStatsEl.style.display = 'inline-block';
  }
  await _yieldFrame();
  showTestSubmissionProgressOverlay('Submitting Your Test...', 12, 'Tokenizing master passage & your typed script...');

  portalState.isTestPaused = false;
  if (userInputElem) {
    userInputElem.readOnly = false;
    userInputElem.disabled = false;
  }
  const pausedOverlayEl = document.getElementById('test-paused-input-overlay');
  if (pausedOverlayEl) pausedOverlayEl.remove();

  if (portalState.testTimerInterval) clearInterval(portalState.testTimerInterval);
  if (typeof window.stopBatchmateGhostRace === 'function') window.stopBatchmateGhostRace();
  if (typeof stopExamHallSynth === 'function') stopExamHallSynth();
  if (typeof toggleMobileExamFocusMode === 'function') toggleMobileExamFocusMode();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});

  const timeElapsedSeconds = portalState.testStartTime > 0 ? Math.max(1, Math.floor((Date.now() - portalState.testStartTime) / 1000)) : 60;
  const timeUsedMinutes = (timeElapsedSeconds / 60).toFixed(2);
  const durationMins = Math.max(0.01, timeElapsedSeconds / 60);
  const submissionTimeFormatted = new Date().toLocaleTimeString();
  const is5StrokeForStamina = rules.wordCountRule === '5stroke';
  const staminaFinalWords = is5StrokeForStamina ? Number((submitTypedCharsCount / 5).toFixed(1)) : submitTypedWordsCount;
  finalizeTypingStaminaSummary(staminaFinalWords, submitTypedCharsCount, timeElapsedSeconds, [activeAttemptToken], submissionTimeFormatted);

  const adminDurationMins = Math.max(1, parseFloat(portalState.testDurationMinutes || rules.timeLimit) || 5);

  let paraNotChangedCount = 0;
  if (rules.ignoreParagraphChange === 'no') {
    const refParas = referenceText.split(/[\r\n]+/).filter(p => p.trim().length > 0);
    const userParas = typedText.split(/[\r\n]+/).filter(p => p.trim().length > 0);
    if (refParas.length !== userParas.length) {
      paraNotChangedCount = Math.abs(refParas.length - userParas.length);
    }
  }

  const refTextEval = rules.ignoreParagraphChange === 'yes' ? referenceText.replace(/[\r\n]+/g, ' ') : referenceText;
  const userTextEval = rules.ignoreParagraphChange === 'yes' ? typedText.replace(/[\r\n]+/g, ' ') : typedText;

  const liveTestCatLow = String(
    (window.activeScheduledLiveTestObj && (window.activeScheduledLiveTestObj.category || window.activeScheduledLiveTestObj.type)) || ''
  ).trim().toLowerCase();
  const ruleTabTypeLow = String(rules.tabType || '').trim().toLowerCase();
  const evalActiveTabLow = String(portalState.activeTab || '').trim().toLowerCase();
  const evalOriginTabLow = String(window.lastOriginTabBeforeTest || '').trim().toLowerCase();
  const evalMatTypeLow = String(portalState.currentTestMaterialType || '').trim().toLowerCase();
  const submitScopeEl = document.getElementById('test-main-body-container') || document.getElementById('active-test-modal');
  const hasSubmitPitmanDom = Boolean(submitScopeEl && submitScopeEl.querySelector('#test-pitman-img'));
  const hasSubmitAudioDom = Boolean(submitScopeEl && submitScopeEl.querySelector('#stenoshala-dictation-audio, #stenoshala-youtube-audio, #tts-voice-mode-select'));
  const hasSubmitAudioOrigin = Boolean(
    liveTestCatLow === 'audio' || liveTestCatLow.includes('audio') ||
    evalOriginTabLow === 'audio' || evalMatTypeLow === 'audio' ||
    portalState.currentAudioId || portalState.pendingAudioDictationItem || hasSubmitAudioDom
  );
  const hasSubmitPitmanOrigin = Boolean(
    liveTestCatLow === 'pitman' || liveTestCatLow.includes('pitman') ||
    evalOriginTabLow === 'pitman' || evalMatTypeLow === 'pitman' ||
    portalState.currentPitmanImageUrl || hasSubmitPitmanDom
  );
  const explicitOriginTabType = hasSubmitPitmanOrigin ? 'pitman' : (hasSubmitAudioOrigin ? 'audio' : '');
  const isStenoExam = isAudioOrPitmanEquivalenceEnabled({
    examName: portalState.currentExamName || '',
    tabType: explicitOriginTabType,
    subtabKey: portalState.activeTestSubtabKey || '',
    ruleTabType: ruleTabTypeLow,
    activeTab: evalActiveTabLow,
    originTab: evalOriginTabLow,
    liveTestCategory: liveTestCatLow,
    materialType: evalMatTypeLow,
    hasAudioId: Boolean(portalState.currentAudioId || portalState.pendingAudioDictationItem),
    hasPitmanDom: hasSubmitPitmanDom,
    hasAudioDom: hasSubmitAudioDom
  });
  const punctMode = normalizePunctRuleMode(rules.punctRuleMode, isStenoExam);

  // Shared V1–V5 verb root & irregular map from evaluationEngine.ts (covers cut/cut/cut/cutting/cuts, go/went/gone/going/goes, etc.)
  if (!window.IRREGULAR_VERB_MAP || Object.keys(window.IRREGULAR_VERB_MAP).length < Object.keys(IRREGULAR_VERB_MAP).length) {
    window.IRREGULAR_VERB_MAP = { ...IRREGULAR_VERB_MAP };
  }
  window.getVerbRoot = getVerbRoot;

  // Audio & Pitman tabs apply shorthand equivalence (abbreviations/long forms, numbers/words, per cent/%).
  // Typing Test stays strictly literal (enableStenoEquivalence = false).
  const fullRefTokens = buildEvaluationTokens(refTextEval, punctMode, isStenoExam, getVerbRoot);
  const userTokens = buildEvaluationTokens(userTextEval, punctMode, isStenoExam, getVerbRoot);

  const is5StrokeRule = (rules.wordCountRule === '5stroke');
  const masterPolicy = resolveMasterPassageEvaluationPolicy({
    isStenoExam,
    rules,
    historyItem: window.activeScheduledLiveTestObj || null,
    fullRefTokens,
    userTokensLength: userTokens.length,
    showingCompletePassageOverride: Boolean(window.showingCompletePassageOverride),
    is5StrokeRule,
  });
  const hasExplicitWordLimit = masterPolicy.mode === 'full_strict' || masterPolicy.minMasterTokens > 0;
  const shouldExcludeUnreachedTrailing = masterPolicy.shouldExcludeUnreachedTrailing;
  const minMasterTokensFloor = masterPolicy.minMasterTokens;
  const boundedRefLen = masterPolicy.lookaheadBound;
  const refTokens = boundedRefLen < fullRefTokens.length ? fullRefTokens.slice(0, boundedRefLen) : fullRefTokens;

  const totalCharacter = refTextEval.length;
  const totalTypedCharacter = userTextEval.length;

  // 👉 Requirement #12: Word Counting Rule — '1word' (1 space = 1 word) vs '5stroke' (5 strokes = 1 word)
  let totalWordsOriginal = is5StrokeRule
    ? Math.max(1, Number((totalCharacter / 5).toFixed(2)))
    : Math.max(1, fullRefTokens.length);
  const totalTypedWords = is5StrokeRule
    ? Number((totalTypedCharacter / 5).toFixed(2))
    : userTokens.length;

  const minGrossStrokePct = rules.minGrossStrokePct !== undefined ? rules.minGrossStrokePct : 80;
  let requiredGrossStrokes = Math.round((totalCharacter * minGrossStrokePct) / 100);
  let meetsMinGrossStroke = totalTypedCharacter >= requiredGrossStrokes;

  const isSingularPluralPairEval = isSingularPluralPairFast;

  showTestSubmissionProgressOverlay('Submitting Your Test...', 18, 'Running fast word-by-word commission alignment...');
  const dpResult = await computeStenoAlignmentDpAsync(refTokens, userTokens, (frac) => {
    const pctNow = Math.min(68, 18 + Math.round(frac * 50));
    showTestSubmissionProgressOverlay('Submitting Your Test...', pctNow, 'Aligning words, punctuation & commission error rules...');
  });
  const m = dpResult.m;
  const n = dpResult.n;
  const dpStride = dpResult.stride;
  const dpFlat = dpResult.dpFlat;
  const dpGet = (ri, cj) => (dpFlat ? dpFlat[ri * dpStride + cj] : 0);
  window.__rpLastSubmittedDpCache = dpFlat ? {
    refText: refTextEval,
    userText: userTextEval,
    punctMode,
    isStenoExam,
    m,
    n,
    stride: dpStride,
    dpFlat,
    ts: Date.now()
  } : null;

  showTestSubmissionProgressOverlay('Submitting Your Test...', 74, 'Classifying errors, accuracy & speed metrics...');
  const optimalReachedRefCount = shouldExcludeUnreachedTrailing
    ? (m > 0 ? findOptimalReachedRefCount(dpFlat, dpStride, m, n, minMasterTokensFloor) : 0)
    : m;
  let i = shouldExcludeUnreachedTrailing ? optimalReachedRefCount : m;
  let j = n;
  let spellingErrorCount = 0;
  let wrongTypedCount = 0;
  let verbFormErrorCount = 0;
  let singularPluralErrorCount = 0;
  let capitalErrorCount = 0;
  let wordLeftCount = 0;
  let extraTypedCount = 0;
  let punctuationLeftCount = 0;
  let punctuationExtraCount = 0;
  let punctuationWrongCount = 0;

  const totalMarks = rules.totalMarks !== undefined ? parseFloat(rules.totalMarks) : 100;
  const deductWrong = rules.deductWrong !== undefined ? parseFloat(rules.deductWrong) : 1.0;
  const deductOmission = rules.deductOmission !== undefined ? parseFloat(rules.deductOmission) : 1.0;
  const deductVerbForm = rules.deductVerbForm !== undefined ? parseFloat(rules.deductVerbForm) : 0.5;
  const deductSingularPlural = rules.deductSingularPlural !== undefined ? parseFloat(rules.deductSingularPlural) : 0.5;
  const deductPunctuation = rules.deductPunctuation !== undefined ? parseFloat(rules.deductPunctuation) : 0.5;
  const deductCapital = rules.deductCapital !== undefined ? parseFloat(rules.deductCapital) : 0.25;
  const deductExtraWord = rules.deductExtraWord !== undefined ? parseFloat(rules.deductExtraWord) : 0.5;
  const deductParaNotChanged = rules.deductParaNotChanged !== undefined ? parseFloat(rules.deductParaNotChanged) : 1.0;

  const pickHighestWordMistake = (candidates) => {
    if (!candidates || candidates.length === 0) return null;
    candidates.sort((a, b) => b.deduct - a.deduct);
    return candidates[0];
  };

  const detectedMistakeWordsInTest = [];

  const applySingleHighestMistakeToCounters = (candidates, expectedWordClean = '', typedWordClean = '', isUnreached = false) => {
    const chosen = pickHighestWordMistake(candidates);
    if (!chosen) return;
    if (chosen.type === 'spelling') {
      spellingErrorCount++;
      if (expectedWordClean && expectedWordClean.length >= 2) {
        detectedMistakeWordsInTest.push({ word: expectedWordClean, typed: typedWordClean || '-', type: 'spelling' });
      }
    } else if (chosen.type === 'wrong') {
      wrongTypedCount++;
      if (expectedWordClean && expectedWordClean.length >= 2) {
        detectedMistakeWordsInTest.push({ word: expectedWordClean, typed: typedWordClean || '-', type: 'wrong' });
      }
    } else if (chosen.type === 'singular_plural') {
      singularPluralErrorCount++;
      if (expectedWordClean && expectedWordClean.length >= 2) {
        detectedMistakeWordsInTest.push({ word: expectedWordClean, typed: typedWordClean || '-', type: 'singular_plural' });
      }
    } else if (chosen.type === 'verb') {
      verbFormErrorCount++;
      if (expectedWordClean && expectedWordClean.length >= 2) {
        detectedMistakeWordsInTest.push({ word: expectedWordClean, typed: typedWordClean || '-', type: 'verb' });
      }
    } else if (chosen.type === 'capital') {
      capitalErrorCount++;
    } else if (chosen.type === 'extra') {
      extraTypedCount++;
    } else if (chosen.type === 'left') {
      wordLeftCount++;
      if (expectedWordClean && expectedWordClean.length >= 2) {
        detectedMistakeWordsInTest.push({ word: expectedWordClean, typed: '(Omitted)', type: 'left', unreached: Boolean(isUnreached) });
      }
    } else if (chosen.type === 'punct_extra') punctuationExtraCount++;
    else if (chosen.type === 'punct_left') punctuationLeftCount++;
    else if (chosen.type === 'punct_wrong') punctuationWrongCount++;
  };

  let seenAnyUserToken = false;
  let reachedRefTokenCount = shouldExcludeUnreachedTrailing ? optimalReachedRefCount : refTokens.length;
  const matchedCorrectWordsInTest = [];

  while (i > 0 || j > 0) {
    const rTok = i > 0 ? refTokens[i - 1] : null;
    const uTok = j > 0 ? userTokens[j - 1] : null;
    const isVerbMatch = rTok && uTok && (
      isVerbFormPair(rTok.word, uTok.word) ||
      (rTok.verbRoot && uTok.verbRoot && (
        rTok.verbRoot === uTok.verbRoot ||
        rTok.verbRoot + 'e' === uTok.verbRoot ||
        uTok.verbRoot + 'e' === rTok.verbRoot
      ))
    );
    const isVerbPair = rTok && uTok && rTok.word !== uTok.word && isVerbFormPair(rTok.word, uTok.word);
    const isSingPlur = rTok && uTok && !isVerbPair && isSingularPluralPairEval(rTok.word, uTok.word, rTok.stem, uTok.stem);

    if (i > 0 && j > 0 && (rTok.word === uTok.word || (!rTok.isStandalonePunct && !uTok.isStandalonePunct && (isSingPlur || rTok.stem === uTok.stem || isVerbMatch)))) {
      seenAnyUserToken = true;
      const wordMistakes = [];
      if (!rTok.isStandalonePunct && !uTok.isStandalonePunct) {
        if (rTok.word !== uTok.word) {
          if (isVerbPair) {
            wordMistakes.push({ type: 'verb', deduct: deductVerbForm });
          } else if (isSingPlur) {
            wordMistakes.push({ type: 'singular_plural', deduct: deductSingularPlural });
          } else {
            wordMistakes.push({ type: 'verb', deduct: deductVerbForm });
          }
        } else if (rTok.cleanRaw && rTok.cleanRaw.length >= 2) {
          matchedCorrectWordsInTest.push(rTok.cleanRaw);
        }
        const isEquivMatch = Boolean(rTok.isStenoEquivNormalized || uTok.isStenoEquivNormalized);
        if (!isEquivMatch) {
          if (rTok.cleanRaw.toLowerCase() === uTok.cleanRaw.toLowerCase() && rTok.cleanRaw !== uTok.cleanRaw) {
            wordMistakes.push({ type: 'capital', deduct: deductCapital });
          } else if (rTok.word !== uTok.word && rTok.cleanRaw[0] && uTok.cleanRaw[0] && (rTok.cleanRaw[0] === rTok.cleanRaw[0].toUpperCase()) !== (uTok.cleanRaw[0] === uTok.cleanRaw[0].toUpperCase())) {
            wordMistakes.push({ type: 'capital', deduct: deductCapital });
          }
        }
      }
      if (rTok.punct !== uTok.punct) {
        if (!rTok.punct && uTok.punct) wordMistakes.push({ type: 'punct_extra', deduct: deductPunctuation });
        else if (rTok.punct && !uTok.punct) wordMistakes.push({ type: 'punct_left', deduct: deductPunctuation });
        else wordMistakes.push({ type: 'punct_wrong', deduct: deductPunctuation });
      }
      applySingleHighestMistakeToCounters(wordMistakes, rTok.cleanRaw, uTok.cleanRaw);
      i--;
      j--;
    } else if (i > 0 && j > 0 && (!dpFlat || dpGet(i, j) === dpGet(i - 1, j - 1))) {
      seenAnyUserToken = true;
      if (refTokens[i - 1].isStandalonePunct && userTokens[j - 1].isStandalonePunct) {
        if (refTokens[i - 1].punct !== userTokens[j - 1].punct) {
          applySingleHighestMistakeToCounters([{ type: 'punct_wrong', deduct: deductPunctuation }], refTokens[i - 1].cleanRaw, userTokens[j - 1].cleanRaw);
        }
      } else {
        const isSpellingSub = isSpellingMistake(refTokens[i - 1].cleanRaw || refTokens[i - 1].raw, userTokens[j - 1].cleanRaw || userTokens[j - 1].raw);
        const wordMistakes = [isSpellingSub ? { type: 'spelling', deduct: deductWrong } : { type: 'wrong', deduct: deductExtraWord }];
        if (refTokens[i - 1].punct !== userTokens[j - 1].punct) {
          const rP = refTokens[i - 1].punct;
          const uP = userTokens[j - 1].punct;
          const pType = (!rP && uP) ? 'punct_extra' : ((rP && !uP) ? 'punct_left' : 'punct_wrong');
          wordMistakes.push({ type: pType, deduct: deductPunctuation });
        }
        applySingleHighestMistakeToCounters(wordMistakes, refTokens[i - 1].cleanRaw, userTokens[j - 1].cleanRaw);
      }
      i--;
      j--;
    } else if (j > 0 && (i === 0 || (dpFlat && dpGet(i, j - 1) >= dpGet(i - 1, j)))) {
      seenAnyUserToken = true;
      if (userTokens[j - 1].isStandalonePunct) {
        applySingleHighestMistakeToCounters([{ type: 'punct_extra', deduct: deductPunctuation }], '', userTokens[j - 1].cleanRaw);
      } else {
        const wordMistakes = [{ type: 'extra', deduct: deductExtraWord }];
        if (userTokens[j - 1].punct) {
          wordMistakes.push({ type: 'punct_extra', deduct: deductPunctuation });
        }
        applySingleHighestMistakeToCounters(wordMistakes, '', userTokens[j - 1].cleanRaw);
      }
      j--;
    } else if (i > 0 && (j === 0 || (dpFlat && dpGet(i, j - 1) < dpGet(i - 1, j)))) {
      if (shouldExcludeUnreachedTrailing && !seenAnyUserToken && i > minMasterTokensFloor) {
        reachedRefTokenCount = i - 1;
        i--;
        continue;
      }
      if (refTokens[i - 1].isStandalonePunct) {
        applySingleHighestMistakeToCounters([{ type: 'punct_left', deduct: deductPunctuation }], refTokens[i - 1].cleanRaw, '');
      } else {
        const wordMistakes = [{ type: 'left', deduct: deductOmission }];
        if (refTokens[i - 1].punct) {
          wordMistakes.push({ type: 'punct_left', deduct: deductPunctuation });
        }
        applySingleHighestMistakeToCounters(wordMistakes, refTokens[i - 1].cleanRaw, '', !seenAnyUserToken);
      }
      i--;
    } else {
      seenAnyUserToken = true;
      if (refTokens[i - 1].isStandalonePunct && userTokens[j - 1].isStandalonePunct) {
        if (refTokens[i - 1].punct !== userTokens[j - 1].punct) {
          applySingleHighestMistakeToCounters([{ type: 'punct_wrong', deduct: deductPunctuation }], refTokens[i - 1].cleanRaw, userTokens[j - 1].cleanRaw);
        }
      } else {
        const isSpellingSub = isSpellingMistake(refTokens[i - 1].cleanRaw || refTokens[i - 1].raw, userTokens[j - 1].cleanRaw || userTokens[j - 1].raw);
        const wordMistakes = [isSpellingSub ? { type: 'spelling', deduct: deductWrong } : { type: 'wrong', deduct: deductExtraWord }];
        if (refTokens[i - 1].punct !== userTokens[j - 1].punct) {
          const rP = refTokens[i - 1].punct;
          const uP = userTokens[j - 1].punct;
          const pType = (!rP && uP) ? 'punct_extra' : ((rP && !uP) ? 'punct_left' : 'punct_wrong');
          wordMistakes.push({ type: pType, deduct: deductPunctuation });
        }
        applySingleHighestMistakeToCounters(wordMistakes, refTokens[i - 1].cleanRaw, userTokens[j - 1].cleanRaw);
      }
      i--;
      j--;
    }
  }

  const effectiveReachedCount = shouldExcludeUnreachedTrailing
    ? Math.max(1, Math.max(minMasterTokensFloor, reachedRefTokenCount))
    : Math.max(1, fullRefTokens.length);
  const unreachedTrailingWordsExcluded = shouldExcludeUnreachedTrailing
    ? Math.max(0, fullRefTokens.length - effectiveReachedCount)
    : 0;
  let effectiveTotalCharacter = totalCharacter;
  if (shouldExcludeUnreachedTrailing && unreachedTrailingWordsExcluded > 0) {
    const reachedRefCharCount = Math.max(1, fullRefTokens.slice(0, effectiveReachedCount).map((t) => t.raw).join(' ').length);
    effectiveTotalCharacter = reachedRefCharCount;
    totalWordsOriginal = is5StrokeRule
      ? Math.max(1, Number((reachedRefCharCount / 5).toFixed(2)))
      : effectiveReachedCount;
    requiredGrossStrokes = Math.round((reachedRefCharCount * minGrossStrokePct) / 100);
    meetsMinGrossStroke = totalTypedCharacter >= requiredGrossStrokes;
  }
  if (!meetsMinGrossStroke) {
    showToast(`Warning: Minimum gross stroke required is ${requiredGrossStrokes} (${minGrossStrokePct}%). You typed ${totalTypedCharacter}.`);
  }

  const lcsScoreTotal = dpFlat ? dpGet(shouldExcludeUnreachedTrailing ? effectiveReachedCount : m, n) : matchedCorrectWordsInTest.length;
  const matchingTokenWords = Math.max(0, lcsScoreTotal - verbFormErrorCount - singularPluralErrorCount);
  const totalPunctuationErrors = punctuationLeftCount + punctuationExtraCount + punctuationWrongCount;

  const spellingDeduction = (spellingErrorCount * deductWrong).toFixed(2);
  const wrongTypedDeduction = (wrongTypedCount * deductExtraWord).toFixed(2);
  const wordLeftDeduction = (wordLeftCount * deductOmission).toFixed(2);
  const verbFormDeduction = (verbFormErrorCount * deductVerbForm).toFixed(2);
  const singularPluralDeduction = (singularPluralErrorCount * deductSingularPlural).toFixed(2);
  const punctuationDeduction = (totalPunctuationErrors * deductPunctuation).toFixed(2);
  const capitalDeduction = (capitalErrorCount * deductCapital).toFixed(2);
  const extraDeduction = (extraTypedCount * deductExtraWord).toFixed(2);
  const paraDeduction = (paraNotChangedCount * deductParaNotChanged).toFixed(2);

  const mistakeTotals = computeRuleMistakeTotals(
    {
      spelling: spellingErrorCount,
      wrong: wrongTypedCount,
      omission: wordLeftCount,
      extra: extraTypedCount,
      verbForm: verbFormErrorCount,
      singularPlural: singularPluralErrorCount,
      capital: capitalErrorCount,
      para: paraNotChangedCount,
      punct: totalPunctuationErrors
    },
    {
      deductWrong,
      deductOmission,
      deductExtraWord,
      deductVerbForm,
      deductSingularPlural,
      deductCapital,
      deductParaNotChanged,
      deductPunctuation
    }
  );
  const totalErrorCount = mistakeTotals.totalWeightedMistakes;
  
  const ignoreErrorPct = rules.ignoreErrorPct !== undefined ? parseFloat(rules.ignoreErrorPct) : 0;
  const penaltyValue = rules.penaltyValue !== undefined ? parseFloat(rules.penaltyValue) : 1.0;

  const allowedFreeErrors = totalWordsOriginal * (ignoreErrorPct / 100);
  const excessErrors = Math.max(0, totalErrorCount - allowedFreeErrors);
  const effectivePenalizedErrors = excessErrors * penaltyValue;

  const effectiveWordsScored = Math.max(0, totalWordsOriginal - effectivePenalizedErrors);

  const matchingWords = is5StrokeRule
    ? Math.max(0, Math.round(totalTypedWords - effectivePenalizedErrors))
    : matchingTokenWords;

  const accuracyPercentage = totalWordsOriginal > 0 ? ((effectiveWordsScored / totalWordsOriginal) * 100).toFixed(2) : '0.00';
  const errorPercentage = (100 - parseFloat(accuracyPercentage)).toFixed(2);
  const marksObtained = totalWordsOriginal > 0 ? ((effectiveWordsScored / totalWordsOriginal) * totalMarks).toFixed(2) : '0.00';

  const unifiedPassingPct = parseFloat(rules.passingAccuracy ?? rules.passingMarks ?? 85);
  const passingAccuracy = unifiedPassingPct;
  const isPassed = (parseFloat(accuracyPercentage) >= passingAccuracy) && meetsMinGrossStroke;

  const isLearningCountUp = Boolean(window.isCountUpTimerMode) ||
                            Boolean(rules.isOneTimeLearningRule) ||
                            String(portalState.activeTestSubtabKey || '').includes('learning') ||
                            String(portalState.currentExamName || '').toLowerCase().includes('learning');
  const effectiveDurationMinsForSpeed = isLearningCountUp ? durationMins : adminDurationMins;

  const grossSpeed = Math.round(totalTypedWords / effectiveDurationMinsForSpeed);
  const netSpeed = Math.round(matchingWords / effectiveDurationMinsForSpeed);
  const userTimeGrossSpeed = Math.round((totalTypedWords / durationMins) * 10) / 10;
  const userTimeNetSpeed = Math.round((matchingWords / durationMins) * 10) / 10;

  const activeLiveTestObj = window.activeScheduledLiveTestObj
    || (portalState.pendingAudioDictationItem && portalState.pendingAudioDictationItem._liveTestObj)
    || (portalState.selectedTypingPassage && portalState.selectedTypingPassage._liveTestObj)
    || null;
  let liveResultPublishTimeMs = 0;
  let liveResultDisplayMode = 'immediate';
  if (activeLiveTestObj) {
    liveResultDisplayMode = activeLiveTestObj.resultDisplayMode || 'immediate';
    if (liveResultDisplayMode === 'after_end' && activeLiveTestObj.endTime) {
      const parsedEndMs = new Date(activeLiveTestObj.endTime).getTime();
      liveResultPublishTimeMs = Number.isFinite(parsedEndMs) ? parsedEndMs : 0;
    } else if (liveResultDisplayMode === 'custom_time' && activeLiveTestObj.resultPublishTime) {
      const parsedPubMs = new Date(activeLiveTestObj.resultPublishTime).getTime();
      liveResultPublishTimeMs = Number.isFinite(parsedPubMs) ? parsedPubMs : 0;
    }
  }

  // 👉 Requirement #5: Separate Exam Title (Rule / Pattern Name) and Passage Title (Material Title)
  const resolvedExamTitle = window.currentActiveExamRuleTitle || rules.examDisplayName || portalState.currentExamName || 'Standard Skill Exam';
  const resolvedPassageTitle = window.currentActivePassageTitle ||
    (portalState.pendingAudioDictationItem && portalState.pendingAudioDictationItem.Title) ||
    (portalState.selectedTypingPassage && portalState.selectedTypingPassage.Title) ||
    (portalState.pendingEphemeralLearningItem && portalState.pendingEphemeralLearningItem.Title) ||
    'Master Practice Passage';

  // 👉 Requirement #12: Snapshot Keystroke Latency & Rhythm Heatmap data so it displays accurately in Comparison
  const latencySnapshot = JSON.parse(JSON.stringify(window.keystrokeLatencyStatsMap || {}));
  const intervalsSnapshot = Array.isArray(window.recentKeystrokeIntervalsMs) ? [...window.recentKeystrokeIntervalsMs] : [];
  window.lastSubmittedHeatmapIntervals = intervalsSnapshot;
  try {
    if (Object.keys(latencySnapshot).length > 0 || intervalsSnapshot.length > 0) {
      const cacheKey = 'rp_attempt_latency_cache_v1';
      const existingCache = JSON.parse(localStorage.getItem(cacheKey) || '{}');
      const localDateKey = getLocalDateString();
      const attemptSig = `${String(resolvedExamTitle || '').trim().toLowerCase()}|${localDateKey}|${totalTypedCharacter}|${Math.round(totalTypedWords)}`;
      const altSig = `${String(resolvedPassageTitle || '').trim().toLowerCase()}|${localDateKey}|${totalTypedCharacter}`;
      const recordData = {
        stats: latencySnapshot,
        intervals: intervalsSnapshot.slice(-600),
        savedAt: Date.now()
      };
      existingCache[attemptSig] = recordData;
      existingCache[altSig] = recordData;
      const keys = Object.keys(existingCache);
      if (keys.length > 60) {
        keys
          .sort((a, b) => (existingCache[a]?.savedAt || 0) - (existingCache[b]?.savedAt || 0))
          .slice(0, keys.length - 60)
          .forEach(k => delete existingCache[k]);
      }
      localStorage.setItem(cacheKey, JSON.stringify(existingCache));
    }
  } catch (e) {}

  const generatedHistoryId = `TST-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
  const activeSubmitMaterialId = String(
    (portalState.pendingAudioDictationItem && (portalState.pendingAudioDictationItem.ID || portalState.pendingAudioDictationItem.id)) ||
    (portalState.selectedTypingPassage && (portalState.selectedTypingPassage.ID || portalState.selectedTypingPassage.id)) ||
    (portalState.pendingEphemeralLearningItem && (portalState.pendingEphemeralLearningItem.ID || portalState.pendingEphemeralLearningItem.id)) ||
    (activeLiveTestObj && (activeLiveTestObj.materialId || activeLiveTestObj.MaterialID)) ||
    ''
  ).trim();
  const activeCuForLock = portalState.currentUser;
  const activeBatchesForLock = typeof window.getCurrentUserAssignedBatchesList === 'function'
    ? (window.getCurrentUserAssignedBatchesList(false) || [])
    : (activeCuForLock ? (activeCuForLock.batch || activeCuForLock.Batch || '') : '');
  const batchCreatedMapForLock =
    (portalState.globalData && portalState.globalData.batchCreatedAtMap) ||
    (portalState.adminData && portalState.adminData.batchCreatedAtMap) ||
    null;
  const isNormalReattemptLocked = Boolean(
    !activeLiveTestObj &&
    activeCuForLock &&
    !evaluateTestReattemptPermission({
      userObj: activeCuForLock,
      userAssignedBatches: activeBatchesForLock,
      material: attemptMatObj,
      moduleType: portalState.currentTestMaterialType || portalState.activeTab || '',
      hasAttempted: true,
      batchCreatedAtMap: batchCreatedMapForLock,
    }).allowed
  );
  const isLiveReattemptLocked = Boolean(
    activeLiveTestObj &&
    !(
      activeLiveTestObj.reattemptScope === 'all' ||
      (Boolean(activeLiveTestObj.allowReattempt) && !isUserFreeTierOnly(activeCuForLock))
    )
  );
  const recordedMinuteSlices = typeof window.finalizeMinuteByMinuteSlices === 'function'
    ? window.finalizeMinuteByMinuteSlices()
    : (Array.isArray(window.__activeTestMinuteSlices) ? window.__activeTestMinuteSlices.slice() : []);
  const fullPassageWordsOriginal = is5StrokeRule
    ? Math.max(1, Math.round(totalCharacter / 5))
    : Math.max(1, fullRefTokens.length);
  const payload = {
    historyId: generatedHistoryId,
    HistoryID: generatedHistoryId,
    attemptToken: activeAttemptToken || generatedHistoryId,
    reattemptLocked: isNormalReattemptLocked || isLiveReattemptLocked,
    materialId: activeSubmitMaterialId,
    MaterialID: activeSubmitMaterialId,
    userId: portalState.currentUser ? portalState.currentUser.userId : 'GUEST',
    userName: portalState.currentUser ? portalState.currentUser.name : 'Guest',
    examName: resolvedExamTitle,
    ExamName: resolvedExamTitle,
    passageTitle: resolvedPassageTitle,
    PassageTitle: resolvedPassageTitle,
    timeDuration: isLearningCountUp ? `${timeUsedMinutes} Mins` : `${portalState.testDurationMinutes} Mins`,
    typingDate: getLocalDateString(),
    timeTaken: `${timeUsedMinutes} Mins`,
    errorRelaxed: `${ignoreErrorPct}%`,
    penaltyWord: `${penaltyValue}`,
    date: getLocalDateString(),
    submissionTime: submissionTimeFormatted,
    grossSpeed: grossSpeed,
    netSpeed: netSpeed,
    userTimeGrossSpeed: userTimeGrossSpeed,
    userTimeNetSpeed: userTimeNetSpeed,
    totalWord: Math.round(totalWordsOriginal),
    correctWords: matchingWords,
    matchingTokenWords: matchingTokenWords,
    wordCountRule: rules.wordCountRule || '1word',
    punctRuleMode: punctMode,
    totalCharacter: effectiveTotalCharacter,
    totalTypedCharacter: totalTypedCharacter,
    totalTypedWords: Math.round(totalTypedWords),
    totalBackspace: typeof portalState.testBackspaces !== 'undefined' ? portalState.testBackspaces : 0,
    accuracyPercentage: accuracyPercentage,
    errorPercentage: errorPercentage,
    marksObtained: marksObtained,
    totalMarks: totalMarks,
    spellingError: spellingErrorCount,
    SpellingError: spellingErrorCount,
    spellingDeduction: spellingDeduction,
    wrongTyped: wrongTypedCount,
    wrongTypedDeduction: wrongTypedDeduction,
    wordLeft: wordLeftCount,
    wordLeftDeduction: wordLeftDeduction,
    verbFormError: verbFormErrorCount,
    verbFormDeduction: verbFormDeduction,
    singularPluralError: singularPluralErrorCount,
    singularPluralDeduction: singularPluralDeduction,
    capitalError: capitalErrorCount,
    capitalDeduction: capitalDeduction,
    extraTyped: extraTypedCount,
    extraDeduction: extraDeduction,
    paraNotChanged: paraNotChangedCount,
    paraDeduction: paraDeduction,
    punctuationLeft: totalPunctuationErrors,
    punctuationError: totalPunctuationErrors,
    punctuationDeduction: punctuationDeduction,
    fullMistakes: mistakeTotals.fullMistakes,
    FullMistakes: mistakeTotals.fullMistakes,
    halfMistakes: mistakeTotals.halfMistakes,
    HalfMistakes: mistakeTotals.halfMistakes,
    totalWeightedMistakes: mistakeTotals.totalWeightedMistakes,
    totalMistakes: mistakeTotals.totalWeightedMistakes,
    TotalMistakes: mistakeTotals.totalWeightedMistakes,
    totalErrorCount: mistakeTotals.totalWeightedMistakes,
    status: isPassed ? 'PASSED' : 'FAILED',
    timeUsed: `${timeUsedMinutes} Mins`,
    userTranscription: typedText || '-',
    referenceText: referenceText || '-',
    evaluationRules: rules,
    ruleKey: portalState.activeTestSubtabKey || '',
    hasExplicitWordLimit: Boolean(hasExplicitWordLimit),
    adminMinInitialWords: masterPolicy.adminMinLimit,
    userModifiedLimit: Boolean(masterPolicy.userModifiedLimit),
    manualUserLimitApplied: Number(rules._manualUserLimitApplied || 0) || 0,
    minMasterTokens: minMasterTokensFloor,
    showingCompletePassageOverride: Boolean(window.showingCompletePassageOverride),
    unreachedTrailingWordsExcluded: unreachedTrailingWordsExcluded,
    evaluatedRefWordCount: effectiveReachedCount,
    fullPassageWords: fullPassageWordsOriginal,
    FullPassageWords: fullPassageWordsOriginal,
    minuteByMinuteSlices: recordedMinuteSlices,
    ruleName: rules.examDisplayName || window.currentActiveExamRuleTitle || resolvedExamTitle,
    keystrokeLatencySnapshot: latencySnapshot,
    keystrokeIntervalsSnapshot: intervalsSnapshot,
    liveTestId: activeLiveTestObj ? activeLiveTestObj.id : undefined,
    LiveTestID: activeLiveTestObj ? activeLiveTestObj.id : undefined,
    LiveTestId: activeLiveTestObj ? activeLiveTestObj.id : undefined,
    isLiveTest: Boolean(activeLiveTestObj),
    IsLiveTest: Boolean(activeLiveTestObj),
    liveResultDisplayMode: liveResultDisplayMode,
    liveResultPublishTimeMs: liveResultPublishTimeMs,
    isCbtExam: false,
    examRule: rules.examDisplayName || window.currentActiveExamRuleTitle || portalState.activeTestSubtabKey || ''
  };

  // Determine exact canonical exam category & weak-vault source BEFORE pushing to history / leaderboards
  const ruleTabLow = String((rules && (rules.tabType || rules.sourceTab || rules.testType)) || '').toLowerCase().trim();
  const subKeyLow = String(portalState.activeTestSubtabKey || '').toLowerCase().trim();
  const examNameLow = String(portalState.currentExamName || '').toLowerCase().trim();
  const activeTabLow = String(portalState.activeTab || '').toLowerCase().trim();
  const activeModalScope = document.getElementById('test-main-body-container') || document.getElementById('active-test-modal');
  const hasPitmanImg = Boolean(activeModalScope && activeModalScope.querySelector('#test-pitman-img'));
  const hasAudioControls = Boolean(
    activeModalScope &&
    activeModalScope.querySelector('#stenoshala-dictation-audio, #stenoshala-youtube-audio, #tts-voice-mode-select')
  );
  const liveCatLow = String((activeLiveTestObj && (activeLiveTestObj.category || activeLiveTestObj.type)) || '').toLowerCase().trim();
  const originTabLow = String(window.lastOriginTabBeforeTest || '').toLowerCase().trim();

  let weakSourceType = '';
  const isOriginPitman = (
    liveCatLow === 'pitman' ||
    originTabLow === 'pitman' ||
    activeTabLow === 'pitman' ||
    hasPitmanImg ||
    /^pitman\b/.test(examNameLow)
  );
  const isOriginAudio = (
    !isOriginPitman && (
      liveCatLow === 'audio' ||
      originTabLow === 'audio' ||
      activeTabLow === 'audio' ||
      hasAudioControls ||
      Boolean(portalState.pendingAudioDictationItem) ||
      /^(audio|dictation|steno)\b/.test(examNameLow)
    )
  );
  const isOriginLearning = (
    !isOriginPitman && !isOriginAudio && (
      liveCatLow === 'learningtyping' ||
      originTabLow === 'learningtyping' ||
      activeTabLow === 'learningtyping' ||
      /^learning\b/.test(examNameLow)
    )
  );
  const isOriginTyping = (
    !isOriginPitman && !isOriginAudio && !isOriginLearning && (
      liveCatLow === 'typingtest' ||
      liveCatLow === 'typing' ||
      originTabLow === 'typingtest' ||
      activeTabLow === 'typingtest' ||
      /^(typing|skill\s*typing)\b/.test(examNameLow)
    )
  );

  // Origin / launch tab ALWAYS takes precedence over evaluation rule tabType
  // (e.g., an Audio Dictation evaluated with a Typing rule MUST remain 'audio' in Weak Outlines & Leaderboards).
  if (isOriginPitman) {
    weakSourceType = 'pitman';
  } else if (isOriginAudio) {
    weakSourceType = 'audio';
  } else if (isOriginLearning || isOriginTyping) {
    weakSourceType = 'typing';
  } else if (ruleTabLow === 'pitman' || subKeyLow.includes('pitman') || examNameLow.includes('pitman')) {
    weakSourceType = 'pitman';
  } else if (
    ruleTabLow === 'audio' ||
    subKeyLow.includes('audio') ||
    examNameLow.includes('audio') ||
    examNameLow.includes('dictation') ||
    examNameLow.includes('transcription')
  ) {
    weakSourceType = 'audio';
  } else if (
    ruleTabLow === 'learningtyping' ||
    ruleTabLow === 'typingtest' ||
    ruleTabLow === 'typing' ||
    subKeyLow.includes('typing') ||
    subKeyLow.includes('learning') ||
    examNameLow.includes('typing') ||
    examNameLow.includes('learning')
  ) {
    weakSourceType = 'typing';
  } else {
    weakSourceType = 'typing';
  }

  const canonicalCategory = (
    !isOriginAudio && !isOriginPitman && (
      isOriginLearning ||
      ruleTabLow === 'learningtyping' ||
      subKeyLow.includes('learning') ||
      examNameLow.includes('learning')
    )
  ) ? 'learning' : weakSourceType;

  payload.sourceType = weakSourceType;
  payload.examCategory = canonicalCategory;
  payload.ExamCategory = canonicalCategory;
  payload.materialType = canonicalCategory;
  payload.testType = canonicalCategory;
  payload.tabType = canonicalCategory;
  payload.TabType = canonicalCategory;
  payload.isStenoExam = Boolean(isStenoExam);
  payload.hasExplicitWordLimit = Boolean(hasExplicitWordLimit);
  payload.evaluationScopeMode = masterPolicy.mode;
  payload.unreachedTrailingWordsExcluded = Boolean(shouldExcludeUnreachedTrailing);
  payload.evaluatedRefWordCount = refTokens.length;

  // Preserve Pitman shorthand plate image URL on Pitman results for scorecard, PDF download & email
  if (weakSourceType === 'pitman') {
    const activePitmanImgEl = activeModalScope ? activeModalScope.querySelector('#test-pitman-img') : null;
    const rawPitmanUrl = String(
      portalState.currentPitmanImageUrl ||
      portalState.currentPitmanThumbUrl ||
      (activePitmanImgEl && activePitmanImgEl.getAttribute('src')) ||
      ''
    ).trim();
    if (rawPitmanUrl && rawPitmanUrl !== '-' && rawPitmanUrl !== DEFAULT_LOGO_URL) {
      payload.pitmanImageUrl = rawPitmanUrl;
      payload.PitmanImageUrl = rawPitmanUrl;
    }
  }
  portalState.currentPitmanImageUrl = '';
  portalState.currentPitmanThumbUrl = '';

  if (typeof checkAndTriggerHighScoreNotification === 'function') {
    checkAndTriggerHighScoreNotification(payload, false);
  }

  cacheTestAttemptTranscripts(payload);
  portalState.allTestHistoryList.unshift(payload);
  if (portalState.globalData && Array.isArray(portalState.globalData.history)) {
    portalState.globalData.history.unshift(payload);
  }
  if (portalState.globalData && Array.isArray(portalState.globalData.userHistory)) {
    portalState.globalData.userHistory.unshift(payload);
  }
  try { localStorage.setItem('steno_pending_submission', JSON.stringify(payload)); } catch (_lsErr) {}

  // Single-pass Weak Outlines Vault extraction (reuses already-aligned mistakes & correct words — zero duplicate O(m*n) DP!)
  showTestSubmissionProgressOverlay('Submitting Your Test...', 86, 'Finalizing scorecard & syncing weak outlines...');
  const _deferredWeakVaultData = {
    referenceText,
    weakSourceType,
    examName: portalState.currentExamName || '',
    missed: detectedMistakeWordsInTest.filter((mk) => !mk.unreached).slice(),
    correct: matchedCorrectWordsInTest.slice()
  };
  if (weakSourceType === 'audio') {
    const rawAudioSrcForPayload = String(
      (portalState.pendingAudioDictationItem && (portalState.pendingAudioDictationItem.ContentOrUrl || portalState.pendingAudioDictationItem.AudioUrl || portalState.pendingAudioDictationItem.audioUrl)) ||
      (activeLiveTestObj && (activeLiveTestObj.audioUrl || activeLiveTestObj.AudioUrl || activeLiveTestObj.contentUrl)) ||
      window.currentAdminAudioCloudUrl ||
      ''
    ).trim();
    if (rawAudioSrcForPayload && rawAudioSrcForPayload !== '-') {
      payload.audioUrl = rawAudioSrcForPayload;
      payload.AudioUrl = rawAudioSrcForPayload;
    }
  }
  // Prevent a finished audio dictation from leaking into subsequent typing/pitman submissions
  portalState.pendingAudioDictationItem = null;

  if (typeof logPortalAction === 'function') {
    logPortalAction('SUBMIT_TEST', `Submitted ${portalState.currentExamName || 'Skill Test'} | Net Speed: ${netSpeed} WPM | Accuracy: ${accuracyPercentage}% | Marks: ${marksObtained}/${totalMarks} (${payload.status})`);
  }

  const modalElem = document.getElementById('active-test-modal');
  if (modalElem) modalElem.style.display = 'none';
  const activeInterfaceElem = document.getElementById('active-test-interface');
  if (activeInterfaceElem) activeInterfaceElem.style.display = 'none';
  if (typeof window.exitImmersiveFullscreenLock === 'function') {
    window.exitImmersiveFullscreenLock('active-test-modal');
  }
  if (typeof window.exitExamNativeFullscreen === 'function') {
    window.exitExamNativeFullscreen();
  }

  if (activeLiveTestObj) {
    const resolvedLtId = payload.liveTestId || activeLiveTestObj.id || 'LIVE';
    payload.liveTestId = resolvedLtId;
    payload.LiveTestID = resolvedLtId;
    payload.LiveTestId = resolvedLtId;
    payload.isLiveTest = true;
    payload.IsLiveTest = true;
    payload.liveTestCategory = payload.liveTestCategory || activeLiveTestObj.category || activeLiveTestObj.type || canonicalCategory || '';
  }
  if (weakSourceType === 'audio') {
    const activeUserIdForPad = String((portalState.currentUser && portalState.currentUser.userId) || payload.userId || '').trim().toLowerCase();
    const recentPadMeta = window.__lastUploadedShorthandPadMeta || null;
    const recentPadUrl = recentPadMeta
      ? String(recentPadMeta.fileUrl || recentPadMeta.imageUrl || recentPadMeta.ImageUrl || recentPadMeta.PhotoUrl || recentPadMeta.photoUrl || '').trim()
      : '';
    const recentPadTs = recentPadMeta ? Number(recentPadMeta.uploadedAtMs || recentPadMeta.uploadedAt || 0) : 0;
    const recentPadIsFresh = Boolean(
      recentPadMeta
      && recentPadUrl
      && (!recentPadTs || (Date.now() - recentPadTs) < (2 * 60 * 60 * 1000))
      && (!activeUserIdForPad || !recentPadMeta.userId || String(recentPadMeta.userId).trim().toLowerCase() === activeUserIdForPad)
    );
    const resolvedPadUrlForPayload = String(
      payload.shorthandPadUrl
      || payload.ShorthandPadUrl
      || (recentPadIsFresh ? recentPadUrl : '')
      || window.__uploadedShorthandPadDataUrl
      || window.__uploadedShorthandPadPhotoDataUrl
      || window.__lastUploadedShorthandPadDataUrl
      || ''
    ).trim();
    if (resolvedPadUrlForPayload) {
      payload.shorthandPadUrl = resolvedPadUrlForPayload;
      payload.ShorthandPadUrl = resolvedPadUrlForPayload;
      if (recentPadIsFresh && (recentPadMeta.padId || recentPadMeta.id || recentPadMeta.ID)) {
        payload.shorthandPadId = recentPadMeta.padId || recentPadMeta.id || recentPadMeta.ID;
      }
    }
  } else {
    delete payload.shorthandPadUrl;
    delete payload.ShorthandPadUrl;
    delete payload.shorthandPadId;
  }
  window.__lastUploadedShorthandPadDataUrl = '';
  window.__uploadedShorthandPadDataUrl = '';
  window.__uploadedShorthandPadPhotoDataUrl = '';

  if (activeLiveTestObj && typeof window.recordUserLiveTestAttempt === 'function') {
    window.recordUserLiveTestAttempt(activeLiveTestObj, payload);
  }
  window.isCountUpTimerMode = false;
  window._rpTypingScrollbarOnlyActive = false;
  window.activeScheduledLiveTestEndTime = null;
  window.activeScheduledLiveTestObj = null;

  if (activeLiveTestObj && activeLiveTestObj._isCombinedStage && typeof window.advanceCombinedLiveTestStage === 'function') {
    const hasNextStage = window.advanceCombinedLiveTestStage({
      stageTitle: payload.examName,
      testType: payload.testType,
      accuracy: payload.accuracyPercentage,
      netSpeed: payload.netSpeed
    });
    if (hasNextStage) return;
  }

  const originTab = activeLiveTestObj?._originTab || window.lastOriginTabBeforeTest || window.currentActiveViewName || portalState.activeTab || 'dashboard';
  if (portalState.activeTab !== originTab) {
    navigateTo(originTab, false, !activeLiveTestObj);
  }

  showTestSubmissionProgressOverlay('Submitting Your Test...', 95, 'Rendering your detailed scorecard...');
  await _yieldFrame();

  if (liveResultPublishTimeMs > 0 && Date.now() < liveResultPublishTimeMs) {
    showTestSubmissionProgressOverlay('Submitted!', 100, 'Live test response recorded safely.');
    await finishTestSubmissionProgressOverlay('Submitted!', 'Live test response recorded safely.', 35);
    hideTestSubmissionProgressOverlay();
    const pubStr = new Date(liveResultPublishTimeMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    showToast(`✅ Live Test Submitted! Result will be displayed at ${pubStr}.`);
    const rModal = document.getElementById('reader-modal');
    const rBody = document.getElementById('modal-viewport');
    const rTitle = document.getElementById('modal-title');
    if (rTitle) rTitle.innerText = '🔴 Live Test Submitted — Result Scheduled';
    if (rBody && rModal) {
      rBody.innerHTML = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:40px 24px; text-align:center; max-width:600px; margin:40px auto; background:var(--surface); border:2px solid var(--primary); border-radius:16px; box-shadow:0 12px 32px var(--shadow);">
          <div style="width:68px; height:68px; border-radius:50%; background:rgba(37,99,235,0.12); color:var(--primary); display:flex; align-items:center; justify-content:center; font-size:30px; margin-bottom:16px;">
            <i class="fa-solid fa-clock-rotate-left"></i>
          </div>
          <h3 style="color:var(--secondary); margin-bottom:8px;">Your Live Test Response Has Been Recorded!</h3>
          <p style="font-size:14px; color:var(--text-muted); line-height:1.6; margin-bottom:16px;">
            Exam: <strong>${escapeHtml(payload.examName || 'Live Test')}</strong><br>
            Typed: <strong class="mono-num">${submitTypedWordsCount.toLocaleString()} Words · ${submitTypedCharsCount.toLocaleString()} Characters</strong><br>
            Submitted At: <strong>${escapeHtml(submissionTimeFormatted)}</strong>
          </p>
          <div style="background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.4); color:#b45309; padding:12px 18px; border-radius:10px; font-size:13px; font-weight:700; margin-bottom:20px;">
            🔒 As configured by Admin Panel, your detailed scorecard for this Live Test will be displayed on:<br>
            <span style="font-size:16px; color:var(--danger); display:inline-block; margin-top:4px;">📅 ${pubStr}</span>
          </div>
          <button class="btn btn-primary" onclick="closeModal()"><i class="fa-solid fa-check"></i> Back to ${escapeHtml(originTab.toUpperCase())}</button>
        </div>
      `;
      rModal.style.display = 'flex';
    }
  } else {
    showTestSubmissionProgressOverlay('Scorecard Ready!', 100, 'Your evaluation is complete.');
    await finishTestSubmissionProgressOverlay('Scorecard Ready!', 'Your evaluation is complete.', 35);
    hideTestSubmissionProgressOverlay();
    window._returnToOriginTabOnCloseComparison = true;
    openTestComparison(payload);
  }

  // Defer background dashboard, history, and weak-vault DOM updates so scorecard paints immediately
  setTimeout(() => {
    try {
      if (_deferredWeakVaultData.referenceText) {
        const sourcePrefix = _deferredWeakVaultData.weakSourceType === 'pitman'
          ? 'Pitman Test'
          : (_deferredWeakVaultData.weakSourceType === 'audio' ? 'Audio Test' : 'Typing Test');
        const rawSourceLabel = _deferredWeakVaultData.examName
          ? `${sourcePrefix} · ${_deferredWeakVaultData.examName}`
          : sourcePrefix;
        const sourceLabel = stripRedundantWeakSourcePrefix(rawSourceLabel, _deferredWeakVaultData.weakSourceType);
        const autoCaptured = (_deferredWeakVaultData.missed || []).map((mk) => ({
          word: mk.word,
          typed: mk.typed === '(Omitted)' ? 'Omitted' : (mk.typed || 'Omitted'),
          category: sourceLabel,
          sourceType: _deferredWeakVaultData.weakSourceType
        }));
        if (typeof window.markWeakVaultHistoryRecordSynced === 'function') {
          window.markWeakVaultHistoryRecordSynced(payload);
        }
        if (autoCaptured.length > 0 && typeof window.recordWordsIntoWeakOutlinesVault === 'function') {
          window.recordWordsIntoWeakOutlinesVault(autoCaptured, sourceLabel, _deferredWeakVaultData.weakSourceType);
        }
        if (_deferredWeakVaultData.correct.length > 0 && typeof window.recordCorrectWordsInWeakOutlinesVault === 'function') {
          window.recordCorrectWordsInWeakOutlinesVault(_deferredWeakVaultData.correct, _deferredWeakVaultData.weakSourceType);
        }
        if (typeof window.renderDashboardWeakOutlinesVault === 'function') {
          window.renderDashboardWeakOutlinesVault();
        }
      }
    } catch (_wvErr) {}
    try { if (typeof renderDailyPracticeGoalUI === 'function') renderDailyPracticeGoalUI(); } catch (_dgErr) {}
    try { if (typeof renderDashboardUI === 'function') renderDashboardUI(); } catch (_dbErr) {}
    try { if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable(); } catch (_htErr) {}
    if (activeLiveTestObj) {
      const ltGrid = document.getElementById('dedicated-livetests-grid');
      if (ltGrid && ltGrid.dataset) ltGrid.dataset.rpRenderSig = '';
      if (typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere();
      if (typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab();
    }
  }, 40);

  const safeSheetPayload = {
    ...payload,
    userId: payload.userId && payload.userId !== '-' ? payload.userId : (portalState.currentUser ? (portalState.currentUser.userId || portalState.currentUser.mobile || portalState.currentUser.email || 'STUDENT') : 'GUEST'),
    userName: payload.userName && payload.userName !== '-' ? payload.userName : (portalState.currentUser ? (portalState.currentUser.name || 'Student') : 'Student'),
    userEmail: (portalState.currentUser && portalState.currentUser.email) ? String(portalState.currentUser.email).trim() : '',
    batch: payload.batch || (portalState.currentUser ? (portalState.currentUser.batch || '') : ''),
    shorthandPadUrl: payload.shorthandPadUrl || '',
    sendResultPdf: false,
    scorecardHtml: '',
    userTranscription: String(payload.userTranscription || '-').slice(0, 44000),
    referenceText: String(payload.referenceText || '-').slice(0, 44000),
    _keepAliveOnNav: true
  };
  if (typeof window.startSlowBackendGuard === 'function') window.startSlowBackendGuard('submit');
  const stenoSavePromise = apiCall('saveTestHistory', safeSheetPayload, true).then((res) => {
    if (res && res.duplicateBlocked) {
      portalState.allTestHistoryList = portalState.allTestHistoryList.filter((r) => r && r.historyId !== generatedHistoryId);
      if (portalState.globalData && Array.isArray(portalState.globalData.history)) {
        portalState.globalData.history = portalState.globalData.history.filter((r) => r && r.historyId !== generatedHistoryId);
      }
      if (portalState.globalData && Array.isArray(portalState.globalData.userHistory)) {
        portalState.globalData.userHistory = portalState.globalData.userHistory.filter((r) => r && r.historyId !== generatedHistoryId);
      }
      try { localStorage.removeItem('steno_pending_submission'); } catch (_rmErr) {}
      showToast(res.message || '🔒 Reattempt locked: this test has already been submitted.', 'warning');
      return res;
    }
    if (res && res.success) {
      if (res.historyId) {
        payload.historyId = res.historyId;
        payload.HistoryID = res.historyId;
        cacheTestAttemptTranscripts(payload);
        if (typeof window.markWeakVaultHistoryRecordSynced === 'function') {
          window.markWeakVaultHistoryRecordSynced(payload);
        }
      }
      localStorage.removeItem('steno_pending_submission');
      if (res.isNewHighScore && typeof pushAdminRealtimeNotification === 'function') {
        pushAdminRealtimeNotification({
          type: 'HIGH_SCORE',
          title: '🏆 High-Score Record Broken (Typing/Steno)',
          message: `${payload.userName} set a new ${res.newRecordValue || netSpeed} WPM record in ${payload.examName} (Prev Best: ${res.previousBest || 0} WPM)!`,
          userName: payload.userName,
          examName: payload.examName,
          timestamp: new Date().toISOString()
        });
      }
      showToast('✅ Test evaluated & saved!');
      return res;
    } else {
      showToast('✅ Test evaluated locally — syncing in background.');
      return res;
    }
  }).catch(() => {
    showToast('✅ Test evaluated locally — saved offline for sync.');
    return { success: false };
  }).finally(() => {
    if (typeof window.clearSlowBackendGuard === 'function') window.clearSlowBackendGuard('submit');
  });

  // Give live/normal test save a brief guaranteed window before releasing submit flow
  await Promise.race([
    stenoSavePromise,
    new Promise((resolve) => setTimeout(resolve, activeLiveTestObj ? 3500 : 1800))
  ]);

  if (typeof window.clearActiveTypingExamDraft === 'function') {
    window.clearActiveTypingExamDraft();
  }
  _rpSubReachedFinalize = true;
  try { portalHooks.emit('afterStenoTestSubmit', ...arguments); } catch (_hk) {}
  } finally {
    window._rpStenoSubmitting = false;
    if (!_rpSubReachedFinalize && _subBtnNow) _subBtnNow.disabled = false;
    hideTestSubmissionProgressOverlay();
  }
}

let _loadedHistoryUid = '';
let _lastHistoryCheckedAt = 0;
let _inFlightHistoryCheck = null;

function buildHistoryListSignature(list) {
  return (Array.isArray(list) ? list : [])
    .map(h => `${h.HistoryID || h.historyId || h.TestID || h.testId || ''}|${h.Date || h.date || ''}|${h.ExamName || h.examName || ''}|${h.PassageTitle || h.passageTitle || ''}|${h.AccuracyPercentage || h.accuracyPercentage || h.Accuracy || h.accuracy || ''}|${h.NetSpeed || h.netSpeed || h.NetWPM || h.netWpm || h.score || ''}`)
    .join('||');
}

export function loadTestHistory(silent = true) {
  const container = document.getElementById('test-history-container');
  if (!container || !portalState.currentUser) return;

  const curUid = String(portalState.currentUser.userId || '').trim();
  const existingOwned = filterRecordsForCurrentUser(
    Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [],
    portalState.currentUser
  );
  const alreadyLoaded = (_loadedHistoryUid === curUid) || existingOwned.length > 0;
  const domHasContent = Boolean(container.dataset.endOfList === 'true' || container.querySelector('table, .history-card, [data-end-of-list="true"]'));

  if (!domHasContent || _loadedHistoryUid !== curUid) {
    renderTestHistoryTable();
  }

  // Once loaded, keep history rendered and silently check for newly added/updated records
  if (alreadyLoaded) {
    const _isLowDataHist = (() => {
      try {
        const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
        if (!conn) return false;
        const eff = String(conn.effectiveType || '').toLowerCase();
        return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
      } catch (_cErr) {
        return false;
      }
    })();
    const historyCooldownMs = _isLowDataHist ? 300000 : 120000;
    if (silent && _loadedHistoryUid === curUid && (Date.now() - _lastHistoryCheckedAt) < historyCooldownMs) {
      return;
    }
    if (_inFlightHistoryCheck) return _inFlightHistoryCheck;
    const prevSig = buildHistoryListSignature(existingOwned);
    _inFlightHistoryCheck = apiCall('getTestHistory', { userId: curUid }, true)
      .then(res => {
        _loadedHistoryUid = curUid;
        _lastHistoryCheckedAt = Date.now();
        if (res && res.success && Array.isArray(res.historyList)) {
          const ownedHistory = mergeHistoryTranscriptsPreservingCache(
            filterRecordsForCurrentUser(res.historyList, portalState.currentUser),
            portalState.allTestHistoryList
          );
          const nextSig = buildHistoryListSignature(ownedHistory);
          if (nextSig !== prevSig) {
            portalState.allTestHistoryList = ownedHistory;
            portalState.globalData.userHistory = ownedHistory;
            saveFastPortalCache();
            renderTestHistoryTable();
          }
        }
      })
      .finally(() => {
        _inFlightHistoryCheck = null;
      });
    return _inFlightHistoryCheck;
  }

  if (typeof window.streamCollectionOneByOne === 'function') {
    const streamedHistory = [];
    const previousHistorySnapshot = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList.slice() : [];
    window.streamCollectionOneByOne({
      streamKey: 'test_history_' + curUid,
      collection: 'history',
      extraParams: { userId: curUid },
      anchorId: 'test-history-container',
      labelSingular: 'test record',
      fallbackAction: 'getTestHistory',
      fallbackParams: { userId: curUid },
      extractFallbackItems: (res) => (res && Array.isArray(res.historyList)) ? res.historyList : [],
      onBatch: (records) => {
        if (!Array.isArray(records) || records.length === 0) return;
        const ownedBatch = mergeHistoryTranscriptsPreservingCache(
          filterRecordsForCurrentUser(records, portalState.currentUser),
          previousHistorySnapshot
        );
        for (let i = 0; i < ownedBatch.length; i++) {
          if (ownedBatch[i]) streamedHistory.push(ownedBatch[i]);
        }
        portalState.allTestHistoryList = streamedHistory.slice();
        portalState.globalData.userHistory = portalState.allTestHistoryList;
        renderTestHistoryTable();
      },
      onDone: () => {
        portalState.allTestHistoryList = mergeHistoryTranscriptsPreservingCache(
          filterRecordsForCurrentUser(streamedHistory, portalState.currentUser),
          previousHistorySnapshot
        );
        portalState.globalData.userHistory = portalState.allTestHistoryList;
        _loadedHistoryUid = curUid;
        _lastHistoryCheckedAt = Date.now();
        saveFastPortalCache();
        renderTestHistoryTable();
      }
    });
    return;
  }

  apiCall('getTestHistory', { userId: curUid }, silent).then(res => {
    _loadedHistoryUid = curUid;
    _lastHistoryCheckedAt = Date.now();
    if (res && res.success && Array.isArray(res.historyList)) {
      const ownedHistory = mergeHistoryTranscriptsPreservingCache(
        filterRecordsForCurrentUser(res.historyList, portalState.currentUser),
        portalState.allTestHistoryList
      );
      portalState.allTestHistoryList = ownedHistory;
      portalState.globalData.userHistory = ownedHistory;
      saveFastPortalCache();
    }
    renderTestHistoryTable();
  });
}

export function renderTestHistoryTable() {
  if (typeof window.renderDashboardDailyGoalRing === 'function') window.renderDashboardDailyGoalRing();
  if (typeof window.renderDashboardContinueStrip === 'function') window.renderDashboardContinueStrip();
  if (typeof window.renderDashboardInsightsAndChecklist === 'function') window.renderDashboardInsightsAndChecklist();
  const container = document.getElementById('test-history-container');
  if (!container) return;

  const toggleEl = document.getElementById('toggle-time-used');
  const toggleLabelEl = document.getElementById('toggle-time-used-label');
  const useTimeToggle = Boolean(toggleEl && toggleEl.checked);
  if (toggleLabelEl) {
    toggleLabelEl.style.borderColor = useTimeToggle ? 'var(--primary)' : 'var(--border)';
    toggleLabelEl.style.background = useTimeToggle ? 'rgba(37,99,235,0.08)' : 'var(--background)';
  }
  const syncHistoryPaginationUi = (curPage, totalPagesCount, totalEntries) => {
    const pageIndicator = document.getElementById('history-page-indicator');
    const prevBtn = document.getElementById('history-prev-btn');
    const nextBtn = document.getElementById('history-next-btn');
    const safeTotal = Math.max(1, Number(totalPagesCount) || 1);
    const safeCur = Math.min(safeTotal, Math.max(1, Number(curPage) || 1));
    if (pageIndicator) {
      pageIndicator.innerText = totalEntries === 0
        ? 'Page 1 of 1 (0 entries)'
        : `Page ${safeCur} of ${safeTotal} (${totalEntries} total entries)`;
    }
    const hasMultiplePages = safeTotal > 1;
    if (prevBtn) {
      prevBtn.style.display = hasMultiplePages ? 'inline-flex' : 'none';
      prevBtn.disabled = !hasMultiplePages || safeCur <= 1;
    }
    if (nextBtn) {
      nextBtn.style.display = hasMultiplePages ? 'inline-flex' : 'none';
      nextBtn.disabled = !hasMultiplePages || safeCur >= safeTotal;
    }
  };
  const searchInput = document.getElementById('history-search-input');
  const searchQuery = searchInput ? searchInput.value.toLowerCase().trim() : '';
  const filterSelect = document.getElementById('history-type-filter');

  if (searchQuery && filterSelect) {
    filterSelect.value = 'ALL';
  }

  const currentFilter = filterSelect ? filterSelect.value : 'ALL';
  let historyList = filterRecordsForCurrentUser(
    Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [],
    portalState.currentUser
  );

  if (currentFilter === 'typing') {
    historyList = historyList.filter(h => (h.ExamName || h.examName || '').toLowerCase().includes('typing') && !(h.ExamName || h.examName || '').toLowerCase().includes('learning'));
  } else if (currentFilter === 'learning') {
    historyList = historyList.filter(h => (h.ExamName || h.examName || '').toLowerCase().includes('learning'));
  } else if (currentFilter === 'pitman') {
    historyList = historyList.filter(h => (h.ExamName || h.examName || '').toLowerCase().includes('pitman'));
  } else if (currentFilter === 'audio') {
    historyList = historyList.filter(h => (h.ExamName || h.examName || '').toLowerCase().includes('audio') || (h.ExamName || h.examName || '').toLowerCase().includes('steno'));
  } else if (currentFilter === 'cbt') {
    historyList = historyList.filter(h => (h.ExamName || h.examName || '').toLowerCase().includes('cbt'));
  }

  const _historyResolutionMats = [
    ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
    ...(portalState.globalData && Array.isArray(portalState.globalData.materials) ? portalState.globalData.materials : [])
  ];
  const resolveHistoryExerciseName = (h, examNameVal) => {
    const rawP = String(h.PassageTitle || h.passageTitle || h.Title || '').trim();
    const examStr = String(examNameVal || '').trim();
    const isPlaceholder = !rawP || rawP === '-' || rawP === 'N/A' || rawP === 'undefined' || rawP === 'null' ||
      rawP === 'Typing Passage' || rawP === 'Master Practice Passage' || rawP.toLowerCase() === examStr.toLowerCase();
    if (!isPlaceholder) return rawP;

    const allMats = _historyResolutionMats;
    const cleanedFromExam = examStr
      .replace(/\[.*?\]/g, '')
      .replace(/^(Audio Dictation|Pitman Test|Pitman|Typing Test|Learning Exercise|CBT Exam|Steno):\s*/i, '')
      .trim();
    if (allMats.length > 0) {
      const refSnippet = String(h.ReferenceText || h.referenceText || '').replace(/\s+/g, ' ').trim().slice(0, 80).toLowerCase();
      const matMatch = allMats.find(m => {
        const mt = String(m && m.Title || '').trim();
        if (!mt) return false;
        const mtLow = mt.toLowerCase();
        if (cleanedFromExam && (mtLow === cleanedFromExam.toLowerCase() || cleanedFromExam.toLowerCase().includes(mtLow))) return true;
        if (refSnippet && refSnippet.length >= 25) {
          const contentLow = String(m.ContentOrUrl || m.ThumbnailUrl || '').replace(/\s+/g, ' ').trim().toLowerCase();
          if (contentLow && contentLow.includes(refSnippet)) return true;
        }
        return false;
      });
      if (matMatch && matMatch.Title) return String(matMatch.Title).trim();
    }
    if (examStr.includes(' - ')) {
      const parts = examStr.split(' - ').slice(1).join(' - ').trim();
      if (parts) return parts;
    }
    if (cleanedFromExam && cleanedFromExam.toLowerCase() !== examStr.toLowerCase()) return cleanedFromExam;
    return (rawP && rawP !== '-' && rawP !== 'N/A') ? rawP : (cleanedFromExam || examStr || '-');
  };

  const startDateInput = document.getElementById('history-start-date');
  const endDateInput = document.getElementById('history-end-date');
  const filterStartIso = startDateInput ? String(startDateInput.value || '').trim() : '';
  const filterEndIso = endDateInput ? String(endDateInput.value || '').trim() : '';

  if (filterStartIso || filterEndIso) {
    const extractRowIsoDate = (rawVal) => {
      if (!rawVal) return '';
      const s = String(rawVal).trim();
      const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
      if (isoMatch) return isoMatch[1];
      const parsed = new Date(s);
      if (!isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
      const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
      if (dmy) {
        return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
      }
      return '';
    };
    historyList = historyList.filter(h => {
      const rowIso = extractRowIsoDate(h.Date || h.date || h.Timestamp || h.timestamp);
      if (!rowIso) return false;
      if (filterStartIso && rowIso < filterStartIso) return false;
      if (filterEndIso && rowIso > filterEndIso) return false;
      return true;
    });
  }

  if (searchQuery) {
    historyList = historyList.filter(h => {
      const exam = (h.ExamName || h.examName || '').toLowerCase();
      const passage = (h.PassageTitle || h.passageTitle || h.Title || '').toLowerCase();
      const user = (h.UserName || h.userName || '').toLowerCase();
      const status = (h.Status || h.status || '').toLowerCase();
      const rawDate = (h.Date || h.date || '');
      const formattedDate = formatLocalDate(rawDate).toLowerCase();

      return exam.includes(searchQuery) ||
             passage.includes(searchQuery) ||
             user.includes(searchQuery) ||
             status.includes(searchQuery) ||
             rawDate.toLowerCase().includes(searchQuery) ||
             formattedDate.includes(searchQuery);
    });
  }

  if (historyList.length === 0) {
    const activeRangeHint = (filterStartIso || filterEndIso)
      ? `<div style="padding: 22px 16px; text-align: center; color: var(--text-muted); font-size: 13px; border: 1px dashed var(--border); border-radius: 10px; background: var(--background);">
           <i class="fa-regular fa-calendar-xmark" style="font-size: 20px; color: var(--primary); margin-bottom: 6px; display: block;"></i>
           No matching records found in loaded history for <strong>${escapeHtml(filterStartIso || 'start')}</strong> to <strong>${escapeHtml(filterEndIso || 'today')}</strong>.
           Click <strong>Fetch Range</strong> above to query older server records or <strong>Clear</strong> to show all.
         </div>`
      : `<div style="padding: 22px 16px; text-align: center; color: var(--text-muted); font-size: 13px; border: 1px dashed var(--border); border-radius: 10px; background: var(--background);">No test attempts recorded yet for this filter.</div>`;
    container.innerHTML = activeRangeHint;
    container.dataset.endOfList = 'true';
    syncHistoryPaginationUi(1, 1, 0);
    return;
  }

  portalState.cachedTestHistory = historyList;

  const totalPages = Math.ceil(historyList.length / HISTORY_PER_PAGE) || 1;
  if (typeof portalState.currentHistoryPage === 'undefined') portalState.currentHistoryPage = 1;
  if (portalState.currentHistoryPage > totalPages) portalState.currentHistoryPage = totalPages;
  if (portalState.currentHistoryPage < 1) portalState.currentHistoryPage = 1;

  const startIndex = (portalState.currentHistoryPage - 1) * HISTORY_PER_PAGE;
  const paginatedList = historyList.slice(startIndex, startIndex + HISTORY_PER_PAGE);

  syncHistoryPaginationUi(portalState.currentHistoryPage, totalPages, historyList.length);

  const formatHistoryDateCell = (h) => {
    const rawDate = h.Date || h.date || h.TypingDate || h.typingDate;
    const humanDate = formatHumanReadableDate(rawDate) || formatLocalDate(rawDate) || '-';
    const singleDt = formatSingleSubmissionDateTime(
      rawDate,
      h.submissionTime || h.SubmissionTime || h.submissionTimeFormatted || h.TimeUsed || h.timeUsed,
      h.Timestamp || h.timestamp
    );
    let timePart = '';
    if (singleDt && singleDt !== '-' && singleDt.includes(',')) {
      timePart = singleDt.split(',').slice(1).join(',').trim();
    } else {
      const subCandidate = String(h.submissionTime || h.SubmissionTime || h.submissionTimeFormatted || '').trim();
      if (subCandidate && /\d{1,2}:\d{2}/.test(subCandidate)) {
        timePart = subCandidate.replace(/\s*GMT[+-]\d{4}\s*\([^)]*\)/gi, '').trim();
      }
    }
    return `
      <div style="white-space: nowrap; font-weight: 700; color: var(--secondary);">${escapeHtml(humanDate)}</div>
      ${timePart ? `<div class="mono-num" style="white-space: nowrap; font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(timePart)}</div>` : ''}
    `;
  };

  let html = `
    <div class="rp-history-desktop-table">
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Exam / Exercise Name</th>
          <th>Correct / Total</th>
          <th title="Net &amp; Gross WPM for Rule/Admin Time vs. User Time">Speed (Rule / User)</th>
          <th>Accuracy / Marks</th>
          <th>Status</th>
          <th style="white-space:nowrap;">Action</th>
        </tr>
      </thead>
      <tbody>
  `;

  paginatedList.forEach((h, index) => {
    const globalIndex = startIndex + index;
    const dateCellHtml = formatHistoryDateCell(h);
    const accuracy = parseFloat(h.AccuracyPercentage || h.accuracyPercentage || 0);
    const status = h.Status || h.status || 'FAILED';
    const safeStatus = escapeHtml(status);
    const examName = h.ExamName || h.examName || '-';
    const safeExamName = escapeHtml(examName);
    const exerciseName = resolveHistoryExerciseName(h, examName);
    const safeExerciseName = escapeHtml(exerciseName);
    const exerciseSubLine = (exerciseName && exerciseName !== '-' && exerciseName.toLowerCase() !== String(examName).trim().toLowerCase())
      ? `<div style="font-size:11.5px; color:var(--primary); font-weight:700; margin-top:2px;"><i class="fa-solid fa-file-lines" style="opacity:0.8;"></i> ${safeExerciseName}</div>`
      : '';

    const publishMs = Number(h.liveResultPublishTimeMs || 0);
    // Strict schedule lock in student-facing Test History tab (admins inspect early from Admin Panel only)
    const isResultLocked = publishMs > 0 && Date.now() < publishMs;
    if (isResultLocked) {
      const unlockStr = escapeHtml(new Date(publishMs).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }));
      html += `
        <tr>
          <td>${dateCellHtml}</td>
          <td>
            <strong>🔴 LIVE: ${safeExamName}</strong>
            ${exerciseSubLine}
          </td>
          <td colspan="3" style="text-align:center; color:#b45309; font-weight:700; background:rgba(245,158,11,0.08);">
            🔒 Live Test Result Locked — Announces on ${unlockStr}
          </td>
          <td style="white-space:nowrap;"><span class="role-badge" style="background:#f59e0b;">⏳ SCHEDULED</span></td>
          <td style="white-space:nowrap;"><button class="btn btn-sm btn-secondary rp-view-material-btn" disabled>🔒 Locked</button></td>
        </tr>
      `;
      return;
    }

    const rawCbtFlag = h.isCbtExam ?? h.IsCbtExam;
    const isCbtRecord = rawCbtFlag === true || ['true', 'yes', '1'].includes(String(rawCbtFlag || '').trim().toLowerCase()) || String(examName).toLowerCase().includes('cbt');
    if (isCbtRecord) {
      const cbtCorrect = h.correctCount ?? h.CorrectWords ?? h.correctWords ?? 0;
      const cbtWrong = h.wrongCount ?? h.WrongTyped ?? h.wrongTyped ?? 0;
      const cbtSkipped = h.unansweredCount ?? h.WordLeft ?? h.wordLeft ?? 0;
      const cbtTotalQ = h.TotalWord ?? h.totalWord ?? (Number(cbtCorrect) + Number(cbtWrong) + Number(cbtSkipped));
      const cbtMarksObt = h.MarksObtained ?? h.marksObtained ?? cbtCorrect;
      const cbtTotalMarks = h.TotalMarks ?? h.totalMarks ?? cbtTotalQ;
      const cbtDurLabel = escapeHtml(h.TimeDuration || h.timeDuration || '20 Mins');
      const statusBg = (status === 'PASSED' || status === 'COMPLETED') ? 'var(--success)' : 'var(--danger)';
      const cbtRowQual = evaluateExamQualification({
        examName,
        examCategory: 'cbt',
        status,
        marksObtained: cbtMarksObt,
        totalMarks: cbtTotalMarks,
        accuracyPct: accuracy,
        isCbt: true
      });
      const cbtRowQualHtml = `<div class="rp-qual-history-line ${cbtRowQual.qualified ? 'is-qualified' : 'is-needs-practice'}" title="${escapeHtml(cbtRowQual.detailText)}">${escapeHtml(cbtRowQual.label)}</div>`;
      html += `
        <tr style="background: rgba(124, 58, 237, 0.03);">
          <td>${dateCellHtml}</td>
          <td>
            <span class="subtab-badge" style="background:rgba(124,58,237,0.14); color:#7c3aed; border:1px solid rgba(124,58,237,0.3); margin-right:4px;">CBT EXAM</span>
            <strong>${safeExamName}</strong>
            ${exerciseSubLine}
          </td>
          <td>
            <span style="color:#16a34a; font-weight:800;">✔ ${escapeHtml(cbtCorrect)}</span> |
            <span style="color:#dc2626; font-weight:800;">✖ ${escapeHtml(cbtWrong)}</span> |
            <span style="color:var(--text-muted); font-weight:700;">⚪ ${escapeHtml(cbtSkipped)}</span>
            <small style="display:block; color:var(--text-muted);">(${escapeHtml(cbtTotalQ)} Qs)</small>
          </td>
          <td style="text-align:center;">
            <span style="background:rgba(124,58,237,0.12); color:#7c3aed; padding:4px 8px; border-radius:8px; font-weight:800; font-size:11px; white-space:nowrap;">
              CBT (${cbtDurLabel})
            </span>
          </td>
          <td style="white-space:nowrap;"><strong style="color:#7c3aed;">${escapeHtml(cbtMarksObt)} / ${escapeHtml(cbtTotalMarks)}</strong></td>
          <td style="white-space:nowrap;"><span class="role-badge" style="background: ${statusBg};">${safeStatus}</span>${cbtRowQualHtml}</td>
          <td style="white-space:nowrap;"><button class="btn btn-sm btn-primary rp-view-material-btn" style="background:#7c3aed; white-space:nowrap; flex-shrink:0;" onclick="openTestComparison(${globalIndex})"><i class="fa-solid fa-square-poll-vertical"></i> View Scorecard</button></td>
        </tr>
      `;
      return;
    }

    const dualSpeed = computeDualTimeSpeedSummary(h);
    const totalWords = parseFloat(h.TotalWord || h.totalWord || h.TotalWordsOriginal || h.totalWordsOriginal || 0);
    const totalTyped = parseFloat(h.TotalTypedWords || h.totalTypedWords || totalWords || 0);
    const correctWords = (h.CorrectWords !== undefined && h.CorrectWords !== '-')
      ? parseFloat(h.CorrectWords)
      : (h.correctWords !== undefined ? parseFloat(h.correctWords) : Math.round((accuracy / 100) * (totalWords || totalTyped)));

    const combinedSpeedCell = `
      <div class="rp-dual-speed-stack">
        <span class="rp-speed-chip is-rule ${!useTimeToggle ? 'is-active-highlight' : ''}" title="Rule / Admin Time (${escapeHtml(dualSpeed.timeDurationLabel)})">
          <span>Rule: Net <strong>${escapeHtml(dualSpeed.adminNetWpm)}</strong> · Gr <strong>${escapeHtml(dualSpeed.adminGrossWpm)}</strong></span>
          <small class="mono-num" style="opacity:0.85;">(${escapeHtml(dualSpeed.timeDurationLabel)})</small>
        </span>
        <span class="rp-speed-chip is-user ${useTimeToggle ? 'is-active-highlight' : ''}" title="User Time Used (${escapeHtml(dualSpeed.timeTakenLabel)})">
          <span>User: Net <strong>${escapeHtml(dualSpeed.userNetWpm)}</strong> · Gr <strong>${escapeHtml(dualSpeed.userGrossWpm)}</strong></span>
          <small class="mono-num" style="opacity:0.85;">(${escapeHtml(dualSpeed.timeTakenLabel)})</small>
        </span>
      </div>`;

    const rowHistDelta = (() => {
      try {
        const rExamName = String(examName || '');
        const rTitle = String(exerciseName || '');
        const rWpm = parseFloat(useTimeToggle ? dualSpeed.userNetWpm : dualSpeed.adminNetWpm) || 0;
        const rAcc = Number.isFinite(accuracy) ? accuracy : 0;
        const rMistakes = Number(h.WrongTyped ?? h.wrongTyped ?? h.TotalMistakes ?? 0) || 0;
        return computeScorecardPreviousDelta({
          id: String(h.HistoryID || h.historyId || h.TestID || h.testId || ''),
          attemptToken: String(h.attemptToken || h.AttemptToken || ''),
          materialId: String(h.materialId || h.MaterialID || ''),
          title: rTitle,
          examName: rExamName,
          examCategory: rExamName.toLowerCase().includes('pitman') ? 'pitman' : ((rExamName.toLowerCase().includes('audio') || rExamName.toLowerCase().includes('steno')) ? 'audio' : 'typing'),
          date: String(h.Date || h.date || ''),
          submittedTime: String(h.submissionTime || h.SubmissionTime || ''),
          wpm: rWpm,
          accuracy: rAcc,
          mistakes: rMistakes,
        }, Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : []);
      } catch (_hdErr) { return null; }
    })();
    const rowTrendBadge = (rowHistDelta && rowHistDelta.matchType === 'same-test' && rowHistDelta.wpmDelta !== 0)
      ? `<span class="mono-num" title="vs previous attempt on same passage" style="display:inline-flex; align-items:center; gap:2px; margin-left:5px; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; background:${rowHistDelta.isWpmImproved ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.12)'}; color:${rowHistDelta.isWpmImproved ? '#047857' : '#b91c1c'};">${rowHistDelta.isWpmImproved ? '▲' : '▼'} ${escapeHtml(formatSignedDelta(rowHistDelta.wpmDelta, ''))}</span>`
      : '';

    const rowQual = evaluateExamQualification({
      examName,
      examCategory: h.ExamCategory || h.examCategory || h.tabType || '',
      status,
      netWpm: useTimeToggle ? dualSpeed.userNetWpm : dualSpeed.adminNetWpm,
      grossWpm: useTimeToggle ? dualSpeed.userGrossWpm : dualSpeed.adminGrossWpm,
      accuracyPct: accuracy,
      errorPct: h.ErrorPercentage ?? h.errorPercentage
    });
    const rowQualHtml = `<div class="rp-qual-history-line ${rowQual.qualified ? 'is-qualified' : 'is-needs-practice'}" title="${escapeHtml(rowQual.benchmarkLabel + ' — ' + rowQual.detailText)}">${escapeHtml(rowQual.label)}</div>`;

    const stBg = status === 'PASSED' ? 'var(--success)' : 'var(--danger)';
    html += `
      <tr>
        <td>${dateCellHtml}</td>
        <td>
          <strong>${safeExamName}</strong>
          ${exerciseSubLine}
        </td>
        <td style="white-space:nowrap;"><strong style="color: var(--success);">${escapeHtml(correctWords)}</strong> / ${escapeHtml(totalWords || '-')}</td>
        <td>${combinedSpeedCell}${rowTrendBadge}</td>
        <td style="white-space:nowrap;"><strong>${escapeHtml(accuracy)}%</strong></td>
        <td style="white-space:nowrap;"><span class="role-badge" style="background: ${stBg};">${safeStatus}</span>${rowQualHtml}</td>
        <td style="white-space:nowrap;"><button class="btn btn-sm btn-primary rp-view-material-btn" style="white-space:nowrap; flex-shrink:0;" onclick="openTestComparison(${globalIndex})">View Scorecard</button></td>
      </tr>
    `;
  });

  html += `</tbody></table></div>`;
  container.innerHTML = html;
  container.dataset.endOfList = 'true';
}

export function paginateHistory(direction) {
  const totalPages = Math.ceil((portalState.cachedTestHistory.length || 1) / HISTORY_PER_PAGE) || 1;
  if (direction === 1 && portalState.currentHistoryPage < totalPages) {
    portalState.currentHistoryPage++;
  } else if (direction === -1 && portalState.currentHistoryPage > 1) {
    portalState.currentHistoryPage--;
  }
  renderTestHistoryTable();
}

window.reportCbtQuestionIssue = function(qIdx) {
  const ctx = window._activeCbtReviewReportContext || {};
  const list = Array.isArray(ctx.reviewItems) ? ctx.reviewItems : [];
  const idxNum = Number(qIdx);
  const qItem = (Number.isInteger(idxNum) && idxNum >= 0) ? list[idxNum] : null;
  const qNumber = (Number.isInteger(idxNum) && idxNum >= 0) ? (idxNum + 1) : 1;

  const examNameBase = String(ctx.examName || '').trim();
  const passageBase = String(ctx.passageTitle || '').trim();
  const examLabel = (examNameBase && passageBase && passageBase !== examNameBase && !examNameBase.includes(passageBase))
    ? `${examNameBase} (${passageBase})`
    : (examNameBase || passageBase || 'CBT Mock Exam');
  const examDate = String(ctx.dateVal || '-').trim();
  const sectionName = String((qItem && qItem.section) || 'General').trim();
  const rawPrompt = String((qItem && (qItem.q || qItem.qText || qItem.qEn || qItem.question)) || '').trim();
  const promptSnippet = rawPrompt.length > 260 ? `${rawPrompt.slice(0, 257)}...` : rawPrompt;

  const opts = Array.isArray(qItem && qItem.options) ? qItem.options : [];
  const rawUser = qItem && ((qItem.userChoice !== undefined && qItem.userChoice !== null && qItem.userChoice !== '') ? qItem.userChoice : qItem.userAns);
  const userIdx = (rawUser !== undefined && rawUser !== null && rawUser !== '' && Number.isFinite(Number(rawUser))) ? Number(rawUser) : -1;
  const rawCorr = qItem && ((qItem.correctAnswer !== undefined && qItem.correctAnswer !== null && qItem.correctAnswer !== '')
    ? qItem.correctAnswer
    : ((qItem.correctIndex !== undefined && qItem.correctIndex !== null && qItem.correctIndex !== '') ? qItem.correctIndex : qItem.correctIdx));
  const corrIdx = (rawCorr !== undefined && rawCorr !== null && rawCorr !== '' && Number.isFinite(Number(rawCorr))) ? Number(rawCorr) : -1;

  const fmtOpt = (idxVal) => {
    if (idxVal < 0) return 'Not marked';
    const letter = String.fromCharCode(65 + idxVal);
    const txt = opts[idxVal] ? ` ${String(opts[idxVal]).trim()}` : '';
    return `(${letter})${txt}`.slice(0, 120);
  };

  const prefillLines = [
    '[CBT Question / Answer Key Issue Report]',
    `Exam Name: ${examLabel}`,
    `Exam Date: ${examDate}`,
    `Question Number: Q${qNumber} (Section: ${sectionName})`
  ];
  if (promptSnippet) prefillLines.push(`Question: ${promptSnippet}`);
  if (corrIdx >= 0 || userIdx >= 0) {
    prefillLines.push(`Official Answer Key Shown: ${fmtOpt(corrIdx)} | My Answer: ${fmtOpt(userIdx)}`);
  }
  prefillLines.push('', 'Issue Details (wrong answer key, typo, missing image/option, etc.):', '');
  const prefillText = prefillLines.join('\n');

  try {
    closeModal();
  } catch (_closeErr) {}

  try {
    const examSec = document.getElementById('cbt-active-interface') || document.getElementById('cbt-exam-interface');
    const resSec = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
    const catSec = document.getElementById('cbt-catalog-container') || document.getElementById('cbt-catalog-section');
    const isCbtOverlayOpen = Boolean(
      window.isCbtExamActive ||
      (examSec && getComputedStyle(examSec).display !== 'none')
    );
    if (isCbtOverlayOpen || (examSec && examSec.style.display !== 'none')) {
      if (portalState && portalState.cbtTimerInterval) {
        clearInterval(portalState.cbtTimerInterval);
        portalState.cbtTimerInterval = null;
      }
      if (typeof window.stopExamHallSynth === 'function') window.stopExamHallSynth();
      if (typeof window.stopExamProctoringMonitor === 'function') window.stopExamProctoringMonitor();
      if (examSec) {
        examSec.style.display = 'none';
        examSec.classList.remove('cbt-fullscreen-active', 'rp-cbt-paused-blur');
      }
      if (resSec) resSec.style.display = 'none';
      if (catSec) catSec.style.display = 'block';
      window.isCbtExamActive = false;
      if (portalState) portalState.activeCbtTest = null;
      window.activeScheduledLiveTestEndTime = null;
      window.activeScheduledLiveTestObj = null;
      window._rpLastCbtLiveOriginTab = '';
      document.body.classList.remove('cbt-exam-fullscreen-lock', 'immersive-fullscreen-lock');
      document.documentElement.classList.remove('rp-scroll-locked');
      document.documentElement.style.overflow = '';
      if (typeof window.exitImmersiveFullscreenLock === 'function') window.exitImmersiveFullscreenLock('cbt-exam');
      if (typeof window.exitExamNativeFullscreen === 'function') window.exitExamNativeFullscreen();
    }
  } catch (_cbtCleanupErr) {}

  try {
    if (typeof navigateTo === 'function') {
      navigateTo('feedback', true, true);
    } else if (typeof window.navigateTo === 'function') {
      window.navigateTo('feedback', true, true);
    }
  } catch (_navErr) {}

  const applyPrefill = () => {
    if (typeof window.ensureHelpDeskFeedbackFormVisible === 'function') {
      try { window.ensureHelpDeskFeedbackFormVisible(); } catch (_ehErr) {}
    }
    const fbCard = document.getElementById('help-section-feedback-card');
    if (fbCard) fbCard.style.display = 'block';
    const catEl = document.getElementById('fb-category');
    if (catEl) {
      const targetVal = 'Exam / Evaluation Rule Query';
      const hasOpt = Array.from(catEl.options || []).some(o => o.value === targetVal);
      if (hasOpt) catEl.value = targetVal;
    }
    const prioEl = document.getElementById('fb-priority');
    if (prioEl) {
      const hasImp = Array.from(prioEl.options || []).some(o => o.value === 'Important');
      if (hasImp) prioEl.value = 'Important';
    }
    const msgEl = document.getElementById('fb-message');
    if (msgEl) {
      msgEl.value = prefillText;
      try {
        msgEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        msgEl.focus();
        msgEl.setSelectionRange(prefillText.length, prefillText.length);
      } catch (_focusErr) {}
    }
    if (typeof showToast === 'function') {
      showToast(`✅ Pre-filled "${examLabel}" — Q${qNumber} in Help Desk. Add details and click Submit Ticket!`);
    }
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => setTimeout(applyPrefill, 45));
  } else {
    setTimeout(applyPrefill, 50);
  }
};

export function openTestComparison(indexOrItem, _isAsyncHydrated = false, _opts = null) {
  hideTestSubmissionProgressOverlay();
  let isAsyncHydratedFlag = Boolean(_isAsyncHydrated);
  let optsObj = (_opts && typeof _opts === 'object') ? _opts : null;
  if (_isAsyncHydrated && typeof _isAsyncHydrated === 'object') {
    optsObj = _isAsyncHydrated;
    isAsyncHydratedFlag = Boolean(optsObj.isAsyncHydrated);
  }
  if (typeof indexOrItem === 'object' && indexOrItem !== null) {
    window._currentComparisonItem = indexOrItem;
  } else {
    window._currentComparisonItem = 
      (typeof portalState.cachedTestHistory !== 'undefined' && portalState.cachedTestHistory && portalState.cachedTestHistory[indexOrItem]) || 
      (typeof portalState.allTestHistoryList !== 'undefined' && portalState.allTestHistoryList && portalState.allTestHistoryList[indexOrItem]) || 
      (typeof portalState.adminData !== 'undefined' && portalState.adminData && portalState.adminData.history && portalState.adminData.history[indexOrItem]) ||
      (typeof portalState.globalData !== 'undefined' && portalState.globalData && portalState.globalData.history && portalState.globalData.history[indexOrItem]);
  }

  const historyItem = window._currentComparisonItem;

  if (!historyItem) {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
    showToast('Error loading test comparison details.');
    return;
  }
  const fromAdminPanelBypass = Boolean(
    ((optsObj && optsObj.fromAdminPanel) || historyItem._fromAdminPanel) &&
    (portalState.currentUser?.role === 'admin' || portalState.currentUser?.role === 'superadmin')
  );
  if (fromAdminPanelBypass) {
    historyItem._fromAdminPanel = true;
  }
  hydrateRecordFromTranscriptCache(historyItem);
  if (!isAsyncHydratedFlag) {
    window._rpComparisonHydrationToken = (window._rpComparisonHydrationToken || 0) + 1;
    if (!window._returnToOriginTabOnCloseComparison) {
      const curActiveView = String(portalState.activeTab || window.currentActiveViewName || '').trim();
      if (curActiveView && curActiveView !== 'auth') {
        window.lastOriginTabBeforeTest = curActiveView;
      }
    }
  }
  const activeHydrationToken = window._rpComparisonHydrationToken;
  const startTabEpoch = window._rpTabActionEpoch || 0;

  // 👉 Strict Live Test Result Lock: early bypass is permitted ONLY when opened from Admin Panel
  const publishMs = Number(historyItem.liveResultPublishTimeMs || 0);
  if (publishMs > 0 && Date.now() < publishMs && !fromAdminPanelBypass) {
    if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
    showToast(`🔒 Live Test Result will be displayed at ${new Date(publishMs).toLocaleString()} (Admins can preview early from Admin Panel only).`);
    return;
  }

  if (!isAsyncHydratedFlag && !(optsObj && optsObj._afterPaintYield)) {
    if (typeof window.showInstantPortalActionLoader === 'function') {
      window.showInstantPortalActionLoader(
        'Loading Material & Typed Result…',
        String(historyItem.ExamName || historyItem.examName || 'Aligning passage & evaluating scorecard…'),
        25000
      );
    }
    const _yieldStartEpoch = startTabEpoch;
    const _scheduleFrameYield = typeof requestAnimationFrame === 'function'
      ? (cb) => requestAnimationFrame(() => setTimeout(cb, 0))
      : (cb) => setTimeout(cb, 16);
    _scheduleFrameYield(() => {
      if (_yieldStartEpoch !== (window._rpTabActionEpoch || 0)) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        return;
      }
      openTestComparison(historyItem, isAsyncHydratedFlag, { ...(optsObj || {}), _afterPaintYield: true });
    });
    return;
  }

  if (!isAsyncHydratedFlag && typeof window.showInstantPortalActionLoader === 'function') {
    window.showInstantPortalActionLoader(
      'Loading Material & Typed Result…',
      String(historyItem.ExamName || historyItem.examName || 'Evaluated Scorecard'),
      25000
    );
  }

  const modal = document.getElementById('reader-modal');
  const body = document.getElementById('modal-viewport');
  const titleEl = document.getElementById('modal-title');
  const inlineControls = document.getElementById('reader-modal-inline-controls');
  if (inlineControls) inlineControls.innerHTML = '';
  if (typeof window.toggleCompactViewerChrome === 'function') {
    window.toggleCompactViewerChrome('reader', false);
  }
  if (modal) {
    modal.style.removeProperty('background-color');
    modal.style.removeProperty('color-scheme');
    modal.style.background = 'var(--background)';
  }
  if (body) {
    body.style.display = 'block';
    body.style.overflow = 'auto';
    body.style.overflowY = 'auto';
    body.style.overflowX = 'hidden';
    body.style.alignItems = '';
    body.style.justifyContent = '';
    body.style.overscrollBehavior = 'contain';
  }
  
  const examNameVal = String(historyItem.ExamName || historyItem.examName || '-');
  const dateVal = typeof formatLocalDate === 'function' 
    ? formatLocalDate(historyItem.Date || historyItem.date || historyItem.TypingDate || '') 
    : String(historyItem.Date || historyItem.date || historyItem.TypingDate || '-');

  // 👉 REQUIREMENT #9: Dedicated CBT Exam Scorecard & Question-by-Question Review Modal (Not Typing Result!)
  const rawCbtHistFlag = historyItem.isCbtExam ?? historyItem.IsCbtExam;
  const isCbtExamRecord = rawCbtHistFlag === true || ['true', 'yes', '1'].includes(String(rawCbtHistFlag || '').trim().toLowerCase()) || examNameVal.toLowerCase().includes('cbt');
  if (isCbtExamRecord) {
    const rawCbtPassage = String(historyItem.PassageTitle || historyItem.passageTitle || historyItem.Title || '').trim();
    const passageTitle = (rawCbtPassage && rawCbtPassage !== '-') ? rawCbtPassage : 'SSC / General CBT Mock Exam';
    if (titleEl) {
      titleEl.innerText = `🖥️ CBT Scorecard : ${examNameVal}${passageTitle && passageTitle !== examNameVal ? ' — ' + passageTitle : ''} (${dateVal || '-'})`;
    }
    const timeDuration = extractPureDurationLabel(historyItem.TimeDuration || historyItem.timeDuration || '20 Mins');
    const cbtTimeTaken = extractPureDurationLabel(historyItem.TimeUsed || historyItem.timeUsed || historyItem.TimeTaken || historyItem.timeTaken || timeDuration);
    const submittedTimeStr = formatSingleSubmissionDateTime(
      historyItem.TypingDate || historyItem.typingDate || historyItem.Date || historyItem.date || dateVal,
      historyItem.submissionTime || historyItem.SubmissionTime || historyItem.TimeUsed || historyItem.timeUsed,
      historyItem.Timestamp || historyItem.timestamp
    );
    const accuracy = historyItem.AccuracyPercentage ?? historyItem.accuracyPercentage ?? 0;
    const status = historyItem.Status || historyItem.status || 'COMPLETED';
    const cbtCorrect = historyItem.correctCount ?? historyItem.CorrectWords ?? historyItem.correctWords ?? 0;
    const cbtWrong = historyItem.wrongCount ?? historyItem.WrongTyped ?? historyItem.wrongTyped ?? 0;
    const cbtSkipped = historyItem.unansweredCount ?? historyItem.WordLeft ?? historyItem.wordLeft ?? 0;
    const cbtTotalQ = historyItem.TotalWord ?? historyItem.totalWord ?? (Number(cbtCorrect) + Number(cbtWrong) + Number(cbtSkipped));
    const reviewItems = Array.isArray(historyItem.cbtQuestionsReview) ? historyItem.cbtQuestionsReview : [];
    const historyIdForCbt = String(historyItem.HistoryID || historyItem.historyId || historyItem.TestID || historyItem.testId || '').trim();

    if (shouldFetchHistoryDetail({
      hasRefText: Boolean(historyItem.ReferenceText || historyItem.referenceText),
      hasUserText: Boolean(historyItem.UserTranscription || historyItem.userTranscription),
      hasPadUrl: true,
      isStenoExam: false,
      isCbtExam: true,
      cbtReviewCount: reviewItems.length,
      isAsyncHydrated: Boolean(_isAsyncHydrated)
    }) && (historyIdForCbt || examNameVal !== '-')) {
      apiCall('getTestHistoryDetail', {
        historyId: historyIdForCbt,
        userId: historyItem.UserID || historyItem.userId || (portalState.currentUser && portalState.currentUser.userId) || '',
        examName: examNameVal,
        date: historyItem.Date || historyItem.date || historyItem.TypingDate || ''
      }, true)
        .then((res) => {
          if (activeHydrationToken !== window._rpComparisonHydrationToken || startTabEpoch !== (window._rpTabActionEpoch || 0)) return;
          const modalNow = document.getElementById('reader-modal');
          if (!modalNow || modalNow.style.display === 'none') return;
          const detailRec = res && (res.detail || res.record || res);
          if (res && res.success && detailRec && Array.isArray(detailRec.cbtQuestionsReview) && detailRec.cbtQuestionsReview.length > 0) {
            historyItem.cbtQuestionsReview = detailRec.cbtQuestionsReview;
            if ((!historyItem.PassageTitle || historyItem.PassageTitle === '-') && detailRec.PassageTitle) {
              historyItem.PassageTitle = detailRec.PassageTitle;
              historyItem.passageTitle = detailRec.PassageTitle;
            }
            openTestComparison(historyItem, true);
          } else {
            const summaryPre = document.getElementById('rp-cbt-history-summary-pre');
            if (summaryPre && summaryPre.textContent.includes('Loading complete question breakdown')) {
              summaryPre.textContent = String(historyItem.UserTranscription || historyItem.userTranscription || 'Detailed question-by-question breakdown is not available for this archived attempt.');
            }
          }
        })
        .catch(() => {
          const summaryPre = document.getElementById('rp-cbt-history-summary-pre');
          if (summaryPre && summaryPre.textContent.includes('Loading complete question breakdown')) {
            summaryPre.textContent = String(historyItem.UserTranscription || historyItem.userTranscription || 'Unable to load question breakdown right now. Please try again.');
          }
        });
    }

    const getCbtUserChoice = (q) => {
      if (!q || typeof q !== 'object') return -1;
      const raw = (q.userChoice !== undefined && q.userChoice !== null && q.userChoice !== '') ? q.userChoice : q.userAns;
      if (raw === undefined || raw === null || raw === '') return -1;
      const numVal = Number(raw);
      return Number.isFinite(numVal) && numVal >= 0 ? numVal : -1;
    };
    const getCbtCorrectAns = (q) => {
      if (!q || typeof q !== 'object') return -1;
      const raw = (q.correctAnswer !== undefined && q.correctAnswer !== null && q.correctAnswer !== '')
        ? q.correctAnswer
        : ((q.correctIndex !== undefined && q.correctIndex !== null && q.correctIndex !== '') ? q.correctIndex : q.correctIdx);
      if (raw === undefined || raw === null || raw === '') return -1;
      const numVal = Number(raw);
      return Number.isFinite(numVal) && numVal >= 0 ? numVal : -1;
    };
    const totalReviewed = reviewItems.length;
    const revCorrectCnt = reviewItems.filter(q => { const uc = getCbtUserChoice(q); const ca = getCbtCorrectAns(q); return uc !== -1 && ca !== -1 && uc === ca; }).length;
    const revWrongCnt = reviewItems.filter(q => { const uc = getCbtUserChoice(q); const ca = getCbtCorrectAns(q); return uc !== -1 && uc !== ca; }).length;
    const revSkippedCnt = totalReviewed - revCorrectCnt - revWrongCnt;

    window.filterHistoryCbtReviewCards = function(mode, btnEl) {
      const wrap = document.getElementById('rp-history-cbt-review-list');
      if (!wrap) return;
      let visibleCount = 0;
      wrap.querySelectorAll('.rp-history-cbt-q-card').forEach(card => {
        const st = card.getAttribute('data-q-status') || 'all';
        const show = (mode === 'all' || st === mode);
        card.style.display = show ? 'block' : 'none';
        if (show) visibleCount++;
      });
      let emptyNotice = document.getElementById('rp-history-cbt-filter-empty');
      if (visibleCount === 0) {
        if (!emptyNotice) {
          emptyNotice = document.createElement('div');
          emptyNotice.id = 'rp-history-cbt-filter-empty';
          emptyNotice.style.cssText = 'text-align:center; padding:18px; border-radius:10px; border:1px dashed var(--border); color:var(--text-muted); font-size:12.5px; font-weight:700;';
          wrap.appendChild(emptyNotice);
        }
        const labelMap = { skipped: 'unanswered / skipped', wrong: 'wrong', correct: 'correct' };
        emptyNotice.textContent = `No ${labelMap[mode] || 'matching'} questions in this exam.`;
        emptyNotice.style.display = 'block';
      } else if (emptyNotice) {
        emptyNotice.style.display = 'none';
      }
      const bar = document.getElementById('rp-history-cbt-filter-bar');
      if (bar && btnEl) {
        bar.querySelectorAll('button').forEach(b => {
          b.className = 'btn btn-sm btn-secondary';
        });
        btnEl.className = 'btn btn-sm btn-primary';
      }
    };

    const cbtQual = evaluateExamQualification({
      examName: examNameVal,
      examCategory: 'cbt',
      status,
      marksObtained: historyItem.MarksObtained ?? historyItem.marksObtained ?? cbtCorrect,
      totalMarks: historyItem.TotalMarks ?? historyItem.totalMarks ?? cbtTotalQ,
      accuracyPct: accuracy,
      isCbt: true
    });
    window._lastEvaluatedSheetExportData = {
      isCbtExam: true,
      examNameVal,
      passageTitle,
      dateVal,
      submittedTimeStr,
      timeDuration,
      timeTaken: cbtTimeTaken,
      accuracy,
      status,
      cbtCorrect,
      cbtWrong,
      cbtSkipped,
      cbtTotalQ,
      marksObtained: historyItem.MarksObtained ?? historyItem.marksObtained ?? cbtCorrect,
      totalMarks: historyItem.TotalMarks ?? historyItem.totalMarks ?? cbtTotalQ,
      qualification: cbtQual,
      candidateName: historyItem.UserName || historyItem.userName || historyItem.StudentName || historyItem.Name || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Candidate'),
      candidateId: historyItem.UserID || historyItem.userId || historyItem.StudentID || (portalState.currentUser ? (portalState.currentUser.userId || 'RP-STD') : 'RP-STD'),
      candidateBatch: historyItem.Batch || historyItem.batch || (portalState.currentUser ? (portalState.currentUser.batch || 'General') : 'General'),
      reviewItems
    };

    if (body) {
      const cbtPass = status === 'PASSED' || status === 'COMPLETED';
      const cbtCandidateName = window._lastEvaluatedSheetExportData.candidateName;
      const cbtCandidateBatch = window._lastEvaluatedSheetExportData.candidateBatch;
      const savedAnalytics = (historyItem.cbtAnalytics && typeof historyItem.cbtAnalytics === 'object') ? historyItem.cbtAnalytics : null;
      const calcSureCorrect = savedAnalytics ? savedAnalytics.sureCorrect : reviewItems.filter(q => q.confidenceTag === 'sure' && getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) === getCbtCorrectAns(q)).length;
      const calcSureWrong = savedAnalytics ? savedAnalytics.sureWrong : reviewItems.filter(q => q.confidenceTag === 'sure' && getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) !== getCbtCorrectAns(q)).length;
      const calcGuessCorrect = savedAnalytics ? savedAnalytics.guessCorrect : reviewItems.filter(q => q.confidenceTag === 'guess' && getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) === getCbtCorrectAns(q)).length;
      const calcGuessWrong = savedAnalytics ? savedAnalytics.guessWrong : reviewItems.filter(q => q.confidenceTag === 'guess' && getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) !== getCbtCorrectAns(q)).length;
      const corrTimes = reviewItems.filter(q => getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) === getCbtCorrectAns(q) && Number.isFinite(Number(q.timeSpentSec))).map(q => Number(q.timeSpentSec));
      const wrongTimes = reviewItems.filter(q => getCbtUserChoice(q) !== -1 && getCbtUserChoice(q) !== getCbtCorrectAns(q) && Number.isFinite(Number(q.timeSpentSec))).map(q => Number(q.timeSpentSec));
      const allTimedValues = reviewItems.map(q => Number(q.timeSpentSec)).filter(v => Number.isFinite(v) && v > 0);
      const overallAvgQTimeSec = allTimedValues.length > 0
        ? Math.round(allTimedValues.reduce((a, b) => a + b, 0) / allTimedValues.length)
        : 0;
      const calcAvgTimeCorrect = savedAnalytics ? savedAnalytics.avgTimeCorrect : (corrTimes.length ? Math.round(corrTimes.reduce((a, b) => a + b, 0) / corrTimes.length) : 0);
      const calcAvgTimeWrong = savedAnalytics ? savedAnalytics.avgTimeWrong : (wrongTimes.length ? Math.round(wrongTimes.reduce((a, b) => a + b, 0) / wrongTimes.length) : 0);
      const showIntelBanner = Boolean(savedAnalytics || corrTimes.length > 0 || wrongTimes.length > 0 || calcSureCorrect || calcSureWrong || calcGuessCorrect || calcGuessWrong);
      body.scrollTop = 0;
      body.innerHTML = `
        <div class="rp-comparison-inner-shell" style="display: flex; flex-direction: column; flex: 0 0 auto; gap: 18px; padding: 20px 22px 44px; width: 100%; max-width: 1320px; min-width: 0; height: auto; margin: 0 auto; box-sizing: border-box; overflow: visible; background: var(--background); color: var(--text); isolation: isolate;">
          <div class="rp-qual-banner ${cbtQual.qualified ? 'is-qualified' : 'is-needs-practice'}">
            <span class="rp-qual-status-label">
              <i class="fa-solid ${cbtQual.qualified ? 'fa-circle-check' : 'fa-circle-exclamation'}" aria-hidden="true"></i>
              <span>${escapeHtml(cbtQual.badgeTitle)}</span>
            </span>
            <span class="rp-qual-benchmark-meta">${escapeHtml(cbtQual.benchmarkLabel)} · ${escapeHtml(cbtQual.detailText)}</span>
          </div>
          <div class="rp-sc-studio-hero">
            <div class="rp-sc-studio-hero-top" style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 14px; position: relative; z-index: 1; min-width: 0; max-width: 100%;">
              <div style="min-width: 0; max-width: 100%; flex: 1 1 min(100%, 240px);">
                <div style="display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px; border-radius: 999px; background: rgba(255,255,255,0.16); font-size: 11px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; margin-bottom: 10px; max-width: 100%; box-sizing: border-box; overflow-wrap: anywhere;">
                  <i class="fa-solid fa-computer"></i> RP Skill | Official CBT Examination Scorecard
                </div>
                <h3 style="margin: 0 0 6px; font-size: clamp(18px, 2.5vw, 25px); font-weight: 900; color: #ffffff; letter-spacing: -0.02em; overflow-wrap: anywhere; word-break: break-word;">
                  ${escapeHtml(examNameVal)}
                </h3>
                <div style="font-size: 13px; color: rgba(255,255,255,0.88); font-weight: 600; display: flex; flex-wrap: wrap; gap: 6px 10px; overflow-wrap: anywhere;">
                  <span><i class="fa-solid fa-user-graduate"></i> ${escapeHtml(cbtCandidateName)}</span>
                  <span>•</span>
                  <span><i class="fa-solid fa-layer-group"></i> ${escapeHtml(cbtCandidateBatch)}</span>
                  <span>•</span>
                  <span><i class="fa-solid fa-clock"></i> Submitted: ${escapeHtml(submittedTimeStr || '-')}</span>
                </div>
              </div>
              <div class="rp-sc-verdict-wrap" style="display: flex; flex-direction: column; align-items: flex-end; gap: 8px; min-width: 0; max-width: 100%;">
                <span style="padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 900; letter-spacing: 0.04em; background: ${cbtPass ? 'linear-gradient(135deg, #10b981, #059669)' : 'linear-gradient(135deg, #ef4444, #dc2626)'}; color: #ffffff; box-shadow: 0 8px 20px rgba(0,0,0,0.22); max-width: 100%; box-sizing: border-box; text-align: center;">
                  ${cbtPass ? '🏆 ' : '⚠️ '}${escapeHtml(status)} • ${Math.max(0, Math.round((Number(window._lastEvaluatedSheetExportData.marksObtained || 0) / Math.max(1, Number(window._lastEvaluatedSheetExportData.totalMarks || 1))) * 100))}%
                </span>
                <span style="font-size: 12px; color: rgba(255,255,255,0.86); font-weight: 700; overflow-wrap: anywhere;">
                  Category: ${escapeHtml(passageTitle)} • Duration: ${escapeHtml(timeDuration)}
                </span>
              </div>
            </div>

            <div class="rp-sc-kpi-row" style="position: relative; z-index: 1;">
              <div class="rp-sc-kpi-tile" style="background: rgba(255,255,255,0.14); border-color: rgba(255,255,255,0.22);">
                <span class="rp-sc-kpi-label" style="color: rgba(255,255,255,0.8);">Marks Obtained</span>
                <span class="rp-sc-kpi-value" style="color: #ffffff;">${escapeHtml(window._lastEvaluatedSheetExportData.marksObtained)} / ${escapeHtml(window._lastEvaluatedSheetExportData.totalMarks)}</span>
              </div>
              <div class="rp-sc-kpi-tile" style="background: rgba(16,185,129,0.24); border-color: rgba(16,185,129,0.45);">
                <span class="rp-sc-kpi-label" style="color: #d1fae5;">Correct Answers</span>
                <span class="rp-sc-kpi-value" style="color: #ffffff;">${escapeHtml(cbtCorrect)} / ${escapeHtml(cbtTotalQ)}</span>
              </div>
              <div class="rp-sc-kpi-tile" style="background: rgba(239,68,68,0.24); border-color: rgba(239,68,68,0.45);">
                <span class="rp-sc-kpi-label" style="color: #fee2e2;">Wrong Answers</span>
                <span class="rp-sc-kpi-value" style="color: #ffffff;">${escapeHtml(cbtWrong)}</span>
              </div>
              <div class="rp-sc-kpi-tile" style="background: rgba(148,163,184,0.24); border-color: rgba(255,255,255,0.25);">
                <span class="rp-sc-kpi-label" style="color: #e2e8f0;">Skipped</span>
                <span class="rp-sc-kpi-value" style="color: #ffffff;">${escapeHtml(cbtSkipped)}</span>
              </div>
            </div>

            <div class="rp-sc-action-strip" style="position: relative; z-index: 1; margin-top: 16px;">
              <button type="button" class="btn btn-sm" style="background: linear-gradient(135deg, #10b981, #059669); color: #fff; border: none; font-weight: 800; padding: 8px 16px; border-radius: 999px;" onclick="downloadOfficialEvaluatedAnswerSheetPdf()">
                <i class="fa-solid fa-file-pdf"></i> Download Official PDF
              </button>
              <button type="button" class="btn btn-sm" style="background: linear-gradient(135deg, #0ea5e9, #2563eb); color: #fff; border: none; font-weight: 800; padding: 8px 16px; border-radius: 999px;" onclick="dispatchActiveScorecardPdf('email')">
                <i class="fa-solid fa-envelope"></i> Email PDF Scorecard
              </button>
            </div>
          </div>

          ${showIntelBanner ? `
            <div style="background: linear-gradient(135deg, rgba(139,92,246,0.08) 0%, rgba(16,185,129,0.08) 100%); border: 1px solid rgba(139,92,246,0.3); border-radius: 12px; padding: 14px 18px; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden;">
              <h4 style="margin: 0 0 10px 0; font-size: 14px; color: var(--secondary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <i class="fa-solid fa-brain" style="color: #8b5cf6;"></i> Question-Wise Time Spent &amp; "Guessed vs. Sure" Intelligence Report
              </h4>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 10px; font-size: 12.5px;">
                <div style="background: var(--surface); padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border);">
                  <strong>✅ 100% Sure-Shot Accuracy:</strong><br>
                  <span style="color: #10b981; font-weight: 800;">${calcSureCorrect} Correct</span> / <span style="color: #ef4444; font-weight: 800;">${calcSureWrong} Wrong</span>
                </div>
                <div style="background: var(--surface); padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border);">
                  <strong>🤔 50-50 Guesses Outcome:</strong><br>
                  <span style="color: #10b981; font-weight: 800;">${calcGuessCorrect} Hit</span> / <span style="color: #ef4444; font-weight: 800;">${calcGuessWrong} Miss</span>
                </div>
                <div style="background: var(--surface); padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border);">
                  <strong>⏱️ Avg Time per Correct Q:</strong><br>
                  <span style="color: var(--primary); font-weight: 900;">${calcAvgTimeCorrect} sec / question</span>
                </div>
                <div style="background: var(--surface); padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border);">
                  <strong>⚠️ Avg Time per Wrong Q:</strong><br>
                  <span style="color: #d97706; font-weight: 900;">${calcAvgTimeWrong} sec / question</span>
                </div>
              </div>
            </div>
          ` : ''}

          <div style="background: var(--surface); border: 1px solid var(--border); padding: 18px; border-radius: var(--radius); flex: 1;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
              <h4 style="color: var(--secondary); margin: 0;"><i class="fa-solid fa-clipboard-question" style="color: var(--primary);"></i> All Questions Answer Key &amp; Explanations (${totalReviewed || cbtTotalQ} Questions)</h4>
              ${totalReviewed > 0 ? `
                <div id="rp-history-cbt-filter-bar" style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-sm btn-primary" onclick="filterHistoryCbtReviewCards('all', this)">All (${totalReviewed})</button>
                  <button type="button" class="btn btn-sm btn-secondary" onclick="filterHistoryCbtReviewCards('wrong', this)">✖ Wrong (${revWrongCnt})</button>
                  <button type="button" class="btn btn-sm btn-secondary" onclick="filterHistoryCbtReviewCards('skipped', this)">⚪ Skipped (${revSkippedCnt})</button>
                  <button type="button" class="btn btn-sm btn-secondary" onclick="filterHistoryCbtReviewCards('correct', this)">✔ Correct (${revCorrectCnt})</button>
                </div>
              ` : ''}
            </div>
            ${reviewItems.length > 0 ? `
              <div id="rp-history-cbt-review-list" style="display: flex; flex-direction: column; gap: 12px;">
                ${reviewItems.map((qItem, qIdx) => {
                  const uChoice = getCbtUserChoice(qItem);
                  const cAns = getCbtCorrectAns(qItem);
                  const isUnanswered = uChoice === -1;
                  const isCorrect = !isUnanswered && cAns !== -1 && uChoice === cAns;
                  const statusKey = isUnanswered ? 'skipped' : (isCorrect ? 'correct' : 'wrong');
                  const borderColor = isUnanswered ? '#94a3b8' : (isCorrect ? '#10b981' : '#ef4444');
                  const confBadge = qItem.confidenceTag === 'guess'
                    ? ' • 🤔 50-50 Guess'
                    : (qItem.confidenceTag === 'sure' ? ' • ✅ Sure Shot' : '');
                  const qTimeSec = Number(qItem.timeSpentSec);
                  const isSlowQ = overallAvgQTimeSec > 0 && Number.isFinite(qTimeSec) && qTimeSec > overallAvgQTimeSec * 2;
                  const timeBadge = qItem.timeSpentSec !== undefined ? ` • ⏱️ ${qItem.timeSpentSec}s` : '';
                  const slowBadgeHtml = isSlowQ
                    ? ` <span class="rp-cbt-slow-q-badge" title="Took over 2x the average time (${overallAvgQTimeSec}s/question)"><i class="fa-regular fa-clock" aria-hidden="true"></i> &gt;2× avg (${overallAvgQTimeSec}s)</span>`
                    : '';
                  const statusLabel = (isUnanswered ? '⚪ Skipped (0)' : (isCorrect ? '✔ Correct (+Marks)' : '✖ Wrong (-Negative)')) + confBadge + timeBadge;
                  const qPromptText = qItem.q || qItem.qText || qItem.qEn || qItem.question || '';
                  return `
                    <div class="rp-history-cbt-q-card" data-q-status="${statusKey}" style="border: 1px solid var(--border); border-left: 4px solid ${borderColor}; border-radius: 8px; padding: 12px 14px; background: var(--background);">
                      <div style="display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 12px; font-weight: 800; flex-wrap: wrap;">
                        <span style="color: var(--primary);">Q${qIdx + 1}. [${escapeHtml(qItem.section || 'General')}]</span>
                        <span style="color: ${borderColor}; display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px;">${statusLabel}${slowBadgeHtml}</span>
                      </div>
                      <div style="font-size: 13.5px; font-weight: 700; color: var(--secondary); margin-bottom: 8px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word;">${escapeHtml(qPromptText)}</div>
                      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 6px; font-size: 12px; margin-bottom: 8px;">
                        ${(qItem.options || []).map((optText, oIdx) => {
                          const isRightOpt = oIdx === cAns;
                          const isUserOpt = !isUnanswered && oIdx === uChoice;
                          let optBg = 'var(--surface)';
                          let optBorder = 'var(--border)';
                          if (isRightOpt) { optBg = 'rgba(16, 185, 129, 0.16)'; optBorder = '#10b981'; }
                          else if (isUserOpt && !isRightOpt) { optBg = 'rgba(239, 68, 68, 0.16)'; optBorder = '#ef4444'; }
                          return `<div style="padding: 6px 10px; border-radius: 6px; border: 1px solid ${optBorder}; background: ${optBg}; font-weight: ${isRightOpt || isUserOpt ? '800' : '500'};">
                            (${String.fromCharCode(65 + oIdx)}) ${escapeHtml(optText)}
                            ${isRightOpt ? ' <strong style="color:#059669;">[Correct Option]</strong>' : ''}
                            ${isUserOpt && !isRightOpt ? ' <strong style="color:#dc2626;">[Your Choice]</strong>' : ''}
                          </div>`;
                        }).join('')}
                      </div>
                      ${qItem.explanation ? `<div style="font-size: 12px; color: var(--text-muted); background: var(--surface); padding: 8px 10px; border-radius: 6px; border-left: 3px solid var(--primary);"><strong>💡 Explanation:</strong> ${escapeHtml(qItem.explanation)}</div>` : ''}
                      <div style="display: flex; justify-content: flex-end; align-items: center; margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--border);">
                        <button type="button" class="btn btn-sm btn-outline rp-cbt-report-q-btn" onclick="if(typeof window.reportCbtQuestionIssue==='function') window.reportCbtQuestionIssue(${qIdx})" style="font-size: 11px; padding: 4px 10px; border-color: rgba(220,38,38,0.35); color: #dc2626; font-weight: 700;">
                          <i class="fa-solid fa-flag"></i> Report Question / Answer Key
                        </button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 14px;">
                <div style="background: var(--background); padding: 14px; border-radius: 8px; border: 1px solid var(--border);">
                  <h5 style="color: var(--secondary); margin: 0 0 8px 0;">📋 Your CBT Exam Summary</h5>
                  <pre id="rp-cbt-history-summary-pre" style="white-space: pre-wrap; font-family: inherit; font-size: 13px; color: var(--text); margin: 0;">${escapeHtml(historyItem.UserTranscription || historyItem.userTranscription || (_isAsyncHydrated ? 'Detailed question-by-question breakdown is not available for this attempt.' : 'Loading complete question breakdown...'))}</pre>
                </div>
                <div style="background: var(--background); padding: 14px; border-radius: 8px; border: 1px solid var(--border);">
                  <h5 style="color: var(--secondary); margin: 0 0 8px 0;">🔑 Official Answer Key</h5>
                  <pre style="white-space: pre-wrap; font-family: inherit; font-size: 13px; color: var(--text); margin: 0;">${escapeHtml(historyItem.ReferenceText || historyItem.referenceText || 'Official Answer Key Verified')}</pre>
                </div>
              </div>
            `}
          </div>
        </div>
      `;
    }
    window._activeCbtReviewReportContext = {
      examName: examNameVal,
      passageTitle: passageTitle,
      dateVal: dateVal,
      reviewItems: reviewItems
    };
    if (modal) {
      modal.style.display = 'flex';
      enterImmersiveFullscreenLock('comparison');
    }
    _prewarmJsPdfModule();
    if (typeof window.hideInstantPortalActionLoader === 'function') {
      requestAnimationFrame(() => setTimeout(() => window.hideInstantPortalActionLoader(), 80));
    }
    return;
  }
  
  if (titleEl) {
    titleEl.innerText = `Detailed Test Comparison: ${examNameVal} (${dateVal || '-'})`;
  }

  const cleanTextField = (val) => {
    const s = String(val ?? '').trim();
    if (!s || s === '-' || s === 'N/A' || s === 'undefined' || s === 'null') return '';
    return s;
  };
  let refText = cleanTextField(
    historyItem.ReferenceText ?? historyItem.referenceText ??
    historyItem.OriginalText ?? historyItem.originalText ??
    historyItem.MasterPassage ?? historyItem.masterPassage ??
    historyItem.PassageText ?? historyItem.passageText ??
    historyItem.OriginalPassage ?? historyItem.MaterialText ?? historyItem.MaterialPassage ?? ''
  );
  const userText = cleanTextField(
    historyItem.UserTranscription ?? historyItem.userTranscription ??
    historyItem.TypedText ?? historyItem.typedText ??
    historyItem.UserTyped ?? historyItem.userTyped ??
    historyItem.Transcription ?? historyItem.transcription ??
    historyItem.UserText ?? historyItem.userText ??
    historyItem.TypedPassage ?? historyItem.typedPassage ?? ''
  );

  // Automatic Master Passage & Audio lookup from materials catalog when legacy Sheet rows omit ReferenceText
  let matchedMaterialForReview = null;
  try {
    const allMats = [
      ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
      ...(portalState.globalData && Array.isArray(portalState.globalData.materials) ? portalState.globalData.materials : [])
    ];
    const candidateTitles = [
      cleanTextField(historyItem.PassageTitle || historyItem.passageTitle || historyItem.Title),
      cleanTextField(examNameVal).replace(/\[.*?\]/g, '').replace(/^(Audio Dictation|Pitman|Typing Test|Learning Exercise|Steno):\s*/i, '').trim(),
      cleanTextField(examNameVal).split(' - ').slice(1).join(' - ').trim()
    ].filter(Boolean).map(t => t.toLowerCase());

    if (allMats.length > 0 && candidateTitles.length > 0) {
      matchedMaterialForReview = allMats.find(m => {
        const mt = String(m && m.Title || '').trim().toLowerCase();
        return mt && candidateTitles.some(ct => mt === ct || ct.includes(mt) || mt.includes(ct));
      }) || null;

      if (!refText && matchedMaterialForReview) {
        const mType = String(matchedMaterialForReview.Type || '').toLowerCase();
        const thumbStr = cleanTextField(matchedMaterialForReview.ThumbnailUrl);
        const contentStr = cleanTextField(matchedMaterialForReview.ContentOrUrl);
        const isUrl = (v) => /^https?:\/\//i.test(v) || v.startsWith('data:') || v.startsWith('blob:');
        if (mType === 'audio' && thumbStr && !isUrl(thumbStr)) {
          refText = thumbStr;
        } else if (contentStr && !isUrl(contentStr)) {
          refText = contentStr;
        } else if (thumbStr && !isUrl(thumbStr)) {
          refText = thumbStr;
        }
      }
    }
  } catch (e) {}

  const resolveMatchedRuleForHistory = () => {
    if (historyItem.evaluationRules && typeof historyItem.evaluationRules === 'object' && Object.keys(historyItem.evaluationRules).length > 0) {
      return historyItem.evaluationRules;
    }
    const allRules = portalState.allEvaluationRules || {};
    const rawCandidates = [
      historyItem.ruleKey, historyItem.RuleKey,
      historyItem.examRule, historyItem.ExamRule,
      historyItem.ruleName, historyItem.RuleName,
      historyItem.ExamName, historyItem.examName
    ].filter(Boolean).map(v => String(v).trim());

    if (typeof getEvaluationRulesForTab === 'function') {
      for (const rc of rawCandidates) {
        const directMatch = getEvaluationRulesForTab(rc);
        if (directMatch && typeof directMatch === 'object') return directMatch;
      }
    }

    const ruleCandidates = rawCandidates.map(v => v.toLowerCase());
    for (const rk of Object.keys(allRules)) {
      const rObj = allRules[rk];
      if (!rObj || typeof rObj !== 'object') continue;
      const disp = String(rObj.examDisplayName || '').trim().toLowerCase();
      const rkLow = rk.toLowerCase();
      const rkStripped = rkLow.replace(/^(exam|audio|pitman|typingtest|typing|cbttest|cbt)_/i, '');
      if (ruleCandidates.some(c => c === rkLow || c === rkStripped || (disp && (c === disp || c.includes(disp))))) {
        return rObj;
      }
    }

    // Category-only fallback (never bleed an unrelated activeTestSubtabKey from another tab)
    const lowExam = String(examNameVal || '').toLowerCase();
    const catGuess = lowExam.includes('pitman') ? 'pitman'
      : ((lowExam.includes('audio') || lowExam.includes('dictation')) ? 'audio'
      : (lowExam.includes('typing') ? 'typingtest'
      : (lowExam.includes('steno') ? 'audio' : '')));
    if (catGuess && typeof getEvaluationRulesForTab === 'function') {
      return getEvaluationRulesForTab(catGuess) || {};
    }
    return {};
  };
  const rules = resolveMatchedRuleForHistory();

  const matchedLiveTestForReview = (() => {
    try {
      const ltId = String(historyItem.liveTestId || historyItem.LiveTestID || historyItem.LiveTestId || '').trim();
      if (!ltId || ltId === '-' || typeof getScheduledLiveTestsList !== 'function') return null;
      const list = getScheduledLiveTestsList();
      return Array.isArray(list) ? (list.find(t => String(t && t.id || '').trim() === ltId) || null) : null;
    } catch (_ltErr) {
      return null;
    }
  })();

  const matchedMatTypeLow = String((matchedMaterialForReview && (matchedMaterialForReview.Type || matchedMaterialForReview.type)) || '').trim().toLowerCase();
  const resolvedLiveCatForReview = String(
    (matchedLiveTestForReview && (matchedLiveTestForReview.category || matchedLiveTestForReview.type)) ||
    historyItem.liveTestCategory || historyItem.LiveTestCategory || historyItem.ExamCategory || historyItem.TestType || ''
  ).trim();
  const isStenoExam = Boolean(historyItem.isStenoExam === true) || isAudioOrPitmanEquivalenceEnabled({
    examName: examNameVal,
    tabType: historyItem.tabType || historyItem.TabType || historyItem.sourceType || historyItem.SourceType || '',
    subtabKey: historyItem.activeTestSubtabKey || historyItem.subtabKey || '',
    ruleTabType: rules.tabType || '',
    liveTestCategory: resolvedLiveCatForReview,
    materialType: matchedMatTypeLow || historyItem.materialType || '',
    hasAudioId: Boolean(historyItem.AudioId || historyItem.audioId || historyItem.AudioUrl || historyItem.audioUrl)
  });
  const punctMode = normalizePunctRuleMode(historyItem.punctRuleMode || rules.punctRuleMode, isStenoExam);

  const historyItemForCompare = matchedLiveTestForReview && !historyItem.customOverrides
    ? { ...historyItem, customOverrides: matchedLiveTestForReview.customOverrides, liveTestCategory: resolvedLiveCatForReview }
    : (resolvedLiveCatForReview && !historyItem.liveTestCategory ? { ...historyItem, liveTestCategory: resolvedLiveCatForReview } : historyItem);

  const isStrictAudioComparison = isStrictAudioDictationReport(historyItemForCompare, rules, examNameVal, matchedMaterialForReview);
  const fullRefTokens = buildEvaluationTokens(refText, punctMode, isStenoExam, getVerbRoot);
  const userTokens = buildEvaluationTokens(userText, punctMode, isStenoExam, getVerbRoot);
  const is5StrokeRule = (historyItem.wordCountRule || rules.wordCountRule) === '5stroke';
  const compPolicy = resolveMasterPassageEvaluationPolicy({
    isStenoExam,
    rules,
    historyItem: historyItemForCompare,
    fullRefTokens,
    userTokensLength: userTokens.length,
    showingCompletePassageOverride: Boolean(historyItem.showingCompletePassageOverride),
    is5StrokeRule,
  });
  const compHasExplicitWordLimit = !isStenoExam && (compPolicy.adminMinLimit > 0 || hasExplicitTypingWordLimit(rules, historyItemForCompare));
  const compShouldExcludeUnreached = compPolicy.shouldExcludeUnreachedTrailing;
  const compMinMasterTokensFloor = compPolicy.minMasterTokens;
  const compBoundedRefLen = compPolicy.lookaheadBound;
  const refTokens = compBoundedRefLen < fullRefTokens.length ? fullRefTokens.slice(0, compBoundedRefLen) : fullRefTokens;

  const pickSheetNum = (...vals) => {
    for (const v of vals) {
      if (v !== undefined && v !== null && v !== '' && v !== '-') {
        const n = Number(v);
        if (isFinite(n)) return n;
      }
    }
    return null;
  };
  const totalStrokesMaterial = refText.length > 0
    ? refText.length
    : (pickSheetNum(historyItem.TotalCharacter, historyItem.totalCharacter, historyItem.TotalStrokesMaterial) ?? 0);
  const totalStrokesUser = userText.length > 0
    ? userText.length
    : (pickSheetNum(historyItem.TotalTypedCharacter, historyItem.totalTypedCharacter, historyItem.TotalStrokesUser) ?? 0);
  let totalWordsMaterial = fullRefTokens.length > 0
    ? (is5StrokeRule ? Math.round(totalStrokesMaterial / 5) : fullRefTokens.length)
    : (pickSheetNum(historyItem.TotalWord, historyItem.totalWord, historyItem.TotalWordsOriginal) ?? (is5StrokeRule ? Math.round(totalStrokesMaterial / 5) : 0));
  const fullPassageWordsOriginalCount = fullRefTokens.length > 0
    ? (is5StrokeRule ? Math.round(totalStrokesMaterial / 5) : fullRefTokens.length)
    : (pickSheetNum(historyItem.fullPassageWords, historyItem.FullPassageWords, historyItem.TotalWord, historyItem.totalWord) ?? totalWordsMaterial);
  const totalWordsUser = userTokens.length > 0
    ? (is5StrokeRule ? Math.round(totalStrokesUser / 5) : userTokens.length)
    : (pickSheetNum(historyItem.TotalTypedWords, historyItem.totalTypedWords, historyItem.TypedWords) ?? (is5StrokeRule ? Math.round(totalStrokesUser / 5) : 0));

  const isCompSingularPluralPair = isSingularPluralPairFast;

  const m = refTokens.length;
  const n = userTokens.length;
  const cachedDp = window.__rpLastSubmittedDpCache;
  const canReuseCachedDp = Boolean(
    cachedDp &&
    cachedDp.dpFlat &&
    cachedDp.m === m &&
    cachedDp.n === n &&
    cachedDp.punctMode === punctMode &&
    cachedDp.isStenoExam === isStenoExam &&
    cachedDp.refText === refText &&
    cachedDp.userText === userText &&
    (Date.now() - cachedDp.ts) < 15000
  );
  const compDpRes = canReuseCachedDp
    ? cachedDp
    : computeStenoAlignmentDpFlat(refTokens, userTokens);
  const dpStride = compDpRes.stride;
  const dpFlat = compDpRes.dpFlat;
  const useFastFlatDp = Boolean(dpFlat);
  const dpGet = (ri, cj) => (dpFlat ? dpFlat[ri * dpStride + cj] : 0);

  const compOptimalReachedRefCount = compShouldExcludeUnreached
    ? (m > 0 ? findOptimalReachedRefCount(dpFlat, dpStride, m, n, compMinMasterTokensFloor) : 0)
    : m;
  let i = compShouldExcludeUnreached ? compOptimalReachedRefCount : m;
  let j = n;
  let annotatedUserHtml = [];
  let annotatedRefHtml = [];

  let computedSpellingErrors = 0;
  let computedWrongWords = 0;
  let computedVerbFormErrors = 0;
  let computedSingularPluralErrors = 0;
  let computedWordsLeft = 0;
  let computedExtraWords = 0;
  let computedCapitalErrors = 0;
  let computedPunctuationErrors = { extra: 0, left: 0, wrong: 0 };
  let skippedLowerMistakesCount = 0;

  const deductWrong = rules.deductWrong ?? 1.0;
  const deductOmission = rules.deductOmission ?? 1.0;
  const deductVerbForm = rules.deductVerbForm ?? 0.5;
  const deductSingularPlural = rules.deductSingularPlural ?? 0.5;
  const deductExtraWord = rules.deductExtraWord ?? 0.5;
  const deductParaNotChanged = rules.deductParaNotChanged ?? 1.0;
  const deductCapital = rules.deductCapital ?? 0.25;
  const deductPunctuation = rules.deductPunctuation ?? 0.5;

  const selectHighestMistakeForComparison = (candidates) => {
    if (!candidates || candidates.length === 0) return null;
    candidates.sort((a, b) => b.deduct - a.deduct);
    if (candidates.length > 1) {
      skippedLowerMistakesCount += (candidates.length - 1);
    }
    return {
      highest: candidates[0],
      skipped: candidates.slice(1)
    };
  };

  const sectionWiseMistakeDetails = {
    spellingErrors: [],
    wrongWords: [],
    verbErrors: [],
    singularPlural: [],
    omittedWords: [],
    extraWords: [],
    capitalErrors: [],
    punctErrors: [],
    multiMistakeWords: [],
    correctWords: []
  };
  const formatPunctSubLabel = (subType) => (
    subType === 'left' ? 'Punct Left' : (subType === 'extra' ? 'Punct Extra' : 'Punct Wrong')
  );
  const recordSecondarySkippedMistakes = (posVal, userWordRaw, refWordRaw, pickedObj) => {
    if (!pickedObj || !Array.isArray(pickedObj.skipped) || pickedObj.skipped.length === 0) return;
    sectionWiseMistakeDetails.multiMistakeWords.push({
      pos: posVal,
      userWord: userWordRaw,
      refWord: refWordRaw,
      countedLabel: pickedObj.highest.label,
      skippedLabels: pickedObj.skipped.map(s => s.label),
      deduct: pickedObj.highest.deduct
    });
    pickedObj.skipped.forEach((sk) => {
      if (sk.type === 'punct') {
        sectionWiseMistakeDetails.punctErrors.push({
          pos: posVal,
          userWord: userWordRaw,
          refWord: refWordRaw,
          subType: sk.subType || 'wrong',
          deduct: 0,
          isSecondaryOnly: true,
          countedInstead: pickedObj.highest.label
        });
      }
    });
  };
  const escCompHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const escCompJs = (val) => String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  let fastMatchedCount = 0;
  let compSeenAnyUserToken = false;
  let compReachedRefTokenCount = compShouldExcludeUnreached ? compOptimalReachedRefCount : refTokens.length;

  while (i > 0 || j > 0) {
    const rTok = i > 0 ? refTokens[i - 1] : null;
    const uTok = j > 0 ? userTokens[j - 1] : null;
    const isVerbMatch = rTok && uTok && (
      isVerbFormPair(rTok.word, uTok.word) ||
      (rTok.verbRoot && uTok.verbRoot && (
        rTok.verbRoot === uTok.verbRoot ||
        rTok.verbRoot + 'e' === uTok.verbRoot ||
        uTok.verbRoot + 'e' === rTok.verbRoot
      ))
    );
    const isVerbPairComp = rTok && uTok && rTok.word !== uTok.word && isVerbFormPair(rTok.word, uTok.word);
    const isSingPlur = rTok && uTok && !isVerbPairComp && isCompSingularPluralPair(rTok.word, uTok.word, rTok.stem, uTok.stem);

    if (i > 0 && j > 0 && (rTok.word === uTok.word || (!rTok.isStandalonePunct && !uTok.isStandalonePunct && (isSingPlur || rTok.stem === uTok.stem || isVerbMatch)))) {
      compSeenAnyUserToken = true;
      fastMatchedCount++;
      const refT = rTok;
      const userT = uTok;
      const safeRefRaw = escCompHtml(refT.raw);
      const safeUserRaw = escCompHtml(userT.raw);
      const safeRefClean = escCompHtml(refT.cleanRaw);
      const isWordDiff = !refT.isStandalonePunct && !userT.isStandalonePunct && (refT.word !== userT.word);
      const isEquivMatchComp = Boolean(refT.isStenoEquivNormalized || userT.isStenoEquivNormalized);
      const isCapErr = !isEquivMatchComp && !refT.isStandalonePunct && !userT.isStandalonePunct && (
        (refT.cleanRaw.toLowerCase() === userT.cleanRaw.toLowerCase() && refT.cleanRaw !== userT.cleanRaw) ||
        (isWordDiff && refT.cleanRaw[0] && userT.cleanRaw[0] && (refT.cleanRaw[0] === refT.cleanRaw[0].toUpperCase()) !== (userT.cleanRaw[0] === userT.cleanRaw[0].toUpperCase()))
      );
      const isPunctDiff = (refT.punct !== userT.punct);

      const candidates = [];
      if (isWordDiff) {
        if (isVerbPairComp) {
          candidates.push({ type: 'verb', label: `Verb Form (-${deductVerbForm})`, deduct: deductVerbForm });
        } else if (isSingPlur) {
          candidates.push({ type: 'singular_plural', label: `Singular/Plural (-${deductSingularPlural})`, deduct: deductSingularPlural });
        } else {
          candidates.push({ type: 'verb', label: `Verb Form (-${deductVerbForm})`, deduct: deductVerbForm });
        }
      }
      if (isCapErr) {
        candidates.push({ type: 'capital', label: `Capital Error (-${deductCapital})`, deduct: deductCapital });
      }
      if (isPunctDiff) {
        const pSub = !refT.punct && userT.punct ? 'extra' : (refT.punct && !userT.punct ? 'left' : 'wrong');
        candidates.push({ type: 'punct', subType: pSub, label: `${formatPunctSubLabel(pSub)} (-${deductPunctuation})`, deduct: deductPunctuation });
      }

      const picked = selectHighestMistakeForComparison(candidates);
      const clickWordAttr = isStrictAudioComparison
        ? `onclick="seekPostDictationReviewWord(${i - 1}, ${refTokens.length}, '${escCompJs(refT.cleanRaw)}')" style="cursor: pointer;`
        : `style="`;
      if (!picked) {
        sectionWiseMistakeDetails.correctWords.push({ pos: i, userWord: userT.raw, refWord: refT.raw });
        annotatedUserHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;">${safeUserRaw}</span>`);
      } else {
        const chosen = picked.highest;
        recordSecondarySkippedMistakes(i, userT.raw, refT.raw, picked);
        const skippedNote = picked.skipped.length > 0
          ? ` | Also detected (not double-counted): ${picked.skipped.map(s => s.label).join(', ')}`
          : '';
        const dualInlineTag = picked.skipped.length > 0
          ? ` • ✅ Counted: ${escCompHtml(chosen.label)} | 🚫 Not Counted (0): ${escCompHtml(picked.skipped.map(s => s.label.replace(/\s*\([^)]*\)$/, '')).join(' + '))}`
          : '';
        if (chosen.type === 'singular_plural') {
          computedSingularPluralErrors++;
          sectionWiseMistakeDetails.singularPlural.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductSingularPlural, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
          annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(14, 165, 233, 0.22); color: #0369a1; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Singular/Plural Error: Expected '${safeRefClean}' (-${deductSingularPlural})${escCompHtml(skippedNote)}">${safeUserRaw} <small>(Singular/Plural: ${safeRefClean}${dualInlineTag})</small></span>`);
        } else if (chosen.type === 'verb') {
          computedVerbFormErrors++;
          sectionWiseMistakeDetails.verbErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductVerbForm, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
          annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(236, 72, 153, 0.22); color: #be185d; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Verb Form Error: Expected '${safeRefClean}' (-${deductVerbForm})${escCompHtml(skippedNote)}">${safeUserRaw} <small>(Verb Form: ${safeRefClean}${dualInlineTag})</small></span>`);
        } else if (chosen.type === 'capital') {
          computedCapitalErrors++;
          sectionWiseMistakeDetails.capitalErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductCapital, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
          annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(245, 158, 11, 0.25); color: #b45309; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Capitalization Error: Expected '${safeRefClean}' (-${deductCapital})${escCompHtml(skippedNote)}">${safeUserRaw} <small>(Cap Rule: ${safeRefClean}${dualInlineTag})</small></span>`);
        } else if (chosen.type === 'punct') {
          if (chosen.subType === 'extra') computedPunctuationErrors.extra++;
          else if (chosen.subType === 'left') computedPunctuationErrors.left++;
          else computedPunctuationErrors.wrong++;
          const pTag = formatPunctSubLabel(chosen.subType);
          sectionWiseMistakeDetails.punctErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, subType: chosen.subType, deduct: deductPunctuation, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
          annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(6, 182, 212, 0.2); color: var(--accent); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="${pTag}: Expected '${safeRefRaw}' (-${deductPunctuation})${escCompHtml(skippedNote)}">${safeUserRaw} <small>(${pTag}: ${safeRefRaw}${dualInlineTag})</small></span>`);
        }
      }

      annotatedRefHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;">${safeRefRaw}</span>`);
      i--;
      j--;
    } else if (i > 0 && j > 0 && (!useFastFlatDp || dpGet(i, j) === dpGet(i - 1, j - 1))) {
      compSeenAnyUserToken = true;
      const refT = refTokens[i - 1];
      const userT = userTokens[j - 1];
      const safeRefRaw = escCompHtml(refT.raw);
      const safeUserRaw = escCompHtml(userT.raw);
      const clickWordAttr = isStrictAudioComparison
        ? `onclick="seekPostDictationReviewWord(${i - 1}, ${refTokens.length}, '${escCompJs(refT.cleanRaw)}')" style="cursor: pointer;`
        : `style="`;
      const isBothStandalonePunct = refT.isStandalonePunct && userT.isStandalonePunct;
      const isSpellingSub = !isBothStandalonePunct && isSpellingMistake(refT.cleanRaw || refT.raw, userT.cleanRaw || userT.raw);
      const candidates = isBothStandalonePunct
        ? [{ type: 'punct', subType: 'wrong', label: `Punct Wrong (-${deductPunctuation})`, deduct: deductPunctuation }]
        : (isSpellingSub
            ? [{ type: 'spelling', label: `Spelling Error (-${deductWrong})`, deduct: deductWrong }]
            : [{ type: 'wrong', label: `Wrong Word [Extra Rule] (-${deductExtraWord})`, deduct: deductExtraWord }]);
      if (!isBothStandalonePunct && refT.punct !== userT.punct) {
        const pSub = !refT.punct && userT.punct ? 'extra' : (refT.punct && !userT.punct ? 'left' : 'wrong');
        candidates.push({ type: 'punct', subType: pSub, label: `${formatPunctSubLabel(pSub)} (-${deductPunctuation})`, deduct: deductPunctuation });
      }
      const picked = selectHighestMistakeForComparison(candidates);
      recordSecondarySkippedMistakes(i, userT.raw, refT.raw, picked);
      const skippedNote = picked.skipped.length > 0 ? ` | Also detected (not double-counted): ${picked.skipped.map(s => s.label).join(', ')}` : '';
      const dualInlineTag = picked.skipped.length > 0
        ? ` <small style="font-weight:700;">(✅ Counted: ${escCompHtml(picked.highest.label)} | 🚫 Not Counted (0): ${escCompHtml(picked.skipped.map(s => s.label.replace(/\s*\([^)]*\)$/, '')).join(' + '))})</small>`
        : '';
      if (picked.highest.type === 'punct') {
        const pSub = picked.highest.subType || 'wrong';
        if (pSub === 'left') computedPunctuationErrors.left++;
        else if (pSub === 'extra') computedPunctuationErrors.extra++;
        else computedPunctuationErrors.wrong++;
        const pTag = formatPunctSubLabel(pSub);
        sectionWiseMistakeDetails.punctErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, subType: pSub, deduct: deductPunctuation, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(6, 182, 212, 0.22); color: var(--accent); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="${pTag} (-${deductPunctuation})${escCompHtml(skippedNote)}"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(${pTag})</small>${dualInlineTag}</span>`);
      } else if (picked.highest.type === 'spelling') {
        computedSpellingErrors++;
        sectionWiseMistakeDetails.spellingErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductWrong, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(239, 68, 68, 0.22); color: var(--danger); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Spelling Mistake (-${deductWrong})${escCompHtml(skippedNote)}"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(Spelling)</small>${dualInlineTag}</span>`);
      } else {
        computedWrongWords++;
        const alsoStr = picked.skipped.map(s => s.label).join(', ');
        sectionWiseMistakeDetails.wrongWords.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductExtraWord, entryKind: 'wrong_word', alsoDetected: alsoStr });
        sectionWiseMistakeDetails.extraWords.push({ pos: i, userWord: userT.raw, refWord: `${refT.raw} (Wrong → Extra Rule)`, deduct: deductExtraWord, entryKind: 'wrong_word', isWrongFollowsExtra: true, alsoDetected: alsoStr });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(139, 92, 246, 0.22); color: #7c3aed; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Wrong Word — Follows Extra Word Rule (-${deductExtraWord})${escCompHtml(skippedNote)}"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(Wrong → Extra Rule)</small>${dualInlineTag}</span>`);
      }
      annotatedRefHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;">${safeRefRaw}</span>`);
      i--;
      j--;
    } else if (j > 0 && (i === 0 || (useFastFlatDp && dpGet(i, j - 1) >= dpGet(i - 1, j)))) {
      compSeenAnyUserToken = true;
      const uTokCur = userTokens[j - 1];
      const extraRaw = escCompHtml(uTokCur.raw);
      const extraCleanJs = escCompJs(uTokCur.cleanRaw);
      const clickWordAttr = isStrictAudioComparison
        ? `onclick="seekPostDictationReviewWord(${Math.max(0, i - 1)}, ${refTokens.length}, '${extraCleanJs}')" style="cursor: pointer;`
        : `style="`;
      if (uTokCur.isStandalonePunct) {
        computedPunctuationErrors.extra++;
        sectionWiseMistakeDetails.punctErrors.push({ pos: j, userWord: uTokCur.raw, refWord: '(Extra Punctuation)', subType: 'extra', deduct: deductPunctuation });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(6, 182, 212, 0.22); color: var(--accent); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Extra Punctuation / Symbol (-${deductPunctuation})"><s>${extraRaw}</s> <small>(Punct Extra)</small></span>`);
      } else {
        const candidates = [{ type: 'extra', label: `Extra Word (-${deductExtraWord})`, deduct: deductExtraWord }];
        if (uTokCur.punct) {
          candidates.push({ type: 'punct', subType: 'extra', label: `Punct Extra (-${deductPunctuation})`, deduct: deductPunctuation });
        }
        const picked = selectHighestMistakeForComparison(candidates);
        recordSecondarySkippedMistakes(j, uTokCur.raw, '(Extra Word Added)', picked);
        const dualInlineTag = picked.skipped.length > 0
          ? ` • ✅ Counted: ${escCompHtml(picked.highest.label)} | 🚫 Not Counted (0): ${escCompHtml(picked.skipped.map(s => s.label.replace(/\s*\([^)]*\)$/, '')).join(' + '))}`
          : '';
        if (picked.highest.type === 'punct') {
          computedPunctuationErrors.extra++;
          sectionWiseMistakeDetails.punctErrors.push({ pos: j, userWord: uTokCur.raw, refWord: '(Extra Punctuation)', subType: 'extra', deduct: deductPunctuation, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        } else {
          computedExtraWords++;
          sectionWiseMistakeDetails.extraWords.push({ pos: j, userWord: uTokCur.raw, refWord: '(Extra Word Added)', deduct: deductExtraWord, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        }
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(139, 92, 246, 0.22); color: #7c3aed; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Extra Typed Word${picked.skipped.length ? ' | Also: ' + escCompHtml(picked.skipped.map(s => s.label).join(', ')) : ''}"><s>${extraRaw}</s> <small>(Extra${dualInlineTag})</small></span>`);
      }
      j--;
    } else if (i > 0 && (j === 0 || (useFastFlatDp && dpGet(i, j - 1) < dpGet(i - 1, j)))) {
      if (compShouldExcludeUnreached && !compSeenAnyUserToken && i > compMinMasterTokensFloor) {
        compReachedRefTokenCount = i - 1;
        i--;
        continue;
      }
      const rTokCur = refTokens[i - 1];
      const leftRaw = escCompHtml(rTokCur.raw);
      const leftCleanJs = escCompJs(rTokCur.cleanRaw);
      const clickWordAttr = isStrictAudioComparison
        ? `onclick="seekPostDictationReviewWord(${i - 1}, ${refTokens.length}, '${leftCleanJs}')" style="cursor: pointer;`
        : `style="`;
      if (rTokCur.isStandalonePunct) {
        computedPunctuationErrors.left++;
        sectionWiseMistakeDetails.punctErrors.push({ pos: i, userWord: '(Omitted Punct)', refWord: rTokCur.raw, subType: 'left', deduct: deductPunctuation });
        annotatedRefHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;" title="Punctuation / Symbol">${leftRaw}</span>`);
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(6, 182, 212, 0.22); color: var(--accent); padding: 2px 4px; border-radius: 4px; font-weight: bold; margin: 0 2px;" title="Punctuation Left / Omitted (-${deductPunctuation})">(Punct Left) <s>${leftRaw}</s></span>`);
      } else {
        const candidates = [{ type: 'left', label: `Word Left (-${deductOmission})`, deduct: deductOmission }];
        if (rTokCur.punct) {
          candidates.push({ type: 'punct', subType: 'left', label: `Punct Left (-${deductPunctuation})`, deduct: deductPunctuation });
        }
        const picked = selectHighestMistakeForComparison(candidates);
        recordSecondarySkippedMistakes(i, '(Omitted / Not Typed)', rTokCur.raw, picked);
        const dualInlineTag = picked.skipped.length > 0
          ? ` <small style="font-weight:700;">(✅ Counted: ${escCompHtml(picked.highest.label)} | 🚫 Not Counted (0): ${escCompHtml(picked.skipped.map(s => s.label.replace(/\s*\([^)]*\)$/, '')).join(' + '))})</small>`
          : '';
        if (picked.highest.type === 'punct') {
          computedPunctuationErrors.left++;
          sectionWiseMistakeDetails.punctErrors.push({ pos: i, userWord: '(Omitted Punct)', refWord: rTokCur.raw, subType: 'left', deduct: deductPunctuation, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        } else {
          computedWordsLeft++;
          sectionWiseMistakeDetails.omittedWords.push({ pos: i, userWord: '(Omitted / Not Typed)', refWord: rTokCur.raw, deduct: deductOmission, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        }
        annotatedRefHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;">${leftRaw}</span>`);
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(234, 88, 12, 0.18); color: #9a3412; padding: 2px 4px; border-radius: 4px; font-weight: bold; margin: 0 2px;" title="Word Left / Omission${picked.skipped.length ? ' | Also: ' + escCompHtml(picked.skipped.map(s => s.label).join(', ')) : ''}">(Left) <s>${leftRaw}</s>${dualInlineTag}</span>`);
      }
      i--;
    } else {
      compSeenAnyUserToken = true;
      const refT = refTokens[i - 1];
      const userT = userTokens[j - 1];
      const safeRefRaw = escCompHtml(refT.raw);
      const safeUserRaw = escCompHtml(userT.raw);
      const clickWordAttr = isStrictAudioComparison
        ? `onclick="seekPostDictationReviewWord(${i - 1}, ${refTokens.length}, '${escCompJs(refT.cleanRaw)}')" style="cursor: pointer;`
        : `style="`;
      const isBothStandalonePunct = refT.isStandalonePunct && userT.isStandalonePunct;
      const isSpellingSub = !isBothStandalonePunct && isSpellingMistake(refT.cleanRaw || refT.raw, userT.cleanRaw || userT.raw);
      const candidates = isBothStandalonePunct
        ? [{ type: 'punct', subType: 'wrong', label: `Punct Wrong (-${deductPunctuation})`, deduct: deductPunctuation }]
        : (isSpellingSub
            ? [{ type: 'spelling', label: `Spelling Error (-${deductWrong})`, deduct: deductWrong }]
            : [{ type: 'wrong', label: `Wrong Word [Extra Rule] (-${deductExtraWord})`, deduct: deductExtraWord }]);
      if (!isBothStandalonePunct && refT.punct !== userT.punct) {
        const pSub = !refT.punct && userT.punct ? 'extra' : (refT.punct && !userT.punct ? 'left' : 'wrong');
        candidates.push({ type: 'punct', subType: pSub, label: `${formatPunctSubLabel(pSub)} (-${deductPunctuation})`, deduct: deductPunctuation });
      }
      const picked = selectHighestMistakeForComparison(candidates);
      recordSecondarySkippedMistakes(i, userT.raw, refT.raw, picked);
      const dualInlineTag = picked.skipped.length > 0
        ? ` <small style="font-weight:700;">(✅ Counted: ${escCompHtml(picked.highest.label)} | 🚫 Not Counted (0): ${escCompHtml(picked.skipped.map(s => s.label.replace(/\s*\([^)]*\)$/, '')).join(' + '))})</small>`
        : '';
      if (picked.highest.type === 'punct') {
        const pSub = picked.highest.subType || 'wrong';
        if (pSub === 'left') computedPunctuationErrors.left++;
        else if (pSub === 'extra') computedPunctuationErrors.extra++;
        else computedPunctuationErrors.wrong++;
        const pTag = formatPunctSubLabel(pSub);
        sectionWiseMistakeDetails.punctErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, subType: pSub, deduct: deductPunctuation, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(6, 182, 212, 0.22); color: var(--accent); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="${pTag} (-${deductPunctuation})"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(${pTag})</small>${dualInlineTag}</span>`);
      } else if (picked.highest.type === 'spelling') {
        computedSpellingErrors++;
        sectionWiseMistakeDetails.spellingErrors.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductWrong, alsoDetected: picked.skipped.map(s => s.label).join(', ') });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(239, 68, 68, 0.22); color: var(--danger); padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Spelling Mistake${picked.skipped.length ? ' | Also: ' + escCompHtml(picked.skipped.map(s => s.label).join(', ')) : ''}"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(Spelling)</small>${dualInlineTag}</span>`);
      } else {
        computedWrongWords++;
        const alsoStr = picked.skipped.map(s => s.label).join(', ');
        sectionWiseMistakeDetails.wrongWords.push({ pos: i, userWord: userT.raw, refWord: refT.raw, deduct: deductExtraWord, entryKind: 'wrong_word', alsoDetected: alsoStr });
        sectionWiseMistakeDetails.extraWords.push({ pos: i, userWord: userT.raw, refWord: `${refT.raw} (Wrong → Extra Rule)`, deduct: deductExtraWord, entryKind: 'wrong_word', isWrongFollowsExtra: true, alsoDetected: alsoStr });
        annotatedUserHtml.push(`<span ${clickWordAttr} background: rgba(139, 92, 246, 0.22); color: #7c3aed; padding: 2px 4px; border-radius: 4px; margin: 0 2px;" title="Wrong Word — Follows Extra Word Rule (-${deductExtraWord})${picked.skipped.length ? ' | Also: ' + escCompHtml(alsoStr) : ''}"><s>${safeUserRaw}</s> <strong style="color:var(--success);">[${safeRefRaw}]</strong> <small>(Wrong → Extra Rule)</small>${dualInlineTag}</span>`);
      }
      annotatedRefHtml.push(`<span ${clickWordAttr} color: inherit; margin: 0 2px;">${safeRefRaw}</span>`);
      i--;
      j--;
    }
  }

  annotatedUserHtml.reverse();
  annotatedRefHtml.reverse();
  const compEffectiveReached = Math.max(1, Math.max(compMinMasterTokensFloor, compReachedRefTokenCount));
  const compUnreachedCount = compShouldExcludeUnreached ? Math.max(0, fullRefTokens.length - compEffectiveReached) : 0;
  let effectiveTotalStrokesMaterial = totalStrokesMaterial;
  if (compShouldExcludeUnreached && compUnreachedCount > 0) {
    const reachedRefSlice = fullRefTokens.slice(0, compEffectiveReached);
    const reachedRefTextStr = reachedRefSlice.map((t) => t.raw).join(' ');
    effectiveTotalStrokesMaterial = reachedRefTextStr.length;
    totalWordsMaterial = is5StrokeRule
      ? Math.max(1, Math.round(effectiveTotalStrokesMaterial / 5))
      : reachedRefSlice.length;
    const excludeReasonLabel = compMinMasterTokensFloor > 0
      ? `Master passage cut off here (${compUnreachedCount} unreached words excluded beyond last reached word; Min Floor: ${compPolicy.adminMinLimit})`
      : `Master passage cut off here (${compUnreachedCount} unreached words excluded — Up to Last Reached Rule)`;
    annotatedRefHtml.push(`<span style="display:inline-block; margin: 0 6px; padding: 1px 7px; border-radius: 6px; background: rgba(100,116,139,0.14); color: var(--text-muted); font-size: 11px; font-weight: 800;">${excludeReasonLabel}</span>`);
  }
  Object.keys(sectionWiseMistakeDetails).forEach((k) => {
    if (Array.isArray(sectionWiseMistakeDetails[k])) sectionWiseMistakeDetails[k].reverse();
  });

  const hasBothTexts = refTokens.length > 0 && userTokens.length > 0;
  const lcsScoreVal = useFastFlatDp ? dpGet(compShouldExcludeUnreached ? compEffectiveReached : m, n) : fastMatchedCount;
  const savedCorrectWords = pickSheetNum(historyItem.CorrectWords, historyItem.correctWords);
  const matchingWords = savedCorrectWords !== null
    ? savedCorrectWords
    : (hasBothTexts ? Math.max(0, lcsScoreVal - computedVerbFormErrors - computedSingularPluralErrors) : 0);

  if (body) {
    const accuracy = pickSheetNum(historyItem.AccuracyPercentage, historyItem.accuracyPercentage, historyItem.Accuracy, historyItem.accuracy) ?? 0;
    const totalMarksVal = pickSheetNum(historyItem.TotalMarks, historyItem.totalMarks, rules.totalMarks) ?? 100;
    const savedMarks = pickSheetNum(historyItem.MarksObtained, historyItem.marksObtained);
    const marksObtainedVal = savedMarks !== null ? savedMarks : '-';
    const passingCutoffPct = rules.passingAccuracy ?? rules.passingMarks ?? 85;
    const passingCutoffMarks = rules.passingMarks ?? passingCutoffPct;
    
    const totalBackspaces = pickSheetNum(historyItem.TotalBackspace, historyItem.totalBackspace, historyItem.Backspaces) ?? 0;
    const hasSavedSplit = historyItem.SpellingError !== undefined || historyItem.spellingError !== undefined;
    const spellingWordsCount = hasBothTexts
      ? computedSpellingErrors
      : (hasSavedSplit
          ? (pickSheetNum(historyItem.SpellingError, historyItem.spellingError) ?? 0)
          : (pickSheetNum(historyItem.WrongTyped, historyItem.wrongTyped, historyItem.WrongWords, historyItem.wrongWords) ?? computedSpellingErrors));
    const wrongWordsCount = hasBothTexts
      ? computedWrongWords
      : (hasSavedSplit
          ? (pickSheetNum(historyItem.WrongTyped, historyItem.wrongTyped, historyItem.WrongWords, historyItem.wrongWords) ?? 0)
          : 0);
    const verbFormCount = hasBothTexts ? computedVerbFormErrors : (pickSheetNum(historyItem.VerbFormError, historyItem.verbFormError, historyItem.VerbErrors) ?? computedVerbFormErrors);
    const singularPluralCount = hasBothTexts ? computedSingularPluralErrors : (pickSheetNum(historyItem.SingularPluralError, historyItem.singularPluralError) ?? computedSingularPluralErrors);
    const wordsLeftCount = hasBothTexts ? computedWordsLeft : (pickSheetNum(historyItem.WordLeft, historyItem.wordLeft, historyItem.WordsLeft, historyItem.OmittedWords) ?? computedWordsLeft);
    const extraWordsCount = hasBothTexts ? computedExtraWords : (pickSheetNum(historyItem.ExtraTyped, historyItem.extraTyped, historyItem.ExtraWords) ?? computedExtraWords);
    const paraNotChangedCount = pickSheetNum(historyItem.ParaNotChanged, historyItem.paraNotChanged) ?? 0;
    const capitalErrorCount = hasBothTexts ? computedCapitalErrors : (pickSheetNum(historyItem.CapitalError, historyItem.capitalError, historyItem.CapitalErrors) ?? computedCapitalErrors);
    
    const computedPunctTotal = computedPunctuationErrors.extra + computedPunctuationErrors.left + computedPunctuationErrors.wrong;
    const totalPunctErrorCount = hasBothTexts ? computedPunctTotal : (pickSheetNum(historyItem.PunctuationLeft, historyItem.punctuationLeft, historyItem.PunctuationError, historyItem.PunctuationErrors) ?? computedPunctTotal);

    const spellingDeduction = (spellingWordsCount * deductWrong).toFixed(2);
    const wrongDeduction = (wrongWordsCount * deductExtraWord).toFixed(2);
    const verbFormDeduction = (verbFormCount * deductVerbForm).toFixed(2);
    const singularPluralDeduction = (singularPluralCount * deductSingularPlural).toFixed(2);
    const wordLeftDeduction = (wordsLeftCount * deductOmission).toFixed(2);
    const extraDeduction = (extraWordsCount * deductExtraWord).toFixed(2);
    const paraDeduction = (paraNotChangedCount * deductParaNotChanged).toFixed(2);
    const capitalDeduction = (capitalErrorCount * deductCapital).toFixed(2);
    const punctuationDeduction = (totalPunctErrorCount * deductPunctuation).toFixed(2);
    const compMistakeTotals = computeRuleMistakeTotals(
      {
        spelling: spellingWordsCount,
        wrong: wrongWordsCount,
        omission: wordsLeftCount,
        extra: extraWordsCount,
        verbForm: verbFormCount,
        singularPlural: singularPluralCount,
        capital: capitalErrorCount,
        para: paraNotChangedCount,
        punct: totalPunctErrorCount
      },
      {
        deductWrong,
        deductOmission,
        deductExtraWord,
        deductVerbForm,
        deductSingularPlural,
        deductCapital,
        deductParaNotChanged,
        deductPunctuation
      }
    );
    const fullMistakesVal = hasBothTexts
      ? compMistakeTotals.fullMistakes
      : (pickSheetNum(historyItem.FullMistakes, historyItem.fullMistakes) ?? compMistakeTotals.fullMistakes);
    const halfMistakesVal = hasBothTexts
      ? compMistakeTotals.halfMistakes
      : (pickSheetNum(historyItem.HalfMistakes, historyItem.halfMistakes) ?? compMistakeTotals.halfMistakes);
    const totalWeightedMistakesVal = hasBothTexts
      ? compMistakeTotals.totalWeightedMistakes
      : (pickSheetNum(historyItem.totalWeightedMistakes, historyItem.TotalWeightedMistakes, historyItem.TotalMistakes, historyItem.totalMistakes, historyItem.TotalErrorCount, historyItem.totalErrorCount) ?? compMistakeTotals.totalWeightedMistakes);
    const totalPointsDeducted = Number(totalWeightedMistakesVal).toFixed(2);
    const correctStrokesUser = Math.max(0, Math.round(totalStrokesUser * (parseFloat(accuracy) / 100)));

    // 👉 Requirement #5: Ensure Exam Rule Name and Exercise / Passage Name are always distinct & match the evaluated rule
    const explicitRuleTitle = cleanTextField(
      historyItem.ruleName || historyItem.RuleName ||
      (rules && rules.examDisplayName) ||
      historyItem.examRule || historyItem.ExamRule
    );
    let displayExamTitle = explicitRuleTitle || examNameVal;
    let passageTitle = cleanTextField(historyItem.PassageTitle || historyItem.passageTitle || historyItem.Title);
    const genericPassageNames = new Set(['', '-', 'typing passage', 'master practice passage', 'custom rule practice passage']);
    if (genericPassageNames.has(passageTitle.toLowerCase()) || passageTitle === displayExamTitle) {
      if (matchedMaterialForReview && matchedMaterialForReview.Title) {
        passageTitle = String(matchedMaterialForReview.Title).trim();
      } else if (examNameVal.includes('[')) {
        const bracketMatch = examNameVal.match(/\[(.*?)\]/);
        const extractedRule = explicitRuleTitle || (bracketMatch ? bracketMatch[1] : (rules.examDisplayName || 'Standard Evaluation Rule'));
        const extractedPassage = examNameVal.replace(/\[.*?\]/g, '').replace(/^(Audio Dictation|Pitman Test|Pitman|Typing Test|Learning Exercise):\s*/i, '').trim();
        displayExamTitle = extractedRule;
        passageTitle = extractedPassage || 'Master Practice Passage';
      } else if (examNameVal.includes(' - ')) {
        const parts = examNameVal.split(' - ');
        displayExamTitle = explicitRuleTitle || parts[0].trim();
        passageTitle = parts.slice(1).join(' - ').trim();
      } else if (explicitRuleTitle && explicitRuleTitle !== examNameVal) {
        passageTitle = examNameVal.replace(/^(Audio Dictation|Pitman Test|Pitman|Typing Test|Learning Exercise):\s*/i, '').trim() || examNameVal;
        displayExamTitle = explicitRuleTitle;
      } else {
        const strippedFromExam = examNameVal.replace(/^(Audio Dictation|Pitman Test|Pitman|Typing Test|Learning Exercise):\s*/i, '').trim();
        passageTitle = strippedFromExam || `${displayExamTitle} — Master Passage`;
      }
    }
    if (titleEl) {
      titleEl.innerText = `Detailed Scorecard : ${displayExamTitle}${passageTitle && passageTitle !== displayExamTitle ? ' — ' + passageTitle : ''} (${dateVal || '-'})`;
    }

    const timeDuration = formatCleanDurationLabel(extractPureDurationLabel(historyItem.TimeDuration || historyItem.timeDuration || (rules.timeLimit ? `${rules.timeLimit} Mins` : '10 Mins')), 10);
    const timeTaken = formatCleanDurationLabel(extractPureDurationLabel(historyItem.TimeTaken || historyItem.timeTaken || historyItem.TimeUsed || historyItem.timeUsed || '-'), 0);
    const submittedTimeStr = formatSingleSubmissionDateTime(
      historyItem.TypingDate || historyItem.typingDate || historyItem.Date || historyItem.date || dateVal,
      historyItem.submissionTime || historyItem.SubmissionTime || historyItem.TimeUsed || historyItem.timeUsed,
      historyItem.Timestamp || historyItem.timestamp
    );
    const grossAdmin = pickSheetNum(historyItem.GrossSpeed, historyItem.grossSpeed) ?? 0;
    const netAdmin = pickSheetNum(historyItem.NetSpeed, historyItem.netSpeed) ?? 0;
    const parseDurationMinutes = (raw) => {
      const s = String(raw || '').trim().toLowerCase();
      if (!s || s === '-') return 0;
      const mmss = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
      if (mmss) {
        if (mmss[3] !== undefined) return Number(mmss[1]) * 60 + Number(mmss[2]) + Number(mmss[3]) / 60;
        return Number(mmss[1]) + Number(mmss[2]) / 60;
      }
      const mMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins)/);
      const sMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs)/);
      if (mMatch || sMatch) return (mMatch ? Number(mMatch[1]) : 0) + (sMatch ? Number(sMatch[1]) / 60 : 0);
      const plain = parseFloat(s);
      return isFinite(plain) && plain > 0 ? plain : 0;
    };
    const userMins = parseDurationMinutes(timeTaken);
    const derivedUserGross = (userMins > 0 && totalWordsUser > 0) ? Math.round((totalWordsUser / userMins) * 10) / 10 : grossAdmin;
    const derivedUserNet = (userMins > 0 && totalWordsUser > 0) ? Math.max(0, Math.round((derivedUserGross * (parseFloat(accuracy) / 100)) * 10) / 10) : netAdmin;
    const grossUserTime = pickSheetNum(historyItem.userTimeGrossSpeed, historyItem.GrossSpeedUserTime, historyItem.grossSpeedUserTime) ?? derivedUserGross;
    const netUserTime = pickSheetNum(historyItem.userTimeNetSpeed, historyItem.NetSpeedUserTime, historyItem.netSpeedUserTime) ?? derivedUserNet;
    
    const errorRelaxed = historyItem.ErrorRelaxed || historyItem.errorRelaxed || `${rules.ignoreErrorPct !== undefined ? rules.ignoreErrorPct : 0}%`;
    const penaltyWord = historyItem.PenaltyWord || historyItem.penaltyWord || `${rules.penaltyValue !== undefined ? rules.penaltyValue : 1.0}`;
    const status = historyItem.Status || historyItem.status || 'FAILED';
    const bsModeNorm = String(rules.backspaceMode || (rules.disableBackspace ? 'off' : 'on')).toLowerCase();
    const resolvedBackspaceRuleLabel = bsModeNorm === 'off'
      ? 'Disabled'
      : (bsModeNorm === 'until_space'
        ? 'Until Spacebar'
        : (bsModeNorm === 'limited' ? `Limited (Max ${rules.backspaceLimit || rules.maxBackspaces || 15})` : 'Unlimited'));

    const scCandidateName = cleanTextField(
      historyItem.UserName || historyItem.userName || historyItem.StudentName || historyItem.studentName || historyItem.Name || historyItem.name
    ) || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Candidate');
    const scCandidateId = cleanTextField(
      historyItem.UserID || historyItem.userId || historyItem.StudentID || historyItem.studentId
    ) || (portalState.currentUser ? (portalState.currentUser.userId || 'RP-STD') : 'RP-STD');
    const scCandidateBatch = cleanTextField(
      historyItem.Batch || historyItem.batch || historyItem.TargetBatch
    ) || (portalState.currentUser ? (portalState.currentUser.batch || 'RP-Trail') : 'RP-Trail');

    const isPitmanUrlStr = (v) => Boolean(v && v !== '-' && (/^https?:\/\/|^data:image\/|^\/|^\./i.test(String(v).trim())));
    const compClassifiedCat = typeof window.classifyLeaderboardCategory === 'function'
      ? window.classifyLeaderboardCategory(historyItem)
      : '';
    const isPitmanComparison = !isStrictAudioComparison && Boolean(
      compClassifiedCat === 'pitman' ||
      String(historyItem.sourceType || historyItem.ExamCategory || historyItem.examCategory || historyItem.TabType || historyItem.tabType || '').toLowerCase().includes('pitman') ||
      String(displayExamTitle || '').toLowerCase().includes('pitman') ||
      (matchedMaterialForReview && String(matchedMaterialForReview.Type || '').toLowerCase() === 'pitman')
    );
    let resolvedPitmanImageUrl = '';
    if (isPitmanComparison) {
      const explicitPitImg = String(historyItem.pitmanImageUrl || historyItem.PitmanImageUrl || '').trim();
      if (isPitmanUrlStr(explicitPitImg) && explicitPitImg !== DEFAULT_LOGO_URL) {
        resolvedPitmanImageUrl = explicitPitImg;
      } else {
        let pitMat = (matchedMaterialForReview && String(matchedMaterialForReview.Type || '').toLowerCase() === 'pitman')
          ? matchedMaterialForReview
          : null;
        if (!pitMat && Array.isArray(portalState.materialsData)) {
          const cleanPitTitle = String(passageTitle || displayExamTitle || '')
            .replace(/^pitman\s*(?:test|shorthand)?\s*[:·\-–—]?\s*/i, '')
            .replace(/\s*\[[^\]]*\]\s*$/g, '')
            .trim()
            .toLowerCase();
          const recMatId = String(historyItem.MaterialID || historyItem.materialId || '').trim();
          pitMat = portalState.materialsData.find((m) => {
            if (!m || String(m.Type || '').toLowerCase() !== 'pitman') return false;
            if (recMatId && String(m.ID || '') === recMatId) return true;
            const mt = String(m.Title || '').trim().toLowerCase();
            return Boolean(cleanPitTitle && mt && (mt === cleanPitTitle || mt.includes(cleanPitTitle) || cleanPitTitle.includes(mt)));
          }) || null;
        }
        if (pitMat) {
          const cand = isPitmanUrlStr(pitMat.ThumbnailUrl)
            ? String(pitMat.ThumbnailUrl).trim()
            : (isPitmanUrlStr(pitMat.LogoUrl)
                ? String(pitMat.LogoUrl).trim()
                : (isPitmanUrlStr(pitMat.ContentOrUrl) ? String(pitMat.ContentOrUrl).trim() : ''));
          if (cand && cand !== DEFAULT_LOGO_URL) resolvedPitmanImageUrl = cand;
        }
      }
    }
    const _resolvePublicPitmanHttpsUrl = (rawImg) => {
      if (isStrictAudioComparison || !isPitmanComparison) return '';
      const s = String(rawImg || '').trim();
      if (!s || s === '-' || s === DEFAULT_LOGO_URL) return '';
      if (s.startsWith('data:image/')) return s;
      const driveId = typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(s) : '';
      if (driveId) return `https://lh3.googleusercontent.com/d/${driveId}=s1600`;
      if (s.startsWith('/api/media-proxy')) {
        try {
          const parsed = new URL(s, window.location.origin);
          const qDrive = parsed.searchParams.get('driveId') || '';
          if (qDrive) return `https://lh3.googleusercontent.com/d/${encodeURIComponent(qDrive)}=s1600`;
          const qUrl = parsed.searchParams.get('url') || '';
          if (/^https?:\/\//i.test(qUrl)) return qUrl;
        } catch (_uErr) {}
      }
      return /^https?:\/\//i.test(s) ? s : '';
    };
    const resolvedPitmanPublicUrl = isPitmanComparison ? _resolvePublicPitmanHttpsUrl(resolvedPitmanImageUrl) : '';
    const resolvedPitmanDisplaySrc = (isPitmanComparison && resolvedPitmanImageUrl) ? getUniversalUrl(resolvedPitmanImageUrl, 'image') : '';

    const topStats = computeTopMistakeAndAccuracySummary({
      matchingWords,
      totalWordsMaterial,
      spellingWordsCount,
      wrongWordsCount,
      wordsLeftCount,
      extraWordsCount,
      verbFormCount,
      singularPluralCount,
      capitalErrorCount,
      totalPunctErrorCount,
      sectionWiseMistakeDetails
    });
    const resolvedShorthandPadUrlForExport = isStrictAudioComparison
      ? (cleanTextField(historyItem.ShorthandPadUrl || historyItem.shorthandPadUrl || historyItem.padImageUrl || historyItem.PhotoUrl) ||
          (typeof window.findMatchingShorthandPadForHistoryItem === 'function'
            ? cleanTextField(window.findMatchingShorthandPadForHistoryItem(historyItem)?.imageUrl)
            : ''))
      : '';
    const resolvedPadTestKey = String(historyItem.HistoryID || historyItem.historyId || historyItem.ID || historyItem.id || `${historyItem.UserID || 'U'}_${historyItem.Date || historyItem.ExamName || 'T'}`);
    let resolvedPadLocalAnn = null;
    if (isStrictAudioComparison) {
      try {
        const annMap = JSON.parse(localStorage.getItem('rp_shorthand_pad_annotations_v1') || '{}');
        if (annMap && typeof annMap === 'object' && annMap[resolvedPadTestKey]) {
          resolvedPadLocalAnn = annMap[resolvedPadTestKey];
        }
      } catch (_paErr) {}
    }

    const staminaLookupKeys = [
      historyItem.attemptToken,
      historyItem.HistoryID,
      historyItem.historyId,
      historyItem.AttemptToken
    ].map((k) => String(k || '').trim()).filter(Boolean);
    let scStamina = null;
    for (const k of staminaLookupKeys) {
      if (_rpTypingStaminaByAttempt.has(k)) {
        scStamina = _rpTypingStaminaByAttempt.get(k);
        break;
      }
    }
    if (!scStamina && _rpLastTypingStamina && submittedTimeStr && _rpLastTypingStamina.submissionTime === submittedTimeStr) {
      scStamina = _rpLastTypingStamina;
    }
    const validScStamina = (scStamina && Array.isArray(scStamina.samples) && scStamina.samples.length >= 2) ? scStamina : null;

    window._lastCompleteUserTypedPassageText = userText || '';
    window._lastEvaluatedSheetExportData = {
      candidateName: scCandidateName,
      candidateId: scCandidateId,
      candidateBatch: scCandidateBatch,
      examNameVal: displayExamTitle,
      examCategory: isPitmanComparison ? 'pitman' : (isStrictAudioComparison ? 'audio' : String(historyItem.examCategory || historyItem.tabType || 'typing')),
      passageTitle,
      dateVal: dateVal || '-',
      timeDuration,
      timeTaken,
      submittedTimeStr,
      wordCountFormula: is5StrokeRule ? '5 Strokes = 1 Word' : '1 Space = 1 Word',
      errorRelaxed,
      penaltyWord,
      passingCutoffPct,
      passingCutoffMarks,
      accuracy,
      marksObtainedVal,
      totalMarksVal,
      totalPointsDeducted,
      fullMistakes: fullMistakesVal,
      halfMistakes: halfMistakesVal,
      totalWeightedMistakes: totalWeightedMistakesVal,
      rawMistakeCount: compMistakeTotals.rawMistakeCount,
      accurateWordsCount: topStats.accurateWordsCount,
      totalMasterWords: topStats.totalMasterWords,
      accurateWordsPct: topStats.accurateWordsPct,
      accurateWordsLabel: topStats.accurateWordsLabel,
      totalMistakeWordsCount: topStats.totalMistakeWordsCount,
      highestMistakeWordsCount: topStats.highestMistakeWordsCount,
      highestMistakeCategoryLabel: topStats.highestMistakeCategoryLabel,
      topRepeatedMistakeWords: topStats.topRepeatedMistakeWords,
      repeatedMistakeWordsList: topStats.repeatedMistakeWordsList,
      ruleName: displayExamTitle,
      status,
      grossAdmin,
      netAdmin,
      grossUserTime,
      netUserTime,
      totalWordsMaterial,
      totalStrokesMaterial: effectiveTotalStrokesMaterial,
      refTokensCount: compShouldExcludeUnreached && compUnreachedCount > 0 ? Math.max(1, compReachedRefTokenCount) : fullRefTokens.length,
      totalWordsUser,
      totalStrokesUser,
      correctStrokesUser,
      userTokensCount: userTokens.length,
      matchingWords,
      completionRatePct: totalWordsMaterial > 0 ? Math.min(100, (matchingWords / totalWordsMaterial) * 100).toFixed(1) : '0.0',
      totalBackspaces,
      backspaceRuleLabel: resolvedBackspaceRuleLabel,
      spellingWordsCount,
      spellingDeduction,
      wrongWordsCount,
      deductWrong,
      wrongDeduction,
      verbFormCount,
      deductVerbForm,
      verbFormDeduction,
      singularPluralCount,
      deductSingularPlural,
      singularPluralDeduction,
      wordsLeftCount,
      deductOmission,
      wordLeftDeduction,
      extraWordsCount,
      deductExtraWord,
      extraDeduction,
      paraNotChangedCount,
      deductParaNotChanged,
      paraDeduction,
      capitalErrorCount,
      deductCapital,
      capitalDeduction,
      totalPunctErrorCount,
      deductPunctuation,
      punctuationDeduction,
      punctExtra: computedPunctuationErrors.extra,
      punctLeft: computedPunctuationErrors.left,
      punctWrong: computedPunctuationErrors.wrong,
      punctModeLabel: getPunctRuleModeLabel(punctMode, isStenoExam),
      skippedLowerMistakesCount,
      isUpToLastReached: Boolean(compShouldExcludeUnreached && compUnreachedCount > 0),
      fullPassageWords: fullPassageWordsOriginalCount,
      unreachedWordsCount: compUnreachedCount,
      reachedRefText: (compShouldExcludeUnreached && compUnreachedCount > 0)
        ? fullRefTokens.slice(0, compEffectiveReached).map((t) => t.raw).join(' ')
        : refText,
      refText,
      userText,
      isPitmanExam: isPitmanComparison,
      isAudioExam: isStrictAudioComparison,
      shorthandPadUrl: resolvedShorthandPadUrlForExport,
      shorthandPadNote: resolvedPadLocalAnn ? String(resolvedPadLocalAnn.feedbackNote || '').trim() : '',
      shorthandPadAnnotatedBy: resolvedPadLocalAnn ? String(resolvedPadLocalAnn.annotatedBy || '').trim() : '',
      shorthandPadStrokes: resolvedPadLocalAnn && Array.isArray(resolvedPadLocalAnn.strokes) ? resolvedPadLocalAnn.strokes : [],
      shorthandPadStrokesCount: resolvedPadLocalAnn && Array.isArray(resolvedPadLocalAnn.strokes) ? resolvedPadLocalAnn.strokes.length : 0,
      staminaSummary: validScStamina,
      pitmanImageUrl: isPitmanComparison ? (resolvedPitmanDisplaySrc || resolvedPitmanPublicUrl || resolvedPitmanImageUrl || '') : '',
      pitmanPublicImageUrl: isPitmanComparison ? (resolvedPitmanPublicUrl || '') : '',
      pitmanRawImageUrl: isPitmanComparison ? (resolvedPitmanImageUrl || '') : '',
      annotatedRefHtmlStr: annotatedRefHtml.join(' '),
      annotatedUserHtmlStr: annotatedUserHtml.join(' '),
      sectionWiseMistakeDetails: sectionWiseMistakeDetails,
      sectionWiseMistakeHtml: buildSectionWiseMistakeComparisonHtml(sectionWiseMistakeDetails, false),
      sectionWiseMistakePdfHtml: ''
    };

    const comparisonHeatmapHtml = typeof buildComparisonHeatmapHtml === 'function'
      ? buildComparisonHeatmapHtml(historyItem)
      : '';

    const resolvedAudioUrl = isStrictAudioComparison
      ? ((matchedMaterialForReview && String(matchedMaterialForReview.Type || '').toLowerCase() === 'audio' && /^https?:\/\//i.test(String(matchedMaterialForReview.ContentOrUrl || '')))
          ? String(matchedMaterialForReview.ContentOrUrl)
          : (historyItem.AudioUrl || historyItem.audioUrl || window.currentAdminAudioCloudUrl || ''))
      : '';
    const safeReviewAudioSrc = resolvedAudioUrl
      ? (isGoogleDriveOrDocsUrl(resolvedAudioUrl)
          ? buildProtectedMediaProxyUrl(resolvedAudioUrl, 'audio')
          : resolvedAudioUrl)
      : '';

    const completionSummary = computeCompletionRateSummary({
      matchingWords,
      typedWords: totalWordsUser,
      evaluatedWords: totalWordsMaterial,
      fullPassageWords: fullPassageWordsOriginalCount,
      explicitTargetWords: compHasExplicitWordLimit ? (compPolicy.adminMinLimit || fullPassageWordsOriginalCount) : 0
    });
    const scCompletionLabel = completionSummary.completionLabel;
    window._lastEvaluatedSheetExportData.completionRatePct = completionSummary.completionPct.toFixed(1);
    const scReconciled = reconcileScorecardErrors({
      fullMistakes: fullMistakesVal,
      halfMistakes: halfMistakesVal,
      totalWeightedMistakes: totalWeightedMistakesVal
    });
    const scTotalMistakesCount = scReconciled.totalWeightedMistakes;
    const scAccNum = Math.max(0, Math.min(100, parseFloat(accuracy) || 0));
    const scIsPassed = status === 'PASSED';

    const scIgnorePctNum = parseFloat(String(errorRelaxed).replace('%', '')) || 0;
    const scPenaltyNum = parseFloat(String(penaltyWord)) || 1;
    const scAllowedFreeErrors = Math.round(totalWordsMaterial * (scIgnorePctNum / 100) * 100) / 100;
    const scExcessErrors = Math.max(0, Math.round((scTotalMistakesCount - scAllowedFreeErrors) * 100) / 100);
    const scEffectivePenalized = Math.round(scExcessErrors * scPenaltyNum * 100) / 100;
    const scScoredWords = Math.max(0, Math.round((totalWordsMaterial - scEffectivePenalized) * 100) / 100);
    const fmtMetricNum = (v) => (Number.isInteger(v) ? String(v) : Number(v).toFixed(2).replace(/\.?0+$/, ''));
    const scoringFormulaNote = `((${totalWordsMaterial} evaluated${compUnreachedCount > 0 ? ` of ${fullPassageWordsOriginalCount} passage words, ${compUnreachedCount} unreached excluded` : ''} − ${fmtMetricNum(scEffectivePenalized)} penalized errors [max(0, ${fmtMetricNum(scTotalMistakesCount)} mistakes − ${fmtMetricNum(scAllowedFreeErrors)} relaxed) × ${fmtMetricNum(scPenaltyNum)}]) / ${totalWordsMaterial}) × 100 = ${scAccNum.toFixed(2)}%`;
    window._lastEvaluatedSheetExportData.scoringFormulaNote = scoringFormulaNote;
    window._lastEvaluatedSheetExportData.completionLabel = scCompletionLabel;
    window._lastEvaluatedSheetExportData.evaluationScopeLabel = compShouldExcludeUnreached
      ? 'Up to Last Reached'
      : (compHasExplicitWordLimit ? 'Target Limit' : 'Full Passage');
    window._lastEvaluatedSheetExportData.scScoredWordsLabel = `${fmtMetricNum(scScoredWords)}/${totalWordsMaterial} net`;
    const scQualification = evaluateExamQualification({
      examName: displayExamTitle,
      examCategory: isPitmanComparison ? 'pitman' : (isStrictAudioComparison ? 'audio' : String(historyItem.examCategory || historyItem.tabType || 'typing')),
      status,
      netWpm: netAdmin,
      grossWpm: grossAdmin,
      accuracyPct: scAccNum,
      passingCutoffPct
    });
    window._lastEvaluatedSheetExportData.qualification = scQualification;

    body.scrollTop = 0;
    body.innerHTML = `
      <div class="rp-comparison-inner-shell" style="display: flex; flex-direction: column; flex: 0 0 auto; gap: 18px; padding: 18px 22px 48px; width: 100%; max-width: 1380px; min-width: 0; height: auto; margin: 0 auto; box-sizing: border-box; overflow: visible; background: var(--background); color: var(--text); isolation: isolate;">

        <!-- 1. EXECUTIVE SCORECARD HERO BANNER -->
        <div class="rp-sc-studio-hero" style="margin-bottom: 0;">
          <div class="rp-sc-studio-hero-top" style="position: relative; z-index: 1;">
            <div style="min-width: 0; max-width: 100%; flex: 1 1 min(100%, 240px);">
              <div class="rp-sc-studio-kicker">
                RP Skill | Ranjan Pathshala · Evaluated Scorecard
              </div>
              <h3 class="rp-sc-studio-title">
                ${escapeHtml(passageTitle || displayExamTitle)}
              </h3>
              <div class="rp-sc-studio-meta">
                <span><i class="fa-solid fa-scale-balanced"></i> ${escapeHtml(displayExamTitle)}</span>
                <span aria-hidden="true">·</span>
                <span><i class="fa-solid fa-user-graduate"></i> ${escapeHtml(scCandidateName)} (${escapeHtml(scCandidateBatch)})</span>
                <span aria-hidden="true">·</span>
                <span><i class="fa-solid fa-clock"></i> Submitted: ${escapeHtml(submittedTimeStr)}</span>
              </div>
            </div>
            <div class="rp-sc-verdict-wrap" style="display: flex; flex-direction: column; align-items: flex-end; gap: 6px; min-width: 0; max-width: 100%; box-sizing: border-box;">
              <div class="rp-sc-verdict-chip" style="background: ${scIsPassed ? 'linear-gradient(135deg, #10b981, #059669)' : 'linear-gradient(135deg, #ef4444, #dc2626)'}; color: #ffffff; max-width: 100%; box-sizing: border-box;">
                <i class="fa-solid ${scIsPassed ? 'fa-trophy' : 'fa-triangle-exclamation'}"></i>
                <span>${scIsPassed ? 'QUALIFIED / PASSED' : 'NEEDS IMPROVEMENT (' + escapeHtml(status) + ')'}</span>
              </div>
              <span class="mono-num" style="font-size: 11.5px; color: #cbd5e1; font-weight: 700;">
                ${is5StrokeRule ? '5 Strokes = 1 Word' : '1 Space = 1 Word'}
              </span>
            </div>
          </div>

          <!-- Precision Progress Meter -->
          <div style="position: relative; z-index: 1; margin-top: 16px;">
            <div style="display:flex; justify-content:space-between; font-size:11.5px; font-weight:700; color:#e2e8f0; margin-bottom:6px; flex-wrap:wrap; gap:6px;">
              <span><i class="fa-solid fa-bullseye" style="color:#38bdf8;"></i> Precision Meter${compUnreachedCount > 0 ? ` · ${compUnreachedCount} of ${fullPassageWordsOriginalCount} unreached` : ''}</span>
              <span class="mono-num">${scAccNum.toFixed(2)}% Rule Accuracy (Cutoff ${passingCutoffPct}%)</span>
            </div>
            <div style="height: 8px; border-radius: 999px; background: rgba(255,255,255,0.16); overflow: hidden;">
              <div style="height: 100%; width: ${scAccNum}%; border-radius: 999px; background: ${scIsPassed ? 'linear-gradient(90deg, #34d399, #22d3ee, #fbbf24)' : 'linear-gradient(90deg, #fb7185, #f97316, #fbbf24)'}; transition: width 0.5s ease;"></div>
            </div>
          </div>

          <!-- Action Bar -->
          <div class="rp-sc-action-strip" style="position: relative; z-index: 1; margin-top: 16px; margin-bottom: 0;">
            <button type="button" class="btn btn-sm" style="background: #10b981; color: #fff; border: none; font-weight: 800; padding: 8px 14px; border-radius: 8px;" onclick="downloadOfficialEvaluatedAnswerSheetPdf()">
              <i class="fa-solid fa-file-pdf"></i> Download Official PDF
            </button>
            <button type="button" class="btn btn-sm" style="background: #2563eb; color: #fff; border: none; font-weight: 800; padding: 8px 14px; border-radius: 8px;" onclick="dispatchActiveScorecardPdf('email')">
              <i class="fa-solid fa-envelope"></i> Email PDF Scorecard
            </button>
            <button type="button" id="sc-jump-diff-btn" class="btn btn-sm rp-sc-ghost-btn rp-sc-diff-btn" onclick="document.getElementById('comparison-error-legend-bar')?.scrollIntoView({behavior:'smooth', block:'start'})">
              <i class="fa-solid fa-file-lines"></i> Jump to Passage Diff
            </button>
            ${isStrictAudioComparison ? `
              <button type="button" id="sc-steno-pad-btn" class="btn btn-sm rp-sc-steno-btn" onclick="scrollToShorthandAnnotationStudio()">
                <i class="fa-solid fa-pen-nib"></i> Steno Pad
              </button>
            ` : ''}
          </div>
        </div>

        <div class="rp-qual-banner ${scQualification.qualified ? 'is-qualified' : 'is-needs-practice'}">
          <span class="rp-qual-status-label">
            <i class="fa-solid ${scQualification.qualified ? 'fa-circle-check' : 'fa-circle-exclamation'}" aria-hidden="true"></i>
            <span>${escapeHtml(scQualification.badgeTitle)}</span>
          </span>
          <span class="rp-qual-benchmark-meta">${escapeHtml(scQualification.benchmarkLabel)} · ${escapeHtml(scQualification.detailText)}</span>
        </div>

        <!-- 2. HIGH-CONTRAST PRIMARY KPI DECK (Balanced 3x2 Non-Overlapping Grid) -->
        <div class="rp-sc-kpi-row rp-sc-kpi-deck-6" style="margin-bottom: 0;">
          <div class="rp-sc-kpi-tile" style="--sc-accent: var(--accent-emerald);">
            <div class="rp-sc-kpi-label">Net Speed (Rule Time)</div>
            <div class="rp-sc-kpi-value">${netAdmin} <small style="font-size:13px; font-weight:700; opacity:0.8;">WPM</small></div>
            <div class="rp-sc-kpi-sub mono-num">Gross ${grossAdmin} WPM · ${escapeHtml(timeDuration)}</div>
          </div>
          <div class="rp-sc-kpi-tile" style="--sc-accent: var(--accent-sky);">
            <div class="rp-sc-kpi-label">Net Speed (User Time)</div>
            <div class="rp-sc-kpi-value">${netUserTime} <small style="font-size:13px; font-weight:700; opacity:0.8;">WPM</small></div>
            <div class="rp-sc-kpi-sub mono-num">Gross ${grossUserTime} WPM · ${escapeHtml(timeTaken)}</div>
          </div>
          <div class="rp-sc-kpi-tile" style="--sc-accent: var(--accent-indigo);">
            <div class="rp-sc-kpi-label">Rule Accuracy &amp; Marks</div>
            <div class="rp-sc-kpi-value">${accuracy}%</div>
            <div class="rp-sc-kpi-sub mono-num">Marks ${escapeHtml(String(marksObtainedVal))} / ${escapeHtml(String(totalMarksVal))} · ${fmtMetricNum(scScoredWords)}/${totalWordsMaterial} net</div>
          </div>
          <div class="rp-sc-kpi-tile" style="--sc-accent: var(--accent-rose);">
            <div class="rp-sc-kpi-label">Total Mistakes</div>
            <div class="rp-sc-kpi-value">${scTotalMistakesCount}</div>
            <div class="rp-sc-kpi-sub mono-num">Full ${scReconciled.fullMistakes} · Half ${scReconciled.halfMistakes}</div>
          </div>
          <div class="rp-sc-kpi-tile" style="--sc-accent: #10b981;">
            <div class="rp-sc-kpi-label">Exact Words &amp; Completion</div>
            <div class="rp-sc-kpi-value" style="color: #059669;">${topStats.accurateWordsCount} <small style="font-size:13px; font-weight:700; opacity:0.8;">/ ${topStats.totalMasterWords}</small></div>
            <div class="rp-sc-kpi-sub mono-num">${escapeHtml(topStats.accurateWordsPct)} exact · ${scCompletionLabel} reached${compUnreachedCount > 0 ? ` (${compUnreachedCount} unreached)` : ''}</div>
          </div>
          <div class="rp-sc-kpi-tile" style="--sc-accent: var(--accent-amber);">
            <div class="rp-sc-kpi-label">Backspaces</div>
            <div class="rp-sc-kpi-value">${totalBackspaces}</div>
            <div class="rp-sc-kpi-sub">Rule: ${escapeHtml(resolvedBackspaceRuleLabel)}</div>
          </div>
        </div>
        ${(() => {
          const histPool = Array.isArray(portalState.allTestHistoryList) && portalState.allTestHistoryList.length > 0
            ? portalState.allTestHistoryList
            : (Array.isArray(portalState.globalData?.testHistory) ? portalState.globalData.testHistory : []);
          const prevDelta = computeScorecardPreviousDelta({
            id: String(historyItem.HistoryID || historyItem.historyId || historyItem.TestID || historyItem.testId || ''),
            attemptToken: String(historyItem.attemptToken || historyItem.AttemptToken || ''),
            materialId: String(historyItem.materialId || historyItem.MaterialID || (matchedMaterialForReview && (matchedMaterialForReview.ID || matchedMaterialForReview.id)) || ''),
            title: String(passageTitle || historyItem.PassageTitle || historyItem.passageTitle || ''),
            examName: String(displayExamTitle || historyItem.ExamName || historyItem.examName || ''),
            examCategory: isPitmanComparison ? 'pitman' : (isStrictAudioComparison ? 'audio' : String(historyItem.examCategory || historyItem.tabType || 'typing')),
            date: String(historyItem.Date || historyItem.date || dateVal || ''),
            submittedTime: String(historyItem.submissionTime || historyItem.SubmissionTime || submittedTimeStr || ''),
            wpm: parseFloat(netAdmin) || parseFloat(netUserTime) || 0,
            accuracy: scAccNum,
            mistakes: Number(scTotalMistakesCount) || 0
          }, histPool);
          if (!prevDelta) return '';
          const matchBadge = prevDelta.matchType === 'same-test' ? 'Same Test' : 'Same Category';
          const pillStyle = (improved, neutral) => neutral
            ? 'background: rgba(148,163,184,0.16); color: var(--secondary); border: 1px solid rgba(148,163,184,0.35);'
            : (improved
                ? 'background: rgba(16,185,129,0.14); color: #047857; border: 1px solid rgba(16,185,129,0.35);'
                : 'background: rgba(239,68,68,0.12); color: #b91c1c; border: 1px solid rgba(239,68,68,0.32);');
          const dateNote = prevDelta.previousDate ? ` · ${escapeHtml(formatHumanReadableDate(prevDelta.previousDate) || prevDelta.previousDate)}` : '';
          return `
            <div class="rp-sc-prev-delta-bar" aria-label="Comparison versus previous attempt" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding:10px 14px; border-radius:12px; background:var(--surface); border:1px solid var(--border); box-shadow:0 2px 6px var(--shadow);">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12.5px; font-weight:800; color:var(--secondary);">
                <i class="fa-solid fa-code-compare" style="color:var(--primary);"></i>
                <span>vs Previous Attempt</span>
                <span style="padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800; background:rgba(37,99,235,0.1); color:var(--primary);">${matchBadge}</span>
                <span style="font-size:11.5px; font-weight:600; color:var(--text-muted);">${escapeHtml(prevDelta.previousTitle)}${dateNote}</span>
              </div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px; font-weight:800;" class="mono-num">
                <span style="padding:4px 10px; border-radius:999px; ${pillStyle(prevDelta.isWpmImproved, prevDelta.wpmDelta === 0)}">${escapeHtml(formatSignedDelta(prevDelta.wpmDelta, ' WPM'))}</span>
                <span style="padding:4px 10px; border-radius:999px; ${pillStyle(prevDelta.isAccuracyImproved, prevDelta.accuracyDelta === 0)}">${escapeHtml(formatSignedDelta(prevDelta.accuracyDelta, '%'))} Accuracy</span>
                <span style="padding:4px 10px; border-radius:999px; ${pillStyle(prevDelta.isMistakesImproved, prevDelta.mistakesDelta === 0)}">${escapeHtml(formatSignedDelta(prevDelta.mistakesDelta, ' mistakes'))}</span>
              </div>
            </div>
          `;
        })()}
        ${(() => {
          if (!validScStamina) return '';
          const dropNum = Number(validScStamina.dropOff || 0);
          const dropBadgeText = dropNum === 0 ? 'Steady Pace' : `−${dropNum} WPM drop`;
          const maxSampleWpm = Math.max(1, ...validScStamina.samples.map((s) => s.wpm || 0));
          const barsHtml = validScStamina.samples.map((s) => {
            const pct = Math.max(14, Math.round(((s.wpm || 0) / maxSampleWpm) * 100));
            const cls = s.minute === validScStamina.fastestMin ? 'is-fast' : (s.minute === validScStamina.slowestMin && dropNum > 0 ? 'is-slow' : '');
            return `<span class="rp-stamina-bar-col" title="Minute ${s.minute}${s.partial ? ' (partial)' : ''}: ${s.wpm} WPM"><span class="rp-stamina-bar-val">${s.wpm}</span><span class="rp-stamina-bar-track"><span class="rp-stamina-bar-fill ${cls}" style="height:${pct}%"></span></span><span class="rp-stamina-bar-lbl">M${s.minute}</span></span>`;
          }).join('');
          return `
            <div class="rp-stamina-strip" aria-label="Typing stamina summary">
              <div class="rp-stamina-head">
                <div class="rp-stamina-title"><i class="fa-solid fa-gauge-high" aria-hidden="true"></i> Typing Stamina &amp; Pacing (${validScStamina.minutesCount} mins)</div>
                <div class="rp-stamina-metrics">
                  <span class="rp-stamina-chip is-fast">Fastest: Min ${validScStamina.fastestMin} (${validScStamina.fastestWpm} WPM)</span>
                  <span class="rp-stamina-chip is-slow">Slowest: Min ${validScStamina.slowestMin} (${validScStamina.slowestWpm} WPM)</span>
                  <span class="rp-stamina-chip is-drop">${escapeHtml(dropBadgeText)}</span>
                </div>
              </div>
              <div class="rp-stamina-bars">${barsHtml}</div>
            </div>
          `;
        })()}

        <!-- 3. BALANCED 2-COLUMN OVERVIEW GRID (Volume + Transcript Left | Error Matrix Right) -->
        <div class="rp-sc-overview-grid">
          <div class="rp-sc-panel-card rp-sc-summary-panel">
            <div class="rp-sc-panel-head">
              <h4><i class="fa-solid fa-sliders" style="color: var(--primary);"></i> Volume &amp; Rule Spec</h4>
              <span class="mono-num" style="font-size: 11px; font-weight: 700; color: var(--text-muted);">
                Relaxed ${escapeHtml(String(errorRelaxed))} (x${escapeHtml(String(penaltyWord))}) · ${escapeHtml(getPunctRuleModeLabel(punctMode, isStenoExam))}
              </span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px;" id="modal-summary-metrics-grid">
              <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">Evaluated Master</span><strong class="mono-num rp-sc-stat-v">${totalWordsMaterial}w${compUnreachedCount > 0 ? ` / ${fullPassageWordsOriginalCount}w` : ''} · ${effectiveTotalStrokesMaterial} Chars</strong></div>
              <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">Typed Volume</span><strong class="mono-num rp-sc-stat-v">${totalWordsUser}w · ${totalStrokesUser} Chars</strong></div>
              <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">Accurate Chars (Strokes)</span><strong class="mono-num rp-sc-stat-v" style="color: #10b981;">${correctStrokesUser} / ${totalStrokesUser}</strong></div>
              <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">Evaluation Scope</span><strong class="rp-sc-stat-v">${compShouldExcludeUnreached ? 'Up to Last Reached' : (compHasExplicitWordLimit ? 'Target Limit' : 'Full Passage')}</strong></div>
              ${(() => {
                const effMinsForKdph = userMins > 0 ? userMins : (parseDurationMinutes(timeDuration) || 15);
                const destStats = computeKdphAndDestTarget(totalStrokesUser, effMinsForKdph, 2000);
                return `
                  <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">Keystrokes Rate (KDPH)</span><strong class="mono-num rp-sc-stat-v" style="color: var(--primary); font-variant-numeric: tabular-nums;">${destStats.kdph.toLocaleString()} KDPH</strong></div>
                  <div class="rp-sc-stat-cell"><span class="rp-sc-stat-k">SSC DEST 2000 Target</span><strong class="mono-num rp-sc-stat-v" style="color: ${destStats.passesTarget ? '#059669' : '#b45309'}; font-variant-numeric: tabular-nums;">${destStats.keyDepressions.toLocaleString()} / 2,000 (${destStats.progressPct}%)</strong></div>
                `;
              })()}
            </div>
            <div class="rp-sc-scoring-formula-box">
              <strong style="color: var(--primary);">Scoring Formula:</strong>
              <span class="mono-num">${escapeHtml(scoringFormulaNote)}</span>
            </div>
            <div class="rp-sc-transcript-dock">
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <strong style="color: var(--secondary); font-size: 12.5px; display: inline-flex; align-items: center; gap: 6px;">
                  <i class="fa-solid fa-file-signature" style="color: var(--primary);"></i> Complete Typed Transcript
                </strong>
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                  <button type="button" id="btn-toggle-complete-user-passage" class="btn btn-primary btn-sm" onclick="toggleCompleteUserTypedPassagePanel()">
                    <i class="fa-solid fa-eye"></i> Show Full Typed Text
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" onclick="copyCompleteUserTypedPassageText()">
                    <i class="fa-solid fa-copy"></i> Copy Text
                  </button>
                </div>
              </div>
              <div id="complete-user-typed-passage-panel" style="display: none; background: var(--background); border: 1px solid var(--border); border-top: 3px solid var(--primary); padding: 12px; border-radius: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.7; white-space: pre-wrap; color: var(--text); max-height: 240px; overflow-y: auto;">${(userText || '(No text was typed in this submission)').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
            </div>
          </div>

          <div class="rp-sc-panel-card rp-sc-mistakes-panel">
            <div class="rp-sc-panel-head">
              <h4><i class="fa-solid fa-list-check" style="color: #dc2626;"></i> Category-Wise Mistake Breakdown</h4>
            </div>
            <div class="rp-scorecard-breakdown-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 10px; min-width: 0; max-width: 100%;">
              <div class="rp-sc-err-tile${spellingWordsCount === 0 ? ' is-zero' : ''}" style="--err-accent: var(--danger);">
                <div class="rp-sc-err-head"><span>Spelling</span><strong class="mono-num" style="color: var(--danger);">${spellingWordsCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductWrong}/word · -${spellingDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${(Number(extraWordsCount || 0) + Number(wrongWordsCount || 0)) === 0 ? ' is-zero' : ''}" style="--err-accent: #7c3aed;">
                <div class="rp-sc-err-head"><span>Extra / Wrong (Extra Rule)</span><strong class="mono-num" style="color: #8b5cf6;">${Number(extraWordsCount || 0) + Number(wrongWordsCount || 0)}</strong></div>
                <div class="rp-sc-err-meta">Extra ${extraWordsCount} · Wrong ${wrongWordsCount} · -${deductExtraWord}/word · -${(Number(extraDeduction || 0) + Number(wrongDeduction || 0)).toFixed(2)}</div>
              </div>
              <div class="rp-sc-err-tile${wordsLeftCount === 0 ? ' is-zero' : ''}" style="--err-accent: var(--warning);">
                <div class="rp-sc-err-head"><span>Words Left</span><strong class="mono-num" style="color: var(--warning);">${wordsLeftCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductOmission}/word · -${wordLeftDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${verbFormCount === 0 ? ' is-zero' : ''}" style="--err-accent: #db2777;">
                <div class="rp-sc-err-head"><span>Verb Form</span><strong class="mono-num" style="color: #ec4899;">${verbFormCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductVerbForm}/word · -${verbFormDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${singularPluralCount === 0 ? ' is-zero' : ''}" style="--err-accent: #0284c7;">
                <div class="rp-sc-err-head"><span>Singular / Plural</span><strong class="mono-num" style="color: #38bdf8;">${singularPluralCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductSingularPlural}/word · -${singularPluralDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${capitalErrorCount === 0 ? ' is-zero' : ''}" style="--err-accent: #d97706;">
                <div class="rp-sc-err-head"><span>Capitalization</span><strong class="mono-num" style="color: #f59e0b;">${capitalErrorCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductCapital}/word · -${capitalDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${paraNotChangedCount === 0 ? ' is-zero' : ''}" style="--err-accent: #0891b2;">
                <div class="rp-sc-err-head"><span>Paragraph</span><strong class="mono-num" style="color: #06b6d4;">${paraNotChangedCount}</strong></div>
                <div class="rp-sc-err-meta">-${deductParaNotChanged}/para · -${paraDeduction}</div>
              </div>
              <div class="rp-sc-err-tile${totalPunctErrorCount === 0 ? ' is-zero' : ''}" style="--err-accent: var(--accent);">
                <div class="rp-sc-err-head"><span>Punctuation</span><strong class="mono-num" style="color: var(--accent);">${totalPunctErrorCount}</strong></div>
                <div class="rp-sc-err-meta">Ext ${computedPunctuationErrors.extra} · Left ${computedPunctuationErrors.left} · Wr ${computedPunctuationErrors.wrong} (-${punctuationDeduction})</div>
              </div>
            </div>
          </div>
        </div>

        ${(() => {
          const ssc = computeSscMistakeBreakdown({
            omission: wordsLeftCount,
            extra: extraWordsCount,
            spelling: spellingWordsCount,
            wrong: wrongWordsCount,
            para: paraNotChangedCount,
            punct: totalPunctErrorCount,
            capital: capitalErrorCount,
            singularPlural: singularPluralCount,
            verbForm: verbFormCount,
            fullPenalty: scReconciled.fullMistakes,
            halfPenalty: scReconciled.halfMistakes
          }, totalWordsMaterial);
          const fullRows = ssc.rows.filter((r) => r.category === 'full');
          const halfRows = ssc.rows.filter((r) => r.category === 'half');
          return `
            <div id="ssc-full-half-mistake-breakdown-card" class="rp-sc-panel-card" style="padding: 14px 16px; border-left: 4px solid #2563eb;">
              <div class="rp-sc-panel-head" style="margin-bottom: 10px;">
                <h4><i class="fa-solid fa-scale-balanced" style="color: #2563eb;"></i> SSC Official Full vs Half Mistake Split</h4>
                <span class="mono-num" style="font-size: 12px; font-weight: 800; color: #0284c7;">
                  Full: ${ssc.fullMistakes} · Half: ${ssc.halfMistakes} (=${ssc.halfMistakesAsFull}) · Weighted Error: ${ssc.weightedMistakes} (${ssc.sscErrorPercent}%)
                </span>
              </div>
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px;">
                <div style="background: var(--background); border: 1px solid rgba(220,38,38,0.25); border-radius: 10px; padding: 10px 12px;">
                  <div style="font-size: 11.5px; font-weight: 800; color: #dc2626; margin-bottom: 6px; display: flex; justify-content: space-between;">
                    <span>FULL MISTAKES (1.0× Weight)</span>
                    <span class="mono-num">${ssc.fullMistakes}</span>
                  </div>
                  ${fullRows.map((r) => `<div style="display:flex; justify-content:space-between; font-size:11.5px; padding:2px 0; color:var(--text);"><span>${escapeHtml(r.label)}</span><strong class="mono-num">${r.rawCount}</strong></div>`).join('')}
                </div>
                <div style="background: var(--background); border: 1px solid rgba(217,119,6,0.28); border-radius: 10px; padding: 10px 12px;">
                  <div style="font-size: 11.5px; font-weight: 800; color: #b45309; margin-bottom: 6px; display: flex; justify-content: space-between;">
                    <span>HALF MISTAKES (0.5× Weight)</span>
                    <span class="mono-num">${ssc.halfMistakes} (= ${ssc.halfMistakesAsFull})</span>
                  </div>
                  ${halfRows.map((r) => `<div style="display:flex; justify-content:space-between; font-size:11.5px; padding:2px 0; color:var(--text);"><span>${escapeHtml(r.label)}</span><strong class="mono-num">${r.rawCount}</strong></div>`).join('')}
                </div>
              </div>
            </div>
          `;
        })()}

        ${topStats.highestMistakeWordsCount > 0 ? (() => {
          const drillWords = normalizeScorecardDrillWords(topStats.repeatedMistakeWordsList || topStats.topRepeatedMistakeWords, 14);
          const drillJsonAttr = escapeHtml(JSON.stringify(drillWords));
          return `
        <!-- DEDICATED SECTION: HIGHEST MISTAKE WORDS (ONLY WORDS WHERE LOWER MISTAKE WAS SKIPPED) -->
        <div id="highest-mistake-words-section-card" class="rp-sc-panel-card" style="border-left: 4px solid #d97706; padding: 12px 16px;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; min-width: 0; max-width: 100%;">
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 min(100%, 220px); max-width: 100%;">
              <i class="fa-solid fa-repeat" style="color: #d97706; font-size: 15px; flex-shrink: 0;"></i>
              <div style="min-width: 0; max-width: 100%;">
                <h4 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--secondary); overflow-wrap: anywhere;">Highest Mistake Words (Lower Mistake Skipped)</h4>
                <div style="font-size: 11.5px; color: var(--text-muted); font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; word-break: break-word;">Words with 2+ simultaneous mistakes where a lower mistake was skipped (${escapeHtml(topStats.topRepeatedMistakeWords)})</div>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex-shrink: 0;">
              ${drillWords.length > 0 ? `
              <button type="button" id="btn-scorecard-weak-drill" class="btn btn-sm" style="background:#d97706; color:#fff; border:none; font-weight:800; padding:6px 12px; border-radius:8px; font-size:11.5px;" data-drill-words="${drillJsonAttr}" onclick="window.launchScorecardMistakeDrillFromBtn && window.launchScorecardMistakeDrillFromBtn(this)">
                <i class="fa-solid fa-bolt"></i> Practice 60s Drill
              </button>` : ''}
              <div class="mono-num" style="font-size: 20px; font-weight: 900; color: #b45309; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(217, 119, 6, 0.34); padding: 4px 14px; border-radius: 8px; min-width: 52px; text-align: center; flex-shrink: 0;">
                ${topStats.highestMistakeWordsCount}
              </div>
            </div>
          </div>
        </div>`;
        })() : ''}

        ${(() => {
          const hm = computeWeakKeyHeatmap(refText || '', userText || '', 8);
          if (!hm || hm.totalMisses <= 0 || hm.keys.length === 0) return '';
          const drillTokens = hm.topKeys.map((k) => k.repeat(3)).concat(hm.topKeys.slice(0, 3).map((k) => `${k}a${k}`));
          const drillJson = escapeHtml(JSON.stringify(drillTokens));
          const keyChips = hm.keys.map((item) => {
            const alpha = Math.min(0.95, 0.25 + (item.misses / Math.max(1, hm.keys[0].misses)) * 0.7);
            return `<span title="${escapeHtml(item.finger)} — ${item.misses} miss${item.misses === 1 ? '' : 'es'}" style="display:inline-flex; flex-direction:column; align-items:center; min-width:44px; padding:5px 7px; border-radius:8px; border:1px solid rgba(220,38,38,${(alpha * 0.55).toFixed(2)}); background:rgba(239,68,68,${(alpha * 0.16).toFixed(2)});"><strong class="mono-num" style="font-size:13px; color:#991b1b;">${escapeHtml(item.key)}</strong><span style="font-size:9.5px; font-weight:700; color:var(--text-muted);">${escapeHtml(item.finger)}</span><span class="mono-num" style="font-size:9px; font-weight:800; color:#dc2626;">×${item.misses}</span></span>`;
          }).join('');
          const fingerBars = hm.fingers.slice(0, 4).map((f) => `<div style="display:flex; align-items:center; gap:8px; font-size:11px;"><span style="min-width:68px; font-weight:700; color:var(--secondary);">${escapeHtml(f.finger)}</span><div style="flex:1; height:6px; border-radius:999px; background:rgba(148,163,184,0.22); overflow:hidden;"><div style="height:100%; width:${Math.max(8, f.sharePct)}%; background:#ef4444; border-radius:999px;"></div></div><span class="mono-num" style="min-width:34px; text-align:right; font-weight:800; color:#b91c1c;">${f.sharePct}%</span></div>`).join('');
          return `
        <div id="scorecard-weak-key-heatmap-card" class="rp-sc-panel-card" style="border-left: 4px solid #ef4444; padding: 12px 16px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:10px;">
            <div>
              <h4 style="margin:0; font-size:13.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-keyboard" style="color:#ef4444;"></i> Weak Keys &amp; Finger Heatmap</h4>
              <div style="font-size:11.5px; color:var(--text-muted); font-weight:600; margin-top:2px;">Detected ${hm.totalMisses} character slip${hm.totalMisses === 1 ? '' : 's'} — target these keys to boost accuracy fast.</div>
            </div>
            <button type="button" class="btn btn-sm" style="background:#dc2626; color:#fff; border:none; font-weight:800; padding:6px 12px; border-radius:8px; font-size:11.5px;" data-drill-words="${drillJson}" onclick="window.launchScorecardMistakeDrillFromBtn && window.launchScorecardMistakeDrillFromBtn(this)"><i class="fa-solid fa-bullseye"></i> Drill Weak Keys</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">${keyChips}</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap:6px 16px;">${fingerBars}</div>
        </div>`;
        })()}

        ${(!isStrictAudioComparison && isPitmanComparison && resolvedPitmanDisplaySrc) ? `
        <!-- PITMAN SHORTHAND PLATE IMAGE (PITMAN EXAM ONLY) -->
        <div id="pitman-result-plate-card" class="rp-sc-panel-card" style="padding: 14px 16px;">
          <div class="rp-sc-panel-head" style="margin-bottom: 10px;">
            <h4><i class="fa-solid fa-image" style="color: var(--primary);"></i> Pitman Shorthand Plate (Exam Image)</h4>
            <span style="font-size: 11px; font-weight: 700; color: var(--text-muted);">Included in Downloaded &amp; Emailed PDF</span>
          </div>
          <div style="position: relative; background: #ffffff; border: 1px solid var(--border); border-radius: 10px; padding: 10px; text-align: center; overflow: hidden;">
            <img id="pitman-result-plate-img" src="${escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(resolvedPitmanDisplaySrc, 'image') : resolvedPitmanDisplaySrc)}" data-raw-pitman-url="${escapeHtml(resolvedPitmanPublicUrl || resolvedPitmanImageUrl || '')}" referrerpolicy="no-referrer" alt="Pitman Shorthand Plate" style="max-width: 100%; max-height: 460px; width: auto; height: auto; object-fit: contain; border-radius: 6px; display: inline-block;" onerror="window.rpHandlePitmanPlateImgError ? window.rpHandlePitmanPlateImgError(this) : (window.rpHandleImageError && window.rpHandleImageError(this))">
          </div>
        </div>
        ` : ''}

        <!-- 4. DOCKED HIGHLIGHT KEY + SIDE-BY-SIDE PASSAGE DIFF -->
        <div class="rp-sc-diff-shell">
          <div class="error-legend-bar" id="comparison-error-legend-bar" style="margin: 0;">
            <span style="color: var(--secondary); font-weight: 800;"><i class="fa-solid fa-palette"></i> Highlight Key:</span>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(239, 68, 68, 0.4);"></span> Spelling</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(139, 92, 246, 0.4);"></span> Wrong / Extra Word</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(236, 72, 153, 0.4);"></span> Verb Form</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(14, 165, 233, 0.4);"></span> Singular / Plural</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(6, 182, 212, 0.4);"></span> Punctuation</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: rgba(245, 158, 11, 0.4);"></span> Capitalization</div>
            <div class="legend-badge"><span class="legend-color-box" style="background: #ef4444;"></span> Word Left</div>
          </div>

          ${(!refText || !userText) && !_isAsyncHydrated ? `
            <div id="comparison-transcript-loading-banner" style="padding:10px 14px; border-radius:10px; border:1px solid rgba(37,99,235,0.3); background:rgba(37,99,235,0.08); color:var(--primary); font-size:12.5px; font-weight:700; display:flex; align-items:center; gap:8px;">
              <span class="mini-spin"></span>
              <span>Restoring saved Master Passage &amp; User Typed Passage from server...</span>
            </div>
          ` : ''}
          <div id="comparison-passage-grid" class="rp-sc-passage-grid">
            <div class="rp-sc-passage-pane">
              <div class="rp-sc-passage-pane-head">
                <h4><i class="fa-solid fa-keyboard" style="color: var(--primary);"></i> Your Transcription (Annotated)</h4>
                <span class="mono-num" style="font-size: 11px; font-weight: 700; color: var(--text-muted);">${userTokens.length} Words · ${totalStrokesUser} Chars (Strokes)${isStrictAudioComparison ? ' · Click mistake for audio' : ''}</span>
              </div>
              <div class="watermark-text-container" style="flex: 1; background: var(--background); border: 1px solid rgba(37,99,235,0.28); border-top: 3px solid var(--primary); padding: 15px 16px; border-radius: 10px; min-height: 210px; max-height: 470px; overflow-y: auto; line-height: 1.85; font-size: var(--master-passage-font-size, 15px); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: var(--text); word-break: break-word; overflow-wrap: anywhere;">${annotatedUserHtml.length ? annotatedUserHtml.join(' ') : '<span style="color:var(--text-muted);">(No typed transcription recorded for this attempt)</span>'}</div>
            </div>
            <div class="rp-sc-passage-pane">
              <div class="rp-sc-passage-pane-head">
                <h4><i class="fa-solid fa-file-lines" style="color: #10b981;"></i> Official Master Passage</h4>
                <span class="mono-num" style="font-size: 11px; font-weight: 700; color: var(--text-muted);">${compShouldExcludeUnreached && compUnreachedCount > 0 ? compEffectiveReached : fullRefTokens.length} Words · ${effectiveTotalStrokesMaterial} Chars (Strokes)${isStrictAudioComparison ? ' · Click word for audio' : ''}</span>
              </div>
              <div class="watermark-text-container" style="flex: 1; background: var(--background); border: 1px solid var(--border); border-top: 3px solid #10b981; padding: 15px 16px; border-radius: 10px; min-height: 210px; max-height: 470px; overflow-y: auto; line-height: 1.85; font-size: var(--master-passage-font-size, 15px); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: var(--text); word-break: break-word; overflow-wrap: anywhere;">${annotatedRefHtml.length ? annotatedRefHtml.join(' ') : '<span style="color:var(--text-muted);">(Reference passage text not available for this record)</span>'}</div>
            </div>
          </div>
        </div>
        <!-- Shorthand Pad & Annotation Side View mounts ONLY for Audio Dictation immediately after #comparison-passage-grid -->

        <!-- 5. SECTION-WISE MISTAKE & CORRECT WORDS BREAKDOWN -->
        ${window._lastEvaluatedSheetExportData.sectionWiseMistakeHtml}

        ${isStrictAudioComparison ? `
        <!-- Post-Dictation Synced Audio & Shorthand Outline Review (Audio Dictation ONLY) -->
        <div id="post-dictation-synced-review-panel" style="background: linear-gradient(135deg, rgba(79,70,229,0.08), rgba(14,165,233,0.06)); border: 1.5px solid rgba(79,70,229,0.3); border-radius: 12px; padding: 14px 18px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; min-width: 0; max-width: 100%; box-sizing: border-box;">
          <div style="flex: 1 1 240px; min-width: 0; max-width: 100%; display: flex; flex-direction: column; gap: 6px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span style="background: #4f46e5; color: #fff; font-size: 10.5px; font-weight: 800; padding: 2px 9px; border-radius: 999px;"><i class="fa-solid fa-headphones"></i> POST-DICTATION SYNCED AUDIO &amp; SHORTHAND OUTLINE REVIEW</span>
              <span id="post-dict-selected-word-badge" style="font-size: 11.5px; font-weight: 800; color: var(--primary);">Click any word in the passage above to jump to its audio timestamp &amp; view Pitman Outline</span>
            </div>
            <div style="font-size: 11.5px; color: var(--text-muted);">
              Click any misspelled, omitted, or matched word in Your Transcription or the Master Passage above to jump straight to that timestamp in the dictation audio and inspect its Pitman Shorthand stroke outline.
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; width: 100%;">
              <audio id="post-dictation-review-audio" controls controlsList="nodownload" oncontextmenu="return false;" style="height: 34px; width: 100%; max-width: 310px; flex: 1 1 200px;" src="${safeReviewAudioSrc}"></audio>
              <button type="button" class="btn btn-primary btn-sm" onclick="replayPostDictationFromCurrentWord()">
                <i class="fa-solid fa-volume-high"></i> Replay Dictation from Selected Word
              </button>
            </div>
          </div>
          <div id="post-dictation-outline-svg-card" style="flex: 1 1 min(100%, 240px); width: 100%; max-width: 280px; min-width: 0; height: 115px; background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px; box-shadow: inset 0 2px 6px rgba(0,0,0,0.04); box-sizing: border-box; overflow: hidden;">
            <svg viewBox="0 0 250 105" width="100%" height="100%">
              <line x1="15" y1="38" x2="235" y2="38" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4,4" />
              <line x1="15" y1="78" x2="235" y2="78" stroke="#94a3b8" stroke-width="2" />
              <text x="18" y="73" fill="#94a3b8" font-size="8" font-weight="700">PITMAN SHORTHAND RULED LINE</text>
              <path d="M 65 78 Q 125 32 185 78" fill="none" stroke="#1e1b4b" stroke-width="3.5" stroke-linecap="round" />
              <circle cx="125" cy="48" r="3.5" fill="#dc2626" />
            </svg>
          </div>
        </div>
        ` : ''}

        ${comparisonHeatmapHtml}

      </div>
    `;
  }
  if (modal) {
    modal.style.display = 'flex';
    enterImmersiveFullscreenLock('comparison');
    if (typeof window.resetViewerAndExamScrollPositions === 'function') {
      window.resetViewerAndExamScrollPositions();
    }
    if (typeof window.renderGlobalWatermark === 'function') {
      window.renderGlobalWatermark();
    }
  }
  _prewarmJsPdfModule();

  // Mount Shorthand Pad & Annotation Studio STRICTLY for Audio Dictation reports (#18)
  window._currentComparisonItem = historyItem;
  if (isStrictAudioComparison && typeof window.injectSideBySideShorthandAnnotationStudio === 'function') {
    try { window.injectSideBySideShorthandAnnotationStudio(historyItem); } catch (_padMountErr) {}
  } else {
    document.getElementById('rp-pad-annotation-studio-card')?.remove();
  }

  const hasPadUrlNow = Boolean(cleanTextField(historyItem.ShorthandPadUrl || historyItem.shorthandPadUrl || historyItem.padImageUrl || historyItem.PhotoUrl));
  if (
    shouldFetchHistoryDetail({
      hasRefText: Boolean(refText),
      hasUserText: Boolean(userText),
      hasPadUrl: hasPadUrlNow,
      isStenoExam: Boolean(isStenoExam),
      isCbtExam: false,
      cbtReviewCount: 0,
      hasFullTranscriptFlag: historyItem.HasFullTranscript,
      isAsyncHydrated: Boolean(_isAsyncHydrated)
    }) &&
    portalState.currentUser &&
    typeof apiCall === 'function'
  ) {
    apiCall('getTestHistoryDetail', {
      userId: historyItem.UserID || historyItem.userId || portalState.currentUser.userId,
      historyId: historyItem.HistoryID || historyItem.historyId || historyItem.TestID || historyItem.testId || '',
      examName: examNameVal,
      passageTitle: historyItem.PassageTitle || historyItem.passageTitle || '',
      date: historyItem.Date || historyItem.date || historyItem.TypingDate || '',
      submissionTime: historyItem.submissionTime || historyItem.SubmissionTime || ''
    }, true).then((detailRes) => {
      if (window._rpComparisonHydrationToken !== activeHydrationToken || startTabEpoch !== (window._rpTabActionEpoch || 0)) return;
      const modalNow = document.getElementById('reader-modal');
      if (!modalNow || modalNow.style.display === 'none') return;
      const detail = detailRes && (detailRes.detail || detailRes.record || detailRes);
      const srvRef = cleanTextField(detail && (detail.ReferenceText ?? detail.referenceText));
      const srvUser = cleanTextField(detail && (detail.UserTranscription ?? detail.userTranscription));
      const srvPad = cleanTextField(detail && (detail.ShorthandPadUrl ?? detail.shorthandPadUrl ?? detail.PhotoUrl ?? detail.photoUrl));
      const srvAudio = cleanTextField(detail && (detail.AudioUrl ?? detail.audioUrl));
      const srvTab = cleanTextField(detail && (detail.TabType ?? detail.tabType));
      const srvLiveCat = cleanTextField(detail && (detail.LiveTestCategory ?? detail.liveTestCategory));
      const srvPitmanImg = cleanTextField(detail && (detail.pitmanImageUrl ?? detail.PitmanImageUrl));
      if (detailRes && detailRes.success && (srvRef || srvUser || srvPad || srvPitmanImg)) {
        const curPadUrl = cleanTextField(historyItem.ShorthandPadUrl || historyItem.shorthandPadUrl || historyItem.padImageUrl || historyItem.PhotoUrl);
        const curPitUrl = cleanTextField(historyItem.pitmanImageUrl || historyItem.PitmanImageUrl);
        const hasNewMeaningfulData = Boolean(
          (srvRef && srvRef !== refText) ||
          (srvUser && srvUser !== userText) ||
          (isStrictAudioComparison && srvPad && srvPad !== curPadUrl) ||
          (!isStrictAudioComparison && srvPitmanImg && srvPitmanImg !== curPitUrl)
        );
        if (srvRef) {
          historyItem.ReferenceText = srvRef;
          historyItem.referenceText = srvRef;
        }
        if (srvUser) {
          historyItem.UserTranscription = srvUser;
          historyItem.userTranscription = srvUser;
        }
        if (srvPad && isStrictAudioComparison) {
          historyItem.ShorthandPadUrl = srvPad;
          historyItem.shorthandPadUrl = srvPad;
        }
        if (srvPitmanImg && !isStrictAudioComparison) {
          historyItem.pitmanImageUrl = srvPitmanImg;
          historyItem.PitmanImageUrl = srvPitmanImg;
        }
        if (srvAudio && isStrictAudioComparison) {
          historyItem.AudioUrl = srvAudio;
          historyItem.audioUrl = srvAudio;
        }
        if (srvTab) {
          historyItem.TabType = srvTab;
          historyItem.tabType = srvTab;
        }
        if (srvLiveCat) {
          historyItem.LiveTestCategory = srvLiveCat;
          historyItem.liveTestCategory = srvLiveCat;
        }
        if (detail.HistoryID || detail.historyId) {
          historyItem.HistoryID = detail.HistoryID || detail.historyId;
          historyItem.historyId = historyItem.HistoryID;
        }
        if ((!historyItem.PassageTitle || historyItem.PassageTitle === '-') && (detail.PassageTitle || detail.passageTitle)) {
          historyItem.PassageTitle = detail.PassageTitle || detail.passageTitle;
          historyItem.passageTitle = historyItem.PassageTitle;
        }
        cacheTestAttemptTranscripts(historyItem);
        if (hasNewMeaningfulData) {
          openTestComparison(historyItem, true);
        } else {
          const loadingBanner = document.getElementById('comparison-transcript-loading-banner');
          if (loadingBanner) loadingBanner.remove();
        }
      } else {
        const loadingBanner = document.getElementById('comparison-transcript-loading-banner');
        if (loadingBanner) loadingBanner.remove();
      }
    }).catch(() => {
      const loadingBanner = document.getElementById('comparison-transcript-loading-banner');
      if (loadingBanner) loadingBanner.remove();
    });
  }

  try { portalHooks.emit('afterComparisonOpen', ...arguments); } catch (_hk) {}
  if (typeof window.hideInstantPortalActionLoader === 'function') {
    requestAnimationFrame(() => setTimeout(() => window.hideInstantPortalActionLoader(), 60));
  }
}

export function buildSectionWiseMistakeComparisonHtml(details, isPdfMode = false) {
  if (!details) return '';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sections = [
    {
      key: 'spellingErrors',
      title: 'Section A: ✏️ Spelling Mistakes (Misspelled Word vs. Correct Master Word)',
      color: '#dc2626',
      bg: 'rgba(239,68,68,0.08)',
      items: details.spellingErrors || [],
      wrongLabel: 'Your Misspelled Word',
      rightLabel: 'Official Master Word (Correct)'
    },
    {
      key: 'verbErrors',
      title: 'Section B: 🔄 Verb Form Mistakes (Typed Verb vs. Correct Master Verb)',
      color: '#be185d',
      bg: 'rgba(236,72,153,0.08)',
      items: details.verbErrors || [],
      wrongLabel: 'Your Typed Verb (Wrong)',
      rightLabel: 'Correct Verb Form'
    },
    {
      key: 'singularPlural',
      title: 'Section C: 🔢 Singular / Plural Mistakes (Typed Form vs. Correct Form)',
      color: '#0369a1',
      bg: 'rgba(14,165,233,0.08)',
      items: details.singularPlural || [],
      wrongLabel: 'Your Typed Word (Wrong)',
      rightLabel: 'Correct Singular/Plural'
    },
    {
      key: 'omittedWords',
      title: 'Section D: ⏭️ Omitted / Left Words (Skipped in Transcription)',
      color: '#d97706',
      bg: 'rgba(245,158,11,0.08)',
      items: details.omittedWords || [],
      wrongLabel: 'Candidate Action',
      rightLabel: 'Omitted Master Word (Correct)'
    },
    {
      key: 'extraWords',
      title: 'Section E: ➕ Extra Words & Wrong Words (Extra Words Showing · Extra Word Rule)',
      color: '#7c3aed',
      bg: 'rgba(139,92,246,0.08)',
      items: details.extraWords || [],
      wrongLabel: 'Extra / Wrong Word Typed',
      rightLabel: 'Rule / Master Expects'
    },
    {
      key: 'capitalErrors',
      title: 'Section F: 🔠 Capitalization Mistakes (Case Mismatch)',
      color: '#b45309',
      bg: 'rgba(217,119,6,0.08)',
      items: details.capitalErrors || [],
      wrongLabel: 'Your Typed Case (Wrong)',
      rightLabel: 'Correct Capitalization'
    },
    {
      key: 'punctErrors',
      title: 'Section G: 🔣 Punctuation Mistakes (Missing / Extra / Wrong Mark)',
      color: '#0284c7',
      bg: 'rgba(2,132,199,0.08)',
      items: details.punctErrors || [],
      wrongLabel: 'Your Typed Token (Wrong)',
      rightLabel: 'Correct Punctuated Token'
    }
  ];

  const correctList = Array.isArray(details.correctWords) ? details.correctWords : [];
  const multiMistakeList = (Array.isArray(details.multiMistakeWords) ? details.multiMistakeWords : [])
    .filter((mm) => Array.isArray(mm && mm.skippedLabels) && mm.skippedLabels.length > 0);

  const nonZeroSections = sections.filter(sec => sec.items.length > 0);
  const zeroSections = sections.filter(sec => sec.items.length === 0);

  const zeroPillsRowHtml = zeroSections.length > 0
    ? `
      <div style="display: flex; flex-wrap: wrap; gap: 7px; align-items: center;">
        ${zeroSections.map(sec => {
          const shortTitle = sec.title.replace(/^Section [A-Z]:\s*/i, '').replace(/\s*\([^)]*\)/g, '').trim();
          return `<span style="display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 800; color: ${isPdfMode ? '#047857' : '#10b981'}; background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.28); padding: 4px 10px; border-radius: 999px;">✔ ${esc(shortTitle)}: 0 Mistakes</span>`;
        }).join('')}
      </div>
    `
    : '';

  const sectionCardsHtml = nonZeroSections.map(sec => {
    const countedLen = sec.items.filter(it => !it.isSecondaryOnly).length;
    const secondaryLen = sec.items.length - countedLen;
    const rowsHtml = sec.items.map((item, idx) => {
      const subBadge = sec.key === 'punctErrors' && item.subType
        ? `<span style="display:inline-block; margin-left:4px; padding:1px 5px; border-radius:4px; font-size:9.5px; font-weight:800; background:${item.subType === 'left' ? 'rgba(234,88,12,0.16)' : (item.subType === 'extra' ? 'rgba(139,92,246,0.16)' : 'rgba(2,132,199,0.16)')}; color:${item.subType === 'left' ? '#ea580c' : (item.subType === 'extra' ? '#8b5cf6' : '#0284c7')};">${item.subType === 'left' ? 'Punct Left' : (item.subType === 'extra' ? 'Punct Extra' : 'Punct Wrong')}</span>`
        : (sec.key === 'extraWords' && (item.isWrongFollowsExtra || item.entryKind === 'wrong_word')
            ? `<span style="display:inline-block; margin-left:4px; padding:1px 5px; border-radius:4px; font-size:9.5px; font-weight:800; background:rgba(147,51,234,0.16); color:#7e22ce;">Wrong → Extra Rule</span>`
            : '');
      const alsoLine = item.isSecondaryOnly
        ? `<div style="font-size:9.5px; color:${isPdfMode ? '#475569' : 'var(--text-muted)'}; font-weight:700; margin-top:2px;"><span style="display:inline-block; background:${isPdfMode ? '#e2e8f0' : 'rgba(148,163,184,0.22)'}; color:${isPdfMode ? '#334155' : 'var(--secondary)'}; padding:1px 5px; border-radius:4px; font-weight:800; margin-right:4px;">🚫 NOT COUNTED (0)</span> Higher mistake counted instead: <strong>${esc(item.countedInstead || '')}</strong></div>`
        : (item.alsoDetected
            ? `<div style="font-size:9.5px; color:${isPdfMode ? '#92400e' : '#f59e0b'}; font-weight:700; margin-top:2px;"><span style="display:inline-block; background:rgba(220,38,38,0.14); color:${isPdfMode ? '#b91c1c' : '#f87171'}; padding:1px 5px; border-radius:4px; font-weight:800; margin-right:4px;">✅ COUNTED</span> Not Counted (0): ${esc(item.alsoDetected)}</div>`
            : '');
      const deductCell = item.isSecondaryOnly
        ? `<span style="display:inline-block; color:${isPdfMode ? '#475569' : 'var(--text-muted)'}; background:${isPdfMode ? '#e2e8f0' : 'rgba(148,163,184,0.18)'}; padding:1px 6px; border-radius:4px; font-weight:800; font-size:10px;">🚫 0 (Not Counted)</span>`
        : `-${item.deduct ?? 0}`;
      const verbV1V5RefLine = sec.key === 'verbErrors'
        ? (() => {
            const vLabel = formatVerbFormsV1ToV5Label(item.refWord || item.userWord || '');
            return vLabel ? `<div style="font-size:9.5px; color:${isPdfMode ? '#475569' : 'var(--text-muted)'}; font-weight:700; margin-top:2px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;">${esc(vLabel)}</div>` : '';
          })()
        : '';
      return `
      <tr style="border-bottom: 1px solid rgba(148,163,184,0.22);${item.isSecondaryOnly ? ' opacity:0.88; background:rgba(148,163,184,0.06);' : ''}">
        <td style="padding: 5px 8px; font-weight: 700; color: ${isPdfMode ? '#64748b' : 'var(--text-muted)'}; font-size: 11px;">#${idx + 1} (Word ${item.pos || '-'})${subBadge}</td>
        <td style="padding: 5px 8px; font-weight: 800; color: ${isPdfMode ? '#dc2626' : '#f87171'}; background: rgba(239,68,68,0.07); font-family: monospace; font-size: 12px;"><s>${esc(item.userWord)}</s>${alsoLine}</td>
        <td style="padding: 5px 8px; font-weight: 800; color: #10b981; background: rgba(16,185,129,0.08); font-family: monospace; font-size: 12px;">${esc(item.refWord)}${verbV1V5RefLine}</td>
        <td style="padding: 5px 8px; font-weight: 800; color: ${sec.color}; font-size: 11px; text-align: right;">${deductCell}</td>
      </tr>`;
    }).join('');

    const badgeText = secondaryLen > 0
      ? `${countedLen} Counted + ${secondaryLen} Not Counted`
      : `${countedLen} Mistake${countedLen > 1 ? 's' : ''}`;

    return `
      <div style="border: 1px solid ${isPdfMode ? '#cbd5e1' : 'var(--border)'}; border-top: 3px solid ${sec.color}; border-radius: 10px; padding: 10px 12px; background: ${isPdfMode ? '#ffffff' : 'var(--background)'}; min-width: 0; max-width: 100%; height: auto; box-sizing: border-box; overflow: visible;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom: 8px; flex-wrap: wrap;">
          <strong style="font-size: 12.5px; color: ${isPdfMode ? sec.color : 'var(--secondary)'};">${sec.title}</strong>
          <span style="font-size: 11px; font-weight: 900; color: #fff; background: ${sec.color}; padding: 2px 9px; border-radius: 999px;">${badgeText}</span>
        </div>
        <div style="max-height: ${isPdfMode ? 'none' : '210px'}; overflow-y: auto; overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid ${isPdfMode ? 'rgba(148,163,184,0.3)' : 'var(--border)'}; border-radius: 8px;">
          <table style="width: 100%; min-width: 360px; border-collapse: collapse; text-align: left;">
            <thead>
              <tr style="background: ${sec.bg}; font-size: 10.5px; text-transform: uppercase; color: ${isPdfMode ? '#334155' : 'var(--secondary)'};">
                <th style="padding: 6px 8px;">Pos #</th>
                <th style="padding: 6px 8px; color: ${isPdfMode ? '#b91c1c' : '#f87171'};">❌ ${sec.wrongLabel}</th>
                <th style="padding: 6px 8px; color: #10b981;">✅ ${sec.rightLabel}</th>
                <th style="padding: 6px 8px; text-align: right;">Deducted</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }).join('');

  const multiMistakeSectionHtml = multiMistakeList.length > 0
    ? `
      <div style="border: 1px solid ${isPdfMode ? '#f59e0b' : 'rgba(245,158,11,0.45)'}; border-top: 3px solid #d97706; border-radius: 10px; padding: 10px 12px; background: ${isPdfMode ? '#fffbeb' : 'rgba(245,158,11,0.06)'}; min-width: 0; max-width: 100%; height: auto; box-sizing: border-box; overflow: visible;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 6px;">
          <strong style="font-size: 12.5px; color: ${isPdfMode ? '#b45309' : '#f59e0b'};">⚖️ Highest-Mistake Words — Lower Mistake Skipped (${multiMistakeList.length} Word${multiMistakeList.length > 1 ? 's' : ''})</strong>
          <span style="font-size: 10.5px; font-weight: 800; color: ${isPdfMode ? '#92400e' : 'var(--text-muted)'};">Words where 2+ simultaneous mistakes occurred and the lower deduction was skipped</span>
        </div>
        <div style="max-height: ${isPdfMode ? 'none' : '210px'}; overflow-y: auto; overflow-x: auto; border: 1px solid rgba(217,119,6,0.28); border-radius: 8px;">
          <table style="width: 100%; min-width: 420px; border-collapse: collapse; text-align: left;">
            <thead>
              <tr style="background: rgba(245,158,11,0.14); font-size: 10.5px; text-transform: uppercase; color: ${isPdfMode ? '#78350f' : 'var(--secondary)'};">
                <th style="padding: 6px 8px;">Word #</th>
                <th style="padding: 6px 8px;">Typed vs Master</th>
                <th style="padding: 6px 8px;">✅ Counted Mistake (Deducted)</th>
                <th style="padding: 6px 8px;">🚫 Not Counted Mistake(s) (0 Deduction)</th>
              </tr>
            </thead>
            <tbody>
              ${multiMistakeList.map((mm, idx) => `
                <tr style="border-bottom: 1px solid rgba(217,119,6,0.18);">
                  <td style="padding: 5px 8px; font-size: 11px; font-weight: 700; color: ${isPdfMode ? '#64748b' : 'var(--text-muted)'};">#${idx + 1} (Word ${mm.pos || '-'})</td>
                  <td style="padding: 5px 8px; font-family: monospace; font-size: 12px;"><s style="color:#f87171; font-weight:800;">${esc(mm.userWord)}</s> → <strong style="color:#10b981;">${esc(mm.refWord)}</strong></td>
                  <td style="padding: 5px 8px; font-size: 11.5px; font-weight: 800; color: ${isPdfMode ? '#b91c1c' : '#f87171'};"><span style="display:inline-block; background:rgba(220,38,38,0.14); color:${isPdfMode ? '#b91c1c' : '#f87171'}; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800; margin-right:4px;">✅ COUNTED</span> ${esc(mm.countedLabel)}</td>
                  <td style="padding: 5px 8px; font-size: 11.5px; font-weight: 700; color: ${isPdfMode ? '#475569' : 'var(--text-muted)'};"><span style="display:inline-block; background:${isPdfMode ? '#e2e8f0' : 'rgba(148,163,184,0.2)'}; color:${isPdfMode ? '#334155' : 'var(--secondary)'}; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:800; margin-right:4px;">🚫 NOT COUNTED (0)</span> ${esc((mm.skippedLabels || []).join(', '))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  const correctPillsHtml = correctList.length > 0
    ? correctList.map(c => `<span class="rp-sc-correct-pill" style="display:inline-block; padding: 2px 7px; margin: 2px; border-radius: 5px; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.35); color: #065f46; font-size: 11px; font-family: monospace; font-weight: 700;">#${c.pos}: ${esc(c.refWord)}</span>`).join('')
    : `<span style="font-size: 11.5px; color: ${isPdfMode ? '#64748b' : 'var(--text-muted)'};">No exact matched words recorded in this attempt.</span>`;

  const verifiedWordsSectionHtml = isPdfMode
    ? `
      <div style="border: 1px solid #86efac; border-top: 3px solid #10b981; border-radius: 10px; padding: 10px 12px; background: #ffffff;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 6px;">
          <strong style="font-size: 12.5px; color: #10b981;">Section H: ✅ Verified Exact Matched Correct Words (${correctList.length} Words)</strong>
          <span style="font-size: 10.5px; font-weight: 700; color: #047857;">0.00 Deduction • 100% Matched with Master Passage</span>
        </div>
        <div style="line-height: 1.6;">
          ${correctPillsHtml}
        </div>
      </div>
    `
    : `
      <details class="rp-sc-verified-details" style="border: 1px solid rgba(16,185,129,0.35); border-top: 3px solid #10b981; border-radius: 10px; padding: 10px 12px; background: var(--background);">
        <summary style="list-style: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; user-select: none;">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <strong style="font-size: 12.5px; color: #10b981;">Section H: ✅ Verified Exact Matched Correct Words (${correctList.length} Words)</strong>
            <span style="font-size: 10.5px; font-weight: 700; color: #34d399;">0.00 Deduction · 100% Matched</span>
          </div>
          <span style="font-size: 11px; font-weight: 800; color: var(--primary); background: rgba(37,99,235,0.1); border: 1px solid rgba(37,99,235,0.22); padding: 3px 10px; border-radius: 8px;">Show verified words ▾</span>
        </summary>
        <div style="max-height: 180px; overflow-y: auto; line-height: 1.6; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--border);">
          ${correctPillsHtml}
        </div>
      </details>
    `;

  return `
    <div style="background: ${isPdfMode ? '#f8fafc' : 'var(--surface)'}; border: 1px solid ${isPdfMode ? '#94a3b8' : 'var(--border)'}; border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden; isolation: isolate;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid ${isPdfMode ? '#cbd5e1' : 'var(--border)'}; padding-bottom: 10px;">
        <div>
          <strong style="font-size: 14px; color: ${isPdfMode ? '#1e3a8a' : 'var(--secondary)'};">
            🔍 Section-Wise Mistake &amp; Correct Word Breakdown (What You Typed vs. Official Master Word)
          </strong>
          <div style="font-size: 11.5px; color: ${isPdfMode ? '#64748b' : 'var(--text-muted)'}; margin-top: 2px;">
            Categories with zero mistakes are summarized below; full comparison tables appear for categories with mistakes.
          </div>
        </div>
      </div>
      ${zeroPillsRowHtml}
      ${nonZeroSections.length > 0 ? `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 10px;">
          ${sectionCardsHtml}
        </div>
      ` : ''}
      ${multiMistakeSectionHtml}
      ${verifiedWordsSectionHtml}
    </div>
  `;
}

export function toggleCompleteUserTypedPassagePanel() {
  const panel = document.getElementById('complete-user-typed-passage-panel');
  const btn = document.getElementById('btn-toggle-complete-user-passage');
  if (!panel) return;
  const isHidden = panel.style.display === 'none' || !panel.style.display;
  panel.style.display = isHidden ? 'block' : 'none';
  if (btn) {
    btn.innerHTML = isHidden
      ? '<i class="fa-solid fa-eye-slash"></i> Hide Complete User Typed Passage'
      : '<i class="fa-solid fa-eye"></i> Show Complete User Typed Passage';
  }
}

export function copyCompleteUserTypedPassageText() {
  const txt = window._lastCompleteUserTypedPassageText || '';
  if (!txt) {
    showToast('No user typed passage available to copy.');
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => {
      showToast('📋 Complete User Typed Passage copied to clipboard!');
    }).catch(() => {
      showToast('Could not copy text automatically.');
    });
  } else {
    showToast('📋 User Typed Passage ready.');
  }
}


function resolvePdfColorVars(rawHtml) {
  return String(rawHtml || '')
    .replace(/\sonclick="[^"]*"/gi, '')
    .replace(/\sonclick='[^']*'/gi, '')
    .replace(/cursor:\s*pointer;?/gi, '')
    .replace(/var\(--danger[^)]*\)/gi, '#dc2626')
    .replace(/var\(--success[^)]*\)/gi, '#059669')
    .replace(/var\(--accent[^)]*\)/gi, '#0891b2')
    .replace(/var\(--primary[^)]*\)/gi, '#2563eb')
    .replace(/var\(--warning[^)]*\)/gi, '#d97706')
    .replace(/var\(--secondary[^)]*\)/gi, '#0f172a')
    .replace(/var\(--text-muted[^)]*\)/gi, '#475569')
    .replace(/var\(--text[^)]*\)/gi, '#0f172a')
    .replace(/var\(--border[^)]*\)/gi, '#cbd5e1')
    .replace(/var\(--surface[^)]*\)/gi, '#ffffff')
    .replace(/var\(--background[^)]*\)/gi, '#f8fafc');
}

export function _normalizeCbtReviewRowsForPdf(d) {
  const rawList = Array.isArray(d?.reviewItems) && d.reviewItems.length > 0
    ? d.reviewItems
    : (Array.isArray(d?.cbtReviewRows) ? d.cbtReviewRows : (Array.isArray(d?.cbtQuestionsReview) ? d.cbtQuestionsReview : []));
  return rawList.map((item, idx) => {
    const qNo = item?.qNo || (idx + 1);
    const qText = String(item?.q || item?.qText || item?.qEn || item?.question || '-').trim();
    const rawOpts = Array.isArray(item?.options) ? item.options : (Array.isArray(item?.optionsEn) ? item.optionsEn : []);
    const resolvedCorrectRaw = item?.correctAnswer ?? item?.correctIndex ?? item?.correctIdx;
    const hasIndexedChoice = resolvedCorrectRaw !== undefined && resolvedCorrectRaw !== null && resolvedCorrectRaw !== '';
    const correctIdx = hasIndexedChoice ? Number(resolvedCorrectRaw) : -1;
    const resolvedUserRaw = item?.userChoice ?? item?.userAns;
    const userIdx = (resolvedUserRaw !== undefined && resolvedUserRaw !== null && resolvedUserRaw !== '' && !Number.isNaN(Number(resolvedUserRaw)))
      ? Number(resolvedUserRaw)
      : -1;
    const options = rawOpts.map((optItem, oIdx) => {
      if (optItem && typeof optItem === 'object') {
        const lbl = String(optItem.label || String.fromCharCode(65 + oIdx));
        return {
          label: lbl,
          text: String(optItem.text ?? optItem.label ?? '').trim(),
          isCorrect: Boolean(optItem.isCorrect || oIdx === correctIdx),
          isSelected: Boolean(optItem.isSelected || (userIdx >= 0 && oIdx === userIdx))
        };
      }
      return {
        label: String.fromCharCode(65 + oIdx),
        text: String(optItem ?? '').trim(),
        isCorrect: oIdx === correctIdx,
        isSelected: userIdx >= 0 && oIdx === userIdx
      };
    });
    const hasAnySelected = options.some((o) => o.isSelected);
    const isUnanswered = hasIndexedChoice
      ? (resolvedUserRaw === undefined || resolvedUserRaw === null || resolvedUserRaw === -1 || resolvedUserRaw === '' || (!hasAnySelected && userIdx < 0))
      : (!hasAnySelected && (!resolvedUserRaw || ['skipped', 'not attempted'].includes(String(resolvedUserRaw).toLowerCase())));
    const isCorrect = hasIndexedChoice
      ? (!isUnanswered && (userIdx === correctIdx || options.some((o) => o.isCorrect && o.isSelected)))
      : (Boolean(item?.isCorrect) || options.some((o) => o.isCorrect && o.isSelected));
    const status = isUnanswered ? 'Skipped' : (isCorrect ? 'Correct' : 'Wrong');
    const rightObj = options.find((o) => o.isCorrect);
    const selObj = options.find((o) => o.isSelected);
    const correctChoiceText = String(item?.correctChoiceText || item?.correctChoice || (rightObj ? `(${rightObj.label}) ${rightObj.text}` : '-'));
    const userChoiceText = isUnanswered
      ? 'Not Attempted'
      : String(item?.userChoiceText || (selObj ? `(${selObj.label}) ${selObj.text}` : String(resolvedUserRaw || 'Not Attempted')));
    const explanation = String(item?.explanation || item?.shortcutTrick || 'Refer to the highlighted correct option above.').trim();
    const section = String(item?.section || '').trim();
    return { qNo, qText, section, options, userChoiceText, correctChoiceText, status, isCorrect, isUnanswered, explanation };
  });
}

async function _loadImageDataUrlForPdf(rawUrl) {
  const cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl || cleanUrl === '-' || cleanUrl === DEFAULT_LOGO_URL) return null;
  if (cleanUrl.startsWith('data:image/')) {
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          const maxDim = 1400;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          c.width = Math.max(1, Math.round((img.naturalWidth || 600) * scale));
          c.height = Math.max(1, Math.round((img.naturalHeight || 400) * scale));
          const ctx = c.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve({ dataUrl: c.toDataURL('image/jpeg', 0.86), width: c.width, height: c.height, format: 'JPEG' });
        } catch (_e) { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = cleanUrl;
    });
  }
  const candidates = [];
  if (isGoogleDriveOrDocsUrl(cleanUrl) && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
    candidates.push(buildProtectedMediaProxyUrl(cleanUrl, 'image'));
  }
  const universal = getUniversalUrl(cleanUrl, 'image');
  if (universal && !candidates.includes(universal)) candidates.push(universal);
  if (cleanUrl.startsWith('http') && !candidates.includes(cleanUrl)) candidates.push(cleanUrl);
  if (cleanUrl.startsWith('http') && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
    const proxied = buildProtectedMediaProxyUrl(cleanUrl, 'image');
    if (proxied && !candidates.includes(proxied)) candidates.push(proxied);
  }
  for (const srcUrl of candidates) {
    const loaded = await new Promise((resolve) => {
      let settled = false;
      const done = (val) => { if (!settled) { settled = true; clearTimeout(timer); resolve(val); } };
      const timer = setTimeout(() => done(null), 5000);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          const maxDim = 1400;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          c.width = Math.max(1, Math.round((img.naturalWidth || 600) * scale));
          c.height = Math.max(1, Math.round((img.naturalHeight || 400) * scale));
          const ctx = c.getContext('2d');
          if (!ctx) return done(null);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          done({ dataUrl: c.toDataURL('image/jpeg', 0.86), width: c.width, height: c.height, format: 'JPEG' });
        } catch (_e) { done(null); }
      };
      img.onerror = () => done(null);
      img.src = srcUrl;
    });
    if (loaded && loaded.dataUrl) return loaded;
  }
  // GitHub Pages / CORS-tainted fallback: fetch image bytes securely via Google Apps Script cloud relay
  if (typeof apiCall === 'function') {
    try {
      const driveId = typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(cleanUrl) : '';
      let relayUrl = cleanUrl;
      if (cleanUrl.startsWith('/api/media-proxy')) {
        try {
          const parsed = new URL(cleanUrl, window.location.origin);
          relayUrl = parsed.searchParams.get('url') || (parsed.searchParams.get('driveId') ? `https://drive.google.com/file/d/${parsed.searchParams.get('driveId')}/view` : cleanUrl);
        } catch (_pErr) {}
      }
      if (driveId || /^https?:\/\//i.test(relayUrl)) {
        const gasImg = await apiCall('getDriveFileBase64', { fileId: driveId || '', fileUrl: relayUrl, url: relayUrl }, true);
        if (gasImg && gasImg.success && (gasImg.dataUrl || gasImg.base64)) {
          const mime = String(gasImg.mimeType || 'image/jpeg').startsWith('image/') ? gasImg.mimeType : 'image/jpeg';
          const dataUri = gasImg.dataUrl && String(gasImg.dataUrl).startsWith('data:image/')
            ? gasImg.dataUrl
            : `data:${mime};base64,${gasImg.base64}`;
          return await _loadImageDataUrlForPdf(dataUri);
        }
      }
    } catch (_gasImgErr) {}
  }
  return null;
}

window.rpHandlePitmanPlateImgError = function (imgEl) {
  if (!imgEl) return;
  const stage = Number(imgEl.dataset.pitFallbackStage || 0);
  const rawUrl = String(imgEl.dataset.rawPitmanUrl || imgEl.getAttribute('src') || '').trim();
  const driveId = typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(rawUrl) : '';
  if (stage === 0 && driveId) {
    imgEl.dataset.pitFallbackStage = '1';
    imgEl.referrerPolicy = 'no-referrer';
    imgEl.src = `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=s1600`;
    return;
  }
  if (stage <= 1 && typeof apiCall === 'function' && (driveId || /^https?:\/\//i.test(rawUrl))) {
    imgEl.dataset.pitFallbackStage = '2';
    apiCall('getDriveFileBase64', { fileId: driveId || '', fileUrl: rawUrl, url: rawUrl }, true)
      .then((res) => {
        if (res && res.success && (res.dataUrl || res.base64)) {
          const mime = String(res.mimeType || 'image/jpeg').startsWith('image/') ? res.mimeType : 'image/jpeg';
          imgEl.src = res.dataUrl && String(res.dataUrl).startsWith('data:image/')
            ? res.dataUrl
            : `data:${mime};base64,${res.base64}`;
        } else if (typeof window.rpHandleImageError === 'function') {
          window.rpHandleImageError(imgEl);
        }
      })
      .catch(() => {
        if (typeof window.rpHandleImageError === 'function') window.rpHandleImageError(imgEl);
      });
    return;
  }
  if (typeof window.rpHandleImageError === 'function') {
    window.rpHandleImageError(imgEl);
  }
};

function _compositeShorthandPadAnnotationImage(baseImg, strokes) {
  if (!baseImg || !baseImg.dataUrl) return null;
  const list = Array.isArray(strokes) ? strokes : [];
  if (list.length === 0) return baseImg;
  try {
    const img = new Image();
    const w = Math.max(1, Number(baseImg.width) || 720);
    const h = Math.max(1, Number(baseImg.height) || 480);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return baseImg;
    return new Promise((resolve) => {
      img.onload = () => {
        try {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          list.forEach((st) => {
            if (!st || typeof st !== 'object') return;
            ctx.save();
            if (st.tool === 'text') {
              ctx.fillStyle = st.color || '#dc2626';
              ctx.font = `bold ${Math.max(18, Math.round(w * 0.025))}px Arial, sans-serif`;
              ctx.fillText(String(st.text || ''), Number(st.x || 0) * w, Number(st.y || 0) * h);
            } else if (Array.isArray(st.points) && st.points.length > 0) {
              ctx.strokeStyle = st.color || '#dc2626';
              ctx.lineWidth = st.tool === 'highlighter' ? Math.max(12, w * 0.022) : Math.max(3, w * 0.005);
              ctx.globalAlpha = st.tool === 'highlighter' ? 0.32 : 0.92;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              st.points.forEach((pt, idx) => {
                const px = Number(pt?.x || 0) * w;
                const py = Number(pt?.y || 0) * h;
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              });
              ctx.stroke();
            }
            ctx.restore();
          });
          resolve({ dataUrl: c.toDataURL('image/jpeg', 0.86), width: w, height: h, format: 'JPEG' });
        } catch (_drawErr) {
          resolve(baseImg);
        }
      };
      img.onerror = () => resolve(baseImg);
      img.src = baseImg.dataUrl;
    });
  } catch (_compErr) {
    return baseImg;
  }
}

async function _prepareScorecardExportData(rawData) {
  const d = rawData && typeof rawData === 'object' ? { ...rawData } : {};
  if (!d.isAudioExam || d.isPitmanExam || d.isCbtExam || d.isCbt) {
    d._padExportSnap = null;
    return d;
  }
  const liveSnap = typeof window.getActiveShorthandPadAnnotationSnapshot === 'function'
    ? window.getActiveShorthandPadAnnotationSnapshot()
    : null;
  const imgUrlCandidate = String(
    (liveSnap && (liveSnap.rawOrigUrl || liveSnap.imageUrl)) ||
    d.shorthandPadUrl ||
    ''
  ).trim();
  const dataUrlCandidate = String(
    (liveSnap && liveSnap.imageUrl && liveSnap.imageUrl.startsWith('data:image/'))
      ? liveSnap.imageUrl
      : ''
  ).trim();
  const strokes = (liveSnap && Array.isArray(liveSnap.strokes))
    ? liveSnap.strokes
    : (Array.isArray(d.shorthandPadStrokes) ? d.shorthandPadStrokes : []);
  const feedbackNote = String(
    liveSnap && liveSnap.feedbackNote !== undefined
      ? liveSnap.feedbackNote
      : (d.shorthandPadNote || '')
  ).trim();
  const annotatedBy = String(
    (liveSnap && liveSnap.annotatedBy) || d.shorthandPadAnnotatedBy || ''
  ).trim();

  d.shorthandPadUrl = dataUrlCandidate || imgUrlCandidate || '';
  d.shorthandPadNote = feedbackNote;
  d.shorthandPadAnnotatedBy = annotatedBy;
  d.shorthandPadStrokes = strokes;
  d.shorthandPadStrokesCount = strokes.length;

  let baseImg = null;
  if (dataUrlCandidate) {
    baseImg = await _loadImageDataUrlForPdf(dataUrlCandidate);
  }
  if (!baseImg && imgUrlCandidate) {
    baseImg = await _loadImageDataUrlForPdf(imgUrlCandidate);
  }
  const finalImg = baseImg ? await _compositeShorthandPadAnnotationImage(baseImg, strokes) : null;
  const hasAny = Boolean(finalImg || feedbackNote || strokes.length > 0);
  d._padExportSnap = hasAny
    ? {
        img: finalImg,
        feedbackNote,
        annotatedBy,
        strokesCount: strokes.length
      }
    : null;
  return d;
}

export function buildOfficialEvaluatedScorecardHtml(d) {
  if (!d) return '';
  const candidateName = d.candidateName || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Registered Candidate');
  const candidateId = d.candidateId || (portalState.currentUser ? (portalState.currentUser.userId || 'RP-STD') : 'RP-STD');
  const candidateBatch = d.candidateBatch || (portalState.currentUser ? (portalState.currentUser.batch || 'RP-Trail') : 'RP-Trail');

  if (d.isCbtExam || d.isCbt) {
    const cbtItems = _normalizeCbtReviewRowsForPdf(d);
    const revCardsHtml = cbtItems.map((qItem) => {
      const statusCol = qItem.isUnanswered ? '#64748b' : (qItem.isCorrect ? '#059669' : '#dc2626');
      const statusBg = qItem.isUnanswered ? '#f1f5f9' : (qItem.isCorrect ? '#ecfdf5' : '#fef2f2');
      const optsHtml = qItem.options.length > 0
        ? `<div class="opt-grid">${qItem.options.map((o) => {
            const cls = o.isCorrect ? 'opt-item opt-correct' : (o.isSelected ? 'opt-item opt-wrong' : 'opt-item');
            const badge = o.isCorrect && o.isSelected
              ? ' [Correct &amp; Selected]'
              : (o.isCorrect ? ' [Correct Answer]' : (o.isSelected ? ' [Your Choice]' : ''));
            return `<div class="${cls}"><strong>(${escapeHtml(o.label)})</strong> ${escapeHtml(o.text)}${badge ? `<span class="opt-tag">${badge}</span>` : ''}</div>`;
          }).join('')}</div>`
        : '';
      const expHtml = qItem.explanation
        ? `<div class="exp-box"><strong>Explanation:</strong> ${escapeHtml(qItem.explanation)}</div>`
        : '';
      return `<div class="q-card">
        <div class="q-head">
          <div class="q-title">Q${escapeHtml(qItem.qNo)}. ${escapeHtml(qItem.qText)}${qItem.section ? ` <span class="sec-chip">${escapeHtml(qItem.section)}</span>` : ''}</div>
          <span class="st-pill" style="color:${statusCol};background:${statusBg};border:1px solid ${statusCol};">${escapeHtml(qItem.status.toUpperCase())}</span>
        </div>
        ${optsHtml}
        <div class="ans-meta"><strong>Your Choice:</strong> ${escapeHtml(qItem.userChoiceText)} &nbsp;|&nbsp; <strong style="color:#059669;">Correct Answer:</strong> ${escapeHtml(qItem.correctChoiceText)}</div>
        ${expHtml}
      </div>`;
    }).join('');
    const cbtMarksVal = d.marksObtained ?? d.cbtCorrect ?? 0;
    const cbtTotalMarksVal = d.totalMarks ?? d.cbtTotalQ ?? 0;
    const cbtPdfQual = d.qualification || evaluateExamQualification({
      examName: d.examNameVal || 'CBT Mock Exam',
      examCategory: 'cbt',
      status: d.status,
      marksObtained: cbtMarksVal,
      totalMarks: cbtTotalMarksVal,
      accuracyPct: d.accuracy,
      isCbt: true
    });
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CBT Official Scorecard - ${escapeHtml(d.examNameVal || 'Exam')}</title><style>*{box-sizing:border-box;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important}body{font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#0f172a;margin:0;padding:16px;line-height:1.5;background:#fff}.hdr{background:linear-gradient(135deg,#1e1b4b,#1d4ed8,#7c3aed);color:#fff;padding:16px 18px;border-radius:12px;margin-bottom:10px}.qual-bar{border:1px solid ${cbtPdfQual.qualified ? '#a7f3d0' : '#fecaca'};background:${cbtPdfQual.qualified ? '#ecfdf5' : '#fef2f2'};color:${cbtPdfQual.qualified ? '#047857' : '#b91c1c'};border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:11px;font-weight:700}.kpi-tbl{width:100%;border-collapse:separate;border-spacing:6px;table-layout:fixed;margin:0 0 14px}.kpi-tbl td{width:25%;padding:9px 6px;background:#f8fafc;border:1px solid #cbd5e1;border-top:3px solid #2563eb;border-radius:8px;text-align:center}.q-card{border:1px solid #cbd5e1;border-radius:9px;padding:10px 12px;margin-bottom:10px;background:#fff;break-inside:avoid;page-break-inside:avoid}.q-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:7px}.q-title{font-size:12px;font-weight:800;color:#0f172a;flex:1;word-break:break-word}.sec-chip{display:inline-block;font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:4px;background:#eef2ff;color:#4338ca;margin-left:5px}.st-pill{font-size:9.5px;font-weight:900;padding:2px 8px;border-radius:999px;white-space:nowrap}.opt-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:7px}.opt-item{font-size:11px;padding:5px 8px;border-radius:6px;border:1px solid #e2e8f0;background:#f8fafc;color:#1e293b;word-break:break-word}.opt-correct{background:#ecfdf5;border-color:#10b981;color:#065f46;font-weight:700}.opt-wrong{background:#fef2f2;border-color:#ef4444;color:#991b1b;font-weight:700}.opt-tag{font-size:9.5px;font-weight:800}.ans-meta{font-size:10.8px;color:#334155;padding-top:4px;border-top:1px dashed #e2e8f0}.exp-box{margin-top:6px;padding:6px 9px;background:#eff6ff;border-left:3px solid #2563eb;border-radius:5px;font-size:10.8px;color:#1e3a8a;word-break:break-word}@media print{@page{size:A4 portrait;margin:10mm}body{padding:0}}</style></head><body><div class="hdr"><h1 style="margin:0;font-size:17px;">RP SKILL | RANJAN PATHSHALA — OFFICIAL CBT SCORECARD</h1><div style="font-size:11.5px;margin-top:6px;">Candidate: <strong>${escapeHtml(candidateName)} (${escapeHtml(candidateId)})</strong> | Batch: <strong>${escapeHtml(candidateBatch)}</strong><br>Exam: <strong>${escapeHtml(d.examNameVal || '-')}</strong> | Category: <strong>${escapeHtml(d.passageTitle || '-')}</strong> | Date: <strong>${escapeHtml(d.submittedTimeStr || d.dateVal || '-')}</strong></div></div><div class="qual-bar"><strong>${escapeHtml(cbtPdfQual.badgeTitle)}</strong> — ${escapeHtml(cbtPdfQual.benchmarkLabel)} · ${escapeHtml(cbtPdfQual.detailText)}</div><table class="kpi-tbl"><tr><td><div style="font-size:9.5px;color:#64748b;font-weight:700;">STATUS</div><div style="font-size:14.5px;font-weight:900;color:${d.status === 'PASSED' || d.status === 'COMPLETED' ? '#059669' : '#dc2626'};">${escapeHtml(cbtPdfQual.label)}</div></td><td><div style="font-size:9.5px;color:#64748b;font-weight:700;">MARKS OBTAINED</div><div style="font-size:14.5px;font-weight:900;color:#7c3aed;">${escapeHtml(cbtMarksVal)} / ${escapeHtml(cbtTotalMarksVal)}</div></td><td><div style="font-size:9.5px;color:#64748b;font-weight:700;">CORRECT / TOTAL</div><div style="font-size:14.5px;font-weight:900;color:#059669;">${escapeHtml(d.cbtCorrect || 0)} / ${escapeHtml(d.cbtTotalQ || 0)}</div></td><td><div style="font-size:9.5px;color:#64748b;font-weight:700;">WRONG / SKIPPED</div><div style="font-size:14.5px;font-weight:900;color:#dc2626;">${escapeHtml(d.cbtWrong || 0)} / ${escapeHtml(d.cbtSkipped || 0)}</div></td></tr></table>${revCardsHtml ? `<h3 style="color:#1e3a8a;margin:10px 0 8px;font-size:13px;">Complete Question-by-Question Answer Key, Options &amp; Explanations (${cbtItems.length} Questions)</h3>${revCardsHtml}` : ''}</body></html>`;
  }

  const scAccNum = Math.max(0, Math.min(100, parseFloat(d.accuracy) || 0));
  const scIsPassed = String(d.status || '').toUpperCase() === 'PASSED';
  const htmlQual = d.qualification || evaluateExamQualification({
    examName: d.ruleName || d.examNameVal || 'Typing / Steno Test',
    examCategory: d.isPitmanExam ? 'pitman' : (d.isAudioExam ? 'audio' : 'typing'),
    status: d.status,
    netWpm: d.netAdmin,
    grossWpm: d.grossAdmin,
    accuracyPct: scAccNum,
    passingCutoffPct: d.passingCutoffPct
  });
  const scCompletionLabel = d.completionLabel || (
    Number(d.totalWordsMaterial) > 0
      ? `${Math.min(100, Math.round((Number(d.totalWordsUser || 0) / Number(d.totalWordsMaterial)) * 100))}%`
      : '0%'
  );
  const pdfMistakeTotals = computeRuleMistakeTotals(
    {
      wrong: d.wrongWordsCount,
      omission: d.wordsLeftCount,
      extra: d.extraWordsCount,
      verbForm: d.verbFormCount,
      singularPlural: d.singularPluralCount,
      capital: d.capitalErrorCount,
      para: d.paraNotChangedCount,
      punct: d.totalPunctErrorCount
    },
    {
      deductWrong: d.deductWrong,
      deductOmission: d.deductOmission,
      deductExtraWord: d.deductExtraWord,
      deductVerbForm: d.deductVerbForm,
      deductSingularPlural: d.deductSingularPlural,
      deductCapital: d.deductCapital,
      deductParaNotChanged: d.deductParaNotChanged,
      deductPunctuation: d.deductPunctuation
    }
  );
  const rawHtmlFull = d.fullMistakes !== undefined ? Number(d.fullMistakes) : pdfMistakeTotals.fullMistakes;
  const rawHtmlHalf = d.halfMistakes !== undefined ? Number(d.halfMistakes) : pdfMistakeTotals.halfMistakes;
  const rawHtmlTotal = d.totalWeightedMistakes !== undefined
    ? Number(d.totalWeightedMistakes)
    : (d.totalPointsDeducted !== undefined && isFinite(Number(d.totalPointsDeducted))
      ? Number(d.totalPointsDeducted)
      : pdfMistakeTotals.totalWeightedMistakes);
  const htmlReconciled = reconcileScorecardErrors({
    fullMistakes: rawHtmlFull,
    halfMistakes: rawHtmlHalf,
    totalWeightedMistakes: rawHtmlTotal
  });
  const scFullMistakes = htmlReconciled.fullMistakes;
  const scHalfMistakes = htmlReconciled.halfMistakes;
  const scTotalMistakes = htmlReconciled.totalWeightedMistakes;
  const scResolvedRuleName = d.ruleName || d.examNameVal || 'Standard Evaluation Rule';
  const safePitmanHtmlImg = (!d.isAudioExam && d.pitmanImageUrl)
    ? (typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(d.pitmanImageUrl, 'image') : d.pitmanImageUrl)
    : '';
  const htmlTopStats = computeTopMistakeAndAccuracySummary(d);
  const htmlSubmittedSingle = formatSingleSubmissionDateTime(d.dateVal, d.submittedTimeStr, d.timestamp || d.Timestamp);
  const htmlTimeTakenClean = formatCleanDurationLabel(extractPureDurationLabel(d.timeTaken || '-'), 0);
  const htmlTimeDurationClean = extractPureDurationLabel(d.timeDuration || '-');

  const safeRefHtml = resolvePdfColorVars(d.annotatedRefHtmlStr || '<span style="color:#64748b;">(Reference passage not available)</span>');
  const safeUserHtml = resolvePdfColorVars(d.annotatedUserHtmlStr || '<span style="color:#64748b;">(No text typed during this test)</span>');

  const htmlIsTrimmed = Boolean(d.isUpToLastReached && Number(d.unreachedWordsCount || 0) > 0);
  const htmlFullWords = Number(d.fullPassageWords || d.totalWordsMaterial || 0);
  const htmlScopeLabel = d.evaluationScopeLabel || (htmlIsTrimmed ? 'Up to Last Reached' : 'Full Passage');
  const htmlUserChars = d.totalStrokesUser ?? 0;
  const htmlCorrectChars = d.correctStrokesUser ?? 0;
  const htmlMarksObt = d.marksObtainedVal ?? '-';
  const htmlMarksTot = d.totalMarksVal ?? '-';
  const htmlExtraWrongCount = Number(d.extraWordsCount || 0) + Number(d.wrongWordsCount || 0);
  const htmlExtraWrongDeduct = (Number(d.extraDeduction || 0) + Number(d.wrongDeduction || 0)).toFixed(2);
  const htmlScoredWordsLabel = d.scScoredWordsLabel || `${d.matchingWords ?? 0}/${d.totalWordsMaterial ?? 0} matched`;
  const htmlMasterHeading = htmlIsTrimmed
    ? `Official Master Passage — Till Last Reached (${escapeHtml(d.totalWordsMaterial)} of ${escapeHtml(htmlFullWords)} Words · ${escapeHtml(d.totalStrokesMaterial ?? 0)} Chars (Strokes))`
    : `Official Master Passage (${escapeHtml(d.totalWordsMaterial)} Words · ${escapeHtml(d.totalStrokesMaterial ?? 0)} Chars (Strokes))`;

  // Typing Stamina strip (if recorded with 2+ minute samples)
  const st = d.staminaSummary;
  let staminaHtml = '';
  if (st && Array.isArray(st.samples) && st.samples.length >= 2) {
    const dropNum = Number(st.dropOff || 0);
    const dropText = dropNum === 0 ? 'Steady Pace' : `−${dropNum} WPM drop`;
    const maxWpm = Math.max(1, ...st.samples.map((s) => Number(s.wpm || 0)));
    const colsHtml = st.samples.map((s) => {
      const pct = Math.max(14, Math.round((Number(s.wpm || 0) / maxWpm) * 100));
      const barCol = s.minute === st.fastestMin ? '#059669' : (s.minute === st.slowestMin && dropNum > 0 ? '#dc2626' : '#2563eb');
      return `<td style="text-align:center;vertical-align:bottom;border:none;padding:2px 3px;">
        <div style="font-size:8.5px;font-weight:800;color:#0f172a;margin-bottom:2px;">${escapeHtml(s.wpm)}</div>
        <div style="height:36px;display:flex;align-items:flex-end;justify-content:center;">
          <div style="width:70%;max-width:22px;height:${pct}%;background:${barCol};border-radius:3px 3px 0 0;"></div>
        </div>
        <div style="font-size:8px;font-weight:700;color:#475569;margin-top:2px;">M${escapeHtml(s.minute)}</div>
      </td>`;
    }).join('');
    staminaHtml = `
      <div class="sec-title">Typing Stamina &amp; Pacing (${escapeHtml(st.minutesCount || st.samples.length)} mins)</div>
      <div style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;background:#f8fafc;margin-bottom:8px;break-inside:avoid;page-break-inside:avoid;">
        <div style="font-size:9.8px;font-weight:800;color:#334155;margin-bottom:6px;">
          Fastest: <span style="color:#059669;">Min ${escapeHtml(st.fastestMin)} (${escapeHtml(st.fastestWpm)} WPM)</span> &nbsp;|&nbsp;
          Slowest: <span style="color:#dc2626;">Min ${escapeHtml(st.slowestMin)} (${escapeHtml(st.slowestWpm)} WPM)</span> &nbsp;|&nbsp;
          ${escapeHtml(dropText)}
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr>${colsHtml}</tr></table>
      </div>
    `;
  }

  // Shorthand Pad Annotation & Faculty Review Note (Audio Dictation ONLY, if applicable)
  const padSnap = d.isAudioExam ? d._padExportSnap : null;
  const padImgSrc = (padSnap && padSnap.img && padSnap.img.dataUrl)
    ? padSnap.img.dataUrl
    : (d.isAudioExam && d.shorthandPadUrl ? (typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(d.shorthandPadUrl, 'image') : d.shorthandPadUrl) : '');
  const padNoteText = String((padSnap && padSnap.feedbackNote) || d.shorthandPadNote || '').trim();
  const padReviewer = String((padSnap && padSnap.annotatedBy) || d.shorthandPadAnnotatedBy || '').trim();
  const padStrokesCnt = Number((padSnap && padSnap.strokesCount) ?? d.shorthandPadStrokesCount ?? 0);
  const shouldShowPadSection = Boolean(d.isAudioExam && (padImgSrc || padNoteText || padStrokesCnt > 0));

  let secNum = 1;
  const specSecNum = secNum++;
  const mistakeSecNum = secNum++;
  const highestSecNum = htmlTopStats.highestMistakeWordsCount > 0 ? secNum++ : 0;
  const pitmanSecNum = safePitmanHtmlImg ? secNum++ : 0;
  const passageSecNum = secNum++;
  const padSecNum = shouldShowPadSection ? secNum++ : 0;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Official Evaluated Scorecard - ${escapeHtml(d.passageTitle || scResolvedRuleName)}</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 14px; line-height: 1.48; background: #ffffff; }
    .hero-card { background: linear-gradient(135deg, #1e1b4b 0%, #1d4ed8 55%, #0d9488 100%); color: #ffffff; padding: 16px 18px; border-radius: 12px; margin-bottom: 10px; }
    .hero-top-tbl { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .hero-top-tbl td { vertical-align: top; border: none; padding: 0; word-break: break-word; }
    .hero-kicker { display: inline-block; padding: 2px 9px; border-radius: 999px; background: rgba(255,255,255,0.18); font-size: 9px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 4px; color: #ffffff; }
    .hero-title { font-size: 16.5px; font-weight: 900; color: #ffffff; margin: 0 0 4px 0; }
    .hero-meta { font-size: 10.6px; color: #e2e8f0; font-weight: 600; line-height: 1.45; }
    .status-badge { display: inline-block; padding: 5px 11px; border-radius: 999px; font-size: 10px; font-weight: 900; color: #ffffff; background: ${scIsPassed ? '#059669' : '#dc2626'}; }
    .formula-chip { display: block; margin-top: 4px; font-size: 9.8px; color: #cbd5e1; font-weight: 700; }
    .meter-wrap { margin-top: 9px; }
    .meter-label-tbl { width: 100%; border-collapse: collapse; margin-bottom: 3px; font-size: 9.8px; font-weight: 700; color: #f8fafc; }
    .meter-label-tbl td { border: none; padding: 0; }
    .meter-track { width: 100%; height: 6.5px; border-radius: 999px; background: rgba(255,255,255,0.22); overflow: hidden; }
    .meter-fill { height: 6.5px; width: ${scAccNum}%; border-radius: 999px; background: ${scIsPassed ? '#34d399' : '#fb7185'}; }
    .kpi-deck-tbl { width: 100%; border-collapse: separate; border-spacing: 6px; table-layout: fixed; margin: 0 0 6px; }
    .kpi-deck-tbl td { width: 33.33%; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 9px; vertical-align: top; }
    .kpi-label { font-size: 8.6px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em; color: #64748b; display: block; }
    .kpi-value { font-size: 14.5px; font-weight: 900; color: #0f172a; display: block; margin: 2px 0; }
    .kpi-sub { font-size: 9.2px; font-weight: 700; color: #475569; display: block; }
    .sec-title { font-size: 10.6px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em; color: #1e3a8a; background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #2563eb; padding: 5px 10px; margin: 10px 0 6px 0; border-radius: 6px; }
    .grid-tbl { width: 100%; border-collapse: separate; border-spacing: 5px; table-layout: fixed; margin: 0 0 5px; }
    .grid-tbl td { background: #f8fafc; border: 1px solid #cbd5e1; padding: 7px 8px; border-radius: 7px; font-size: 10.2px; vertical-align: top; word-break: break-word; }
    .cell-label { font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #64748b; display: block; margin-bottom: 2px; }
    .cell-val { font-size: 10.6px; font-weight: 800; color: #0f172a; }
    .formula-box { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 7px; padding: 6px 10px; margin: 2px 5px 6px; font-size: 9.5px; color: #1e3a8a; line-height: 1.45; }
    .m-card-head { font-size: 9.2px; font-weight: 800; color: #334155; display: block; margin-bottom: 2px; }
    .m-card-count { font-size: 13px; font-weight: 900; display: block; }
    .m-card-meta { font-size: 8.8px; color: #475569; font-weight: 700; display: block; margin-top: 2px; }
    .pitman-plate-box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; background: #ffffff; text-align: center; margin: 6px 0 10px; break-inside: avoid; page-break-inside: avoid; }
    .pitman-plate-box img { max-width: 100%; max-height: 360px; width: auto; height: auto; object-fit: contain; border-radius: 6px; }
    .pad-note-box { margin-top: 8px; padding: 8px 10px; border-radius: 7px; background: #eef2ff; border: 1px solid #c7d2fe; border-left: 4px solid #4f46e5; font-size: 10.4px; color: #1e293b; text-align: left; }
    .legend-bar { padding: 6px 10px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 7px; margin: 7px 0; font-size: 9.4px; font-weight: 700; line-height: 1.75; break-inside: avoid; page-break-inside: avoid; }
    .legend-pill { display: inline-block; padding: 1.5px 6px; border-radius: 4px; margin: 1px 4px 1px 0; }
    .diff-stack-card { width: 100%; border: 1.4px solid #94a3b8; border-radius: 9px; padding: 10px 12px; background: #ffffff; margin: 7px 0 10px 0; word-break: normal; overflow-wrap: break-word; }
    .passage-head { margin: 0 0 6px 0; padding-bottom: 5px; border-bottom: 1.4px solid #e2e8f0; font-size: 11px; font-weight: 900; color: #0f172a; }
    .passage-body { font-size: 11.2px; line-height: 1.85; color: #0f172a; }
    .passage-body-user { font-size: 11px; line-height: 1.85; color: #0f172a; font-family: 'Consolas', 'Courier New', monospace; }
    .hero-card, .kpi-deck-tbl, .grid-tbl { break-inside: avoid; page-break-inside: avoid; }
    .pdf-footer { margin-top: 12px; padding-top: 7px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 9.5px; color: #475569; font-weight: 700; }
    @media print { @page { size: A4 portrait; margin: 10mm; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hero-card">
    <table class="hero-top-tbl">
      <tr>
        <td style="width: 68%; padding-right: 8px;">
          <div class="hero-kicker">RP Skill | Ranjan Pathshala · Evaluated Scorecard</div>
          <h1 class="hero-title">${escapeHtml(d.passageTitle || scResolvedRuleName)}</h1>
          <div class="hero-meta">
            ${escapeHtml(scResolvedRuleName)} &nbsp;·&nbsp;
            ${escapeHtml(candidateName)} (${escapeHtml(candidateBatch)}) &nbsp;·&nbsp;
            ID: <strong>${escapeHtml(candidateId)}</strong><br>
            Submitted: <strong>${escapeHtml(htmlSubmittedSingle || '-')}</strong>
          </div>
        </td>
        <td style="width: 32%; text-align: right;">
          <span class="status-badge">${scIsPassed ? 'QUALIFIED / PASSED' : ('NEEDS IMPROVEMENT (' + escapeHtml(d.status || 'FAILED') + ')')}</span>
          <span class="formula-chip">${escapeHtml(d.wordCountFormula || '1 Space = 1 Word')}</span>
        </td>
      </tr>
    </table>
    <div class="meter-wrap">
      <table class="meter-label-tbl">
        <tr>
          <td>Precision Meter${htmlIsTrimmed ? ` · ${escapeHtml(d.unreachedWordsCount)} of ${escapeHtml(htmlFullWords)} unreached` : ''}</td>
          <td style="text-align: right;">${scAccNum.toFixed(2)}% Rule Accuracy (Cutoff ${escapeHtml(d.passingCutoffPct || 95)}%)</td>
        </tr>
      </table>
      <div class="meter-track"><div class="meter-fill"></div></div>
    </div>
  </div>
  <div style="border:1px solid ${htmlQual.qualified ? '#a7f3d0' : '#fecaca'};background:${htmlQual.qualified ? '#ecfdf5' : '#fef2f2'};color:${htmlQual.qualified ? '#047857' : '#b91c1c'};border-radius:8px;padding:7px 11px;margin-bottom:8px;font-size:10.5px;font-weight:700;">
    <strong>${escapeHtml(htmlQual.badgeTitle)}</strong> — ${escapeHtml(htmlQual.benchmarkLabel)} · ${escapeHtml(htmlQual.detailText)}
  </div>

  <!-- Primary 6-Card KPI Deck (1:1 match with Detailed Scorecard) -->
  <table class="kpi-deck-tbl">
    <tr>
      <td style="border-top: 3px solid #10b981;">
        <span class="kpi-label">Net Speed (Rule Time)</span>
        <span class="kpi-value" style="color: #059669;">${escapeHtml(d.netAdmin)} <small style="font-size:10px;">WPM</small></span>
        <span class="kpi-sub">Gross ${escapeHtml(d.grossAdmin)} WPM · ${escapeHtml(htmlTimeDurationClean)}</span>
      </td>
      <td style="border-top: 3px solid #0284c7;">
        <span class="kpi-label">Net Speed (User Time)</span>
        <span class="kpi-value" style="color: #0369a1;">${escapeHtml(d.netUserTime)} <small style="font-size:10px;">WPM</small></span>
        <span class="kpi-sub">Gross ${escapeHtml(d.grossUserTime)} WPM · ${escapeHtml(htmlTimeTakenClean)}</span>
      </td>
      <td style="border-top: 3px solid #4f46e5;">
        <span class="kpi-label">Rule Accuracy &amp; Marks</span>
        <span class="kpi-value" style="color: #4338ca;">${escapeHtml(d.accuracy)}%</span>
        <span class="kpi-sub">Marks ${escapeHtml(String(htmlMarksObt))} / ${escapeHtml(String(htmlMarksTot))} · ${escapeHtml(htmlScoredWordsLabel)}</span>
      </td>
    </tr>
    <tr>
      <td style="border-top: 3px solid #e11d48;">
        <span class="kpi-label">Total Mistakes</span>
        <span class="kpi-value" style="color: #dc2626;">${scTotalMistakes}</span>
        <span class="kpi-sub">Full ${scFullMistakes} · Half ${scHalfMistakes}</span>
      </td>
      <td style="border-top: 3px solid #10b981;">
        <span class="kpi-label">Exact Words &amp; Completion</span>
        <span class="kpi-value" style="color: #059669;">${escapeHtml(htmlTopStats.accurateWordsCount)} <small style="font-size:10px;color:#475569;">/ ${escapeHtml(htmlTopStats.totalMasterWords)}</small></span>
        <span class="kpi-sub">${escapeHtml(htmlTopStats.accurateWordsPct)} exact · ${escapeHtml(scCompletionLabel)} reached${htmlIsTrimmed ? ` (${escapeHtml(d.unreachedWordsCount)} unreached)` : ''}</span>
      </td>
      <td style="border-top: 3px solid #d97706;">
        <span class="kpi-label">Backspaces</span>
        <span class="kpi-value" style="color: #b45309;">${escapeHtml(d.totalBackspaces || 0)}</span>
        <span class="kpi-sub">Rule: ${escapeHtml(d.backspaceRuleLabel || 'Unlimited')}</span>
      </td>
    </tr>
  </table>

  ${staminaHtml}

  <div class="sec-title">${specSecNum}. Volume &amp; Rule Spec</div>
  <table class="grid-tbl">
    <tr>
      <td style="width:27%;"><span class="cell-label">Evaluated Master</span><span class="cell-val">${escapeHtml(d.totalWordsMaterial)}w${htmlIsTrimmed ? ` / ${escapeHtml(htmlFullWords)}w` : ''} · ${escapeHtml(d.totalStrokesMaterial ?? 0)} Chars</span></td>
      <td style="width:23%;"><span class="cell-label">Typed Volume</span><span class="cell-val">${escapeHtml(d.totalWordsUser)}w · ${escapeHtml(htmlUserChars)} Chars</span></td>
      <td style="width:25%;"><span class="cell-label">Accurate Chars (Strokes)</span><span class="cell-val" style="color:#059669;">${escapeHtml(htmlCorrectChars)} / ${escapeHtml(htmlUserChars)}</span></td>
      <td style="width:25%;"><span class="cell-label">Evaluation Scope</span><span class="cell-val">${escapeHtml(htmlScopeLabel)}</span></td>
    </tr>
  </table>
  <div style="font-size:9.3px;color:#475569;font-weight:700;padding:0 6px 4px;">
    Relaxed ${escapeHtml(String(d.errorRelaxed || '0%'))} (×${escapeHtml(String(d.penaltyWord || '1.0'))}) &nbsp;·&nbsp; ${escapeHtml(d.punctModeLabel || 'All Punctuation')}
  </div>
  ${d.scoringFormulaNote ? `<div class="formula-box"><strong>Scoring Formula:</strong> ${escapeHtml(d.scoringFormulaNote)}</div>` : ''}

  <div class="sec-title">${mistakeSecNum}. Category-Wise Mistake Breakdown</div>
  <table class="grid-tbl">
    <tr>
      <td style="width:25%; border-top:3px solid #dc2626; background:#fff;">
        <span class="m-card-head">Spelling</span>
        <span class="m-card-count" style="color:#dc2626;">${escapeHtml(d.spellingWordsCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductWrong ?? 0)}/word · -${escapeHtml(d.spellingDeduction ?? '0.00')}</span>
      </td>
      <td style="width:25%; border-top:3px solid #7c3aed; background:#fff;">
        <span class="m-card-head">Extra / Wrong (Extra Rule)</span>
        <span class="m-card-count" style="color:#7c3aed;">${htmlExtraWrongCount}</span>
        <span class="m-card-meta">Extra ${escapeHtml(d.extraWordsCount ?? 0)} · Wrong ${escapeHtml(d.wrongWordsCount ?? 0)} · -${escapeHtml(d.deductExtraWord ?? 0)}/word · -${htmlExtraWrongDeduct}</span>
      </td>
      <td style="width:25%; border-top:3px solid #d97706; background:#fff;">
        <span class="m-card-head">Words Left</span>
        <span class="m-card-count" style="color:#d97706;">${escapeHtml(d.wordsLeftCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductOmission ?? 0)}/word · -${escapeHtml(d.wordLeftDeduction ?? '0.00')}</span>
      </td>
      <td style="width:25%; border-top:3px solid #db2777; background:#fff;">
        <span class="m-card-head">Verb Form</span>
        <span class="m-card-count" style="color:#be185d;">${escapeHtml(d.verbFormCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductVerbForm ?? 0)}/word · -${escapeHtml(d.verbFormDeduction ?? '0.00')}</span>
      </td>
    </tr>
    <tr>
      <td style="width:25%; border-top:3px solid #0284c7; background:#fff;">
        <span class="m-card-head">Singular / Plural</span>
        <span class="m-card-count" style="color:#0284c7;">${escapeHtml(d.singularPluralCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductSingularPlural ?? 0)}/word · -${escapeHtml(d.singularPluralDeduction ?? '0.00')}</span>
      </td>
      <td style="width:25%; border-top:3px solid #f59e0b; background:#fff;">
        <span class="m-card-head">Capitalization</span>
        <span class="m-card-count" style="color:#b45309;">${escapeHtml(d.capitalErrorCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductCapital ?? 0)}/word · -${escapeHtml(d.capitalDeduction ?? '0.00')}</span>
      </td>
      <td style="width:25%; border-top:3px solid #0891b2; background:#fff;">
        <span class="m-card-head">Paragraph</span>
        <span class="m-card-count" style="color:#0891b2;">${escapeHtml(d.paraNotChangedCount ?? 0)}</span>
        <span class="m-card-meta">-${escapeHtml(d.deductParaNotChanged ?? 0)}/para · -${escapeHtml(d.paraDeduction ?? '0.00')}</span>
      </td>
      <td style="width:25%; border-top:3px solid #06b6d4; background:#fff;">
        <span class="m-card-head">Punctuation</span>
        <span class="m-card-count" style="color:#0e7490;">${escapeHtml(d.totalPunctErrorCount ?? 0)}</span>
        <span class="m-card-meta">Ext ${escapeHtml(d.punctExtra ?? 0)} · Left ${escapeHtml(d.punctLeft ?? 0)} · Wr ${escapeHtml(d.punctWrong ?? 0)} (-${escapeHtml(d.punctuationDeduction ?? '0.00')})</span>
      </td>
    </tr>
  </table>

  ${highestSecNum ? `
  <div class="sec-title">3. Highest Mistake Words (Lower Mistake Skipped)</div>
  <table class="grid-tbl" style="margin-bottom: 8px;">
    <tr>
      <td style="width:86%; border-left:4px solid #d97706; background:#fffbeb; color:#92400e; font-weight:700; font-size:10.2px;">
        Words with 2+ simultaneous mistakes where a lower mistake was skipped: ${escapeHtml(htmlTopStats.topRepeatedMistakeWords)}
      </td>
      <td style="width:14%; text-align:center; background:#fef3c7; border-color:#f59e0b; color:#b45309; font-size:16px; font-weight:900; vertical-align:middle;">
        ${escapeHtml(htmlTopStats.highestMistakeWordsCount)}
      </td>
    </tr>
  </table>
  ` : ''}

  ${pitmanSecNum ? `
  <div class="sec-title">${pitmanSecNum}. Pitman Shorthand Plate (Exam Image)</div>
  <div class="pitman-plate-box">
    <img src="${escapeHtml(safePitmanHtmlImg)}" crossorigin="anonymous" referrerpolicy="no-referrer" alt="Pitman Shorthand Plate">
  </div>
  ` : ''}

  <div class="legend-bar">
    <strong>Highlight Key:</strong>&nbsp;
    <span class="legend-pill" style="background:rgba(239,68,68,0.2);color:#dc2626;border:1px solid #ef4444;">Spelling</span>
    <span class="legend-pill" style="background:rgba(139,92,246,0.2);color:#7c3aed;border:1px solid #8b5cf6;">Wrong / Extra Word</span>
    <span class="legend-pill" style="background:rgba(236,72,153,0.2);color:#be185d;border:1px solid #ec4899;">Verb Form</span>
    <span class="legend-pill" style="background:rgba(14,165,233,0.2);color:#0369a1;border:1px solid #0ea5e9;">Singular / Plural</span>
    <span class="legend-pill" style="background:rgba(6,182,212,0.2);color:#0891b2;border:1px solid #06b6d4;">Punctuation</span>
    <span class="legend-pill" style="background:rgba(245,158,11,0.22);color:#b45309;border:1px solid #f59e0b;">Capitalization</span>
    <span class="legend-pill" style="background:rgba(239,68,68,0.14);color:#b91c1c;border:1px solid #dc2626;">Word Left</span>
  </div>

  <div class="sec-title">${passageSecNum}. Passage Comparison — Your Transcription &amp; Official Master Passage${htmlIsTrimmed ? ' (Till Last Reached)' : ''}</div>
  <div class="diff-stack-card" style="border-top: 4px solid #2563eb;">
    <div class="passage-head" style="color:#1d4ed8;">Your Transcription (Annotated) — ${escapeHtml(d.totalWordsUser)} Words · ${escapeHtml(htmlUserChars)} Chars (Strokes)</div>
    <div class="passage-body-user">${safeUserHtml}</div>
  </div>
  <div class="diff-stack-card" style="border-top: 4px solid #10b981;">
    <div class="passage-head" style="color:#047857;">${htmlMasterHeading}</div>
    <div class="passage-body">${safeRefHtml}</div>
  </div>

  ${padSecNum ? `
  <div class="sec-title">${padSecNum}. Shorthand Pad Annotation &amp; Reviewed Feedback</div>
  <div class="pitman-plate-box">
    ${padImgSrc ? `<img src="${escapeHtml(padImgSrc)}" crossorigin="anonymous" referrerpolicy="no-referrer" alt="Annotated Shorthand Pad">` : `<div style="font-size:10.5px;color:#64748b;padding:8px;">No shorthand pad photo attached.</div>`}
    ${(padNoteText || padStrokesCnt > 0 || padReviewer) ? `
      <div class="pad-note-box">
        ${padNoteText ? `<div><strong>Faculty Review Note:</strong> ${escapeHtml(padNoteText)}</div>` : ''}
        <div style="font-size:9px;color:#475569;margin-top:3px;font-weight:700;">
          ${padStrokesCnt > 0 ? `Annotations: ${padStrokesCnt} stroke(s)` : 'Reviewed Pad'}
          ${padReviewer ? ` &nbsp;·&nbsp; Reviewed by: ${escapeHtml(padReviewer)}` : ''}
        </div>
      </div>
    ` : ''}
  </div>
  ` : ''}

  <div class="pdf-footer">Officially Verified Evaluation Sheet • RP Skill | Ranjan Pathshala Portal • Generated ${escapeHtml(new Date().toLocaleString())}</div>
</body></html>`;
}

export async function generateDetailedScorecardPdfBase64(d) {
  if (!d) return null;
  await ensurePdfLib();
  if (typeof PDFLib === 'undefined' || !PDFLib.PDFDocument) return null;
  try {
    const pdfDoc = await PDFLib.PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 40;
    const maxW = pageWidth - margin * 2;
    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 42;

    const cleanAscii = (s) => String(s || '').replace(/[^\x20-\x7E\n]/g, ' ').replace(/\s+/g, ' ').trim();
    const normalizePdfLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const ensureSpace = (needed = 24) => {
      if (y - needed < 42) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - 44;
      }
    };
    const renderUnicodeLineOnPage = async (lineStr, size, isBold, color, indent) => {
      try {
        if (typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const scale = 2.5;
            const availW = Math.max(80, maxW - indent);
            const fontSpec = `${isBold ? '700' : '400'} ${Math.round(size * scale)}px "Noto Sans Devanagari", "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
            ctx.font = fontSpec;
            const measured = Math.min(availW * scale, Math.max(20, Math.ceil(ctx.measureText(lineStr).width) + 8));
            const lineH = Math.ceil((size + 5) * scale);
            canvas.width = Math.max(16, Math.ceil(availW * scale));
            canvas.height = Math.max(16, lineH);
            ctx.font = fontSpec;
            const r = Math.round(((color && color.red) || 0.08) * 255);
            const g = Math.round(((color && color.green) || 0.11) * 255);
            const b = Math.round(((color && color.blue) || 0.18) * 255);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.textBaseline = 'top';
            ctx.fillText(lineStr, 0, Math.round(scale * 1.5), canvas.width);
            const dataUrl = canvas.toDataURL('image/png');
            const b64 = dataUrl.split(',')[1] || '';
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let bi = 0; bi < bin.length; bi++) bytes[bi] = bin.charCodeAt(bi);
            const img = await pdfDoc.embedPng(bytes);
            const drawH = size + 4.5;
            const drawW = availW;
            ensureSpace(drawH + 2);
            page.drawImage(img, { x: margin + indent, y: y - drawH + size * 0.85, width: drawW, height: drawH });
            y -= (size + 4.5);
            return true;
          }
        }
      } catch (_uErr) {}
      return false;
    };
    const drawSingleLine = async (lineStr, size, isBold, color, indent) => {
      if (!lineStr) return;
      if (/[^\x20-\x7E]/.test(lineStr)) {
        const rendered = await renderUnicodeLineOnPage(lineStr, size, isBold, color, indent);
        if (rendered) return;
      }
      const f = isBold ? fontBold : fontRegular;
      const safeLine = cleanAscii(lineStr);
      if (!safeLine) return;
      ensureSpace(size + 5);
      page.drawText(safeLine, { x: margin + indent, y, size, font: f, color });
      y -= (size + 4.5);
    };
    const drawWrapped = async (text, size = 9.5, isBold = false, color = PDFLib.rgb(0.08, 0.11, 0.18), indent = 0) => {
      const f = isBold ? fontBold : fontRegular;
      const normalized = normalizePdfLine(text);
      if (!normalized) return;
      const words = normalized.split(' ');
      let line = '';
      const lineLimit = maxW - indent;
      const measureLineWidth = (str) => {
        if (/[^\x20-\x7E]/.test(str)) {
          try {
            if (typeof document !== 'undefined') {
              const c = measureLineWidth._c || (measureLineWidth._c = document.createElement('canvas'));
              const cx = c.getContext('2d');
              if (cx) {
                cx.font = `${isBold ? '700' : '400'} ${size}px "Noto Sans Devanagari", "Plus Jakarta Sans", system-ui, sans-serif`;
                return cx.measureText(str).width;
              }
            }
          } catch (_mErr) {}
          return str.length * size * 0.58;
        }
        return f.widthOfTextAtSize(str, size);
      };
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (measureLineWidth(test) > lineLimit && line) {
          await drawSingleLine(line, size, isBold, color, indent);
          line = w;
        } else {
          line = test;
        }
      }
      if (line) {
        await drawSingleLine(line, size, isBold, color, indent);
        y -= 0.5;
      }
    };

    const candidateName = d.candidateName || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Candidate');
    const candidateId = d.candidateId || (portalState.currentUser ? (portalState.currentUser.userId || 'RP-STD') : 'RP-STD');
    const candidateBatch = d.candidateBatch || (portalState.currentUser ? (portalState.currentUser.batch || 'RP-Trail') : 'RP-Trail');

    const pdfLibSubmittedSingle = formatSingleSubmissionDateTime(d.dateVal, d.submittedTimeStr, d.timestamp || d.Timestamp);
    const pdfLibTimeTaken = extractPureDurationLabel(d.timeTaken || '-');
    const pdfLibTopStats = computeTopMistakeAndAccuracySummary(d);

    page.drawRectangle({ x: margin, y: y - 54, width: maxW, height: 64, color: PDFLib.rgb(0.11, 0.19, 0.48) });
    page.drawText('RP SKILL | RANJAN PATHSHALA - OFFICIAL SCORECARD', { x: margin + 14, y: y - 16, size: 13.5, font: fontBold, color: PDFLib.rgb(1, 1, 1) });
    const candHeaderLine = `Candidate: ${candidateName} (${candidateId})  |  Batch: ${candidateBatch}`;
    if (/[^\x20-\x7E]/.test(candHeaderLine)) {
      const savedY = y;
      y = savedY - 24;
      await renderUnicodeLineOnPage(candHeaderLine, 9.5, false, PDFLib.rgb(0.86, 0.92, 1), 14);
      y = savedY;
    } else {
      page.drawText(cleanAscii(candHeaderLine), { x: margin + 14, y: y - 32, size: 9.5, font: fontRegular, color: PDFLib.rgb(0.86, 0.92, 1) });
    }
    const exHeaderLine = `Exercise: ${d.passageTitle || d.examNameVal || '-'}  |  Rule: ${d.examNameVal || '-'}  |  Submitted: ${pdfLibSubmittedSingle}`;
    if (/[^\x20-\x7E]/.test(exHeaderLine)) {
      const savedY = y;
      y = savedY - 38;
      await renderUnicodeLineOnPage(exHeaderLine, 8.8, false, PDFLib.rgb(0.82, 0.9, 1), 14);
      y = savedY;
    } else {
      page.drawText(cleanAscii(exHeaderLine), { x: margin + 14, y: y - 46, size: 8.8, font: fontRegular, color: PDFLib.rgb(0.82, 0.9, 1) });
    }
    y -= 74;

    if (d.isCbtExam || d.isCbt) {
      const cbtM = d.marksObtained ?? d.cbtCorrect ?? 0;
      const cbtTM = d.totalMarks ?? d.cbtTotalQ ?? 0;
      await drawWrapped(`STATUS: ${d.status || '-'}   |   MARKS: ${cbtM}/${cbtTM}   |   CORRECT: ${d.cbtCorrect || 0}/${d.cbtTotalQ || 0}   |   WRONG: ${d.cbtWrong || 0}   |   SKIPPED: ${d.cbtSkipped || 0}`, 10.5, true, PDFLib.rgb(0.05, 0.36, 0.25));
      y -= 8;
      const cbtItems = _normalizeCbtReviewRowsForPdf(d);
      if (cbtItems.length > 0) {
        await drawWrapped(`COMPLETE QUESTION-BY-QUESTION REVIEW (${cbtItems.length} QUESTIONS)`, 11, true, PDFLib.rgb(0.12, 0.25, 0.65));
        for (const qItem of cbtItems) {
          await drawWrapped(`Q${qItem.qNo} [${qItem.status.toUpperCase()}]: ${qItem.qText}`, 9.2, true, PDFLib.rgb(0.08, 0.11, 0.18));
          for (const o of qItem.options) {
            const tag = o.isCorrect && o.isSelected ? ' [CORRECT & SELECTED]' : (o.isCorrect ? ' [CORRECT]' : (o.isSelected ? ' [YOUR CHOICE]' : ''));
            const col = o.isCorrect ? PDFLib.rgb(0.02, 0.48, 0.32) : (o.isSelected ? PDFLib.rgb(0.75, 0.12, 0.16) : PDFLib.rgb(0.22, 0.27, 0.35));
            await drawWrapped(`(${o.label}) ${o.text}${tag}`, 8.6, o.isCorrect || o.isSelected, col, 12);
          }
          await drawWrapped(`Your Choice: ${qItem.userChoiceText}  |  Correct Answer: ${qItem.correctChoiceText}`, 8.5, true, qItem.isCorrect ? PDFLib.rgb(0.02, 0.48, 0.32) : PDFLib.rgb(0.75, 0.12, 0.16), 8);
          if (qItem.explanation) {
            await drawWrapped(`Explanation: ${qItem.explanation}`, 8.5, false, PDFLib.rgb(0.12, 0.25, 0.58), 8);
          }
          y -= 5;
        }
      }
    } else {
      const pdfLibIsTrimmed = Boolean(d.isUpToLastReached && Number(d.unreachedWordsCount || 0) > 0);
      const pdfLibFullWords = Number(d.fullPassageWords || d.totalWordsMaterial || 0);
      const pdfLibExtraWrongCnt = Number(d.extraWordsCount || 0) + Number(d.wrongWordsCount || 0);
      const pdfLibExtraWrongDed = (Number(d.extraDeduction || 0) + Number(d.wrongDeduction || 0)).toFixed(2);
      const pdfLibUserChars = d.totalStrokesUser ?? 0;
      const pdfLibCorrectChars = d.correctStrokesUser ?? 0;
      const pdfLibMarksObt = d.marksObtainedVal ?? '-';
      const pdfLibMarksTot = d.totalMarksVal ?? '-';
      const pdfLibCompletion = d.completionLabel || (Number(d.totalWordsMaterial) > 0 ? `${Math.min(100, Math.round((Number(d.totalWordsUser || 0) / Number(d.totalWordsMaterial)) * 100))}%` : '0%');
      await drawWrapped(`RESULT: ${d.status || '-'}   |   RULE ACCURACY: ${d.accuracy}% (Cutoff: ${d.passingCutoffPct || 95}%)   |   MARKS: ${pdfLibMarksObt} / ${pdfLibMarksTot}`, 10.2, true, d.status === 'PASSED' ? PDFLib.rgb(0.02, 0.48, 0.32) : PDFLib.rgb(0.75, 0.12, 0.16));
      await drawWrapped(`EXACT WORDS: ${pdfLibTopStats.accurateWordsCount} / ${pdfLibTopStats.totalMasterWords} (${pdfLibTopStats.accurateWordsPct})   |   COMPLETION: ${pdfLibCompletion}   |   BACKSPACES: ${d.totalBackspaces || 0} (${d.backspaceRuleLabel || 'Unlimited'})`, 9.2, true, PDFLib.rgb(0.08, 0.32, 0.55));
      await drawWrapped(`RULE TIME (${extractPureDurationLabel(d.timeDuration)}): Net ${d.netAdmin} WPM | Gross ${d.grossAdmin} WPM   ||   USER TIME (${pdfLibTimeTaken}): Net ${d.netUserTime} WPM | Gross ${d.grossUserTime} WPM`, 9.0, true);
      if (d.staminaSummary && Array.isArray(d.staminaSummary.samples) && d.staminaSummary.samples.length >= 2) {
        const st = d.staminaSummary;
        const dropText = Number(st.dropOff || 0) === 0 ? 'Steady Pace' : `-${st.dropOff} WPM drop`;
        await drawWrapped(`TYPING STAMINA (${st.minutesCount || st.samples.length} mins): Fastest Min ${st.fastestMin} (${st.fastestWpm} WPM) | Slowest Min ${st.slowestMin} (${st.slowestWpm} WPM) | ${dropText}`, 8.8, false, PDFLib.rgb(0.2, 0.25, 0.35));
      }
      y -= 5;
      await drawWrapped('VOLUME & RULE SPEC', 10.5, true, PDFLib.rgb(0.12, 0.25, 0.65));
      await drawWrapped(`Evaluated Master: ${d.totalWordsMaterial}w${pdfLibIsTrimmed ? `/${pdfLibFullWords}w` : ''} (${d.totalStrokesMaterial ?? 0} Chars) | Typed Volume: ${d.totalWordsUser}w (${pdfLibUserChars} Chars) | Accurate Chars (Strokes): ${pdfLibCorrectChars} / ${pdfLibUserChars}`, 8.8, false);
      await drawWrapped(`Evaluation Scope: ${d.evaluationScopeLabel || (pdfLibIsTrimmed ? 'Up to Last Reached' : 'Full Passage')} | Formula: ${d.wordCountFormula || '1 Space = 1 Word'} | Relaxed: ${d.errorRelaxed || '0%'} (x${d.penaltyWord || '1.0'}) | Punct Mode: ${d.punctModeLabel || 'All Punctuation'}`, 8.6, false);
      if (d.scoringFormulaNote) {
        await drawWrapped(`Scoring Formula: ${d.scoringFormulaNote}`, 8.4, false, PDFLib.rgb(0.12, 0.25, 0.58));
      }
      y -= 5;
      await drawWrapped('CATEGORY-WISE MISTAKE BREAKDOWN', 10.5, true, PDFLib.rgb(0.12, 0.25, 0.65));
      await drawWrapped(`Spelling: ${d.spellingWordsCount ?? 0} (-${d.deductWrong ?? 0}/word, -${d.spellingDeduction ?? '0.00'}) | Extra / Wrong (Extra Rule): ${pdfLibExtraWrongCnt} (Extra ${d.extraWordsCount ?? 0}, Wrong ${d.wrongWordsCount ?? 0}, -${d.deductExtraWord ?? 0}/word, -${pdfLibExtraWrongDed})`, 8.8, false);
      await drawWrapped(`Words Left: ${d.wordsLeftCount ?? 0} (-${d.deductOmission ?? 0}/word, -${d.wordLeftDeduction ?? '0.00'}) | Verb Form: ${d.verbFormCount ?? 0} (-${d.deductVerbForm ?? 0}/word, -${d.verbFormDeduction ?? '0.00'})`, 8.8, false);
      await drawWrapped(`Singular / Plural: ${d.singularPluralCount ?? 0} (-${d.deductSingularPlural ?? 0}/word, -${d.singularPluralDeduction ?? '0.00'}) | Capitalization: ${d.capitalErrorCount ?? 0} (-${d.deductCapital ?? 0}/word, -${d.capitalDeduction ?? '0.00'})`, 8.8, false);
      await drawWrapped(`Paragraph: ${d.paraNotChangedCount ?? 0} (-${d.deductParaNotChanged ?? 0}/para, -${d.paraDeduction ?? '0.00'}) | Punctuation: ${d.totalPunctErrorCount ?? 0} (Ext ${d.punctExtra ?? 0}, Left ${d.punctLeft ?? 0}, Wr ${d.punctWrong ?? 0}, -${d.punctuationDeduction ?? '0.00'})`, 8.8, false);
      if (Number(pdfLibTopStats.highestMistakeWordsCount || 0) > 0) {
        y -= 4;
        await drawWrapped('HIGHEST MISTAKE WORDS (LOWER MISTAKE SKIPPED)', 10.2, true, PDFLib.rgb(0.7, 0.33, 0.04));
        await drawWrapped(`Count: ${pdfLibTopStats.highestMistakeWordsCount} (${pdfLibTopStats.topRepeatedMistakeWords})`, 8.8, true, PDFLib.rgb(0.47, 0.21, 0.06), 8);
      }
      if (!d.isAudioExam && d.pitmanImageUrl) {
        try {
          const pitImg = await _loadImageDataUrlForPdf(d.pitmanImageUrl);
          if (pitImg && pitImg.dataUrl) {
            const b64Part = pitImg.dataUrl.split(',')[1] || '';
            const bin = atob(b64Part);
            const imgBytes = new Uint8Array(bin.length);
            for (let bi = 0; bi < bin.length; bi++) imgBytes[bi] = bin.charCodeAt(bi);
            const isPngImg = (imgBytes[0] === 0x89 && imgBytes[1] === 0x50) || /^data:image\/png/i.test(pitImg.dataUrl);
            const embedded = isPngImg ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
            const maxImgH = 220;
            const scale = Math.min(maxW / Math.max(1, pitImg.width), maxImgH / Math.max(1, pitImg.height));
            const drawW = Math.max(40, pitImg.width * scale);
            const drawH = Math.max(30, pitImg.height * scale);
            y -= 6;
            await drawWrapped('PITMAN SHORTHAND PLATE (EXAM IMAGE)', 10.5, true, PDFLib.rgb(0.12, 0.25, 0.65));
            ensureSpace(drawH + 14);
            page.drawImage(embedded, { x: margin + (maxW - drawW) / 2, y: y - drawH, width: drawW, height: drawH });
            y -= (drawH + 10);
          }
        } catch (_pitEmbedErr) {}
      }
      y -= 8;
      await drawWrapped(`YOUR TRANSCRIPTION (ANNOTATED) - ${d.totalWordsUser ?? 0} WORDS - ${pdfLibUserChars} CHARS (STROKES)`, 10.5, true, PDFLib.rgb(0.11, 0.31, 0.85));
      await drawWrapped(String(d.userText || '(No text typed)').slice(0, 25000), 8.8, false, PDFLib.rgb(0.1, 0.14, 0.22));
      y -= 8;
      const pdfLibMasterTxt = String((pdfLibIsTrimmed && d.reachedRefText) ? d.reachedRefText : (d.refText || '(No master passage)')).slice(0, 25000);
      await drawWrapped(pdfLibIsTrimmed ? `OFFICIAL MASTER PASSAGE (TILL LAST REACHED: ${d.totalWordsMaterial} OF ${pdfLibFullWords} WORDS - ${d.totalStrokesMaterial ?? 0} CHARS (STROKES))` : `OFFICIAL MASTER PASSAGE (${d.totalWordsMaterial || 0} WORDS - ${d.totalStrokesMaterial ?? 0} CHARS (STROKES))`, 10.5, true, PDFLib.rgb(0.02, 0.47, 0.34));
      await drawWrapped(pdfLibMasterTxt, 8.8, false, PDFLib.rgb(0.15, 0.2, 0.3));
      if (d.isAudioExam) {
        const padSnap = d._padExportSnap;
        const padImg = (padSnap && padSnap.img && padSnap.img.dataUrl)
          ? padSnap.img
          : (d.shorthandPadUrl ? await _loadImageDataUrlForPdf(d.shorthandPadUrl) : null);
        const padNoteText = String((padSnap && padSnap.feedbackNote) || d.shorthandPadNote || '').trim();
        const padReviewer = String((padSnap && padSnap.annotatedBy) || d.shorthandPadAnnotatedBy || '').trim();
        const padStrokesCnt = Number((padSnap && padSnap.strokesCount) ?? d.shorthandPadStrokesCount ?? 0);
        if (padImg || padNoteText || padStrokesCnt > 0) {
          y -= 8;
          drawWrapped('SHORTHAND PAD ANNOTATION & REVIEWED FEEDBACK', 10.5, true, PDFLib.rgb(0.26, 0.22, 0.79));
          if (padImg && padImg.dataUrl) {
            try {
              const b64Part = padImg.dataUrl.split(',')[1] || '';
              const bin = atob(b64Part);
              const imgBytes = new Uint8Array(bin.length);
              for (let bi = 0; bi < bin.length; bi++) imgBytes[bi] = bin.charCodeAt(bi);
              const embeddedPad = /png/i.test(padImg.format || '') ? await pdfDoc.embedPng(imgBytes) : await pdfDoc.embedJpg(imgBytes);
              const maxImgH = 240;
              const scale = Math.min(maxW / Math.max(1, padImg.width), maxImgH / Math.max(1, padImg.height));
              const drawW = Math.max(40, padImg.width * scale);
              const drawH = Math.max(30, padImg.height * scale);
              ensureSpace(drawH + 14);
              page.drawImage(embeddedPad, { x: margin + (maxW - drawW) / 2, y: y - drawH, width: drawW, height: drawH });
              y -= (drawH + 8);
            } catch (_padEmbedErr) {}
          }
          if (padNoteText) {
            drawWrapped(`Faculty Review Note: ${padNoteText}`, 8.9, true, PDFLib.rgb(0.12, 0.16, 0.28), 6);
          }
          if (padStrokesCnt > 0 || padReviewer) {
            drawWrapped(`${padStrokesCnt > 0 ? `Annotations: ${padStrokesCnt} stroke(s)` : 'Reviewed Pad'}${padReviewer ? ` | Reviewed by: ${padReviewer}` : ''}`, 8.4, false, PDFLib.rgb(0.28, 0.33, 0.41), 6);
          }
        }
      }
    }

    const pdfBytes = await pdfDoc.save();
    let binary = '';
    for (let i = 0; i < pdfBytes.length; i++) binary += String.fromCharCode(pdfBytes[i]);
    const base64 = btoa(binary);
    const safeName = `RP_Skill_Scorecard_${String(d.passageTitle || d.examNameVal || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}.pdf`;
    return { base64, bytes: pdfBytes, fileName: safeName };
  } catch (err) {
    console.warn('PDFLib scorecard build failed:', err);
    return null;
  }
}

let _rpTransferOverlayAutoTimer = null;
let _rpTransferOverlayEscHandler = null;

function showScorecardTransferOverlay(mode = 'download', titleText = '', subtitleText = '') {
  try {
    hideScorecardTransferOverlay(0);
    const isEmail = mode === 'email';
    const overlay = document.createElement('div');
    overlay.id = 'rp-scorecard-transfer-overlay';
    overlay.innerHTML = `
      <div class="rp-transfer-card">
        <div class="rp-transfer-icon-ring ${isEmail ? 'is-email' : 'is-download'}">
          <i class="fa-solid ${isEmail ? 'fa-paper-plane' : 'fa-file-arrow-down'}"></i>
        </div>
        <h3 id="rp-transfer-title" style="margin:0 0 6px; font-size:18px; font-weight:900; color:var(--secondary);">${escapeHtml(titleText || (isEmail ? 'Emailing PDF Scorecard...' : 'Downloading Official PDF...'))}</h3>
        <p id="rp-transfer-sub" style="margin:0; font-size:12.5px; color:var(--text-muted); font-weight:600; line-height:1.5;">${escapeHtml(subtitleText || (isEmail ? 'Preparing your color-coded scorecard PDF and dispatching to your email.' : 'Rendering color-coded scorecard layout and saving PDF to your device.'))}</p>
        <div class="rp-transfer-progress-track">
          <div class="rp-transfer-progress-bar"></div>
        </div>
        <button type="button" id="rp-transfer-bg-btn" class="btn btn-secondary btn-sm" style="margin-top:14px; font-size:11.5px; padding:6px 14px;" onclick="const ov=document.getElementById('rp-scorecard-transfer-overlay'); if(ov) ov.remove();">${isEmail ? 'Send in Background' : 'Hide'}</button>
      </div>
    `;
    document.body.appendChild(overlay);
    _rpTransferOverlayEscHandler = (ev) => {
      if (ev.key === 'Escape') hideScorecardTransferOverlay(0);
    };
    document.addEventListener('keydown', _rpTransferOverlayEscHandler);
    _rpTransferOverlayAutoTimer = setTimeout(() => hideScorecardTransferOverlay(0), 28000);
  } catch (_e) {}
}

function updateScorecardTransferOverlayDone(isSuccess, doneTitle, doneSub) {
  try {
    const ring = document.querySelector('#rp-scorecard-transfer-overlay .rp-transfer-icon-ring');
    const titleEl = document.getElementById('rp-transfer-title');
    const subEl = document.getElementById('rp-transfer-sub');
    const track = document.querySelector('#rp-scorecard-transfer-overlay .rp-transfer-progress-track');
    const bgBtn = document.getElementById('rp-transfer-bg-btn');
    if (ring) {
      ring.style.background = isSuccess ? 'linear-gradient(135deg,#10b981,#059669)' : 'linear-gradient(135deg,#ef4444,#dc2626)';
      ring.innerHTML = `<i class="fa-solid ${isSuccess ? 'fa-circle-check' : 'fa-circle-exclamation'}" style="animation:none;"></i>`;
    }
    if (titleEl) titleEl.textContent = doneTitle || (isSuccess ? 'Completed!' : 'Could Not Complete');
    if (subEl) subEl.textContent = doneSub || '';
    if (track) track.style.display = 'none';
    if (bgBtn) bgBtn.style.display = 'none';
  } catch (_e) {}
}

function hideScorecardTransferOverlay(delayMs = 0) {
  const removeNow = () => {
    if (_rpTransferOverlayAutoTimer) {
      clearTimeout(_rpTransferOverlayAutoTimer);
      _rpTransferOverlayAutoTimer = null;
    }
    if (_rpTransferOverlayEscHandler) {
      document.removeEventListener('keydown', _rpTransferOverlayEscHandler);
      _rpTransferOverlayEscHandler = null;
    }
    const el = document.getElementById('rp-scorecard-transfer-overlay');
    if (el) el.remove();
  };
  if (delayMs > 0) setTimeout(removeNow, delayMs);
  else removeNow();
}

function _getScorecardPdfCacheKey(d) {
  if (!d || typeof d !== 'object') return '';
  const padUrlSig = d.shorthandPadUrl
    ? (String(d.shorthandPadUrl).length > 80 ? `${String(d.shorthandPadUrl).slice(0, 40)}:${String(d.shorthandPadUrl).length}` : String(d.shorthandPadUrl))
    : '';
  const staminaSig = (d.staminaSummary && Array.isArray(d.staminaSummary.samples))
    ? `${d.staminaSummary.samples.length}:${d.staminaSummary.dropOff ?? ''}`
    : '';
  return [
    d.isCbt || d.isCbtExam ? 'cbt' : 'steno',
    d.passageTitle || '',
    d.examNameVal || '',
    d.dateVal || '',
    d.submittedTimeStr || '',
    d.accuracy ?? '',
    d.netAdmin ?? '',
    d.totalWordsUser ?? '',
    d.fullMistakes ?? '',
    d.halfMistakes ?? '',
    d.totalWeightedMistakes ?? '',
    d.marksObtained ?? '',
    d.marksObtainedVal ?? '',
    d.shorthandPadNote || '',
    d.shorthandPadStrokesCount ?? 0,
    padUrlSig,
    staminaSig
  ].join('|');
}

function _getReconciledMistakesForExport(d) {
  if (!d || typeof d !== 'object') {
    return reconcileScorecardErrors({ fullMistakes: 0, halfMistakes: 0, totalWeightedMistakes: 0 });
  }
  const totals = computeRuleMistakeTotals(
    {
      spelling: d.spellingWordsCount,
      wrong: d.wrongWordsCount,
      omission: d.wordsLeftCount,
      extra: d.extraWordsCount,
      verbForm: d.verbFormCount,
      singularPlural: d.singularPluralCount,
      capital: d.capitalErrorCount,
      para: d.paraNotChangedCount,
      punct: d.totalPunctErrorCount
    },
    {
      deductWrong: d.deductWrong,
      deductOmission: d.deductOmission,
      deductExtraWord: d.deductExtraWord,
      deductVerbForm: d.deductVerbForm,
      deductSingularPlural: d.deductSingularPlural,
      deductCapital: d.deductCapital,
      deductParaNotChanged: d.deductParaNotChanged,
      deductPunctuation: d.deductPunctuation
    }
  );
  const rawFull = d.fullMistakes !== undefined ? Number(d.fullMistakes) : totals.fullMistakes;
  const rawHalf = d.halfMistakes !== undefined ? Number(d.halfMistakes) : totals.halfMistakes;
  const rawTotal = d.totalWeightedMistakes !== undefined
    ? Number(d.totalWeightedMistakes)
    : (d.totalPointsDeducted !== undefined && isFinite(Number(d.totalPointsDeducted))
      ? Number(d.totalPointsDeducted)
      : totals.totalWeightedMistakes);
  return reconcileScorecardErrors({
    fullMistakes: rawFull,
    halfMistakes: rawHalf,
    totalWeightedMistakes: rawTotal
  });
}

export async function dispatchActiveScorecardPdf(_channel = 'email') {
  if (window._rpScorecardEmailInFlight) {
    showToast('Emailing your PDF scorecard in background — please wait a moment.');
    return;
  }
  const rawExportData = window._lastEvaluatedSheetExportData;
  if (!rawExportData) {
    showToast('⚠️ Open a Detailed Scorecard first to email its PDF.');
    return;
  }
  const user = portalState.currentUser || {};
  const userEmail = String(user.email || '').trim();
  if (!userEmail || !userEmail.includes('@')) {
    showToast('⚠️ No valid email address found on your profile. Please update your profile email first.');
    return;
  }

  window._rpScorecardEmailInFlight = true;
  try {
  showScorecardTransferOverlay('email', 'Emailing PDF Scorecard...', `Preparing & sending Official Scorecard PDF to ${userEmail}`);
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const d = await _prepareScorecardExportData(rawExportData);
  const safeFileName = `RP_Skill_Scorecard_${String(d.passageTitle || d.examNameVal || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}.pdf`;
  const cacheKey = _getScorecardPdfCacheKey(d);
  const reconciled = _getReconciledMistakesForExport(d);

  let pdfBase64 = '';
  let fallbackHtml = '';
  if (window._rpCachedScorecardPdf && window._rpCachedScorecardPdf.key === cacheKey) {
    if (window._rpCachedScorecardPdf.base64) {
      pdfBase64 = window._rpCachedScorecardPdf.base64;
    } else if (window._rpCachedScorecardPdf.pdf) {
      try {
        const dataUri = window._rpCachedScorecardPdf.pdf.output('datauristring');
        const commaIdx = dataUri.indexOf(',');
        pdfBase64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
        if (pdfBase64) window._rpCachedScorecardPdf.base64 = pdfBase64;
      } catch (_cachedOutErr) {
        pdfBase64 = '';
      }
    }
  }

  if (!pdfBase64) {
    try {
      const cbtSample = _normalizeCbtReviewRowsForPdf(d)
        .map((r) => `${r.qText} ${r.options.map((o) => o.text).join(' ')} ${r.explanation}`)
        .join(' ');
      const sampleText = `${d.passageTitle || ''} ${d.examNameVal || ''} ${d.annotatedUserHtmlStr || ''} ${d.annotatedRefHtmlStr || ''} ${cbtSample}`;
      if (!_rpHasUnsupportedPdfScript(sampleText)) {
        const built = await buildFastVectorScorecardPdfDoc(d, { includeBase64: true });
        if (built && built.base64) {
          pdfBase64 = built.base64;
          window._rpCachedScorecardPdf = { key: cacheKey, pdf: built.pdf, base64: pdfBase64 };
        }
      } else {
        const htmlDoc = String(buildOfficialEvaluatedScorecardHtml(d) || '');
        let clientB64 = await exportHtmlDocumentToPdf(htmlDoc, safeFileName, '', '', { returnBase64Only: true, silent: true });
        if (typeof clientB64 === 'string' && clientB64.length > 4500000) {
          // Re-render large Hindi/bilingual scorecards at lighter scale so Gmail PDF attachment stays complete under size cap
          clientB64 = await exportHtmlDocumentToPdf(htmlDoc, safeFileName, '', '', { returnBase64Only: true, silent: true, scale: 0.85, jpegQuality: 0.64 });
        }
        if (typeof clientB64 === 'string' && clientB64.length > 100 && clientB64.length <= 4800000) {
          pdfBase64 = clientB64;
          window._rpCachedScorecardPdf = { key: cacheKey, pdf: null, base64: pdfBase64 };
        } else if (htmlDoc.length <= 450000) {
          fallbackHtml = htmlDoc;
        }
      }
    } catch (_vecEmailErr) {
      pdfBase64 = '';
    }
  }

  if (!pdfBase64 && !fallbackHtml) {
    try {
      const fullHtml = String(buildOfficialEvaluatedScorecardHtml(d) || '');
      if (fullHtml.length <= 450000) {
        fallbackHtml = fullHtml;
      }
    } catch (_htmlErr) {
      fallbackHtml = '';
    }
  }

  const resolvePublicEmailPitmanUrl = (raw) => {
    const s = String(raw || '').trim();
    if (!s || s === '-' || s === DEFAULT_LOGO_URL) return '';
    const dId = typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(s) : '';
    if (dId) return `https://lh3.googleusercontent.com/d/${dId}=s1600`;
    if (s.startsWith('/api/media-proxy')) {
      try {
        const u = new URL(s, window.location.origin);
        const qd = u.searchParams.get('driveId') || '';
        if (qd) return `https://lh3.googleusercontent.com/d/${encodeURIComponent(qd)}=s1600`;
        const qu = u.searchParams.get('url') || '';
        if (/^https?:\/\//i.test(qu)) return qu;
      } catch (_e) {}
    }
    return /^https?:\/\//i.test(s) ? s : '';
  };
  const emailPitmanUrl = (!d.isAudioExam && d.isPitmanExam)
    ? resolvePublicEmailPitmanUrl(d.pitmanPublicImageUrl || d.pitmanRawImageUrl || d.pitmanImageUrl || '')
    : '';
  d.pitmanImageUrl = emailPitmanUrl || '';
  const emailTopStats = computeTopMistakeAndAccuracySummary(d);
  const emailSubmittedSingle = formatSingleSubmissionDateTime(d.dateVal, d.submittedTimeStr, d.timestamp || d.Timestamp);
  const emailTimeTakenClean = extractPureDurationLabel(d.timeTaken || '-');
  const compactCbtReviewForEmail = (d.isCbt || d.isCbtExam)
    ? _normalizeCbtReviewRowsForPdf(d).map((r) => ({
        qNo: r.qNo,
        section: r.section,
        q: r.qText,
        options: r.options.map((o) => ({ label: o.label, text: o.text, isCorrect: o.isCorrect, isSelected: o.isSelected })),
        userChoiceText: r.userChoiceText,
        correctChoiceText: r.correctChoiceText,
        status: r.status,
        explanation: r.explanation
      }))
    : undefined;

    const res = await apiCall('sendScorecardPdf', {
      channel: 'email',
      pdfFileName: safeFileName,
      pdfBase64,
      scorecardHtml: fallbackHtml,
      userId: user.userId || '',
      userName: user.name || 'Student',
      email: userEmail,
      batch: user.batch || '',
      pitmanImageUrl: d.pitmanImageUrl || '',
      hasPdfAttachment: Boolean(pdfBase64),
      scorecardData: {
        examName: d.examNameVal || '',
        examCategory: d.examCategory || (d.isPitmanExam ? 'pitman' : (d.isAudioExam ? 'audio' : '')),
        isPitmanExam: Boolean(d.isPitmanExam && !d.isAudioExam),
        isAudioExam: Boolean(d.isAudioExam && !d.isPitmanExam),
        passageTitle: d.passageTitle || d.examNameVal || '',
        dateVal: d.dateVal || '',
        submittedTimeStr: emailSubmittedSingle,
        status: d.status || '',
        accuracy: d.accuracy || 0,
        passingCutoffPct: d.passingCutoffPct ?? 95,
        marksObtainedVal: d.marksObtainedVal,
        totalMarksVal: d.totalMarksVal,
        completionLabel: d.completionLabel || '',
        evaluationScopeLabel: d.evaluationScopeLabel || '',
        scoringFormulaNote: d.scoringFormulaNote || '',
        accurateWordsCount: d.accurateWordsCount ?? emailTopStats.accurateWordsCount,
        totalMasterWords: d.totalMasterWords ?? emailTopStats.totalMasterWords,
        accurateWordsLabel: d.accurateWordsLabel || emailTopStats.accurateWordsLabel,
        highestMistakeWordsCount: emailTopStats.highestMistakeWordsCount,
        highestMistakeCategoryLabel: emailTopStats.highestMistakeCategoryLabel,
        topRepeatedMistakeWords: emailTopStats.topRepeatedMistakeWords,
        repeatedMistakeWordsList: emailTopStats.repeatedMistakeWordsList,
        netSpeed: d.netAdmin || 0,
        grossSpeed: d.grossAdmin || 0,
        netUserSpeed: d.netUserTime || 0,
        grossUserSpeed: d.grossUserTime || 0,
        totalMistakes: reconciled.totalWeightedMistakes,
        fullMistakes: reconciled.fullMistakes,
        halfMistakes: reconciled.halfMistakes,
        mistakesDisplay: reconciled.displayLabel,
        spellingError: d.spellingWordsCount ?? 0,
        spellingDeduction: d.spellingDeduction ?? '0.00',
        wrongTyped: d.wrongWordsCount ?? 0,
        wrongWordDeduction: d.wrongDeduction ?? '0.00',
        extraDeduction: d.extraDeduction ?? '0.00',
        wordLeftDeduction: d.wordLeftDeduction ?? '0.00',
        verbFormDeduction: d.verbFormDeduction ?? '0.00',
        singularPluralDeduction: d.singularPluralDeduction ?? '0.00',
        capitalDeduction: d.capitalDeduction ?? '0.00',
        paraDeduction: d.paraDeduction ?? '0.00',
        punctuationDeduction: d.punctuationDeduction ?? '0.00',
        deductWrong: d.deductWrong ?? 0,
        deductExtraWord: d.deductExtraWord ?? 0,
        deductOmission: d.deductOmission ?? 0,
        deductVerbForm: d.deductVerbForm ?? 0,
        deductSingularPlural: d.deductSingularPlural ?? 0,
        deductCapital: d.deductCapital ?? 0,
        deductParaNotChanged: d.deductParaNotChanged ?? 0,
        deductPunctuation: d.deductPunctuation ?? 0,
        wordsLeftCount: d.wordsLeftCount ?? 0,
        extraWordsCount: d.extraWordsCount ?? 0,
        verbFormCount: d.verbFormCount ?? 0,
        singularPluralCount: d.singularPluralCount ?? 0,
        capitalErrorCount: d.capitalErrorCount ?? 0,
        paraNotChangedCount: d.paraNotChangedCount ?? 0,
        totalPunctErrorCount: d.totalPunctErrorCount ?? 0,
        punctExtra: d.punctExtra ?? 0,
        punctLeft: d.punctLeft ?? 0,
        punctWrong: d.punctWrong ?? 0,
        punctModeLabel: d.punctModeLabel || 'All Punctuation',
        wordCountFormula: d.wordCountFormula || '1 Space = 1 Word',
        errorRelaxed: d.errorRelaxed || '0%',
        penaltyWord: d.penaltyWord || '1.0',
        totalWordsMaterial: d.totalWordsMaterial ?? 0,
        totalWordsUser: d.totalWordsUser ?? 0,
        totalStrokesMaterial: d.totalStrokesMaterial ?? 0,
        totalStrokesUser: d.totalStrokesUser ?? 0,
        correctStrokesUser: d.correctStrokesUser ?? 0,
        matchingWords: d.matchingWords ?? 0,
        totalBackspaces: d.totalBackspaces ?? 0,
        backspaceRuleLabel: d.backspaceRuleLabel || 'Unlimited',
        isUpToLastReached: Boolean(d.isUpToLastReached && Number(d.unreachedWordsCount || 0) > 0),
        fullPassageWords: d.fullPassageWords ?? d.totalWordsMaterial ?? 0,
        unreachedWordsCount: d.unreachedWordsCount ?? 0,
        timeDuration: extractPureDurationLabel(d.timeDuration || '-'),
        timeTaken: emailTimeTakenClean,
        isCbtExam: Boolean(d.isCbt || d.isCbtExam),
        marksObtained: d.marksObtained ?? d.cbtCorrect ?? 0,
        totalMarks: d.totalMarks ?? d.cbtTotalQ ?? 0,
        cbtCorrect: d.cbtCorrect || 0,
        cbtWrong: d.cbtWrong || 0,
        cbtSkipped: d.cbtSkipped || 0,
        cbtTotalQ: d.cbtTotalQ || 0,
        cbtQuestionsReview: compactCbtReviewForEmail,
        // Avoid dumping full passages into JSON when client already attached the complete PDF
        userTranscription: (!pdfBase64 && !d.isCbt && !d.isCbtExam) ? String(d.userText || '').slice(0, 25000) : '',
        referenceText: (!pdfBase64 && !d.isCbt && !d.isCbtExam) ? String((d.isUpToLastReached && d.reachedRefText) ? d.reachedRefText : (d.refText || '')).slice(0, 25000) : '',
        shorthandPadUrl: (d.isAudioExam && !d.isPitmanExam && /^https?:\/\//i.test(String(d.shorthandPadUrl || ''))) ? String(d.shorthandPadUrl) : '',
        shorthandPadNote: (d.isAudioExam && !d.isPitmanExam) ? String(d.shorthandPadNote || '').slice(0, 2000) : '',
        shorthandPadAnnotatedBy: (d.isAudioExam && !d.isPitmanExam) ? String(d.shorthandPadAnnotatedBy || '').slice(0, 120) : '',
        shorthandPadStrokesCount: (d.isAudioExam && !d.isPitmanExam) ? Number(d.shorthandPadStrokesCount || 0) : 0,
        pitmanImageUrl: d.pitmanImageUrl || ''
      }
    }, true);

    if (res && res.success) {
      updateScorecardTransferOverlayDone(true, 'Scorecard PDF Emailed!', `Sent successfully to ${userEmail}`);
      hideScorecardTransferOverlay(950);
      showToast(`✅ ${res.message || ('Official Color-Coded Scorecard PDF sent to ' + userEmail + '!')}`);
    } else {
      updateScorecardTransferOverlayDone(false, 'Email Failed', (res && res.message) || 'Could not send PDF email.');
      hideScorecardTransferOverlay(1200);
      showToast(`⚠️ ${(res && res.message) || 'Could not send PDF email. Please try again.'}`);
    }
  } catch (err) {
    hideScorecardTransferOverlay(0);
    showToast('⚠️ Could not send PDF email. Please try again.');
  } finally {
    window._rpScorecardEmailInFlight = false;
  }
}

let _jsPdfModulePromise = null;
function _loadJsPdfModule() {
  if (!_jsPdfModulePromise) {
    _jsPdfModulePromise = import('jspdf').catch((err) => {
      _jsPdfModulePromise = null;
      throw err;
    });
  }
  return _jsPdfModulePromise;
}

function _prewarmJsPdfModule() {
  if (_jsPdfModulePromise) return;
  const run = () => { _loadJsPdfModule().catch(() => {}); };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 900 });
  } else {
    setTimeout(run, 120);
  }
}

function _rpHasUnsupportedPdfScript(text) {
  return hasUnsupportedPdfScript(text);
}

function _rpCleanPdfText(text) {
  return cleanPdfAsciiText(text);
}

function _rpParseCssColorToRgb(colorStr, fallback = [15, 23, 42]) {
  const s = String(colorStr || '').trim().toLowerCase();
  if (!s) return fallback;
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return fallback;
}

function _rpExtractAnnotatedTokens(htmlStr) {
  const resolved = resolvePdfColorVars(htmlStr || '');
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${resolved}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  const tokens = [];

  const walk = (node, styleCtx) => {
    if (!node) return;
    if (node.nodeType === 3) {
      const raw = String(node.nodeValue || '');
      if (!raw) return;
      const parts = raw.split(/(\n)/);
      for (const part of parts) {
        if (part === '\n') {
          tokens.push({ newline: true });
        } else {
          const words = part.split(/\s+/).filter(Boolean);
          for (const w of words) {
            tokens.push({
              text: _rpCleanPdfText(w),
              fg: styleCtx.fg,
              bg: styleCtx.bg,
              bold: styleCtx.bold,
              strike: styleCtx.strike
            });
          }
        }
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    if (tag === 'BR') {
      tokens.push({ newline: true });
      return;
    }
    const isBlock = tag === 'P' || tag === 'DIV';
    if (isBlock && tokens.length > 0 && !tokens[tokens.length - 1].newline) {
      tokens.push({ newline: true });
    }
    const nextCtx = { ...styleCtx };
    const st = node.getAttribute('style') || '';
    const colorM = st.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    if (colorM) nextCtx.fg = _rpParseCssColorToRgb(colorM[1], nextCtx.fg);
    const bgM = st.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
    if (bgM && !/transparent|none/i.test(bgM[1])) {
      const parsedBg = _rpParseCssColorToRgb(bgM[1], null);
      if (parsedBg) {
        // Blend soft alpha tint over white for crisp PDF readability
        const alphaM = bgM[1].match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)/i);
        const a = alphaM ? Math.min(1, Math.max(0.08, parseFloat(alphaM[1]) || 0.2)) : 0.22;
        nextCtx.bg = [
          Math.round(255 * (1 - a) + parsedBg[0] * a),
          Math.round(255 * (1 - a) + parsedBg[1] * a),
          Math.round(255 * (1 - a) + parsedBg[2] * a)
        ];
      }
    }
    if (tag === 'STRONG' || tag === 'B' || /font-weight\s*:\s*(bold|[6-9]00)/i.test(st)) nextCtx.bold = true;
    if (tag === 'S' || tag === 'DEL' || /line-through/i.test(st)) nextCtx.strike = true;

    for (const child of Array.from(node.childNodes)) {
      walk(child, nextCtx);
    }
    if (isBlock && tokens.length > 0 && !tokens[tokens.length - 1].newline) {
      tokens.push({ newline: true });
    }
  };

  walk(root, { fg: [15, 23, 42], bg: null, bold: false, strike: false });
  return tokens.filter((t) => t.newline || t.text);
}

export async function buildFastVectorScorecardPdfDoc(rawData, opts = {}) {
  const { jsPDF } = await _loadJsPdfModule();
  const includeBase64 = opts && typeof opts === 'object' && opts.includeBase64 === false ? false : true;
  const d = rawData && typeof rawData === 'object' ? rawData : {};
  const safeNum = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 12;

  const ensureSpace = (needed = 12) => {
    if (y + needed > pageH - 14) {
      pdf.addPage();
      y = 14;
    }
  };

  const drawSectionBar = (title) => {
    ensureSpace(11);
    pdf.setFillColor(239, 246, 255);
    pdf.setDrawColor(191, 219, 254);
    pdf.roundedRect(margin, y, contentW, 7, 1.5, 1.5, 'FD');
    pdf.setFillColor(37, 99, 235);
    pdf.rect(margin, y, 1.8, 7, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(30, 58, 138);
    pdf.text(_rpCleanPdfText(title).toUpperCase(), margin + 4.2, y + 4.7);
    y += 9.5;
  };

  const candidateName = d.candidateName || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Candidate');
  const candidateId = d.candidateId || (portalState.currentUser ? (portalState.currentUser.userId || '-') : '-');
  const candidateBatch = d.candidateBatch || (portalState.currentUser ? (portalState.currentUser.batch || 'General') : 'General');

  if (d.isCbt || d.isCbtExam) {
    const isPassed = d.status === 'PASSED' || d.status === 'COMPLETED';
    const cbtItems = _normalizeCbtReviewRowsForPdf(d);
    const titleLines = pdf.splitTextToSize(_rpCleanPdfText(d.examNameVal || 'CBT Examination'), contentW - 8);
    const metaLine1 = pdf.splitTextToSize(_rpCleanPdfText(`Candidate: ${candidateName} (${candidateId}) | Batch: ${candidateBatch}`), contentW - 8);
    const cbtSubmittedSingle = formatSingleSubmissionDateTime(d.dateVal, d.submittedTimeStr, d.timestamp || d.Timestamp);
    const metaLine2 = pdf.splitTextToSize(_rpCleanPdfText(`Category: ${d.passageTitle || '-'} | Duration: ${extractPureDurationLabel(d.timeDuration || '-')} | Submitted: ${cbtSubmittedSingle}`), contentW - 8);
    const hdrH = 12 + titleLines.length * 5.2 + metaLine1.length * 4 + metaLine2.length * 4 + 4;
    pdf.setFillColor(30, 27, 75);
    pdf.roundedRect(margin, y, contentW, hdrH, 3, 3, 'F');
    pdf.setFillColor(isPassed ? 16 : 244, isPassed ? 185 : 63, isPassed ? 129 : 94);
    pdf.rect(margin + 3, y, contentW - 6, 1.3, 'F');
    pdf.setTextColor(191, 219, 254);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.text('RP SKILL | RANJAN PATHSHALA - OFFICIAL CBT SCORECARD', margin + 4, y + 6);
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(11.5);
    pdf.text(titleLines, margin + 4, y + 11.5);
    let my = y + 11.5 + titleLines.length * 5.2;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(226, 232, 240);
    pdf.text(metaLine1, margin + 4, my);
    my += metaLine1.length * 4;
    pdf.text(metaLine2, margin + 4, my);
    y += hdrH + 4;

    const cbtMarksVal = d.marksObtained ?? d.cbtCorrect ?? 0;
    const cbtTotalMarksVal = d.totalMarks ?? d.cbtTotalQ ?? 0;
    const cards = [
      { k: 'STATUS', v: String(d.status || '-'), c: isPassed ? [5, 150, 105] : [220, 38, 38] },
      { k: 'MARKS OBTAINED', v: `${cbtMarksVal} / ${cbtTotalMarksVal}`, c: [124, 58, 237] },
      { k: 'CORRECT / TOTAL', v: `${d.cbtCorrect || 0} / ${d.cbtTotalQ || 0}`, c: [5, 150, 105] },
      { k: 'WRONG / SKIPPED', v: `${d.cbtWrong || 0} / ${d.cbtSkipped || 0}`, c: [220, 38, 38] }
    ];
    const cw = (contentW - 6) / 4;
    cards.forEach((card, i) => {
      const cx = margin + i * (cw + 2);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(203, 213, 225);
      pdf.roundedRect(cx, y, cw, 15, 2, 2, 'FD');
      pdf.setFillColor(card.c[0], card.c[1], card.c[2]);
      pdf.rect(cx, y, cw, 1.3, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(card.k, cx + cw / 2, y + 5.2, { align: 'center' });
      pdf.setFontSize(10);
      pdf.setTextColor(card.c[0], card.c[1], card.c[2]);
      pdf.text(_rpCleanPdfText(card.v), cx + cw / 2, y + 11.6, { align: 'center' });
    });
    y += 19;

    if (cbtItems.length > 0) {
      drawSectionBar(`Complete Question-by-Question Answer Key, Options & Explanations (${cbtItems.length} Questions)`);
      cbtItems.forEach((r) => {
        const qHeader = `Q${r.qNo}. ${r.qText}${r.section ? ` [${r.section}]` : ''}`;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.4);
        const qLines = pdf.splitTextToSize(_rpCleanPdfText(qHeader), contentW - 26);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.8);
        const optBlocks = r.options.map((o) => {
          const tag = o.isCorrect && o.isSelected
            ? ' [Correct & Your Choice]'
            : (o.isCorrect ? ' [Correct Answer]' : (o.isSelected ? ' [Your Choice]' : ''));
          const lines = pdf.splitTextToSize(_rpCleanPdfText(`(${o.label}) ${o.text}${tag}`), contentW - 12);
          return { o, lines };
        });

        const ansSummary = _rpCleanPdfText(`Your Choice: ${r.userChoiceText}   |   Correct Answer: ${r.correctChoiceText}`);
        const ansLines = pdf.splitTextToSize(ansSummary, contentW - 8);

        const expLines = r.explanation
          ? pdf.splitTextToSize(_rpCleanPdfText(`Explanation: ${r.explanation}`), contentW - 10)
          : [];

        const qH = qLines.length * 4.1;
        const optH = optBlocks.reduce((acc, ob) => acc + ob.lines.length * 3.7 + 1.2, 0);
        const ansH = ansLines.length * 3.7 + 2;
        const expH = expLines.length > 0 ? (expLines.length * 3.7 + 4.5) : 0;
        const blockH = Math.max(14, 4.5 + qH + (optH > 0 ? optH + 1.5 : 0) + ansH + expH + 2.5);

        ensureSpace(Math.min(blockH + 3, pageH - 30));
        const cardTopY = y;
        const cardStartPage = pdf.getNumberOfPages();
        const stCol = r.isCorrect ? [5, 150, 105] : (r.isUnanswered ? [100, 116, 139] : [220, 38, 38]);

        // If a single question with long explanation fits on one page, draw framed box; otherwise flow cleanly
        if (cardTopY + blockH <= pageH - 14) {
          pdf.setFillColor(255, 255, 255);
          pdf.setDrawColor(203, 213, 225);
          pdf.roundedRect(margin, cardTopY, contentW, blockH, 1.8, 1.8, 'FD');
          pdf.setFillColor(stCol[0], stCol[1], stCol[2]);
          pdf.rect(margin, cardTopY, 1.8, blockH, 'F');
        }

        // Status pill top-right
        pdf.setFillColor(stCol[0], stCol[1], stCol[2]);
        pdf.roundedRect(pageW - margin - 21, cardTopY + 2.2, 18.5, 5, 1.5, 1.5, 'F');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.5);
        pdf.setTextColor(255, 255, 255);
        pdf.text(r.status.toUpperCase(), pageW - margin - 11.75, cardTopY + 5.6, { align: 'center' });

        // Question text
        let cy = cardTopY + 5.2;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.4);
        pdf.setTextColor(15, 23, 42);
        qLines.forEach((ln) => {
          if (cy + 5 > pageH - 14) {
            pdf.addPage();
            cy = 16;
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8.4);
            pdf.setTextColor(15, 23, 42);
          }
          pdf.text(ln, margin + 4, cy);
          cy += 4.1;
        });
        cy += 1;

        // Options (A/B/C/D)
        optBlocks.forEach(({ o, lines }) => {
          const oh = lines.length * 3.7 + 1.2;
          if (cy + oh > pageH - 14) {
            pdf.addPage();
            cy = 16;
          }
          if (o.isCorrect) {
            pdf.setFillColor(236, 253, 245);
            pdf.roundedRect(margin + 4, cy - 2.9, contentW - 8, oh, 1, 1, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setTextColor(6, 95, 70);
          } else if (o.isSelected) {
            pdf.setFillColor(254, 242, 242);
            pdf.roundedRect(margin + 4, cy - 2.9, contentW - 8, oh, 1, 1, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setTextColor(185, 28, 28);
          } else {
            pdf.setFont('helvetica', 'normal');
            pdf.setTextColor(51, 65, 85);
          }
          pdf.setFontSize(7.8);
          lines.forEach((ol) => {
            pdf.text(ol, margin + 6, cy);
            cy += 3.7;
          });
          cy += 1.2;
        });

        // Answer summary line
        if (cy + ansH > pageH - 14) {
          pdf.addPage();
          cy = 16;
        }
        cy += 0.8;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(stCol[0], stCol[1], stCol[2]);
        ansLines.forEach((al) => {
          pdf.text(al, margin + 4, cy);
          cy += 3.7;
        });

        // Explanation box
        if (expLines.length > 0) {
          const eh = expLines.length * 3.7 + 3.2;
          if (cy + eh > pageH - 14) {
            pdf.addPage();
            cy = 16;
          }
          pdf.setFillColor(239, 246, 255);
          pdf.setDrawColor(191, 219, 254);
          pdf.roundedRect(margin + 4, cy - 2.4, contentW - 8, eh, 1.2, 1.2, 'FD');
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7.6);
          pdf.setTextColor(30, 58, 138);
          expLines.forEach((el) => {
            if (cy + 4.5 > pageH - 14) {
              pdf.addPage();
              cy = 16;
              pdf.setFont('helvetica', 'normal');
              pdf.setFontSize(7.6);
              pdf.setTextColor(30, 58, 138);
            }
            pdf.text(el, margin + 6, cy + 0.6);
            cy += 3.7;
          });
          cy += 2.5;
        }

        y = pdf.getNumberOfPages() === cardStartPage
          ? Math.max(cardTopY + blockH + 2.5, cy + 2.5)
          : (cy + 3);
      });
    }
  } else {
    const scAccNum = Math.max(0, Math.min(100, parseFloat(d.accuracy) || 0));
    const scIsPassed = String(d.status || '').toUpperCase() === 'PASSED';
    const scCompletionLabel = d.completionLabel || (
      Number(d.totalWordsMaterial) > 0
        ? `${Math.min(100, Math.round((Number(d.totalWordsUser || 0) / Number(d.totalWordsMaterial)) * 100))}%`
        : '0%'
    );
    const pdfMistakeTotals = computeRuleMistakeTotals(
      {
        spelling: d.spellingWordsCount,
        wrong: d.wrongWordsCount,
        omission: d.wordsLeftCount,
        extra: d.extraWordsCount,
        verbForm: d.verbFormCount,
        singularPlural: d.singularPluralCount,
        capital: d.capitalErrorCount,
        para: d.paraNotChangedCount,
        punct: d.totalPunctErrorCount
      },
      {
        deductWrong: d.deductWrong,
        deductOmission: d.deductOmission,
        deductExtraWord: d.deductExtraWord,
        deductVerbForm: d.deductVerbForm,
        deductSingularPlural: d.deductSingularPlural,
        deductCapital: d.deductCapital,
        deductParaNotChanged: d.deductParaNotChanged,
        deductPunctuation: d.deductPunctuation
      }
    );
    const rawFullMistakes = d.fullMistakes !== undefined ? Number(d.fullMistakes) : pdfMistakeTotals.fullMistakes;
    const rawHalfMistakes = d.halfMistakes !== undefined ? Number(d.halfMistakes) : pdfMistakeTotals.halfMistakes;
    const rawTotalMistakes = d.totalWeightedMistakes !== undefined
      ? Number(d.totalWeightedMistakes)
      : (d.totalPointsDeducted !== undefined && isFinite(Number(d.totalPointsDeducted))
        ? Number(d.totalPointsDeducted)
        : pdfMistakeTotals.totalWeightedMistakes);
    const reconciledErrors = reconcileScorecardErrors({
      fullMistakes: rawFullMistakes,
      halfMistakes: rawHalfMistakes,
      totalWeightedMistakes: rawTotalMistakes
    });
    const scFullMistakes = reconciledErrors.fullMistakes;
    const scHalfMistakes = reconciledErrors.halfMistakes;
    const scTotalMistakes = reconciledErrors.totalWeightedMistakes;
    const scResolvedRuleName = d.ruleName || d.examNameVal || 'Standard Evaluation Rule';
    const scSubmittedClean = formatSingleSubmissionDateTime(d.dateVal, d.submittedTimeStr, d.submissionTime || d.timestamp || d.Timestamp);
    const vecTimeTakenClean = formatCleanDurationLabel(extractPureDurationLabel(d.timeTaken || '-'), 0);
    const vecTimeDurationClean = extractPureDurationLabel(d.timeDuration || '-');
    const vecTopStats = computeTopMistakeAndAccuracySummary(d);
    const vecIsTrimmed = Boolean(d.isUpToLastReached && Number(d.unreachedWordsCount || 0) > 0);
    const vecFullWords = safeNum(d.fullPassageWords || d.totalWordsMaterial, 0);
    const vecScopeLabel = d.evaluationScopeLabel || (vecIsTrimmed
      ? `Up to Last Reached`
      : `Full Passage`);
    const vecUserChars = safeNum(d.totalStrokesUser, 0);
    const vecCorrectChars = safeNum(d.correctStrokesUser, 0);
    const vecMasterChars = safeNum(d.totalStrokesMaterial, 0);
    const vecMarksObt = d.marksObtainedVal ?? '-';
    const vecMarksTot = d.totalMarksVal ?? '-';
    const vecScoredWordsLabel = d.scScoredWordsLabel || `${safeNum(d.matchingWords, 0)}/${safeNum(d.totalWordsMaterial, 0)} matched`;
    const vecExtraWrongCnt = safeNum(d.extraWordsCount, 0) + safeNum(d.wrongWordsCount, 0);
    const vecExtraWrongDed = (safeNum(d.extraDeduction, 0) + safeNum(d.wrongDeduction, 0)).toFixed(2);
    const scRankStats = (() => {
      try {
        const allHist = Array.isArray(portalState.globalData?.testHistory) ? portalState.globalData.testHistory : (Array.isArray(portalState.testHistoryData) ? portalState.testHistoryData : []);
        const curExamNorm = String(d.passageTitle || d.examNameVal || '').trim().toLowerCase();
        const peerRows = allHist.filter(h => {
          const ex = String(h.ExamName || h.examName || '').trim().toLowerCase();
          return !curExamNorm || ex === curExamNorm || ex.includes(curExamNorm) || curExamNorm.includes(ex);
        }).map(h => ({
          userId: String(h.UserID || h.userId || ''),
          batch: String(h.Batch || h.batch || 'RP-Trail'),
          score: Number(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0)
        }));
        peerRows.push({
          userId: String(candidateId || 'GUEST'),
          batch: String(candidateBatch || 'RP-Trail'),
          score: Number(d.accuracy || 0)
        });
        return computeBatchAndAllIndiaPercentile(peerRows, String(candidateId || 'GUEST'), String(candidateBatch || 'RP-Trail'));
      } catch (_e) { return null; }
    })();
    const rankBannerPart = scRankStats && scRankStats.allIndiaTotal > 1
      ? ` | Batch #${scRankStats.batchRank}/${scRankStats.batchTotal} | All-India #${scRankStats.allIndiaRank}/${scRankStats.allIndiaTotal}`
      : '';

    // Dynamic-height Branded Hero Header (1:1 with Detailed Scorecard)
    const statusLabel = scIsPassed ? 'QUALIFIED / PASSED' : `NEEDS IMPROVEMENT (${String(d.status || 'FAILED').toUpperCase()})`;
    const badgeW = 50;
    const leftTextW = contentW - badgeW - 10;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11.4);
    const heroTitleLines = pdf.splitTextToSize(_rpCleanPdfText(d.passageTitle || scResolvedRuleName), leftTextW);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    const heroMetaLines = pdf.splitTextToSize(
      _rpCleanPdfText(`${scResolvedRuleName} | ${candidateName} (${candidateBatch}) | ID: ${candidateId} | Submitted: ${scSubmittedClean}${rankBannerPart}`),
      contentW - 8
    );

    const headerTopH = Math.max(18, 8.2 + heroTitleLines.length * 4.9) + heroMetaLines.length * 3.8 + 3.5;
    const meterH = 10.5;
    const heroTotalH = headerTopH + meterH + 2.5;

    pdf.setFillColor(23, 37, 84);
    pdf.roundedRect(margin, y, contentW, heroTotalH, 3, 3, 'F');
    pdf.setFillColor(scIsPassed ? 16 : 244, scIsPassed ? 185 : 63, scIsPassed ? 129 : 94);
    pdf.rect(margin + 3, y, contentW - 6, 1.3, 'F');

    pdf.setTextColor(191, 219, 254);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.0);
    pdf.text('RP SKILL | RANJAN PATHSHALA - EVALUATED SCORECARD', margin + 4, y + 5.6);

    pdf.setFillColor(scIsPassed ? 5 : 220, scIsPassed ? 150 : 38, scIsPassed ? 105 : 38);
    pdf.roundedRect(pageW - margin - badgeW - 3, y + 3.0, badgeW, 6.4, 3, 3, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(6.4);
    pdf.text(_rpCleanPdfText(statusLabel), pageW - margin - 3 - badgeW / 2, y + 7.1, { align: 'center', maxWidth: badgeW - 3 });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.6);
    pdf.setTextColor(203, 213, 225);
    pdf.text(_rpCleanPdfText(d.wordCountFormula || '1 Space = 1 Word'), pageW - margin - 4, y + 12.6, { align: 'right', maxWidth: badgeW + 6 });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11.4);
    pdf.setTextColor(255, 255, 255);
    pdf.text(heroTitleLines, margin + 4, y + 11.4);

    const metaY = y + 11.4 + heroTitleLines.length * 4.9 + 0.5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(226, 232, 240);
    pdf.text(heroMetaLines, margin + 4, metaY);

    // Precision Meter bar inside hero
    const meterY = y + headerTopH + 1.2;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.0);
    pdf.setTextColor(241, 245, 249);
    const meterLeftTxt = `Precision Meter${vecIsTrimmed ? ` - ${safeNum(d.unreachedWordsCount, 0)} of ${vecFullWords} unreached` : ''}`;
    pdf.text(_rpCleanPdfText(meterLeftTxt), margin + 4, meterY + 2.6);
    pdf.text(_rpCleanPdfText(`${scAccNum.toFixed(2)}% Rule Accuracy (Cutoff ${safeNum(d.passingCutoffPct, 95)}%)`), pageW - margin - 4, meterY + 2.6, { align: 'right' });
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin + 4, meterY + 4.3, contentW - 8, 2.5, 1.1, 1.1, 'F');
    pdf.setFillColor(scIsPassed ? 52 : 251, scIsPassed ? 211 : 113, scIsPassed ? 153 : 133);
    pdf.roundedRect(margin + 4, meterY + 4.3, Math.max(2, ((contentW - 8) * scAccNum) / 100), 2.5, 1.1, 1.1, 'F');
    y += heroTotalH + 3.5;

    // Primary 6-Card KPI Deck (3x2 — 1:1 match with Detailed Scorecard)
    const kpis = [
      { k: 'NET SPEED (RULE TIME)', v: `${safeNum(d.netAdmin, 0)} WPM`, s: `Gross ${safeNum(d.grossAdmin, 0)} WPM - ${vecTimeDurationClean}`, c: [5, 150, 105] },
      { k: 'NET SPEED (USER TIME)', v: `${safeNum(d.netUserTime, 0)} WPM`, s: `Gross ${safeNum(d.grossUserTime, 0)} WPM - ${vecTimeTakenClean}`, c: [2, 132, 199] },
      { k: 'RULE ACCURACY & MARKS', v: `${safeNum(d.accuracy, 0)}%`, s: `Marks ${vecMarksObt} / ${vecMarksTot} - ${vecScoredWordsLabel}`, c: [79, 70, 229] },
      { k: 'TOTAL MISTAKES', v: `${scTotalMistakes}`, s: `Full ${scFullMistakes} - Half ${scHalfMistakes}`, c: [220, 38, 38] },
      { k: 'EXACT WORDS & COMPLETION', v: `${safeNum(vecTopStats.accurateWordsCount, 0)} / ${safeNum(vecTopStats.totalMasterWords, 0)}`, s: `${vecTopStats.accurateWordsPct} exact - ${scCompletionLabel} reached`, c: [5, 150, 105] },
      { k: 'BACKSPACES', v: `${safeNum(d.totalBackspaces, 0)}`, s: `Rule: ${d.backspaceRuleLabel || 'Unlimited'}`, c: [217, 119, 6] }
    ];
    const kw = (contentW - 4) / 3;
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      ensureSpace(17);
      for (let cIdx = 0; cIdx < 3; cIdx++) {
        const kp = kpis[rIdx * 3 + cIdx];
        const kx = margin + cIdx * (kw + 2);
        pdf.setFillColor(248, 250, 252);
        pdf.setDrawColor(203, 213, 225);
        pdf.roundedRect(kx, y, kw, 14.8, 1.8, 1.8, 'FD');
        pdf.setFillColor(kp.c[0], kp.c[1], kp.c[2]);
        pdf.rect(kx, y, kw, 1.3, 'F');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.2);
        pdf.setTextColor(100, 116, 139);
        pdf.text(kp.k, kx + 3, y + 4.6);
        pdf.setFontSize(10.0);
        pdf.setTextColor(kp.c[0], kp.c[1], kp.c[2]);
        pdf.text(_rpCleanPdfText(kp.v), kx + 3, y + 9.4);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.3);
        pdf.setTextColor(71, 85, 105);
        pdf.text(_rpCleanPdfText(kp.s), kx + 3, y + 13.0, { maxWidth: kw - 6 });
      }
      y += 16.6;
    }
    y += 1.5;

    // Optional Typing Stamina & Pacing bar strip
    const st = d.staminaSummary;
    if (st && Array.isArray(st.samples) && st.samples.length >= 2) {
      const dropNum = safeNum(st.dropOff, 0);
      const dropText = dropNum === 0 ? 'Steady Pace' : `-${dropNum} WPM drop`;
      drawSectionBar(`Typing Stamina & Pacing (${st.minutesCount || st.samples.length} mins)`);
      ensureSpace(22);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(203, 213, 225);
      pdf.roundedRect(margin, y, contentW, 20.5, 1.6, 1.6, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.1);
      pdf.setTextColor(51, 65, 85);
      pdf.text(_rpCleanPdfText(`Fastest: Min ${st.fastestMin} (${st.fastestWpm} WPM)  |  Slowest: Min ${st.slowestMin} (${st.slowestWpm} WPM)  |  ${dropText}`), margin + 3.5, y + 4.6);
      const maxWpm = Math.max(1, ...st.samples.map((s) => safeNum(s.wpm, 0)));
      const slotW = (contentW - 8) / st.samples.length;
      const barBaseY = y + 16.4;
      const maxBarH = 8.2;
      st.samples.forEach((s, idx) => {
        const wpmVal = safeNum(s.wpm, 0);
        const barH = Math.max(1.2, (wpmVal / maxWpm) * maxBarH);
        const bw = Math.min(8, Math.max(2.2, slotW * 0.6));
        const bx = margin + 4 + idx * slotW + (slotW - bw) / 2;
        if (s.minute === st.fastestMin) pdf.setFillColor(5, 150, 105);
        else if (s.minute === st.slowestMin && dropNum > 0) pdf.setFillColor(220, 38, 38);
        else pdf.setFillColor(37, 99, 235);
        pdf.roundedRect(bx, barBaseY - barH, bw, barH, 0.5, 0.5, 'F');
        pdf.setFontSize(5.4);
        pdf.setTextColor(15, 23, 42);
        pdf.text(String(wpmVal), bx + bw / 2, barBaseY - barH - 0.8, { align: 'center' });
        pdf.setTextColor(71, 85, 105);
        pdf.text(`M${s.minute}`, bx + bw / 2, y + 19.2, { align: 'center' });
      });
      y += 23.0;
    }

    let nextSecIdx = 1;
    // 1. Volume & Rule Spec
    drawSectionBar(`${nextSecIdx++}. Volume & Rule Spec`);
    const tw = (contentW - 6) / 4;
    const telCells = [
      { k: 'EVALUATED MASTER', v: `${safeNum(d.totalWordsMaterial, 0)}w${vecIsTrimmed ? ` / ${vecFullWords}w` : ''} - ${vecMasterChars} Chars` },
      { k: 'TYPED VOLUME', v: `${safeNum(d.totalWordsUser, 0)}w - ${vecUserChars} Chars` },
      { k: 'ACCURATE CHARS (STROKES)', v: `${vecCorrectChars} / ${vecUserChars}`, accent: [5, 150, 105] },
      { k: 'EVALUATION SCOPE', v: vecScopeLabel }
    ];
    ensureSpace(15);
    telCells.forEach((tc, i) => {
      const tx = margin + i * (tw + 2);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(203, 213, 225);
      pdf.roundedRect(tx, y, tw, 12.2, 1.5, 1.5, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(5.9);
      pdf.setTextColor(100, 116, 139);
      pdf.text(tc.k, tx + 2.5, y + 4.1);
      pdf.setFontSize(7.4);
      if (tc.accent) pdf.setTextColor(tc.accent[0], tc.accent[1], tc.accent[2]);
      else pdf.setTextColor(15, 23, 42);
      const cellValLines = pdf.splitTextToSize(_rpCleanPdfText(tc.v), tw - 5).slice(0, 2);
      pdf.text(cellValLines, tx + 2.5, y + 8.3);
    });
    y += 14.2;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(_rpCleanPdfText(`Relaxed ${d.errorRelaxed || '0%'} (x${d.penaltyWord || '1.0'})  |  ${d.punctModeLabel || 'All Punctuation'}`), margin + 1, y + 2.4);
    y += 4.6;
    if (d.scoringFormulaNote) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      const fLines = pdf.splitTextToSize(_rpCleanPdfText(`Scoring Formula: ${d.scoringFormulaNote}`), contentW - 6);
      const fBoxH = fLines.length * 3.4 + 3.2;
      ensureSpace(fBoxH + 2);
      pdf.setFillColor(239, 246, 255);
      pdf.setDrawColor(191, 219, 254);
      pdf.roundedRect(margin, y, contentW, fBoxH, 1.3, 1.3, 'FD');
      pdf.setTextColor(30, 58, 138);
      pdf.text(fLines, margin + 3, y + 4.0);
      y += fBoxH + 2.5;
    }

    // 2. Category-Wise Mistake Breakdown (2x4 grid matching Detailed Scorecard)
    drawSectionBar(`${nextSecIdx++}. Category-Wise Mistake Breakdown`);
    const mistakeCards = [
      { t: 'SPELLING', v: `${safeNum(d.spellingWordsCount, 0)}`, l2: `-${safeNum(d.deductWrong, 0)}/word - -${d.spellingDeduction ?? '0.00'}`, c: [220, 38, 38] },
      { t: 'EXTRA / WRONG (EXTRA RULE)', v: `${vecExtraWrongCnt}`, l2: `Extra ${safeNum(d.extraWordsCount, 0)} - Wr ${safeNum(d.wrongWordsCount, 0)} - -${vecExtraWrongDed}`, c: [124, 58, 237] },
      { t: 'WORDS LEFT', v: `${safeNum(d.wordsLeftCount, 0)}`, l2: `-${safeNum(d.deductOmission, 0)}/word - -${d.wordLeftDeduction ?? '0.00'}`, c: [217, 119, 6] },
      { t: 'VERB FORM', v: `${safeNum(d.verbFormCount, 0)}`, l2: `-${safeNum(d.deductVerbForm, 0)}/word - -${d.verbFormDeduction ?? '0.00'}`, c: [190, 24, 93] },
      { t: 'SINGULAR / PLURAL', v: `${safeNum(d.singularPluralCount, 0)}`, l2: `-${safeNum(d.deductSingularPlural, 0)}/word - -${d.singularPluralDeduction ?? '0.00'}`, c: [2, 132, 199] },
      { t: 'CAPITALIZATION', v: `${safeNum(d.capitalErrorCount, 0)}`, l2: `-${safeNum(d.deductCapital, 0)}/word - -${d.capitalDeduction ?? '0.00'}`, c: [180, 83, 9] },
      { t: 'PARAGRAPH', v: `${safeNum(d.paraNotChangedCount, 0)}`, l2: `-${safeNum(d.deductParaNotChanged, 0)}/para - -${d.paraDeduction ?? '0.00'}`, c: [8, 145, 178] },
      { t: 'PUNCTUATION', v: `${safeNum(d.totalPunctErrorCount, 0)}`, l2: `Ext ${safeNum(d.punctExtra, 0)} - Left ${safeNum(d.punctLeft, 0)} - Wr ${safeNum(d.punctWrong, 0)} (-${d.punctuationDeduction ?? '0.00'})`, c: [14, 116, 144] }
    ];
    for (let rowIdx = 0; rowIdx < 2; rowIdx++) {
      ensureSpace(16);
      for (let colIdx = 0; colIdx < 4; colIdx++) {
        const mc = mistakeCards[rowIdx * 4 + colIdx];
        const mx = margin + colIdx * (tw + 2);
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(203, 213, 225);
        pdf.roundedRect(mx, y, tw, 14.0, 1.5, 1.5, 'FD');
        pdf.setFillColor(mc.c[0], mc.c[1], mc.c[2]);
        pdf.rect(mx, y, tw, 1.2, 'F');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(5.9);
        pdf.setTextColor(71, 85, 105);
        pdf.text(mc.t, mx + 2.2, y + 4.4, { maxWidth: tw - 4 });
        pdf.setFontSize(9.5);
        pdf.setTextColor(mc.c[0], mc.c[1], mc.c[2]);
        pdf.text(mc.v, mx + 2.2, y + 8.9);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(5.8);
        pdf.setTextColor(71, 85, 105);
        pdf.text(_rpCleanPdfText(mc.l2), mx + 2.2, y + 12.2, { maxWidth: tw - 4 });
      }
      y += 15.6;
    }

    // Optional Highest Mistake Words (Lower Mistake Skipped)
    if (safeNum(vecTopStats.highestMistakeWordsCount, 0) > 0) {
      drawSectionBar(`${nextSecIdx++}. Highest Mistake Words (Lower Mistake Skipped)`);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.4);
      const hiText = _rpCleanPdfText(`Words with 2+ simultaneous mistakes where a lower mistake was skipped: ${vecTopStats.topRepeatedMistakeWords}`);
      const hiLines = pdf.splitTextToSize(hiText, contentW - 24);
      const hiH = Math.max(10.5, hiLines.length * 3.8 + 4.0);
      ensureSpace(hiH + 3);
      pdf.setFillColor(255, 251, 235);
      pdf.setDrawColor(253, 230, 138);
      pdf.roundedRect(margin, y, contentW, hiH, 1.5, 1.5, 'FD');
      pdf.setFillColor(217, 119, 6);
      pdf.rect(margin, y, 1.5, hiH, 'F');
      pdf.setTextColor(146, 64, 14);
      pdf.text(hiLines, margin + 4, y + 5.2);
      pdf.setFillColor(254, 243, 199);
      pdf.setDrawColor(245, 158, 11);
      pdf.roundedRect(pageW - margin - 16, y + (hiH - 7.5) / 2, 13.5, 7.5, 1.2, 1.2, 'FD');
      pdf.setFontSize(10);
      pdf.setTextColor(180, 83, 9);
      pdf.text(String(vecTopStats.highestMistakeWordsCount), pageW - margin - 9.25, y + hiH / 2 + 1.8, { align: 'center' });
      y += hiH + 3.0;
    }

    // Optional Pitman Shorthand Plate Image Section (STRICTLY Pitman exams only, never Audio)
    if (!d.isAudioExam && d.pitmanImageUrl) {
      const pitImg = await _loadImageDataUrlForPdf(d.pitmanImageUrl);
      if (pitImg && pitImg.dataUrl) {
        const maxImgW = contentW - 8;
        const maxImgH = 88;
        const ratio = Math.min(maxImgW / Math.max(1, pitImg.width), maxImgH / Math.max(1, pitImg.height));
        const drawW = Math.max(24, pitImg.width * ratio);
        const drawH = Math.max(18, pitImg.height * ratio);
        drawSectionBar(`${nextSecIdx++}. Pitman Shorthand Plate (Exam Image)`);
        ensureSpace(drawH + 8);
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(203, 213, 225);
        pdf.roundedRect(margin, y, contentW, drawH + 5, 2, 2, 'FD');
        pdf.addImage(pitImg.dataUrl, pitImg.format || 'JPEG', margin + (contentW - drawW) / 2, y + 2.5, drawW, drawH, undefined, 'FAST');
        y += drawH + 8;
      }
    }

    // Wrapped Highlight Key Legend
    const legendItems = [
      { label: 'Spelling', c: [220, 38, 38] },
      { label: 'Wrong / Extra Word', c: [124, 58, 237] },
      { label: 'Verb Form', c: [190, 24, 93] },
      { label: 'Singular / Plural', c: [3, 105, 161] },
      { label: 'Punctuation', c: [8, 145, 178] },
      { label: 'Capitalization', c: [180, 83, 9] },
      { label: 'Word Left', c: [185, 28, 28] }
    ];
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.6);
    let legendRows = 1;
    let simX = margin + 22;
    legendItems.forEach((li) => {
      const iw = pdf.getTextWidth(li.label) + 7.5;
      if (simX + iw > pageW - margin - 3) {
        legendRows++;
        simX = margin + 4;
      }
      simX += iw;
    });
    const legendH = legendRows === 1 ? 8.5 : (5.5 + legendRows * 5);
    ensureSpace(legendH + 3);
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(margin, y, contentW, legendH, 1.5, 1.5, 'FD');
    let lx = margin + 3;
    let ly = y + 5.2;
    pdf.setTextColor(51, 65, 85);
    pdf.text('HIGHLIGHT KEY:', lx, ly);
    lx += 20;
    legendItems.forEach((li) => {
      const iw = pdf.getTextWidth(li.label) + 7.5;
      if (lx + iw > pageW - margin - 3) {
        lx = margin + 4;
        ly += 5;
      }
      pdf.setFillColor(li.c[0], li.c[1], li.c[2]);
      pdf.circle(lx + 1, ly - 0.9, 1.05, 'F');
      pdf.setTextColor(li.c[0], li.c[1], li.c[2]);
      pdf.text(li.label, lx + 3, ly);
      lx += iw;
    });
    y += legendH + 3;

    // Color-Coded Passage Comparison (stops before Section-Wise Mistake & Correct Word Breakdown)
    drawSectionBar(`${nextSecIdx++}. Passage Comparison - Your Transcription & Official Master Passage${vecIsTrimmed ? ' (Till Last Reached)' : ''}`);

    const drawAnnotatedPassage = (title, accentRgb, htmlStr, isMono = false) => {
      // Keep heading + separator + at least two passage lines together so headings are never clipped or orphaned
      ensureSpace(24);
      pdf.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      pdf.rect(margin, y, contentW, 1.3, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.0);
      pdf.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      const titleLines = pdf.splitTextToSize(_rpCleanPdfText(title), contentW - 2);
      pdf.text(titleLines, margin + 1, y + 5.6);
      const headerBottomY = y + 5.6 + Math.max(0, titleLines.length - 1) * 4.2 + 2.2;
      pdf.setDrawColor(226, 232, 240);
      pdf.setLineWidth(0.25);
      pdf.line(margin, headerBottomY, pageW - margin, headerBottomY);
      // Generous 4.6mm gap below separator ensures first token's highlight pill (y - 3.3) NEVER overlaps heading text
      y = headerBottomY + 4.8;

      const tokens = _rpExtractAnnotatedTokens(htmlStr);
      const fontName = isMono ? 'courier' : 'helvetica';
      const fontSize = isMono ? 8.3 : 8.6;
      const lineH = 5.3;
      const spaceW = 1.65;
      const maxX = pageW - margin;
      let curX = margin;

      if (tokens.length === 0) {
        pdf.setFont(fontName, 'normal');
        pdf.setFontSize(fontSize);
        pdf.setTextColor(100, 116, 139);
        pdf.text('(No text recorded)', margin, y);
        y += 8;
        return;
      }

      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(fontSize);
      let lastBold = false;
      let lastFgKey = '';
      const ensureLineSpace = () => {
        if (y + lineH > pageH - 14) {
          pdf.addPage();
          y = 16;
          pdf.setFont(fontName, lastBold ? 'bold' : 'normal');
          pdf.setFontSize(fontSize);
          lastFgKey = '';
        }
      };

      for (const tok of tokens) {
        if (tok.newline) {
          curX = margin;
          y += lineH;
          ensureLineSpace();
          continue;
        }
        const wantBold = Boolean(tok.bold);
        if (lastBold !== wantBold) {
          pdf.setFont(fontName, wantBold ? 'bold' : 'normal');
          lastBold = wantBold;
        }
        const padX = tok.bg ? 1.1 : 0;
        const maxTokenW = Math.max(20, contentW - padX * 2);
        const rawWText = String(tok.text || '');
        const subChunks = (rawWText.length > 22 && pdf.getTextWidth(rawWText) > maxTokenW)
          ? pdf.splitTextToSize(rawWText, maxTokenW)
          : [rawWText];

        for (const chunk of subChunks) {
          const textW = pdf.getTextWidth(chunk);
          const itemW = textW + padX * 2;
          if (curX + itemW > maxX && curX > margin) {
            curX = margin;
            y += lineH;
            ensureLineSpace();
          }
          if (tok.bg) {
            pdf.setFillColor(tok.bg[0], tok.bg[1], tok.bg[2]);
            pdf.roundedRect(curX, y - 3.3, itemW, 4.4, 0.7, 0.7, 'F');
          }
          const fgKey = `${tok.fg[0]},${tok.fg[1]},${tok.fg[2]}`;
          if (fgKey !== lastFgKey) {
            pdf.setTextColor(tok.fg[0], tok.fg[1], tok.fg[2]);
            lastFgKey = fgKey;
          }
          pdf.text(chunk, curX + padX, y);
          if (tok.strike) {
            pdf.setDrawColor(tok.fg[0], tok.fg[1], tok.fg[2]);
            pdf.setLineWidth(0.22);
            pdf.line(curX + padX, y - 1.1, curX + padX + textW, y - 1.1);
          }
          curX += itemW + spaceW;
        }
      }
      y += 8.5;
    };

    drawAnnotatedPassage(`Your Transcription (Annotated) - ${safeNum(d.totalWordsUser, 0)} Words - ${vecUserChars} Chars (Strokes)`, [29, 78, 216], d.annotatedUserHtmlStr || '', true);
    drawAnnotatedPassage(vecIsTrimmed ? `Official Master Passage - Till Last Reached (${safeNum(d.totalWordsMaterial, 0)} of ${vecFullWords} Words - ${vecMasterChars} Chars (Strokes))` : `Official Master Passage (${safeNum(d.totalWordsMaterial, 0)} Words - ${vecMasterChars} Chars (Strokes))`, [4, 120, 87], d.annotatedRefHtmlStr || '', false);

    // Optional Shorthand Pad Annotation & Reviewed Feedback (Audio Dictation ONLY, after Master Passage)
    if (d.isAudioExam) {
      const padSnap = d._padExportSnap;
      const padImg = (padSnap && padSnap.img && padSnap.img.dataUrl)
        ? padSnap.img
        : (d.shorthandPadUrl ? await _loadImageDataUrlForPdf(d.shorthandPadUrl) : null);
      const padNoteText = String((padSnap && padSnap.feedbackNote) || d.shorthandPadNote || '').trim();
      const padReviewer = String((padSnap && padSnap.annotatedBy) || d.shorthandPadAnnotatedBy || '').trim();
      const padStrokesCnt = safeNum((padSnap && padSnap.strokesCount) ?? d.shorthandPadStrokesCount, 0);
      if (padImg || padNoteText || padStrokesCnt > 0) {
        drawSectionBar(`${nextSecIdx++}. Shorthand Pad Annotation & Reviewed Feedback`);
        if (padImg && padImg.dataUrl) {
          const maxImgW = contentW - 8;
          const maxImgH = 104;
          const ratio = Math.min(maxImgW / Math.max(1, padImg.width), maxImgH / Math.max(1, padImg.height));
          const drawW = Math.max(24, padImg.width * ratio);
          const drawH = Math.max(18, padImg.height * ratio);
          ensureSpace(drawH + 10);
          pdf.setFillColor(255, 255, 255);
          pdf.setDrawColor(203, 213, 225);
          pdf.roundedRect(margin, y, contentW, drawH + 5, 2, 2, 'FD');
          pdf.addImage(padImg.dataUrl, padImg.format || 'JPEG', margin + (contentW - drawW) / 2, y + 2.5, drawW, drawH, undefined, 'FAST');
          y += drawH + 7.5;
        }
        if (padNoteText || padStrokesCnt > 0 || padReviewer) {
          const noteLines = padNoteText ? pdf.splitTextToSize(_rpCleanPdfText(`Faculty Review Note: ${padNoteText}`), contentW - 8) : [];
          const metaTxt = `${padStrokesCnt > 0 ? `Annotations: ${padStrokesCnt} stroke(s)` : 'Reviewed Pad'}${padReviewer ? `  |  Reviewed by: ${padReviewer}` : ''}`;
          const noteBoxH = (noteLines.length > 0 ? noteLines.length * 3.8 + 3 : 0) + 7.5;
          ensureSpace(noteBoxH + 3);
          pdf.setFillColor(238, 242, 255);
          pdf.setDrawColor(199, 210, 254);
          pdf.roundedRect(margin, y, contentW, noteBoxH, 1.5, 1.5, 'FD');
          pdf.setFillColor(79, 70, 229);
          pdf.rect(margin, y, 1.5, noteBoxH, 'F');
          let ny = y + 4.8;
          if (noteLines.length > 0) {
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(7.6);
            pdf.setTextColor(30, 41, 59);
            pdf.text(noteLines, margin + 4, ny);
            ny += noteLines.length * 3.8 + 1.2;
          }
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(6.9);
          pdf.setTextColor(71, 85, 105);
          pdf.text(_rpCleanPdfText(metaTxt), margin + 4, ny);
          y += noteBoxH + 4;
        }
      }
    }
  }

  // Add crisp footer with page numbering on every page
  const totalPages = pdf.getNumberOfPages();
  const stamp = _rpCleanPdfText(`RP Skill | Ranjan Pathshala Portal - Verified Evaluation Sheet (${new Date().toLocaleDateString()})`);
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.2);
    pdf.line(margin, pageH - 10, pageW - margin, pageH - 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.2);
    pdf.setTextColor(100, 116, 139);
    pdf.text(stamp, margin, pageH - 6.2);
    pdf.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 6.2, { align: 'right' });
  }

  let base64 = '';
  if (includeBase64) {
    try {
      const dataUri = pdf.output('datauristring');
      const commaIdx = dataUri.indexOf(',');
      base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
    } catch (_b64OutErr) {}
  }
  return { pdf, base64 };
}

export async function generateFastVectorScorecardPdf(d, safeFileName) {
  const cleanFileName = String(safeFileName || 'RP_Scorecard.pdf').endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`;
  const cacheKey = _getScorecardPdfCacheKey(d);
  const built = await buildFastVectorScorecardPdfDoc(d, { includeBase64: false });
  if (built && built.pdf && cacheKey) {
    window._rpCachedScorecardPdf = { key: cacheKey, pdf: built.pdf, base64: '' };
  }
  built.pdf.save(cleanFileName);
  return true;
}
window.generateFastVectorScorecardPdf = generateFastVectorScorecardPdf;

export async function exportHtmlDocumentToPdf(htmlDoc, safeFileName, overlayTitle = 'Downloading PDF...', overlaySub = '', opts = {}) {
  const cleanFileName = String(safeFileName || 'RP_Report.pdf').endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`;
  const returnBase64Only = Boolean(opts && opts.returnBase64Only);
  const silent = Boolean(opts && opts.silent);
  if (!silent) {
    showScorecardTransferOverlay('download', overlayTitle, overlaySub || `Preparing ${cleanFileName}`);
  }
  let iframeEl = null;
  let canvas = null;
  let sliceCanvas = null;
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      _loadJsPdfModule()
    ]);
    // Render inside an isolated offscreen iframe so html2canvas NEVER parses the main app stylesheet
    iframeEl = document.createElement('iframe');
    iframeEl.setAttribute('aria-hidden', 'true');
    iframeEl.style.cssText = 'position:fixed; left:-14000px; top:0; width:860px; height:1200px; border:0; background:#ffffff; pointer-events:none; opacity:0;';
    document.body.appendChild(iframeEl);

    const iDoc = iframeEl.contentDocument || iframeEl.contentWindow?.document;
    if (!iDoc) throw new Error('Could not open isolated PDF iframe');
    iDoc.open();
    iDoc.write(htmlDoc);
    iDoc.close();

    await new Promise((r) => setTimeout(r, 25));
    const renderRoot = iDoc.body;
    const totalH = Math.max(800, renderRoot.scrollHeight + 24);
    iframeEl.style.height = `${totalH}px`;
    const adaptiveScale = Number(opts && opts.scale) > 0
      ? Number(opts.scale)
      : (returnBase64Only ? (totalH > 4500 ? 1.0 : 1.15) : (totalH > 6000 ? 1.15 : 1.3));
    const jpegQuality = Number(opts && opts.jpegQuality) > 0
      ? Number(opts.jpegQuality)
      : (returnBase64Only ? 0.78 : 0.84);

    canvas = await html2canvas(renderRoot, {
      scale: adaptiveScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 860,
      windowHeight: totalH
    });

    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const marginMm = 8;
    const usableW = pageW - marginMm * 2;
    const usableH = pageH - marginMm * 2;

    const pxPerMm = canvas.width / usableW;
    const sliceHeightPx = Math.max(1, Math.floor(usableH * pxPerMm));
    const srcCtx = canvas.getContext('2d', { willReadFrequently: true });
    // Smart whitespace-row page break finder: never cuts through the middle of a heading or text line
    const findSafeCanvasCutHeight = (startY, idealH) => {
      if (!srcCtx || startY + idealH >= canvas.height) return Math.min(idealH, canvas.height - startY);
      const searchBand = Math.min(120, Math.floor(idealH * 0.18));
      const scanTop = Math.max(startY + Math.floor(idealH * 0.5), startY + idealH - searchBand);
      const scanH = Math.max(1, (startY + idealH) - scanTop);
      try {
        const imgData = srcCtx.getImageData(0, scanTop, canvas.width, scanH).data;
        const rowStride = canvas.width * 4;
        const sampleStep = Math.max(1, Math.floor(canvas.width / 120));
        for (let r = scanH - 1; r >= 0; r--) {
          const rowOff = r * rowStride;
          let isCleanRow = true;
          for (let x = 0; x < canvas.width; x += sampleStep) {
            const p = rowOff + x * 4;
            if (imgData[p] < 245 || imgData[p + 1] < 245 || imgData[p + 2] < 245) {
              isCleanRow = false;
              break;
            }
          }
          if (isCleanRow) {
            const candidateH = (scanTop + r) - startY;
            if (candidateH >= Math.floor(idealH * 0.5)) return candidateH;
          }
        }
      } catch (_scanErr) {}
      return idealH;
    };

    sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    const ctx = sliceCanvas.getContext('2d', { alpha: false });
    let offsetY = 0;
    let pageIdx = 0;

    while (offsetY < canvas.height) {
      const remainingH = canvas.height - offsetY;
      const currentSliceH = remainingH <= sliceHeightPx
        ? remainingH
        : findSafeCanvasCutHeight(offsetY, sliceHeightPx);
      if (sliceCanvas.height !== currentSliceH) {
        sliceCanvas.height = currentSliceH;
      }
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sliceCanvas.width, currentSliceH);
        ctx.drawImage(canvas, 0, offsetY, canvas.width, currentSliceH, 0, 0, canvas.width, currentSliceH);
      }
      const imgData = sliceCanvas.toDataURL('image/jpeg', jpegQuality);
      const renderedH = currentSliceH / pxPerMm;
      if (pageIdx > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', marginMm, marginMm, usableW, renderedH, undefined, 'FAST');
      offsetY += currentSliceH;
      pageIdx++;
    }

    if (returnBase64Only) {
      const dataUri = pdf.output('datauristring');
      const commaIdx = dataUri.indexOf(',');
      return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
    }

    pdf.save(cleanFileName);
    if (!silent) {
      updateScorecardTransferOverlayDone(true, 'PDF Downloaded!', cleanFileName);
      hideScorecardTransferOverlay(500);
    }
    return true;
  } catch (err) {
    console.warn('HTML-to-PDF export warning:', err);
    if (!silent) hideScorecardTransferOverlay(0);
    return returnBase64Only ? '' : false;
  } finally {
    if (sliceCanvas) { sliceCanvas.width = 0; sliceCanvas.height = 0; }
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (iframeEl && iframeEl.parentNode) {
      iframeEl.parentNode.removeChild(iframeEl);
    }
  }
}
window.exportHtmlDocumentToPdf = exportHtmlDocumentToPdf;

export async function downloadOfficialEvaluatedAnswerSheetPdf() {
  const rawExportData = window._lastEvaluatedSheetExportData;
  if (!rawExportData) {
    showToast('⚠️ No evaluated answer sheet data found. Please open a test comparison first.');
    return;
  }
  const safeFileName = `RP_Skill_Scorecard_${String(rawExportData.passageTitle || rawExportData.examNameVal || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}.pdf`;

  if (typeof window.notifyPortalDownload === 'function') {
    window.notifyPortalDownload(safeFileName, 'starting', 'Preparing Official Scorecard PDF');
  }
  try {
    showScorecardTransferOverlay('download', 'Generating Official PDF...', safeFileName);
    await new Promise((r) => requestAnimationFrame(r));
    const d = await _prepareScorecardExportData(rawExportData);
    // Fast Path (<120ms): Use pure vector jsPDF for English/Latin scorecards (no slow html2canvas DOM rasterization!)
    const cbtSampleForDl = _normalizeCbtReviewRowsForPdf(d)
      .map((r) => `${r.qText} ${r.options.map((o) => o.text).join(' ')} ${r.explanation}`)
      .join(' ');
    const sampleText = `${d.passageTitle || ''} ${d.examNameVal || ''} ${d.annotatedRefHtmlStr || ''} ${d.annotatedUserHtmlStr || ''} ${cbtSampleForDl}`;
    if (!_rpHasUnsupportedPdfScript(sampleText)) {
      try {
        const okVector = await generateFastVectorScorecardPdf(d, safeFileName);
        if (okVector) {
          updateScorecardTransferOverlayDone(true, 'PDF Downloaded Instantly!', safeFileName);
          hideScorecardTransferOverlay(380);
          if (typeof window.notifyPortalDownload === 'function') {
            window.notifyPortalDownload(safeFileName, 'done', 'Official Scorecard PDF');
          } else {
            showToast(`✅ Downloaded Official Color-Coded Scorecard PDF (${safeFileName})!`);
          }
          return;
        }
      } catch (vecErr) {
        console.warn('Fast vector PDF path fallback:', vecErr);
        hideScorecardTransferOverlay(0);
      }
    }

    // Non-ASCII / Hindi Unicode Fast Isolated-Iframe Fallback
    const htmlDoc = buildOfficialEvaluatedScorecardHtml(d);
    const ok = await exportHtmlDocumentToPdf(htmlDoc, safeFileName, 'Downloading Official PDF...', `Preparing ${safeFileName}`);
    if (ok) {
      if (typeof window.notifyPortalDownload === 'function') {
        window.notifyPortalDownload(safeFileName, 'done', 'Official Scorecard PDF');
      } else {
        showToast(`✅ Downloaded Official Color-Coded Scorecard PDF (${safeFileName})!`);
      }
      return;
    }

    // Emergency fallback to binary PDFLib download if canvas rendering is blocked
    const generated = await generateDetailedScorecardPdfBase64(d);
    if (generated && generated.bytes) {
      const pdfBlob = new Blob([generated.bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = generated.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      updateScorecardTransferOverlayDone(true, 'PDF Downloaded!', generated.fileName);
      hideScorecardTransferOverlay(900);
      if (typeof window.notifyPortalDownload === 'function') {
        window.notifyPortalDownload(generated.fileName, 'done', 'Official Scorecard PDF');
      } else {
        showToast(`📄 Downloaded Official Scorecard PDF (${generated.fileName})!`);
      }
    } else {
      hideScorecardTransferOverlay(0);
      if (typeof window.notifyPortalDownload === 'function') {
        window.notifyPortalDownload(safeFileName, 'failed', 'Could not generate PDF');
      } else {
        showToast('⚠️ Could not generate PDF file. Please try again.');
      }
    }
  } catch (pdfExportErr) {
    hideScorecardTransferOverlay(0);
    if (typeof window.notifyPortalDownload === 'function') {
      window.notifyPortalDownload(safeFileName, 'failed', 'Could not generate PDF');
    } else {
      showToast('⚠️ Could not generate PDF file. Please try again.');
    }
  }
}

export async function triggerSubmittedCbtPdf(mode = 'download') {
  const cbtRec = window._lastSubmittedCbtRecord || window._currentComparisonItem;
  if (!cbtRec) {
    showToast('⚠️ No CBT exam result found to export.');
    return;
  }
  const timeDuration = extractPureDurationLabel(cbtRec.TimeDuration || cbtRec.timeDuration || '20 Mins');
  const cbtTimeTaken = extractPureDurationLabel(cbtRec.TimeUsed || cbtRec.timeUsed || cbtRec.TimeTaken || cbtRec.timeTaken || timeDuration);
  const dateVal = typeof formatLocalDate === 'function'
    ? formatLocalDate(cbtRec.Date || cbtRec.date || cbtRec.TypingDate || '')
    : String(cbtRec.Date || cbtRec.date || cbtRec.TypingDate || '-');
  const submittedTimeStr = formatSingleSubmissionDateTime(
    cbtRec.TypingDate || cbtRec.typingDate || cbtRec.Date || cbtRec.date || dateVal,
    cbtRec.submissionTime || cbtRec.SubmissionTime || cbtRec.TimeUsed || cbtRec.timeUsed,
    cbtRec.Timestamp || cbtRec.timestamp
  );
  const cbtCorrect = cbtRec.correctCount ?? cbtRec.CorrectWords ?? cbtRec.correctWords ?? 0;
  const cbtWrong = cbtRec.wrongCount ?? cbtRec.WrongTyped ?? cbtRec.wrongTyped ?? 0;
  const cbtSkipped = cbtRec.unansweredCount ?? cbtRec.WordLeft ?? cbtRec.wordLeft ?? 0;
  const cbtTotalQ = cbtRec.TotalWord ?? cbtRec.totalWord ?? (Number(cbtCorrect) + Number(cbtWrong) + Number(cbtSkipped));
  window._lastEvaluatedSheetExportData = {
    isCbtExam: true,
    examNameVal: String(cbtRec.ExamName || cbtRec.examName || 'CBT Examination'),
    passageTitle: String(cbtRec.PassageTitle || cbtRec.passageTitle || cbtRec.Title || 'SSC / General CBT Mock Exam'),
    dateVal,
    submittedTimeStr,
    timeDuration,
    timeTaken: cbtTimeTaken,
    accuracy: cbtRec.AccuracyPercentage ?? cbtRec.accuracyPercentage ?? 0,
    status: cbtRec.Status || cbtRec.status || 'COMPLETED',
    cbtCorrect,
    cbtWrong,
    cbtSkipped,
    cbtTotalQ,
    marksObtained: cbtRec.MarksObtained ?? cbtRec.marksObtained ?? cbtCorrect,
    totalMarks: cbtRec.TotalMarks ?? cbtRec.totalMarks ?? cbtTotalQ,
    candidateName: cbtRec.UserName || cbtRec.userName || (portalState.currentUser ? (portalState.currentUser.name || 'Candidate') : 'Candidate'),
    candidateId: cbtRec.UserID || cbtRec.userId || (portalState.currentUser ? (portalState.currentUser.userId || 'RP-STD') : 'RP-STD'),
    candidateBatch: cbtRec.Batch || cbtRec.batch || (portalState.currentUser ? (portalState.currentUser.batch || 'General') : 'General'),
    reviewItems: Array.isArray(cbtRec.cbtQuestionsReview) ? cbtRec.cbtQuestionsReview : []
  };
  if (mode === 'email') {
    await dispatchActiveScorecardPdf('email');
  } else {
    await downloadOfficialEvaluatedAnswerSheetPdf();
  }
}
window.triggerSubmittedCbtPdf = triggerSubmittedCbtPdf;

window.isHomophoneConfusionPair = areHomophones;

window.__lastEvalDiagnostics = {
        transpositions: [],
        homophones: [],
        lineSkips: [],
        minuteSlices: []
    };

window.__proctoringState = {
        active: false,
        context: '',
        focusLosses: 0,
        fullscreenExits: 0,
        events: []
    };

window.startExamProctoringMonitor = function(contextName) {
        window.__proctoringState = {
            active: true,
            context: contextName || 'Skill Evaluation',
            focusLosses: 0,
            fullscreenExits: 0,
            events: []
        };
        updateLiveProctoringBadges();
    };

window.stopExamProctoringMonitor = function() {
        if (window.__proctoringState) {
            window.__proctoringState.active = false;
        }
        return window.getProctoringSummaryReport();
    };

window.getProctoringSummaryReport = function() {
        const st = window.__proctoringState || { focusLosses: 0, fullscreenExits: 0, events: [] };
        const totalViolations = (st.focusLosses || 0) + (st.fullscreenExits || 0);
        const penalty = (st.focusLosses || 0) * 8 + (st.fullscreenExits || 0) * 12;
        const integrityScore = Math.max(0, 100 - penalty);
        return {
            focusLossCount: st.focusLosses || 0,
            fullscreenExitCount: st.fullscreenExits || 0,
            totalViolations,
            integrityScore,
            events: (st.events || []).slice(-15)
        };
    };

export function isElementVisibleInDom(el) {
        if (!el) return false;
        if (el.classList.contains('hidden')) return false;
        if (el.style && el.style.display === 'none') return false;
        return window.getComputedStyle(el).display !== 'none';
    }

export function recordProctoringViolation(kind, detail) {
        if (!window.__proctoringState) {
            window.__proctoringState = { active: false, context: 'Skill Evaluation', focusLosses: 0, fullscreenExits: 0, events: [], lastFocusLossAtMs: 0 };
        }
        // Fast-exit when proctoring is inactive and no exam overlay/view is active (avoids forced style recalcs on every blur)
        if (!window.__proctoringState.active) {
            const modalOpen = isElementVisibleInDom(document.getElementById('active-test-modal'));
            const audioView = document.getElementById('view-audio') || document.getElementById('view-audiodictation');
            const audioBox = document.getElementById('test-user-input') || document.getElementById('audio-transcription-box');
            const audioTranscribing = Boolean(audioBox && !audioBox.disabled && isElementVisibleInDom(audioView));
            const cbtContainer = document.getElementById('cbt-active-interface') || document.getElementById('cbt-active-exam-container');
            const cbtView = document.getElementById('view-cbttest');
            const cbtActive = isElementVisibleInDom(cbtContainer) && isElementVisibleInDom(cbtView);
            if (modalOpen || audioTranscribing || cbtActive) {
                window.__proctoringState.active = true;
            } else {
                return;
            }
        }
        const nowMs = Date.now();
        if (!shouldRecordProctoringViolation(kind, nowMs, Number(window.__proctoringState.lastFocusLossAtMs || 0), 1500)) {
            return;
        }
        if (kind === 'focus') {
            window.__proctoringState.lastFocusLossAtMs = nowMs;
            window.__proctoringState.focusLosses++;
        } else if (kind === 'fullscreen') {
            window.__proctoringState.fullscreenExits++;
        }
        const nowStr = new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        window.__proctoringState.events.push({ kind, detail, time: nowStr });
        updateLiveProctoringBadges();
    }

export function updateLiveProctoringBadges() {
        const rep = window.getProctoringSummaryReport();
        const modalBadge = document.getElementById('proctoring-live-badge-modal');
        const audioBadge = document.getElementById('proctoring-live-badge-audio');
        const colorCls = rep.integrityScore >= 90
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : rep.integrityScore >= 70
                ? 'bg-amber-50 text-amber-700 border-amber-300'
                : 'bg-rose-50 text-rose-700 border-rose-300';

        if (modalBadge) {
            modalBadge.className = 'text-[10px] font-extrabold px-2.5 py-1 rounded-lg border flex items-center gap-1 ' + colorCls;
            modalBadge.innerHTML = '<i class="fas fa-user-shield"></i> Integrity: <span>' + rep.integrityScore + '% (' + rep.totalViolations + ' Alerts)</span>';
        }
        if (audioBadge) {
            audioBadge.className = 'text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ' + colorCls;
            audioBadge.innerHTML = '<i class="fas fa-shield-alt"></i> Integrity: ' + rep.integrityScore + '% (' + rep.totalViolations + ' Alerts)';
        }
    }

document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            recordProctoringViolation('focus', 'Tab switched or window minimized');
        }
    });

window.addEventListener('blur', () => {
        recordProctoringViolation('focus', 'Browser window lost focus');
    });

window.__activeTestMinuteSlices = [];
window.__activeTestTelemetryCheckpoints = [];
let __activeTelemetryInputFn = null;
let __activeTelemetryMasterFn = null;

export let __minuteSliceInterval = null;

export let __minuteSliceStartTime = 0;

function captureTelemetryCheckpointNow() {
        try {
            if (!__minuteSliceStartTime || !__activeTelemetryInputFn) return;
            const typed = String(__activeTelemetryInputFn() || '').trim();
            const master = String(__activeTelemetryMasterFn ? __activeTelemetryMasterFn() : '').trim();
            const typedWords = typed ? typed.split(/\s+/) : [];
            const masterWords = master ? master.split(/\s+/) : [];
            const elapsedMs = Math.max(1000, Date.now() - __minuteSliceStartTime);
            let approxErr = 0;
            const checkLen = Math.min(typedWords.length, masterWords.length);
            for (let i = 0; i < checkLen; i++) {
                const a = typedWords[i].toLowerCase().replace(/[^a-z0-9]/g, '');
                const b = masterWords[i].toLowerCase().replace(/[^a-z0-9]/g, '');
                if (a && b && a !== b) approxErr++;
            }
            window.__activeTestTelemetryCheckpoints.push({
                elapsedMs,
                words: typedWords.length,
                errors: approxErr
            });
            window.__activeTestMinuteSlices = aggregateMinuteTelemetryCheckpoints(window.__activeTestTelemetryCheckpoints);
        } catch (e) {}
}

window.finalizeMinuteByMinuteSlices = function() {
        captureTelemetryCheckpointNow();
        window.__activeTestMinuteSlices = aggregateMinuteTelemetryCheckpoints(window.__activeTestTelemetryCheckpoints);
        return Array.isArray(window.__activeTestMinuteSlices) ? window.__activeTestMinuteSlices.slice() : [];
};

window.startMinuteByMinuteTelemetryTracker = function(getInputTextFn, getMasterTextFn) {
        window.__activeTestMinuteSlices = [];
        window.__activeTestTelemetryCheckpoints = [];
        __activeTelemetryInputFn = getInputTextFn;
        __activeTelemetryMasterFn = getMasterTextFn;
        __minuteSliceStartTime = Date.now();
        if (__minuteSliceInterval) clearInterval(__minuteSliceInterval);

        __minuteSliceInterval = setInterval(() => {
            if (!window.isAnyActiveExamRunning || !window.isAnyActiveExamRunning()) {
              if (__minuteSliceInterval) {
                clearInterval(__minuteSliceInterval);
                __minuteSliceInterval = null;
              }
              return;
            }
            captureTelemetryCheckpointNow();
            if (typeof window.__tickBatchmateGhostRace === 'function') {
                window.__tickBatchmateGhostRace();
            }
        }, 15000);
    };

window.stopMinuteByMinuteTelemetryTracker = function() {
        if (__minuteSliceInterval) {
            clearInterval(__minuteSliceInterval);
            __minuteSliceInterval = null;
        }
        if (window.__activeTestTelemetryCheckpoints && window.__activeTestTelemetryCheckpoints.length > 0) {
            captureTelemetryCheckpointNow();
        }
    };

window.toggleElementFullScreenMode = function(elemId) {
    const el = document.getElementById(elemId);
    if (el) el.classList.remove('rp-eval-fullscreen-active');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

window.closeTypingStep2RuleFullscreen = function() {
    const step2 = document.getElementById('typing-step-2');
    if (step2) step2.classList.remove('rp-eval-rule-fs-open');
    if (typeof window.exitImmersiveFullscreenLock === 'function') {
      window.exitImmersiveFullscreenLock('typing-rule-modal');
    }
  };

window.openTypingStep2RuleFullscreen = window.closeTypingStep2RuleFullscreen;

export function renderTypingStep2RuleCards() {
    purgeFakeInjectedRules();
    const step2 = document.getElementById('typing-step-2');
    const examSelect = document.getElementById('typing-select-exam');
    if (!step2 || !examSelect) return;

    step2.style.display = 'block';
    examSelect.style.display = 'none';

    const typingKeys = window.getSectionEvaluationRuleKeys('typingtest');
    if (typingKeys.length === 0 && typeof window.ensureEvaluationRulesHydrated === 'function' && (Date.now() - (window._rpLastStep2HydrateAt || 0) > 8000)) {
      window._rpLastStep2HydrateAt = Date.now();
      window.ensureEvaluationRulesHydrated('').then(() => {
        const afterKeys = typeof window.getSectionEvaluationRuleKeys === 'function' ? window.getSectionEvaluationRuleKeys('typingtest') : [];
        if (afterKeys.length > 0 && document.getElementById('typing-step-2')?.style.display !== 'none') {
          renderTypingStep2RuleCards();
        }
      }).catch(() => {});
    }
    const initialPinnedList = typeof window.getPinnedEvaluationRules === 'function' ? window.getPinnedEvaluationRules() : [];
    const typingRuleEntries = typingKeys.map(k => {
      const r = portalState.allEvaluationRules[k] || {};
      const disp = (r.examDisplayName || r.examTitle || k.replace(/^typingtest_/, '').replace(/_/g, ' ')).trim() || k;
      return { key: k, name: disp, rule: r };
    }).sort((a, b) => {
      const idxA = initialPinnedList.indexOf(a.key);
      const idxB = initialPinnedList.indexOf(b.key);
      if (idxA !== -1 || idxB !== -1) {
        if (idxA === -1) return 1;
        if (idxB === -1) return -1;
        return idxA - idxB;
      }
      return a.name.localeCompare(b.name);
    });

    examSelect.innerHTML = '<option value="" disabled>-- Select Typing Evaluation Rule --</option>' +
      typingRuleEntries.map(e => `<option value="${escapeHtml(e.name)}">${escapeHtml(e.name)}</option>`).join('');

    let mount = document.getElementById('typing-step2-cards-container');
    if (!mount) {
      mount = document.createElement('div');
      mount.id = 'typing-step2-cards-container';
      examSelect.parentNode.appendChild(mount);
    }

    // Auto-select first pinned rule if available, otherwise fall back to current selection or first entry
    const firstPinnedEntry = typingRuleEntries.find(e => initialPinnedList.includes(e.key)) || null;
    let selectedEntry = firstPinnedEntry || typingRuleEntries.find(e => e.name === examSelect.value) || typingRuleEntries[0] || null;
    if (selectedEntry) {
      examSelect.value = selectedEntry.name;
      portalState.selectedTypingExam = selectedEntry.name;
    }

    let expandedTypingRuleKey = '';
    let typingRuleSearchQuery = '';

    const paintTypingCards = () => {
      step2.classList.remove('rp-eval-rule-fs-open');
      const q = typingRuleSearchQuery.trim().toLowerCase();
      const pinnedList = typeof window.getPinnedEvaluationRules === 'function' ? window.getPinnedEvaluationRules() : [];
      const filteredEntries = typingRuleEntries.filter(e => {
        if (!q) return true;
        const r = e.rule || {};
        return `${e.name} ${e.key} ${r.timeLimit || 10}m ${r.passingAccuracy ?? 90}%`.toLowerCase().includes(q);
      }).sort((a, b) => {
        const idxA = pinnedList.indexOf(a.key);
        const idxB = pinnedList.indexOf(b.key);
        if (idxA !== -1 || idxB !== -1) {
          if (idxA === -1) return 1;
          if (idxB === -1) return -1;
          return idxA - idxB;
        }
        return a.name.localeCompare(b.name);
      });

      mount.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <span style="font-size:12px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-file-signature" style="color:var(--primary); margin-right:5px;"></i>Select Evaluation Rule</span>
          ${typingRuleEntries.length > 1 ? `<input type="text" id="typing-rule-search-input" name="rp_q_typing_rule_search" class="form-control" value="${escapeHtml(typingRuleSearchQuery)}" placeholder="Search rule..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" style="width: 190px; min-height: 32px; padding: 4px 10px; font-size: 12px; margin: 0;">` : ''}
        </div>
        <div class="eval-rule-cards-grid" style="max-height: 340px; overflow-y: auto; padding: 2px;">
          ${typingRuleEntries.length === 0 ? `
            <div style="grid-column:1/-1; padding:14px; border-radius:10px; background:rgba(245,158,11,0.1); border:1px dashed #f59e0b; color:#b45309; font-weight:700; text-align:center;">
              No Typing Test Evaluation Rule uploaded yet. Configure one in Admin &rarr; Evaluation Rules (Target Tab: Skill Typing Test).
            </div>
          ` : (filteredEntries.length === 0 ? `
            <div style="grid-column:1/-1; padding:14px; border-radius:10px; background:var(--background); border:1px dashed var(--border); color:var(--text-muted); font-weight:600; text-align:center;">
              No rules match "${escapeHtml(typingRuleSearchQuery)}".
            </div>
          ` : filteredEntries.map(e => {
            const isSel = selectedEntry && e.key === selectedEntry.key;
            const isExpanded = expandedTypingRuleKey === e.key;
            const r = e.rule;
            return `
              <div class="eval-rule-select-card rp-rule-card-item ${isSel ? 'selected' : ''}" data-typing-rule-key="${escapeHtml(e.key)}">
                <div class="eval-rule-card-header">
                  <div class="eval-rule-card-title">${escapeHtml(e.name)}</div>
                  ${isSel ? '<span style="font-size:10px; font-weight:800; color:#059669; background:rgba(16,185,129,0.12); padding:2px 7px; border-radius:999px; white-space:nowrap; flex-shrink:0;"><i class="fa-solid fa-circle-check"></i> Selected</span>' : ''}
                </div>
                <div class="rp-rule-card-chips mono-num">
                  <span class="rp-rule-metric-chip"><i class="fa-regular fa-clock" style="font-size:10px;"></i> ${r.timeLimit || 10}m</span>
                  <span class="rp-rule-metric-chip is-pass"><i class="fa-solid fa-bullseye" style="font-size:10px;"></i> Pass ${r.passingAccuracy ?? 90}%</span>
                </div>
                <div class="rp-card-rule-footer-actions">
                  <button type="button" class="btn btn-sm btn-secondary rp-card-view-rule-btn" data-toggle-typing-rule-key="${escapeHtml(e.key)}">
                    <i class="fa-solid ${isExpanded ? 'fa-eye-slash' : 'fa-eye'}"></i> ${isExpanded ? 'Hide Full Rule' : 'View Full Rule'}
                  </button>
                </div>
                ${isExpanded ? `
                  <div class="rp-card-full-rule-details">
                    ${buildCompleteRuleDetailsGridHtml(e.key, r)}
                  </div>
                ` : ''}
              </div>
            `;
          }).join(''))}
        </div>
      `;

      const typingSearchIn = document.getElementById('typing-rule-search-input');
      if (typingSearchIn) {
        typingSearchIn.oninput = (ev) => {
          typingRuleSearchQuery = ev.target.value;
          paintTypingCards();
          const refreshed = document.getElementById('typing-rule-search-input');
          if (refreshed) {
            refreshed.focus();
            refreshed.setSelectionRange(refreshed.value.length, refreshed.value.length);
          }
        };
      }

      mount.querySelectorAll('.rp-card-view-rule-btn').forEach(btn => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const rk = btn.getAttribute('data-toggle-typing-rule-key');
          if (!rk) return;
          expandedTypingRuleKey = expandedTypingRuleKey === rk ? '' : rk;
          const found = typingRuleEntries.find(x => x.key === rk);
          if (found) {
            selectedEntry = found;
            examSelect.value = found.name;
            if (typeof window.onTypingExamSelected === 'function') {
              window.onTypingExamSelected();
            }
          }
          paintTypingCards();
        };
      });

      mount.querySelectorAll('.eval-rule-select-card').forEach(card => {
        card.onclick = () => {
          const rk = card.getAttribute('data-typing-rule-key');
          const found = typingRuleEntries.find(x => x.key === rk);
          if (found) {
            selectedEntry = found;
            examSelect.value = found.name;
            if (expandedTypingRuleKey && expandedTypingRuleKey !== found.key) {
              expandedTypingRuleKey = '';
            }
            if (typeof window.onTypingExamSelected === 'function') {
              window.onTypingExamSelected();
            }
            paintTypingCards();
          }
        };
      });
    };

    paintTypingCards();
  }

window.populateEphemeralPresetRulesDropdown = function() {
    purgeFakeInjectedRules();
    const modal = document.getElementById('learning-ephemeral-rule-modal');
    if (modal) {
      modal.style.cssText = 'position:fixed !important; inset:0 !important; width:100% !important; height:100% !important; z-index:99998 !important; display:flex !important; align-items:center !important; justify-content:center !important; background:rgba(15,23,42,0.58) !important; backdrop-filter:blur(4px) !important; padding:16px !important; margin:0 !important; box-sizing:border-box !important;';
    }
    const loaderSel = document.getElementById('ephemeral-preset-rule-loader');
    if (!loaderSel) return;

    const typingKeys = window.getSectionEvaluationRuleKeys('typingtest');
    if (typingKeys.length === 0 && typeof window.ensureEvaluationRulesHydrated === 'function' && (Date.now() - (window._rpLastEphHydrateAt || 0) > 8000)) {
      window._rpLastEphHydrateAt = Date.now();
      window.ensureEvaluationRulesHydrated('').then(() => {
        const mNow = document.getElementById('learning-ephemeral-rule-modal');
        const afterKeys = typeof window.getSectionEvaluationRuleKeys === 'function' ? window.getSectionEvaluationRuleKeys('typingtest') : [];
        if (mNow && mNow.style.display !== 'none' && afterKeys.length > 0) {
          window.populateEphemeralPresetRulesDropdown();
        }
      }).catch(() => {});
    }

    loaderSel.innerHTML = '<option value="">-- Choose Uploaded Typing Rule or Enter Custom Rule --</option>' +
      typingKeys.map(k => {
        const r = portalState.allEvaluationRules[k] || {};
        const disp = r.examDisplayName || r.examTitle || k.replace(/^typingtest_/, '').replace(/_/g, ' ');
        return `<option value="${escapeHtml(k)}">${escapeHtml(disp)} (${r.wordCountRule === '5stroke' ? '5 Strokes=1W' : '1 Space=1W'} • ${r.timeLimit || 10}m)</option>`;
      }).join('');

    loaderSel.style.display = 'none';
    const customFieldsWrap = document.getElementById('ephemeral-custom-rule-fields-container');
    const resetBtn = document.getElementById('btn-reset-ephemeral-custom-defaults');
    const launchBtn = document.getElementById('btn-launch-ephemeral-exercise');

    let cardWrap = document.getElementById('ephemeral-rule-cards-mount');
    if (!cardWrap) {
      cardWrap = document.createElement('div');
      cardWrap.id = 'ephemeral-rule-cards-mount';
      cardWrap.style.width = '100%';
      const anchor = document.getElementById('ephemeral-rule-selector-host') || loaderSel.parentNode;
      anchor.appendChild(cardWrap);
    }

    // Mode: 'none' | 'preset' | 'custom'
    let activeMode = 'none';
    let currentKey = '';
    let expandedEphRuleKey = '';
    window._ephemeralRuleSelectionMode = 'none';

    const syncVisibilityAndButtons = () => {
      window._ephemeralRuleSelectionMode = activeMode;
      if (customFieldsWrap) {
        customFieldsWrap.style.display = activeMode === 'custom' ? 'block' : 'none';
      }
      if (resetBtn) {
        resetBtn.style.display = activeMode === 'custom' ? 'inline-flex' : 'none';
      }
      if (launchBtn) {
        if (activeMode === 'preset' && currentKey) {
          const r = portalState.allEvaluationRules[currentKey] || {};
          const disp = r.examDisplayName || r.examTitle || currentKey.replace(/^typingtest_/, '').replace(/_/g, ' ');
          launchBtn.innerHTML = `<i class="fa-solid fa-play"></i> Start Practice (${escapeHtml(disp)})`;
        } else if (activeMode === 'custom') {
          launchBtn.innerHTML = `<i class="fa-solid fa-play"></i> Start Practice With Custom Rule`;
        } else {
          launchBtn.innerHTML = `<i class="fa-solid fa-play"></i> Start Quick Practice`;
        }
      }
    };

    const paintEphemeralCards = () => {
      syncVisibilityAndButtons();

      cardWrap.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <span style="font-size:12px; font-weight:800; color:var(--secondary);">Select Evaluation Rule</span>
          <button type="button" id="btn-toggle-ephemeral-custom-rule" class="btn btn-sm ${activeMode === 'custom' ? 'btn-primary' : 'btn-secondary'}" style="font-size:11px; font-weight:800;">
            <i class="fa-solid ${activeMode === 'custom' ? 'fa-chevron-up' : 'fa-sliders'}"></i> ${activeMode === 'custom' ? 'Hide Custom Rule' : 'Enter Custom Rule'}
          </button>
        </div>
        ${typingKeys.length > 0 ? `
          <div class="eval-rule-cards-grid">
            ${typingKeys.map(k => {
              const r = portalState.allEvaluationRules[k] || {};
              const disp = r.examDisplayName || r.examTitle || k.replace(/^typingtest_/, '').replace(/_/g, ' ');
              const isSel = activeMode === 'preset' && k === currentKey;
              const isExpanded = expandedEphRuleKey === k;
              return `
                <div class="eval-rule-select-card rp-rule-card-item ${isSel ? 'selected' : ''}" data-eph-key="${escapeHtml(k)}" style="min-width:0; max-width:100%; overflow:hidden; box-sizing:border-box;">
                  <div class="eval-rule-card-header">
                    <div class="eval-rule-card-title">${escapeHtml(disp)}</div>
                    ${isSel ? '<span style="font-size:10px; font-weight:800; color:#059669; background:rgba(16,185,129,0.12); padding:2px 7px; border-radius:999px; white-space:nowrap; flex-shrink:0;"><i class="fa-solid fa-circle-check"></i> Selected</span>' : ''}
                  </div>
                  <div class="rp-rule-card-chips mono-num">
                    <span class="rp-rule-metric-chip"><i class="fa-regular fa-clock" style="font-size:10px;"></i> ${r.timeLimit || 10}m</span>
                    <span class="rp-rule-metric-chip is-pass"><i class="fa-solid fa-bullseye" style="font-size:10px;"></i> Pass ${r.passingAccuracy ?? 90}%</span>
                  </div>
                  <div class="rp-card-rule-footer-actions">
                    <button type="button" class="btn btn-sm btn-secondary rp-card-view-rule-btn" data-toggle-eph-rule-key="${escapeHtml(k)}">
                      <i class="fa-solid ${isExpanded ? 'fa-eye-slash' : 'fa-eye'}"></i> ${isExpanded ? 'Hide Full Rule' : 'View Full Rule'}
                    </button>
                  </div>
                  ${isExpanded ? `
                    <div class="rp-card-full-rule-details">
                      ${buildCompleteRuleDetailsGridHtml(k, r)}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div style="font-size:12px; color:var(--text-muted); padding:8px 0;">No uploaded Typing rules available yet. Click <strong>Enter Custom Rule</strong> above to configure custom parameters, or start Quick Practice directly.</div>`}
      `;

      const customToggleBtn = cardWrap.querySelector('#btn-toggle-ephemeral-custom-rule');
      if (customToggleBtn) {
        customToggleBtn.onclick = () => {
          if (activeMode === 'custom') {
            activeMode = 'none';
            currentKey = '';
            loaderSel.value = '';
            expandedEphRuleKey = '';
          } else {
            activeMode = 'custom';
            currentKey = '';
            loaderSel.value = '';
            expandedEphRuleKey = '';
            if (typeof resetEphemeralRuleModalDefaults === 'function') {
              resetEphemeralRuleModalDefaults();
            }
          }
          paintEphemeralCards();
        };
      }

      cardWrap.querySelectorAll('.rp-card-view-rule-btn').forEach(btn => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const k = btn.getAttribute('data-toggle-eph-rule-key');
          if (!k) return;
          expandedEphRuleKey = expandedEphRuleKey === k ? '' : k;
          if (activeMode !== 'preset' || currentKey !== k) {
            activeMode = 'preset';
            currentKey = k;
            loaderSel.value = k;
            if (typeof window.loadEphemeralPresetRule === 'function') {
              window.loadEphemeralPresetRule(k);
            } else if (typeof applySavedRuleToEphemeralModal === 'function') {
              applySavedRuleToEphemeralModal(k);
            }
          }
          paintEphemeralCards();
        };
      });

      cardWrap.querySelectorAll('.eval-rule-select-card').forEach(card => {
        card.onclick = () => {
          const k = card.getAttribute('data-eph-key');
          if (!k) return;
          if (activeMode === 'preset' && currentKey === k) {
            activeMode = 'none';
            currentKey = '';
            loaderSel.value = '';
            expandedEphRuleKey = '';
            if (typeof resetEphemeralRuleModalDefaults === 'function') {
              resetEphemeralRuleModalDefaults();
            }
          } else {
            activeMode = 'preset';
            currentKey = k;
            loaderSel.value = k;
            if (expandedEphRuleKey && expandedEphRuleKey !== k) {
              expandedEphRuleKey = '';
            }
            if (typeof window.loadEphemeralPresetRule === 'function') {
              window.loadEphemeralPresetRule(k);
            } else if (typeof applySavedRuleToEphemeralModal === 'function') {
              applySavedRuleToEphemeralModal(k);
            }
          }
          paintEphemeralCards();
        };
      });
    };

    paintEphemeralCards();
  };

window.openTypingRulesCompareModal = function() {
  const rows = buildEvalRuleComparisonRows(portalState.allEvaluationRules);
  let modal = document.getElementById('rp-rules-compare-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rp-rules-compare-modal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,0.58);';
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
  }
  const bodyHtml = rows.length === 0
    ? '<p style="margin:0; font-size:13px; color:var(--text-muted);">No configured typing evaluation rules found yet.</p>'
    : `<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
        <thead>
          <tr style="background:var(--background); text-align:left; border-bottom:2px solid var(--border);">
            <th style="padding:8px 10px;">Rule Name</th>
            <th style="padding:8px 10px;">Time</th>
            <th style="padding:8px 10px;">Backspace</th>
            <th style="padding:8px 10px;">Grace %</th>
            <th style="padding:8px 10px;">Word Formula</th>
            <th style="padding:8px 10px;">Passing</th>
            <th style="padding:8px 10px;">Punctuation</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((r) => `<tr style="border-bottom:1px solid var(--border);">
            <td style="padding:8px 10px; font-weight:800; color:var(--secondary);">${escapeHtml(r.name)}</td>
            <td style="padding:8px 10px;" class="mono-num">${escapeHtml(r.timeLimit)}</td>
            <td style="padding:8px 10px;">${escapeHtml(r.backspace)}</td>
            <td style="padding:8px 10px;" class="mono-num">${escapeHtml(r.gracePct)}</td>
            <td style="padding:8px 10px;">${escapeHtml(r.wordFormula)}</td>
            <td style="padding:8px 10px; font-weight:700;" class="mono-num">${escapeHtml(r.passing)}</td>
            <td style="padding:8px 10px;">${escapeHtml(r.punctuation)}</td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;
  modal.innerHTML = `<div class="card" style="width:100%; max-width:860px; max-height:85vh; overflow:auto; padding:18px 20px; border-radius:14px;">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px;">
      <div>
        <h3 style="margin:0; font-size:16px; color:var(--secondary);"><i class="fa-solid fa-scale-balanced" style="color:var(--primary);"></i> Compare Your Evaluation Rules (Read-Only)</h3>
        <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Side-by-side preview of your existing configured rules — nothing is edited or overwritten.</div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('rp-rules-compare-modal')?.remove()"><i class="fa-solid fa-xmark"></i> Close</button>
    </div>
    ${bodyHtml}
  </div>`;
};

// #4 Live duplicate-word hint before submitting a new word outline request
window.checkWordRequestLiveDuplicateHint = function(rawVal) {
  const hintEl = document.getElementById('words-outline-dup-hint');
  if (!hintEl) return;
  const q = String(rawVal || '').trim();
  if (q.length < 2) {
    hintEl.style.display = 'none';
    hintEl.innerHTML = '';
    return;
  }
  const catalog = (portalState.materialsData || []).filter((m) => {
    if (!m) return false;
    const t = String(m.Type || m.type || '').toLowerCase().replace(/[-_\s]/g, '');
    return t === 'words' || t === 'word' || t === 'outline' || t === 'outlines' || t === 'wordsoutline';
  });
  const matches = findSimilarDictionaryWords(q, catalog, 4);
  if (!matches.length) {
    hintEl.style.display = 'none';
    hintEl.innerHTML = '';
    return;
  }
  const hasExact = matches.some((m) => m.exact);
  hintEl.style.display = 'block';
  hintEl.style.color = hasExact ? '#b91c1c' : '#92400e';
  const tags = matches.map((m) => `<span style="display:inline-block; padding:1px 6px; margin:2px 4px 0 0; border-radius:6px; background:${m.exact ? 'rgba(220,38,38,0.12)' : 'rgba(245,158,11,0.14)'}; font-weight:800;">${escapeHtml(m.title)}</span>`).join('');
  hintEl.innerHTML = hasExact
    ? `<i class="fa-solid fa-triangle-exclamation"></i> Already exists in library: ${tags}`
    : `<i class="fa-solid fa-circle-info"></i> Similar words already uploaded: ${tags}`;
};

// #8 Blind-Typing Focus Mode (visual blur only — never alters textarea.value)
window.applyBlindTypingMaskToInput = function(active) {
  const inp = document.getElementById('test-user-input');
  if (inp) {
    if (active) {
      inp.style.color = 'transparent';
      inp.style.textShadow = '0 0 8px rgba(100,116,139,0.58)';
      inp.style.caretColor = 'var(--primary, #2563eb)';
      inp.dataset.blindMode = '1';
    } else {
      inp.style.color = '';
      inp.style.textShadow = '';
      inp.style.caretColor = '';
      inp.dataset.blindMode = '0';
    }
  }
  const btn = document.getElementById('test-blind-mode-toggle-btn');
  if (btn) {
    btn.innerHTML = active
      ? '<i class="fa-solid fa-eye"></i> Peek Text'
      : '<i class="fa-solid fa-eye-slash"></i> Hide Text';
    btn.style.background = active ? 'rgba(124,58,237,0.16)' : '';
    btn.style.color = active ? '#6d28d9' : '';
    btn.style.borderColor = active ? '#7c3aed' : '';
  }
};

window.toggleBlindTypingFocusMode = function() {
  window._rpBlindTypingModeEnabled = !Boolean(window._rpBlindTypingModeEnabled);
  window.applyBlindTypingMaskToInput(window._rpBlindTypingModeEnabled);
  if (typeof showToast === 'function') {
    showToast(window._rpBlindTypingModeEnabled ? 'Blind-Typing Focus Mode ON — typed text visually hidden.' : 'Blind-Typing Focus Mode OFF — text visible again.');
  }
};

// #7 Typing 30-Second Warm-Up Quick Sprint (untimed, never alters history or rules)
window.openTypingWarmupSprintModal = function() {
  let modal = document.getElementById('rp-typing-warmup-modal');
  if (modal) modal.remove();
  modal = document.createElement('div');
  modal.id = 'rp-typing-warmup-modal';
  modal.className = 'modal-overlay';
  modal.style.cssText = 'position:fixed; inset:0; z-index:10020; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,0.62);';
  let textIdx = Math.floor(Math.random() * WARMUP_SPRINT_TEXTS.length);
  let target = WARMUP_SPRINT_TEXTS[textIdx];
  let secondsLeft = 30;
  let startedAt = 0;
  let timerId = null;
  let finished = false;

  const stopTimer = () => { if (timerId) { clearInterval(timerId); timerId = null; } };
  const closeModal = () => { stopTimer(); modal.remove(); };
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  modal.innerHTML = `<div class="card" style="width:100%; max-width:680px; padding:18px 20px; border-radius:14px; display:flex; flex-direction:column; gap:12px;">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
      <div>
        <h3 style="margin:0; font-size:16px; color:var(--secondary);"><i class="fa-solid fa-stopwatch" style="color:#0f766e;"></i> 30-Second Warm-Up Sprint</h3>
        <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Untracked finger warm-up — does not affect test history or evaluation rules.</div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span id="rp-warmup-timer" class="mono-num" style="font-size:16px; font-weight:900; color:#0f766e; background:rgba(15,118,110,0.1); padding:4px 10px; border-radius:8px;">30s</span>
        <button type="button" id="rp-warmup-close-btn" class="btn btn-secondary btn-sm"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px;">
      <div style="background:var(--background); border:1px solid var(--border); border-radius:9px; padding:7px 10px; text-align:center;">
        <div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Live WPM</div>
        <div id="rp-warmup-wpm" class="mono-num" style="font-size:18px; font-weight:900; color:var(--primary);">0</div>
      </div>
      <div style="background:var(--background); border:1px solid var(--border); border-radius:9px; padding:7px 10px; text-align:center;">
        <div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Accuracy</div>
        <div id="rp-warmup-acc" class="mono-num" style="font-size:18px; font-weight:900; color:#059669;">100%</div>
      </div>
      <div style="background:var(--background); border:1px solid var(--border); border-radius:9px; padding:7px 10px; text-align:center;">
        <div style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Chars</div>
        <div id="rp-warmup-chars" class="mono-num" style="font-size:18px; font-weight:900; color:var(--secondary);">0</div>
      </div>
    </div>
    <div id="rp-warmup-target" style="padding:12px 14px; border-radius:10px; background:var(--background); border:1px solid var(--border); font-size:14.5px; line-height:1.65; color:var(--secondary); font-weight:600; user-select:none;">${escapeHtml(target)}</div>
    <textarea id="rp-warmup-input" class="form-control" rows="3" placeholder="Start typing above sentence — 30s countdown starts on first keypress..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" style="font-size:14.5px; line-height:1.6; margin:0;"></textarea>
    <div id="rp-warmup-done-banner" style="display:none; padding:10px 12px; border-radius:9px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); color:#065f46; font-size:12.5px; font-weight:800;"></div>
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
      <button type="button" id="rp-warmup-retry-btn" class="btn btn-secondary btn-sm"><i class="fa-solid fa-rotate-right"></i> New Sentence / Restart</button>
      <button type="button" id="rp-warmup-done-btn" class="btn btn-primary btn-sm">Done</button>
    </div>
  </div>`;
  document.body.appendChild(modal);

  const inp = modal.querySelector('#rp-warmup-input');
  const timerEl = modal.querySelector('#rp-warmup-timer');
  const wpmEl = modal.querySelector('#rp-warmup-wpm');
  const accEl = modal.querySelector('#rp-warmup-acc');
  const charsEl = modal.querySelector('#rp-warmup-chars');
  const targetEl = modal.querySelector('#rp-warmup-target');
  const bannerEl = modal.querySelector('#rp-warmup-done-banner');

  const updateStats = () => {
    const elapsed = startedAt > 0 ? Math.min(30, Math.max(0.5, (Date.now() - startedAt) / 1000)) : 0.5;
    const st = computeWarmupSprintStats(target, inp ? inp.value : '', elapsed);
    if (wpmEl) wpmEl.textContent = String(st.wpm);
    if (accEl) accEl.textContent = `${st.accuracy}%`;
    if (charsEl) charsEl.textContent = String(st.totalTyped);
    return st;
  };

  const finishSprint = () => {
    if (finished) return;
    finished = true;
    stopTimer();
    if (inp) inp.disabled = true;
    const st = updateStats();
    if (timerEl) timerEl.textContent = '0s';
    if (bannerEl) {
      bannerEl.style.display = 'block';
      bannerEl.textContent = `Warm-up complete! You hit ${st.wpm} WPM at ${st.accuracy}% accuracy. Fingers ready for your full exam!`;
    }
  };

  if (inp) {
    inp.focus();
    inp.addEventListener('input', () => {
      if (finished) return;
      if (!startedAt) {
        startedAt = Date.now();
        timerId = setInterval(() => {
          secondsLeft = Math.max(0, 30 - Math.floor((Date.now() - startedAt) / 1000));
          if (timerEl) timerEl.textContent = `${secondsLeft}s`;
          updateStats();
          if (secondsLeft <= 0) finishSprint();
        }, 250);
      }
      updateStats();
      if (inp.value.length >= target.length) finishSprint();
    });
  }

  modal.querySelector('#rp-warmup-close-btn')?.addEventListener('click', closeModal);
  modal.querySelector('#rp-warmup-done-btn')?.addEventListener('click', closeModal);
  modal.querySelector('#rp-warmup-retry-btn')?.addEventListener('click', () => {
    stopTimer();
    finished = false;
    startedAt = 0;
    secondsLeft = 30;
    textIdx = (textIdx + 1) % WARMUP_SPRINT_TEXTS.length;
    target = WARMUP_SPRINT_TEXTS[textIdx];
    if (targetEl) targetEl.textContent = target;
    if (timerEl) timerEl.textContent = '30s';
    if (wpmEl) wpmEl.textContent = '0';
    if (accEl) accEl.textContent = '100%';
    if (charsEl) charsEl.textContent = '0';
    if (bannerEl) bannerEl.style.display = 'none';
    if (inp) { inp.value = ''; inp.disabled = false; inp.focus(); }
  });
};



