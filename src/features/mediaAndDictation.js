// @ts-nocheck
/**
 * RP Skill Portal — Universal Media Viewer, PDF Reader, Audio Dictation & Shorthand Pads
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { DEFAULT_LOGO_URL, acquireMaterialOpenLock, apiCall, getEvaluationRulesForTab, isMaterialPayloadHydrated, loadSelectedEvaluationRulesIntoForm, logPortalAction, normalizeMaterialRecord, populateSavedRulesQuickDropdown, releaseMaterialOpenLock, renderGlobalWatermark, rpWithActionLock, resolveOrHydrateMaterialRecord, showToast } from './apiAndCore.js';
import { isActionBlockedByUnverifiedEmail, navigateTo, sortMaterialsLatestFirst } from './authAndNavigation.js';
import { buildCompleteRuleDetailsGridHtml, getAllAvailableCbtTests, getCbtResolvedTimerAndSectionsMeta, startCbtMockTest } from './cbtArena.js';
import { PAD_ANNOTATIONS_KEY, getEffectiveAdminRawPermissionsString, getInstituteBatchesList, getUserAssignedBatch, getUserMonitorBatchesList, populateAllBatchSelectDropdowns, probeYouTubeVideoDuration, safeNotify } from './adminPanel.js';
import { escapeHtml, formatHumanReadableDate, formatLiveTestCountdown, getLocalDateString, normalizeMediaClipTimeValue } from '../utils/formatting.ts';
import { checkMaterialAccessPermissions, getUniversalUrl, handleTypingInputProgress, isElementVisibleInDom, preparePassageForInitialWordsRule, renderMaterialsList, renderPitmanList, renderWords, startPitmanTest, startTestTimer, startTypingExam, toggleMobileExamFocusMode, updateLiveTypingStatusBar, updateTestSubmitMinTimeLockUI } from './typingAndEvaluation.js';
import { loadLearningLesson, purgeFakeInjectedRules, renderLearningKeyboard, renderVideoCourseList, updateLearningDisplayAndKeyHighlight, updateLearningStudioCompleteRules } from './videoAndTutor.js';
import { countMasterPassageStrokes, countMasterPassageWords, getThumbnailUrl, getWatermarkText, renderDailyPracticeGoalUI } from './dashboardAndProfile.js';
import { getActiveDictationAudioElement } from './weakVaultAndPlanner.js';
import { extractHardWordsFromPassage, extractNonDirectoryWordsFromPassage } from '../utils/pitman.ts';
import { buildDirectNativeDownloadUrl, buildProtectedMediaProxyUrl, buildStaticHostPdfEmbedCandidates, classifyUniversalResourceUrl, extractGoogleDriveFileId, isGoogleDriveOrDocsUrl } from '../utils/mediaProxy.ts';
import { getCachedMaterialBytes, putCachedMaterialBytes } from '../utils/materialCache.ts';
import { computeNormalizedWordRangeTimeline, mapUnifiedOffsetToTrackTarget, normalizeTrackSegments } from '../utils/audioRangeTimeline.ts';
import { canAdminViewMaterialScope, parseBooleanFlag, resolveAttachedPdfDownloadPermission } from '../utils/permissions.ts';
import { ensurePdfJs, ensurePdfLib } from '../utils/lazyScripts.ts';
import { normalizeUniversalSourceUrl } from '../utils/enterpriseHelpers.ts';
import { registerCardBoundaryRetryHandler, renderCardBoundaryHtml, renderSectionBoundary } from '../utils/cardErrorBoundary.ts';
import { isStrictAudioDictationReport } from '../utils/evaluationEngine.ts';
import { buildAllowedDictationWpmOptions, clampDictationWpmForSource } from '../utils/performanceHelpers.ts';
import { invalidateMemoizedJsonStorage, isLiveTestCardPassageLoading, readMemoizedJsonStorage } from '../utils/loadingStability.ts';
import { readFileAsDataUrlSafe } from '../utils/fileReadHelpers.ts';

const enterImmersiveFullscreenLock = (...args) => (typeof window.enterImmersiveFullscreenLock === 'function' ? window.enterImmersiveFullscreenLock(...args) : undefined);
const exitImmersiveFullscreenLock = (...args) => (typeof window.exitImmersiveFullscreenLock === 'function' ? window.exitImmersiveFullscreenLock(...args) : undefined);
const openUniversalMediaViewer = (...args) => (typeof window.openUniversalMediaViewer === 'function' ? window.openUniversalMediaViewer(...args) : undefined);
const skipMandatoryReadingPhaseAndUnlock = (...args) => (typeof window.skipMandatoryReadingPhaseAndUnlock === 'function' ? window.skipMandatoryReadingPhaseAndUnlock(...args) : undefined);
const switchDictationMergedTrack = (...args) => (typeof window.switchDictationMergedTrack === 'function' ? window.switchDictationMergedTrack(...args) : undefined);
const loadShorthandPadsFromServer = (...args) => (typeof window.loadShorthandPadsFromServer === 'function' ? window.loadShorthandPadsFromServer(...args) : undefined);
const getActiveViewName = () => (typeof window.currentActiveViewName === 'string' && window.currentActiveViewName ? window.currentActiveViewName : (portalState.activeTab || ''));

export const LIVE_SCHEDULED_TESTS_STORAGE_KEY = 'steno_scheduled_live_tests_v1';

function _matchLiveTestCategoryToken(rawVal) {
      const c = String(rawVal || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
      if (!c || c === 'live' || c === 'livetest' || c === 'scheduled' || c === 'all' || c === 'test' || c === 'exam') return '';
      if (c === 'combined' || c === 'multitype' || c === 'multistage' || c.includes('combined')) return 'combined';
      if (c === 'cbt' || c === 'cbttest' || c === 'cbtmock' || c === 'mcq' || c.includes('cbttest') || c.includes('cbtmock') || c.includes('mcq') || c.startsWith('cbt')) return 'cbttest';
      if (c === 'pitman' || c === 'shorthand' || c === 'pitmanbook' || c.includes('pitman') || c.includes('shorthand')) return 'pitman';
      if (c === 'audio' || c === 'dictation' || c === 'audiodictation' || c.includes('audio') || c.includes('dictation')) return 'audio';
      if (c === 'typing' || c === 'typingtest' || c === 'skilltyping' || c.includes('typing')) return 'typingtest';
      return '';
    }

function _lookupLiveTestMaterialType(materialId) {
      const mid = String(materialId || '').trim();
      if (!mid || mid === '-') return '';
      const pools = [
        portalState.materialsData,
        portalState.globalData && portalState.globalData.materials,
        portalState.adminData && portalState.adminData.materials
      ];
      for (let i = 0; i < pools.length; i++) {
        const arr = pools[i];
        if (!Array.isArray(arr)) continue;
        for (let j = 0; j < arr.length; j++) {
          const m = arr[j];
          if (m && String(m.ID || m.id || '').trim() === mid) {
            return _matchLiveTestCategoryToken(m.Type || m.type || '');
          }
        }
      }
      if (typeof getAllAvailableCbtTests === 'function') {
        try {
          const cbtList = getAllAvailableCbtTests();
          if (Array.isArray(cbtList) && cbtList.some(t => String(t.ID || t.id || '').trim() === mid)) {
            return 'cbttest';
          }
        } catch (_e) {}
      }
      return '';
    }

function normalizeLiveTestCategoryKey(rawVal, itemHint = null) {
      const direct = _matchLiveTestCategoryToken(rawVal);
      if (direct) return direct;
      if (itemHint && typeof itemHint === 'object') {
        const fromAlt = _matchLiveTestCategoryToken(itemHint.testType || itemHint.examCategory || itemHint.category || itemHint.type);
        if (fromAlt) return fromAlt;
        const ruleKey = String(itemHint.evalRuleKey || itemHint.EvalRuleKey || '').trim();
        if (ruleKey) {
          const fromRuleKey = _matchLiveTestCategoryToken(ruleKey.split('_')[0] || ruleKey);
          if (fromRuleKey) return fromRuleKey;
          const ruleObj = portalState.allEvaluationRules && portalState.allEvaluationRules[ruleKey];
          if (ruleObj && ruleObj.tabType) {
            const fromRuleTab = _matchLiveTestCategoryToken(ruleObj.tabType);
            if (fromRuleTab) return fromRuleTab;
          }
        }
        const fromMat = _lookupLiveTestMaterialType(itemHint.materialId || itemHint.MaterialID);
        if (fromMat) return fromMat;
        const ov = itemHint.customOverrides;
        if (ov && typeof ov === 'object') {
          if (ov.pitmanImageUrl) return 'pitman';
          if (ov.voiceMode || ov.speedWpm || ov.fluctuationMode || (ov.readingTimeMinutes !== undefined && ov.readingTimeMinutes !== null && String(ov.readingTimeMinutes) !== '')) {
            return 'audio';
          }
        }
        const fromTitle = _matchLiveTestCategoryToken(itemHint.title || itemHint.Title || itemHint.examName);
        if (fromTitle) return fromTitle;
      }
      return '';
    }

function normalizeScheduledLiveTestRecord(lt) {
      if (!lt || typeof lt !== 'object') return null;
      const category = normalizeLiveTestCategoryKey(lt.category || lt.type || lt.testType, lt);
      const rawBatch = String(lt.targetBatch || 'ALL').trim();
      const targetBatch = (!rawBatch || rawBatch === '-' || rawBatch.toUpperCase() === 'ALL_BATCHES') ? 'ALL' : rawBatch;
      const ov = (lt.customOverrides && typeof lt.customOverrides === 'object') ? { ...lt.customOverrides } : null;
      const combinedPartsRaw = Array.isArray(lt.combinedParts)
        ? lt.combinedParts
        : (ov && Array.isArray(ov.combinedParts) ? ov.combinedParts : []);
      const combinedParts = combinedPartsRaw
        .filter(p => p && typeof p === 'object')
        .map((p, i) => ({
          category: _matchLiveTestCategoryToken(p.category || p.type) || 'typingtest',
          materialId: String(p.materialId || '').trim(),
          evalRuleKey: String(p.evalRuleKey || '').trim(),
          label: String(p.label || `Stage ${i + 1}`).trim(),
          customOverrides: (p.customOverrides && typeof p.customOverrides === 'object' && Object.keys(p.customOverrides).length > 0)
            ? { ...p.customOverrides }
            : null
        }))
        .filter(p => p.materialId);
      const effectiveCategory = (combinedParts.length >= 2) ? 'combined' : category;
      const rawTimingMode = String(lt.combinedTimingMode || (ov && ov.combinedTimingMode) || 'strict_lock').trim().toLowerCase();
      const combinedTimingMode = ['strict_lock', 'per_stage_free', 'overall_free'].includes(rawTimingMode) ? rawTimingMode : 'strict_lock';
      const rawOverallMins = Number(lt.combinedOverallMinutes ?? (ov && ov.combinedOverallMinutes) ?? 0);
      const combinedOverallMinutes = (Number.isFinite(rawOverallMins) && rawOverallMins > 0) ? Math.round(rawOverallMins) : 0;
      return {
        ...lt,
        id: String(lt.id || lt.TestID || ('LIVE-' + Date.now())).trim(),
        title: String(lt.title || lt.Title || lt.examName || 'Scheduled Live Test').trim(),
        category: effectiveCategory,
        type: effectiveCategory,
        combinedParts,
        combinedTimingMode,
        combinedOverallMinutes,
        materialId: String(lt.materialId || lt.MaterialID || (combinedParts[0]?.materialId || '')).trim(),
        evalRuleKey: String(lt.evalRuleKey || lt.EvalRuleKey || (combinedParts[0]?.evalRuleKey || '')).trim(),
        targetBatch,
        startTime: String(lt.startTime || lt.StartTime || '').trim(),
        endTime: String(lt.endTime || lt.EndTime || '').trim(),
        resultDisplayMode: String(lt.resultDisplayMode || 'immediate').trim(),
        resultPublishTime: String(lt.resultPublishTime || '').trim(),
        disappearAfterMinutes: (lt.disappearAfterMinutes !== undefined && lt.disappearAfterMinutes !== null && String(lt.disappearAfterMinutes).trim() !== '' && Number.isFinite(Number(lt.disappearAfterMinutes)) && Number(lt.disappearAfterMinutes) >= 0) ? Number(lt.disappearAfterMinutes) : 60,
        autoReminderMinutes: (lt.autoReminderMinutes !== undefined && lt.autoReminderMinutes !== null && Number.isFinite(Number(lt.autoReminderMinutes)))
          ? Number(lt.autoReminderMinutes)
          : 15,
        reattemptScope: (() => {
          const rawScope = String(lt.reattemptScope || lt.ReattemptScope || lt.allowReattempt || lt.AllowReattempt || '').trim().toLowerCase();
          if (rawScope === 'all') return 'all';
          if (rawScope === 'paid' || rawScope === 'on' || rawScope === 'yes' || rawScope === 'true' || rawScope === '1' || lt.allowReattempt === true) return 'paid';
          return 'off';
        })(),
        allowReattempt: (() => {
          const rawScope = String(lt.reattemptScope || lt.ReattemptScope || lt.allowReattempt || lt.AllowReattempt || '').trim().toLowerCase();
          return rawScope === 'all' || rawScope === 'paid' || rawScope === 'on' || rawScope === 'yes' || rawScope === 'true' || rawScope === '1' || lt.allowReattempt === true;
        })(),
        resultAnnounced: Boolean(lt.resultAnnounced),
        customOverrides: ov && Object.keys(ov).length > 0 ? ov : null
      };
    }

export function getScheduledLiveTestsList() {
      try {
        const raw = localStorage.getItem(LIVE_SCHEDULED_TESTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map(normalizeScheduledLiveTestRecord).filter(Boolean);
          }
        }
      } catch (e) {}
      if (typeof portalState.globalData !== 'undefined' && portalState.globalData && Array.isArray(portalState.globalData.scheduledLiveTests) && portalState.globalData.scheduledLiveTests.length > 0) {
        return portalState.globalData.scheduledLiveTests.map(normalizeScheduledLiveTestRecord).filter(Boolean);
      }
      return [];
    }

export function saveScheduledLiveTestsList(list, syncToServer = true) {
      const normalized = (Array.isArray(list) ? list : []).map(normalizeScheduledLiveTestRecord).filter(Boolean);
      try {
        localStorage.setItem(LIVE_SCHEDULED_TESTS_STORAGE_KEY, JSON.stringify(normalized));
      } catch (e) {}
      if (typeof portalState.globalData !== 'undefined' && portalState.globalData) {
        portalState.globalData.scheduledLiveTests = normalized;
      }
      if (typeof portalState.adminData !== 'undefined' && portalState.adminData) {
        portalState.adminData.scheduledLiveTests = normalized;
      }
      if (syncToServer) {
        return apiCall('saveScheduledLiveTests', { liveTests: normalized }, true).then((res) => {
          if (res && res.success && Array.isArray(res.scheduledLiveTests)) {
            const serverNorm = res.scheduledLiveTests.map(normalizeScheduledLiveTestRecord).filter(Boolean);
            try { localStorage.setItem(LIVE_SCHEDULED_TESTS_STORAGE_KEY, JSON.stringify(serverNorm)); } catch (_e) {}
            if (portalState.globalData) portalState.globalData.scheduledLiveTests = serverNorm;
            if (portalState.adminData) portalState.adminData.scheduledLiveTests = serverNorm;
          }
          return res;
        }).catch(() => null);
      }
      return Promise.resolve({ success: true, scheduledLiveTests: normalized });
    }

export function getCombinedStageMeta(cat) {
      const c = String(cat || 'audio').trim().toLowerCase();
      if (c === 'pitman') return { label: 'Pitman Shorthand', color: '#0d9488', icon: 'fa-pen-nib' };
      if (c === 'typingtest') return { label: 'Typing Test', color: '#2563eb', icon: 'fa-keyboard' };
      if (c === 'cbttest') return { label: 'CBT Mock Exam', color: '#7c3aed', icon: 'fa-laptop-file' };
      return { label: 'Audio Dictation', color: '#d97706', icon: 'fa-headphones' };
    }

export function renumberCombinedLiveTestPartRows() {
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!container) return;
      const rows = Array.from(container.querySelectorAll('.rp-combined-part-row'));
      rows.forEach((row, idx) => {
        const numBadge = row.querySelector('.rp-comb-stage-num');
        if (numBadge) numBadge.textContent = `Stage ${idx + 1}`;
        const cat = row.querySelector('.rp-comb-part-cat')?.value || 'audio';
        const meta = getCombinedStageMeta(cat);
        row.style.borderLeftColor = meta.color;
        const typeChip = row.querySelector('.rp-comb-stage-type-chip');
        if (typeChip) {
          typeChip.innerHTML = `<i class="fa-solid ${meta.icon}"></i> ${meta.label}`;
          typeChip.style.color = meta.color;
        }
        const upBtn = row.querySelector('.rp-comb-move-up');
        const dnBtn = row.querySelector('.rp-comb-move-dn');
        if (upBtn) upBtn.disabled = idx === 0;
        if (dnBtn) dnBtn.disabled = idx === rows.length - 1;
      });
      updateCombinedLiveTestSummary();
    }

export function updateCombinedLiveTestSummary() {
      const summaryEl = document.getElementById('live-test-combined-pipeline-summary');
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!summaryEl || !container) return;
      const rows = Array.from(container.querySelectorAll('.rp-combined-part-row'));
      if (rows.length === 0) {
        summaryEl.innerHTML = '<span style="color:var(--text-muted);">Add at least 2 stages to build your Combined Live Test pipeline.</span>';
        return;
      }
      let readyCount = 0;
      let totalMins = 0;
      const chainParts = rows.map((row, idx) => {
        const lbl = String(row.querySelector('.rp-comb-part-label')?.value || `Stage ${idx + 1}`).trim();
        const cat = String(row.querySelector('.rp-comb-part-cat')?.value || 'audio').trim().toLowerCase();
        const matId = String(row.querySelector('.rp-comb-part-mat')?.value || '').trim();
        const ruleKey = String(row.querySelector('.rp-comb-part-rule')?.value || '').trim();
        const meta = getCombinedStageMeta(cat);
        const ruleObj = ruleKey ? (portalState.allEvaluationRules || {})[ruleKey] : null;
        const mins = Number(ruleObj?.timeLimit || 0);
        if (mins > 0) totalMins += mins;
        const isReady = Boolean(matId);
        if (isReady) readyCount++;
        return `<span class="rp-comb-chain-chip" style="border-color:${meta.color};"><strong style="color:${meta.color};">${idx + 1}.</strong> ${escapeHtml(lbl)}${mins > 0 ? ` <span class="mono-num" style="opacity:0.75;">(${mins}m)</span>` : ''} ${isReady ? '<i class="fa-solid fa-circle-check" style="color:#059669;"></i>' : '<i class="fa-solid fa-circle-exclamation" style="color:#d97706;"></i>'}</span>`;
      });
      const allReady = readyCount === rows.length && rows.length >= 2;
      const timingModeSel = document.getElementById('live-test-combined-timing-mode');
      const timingModeVal = String(timingModeSel?.value || 'strict_lock').trim().toLowerCase();
      const overallInputVal = Number(document.getElementById('live-test-combined-overall-mins')?.value || 0);
      const timingBadgeLabel = timingModeVal === 'overall_free'
        ? `Overall Timer (${overallInputVal > 0 ? overallInputVal : (totalMins || 20)}m · Free Switch)`
        : (timingModeVal === 'per_stage_free' ? 'Per-Stage Timers · Free Section Switch' : 'Per-Stage Locked · Sequential');
      summaryEl.innerHTML = `
        <div class="rp-comb-summary-top">
          <span class="mono-num"><strong>${rows.length}</strong> Stages · <strong>${readyCount}/${rows.length}</strong> Configured${totalMins > 0 ? ` · Est. <strong>${totalMins} min</strong>` : ''} · <strong style="color:#4f46e5;">${escapeHtml(timingBadgeLabel)}</strong></span>
          <span style="font-weight:800; color:${allReady ? '#059669' : '#d97706'};">
            ${allReady ? '<i class="fa-solid fa-shield-check"></i> Pipeline Ready to Schedule' : '<i class="fa-solid fa-triangle-exclamation"></i> Select material for each stage'}
          </span>
        </div>
        <div class="rp-comb-chain-flow">${chainParts.join('<i class="fa-solid fa-arrow-right rp-comb-chain-arrow" aria-hidden="true"></i>')}</div>
      `;

      // Sync Combined Stage Evaluation Rules (FULL specification) into Selected Evaluation Rule Preview Card
      const ruleSummaryEl = document.getElementById('live-test-copied-rule-summary');
      const ruleCompleteGridEl = document.getElementById('live-test-selected-rule-complete-grid');
      const catNow = String((document.getElementById('live-test-category') || document.getElementById('livetest-category-select'))?.value || '').trim().toLowerCase();
      if (catNow === 'combined' && ruleCompleteGridEl) {
        if (ruleSummaryEl) {
          ruleSummaryEl.innerHTML = `✅ Combined Multi-Stage Rules · <strong>${rows.length} Stages</strong>${totalMins > 0 ? ` · Total ${totalMins}m` : ''}`;
        }
        ruleCompleteGridEl.innerHTML = rows.map((row, idx) => {
          const rKey = String(row.querySelector('.rp-comb-part-rule')?.value || '').trim();
          const lbl = String(row.querySelector('.rp-comb-part-label')?.value || `Stage ${idx + 1}`).trim();
          const pCat = String(row.querySelector('.rp-comb-part-cat')?.value || 'audio').trim().toLowerCase();
          const pMeta = getCombinedStageMeta(pCat);
          const rObj = rKey && portalState.allEvaluationRules ? portalState.allEvaluationRules[rKey] : null;
          if (!rObj) {
            return `<div style="grid-column: 1 / -1; background:var(--background); border:1px dashed var(--border); border-radius:10px; padding:10px 12px;">
              <strong style="color:${pMeta.color};"><i class="fa-solid ${pMeta.icon}"></i> Stage ${idx + 1}: ${escapeHtml(lbl)}</strong> — <span style="color:var(--text-muted);">Select an Evaluation Rule above to inspect its full parameters</span>
            </div>`;
          }
          const innerDetailsHtml = (typeof buildCompleteRuleDetailsGridHtml === 'function')
            ? buildCompleteRuleDetailsGridHtml(rKey, rObj)
            : `<div><strong>${escapeHtml(rObj.examDisplayName || rObj.examName || rKey)}</strong> · ${rObj.timeLimit || 10}m</div>`;
          return `<div style="grid-column: 1 / -1; background:var(--background); border:1px solid var(--border); border-left:3px solid ${pMeta.color}; border-radius:10px; padding:10px 12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:7px; padding-bottom:5px; border-bottom:1px dashed var(--border);">
              <strong style="color:${pMeta.color}; font-size:12px;"><i class="fa-solid ${pMeta.icon}"></i> Stage ${idx + 1}: ${escapeHtml(lbl)} (${escapeHtml(pMeta.label)})</strong>
              <span style="font-size:11px; font-weight:800; color:var(--secondary);">${escapeHtml(rObj.examDisplayName || rObj.examName || rKey)}</span>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:6px 12px;">${innerDetailsHtml}</div>
          </div>`;
        }).join('');
        _renderCombinedStageStudioBarAndSync(rows);
      }
    }
window.updateCombinedLiveTestSummary = updateCombinedLiveTestSummary;

export function syncCombinedTimingModeFields() {
      const modeSel = document.getElementById('live-test-combined-timing-mode');
      const overallGroup = document.getElementById('group-live-test-combined-overall-mins');
      if (modeSel && overallGroup) {
        overallGroup.style.display = String(modeSel.value || '') === 'overall_free' ? '' : 'none';
      }
      updateCombinedLiveTestSummary();
    }
window.syncCombinedTimingModeFields = syncCombinedTimingModeFields;

let _rpActiveCombinedStudioStageIdx = 0;
let _rpCombinedStudioSyncing = false;
let _rpCombinedStudioListenerBound = false;

function _ensureCombinedStudioDelegatedListener() {
      if (_rpCombinedStudioListenerBound) return;
      const panel = document.getElementById('live-test-custom-overrides-panel');
      if (!panel) return;
      _rpCombinedStudioListenerBound = true;
      const onFieldEdit = () => {
        if (_rpCombinedStudioSyncing) return;
        const cat = String(document.getElementById('live-test-category')?.value || '').trim().toLowerCase();
        if (cat !== 'combined') return;
        _saveCurrentStudioInputsToCombinedStage(_rpActiveCombinedStudioStageIdx);
      };
      panel.addEventListener('input', onFieldEdit);
      panel.addEventListener('change', onFieldEdit);
    }

function _readStudioInputsForCategory(stageCat) {
      const cat = String(stageCat || '').toLowerCase();
      const val = (id) => String(document.getElementById(id)?.value || '').trim();
      const numOrNull = (id) => {
        const raw = val(id);
        if (raw === '') return null;
        const v = parseFloat(raw);
        return Number.isFinite(v) && v > 0 ? v : null;
      };
      const numZeroOk = (id) => {
        const raw = val(id);
        if (raw === '') return null;
        const v = parseFloat(raw);
        return Number.isFinite(v) && v >= 0 ? v : null;
      };
      if (!cat || cat === 'cbttest') return null;
      if (cat === 'typingtest') {
        const ov = {
          passageText: val('live-test-custom-passage'),
          wordFrom: numOrNull('live-test-custom-word-from'),
          wordTo: numOrNull('live-test-custom-word-to')
        };
        return Object.values(ov).some(v => v !== null && v !== '') ? ov : null;
      }
      if (cat === 'pitman') {
        const ov = {
          pitmanImageUrl: val('live-test-custom-pitman-image-url'),
          passageText: val('live-test-custom-passage'),
          wordFrom: numOrNull('live-test-custom-word-from'),
          wordTo: numOrNull('live-test-custom-word-to')
        };
        return Object.values(ov).some(v => v !== null && v !== '') ? ov : null;
      }
      const ov = {
        passageText: val('live-test-custom-passage'),
        voiceMode: val('live-test-custom-voice-mode') || 'cloud_url',
        speedWpm: numOrNull('live-test-custom-speed-wpm'),
        fluctuationMode: val('live-test-custom-fluctuation') || 'off',
        readingTimeMinutes: numZeroOk('live-test-custom-reading-time'),
        wordFrom: numOrNull('live-test-custom-word-from'),
        wordTo: numOrNull('live-test-custom-word-to')
      };
      return Object.values(ov).some(v => v !== null && v !== '') ? ov : null;
    }

function _saveCurrentStudioInputsToCombinedStage(stageIdx) {
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!container) return;
      const rows = Array.from(container.querySelectorAll('.rp-combined-part-row'));
      const row = rows[stageIdx];
      if (!row) return;
      const stageCat = String(row.querySelector('.rp-comb-part-cat')?.value || 'audio').trim().toLowerCase();
      row._stageOverrides = _readStudioInputsForCategory(stageCat);
    }

function _renderCombinedStageStudioBarAndSync(rowsArg) {
      const bar = document.getElementById('live-test-combined-stage-studio-bar');
      const pillsHost = document.getElementById('live-test-combined-stage-studio-pills');
      const container = document.getElementById('live-test-combined-parts-rows');
      const rows = Array.isArray(rowsArg) ? rowsArg : (container ? Array.from(container.querySelectorAll('.rp-combined-part-row')) : []);
      if (!bar || !pillsHost) return;
      if (rows.length === 0) {
        bar.style.display = 'none';
        return;
      }
      _ensureCombinedStudioDelegatedListener();
      bar.style.display = 'flex';
      if (_rpActiveCombinedStudioStageIdx < 0 || _rpActiveCombinedStudioStageIdx >= rows.length) {
        _rpActiveCombinedStudioStageIdx = 0;
      }
      pillsHost.innerHTML = rows.map((row, idx) => {
        const lbl = String(row.querySelector('.rp-comb-part-label')?.value || `Stage ${idx + 1}`).trim();
        const cat = String(row.querySelector('.rp-comb-part-cat')?.value || 'audio').trim().toLowerCase();
        const meta = getCombinedStageMeta(cat);
        const isActive = idx === _rpActiveCombinedStudioStageIdx;
        const hasOv = Boolean(row._stageOverrides && Object.keys(row._stageOverrides).length > 0);
        return `<button type="button" class="btn btn-sm ${isActive ? 'btn-primary' : 'btn-secondary'}" style="font-size:11.5px; font-weight:800; padding:6px 11px; ${isActive ? '' : `border-color:${meta.color};`}" onclick="window.selectCombinedLiveTestStudioStage(${idx}, false)">
          <i class="fa-solid ${meta.icon}"></i> Stage ${idx + 1}: ${escapeHtml(lbl)}${hasOv ? ' ✓' : ''}
        </button>`;
      }).join('');
      window.selectCombinedLiveTestStudioStage(_rpActiveCombinedStudioStageIdx, false, true);
    }

window.selectCombinedLiveTestStudioStage = function(stageIdx, forceRecopyOriginal = false, skipSavePrev = false) {
      const container = document.getElementById('live-test-combined-parts-rows');
      const panel = document.getElementById('live-test-custom-overrides-panel');
      if (!container || !panel) return;
      const rows = Array.from(container.querySelectorAll('.rp-combined-part-row'));
      if (rows.length === 0) return;
      if (!skipSavePrev && stageIdx !== _rpActiveCombinedStudioStageIdx) {
        _saveCurrentStudioInputsToCombinedStage(_rpActiveCombinedStudioStageIdx);
      }
      const nextIdx = Math.max(0, Math.min(rows.length - 1, Number(stageIdx) || 0));
      _rpActiveCombinedStudioStageIdx = nextIdx;
      const row = rows[nextIdx];
      const stageCat = String(row.querySelector('.rp-comb-part-cat')?.value || 'audio').trim().toLowerCase();
      const stageMatId = String(row.querySelector('.rp-comb-part-mat')?.value || '').trim();
      const stageRuleKey = String(row.querySelector('.rp-comb-part-rule')?.value || '').trim();
      const stageLabel = String(row.querySelector('.rp-comb-part-label')?.value || `Stage ${nextIdx + 1}`).trim();

      // Update active button state without recursive loop
      const pillsHost = document.getElementById('live-test-combined-stage-studio-pills');
      if (pillsHost) {
        Array.from(pillsHost.querySelectorAll('button')).forEach((b, i) => {
          b.className = `btn btn-sm ${i === nextIdx ? 'btn-primary' : 'btn-secondary'}`;
        });
      }

      // Show type-specific studio fields for this stage's category
      panel.querySelectorAll('.live-type-field-group[data-live-types]').forEach((el) => {
        if (stageCat === 'cbttest') {
          el.style.display = 'none';
          return;
        }
        const types = String(el.getAttribute('data-live-types') || '').split(',').map(s => s.trim().toLowerCase());
        const show = types.includes(stageCat);
        if (el.id === 'live-test-adjusted-passage-box') {
          if (!show) el.style.display = 'none';
        } else {
          el.style.display = show ? '' : 'none';
        }
      });

      const helperEl = document.getElementById('live-test-mode-helper-desc');
      const matSummaryEl = document.getElementById('live-test-copied-mat-summary');
      const allMats = (portalState.adminData && Array.isArray(portalState.adminData.materials) && portalState.adminData.materials.length > 0)
        ? portalState.adminData.materials
        : (portalState.materialsData || []);
      const cbtList = (stageCat === 'cbttest' && typeof getAllAvailableCbtTests === 'function') ? getAllAvailableCbtTests() : [];
      const foundMat = stageCat === 'cbttest'
        ? cbtList.find(m => String(m.ID || m.id) === stageMatId)
        : allMats.find(m => String(m.ID || m.id) === stageMatId);
      const foundRule = stageRuleKey && portalState.allEvaluationRules ? portalState.allEvaluationRules[stageRuleKey] : null;

      if (helperEl) {
        if (stageCat === 'cbttest') {
          helperEl.innerText = `Stage ${nextIdx + 1} (${stageLabel}) — CBT Mock Exam: Uses the selected CBT Question Bank directly in isolated live exam mode following its stage Evaluation Rule above.`;
        } else if (stageCat === 'pitman') {
          helperEl.innerText = `Stage ${nextIdx + 1} (${stageLabel}) — Pitman Book Studio: Customize isolated Pitman Plate Image, Word Range & Transcription Passage strictly for this stage (original stays unchanged).`;
        } else if (stageCat === 'typingtest') {
          helperEl.innerText = `Stage ${nextIdx + 1} (${stageLabel}) — Typing Studio: Customize isolated Typing Passage & Word Range strictly for this stage (original stays unchanged).`;
        } else {
          helperEl.innerText = `Stage ${nextIdx + 1} (${stageLabel}) — Audio Dictation Studio: Customize isolated Audio Mode, WPM Speed, Fluctuation, Reading Time, Word Range & Passage strictly for this stage (original stays unchanged).`;
        }
      }

      _rpCombinedStudioSyncing = true;
      try {
        const setVal = (id, v) => {
          const el = document.getElementById(id);
          if (el) el.value = (v !== undefined && v !== null) ? String(v) : '';
        };
        if (stageCat === 'cbttest') {
          if (matSummaryEl) {
            matSummaryEl.innerHTML = foundMat
              ? `✅ Stage ${nextIdx + 1} CBT: <strong>${escapeHtml(foundMat.Title || foundMat.title || 'CBT Bank')}</strong>`
              : `Select a CBT Question Bank for Stage ${nextIdx + 1} above`;
          }
          return;
        }
        const savedOv = (!forceRecopyOriginal && row._stageOverrides && typeof row._stageOverrides === 'object') ? row._stageOverrides : null;
        if (savedOv && Object.keys(savedOv).length > 0) {
          setVal('live-test-custom-passage', savedOv.passageText || '');
          setVal('live-test-custom-word-from', savedOv.wordFrom ?? '');
          setVal('live-test-custom-word-to', savedOv.wordTo ?? '');
          setVal('live-test-custom-pitman-image-url', savedOv.pitmanImageUrl || '');
          setVal('live-test-custom-voice-mode', savedOv.voiceMode || 'cloud_url');
          setVal('live-test-custom-speed-wpm', savedOv.speedWpm ?? '');
          setVal('live-test-custom-fluctuation', savedOv.fluctuationMode || 'off');
          setVal('live-test-custom-reading-time', savedOv.readingTimeMinutes ?? '');
          const wc = countMasterPassageWords(savedOv.passageText || '');
          const sc = countMasterPassageStrokes(savedOv.passageText || '');
          if (matSummaryEl) {
            matSummaryEl.innerHTML = `✅ Stage ${nextIdx + 1} Isolated Copy: <strong>${escapeHtml(foundMat?.Title || stageLabel)}</strong> · ${wc.toLocaleString()} Words · ${sc.toLocaleString()} Strokes`;
          }
        } else if (foundMat) {
          const extracted = _extractLiveMaterialDetails(foundMat, stageCat);
          const rawPassage = extracted.passage || '';
          const wCount = countMasterPassageWords(rawPassage);
          const sCount = countMasterPassageStrokes(rawPassage);
          setVal('live-test-custom-passage', rawPassage);
          setVal('live-test-custom-pitman-image-url', stageCat === 'pitman' ? (extracted.pitmanImageUrl || '') : '');
          if (stageCat === 'audio') {
            const hasAudioUrl = Boolean(foundMat.ContentOrUrl && /^https?:\/\//i.test(String(foundMat.ContentOrUrl)));
            setVal('live-test-custom-voice-mode', hasAudioUrl ? 'cloud_url' : 'human');
            const stageBaseWpm = detectBaseWpmFromAudioItem(foundMat, 0);
            setVal('live-test-custom-speed-wpm', stageBaseWpm || 80);
            setVal('live-test-custom-fluctuation', 'off');
            setVal('live-test-custom-reading-time', foundRule && foundRule.readingTimeMinutes !== undefined ? foundRule.readingTimeMinutes : 2);
            setVal('live-test-custom-word-from', 1);
            setVal('live-test-custom-word-to', wCount > 0 ? wCount : '');
          } else {
            setVal('live-test-custom-word-from', '');
            setVal('live-test-custom-word-to', '');
          }
          row._stageOverrides = _readStudioInputsForCategory(stageCat);
          if (matSummaryEl) {
            matSummaryEl.innerHTML = `✅ Stage ${nextIdx + 1} Copied: <strong>${escapeHtml(foundMat.Title || stageLabel)}</strong> · ${wCount.toLocaleString()} Words · ${sCount.toLocaleString()} Strokes`;
          }
        } else {
          setVal('live-test-custom-passage', '');
          setVal('live-test-custom-pitman-image-url', '');
          setVal('live-test-custom-word-from', '');
          setVal('live-test-custom-word-to', '');
          if (matSummaryEl) {
            matSummaryEl.textContent = `Select a material for Stage ${nextIdx + 1} above to auto-load its isolated studio details`;
          }
        }
      } finally {
        _rpCombinedStudioSyncing = false;
      }
      if (typeof window.updateLiveTestPitmanImagePreview === 'function') window.updateLiveTestPitmanImagePreview();
      if (typeof window.updateLiveTestAdjustedPassagePreview === 'function') window.updateLiveTestAdjustedPassagePreview();
    };

export function populateCombinedPartRowOptions(rowEl, prefill = {}) {
      if (!rowEl) return;
      const catSel = rowEl.querySelector('.rp-comb-part-cat');
      const matSel = rowEl.querySelector('.rp-comb-part-mat');
      const ruleSel = rowEl.querySelector('.rp-comb-part-rule');
      if (!catSel || !matSel || !ruleSel) return;
      const cat = String(prefill.category || catSel.value || 'audio').trim().toLowerCase();
      if (prefill.category) catSel.value = cat;

      const allMats = sortMaterialsLatestFirst(
        (portalState.adminData && Array.isArray(portalState.adminData.materials) && portalState.adminData.materials.length > 0)
          ? portalState.adminData.materials
          : (portalState.materialsData || [])
      );
      matSel.innerHTML = '<option value="">-- Select Material --</option>';
      if (cat === 'cbttest') {
        const cbtList = typeof getAllAvailableCbtTests === 'function' ? getAllAvailableCbtTests() : [];
        cbtList.forEach(t => {
          const opt = document.createElement('option');
          opt.value = t.ID || t.id;
          opt.innerText = `[CBT] ${t.Title || t.title}`;
          matSel.appendChild(opt);
        });
      } else {
        allMats.filter(m => String(m.Type || '').toLowerCase() === cat).forEach(m => {
          const opt = document.createElement('option');
          opt.value = m.ID;
          opt.innerText = `[${(m.Subtab || cat).toUpperCase()}] ${m.Title}`;
          matSel.appendChild(opt);
        });
      }
      if (prefill.materialId) matSel.value = String(prefill.materialId);

      const allKeys = Object.keys(portalState.allEvaluationRules || {}).filter(k => k !== 'default' && k !== 'ephemeral_learning_once');
      let matchingKeys = allKeys.filter(k => {
        const r = portalState.allEvaluationRules[k] || {};
        const rTab = String(r.tabType || '').toLowerCase();
        const lowK = k.toLowerCase();
        if (cat === 'pitman') return rTab === 'pitman' || lowK === 'pitman' || lowK.startsWith('pitman_');
        if (cat === 'audio') return rTab === 'audio' || lowK === 'audio' || lowK.startsWith('audio_') || (lowK.startsWith('exam_') && !rTab);
        if (cat === 'typingtest') return rTab === 'typingtest' || lowK === 'typingtest' || lowK.startsWith('typing_') || lowK.startsWith('typingtest_');
        if (cat === 'cbttest') return rTab === 'cbttest' || lowK === 'cbttest' || lowK.startsWith('cbttest_');
        return rTab === cat;
      });
      if (matchingKeys.length === 0 && allKeys.length > 0) {
        matchingKeys = allKeys;
      }
      if (matchingKeys.length > 0) {
        ruleSel.innerHTML = '<option value="">-- Select Evaluation Rule * --</option>' + matchingKeys.map(k => {
          const r = portalState.allEvaluationRules[k] || {};
          const dispName = r.examDisplayName || r.examName || k;
          const mins = r.timeLimit ? ` (${r.timeLimit}m)` : '';
          return `<option value="${escapeHtml(k)}">${escapeHtml(dispName)}${escapeHtml(mins)}</option>`;
        }).join('');
      } else {
        ruleSel.innerHTML = '<option value="">-- Default Standard Rule --</option>';
      }
      if (prefill.evalRuleKey && matchingKeys.includes(String(prefill.evalRuleKey))) {
        ruleSel.value = String(prefill.evalRuleKey);
      } else if (matchingKeys.length === 1 && !prefill.evalRuleKey) {
        ruleSel.value = matchingKeys[0];
      }
      renumberCombinedLiveTestPartRows();
    }

export function addCombinedLiveTestPartRow(prefill = {}) {
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!container) return;
      const idx = container.querySelectorAll('.rp-combined-part-row').length + 1;
      const initCat = String(prefill.category || 'audio').trim().toLowerCase();
      const meta = getCombinedStageMeta(initCat);
      const row = document.createElement('div');
      row.className = 'rp-combined-part-row rp-combined-stage-card';
      row.style.borderLeftColor = meta.color;
      row.innerHTML = `
        <div class="rp-combined-stage-head">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="rp-comb-stage-num">Stage ${idx}</span>
            <span class="rp-comb-stage-type-chip" style="color:${meta.color};"><i class="fa-solid ${meta.icon}"></i> ${meta.label}</span>
          </div>
          <div style="display:flex; align-items:center; gap:4px;">
            <button type="button" class="btn btn-secondary btn-sm rp-table-icon-btn rp-comb-move-up" title="Move Stage Up" onclick="moveCombinedLiveTestPartRow(this, -1)"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn btn-secondary btn-sm rp-table-icon-btn rp-comb-move-dn" title="Move Stage Down" onclick="moveCombinedLiveTestPartRow(this, 1)"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn btn-danger btn-sm rp-table-icon-btn" title="Remove Stage" onclick="removeCombinedLiveTestPartRow(this)"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
        <div class="rp-combined-stage-fields">
          <div>
            <label style="font-size:11px; font-weight:800; color:var(--text-muted);">Stage Title</label>
            <input type="text" class="form-control rp-comb-part-label" value="${escapeHtml(prefill.label || `Part ${idx}`)}" placeholder="e.g. Part ${idx} - Steno">
          </div>
          <div>
            <label style="font-size:11px; font-weight:800; color:var(--text-muted);">Test Type *</label>
            <select class="form-control rp-comb-part-cat" required>
              <option value="audio">Audio Dictation</option>
              <option value="pitman">Pitman Shorthand</option>
              <option value="typingtest">Typing Test</option>
              <option value="cbttest">CBT Mock Exam</option>
            </select>
          </div>
          <div>
            <label style="font-size:11px; font-weight:800; color:var(--text-muted);">Material / Exercise *</label>
            <select class="form-control rp-comb-part-mat" required></select>
          </div>
          <div>
            <label style="font-size:11px; font-weight:800; color:var(--primary);">Evaluation Rule *</label>
            <select class="form-control rp-comb-part-rule" required></select>
          </div>
        </div>`;
      row._stageOverrides = (prefill.customOverrides && typeof prefill.customOverrides === 'object')
        ? { ...prefill.customOverrides }
        : null;
      container.appendChild(row);
      const catSel = row.querySelector('.rp-comb-part-cat');
      const matSel = row.querySelector('.rp-comb-part-mat');
      const ruleSel = row.querySelector('.rp-comb-part-rule');
      const labelInp = row.querySelector('.rp-comb-part-label');
      if (catSel) catSel.addEventListener('change', () => {
        row._stageOverrides = null;
        populateCombinedPartRowOptions(row);
        if (typeof window.updateLiveTestUploadFieldsByType === 'function') window.updateLiveTestUploadFieldsByType();
      });
      if (matSel) matSel.addEventListener('change', () => {
        row._stageOverrides = null;
        if (typeof window.updateLiveTestUploadFieldsByType === 'function') window.updateLiveTestUploadFieldsByType();
        updateCombinedLiveTestSummary();
      });
      if (ruleSel) ruleSel.addEventListener('change', () => updateCombinedLiveTestSummary());
      if (labelInp) labelInp.addEventListener('input', () => updateCombinedLiveTestSummary());
      populateCombinedPartRowOptions(row, prefill);
    }

export function moveCombinedLiveTestPartRow(btnEl, direction) {
      const container = document.getElementById('live-test-combined-parts-rows');
      const row = btnEl?.closest('.rp-combined-part-row');
      if (!container || !row) return;
      if (direction < 0 && row.previousElementSibling) {
        container.insertBefore(row, row.previousElementSibling);
      } else if (direction > 0 && row.nextElementSibling) {
        container.insertBefore(row.nextElementSibling, row);
      }
      renumberCombinedLiveTestPartRows();
    }
window.moveCombinedLiveTestPartRow = moveCombinedLiveTestPartRow;

export function removeCombinedLiveTestPartRow(btnEl) {
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!container) return;
      const rows = container.querySelectorAll('.rp-combined-part-row');
      if (rows.length <= 2) {
        showToast('A Combined Live Test requires at least 2 stages.', 'warning');
        return;
      }
      btnEl?.closest('.rp-combined-part-row')?.remove();
      renumberCombinedLiveTestPartRows();
    }

export function readCombinedLiveTestPartsFromForm() {
      const container = document.getElementById('live-test-combined-parts-rows');
      if (!container) return [];
      _saveCurrentStudioInputsToCombinedStage(_rpActiveCombinedStudioStageIdx);
      return Array.from(container.querySelectorAll('.rp-combined-part-row')).map((row, idx) => ({
        label: String(row.querySelector('.rp-comb-part-label')?.value || `Stage ${idx + 1}`).trim(),
        category: String(row.querySelector('.rp-comb-part-cat')?.value || 'typingtest').trim().toLowerCase(),
        materialId: String(row.querySelector('.rp-comb-part-mat')?.value || '').trim(),
        evalRuleKey: String(row.querySelector('.rp-comb-part-rule')?.value || '').trim(),
        customOverrides: (row._stageOverrides && typeof row._stageOverrides === 'object' && Object.keys(row._stageOverrides).length > 0)
          ? { ...row._stageOverrides }
          : null
      })).filter(p => p.materialId);
    }

export function populateLiveTestMaterialOptions(skipAutoCopy = false) {
      const catSel = document.getElementById('live-test-category') || document.getElementById('livetest-category-select');
      const matSel = document.getElementById('live-test-material-id') || document.getElementById('livetest-material-select');
      const ruleSel = document.getElementById('live-test-eval-rule');
      if (!catSel || !matSel) return;
      const cat = String(catSel.value || '').trim();
      const singleMatGroup = document.getElementById('group-live-test-single-material');
      const singleRuleGroup = document.getElementById('group-live-test-single-rule');
      const combinedBuilder = document.getElementById('live-test-combined-parts-builder');
      const singleRulePreview = document.getElementById('live-test-selected-rule-preview-card');
      const singleOverridesPanel = document.getElementById('live-test-custom-overrides-panel');

      if (cat === 'combined') {
        if (singleMatGroup) singleMatGroup.style.display = 'none';
        if (singleRuleGroup) singleRuleGroup.style.display = 'none';
        if (singleRulePreview) singleRulePreview.style.display = 'flex';
        matSel.required = false;
        if (ruleSel) ruleSel.required = false;
        if (combinedBuilder) combinedBuilder.style.display = 'block';
        const rowsHost = document.getElementById('live-test-combined-parts-rows');
        if (rowsHost) {
          const existingRows = rowsHost.querySelectorAll('.rp-combined-part-row');
          if (existingRows.length < 2) {
            rowsHost.innerHTML = '';
            addCombinedLiveTestPartRow({ label: 'Stage 1 — Audio / Shorthand', category: 'audio' });
            addCombinedLiveTestPartRow({ label: 'Stage 2 — CBT / Typing', category: 'cbttest' });
          } else {
            existingRows.forEach(r => {
              const curCat = r.querySelector('.rp-comb-part-cat')?.value || 'audio';
              const curMat = r.querySelector('.rp-comb-part-mat')?.value || '';
              const curRule = r.querySelector('.rp-comb-part-rule')?.value || '';
              populateCombinedPartRowOptions(r, { category: curCat, materialId: curMat, evalRuleKey: curRule });
            });
          }
        }
        if (typeof window.updateLiveTestUploadFieldsByType === 'function') {
          window.updateLiveTestUploadFieldsByType();
        }
        updateCombinedLiveTestSummary();
        return;
      } else {
        if (singleMatGroup) singleMatGroup.style.display = '';
        if (singleRuleGroup) singleRuleGroup.style.display = '';
        if (singleRulePreview) singleRulePreview.style.display = 'flex';
        matSel.required = true;
        if (ruleSel) ruleSel.required = true;
        if (combinedBuilder) combinedBuilder.style.display = 'none';
      }

      const allMats = sortMaterialsLatestFirst(
        (portalState.adminData && Array.isArray(portalState.adminData.materials) && portalState.adminData.materials.length > 0)
          ? portalState.adminData.materials
          : (portalState.materialsData || [])
      );

      matSel.innerHTML = '<option value="">-- Select Material / Exercise --</option>';
      if (cat === 'cbttest') {
        const cbtList = typeof getAllAvailableCbtTests === 'function' ? getAllAvailableCbtTests() : [];
        cbtList.forEach(t => {
          const opt = document.createElement('option');
          opt.value = t.ID || t.id;
          opt.innerText = `[CBT] ${t.Title || t.title} (${t.Subtab || t.examCategory || 'CBT'})`;
          matSel.appendChild(opt);
        });
      } else if (cat) {
        const filtered = allMats.filter(m => String(m.Type || '').toLowerCase() === cat.toLowerCase());
        filtered.forEach(m => {
          const opt = document.createElement('option');
          opt.value = m.ID;
          opt.innerText = `[${(m.Subtab || cat).toUpperCase()}] ${m.Title}`;
          matSel.appendChild(opt);
        });
      }

      if (ruleSel) {
        if (!cat) {
          ruleSel.innerHTML = '<option value="">-- Select Evaluation Rule --</option>';
        } else {
          const allKeys = Object.keys(portalState.allEvaluationRules || {}).filter(k => k !== 'default' && k !== 'ephemeral_learning_once');
          const matchingKeys = allKeys.filter(k => {
            const r = portalState.allEvaluationRules[k] || {};
            const rTab = String(r.tabType || '').toLowerCase();
            const lowK = k.toLowerCase();
            if (cat === 'pitman') return rTab === 'pitman' || lowK === 'pitman' || lowK.startsWith('pitman_');
            if (cat === 'audio') return rTab === 'audio' || lowK === 'audio' || lowK.startsWith('audio_') || (lowK.startsWith('exam_') && !rTab);
            if (cat === 'typingtest') return rTab === 'typingtest' || lowK === 'typingtest' || lowK.startsWith('typing_') || lowK.startsWith('typingtest_');
            if (cat === 'cbttest') return rTab === 'cbttest' || lowK === 'cbttest' || lowK.startsWith('cbttest_');
            return rTab === cat.toLowerCase() || lowK.startsWith(cat.toLowerCase());
          });
          if (matchingKeys.length > 0) {
            ruleSel.innerHTML = '<option value="">-- Select Evaluation Rule --</option>' + matchingKeys.map(k => {
              const r = portalState.allEvaluationRules[k] || {};
              return `<option value="${escapeHtml(k)}">${escapeHtml(r.examDisplayName || r.examName || k)} (${escapeHtml(String(r.timeLimit || 10))}m)</option>`;
            }).join('');
          } else {
            ruleSel.innerHTML = `<option value="">No evaluation rule is there</option>`;
          }
        }
      }
      if (typeof window.updateLiveTestUploadFieldsByType === 'function') {
        window.updateLiveTestUploadFieldsByType();
      }
      if (!skipAutoCopy && typeof window.loadSelectedMaterialAndRuleIntoLiveOverrides === 'function') {
        window.loadSelectedMaterialAndRuleIntoLiveOverrides(true, true);
      }
    }

function _isLiveMediaUrlString(val) {
      const s = String(val || '').trim();
      if (!s || s === '-') return false;
      return /^(https?:\/\/|data:image\/|blob:|\/|\.\.?\/)/i.test(s) || /\.(png|jpe?g|webp|gif|svg|pdf|mp3|wav|m4a|ogg)(\?.*)?$/i.test(s);
    }

function _extractLiveMaterialDetails(foundMat, cat) {
      if (!foundMat) return { passage: '', pitmanImageUrl: '', thumbUrl: '' };
      const c = String(cat || foundMat.Type || '').toLowerCase();
      const rawContent = String(foundMat.ContentOrUrl || '').trim();
      const rawThumb = String(foundMat.ThumbnailUrl || '').trim();
      const rawLogo = String(foundMat.LogoUrl || '').trim();
      let passage = '';
      let pitmanImageUrl = '';
      if (c === 'audio') {
        passage = (rawThumb && rawThumb !== '-' && !_isLiveMediaUrlString(rawThumb))
          ? rawThumb
          : (rawContent && rawContent !== '-' && !_isLiveMediaUrlString(rawContent) ? rawContent : '');
      } else {
        // Typing Test & Pitman Book store passage text in ContentOrUrl
        passage = (rawContent && rawContent !== '-' && !_isLiveMediaUrlString(rawContent))
          ? rawContent
          : (rawThumb && rawThumb !== '-' && !_isLiveMediaUrlString(rawThumb) ? rawThumb : '');
      }
      if (c === 'pitman') {
        pitmanImageUrl = _isLiveMediaUrlString(rawThumb)
          ? rawThumb
          : (_isLiveMediaUrlString(rawLogo) ? rawLogo : (_isLiveMediaUrlString(rawContent) ? rawContent : ''));
      }
      const thumbUrl = _isLiveMediaUrlString(rawLogo)
        ? rawLogo
        : (c === 'pitman'
            ? ''
            : (_isLiveMediaUrlString(rawThumb) ? rawThumb : (typeof getThumbnailUrl === 'function' ? getThumbnailUrl(foundMat) : '')));
      return { passage, pitmanImageUrl, thumbUrl };
    }

window.updateLiveTestPitmanImagePreview = function() {
      const urlInput = document.getElementById('live-test-custom-pitman-image-url');
      const wrap = document.getElementById('live-test-custom-pitman-image-preview-wrap');
      const img = document.getElementById('live-test-custom-pitman-image-preview');
      if (!wrap || !img) return;
      const rawUrl = String(urlInput?.value || '').trim();
      if (!rawUrl || !_isLiveMediaUrlString(rawUrl)) {
        wrap.style.display = 'none';
        img.src = '';
        return;
      }
      const resolved = typeof getUniversalUrl === 'function' ? getUniversalUrl(rawUrl, 'image') : rawUrl;
      img.src = resolved;
      wrap.style.display = 'flex';
    };

window.updateLiveTestAdjustedPassagePreview = function() {
      const cat = String(document.getElementById('live-test-category')?.value || '').toLowerCase();
      const rawPassage = String(document.getElementById('live-test-custom-passage')?.value || '').trim();
      const metricsBadge = document.getElementById('live-test-passage-metrics-badge');
      const totalWords = countMasterPassageWords(rawPassage);
      const totalStrokes = countMasterPassageStrokes(rawPassage);
      if (metricsBadge) {
        metricsBadge.textContent = `${totalWords.toLocaleString()} Words · ${totalStrokes.toLocaleString()} Strokes`;
      }

      const adjBox = document.getElementById('live-test-adjusted-passage-box');
      const adjMeta = document.getElementById('live-test-adjusted-passage-meta');
      const adjPreview = document.getElementById('live-test-adjusted-passage-preview');
      if (!adjBox || !adjPreview) return;

      if (!cat || cat === 'cbttest' || !rawPassage) {
        adjBox.style.display = 'none';
        return;
      }

      const fromRaw = String(document.getElementById('live-test-custom-word-from')?.value || '').trim();
      const toRaw = String(document.getElementById('live-test-custom-word-to')?.value || '').trim();
      const wordsArr = rawPassage.split(/\s+/).filter(Boolean);
      if (wordsArr.length === 0 || (!fromRaw && !toRaw)) {
        adjBox.style.display = 'none';
        return;
      }

      const fW = Math.max(1, Math.min(wordsArr.length, parseInt(fromRaw, 10) || 1));
      const tW = Math.max(fW, Math.min(wordsArr.length, parseInt(toRaw, 10) || wordsArr.length));
      const slicedText = wordsArr.slice(fW - 1, tW).join(' ');
      const activeWords = countMasterPassageWords(slicedText);
      const activeStrokes = countMasterPassageStrokes(slicedText);

      adjBox.style.display = 'block';
      if (adjMeta) {
        adjMeta.textContent = `Words ${fW} → ${tW} · ${activeWords.toLocaleString()} Active Words · ${activeStrokes.toLocaleString()} Strokes`;
      }
      adjPreview.textContent = slicedText;
    };

window.updateLiveTestUploadFieldsByType = function() {
      const cat = String(document.getElementById('live-test-category')?.value || '').toLowerCase();
      const panel = document.getElementById('live-test-custom-overrides-panel');
      const ruleCard = document.getElementById('live-test-selected-rule-preview-card');
      const combinedBar = document.getElementById('live-test-combined-stage-studio-bar');
      if (ruleCard) ruleCard.style.display = 'flex';
      if (!panel) return;

      const editingId = String(document.getElementById('live-test-editing-id')?.value || '').trim();
      const singleMatId = String(document.getElementById('live-test-material-id')?.value || '').trim();

      if (cat === 'combined') {
        const combRows = Array.from(document.querySelectorAll('#live-test-combined-parts-rows .rp-combined-part-row'));
        const hasSelectedCombinedMat = combRows.some((r) => {
          const rCat = String(r.querySelector('.rp-comb-part-cat')?.value || '').toLowerCase();
          const rMat = String(r.querySelector('.rp-comb-part-mat')?.value || '').trim();
          return rCat !== 'cbttest' && (Boolean(rMat) || Boolean(r._stageOverrides && Object.keys(r._stageOverrides).length > 0));
        });
        if (!hasSelectedCombinedMat && !editingId) {
          panel.style.display = 'none';
          if (combinedBar) combinedBar.style.display = 'none';
          return;
        }
        panel.style.display = 'flex';
        if (combinedBar) combinedBar.style.display = 'flex';
        _renderCombinedStageStudioBarAndSync();
        return;
      }
      if (combinedBar) combinedBar.style.display = 'none';

      // Keep Live Test Isolated Material Studio hidden until a material is selected (and always hidden for CBT)
      if (!cat || cat === 'cbttest' || (!singleMatId && !editingId)) {
        panel.style.display = 'none';
        return;
      }
      panel.style.display = 'flex';

      const effectiveCat = cat || 'audio';
      const hideTypeFields = (cat === 'cbttest');
      panel.querySelectorAll('.live-type-field-group[data-live-types]').forEach((el) => {
        if (hideTypeFields) {
          el.style.display = 'none';
          return;
        }
        const types = String(el.getAttribute('data-live-types') || '').split(',').map(s => s.trim().toLowerCase());
        const show = !cat ? (types.includes('audio') || types.includes('typingtest')) : types.includes(effectiveCat);
        if (el.id === 'live-test-adjusted-passage-box') {
          if (!show) el.style.display = 'none';
        } else {
          el.style.display = show ? '' : 'none';
        }
      });
      const helperEl = document.getElementById('live-test-mode-helper-desc');
      if (helperEl) {
        if (!cat) {
          helperEl.innerText = 'Select an Exam Category & Uploaded Material above to customize an isolated copy of the passage, word range, or audio dictation settings strictly for this Live Test (original material stays unchanged).';
        } else if (cat === 'cbttest') {
          helperEl.innerText = 'CBT Mock Exam Live Test: Uses the selected CBT Question Bank directly in read-only isolated exam mode. Your original CBT bank stays unchanged and follows the Selected Evaluation Rule above.';
        } else if (cat === 'typingtest') {
          helperEl.innerText = 'Typing Live Exam: Review, edit, or slice by Word Range strictly for this Live Test. All evaluation rule parameters strictly follow the Selected Evaluation Rule above.';
        } else if (cat === 'pitman') {
          helperEl.innerText = 'Pitman Book Live Exam: Verify the Pitman Shorthand Plate Image Link & copied master transcription text below (word range supported). Time limit, mistake weights & backspace strictly follow the Selected Evaluation Rule above.';
        } else {
          helperEl.innerText = 'Audio Dictation Live Exam: Pre-set Audio Mode, Dictation WPM Speed, Fluctuation, Pre-Set Reading Time & Word Range below (with live Adjusted Passage preview). All evaluation rule parameters strictly follow the Selected Evaluation Rule above.';
        }
      }
      if (typeof window.updateLiveTestPitmanImagePreview === 'function') window.updateLiveTestPitmanImagePreview();
      if (typeof window.updateLiveTestAdjustedPassagePreview === 'function') window.updateLiveTestAdjustedPassagePreview();
    };

export function setLiveTestQuickNow(durationMinutes = 15) {
      const startIn = document.getElementById('live-test-start-time') || document.getElementById('livetest-start-input');
      const endIn = document.getElementById('live-test-end-time') || document.getElementById('livetest-end-input');
      const now = new Date(Date.now() - 30000);
      const end = new Date(Date.now() + durationMinutes * 60000);
      const toLocalIsoInput = (d) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };
      if (startIn) startIn.value = toLocalIsoInput(now);
      if (endIn) endIn.value = toLocalIsoInput(end);
      populateLiveTestMaterialOptions();
      showToast(`⚡ Live Test window set: LIVE NOW for ${durationMinutes} Minutes.`);
    }

export function editScheduledLiveTest(id) {
      const list = getScheduledLiveTestsList();
      const item = list.find(x => String(x.id) === String(id));
      if (!item) {
        showToast('Live Test record not found.');
        return;
      }
      if (typeof populateAllBatchSelectDropdowns === 'function') populateAllBatchSelectDropdowns();
      const catEl = document.getElementById('live-test-category') || document.getElementById('livetest-category-select');
      const matEl = document.getElementById('live-test-material-id') || document.getElementById('livetest-material-select');
      const ruleEl = document.getElementById('live-test-eval-rule');
      const titleEl = document.getElementById('live-test-title') || document.getElementById('livetest-title-input');
      const startEl = document.getElementById('live-test-start-time') || document.getElementById('livetest-start-input');
      const endEl = document.getElementById('live-test-end-time') || document.getElementById('livetest-end-input');
      const modeEl = document.getElementById('live-test-result-mode') || document.getElementById('livetest-result-mode-select');
      const pubEl = document.getElementById('live-test-publish-time') || document.getElementById('livetest-publish-input');
      const batchEl = document.getElementById('live-test-target-batch');
      const disappearEl = document.getElementById('live-test-disappear-mins');
      const remEl = document.getElementById('live-test-auto-reminder-mins');
      const grpPub = document.getElementById('group-live-custom-publish-time') || document.getElementById('group-livetest-custom-publish');
      const editIdEl = document.getElementById('live-test-editing-id');
      const btnSaveText = document.getElementById('btn-save-live-test-text');
      const btnCancel = document.getElementById('btn-cancel-edit-live-test');

      const setSelectValueSafe = (selectEl, rawValue, fallbackLabel = '') => {
        if (!selectEl) return;
        const valStr = rawValue !== undefined && rawValue !== null ? String(rawValue).trim() : '';
        if (!valStr) return;
        const opts = Array.from(selectEl.options || []);
        const exact = opts.find(o => String(o.value) === valStr);
        if (exact) {
          selectEl.value = exact.value;
          return;
        }
        const ci = opts.find(o => String(o.value).toLowerCase() === valStr.toLowerCase());
        if (ci) {
          selectEl.value = ci.value;
          return;
        }
        const opt = document.createElement('option');
        opt.value = valStr;
        opt.textContent = fallbackLabel || valStr;
        selectEl.appendChild(opt);
        selectEl.value = valStr;
      };

      const toDatetimeLocalInput = (rawVal) => {
        if (!rawVal || rawVal === '-') return '';
        const str = String(rawVal).trim();
        const hasTz = /([Zz]|[+-]\d{2}:?\d{2})$/.test(str);
        const isoLike = !hasTz && str.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
        if (isoLike) return `${isoLike[1]}T${isoLike[2]}`;
        const parsed = new Date(str);
        if (isNaN(parsed.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
      };

      if (editIdEl) editIdEl.value = item.id;
      const normCat = normalizeLiveTestCategoryKey(item.category || item.type, item) || 'typingtest';
      if (catEl) {
        setSelectValueSafe(catEl, normCat);
        populateLiveTestMaterialOptions(true);
      }
      if (normCat === 'combined' && Array.isArray(item.combinedParts) && item.combinedParts.length > 0) {
        const rowsHost = document.getElementById('live-test-combined-parts-rows');
        if (rowsHost) {
          rowsHost.innerHTML = '';
          item.combinedParts.forEach((p) => addCombinedLiveTestPartRow(p));
        }
        const tModeEl = document.getElementById('live-test-combined-timing-mode');
        const tOverallEl = document.getElementById('live-test-combined-overall-mins');
        if (tModeEl) tModeEl.value = item.combinedTimingMode || 'strict_lock';
        if (tOverallEl) tOverallEl.value = item.combinedOverallMinutes > 0 ? String(item.combinedOverallMinutes) : '';
        syncCombinedTimingModeFields();
      }
      if (matEl && item.materialId) {
        setSelectValueSafe(matEl, item.materialId, item.materialTitle || `Material (${item.materialId})`);
      }
      if (ruleEl && item.evalRuleKey) {
        setSelectValueSafe(ruleEl, item.evalRuleKey, item.evalRuleKey);
      }
      if (batchEl) {
        const savedBatch = String(item.targetBatch || 'ALL').trim() || 'ALL';
        setSelectValueSafe(batchEl, savedBatch, savedBatch === 'ALL' ? 'All Batches (Open Mock)' : savedBatch);
      }
      if (disappearEl) {
        const disVal = (item.disappearAfterMinutes !== undefined && item.disappearAfterMinutes !== null && String(item.disappearAfterMinutes).trim() !== '')
          ? String(item.disappearAfterMinutes).trim()
          : '60';
        setSelectValueSafe(disappearEl, disVal, `${disVal} Mins After End`);
      }
      const allowReEl = document.getElementById('live-test-allow-reattempt');
      if (allowReEl) {
        const scopeVal = item.reattemptScope || (item.allowReattempt ? 'paid' : 'off');
        allowReEl.value = (scopeVal === 'all' || scopeVal === 'paid' || scopeVal === 'off') ? scopeVal : (item.allowReattempt ? 'paid' : 'off');
      }

      // Snapshot original live test record so untouched passage/overrides are never lost
      window.__rpEditingOriginalLiveTest = { ...item };

      // Reset stale override inputs from previous edits before loading baseline material/rule and customOverrides
      ['live-test-custom-speed-wpm', 'live-test-custom-reading-time', 'live-test-custom-word-from', 'live-test-custom-word-to', 'live-test-custom-pitman-image-url', 'live-test-custom-passage'].forEach((idToClear) => {
        const el = document.getElementById(idToClear);
        if (el) el.value = '';
      });

      // Load original material/rule details first synchronously, then apply saved customOverrides on top!
      if (typeof window.loadSelectedMaterialAndRuleIntoLiveOverrides === 'function') {
        window.loadSelectedMaterialAndRuleIntoLiveOverrides(true, true);
      }

      // Merge nested customOverrides and any top-level/sheet fields so EVERY previously saved setting loads accurately
      const rawOv = (item.customOverrides && typeof item.customOverrides === 'object') ? item.customOverrides : {};
      const pickVal = (...vals) => {
        for (let i = 0; i < vals.length; i++) {
          const v = vals[i];
          if (v !== undefined && v !== null && String(v).trim() !== '' && String(v).trim() !== '-') return v;
        }
        return null;
      };
      const ov = {
        voiceMode: pickVal(rawOv.voiceMode, item.voiceMode, item.VoiceMode),
        speedWpm: pickVal(rawOv.speedWpm, item.speedWpm, item.SpeedWpm),
        fluctuationMode: pickVal(rawOv.fluctuationMode, item.fluctuationMode, item.FluctuationMode),
        readingTimeMinutes: pickVal(rawOv.readingTimeMinutes, item.readingTimeMinutes, item.ReadingTimeMins),
        wordFrom: pickVal(rawOv.wordFrom, item.wordFrom, item.WordFrom),
        wordTo: pickVal(rawOv.wordTo, item.wordTo, item.WordTo),
        pitmanImageUrl: pickVal(rawOv.pitmanImageUrl, item.pitmanImageUrl, item.PitmanImageUrl, item.thumbnailUrl, item.ThumbnailUrl),
        passageText: pickVal(rawOv.passageText, rawOv.masterPassage, rawOv.referenceText, item.passageText, item.CustomPassage, item.masterPassage, item.MasterPassage, item.referenceText, item.ReferenceText, item.Passage)
      };

      if (typeof window.updateLiveTestUploadFieldsByType === 'function') window.updateLiveTestUploadFieldsByType();
      const setVal = (elId, v) => {
        const el = document.getElementById(elId);
        if (!el || v === undefined || v === null || String(v).trim() === '') return;
        if (el.tagName === 'SELECT') setSelectValueSafe(el, v);
        else el.value = String(v);
      };
      setVal('live-test-custom-voice-mode', ov.voiceMode || 'cloud_url');
      if (ov.speedWpm !== null) setVal('live-test-custom-speed-wpm', ov.speedWpm);
      setVal('live-test-custom-fluctuation', ov.fluctuationMode || 'off');
      if (ov.readingTimeMinutes !== null) {
        const rtEl = document.getElementById('live-test-custom-reading-time');
        if (rtEl) rtEl.value = String(ov.readingTimeMinutes);
      }
      if (ov.wordFrom !== null) setVal('live-test-custom-word-from', ov.wordFrom);
      if (ov.wordTo !== null) setVal('live-test-custom-word-to', ov.wordTo);
      if (ov.pitmanImageUrl) setVal('live-test-custom-pitman-image-url', ov.pitmanImageUrl);
      if (ov.passageText && String(ov.passageText).trim()) {
        setVal('live-test-custom-passage', ov.passageText);
      }
      // If passage is still empty after checking saved overrides + local materials, fetch full backing material record from server
      const curPassVal = String(document.getElementById('live-test-custom-passage')?.value || '').trim();
      if (!curPassVal && item.materialId && normCat !== 'cbttest' && typeof apiCall === 'function') {
        apiCall('getStreamRecord', { collection: 'materials', id: String(item.materialId) }, true).then((sRes) => {
          const rec = (sRes && (sRes.record || sRes.material || sRes.data)) || null;
          if (!rec || String(document.getElementById('live-test-editing-id')?.value || '') !== String(item.id)) return;
          const extractedFresh = _extractLiveMaterialDetails(rec, normCat);
          const pEl = document.getElementById('live-test-custom-passage');
          if (pEl && !String(pEl.value || '').trim() && extractedFresh.passage) {
            pEl.value = extractedFresh.passage;
            if (typeof window.updateLiveTestAdjustedPassagePreview === 'function') window.updateLiveTestAdjustedPassagePreview();
          }
          const imgEl = document.getElementById('live-test-custom-pitman-image-url');
          if (imgEl && !String(imgEl.value || '').trim() && extractedFresh.pitmanImageUrl) {
            imgEl.value = extractedFresh.pitmanImageUrl;
            if (typeof window.updateLiveTestPitmanImagePreview === 'function') window.updateLiveTestPitmanImagePreview();
          }
        }).catch(() => {});
      }
      if (typeof window.updateLiveTestPitmanImagePreview === 'function') window.updateLiveTestPitmanImagePreview();
      if (typeof window.updateLiveTestAdjustedPassagePreview === 'function') window.updateLiveTestAdjustedPassagePreview();

      if (titleEl) titleEl.value = item.title || '';
      if (startEl) startEl.value = toDatetimeLocalInput(item.startTime);
      if (endEl) endEl.value = toDatetimeLocalInput(item.endTime);
      if (remEl) {
        const remVal = (item.autoReminderMinutes !== undefined && item.autoReminderMinutes !== null && String(item.autoReminderMinutes).trim() !== '')
          ? String(item.autoReminderMinutes).trim()
          : '15';
        setSelectValueSafe(remEl, remVal, remVal === '0' ? 'Off (No Pre-Exam Alert)' : `${remVal} Mins Before Start`);
      }
      if (modeEl) {
        const rawMode = String(item.resultDisplayMode || 'immediate').trim().toLowerCase();
        const normalizedMode = rawMode === 'custom' ? 'custom_time' : (rawMode || 'immediate');
        setSelectValueSafe(modeEl, normalizedMode);
        if (grpPub) grpPub.style.display = (modeEl.value === 'custom_time' || modeEl.value === 'custom') ? 'block' : 'none';
      }
      if (pubEl) pubEl.value = toDatetimeLocalInput(item.resultPublishTime);
      if (btnSaveText) btnSaveText.innerText = 'Update Scheduled Live Test';
      if (btnCancel) btnCancel.style.display = 'inline-flex';

      const formEl = document.querySelector('#admin-sub-livetests form');
      if (formEl) formEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Focus editor cleanly without open-toast clutter (#3)
    }

window.loadSelectedMaterialAndRuleIntoLiveOverrides = function(forceOverwrite = true, silent = false) {
      if (typeof window.updateLiveTestUploadFieldsByType === 'function') {
        window.updateLiveTestUploadFieldsByType();
      }
      const cat = String(document.getElementById('live-test-category')?.value || 'typingtest').toLowerCase();
      if (cat === 'combined') {
        window.selectCombinedLiveTestStudioStage(_rpActiveCombinedStudioStageIdx, forceOverwrite, true);
        if (!silent) {
          showToast('Copied Original Material Details Into Active Combined Stage Studio (Original Stays Untouched).');
        }
        return;
      }
      const matId = document.getElementById('live-test-material-id')?.value || '';
      const ruleKey = document.getElementById('live-test-eval-rule')?.value || '';
      const allMats = (portalState.adminData && Array.isArray(portalState.adminData.materials) && portalState.adminData.materials.length > 0)
        ? portalState.adminData.materials
        : (portalState.materialsData || []);
      const cbtList = (cat === 'cbttest' && typeof getAllAvailableCbtTests === 'function') ? getAllAvailableCbtTests() : [];
      const foundMat = cat === 'cbttest'
        ? cbtList.find(m => String(m.ID || m.id) === String(matId))
        : allMats.find(m => String(m.ID || m.id) === String(matId));
      const foundRule = ruleKey && portalState.allEvaluationRules ? portalState.allEvaluationRules[ruleKey] : null;

      const setIf = (id, val) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (forceOverwrite || !String(el.value || '').trim()) {
          el.value = (val !== undefined && val !== null) ? String(val) : '';
        }
      };

      const matSummaryEl = document.getElementById('live-test-copied-mat-summary');
      const ruleSummaryEl = document.getElementById('live-test-copied-rule-summary');
      const ruleCompleteGridEl = document.getElementById('live-test-selected-rule-complete-grid');

      // Always display the COMPLETE Selected Evaluation Rule for ALL 4 categories (#5)
      if (foundRule) {
        if (ruleSummaryEl) {
          ruleSummaryEl.innerHTML = `✅ Active Rule: <strong>${escapeHtml(foundRule.examDisplayName || foundRule.examTitle || ruleKey)}</strong> · ${foundRule.timeLimit || foundRule.durationMinutes || 10}m`;
        }
        if (ruleCompleteGridEl && typeof buildCompleteRuleDetailsGridHtml === 'function') {
          ruleCompleteGridEl.innerHTML = buildCompleteRuleDetailsGridHtml(ruleKey, foundRule);
        }
      } else {
        if (ruleSummaryEl) ruleSummaryEl.textContent = 'Select an evaluation rule above to inspect all parameters';
        if (ruleCompleteGridEl && typeof buildCompleteRuleDetailsGridHtml === 'function') {
          ruleCompleteGridEl.innerHTML = buildCompleteRuleDetailsGridHtml('', null);
        }
      }

      if (cat === 'cbttest') {
        // CBT needs no isolated material/override copy studio (#1)
        // CBT rule loaded silently (#3)
        return;
      }

      if (foundMat) {
        const extracted = _extractLiveMaterialDetails(foundMat, cat);
        const rawPassage = extracted.passage;
        const wCount = countMasterPassageWords(rawPassage);
        const sCount = countMasterPassageStrokes(rawPassage);
        setIf('live-test-custom-passage', rawPassage);

        if (cat === 'pitman') {
          setIf('live-test-custom-pitman-image-url', extracted.pitmanImageUrl);
          if (typeof window.updateLiveTestPitmanImagePreview === 'function') {
            window.updateLiveTestPitmanImagePreview();
          }
          if (matSummaryEl) {
            matSummaryEl.innerHTML = `✅ Copied Pitman: <strong>${escapeHtml(foundMat.Title || 'Pitman Exercise')}</strong> · ${wCount.toLocaleString()} Words · ${sCount.toLocaleString()} Strokes`;
          }
        } else if (cat === 'audio') {
          const hasAudioUrl = Boolean(foundMat.ContentOrUrl && /^https?:\/\//i.test(String(foundMat.ContentOrUrl)));
          setIf('live-test-custom-voice-mode', hasAudioUrl ? 'cloud_url' : 'human');
          const matBaseWpm = detectBaseWpmFromAudioItem(foundMat, 0);
          setIf('live-test-custom-speed-wpm', matBaseWpm || 80);
          setIf('live-test-custom-fluctuation', 'off');
          setIf('live-test-custom-reading-time', foundRule && foundRule.readingTimeMinutes !== undefined ? foundRule.readingTimeMinutes : 2);
          setIf('live-test-custom-word-from', 1);
          setIf('live-test-custom-word-to', wCount > 0 ? wCount : '');
          if (matSummaryEl) {
            matSummaryEl.innerHTML = `✅ Copied Audio: <strong>${escapeHtml(foundMat.Title || 'Audio Dictation')}</strong> · ${wCount.toLocaleString()} Words · ${sCount.toLocaleString()} Strokes`;
          }
        } else {
          // Typing Test (#2): True passage from ContentOrUrl
          if (matSummaryEl) {
            matSummaryEl.innerHTML = `✅ Copied Typing Passage: <strong>${escapeHtml(foundMat.Title || 'Typing Passage')}</strong> · ${wCount.toLocaleString()} Words · ${sCount.toLocaleString()} Strokes`;
          }
        }
      } else {
        const isEditingExistingLt = Boolean(String(document.getElementById('live-test-editing-id')?.value || '').trim());
        if (!isEditingExistingLt) {
          setIf('live-test-custom-passage', '');
          setIf('live-test-custom-pitman-image-url', '');
        }
        if (matSummaryEl) {
          matSummaryEl.textContent = isEditingExistingLt
            ? 'Loaded saved Live Test settings (existing passage preserved)'
            : 'Select a material above to auto-load its details';
        }
      }

      if (typeof window.updateLiveTestAdjustedPassagePreview === 'function') {
        window.updateLiveTestAdjustedPassagePreview();
      }

      if (!silent) {
        showToast('Copied Original Material Details Into Live Test Studio (Original Stays Untouched).');
      }
    };

function _readLiveTestCustomOverridesFromForm() {
      const cat = String(document.getElementById('live-test-category')?.value || '').toLowerCase();
      const val = (id) => String(document.getElementById(id)?.value || '').trim();
      const numOrNull = (id) => {
        const raw = val(id);
        if (raw === '') return null;
        const v = parseFloat(raw);
        return Number.isFinite(v) && v > 0 ? v : null;
      };
      const numZeroOk = (id) => {
        const raw = val(id);
        if (raw === '') return null;
        const v = parseFloat(raw);
        return Number.isFinite(v) && v >= 0 ? v : null;
      };
      if (!cat || cat === 'cbttest') return null;
      if (cat === 'typingtest') {
        const overrides = {
          passageText: val('live-test-custom-passage'),
          wordFrom: numOrNull('live-test-custom-word-from'),
          wordTo: numOrNull('live-test-custom-word-to')
        };
        return Object.values(overrides).some(v => v !== null && v !== '') ? overrides : null;
      }
      if (cat === 'pitman') {
        const overrides = {
          pitmanImageUrl: val('live-test-custom-pitman-image-url'),
          passageText: val('live-test-custom-passage'),
          wordFrom: numOrNull('live-test-custom-word-from'),
          wordTo: numOrNull('live-test-custom-word-to')
        };
        return Object.values(overrides).some(v => v !== null && v !== '') ? overrides : null;
      }
      const overrides = {
        passageText: val('live-test-custom-passage'),
        voiceMode: val('live-test-custom-voice-mode') || 'cloud_url',
        speedWpm: numOrNull('live-test-custom-speed-wpm'),
        fluctuationMode: val('live-test-custom-fluctuation') || 'off',
        readingTimeMinutes: numZeroOk('live-test-custom-reading-time'),
        wordFrom: numOrNull('live-test-custom-word-from'),
        wordTo: numOrNull('live-test-custom-word-to')
      };
      const hasAny = Object.values(overrides).some(v => v !== null && v !== '');
      return hasAny ? overrides : null;
    }

function _clearLiveTestCustomOverridesForm() {
      [
        'live-test-custom-voice-mode', 'live-test-custom-speed-wpm', 'live-test-custom-fluctuation',
        'live-test-custom-reading-time', 'live-test-custom-word-from', 'live-test-custom-word-to',
        'live-test-custom-pitman-image-url', 'live-test-custom-passage'
      ].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      const pitWrap = document.getElementById('live-test-custom-pitman-image-preview-wrap');
      if (pitWrap) pitWrap.style.display = 'none';
      const adjBox = document.getElementById('live-test-adjusted-passage-box');
      if (adjBox) adjBox.style.display = 'none';
      const matSum = document.getElementById('live-test-copied-mat-summary');
      if (matSum) matSum.textContent = 'Select a material above to auto-load its details';
      const ruleSum = document.getElementById('live-test-copied-rule-summary');
      if (ruleSum) ruleSum.textContent = 'Select an evaluation rule above to inspect all parameters';
      const ruleGrid = document.getElementById('live-test-selected-rule-complete-grid');
      if (ruleGrid) ruleGrid.innerHTML = '';
      const metricsBadge = document.getElementById('live-test-passage-metrics-badge');
      if (metricsBadge) metricsBadge.textContent = '0 Words · 0 Strokes';
    }

function resetScheduledLiveTestFormBlank() {
      const catEl = document.getElementById('live-test-category') || document.getElementById('livetest-category-select');
      const matEl = document.getElementById('live-test-material-id') || document.getElementById('livetest-material-select');
      const ruleEl = document.getElementById('live-test-eval-rule');
      const titleEl = document.getElementById('live-test-title') || document.getElementById('livetest-title-input');
      const startEl = document.getElementById('live-test-start-time') || document.getElementById('livetest-start-input');
      const endEl = document.getElementById('live-test-end-time') || document.getElementById('livetest-end-input');
      const modeEl = document.getElementById('live-test-result-mode') || document.getElementById('livetest-result-mode-select');
      const pubEl = document.getElementById('live-test-publish-time') || document.getElementById('livetest-publish-input');
      const batchEl = document.getElementById('live-test-target-batch');
      const disappearEl = document.getElementById('live-test-disappear-mins');
      const reminderEl = document.getElementById('live-test-auto-reminder-mins');
      const grpPub = document.getElementById('group-live-custom-publish-time') || document.getElementById('group-livetest-custom-publish');
      const editIdEl = document.getElementById('live-test-editing-id');
      const btnSaveText = document.getElementById('btn-save-live-test-text');
      const btnCancel = document.getElementById('btn-cancel-edit-live-test');

      if (editIdEl) editIdEl.value = '';
      if (catEl) catEl.value = '';
      if (matEl) matEl.innerHTML = '<option value="">-- Select Material / Exercise --</option>';
      if (ruleEl) ruleEl.innerHTML = '<option value="">-- Select Evaluation Rule --</option>';
      if (titleEl) titleEl.value = '';
      if (startEl) startEl.value = '';
      if (endEl) endEl.value = '';
      if (batchEl) batchEl.value = '';
      if (modeEl) modeEl.value = '';
      if (pubEl) pubEl.value = '';
      if (disappearEl) disappearEl.value = '';
      if (reminderEl) reminderEl.value = '';
      const allowReEl = document.getElementById('live-test-allow-reattempt');
      if (allowReEl) allowReEl.value = 'off';
      const sendEmailNowEl = document.getElementById('live-test-send-email-now');
      if (sendEmailNowEl) sendEmailNowEl.checked = false;
      const sendTgNowEl = document.getElementById('live-test-send-telegram-now');
      if (sendTgNowEl) sendTgNowEl.checked = false;
      const sendBothNowEl = document.getElementById('live-test-send-both-now');
      if (sendBothNowEl) sendBothNowEl.checked = false;
      if (grpPub) grpPub.style.display = 'none';
      const combinedBuilder = document.getElementById('live-test-combined-parts-builder');
      const combinedRows = document.getElementById('live-test-combined-parts-rows');
      const singleMatGroup = document.getElementById('group-live-test-single-material');
      const singleRuleGroup = document.getElementById('group-live-test-single-rule');
      if (combinedBuilder) combinedBuilder.style.display = 'none';
      if (combinedRows) combinedRows.innerHTML = '';
      const combModeEl = document.getElementById('live-test-combined-timing-mode');
      const combOverallEl = document.getElementById('live-test-combined-overall-mins');
      const combOverallGrp = document.getElementById('group-live-test-combined-overall-mins');
      if (combModeEl) combModeEl.value = 'strict_lock';
      if (combOverallEl) combOverallEl.value = '';
      if (combOverallGrp) combOverallGrp.style.display = 'none';
      if (singleMatGroup) singleMatGroup.style.display = '';
      if (singleRuleGroup) singleRuleGroup.style.display = '';
      if (matEl) matEl.required = true;
      if (ruleEl) ruleEl.required = true;
      _clearLiveTestCustomOverridesForm();
      if (typeof window.updateLiveTestUploadFieldsByType === 'function') window.updateLiveTestUploadFieldsByType();
      if (btnSaveText) btnSaveText.innerText = 'Schedule / Save Live Test';
      if (btnCancel) btnCancel.style.display = 'none';
    }

export function cancelEditScheduledLiveTest(silent = false) {
      resetScheduledLiveTestFormBlank();
      if (!silent) showToast('Form cleared.');
    }

export async function handleSaveScheduledLiveTest() {
      return rpWithActionLock('admin_save_live_test', null, async () => {
      const catEl = document.getElementById('live-test-category') || document.getElementById('livetest-category-select');
      const matEl = document.getElementById('live-test-material-id') || document.getElementById('livetest-material-select');
      const ruleEl = document.getElementById('live-test-eval-rule');
      const titleEl = document.getElementById('live-test-title') || document.getElementById('livetest-title-input');
      const startEl = document.getElementById('live-test-start-time') || document.getElementById('livetest-start-input');
      const endEl = document.getElementById('live-test-end-time') || document.getElementById('livetest-end-input');
      const modeEl = document.getElementById('live-test-result-mode') || document.getElementById('livetest-result-mode-select');
      const pubEl = document.getElementById('live-test-publish-time') || document.getElementById('livetest-publish-input');
      const batchEl = document.getElementById('live-test-target-batch');
      const disappearEl = document.getElementById('live-test-disappear-mins');
      const reminderEl = document.getElementById('live-test-auto-reminder-mins');
      const editIdEl = document.getElementById('live-test-editing-id');

      const rawCat = catEl ? String(catEl.value || '').trim() : '';
      const cat = rawCat ? normalizeLiveTestCategoryKey(rawCat) : '';
      const matId = matEl ? String(matEl.value || '').trim() : '';
      const evalRuleKey = ruleEl ? String(ruleEl.value || '').trim() : '';
      const customTitle = titleEl ? titleEl.value.trim() : '';
      const startTime = startEl ? startEl.value : '';
      const endTime = endEl ? endEl.value : '';
      const resultDisplayMode = (modeEl && modeEl.value) ? modeEl.value : 'immediate';
      const resultPublishTime = (resultDisplayMode === 'custom_time' && pubEl) ? pubEl.value : '';
      const targetBatch = (batchEl && batchEl.value) ? batchEl.value : 'ALL';
      const parsedDisMins = (disappearEl && String(disappearEl.value).trim() !== '') ? parseInt(disappearEl.value, 10) : 60;
      const disappearAfterMinutes = (Number.isFinite(parsedDisMins) && parsedDisMins >= 0) ? parsedDisMins : 60;
      const parsedRemMins = (reminderEl && reminderEl.value !== '') ? parseInt(reminderEl.value, 10) : 15;
      const autoReminderMinutes = Number.isFinite(parsedRemMins) && parsedRemMins >= 0 ? parsedRemMins : 15;
      const allowReattemptEl = document.getElementById('live-test-allow-reattempt');
      const rawReVal = allowReattemptEl ? String(allowReattemptEl.value || 'off').trim().toLowerCase() : 'off';
      const reattemptScope = rawReVal === 'all' ? 'all' : ((rawReVal === 'paid' || rawReVal === 'on') ? 'paid' : 'off');
      const allowReattempt = reattemptScope !== 'off';
      const editingId = editIdEl ? editIdEl.value.trim() : '';
      let customOverrides = _readLiveTestCustomOverridesFromForm();
      const combinedParts = (cat === 'combined') ? readCombinedLiveTestPartsFromForm() : [];
      const effectiveMatId = (cat === 'combined' && combinedParts[0]) ? combinedParts[0].materialId : matId;
      const effectiveRuleKey = (cat === 'combined' && combinedParts[0]) ? combinedParts[0].evalRuleKey : evalRuleKey;

      try {
        if (!cat) {
          showToast('Please select a Live Test Category (*).');
          return;
        }
        if (cat === 'combined' && combinedParts.length < 2) {
          showToast('Combined Live Test Requires At Least 2 Stages With Materials Selected.');
          return;
        }
        const combinedTimingModeVal = (cat === 'combined')
          ? String(document.getElementById('live-test-combined-timing-mode')?.value || 'strict_lock').trim().toLowerCase()
          : 'strict_lock';
        const rawCombinedOverall = (cat === 'combined' && combinedTimingModeVal === 'overall_free')
          ? parseInt(String(document.getElementById('live-test-combined-overall-mins')?.value || '0'), 10)
          : 0;
        const combinedOverallMinutesVal = (Number.isFinite(rawCombinedOverall) && rawCombinedOverall > 0) ? rawCombinedOverall : 0;
        if (cat === 'combined') {
          const allAvailRuleKeys = Object.keys(portalState.allEvaluationRules || {}).filter(k => k !== 'default' && k !== 'ephemeral_learning_once');
          if (allAvailRuleKeys.length > 0) {
            const missingRuleStage = combinedParts.find(p => !p.evalRuleKey);
            if (missingRuleStage) {
              showToast(`Please Select An Evaluation Rule For Stage "${missingRuleStage.label || missingRuleStage.category.toUpperCase()}".`);
              return;
            }
          }
          customOverrides = {
            ...(customOverrides || {}),
            combinedParts,
            combinedTimingMode: combinedTimingModeVal,
            combinedOverallMinutes: combinedOverallMinutesVal
          };
        }
        if (!customTitle || !startTime || !endTime) {
          showToast('Please fill in Title, Start Date/Time, and End Date/Time (*).');
          return;
        }
        const startMsCheck = new Date(startTime).getTime();
        const endMsCheck = new Date(endTime).getTime();
        if (!Number.isFinite(startMsCheck) || !Number.isFinite(endMsCheck)) {
          showToast('Please enter valid Start and End Date/Time values.');
          return;
        }
        if (endMsCheck <= startMsCheck) {
          showToast('End Time must be after Start Time.');
          return;
        }
        if (resultDisplayMode === 'custom_time') {
          const pubMsCheck = resultPublishTime ? new Date(resultPublishTime).getTime() : NaN;
          if (!Number.isFinite(pubMsCheck)) {
            showToast('Please select a valid Result Publish Date/Time for Custom Time mode.');
            return;
          }
          if (pubMsCheck < startMsCheck) {
            showToast('Result Publish Time cannot be earlier than the Test Start Time.');
            return;
          }
        }

        const sendEmailImmediately = Boolean(document.getElementById('live-test-send-email-now')?.checked);
        const sendTgImmediately = Boolean(document.getElementById('live-test-send-telegram-now')?.checked);
        const sendBothImmediately = Boolean(document.getElementById('live-test-send-both-now')?.checked);
        let savedLiveTestId = editingId || '';
        const list = getScheduledLiveTestsList();
        const resolvedSaveMeta = _resolveLiveTestCardMeta({
          category: cat,
          type: cat,
          combinedParts,
          combinedTimingMode: combinedTimingModeVal,
          combinedOverallMinutes: combinedOverallMinutesVal,
          materialId: effectiveMatId,
          evalRuleKey: effectiveRuleKey,
          customOverrides
        });
        const durMins = Math.max(1, Math.round(Number(resolvedSaveMeta?.evalDuration || 0)) || (cat === 'cbttest' ? 30 : (cat === 'pitman' ? 15 : 10)));
        if (editingId) {
          const idx = list.findIndex(item => item.id === editingId);
          if (idx !== -1) {
            list[idx] = normalizeScheduledLiveTestRecord({
              ...list[idx],
              category: cat,
              type: cat,
              combinedParts: combinedParts,
              combinedTimingMode: combinedTimingModeVal,
              combinedOverallMinutes: combinedOverallMinutesVal,
              materialId: effectiveMatId,
              evalRuleKey: effectiveRuleKey,
              title: customTitle,
              startTime: startTime,
              endTime: endTime,
              durationMins: durMins,
              resultDisplayMode: resultDisplayMode,
              resultPublishTime: resultPublishTime,
              targetBatch: targetBatch,
              disappearAfterMinutes: disappearAfterMinutes,
              autoReminderMinutes: autoReminderMinutes,
              reattemptScope: reattemptScope,
              allowReattempt: allowReattempt,
              customOverrides: customOverrides,
              updatedAt: new Date().toISOString()
            });
            if (typeof logPortalAction === 'function') {
              logPortalAction('UPDATE_LIVE_TEST', `Updated Live Test "${customTitle}" (${cat.toUpperCase()} | Batch: ${targetBatch})`);
            }
          }
        } else {
          const newEntry = normalizeScheduledLiveTestRecord({
            id: 'LIVE-' + Date.now(),
            category: cat,
            type: cat,
            combinedParts: combinedParts,
            combinedTimingMode: combinedTimingModeVal,
            combinedOverallMinutes: combinedOverallMinutesVal,
            materialId: effectiveMatId,
            evalRuleKey: effectiveRuleKey,
            title: customTitle,
            startTime: startTime,
            endTime: endTime,
            durationMins: durMins,
            resultDisplayMode: resultDisplayMode,
            resultPublishTime: resultPublishTime,
            targetBatch: targetBatch,
            disappearAfterMinutes: disappearAfterMinutes,
            autoReminderMinutes: autoReminderMinutes,
            reattemptScope: reattemptScope,
            allowReattempt: allowReattempt,
            customOverrides: customOverrides,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          });
          savedLiveTestId = newEntry.id;
          list.unshift(newEntry);
          if (typeof logPortalAction === 'function') {
            logPortalAction('SCHEDULE_LIVE_TEST', `Scheduled Live Test "${customTitle}" (${cat.toUpperCase()} | Batch: ${targetBatch}) from ${startTime} to ${endTime}`);
          }
        }

        const syncRes = await saveScheduledLiveTestsList(list, true);
        renderAdminLiveTestsTable();
        renderLiveTestsEverywhere();
        if (syncRes && syncRes.success) {
          showToast(editingId
            ? `✅ Live Test "${customTitle}" updated & saved!`
            : `✅ Scheduled Live Test "${customTitle}" saved & synced!`);
          if ((sendBothImmediately || (sendEmailImmediately && sendTgImmediately)) && savedLiveTestId) {
            dispatchLiveTestAutoReminderNow(savedLiveTestId, 'both', true);
          } else if (sendEmailImmediately && savedLiveTestId) {
            dispatchLiveTestAutoReminderNow(savedLiveTestId, 'email', true);
          } else if (sendTgImmediately && savedLiveTestId) {
            dispatchLiveTestAutoReminderNow(savedLiveTestId, 'telegram', true);
          }
        } else {
          showToast(`⚠️ Saved "${customTitle}" locally (cloud sync could not be confirmed).`);
        }
      } finally {
        // Requirement #1: Always clear form to blank after upload/save (success or failure)
        resetScheduledLiveTestFormBlank();
      }
      });
    }

export function deleteScheduledLiveTest(id, skipConfirm = false) {
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Scheduled Live Test?', 'Remove this scheduled live test from the portal?', () => deleteScheduledLiveTest(id, true));
        return;
      }
      const list = getScheduledLiveTestsList().filter(item => String(item.id) !== String(id));
      saveScheduledLiveTestsList(list);
      cancelEditScheduledLiveTest();
      renderAdminLiveTestsTable();
      renderLiveTestsEverywhere();
      showToast('Live Test removed successfully.');
    }

export function renderAdminLiveTestsTable() {
      if (typeof populateAllBatchSelectDropdowns === 'function') populateAllBatchSelectDropdowns();
      if (typeof populateAdminLiveTestRankSelector === 'function') populateAdminLiveTestRankSelector();
      const container = document.getElementById('admin-live-tests-table-container') || document.getElementById('admin-livetests-table-container');
      if (!container) return;
      const list = getScheduledLiveTestsList();
      if (list.length === 0) {
        container.innerHTML = window.buildRpEmptyStateHtml(
          'No live tests scheduled yet',
          'Use the scheduler above to launch a timed Live Audio, Pitman Book, Typing, or CBT Exam for any batch.',
          'Schedule First Live Test',
          "document.getElementById('live-test-title')?.focus()"
        );
        return;
      }
      const nowMs = Date.now();
      let html = `<div class="table-responsive" style="overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; border: 1px solid var(--border);"><table class="rp-admin-clean-table" style="min-width: 1020px;">
        <thead><tr>
          <th style="min-width: 110px;">Category</th>
          <th style="min-width: 210px;">Live Test Title &amp; Rule</th>
          <th style="min-width: 115px;">Words / Strokes</th>
          <th style="min-width: 120px;">Target Batch</th>
          <th style="min-width: 175px;">Status &amp; Window</th>
          <th style="min-width: 95px;">Result Mode</th>
          <th style="min-width: 255px;">Actions</th>
        </tr></thead><tbody>`;
      list.forEach(lt => {
        const safeLtId = String(lt.id ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const sMs = new Date(lt.startTime).getTime();
        const eMs = new Date(lt.endTime).getTime();
        const disMins = (lt.disappearAfterMinutes !== undefined && lt.disappearAfterMinutes !== null && Number.isFinite(Number(lt.disappearAfterMinutes)) && Number(lt.disappearAfterMinutes) >= 0) ? Number(lt.disappearAfterMinutes) : 60;
        const disMs = eMs + (disMins * 60000);
        let statusBadge = `<span style="color:#d97706; font-weight:700; white-space:nowrap;">⏳ Upcoming</span>`;
        if (nowMs >= sMs && nowMs < eMs) {
          statusBadge = `<span style="color:#059669; font-weight:800; white-space:nowrap;">● LIVE NOW</span>`;
        } else if (nowMs >= eMs && nowMs < disMs) {
          const remDisMins = Math.max(1, Math.ceil((disMs - nowMs) / 60000));
          statusBadge = `<span style="color:#dc2626; font-weight:700; white-space:nowrap;">Ended (${remDisMins}m left)</span>`;
        } else if (nowMs >= disMs) {
          statusBadge = `<span style="color:var(--text-muted); font-weight:600; white-space:nowrap;">Archived</span>`;
        }
        const fmtLtDate = (ms, withDate = true) => {
          if (!isFinite(ms) || ms <= 0) return '-';
          const d = new Date(ms);
          if (isNaN(d.getTime())) return '-';
          const timePart = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          if (!withDate) return timePart;
          const datePart = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
          return `${datePart}, ${timePart}`;
        };
        const pubMs = lt.resultPublishTime ? new Date(lt.resultPublishTime).getTime() : 0;
        const modeLabel = lt.resultDisplayMode === 'after_end'
          ? 'After End'
          : ((lt.resultDisplayMode === 'custom_time' || lt.resultDisplayMode === 'custom')
            ? (isFinite(pubMs) && pubMs > 0 ? fmtLtDate(pubMs, true) : (lt.resultPublishTime || '-'))
            : 'Immediate');
        const batchLabel = (!lt.targetBatch || lt.targetBatch === 'ALL') ? 'All-India Open' : lt.targetBatch;
        const catLabel = lt.category === 'pitman' ? 'PITMAN BOOK' : (lt.category === 'combined' ? `COMBINED (${(lt.combinedParts || []).length} STAGES)` : (lt.category || 'TEST').toUpperCase());
        const meta = _resolveLiveTestCardMeta(lt);
        const compactDur = meta.evalDuration > 0 ? formatLiveExamDurationCompact(meta.evalDuration) : '';
        const durSuffix = compactDur ? ` · ⏱️ ${compactDur} Exam` : '';
        const metricText = String(lt.category || '').toLowerCase() === 'cbttest'
          ? `${meta.questionCount > 0 ? `${meta.questionCount} Qs` : 'CBT Set'} · ${meta.totalMarks || 100}M${durSuffix}`
          : (String(lt.category || '').toLowerCase() === 'combined'
            ? `${compactDur ? `${compactDur} Exam Total` : `${(lt.combinedParts || []).length} Sections`}${meta.wordCount > 0 ? ` · ${meta.wordCount.toLocaleString()} W` : ''}${meta.questionCount > 0 ? ` · ${meta.questionCount} Qs` : ''}`
            : `${meta.wordCount.toLocaleString()} W · ${meta.strokeCount.toLocaleString()} Str${durSuffix}`);
        const combinedStagesHtml = (meta.combinedStagesMeta && meta.combinedStagesMeta.length > 0)
          ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">${meta.combinedStagesMeta.map((st, idx) => `<span style="font-size:10px; font-weight:700; padding:1px 6px; border-radius:6px; background:var(--background); border:1px solid var(--border); color:var(--secondary);">${idx + 1}. ${escapeHtml(st.label)} (${escapeHtml(st.categoryLabel)}${st.durationMins > 0 ? ` · ${formatLiveExamDurationCompact(st.durationMins)}` : ''})</span>`).join('')}</div>
             <div style="font-size:10px; font-weight:800; color:#0f766e; margin-top:3px;"><i class="fa-solid ${meta.timingMode === 'strict_lock' ? 'fa-lock' : 'fa-lock-open'}"></i> ${escapeHtml(meta.timingModeLabel)}</div>`
          : '';
        html += `<tr>
          <td><span class="subtab-badge" style="white-space:nowrap;">${escapeHtml(catLabel)}</span></td>
          <td>
            <strong style="display:block; line-height:1.35;">${escapeHtml(lt.title)}</strong>
            <div style="font-size:10.5px; color:#4f46e5; font-weight:700; margin-top:2px;"><i class="fa-solid fa-scale-balanced"></i> ${escapeHtml(meta.evalRuleName)}</div>
            ${combinedStagesHtml}
            <div style="font-size:10.5px; font-weight:700; margin-top:2px; color:${lt.reattemptScope === 'all' ? '#0284c7' : (lt.allowReattempt ? '#059669' : '#64748b')};">Reattempt: ${lt.reattemptScope === 'all' ? 'ON (All Batches incl. Free Tier)' : (lt.allowReattempt ? 'ON (Paid Batches Only)' : 'OFF (Single Attempt)')}</div>
          </td>
          <td class="mono-num" style="font-size:11.5px; font-weight:700; white-space:nowrap;">
            <div>${escapeHtml(metricText)}</div>
            ${meta.rangeLabel ? `<div style="font-size:10.5px; color:#0f766e; font-weight:800; margin-top:3px;"><i class="fa-solid fa-sliders"></i> ${escapeHtml(meta.rangeLabel)}</div>` : ''}
          </td>
          <td>${escapeHtml(batchLabel)}</td>
          <td style="font-size:11.5px; white-space:nowrap;">
            <div style="margin-bottom:3px;">${statusBadge}</div>
            <div class="mono-num" style="font-size:11px; color:var(--text-muted);">${fmtLtDate(sMs, true)} → ${fmtLtDate(eMs, false)}</div>
          </td>
          <td style="font-size:11.5px; white-space:nowrap;">${escapeHtml(modeLabel)}</td>
          <td style="min-width: 280px;">
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              ${nowMs >= sMs ? `<button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; background:#d97706; border-color:#d97706; white-space:nowrap; flex:0 0 auto;" onclick="inspectAdminLiveTestRanks('${safeLtId}')"><i class="fa-solid fa-ranking-star"></i> View Ranks</button>` : ''}
              ${nowMs >= sMs ? `
                <button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; background:#0284c7; border-color:#0284c7; white-space:nowrap; flex:0 0 auto;" onclick="window.sendLiveTestResultByChannel('${safeLtId}', 'telegram')" title="Send Final Result PDF to Telegram Only"><i class="fa-brands fa-telegram"></i> TG PDF</button>
                <button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; background:#059669; border-color:#059669; white-space:nowrap; flex:0 0 auto;" onclick="window.sendLiveTestResultByChannel('${safeLtId}', 'email')" title="Send Final Result PDF via Email Only"><i class="fa-solid fa-envelope"></i> Email PDF</button>
                <button type="button" class="btn btn-primary btn-sm" style="padding:4px 9px; font-size:11px; background:#4f46e5; border-color:#4f46e5; white-space:nowrap; flex:0 0 auto;" onclick="window.sendLiveTestResultByChannel('${safeLtId}', 'both')" title="Send Final Result PDF via Both Email & Telegram"><i class="fa-solid fa-paper-plane"></i> Both</button>
              ` : ''}
              ${nowMs < eMs ? `
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; color:#059669; border-color:rgba(5,150,105,0.45); white-space:nowrap; flex:0 0 auto;" onclick="window.dispatchLiveTestAutoReminderNow('${safeLtId}', 'email')" title="Send Reminder Alert via Email Only"><i class="fa-solid fa-envelope"></i> Email Remind</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; color:#0284c7; border-color:rgba(2,132,199,0.45); white-space:nowrap; flex:0 0 auto;" onclick="window.dispatchLiveTestAutoReminderNow('${safeLtId}', 'telegram')" title="Send Reminder Alert on Telegram Only"><i class="fa-brands fa-telegram"></i> TG Remind</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; color:#7c3aed; border-color:rgba(124,58,237,0.4); white-space:nowrap; flex:0 0 auto;" onclick="window.dispatchLiveTestAutoReminderNow('${safeLtId}', 'both')" title="Send Reminder Alert via Email &amp; Telegram in 1 Click"><i class="fa-solid fa-bell"></i> Remind Both (Email+TG)</button>
              ` : ''}
              <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:11px; white-space:nowrap; flex:0 0 auto;" onclick="editScheduledLiveTest('${safeLtId}')"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
              <button type="button" class="btn btn-danger btn-sm" style="padding:4px 9px; font-size:11px; white-space:nowrap; flex:0 0 auto;" onclick="deleteScheduledLiveTest('${safeLtId}')" title="Delete Live Test"><i class="fa-solid fa-trash-can"></i></button>
              ${nowMs >= sMs && nowMs < eMs ? `<button type="button" class="btn btn-success btn-sm" style="padding:4px 9px; font-size:11px; white-space:nowrap; flex:0 0 auto;" onclick="launchScheduledLiveTest('${safeLtId}')"><i class="fa-solid fa-play"></i> Launch</button>` : ''}
            </div>
          </td>
        </tr>`;
      });
      html += `</tbody></table></div>`;
      container.innerHTML = html;
    }

export async function publishLiveTestRankListNow(liveTestId, forceRepublish = false, channelOrTelegramOnly = 'both') {
      if (!liveTestId) return;
      const deliveryChannel = channelOrTelegramOnly === true
        ? 'telegram'
        : (['email', 'telegram', 'both'].includes(String(channelOrTelegramOnly || '').toLowerCase())
            ? String(channelOrTelegramOnly).toLowerCase()
            : 'both');
      const telegramOnly = deliveryChannel === 'telegram';
      const channelLabel = deliveryChannel === 'email'
        ? 'Email Only'
        : (deliveryChannel === 'telegram' ? 'Telegram Only' : 'Email + Telegram');

      if (forceRepublish && typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader(
          `Sending Live Test Result PDF (${channelLabel})…`,
          'Generating Official Ranked PDF & Dispatching Safely'
        );
      }
      try {
        const res = await apiCall('publishLiveTestRankList', {
          liveTestId: String(liveTestId),
          force: Boolean(forceRepublish),
          telegramOnly: Boolean(telegramOnly),
          deliveryChannel
        }, !forceRepublish);
        if (forceRepublish && typeof showToast === 'function') {
          if (res && res.success) {
            showToast(res.message || `✅ Live Test Result PDF Dispatched Via ${channelLabel}!`);
          } else {
            showToast((res && res.message) || `Could Not Send Live Test Rank List Via ${channelLabel}.`, true);
          }
        }
        return res;
      } catch (e) {
        if (forceRepublish && typeof showToast === 'function') {
          showToast('Failed To Send Live Test Rank List.', true);
        }
        return null;
      } finally {
        if (forceRepublish && typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

export async function sendLiveTestResultByChannel(liveTestId = '', forcedChannel = '') {
      const targetId = String(liveTestId || (document.getElementById('admin-livetest-rank-select')?.value || '')).trim();
      if (!targetId) {
        if (typeof showToast === 'function') showToast('⚠️ Please Select A Live Test First.');
        return null;
      }
      const chSel = document.getElementById('admin-livetest-rank-channel-select');
      const channel = ['email', 'telegram', 'both'].includes(String(forcedChannel || '').toLowerCase())
        ? String(forcedChannel).toLowerCase()
        : (chSel ? String(chSel.value || 'both').toLowerCase() : 'both');
      return rpWithActionLock(`live_res_${targetId}_${channel}`, null, async () => publishLiveTestRankListNow(targetId, true, channel));
    }

export async function resendLiveTestResultToTelegram(liveTestId) {
      return sendLiveTestResultByChannel(liveTestId, 'telegram');
    }

export async function dispatchLiveTestAutoReminderNow(liveTestId = '', forcedChannel = '', silentBackground = false) {
      return rpWithActionLock(`live_rem_${String(liveTestId || 'global').trim()}_${String(forcedChannel || 'sel')}`, null, async () => {
      const chSel = document.getElementById('admin-livetest-reminder-channel-select');
      let deliveryChannel = ['email', 'telegram', 'both'].includes(String(forcedChannel || '').toLowerCase())
        ? String(forcedChannel).toLowerCase()
        : (chSel ? String(chSel.value || 'both').toLowerCase() : 'both');
      let studentEmailsStopped = false;
      try {
        const stuEmEl = document.getElementById('admin-livetest-student-email-toggle');
        if (stuEmEl) {
          studentEmailsStopped = !stuEmEl.checked;
        } else {
          const savedCfg = JSON.parse(localStorage.getItem('rp_admin_live_rank_auto_cfg') || '{}');
          if (savedCfg && savedCfg.studentEmailNotificationsEnabled === false) studentEmailsStopped = true;
        }
      } catch (_e) {}
      if (studentEmailsStopped) {
        if (deliveryChannel === 'email') {
          if (!silentBackground && typeof showToast === 'function') {
            showToast('Live Test email notifications to student email IDs are STOPPED in Admin Panel (Global Reminder Runner).', true);
          }
          return { success: true, skippedEmail: true, message: 'Live Test student email notifications are STOPPED.' };
        }
        if (deliveryChannel === 'both') {
          deliveryChannel = 'telegram';
        }
      }
      const chLabel = deliveryChannel === 'email' ? 'Email Only' : (deliveryChannel === 'telegram' ? 'Telegram Only' : 'Email + Telegram');
      if (!silentBackground && typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader(`Dispatching Live Test Reminder (${chLabel})…`, 'Sending Scheduled Live Exam Alerts To Target Students');
      }
      try {
        const cleanId = String(liveTestId || '').trim();
        const ltList = typeof getScheduledLiveTestsList === 'function' ? getScheduledLiveTestsList() : [];
        const matchedLt = cleanId ? ltList.find((x) => String(x && x.id) === cleanId) : null;
        const startMs = matchedLt && matchedLt.startTime ? new Date(matchedLt.startTime).getTime() : NaN;
        const diffMins = Number.isFinite(startMs) ? Math.round((startMs - Date.now()) / 60000) : NaN;
        const statusMode = (Number.isFinite(diffMins) && diffMins <= 0) ? 'live_now' : 'upcoming';
        const minutesBefore = (Number.isFinite(diffMins) && diffMins > 0)
          ? Math.max(1, Math.min(1440, diffMins))
          : (Number(matchedLt?.autoReminderMinutes) || 15);
        const res = await apiCall('dispatchLiveTestAutoReminder', {
          liveTestId: cleanId,
          title: matchedLt ? (matchedLt.title || '') : '',
          targetBatch: matchedLt ? (matchedLt.targetBatch || 'ALL') : 'ALL',
          category: matchedLt ? (matchedLt.category || 'LIVE TEST') : 'LIVE TEST',
          startTime: matchedLt ? (matchedLt.startTime || '') : '',
          minutesBefore,
          statusMode,
          deliveryChannel,
          force: true
        }, Boolean(silentBackground));
        if (typeof showToast === 'function') {
          const ok = Boolean(res && res.success);
          if (!silentBackground || ok) {
            showToast(
              (res && res.message) || (ok ? `✅ Live Test Reminder Dispatched Via ${chLabel}!` : '⚠️ Could Not Dispatch Reminder.'),
              !ok
            );
          }
        }
        return res;
      } catch (_err) {
        if (!silentBackground && typeof showToast === 'function') showToast('⚠️ Failed To Dispatch Live Test Reminder.', true);
        return null;
      } finally {
        if (!silentBackground && typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      }
      });
    }

if (typeof window !== 'undefined') {
  window.publishLiveTestRankListNow = publishLiveTestRankListNow;
  window.sendLiveTestResultByChannel = sendLiveTestResultByChannel;
  window.resendLiveTestResultToTelegram = resendLiveTestResultToTelegram;
  window.dispatchLiveTestAutoReminderNow = dispatchLiveTestAutoReminderNow;
}

window._adminLiveTestRanksCache = [];

export function populateAdminLiveTestRankSelector() {
      const sel = document.getElementById('admin-livetest-rank-select');
      const batchSel = document.getElementById('admin-livetest-rank-batch');
      if (!sel) return;
      const prev = sel.value;
      const list = getScheduledLiveTestsList();
      sel.innerHTML = `<option value="">-- Select a Live Test --</option>` +
        list.map(lt => `<option value="${escapeHtml(lt.id)}">[${escapeHtml((lt.category || 'test').toUpperCase())}] ${escapeHtml(lt.title)}</option>`).join('');
      if (prev && Array.from(sel.options).some(o => o.value === prev)) {
        sel.value = prev;
      } else if (list.length > 0 && !prev) {
        sel.value = list[0].id;
      }
      if (batchSel) {
        const prevB = batchSel.value || 'ALL';
        const batches = ['RP-Trail', ...(typeof getInstituteBatchesList === 'function' ? getInstituteBatchesList() : [])];
        batchSel.innerHTML = `<option value="ALL">All Batches</option>` +
          batches.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
        if (Array.from(batchSel.options).some(o => o.value === prevB)) batchSel.value = prevB;
      }
    }

export function inspectAdminLiveTestRanks(liveTestId) {
      populateAdminLiveTestRankSelector();
      const targetId = String(liveTestId || '').trim();
      const sel = document.getElementById('admin-livetest-rank-select');
      if (sel && targetId) {
        const matchOpt = Array.from(sel.options).find(o => String(o.value) === targetId);
        if (matchOpt) {
          sel.value = matchOpt.value;
        } else {
          const opt = document.createElement('option');
          opt.value = targetId;
          opt.textContent = targetId;
          sel.appendChild(opt);
          sel.value = targetId;
        }
      }
      const card = document.getElementById('admin-livetest-ranks-card');
      if (card) {
        card.style.display = 'block';
        try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_scErr) {}
      }
      loadAdminLiveTestRanks(true);
    }

export async function loadAdminLiveTestRanks(forceServer = true) {
      const startTabEpoch = window._rpTabActionEpoch || 0;
      const sel = document.getElementById('admin-livetest-rank-select');
      const tbody = document.getElementById('admin-livetest-ranks-tbody');
      const summaryEl = document.getElementById('admin-livetest-ranks-summary');
      const ltId = sel ? String(sel.value || '').trim() : '';
      if (!ltId) {
        window._adminLiveTestRanksCache = [];
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:22px; color:var(--text-muted);">Select a Live Test above to view student rankings.</td></tr>`;
        if (summaryEl) summaryEl.textContent = '';
        return;
      }
      const list = getScheduledLiveTestsList();
      const ltObj = list.find(x => String(x.id) === ltId) || {};
      const isCbtLt = String(ltObj.category || '').toLowerCase() === 'cbttest';
      window._adminLiveTestRanksIsCbt = isCbtLt;
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:var(--primary); font-weight:700;"><span class="mini-spin"></span> Loading ranked merit list...</td></tr>`;

      let serverRanks = null;
      if (forceServer && typeof apiCall === 'function') {
        try {
          const res = await apiCall('getAdminLiveTestRanks', {
            liveTestId: ltId,
            liveTestTitle: ltObj.title || '',
            category: ltObj.category || '',
            startTime: ltObj.startTime || '',
            endTime: ltObj.endTime || ''
          }, true);
          if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
          if (res && res.aborted) return;
          if (res && res.success && Array.isArray(res.ranks)) {
            serverRanks = res.ranks;
          }
        } catch (e) {}
      }
      if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;

      if (!serverRanks) {
        // Fallback: compute locally from adminData.history — keep ALL attempts per student (never collapse duplicates)
        const hist = (portalState.adminData && Array.isArray(portalState.adminData.history)) ? portalState.adminData.history : (portalState.allTestHistoryList || []);
        const titleLow = String(ltObj.title || '').toLowerCase().trim();
        const matTitleLow = String(ltObj.materialTitle || '').toLowerCase().trim();
        const ltIdStr = String(ltId || '').trim();
        const ltIdLow = ltIdStr.toLowerCase();
        const catLow = String(ltObj.category || '').toLowerCase();
        const startMs = ltObj.startTime ? new Date(String(ltObj.startTime).replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2')).getTime() : 0;
        const endMs = ltObj.endTime ? (new Date(String(ltObj.endTime).replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2')).getTime() + 1800000) : 0;
        const matchedRows = [];
        hist.forEach((h, hIdx) => {
          const examLow = String(h.ExamName || h.examName || '').toLowerCase();
          const passageLow = String(h.PassageTitle || h.passageTitle || '').toLowerCase();
          const notesLow = String(h.AdditionalNotes || h.additionalNotes || '').toLowerCase();
          const rawRowLtId = String(h.liveTestId || h.LiveTestID || '').trim();
          let extraLtId = '';
          if (h.ExtraMetaJson && typeof h.ExtraMetaJson === 'string' && h.ExtraMetaJson.includes('{')) {
            try { extraLtId = String(JSON.parse(h.ExtraMetaJson)?.liveTestId || '').trim(); } catch (_emErr) {}
          }
          const matchedById = Boolean(ltIdStr && (
            rawRowLtId === ltIdStr ||
            rawRowLtId.startsWith(`${ltIdStr}__STAGE_`) ||
            extraLtId === ltIdStr ||
            extraLtId.startsWith(`${ltIdStr}__STAGE_`) ||
            notesLow.includes(`livetestid: ${ltIdLow}`) ||
            examLow.includes(ltIdLow)
          ));
          let matchedByTitle = false;
          if (!matchedById && titleLow) {
            matchedByTitle = examLow.includes(titleLow) || passageLow.includes(titleLow);
          }
          if (!matchedById && !matchedByTitle && matTitleLow && (examLow.includes(matTitleLow) || passageLow.includes(matTitleLow))) {
            const rawTs = String(h.Timestamp || h.timestamp || h.Date || h.date || '').trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
            const rowMs = new Date(rawTs).getTime();
            if (!startMs || isNaN(startMs) || (!isNaN(rowMs) && rowMs >= (startMs - 600000) && (!endMs || rowMs <= endMs))) {
              matchedByTitle = true;
            }
          }
          const matched = matchedById || matchedByTitle || Boolean(!ltIdStr && catLow && examLow.includes(catLow));
          if (!matched) return;
          const uid = String(h.UserID || h.userId || h.UserName || 'USR');
          const acc = parseFloat(String(h.Accuracy ?? h.accuracy ?? h.AccuracyPercentage ?? '0').replace('%', '')) || 0;
          const wpm = parseFloat(h.NetSpeed ?? h.netSpeed ?? h.GrossSpeed ?? 0) || 0;
          const errs = parseFloat(h.TotalErrors ?? h.totalErrors ?? 0) || 0;
          const marks = parseFloat(h.MarksObtained ?? h.marksObtained ?? (isCbtLt ? (h.correctCount ?? h.CorrectWords ?? 0) : 0)) || 0;
          const totMarks = parseFloat(h.TotalMarks ?? h.totalMarks ?? ltObj.totalMarks ?? 100) || 100;
          const corrCnt = h.correctCount ?? h.CorrectWords ?? 0;
          const wrongCnt = h.wrongCount ?? h.WrongTyped ?? errs;
          const tsMs = new Date(h.Timestamp || h.timestamp || h.Date || h.date || 0).getTime() || hIdx;
          matchedRows.push({
            userId: uid,
            _uidKey: uid.trim().toLowerCase(),
            _tsMs: tsMs,
            historyId: h.HistoryID || h.historyId || '',
            name: h.UserName || h.userName || uid,
            batch: h.Batch || (typeof getUserAssignedBatch === 'function' ? getUserAssignedBatch(uid, '') : 'RP-Trail'),
            accuracy: Number(acc.toFixed(2)),
            speedWpm: Number(wpm.toFixed(1)),
            marksObtained: marks,
            totalMarks: totMarks,
            correctCount: corrCnt,
            wrongCount: wrongCnt,
            totalErrors: errs,
            status: h.Status || h.status || 'EVALUATED',
            submittedAt: h.Date || h.date || ''
          });
        });
        // Assign chronological attempt numbers per user
        const byUserGroups = {};
        matchedRows.forEach(r => {
          if (!byUserGroups[r._uidKey]) byUserGroups[r._uidKey] = [];
          byUserGroups[r._uidKey].push(r);
        });
        Object.values(byUserGroups).forEach(group => {
          group.sort((a, b) => a._tsMs - b._tsMs);
          group.forEach((r, gi) => {
            r.attemptNumber = gi + 1;
            r.totalUserAttempts = group.length;
          });
        });
        serverRanks = matchedRows
          .sort((a, b) => isCbtLt
            ? ((b.marksObtained - a.marksObtained) || (b.accuracy - a.accuracy) || (a.totalErrors - b.totalErrors))
            : ((b.accuracy - a.accuracy) || (b.speedWpm - a.speedWpm) || (a.totalErrors - b.totalErrors)))
          .map((r, i) => ({ rank: i + 1, ...r }));
      }

      window._adminLiveTestRanksCache = serverRanks;
      renderAdminLiveTestRanksTable();
    }

export function renderAdminLiveTestRanksTable() {
      const tbody = document.getElementById('admin-livetest-ranks-tbody');
      const summaryEl = document.getElementById('admin-livetest-ranks-summary');
      const batchFilter = document.getElementById('admin-livetest-rank-batch')?.value || 'ALL';
      const searchQ = (document.getElementById('admin-livetest-rank-search')?.value || '').toLowerCase().trim();
      if (!tbody) return;

      const isCbtLt = Boolean(window._adminLiveTestRanksIsCbt);
      const colAccEl = document.getElementById('admin-livetest-rank-col-acc');
      const colSpdEl = document.getElementById('admin-livetest-rank-col-spd');
      const colErrEl = document.getElementById('admin-livetest-rank-col-err');
      if (colAccEl) colAccEl.textContent = isCbtLt ? 'Marks Obtained' : 'Accuracy';
      if (colSpdEl) colSpdEl.textContent = isCbtLt ? 'Correct Answers' : 'Speed (WPM)';
      if (colErrEl) colErrEl.textContent = isCbtLt ? 'Wrong Answers' : 'Errors';

      let rows = Array.isArray(window._adminLiveTestRanksCache) ? window._adminLiveTestRanksCache.slice() : [];
      if (batchFilter !== 'ALL') {
        rows = rows.filter(r => String(r.batch || '').toLowerCase() === batchFilter.toLowerCase());
      }
      if (searchQ) {
        rows = rows.filter(r =>
          String(r.name || r.userName || '').toLowerCase().includes(searchQ) ||
          String(r.userId || '').toLowerCase().includes(searchQ) ||
          String(r.batch || '').toLowerCase().includes(searchQ)
        );
      }

      const uniqueStudentsCount = new Set(rows.map(r => String(r.userId || r.name || '').trim().toLowerCase()).filter(Boolean)).size;
      if (summaryEl) {
        if (isCbtLt) {
          const avgMarks = rows.length ? (rows.reduce((a, r) => a + Number(r.marksObtained ?? r.correctCount ?? 0), 0) / rows.length).toFixed(1) : '0.0';
          const topMarks = rows.length ? Math.max(...rows.map(r => Number(r.marksObtained ?? r.correctCount ?? 0))) : 0;
          summaryEl.innerHTML = rows.length
            ? `Showing <strong>${rows.length}</strong> attempt${rows.length === 1 ? '' : 's'} (${uniqueStudentsCount} student${uniqueStudentsCount === 1 ? '' : 's'}) • Avg Marks: <strong style="color:#7c3aed;">${avgMarks}</strong> • Highest Marks: <strong style="color:#059669;">${topMarks}</strong>`
            : 'No submissions recorded yet for this filter.';
        } else {
          const avgAcc = rows.length ? (rows.reduce((a, r) => a + Number(r.accuracy || 0), 0) / rows.length).toFixed(1) : '0.0';
          const avgWpm = rows.length ? Math.round(rows.reduce((a, r) => a + Number(r.speedWpm || 0), 0) / rows.length) : 0;
          summaryEl.innerHTML = rows.length
            ? `Showing <strong>${rows.length}</strong> attempt${rows.length === 1 ? '' : 's'} (${uniqueStudentsCount} student${uniqueStudentsCount === 1 ? '' : 's'}) • Avg Accuracy: <strong style="color:#059669;">${avgAcc}%</strong> • Avg Speed: <strong style="color:var(--primary);">${avgWpm} WPM</strong>`
            : 'No submissions recorded yet for this filter.';
        }
      }

      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:22px; color:var(--text-muted);">No candidate submissions found for this Live Test yet.</td></tr>`;
        return;
      }

      tbody.innerHTML = rows.map((r, idx) => {
        const rankNum = idx + 1;
        const medal = rankNum === 1 ? '🥇 #1' : (rankNum === 2 ? '🥈 #2' : (rankNum === 3 ? '🥉 #3' : `#${rankNum}`));
        const displayName = r.name || r.userName || r.userId || 'Student';
        const attemptBadge = Number(r.totalUserAttempts || 1) > 1
          ? ` <span style="display:inline-block; padding:1px 6px; border-radius:999px; background:rgba(37,99,235,0.12); color:var(--primary); font-size:10px; font-weight:800; margin-left:4px;">Attempt #${Number(r.attemptNumber || 1)}/${Number(r.totalUserAttempts || 1)}</span>`
          : '';
        const submittedRaw = r.submittedAt || r.timestamp || '';
        const statusStr = String(r.status || 'EVALUATED').toUpperCase();
        const passLike = statusStr.includes('PASS') || statusStr.includes('QUALIF') || statusStr.includes('COMPLET');
        const submittedIso = String(submittedRaw || '').trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
        const submittedDateObj = submittedIso ? new Date(submittedIso) : null;
        const formattedSubmitted = (submittedDateObj && !isNaN(submittedDateObj.getTime()))
          ? submittedDateObj.toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' })
          : String(submittedRaw || '-');
        return `
          <tr>
            <td class="mono-num" style="font-weight:800; color:${rankNum <= 3 ? '#d97706' : 'var(--secondary)'};">${medal}</td>
            <td><strong>${escapeHtml(displayName)}</strong>${attemptBadge}<div style="font-size:10.5px; color:var(--text-muted);" class="mono-num">${escapeHtml(r.userId || '')}</div></td>
            <td>${escapeHtml(r.batch || 'RP-Trail')}</td>
            ${isCbtLt
              ? `<td class="mono-num" style="font-weight:800; color:#7c3aed;">${escapeHtml(r.marksObtained ?? r.correctCount ?? 0)} / ${escapeHtml(r.totalMarks ?? 100)} Marks</td>
                 <td class="mono-num" style="font-weight:700; color:#059669;">${escapeHtml(r.correctCount ?? '-')}</td>
                 <td class="mono-num" style="color:${Number(r.wrongCount ?? r.totalErrors ?? 0) > 5 ? '#dc2626' : 'var(--secondary)'};">${escapeHtml(r.wrongCount ?? r.totalErrors ?? 0)}</td>`
              : `<td class="mono-num" style="font-weight:800; color:#059669;">${Number(r.accuracy || 0).toFixed(2)}%</td>
                 <td class="mono-num" style="font-weight:700; color:var(--primary);">${Number(r.speedWpm || 0).toFixed(1)} WPM</td>
                 <td class="mono-num" style="color:${Number(r.totalErrors || 0) > 10 ? '#dc2626' : 'var(--secondary)'};">${r.totalErrors ?? 0}</td>`}
            <td><span class="role-badge" style="background:${passLike ? 'var(--success)' : 'var(--danger)'};">${escapeHtml(statusStr)}</span></td>
            <td style="font-size:11.5px; color:var(--text-muted);">${escapeHtml(formattedSubmitted)}</td>
          </tr>
        `;
      }).join('');
    }

export function exportAdminLiveTestRanksCsv() {
      const rows = Array.isArray(window._adminLiveTestRanksCache) ? window._adminLiveTestRanksCache : [];
      if (rows.length === 0) {
        showToast('No ranks to export yet.');
        return;
      }
      const isCbtLt = Boolean(window._adminLiveTestRanksIsCbt);
      const header = isCbtLt
        ? ['Rank', 'UserID', 'Student Name', 'Attempt', 'Batch', 'Marks Obtained', 'Total Marks', 'Correct', 'Wrong', 'Submitted At']
        : ['Rank', 'UserID', 'Student Name', 'Attempt', 'Batch', 'Accuracy (%)', 'Speed (WPM)', 'Errors', 'Submitted At'];
      const csvLines = [header.join(',')].concat(rows.map((r, i) => [
        i + 1,
        `"${String(r.userId || '').replace(/"/g, '""')}"`,
        `"${String(r.name || r.userName || '').replace(/"/g, '""')}"`,
        `"Attempt #${Number(r.attemptNumber || 1)}/${Number(r.totalUserAttempts || 1)}"`,
        `"${String(r.batch || '').replace(/"/g, '""')}"`,
        ...(isCbtLt
          ? [r.marksObtained ?? r.correctCount ?? 0, r.totalMarks ?? 100, r.correctCount ?? 0, r.wrongCount ?? r.totalErrors ?? 0]
          : [r.accuracy ?? 0, r.speedWpm ?? 0, r.totalErrors ?? 0]),
        `"${String(r.submittedAt || r.timestamp || '').replace(/"/g, '""')}"`
      ].join(',')));
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `LiveTest_MeritList_${getLocalDateString()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast('📥 Downloaded Live Test Merit List CSV!');
    }

function _buildLiveTestRanksPdfHtmlDocument(title, batchLabel, isCbtLt, rows) {
      const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const generatedAt = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const headCols = isCbtLt
        ? '<th>Rank</th><th>Candidate</th><th>User ID</th><th>Batch</th><th>Marks</th><th>Correct / Wrong</th><th>Result</th>'
        : '<th>Rank</th><th>Candidate</th><th>User ID</th><th>Batch</th><th>Accuracy</th><th>Net Speed</th><th>Errors</th><th>Result</th>';
      const bodyRows = rows.map((r, i) => {
        const rankNum = r.rank || (i + 1);
        const attTag = Number(r.totalUserAttempts || 1) > 1
          ? ` <span style="font-size:10px; padding:1px 5px; border-radius:4px; background:#e0e7ff; color:#3730a3; font-weight:700;">Attempt #${Number(r.attemptNumber || 1)}/${Number(r.totalUserAttempts || 1)}</span>`
          : '';
        const name = esc(r.name || r.userName || r.UserName || r.userId || r.UserID || 'Candidate') + attTag;
        const uid = esc(r.userId || r.UserID || '-');
        const batch = esc(r.batch || r.Batch || 'RP-Trail');
        const st = esc(String(r.status || r.Status || 'EVALUATED').toUpperCase());
        if (isCbtLt) {
          const m = esc(r.marksObtained ?? r._m ?? r.MarksObtained ?? r.correctCount ?? 0);
          const tm = esc(r.totalMarks ?? r.TotalMarks ?? 100);
          const cc = esc(r.correctCount ?? '-');
          const wc = esc(r.wrongCount ?? r.totalErrors ?? '-');
          return `<tr><td><strong>#${rankNum}</strong></td><td><strong>${name}</strong></td><td>${uid}</td><td>${batch}</td><td><strong>${m} / ${tm}</strong></td><td>${cc} ✓ / ${wc} ✗</td><td>${st}</td></tr>`;
        }
        const acc = Number(r.accuracy ?? r._a ?? r.AccuracyPercentage ?? 0).toFixed(2);
        const wpm = Number(r.speedWpm ?? r._w ?? r.NetSpeed ?? 0).toFixed(1);
        const errs = esc(r.totalErrors ?? r.TotalErrors ?? 0);
        return `<tr><td><strong>#${rankNum}</strong></td><td><strong>${name}</strong></td><td>${uid}</td><td>${batch}</td><td><strong>${acc}%</strong></td><td><strong>${wpm} WPM</strong></td><td>${errs}</td><td>${st}</td></tr>`;
      }).join('');
      return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 14px; }
        .hdr { border-bottom: 2px solid #1d4ed8; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
        .hdr h2 { margin: 0; font-size: 18px; color: #1e3a8a; }
        .meta { font-size: 11.5px; color: #475569; margin-top: 4px; }
        table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
        th { background: #1e293b; color: #ffffff; text-align: left; padding: 8px 7px; border: 1px solid #cbd5e1; }
        td { padding: 7px; border: 1px solid #cbd5e1; }
        tr:nth-child(even) { background: #f8fafc; }
      </style></head><body>
        <div class="hdr">
          <div>
            <h2>RP Skill &amp; Ranjan Pathshala — Official Live Test Merit List</h2>
            <div class="meta">Exam: <strong>${esc(title)}</strong> · Batch Scope: <strong>${esc(batchLabel || 'ALL')}</strong> · Candidates: <strong>${rows.length}</strong></div>
          </div>
          <div class="meta">Generated: ${esc(generatedAt)}</div>
        </div>
        <table><thead><tr>${headCols}</tr></thead><tbody>${bodyRows}</tbody></table>
      </body></html>`;
    }

export async function exportAdminLiveTestRanksPdf() {
      const rows = Array.isArray(window._adminLiveTestRanksCache) ? window._adminLiveTestRanksCache : [];
      if (rows.length === 0) {
        showToast('No live test ranks to export yet.');
        return;
      }
      const sel = document.getElementById('admin-livetest-rank-select');
      const ltId = sel ? String(sel.value || '').trim() : '';
      const ltObj = getScheduledLiveTestsList().find(x => String(x.id) === ltId) || {};
      const isCbtLt = Boolean(window._adminLiveTestRanksIsCbt);
      const safeName = `RP_LiveTest_Ranks_${String(ltObj.title || 'MeritList').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}_${getLocalDateString()}.pdf`;
      const htmlDoc = _buildLiveTestRanksPdfHtmlDocument(ltObj.title || 'Live Test', ltObj.targetBatch || 'ALL', isCbtLt, rows);
      if (typeof window.exportHtmlDocumentToPdf === 'function') {
        await window.exportHtmlDocumentToPdf(htmlDoc, safeName, 'Generating Live Test Ranks PDF...', ltObj.title || 'Official Merit List');
      } else {
        showToast('⚠️ PDF generator is loading. Please try again in a moment.');
      }
    }
window.exportAdminLiveTestRanksPdf = exportAdminLiveTestRanksPdf;

export async function exportLiveTestRanksPdf(liveTestId) {
      const isAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      if (!isAdmin) {
        showToast('🔒 Live Test Rank PDF download is restricted to Admin Panel.');
        return;
      }
      const list = typeof getScheduledLiveTestsList === 'function' ? getScheduledLiveTestsList() : [];
      const lt = list.find(item => String(item.id) === String(liveTestId));
      if (!lt) return;
      const status = _collectLiveTestParticipantsAndUserStatus(lt);
      const rows = status.participants || [];
      if (rows.length === 0) {
        showToast('No ranked submissions recorded for this Live Test yet.');
        return;
      }
      const isCbtLt = String(lt.category || '').toLowerCase() === 'cbttest';
      const safeName = `RP_LiveTest_Ranks_${String(lt.title || 'MeritList').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}_${getLocalDateString()}.pdf`;
      const htmlDoc = _buildLiveTestRanksPdfHtmlDocument(lt.title || 'Live Test', lt.targetBatch || 'All-India Open', isCbtLt, rows);
      if (typeof window.exportHtmlDocumentToPdf === 'function') {
        await window.exportHtmlDocumentToPdf(htmlDoc, safeName, 'Generating Live Test Ranks PDF...', lt.title || 'Official Merit List');
      } else {
        showToast('⚠️ PDF generator is loading. Please try again in a moment.');
      }
    }
window.exportLiveTestRanksPdf = exportLiveTestRanksPdf;

window._dedicatedLiveTestsStatusFilter = 'ALL';

export function setDedicatedLiveTestsStatusFilter(status, btnEl) {
      const normalized = String(status || 'ALL').trim().toUpperCase();
      window._dedicatedLiveTestsStatusFilter = normalized;
      document.querySelectorAll('#livetests-status-tabs .rp-segmented-btn').forEach(b => {
        const attr = String(b.getAttribute('data-lt-status') || '').trim().toUpperCase();
        b.classList.toggle('active', b === btnEl || attr === normalized);
      });
      renderDedicatedLiveTestsTab();
    }

export function formatLiveExamDurationText(totalMinutes) {
      const minsRaw = Number(totalMinutes) || 0;
      if (!Number.isFinite(minsRaw) || minsRaw <= 0) return '0 Mins';
      const mins = Math.round(minsRaw * 10) / 10;
      if (mins < 60) {
        return `${mins} ${mins === 1 ? 'Min' : 'Mins'}`;
      }
      const hrs = Math.floor(mins / 60);
      const remMins = Math.round((mins - hrs * 60) * 10) / 10;
      const hrLabel = `${hrs} ${hrs === 1 ? 'Hr' : 'Hrs'}`;
      if (remMins <= 0) {
        return `${hrLabel} (${Math.round(mins)} Mins)`;
      }
      return `${hrLabel} ${remMins} ${remMins === 1 ? 'Min' : 'Mins'}`;
    }

export function formatLiveExamDurationCompact(totalMinutes) {
      const minsRaw = Number(totalMinutes) || 0;
      if (!Number.isFinite(minsRaw) || minsRaw <= 0) return '0m';
      const mins = Math.round(minsRaw * 10) / 10;
      if (mins < 60) return `${mins}m`;
      const hrs = Math.floor(mins / 60);
      const remMins = Math.round((mins - hrs * 60) * 10) / 10;
      return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
    }

function _resolveDurationFromStageOrTest(catKey, ruleObj, ovObj, ltObj, matObj) {
      const cat = String(catKey || 'typingtest').toLowerCase().trim();
      const rule = (ruleObj && typeof ruleObj === 'object') ? ruleObj : null;
      const ov = (ovObj && typeof ovObj === 'object') ? ovObj : {};
      const lt = (ltObj && typeof ltObj === 'object') ? ltObj : {};
      const mat = (matObj && typeof matObj === 'object') ? matObj : null;

      // Never read lt.durationMins here because legacy records store the live window (endTime - startTime, e.g., 2880m for 2 days) in DurationMins.
      let writingMins = Number(
        ov.timeLimit || ov.durationMinutes ||
        lt.timeLimit || lt.durationMinutes ||
        0
      ) || 0;

      if (cat === 'cbttest') {
        try {
          if (writingMins <= 0 && rule) {
            if (rule.cbtTimerMode === 'sectional') {
              const groups = Array.isArray(rule.cbtSectionGroups) ? rule.cbtSectionGroups : [];
              const perSec = Number(rule.cbtDefaultSectionTime || rule.cbtPerSectionTiming || 0) || 0;
              const sumGroups = groups.reduce((acc, g) => acc + (Number(g && g.timeMinutes) || perSec || 0), 0);
              const nSec = Number(rule.cbtNumSections || groups.length || 0) || 0;
              if (sumGroups > 0) writingMins = sumGroups;
              else if (nSec > 0 && perSec > 0) writingMins = nSec * perSec;
            }
            if (writingMins <= 0) {
              writingMins = Number(rule.timeLimit || rule.durationMinutes || 0) || 0;
            }
          }
          if (writingMins <= 0 && mat && typeof getCbtResolvedTimerAndSectionsMeta === 'function') {
            const cbtTimerMeta = getCbtResolvedTimerAndSectionsMeta(mat);
            if (cbtTimerMeta && Number(cbtTimerMeta.totalMinutes) > 0) {
              writingMins = Number(cbtTimerMeta.totalMinutes);
            }
          }
          if (writingMins <= 0 && mat) {
            writingMins = Number(mat.durationMinutes || mat.TimeLimit || 0) || 0;
          }
        } catch (_cbtDurErr) {}
      } else if (writingMins <= 0) {
        writingMins = Number(
          (rule && (rule.timeLimit || rule.durationMinutes)) ||
          (mat && (mat.durationMinutes || mat.TimeLimit)) ||
          0
        ) || 0;
      }

      if (writingMins <= 0) {
        writingMins = cat === 'cbttest' ? 30 : (cat === 'pitman' ? 15 : 10);
      }

      let readingMins = 0;
      if (cat === 'audio' || cat === 'pitman') {
        const hasVal = (v) => v !== undefined && v !== null && String(v).trim() !== '' && !isNaN(Number(v));
        const rawRead = hasVal(ov.readingTimeMinutes)
          ? ov.readingTimeMinutes
          : (hasVal(lt.readingTimeMinutes)
            ? lt.readingTimeMinutes
            : (rule && hasVal(rule.readingTimeMinutes)
              ? rule.readingTimeMinutes
              : (rule ? 2 : 0)));
        readingMins = Math.max(0, Number(rawRead) || 0);
      }

      const totalMins = Math.max(0, Number((writingMins + readingMins).toFixed(1)));
      return { writingDuration: writingMins, readingDuration: readingMins, totalDuration: totalMins };
    }

function _resolveLiveTestCardMeta(lt) {
      const cat = String((lt && lt.category) || 'typingtest').toLowerCase();
      const ov = (lt && lt.customOverrides) || {};
      const allMats = (portalState.materialsData && portalState.materialsData.length > 0)
        ? portalState.materialsData
        : ((portalState.adminData && Array.isArray(portalState.adminData.materials)) ? portalState.adminData.materials : []);
      const cbtList = (typeof getAllAvailableCbtTests === 'function') ? getAllAvailableCbtTests() : [];

      // #33: Full multi-stage details aggregation for Combined Live Tests
      if (cat === 'combined' && Array.isArray(lt?.combinedParts) && lt.combinedParts.length > 0) {
        let totalWords = 0;
        let totalStrokes = 0;
        let totalQuestions = 0;
        let totalMarksSum = 0;
        let totalDurationSum = 0;
        const combinedStagesMeta = lt.combinedParts.map((part, idx) => {
          const pCat = normalizeLiveTestCategoryKey(part.category || 'typingtest') || 'typingtest';
          const pMeta = getCombinedStageMeta(pCat);
          const pMat = pCat === 'cbttest'
            ? cbtList.find(m => String(m.ID || m.id) === String(part.materialId))
            : allMats.find(m => String(m.ID || m.id) === String(part.materialId));
          const pRuleKey = resolveLiveTestEvaluationRuleKey({ evalRuleKey: part.evalRuleKey, category: pCat, materialId: part.materialId });
          const pRule = (pRuleKey && portalState.allEvaluationRules && portalState.allEvaluationRules[pRuleKey])
            ? portalState.allEvaluationRules[pRuleKey]
            : null;
          const pRuleName = (pRule && (pRule.examDisplayName || pRule.examTitle)) || part.evalRuleKey || pMeta.label;
          const pOv = (part.customOverrides && typeof part.customOverrides === 'object') ? part.customOverrides : {};
          const pDurInfo = _resolveDurationFromStageOrTest(pCat, pRule, pOv, part, pMat);
          const pDur = pDurInfo.totalDuration;
          totalDurationSum += pDur;
          let pWords = 0;
          let pStrokes = 0;
          let pQuestions = 0;
          if (pCat === 'cbttest') {
            pQuestions = pMat ? (Array.isArray(pMat.questions) ? pMat.questions.length : (Number(pMat.questionCount || pMat.TotalQuestions || 0) || 0)) : 0;
            totalQuestions += pQuestions;
            totalMarksSum += Number((pRule && pRule.totalMarks) || (pMat && pMat.totalMarks) || pQuestions || 100);
          } else {
            const basePass = (pOv.passageText && String(pOv.passageText).trim())
              ? String(pOv.passageText).trim()
              : (pMat ? _extractLiveMaterialDetails(pMat, pCat).passage : '');
            pWords = countMasterPassageWords(basePass) || Number(pMat?.WordCount ?? pMat?.wordCount ?? 0) || 0;
            pStrokes = countMasterPassageStrokes(basePass) || Number(pMat?.StrokeCount ?? pMat?.strokeCount ?? 0) || 0;
            totalWords += pWords;
            totalStrokes += pStrokes;
            totalMarksSum += Number((pRule && pRule.totalMarks) || 100);
          }
          return {
            index: idx,
            label: String(part.label || `Section ${idx + 1}`).trim(),
            category: pCat,
            categoryLabel: pMeta.label,
            color: pMeta.color,
            icon: pMeta.icon,
            materialTitle: (pMat && (pMat.Title || pMat.title)) || 'Linked Material',
            ruleName: pRuleName,
            durationMins: pDur,
            wordCount: pWords,
            strokeCount: pStrokes,
            questionCount: pQuestions
          };
        });
        const timingMode = lt.combinedTimingMode || 'strict_lock';
        const effectiveDuration = (timingMode === 'overall_free' && lt.combinedOverallMinutes > 0)
          ? Number(lt.combinedOverallMinutes)
          : totalDurationSum;
        const timingModeLabel = timingMode === 'overall_free'
          ? `Overall Timer (${formatLiveExamDurationCompact(effectiveDuration || 20)} · Free Switch)`
          : (timingMode === 'per_stage_free' ? 'Per-Stage Timers · Free Section Switching' : 'Per-Stage Locked · Sequential');
        return {
          thumbUrl: './logo.png',
          isDefaultLogo: true,
          wordCount: totalWords,
          strokeCount: totalStrokes,
          questionCount: totalQuestions,
          totalMarks: totalMarksSum || 100,
          evalRuleName: `${combinedStagesMeta.length} Combined Sections`,
          evalDuration: effectiveDuration,
          writingDuration: effectiveDuration,
          readingDuration: 0,
          rangeLabel: timingModeLabel,
          timingMode,
          timingModeLabel,
          combinedStagesMeta,
          isMaterialReady: _isLiveTestMaterialHydratedForCard(lt)
        };
      }

      const foundMat = cat === 'cbttest'
        ? cbtList.find(m => String(m.ID || m.id) === String(lt.materialId))
        : allMats.find(m => String(m.ID || m.id) === String(lt.materialId));

      const ruleKey = resolveLiveTestEvaluationRuleKey(lt);
      const ruleObj = (ruleKey && portalState.allEvaluationRules && portalState.allEvaluationRules[ruleKey]) ? portalState.allEvaluationRules[ruleKey] : null;
      const evalRuleName = (ruleObj && (ruleObj.examDisplayName || ruleObj.examTitle)) || (lt && lt.evalRuleKey) || 'No Rule Linked';
      const durInfo = _resolveDurationFromStageOrTest(cat, ruleObj, ov, lt, foundMat);
      const evalDuration = durInfo.totalDuration;

      let thumbUrl = '';
      if (cat === 'pitman') {
        const pitmanLogoCandidate = (lt && (lt.logoUrl || lt.LogoUrl))
          || (foundMat && (foundMat.LogoUrl || foundMat.logoUrl))
          || '';
        if (pitmanLogoCandidate && _isLiveMediaUrlString(pitmanLogoCandidate)) {
          thumbUrl = typeof getUniversalUrl === 'function' ? getUniversalUrl(pitmanLogoCandidate, 'image') : pitmanLogoCandidate;
        }
      } else if (foundMat) {
        const ext = _extractLiveMaterialDetails(foundMat, cat);
        const rawThumbCandidate = foundMat.LogoUrl || foundMat.logoUrl || foundMat.thumbnailUrl || ext.thumbUrl || '';
        thumbUrl = rawThumbCandidate
          ? (typeof getUniversalUrl === 'function' ? getUniversalUrl(rawThumbCandidate, 'image') : rawThumbCandidate)
          : (typeof getThumbnailUrl === 'function' ? getThumbnailUrl(foundMat) : '');
      }
      const isDefaultLogo = !thumbUrl || thumbUrl === './logo.png';
      if (!thumbUrl) thumbUrl = './logo.png';

      let activePassage = '';
      if (cat !== 'cbttest') {
        const basePassage = (ov.passageText && String(ov.passageText).trim())
          ? String(ov.passageText).trim()
          : (foundMat ? _extractLiveMaterialDetails(foundMat, cat).passage : '');
        activePassage = basePassage;
        if (cat === 'audio' && activePassage && (ov.wordFrom || ov.wordTo)) {
          const allW = activePassage.split(/\s+/).filter(Boolean);
          if (allW.length > 0) {
            const fW = Math.max(1, Math.min(allW.length, Number(ov.wordFrom) || 1));
            const tW = Math.max(fW, Math.min(allW.length, Number(ov.wordTo) || allW.length));
            activePassage = allW.slice(fW - 1, tW).join(' ');
          }
        }
      }

      const wordCount = countMasterPassageWords(activePassage) || Number(foundMat?.WordCount ?? foundMat?.wordCount ?? 0) || 0;
      const strokeCount = countMasterPassageStrokes(activePassage) || Number(foundMat?.StrokeCount ?? foundMat?.strokeCount ?? 0) || 0;
      const questionCount = (cat === 'cbttest' && foundMat)
        ? (Array.isArray(foundMat.questions) ? foundMat.questions.length : (Number(foundMat.questionCount || foundMat.TotalQuestions || 0) || 0))
        : 0;
      const totalMarks = (ruleObj && ruleObj.totalMarks) || (foundMat && foundMat.totalMarks) || 100;

      const rangeParts = [];
      const rawWordFrom = Number(ov.wordFrom ?? lt?.wordFrom ?? 0) || 0;
      const rawWordTo = Number(ov.wordTo ?? lt?.wordTo ?? 0) || 0;
      if (rawWordFrom > 0 || rawWordTo > 0) {
        if (rawWordFrom > 0 && rawWordTo > 0) rangeParts.push(`Words ${rawWordFrom}–${rawWordTo}`);
        else if (rawWordFrom > 0) rangeParts.push(`Words ${rawWordFrom}–End`);
        else rangeParts.push(`Words 1–${rawWordTo}`);
      }
      const rawStartClip = String(ov.mediaStartTime ?? lt?.mediaStartTime ?? '').trim();
      const rawEndClip = String(ov.mediaEndTime ?? lt?.mediaEndTime ?? '').trim();
      if (rawStartClip || rawEndClip) {
        if (rawStartClip && rawEndClip) rangeParts.push(`Clip ${rawStartClip}–${rawEndClip}`);
        else if (rawStartClip) rangeParts.push(`Clip from ${rawStartClip}`);
        else rangeParts.push(`Clip 00:00–${rawEndClip}`);
      }
      const rangeLabel = rangeParts.join(' · ');

      return {
        thumbUrl,
        isDefaultLogo,
        wordCount,
        strokeCount,
        questionCount,
        totalMarks,
        evalRuleName,
        evalDuration,
        writingDuration: durInfo.writingDuration,
        readingDuration: durInfo.readingDuration,
        rangeLabel,
        combinedStagesMeta: null,
        timingMode: '',
        timingModeLabel: '',
        isMaterialReady: _isLiveTestMaterialHydratedForCard(lt)
      };
    }

function _updateLiveTestCountdownsInPlace(rootEl, nowMs) {
      if (!rootEl) return { count: 0, phaseChanged: false };
      let count = 0;
      let phaseChanged = false;
      rootEl.querySelectorAll('[data-lt-countdown]').forEach((span) => {
        const mode = span.getAttribute('data-lt-mode') || '';
        const targetMs = Number(span.getAttribute('data-lt-target-ms') || '0');
        const prefix = span.getAttribute('data-lt-prefix') || '';
        const suffix = span.getAttribute('data-lt-suffix') || '';
        if (!targetMs || isNaN(targetMs)) return;
        count++;
        if (nowMs >= targetMs) {
          phaseChanged = true;
          return;
        }
        const secs = mode === 'upcoming'
          ? Math.max(1, Math.floor((targetMs - nowMs) / 1000))
          : Math.max(0, Math.floor((targetMs - nowMs) / 1000));
        const nextText = `${prefix}${formatLiveTestCountdown(secs)}${suffix}`;
        if (span.textContent !== nextText) {
          span.textContent = nextText;
        }
      });
      return { count, phaseChanged };
    }

const _RP_LIVE_TEST_ATTEMPTS_KEY = 'rp_live_test_attempts_v1';

function _getLiveAttemptUserScopeKey() {
      const cu = portalState.currentUser || {};
      const uid = String(cu.userId || cu.UserID || cu.email || cu.Email || '').trim().toLowerCase();
      return uid && uid !== 'guest' ? uid : '';
    }

function _readLocalLiveTestAttemptsMap() {
      const scope = _getLiveAttemptUserScopeKey();
      if (!scope) return {};
      const parsed = readMemoizedJsonStorage(`${_RP_LIVE_TEST_ATTEMPTS_KEY}::${scope}`, {});
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }

export function recordUserLiveTestAttempt(liveTestObj, recordPayload) {
      if (!liveTestObj || !liveTestObj.id) return;
      const scope = _getLiveAttemptUserScopeKey();
      if (!scope) return;
      try {
        const storageKey = `${_RP_LIVE_TEST_ATTEMPTS_KEY}::${scope}`;
        const map = { ..._readLocalLiveTestAttemptsMap() };
        const ltId = String(liveTestObj.id).trim();
        const cu = portalState.currentUser || {};
        map[ltId] = {
          liveTestId: ltId,
          userId: String(cu.userId || cu.UserID || '').trim().toLowerCase(),
          userEmail: String(cu.email || cu.Email || '').trim().toLowerCase(),
          title: String(liveTestObj.title || recordPayload?.examName || recordPayload?.ExamName || 'Live Test'),
          historyId: String(recordPayload?.historyId || recordPayload?.HistoryID || recordPayload?.ID || recordPayload?.id || ''),
          marksObtained: recordPayload?.marksObtained ?? recordPayload?.MarksObtained ?? 0,
          totalMarks: recordPayload?.totalMarks ?? recordPayload?.TotalMarks ?? 100,
          netSpeed: recordPayload?.netSpeed ?? recordPayload?.NetSpeed ?? 0,
          accuracyPercentage: recordPayload?.accuracyPercentage ?? recordPayload?.AccuracyPercentage ?? 0,
          status: String(recordPayload?.status || recordPayload?.Status || 'SUBMITTED'),
          isCbtExam: (() => {
            const rawFlag = recordPayload?.isCbtExam ?? recordPayload?.IsCbtExam;
            const flagTrue = rawFlag === true || rawFlag === 1 || ['true', 'yes', '1'].includes(String(rawFlag ?? '').trim().toLowerCase());
            return flagTrue || String(liveTestObj.category || '').toLowerCase() === 'cbttest';
          })(),
          submittedAtMs: Date.now()
        };
        localStorage.setItem(storageKey, JSON.stringify(map));
        invalidateMemoizedJsonStorage(storageKey);
      } catch (e) {}
      try {
        const dashStrip = document.getElementById('dashboard-live-tests-strip');
        if (dashStrip) delete dashStrip.dataset.rpRenderSig;
        const tabGrid = document.getElementById('dedicated-livetests-grid');
        if (tabGrid) delete tabGrid.dataset.rpRenderSig;
        renderLiveTestsEverywhere();
      } catch (e) {}
    }

window.recordUserLiveTestAttempt = recordUserLiveTestAttempt;

function _collectLiveTestParticipantsAndUserStatus(lt) {
      if (!lt || !lt.id) return { attempted: false, userRecord: null, userRank: 0, totalParticipants: 0, participants: [] };
      const cu = portalState.currentUser || {};
      const myUid = String(cu.userId || cu.UserID || '').trim().toLowerCase();
      const myEmail = String(cu.email || cu.Email || '').trim().toLowerCase();
      const isCurrentUserRecord = (r) => {
        if (!r || typeof r !== 'object') return false;
        const rUid = String(r.UserID || r.userId || '').trim().toLowerCase();
        const rEmail = String(r.Email || r.email || '').trim().toLowerCase();
        if (myUid && rUid && rUid === myUid) return true;
        if (myEmail && rEmail && rEmail === myEmail) return true;
        return false;
      };

      const rawHist = [
        ...(Array.isArray(portalState.adminData?.history) ? portalState.adminData.history : []),
        ...(Array.isArray(portalState.globalData?.history) ? portalState.globalData.history : []),
        ...(Array.isArray(portalState.globalData?.userHistory) ? portalState.globalData.userHistory : []),
        ...(Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [])
      ];
      const seenIds = new Set();
      const allHist = rawHist.filter(h => {
        if (!h || typeof h !== 'object') return false;
        const hid = String(h.HistoryID || h.historyId || h.ID || h.id || `${h.UserID || h.userId || ''}_${h.Timestamp || h.Date || h.date || ''}_${h.ExamName || h.examName || ''}`);
        if (seenIds.has(hid)) return false;
        seenIds.add(hid);
        return true;
      });

      const sMs = lt.startTime ? new Date(String(lt.startTime).replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2')).getTime() : 0;
      const eMs = lt.endTime ? new Date(String(lt.endTime).replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2')).getTime() : 0;
      const startWinMs = sMs > 0 ? (sMs - 10 * 60000) : 0;
      const endWinMs = eMs > 0 ? (eMs + 180 * 60000) : 0;
      const contestTitleLower = String(lt.title || '').toLowerCase().trim();
      const contestIdStr = String(lt.id || '').trim();
      const contestIdLow = contestIdStr.toLowerCase();

      const rawMatching = allHist.filter(h => {
        const rowLtId = String(h.liveTestId || h.LiveTestID || '').trim();
        let extraLtId = '';
        if (h.ExtraMetaJson && typeof h.ExtraMetaJson === 'string' && h.ExtraMetaJson.includes('{')) {
          try { extraLtId = String(JSON.parse(h.ExtraMetaJson)?.liveTestId || '').trim(); } catch (_e) {}
        }
        const notesLow = String(h.AdditionalNotes || h.additionalNotes || '').toLowerCase();
        if (contestIdStr && (
          rowLtId === contestIdStr ||
          rowLtId.startsWith(`${contestIdStr}__STAGE_`) ||
          extraLtId === contestIdStr ||
          extraLtId.startsWith(`${contestIdStr}__STAGE_`) ||
          notesLow.includes(`livetestid: ${contestIdLow}`)
        )) {
          return true;
        }
        if (!contestTitleLower) return false;
        const ex = String(h.ExamName || h.examName || h.TestTitle || h.PassageTitle || h.passageTitle || '').toLowerCase();
        const pas = String(h.PassageTitle || h.passageTitle || '').toLowerCase();
        if (!ex.includes(contestTitleLower) && !pas.includes(contestTitleLower)) return false;
        if (startWinMs > 0 && endWinMs > 0) {
          const tsNorm = String(h.Timestamp || h.timestamp || h.Date || h.date || '').trim().replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
          const ts = new Date(tsNorm).getTime();
          if (!isNaN(ts) && (ts < startWinMs || ts > endWinMs)) return false;
        }
        return true;
      });

      // Keep ALL attempts per student (if submitted twice or thrice, show every attempt with Attempt #1/#2/#3)
      const allAttemptsPool = [];
      rawMatching.forEach((r, rIdx) => {
        const uidKey = String(r.UserID || r.userId || r.Email || r.email || r.UserName || r.userName || `u_${rIdx}`).trim().toLowerCase();
        const curMarks = parseFloat(r.MarksObtained ?? r.marksObtained ?? 0) || 0;
        const curWpm = parseFloat(r.NetSpeed ?? r.netSpeed ?? r.NetWPM ?? 0) || 0;
        const curAcc = parseFloat(String(r.AccuracyPercentage ?? r.accuracyPercentage ?? r.Accuracy ?? 0).replace('%', '')) || 0;
        const tsMs = new Date(r.Timestamp || r.timestamp || r.Date || r.date || 0).getTime() || rIdx;
        allAttemptsPool.push({
          ...r,
          _uidKey: uidKey,
          _tsMs: tsMs,
          _m: curMarks,
          _w: curWpm,
          _a: curAcc,
          _isMe: isCurrentUserRecord(r)
        });
      });

      // Merge local recorded attempt if not yet present in cloud/memory history
      const localMap = _readLocalLiveTestAttemptsMap();
      const rawLocalAttempt = localMap[String(lt.id).trim()] || null;
      const localAttempt = (rawLocalAttempt && (
        (!rawLocalAttempt.userId && !rawLocalAttempt.userEmail) ||
        (myUid && rawLocalAttempt.userId === myUid) ||
        (myEmail && rawLocalAttempt.userEmail === myEmail)
      )) ? rawLocalAttempt : null;
      const hasMeInPool = allAttemptsPool.some(v => v._isMe);
      if (localAttempt && !hasMeInPool) {
        const myKey = myUid || myEmail || 'me_local';
        allAttemptsPool.push({
          HistoryID: localAttempt.historyId,
          UserID: cu.userId || cu.UserID || myKey,
          UserName: cu.name || cu.Name || 'You',
          ExamName: localAttempt.title || lt.title,
          MarksObtained: localAttempt.marksObtained,
          TotalMarks: localAttempt.totalMarks,
          NetSpeed: localAttempt.netSpeed,
          AccuracyPercentage: localAttempt.accuracyPercentage,
          Status: localAttempt.status,
          isCbtExam: localAttempt.isCbtExam,
          liveTestId: lt.id,
          _uidKey: myKey,
          _tsMs: Date.now(),
          _m: parseFloat(localAttempt.marksObtained || 0) || 0,
          _w: parseFloat(localAttempt.netSpeed || 0) || 0,
          _a: parseFloat(localAttempt.accuracyPercentage || 0) || 0,
          _isMe: true,
          _localOnly: true
        });
      }

      // Assign chronological Attempt #1, #2, #3 per student
      const userAttemptGroups = new Map();
      allAttemptsPool.forEach((rec) => {
        if (!userAttemptGroups.has(rec._uidKey)) userAttemptGroups.set(rec._uidKey, []);
        userAttemptGroups.get(rec._uidKey).push(rec);
      });
      userAttemptGroups.forEach((grp) => {
        grp.sort((a, b) => a._tsMs - b._tsMs);
        grp.forEach((rec, idx) => {
          rec._attemptNumber = idx + 1;
          rec._totalUserAttempts = grp.length;
        });
      });

      const participants = allAttemptsPool.sort((a, b) => {
        if (b._m !== a._m) return b._m - a._m;
        if (b._w !== a._w) return b._w - a._w;
        return b._a - a._a;
      });

      const myAttempts = participants.filter(p => p._isMe);
      const myIdx = participants.findIndex(p => p._isMe);
      const userRecord = myIdx >= 0 ? participants[myIdx] : null;
      return {
        attempted: Boolean(userRecord || localAttempt),
        userRecord,
        userAttempts: myAttempts,
        userAttemptCount: myAttempts.length || (localAttempt ? 1 : 0),
        userRank: myIdx >= 0 ? (myIdx + 1) : 0,
        totalParticipants: participants.length,
        uniqueParticipantsCount: userAttemptGroups.size,
        participants
      };
    }

window.openMyLiveTestScorecard = function(liveTestId, fromAdminPanel = false, attemptIndex = 0) {
      const list = getScheduledLiveTestsList();
      const lt = list.find(x => String(x.id) === String(liveTestId));
      if (!lt) return;
      const isAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      // Strict Live Test Result Lock: Bypass is allowed ONLY when triggered from Admin Panel, NEVER from Live Test tab
      const allowAdminDirectInspect = Boolean(fromAdminPanel && isAdmin);
      const status = _collectLiveTestParticipantsAndUserStatus(lt);
      if (!allowAdminDirectInspect && !status.attempted) {
        openLiveBatchMeritListModal(liveTestId, false);
        return;
      }
      const ann = getLiveTestResultAnnouncementState(lt);
      if (!ann.announced && !allowAdminDirectInspect) {
        showToast(`🔒 Result will be announced on ${ann.publishTimeLabel}.`);
        return;
      }
      const targetAttempt = (Array.isArray(status.userAttempts) && status.userAttempts[attemptIndex])
        ? status.userAttempts[attemptIndex]
        : status.userRecord;
      if (targetAttempt && !targetAttempt._localOnly && typeof window.openTestComparison === 'function') {
        window.openTestComparison(targetAttempt, { fromAdminPanel: allowAdminDirectInspect });
        return;
      }
      openLiveBatchMeritListModal(liveTestId, allowAdminDirectInspect);
    };

function _isLiveTestMaterialHydratedForCard(lt) {
      if (!lt) return true;
      const catLow = normalizeLiveTestCategoryKey(lt.category || lt.type, lt);
      if (catLow === 'combined' && Array.isArray(lt.combinedParts) && lt.combinedParts.length > 0) {
        return lt.combinedParts.every((part) => {
          const pOv = part && part.customOverrides;
          if (pOv && pOv.passageText && String(pOv.passageText).trim()) return true;
          const pMatId = String((part && part.materialId) || '').trim();
          if (!pMatId) return true;
          const pMat = (portalState.materialsData || []).find((m) => m && String(m.ID || m.id || '').trim() === pMatId);
          return Boolean(pMat && isMaterialPayloadHydrated(pMat, part.category || ''));
        });
      }
      if (lt.customOverrides && lt.customOverrides.passageText && String(lt.customOverrides.passageText).trim()) {
        return true;
      }
      const matId = String(lt.materialId || '').trim();
      if (!matId) return true;
      const mat = (portalState.materialsData || []).find((m) => m && String(m.ID || m.id || '').trim() === matId);
      return Boolean(mat && isMaterialPayloadHydrated(mat, catLow));
    }

function _buildLiveTestListStructuralSig(items, nowMs, extraPrefix = '') {
      const loadingFlag = window.isPortalDataLoading ? 1 : 0;
      const matsCount = Array.isArray(portalState.materialsData) ? portalState.materialsData.length : 0;
      return `${extraPrefix}|L=${loadingFlag}|M=${matsCount}|` + (items || []).map(lt => {
        const sMs = new Date(lt.startTime).getTime();
        const eMs = new Date(lt.endTime).getTime();
        const phase = nowMs < sMs ? 'up' : (nowMs < eMs ? 'live' : 'end');
        const ann = getLiveTestResultAnnouncementState(lt);
        const stInfo = _collectLiveTestParticipantsAndUserStatus(lt);
        const matReady = _isLiveTestMaterialHydratedForCard(lt) ? 1 : 0;
        const meta = _resolveLiveTestCardMeta(lt);
        const ovSig = lt.customOverrides ? `${lt.customOverrides.wordFrom || ''}-${lt.customOverrides.wordTo || ''}-${(lt.customOverrides.passageText || '').length}` : '';
        return `${lt.id}:${phase}:${ann.announced ? 1 : 0}:${stInfo.attempted ? 1 : 0}:${stInfo.userRank}/${stInfo.totalParticipants}:${matReady}:${meta.wordCount || 0}:${meta.questionCount || 0}:${meta.evalDuration || 0}:${lt.category}:${lt.title}:${lt.targetBatch}:${lt.evalRuleKey || ''}:${lt.materialId || ''}:${ovSig}`;
      }).join('||');
    }

const _liveTestMaterialPrewarmInFlight = new Set();

function _prewarmUnhydratedLiveTestMaterials(items) {
      if (!Array.isArray(items) || items.length === 0) return;
      if (typeof resolveOrHydrateMaterialRecord !== 'function') return;
      const toHydrate = [];
      items.forEach((lt) => {
        if (!lt) return;
        const catLow = normalizeLiveTestCategoryKey(lt.category || lt.type, lt);
        if (catLow === 'combined' && Array.isArray(lt.combinedParts)) {
          lt.combinedParts.forEach((part) => {
            const pMatId = String((part && part.materialId) || '').trim();
            if (!pMatId || _liveTestMaterialPrewarmInFlight.has(pMatId)) return;
            const pCat = normalizeLiveTestCategoryKey(part.category || 'typingtest') || 'typingtest';
            const existing = (portalState.materialsData || []).find((m) => m && String(m.ID || m.id || '').trim() === pMatId);
            if (!existing || !isMaterialPayloadHydrated(existing, pCat)) {
              toHydrate.push({ matId: pMatId, type: pCat });
            }
          });
        } else if (lt.materialId && !(lt.customOverrides && lt.customOverrides.passageText && String(lt.customOverrides.passageText).trim())) {
          const matId = String(lt.materialId).trim();
          if (!matId || _liveTestMaterialPrewarmInFlight.has(matId)) return;
          const existing = (portalState.materialsData || []).find((m) => m && String(m.ID || m.id || '').trim() === matId);
          if (!existing || !isMaterialPayloadHydrated(existing, catLow)) {
            toHydrate.push({ matId, type: catLow });
          }
        }
      });
      if (toHydrate.length === 0) return;
      toHydrate.slice(0, 6).forEach(({ matId, type }) => {
        _liveTestMaterialPrewarmInFlight.add(matId);
        resolveOrHydrateMaterialRecord(matId, { type, materialId: matId, ignoreEpoch: true, skipSyncWait: true })
          .then((hydrated) => {
            if (hydrated) {
              const tabGrid = document.getElementById('dedicated-livetests-grid');
              if (tabGrid) delete tabGrid.dataset.rpRenderSig;
              const dashStrip = document.getElementById('dashboard-live-tests-strip');
              if (dashStrip) delete dashStrip.dataset.rpRenderSig;
              if (portalState.activeTab === 'livetests') renderDedicatedLiveTestsTab();
              renderLiveTestsEverywhere();
            }
          })
          .catch(() => {})
          .finally(() => {
            setTimeout(() => _liveTestMaterialPrewarmInFlight.delete(matId), 15000);
          });
      });
    }

export function formatLiveTestScheduleWindow(sMs, eMs) {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDt = (ms) => {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return 'TBD';
    const day = d.getDate();
    const mon = MONTHS[d.getMonth()] || '';
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    return `${day} ${mon}, ${time}`;
  };
  return `${fmtDt(sMs)} → ${fmtDt(eMs)}`;
}

export function renderDedicatedLiveTestsTab() {
      const grid = document.getElementById('dedicated-livetests-grid');
      if (!grid) return;
      registerCardBoundaryRetryHandler('livetests', () => {
        const g = document.getElementById('dedicated-livetests-grid');
        if (g) delete g.dataset.rpRenderSig;
        renderDedicatedLiveTestsTab();
      });
      renderSectionBoundary(grid, { kind: 'Live Tests', title: 'Live Tests couldn\u2019t load right now', retryKey: 'livetests' }, () => {
      const rawList = getScheduledLiveTestsList();
      const nowMs = Date.now();
      const isAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      const myBatch = portalState.currentUser && typeof getUserAssignedBatch === 'function'
        ? getUserAssignedBatch(portalState.currentUser.userId || portalState.currentUser.mobile, portalState.currentUser.batch || portalState.currentUser.Batch)
        : 'RP-Trail';

      const myBatchSet = new Set(String(myBatch || 'RP-Trail').split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean));
      const isBatchLockedForUser = (lt) => {
        const uRole = String(portalState.currentUser?.role || '').toLowerCase();
        if (uRole === 'superadmin') return false;
        if (uRole === 'admin') {
          const rawAdminPerms = getEffectiveAdminRawPermissionsString(portalState.currentUser);
          return !canAdminViewMaterialScope(rawAdminPerms, {
            role: 'admin',
            accessLevel: 'user',
            targetBatch: lt.targetBatch || 'ALL'
          }).allowed;
        }
        const tb = String(lt.targetBatch || 'ALL').trim();
        if (!tb || tb.toUpperCase() === 'ALL') return false;
        const targets = tb.split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean);
        return !targets.some(t => t === 'all' || myBatchSet.has(t));
      };
      // Enforce auto-hide disappearAfterMinutes & explicit hidden/archived statuses identically for ALL roles (Superadmin, Admin, Batch Monitor, Students)
      const eligible = rawList.filter(lt => {
        const stLow = String(lt.status || '').trim().toLowerCase();
        if (stLow === 'hidden' || stLow === 'archived' || stLow === 'deleted') return false;
        const eMs = new Date(lt.endTime).getTime();
        const disMins = (lt.disappearAfterMinutes !== undefined && lt.disappearAfterMinutes !== null && Number.isFinite(Number(lt.disappearAfterMinutes)) && Number(lt.disappearAfterMinutes) >= 0) ? Number(lt.disappearAfterMinutes) : 60;
        const disMs = eMs + (disMins * 60000);
        if (!isNaN(disMs) && nowMs >= disMs) return false;
        return true;
      });

      const liveCount = eligible.filter(lt => nowMs >= new Date(lt.startTime).getTime() && nowMs < new Date(lt.endTime).getTime()).length;
      const upcomingCount = eligible.filter(lt => nowMs < new Date(lt.startTime).getTime()).length;
      const endedCount = eligible.filter(lt => nowMs >= new Date(lt.endTime).getTime()).length;

      const setTxt = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== String(v)) el.textContent = String(v); };
      setTxt('lt-count-all', eligible.length);
      setTxt('lt-count-live', liveCount);
      setTxt('lt-count-upcoming', upcomingCount);
      setTxt('lt-count-ended', endedCount);
      setTxt('lt-kpi-live-now', liveCount);
      setTxt('lt-kpi-upcoming', upcomingCount);
      setTxt('lt-kpi-ended', endedCount);
      setTxt('lt-kpi-total', eligible.length);

      const statusFilter = String(window._dedicatedLiveTestsStatusFilter || 'ALL').trim().toUpperCase();
      const catFilter = document.getElementById('livetests-category-filter')?.value || 'ALL';
      const searchQ = (document.getElementById('livetests-search-input')?.value || '').toLowerCase().trim();

      const _sortLiveTestsBySchedule = (items, refNowMs, filterKey = 'ALL') => {
        const listCopy = [...(items || [])];
        const bucketOf = (lt) => {
          const s = new Date(lt.startTime).getTime();
          const e = new Date(lt.endTime).getTime();
          if (refNowMs >= s && refNowMs < e) return 0; // Live Now
          if (refNowMs < s) return 1;                   // Upcoming
          return 2;                                      // Ended
        };
        listCopy.sort((a, b) => {
          const sa = new Date(a.startTime).getTime() || 0;
          const ea = new Date(a.endTime).getTime() || 0;
          const sb = new Date(b.startTime).getTime() || 0;
          const eb = new Date(b.endTime).getTime() || 0;
          if (filterKey === 'UPCOMING') return sa - sb;
          if (filterKey === 'LIVE') return (ea - eb) || (sa - sb);
          if (filterKey === 'ENDED') return (eb - ea) || (sb - sa);
          const ba = bucketOf(a);
          const bb = bucketOf(b);
          if (ba !== bb) return ba - bb;
          if (ba === 0) return (ea - eb) || (sa - sb); // Live: ending soonest first
          if (ba === 1) return sa - sb;                 // Upcoming: starting soonest first
          return (eb - ea) || (sb - sa);                // Ended: most recent first
        });
        return listCopy;
      };

      const filtered = _sortLiveTestsBySchedule(eligible.filter(lt => {
        const sMs = new Date(lt.startTime).getTime();
        const eMs = new Date(lt.endTime).getTime();
        const isLive = nowMs >= sMs && nowMs < eMs;
        const isUp = nowMs < sMs;
        const isEnded = nowMs >= eMs;
        if (statusFilter === 'LIVE' && !isLive) return false;
        if (statusFilter === 'UPCOMING' && !isUp) return false;
        if (statusFilter === 'ENDED' && !isEnded) return false;
        if (catFilter !== 'ALL' && String(lt.category || '').toLowerCase() !== catFilter.toLowerCase()) return false;
        if (searchQ) {
          const meta = _resolveLiveTestCardMeta(lt);
          const hay = `${lt.title || ''} ${lt.category || ''} ${lt.targetBatch || ''} ${meta.evalRuleName || ''}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      }), nowMs, statusFilter);

      const nextSig = _buildLiveTestListStructuralSig(filtered, nowMs, `tab:${statusFilter}:${catFilter}:${searchQ}`);
      if (grid.dataset.rpRenderSig === nextSig) {
        _updateLiveTestCountdownsInPlace(grid, nowMs);
        return;
      }
      grid.dataset.rpRenderSig = nextSig;

      if (filtered.length === 0) {
        grid.innerHTML = window.buildRpEmptyStateHtml(
          'No Live Tests match this filter',
          'Check back soon or switch the status/category filters above to view scheduled Live Audio, Pitman Book, Typing, and CBT contests.',
          'Show All Live Tests',
          "setDedicatedLiveTestsStatusFilter('ALL', document.querySelector('#livetests-status-tabs [data-lt-status=\"ALL\"]'))"
        );
        return;
      }

      grid.innerHTML = filtered.map((lt, ltIdx) => renderCardBoundaryHtml(
        { kind: 'Live Test', id: String(lt?.id || ltIdx), title: String(lt?.title || 'Live Test'), retryKey: 'livetests' },
        () => {
        const sMs = new Date(lt.startTime).getTime();
        const eMs = new Date(lt.endTime).getTime();
        const isLive = nowMs >= sMs && nowMs < eMs;
        const isUp = nowMs < sMs;
        const catLow = normalizeLiveTestCategoryKey(lt.category || lt.type, lt);
        const catMeta = {
          audio: { label: 'Audio Dictation', icon: 'fa-microphone-lines', color: '#4f46e5', bg: 'linear-gradient(135deg,#312e81,#0284c7)' },
          pitman: { label: 'Pitman Book', icon: 'fa-feather-pointed', color: '#0d9488', bg: 'linear-gradient(135deg,#134e4a,#7c3aed)' },
          typingtest: { label: 'Skill Typing', icon: 'fa-keyboard', color: '#059669', bg: 'linear-gradient(135deg,#065f46,#0284c7)' },
          cbttest: { label: 'CBT Mock Exam', icon: 'fa-desktop', color: '#7c3aed', bg: 'linear-gradient(135deg,#4c1d95,#e11d48)' },
          combined: { label: 'Combined Multi-Stage', icon: 'fa-layer-group', color: '#4f46e5', bg: 'linear-gradient(135deg,#1e1b4b,#4f46e5,#0d9488)' }
        }[catLow] || { label: 'Live Test', icon: 'fa-tower-broadcast', color: '#2563eb', bg: 'linear-gradient(135deg,#1e3a8a,#0d9488)' };

        const meta = _resolveLiveTestCardMeta(lt);
        const isMetaStillLoading = isLiveTestCardPassageLoading({
          category: catLow,
          isMaterialReady: meta.isMaterialReady,
          isPortalDataLoading: Boolean(window.isPortalDataLoading),
          wordCount: meta.wordCount,
          strokeCount: meta.strokeCount,
          questionCount: meta.questionCount
        });
        const disabledLoadingLiveBtnHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled aria-disabled="true" data-rp-lt-loading-btn="1" style="opacity:0.76; cursor:not-allowed; background:var(--border); color:var(--text-muted);" title="Loading passage info… Please wait"><i class="fa-solid fa-spinner fa-spin"></i> Loading passage…</button>`;
        const announceState = getLiveTestResultAnnouncementState(lt);
        const attemptStatus = _collectLiveTestParticipantsAndUserStatus(lt);
        const batchLocked = isBatchLockedForUser(lt);
        const safeLockedBatchJs = String(lt.targetBatch || 'Assigned Batch').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
        let statusHtml = '';
        let attemptResultBannerHtml = '';
        let actionHtml = '';

        const isFreeTierNow = (typeof window.isUserFreeTierOnly === 'function') ? window.isUserFreeTierOnly() : false;
        const canPaidReattempt = !batchLocked && isLive && (lt.reattemptScope === 'all' || (Boolean(lt.allowReattempt) && !isFreeTierNow));
        if (batchLocked) {
          statusHtml = isLive
            ? `<span style="color:#dc2626; font-weight:800; font-size:11.5px;"><i class="fa-solid fa-lock"></i> LIVE • Locked</span>`
            : (isUp
              ? `<span style="color:#d97706; font-weight:700; font-size:11.5px;"><i class="fa-solid fa-lock"></i> Upcoming • Locked</span>`
              : `<span style="color:var(--text-muted); font-weight:700; font-size:11.5px;"><i class="fa-solid fa-lock"></i> Ended • Locked</span>`);
          actionHtml = `<button type="button" class="btn btn-secondary btn-sm" style="width:100%; background:var(--border); color:var(--text-muted);" onclick="showToast('🔒 Locked: Assigned to Batch: ${safeLockedBatchJs}')"><i class="fa-solid fa-lock"></i> Locked (Batch: ${escapeHtml(lt.targetBatch || 'Restricted')})</button>`;
        } else if (attemptStatus.attempted) {
          statusHtml = `<span style="color:#059669; font-weight:800; font-size:11.5px;"><i class="fa-solid fa-circle-check"></i> ${canPaidReattempt ? 'Submitted (Reattempt Enabled)' : 'Submitted (1/1 Attempt Used)'}</span>`;
          const ur = attemptStatus.userRecord || {};
          const reattemptBtnHtml = canPaidReattempt
            ? (isMetaStillLoading
              ? disabledLoadingLiveBtnHtml
              : `<button type="button" class="btn btn-danger btn-sm" onclick="launchScheduledLiveTest('${lt.id}')"><i class="fa-solid fa-rotate-right"></i> Reattempt Live Test</button>`)
            : '';
          if (announceState.announced) {
            const myAcc = Number(ur._a ?? ur.AccuracyPercentage ?? ur.accuracyPercentage ?? 0).toFixed(1);
            const myWpm = Number(ur._w ?? ur.NetSpeed ?? ur.netSpeed ?? 0).toFixed(1);
            const myMarks = ur.MarksObtained ?? ur.marksObtained ?? ur._marks ?? '-';
            const myTotMarks = ur.TotalMarks ?? ur.totalMarks ?? meta.totalMarks ?? '-';
            const rankBadgeText = attemptStatus.userRank > 0
              ? `Live Rank #${attemptStatus.userRank} of ${attemptStatus.totalParticipants}`
              : 'Evaluated';
            const metricLine = catLow === 'cbttest'
              ? `Marks: <strong style="color:var(--secondary);">${escapeHtml(String(myMarks))} / ${escapeHtml(String(myTotMarks))}</strong>`
              : `Net: <strong style="color:var(--secondary);">${escapeHtml(myWpm)} WPM</strong> · Accuracy: <strong style="color:var(--secondary);">${escapeHtml(myAcc)}%</strong>`;
            attemptResultBannerHtml = `
              <div style="margin-top:8px; padding:8px 10px; border-radius:9px; background:rgba(5,150,105,0.09); border:1px solid rgba(5,150,105,0.3); font-size:11.5px; color:var(--secondary); display:flex; flex-direction:column; gap:3px;">
                <div class="mono-num" style="font-weight:800; color:#059669;"><i class="fa-solid fa-trophy"></i> ${escapeHtml(rankBadgeText)}</div>
                <div class="mono-num" style="font-weight:700; color:var(--text-muted);">${metricLine}</div>
              </div>
            `;
            actionHtml = `
              ${reattemptBtnHtml}
              <button type="button" class="btn btn-primary btn-sm" style="background:#059669; border-color:#059669;" onclick="openLiveBatchMeritListModal('${lt.id}')"><i class="fa-solid fa-ranking-star"></i> View Live Result &amp; Rank</button>
              ${ur && !ur._localOnly ? `<button type="button" class="btn btn-secondary btn-sm" onclick="openMyLiveTestScorecard('${lt.id}')"><i class="fa-solid fa-file-lines"></i> Scorecard</button>` : ''}
            `;
          } else {
            attemptResultBannerHtml = `
              <div style="margin-top:8px; padding:8px 10px; border-radius:9px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.35); font-size:11.5px; color:#b45309; font-weight:700;">
                <i class="fa-solid fa-calendar-check"></i> Result Announces On: <strong>${escapeHtml(announceState.publishTimeLabel)}</strong>
              </div>
            `;
            actionHtml = `${reattemptBtnHtml}<button type="button" class="btn btn-secondary btn-sm" onclick="openLiveBatchMeritListModal('${lt.id}')"><i class="fa-solid fa-clock"></i> Result on ${escapeHtml(announceState.publishTimeLabel)}</button>`;
          }
        } else if (isLive) {
          statusHtml = `<span class="mono-num" style="color:#dc2626; font-weight:800; font-size:11.5px; display:inline-flex; align-items:center; gap:4px;"><i class="fa-solid fa-circle" style="font-size:8px;"></i>LIVE NOW</span>`;
          actionHtml = isMetaStillLoading
            ? disabledLoadingLiveBtnHtml
            : `
            <button type="button" class="btn btn-danger btn-sm" onclick="launchScheduledLiveTest('${lt.id}')"><i class="fa-solid fa-bolt"></i> Start Live Test</button>
          `;
        } else if (isUp) {
          const secsUntil = Math.max(1, Math.floor((sMs - nowMs) / 1000));
          const untilLabel = formatLiveTestCountdown(secsUntil);
          statusHtml = `<span class="mono-num" style="color:#d97706; font-weight:700; font-size:11.5px;" data-lt-countdown="${escapeHtml(lt.id)}" data-lt-mode="upcoming" data-lt-target-ms="${sMs}" data-lt-prefix="⏳ Starts in " data-lt-suffix="">⏳ Starts in ${untilLabel}</span>`;
          actionHtml = `<button type="button" class="btn btn-primary btn-sm" style="background:#d97706; border-color:#d97706;" onclick="openLiveBatchContestLobby('${lt.id}')"><i class="fa-solid fa-hourglass-start"></i> Enter Countdown Lobby</button>`;
        } else {
          statusHtml = `<span style="color:var(--text-muted); font-weight:700; font-size:11.5px;">🛑 Window Closed</span>`;
          actionHtml = `<span style="font-size:11.5px; font-weight:700; color:var(--text-muted); display:inline-flex; align-items:center; gap:5px;"><i class="fa-solid fa-lock"></i> Attempt required to view Live Ranks</span>`;
        }

        const batchText = (!lt.targetBatch || lt.targetBatch === 'ALL') ? 'All-India Open' : `Batch: ${lt.targetBatch}`;
        const durationBadgeTitle = (meta.readingDuration > 0 && meta.writingDuration > 0)
          ? ` title="${escapeHtml(`${meta.readingDuration}m Reading + ${meta.writingDuration}m Transcription`)}"`
          : '';
        const durationChipHtml = meta.evalDuration > 0
          ? `<span class="mono-num"${durationBadgeTitle} style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(5,150,105,0.1); color:#059669; font-size:11px; font-weight:800;"><i class="fa-solid fa-hourglass-half"></i> Exam Duration: ${escapeHtml(formatLiveExamDurationText(meta.evalDuration))}</span>`
          : '';
        const metricsHtml = catLow === 'cbttest'
          ? `
            ${durationChipHtml}
            <span class="mono-num" style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(124,58,237,0.1); color:#7c3aed; font-size:11px; font-weight:800;"><i class="fa-solid fa-list-ol"></i> ${meta.questionCount > 0 ? `${meta.questionCount} Questions` : (isMetaStillLoading ? 'Syncing Questions…' : 'CBT MCQ Set')}</span>
            <span class="mono-num" style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(2,132,199,0.1); color:#0284c7; font-size:11px; font-weight:800;"><i class="fa-solid fa-award"></i> ${meta.totalMarks} Marks</span>
          `
          : (catLow === 'combined'
            ? `
              ${durationChipHtml}
              ${meta.wordCount > 0 ? `<span class="mono-num" style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(37,99,235,0.1); color:#2563eb; font-size:11px; font-weight:800;"><i class="fa-solid fa-file-word"></i> ${meta.wordCount.toLocaleString()} Words</span>` : ''}
              ${meta.questionCount > 0 ? `<span class="mono-num" style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(124,58,237,0.1); color:#7c3aed; font-size:11px; font-weight:800;"><i class="fa-solid fa-list-ol"></i> ${meta.questionCount} Qs</span>` : ''}
              ${(meta.wordCount === 0 && meta.questionCount === 0 && isMetaStillLoading) ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(37,99,235,0.08); color:var(--text-muted); font-size:10.5px; font-weight:700;"><i class="fa-solid fa-spinner fa-spin"></i> Loading details…</span>` : ''}
              <span style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(15,118,110,0.1); color:#0f766e; font-size:10.5px; font-weight:800;"><i class="fa-solid ${meta.timingMode === 'strict_lock' ? 'fa-lock' : 'fa-lock-open'}"></i> ${escapeHtml(meta.timingModeLabel)}</span>
            `
            : (meta.wordCount > 0 || meta.strokeCount > 0
              ? `
                ${durationChipHtml}
                <span class="mono-num" style="display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:7px; background:rgba(37,99,235,0.1); color:#2563eb; font-size:11px; font-weight:800;"><i class="fa-solid fa-file-word"></i> ${meta.wordCount.toLocaleString()} Words · ${meta.strokeCount.toLocaleString()} Strokes</span>
              `
              : `
                ${durationChipHtml}
                ${isMetaStillLoading ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(37,99,235,0.08); color:var(--text-muted); font-size:10.5px; font-weight:700;"><i class="fa-solid fa-spinner fa-spin"></i> Loading passage info…</span>` : ''}
              `));

        const combinedStagesDetailHtml = (catLow === 'combined' && Array.isArray(meta.combinedStagesMeta) && meta.combinedStagesMeta.length > 0)
          ? `<div style="display:flex; flex-direction:column; gap:5px; margin:8px 0; padding:8px 10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
              <div style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.03em;">Included Sections (${meta.combinedStagesMeta.length})</div>
              ${meta.combinedStagesMeta.map((st, idx) => `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:11.5px; flex-wrap:wrap;">
                  <span style="font-weight:700; color:var(--secondary);"><strong style="color:${st.color};">S${idx + 1}:</strong> ${escapeHtml(st.label)}</span>
                  <span class="mono-num" style="font-size:10.5px; font-weight:700; color:#4f46e5;">${escapeHtml(st.ruleName)}${st.durationMins > 0 ? ` · ${formatLiveExamDurationCompact(st.durationMins)}` : ''}${st.category === 'cbttest' ? (st.questionCount > 0 ? ` · ${st.questionCount}Q` : '') : (st.wordCount > 0 ? ` · ${st.wordCount}W` : '')}</span>
                </div>
              `).join('')}
            </div>`
          : '';

        const ruleNorm = String(meta.evalRuleName || '').trim().toLowerCase();
        const batchNorm = String(lt.targetBatch || '').trim().toLowerCase();
        const showEvalRuleChip = Boolean(
          meta.evalRuleName &&
          ruleNorm !== 'standard' &&
          ruleNorm !== 'general' &&
          ruleNorm !== 'no rule linked' &&
          (!batchNorm || ruleNorm !== batchNorm)
        );
        const logoPlateStyle = meta.isDefaultLogo
          ? 'width:auto; height:52px; max-width:78%; object-fit:contain; display:block; background:rgba(255,255,255,0.95); padding:5px 11px; border-radius:10px; box-shadow:0 4px 14px rgba(15,23,42,0.24);'
          : 'width:100%; height:100%; object-fit:contain; display:block; border-radius:7px;';
        const scheduleWindowText = formatLiveTestScheduleWindow(sMs, eMs);

        return `
          <div class="rp-lt-card" style="background:var(--surface); border:1px solid ${batchLocked ? 'var(--border)' : (attemptStatus.attempted ? 'rgba(5,150,105,0.45)' : (isLive ? 'rgba(220,38,38,0.45)' : 'var(--border)'))}; border-top:3px solid ${batchLocked ? '#64748b' : (attemptStatus.attempted ? '#059669' : (isLive ? '#dc2626' : catMeta.color))}; border-radius:14px; overflow:hidden; display:flex; flex-direction:column; justify-content:space-between; box-shadow:var(--shadow-sm); min-width:0;">
            <div style="min-width:0;">
              <div class="rp-live-thumb-box" style="position:relative; height:98px; width:100%; background:${catMeta.bg}; overflow:hidden; border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:center; padding:26px 8px 6px; box-sizing:border-box; ${batchLocked ? 'cursor:pointer;' : ''}" ${batchLocked ? `onclick="showToast('🔒 Locked: Assigned to Batch: ${safeLockedBatchJs}')"` : ''}>
                <img class="rp-lt-card-thumb" src="${escapeHtml(meta.thumbUrl)}" alt="${escapeHtml(lt.title)}" referrerpolicy="no-referrer" style="${logoPlateStyle} ${batchLocked ? 'filter:blur(5px); opacity:0.65;' : ''}" onerror="this.onerror=null; this.src='./logo.png'; this.style.objectFit='contain'; this.style.background='rgba(255,255,255,0.95)'; this.style.padding='5px 11px'; this.style.borderRadius='10px'; this.style.width='auto'; this.style.height='52px';">
                ${batchLocked ? `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:26px 8px 6px; background:rgba(15,23,42,0.44);"><span style="color:#fff; font-weight:800; font-size:10px; line-height:1.25; text-align:center; max-width:100%; background:rgba(220,38,38,0.92); padding:4px 8px; border-radius:6px;"><i class="fa-solid fa-lock"></i> Batch: ${escapeHtml(lt.targetBatch || 'Locked')}</span></div>` : ''}
                <span class="rp-live-cat-pill" style="position:absolute; top:6px; left:6px; max-width:calc(100% - 12px); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; background:rgba(15,23,42,0.84); color:#fff; font-size:9.5px; font-weight:800; padding:2px 7px; border-radius:6px; backdrop-filter:blur(4px); z-index:2;"><i class="fa-solid ${catMeta.icon}"></i> ${catMeta.label}</span>
              </div>
              <div class="rp-lt-card-body" style="padding:11px 12px 9px; min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:6px; flex-wrap:wrap;">
                  ${statusHtml}
                  <span style="font-size:11px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-users"></i> ${escapeHtml(batchText)}</span>
                </div>
                <h3 style="margin:0 0 8px; font-size:14.5px; font-weight:800; color:var(--secondary); line-height:1.35;">${escapeHtml(lt.title)}</h3>
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                  ${showEvalRuleChip ? `<span style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:7px; background:rgba(79,70,229,0.1); color:#4f46e5; font-size:11px; font-weight:800;"><i class="fa-solid fa-gavel"></i> Exam: ${escapeHtml(meta.evalRuleName)}</span>` : ''}
                  ${metricsHtml}
                </div>
                ${combinedStagesDetailHtml}
                <div style="font-size:11.5px; color:var(--text-muted); display:flex; align-items:center; gap:6px;">
                  <i class="fa-regular fa-calendar-days"></i> <span>Live Window: ${escapeHtml(scheduleWindowText)}</span>
                </div>
                ${attemptResultBannerHtml}
              </div>
            </div>
            <div class="rp-lt-card-actions" style="display:flex; gap:8px; flex-wrap:wrap; padding:10px 14px; border-top:1px solid var(--border); background:var(--background);">${actionHtml}</div>
          </div>
        `;
      })).join('');
      _prewarmUnhydratedLiveTestMaterials(filtered);
      });
    }

export function renderLiveTestsEverywhere() {
      const rawList = getScheduledLiveTestsList();
      if (rawList.length === 0 && !window._rpLiveTestSecondTicker && portalState.activeTab !== 'livetests') {
        ['stat-total-live-tests', 'stat-upcoming-live-tests', 'stat-live-now-tests'].forEach((id) => {
          const el = document.getElementById(id);
          if (el && el.textContent !== '0') el.textContent = '0';
        });
        const dashStripEl = document.getElementById('dashboard-live-tests-strip');
        if (dashStripEl && (dashStripEl.style.display !== 'none' || dashStripEl.innerHTML !== '')) {
          dashStripEl.dataset.rpRenderSig = 'EMPTY';
          dashStripEl.innerHTML = '';
          dashStripEl.style.display = 'none';
        }
        const floatToast = document.getElementById('global-live-test-reminder-toast');
        if (floatToast && floatToast.style.display !== 'none') {
          floatToast.style.display = 'none';
          floatToast.innerHTML = '';
          floatToast.dataset.rpRenderSig = 'EMPTY';
        }
        return;
      }
      const nowMs = Date.now();
      const isAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      const myBatch = portalState.currentUser && typeof getUserAssignedBatch === 'function'
        ? getUserAssignedBatch(portalState.currentUser.userId || portalState.currentUser.mobile, portalState.currentUser.batch || portalState.currentUser.Batch)
        : 'RP-Trail';

      const myBatchSet = new Set(String(myBatch || 'RP-Trail').split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean));
      const isBatchLockedDash = (lt) => {
        const uRole = String(portalState.currentUser?.role || '').toLowerCase();
        if (uRole === 'superadmin') return false;
        if (uRole === 'admin') {
          const rawAdminPerms = getEffectiveAdminRawPermissionsString(portalState.currentUser);
          return !canAdminViewMaterialScope(rawAdminPerms, {
            role: 'admin',
            accessLevel: 'user',
            targetBatch: lt.targetBatch || 'ALL'
          }).allowed;
        }
        const tb = String(lt.targetBatch || 'ALL').trim();
        if (!tb || tb.toUpperCase() === 'ALL') return false;
        const targets = tb.split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean);
        return !targets.some(t => t === 'all' || myBatchSet.has(t));
      };
      // Apply auto-hide strictly (supports 0 mins = immediate hide on end) & explicit hidden statuses for all roles
      const list = rawList.filter(lt => {
        const stLow = String(lt.status || '').trim().toLowerCase();
        if (stLow === 'hidden' || stLow === 'archived' || stLow === 'deleted') return false;
        const eMs = new Date(lt.endTime).getTime();
        const disMins = (lt.disappearAfterMinutes !== undefined && lt.disappearAfterMinutes !== null && Number.isFinite(Number(lt.disappearAfterMinutes)) && Number(lt.disappearAfterMinutes) >= 0) ? Number(lt.disappearAfterMinutes) : 60;
        const disMs = eMs + (disMins * 60000);
        if (!isNaN(disMs) && nowMs >= disMs) return false;
        return true;
      });

      // Sort priority: Live Now (ending soonest) -> Upcoming (starting soonest) -> Recently Ended (latest first)
      const liveNowItems = list
        .filter(lt => {
          const s = new Date(lt.startTime).getTime();
          const e = new Date(lt.endTime).getTime();
          return nowMs >= s && nowMs < e;
        })
        .sort((a, b) => (new Date(a.endTime).getTime() - new Date(b.endTime).getTime()) || (new Date(a.startTime).getTime() - new Date(b.startTime).getTime()));

      const upcomingItems = list
        .filter(lt => nowMs < new Date(lt.startTime).getTime())
        .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());

      const recentEndedItems = list
        .filter(lt => nowMs >= new Date(lt.endTime).getTime())
        .sort((a, b) => new Date(b.endTime).getTime() - new Date(a.endTime).getTime());

      const sortedFullList = [...liveNowItems, ...upcomingItems, ...recentEndedItems];

      const dashTotalLtEl = document.getElementById('stat-total-live-tests');
      if (dashTotalLtEl && dashTotalLtEl.textContent !== String(list.length)) {
        dashTotalLtEl.textContent = String(list.length);
      }
      const dashUpcomingLtEl = document.getElementById('stat-upcoming-live-tests');
      if (dashUpcomingLtEl && dashUpcomingLtEl.textContent !== String(upcomingItems.length)) {
        dashUpcomingLtEl.textContent = String(upcomingItems.length);
      }
      const dashLiveNowLtEl = document.getElementById('stat-live-now-tests');
      if (dashLiveNowLtEl && dashLiveNowLtEl.textContent !== String(liveNowItems.length)) {
        dashLiveNowLtEl.textContent = String(liveNowItems.length);
      }

      // Dashboard keeps Live Test cards hidden so the home screen stays uncluttered; full Live Contests live in the dedicated Live Tests tab.
      const dashStripEl = document.getElementById('dashboard-live-tests-strip');
      if (dashStripEl) {
        if (dashStripEl.dataset.rpRenderSig !== 'EMPTY' || dashStripEl.innerHTML !== '') {
          dashStripEl.dataset.rpRenderSig = 'EMPTY';
          dashStripEl.innerHTML = '';
        }
        dashStripEl.style.display = 'none';
      }

      if (portalState.activeTab === 'livetests') {
        renderDedicatedLiveTestsTab();
      }

      try {
        checkAndRenderLiveTestAutoReminders(list);
      } catch (remErr) {}

      // Auto-trigger idempotent server-side rank list publication (Batch Telegram + Superadmin Email) when a Live Test ends
      try {
        if (portalState.currentUser && portalState.currentUser.userId && portalState.currentUser.userId !== 'GUEST') {
          rawList.forEach((lt) => {
            if (!lt || !lt.id) return;
            const eMs = new Date(lt.endTime).getTime();
            if (isNaN(eMs) || nowMs < eMs || (nowMs - eMs) > 6 * 3600000) return;
            const pingKey = `rp_lt_rank_pub_ping_${lt.id}`;
            if (sessionStorage.getItem(pingKey) === '1') return;
            sessionStorage.setItem(pingKey, '1');
            apiCall('publishLiveTestRankList', { liveTestId: String(lt.id), force: false }, true).catch(() => {});
          });
        }
      } catch (_pubErr) {}

      // Keep Live Test countdown timers ticking every 1 second IN PLACE (zero DOM rebuild / zero blink)
      const hasTickingTest = list.some(lt => {
        const eMs = new Date(lt.endTime).getTime();
        return !isNaN(eMs) && nowMs < eMs;
      });
      if (hasTickingTest && !window._rpLiveTestSecondTicker) {
        let _ltTickCounter = 0;
        window._rpLiveTestSecondTicker = setInterval(() => {
          const floatToast = document.getElementById('global-live-test-reminder-toast');
          if (!portalState.currentUser) {
            if (floatToast && floatToast.dataset.rpRenderSig !== 'EMPTY') {
              floatToast.dataset.rpRenderSig = 'EMPTY';
              floatToast.style.display = 'none';
              floatToast.innerHTML = '';
            }
            return;
          }
          if (document.hidden) return;
          const modal = document.getElementById('active-test-modal');
          const lobbyModal = document.getElementById('live-batch-contest-lobby-modal');
          const isModalBlocking =
            (modal && modal.style.display === 'flex') ||
            (lobbyModal && lobbyModal.style.display === 'flex') ||
            document.body.classList.contains('immersive-fullscreen-lock') ||
            document.body.classList.contains('cbt-exam-fullscreen-lock') ||
            document.body.classList.contains('rp-media-viewer-open') ||
            document.body.classList.contains('rp-learning-practice-active');
          if (isModalBlocking) {
            if (floatToast && floatToast.style.display !== 'none') {
              floatToast.style.display = 'none';
            }
            return;
          }
          _ltTickCounter++;
          const tickNow = Date.now();
          if (portalState.activeTab === 'livetests') {
            const activeRoot = document.getElementById('dedicated-livetests-grid');
            const tickRes = _updateLiveTestCountdownsInPlace(activeRoot, tickNow);
            if (tickRes.phaseChanged || tickRes.count === 0 || (_ltTickCounter % 15 === 0)) {
              renderLiveTestsEverywhere();
            }
          } else if (_ltTickCounter % 5 === 0) {
            if (portalState.activeTab === 'dashboard') {
              try { renderLiveTestsEverywhere(); } catch (e) {}
            } else {
              try { checkAndRenderLiveTestAutoReminders(); } catch (e) {}
            }
          }
        }, 1000);
      } else if (!hasTickingTest && window._rpLiveTestSecondTicker) {
        clearInterval(window._rpLiveTestSecondTicker);
        window._rpLiveTestSecondTicker = null;
      }
    }

const _RP_DISMISSED_REMINDER_SESSION_KEY = 'rp_dismissed_live_reminders_v1';
const _RP_TRIGGERED_REMINDER_LOCAL_KEY = 'rp_triggered_live_reminders_v1';
const _RP_SERVER_DISPATCHED_REMINDERS = new Set();

function _readJsonSetSafe(storage, key) {
  try {
    const raw = storage ? storage.getItem(key) : '';
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function _writeJsonSetSafe(storage, key, setObj, maxItems = 80) {
  try {
    if (!storage) return;
    const arr = Array.from(setObj).slice(-maxItems);
    storage.setItem(key, JSON.stringify(arr));
  } catch (e) {}
}

export function playLiveTestReminderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.26);
    });
    setTimeout(() => { try { ctx.close(); } catch (e) {} }, 900);
  } catch (e) {}
}

export function dismissLiveTestReminder(liveTestId, phase = 'upcoming') {
  const cleanId = String(liveTestId || '').trim();
  if (!cleanId) return;
  const dismissed = _readJsonSetSafe(window.sessionStorage, _RP_DISMISSED_REMINDER_SESSION_KEY);
  dismissed.add(`${cleanId}::${phase}`);
  _writeJsonSetSafe(window.sessionStorage, _RP_DISMISSED_REMINDER_SESSION_KEY, dismissed);
  try { checkAndRenderLiveTestAutoReminders(); } catch (e) {}
}

export function checkAndRenderLiveTestAutoReminders(preFilteredList = null) {
  const dashBanner = document.getElementById('dashboard-live-test-reminder-banner');
  const floatToast = document.getElementById('global-live-test-reminder-toast');
  if (
    !portalState.currentUser ||
    document.body.classList.contains('immersive-fullscreen-lock') ||
    document.body.classList.contains('cbt-exam-fullscreen-lock') ||
    document.body.classList.contains('rp-media-viewer-open') ||
    document.body.classList.contains('rp-learning-practice-active')
  ) {
    if (dashBanner && !portalState.currentUser) { dashBanner.style.display = 'none'; dashBanner.innerHTML = ''; }
    if (floatToast) { floatToast.style.display = 'none'; }
    return;
  }

  const nowMs = Date.now();
  const isAdmin = ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
  const uid = String(portalState.currentUser.userId || portalState.currentUser.email || '').trim();
  const sessionToken = String(portalState.currentUser.sessionToken || '').trim();

  const sourcePool = Array.isArray(preFilteredList) ? preFilteredList : getScheduledLiveTestsList();
  const myBatch = typeof getUserAssignedBatch === 'function'
    ? getUserAssignedBatch(portalState.currentUser.userId || portalState.currentUser.mobile, portalState.currentUser.batch || portalState.currentUser.Batch)
    : 'RP-Trail';
  const myBatchSet = new Set(String(myBatch || 'RP-Trail').split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean));
  const eligible = sourcePool.filter(lt => {
    if (!lt || !lt.startTime || !lt.endTime) return false;
    const eMs = new Date(lt.endTime).getTime();
    if (isNaN(eMs) || nowMs >= eMs) return false;
    if (isAdmin) return true;
    const tb = String(lt.targetBatch || 'ALL').trim();
    if (!tb || tb.toUpperCase() === 'ALL') return true;
    const targets = tb.split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean);
    return targets.some(t => t === 'all' || myBatchSet.has(t));
  });

  const dismissedSet = _readJsonSetSafe(window.sessionStorage, _RP_DISMISSED_REMINDER_SESSION_KEY);
  const triggeredSet = _readJsonSetSafe(window.localStorage, _RP_TRIGGERED_REMINDER_LOCAL_KEY);

  const urgentAlerts = [];
  for (let i = 0; i < eligible.length; i++) {
    const lt = eligible[i];
    if (!lt || !lt.id || !lt.startTime || !lt.endTime) continue;
    // Do not show "Start Exam Now" reminder if user already submitted this Live Test
    if (_collectLiveTestParticipantsAndUserStatus(lt).attempted) continue;
    const remMins = lt.autoReminderMinutes !== undefined && lt.autoReminderMinutes !== null
      ? Number(lt.autoReminderMinutes)
      : 15;
    if (!Number.isFinite(remMins) || remMins <= 0) continue;

    const sMs = new Date(lt.startTime).getTime();
    const eMs = new Date(lt.endTime).getTime();
    if (isNaN(sMs) || isNaN(eMs) || nowMs >= eMs) continue;

    const msUntilStart = sMs - nowMs;
    const isWithinUpcomingWindow = msUntilStart > 0 && msUntilStart <= remMins * 60000;
    const isJustStartedLive = msUntilStart <= 0 && (nowMs - sMs) <= 5 * 60000;
    if (!isWithinUpcomingWindow && !isJustStartedLive) continue;

    const phase = isJustStartedLive ? 'live_now' : 'upcoming';
    const dismissKey = `${lt.id}::${phase}`;
    const triggerKey = `${uid.toLowerCase()}::${lt.id}::${phase}`;

    // Fire one-time alert toast + audio chime + optional browser Notification + backend dispatch
    if (!triggeredSet.has(triggerKey)) {
      triggeredSet.add(triggerKey);
      _writeJsonSetSafe(window.localStorage, _RP_TRIGGERED_REMINDER_LOCAL_KEY, triggeredSet);
      playLiveTestReminderChime();
      const minsLeftLabel = Math.max(1, Math.ceil(msUntilStart / 60000));
      if (phase === 'live_now') {
        showToast(`🔴 Live Test Started: "${lt.title}" — Join Now!`);
      } else {
        showToast(`⏰ Live Test Reminder: "${lt.title}" starts in ${minsLeftLabel} min!`);
      }
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(phase === 'live_now' ? 'Live Test Started Now!' : 'Upcoming Live Test Reminder', {
            body: phase === 'live_now'
              ? `${lt.title} is LIVE now. Open RP Skill Portal to begin.`
              : `${lt.title} starts in ${minsLeftLabel} minute(s). Enter the Countdown Lobby.`,
            icon: './logo.png'
          });
        }
      } catch (notifErr) {}

      // Sync reminder dispatch cleanly with backend (works on both Node proxy and static GitHub Pages + Google Apps Script)
      const serverKey = `${lt.id}::${phase}::${remMins}m`;
      if (!_RP_SERVER_DISPATCHED_REMINDERS.has(serverKey) && (phase === 'upcoming' || phase === 'live_now')) {
        const startLabel = new Date(sMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
        if (!window._rpGasProxyUnavailable && typeof window.isKnownStaticHost === 'function' && !window.isKnownStaticHost()) {
          _RP_SERVER_DISPATCHED_REMINDERS.add(serverKey);
          fetch('/api/live-test-reminders', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(uid ? { 'x-rp-user-id': uid } : {}),
              ...(sessionToken ? { 'x-rp-session-token': sessionToken } : {})
            },
            body: JSON.stringify({
              liveTestId: lt.id,
              title: lt.title,
              category: lt.category,
              targetBatch: lt.targetBatch || 'ALL',
              minutesBefore: remMins,
              statusMode: phase,
              startTime: startLabel,
              authUserId: uid,
              authSessionToken: sessionToken,
              dispatchTelegram: isAdmin
            })
          }).catch(() => {});
        } else if (isAdmin && typeof apiCall === 'function') {
          _RP_SERVER_DISPATCHED_REMINDERS.add(serverKey);
          apiCall('dispatchLiveTestAutoReminder', {
            liveTestId: lt.id,
            title: lt.title,
            category: lt.category,
            targetBatch: lt.targetBatch || 'ALL',
            minutesBefore: remMins,
            statusMode: phase,
            startTime: startLabel,
            deliveryChannel: 'both'
          }, true).catch(() => {});
        }
      }
    }

    if (!dismissedSet.has(dismissKey)) {
      urgentAlerts.push({
        lt,
        phase,
        sMs,
        eMs,
        remMins,
        secsUntilStart: Math.max(0, Math.floor(msUntilStart / 1000)),
        secsLeftInExam: Math.max(0, Math.floor((eMs - nowMs) / 1000))
      });
    }
  }

  if (urgentAlerts.length === 0) {
    if (dashBanner && dashBanner.dataset.rpRenderSig !== 'EMPTY') {
      dashBanner.dataset.rpRenderSig = 'EMPTY';
      dashBanner.style.display = 'none';
      dashBanner.innerHTML = '';
    }
    if (floatToast && floatToast.dataset.rpRenderSig !== 'EMPTY') {
      floatToast.dataset.rpRenderSig = 'EMPTY';
      floatToast.style.display = 'none';
      floatToast.innerHTML = '';
    }
    return;
  }

  urgentAlerts.sort((a, b) => {
    if (a.phase !== b.phase) return a.phase === 'live_now' ? -1 : 1;
    return a.sMs - b.sMs;
  });

  const buildAlertCardHtml = (alertObj, compact = false) => {
    const { lt, phase, sMs, eMs, secsUntilStart, secsLeftInExam } = alertObj;
    const isLive = phase === 'live_now';
    const safeId = escapeHtml(lt.id).replace(/'/g, "\\'");
    const safeTitle = escapeHtml(lt.title || 'Live Test');
    const safeCat = escapeHtml((lt.category === 'pitman' ? 'PITMAN' : (lt.category || 'LIVE TEST')).toUpperCase());
    const meta = typeof _resolveLiveTestCardMeta === 'function' ? _resolveLiveTestCardMeta(lt) : { evalRuleName: '', isMaterialReady: true };
    const safeRule = meta && meta.evalRuleName ? escapeHtml(meta.evalRuleName) : '';
    const isReminderMetaLoading = isLiveTestCardPassageLoading({
      category: normalizeLiveTestCategoryKey(lt.category || lt.type, lt),
      isMaterialReady: meta ? meta.isMaterialReady : true,
      isPortalDataLoading: Boolean(window.isPortalDataLoading),
      wordCount: meta?.wordCount,
      strokeCount: meta?.strokeCount,
      questionCount: meta?.questionCount
    });
    const countdownText = isLive
      ? `LIVE NOW`
      : `Starts in ${formatLiveTestCountdown(secsUntilStart)}`;
    const startClock = new Date(sMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const primaryBtn = isLive
      ? (isReminderMetaLoading
        ? `<button type="button" class="btn btn-secondary btn-sm rp-reminder-cta-btn" disabled aria-disabled="true" data-rp-lt-loading-btn="1" style="opacity:0.76; cursor:not-allowed;" title="Loading passage info… Please wait"><i class="fa-solid fa-spinner fa-spin"></i> Loading passage…</button>`
        : `<button type="button" class="btn btn-danger btn-sm rp-reminder-cta-btn" onclick="launchScheduledLiveTest('${safeId}')"><i class="fa-solid fa-bolt"></i> Start Exam Now</button>`)
      : `<button type="button" class="btn btn-primary btn-sm rp-reminder-cta-btn" onclick="openLiveBatchContestLobby('${safeId}')"><i class="fa-solid fa-hourglass-start"></i> Enter Countdown Lobby</button>`;

    return `
      <div class="rp-live-reminder-card ${isLive ? 'is-live-now' : 'is-upcoming'} ${compact ? 'is-compact' : ''}">
        <div class="rp-live-reminder-left">
          <span class="rp-live-reminder-bell" aria-hidden="true">
            <i class="fa-solid ${isLive ? 'fa-tower-broadcast' : 'fa-bell'}"></i>
          </span>
          <div class="rp-live-reminder-copy">
            <div class="rp-live-reminder-eyebrow">
              <span class="rp-live-reminder-status-tag">${isLive ? 'LIVE EXAM STARTED' : 'AUTO-REMINDER ALERT'}</span>
              <span class="rp-live-reminder-cat-tag">${safeCat}</span>
              ${isLive
                ? `<span class="rp-live-reminder-timer mono-num">${countdownText}</span>`
                : `<span class="rp-live-reminder-timer mono-num" data-lt-countdown="${escapeHtml(lt.id)}" data-lt-mode="upcoming" data-lt-target-ms="${sMs}" data-lt-prefix="Starts in " data-lt-suffix="">${countdownText}</span>`}
            </div>
            <div class="rp-live-reminder-title">${safeTitle}</div>
            <div class="rp-live-reminder-meta">
              ${safeRule ? `<span><i class="fa-solid fa-scale-balanced"></i> ${safeRule}</span><span>&middot;</span>` : ''}
              ${meta && meta.evalDuration > 0 ? `<span class="mono-num"><i class="fa-solid fa-hourglass-half"></i> Exam Duration: ${escapeHtml(formatLiveExamDurationText(meta.evalDuration))}</span><span>&middot;</span>` : ''}
              <span>Starts at ${escapeHtml(startClock)}</span>
            </div>
          </div>
        </div>
        <div class="rp-live-reminder-actions">
          ${primaryBtn}
          <button type="button" class="btn btn-secondary btn-sm rp-reminder-dismiss-btn" onclick="dismissLiveTestReminder('${safeId}', '${phase}')" title="Dismiss Reminder" aria-label="Dismiss Reminder">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </div>
    `;
  };

  const alertsSig = urgentAlerts.map(a => `${a.lt.id}:${a.phase}:${a.lt.title}:${_isLiveTestMaterialHydratedForCard(a.lt) ? 1 : 0}:${window.isPortalDataLoading ? 1 : 0}`).join('||');
  const dashStripEl = document.getElementById('dashboard-live-tests-strip');
  const dashStripAlreadyShowing = Boolean(dashStripEl && dashStripEl.style.display !== 'none' && dashStripEl.innerHTML.trim() !== '');
  if (dashBanner) {
    // Prevent duplicating the exact same live test as two tall stacked banners on Dashboard
    if (dashStripAlreadyShowing && portalState.activeTab === 'dashboard') {
      if (dashBanner.dataset.rpRenderSig !== 'EMPTY') {
        dashBanner.dataset.rpRenderSig = 'EMPTY';
        dashBanner.style.display = 'none';
        dashBanner.innerHTML = '';
      }
    } else {
      dashBanner.style.display = 'flex';
      dashBanner.style.flexDirection = 'column';
      dashBanner.style.gap = '6px';
      if (dashBanner.dataset.rpRenderSig === alertsSig) {
        _updateLiveTestCountdownsInPlace(dashBanner, nowMs);
      } else {
        dashBanner.dataset.rpRenderSig = alertsSig;
        dashBanner.innerHTML = urgentAlerts.map(a => buildAlertCardHtml(a, true)).join('');
      }
    }
  }

  const activeModal = document.getElementById('active-test-modal');
  const examInProgress = Boolean(activeModal && activeModal.style.display === 'flex');
  const showFloating = Boolean(
    floatToast &&
    !examInProgress &&
    portalState.activeTab !== 'dashboard' &&
    portalState.activeTab !== 'livetests'
  );
  if (floatToast) {
    if (showFloating) {
      floatToast.style.display = 'block';
      const floatSig = `${urgentAlerts[0].lt.id}:${urgentAlerts[0].phase}:${urgentAlerts[0].lt.title}`;
      if (floatToast.dataset.rpRenderSig === floatSig) {
        _updateLiveTestCountdownsInPlace(floatToast, nowMs);
      } else {
        floatToast.dataset.rpRenderSig = floatSig;
        floatToast.innerHTML = buildAlertCardHtml(urgentAlerts[0], true);
      }
    } else if (floatToast.dataset.rpRenderSig !== 'EMPTY') {
      floatToast.dataset.rpRenderSig = 'EMPTY';
      floatToast.style.display = 'none';
      floatToast.innerHTML = '';
    }
  }
}

window.dismissLiveTestReminder = dismissLiveTestReminder;
window.checkAndRenderLiveTestAutoReminders = checkAndRenderLiveTestAutoReminders;
window.playLiveTestReminderChime = playLiveTestReminderChime;


function getLiveTestResultAnnouncementState(lt) {
      const nowMs = Date.now();
      const sMs = lt && lt.startTime ? new Date(lt.startTime).getTime() : 0;
      const eMs = lt && lt.endTime ? new Date(lt.endTime).getTime() : 0;
      const mode = String((lt && lt.resultDisplayMode) || 'immediate').toLowerCase();
      let publishMs = eMs;
      let isImmediate = false;
      if ((mode === 'custom_time' || mode === 'custom') && lt && lt.resultPublishTime) {
        const customMs = new Date(lt.resultPublishTime).getTime();
        if (!isNaN(customMs) && customMs > 0) publishMs = customMs;
      } else if (mode === 'after_end') {
        publishMs = eMs;
      } else if (mode === 'immediate') {
        isImmediate = true;
        publishMs = sMs > 0 ? sMs : 0;
      }
      const announced = Boolean(
        isImmediate
        || (lt && lt.resultAnnounced === true)
        || (publishMs > 0 && nowMs >= publishMs)
      );
      const publishTimeLabel = publishMs > 0
        ? new Date(publishMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
        : 'Immediately After Submission';
      return { announced, isImmediate, publishMs, publishTimeLabel, startMs: sMs, endMs: eMs };
    }

function resolveLiveTestEvaluationRuleKey(lt) {
      if (!lt) return '';
      const allRules = portalState.allEvaluationRules || {};
      const ruleKeys = Object.keys(allRules).filter(k => k !== 'default' && k !== 'ephemeral_learning_once');
      const cat = String(lt.category || lt.type || 'typingtest').toLowerCase().trim();
      const explicitKey = String(lt.evalRuleKey || '').trim();
      if (explicitKey) {
        if (allRules[explicitKey]) return explicitKey;
        const expLow = explicitKey.toLowerCase();
        const ciKey = ruleKeys.find(k => k.toLowerCase() === expLow);
        if (ciKey) return ciKey;
        const dispMatchKey = ruleKeys.find((k) => {
          const r = allRules[k] || {};
          const disp = String(r.examDisplayName || r.examTitle || '').trim().toLowerCase();
          return disp && disp === expLow;
        });
        if (dispMatchKey) return dispMatchKey;
      }
      if (cat === 'cbttest' && lt.materialId && typeof getAllAvailableCbtTests === 'function') {
        try {
          const cbtMat = getAllAvailableCbtTests().find(m => String(m.ID || m.id) === String(lt.materialId));
          const matRuleKey = String(cbtMat?.cbtEvalRuleKey || cbtMat?.CbtEvalRule || cbtMat?.cbtEvalRule || '').trim();
          if (matRuleKey && allRules[matRuleKey]) return matRuleKey;
        } catch (_cbtRkErr) {}
      }
      if (typeof window.getSectionEvaluationRuleKeys === 'function') {
        const secKeys = window.getSectionEvaluationRuleKeys(cat);
        if (secKeys && secKeys.length > 0) return secKeys[0];
      }
      const fallbackKey = ruleKeys.find((k) => {
        const r = allRules[k] || {};
        return String(r.tabType || '').toLowerCase() === cat || k.toLowerCase().startsWith(cat);
      });
      return fallbackKey || '';
    }

export function clearStuckLiveTestState() {
      window.activeScheduledLiveTestObj = null;
      window.activeScheduledLiveTestEndTime = null;
      if (typeof window.stopLiveExamProctoringHeartbeat === 'function') {
        try { window.stopLiveExamProctoringHeartbeat('ended'); } catch (_hbErr) {}
      }
    }

if (typeof window !== 'undefined') {
  window.clearStuckLiveTestState = clearStuckLiveTestState;
}

export async function launchScheduledLiveTest(liveTestId) {
      const targetId = String(liveTestId || '').trim();
      const lockKey = `livetest:${targetId || 'generic'}`;
      if (!acquireMaterialOpenLock(lockKey, 15000)) return;

      try {
        const list = getScheduledLiveTestsList();
        const rawLt = list.find(x => String(x.id) === targetId);
        const lt = normalizeScheduledLiveTestRecord(rawLt);
        if (!lt) {
          showToast('Scheduled Live Test not found.');
          return;
        }
        const isLauncherAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
        const tbLaunch = String(lt.targetBatch || 'ALL').trim();
        if (!isLauncherAdmin && tbLaunch && tbLaunch.toUpperCase() !== 'ALL') {
          const myBatchLaunch = portalState.currentUser && typeof getUserAssignedBatch === 'function'
            ? getUserAssignedBatch(portalState.currentUser.userId || portalState.currentUser.mobile, portalState.currentUser.batch || portalState.currentUser.Batch)
            : 'RP-Trail';
          const mySetLaunch = new Set(String(myBatchLaunch || 'RP-Trail').split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean));
          const targetsLaunch = tbLaunch.split(/[,;|]/).map(b => b.trim().toLowerCase()).filter(Boolean);
          if (!targetsLaunch.some(t => t === 'all' || mySetLaunch.has(t))) {
            showToast(`🔒 Locked: This Live Test is restricted to Batch: ${tbLaunch}.`);
            return;
          }
        }
        const nowMs = Date.now();
        const sMs = new Date(lt.startTime).getTime();
        const eMs = new Date(lt.endTime).getTime();
        const existingAttempt = _collectLiveTestParticipantsAndUserStatus(lt);
        const isFreeTierUser = (typeof window.isUserFreeTierOnly === 'function') ? window.isUserFreeTierOnly() : false;
        const canReattemptThisLiveTest = nowMs < eMs && (lt.reattemptScope === 'all' || (Boolean(lt.allowReattempt) && !isFreeTierUser));
        if (existingAttempt.attempted && !canReattemptThisLiveTest) {
          const ann = getLiveTestResultAnnouncementState(lt);
          if (isFreeTierUser && lt.reattemptScope !== 'all') {
            showToast('Free Tier (RP-Trail) allows 1 attempt per Live Test unless Admin enables "All Batches" reattempt. Showing your Live Result.');
          } else if (nowMs < eMs && !lt.allowReattempt) {
            showToast('Reattempt is disabled by Admin for this Live Test. Showing your submission status.');
          } else if (ann.announced) {
            showToast('✅ You have already submitted this Live Test. Showing your Live Result & Rank.');
          } else {
            showToast(`✅ You have already submitted this Live Test. Result announces on ${ann.publishTimeLabel}.`);
          }
          openLiveBatchMeritListModal(lt.id);
          return;
        }
        if (nowMs < sMs) {
          showToast(`⏳ This Live Test has not started yet. Starts at ${new Date(sMs).toLocaleTimeString()}.`);
          return;
        }
        if (nowMs >= eMs) {
          showToast('🛑 This Live Test window has already ended.');
          return;
        }
        if (!_isLiveTestMaterialHydratedForCard(lt) && window.isPortalDataLoading) {
          _prewarmUnhydratedLiveTestMaterials([lt]);
          showToast('⏳ Loading passage info… Please wait a moment for the test to be ready.');
          return;
        }

        const originTabBeforeLive = portalState.activeTab || 'livetests';
        window.lastOriginTabBeforeTest = originTabBeforeLive;
        window._rpLiveTestLaunchInProgress = true;
        if (typeof window.requestExamNativeFullscreen === 'function') {
          window.requestExamNativeFullscreen(true);
        }

        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Opening Live Exam…', lt.title || 'Loading exam content & rules…', 30000);
        }

        const ltCat = normalizeLiveTestCategoryKey(lt.category || lt.type, lt) || 'typingtest';

        // Ensure evaluation rules are loaded from server/cache before resolving rule key
        if (typeof window.ensureEvaluationRulesHydrated === 'function') {
          await window.ensureEvaluationRulesHydrated(lt.evalRuleKey || '');
        }

        // #33: Combined Multi-Type Live Test Orchestrator with Timing/Lock Modes & Top Section Tabs
        if (ltCat === 'combined' && Array.isArray(lt.combinedParts) && lt.combinedParts.length >= 2) {
          const timingMode = lt.combinedTimingMode || 'strict_lock';
          const sumStageMins = lt.combinedParts.reduce((acc, part) => {
            const pCat = normalizeLiveTestCategoryKey(part.category || 'typingtest') || 'typingtest';
            const rKey = resolveLiveTestEvaluationRuleKey({ evalRuleKey: part.evalRuleKey, category: pCat, materialId: part.materialId });
            const r = (rKey && portalState.allEvaluationRules) ? portalState.allEvaluationRules[rKey] : null;
            const pDur = _resolveDurationFromStageOrTest(pCat, r, part.customOverrides, part, null).totalDuration;
            return acc + (pDur || 10);
          }, 0);
          const overallMins = (timingMode === 'overall_free')
            ? (lt.combinedOverallMinutes > 0 ? lt.combinedOverallMinutes : Math.max(5, sumStageMins))
            : 0;
          window._rpActiveCombinedLiveTestState = {
            liveTest: lt,
            parts: lt.combinedParts.slice(),
            currentIndex: 0,
            results: [],
            submittedIndices: new Set(),
            stageDrafts: {},
            timingMode,
            overallMinutes: overallMins,
            overallDeadlineMs: overallMins > 0 ? (Date.now() + overallMins * 60000) : 0,
            originTab: originTabBeforeLive
          };
          await launchCombinedLiveTestStage(0);
          return;
        }

        const allKnownMats = () => {
          const map = new Map();
          [...(portalState.materialsData || []), ...((portalState.adminData && portalState.adminData.materials) || [])].forEach(m => {
            if (m && (m.ID || m.id)) map.set(String(m.ID || m.id), m);
          });
          return Array.from(map.values());
        };

        const hydrateTargetLiveMaterial = async (matId, catType) => {
          const cleanMatId = String(matId || '').trim();
          let existing = cleanMatId ? allKnownMats().find(m => String(m.ID || m.id) === cleanMatId) : null;
          if (existing && isMaterialPayloadHydrated(existing, catType)) return existing;

          if (cleanMatId && typeof resolveOrHydrateMaterialRecord === 'function') {
            const hydrated = await resolveOrHydrateMaterialRecord(existing || cleanMatId, {
              type: catType,
              materialId: cleanMatId,
              ignoreEpoch: true
            });
            if (hydrated && isMaterialPayloadHydrated(hydrated, catType)) return hydrated;
            if (hydrated) existing = hydrated;
          }

          if (!existing || !isMaterialPayloadHydrated(existing, catType)) {
            try {
              const matRes = await apiCall('getMaterials', { type: 'all', includeScheduled: true }, true);
              if (matRes && matRes.success && Array.isArray(matRes.materials) && matRes.materials.length > 0) {
                const byId = new Map();
                [...(portalState.materialsData || []), ...matRes.materials.map(m => normalizeMaterialRecord(m))].forEach(m => {
                  if (m && (m.ID || m.id)) byId.set(String(m.ID || m.id), m);
                });
                portalState.materialsData = Array.from(byId.values());
                if (portalState.globalData) portalState.globalData.materials = portalState.materialsData;
              }
            } catch (_fetchErr) {}
            if (cleanMatId) {
              existing = allKnownMats().find(m => String(m.ID || m.id) === cleanMatId) || existing;
              if (existing && !isMaterialPayloadHydrated(existing, catType) && typeof resolveOrHydrateMaterialRecord === 'function') {
                existing = await resolveOrHydrateMaterialRecord(existing, {
                  type: catType,
                  materialId: cleanMatId,
                  ignoreEpoch: true,
                  skipSyncWait: true
                }) || existing;
              }
            }
          }
          return existing;
        };

        const ov = lt.customOverrides || {};
        const hasCustomOverridePassage = Boolean(ov.passageText && String(ov.passageText).trim());
        const hydratedLinkedMat = lt.materialId ? await hydrateTargetLiveMaterial(lt.materialId, ltCat) : null;

        const resolvedRuleKey = resolveLiveTestEvaluationRuleKey(lt);
        const baseRuleObj = (resolvedRuleKey && portalState.allEvaluationRules && portalState.allEvaluationRules[resolvedRuleKey])
          ? portalState.allEvaluationRules[resolvedRuleKey]
          : null;
        const isAudioLiveCat = ltCat === 'audio';
        const clonedRule = baseRuleObj ? {
          ...baseRuleObj,
          ...(isAudioLiveCat && ov.readingTimeMinutes !== null && ov.readingTimeMinutes !== undefined && String(ov.readingTimeMinutes) !== ''
            ? { readingTimeMinutes: Number(ov.readingTimeMinutes) }
            : {})
        } : null;

        const slicePassageByWordRange = (text, wordFrom, wordTo) => {
          const clean = String(text || '').trim();
          if (!clean) return '';
          const fRaw = parseInt(String(wordFrom || ''), 10);
          const tRaw = parseInt(String(wordTo || ''), 10);
          if (!Number.isFinite(fRaw) && !Number.isFinite(tRaw)) return clean;
          const wordsArr = clean.split(/\s+/).filter(Boolean);
          if (wordsArr.length === 0) return clean;
          const fW = (Number.isFinite(fRaw) && fRaw >= 1) ? Math.min(wordsArr.length, fRaw) : 1;
          const tW = (Number.isFinite(tRaw) && tRaw >= fW) ? Math.min(wordsArr.length, tRaw) : wordsArr.length;
          return wordsArr.slice(fW - 1, tW).join(' ');
        };

        const cloneMaterialWithOverrides = (origMat, catKind = 'typingtest') => {
          if (!origMat) return null;
          const cloned = normalizeMaterialRecord({ ...origMat });
          const normKind = normalizeLiveTestCategoryKey(catKind || origMat.Type, lt) || 'typingtest';
          if (lt.title) cloned.Title = lt.title;
          if (normKind === 'pitman' && ov.pitmanImageUrl && String(ov.pitmanImageUrl).trim()) {
            cloned.ThumbnailUrl = String(ov.pitmanImageUrl).trim();
          }
          if (normKind === 'audio') {
            let extraObj = {};
            if (cloned.ExtraMetaJson && cloned.ExtraMetaJson !== '-') {
              if (typeof cloned.ExtraMetaJson === 'object') extraObj = { ...cloned.ExtraMetaJson };
              else {
                try { extraObj = JSON.parse(String(cloned.ExtraMetaJson)); } catch (_pe) {}
              }
            }
            if (ov.mediaStartTime !== undefined && ov.mediaStartTime !== null && String(ov.mediaStartTime).trim() !== '') {
              const normS = normalizeMediaClipTimeValue(ov.mediaStartTime);
              cloned.MediaStartTime = normS;
              extraObj.MediaStartTime = normS;
            }
            if (ov.mediaEndTime !== undefined && ov.mediaEndTime !== null && String(ov.mediaEndTime).trim() !== '') {
              const normE = normalizeMediaClipTimeValue(ov.mediaEndTime);
              cloned.MediaEndTime = normE;
              extraObj.MediaEndTime = normE;
            }
            if (Array.isArray(ov.mergedAudioTracks) && ov.mergedAudioTracks.length > 0) {
              const normMerged = ov.mergedAudioTracks.map(tr => ({
                ...tr,
                startTime: normalizeMediaClipTimeValue(tr && (tr.startTime ?? tr.startSec)),
                endTime: normalizeMediaClipTimeValue(tr && (tr.endTime ?? tr.endSec))
              }));
              cloned.MergedAudioTracks = normMerged;
              extraObj.MergedAudioTracks = normMerged;
            }
            if (Object.keys(extraObj).length > 0) {
              cloned.ExtraMetaJson = JSON.stringify(extraObj);
            }
          }
          const extractedOrig = _extractLiveMaterialDetails(cloned, normKind);
          const effectiveBasePassage = hasCustomOverridePassage
            ? String(ov.passageText).trim()
            : extractedOrig.passage;

          if (effectiveBasePassage) {
            if (normKind === 'audio') {
              // Audio keeps full edited passage so wordFrom/wordTo syncs audio time-snap, TTS, AND transcription
              if (cloned.ThumbnailUrl && !_isLiveMediaUrlString(cloned.ThumbnailUrl)) {
                cloned.ThumbnailUrl = effectiveBasePassage;
              } else if (!_isLiveMediaUrlString(cloned.ContentOrUrl)) {
                cloned.ContentOrUrl = effectiveBasePassage;
              } else {
                cloned.ThumbnailUrl = effectiveBasePassage;
              }
            } else {
              // Typing & Pitman immediately slice by wordFrom/wordTo if specified!
              const finalText = slicePassageByWordRange(effectiveBasePassage, ov.wordFrom, ov.wordTo);
              cloned.ContentOrUrl = finalText;
            }
          }
          cloned._liveTestId = String(lt.id || '');
          cloned._liveTestObj = { ...lt, category: ltCat, type: ltCat, _resolvedEvalRuleKey: resolvedRuleKey, _clonedRule: clonedRule, _originTab: originTabBeforeLive };
          return cloned;
        };

        window.activeScheduledLiveTestObj = { ...lt, category: ltCat, type: ltCat, _resolvedEvalRuleKey: resolvedRuleKey, _clonedRule: clonedRule, _originTab: originTabBeforeLive };
        window.activeScheduledLiveTestEndTime = eMs;
        if (typeof window.startLiveExamProctoringHeartbeat === 'function') {
          window.startLiveExamProctoringHeartbeat(window.activeScheduledLiveTestObj);
        }
        const matsPool = allKnownMats();

        if (ltCat === 'cbttest') {
          const cbtList = typeof getAllAvailableCbtTests === 'function' ? getAllAvailableCbtTests() : [];
          const targetCbt = lt.materialId
            ? (hydratedLinkedMat || cbtList.find(t => String(t.ID || t.id) === String(lt.materialId)))
            : cbtList[0];
          if (targetCbt) {
            window.lastOriginTabBeforeTest = originTabBeforeLive;
            if (portalState.activeTab !== 'cbttest') {
              navigateTo('cbttest', false, false);
            }
            await startCbtMockTest(targetCbt.ID || targetCbt.id, null);
          } else {
            clearStuckLiveTestState();
            showToast(lt.materialId ? 'This Live CBT exam is still syncing from server. Please try again in a moment.' : 'No CBT exam material has been uploaded for this live test yet.', 'warning');
          }
        } else if (ltCat === 'pitman') {
          let foundPitman = hydratedLinkedMat
            || (lt.materialId ? matsPool.find(m => String(m.ID || m.id) === String(lt.materialId)) : matsPool.find(m => String(m.Type || '').toLowerCase() === 'pitman'));
          if (!foundPitman && hasCustomOverridePassage) {
            foundPitman = { ID: lt.materialId || lt.id, Type: 'pitman', Title: lt.title, ContentOrUrl: ov.passageText, ThumbnailUrl: ov.pitmanImageUrl || '', AccessLevel: 'public' };
          }
          if (!foundPitman || (!hasCustomOverridePassage && !isMaterialPayloadHydrated(foundPitman, 'pitman'))) {
            clearStuckLiveTestState();
            showToast('This Live Pitman exercise is still syncing from server. Please try again in a moment.', 'warning');
            return;
          }
          if (resolvedRuleKey && clonedRule) {
            window.lastOriginTabBeforeTest = originTabBeforeLive;
            window.currentExamRules = clonedRule;
            await startPitmanTest(cloneMaterialWithOverrides(foundPitman, 'pitman'), resolvedRuleKey);
          } else {
            clearStuckLiveTestState();
            showToast('No evaluation rule is configured for this Live Pitman Test yet.', 'warning');
          }
        } else if (ltCat === 'audio') {
          let foundAudio = hydratedLinkedMat
            || (lt.materialId ? matsPool.find(m => String(m.ID || m.id) === String(lt.materialId)) : matsPool.find(m => String(m.Type || '').toLowerCase() === 'audio'));
          if (!foundAudio && hasCustomOverridePassage) {
            foundAudio = { ID: lt.materialId || lt.id, Type: 'audio', Title: lt.title, ContentOrUrl: '', ThumbnailUrl: ov.passageText, AccessLevel: 'public' };
          }
          if (!foundAudio || (!hasCustomOverridePassage && !isMaterialPayloadHydrated(foundAudio, 'audio'))) {
            clearStuckLiveTestState();
            showToast('This Live Audio dictation is still syncing from server. Please try again in a moment.', 'warning');
            return;
          }
          window.lastOriginTabBeforeTest = originTabBeforeLive;
          const liveAudioClone = cloneMaterialWithOverrides(foundAudio, 'audio');
          await startAudioDictationTestById(foundAudio.ID || foundAudio.id, liveAudioClone, true);
        } else {
          let foundPassage = hydratedLinkedMat
            || (lt.materialId ? matsPool.find(m => String(m.ID || m.id) === String(lt.materialId)) : matsPool.find(m => String(m.Type || '').toLowerCase() === 'typingtest'));
          if (!foundPassage && hasCustomOverridePassage) {
            foundPassage = { ID: lt.materialId || lt.id, Type: 'typingtest', Title: lt.title, ContentOrUrl: ov.passageText, AccessLevel: 'public' };
          }
          if (!foundPassage || (!hasCustomOverridePassage && !isMaterialPayloadHydrated(foundPassage, 'typingtest'))) {
            clearStuckLiveTestState();
            showToast('This Live Typing passage is still syncing from server. Please try again in a moment.', 'warning');
            return;
          }
          window.lastOriginTabBeforeTest = originTabBeforeLive;
          if (resolvedRuleKey && clonedRule) {
            portalState.selectedTypingExam = clonedRule.examDisplayName || clonedRule.examTitle || resolvedRuleKey.replace(/^typingtest_/, '');
            window.currentExamRules = clonedRule;
          }
          await startTypingExam(cloneMaterialWithOverrides(foundPassage, 'typingtest'), resolvedRuleKey, clonedRule);
        }
      } catch (err) {
        console.error('launchScheduledLiveTest error:', err);
        clearStuckLiveTestState();
        showToast('Could not open Live Test right now. Please wait a moment and try again.', 'warning');
      } finally {
        window._rpLiveTestLaunchInProgress = false;
        releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

export function renderCombinedExamSectionsBar() {
      const state = window._rpActiveCombinedLiveTestState;
      const modalBar = document.getElementById('combined-exam-sections-bar');
      const cbtBar = document.getElementById('cbt-combined-exam-sections-bar');
      const bars = [modalBar, cbtBar].filter(Boolean);
      if (!state || !Array.isArray(state.parts) || state.parts.length < 2) {
        bars.forEach((b) => { b.style.display = 'none'; b.innerHTML = ''; });
        return;
      }
      const mode = state.timingMode || 'strict_lock';
      const allowFreeSwitch = mode === 'per_stage_free' || mode === 'overall_free';
      const submittedSet = state.submittedIndices instanceof Set ? state.submittedIndices : new Set();
      const modeLabel = mode === 'overall_free'
        ? `Overall Timer (${Math.max(1, Math.ceil(((state.overallDeadlineMs || Date.now()) - Date.now()) / 60000))}m left · Free Switch)`
        : (mode === 'per_stage_free' ? 'Free Section Switch' : 'Section Locked');

      const buttonsHtml = state.parts.map((part, idx) => {
        const isCurrent = idx === state.currentIndex;
        const isDone = submittedSet.has(idx);
        const isLocked = !allowFreeSwitch && !isCurrent && !isDone;
        const pMeta = getCombinedStageMeta(part.category);
        const statusIcon = isDone
          ? '<i class="fa-solid fa-circle-check" style="color:#10b981;"></i>'
          : (isCurrent
            ? '<i class="fa-solid fa-circle-play" style="color:#fff;"></i>'
            : (isLocked ? '<i class="fa-solid fa-lock" style="opacity:0.7;"></i>' : `<i class="fa-solid ${pMeta.icon}" style="color:${pMeta.color};"></i>`));
        const btnStyle = isCurrent
          ? 'background: var(--primary); color: #fff; border: 1px solid var(--primary); font-weight: 800;'
          : (isDone
            ? 'background: rgba(16,185,129,0.12); color: #047857; border: 1px solid rgba(16,185,129,0.38); font-weight: 700;'
            : 'background: var(--background); color: var(--secondary); border: 1px solid var(--border); font-weight: 700;');
        return `<button type="button" class="btn btn-sm" style="padding: 4px 10px; min-height: 28px; font-size: 11.5px; border-radius: 999px; white-space: nowrap; flex-shrink: 0; display: inline-flex; align-items: center; gap: 5px; ${btnStyle}" onclick="window.switchCombinedLiveTestStage && window.switchCombinedLiveTestStage(${idx})">${statusIcon} <span>Section ${idx + 1}: ${escapeHtml(part.label || pMeta.label)}</span></button>`;
      }).join('');

      const barInner = `
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:nowrap; min-width:0;">
          <span style="font-size:10.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; white-space:nowrap; flex-shrink:0;"><i class="fa-solid fa-layer-group" style="color:#4f46e5;"></i> Combined Sections:</span>
          ${buttonsHtml}
        </div>
        <span style="font-size:10.5px; font-weight:800; color:${allowFreeSwitch ? '#0f766e' : '#b45309'}; background:${allowFreeSwitch ? 'rgba(15,118,110,0.1)' : 'rgba(245,158,11,0.14)'}; padding:2px 8px; border-radius:999px; white-space:nowrap; flex-shrink:0;">
          <i class="fa-solid ${allowFreeSwitch ? 'fa-lock-open' : 'fa-lock'}"></i> ${escapeHtml(modeLabel)}
        </span>
      `;
      bars.forEach((b) => {
        b.innerHTML = barInner;
        b.style.display = 'flex';
      });
    }
window.renderCombinedExamSectionsBar = renderCombinedExamSectionsBar;

function _saveActiveCombinedStageDraft(state) {
      if (!state || typeof state.currentIndex !== 'number') return;
      if (!state.stageDrafts) state.stageDrafts = {};
      const curPart = state.parts[state.currentIndex];
      if (!curPart) return;
      const curCat = normalizeLiveTestCategoryKey(curPart.category || 'typingtest') || 'typingtest';
      if (curCat === 'cbttest') {
        if (window.activeCbtTestObj) {
          state.stageDrafts[state.currentIndex] = {
            cat: 'cbttest',
            userAnswers: { ...(window.cbtUserAnswers || {}) },
            reviewMarked: new Set(window.cbtReviewMarked || []),
            visited: new Set(window.cbtVisitedQuestions || []),
            remainingSecs: Number(window.cbtTimeLeftSeconds || 0),
            currentIndex: Number(window.cbtCurrentQuestionIndex || 0)
          };
        }
        if (window.cbtTimerInterval) {
          clearInterval(window.cbtTimerInterval);
          window.cbtTimerInterval = null;
        }
      } else {
        const inputEl = document.getElementById('test-user-input');
        const elapsedSec = portalState.testStartTime > 0 ? Math.max(0, Math.floor((Date.now() - portalState.testStartTime) / 1000)) : 0;
        const totalAllocSec = Math.max(60, Math.round((portalState.testDurationMinutes || 10) * 60));
        state.stageDrafts[state.currentIndex] = {
          cat: curCat,
          typedText: inputEl ? inputEl.value : '',
          remainingSecs: Math.max(5, totalAllocSec - elapsedSec)
        };
        if (portalState.testTimerInterval) {
          clearInterval(portalState.testTimerInterval);
          portalState.testTimerInterval = null;
        }
        const activeModal = document.getElementById('active-test-modal');
        if (activeModal) activeModal.style.display = 'none';
      }
    }

export async function switchCombinedLiveTestStage(targetIdx) {
      const state = window._rpActiveCombinedLiveTestState;
      if (!state || !Array.isArray(state.parts)) return;
      if (targetIdx < 0 || targetIdx >= state.parts.length) return;
      if (targetIdx === state.currentIndex) return;
      const submittedSet = state.submittedIndices instanceof Set ? state.submittedIndices : new Set();
      if (submittedSet.has(targetIdx)) {
        showToast(`Section ${targetIdx + 1} is already submitted.`, 'info');
        return;
      }
      if (state.timingMode === 'strict_lock') {
        showToast('Section switching is locked by Admin. Submit the current section to move to the next stage.', 'warning');
        return;
      }
      _saveActiveCombinedStageDraft(state);
      await launchCombinedLiveTestStage(targetIdx);
    }
window.switchCombinedLiveTestStage = switchCombinedLiveTestStage;

export async function launchCombinedLiveTestStage(stageIdx) {
      const state = window._rpActiveCombinedLiveTestState;
      if (!state || !Array.isArray(state.parts) || stageIdx < 0 || stageIdx >= state.parts.length) {
        window._rpActiveCombinedLiveTestState = null;
        renderCombinedExamSectionsBar();
        return;
      }
      const parentLt = state.liveTest;
      const stage = state.parts[stageIdx];
      const total = state.parts.length;
      const originTabBeforeLive = state.originTab || window.lastOriginTabBeforeTest || portalState.activeTab || 'livetests';
      window.lastOriginTabBeforeTest = originTabBeforeLive;
      state.currentIndex = stageIdx;
      const stageCat = normalizeLiveTestCategoryKey(stage.category || 'typingtest') || 'typingtest';
      const stageOv = (stage.customOverrides && typeof stage.customOverrides === 'object') ? { ...stage.customOverrides } : null;
      const stageLt = normalizeScheduledLiveTestRecord({
        ...parentLt,
        id: `${parentLt.id}__STAGE_${stageIdx + 1}`,
        category: stageCat,
        type: stageCat,
        combinedParts: [],
        materialId: stage.materialId,
        evalRuleKey: stage.evalRuleKey || parentLt.evalRuleKey,
        title: `${parentLt.title} — Section ${stageIdx + 1}/${total}: ${stage.label || stageCat.toUpperCase()}`,
        customOverrides: stageOv,
        _isCombinedStage: true,
        _combinedParentId: parentLt.id,
        _combinedStageIndex: stageIdx,
        _combinedTotalStages: total
      });

      window._rpLiveTestLaunchInProgress = true;
      if (typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader('Opening Exam Section…', stageLt.title || 'Preparing section…', 30000);
      }

      try {
      if (typeof window.ensureEvaluationRulesHydrated === 'function') {
        await window.ensureEvaluationRulesHydrated(stageLt.evalRuleKey || '');
      }
      if (stage.materialId && typeof resolveOrHydrateMaterialRecord === 'function') {
        await resolveOrHydrateMaterialRecord(stage.materialId, { type: stageCat, materialId: stage.materialId, ignoreEpoch: true });
      }

      const eMs = new Date(parentLt.endTime).getTime();
      const resolvedRuleKey = resolveLiveTestEvaluationRuleKey(stageLt);
      const baseRuleObj = (resolvedRuleKey && portalState.allEvaluationRules && portalState.allEvaluationRules[resolvedRuleKey])
        ? portalState.allEvaluationRules[resolvedRuleKey]
        : null;
      const savedDraft = (state.stageDrafts && state.stageDrafts[stageIdx]) || null;
      let effectiveStageMinutes = null;
      if (state.timingMode === 'overall_free' && state.overallDeadlineMs > 0) {
        effectiveStageMinutes = Math.max(0.25, (state.overallDeadlineMs - Date.now()) / 60000);
      } else if (state.timingMode === 'per_stage_free' && savedDraft && savedDraft.remainingSecs > 0) {
        effectiveStageMinutes = Math.max(0.25, savedDraft.remainingSecs / 60);
      }
      const clonedStageRule = baseRuleObj ? {
        ...baseRuleObj,
        ...(effectiveStageMinutes !== null ? { timeLimit: effectiveStageMinutes, durationMinutes: effectiveStageMinutes } : {}),
        ...(stageCat === 'audio' && stageOv && stageOv.readingTimeMinutes !== null && stageOv.readingTimeMinutes !== undefined && String(stageOv.readingTimeMinutes) !== ''
          ? { readingTimeMinutes: Number(stageOv.readingTimeMinutes) }
          : {})
      } : null;
      window.activeScheduledLiveTestObj = {
        ...stageLt,
        category: stageCat,
        type: stageCat,
        customOverrides: stageOv,
        _resolvedEvalRuleKey: resolvedRuleKey,
        _clonedRule: clonedStageRule,
        _originTab: originTabBeforeLive,
        _isCombinedStage: true,
        _combinedParentId: parentLt.id,
        _combinedStageIndex: stageIdx,
        _combinedTotalStages: total
      };
      window.activeScheduledLiveTestEndTime = eMs;
      if (typeof window.startLiveExamProctoringHeartbeat === 'function') {
        window.startLiveExamProctoringHeartbeat(window.activeScheduledLiveTestObj);
      }

      const sliceStagePassage = (text, wordFrom, wordTo) => {
        const clean = String(text || '').trim();
        if (!clean) return '';
        const fRaw = parseInt(String(wordFrom || ''), 10);
        const tRaw = parseInt(String(wordTo || ''), 10);
        if (!Number.isFinite(fRaw) && !Number.isFinite(tRaw)) return clean;
        const wordsArr = clean.split(/\s+/).filter(Boolean);
        if (wordsArr.length === 0) return clean;
        const fW = (Number.isFinite(fRaw) && fRaw >= 1) ? Math.min(wordsArr.length, fRaw) : 1;
        const tW = (Number.isFinite(tRaw) && tRaw >= fW) ? Math.min(wordsArr.length, tRaw) : wordsArr.length;
        return wordsArr.slice(fW - 1, tW).join(' ');
      };
      const applyStageOverridesToMaterial = (origMat, catKind) => {
        if (!origMat) return null;
        const cloned = normalizeMaterialRecord({ ...origMat });
        cloned.Title = stageLt.title;
        if (!stageOv) return cloned;
        if (catKind === 'pitman' && stageOv.pitmanImageUrl && String(stageOv.pitmanImageUrl).trim()) {
          cloned.ThumbnailUrl = String(stageOv.pitmanImageUrl).trim();
        }
        const extractedOrig = _extractLiveMaterialDetails(cloned, catKind);
        const basePass = (stageOv.passageText && String(stageOv.passageText).trim())
          ? String(stageOv.passageText).trim()
          : extractedOrig.passage;
        if (basePass) {
          if (catKind === 'audio') {
            if (cloned.ThumbnailUrl && !_isLiveMediaUrlString(cloned.ThumbnailUrl)) cloned.ThumbnailUrl = basePass;
            else if (!_isLiveMediaUrlString(cloned.ContentOrUrl)) cloned.ContentOrUrl = basePass;
            else cloned.ThumbnailUrl = basePass;
          } else {
            cloned.ContentOrUrl = sliceStagePassage(basePass, stageOv.wordFrom, stageOv.wordTo);
          }
        }
        return cloned;
      };

      const matsPool = [
        ...(portalState.materialsData || []),
        ...((portalState.adminData && portalState.adminData.materials) || [])
      ];

      if (stageCat === 'cbttest') {
        const activeModal = document.getElementById('active-test-modal');
        if (activeModal) activeModal.style.display = 'none';
        if (portalState.activeTab !== 'cbttest') {
          navigateTo('cbttest', false, false);
        }
        const cbtList = typeof getAllAvailableCbtTests === 'function' ? getAllAvailableCbtTests() : [];
        const targetCbt = stage.materialId
          ? cbtList.find(t => String(t.ID || t.id) === String(stage.materialId))
          : cbtList[0];
        if (targetCbt) {
          await startCbtMockTest(targetCbt.ID || targetCbt.id, null);
          if (savedDraft && savedDraft.cat === 'cbttest') {
            if (savedDraft.userAnswers) window.cbtUserAnswers = { ...savedDraft.userAnswers };
            if (savedDraft.reviewMarked) window.cbtReviewMarked = new Set(savedDraft.reviewMarked);
            if (savedDraft.visited) window.cbtVisitedQuestions = new Set(savedDraft.visited);
            if (effectiveStageMinutes !== null) window.cbtTimeLeftSeconds = Math.max(5, Math.round(effectiveStageMinutes * 60));
            if (typeof window.renderCurrentCbtQuestion === 'function') window.renderCurrentCbtQuestion();
          } else if (effectiveStageMinutes !== null) {
            window.cbtTimeLeftSeconds = Math.max(5, Math.round(effectiveStageMinutes * 60));
          }
          renderCombinedExamSectionsBar();
        } else {
          showToast(`Section ${stageIdx + 1} CBT material missing. Skipping to next stage.`, 'warning');
          advanceCombinedLiveTestStage({ stageTitle: stageLt.title, skipped: true });
        }
      } else if (stageCat === 'pitman') {
        const foundPitman = matsPool.find(m => String(m.ID || m.id) === String(stage.materialId));
        if (foundPitman && resolvedRuleKey && clonedStageRule) {
          const clonedPit = applyStageOverridesToMaterial(foundPitman, 'pitman');
          window.currentExamRules = { ...clonedStageRule };
          await startPitmanTest({ ...clonedPit, _liveTestId: stageLt.id, _liveTestObj: window.activeScheduledLiveTestObj }, resolvedRuleKey);
          if (savedDraft && savedDraft.typedText) {
            const inp = document.getElementById('test-user-input');
            if (inp) { inp.value = savedDraft.typedText; handleTypingInputProgress(); }
          }
          renderCombinedExamSectionsBar();
        } else {
          showToast(`Section ${stageIdx + 1} Pitman material/rule missing.`, 'warning');
          advanceCombinedLiveTestStage({ stageTitle: stageLt.title, skipped: true });
        }
      } else if (stageCat === 'audio') {
        const foundAudio = matsPool.find(m => String(m.ID || m.id) === String(stage.materialId));
        if (foundAudio) {
          const clonedAud = applyStageOverridesToMaterial(foundAudio, 'audio');
          await startAudioDictationTestById(foundAudio.ID || foundAudio.id, { ...clonedAud, _liveTestId: stageLt.id, _liveTestObj: window.activeScheduledLiveTestObj }, true);
          if (savedDraft && savedDraft.typedText) {
            const inp = document.getElementById('test-user-input');
            if (inp) { inp.value = savedDraft.typedText; handleTypingInputProgress(); }
          }
          renderCombinedExamSectionsBar();
        } else {
          showToast(`Section ${stageIdx + 1} Audio material missing.`, 'warning');
          advanceCombinedLiveTestStage({ stageTitle: stageLt.title, skipped: true });
        }
      } else {
        const foundTyping = matsPool.find(m => String(m.ID || m.id) === String(stage.materialId));
        if (foundTyping) {
          const clonedTyp = applyStageOverridesToMaterial(foundTyping, 'typingtest');
          if (resolvedRuleKey && clonedStageRule) {
            window.currentExamRules = { ...clonedStageRule };
          }
          await startTypingExam({ ...clonedTyp, _liveTestId: stageLt.id, _liveTestObj: window.activeScheduledLiveTestObj }, resolvedRuleKey, clonedStageRule);
          if (savedDraft && savedDraft.typedText) {
            const inp = document.getElementById('test-user-input');
            if (inp) { inp.value = savedDraft.typedText; handleTypingInputProgress(); }
          }
          renderCombinedExamSectionsBar();
        } else {
          showToast(`Section ${stageIdx + 1} Typing passage missing.`, 'warning');
          advanceCombinedLiveTestStage({ stageTitle: stageLt.title, skipped: true });
        }
      }
      } finally {
        window._rpLiveTestLaunchInProgress = false;
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

export function advanceCombinedLiveTestStage(stageResult = {}) {
      const state = window._rpActiveCombinedLiveTestState;
      if (!state || !Array.isArray(state.parts)) return false;
      state.results.push(stageResult);
      if (!(state.submittedIndices instanceof Set)) state.submittedIndices = new Set();
      state.submittedIndices.add(state.currentIndex);
      if (state.stageDrafts) delete state.stageDrafts[state.currentIndex];

      // Pick next unsubmitted stage (supports both sequential and free-switch order)
      let nextIdx = -1;
      for (let k = state.currentIndex + 1; k < state.parts.length; k++) {
        if (!state.submittedIndices.has(k)) { nextIdx = k; break; }
      }
      if (nextIdx === -1) {
        for (let k = 0; k < state.parts.length; k++) {
          if (!state.submittedIndices.has(k)) { nextIdx = k; break; }
        }
      }

      const endMs = new Date(state.liveTest?.endTime || 0).getTime();
      const overallExpired = state.timingMode === 'overall_free' && state.overallDeadlineMs > 0 && Date.now() >= state.overallDeadlineMs;
      if (nextIdx !== -1 && !overallExpired && (!endMs || Date.now() < endMs)) {
        const nextStage = state.parts[nextIdx];
        showToast(`Section ${state.currentIndex + 1} of ${state.parts.length} submitted! Starting next section: ${nextStage.label || nextStage.category.toUpperCase()}...`, 'success');
        setTimeout(() => {
          launchCombinedLiveTestStage(nextIdx);
        }, 1200);
        return true;
      }
      const totalDone = state.parts.length;
      const title = state.liveTest?.title || 'Combined Live Test';
      window._rpActiveCombinedLiveTestState = null;
      renderCombinedExamSectionsBar();
      showToast(`All ${totalDone} sections of "${title}" completed and submitted!`, 'success');
      return false;
    }

if (window._liveTestsRefreshIntervalId) clearInterval(window._liveTestsRefreshIntervalId);

window._liveTestsRefreshIntervalId = setInterval(() => {
      const lobbyModal = document.getElementById('live-batch-contest-lobby-modal');
      const examModal = document.getElementById('active-test-modal');
      if ((lobbyModal && lobbyModal.style.display === 'flex') || (examModal && examModal.style.display === 'flex')) {
        return;
      }
      if (portalState.currentUser && !document.hidden && !window._rpLiveTestSecondTicker && ['dashboard', 'livetests', 'admin'].includes(portalState.activeTab)) {
        renderLiveTestsEverywhere();
      }
    }, 5000);

document.addEventListener('click', function(event) {
      const profilePopup = document.getElementById('profile-popup');
      const userMenuTrigger = document.getElementById('user-menu-trigger');
      
      if (!profilePopup || !userMenuTrigger) return;
      if (!profilePopup.contains(event.target) && !userMenuTrigger.contains(event.target)) {
        profilePopup.classList.remove('show');
      }
    });

export async function openReferenceVideoModal(rawUrl, title, attachedPdfUrl = '', materialId = '') {
      const cleanTitle = String(title ?? '').trim();
      const cleanMatId = String(materialId ?? '').trim();
      const lockKey = `video:${cleanMatId || cleanTitle.slice(0, 48) || 'stream'}`;
      if (!acquireMaterialOpenLock(lockKey, 10000)) return;
      const startTabEpoch = window._rpTabActionEpoch || 0;
      let cleanRawUrl = String(rawUrl ?? '').trim();
      let hydratedMat = null;
      try {
        const needsHydration = (!cleanRawUrl || cleanRawUrl === '-' || cleanRawUrl.startsWith('STREAM_REF:')) && (cleanMatId || cleanTitle);
        if (needsHydration) {
          if (typeof window.showInstantPortalActionLoader === 'function') {
            window.showInstantPortalActionLoader('Loading Video Lecture…', cleanTitle || 'Syncing video link', 12000);
          }
          hydratedMat = await resolveOrHydrateMaterialRecord(cleanMatId || { Title: cleanTitle, Type: 'video' }, { type: 'video', materialId: cleanMatId });
          if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
          if (hydratedMat) {
            const hUrl = String(hydratedMat.ContentOrUrl || hydratedMat.Url || hydratedMat.FileURL || '').trim();
            if (hUrl && hUrl !== '-' && !hUrl.startsWith('STREAM_REF:')) {
              cleanRawUrl = hUrl;
            }
          }
        }
        if (!cleanRawUrl || cleanRawUrl === '-' || cleanRawUrl.startsWith('STREAM_REF:')) {
          showToast(window.isPortalDataLoading ? 'This video is still syncing. Please try again in a moment.' : 'Invalid or missing video link.');
          return;
        }

        // Close #reader-modal if switching from Audio-Only mode so two fullscreen overlays never collide on mobile
        const readerModal = document.getElementById('reader-modal');
        if (readerModal && readerModal.style.display && readerModal.style.display !== 'none') {
          if (typeof window.closeModal === 'function') {
            try { window.closeModal(); } catch (_e) {}
          } else {
            readerModal.style.display = 'none';
          }
        }

        const modal = document.getElementById('reference-video-modal');
        const viewport = document.getElementById('ref-video-modal-viewport');
        const playerHost = document.getElementById('ref-video-player-host') || viewport;
        const titleElem = document.getElementById('ref-video-modal-title');
        const openPdfBtn = document.getElementById('ref-video-open-pdf-btn');

        // Resolve optional Attached Lecture PDF from argument or matched video material record
        const matchedMatForPdf = hydratedMat || (portalState.materialsData || []).find(
          (m) => (cleanMatId && String(m?.ID || m?.id || '').trim() === cleanMatId) || String(m?.ContentOrUrl || '').trim() === cleanRawUrl || (cleanTitle && String(m?.Title || '').trim() === cleanTitle)
        ) || null;
        let matchedPdfMeta = {};
        try {
          if (matchedMatForPdf?.ExtraMetaJson && matchedMatForPdf.ExtraMetaJson !== '-') {
            matchedPdfMeta = typeof matchedMatForPdf.ExtraMetaJson === 'object'
              ? matchedMatForPdf.ExtraMetaJson
              : JSON.parse(String(matchedMatForPdf.ExtraMetaJson));
          }
        } catch (_e) {}
        const rawPdfDlVal = matchedMatForPdf?.PdfDownloadable ?? matchedMatForPdf?.pdfDownloadable ?? matchedPdfMeta?.PdfDownloadable ?? matchedPdfMeta?.pdfDownloadable ?? '';
        const hasExplicitPdfDl = String(rawPdfDlVal ?? '').trim() !== '' && String(rawPdfDlVal ?? '').trim() !== '-';
        const resolvedAttachedPdf = String(
          (attachedPdfUrl && attachedPdfUrl !== '-' ? attachedPdfUrl : '') ||
          (matchedMatForPdf && matchedMatForPdf.AttachedPdfUrl && matchedMatForPdf.AttachedPdfUrl !== '-' ? matchedMatForPdf.AttachedPdfUrl : '') ||
          (matchedMatForPdf && matchedMatForPdf.attachedPdfUrl && matchedMatForPdf.attachedPdfUrl !== '-' ? matchedMatForPdf.attachedPdfUrl : '') ||
          (matchedPdfMeta && matchedPdfMeta.AttachedPdfUrl && matchedPdfMeta.AttachedPdfUrl !== '-' ? matchedPdfMeta.AttachedPdfUrl : '') ||
          (matchedPdfMeta && matchedPdfMeta.attachedPdfUrl && matchedPdfMeta.attachedPdfUrl !== '-' ? matchedPdfMeta.attachedPdfUrl : '') ||
          ''
        ).trim();
        const hasAnyAttachedPdf = Boolean(resolvedAttachedPdf || matchedMatForPdf?.HasAttachedPdf);
        const resolvedVideoMatId = cleanMatId || String(matchedMatForPdf?.ID || matchedMatForPdf?.id || '').trim();
        window._activeRefVideoMeta = {
          url: cleanRawUrl,
          title: cleanTitle || 'Reference Video',
          attachedPdfUrl: resolvedAttachedPdf,
          materialId: resolvedVideoMatId
        };
        const switchAudioBtn = document.getElementById('ref-video-switch-audio-btn');
        if (switchAudioBtn) {
          switchAudioBtn.style.display = cleanRawUrl ? 'inline-flex' : 'none';
        }
        window._activeRefVideoAttachedPdf = hasAnyAttachedPdf
          ? {
              url: resolvedAttachedPdf,
              title: `${cleanTitle || 'Video Lecture'} — Lecture PDF`,
              accessLevel: String(matchedMatForPdf?.AccessLevel || 'user').toLowerCase(),
              targetBatch: String(matchedMatForPdf?.TargetBatch || ''),
              id: resolvedVideoMatId,
              pdfDownloadable: hasExplicitPdfDl ? String(rawPdfDlVal).trim() : undefined
            }
          : null;
        if (openPdfBtn) {
          openPdfBtn.style.display = hasAnyAttachedPdf ? 'inline-flex' : 'none';
        }

        const vidDownloadBtn = document.getElementById('ref-video-download-btn');
        const vidAccessLevel = String(matchedMatForPdf?.AccessLevel || 'public').toLowerCase().trim() || 'public';
        const vidTargetBatch = String(matchedMatForPdf?.TargetBatch || '');
        const vidPerms = typeof checkMaterialAccessPermissions === 'function'
          ? checkMaterialAccessPermissions(vidAccessLevel, matchedMatForPdf || { Type: 'video', TargetBatch: vidTargetBatch })
          : { canView: true, canDownload: true };
        const isYtVideoSource = /(?:youtube\.com|youtu\.be)\//i.test(cleanRawUrl);
        window._activeRefVideoDownloadMeta = (!isYtVideoSource && vidPerms.canDownload)
          ? {
              url: cleanRawUrl,
              title: cleanTitle || 'Video Lecture',
              accessLevel: vidAccessLevel,
              targetBatch: vidTargetBatch,
              materialId: resolvedVideoMatId
            }
          : null;
        if (vidDownloadBtn) {
          vidDownloadBtn.style.display = window._activeRefVideoDownloadMeta ? 'inline-flex' : 'none';
        }

        const clipCfg = typeof window.resolveMaterialMediaClipConfig === 'function'
          ? window.resolveMaterialMediaClipConfig(cleanRawUrl, cleanTitle)
          : { startSec: null, endSec: null, startLabel: '', endLabel: '' };
        const clipLabelText = (clipCfg.startLabel || clipCfg.endLabel)
          ? ` [Clip: ${clipCfg.startLabel || '00:00'} – ${clipCfg.endLabel || 'End'}]`
          : '';

        if (titleElem) titleElem.innerText = (cleanTitle || 'Reference Video') + clipLabelText;
        if (!modal || !viewport || !playerHost) return;
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Video Player…', cleanTitle || 'Reference Video', 900);
        }

        const normalizedVidInfo = normalizeUniversalSourceUrl(cleanRawUrl, 'video');
        let url = normalizedVidInfo.normalizedUrl || cleanRawUrl;
      let mediaHtml = '';
      const ytClipQuery = typeof window.buildYouTubeClipQueryParams === 'function'
        ? window.buildYouTubeClipQueryParams(clipCfg.startSec, clipCfg.endSec)
        : '';
      const isRefVideoYouTube = Boolean(
        normalizedVidInfo.sourceType === 'youtube' ||
        url.includes('youtube.com') ||
        url.includes('youtu.be')
      );

      const hintedDurationMins = parseFloat(String(matchedMatForPdf?.TimeLimit || '0'));
      const initialHintDurationSec = Number.isFinite(hintedDurationMins) && hintedDurationMins > 0
        ? Math.round(hintedDurationMins * 60)
        : 0;
      const initialPresetHtml = buildMediaJumpPresetButtonsHtml(initialHintDurationSec, 'rp-video-jump-pill');

      const jumpBarHtml = `
        <div id="ref-video-jump-toolbar" style="display: none; background: #0f172a; color: #f8fafc; padding: 6px 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; border-bottom: 1px solid #334155; z-index: 30; flex-shrink: 0;">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
            <input type="text" id="ref-video-jump-time-input" placeholder="MM:SS" style="width: 82px; padding: 3px 7px; border-radius: 6px; border: 1px solid #475569; background: #1e293b; color: #fff; font-size: 11.5px; font-weight: 700; margin: 0; min-height: 28px;" onkeydown="if(event.key==='Enter'){event.preventDefault(); window.seekActiveMediaPlayerToInput('ref-video-jump-time-input');}">
            <button type="button" class="btn btn-primary btn-sm" style="padding: 3px 9px; font-size: 11px; min-height: 28px;" onclick="window.seekActiveMediaPlayerToInput('ref-video-jump-time-input')">Go</button>
            <label style="display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:#cbd5e1; margin:0 0 0 4px;">
              Speed:
              <select id="ref-video-speed-select" onchange="window.setActiveRefVideoSpeed && window.setActiveRefVideoSpeed(this.value)" title="${isRefVideoYouTube ? 'YouTube Playback Speed (up to 2.0x)' : 'Video Playback Speed (up to 4.0x)'}" style="width: 74px; padding: 3px 6px; border-radius: 6px; border: 1px solid #475569; background: #1e293b; color: #fff; font-size: 11.5px; font-weight: 800; margin: 0; min-height: 28px;">
                <option value="0.5">0.5x</option>
                <option value="0.75">0.75x</option>
                <option value="1" selected>1.0x</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="1.75">1.75x</option>
                <option value="2">2.0x</option>
                ${isRefVideoYouTube ? '' : `
                <option value="2.25">2.25x</option>
                <option value="2.5">2.5x</option>
                <option value="3">3.0x</option>
                <option value="3.5">3.5x</option>
                <option value="4">4.0x</option>`}
              </select>
            </label>
            ${clipLabelText ? `<span style="font-size:10.5px; font-weight:800; color:#34d399; background:rgba(16,185,129,0.16); padding:2px 7px; border-radius:999px;">✂️ ${escapeHtml(clipCfg.startLabel || '00:00')} – ${escapeHtml(clipCfg.endLabel || 'End')}</span>` : ''}
          </div>
          <div id="ref-video-jump-presets" style="display: flex; gap: 5px; flex-wrap: wrap; align-items: center;">
            <button type="button" class="btn btn-sm rp-video-jump-pill" onclick="window.seekActiveMediaPlayerByOffset(-30)">-30s</button>
            <button type="button" class="btn btn-sm rp-video-jump-pill" onclick="window.seekActiveMediaPlayerByOffset(30)">+30s</button>
            <span id="ref-video-dynamic-presets" style="display: inline-flex; gap: 5px; flex-wrap: wrap; align-items: center;">${initialPresetHtml}</span>
          </div>
        </div>
      `;

      if (isRefVideoYouTube) {
        let videoId = normalizedVidInfo.youtubeId || '';
        if (!videoId && url.includes('watch?v=')) videoId = url.split('watch?v=')[1]?.split('&')[0];
        else if (!videoId && url.includes('youtu.be/')) videoId = url.split('youtu.be/')[1]?.split('?')[0];
        else if (!videoId && url.includes('embed/')) videoId = url.split('embed/')[1]?.split('?')[0];
        else if (!videoId && url.includes('shorts/')) videoId = url.split('shorts/')[1]?.split('?')[0];
        const safeYtId = String(videoId || '').replace(/[^a-zA-Z0-9_-]/g, '');

        if (safeYtId) {
          mediaHtml = `
            <div style="position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; min-height: 0;">
              ${jumpBarHtml}
              <iframe id="ref-youtube-video-iframe" data-yt-id="${escapeHtml(safeYtId)}" src="https://www.youtube.com/embed/${encodeURIComponent(safeYtId)}?autoplay=1&enablejsapi=1&playsinline=1${ytClipQuery}&origin=${encodeURIComponent(window.location.origin)}" style="width:100%; flex:1; min-height:0; border:none;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
            </div>
          `;
        }
      } else if (isGoogleDriveOrDocsUrl(url)) {
        const proxiedVideoUrl = buildProtectedMediaProxyUrl(url, 'video');
        const directNativeVid = buildDirectNativeDownloadUrl(url, 'video');
        const effectiveVidSrc = (window.__RP_MEDIA_PROXY_AVAILABLE__ === false && directNativeVid && directNativeVid.url)
          ? directNativeVid.url
          : proxiedVideoUrl;
        mediaHtml = `
          <div style="position: relative; width: 100%; height: 100%; background: #000; display: flex; flex-direction: column; min-height: 0;" oncontextmenu="return false;">
            ${jumpBarHtml}
            <video id="ref-html5-video-player" controls autoplay playsinline controlsList="nodownload" disablePictureInPicture oncontextmenu="return false;" referrerpolicy="no-referrer" style="width:100%; flex:1; min-height:0; object-fit: contain;" src="${escapeHtml(effectiveVidSrc)}" onerror="document.getElementById('ref-protected-video-err') && (document.getElementById('ref-protected-video-err').style.display='flex');"></video>
            <div id="ref-protected-video-err" style="display:none; position:absolute; inset:0; align-items:center; justify-content:center; padding:24px; text-align:center; color:#e2e8f0; background:rgba(15,23,42,0.92); font-size:13px; flex-direction:column; gap:10px;">
              <i class="fa-solid fa-shield-halved" style="font-size:28px; color:#38bdf8;"></i>
              <strong>Protected video stream unavailable</strong>
              <span style="color:#94a3b8; max-width:380px;">Ensure this video is accessible as a direct stream (no Drive Preview frame is loaded so zero Drive "Shared" footprint is left).</span>
            </div>
          </div>
        `;
      } else if (url.match(/\.(mp4|webm|ogg|mov)(\?.*)?$/i) || normalizedVidInfo.sourceType === 'github' || normalizedVidInfo.sourceType === 'govt' || /^https?:\/\//i.test(url)) {
        const proxiedDirect = buildProtectedMediaProxyUrl(url, 'video');
        mediaHtml = `
          <div style="width:100%; height:100%; display:flex; flex-direction:column; background:#000; min-height: 0;" oncontextmenu="return false;">
            ${jumpBarHtml}
            <video id="ref-html5-video-player" controls autoplay playsinline controlsList="nodownload" disablePictureInPicture oncontextmenu="return false;" style="width:100%; flex:1; min-height:0; object-fit: contain;" src="${escapeHtml(proxiedDirect)}">
              Your browser does not support video playback.
            </video>
          </div>
        `;
      } else {
        mediaHtml = `
          <div style="position: relative; width: 100%; height: 100%; display:flex; align-items:center; justify-content:center; color:#cbd5e1; font-size:13px; padding:20px; text-align:center;">
            Unsupported media format.
          </div>
        `;
      }

      playerHost.innerHTML = mediaHtml;
      const toggleJumpBtn = document.getElementById('ref-video-toggle-jump-btn');
      if (toggleJumpBtn) {
        const hasJumpBar = Boolean(document.getElementById('ref-video-jump-toolbar'));
        toggleJumpBtn.style.display = hasJumpBar ? 'inline-flex' : 'none';
        toggleJumpBtn.innerHTML = '<i class="fa-solid fa-clock"></i> <span>Jump</span>';
        toggleJumpBtn.setAttribute('aria-expanded', 'false');
      }
      modal.classList.remove('hidden');
      modal.style.display = 'flex';

      // Automatically sync video duration from loaded video metadata & enforce Start/End clip bounds
      const html5Vid = document.getElementById('ref-html5-video-player');
      if (html5Vid) {
        if (typeof window.bindHtml5MediaClipBounds === 'function') {
          window.bindHtml5MediaClipBounds(html5Vid, clipCfg.startSec, clipCfg.endSec);
        }
        html5Vid.addEventListener('loadedmetadata', () => {
          if (html5Vid.duration && isFinite(html5Vid.duration) && html5Vid.duration > 0) {
            if (typeof window.updateRefVideoJumpPresets === 'function') {
              window.updateRefVideoJumpPresets(html5Vid.duration);
            }
            const mins = Math.max(1, Math.round(html5Vid.duration / 60));
            if (titleElem) titleElem.innerText = `${cleanTitle || 'Video Class'} (${mins} Mins)${clipLabelText}`;
            const matchedMat = (portalState.materialsData || []).find(m => m.ContentOrUrl === cleanRawUrl || m.Title === cleanTitle);
            if (matchedMat) {
              matchedMat.TimeLimit = String(mins);
              const badgeEl = document.getElementById(`vc-dur-badge-${matchedMat.ID}`);
              if (badgeEl) badgeEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${mins} Mins`;
            }
          }
        });
      } else if (url.includes('youtube.com') || url.includes('youtu.be')) {
        const ytId = extractYouTubeVideoId(url);
        if (ytId && typeof probeYouTubeVideoDuration === 'function') {
          probeYouTubeVideoDuration(ytId, (durSec) => {
            if (durSec && durSec > 0) {
              if (typeof window.updateRefVideoJumpPresets === 'function') {
                window.updateRefVideoJumpPresets(durSec);
              }
              const mins = Math.max(1, Math.round(durSec / 60));
              if (titleElem) titleElem.innerText = `${cleanTitle || 'Video Class'} (${mins} Mins)${clipLabelText}`;
              const matchedMat = (portalState.materialsData || []).find(m => m.ContentOrUrl === cleanRawUrl || m.Title === cleanTitle);
              if (matchedMat) {
                matchedMat.TimeLimit = String(mins);
                const badgeEl = document.getElementById(`vc-dur-badge-${matchedMat.ID}`);
                if (badgeEl) badgeEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${mins} Mins`;
              }
            }
          });
        }
      }

      enterImmersiveFullscreenLock('reference-video');
      renderGlobalWatermark();

      if (portalState.currentUser) {
        apiCall('logActivity', { userId: portalState.currentUser.userId, userName: portalState.currentUser.name, activityType: 'WATCH_VIDEO', details: title });
      }
      } finally {
        releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
    }

function buildDynamicMediaJumpTimestamps(durationSec) {
      const dur = Math.floor(Number(durationSec) || 0);
      if (!Number.isFinite(dur) || dur <= 15) return [];
      const maxJump = dur - 8;
      if (maxJump < 20) return [];
      if (dur < 180) {
        const rawSteps = [Math.floor(dur * 0.25), Math.floor(dur * 0.5), Math.floor(dur * 0.75)]
          .map((s) => Math.max(15, Math.round(s / 15) * 15))
          .filter((s) => s > 0 && s <= maxJump);
        return Array.from(new Set(rawSteps)).slice(0, 3);
      }
      const stdMarks = [60, 120, 300, 600, 900, 1200, 1800, 2700, 3600];
      const eligible = stdMarks.filter((s) => s <= maxJump && !(dur >= 420 && s === 60));
      if (eligible.length > 5) {
        const step = Math.ceil(eligible.length / 5);
        return eligible.filter((_, idx) => idx % step === 0).slice(0, 5);
      }
      return eligible;
    }

function buildMediaJumpPresetButtonsHtml(durationSec, pillClassName = 'rp-video-jump-pill') {
      const marks = buildDynamicMediaJumpTimestamps(durationSec);
      return marks.map((sec) => {
        const label = typeof window.formatSecondsAsMmSs === 'function'
          ? window.formatSecondsAsMmSs(sec)
          : formatAudioTimeMmSs(sec);
        return `<button type="button" class="btn btn-sm ${pillClassName}" onclick="window.seekActiveMediaPlayerToSeconds(${sec})">${escapeHtml(label)}</button>`;
      }).join('');
    }

window.updateRefVideoJumpPresets = function(durationSec) {
      const slot = document.getElementById('ref-video-dynamic-presets');
      if (slot) {
        slot.innerHTML = buildMediaJumpPresetButtonsHtml(durationSec, 'rp-video-jump-pill');
      }
    };

window.updateUniversalAudioJumpPresets = function(durationSec) {
      const dur = Number(durationSec) || 0;
      if (dur > 0) {
        window.__rpAudioMetadataDurationSec = Math.floor(dur);
        universalVirtualTotalSec = Math.floor(dur);
        const totEl = document.getElementById('universal-audio-tot-time');
        const sliderEl = document.getElementById('universal-audio-seek-slider');
        if (totEl) totEl.innerText = formatAudioTimeMmSs(dur);
        if (sliderEl) sliderEl.max = String(Math.max(1, Math.floor(dur)));
        const chipEl = document.getElementById('vc-audio-duration-chip');
        if (chipEl) {
          chipEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${escapeHtml(formatAudioTimeMmSs(dur))}`;
          chipEl.style.display = 'inline-flex';
        }
        const metaDurEl = document.getElementById('vc-audio-meta-duration');
        if (metaDurEl) metaDurEl.textContent = formatAudioTimeMmSs(dur);
      }
      const slot = document.getElementById('vc-audio-dynamic-jump-presets');
      if (slot) {
        slot.innerHTML = buildMediaJumpPresetButtonsHtml(dur, 'rp-video-jump-pill');
      }
    };

window.switchActiveRefVideoToAudio = function() {
      const meta = window._activeRefVideoMeta;
      if (!meta || !meta.url) {
        showToast('Audio mode is unavailable for this video.', 'warning');
        return;
      }
      closeReferenceVideoModal();
      if (typeof window.openUniversalMediaViewer === 'function') {
        window.openUniversalMediaViewer(meta.url, meta.title || 'Video Lecture', true, meta.materialId || '');
      }
    };

window.toggleRefVideoJumpToolbar = function() {
      const bar = document.getElementById('ref-video-jump-toolbar');
      const btn = document.getElementById('ref-video-toggle-jump-btn');
      if (!bar) return;
      const isHidden = bar.style.display === 'none' || !bar.style.display;
      bar.style.display = isHidden ? 'flex' : 'none';
      if (btn) {
        btn.innerHTML = isHidden
          ? '<i class="fa-solid fa-chevron-up"></i> <span>Hide Jump</span>'
          : '<i class="fa-solid fa-clock"></i> <span>Jump</span>';
        btn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      }
    };

window.downloadActiveRefVideo = function() {
      const meta = window._activeRefVideoDownloadMeta;
      if (!meta || !meta.url) {
        showToast('Download is not enabled for this video.');
        return;
      }
      if (typeof window.downloadItem === 'function') {
        window.downloadItem(meta.url, meta.title || 'Video Lecture', meta.accessLevel || 'public', meta.targetBatch || '', 'video', { materialId: meta.materialId || '' });
      }
    };

window.setActiveRefVideoSpeed = function(rawRate) {
      const rate = Math.max(0.5, Math.min(4.0, parseFloat(rawRate) || 1.0));
      const html5Vid = document.getElementById('ref-html5-video-player');
      if (html5Vid) {
        try {
          if ('preservesPitch' in html5Vid) html5Vid.preservesPitch = true;
          if ('mozPreservesPitch' in html5Vid) html5Vid.mozPreservesPitch = true;
          if ('webkitPreservesPitch' in html5Vid) html5Vid.webkitPreservesPitch = true;
          html5Vid.playbackRate = rate;
        } catch (_e) {
          try { html5Vid.playbackRate = Math.min(2.0, rate); } catch (_e2) {}
        }
        return;
      }
      const ytFrame = document.getElementById('ref-youtube-video-iframe');
      if (ytFrame && ytFrame.contentWindow) {
        const ytSafe = Math.max(0.25, Math.min(2.0, rate));
        ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [ytSafe] }), '*');
        if (rate > 2.0 && typeof showToast === 'function') {
          showToast('YouTube embeds support up to 2.0x natively; uploaded/proxied videos support up to 4.0x.');
        }
      }
    };

window.fallbackRefDriveVideoToPreview = function(previewUrl) {
      const safeUrl = String(previewUrl || '').trim();
      const playerHost = document.getElementById('ref-video-player-host') || document.getElementById('ref-video-modal-viewport');
      // Only fall back to credentialless Drive preview when the zero-footprint proxy is unavailable
      if (window.__RP_MEDIA_PROXY_AVAILABLE__ === false && safeUrl && /^https:\/\/drive\.google\.com\/file\/d\/[a-zA-Z0-9_-]+\/preview$/i.test(safeUrl) && playerHost) {
        playerHost.innerHTML = `
          <div style="position:relative; width:100%; height:100%; background:#000;">
            <iframe id="ref-drive-video-iframe" credentialless referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" src="${escapeHtml(safeUrl)}" style="width:100%; height:100%; border:none; display:block; background:#000;" allow="autoplay; fullscreen" allowfullscreen></iframe>
            <div style="position:absolute; top:0; right:0; width:58px; height:56px; background:#000; z-index:20; pointer-events:auto;" aria-hidden="true"></div>
          </div>
        `;
        renderGlobalWatermark();
        return;
      }
      const errEl = document.getElementById('ref-protected-video-err');
      if (errEl) errEl.style.display = 'flex';
    };

window.openActiveRefVideoAttachedPdf = function() {
      const pdfInfo = window._activeRefVideoAttachedPdf;
      if (!pdfInfo || (!pdfInfo.url && !pdfInfo.id)) {
        showToast('No lecture PDF attached to this video.');
        return;
      }
      // Pause active lecture video cleanly so audio doesn't keep playing behind the PDF reader
      try {
        const html5Vid = document.getElementById('ref-html5-video-player');
        if (html5Vid && !html5Vid.paused && typeof html5Vid.pause === 'function') {
          html5Vid.pause();
        }
        const ytIframe = document.getElementById('ref-youtube-video-iframe');
        if (ytIframe && ytIframe.contentWindow) {
          ytIframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
        }
        if (document.fullscreenElement && document.fullscreenElement !== document.documentElement) {
          document.exitFullscreen().catch(() => {});
        }
      } catch (_pauseErr) {}
      const pdfOpts = {
        materialId: pdfInfo.id || '',
        preferAttachedPdf: true,
        ...(pdfInfo.pdfDownloadable !== undefined ? { allowDownloadOverride: pdfInfo.pdfDownloadable } : {})
      };
      if (typeof openPdfModal === 'function') {
        openPdfModal(pdfInfo.url || '', pdfInfo.title, pdfInfo.accessLevel || 'user', pdfInfo.targetBatch || '', pdfOpts);
      } else if (typeof window.openModal === 'function') {
        window.openModal(pdfInfo.url || '', pdfInfo.title, pdfInfo.accessLevel || 'user', pdfInfo.targetBatch || '', pdfOpts);
      }
    };

window.toggleEmbeddedImageToolsBar = function(forceShow) {
      const drawer = document.getElementById('embedded-image-tools-drawer');
      const btn = document.getElementById('embedded-image-tools-toggle-btn');
      if (!drawer) return;
      const isHidden = drawer.style.display === 'none' || !drawer.style.display;
      const showNext = typeof forceShow === 'boolean' ? forceShow : isHidden;
      drawer.style.display = showNext ? 'flex' : 'none';
      if (btn) {
        btn.innerHTML = showNext
          ? '<i class="fa-solid fa-chevron-up"></i> <span>Hide Tools</span>'
          : '<i class="fa-solid fa-sliders"></i> <span>Tools</span>';
        btn.classList.toggle('btn-primary', showNext);
        btn.classList.toggle('btn-secondary', !showNext);
      }
    };

window.toggleReaderToolsBar = function(forceShow) {
      const drawer = document.getElementById('reader-tools-drawer');
      const btn = document.getElementById('reader-tools-toggle-btn');
      if (!drawer) return;
      const isHidden = drawer.style.display === 'none' || !drawer.style.display;
      const showNext = typeof forceShow === 'boolean' ? forceShow : isHidden;
      drawer.style.display = showNext ? 'flex' : 'none';
      if (btn) {
        btn.innerHTML = showNext
          ? '<i class="fa-solid fa-chevron-up"></i> <span>Hide Tools</span>'
          : '<i class="fa-solid fa-sliders"></i> <span>Tools</span>';
        btn.classList.toggle('btn-primary', showNext);
        btn.classList.toggle('btn-secondary', !showNext);
      }
    };

window.toggleCompactViewerChrome = function(viewerType, hideBar) {
      if (viewerType === 'embedded-image') {
        const bar = document.getElementById('embedded-image-top-bar');
        const pill = document.getElementById('embedded-image-restore-pill');
        const drawer = document.getElementById('embedded-image-tools-drawer');
        if (bar) bar.style.display = hideBar ? 'none' : 'flex';
        if (pill) pill.style.display = hideBar ? 'flex' : 'none';
        if (hideBar && drawer) {
          drawer.style.display = 'none';
          if (typeof window.toggleEmbeddedImageToolsBar === 'function') window.toggleEmbeddedImageToolsBar(false);
        }
        const img = document.getElementById('embedded-modal-img');
        if (img && customImageZoomLevel === 1) {
          img.style.maxHeight = hideBar ? 'calc(100% - 8px)' : 'calc(100% - 8px)';
        }
      } else if (viewerType === 'reader') {
        const bar = document.getElementById('reader-modal-top-bar');
        const pill = document.getElementById('reader-restore-pill');
        const drawer = document.getElementById('reader-tools-drawer');
        if (bar) bar.style.display = hideBar ? 'none' : 'flex';
        if (pill) pill.style.display = hideBar ? 'flex' : 'none';
        if (hideBar && drawer) {
          drawer.style.display = 'none';
          if (typeof window.toggleReaderToolsBar === 'function') window.toggleReaderToolsBar(false);
        }
        if (!customPdfDoc) {
          applyFallbackPdfZoomLayout();
        }
      }
    };

export function closeReferenceVideoModal() {
      const modal = document.getElementById('reference-video-modal');
      const playerHost = document.getElementById('ref-video-player-host');
      const viewport = document.getElementById('ref-video-modal-viewport');
      try {
        const html5Vid = document.getElementById('ref-html5-video-player');
        if (html5Vid && typeof html5Vid.pause === 'function') html5Vid.pause();
      } catch (_pErr) {}
      window._activeRefVideoAttachedPdf = null;
      window._activeRefVideoMeta = null;
      if (playerHost) playerHost.innerHTML = '';
      else if (viewport) viewport.innerHTML = '';
      if (modal) modal.style.display = 'none';
      exitImmersiveFullscreenLock('reference-video');
    }

export function extractYouTubeVideoId(url) {
      if (!url) return '';
      if (url.includes('watch?v=')) return url.split('watch?v=')[1]?.split('&')[0] || '';
      if (url.includes('youtu.be/')) return url.split('youtu.be/')[1]?.split('?')[0] || '';
      if (url.includes('embed/')) return url.split('embed/')[1]?.split('?')[0] || '';
      if (url.includes('shorts/')) return url.split('shorts/')[1]?.split('?')[0] || '';
      return '';
    }

export let universalAudioTimeSyncInterval = null;

export let universalVirtualElapsedSec = 0;

export let universalVirtualTotalSec = 0;

export let universalVirtualPlaying = false;

export function formatAudioTimeMmSs(secVal) {
      const s = Math.max(0, Math.floor(Number(secVal) || 0));
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
    }

export function startUniversalAudioTimeBarSync() {
      if (universalAudioTimeSyncInterval) clearInterval(universalAudioTimeSyncInterval);
      universalVirtualElapsedSec = 0;
      universalVirtualPlaying = false;
      window.__rpUniversalYtCurrentSec = 0;
      window.__rpUniversalYtDurationSec = 0;
      window.__rpUniversalYtPlaying = false;

      // Bind YouTube postMessage listener once to receive real currentTime, duration & playerState
      if (!window.__rpUniversalYtMsgListenerBound) {
        window.__rpUniversalYtMsgListenerBound = true;
        window.addEventListener('message', (evt) => {
          try {
            if (!evt || typeof evt.data !== 'string' || !evt.origin) return;
            const ytHost = new URL(evt.origin).hostname.toLowerCase();
            if (ytHost !== 'www.youtube.com' && ytHost !== 'youtube.com' && ytHost !== 'www.youtube-nocookie.com' && ytHost !== 'youtube-nocookie.com') return;
            const parsed = JSON.parse(evt.data);
            if (!parsed || !parsed.info) return;
            const hiddenYt = document.getElementById('hidden-youtube-audio');
            if (!hiddenYt) return;
            if (typeof parsed.info.currentTime === 'number' && parsed.info.currentTime >= 0) {
              window.__rpUniversalYtCurrentSec = parsed.info.currentTime;
              universalVirtualElapsedSec = parsed.info.currentTime;
            }
            if (typeof parsed.info.duration === 'number' && parsed.info.duration > 0) {
              const prevYtDur = Number(window.__rpUniversalYtDurationSec || 0);
              window.__rpUniversalYtDurationSec = parsed.info.duration;
              universalVirtualTotalSec = Math.floor(parsed.info.duration);
              if (Math.abs(prevYtDur - parsed.info.duration) >= 1 && typeof window.updateUniversalAudioJumpPresets === 'function') {
                window.updateUniversalAudioJumpPresets(parsed.info.duration);
              }
            }
            if (typeof parsed.info.playerState === 'number') {
              // 1 = playing, 2 = paused, 0 = ended
              const isNowPlaying = parsed.info.playerState === 1;
              if (parsed.info.playerState === 1 || parsed.info.playerState === 2 || parsed.info.playerState === 0) {
                window.__rpUniversalYtPlaying = isNowPlaying;
                universalVirtualPlaying = isNowPlaying;
                if (typeof window.syncUniversalAudioPlayPauseUI === 'function') {
                  window.syncUniversalAudioPlayPauseUI(isNowPlaying);
                }
              }
            }
          } catch (_e) {}
        });
      }

      const ytFrame = document.getElementById('hidden-youtube-audio');
      if (ytFrame && ytFrame.contentWindow) {
        const pingListen = () => {
          try {
            ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
          } catch (_e) {}
        };
        setTimeout(pingListen, 450);
        setTimeout(pingListen, 1400);
      }

      universalAudioTimeSyncInterval = setInterval(() => {
        const modal = document.getElementById('reader-modal');
        if (!modal || modal.style.display === 'none') {
          clearInterval(universalAudioTimeSyncInterval);
          universalAudioTimeSyncInterval = null;
          return;
        }
        const mediaEl = document.getElementById('universal-audio-player');
        const curEl = document.getElementById('universal-audio-cur-time');
        const totEl = document.getElementById('universal-audio-tot-time');
        const sliderEl = document.getElementById('universal-audio-seek-slider');
        const fillEl = document.getElementById('universal-audio-seek-fill');
        if (!curEl || !totEl || !sliderEl) return;

        if (mediaEl && typeof mediaEl.currentTime === 'number') {
          const cur = mediaEl.currentTime || 0;
          const dur = (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0)
            ? mediaEl.duration
            : Number(window.__rpAudioMetadataDurationSec || 0);
          curEl.innerText = formatAudioTimeMmSs(cur);
          totEl.innerText = dur > 0 ? formatAudioTimeMmSs(dur) : '--:--';
          if (dur > 0 && !window.__rpUniversalAudioScrubbing) {
            sliderEl.max = String(Math.floor(dur));
            sliderEl.value = String(Math.floor(cur));
            if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, (cur / dur) * 100))}%`;
          }
          if (typeof window.syncUniversalAudioPlayPauseUI === 'function') {
            window.syncUniversalAudioPlayPauseUI(!mediaEl.paused && !mediaEl.ended);
          }
        } else {
          const ytDur = Number(window.__rpUniversalYtDurationSec || 0);
          const effectiveDur = ytDur > 0 ? ytDur : Number(window.__rpAudioMetadataDurationSec || universalVirtualTotalSec || 0);
          if (universalVirtualPlaying) {
            universalVirtualElapsedSec = effectiveDur > 0
              ? Math.min(effectiveDur, universalVirtualElapsedSec + 0.5)
              : (universalVirtualElapsedSec + 0.5);
          }
          const cur = universalVirtualElapsedSec;
          curEl.innerText = formatAudioTimeMmSs(cur);
          totEl.innerText = effectiveDur > 0 ? formatAudioTimeMmSs(effectiveDur) : '--:--';
          if (!window.__rpUniversalAudioScrubbing) {
            if (effectiveDur > 0) {
              sliderEl.max = String(Math.max(1, Math.floor(effectiveDur)));
              sliderEl.value = String(Math.min(Math.floor(effectiveDur), Math.floor(cur)));
              if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, (cur / Math.max(1, effectiveDur)) * 100))}%`;
            } else {
              sliderEl.value = '0';
              if (fillEl) fillEl.style.width = '0%';
            }
          }
          if (typeof window.syncUniversalAudioPlayPauseUI === 'function') {
            window.syncUniversalAudioPlayPauseUI(Boolean(universalVirtualPlaying));
          }
        }
      }, 500);
    }

window.syncUniversalAudioPlayPauseUI = function(isPlaying) {
      const btn = document.getElementById('vc-audio-play-pause-btn');
      const eq = document.getElementById('vc-audio-eq-visualizer');
      if (eq) eq.classList.toggle('rp-eq-paused', !isPlaying);
      if (!btn) return;
      if (isPlaying) {
        btn.className = 'btn btn-warning btn-sm';
        btn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
        btn.setAttribute('data-playing', '1');
      } else {
        btn.className = 'btn btn-success btn-sm';
        btn.innerHTML = '<i class="fa-solid fa-play"></i> Play';
        btn.setAttribute('data-playing', '0');
      }
    };

window.toggleUniversalAudioModePlayPause = function() {
      const mediaEl = document.getElementById('universal-audio-player');
      if (mediaEl && typeof mediaEl.play === 'function') {
        if (mediaEl.paused || mediaEl.ended) {
          mediaEl.play().catch(() => {});
          window.syncUniversalAudioPlayPauseUI(true);
        } else {
          mediaEl.pause();
          window.syncUniversalAudioPlayPauseUI(false);
        }
        return;
      }
      const btn = document.getElementById('vc-audio-play-pause-btn');
      const currentlyPlaying = btn ? btn.getAttribute('data-playing') === '1' : Boolean(universalVirtualPlaying);
      if (currentlyPlaying) {
        sendYouTubeAudioCommand('pauseVideo');
        universalVirtualPlaying = false;
        window.__rpUniversalYtPlaying = false;
        window.syncUniversalAudioPlayPauseUI(false);
      } else {
        sendYouTubeAudioCommand('playVideo');
        universalVirtualPlaying = true;
        window.__rpUniversalYtPlaying = true;
        window.syncUniversalAudioPlayPauseUI(true);
      }
    };

export function seekUniversalAudioTimeline(targetSecValue) {
      const targetSec = Math.max(0, parseFloat(targetSecValue) || 0);
      const mediaEl = document.getElementById('universal-audio-player');
      const sliderEl = document.getElementById('universal-audio-seek-slider');
      const fillEl = document.getElementById('universal-audio-seek-fill');
      if (mediaEl && typeof mediaEl.currentTime === 'number') {
        try { mediaEl.currentTime = targetSec; } catch (e) {}
      } else {
        universalVirtualElapsedSec = Math.floor(targetSec);
        window.__rpUniversalYtCurrentSec = Math.floor(targetSec);
        sendYouTubeAudioCommand('seekTo', [Math.floor(targetSec), true]);
      }
      const curEl = document.getElementById('universal-audio-cur-time');
      if (curEl) curEl.innerText = formatAudioTimeMmSs(targetSec);
      const maxVal = sliderEl ? Math.max(1, parseFloat(sliderEl.max) || 1) : 1;
      if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, (targetSec / maxVal) * 100))}%`;
    }

export function skipUniversalAudioSeconds(deltaSec) {
      const mediaEl = document.getElementById('universal-audio-player');
      if (mediaEl && typeof mediaEl.currentTime === 'number') {
        const nextSec = Math.max(0, (mediaEl.currentTime || 0) + deltaSec);
        seekUniversalAudioTimeline(nextSec);
      } else {
        const nextSec = Math.max(0, universalVirtualElapsedSec + deltaSec);
        seekUniversalAudioTimeline(nextSec);
      }
    }

export function isActiveDictationTtsSource() {
      const voiceSel = document.getElementById('tts-voice-mode-select');
      const mode = voiceSel ? String(voiceSel.value || '').trim().toLowerCase() : 'cloud_url';
      if (mode === 'human' || mode === 'computer') return true;
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      return Boolean(audioEl && audioEl.dataset && audioEl.dataset.useTtsFallback === 'true');
    }

export function isActiveDictationYouTubeSource() {
      if (isActiveDictationTtsSource()) return false;
      const voiceSel = document.getElementById('tts-voice-mode-select');
      const mode = voiceSel ? String(voiceSel.value || '').trim().toLowerCase() : 'cloud_url';
      if (mode === 'record_mic') return false;
      const ytEl = document.getElementById('stenoshala-youtube-audio') || document.getElementById('hidden-youtube-audio');
      if (ytEl) return true;
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      if (audioEl && audioEl.dataset && audioEl.dataset.useTtsFallback !== 'true') {
        const src = audioEl.querySelector('source')?.getAttribute('src') || audioEl.getAttribute('src') || '';
        if (src) return false;
      }
      const curUrl = String(window.currentAdminAudioCloudUrl || '').trim();
      if (!curUrl) return false;
      const info = classifyAndConvertVoiceMediaUrl(curUrl);
      return Boolean(info && info.isYouTube);
    }

export function syncDictationWpmOptionsAndBounds(opts = {}) {
      const baseWpm = Math.max(40, Math.min(250, Math.round(Number(window.detectedSourceAudioBaseWpm || 80))));
      const isYt = typeof opts.isYouTube === 'boolean' ? opts.isYouTube : isActiveDictationYouTubeSource();
      const isTts = typeof opts.isTtsMode === 'boolean' ? opts.isTtsMode : isActiveDictationTtsSource();
      const bounds = buildAllowedDictationWpmOptions(baseWpm, isYt, isTts);

      let targetWpm = opts.preferBaseWpm
        ? bounds.defaultWpm
        : clampDictationWpmForSource(currentDictationWpm || bounds.defaultWpm, baseWpm, isYt, isTts);
      currentDictationWpm = targetWpm;

      const buildOptionSet = (listBounds) => {
        const set = new Set(listBounds.options);
        if (targetWpm >= listBounds.minWpm && targetWpm <= listBounds.maxWpm) {
          set.add(targetWpm);
        }
        return Array.from(set).sort((a, b) => a - b);
      };

      const mainSelect = document.getElementById('audio-tab-target-wpm-select');
      if (mainSelect) {
        const finalOpts = buildOptionSet(bounds);
        mainSelect.innerHTML = finalOpts
          .map((w) => `<option value="${w}" ${w === targetWpm ? 'selected' : ''}>${w} WPM</option>`)
          .join('');
        mainSelect.value = String(targetWpm);
        mainSelect.title = bounds.isYouTubeCapped
          ? `YouTube supports up to 2.0x (${bounds.maxWpm} WPM for ${bounds.baseWpm} WPM base)`
          : `Target Dictation Speed (up to ${bounds.maxWpm} WPM)`;
      }

      const pyrMaxEl = document.getElementById('pyramid-target-max-wpm');
      if (pyrMaxEl) {
        pyrMaxEl.max = String(bounds.isYouTubeCapped ? bounds.maxWpm : 250);
        const curPyr = parseInt(pyrMaxEl.value || '120', 10);
        if (bounds.isYouTubeCapped && Number.isFinite(curPyr) && curPyr > bounds.maxWpm) {
          pyrMaxEl.value = String(bounds.maxWpm);
          if (typeof window.updatePyramidConfigFromInputs === 'function') {
            try { window.updatePyramidConfigFromInputs(); } catch (_pErr) {}
          }
        }
      }

      updateSyncAudioWpmUI();
      return bounds;
    }

window.syncDictationWpmOptionsAndBounds = syncDictationWpmOptionsAndBounds;

export function stepDictationWpmBy5(delta = 5) {
      const baseWpm = Math.max(40, Math.min(250, Math.round(Number(window.detectedSourceAudioBaseWpm || 80))));
      const isYt = isActiveDictationYouTubeSource();
      const isTts = isActiveDictationTtsSource();
      const bounds = buildAllowedDictationWpmOptions(baseWpm, isYt, isTts);
      const cur = typeof currentDictationWpm !== 'undefined' && currentDictationWpm ? Number(currentDictationWpm) : bounds.defaultWpm;
      const stepped = Math.round((cur + delta) / 5) * 5;
      const nextWpm = clampDictationWpmForSource(stepped, baseWpm, isYt, isTts);
      window.__rpUserManuallyChangedWpm = true;
      setSyncedTargetWpmPace(nextWpm);
    }

window.isAudioSpeedSyncedWithWpm = true;

window.detectedSourceAudioBaseWpm = 80;

export function detectBaseWpmFromAudioItem(item, audioDurationSeconds = 0) {
      if (!item) return 80;

      // 1. TOP PRIORITY: Explicit admin-entered recorded audio base WPM (1.0x = recorded speed)
      let explicitBase = parseFloat(item.AudioBaseWpm ?? item.audioBaseWpm ?? item.BaseWpm ?? item.baseWpm ?? 0) || 0;
      if (!explicitBase && item.ExtraMetaJson) {
        try {
          const parsedMeta = typeof item.ExtraMetaJson === 'string' ? JSON.parse(item.ExtraMetaJson) : item.ExtraMetaJson;
          explicitBase = parseFloat(parsedMeta?.AudioBaseWpm ?? parsedMeta?.audioBaseWpm ?? parsedMeta?.BaseWpm ?? parsedMeta?.baseWpm ?? 0) || 0;
        } catch (_mErr) {}
      }
      if (explicitBase >= 40 && explicitBase <= 250) {
        return Math.round(explicitBase);
      }

      const rawThumb = item.ThumbnailUrl !== undefined && item.ThumbnailUrl !== null ? String(item.ThumbnailUrl) : '';
      const rawContent = item.ContentOrUrl !== undefined && item.ContentOrUrl !== null ? String(item.ContentOrUrl) : '';
      const passage = (rawThumb && rawThumb !== '-' && !rawThumb.startsWith('http'))
        ? rawThumb
        : (rawContent && !rawContent.startsWith('http') ? rawContent : '');
      const wordCount = passage ? passage.trim().split(/\s+/).filter(Boolean).length : 0;

      if (audioDurationSeconds > 8 && wordCount >= 15) {
        const calcWpm = Math.round(wordCount / (audioDurationSeconds / 60));
        if (calcWpm >= 40 && calcWpm <= 250) {
          return calcWpm;
        }
      }

      const combinedTitle = `${item.Title || ''} ${item.Subtab || ''} ${item.Category || ''}`;
      const match = combinedTitle.match(/(\d{2,3})\s*wpm/i);
      if (match && match[1]) {
        const parsed = parseInt(match[1], 10);
        if (parsed >= 40 && parsed <= 250) return parsed;
      }
      return 80;
    }

export function updateSyncAudioWpmUI() {
      const isSyncOn = window.isAudioSpeedSyncedWithWpm !== false;
      const baseWpm = Math.max(40, Math.min(250, Math.round(Number(window.detectedSourceAudioBaseWpm || 80))));
      const isYt = isActiveDictationYouTubeSource();
      const isTts = isActiveDictationTtsSource();
      const bounds = buildAllowedDictationWpmOptions(baseWpm, isYt, isTts);
      const targetWpm = typeof currentDictationWpm !== 'undefined' && currentDictationWpm
        ? clampDictationWpmForSource(currentDictationWpm, baseWpm, isYt, isTts)
        : bounds.defaultWpm;
      const alignedRate = isSyncOn ? Number((targetWpm / baseWpm).toFixed(2)) : 1.0;

      const headerToggle = document.getElementById('audio-tab-sync-wpm-toggle');
      if (headerToggle) headerToggle.checked = isSyncOn;

      const headerPill = document.getElementById('audio-wpm-sync-status-pill');
      if (headerPill) {
        headerPill.innerText = isSyncOn ? `${targetWpm} WPM` : '1.0x Base';
        headerPill.style.color = isSyncOn ? 'var(--primary)' : '#64748b';
      }

      const headerSelect = document.getElementById('audio-tab-target-wpm-select');
      if (headerSelect) {
        const hasOpt = Array.from(headerSelect.options).some(o => parseInt(o.value, 10) === targetWpm);
        if (!hasOpt && targetWpm >= bounds.minWpm && targetWpm <= bounds.maxWpm) {
          const opt = document.createElement('option');
          opt.value = String(targetWpm);
          opt.textContent = `${targetWpm} WPM`;
          headerSelect.appendChild(opt);
        }
        headerSelect.value = String(targetWpm);
      }

      const slider60140 = document.getElementById('audio-custom-wpm-slider-60-140');
      if (slider60140 && targetWpm >= 60 && targetWpm <= 140) {
        slider60140.value = String(targetWpm);
      }
      const badge60140 = document.getElementById('audio-custom-wpm-slider-badge');
      if (badge60140) {
        badge60140.innerText = `${targetWpm} WPM`;
      }

      const baseLabel = document.getElementById('audio-tab-source-base-wpm-label');
      const liveCapState = window.__rpLastActualPlaybackState || null;
      const isYtCappedNow = Boolean(liveCapState && liveCapState.isCappedByYouTube && liveCapState.requestedWpm === targetWpm);
      if (baseLabel) {
        baseLabel.innerText = isSyncOn
          ? (isYtCappedNow
              ? `Base: ${baseWpm} WPM · Max ${bounds.maxWpm} WPM (2.0x limit)`
              : (bounds.isYouTubeCapped
                  ? `Base: ${baseWpm} WPM · ${alignedRate}x (Max ${bounds.maxWpm} WPM)`
                  : `Base: ${baseWpm} WPM → ${targetWpm} WPM (${alignedRate}x)`))
          : `Sync Off (1.0x Base: ${baseWpm} WPM)`;
      }

      document.querySelectorAll('.modal-sync-wpm-toggle').forEach(chk => {
        chk.checked = isSyncOn;
      });
      document.querySelectorAll('.modal-sync-wpm-pill').forEach(p => {
        p.innerText = isSyncOn ? 'ACTIVE' : 'MANUAL';
        p.style.background = isSyncOn ? '#10b981' : '#64748b';
      });
      document.querySelectorAll('.modal-source-base-wpm-info').forEach(info => {
        info.innerHTML = isSyncOn
          ? (isYtCappedNow
              ? `Source Base: <strong>${baseWpm} WPM</strong> → <span style="color:#d97706;">Actual: <strong>${liveCapState.actualWpm} WPM (Max 2.0x Limit)</strong></span>`
              : `Source Base: <strong>${baseWpm} WPM</strong> → Pace Rate: <strong>${alignedRate}x</strong> (Pitch-Preserved)`)
          : `Sync Disabled — Playing at Native 1.00x Recording Rate (Base: ${baseWpm} WPM)`;
      });
    }

export function toggleSyncAudioSpeedWithWpm(isChecked, sourceEl = null) {
      window.isAudioSpeedSyncedWithWpm = Boolean(isChecked);
      const baseWpm = window.detectedSourceAudioBaseWpm || 80;
      const targetWpm = typeof currentDictationWpm !== 'undefined' && currentDictationWpm ? currentDictationWpm : baseWpm;
      updateSyncAudioWpmUI();

      if (window.isAudioSpeedSyncedWithWpm) {
        const rate = Number((targetWpm / baseWpm).toFixed(4));
        setAudioSpeed(rate, null, targetWpm);
        showToast(`✅ Sync Audio Speed with WPM enabled (${targetWpm} WPM aligned to ${baseWpm} WPM base)`);
      } else {
        const audioIds = ['universal-audio-player', 'active-audio-exam-player', 'stenoshala-dictation-audio'];
        audioIds.forEach(id => {
          const audioElem = document.getElementById(id);
          if (audioElem) audioElem.playbackRate = 1.0;
        });
        sendYouTubeAudioCommand('setPlaybackRate', [1.0]);
        showToast('⏸️ Sync Audio Speed with WPM paused (Playing at native 1.0x audio rate)');
      }
      if (typeof logPortalAction === 'function') {
        logPortalAction('AUDIO_WPM_SYNC_TOGGLE', `Toggled Sync Audio Speed with WPM: ${window.isAudioSpeedSyncedWithWpm ? 'ON' : 'OFF'} (Target: ${targetWpm} WPM, Base: ${baseWpm} WPM)`);
      }
    }

export function setSyncedTargetWpmPace(wpmVal) {
      const baseWpm = Math.max(40, Math.min(250, Math.round(Number(window.detectedSourceAudioBaseWpm || 80))));
      const isYt = isActiveDictationYouTubeSource();
      const isTts = isActiveDictationTtsSource();
      const targetWpm = clampDictationWpmForSource(parseInt(wpmVal, 10) || baseWpm, baseWpm, isYt, isTts);
      currentDictationWpm = targetWpm;
      const rate = window.isAudioSpeedSyncedWithWpm !== false
        ? Number((targetWpm / baseWpm).toFixed(4))
        : Number((targetWpm / 80).toFixed(4));
      setAudioSpeed(rate, null, targetWpm);
      updateSyncAudioWpmUI();
    }

export function sendYouTubeAudioCommand(funcName, argsArray = []) {
      const ytFrames = [
        document.getElementById('hidden-youtube-audio'),
        document.getElementById('stenoshala-youtube-audio')
      ];
      ytFrames.forEach(iframe => {
        if (iframe && iframe.contentWindow) {
          iframe.contentWindow.postMessage(JSON.stringify({
            event: 'command',
            func: funcName,
            args: argsArray
          }), '*');
        }
      });
    }

export function _getActiveAudioSessionMaterialId() {
      const it = portalState.pendingAudioDictationItem || window._activeAudioDictationMaterialItem || null;
      return it ? String(it.ID || it.id || it.Title || '').trim() : '';
    }

export function _getAuthoritativeDictationPlaybackRate() {
      const baseWpm = (window.isAudioSpeedSyncedWithWpm !== false && window.detectedSourceAudioBaseWpm) ? Number(window.detectedSourceAudioBaseWpm) : 80;
      const targetWpm = Math.max(40, Math.min(320, Number(currentDictationWpm || baseWpm || 80)));
      const surgeDelta = window.isVariableSpeedDictationEnabled ? (Number(window._activeSurgeWpmDelta) || 0) : 0;
      const effectiveWpm = Math.max(40, Math.min(320, targetWpm + surgeDelta));
      const rate = window.isAudioSpeedSyncedWithWpm !== false
        ? (effectiveWpm / Math.max(40, baseWpm))
        : 1.0;
      return Math.max(0.45, Math.min(4.0, Number(rate.toFixed(4))));
    }
window._getAuthoritativeDictationPlaybackRate = _getAuthoritativeDictationPlaybackRate;

export function _saveActiveAudioSessionState() {
      try {
        if (window.activeScheduledLiveTestObj) return;
        const matId = _getActiveAudioSessionMaterialId();
        if (!matId) return;
        const modal = document.getElementById('active-test-modal');
        if (!modal || modal.style.display === 'none' || modal.classList.contains('hidden')) return;
        const dictAudio = document.getElementById('stenoshala-dictation-audio');
        const stWp = window.__rpWordPauseState || {};
        const payload = {
          materialId: matId,
          targetWpm: Math.max(40, Math.min(320, Number(currentDictationWpm || 80))),
          baseWpm: Math.max(40, Math.min(250, Number(window.detectedSourceAudioBaseWpm || 80))),
          syncEnabled: window.isAudioSpeedSyncedWithWpm !== false,
          userChangedWpm: Boolean(window.__rpUserManuallyChangedWpm),
          trackIndex: Math.max(0, Number(window.activeDictationTrackIndex || 0)),
          currentTimeSec: dictAudio && isFinite(dictAudio.currentTime) ? Number(dictAudio.currentTime.toFixed(2)) : 0,
          fromWord: Number(stWp.fromWord || 1),
          toWord: Number(stWp.toWord || 0),
          targetWords: Number(stWp.targetWords || 0),
          savedAt: Date.now()
        };
        localStorage.setItem('rp_active_audio_session_v1', JSON.stringify(payload));
      } catch (_sErr) {}
    }

export function _readSavedAudioSessionState(materialId) {
      try {
        const cleanId = String(materialId || '').trim();
        if (!cleanId) return null;
        const raw = localStorage.getItem('rp_active_audio_session_v1');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || String(parsed.materialId || '').trim() !== cleanId) return null;
        if (!parsed.savedAt || (Date.now() - Number(parsed.savedAt)) > 24 * 60 * 60 * 1000) return null;
        return parsed;
      } catch (_rErr) {
        return null;
      }
    }

export function _reapplyAuthoritativeDictationSpeed(_reason = '') {
      const rate = _getAuthoritativeDictationPlaybackRate();
      const baseWpm = (window.isAudioSpeedSyncedWithWpm !== false && window.detectedSourceAudioBaseWpm) ? Number(window.detectedSourceAudioBaseWpm) : 80;
      const computedWpm = Math.max(40, Math.min(320, Number(currentDictationWpm || baseWpm || 80)));
      const audioIds = ['universal-audio-player', 'active-audio-exam-player', 'stenoshala-dictation-audio'];
      let hasHtml5 = false;
      audioIds.forEach(id => {
        const audioElem = document.getElementById(id);
        if (audioElem && audioElem.dataset.useTtsFallback !== 'true') {
          hasHtml5 = true;
          try {
            if ('preservesPitch' in audioElem) audioElem.preservesPitch = true;
            if ('mozPreservesPitch' in audioElem) audioElem.mozPreservesPitch = true;
            if ('webkitPreservesPitch' in audioElem) audioElem.webkitPreservesPitch = true;
            audioElem.dataset.rpEnforcingRate = 'true';
            audioElem.defaultPlaybackRate = rate;
            if (Math.abs(Number(audioElem.playbackRate || 1) - rate) > 0.004) {
              audioElem.playbackRate = rate;
            }
          } catch (_e) {
            try {
              const fbRate = Math.max(0.5, Math.min(2.0, rate));
              audioElem.defaultPlaybackRate = fbRate;
              audioElem.playbackRate = fbRate;
            } catch (_e2) {}
          } finally {
            setTimeout(() => { try { delete audioElem.dataset.rpEnforcingRate; } catch (_d) {} }, 90);
          }
        }
      });
      const ytFrame = document.getElementById('stenoshala-youtube-audio') || document.getElementById('hidden-youtube-audio');
      if (ytFrame && !hasHtml5) {
        const ytRate = Math.max(0.25, Math.min(2.0, rate));
        sendYouTubeAudioCommand('setPlaybackRate', [ytRate]);
      }
      if (typeof updateSyncAudioWpmUI === 'function') updateSyncAudioWpmUI();
      if (typeof window.updateDictationClipDurationDisplay === 'function') {
        window.updateDictationClipDurationDisplay();
      }
      window.__rpLastActualPlaybackState = {
        ...(window.__rpLastActualPlaybackState || {}),
        requestedWpm: computedWpm,
        requestedRate: rate,
        baseWpm
      };
    }
window._reapplyAuthoritativeDictationSpeed = _reapplyAuthoritativeDictationSpeed;

if (typeof window !== 'undefined' && !window.__rpAudioVisibilityGuardBound) {
      window.__rpAudioVisibilityGuardBound = true;
      const onWakeResumeAudioRate = () => {
        if (document.visibilityState === 'hidden') {
          _saveActiveAudioSessionState();
          return;
        }
        const dictAudio = document.getElementById('stenoshala-dictation-audio');
        const ytAudio = document.getElementById('stenoshala-youtube-audio');
        if (dictAudio || ytAudio) {
          if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
            window.applyCurrentWpmSurgeRate(false);
          }
          _reapplyAuthoritativeDictationSpeed('visibility_resume');
          setTimeout(() => {
            if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
              window.applyCurrentWpmSurgeRate(false);
            }
            _reapplyAuthoritativeDictationSpeed('visibility_resume_delayed');
          }, 250);
          if (dictAudio && dictAudio.dataset.rpSessionStarted === 'true' && dictAudio.dataset.rpUserPaused !== 'true' && dictAudio.paused && !dictAudio.ended && !window.rpAudioSessionEndedByLimit && !(window.__rpWordPauseState && window.__rpWordPauseState.pausedAtLimit) && !(window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce)) {
            dictAudio.dataset.skipNextAutoBeep = 'true';
            dictAudio.play().catch(() => {});
          }
        }
      };
      document.addEventListener('visibilitychange', onWakeResumeAudioRate);
      window.addEventListener('pageshow', onWakeResumeAudioRate);
      window.addEventListener('pagehide', _saveActiveAudioSessionState);
      window.addEventListener('beforeunload', _saveActiveAudioSessionState);
    }

export function setAudioSpeed(rate, btn, wpmLabel = null, opts = {}) {
      const silent = Boolean(opts && opts.silent);
      const baseWpm = (window.isAudioSpeedSyncedWithWpm !== false && window.detectedSourceAudioBaseWpm) ? window.detectedSourceAudioBaseWpm : 80;
      const computedWpm = wpmLabel || Math.max(40, Math.min(320, Math.round((Number(rate) || 1.0) * baseWpm)));
      currentDictationWpm = computedWpm;
      const surgeDelta = window.isVariableSpeedDictationEnabled ? (Number(window._activeSurgeWpmDelta) || 0) : 0;
      const effectiveWpm = Math.max(40, Math.min(320, computedWpm + surgeDelta));
      const effectiveRate = window.isAudioSpeedSyncedWithWpm !== false
        ? Math.max(0.45, Math.min(4.0, Number((effectiveWpm / baseWpm).toFixed(4))))
        : Math.max(0.45, Math.min(4.0, Number(rate) || 1.0));

      // 1. Direct HTML5 audio players with Pitch Preservation & defaultPlaybackRate persistence (supports up to 4.0x)
      const audioIds = ['universal-audio-player', 'active-audio-exam-player', 'stenoshala-dictation-audio'];
      let hasActiveHtml5Audio = false;
      let appliedHtml5Rate = effectiveRate;
      audioIds.forEach(id => {
        const audioElem = document.getElementById(id);
        if (audioElem && audioElem.dataset.useTtsFallback !== 'true') {
          hasActiveHtml5Audio = true;
          try {
            if ('preservesPitch' in audioElem) audioElem.preservesPitch = true;
            if ('mozPreservesPitch' in audioElem) audioElem.mozPreservesPitch = true;
            if ('webkitPreservesPitch' in audioElem) audioElem.webkitPreservesPitch = true;
            audioElem.dataset.rpEnforcingRate = 'true';
            audioElem.defaultPlaybackRate = effectiveRate;
            audioElem.playbackRate = effectiveRate;
          } catch (e) {
            try {
              audioElem.defaultPlaybackRate = Math.max(0.5, Math.min(3.0, effectiveRate));
              audioElem.playbackRate = Math.max(0.5, Math.min(3.0, effectiveRate));
            } catch (_e2) {
              try {
                audioElem.defaultPlaybackRate = Math.max(0.55, Math.min(2.0, effectiveRate));
                audioElem.playbackRate = Math.max(0.55, Math.min(2.0, effectiveRate));
              } catch (_e3) {}
            }
          } finally {
            setTimeout(() => { try { delete audioElem.dataset.rpEnforcingRate; } catch (_d) {} }, 60);
          }
          const readBack = Number(audioElem.playbackRate || 0);
          if (readBack > 0.2) appliedHtml5Rate = readBack;
        }
      });

      // 2. YouTube Audio-Only iframes via postMessage (YouTube API natively hard-caps at 2.0x — NEVER report false WPM!)
      const activeYtFrame = document.getElementById('stenoshala-youtube-audio') || document.getElementById('hidden-youtube-audio');
      const isYouTubePrimary = Boolean(activeYtFrame && !hasActiveHtml5Audio);
      const ytAppliedRate = Math.max(0.25, Math.min(2.0, effectiveRate));
      sendYouTubeAudioCommand('setPlaybackRate', [ytAppliedRate]);

      const isCappedByYouTube = Boolean(isYouTubePrimary && effectiveRate > 2.005);
      const actualAppliedRate = isYouTubePrimary ? ytAppliedRate : appliedHtml5Rate;
      const actualAppliedWpm = Math.max(40, Math.round(actualAppliedRate * baseWpm));
      const isCappedByBrowser = Boolean(!isYouTubePrimary && hasActiveHtml5Audio && effectiveRate > actualAppliedRate + 0.05);

      window.__rpLastActualPlaybackState = {
        requestedWpm: computedWpm,
        actualWpm: actualAppliedWpm,
        requestedRate: effectiveRate,
        actualRate: actualAppliedRate,
        baseWpm,
        isCappedByYouTube,
        isCappedByBrowser
      };

      if (isCappedByYouTube && !silent) {
        const nowWarn = Date.now();
        if (!window._rpLastYt2xWarnAt || (nowWarn - window._rpLastYt2xWarnAt) > 6000) {
          window._rpLastYt2xWarnAt = nowWarn;
          if (typeof showToast === 'function') {
            showToast(`⚠️ This audio source supports up to 2.0x speed (${actualAppliedWpm} WPM for ${baseWpm} WPM base). Use a direct audio file for >2.0x.`, 'warning');
          }
        }
      }

      // Update any active WPM badge with HONEST actual playback speed
      document.querySelectorAll('.wpm-active-badge').forEach(b => {
        if (isCappedByYouTube) {
          b.innerText = `Actual: ${actualAppliedWpm} WPM (2.0x Max · Req ${computedWpm})`;
        } else if (isCappedByBrowser) {
          b.innerText = `Actual: ${actualAppliedWpm} WPM (${actualAppliedRate.toFixed(2)}x Browser Max)`;
        } else {
          b.innerText = `Speed: ${computedWpm} WPM${window.isAudioSpeedSyncedWithWpm !== false ? ' (WPM-Synced)' : ''}`;
        }
      });

      if (typeof window.updateDictationClipDurationDisplay === 'function') {
        window.updateDictationClipDurationDisplay();
      }

      // 3. Highlight active speed button
      if (btn) {
        const panel = btn.closest('.wpm-control-panel') || btn.parentElement;
        if (panel) {
          panel.querySelectorAll('.speed-btn').forEach(b => {
            b.classList.remove('btn-primary');
            b.classList.add('btn-secondary');
            b.style.background = '';
          });
          const readout = panel.querySelector('.custom-wpm-readout');
          if (readout) readout.innerText = `${computedWpm} WPM`;
          const slider = panel.querySelector('input[type="range"]');
          if (slider) slider.value = String(computedWpm);
        }
        btn.classList.remove('btn-secondary');
        btn.classList.add('btn-primary');
        btn.style.background = 'var(--primary)';
      } else {
        document.querySelectorAll('.wpm-control-panel').forEach(panel => {
          panel.querySelectorAll('.speed-btn').forEach(b => {
            const btnWpm = parseInt(b.getAttribute('data-wpm') || '0', 10);
            const isMatch = btnWpm === computedWpm;
            b.classList.toggle('btn-primary', isMatch);
            b.classList.toggle('btn-secondary', !isMatch);
            b.style.background = isMatch ? 'var(--primary)' : '';
          });
          const readout = panel.querySelector('.custom-wpm-readout');
          if (readout) readout.innerText = `${computedWpm} WPM`;
          const slider = panel.querySelector('input[type="range"]');
          if (slider) slider.value = String(computedWpm);
        });
      }
      updateSyncAudioWpmUI();
      if (typeof window.updateDictationClipDurationDisplay === 'function') {
        window.updateDictationClipDurationDisplay();
      }
      _saveActiveAudioSessionState();
      if (!silent) {
        showToast(`Dictation pace synced to ${computedWpm} WPM (${effectiveRate.toFixed(2)}x rate)`);
      }
    }

export function restartYouTubeAudio(videoId, startSec = 0) {
      const iframe = document.getElementById('hidden-youtube-audio') || document.getElementById('stenoshala-youtube-audio');
      if (iframe) {
        const curYtId = iframe.getAttribute('data-yt-id') || '';
        const ytRate = Math.max(0.25, Math.min(2.0, _getAuthoritativeDictationPlaybackRate()));
        if (curYtId && (!videoId || curYtId === videoId)) {
          sendYouTubeAudioCommand('seekTo', [Math.max(0, Number(startSec || 0)), true]);
          sendYouTubeAudioCommand('playVideo');
          [80, 350, 900, 1600].forEach((ms) => {
            setTimeout(() => sendYouTubeAudioCommand('setPlaybackRate', [ytRate]), ms);
          });
        } else {
          iframe.src = `https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
          [400, 1000, 1800].forEach((ms) => {
            setTimeout(() => sendYouTubeAudioCommand('setPlaybackRate', [ytRate]), ms);
          });
        }
        showToast('YouTube Audio restarted.');
      }
    }

export function closeUniversalMediaModal() {
      if (universalAudioTimeSyncInterval) {
        clearInterval(universalAudioTimeSyncInterval);
        universalAudioTimeSyncInterval = null;
      }
      const audioElem = document.getElementById('universal-audio-player');
      if (audioElem) audioElem.pause();
      const modal = document.getElementById('universal-media-modal');
      const viewport = document.getElementById('universal-modal-viewport');
      if (viewport) viewport.innerHTML = '';
      if (modal) modal.style.display = 'none';
      exitImmersiveFullscreenLock('universal-media');
    }

export let customImageZoomLevel = 1;

function getEntitledWordsImagePlaylist() {
      const candidates = Array.isArray(window.__rpWordsViewerCandidates) ? window.__rpWordsViewerCandidates : [];
      if (!candidates.length) return [];
      const entitled = [];
      for (let i = 0; i < candidates.length; i++) {
        const entry = candidates[i];
        if (!entry || !entry.url) continue;
        let allowed = true;
        try {
          if (typeof checkMaterialAccessPermissions === 'function') {
            const p = checkMaterialAccessPermissions(entry.accessLevel || 'public', entry.item || entry.targetBatch || '');
            allowed = Boolean(p && p.canView);
          }
        } catch (_e) {
          allowed = false;
        }
        if (allowed) {
          entitled.push(entry);
        }
      }
      return entitled;
    }

function syncEmbeddedImageNavControlsUI() {
      const meta = window.__activeEmbeddedImageMeta || {};
      const prevBtn = document.getElementById('embedded-image-prev-btn');
      const nextBtn = document.getElementById('embedded-image-next-btn');
      const counterEl = document.getElementById('embedded-image-nav-counter');

      if (meta.playlistSource !== 'words') {
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (counterEl) counterEl.style.display = 'none';
        return;
      }

      const entitledList = getEntitledWordsImagePlaylist();
      const activeIdx = entitledList.findIndex((item) => (
        (typeof meta.candidateIndex === 'number' && item.serialIndex === meta.candidateIndex) ||
        (item.url === meta.url && item.title === meta.title)
      ));

      if (entitledList.length <= 1 || activeIdx < 0) {
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (counterEl) {
          if (entitledList.length === 1 && activeIdx === 0) {
            counterEl.innerText = '1 / 1';
            counterEl.style.display = 'inline-block';
          } else {
            counterEl.style.display = 'none';
          }
        }
        return;
      }

      const hasPrev = activeIdx > 0;
      const hasNext = activeIdx < entitledList.length - 1;
      if (prevBtn) {
        prevBtn.style.display = 'inline-flex';
        prevBtn.disabled = !hasPrev;
        prevBtn.style.opacity = hasPrev ? '1' : '0.38';
      }
      if (nextBtn) {
        nextBtn.style.display = 'inline-flex';
        nextBtn.disabled = !hasNext;
        nextBtn.style.opacity = hasNext ? '1' : '0.38';
      }
      if (counterEl) {
        counterEl.innerText = `${activeIdx + 1} / ${entitledList.length}`;
        counterEl.style.display = 'inline-block';
      }
    }

export function navigateEmbeddedImageModal(delta) {
      const modal = document.getElementById('embedded-image-modal');
      if (!modal || modal.style.display === 'none') return;
      const meta = window.__activeEmbeddedImageMeta || {};
      if (meta.playlistSource !== 'words') return;

      const entitledList = getEntitledWordsImagePlaylist();
      if (!entitledList.length) return;

      const currentIdx = entitledList.findIndex((item) => (
        (typeof meta.candidateIndex === 'number' && item.serialIndex === meta.candidateIndex) ||
        (item.url === meta.url && item.title === meta.title)
      ));
      if (currentIdx < 0) return;

      const step = delta > 0 ? 1 : -1;
      const targetIdx = currentIdx + step;
      if (targetIdx < 0) {
        showToast('ℹ️ You are at the first unlocked outline image.');
        return;
      }
      if (targetIdx >= entitledList.length) {
        showToast('ℹ️ You have reached the last unlocked outline image.');
        return;
      }

      const targetEntry = entitledList[targetIdx];
      if (!targetEntry) return;

      // Re-verify entitlement right before opening
      try {
        if (typeof checkMaterialAccessPermissions === 'function') {
          const check = checkMaterialAccessPermissions(targetEntry.accessLevel || 'public', targetEntry.item || targetEntry.targetBatch || '');
          if (!check || !check.canView) {
            showToast(`🔒 Access Denied: Restricted to ${check?.requiredRoleLabel || 'Authorized Batch'}`);
            return;
          }
        }
      } catch (_e) {
        return;
      }

      openEmbeddedImageModal(
        targetEntry.url,
        targetEntry.title,
        targetEntry.accessLevel || 'public',
        targetEntry.targetBatch || '',
        {
          playlistSource: 'words',
          candidateIndex: targetEntry.serialIndex,
          item: targetEntry.item,
          isInternalPlaylistNav: true
        }
      );
    }

if (typeof window !== 'undefined') {
  window.navigateEmbeddedImageModal = navigateEmbeddedImageModal;
  window.toggleEmbeddedImageJumpPopover = function(forceOpen) {
    const pop = document.getElementById('embedded-image-jump-popover');
    if (!pop) return;
    const isHidden = pop.style.display === 'none' || !pop.style.display;
    const showNext = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
    pop.style.display = showNext ? 'flex' : 'none';
    if (showNext) {
      const inp = document.getElementById('embedded-image-jump-input');
      const entitledList = getEntitledWordsImagePlaylist();
      if (inp) {
        inp.max = String(Math.max(1, entitledList.length));
        inp.placeholder = entitledList.length > 0 ? `1 – ${entitledList.length}` : '1';
        inp.focus();
        inp.select();
      }
    }
  };
  window.jumpToEmbeddedImageByNumber = function(rawVal) {
    const entitledList = getEntitledWordsImagePlaylist();
    if (!entitledList.length) {
      showToast('No unlocked outline entries available to jump.');
      return;
    }
    const parsed = parseInt(String(rawVal || '').trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      showToast(`Enter an entry number between 1 and ${entitledList.length}.`);
      return;
    }
    const clampedIdx = Math.max(0, Math.min(entitledList.length - 1, parsed - 1));
    const targetEntry = entitledList[clampedIdx];
    if (!targetEntry) return;
    window.toggleEmbeddedImageJumpPopover(false);
    openEmbeddedImageModal(
      targetEntry.url,
      targetEntry.title,
      targetEntry.accessLevel || 'public',
      targetEntry.targetBatch || '',
      {
        playlistSource: 'words',
        candidateIndex: targetEntry.serialIndex,
        item: targetEntry.item,
        isInternalPlaylistNav: true
      }
    );
  };
}

export async function openEmbeddedImageModal(imgUrl, title, accessLevel = 'public', targetBatch = '', opts = null) {
      const modal = document.getElementById('embedded-image-modal');
      const imgElem = document.getElementById('embedded-modal-img');
      if (!modal || !imgElem) return;
      const normalizedOpts = (opts && typeof opts === 'object') ? opts : {};
      const startTabEpoch = window._rpTabActionEpoch || 0;
      let rawImgUrl = String(imgUrl || '').trim();
      const safeTitle = String(title || 'Outline Viewer').trim();
      const optMatId = String(normalizedOpts.materialId || normalizedOpts.item?.ID || normalizedOpts.item?.id || '').trim();
      let hydratedItem = normalizedOpts.item || null;
      const looksUnreadyImg = !rawImgUrl || rawImgUrl === '-' || rawImgUrl.startsWith('STREAM_REF:') || rawImgUrl === DEFAULT_LOGO_URL || rawImgUrl === './logo.png';
      if (looksUnreadyImg && optMatId) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Outline Viewer…', safeTitle, 10000);
        }
        const rec = await resolveOrHydrateMaterialRecord(hydratedItem || optMatId, { type: 'word', materialId: optMatId });
        if ((window._rpTabActionEpoch || 0) !== startTabEpoch) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          return;
        }
        if (rec) {
          hydratedItem = rec;
          const recUrl = String(rec.ContentOrUrl || rec.ThumbnailUrl || rec.LogoUrl || '').trim();
          if (recUrl && recUrl !== '-' && !recUrl.startsWith('STREAM_REF:')) {
            rawImgUrl = recUrl;
          }
        }
      }
      if (!rawImgUrl || rawImgUrl === '-' || rawImgUrl.startsWith('STREAM_REF:')) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast(window.isPortalDataLoading ? 'Outline image is still syncing — please tap Inspect again in a moment.' : 'Outline image not available.');
        return;
      }

      let matchedCandidate = null;
      if (normalizedOpts.playlistSource === 'words' || Array.isArray(window.__rpWordsViewerCandidates)) {
        const candidates = Array.isArray(window.__rpWordsViewerCandidates) ? window.__rpWordsViewerCandidates : [];
        if (typeof normalizedOpts.candidateIndex === 'number' && candidates[normalizedOpts.candidateIndex]) {
          matchedCandidate = candidates[normalizedOpts.candidateIndex];
        } else if (rawImgUrl) {
          matchedCandidate = candidates.find((c) => c && c.url === rawImgUrl && c.title === safeTitle) || null;
        }
      }

      const permItemContext = hydratedItem || (matchedCandidate ? matchedCandidate.item : null) || (
        (normalizedOpts.playlistSource === 'words' || matchedCandidate)
          ? { Type: 'word', TargetBatch: targetBatch || '' }
          : (targetBatch || '')
      );

      let canDownload = true;
      try {
        if (typeof checkMaterialAccessPermissions === 'function') {
          const perms = checkMaterialAccessPermissions(accessLevel || 'public', permItemContext);
          if (!perms.canView) {
            if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
            showToast(`🔒 Access Denied: Restricted to ${perms.requiredRoleLabel || 'Authorized Batch'}`);
            return;
          }
          canDownload = Boolean(perms.canDownload);
        }
      } catch (_e) {}

      const titleElem = document.getElementById('embedded-image-title');
      const dlBtn = document.getElementById('embedded-image-download-btn');

      const effectivePlaylistSource = normalizedOpts.playlistSource || (matchedCandidate ? 'words' : '');
      const effectiveCandidateIdx = typeof normalizedOpts.candidateIndex === 'number'
        ? normalizedOpts.candidateIndex
        : (matchedCandidate ? matchedCandidate.serialIndex : -1);

      const resolvedEmbedMatId = String(
        (permItemContext && typeof permItemContext === 'object' && (permItemContext.ID || permItemContext.id)) ||
        optMatId ||
        ''
      ).trim();

      window.__activeEmbeddedImageMeta = {
        url: rawImgUrl,
        title: safeTitle,
        accessLevel: accessLevel || 'public',
        targetBatch: targetBatch || '',
        materialId: resolvedEmbedMatId,
        canDownload,
        playlistSource: effectivePlaylistSource,
        candidateIndex: effectiveCandidateIdx
      };

      if (dlBtn) {
        dlBtn.style.display = canDownload && rawImgUrl ? 'inline-flex' : 'none';
      }

      if (titleElem) titleElem.innerText = safeTitle;
      if (!normalizedOpts.isInternalPlaylistNav && typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader('Loading Outline Viewer…', safeTitle, 2800);
      }
      if (imgElem) {
        const dismissImgLoader = () => {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        };
        imgElem.onload = dismissImgLoader;
        imgElem.onerror = function() {
          if (typeof window.rpHandleImageError === 'function') {
            window.rpHandleImageError(this, true);
          } else {
            this.onerror = null;
            this.src = './logo.png';
          }
          dismissImgLoader();
        };
        imgElem.src = getUniversalUrl(rawImgUrl, 'image');
        if (imgElem.complete && imgElem.naturalWidth > 0) setTimeout(dismissImgLoader, 120);
      }
      if (!normalizedOpts.isInternalPlaylistNav) {
        if (typeof window.toggleCompactViewerChrome === 'function') {
          window.toggleCompactViewerChrome('embedded-image', false);
        }
        if (typeof window.toggleEmbeddedImageToolsBar === 'function') {
          window.toggleEmbeddedImageToolsBar(false);
        }
      }

      customImageZoomLevel = 1;
      customImageRotationDeg = 0;
      updateImageTransform();
      initImageDragAndPan();
      syncEmbeddedImageNavControlsUI();

      modal.classList.remove('hidden');
      if (modal.style.display !== 'flex') {
        modal.style.display = 'flex';
        enterImmersiveFullscreenLock('image-modal');
      }
      renderGlobalWatermark();
    }

export function downloadActiveEmbeddedImage() {
      const meta = window.__activeEmbeddedImageMeta || {};
      if (meta.canDownload === false) {
        showToast('Download Disabled: This file is set to Protected View-Only by Admin.');
        return;
      }
      const imgElem = document.getElementById('embedded-modal-img');
      const targetUrl = String(meta.url || (imgElem ? imgElem.src : '') || '').trim();
      if (!targetUrl) {
        showToast('No active image to download.');
        return;
      }
      if (typeof window.downloadItem === 'function') {
        window.downloadItem(
          targetUrl,
          meta.title || 'Outline_Image',
          meta.accessLevel || 'public',
          meta.targetBatch || '',
          'image',
          { materialId: meta.materialId || '' }
        );
      }
    }
    if (typeof window !== 'undefined') {
      window.downloadActiveEmbeddedImage = downloadActiveEmbeddedImage;
    }

export function closeEmbeddedImageModal() {
      const modal = document.getElementById('embedded-image-modal');
      if (modal) modal.style.display = 'none';
      if (typeof window.toggleCompactViewerChrome === 'function') {
        window.toggleCompactViewerChrome('embedded-image', false);
      }
      exitImmersiveFullscreenLock('image-modal');
    }

export let pdfZoomLevel = 1.0;

export let customPdfDoc = null;

export let customPdfPageNum = 1;

export let customPdfTotalPages = 1;

export let customPdfRendering = false;

export let customPdfRawEmbedUrl = '';

export let customPdfFallbackUnbounded = false;

let customPdfFallbackIsDrivePreview = false;

export async function buildInteractiveStudyPdfBytes(docTitle, sourceUrl) {
      await ensurePdfLib();
      if (typeof PDFLib === 'undefined' || !PDFLib.PDFDocument) return null;
      const pdfDoc = await PDFLib.PDFDocument.create();
      const fontBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      const fontRegular = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);

      // Find any matching study notes or outlines from materialsData
      const relatedItems = (portalState.materialsData || []).filter(m =>
        String(m.Title || '').toLowerCase().includes(String(docTitle || '').toLowerCase().slice(0, 12))
      );

      const pageSections = [
        {
          heading: `${docTitle || 'Steno Exam Study Material'} — Page 1: Executive Overview & Shorthand Key Principles`,
          lines: [
            '1. Official Stenography & Transcription Reference Sheet (SSC Grade C & D / High Court / Parliamentary Reporter).',
            '2. Maintain uniform stroke length (1/6th inch standard) and clear distinction between light and heavy strokes.',
            '3. Vowel placement rules: 1st-place vowels above the line, 2nd-place on the line, 3rd-place through the line.',
            '4. Always practice grammalogues, contractions, and departmental phraseography before high-speed dictation (80–250 WPM).',
            '5. Punctuation accuracy: Full stops, paragraph breaks, and proper noun capitalization carry direct evaluation weight.',
            `6. Document Source Reference: ${sourceUrl || 'Protected Portal Repository'}`
          ]
        },
        {
          heading: `${docTitle || 'Steno Exam Study Material'} — Page 2: High-Frequency Phrases & Parliamentary Outlines`,
          lines: [
            '1. Parliamentary & Official Phrases: "Mr. Chairman, Sir", "Honourable Member", "Ministry of Home Affairs".',
            '2. Legal & Courtroom Phrases: "Learned Counsel", "Beyond Reasonable Doubt", "High Court of Judicature".',
            '3. Halving & Doubling Principles: Halving adds T or D; Doubling adds TR, DR, or THR in curved and straight strokes.',
            '4. Initial & Final Hooks: R-hook, L-hook, N-hook, F/V-hook, and SHUN-hook rapid joining exercises.',
            '5. Speed Building Drill: Practice each outline 10 times at 80 WPM, 120 WPM, 160 WPM, and 200+ WPM.'
          ]
        },
        {
          heading: `${docTitle || 'Steno Exam Study Material'} — Page 3: Self-Evaluation Checklist & Transcription Rules`,
          lines: [
            '1. Full Mistake (1.0 Deducted): Every omitted word, substituted word, or unauthorized addition.',
            '2. Half Mistake (0.5 Deducted): Spelling error, singular/plural mismatch, or improper capitalization.',
            '3. 5-Stroke Formula vs Actual Word Count: Verify which rule applies to your target examination.',
            '4. Revision Strategy: Dedicate the final 3–5 minutes of transcription strictly to proofreading.',
            ...(relatedItems.length > 0
              ? relatedItems.slice(0, 3).map((it, idx) => `${idx + 5}. Related Portal Resource: ${it.Title} (${it.Subtab || it.Type})`)
              : ['5. Use the Prev Page, Next Page, Zoom In, Zoom Out, and 100% buttons above to inspect every page clearly.'])
          ]
        }
      ];

      for (let i = 0; i < pageSections.length; i++) {
        const page = pdfDoc.addPage([612, 792]);
        const { width, height } = page.getSize();
        // Header banner
        page.drawRectangle({ x: 36, y: height - 92, width: width - 72, height: 52, color: PDFLib.rgb(0.12, 0.16, 0.36) });
        page.drawText('SHORTHAND & TYPING PORTAL — PROTECTED PDF READER', {
          x: 50, y: height - 62, size: 11, font: fontBold, color: PDFLib.rgb(1, 1, 1)
        });
        page.drawText(`Page ${i + 1} of ${pageSections.length}`, {
          x: width - 125, y: height - 62, size: 11, font: fontBold, color: PDFLib.rgb(0.75, 0.85, 1)
        });
        page.drawText(pageSections[i].heading.slice(0, 78), {
          x: 50, y: height - 80, size: 9.5, font: fontRegular, color: PDFLib.rgb(0.9, 0.94, 1)
        });

        let cursorY = height - 130;
        pageSections[i].lines.forEach((lineText) => {
          page.drawRectangle({ x: 42, y: cursorY - 12, width: width - 84, height: 42, color: PDFLib.rgb(0.96, 0.97, 0.99) });
          page.drawText(String(lineText).slice(0, 92), {
            x: 52, y: cursorY + 8, size: 10.5, font: fontBold, color: PDFLib.rgb(0.08, 0.12, 0.22)
          });
          if (String(lineText).length > 92) {
            page.drawText(String(lineText).slice(92, 184), {
              x: 52, y: cursorY - 6, size: 9.5, font: fontRegular, color: PDFLib.rgb(0.25, 0.32, 0.45)
            });
          }
          cursorY -= 58;
        });

        page.drawText('Use Prev Page / Next Page / Zoom In / Zoom Out / 100% in the top bar at any time.', {
          x: 46, y: 42, size: 9, font: fontRegular, color: PDFLib.rgb(0.4, 0.45, 0.55)
        });
      }

      return await pdfDoc.save();
    }

const _rpPdfDocCache = new Map();
const _rpPdfBytesCache = new Map();
const RP_MAX_CACHED_PDF_DOCS = 6;
const RP_MAX_CACHED_PDF_BYTES = 10;

function _storePdfDocInCache(key, doc) {
      if (!key || !doc) return;
      if (_rpPdfDocCache.has(key)) _rpPdfDocCache.delete(key);
      _rpPdfDocCache.set(key, { doc, cachedAt: Date.now() });
      while (_rpPdfDocCache.size > RP_MAX_CACHED_PDF_DOCS) {
        const oldestKey = _rpPdfDocCache.keys().next().value;
        if (!oldestKey) break;
        const oldEntry = _rpPdfDocCache.get(oldestKey);
        _rpPdfDocCache.delete(oldestKey);
        try { if (oldEntry && oldEntry.doc && oldEntry.doc !== customPdfDoc && typeof oldEntry.doc.destroy === 'function') oldEntry.doc.destroy(); } catch (e) {}
      }
    }

function _storePdfBytesInCache(key, bytes, rawSourceUrl = '', materialId = '') {
      if (!key || !bytes || !bytes.byteLength || bytes.byteLength > 40 * 1024 * 1024) return;
      if (rawSourceUrl) {
        putCachedMaterialBytes(rawSourceUrl, bytes, 'application/pdf', materialId).catch(() => {});
      }
      if (bytes.byteLength > 24 * 1024 * 1024) return;
      if (_rpPdfBytesCache.has(key)) _rpPdfBytesCache.delete(key);
      // Store an independent copy because pdf.js worker transfers/detaches the ArrayBuffer it receives
      _rpPdfBytesCache.set(key, { bytes: bytes.slice(0), cachedAt: Date.now() });
      while (_rpPdfBytesCache.size > RP_MAX_CACHED_PDF_BYTES) {
        const oldestKey = _rpPdfBytesCache.keys().next().value;
        if (!oldestKey) break;
        _rpPdfBytesCache.delete(oldestKey);
      }
    }

let _rpPdfOpenSessionId = 0;
let _rpActivePdfProbeController = null;
let _rpActivePdfRangeTransport = null;

function _revokeActivePdfBlobUrl() {
      if (window.__rpActivePdfBlobUrl) {
        try { URL.revokeObjectURL(window.__rpActivePdfBlobUrl); } catch (_e) {}
        window.__rpActivePdfBlobUrl = '';
      }
    }

function _replaceActivePdfBlobUrl(blob) {
      _revokeActivePdfBlobUrl();
      window.__rpActivePdfBlobUrl = URL.createObjectURL(blob);
      return window.__rpActivePdfBlobUrl;
    }

export function abortActivePdfLoading() {
      _rpPdfOpenSessionId += 1;
      if (_rpActivePdfProbeController) {
        try { _rpActivePdfProbeController.abort(); } catch (e) {}
        _rpActivePdfProbeController = null;
      }
      if (_rpActivePdfRangeTransport && typeof _rpActivePdfRangeTransport.abortInflightOnly === 'function') {
        try { _rpActivePdfRangeTransport.abortInflightOnly(); } catch (e) {}
      }
      _revokeActivePdfBlobUrl();
    }

function _createPdfRangeTransport(totalBytes, initialData, proxyUrl) {
      if (typeof pdfjsLib === 'undefined' || typeof pdfjsLib.PDFDataRangeTransport !== 'function') return null;
      class RpPdfRangeTransport extends pdfjsLib.PDFDataRangeTransport {
        constructor(length, initBytes) {
          super(length, initBytes);
          this._proxyUrl = proxyUrl;
          this._destroyed = false;
          this._controllers = new Set();
        }
        requestDataRange(begin, end) {
          if (this._destroyed) return;
          const safeEnd = Math.max(begin, Math.min(this.length - 1, end - 1));
          const fetchChunk = (attempt) => {
            if (this._destroyed) return;
            const ctrl = new AbortController();
            this._controllers.add(ctrl);
            const chunkTimer = setTimeout(() => {
              try { ctrl.abort(); } catch (_e) {}
            }, 26000);
            fetch(this._proxyUrl, {
              credentials: 'same-origin',
              headers: { Range: `bytes=${begin}-${safeEnd}` },
              signal: ctrl.signal
            })
              .then(async (resp) => {
                if (!resp.ok && resp.status !== 206) {
                  throw new Error(`HTTP ${resp.status}`);
                }
                const expectedLen = safeEnd - begin + 1;
                const ab = await resp.arrayBuffer();
                if (this._destroyed) return;
                const u8 = new Uint8Array(ab);
                if (resp.status === 200 && u8.byteLength > expectedLen && u8.byteLength >= safeEnd + 1) {
                  this.onDataRange(begin, u8.slice(begin, safeEnd + 1));
                } else {
                  this.onDataRange(begin, u8);
                }
              })
              .catch((err) => {
                if (this._destroyed) return;
                if (attempt < 2) {
                  setTimeout(() => fetchChunk(attempt + 1), 350 * (attempt + 1));
                } else {
                  console.warn('PDF range chunk fetch failed — aborting range transport for clean fallback:', begin, safeEnd, err);
                  this._destroyed = true;
                  this.abortInflightOnly();
                  if (typeof this.onDataProgressiveDone === 'function') {
                    try { this.onDataProgressiveDone(); } catch (_dErr) {}
                  }
                  if (typeof this.abort === 'function') {
                    try { super.abort(); } catch (_aErr) {}
                  }
                }
              })
              .finally(() => {
                clearTimeout(chunkTimer);
                this._controllers.delete(ctrl);
              });
          };
          fetchChunk(0);
        }
        abortInflightOnly() {
          for (const c of this._controllers) {
            try { c.abort(); } catch (e) {}
          }
          this._controllers.clear();
        }
        abort() {
          this._destroyed = true;
          this.abortInflightOnly();
        }
      }
      return new RpPdfRangeTransport(totalBytes, initialData);
    }

function _decodeBase64ToUint8Array(b64) {
      const binStr = atob(String(b64 || ''));
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      return bytes;
    }

function _createGasRangePdfTransport(totalBytes, initialData, relayPayload) {
      if (typeof pdfjsLib === 'undefined' || typeof pdfjsLib.PDFDataRangeTransport !== 'function') return null;
      class RpGasPdfRangeTransport extends pdfjsLib.PDFDataRangeTransport {
        constructor(length, initBytes) {
          super(length, initBytes);
          this._relayPayload = relayPayload ? { ...relayPayload } : {};
          this._destroyed = false;
        }
        requestDataRange(begin, end) {
          if (this._destroyed) return;
          const safeEnd = Math.max(begin, Math.min(this.length - 1, end - 1));
          const fetchGasChunk = (attempt) => {
            if (this._destroyed) return;
            apiCall('getDriveFileBase64', {
              ...this._relayPayload,
              rangeStart: begin,
              rangeEnd: safeEnd
            }, true)
              .then((res) => {
                if (this._destroyed) return;
                if (!res || !res.success || !res.base64) {
                  throw new Error((res && res.message) || 'GAS range chunk failed');
                }
                const u8 = _decodeBase64ToUint8Array(res.base64);
                const expectedLen = safeEnd - begin + 1;
                if (res.statusCode === 200 && u8.byteLength > expectedLen && u8.byteLength >= safeEnd + 1) {
                  this.onDataRange(begin, u8.slice(begin, safeEnd + 1));
                } else {
                  this.onDataRange(begin, u8);
                }
              })
              .catch((err) => {
                if (this._destroyed) return;
                if (attempt < 2) {
                  setTimeout(() => fetchGasChunk(attempt + 1), 450 * (attempt + 1));
                } else {
                  console.warn('GAS PDF range chunk failed — aborting transport:', begin, safeEnd, err);
                  this._destroyed = true;
                  if (typeof this.onDataProgressiveDone === 'function') {
                    try { this.onDataProgressiveDone(); } catch (_dErr) {}
                  }
                  if (typeof this.abort === 'function') {
                    try { super.abort(); } catch (_aErr) {}
                  }
                }
              });
          };
          fetchGasChunk(0);
        }
        abortInflightOnly() {
          this._destroyed = true;
        }
        abort() {
          this._destroyed = true;
        }
      }
      return new RpGasPdfRangeTransport(totalBytes, initialData);
    }

function _normalizeExternalDocUrlForReader(rawUrl) {
      let clean = String(rawUrl || '').trim();
      if (!clean) return '';
      if (/^(drive\.google\.com|docs\.google\.com|github\.com|raw\.githubusercontent\.com|www\.)/i.test(clean)) {
        clean = `https://${clean}`;
      }
      const ghMatch = clean.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/i);
      if (ghMatch) {
        clean = `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${ghMatch[3]}`;
      }
      return clean;
    }

function _detectImageMagicBytes(arr) {
      if (!arr || arr.byteLength < 8) return '';
      if (arr[0] === 0x89 && arr[1] === 0x50 && arr[2] === 0x4e && arr[3] === 0x47) return 'image/png';
      if (arr[0] === 0xff && arr[1] === 0xd8 && arr[2] === 0xff) return 'image/jpeg';
      if (arr[0] === 0x47 && arr[1] === 0x49 && arr[2] === 0x46) return 'image/gif';
      if (arr[0] === 0x52 && arr[1] === 0x49 && arr[2] === 0x46 && arr[3] === 0x46 &&
          arr.byteLength >= 12 && arr[8] === 0x57 && arr[9] === 0x45 && arr[10] === 0x42 && arr[11] === 0x50) return 'image/webp';
      return '';
    }

export const openModal = openPdfModal;

export async function openPdfModal(pdfUrl, title, accessLevel = 'public', targetBatch = '', opts = null) {
      abortActivePdfLoading();
      const mySessionId = _rpPdfOpenSessionId;
      const startTabEpoch = window._rpTabActionEpoch || 0;

      const modal = document.getElementById('reader-modal');
      const body = document.getElementById('modal-viewport');
      if (!modal || !body) return;
      modal.classList.remove('rp-reader-audio-dark-mode');
      const globalReaderWm = document.getElementById('reader-modal-global-watermark');
      if (globalReaderWm) globalReaderWm.style.display = 'none';
      const titleEl = document.getElementById('modal-title');
      const docTitle = String(title || 'Protected Study Document').trim();

      if (titleEl) {
        titleEl.innerText = docTitle;
        titleEl.title = docTitle;
      }
      if (typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader('Loading Document…', docTitle, 12000);
      }
      pdfZoomLevel = 1.0;
      customPdfDoc = null;
      customPdfPageNum = 1;
      customPdfTotalPages = 1;
      customPdfFallbackUnbounded = false;
      customPdfFallbackIsDrivePreview = false;

      const normalizedOpts = (opts && typeof opts === 'object')
        ? opts
        : (typeof opts === 'string' && opts.trim() ? { materialId: opts.trim() } : null);
      const optMatId = normalizedOpts?.materialId ? String(normalizedOpts.materialId).trim() : '';
      const initialNormalizedUrl = _normalizeExternalDocUrlForReader(pdfUrl);
      const findOptMat = () => {
        const allKnownMatsForPdf = [
          ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : []),
          ...(Array.isArray(portalState.adminData?.materials) ? portalState.adminData.materials : [])
        ];
        return (optMatId
          ? (allKnownMatsForPdf.find((m) => m && String(m.ID || m.id || '').trim() === optMatId) || null)
          : null) ||
          (allKnownMatsForPdf.find((m) => {
            if (!m) return false;
            const cUrl = _normalizeExternalDocUrlForReader(m.ContentOrUrl || '');
            const aUrl = _normalizeExternalDocUrlForReader(m.AttachedPdfUrl || m.attachedPdfUrl || '');
            if (initialNormalizedUrl && ((cUrl && cUrl === initialNormalizedUrl) || (aUrl && aUrl === initialNormalizedUrl))) return true;
            if (title && String(m.Title || m.Name || '').trim() === String(title).trim() && String(m.Type || '').toLowerCase() === String(normalizedOpts?.type || 'pdf').toLowerCase()) return true;
            return false;
          }) || null);
      };
      let optMatObj = findOptMat();
      let resolvedInputUrl = pdfUrl;
      const isRawRefMissing = (u) => {
        const s = String(u || '').trim();
        return !s || s === '-' || s.startsWith('STREAM_REF:');
      };
      const preferAttachedPdf = Boolean(normalizedOpts && normalizedOpts.preferAttachedPdf);
      const pickDocUrlFromRecord = (rec) => {
        if (!rec || typeof rec !== 'object') return '';
        let metaPdf = '';
        try {
          if (rec.ExtraMetaJson && rec.ExtraMetaJson !== '-') {
            const parsedMeta = typeof rec.ExtraMetaJson === 'object'
              ? rec.ExtraMetaJson
              : JSON.parse(String(rec.ExtraMetaJson));
            metaPdf = String(parsedMeta?.AttachedPdfUrl || parsedMeta?.attachedPdfUrl || parsedMeta?.PDFUrl || parsedMeta?.FileURL || '').trim();
          }
        } catch (_mErr) {}
        const attached = String(rec.AttachedPdfUrl || rec.attachedPdfUrl || metaPdf || rec.PDFUrl || rec.FileURL || '').trim();
        const primary = String(rec.ContentOrUrl || '').trim();
        const fallback = String(rec.Url || '').trim();
        if (preferAttachedPdf) {
          if (attached && attached !== '-' && !attached.startsWith('STREAM_REF:')) return attached;
          return '';
        }
        if (primary && primary !== '-' && !primary.startsWith('STREAM_REF:')) return primary;
        if (attached && attached !== '-' && !attached.startsWith('STREAM_REF:')) return attached;
        if (fallback && fallback !== '-' && !fallback.startsWith('STREAM_REF:')) return fallback;
        return '';
      };
      if (isRawRefMissing(resolvedInputUrl) && optMatObj) {
        resolvedInputUrl = pickDocUrlFromRecord(optMatObj);
      }
      if (isRawRefMissing(resolvedInputUrl) && optMatId) {
        const hydratedDoc = await resolveOrHydrateMaterialRecord(optMatObj || optMatId, {
          type: preferAttachedPdf ? 'videocourse' : (normalizedOpts?.type || 'pdf'),
          materialId: optMatId
        });
        if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          return;
        }
        if (hydratedDoc) {
          optMatObj = hydratedDoc;
          resolvedInputUrl = pickDocUrlFromRecord(hydratedDoc);
        }
      }
      if (optMatObj && !/^https?:\/\//i.test(initialNormalizedUrl) && !/^data:/i.test(initialNormalizedUrl)) {
        const altPdf = String(optMatObj.AttachedPdfUrl || optMatObj.attachedPdfUrl || optMatObj.PDFUrl || optMatObj.FileURL || '').trim();
        if (altPdf && altPdf !== '-' && !altPdf.startsWith('STREAM_REF:') && /^https?:\/\//i.test(_normalizeExternalDocUrlForReader(altPdf))) {
          resolvedInputUrl = altPdf;
        }
      }
      const normalizedDocInfo = normalizeUniversalSourceUrl(_normalizeExternalDocUrlForReader(resolvedInputUrl), 'pdf');
      const rawUrl = normalizedDocInfo.normalizedUrl || _normalizeExternalDocUrlForReader(resolvedInputUrl);
      if (!rawUrl || rawUrl === '-' || rawUrl.startsWith('STREAM_REF:')) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast(window.isPortalDataLoading ? 'This document is still syncing — please try opening it again in a moment.' : 'Document link or content is not available yet.');
        return;
      }
      const isHttpUrl = /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/api/media-proxy');
      const isGoogleDrive = isGoogleDriveOrDocsUrl(rawUrl);
      const isImageUrl = /^data:image\//i.test(rawUrl) ||
        /\.(png|jpe?g|webp|gif|bmp|svg)(\?.*)?$/i.test(rawUrl) ||
        /^https?:\/\/lh\d\.googleusercontent\.com\//i.test(rawUrl);
      const isOfficeUrl = /\.(docx?|xlsx?|pptx?|odt|ods|odp)(\?.*)?$/i.test(rawUrl);
      const isGoogleWorkspaceDoc = /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/[a-zA-Z0-9_-]+/i.test(rawUrl);
      const maxPreviewPages = Number(normalizedOpts?.maxPreviewPages || 0) > 0 ? Math.max(1, Math.floor(Number(normalizedOpts.maxPreviewPages))) : 0;
      const previewBookId = String(normalizedOpts?.previewBookId || '').trim();

      const effectiveMatTarget = optMatObj || {
        ID: optMatId,
        Type: normalizedOpts?.type || 'pdf',
        TargetBatch: targetBatch || ''
      };
      const roleLower = String(portalState.currentUser?.role || '').toLowerCase().trim();
      let canViewDoc = true;
      let canDownloadDoc = false;
      try {
        if (normalizedOpts && normalizedOpts.strictBookDownloadPolicy === true) {
          canViewDoc = true;
          canDownloadDoc = Boolean(normalizedOpts.downloadable) && !maxPreviewPages;
        } else if (typeof checkMaterialAccessPermissions === 'function') {
          const perms = checkMaterialAccessPermissions(accessLevel || 'public', effectiveMatTarget);
          canViewDoc = perms.canView;
          const explicitDlVal = normalizedOpts?.allowDownloadOverride !== undefined
            ? normalizedOpts.allowDownloadOverride
            : (normalizedOpts?.downloadable !== undefined ? normalizedOpts.downloadable : undefined);
          const hasExplicitDl = Boolean(
            explicitDlVal !== undefined &&
            explicitDlVal !== null &&
            String(explicitDlVal).trim() !== ''
          );
          canDownloadDoc = maxPreviewPages ? false : (hasExplicitDl
            ? resolveAttachedPdfDownloadPermission({
                canView: perms.canView,
                role: roleLower,
                isSuperadmin: roleLower === 'superadmin',
                pdfDownloadable: explicitDlVal,
                fallbackCanDownload: perms.canDownload
              })
            : perms.canDownload);
        }
      } catch (_e) {}

      if (!canViewDoc) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast('Access Denied: You do not have permission to view this document.');
        return;
      }

      window.__activeReaderDocMeta = {
        url: rawUrl,
        title: docTitle,
        accessLevel: accessLevel || 'public',
        targetBatch: targetBatch || '',
        kind: isImageUrl ? 'image' : (isOfficeUrl ? 'file' : 'pdf'),
        materialId: optMatId,
        canDownloadDoc,
        maxPreviewPages,
        previewBookId,
        allowDownloadOverride: normalizedOpts?.allowDownloadOverride,
        retryOpts: { ...(normalizedOpts || {}) }
      };
      window.downloadActiveReaderDoc = () => {
        const m = window.__activeReaderDocMeta || {};
        if (!m.canDownloadDoc) {
          showToast('Download is disabled for this document (View-Only in Website).');
          return;
        }
        if (m.url && typeof window.downloadItem === 'function') {
          window.downloadItem(
            m.url,
            m.title || 'Document',
            m.accessLevel || 'public',
            m.targetBatch || '',
            m.kind || '',
            { materialId: m.materialId || '', allowDownloadOverride: m.allowDownloadOverride !== undefined ? m.allowDownloadOverride : 'Yes' }
          );
        }
      };

      const protectedProxyUrl = isHttpUrl
        ? buildProtectedMediaProxyUrl(rawUrl, isImageUrl ? 'image' : (isOfficeUrl ? 'file' : 'pdf'))
        : rawUrl;
      customPdfRawEmbedUrl = protectedProxyUrl;
      const pdfCacheKey = String(protectedProxyUrl || rawUrl).trim();
      if (window.__rpActivePdfBlobUrl) {
        try { URL.revokeObjectURL(window.__rpActivePdfBlobUrl); } catch (e) {}
        window.__rpActivePdfBlobUrl = '';
      }

      const downloadBtnHtml = canDownloadDoc && rawUrl
        ? `<button type="button" class="rp-viewer-ico-btn" style="width:auto; padding:0 9px; gap:5px; font-size:11px; font-weight:800; color:#059669; border-color:rgba(16,185,129,0.4);" onclick="window.downloadActiveReaderDoc && window.downloadActiveReaderDoc()" title="Download Material" aria-label="Download Material"><i class="fa-solid fa-download"></i><span>Download</span></button>`
        : `<span class="rp-pdf-viewonly-badge" title="View-Only Document — Downloading is disabled"><i class="fa-solid fa-lock"></i> <span>View-Only</span></span>`;

      const zoomOutSvg = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/><path d="M8 11h6"/></svg>`;
      const zoomInSvg = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/><path d="M11 8v6"/><path d="M8 11h6"/></svg>`;

      const inlineControls = document.getElementById('reader-modal-inline-controls');
      if (inlineControls) {
        inlineControls.innerHTML = `
          <button type="button" class="rp-viewer-ico-btn" id="pdf-prev-page-btn" onclick="changeCustomPdfPage(-1)" title="Previous Page" aria-label="Previous Page"><i class="fa-solid fa-chevron-left"></i></button>
          <label id="custom-pdf-page-jump-wrap" class="mono-num rp-pdf-page-jump-pill" title="Click to jump directly to a page" onclick="const inp=document.getElementById('custom-pdf-page-input'); if(inp){inp.focus(); inp.select();}">
            <input type="number" id="custom-pdf-page-input" min="1" value="1" aria-label="Jump to page" onchange="jumpToCustomPdfPage(this.value)" onkeydown="if(event.key==='Enter'){jumpToCustomPdfPage(this.value);this.blur();}" onfocus="this.select()">
            <span id="custom-pdf-page-indicator">/ 1 · 100%</span>
          </label>
          <button type="button" class="rp-viewer-ico-btn" id="pdf-next-page-btn" onclick="changeCustomPdfPage(1)" title="Next Page" aria-label="Next Page"><i class="fa-solid fa-chevron-right"></i></button>
          <button type="button" class="rp-viewer-ico-btn" onclick="adjustPdfZoom(-0.2)" title="Zoom Out (-)" aria-label="Zoom Out">${zoomOutSvg}</button>
          <button type="button" class="rp-viewer-ico-btn" onclick="adjustPdfZoom(0.2)" title="Zoom In (+)" aria-label="Zoom In">${zoomInSvg}</button>
          <button type="button" class="rp-viewer-ico-btn" onclick="resetPdfZoom()" title="Reset Zoom (100%)" aria-label="Reset Zoom"><i class="fa-solid fa-compress"></i></button>
          ${downloadBtnHtml}
        `;
      }
      if (typeof window.toggleCompactViewerChrome === 'function') {
        window.toggleCompactViewerChrome('reader', false);
      }
      if (typeof window.toggleReaderToolsBar === 'function') {
        window.toggleReaderToolsBar(false);
      }

      const renderPdfLoaderHtml = (stageTitle, detailText = '', pct = null, tone = 'indigo') => {
        const safeTitle = escapeHtml(stageTitle || 'Loading Study Material');
        const safeDetail = escapeHtml(detailText || 'Preparing high-clarity reader workspace...');
        const hasPct = typeof pct === 'number' && !isNaN(pct) && pct >= 0;
        const clampedPct = hasPct ? Math.max(4, Math.min(100, Math.round(pct))) : 0;
        return `
          <div class="rp-pdf-loader-card is-${escapeHtml(tone)}">
            <div class="rp-pdf-loader-orb" aria-hidden="true">
              <i class="fa-solid fa-file-pdf"></i>
              <span class="rp-pdf-loader-ring"></span>
            </div>
            <div class="rp-pdf-loader-body">
              <div class="rp-pdf-loader-head">
                <strong class="rp-pdf-loader-title">${safeTitle}</strong>
                ${hasPct ? `<span class="rp-pdf-loader-pct mono-num">${clampedPct}%</span>` : `<span class="rp-pdf-loader-pct is-live">LIVE</span>`}
              </div>
              <div class="rp-pdf-loader-detail">${safeDetail}</div>
              <div class="rp-pdf-loader-track" role="progressbar" aria-valuemin="0" aria-valuemax="100"${hasPct ? ` aria-valuenow="${clampedPct}"` : ''}>
                <div class="rp-pdf-loader-fill${hasPct ? '' : ' is-indeterminate'}"${hasPct ? ` style="width:${clampedPct}%;"` : ''}></div>
              </div>
            </div>
          </div>
        `;
      };

      if (body) {
        body.style.overflow = 'hidden';
        body.style.overflowY = 'hidden';
        body.style.overscrollBehavior = 'contain';
        body.innerHTML = `
          <div class="watermark-text-container" style="position: relative; width: 100%; height: 100%; min-height: 0; background: #ffffff !important; color-scheme: light !important; display: flex; flex-direction: column; overflow: hidden; flex: 1;">
            <div id="custom-pdf-scroll-container" oncontextmenu="return false;" style="width: 100%; flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-x pan-y; background: linear-gradient(180deg, #eef2ff 0%, #f1f5f9 36%, #f8fafc 100%) !important; display: flex; flex-direction: column; align-items: stretch; padding: 10px; box-sizing: border-box; position: relative; z-index: 5; -webkit-overflow-scrolling: touch;">
              <div id="custom-pdf-status-msg" class="rp-pdf-loader-host">${renderPdfLoaderHtml('Opening Study Material', docTitle, null, 'indigo')}</div>
              ${maxPreviewPages > 0 ? `<div id="custom-pdf-preview-cap-banner" style="width:100%; max-width:720px; margin:0 auto 10px auto; padding:10px 14px; border-radius:10px; background:linear-gradient(135deg,#fffbeb,#fef3c7); border:1px solid #f59e0b; color:#92400e; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; font-size:12px; font-weight:700; text-align:left; box-sizing:border-box; flex-shrink:0;"><span><i class="fa-solid fa-eye"></i> Free Sample Preview (First ${maxPreviewPages} Pages) — Pinch to zoom or swipe left/right to turn pages.</span>${previewBookId ? `<button type="button" class="btn btn-primary btn-sm" style="padding:4px 12px; font-size:11.5px; flex-shrink:0;" onclick="closeModal(); window.openBookCheckoutModal && window.openBookCheckoutModal('${escapeHtml(previewBookId)}', 'virtual')"><i class="fa-solid fa-lock-open"></i> Buy Full eBook</button>` : ''}</div>` : ''}
              <div id="pdf-zoomable-wrapper" style="background: #ffffff; box-shadow: 0 8px 26px rgba(15, 23, 42, 0.12); border: 1px solid #cbd5e1; border-radius: 6px; width: max-content; margin: 0 auto; position: relative; overflow: hidden; flex-shrink: 0;">
                <canvas id="custom-pdf-canvas" style="display: block; background: #ffffff;"></canvas>
                <div class="global-watermark-layer rp-pdf-page-watermark" style="position: absolute; inset: 0; opacity: 0.075; z-index: 6; pointer-events: none; color: #0f172a; overflow: hidden;"></div>
              </div>
              <div id="custom-pdf-fallback-frame" style="display: none; width: 100%; height: 100%; min-height: 180px; margin: 0 auto; background: #ffffff; border-radius: 6px; overflow: hidden; box-shadow: 0 8px 26px rgba(15,23,42,0.1); position: relative; flex-shrink: 0;"></div>
            </div>
          </div>
        `;
        bindPdfTouchGestures();
      }

      if (modal) {
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
        modal.style.zIndex = '99996';
        modal.style.background = 'var(--surface, #ffffff)';
        modal.style.removeProperty('background-color');
        modal.style.setProperty('color-scheme', 'light', 'important');
      }
      if (typeof window.hideInstantPortalActionLoader === 'function') {
        window.hideInstantPortalActionLoader();
      }
      if (typeof window.captureOriginTabForModal === 'function') {
        window.captureOriginTabForModal();
      }
      if (typeof window.resetViewerAndExamScrollPositions === 'function') {
        window.resetViewerAndExamScrollPositions();
      }
      enterImmersiveFullscreenLock('pdf-modal');
      renderGlobalWatermark();

      const showInlineImageInReader = (imgSrc) => {
        const statusMsg = document.getElementById('custom-pdf-status-msg');
        const canvasWrap = document.getElementById('pdf-zoomable-wrapper');
        const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
        if (statusMsg) statusMsg.style.display = 'none';
        if (canvasWrap) canvasWrap.style.display = 'none';
        if (fallbackEl) {
          fallbackEl.style.display = 'flex';
          fallbackEl.style.alignItems = 'center';
          fallbackEl.style.justifyContent = 'center';
          fallbackEl.style.overflow = 'auto';
          fallbackEl.style.background = '#f8fafc';
          fallbackEl.innerHTML = `
            <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(docTitle)}" referrerpolicy="no-referrer" style="max-width: 100%; max-height: calc(100% - 12px); object-fit: contain; border-radius: 6px; box-shadow: 0 8px 24px rgba(15,23,42,0.12); background: #ffffff; padding: 6px;" onerror="this.outerHTML='<div style=\\'padding:24px;color:#475569;\\'>Unable to preview this image. Use the Download button above to save it.</div>'" />
          `;
        }
        customPdfTotalPages = 1;
        customPdfPageNum = 1;
        updateCustomPdfIndicatorOnly();
      };

      // Fast path A: Direct Image material opened in PDF/Material viewer
      if (isImageUrl) {
        showInlineImageInReader(getUniversalUrl(rawUrl, 'image'));
        return;
      }

      // Fast path B: Office documents (.docx/.xlsx/.pptx) — render inside Office/Docs viewer + Download button
      if (isOfficeUrl && /^https?:\/\//i.test(rawUrl)) {
        const statusMsg = document.getElementById('custom-pdf-status-msg');
        const canvasWrap = document.getElementById('pdf-zoomable-wrapper');
        const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
        if (statusMsg) statusMsg.style.display = 'none';
        if (canvasWrap) canvasWrap.style.display = 'none';
        const officeViewerUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(rawUrl)}`;
        if (fallbackEl) {
          fallbackEl.style.display = 'block';
          fallbackEl.innerHTML = `
            <div style="position:relative; width:100%; height:100%; display:flex; flex-direction:column; background:#ffffff;">
              <iframe id="custom-pdf-embed-iframe" credentialless referrerpolicy="no-referrer" src="${escapeHtml(officeViewerUrl)}" title="${escapeHtml(docTitle)}" style="width:100%; flex:1; border:none; display:block; background:#ffffff;"></iframe>
            </div>
          `;
        }
        customPdfTotalPages = 1;
        customPdfPageNum = 1;
        updateCustomPdfIndicatorOnly();
        return;
      }

      let lastServerPdfErrorMsg = '';
      let fetchedPdfBytesForBlobFallback = null;
      let nonPdfFallbackType = ''; // 'html' | 'office' | 'external'
      let proxyLargeStreamReady = false;
      let knownByteLength = 0;

      let resolvedFallbackEmbedBaseUrl = '';
      let resolvedFallbackEmbedIsDrive = false;

      const buildFallbackEmbedHtml = (safeProxyUrl, customErrMsg = '') => {
        resolvedFallbackEmbedBaseUrl = '';
        resolvedFallbackEmbedIsDrive = false;
        const dlActionHtml = canDownloadDoc
          ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.downloadActiveReaderDoc && window.downloadActiveReaderDoc()" style="margin-top:6px;"><i class="fa-solid fa-download"></i> Download Material</button>`
          : '';

        if (nonPdfFallbackType === 'html' && /^https?:\/\//i.test(rawUrl)) {
          const viewerFrameSrc = protectedProxyUrl.startsWith('/api/media-proxy')
            ? protectedProxyUrl
            : rawUrl;
          const htmlFrameSandbox = viewerFrameSrc.startsWith('/api/media-proxy')
            ? 'allow-forms'
            : 'allow-scripts allow-forms';
          return `
            <div style="position:relative; width:100%; height:100%; display:flex; flex-direction:column; background:#ffffff;">
              <iframe id="custom-pdf-embed-iframe" referrerpolicy="no-referrer" src="${escapeHtml(viewerFrameSrc)}" title="${escapeHtml(docTitle)}" sandbox="${htmlFrameSandbox}" style="width:100%; flex:1; border:none; display:block; background:#ffffff;"></iframe>
            </div>
          `;
        }

        if (safeProxyUrl && (safeProxyUrl.startsWith('/api/media-proxy') || safeProxyUrl.startsWith('blob:'))) {
          resolvedFallbackEmbedBaseUrl = String(safeProxyUrl).split('#')[0];
          resolvedFallbackEmbedIsDrive = false;
          const fitUrl = safeProxyUrl.includes('#') ? safeProxyUrl : `${resolvedFallbackEmbedBaseUrl}#page=1&toolbar=0&navpanes=0&view=FitH`;
          return `
            <div style="position:relative; width:100%; height:100%; background:#ffffff; touch-action:pan-x pan-y pinch-zoom;" oncontextmenu="return false;">
              <iframe id="custom-pdf-embed-iframe" src="${escapeHtml(fitUrl)}" title="Protected PDF Viewer" style="width:100%; height:100%; border:none; display:block; background:#ffffff; touch-action:pan-x pan-y pinch-zoom;"></iframe>
            </div>
          `;
        }

        // NEVER render drive.google.com/.../preview iframes — that adds every opened file to the user's Google Drive "Shared with me" tab!
        // Only allow non-Drive external CORS/direct PDF frames when appropriate.
        if (isHttpUrl && !maxPreviewPages && !isGoogleDrive && !isGoogleWorkspaceDoc) {
          const embedCand = buildStaticHostPdfEmbedCandidates(rawUrl);
          if (embedCand && embedCand.primaryUrl && !embedCand.isDrivePreview) {
            const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 768;
            const directBase = String(embedCand.primaryUrl).split('#')[0];
            resolvedFallbackEmbedBaseUrl = directBase;
            resolvedFallbackEmbedIsDrive = false;
            const directFitUrl = embedCand.primaryUrl.includes('#') ? embedCand.primaryUrl : `${directBase}#page=1&toolbar=0&navpanes=0&view=FitH`;
            const initialSrc = isMobileViewport && embedCand.altUrl ? embedCand.altUrl : directFitUrl;
            return `
              <div style="position:relative; width:100%; height:100%; display:flex; flex-direction:column; background:#ffffff; touch-action:pan-x pan-y pinch-zoom;" oncontextmenu="return false;">
                <iframe id="custom-pdf-embed-iframe" credentialless referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin" src="${escapeHtml(initialSrc)}" title="${escapeHtml(docTitle)}" style="width:100%; flex:1; min-height:0; border:none; display:block; background:#ffffff; touch-action:pan-x pan-y pinch-zoom;"></iframe>
              </div>
            `;
          }
        }

        const defaultReaderMsg = window.__RP_MEDIA_PROXY_AVAILABLE__ === false
          ? 'This document could not be loaded directly in the browser. You can retry or use Download Material below if enabled.'
          : 'This PDF could not be opened right now. Please verify the source link is set to "Anyone with the link" or hosted on GitHub / official website, then retry.';
        return `
          <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; padding:28px; text-align:center; color:#334155; gap:10px;">
            <i class="fa-solid fa-shield-halved" style="font-size:32px; color:#2563eb;"></i>
            <strong style="font-size:15px;">Protected Private Document Reader</strong>
            <span style="font-size:13px; color:#475569; max-width:480px; line-height:1.55;">${escapeHtml(customErrMsg || defaultReaderMsg)}</span>
            <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center; margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="openPdfModal(window.__activeReaderDocMeta?.url || '', window.__activeReaderDocMeta?.title || 'Document', window.__activeReaderDocMeta?.accessLevel || 'public', window.__activeReaderDocMeta?.targetBatch || '', window.__activeReaderDocMeta?.retryOpts || {})"><i class="fa-solid fa-rotate-right"></i> Retry Stream</button>
              ${dlActionHtml}
            </div>
          </div>
        `;
      };

      const isPdfMagicHeader = (arr) => {
        if (!arr || arr.byteLength < 5) return false;
        const lim = Math.min(arr.byteLength - 4, 1024);
        for (let i = 0; i <= lim; i++) {
          if (arr[i] === 0x25 && arr[i + 1] === 0x50 && arr[i + 2] === 0x44 && arr[i + 3] === 0x46) return true;
        }
        return false;
      };

      try {
        await ensurePdfJs();
        if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
        if (typeof pdfjsLib !== 'undefined') {
          if (pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          }

          // Instant reopen path 1: reuse already-parsed PDFDocumentProxy from LRU cache
          const cachedDocEntry = _rpPdfDocCache.get(pdfCacheKey);
          if (cachedDocEntry && cachedDocEntry.doc && cachedDocEntry.doc.numPages > 0) {
            try {
              await cachedDocEntry.doc.getPage(1);
              customPdfDoc = cachedDocEntry.doc;
              _rpPdfDocCache.delete(pdfCacheKey);
              _rpPdfDocCache.set(pdfCacheKey, { doc: customPdfDoc, cachedAt: Date.now() });
            } catch (_staleDocErr) {
              _rpPdfDocCache.delete(pdfCacheKey);
              customPdfDoc = null;
            }
          }

          let pdfSource = null;

          // Instant reopen path 2: reuse cached PDF bytes (in-memory or persistent IndexedDB) without any network call
          if (!customPdfDoc) {
            const cachedBytesEntry = _rpPdfBytesCache.get(pdfCacheKey);
            if (cachedBytesEntry && cachedBytesEntry.bytes && cachedBytesEntry.bytes.byteLength > 64) {
              fetchedPdfBytesForBlobFallback = cachedBytesEntry.bytes;
              pdfSource = { data: cachedBytesEntry.bytes.slice(0) };
              _rpPdfBytesCache.delete(pdfCacheKey);
              _rpPdfBytesCache.set(pdfCacheKey, { bytes: cachedBytesEntry.bytes, cachedAt: Date.now() });
            } else {
              const idbCached = await getCachedMaterialBytes(rawUrl, optMatId).catch(() => null);
              if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
              if (idbCached && idbCached.bytes && idbCached.bytes.byteLength > 64) {
                fetchedPdfBytesForBlobFallback = idbCached.bytes;
                _storePdfBytesInCache(pdfCacheKey, idbCached.bytes, rawUrl, optMatId);
                pdfSource = { data: idbCached.bytes.slice(0) };
              }
            }
          }

          if (!customPdfDoc && !pdfSource) {
            if (rawUrl.startsWith('data:application/pdf;base64,')) {
              try {
                const b64 = (rawUrl.split(',')[1] || '').replace(/\s+/g, '');
                const binStr = atob(b64);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                _storePdfBytesInCache(pdfCacheKey, bytes, rawUrl, optMatId);
                fetchedPdfBytesForBlobFallback = bytes;
                pdfSource = { data: bytes.slice(0) };
              } catch (_b64Err) {
                throw new Error('Embedded PDF data is malformed or incomplete.');
              }
            } else if (isHttpUrl) {
              const statusMsgEl = document.getElementById('custom-pdf-status-msg');
              const formatMb = (bytes) => (Number(bytes || 0) / (1024 * 1024)).toFixed(1);
              let activeRangeTransport = null;
              let _pdfProgressPct = 6;
              let _pdfTrickleTimer = null;

              const stopPdfProgressTrickle = () => {
                if (_pdfTrickleTimer) {
                  clearInterval(_pdfTrickleTimer);
                  _pdfTrickleTimer = null;
                }
              };

              const setPdfProgressUi = (stage, detail, pct, tone = 'indigo', allowDecrease = false) => {
                if (!statusMsgEl || _rpPdfOpenSessionId !== mySessionId) return;
                let nextPct = pct;
                if (typeof pct === 'number' && !Number.isNaN(pct)) {
                  nextPct = Math.max(2, Math.min(99, Math.round(pct)));
                  if (!allowDecrease && nextPct < _pdfProgressPct) nextPct = _pdfProgressPct;
                  _pdfProgressPct = nextPct;
                }
                const existingFill = statusMsgEl.querySelector('.rp-pdf-prog-fill');
                const existingStage = statusMsgEl.querySelector('.rp-pdf-prog-stage');
                const existingDetail = statusMsgEl.querySelector('.rp-pdf-prog-detail');
                const existingPct = statusMsgEl.querySelector('.rp-pdf-prog-pct');
                if (existingFill && existingStage && existingDetail && existingPct && typeof nextPct === 'number') {
                  existingStage.textContent = String(stage || 'Loading Document');
                  existingDetail.textContent = String(detail || '');
                  existingPct.textContent = `${nextPct}%`;
                  existingFill.style.width = `${nextPct}%`;
                  return;
                }
                const paletteMap = {
                  indigo: { grad: 'linear-gradient(90deg, #4f46e5, #06b6d4)', badgeBg: '#eef2ff', badgeFg: '#4338ca' },
                  teal: { grad: 'linear-gradient(90deg, #0d9488, #14b8a6)', badgeBg: '#f0fdfa', badgeFg: '#0f766e' },
                  violet: { grad: 'linear-gradient(90deg, #7c3aed, #ec4899)', badgeBg: '#f5f3ff', badgeFg: '#6d28d9' }
                };
                const pal = paletteMap[tone] || paletteMap.indigo;
                const displayPct = typeof nextPct === 'number' ? nextPct : _pdfProgressPct;
                statusMsgEl.style.display = 'flex';
                statusMsgEl.innerHTML = `
                  <div style="width:100%; max-width:390px; background:var(--surface, #ffffff); border:1px solid var(--border, #e2e8f0); border-radius:16px; padding:22px 24px; box-shadow:0 16px 40px rgba(15,23,42,0.12); text-align:left;">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:10px;">
                      <div style="display:flex; align-items:center; gap:9px; min-width:0;">
                        <i class="fa-solid fa-file-pdf" style="font-size:18px; color:${pal.badgeFg};"></i>
                        <strong class="rp-pdf-prog-stage" style="font-size:14px; font-weight:800; color:var(--text, #0f172a); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(stage || 'Loading Document')}</strong>
                      </div>
                      <span class="rp-pdf-prog-pct mono-num" style="font-size:12.5px; font-weight:800; padding:3px 9px; border-radius:999px; background:${pal.badgeBg}; color:${pal.badgeFg}; flex-shrink:0;">${displayPct}%</span>
                    </div>
                    <div style="width:100%; height:9px; border-radius:999px; background:var(--background, #e2e8f0); overflow:hidden; margin-bottom:9px;">
                      <div class="rp-pdf-prog-fill" style="height:100%; width:${displayPct}%; border-radius:999px; background:${pal.grad}; transition:width 240ms ease-out;"></div>
                    </div>
                    <div class="rp-pdf-prog-detail" style="font-size:12px; color:var(--text-muted, #475569); line-height:1.45;">${escapeHtml(detail || 'Preparing secure document stream...')}</div>
                  </div>
                `;
              };

              const startPdfProgressTrickle = (targetMaxPct, stage, detail, tone = 'indigo', stepMs = 420) => {
                stopPdfProgressTrickle();
                setPdfProgressUi(stage, detail, _pdfProgressPct, tone);
                _pdfTrickleTimer = setInterval(() => {
                  if (_rpPdfOpenSessionId !== mySessionId) {
                    stopPdfProgressTrickle();
                    return;
                  }
                  if (_pdfProgressPct < targetMaxPct) {
                    const remaining = targetMaxPct - _pdfProgressPct;
                    const bump = remaining > 18 ? 3 : (remaining > 6 ? 2 : 1);
                    setPdfProgressUi(stage, detail, Math.min(targetMaxPct, _pdfProgressPct + bump), tone);
                  }
                }, stepMs);
              };

              window.__rpStopActivePdfLoaderTrickle = stopPdfProgressTrickle;
              window.__rpSetActivePdfProgressUi = setPdfProgressUi;
              window.__rpStartActivePdfTrickle = startPdfProgressTrickle;

              const runProxyFetchOnce = async (useRange, forcePrepare = false) => {
                const probeCtrl = new AbortController();
                _rpActivePdfProbeController = probeCtrl;
                const probeTimer = setTimeout(() => probeCtrl.abort(), useRange ? 28000 : 32000);
                const targetUrl = forcePrepare
                  ? `${protectedProxyUrl}${protectedProxyUrl.includes('?') ? '&' : '?'}prepare=1`
                  : protectedProxyUrl;
                const hdrs = forcePrepare
                  ? { 'X-RP-Range-Probe': '1' }
                  : (useRange ? { Range: 'bytes=0-65535', 'X-RP-Range-Probe': '1' } : {});
                try {
                  const resp = await fetch(targetUrl, {
                    credentials: 'same-origin',
                    headers: hdrs,
                    signal: probeCtrl.signal
                  });
                  if (resp && (resp.status === 404 || resp.status === 405)) {
                    window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
                  }
                  return resp;
                } finally {
                  clearTimeout(probeTimer);
                  if (_rpActivePdfProbeController === probeCtrl) _rpActivePdfProbeController = null;
                }
              };

              const pollServerPdfDiskCacheUntilReady = async (initialBytes = 0) => {
                knownByteLength = Math.max(knownByteLength, Number(initialBytes || 0));
                const statusUrl = `${protectedProxyUrl}${protectedProxyUrl.includes('?') ? '&' : '?'}status=1`;
                const deadline = Date.now() + 180000;
                let lastReceivedBytes = -1;
                let lastProgressAt = Date.now();
                let consecutivePollErrors = 0;
                while (Date.now() < deadline && _rpPdfOpenSessionId === mySessionId) {
                  await new Promise((r) => setTimeout(r, 650));
                  if (_rpPdfOpenSessionId !== mySessionId) return false;
                  try {
                    const sCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                    if (sCtrl) _rpActivePdfProbeController = sCtrl;
                    const sTimer = sCtrl ? setTimeout(() => { try { sCtrl.abort(); } catch (_a) {} }, 6000) : null;
                    let sResp;
                    try {
                      sResp = await fetch(statusUrl, { credentials: 'same-origin', ...(sCtrl ? { signal: sCtrl.signal } : {}) });
                    } finally {
                      if (sTimer) clearTimeout(sTimer);
                      if (sCtrl && _rpActivePdfProbeController === sCtrl) _rpActivePdfProbeController = null;
                    }
                    if (_rpPdfOpenSessionId !== mySessionId) return false;
                    if (!sResp || !sResp.ok) {
                      consecutivePollErrors++;
                      if (consecutivePollErrors >= 4) return false;
                      continue;
                    }
                    consecutivePollErrors = 0;
                    const sJson = await sResp.json();
                    if (sJson.status === 'ready') {
                      if (Number(sJson.totalBytes || 0) > 0) knownByteLength = Number(sJson.totalBytes);
                      return true;
                    }
                    if (sJson.status === 'error') {
                      lastServerPdfErrorMsg = String(sJson.error || 'Could not prepare large PDF.');
                      return false;
                    }
                    if (sJson.status === 'idle') {
                      const prepResp = await runProxyFetchOnce(false, true);
                      if (_rpPdfOpenSessionId !== mySessionId) return false;
                      if (prepResp.status === 206 || prepResp.status === 200) {
                        return prepResp;
                      }
                    }
                    const rec = Number(sJson.receivedBytes || 0);
                    if (rec > lastReceivedBytes) {
                      lastReceivedBytes = rec;
                      lastProgressAt = Date.now();
                    } else if (Date.now() - lastProgressAt > 35000) {
                      return false;
                    }
                    if (statusMsgEl) {
                      stopPdfProgressTrickle();
                      const tot = Number(sJson.totalBytes || knownByteLength || 0);
                      const pctVal = tot > 0
                        ? Math.min(84, Math.max(15, Math.round(15 + (rec / tot) * 69)))
                        : Math.min(80, _pdfProgressPct + 2);
                      setPdfProgressUi(
                        'Preparing Large PDF',
                        tot > 0 ? `${formatMb(rec)} / ${formatMb(tot)} MB buffered for instant streaming` : `${formatMb(rec)} MB buffered...`,
                        pctVal,
                        'teal'
                      );
                    }
                  } catch (_pollErr) {}
                }
                return false;
              };

              const processProxyResponse = async (pRespInit) => {
                let pResp = pRespInit;
                if (!pResp || _rpPdfOpenSessionId !== mySessionId) return null;

                // Handle 202 Accepted: server is buffering large PDF (up to 550 MB) to disk cache
                if (pResp.status === 202) {
                  let info = {};
                  try { info = await pResp.json(); } catch (_e) {}
                  const readyOrResp = await pollServerPdfDiskCacheUntilReady(Number(info.totalBytes || 0));
                  if (_rpPdfOpenSessionId !== mySessionId) return null;
                  if (readyOrResp === true) {
                    pResp = await runProxyFetchOnce(true);
                    if (_rpPdfOpenSessionId !== mySessionId) return null;
                  } else if (readyOrResp && typeof readyOrResp === 'object' && 'status' in readyOrResp) {
                    pResp = readyOrResp;
                  }
                }

                const respContentType = String(pResp.headers.get('content-type') || '').toLowerCase();

                if (pResp.status === 206) {
                  const cr = String(pResp.headers.get('content-range') || '');
                  const crMatch = cr.match(/bytes\s+\d+-\d+\/(\d+)/i);
                  const totalBytes = crMatch ? Number(crMatch[1]) : 0;
                  knownByteLength = totalBytes || knownByteLength;
                  const ab = await pResp.arrayBuffer();
                  if (_rpPdfOpenSessionId !== mySessionId) return null;
                  const firstChunk = new Uint8Array(ab);
                  const detectedImgMime = respContentType.startsWith('image/') ? respContentType : _detectImageMagicBytes(firstChunk);
                  if (detectedImgMime) {
                    showInlineImageInReader(buildProtectedMediaProxyUrl(rawUrl, 'image'));
                    return 'HANDLED';
                  }
                  if (firstChunk.byteLength > 16 && isPdfMagicHeader(firstChunk)) {
                    if (totalBytes > 0 && firstChunk.byteLength >= totalBytes) {
                      fetchedPdfBytesForBlobFallback = firstChunk;
                      _storePdfBytesInCache(pdfCacheKey, firstChunk);
                      return { data: firstChunk.slice(0) };
                    }
                    if (totalBytes > 0) {
                      const firstChunkBackup = firstChunk.slice(0);
                      activeRangeTransport = _createPdfRangeTransport(totalBytes, firstChunk, protectedProxyUrl);
                      if (activeRangeTransport) {
                        _rpActivePdfRangeTransport = activeRangeTransport;
                        window.__rpActivePdfRangeMeta = { totalLength: totalBytes, firstChunkCopy: firstChunkBackup, fetchUrl: protectedProxyUrl };
                        if (statusMsgEl) {
                          stopPdfProgressTrickle();
                          setPdfProgressUi(
                            'Streaming Document Structure',
                            `${formatMb(totalBytes)} MB PDF · Page-by-Page Streaming Active`,
                            74,
                            'teal'
                          );
                        }
                        return {
                          range: activeRangeTransport,
                          length: totalBytes,
                          rangeChunkSize: totalBytes > 20 * 1024 * 1024 ? 1048576 : 524288,
                          disableAutoFetch: true,
                          disableStream: true
                        };
                      }
                    }
                  } else if (respContentType.includes('text/html')) {
                    nonPdfFallbackType = 'html';
                  }
                  return null;
                }

                if (pResp.ok && pResp.status === 200) {
                  if (respContentType.startsWith('image/')) {
                    showInlineImageInReader(buildProtectedMediaProxyUrl(rawUrl, 'image'));
                    return 'HANDLED';
                  }
                  const totalBytes = Number(pResp.headers.get('content-length') || 0);
                  knownByteLength = totalBytes || knownByteLength;
                  if (totalBytes > 25 * 1024 * 1024) {
                    try { await pResp.body?.cancel(); } catch (_c) {}
                    if (statusMsgEl) {
                      stopPdfProgressTrickle();
                      setPdfProgressUi(
                        'Preparing Large PDF',
                        `Buffering ${formatMb(totalBytes)} MB document on server for page-by-page viewing...`,
                        18,
                        'teal'
                      );
                    }
                    const readyResult = await pollServerPdfDiskCacheUntilReady(totalBytes);
                    if (_rpPdfOpenSessionId !== mySessionId) return null;
                    if (readyResult === true) {
                      const cachedRangeResp = await runProxyFetchOnce(true);
                      if (cachedRangeResp.status === 206) {
                        return await processProxyResponse(cachedRangeResp);
                      }
                    }
                    proxyLargeStreamReady = true;
                    if (!lastServerPdfErrorMsg) {
                      lastServerPdfErrorMsg = `This large PDF (${formatMb(totalBytes)} MB) is still buffering on the server. Click Retry Stream in a few seconds.`;
                    }
                    return null;
                  }

                  let bytes = null;
                  let overflowed = false;
                  if (pResp.body && typeof pResp.body.getReader === 'function') {
                    const reader = pResp.body.getReader();
                    const chunks = [];
                    let received = 0;
                    let lastUiUpdate = 0;
                    while (true) {
                      const { done, value } = await reader.read();
                      if (done) break;
                      if (_rpPdfOpenSessionId !== mySessionId) {
                        try { await reader.cancel(); } catch (_rc) {}
                        return null;
                      }
                      if (value) {
                        received += value.byteLength;
                        if (received > 25 * 1024 * 1024) {
                          overflowed = true;
                          knownByteLength = Math.max(knownByteLength, received);
                          try { await reader.cancel(); } catch (_rc) {}
                          break;
                        }
                        chunks.push(value);
                        const nowTs = Date.now();
                        if (statusMsgEl && (nowTs - lastUiUpdate > 120 || (totalBytes > 0 && received >= totalBytes))) {
                          lastUiUpdate = nowTs;
                          stopPdfProgressTrickle();
                          const pctVal = totalBytes > 0
                            ? Math.min(82, Math.max(20, Math.round(20 + (received / totalBytes) * 62)))
                            : Math.min(78, _pdfProgressPct + 2);
                          setPdfProgressUi(
                            'Downloading PDF Pages',
                            totalBytes > 0 ? `${formatMb(received)} / ${formatMb(totalBytes)} MB loaded` : `${formatMb(received)} MB received...`,
                            pctVal,
                            'indigo'
                          );
                        }
                      }
                    }
                    if (!overflowed) {
                      const merged = new Uint8Array(received);
                      let offset = 0;
                      for (const c of chunks) {
                        merged.set(c, offset);
                        offset += c.byteLength;
                      }
                      bytes = merged;
                    }
                  } else {
                    const ab = await pResp.arrayBuffer();
                    if (ab && ab.byteLength > 16) bytes = new Uint8Array(ab);
                  }

                  if (overflowed) {
                    if (statusMsgEl) {
                      stopPdfProgressTrickle();
                      setPdfProgressUi(
                        'Preparing Large PDF',
                        'Switching large document (>25 MB) to page-by-page streaming...',
                        24,
                        'teal'
                      );
                    }
                    const readyResult = await pollServerPdfDiskCacheUntilReady(knownByteLength);
                    if (_rpPdfOpenSessionId !== mySessionId) return null;
                    if (readyResult === true) {
                      const cachedRangeResp = await runProxyFetchOnce(true);
                      if (cachedRangeResp.status === 206) {
                        return await processProxyResponse(cachedRangeResp);
                      }
                    }
                    proxyLargeStreamReady = true;
                    return null;
                  }

                  if (bytes && bytes.byteLength > 16) {
                    const imgMime = _detectImageMagicBytes(bytes);
                    if (imgMime) {
                      const imgBlob = new Blob([bytes], { type: imgMime });
                      showInlineImageInReader(_replaceActivePdfBlobUrl(imgBlob));
                      return 'HANDLED';
                    }
                    if (isPdfMagicHeader(bytes)) {
                      fetchedPdfBytesForBlobFallback = bytes;
                      if (bytes.byteLength <= 40 * 1024 * 1024) {
                        _storePdfBytesInCache(pdfCacheKey, bytes, rawUrl, optMatId);
                      }
                      return { data: bytes.slice(0) };
                    } else if (respContentType.includes('text/html') && !isGoogleDrive) {
                      nonPdfFallbackType = 'html';
                    }
                  }
                } else if (pResp.status !== 202 && pResp.status !== 404) {
                  try {
                    const errJson = await pResp.json();
                    if (errJson && errJson.error) lastServerPdfErrorMsg = String(errJson.error);
                  } catch (_e) {}
                }
                return null;
              };

              // 1. Primary: 64KB Range Probe (when local/Node media proxy is available) — with automatic prepare fallback
              if (protectedProxyUrl.startsWith('/api/media-proxy') && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
                try {
                  if (statusMsgEl) startPdfProgressTrickle(48, 'Connecting to Document', 'Establishing secure study stream...', 'indigo', 380);
                  let pResp = await runProxyFetchOnce(true);
                  stopPdfProgressTrickle();
                  if (_rpPdfOpenSessionId !== mySessionId) return;

                  // Retry using prepare mode if upstream rejected Range (common on .gov.in / .nic.in servers), but never when proxy route is unavailable (404/405)
                  if (!pResp.ok && pResp.status !== 202 && pResp.status !== 206 && pResp.status !== 404 && pResp.status !== 405 && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false) {
                    try {
                      const prepResp = await runProxyFetchOnce(false, true);
                      if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
                      if (prepResp.ok || prepResp.status === 206 || prepResp.status === 202) pResp = prepResp;
                    } catch (_plainErr) {}
                  }

                  const proxyResult = await processProxyResponse(pResp);
                  if (proxyResult === 'HANDLED' || _rpPdfOpenSessionId !== mySessionId) return;
                  if (proxyResult) pdfSource = proxyResult;
                } catch (_serverProxyErr) {}
              }

              if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;

              // 2. Direct CORS fetch fallback (try 64KB Range first for up to 400 MB CORS PDFs, then full CORS fetch for <=35MB)
              if (!customPdfDoc && !pdfSource && !nonPdfFallbackType && /^https?:\/\//i.test(rawUrl) && !isGoogleDrive) {
                try {
                  let directRangeHandled = false;
                  let corsBlockedOnRange = false;
                  const runTimedDirectCorsFetch = async (initOpts, timeoutMs) => {
                    const ctrl = new AbortController();
                    _rpActivePdfProbeController = ctrl;
                    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_a) {} }, timeoutMs);
                    try {
                      return await fetch(rawUrl, { ...initOpts, signal: ctrl.signal });
                    } finally {
                      clearTimeout(timer);
                      if (_rpActivePdfProbeController === ctrl) _rpActivePdfProbeController = null;
                    }
                  };
                  try {
                    const rangeResp = await runTimedDirectCorsFetch({ mode: 'cors', headers: { Range: 'bytes=0-65535' } }, 15000);
                    if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
                    if (rangeResp.status === 206) {
                      const cr = String(rangeResp.headers.get('content-range') || '');
                      const crMatch = cr.match(/bytes\s+\d+-\d+\/(\d+)/i);
                      const tot = crMatch ? Number(crMatch[1]) : 0;
                      const chunkBuf = new Uint8Array(await rangeResp.arrayBuffer());
                      if (tot > 0 && isPdfMagicHeader(chunkBuf)) {
                        if (chunkBuf.byteLength >= tot) {
                          fetchedPdfBytesForBlobFallback = chunkBuf;
                          if (chunkBuf.byteLength <= 20 * 1024 * 1024) _storePdfBytesInCache(pdfCacheKey, chunkBuf);
                          pdfSource = { data: chunkBuf.slice(0) };
                        } else {
                          const directFirstBackup = chunkBuf.slice(0);
                          const directRange = _createPdfRangeTransport(tot, chunkBuf, rawUrl);
                          if (directRange) {
                            _rpActivePdfRangeTransport = directRange;
                            window.__rpActivePdfRangeMeta = { totalLength: tot, firstChunkCopy: directFirstBackup, fetchUrl: rawUrl };
                            pdfSource = {
                              range: directRange,
                              length: tot,
                              rangeChunkSize: tot > 20 * 1024 * 1024 ? 1048576 : 524288,
                              disableAutoFetch: true,
                              disableStream: true
                            };
                          }
                        }
                        directRangeHandled = true;
                      }
                    } else if (rangeResp.ok) {
                      const cLen = Number(rangeResp.headers.get('content-length') || 0);
                      if (cLen > 25 * 1024 * 1024) {
                        knownByteLength = Math.max(knownByteLength, cLen);
                        try { await rangeResp.body?.cancel(); } catch (_c) {}
                        directRangeHandled = true;
                      }
                    }
                  } catch (corsRangeErr) {
                    if (corsRangeErr && corsRangeErr.name === 'TypeError') {
                      corsBlockedOnRange = true;
                    }
                  }

                  if (!directRangeHandled && !corsBlockedOnRange && _rpPdfOpenSessionId === mySessionId && (window._rpTabActionEpoch || 0) === startTabEpoch) {
                    const directResp = await runTimedDirectCorsFetch({ mode: 'cors' }, 20000);
                    if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
                    if (directResp.ok) {
                      const cLen = Number(directResp.headers.get('content-length') || 0);
                      if (cLen > 25 * 1024 * 1024) {
                        knownByteLength = Math.max(knownByteLength, cLen);
                        try { await directResp.body?.cancel(); } catch (_c) {}
                      } else {
                        const ab = await directResp.arrayBuffer();
                        if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
                        const bytes = new Uint8Array(ab);
                        const imgMime = _detectImageMagicBytes(bytes);
                        if (imgMime) {
                          const imgBlob = new Blob([bytes], { type: imgMime });
                          showInlineImageInReader(_replaceActivePdfBlobUrl(imgBlob));
                          return;
                        }
                        if (isPdfMagicHeader(bytes)) {
                          lastServerPdfErrorMsg = '';
                          fetchedPdfBytesForBlobFallback = bytes;
                          if (bytes.byteLength <= 40 * 1024 * 1024) _storePdfBytesInCache(pdfCacheKey, bytes, rawUrl, optMatId);
                          pdfSource = { data: bytes.slice(0) };
                        }
                      }
                    }
                  }
                } catch (_corsErr) {}
              }

              // 3. Google Apps Script Cloud Relay for Drive PDFs/images and static-host PDFs (full base64 < 18 MB, or HTTP Range streaming up to 400 MB!)
              const canTryCloudRelay = isGoogleDrive || window.__RP_MEDIA_PROXY_AVAILABLE__ === false;
              if (!customPdfDoc && !pdfSource && _rpPdfOpenSessionId === mySessionId && (window._rpTabActionEpoch || 0) === startTabEpoch && canTryCloudRelay) {
                try {
                  const relayPayload = {
                    fileId: extractGoogleDriveFileId(rawUrl) || '',
                    fileUrl: rawUrl,
                    url: rawUrl,
                    materialId: optMatId || '',
                    bookId: previewBookId || String(normalizedOpts?.bookId || (normalizedOpts?.strictBookDownloadPolicy ? optMatId : '') || ''),
                    isBookSample: Boolean(maxPreviewPages > 0 || normalizedOpts?.isBookSample)
                  };

                  const tryMountGasRangePdf = async (hintBytes) => {
                    if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return false;
                    if (statusMsgEl) startPdfProgressTrickle(80, 'Streaming Large PDF', 'Opening high-speed chunked PDF reader...', 'violet', 350);
                    const initEnd = 262143;
                    const c0Res = await apiCall('getDriveFileBase64', {
                      ...relayPayload,
                      rangeStart: 0,
                      rangeEnd: initEnd
                    }, true);
                    stopPdfProgressTrickle();
                    if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return false;
                    if (c0Res && c0Res.success && c0Res.base64) {
                      const firstBytes = _decodeBase64ToUint8Array(c0Res.base64);
                      if (isPdfMagicHeader(firstBytes)) {
                        const totalLen = Number(c0Res.totalSize || hintBytes || knownByteLength || 0);
                        if (totalLen > firstBytes.byteLength && c0Res.statusCode === 206) {
                          const gasRange = _createGasRangePdfTransport(totalLen, firstBytes.slice(0), relayPayload);
                          if (gasRange) {
                            lastServerPdfErrorMsg = '';
                            knownByteLength = totalLen;
                            _rpActivePdfRangeTransport = gasRange;
                            window.__rpActivePdfRangeMeta = {
                              mode: 'gas',
                              totalLength: totalLen,
                              firstChunkCopy: firstBytes.slice(0),
                              relayPayload: { ...relayPayload }
                            };
                            pdfSource = {
                              range: gasRange,
                              length: totalLen,
                              rangeChunkSize: totalLen > 20 * 1024 * 1024 ? 1048576 : 524288,
                              disableAutoFetch: true,
                              disableStream: true
                            };
                            return true;
                          }
                        } else if (firstBytes.byteLength > 64) {
                          lastServerPdfErrorMsg = '';
                          fetchedPdfBytesForBlobFallback = firstBytes;
                          if (firstBytes.byteLength <= 40 * 1024 * 1024) _storePdfBytesInCache(pdfCacheKey, firstBytes, rawUrl, optMatId);
                          pdfSource = { data: firstBytes.slice(0) };
                          return true;
                        }
                      }
                    }
                    return false;
                  };

                  if (knownByteLength >= 15 * 1024 * 1024) {
                    await tryMountGasRangePdf(knownByteLength);
                  } else {
                    if (statusMsgEl) startPdfProgressTrickle(76, 'Fetching Study Document', 'Loading document securely...', 'violet', 400);
                    const proxyRes = await apiCall('getDriveFileBase64', relayPayload, true);
                    stopPdfProgressTrickle();
                    if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;
                    if (proxyRes && proxyRes.success && proxyRes.base64) {
                      const bytes = _decodeBase64ToUint8Array(proxyRes.base64);
                      const imgMime = _detectImageMagicBytes(bytes);
                      if (imgMime) {
                        const imgBlob = new Blob([bytes], { type: imgMime });
                        showInlineImageInReader(_replaceActivePdfBlobUrl(imgBlob));
                        return;
                      }
                      if (isPdfMagicHeader(bytes)) {
                        lastServerPdfErrorMsg = '';
                        fetchedPdfBytesForBlobFallback = bytes;
                        _storePdfBytesInCache(pdfCacheKey, bytes, rawUrl, optMatId);
                        pdfSource = { data: bytes.slice(0) };
                      }
                    } else if (proxyRes && proxyRes.tooLargeForRelay) {
                      // Large PDF (>18 MB, up to 400 MB): mount GAS HTTP Range transport into native PDF.js canvas so two-finger pinch zoom & Next/Prev work natively!
                      const largeSize = Math.max(knownByteLength, Number(proxyRes.sizeBytes || 26 * 1024 * 1024));
                      knownByteLength = largeSize;
                      await tryMountGasRangePdf(largeSize);
                    } else if (proxyRes && proxyRes.message && !lastServerPdfErrorMsg) {
                      lastServerPdfErrorMsg = String(proxyRes.message);
                    }
                  }
                } catch (_gasErr) {}
              }
            } else {
              // Raw text / passage content (NOT an external HTTP URL): synthesize multi-page interactive PDF
              const synthBytes = await buildInteractiveStudyPdfBytes(docTitle, rawUrl);
              if (synthBytes) {
                fetchedPdfBytesForBlobFallback = synthBytes;
                _storePdfBytesInCache(pdfCacheKey, synthBytes);
                pdfSource = { data: synthBytes.slice(0) };
              }
            }
          }

          if (_rpPdfOpenSessionId !== mySessionId) return;

          if (!customPdfDoc && pdfSource) {
            const statusMsgEl = document.getElementById('custom-pdf-status-msg');
            const setProg = typeof window.__rpSetActivePdfProgressUi === 'function' ? window.__rpSetActivePdfProgressUi : null;
            const startTrickle = typeof window.__rpStartActivePdfTrickle === 'function' ? window.__rpStartActivePdfTrickle : null;
            const stopTrickle = typeof window.__rpStopActivePdfLoaderTrickle === 'function' ? window.__rpStopActivePdfLoaderTrickle : null;
            if (setProg) {
              setProg('Parsing PDF Pages', 'Reading document index & page layout...', 84, 'teal');
            } else if (statusMsgEl) {
              statusMsgEl.innerHTML = renderPdfLoaderHtml('Parsing PDF Pages', 'Reading document index & page layout...', 84, 'teal');
            }
            if (startTrickle) startTrickle(95, 'Parsing PDF Pages', 'Reading document index & page layout...', 'teal', 320);
            const loadWithPdfJs = async (disableWorkerFlag) => {
              const task = pdfjsLib.getDocument({
                ...pdfSource,
                disableWorker: Boolean(disableWorkerFlag),
                cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
                cMapPacked: true
              });
              task.onProgress = (prog) => {
                if (_rpPdfOpenSessionId !== mySessionId || !prog) return;
                const loaded = Number(prog.loaded || 0);
                const total = Number(prog.total || knownByteLength || 0);
                if (total > 0 && setProg) {
                  const pct = Math.min(96, Math.max(82, Math.round(82 + (loaded / total) * 14)));
                  const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
                  const totalMb = (total / (1024 * 1024)).toFixed(1);
                  setProg('Loading Document Index', `${loadedMb} / ${totalMb} MB processed`, pct, 'teal');
                }
              };
              if (pdfSource.range && typeof pdfSource.range.transportReady === 'function') {
                pdfSource.range.transportReady();
              }
              return await Promise.race([
                task.promise,
                new Promise((_, reject) => setTimeout(() => reject(new Error('PDF_PARSE_TIMEOUT')), pdfSource.range ? 90000 : 30000))
              ]);
            };
            try {
              customPdfDoc = await loadWithPdfJs(false);
            } catch (_workerErr) {
              if (_rpPdfOpenSessionId !== mySessionId) {
                if (stopTrickle) stopTrickle();
                return;
              }
              // Retry without web worker with a fresh untransferred buffer / fresh range transport
              if (pdfSource.range && window.__rpActivePdfRangeMeta) {
                const rm = window.__rpActivePdfRangeMeta;
                try { if (_rpActivePdfRangeTransport && typeof _rpActivePdfRangeTransport.abort === 'function') _rpActivePdfRangeTransport.abort(); } catch (_a) {}
                const freshRange = rm.mode === 'gas'
                  ? _createGasRangePdfTransport(rm.totalLength, rm.firstChunkCopy.slice(0), rm.relayPayload)
                  : _createPdfRangeTransport(rm.totalLength, rm.firstChunkCopy.slice(0), rm.fetchUrl);
                if (freshRange) {
                  _rpActivePdfRangeTransport = freshRange;
                  pdfSource = {
                    range: freshRange,
                    length: rm.totalLength,
                    rangeChunkSize: rm.totalLength > 20 * 1024 * 1024 ? 1048576 : 524288,
                    disableAutoFetch: true,
                    disableStream: true
                  };
                }
              } else if (pdfSource.data) {
                pdfSource = { data: fetchedPdfBytesForBlobFallback ? fetchedPdfBytesForBlobFallback.slice(0) : pdfSource.data };
              }
              customPdfDoc = await loadWithPdfJs(true);
            } finally {
              if (stopTrickle) stopTrickle();
            }
            if (_rpPdfOpenSessionId !== mySessionId) return;
            _storePdfDocInCache(pdfCacheKey, customPdfDoc);
          }

          if (customPdfDoc) {
            const rawNumPages = customPdfDoc.numPages || 1;
            const previewCap = Number(window.__activeReaderDocMeta?.maxPreviewPages || 0);
            customPdfTotalPages = previewCap > 0 ? Math.min(rawNumPages, previewCap) : rawNumPages;
            customPdfPageNum = 1;
            customPdfFallbackUnbounded = false;
            customPdfFallbackIsDrivePreview = false;
            if (typeof window.__rpSetActivePdfProgressUi === 'function') {
              window.__rpSetActivePdfProgressUi('Rendering Page 1', `Drawing page 1 of ${customPdfTotalPages}...`, 98, 'teal');
            }
            await renderCustomPdfPage(customPdfPageNum);
            const statusMsg = document.getElementById('custom-pdf-status-msg');
            if (statusMsg) statusMsg.style.display = 'none';
            if (customPdfTotalPages > 1) {
              const docRef = customPdfDoc;
              setTimeout(() => {
                if (customPdfDoc !== docRef || _rpPdfOpenSessionId !== mySessionId) return;
                docRef.getPage(2).catch(() => {});
              }, 350);
            }
            return;
          }
        }
      } catch (err) {
        console.warn('PDF Canvas fallback activated:', err);
      }
      if (_rpPdfOpenSessionId !== mySessionId || (window._rpTabActionEpoch || 0) !== startTabEpoch) return;

      // Full-viewport fallback inside #custom-pdf-fallback-frame
      const statusMsg = document.getElementById('custom-pdf-status-msg');
      const canvasWrap = document.getElementById('pdf-zoomable-wrapper');
      const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
      if (statusMsg) statusMsg.style.display = 'none';
      if (canvasWrap) canvasWrap.style.display = 'none';

      let embedTargetUrl = '';
      if (fetchedPdfBytesForBlobFallback && fetchedPdfBytesForBlobFallback.byteLength > 64) {
        try {
          const blob = new Blob([fetchedPdfBytesForBlobFallback], { type: 'application/pdf' });
          embedTargetUrl = _replaceActivePdfBlobUrl(blob);
          lastServerPdfErrorMsg = '';
        } catch (_blobErr) {}
      } else if (proxyLargeStreamReady && !lastServerPdfErrorMsg && protectedProxyUrl.startsWith('/api/media-proxy')) {
        embedTargetUrl = protectedProxyUrl;
      }

      if (fallbackEl) {
        fallbackEl.style.display = 'block';
        fallbackEl.innerHTML = `${buildFallbackEmbedHtml(embedTargetUrl, lastServerPdfErrorMsg)}<div class="global-watermark-layer rp-pdf-page-watermark" style="position: absolute; inset: 0; opacity: 0.075; z-index: 6; pointer-events: none; color: #0f172a; overflow: hidden;"></div>`;
        applyFallbackPdfZoomLayout();
        renderGlobalWatermark();
      }
      if (resolvedFallbackEmbedBaseUrl) {
        customPdfRawEmbedUrl = resolvedFallbackEmbedBaseUrl;
      }
      customPdfFallbackIsDrivePreview = Boolean(resolvedFallbackEmbedIsDrive);
      customPdfFallbackUnbounded = Boolean(resolvedFallbackEmbedBaseUrl && nonPdfFallbackType !== 'html');
      customPdfTotalPages = customPdfFallbackUnbounded ? (maxPreviewPages || 9999) : 1;
      customPdfPageNum = 1;
      updateCustomPdfIndicatorOnly();
    }

function _navigateFallbackPdfIframe(pageNum) {
      const targetPage = Math.max(1, parseInt(String(pageNum || '1'), 10) || 1);
      const iframe = document.getElementById('custom-pdf-embed-iframe');
      if (!iframe) return;
      if (customPdfFallbackIsDrivePreview) {
        const scrollContainer = document.getElementById('custom-pdf-scroll-container');
        if (scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight + 20) {
          const stepH = Math.max(260, Math.round(scrollContainer.clientHeight * 0.85));
          scrollContainer.scrollTo({ top: Math.max(0, (targetPage - 1) * stepH), behavior: 'smooth' });
        }
        const driveBase = String(customPdfRawEmbedUrl || iframe.getAttribute('src') || '').split('#')[0].trim();
        if (driveBase) {
          const nextDriveUrl = `${driveBase}#page=${targetPage}`;
          try {
            const clone = iframe.cloneNode(false);
            clone.setAttribute('src', nextDriveUrl);
            if (iframe.parentNode) {
              iframe.parentNode.replaceChild(clone, iframe);
              return;
            }
          } catch (_drvRepErr) {}
          iframe.src = nextDriveUrl;
        }
        return;
      }
      const baseUrl = String(customPdfRawEmbedUrl || iframe.getAttribute('src') || '').split('#')[0].trim();
      if (!baseUrl) return;
      const nextUrl = `${baseUrl}#page=${targetPage}&toolbar=0&navpanes=0&view=FitH`;
      // Replace the iframe element cleanly so Chrome, Edge, Android WebView & Safari actually jump pages
      // (browsers often ignore hash-only src updates on already-loaded PDF frames)
      try {
        const clone = iframe.cloneNode(false);
        clone.setAttribute('src', nextUrl);
        if (iframe.parentNode) {
          iframe.parentNode.replaceChild(clone, iframe);
          return;
        }
      } catch (_replaceErr) {}
      iframe.src = 'about:blank';
      setTimeout(() => {
        const liveFrame = document.getElementById('custom-pdf-embed-iframe');
        if (liveFrame) liveFrame.src = nextUrl;
      }, 20);
    }

function bindPdfTouchGestures() {
      const container = document.getElementById('custom-pdf-scroll-container');
      if (!container || container.dataset.rpPdfGesturesBound === '1') return;
      container.dataset.rpPdfGesturesBound = '1';
      container.style.touchAction = 'pan-x pan-y';

      let pinchStartDist = 0;
      let pinchStartZoom = 1;
      let isPinching = false;
      let swipeStartX = 0;
      let swipeStartY = 0;
      let swipeStartTime = 0;
      let isPanDragging = false;
      let panStartX = 0;
      let panStartY = 0;
      let panScrollLeft = 0;
      let panScrollTop = 0;
      let lastTapTime = 0;
      let wheelZoomCommitTimer = null;

      const calcDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const getActiveZoomTarget = () => {
        const canvasWrap = document.getElementById('pdf-zoomable-wrapper');
        if (canvasWrap && canvasWrap.style.display !== 'none' && customPdfDoc) return canvasWrap;
        const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
        if (fallbackEl && fallbackEl.style.display !== 'none') return fallbackEl;
        return canvasWrap || fallbackEl;
      };
      const setFallbackIframePointerEvents = (val) => {
        const frame = document.getElementById('custom-pdf-embed-iframe');
        if (frame) frame.style.pointerEvents = val;
      };
      const commitPdfZoomValue = (nextZoomVal) => {
        const clamped = Math.max(0.5, Math.min(3.5, +Number(nextZoomVal || 1).toFixed(2)));
        if (Math.abs(clamped - pdfZoomLevel) < 0.02) return;
        pdfZoomLevel = clamped;
        if (customPdfDoc) renderCustomPdfPage(customPdfPageNum);
        else applyFallbackPdfZoomLayout();
        updateCustomPdfIndicatorOnly();
      };

      container.addEventListener('touchstart', (e) => {
        if (!e.touches) return;
        if (e.touches.length === 2) {
          e.preventDefault();
          isPinching = true;
          isPanDragging = false;
          setFallbackIframePointerEvents('none');
          pinchStartDist = Math.max(10, calcDist(e.touches[0], e.touches[1]));
          pinchStartZoom = pdfZoomLevel || 1;
          return;
        }
        if (e.touches.length === 1) {
          isPinching = false;
          swipeStartX = e.touches[0].clientX;
          swipeStartY = e.touches[0].clientY;
          swipeStartTime = Date.now();
          if (pdfZoomLevel > 1.05) {
            isPanDragging = true;
            panStartX = e.touches[0].clientX;
            panStartY = e.touches[0].clientY;
            panScrollLeft = container.scrollLeft;
            panScrollTop = container.scrollTop;
          } else {
            isPanDragging = false;
          }
        }
      }, { passive: false });

      container.addEventListener('touchmove', (e) => {
        if (!e.touches) return;
        if (isPinching && e.touches.length === 2) {
          e.preventDefault();
          const dist = calcDist(e.touches[0], e.touches[1]);
          const ratio = dist / Math.max(10, pinchStartDist);
          const nextZoom = Math.max(0.5, Math.min(3.5, +(pinchStartZoom * ratio).toFixed(2)));
          const target = getActiveZoomTarget();
          if (target) {
            target.style.transformOrigin = 'top center';
            target.style.transform = `scale(${(nextZoom / Math.max(0.5, pdfZoomLevel || 1)).toFixed(3)})`;
          }
          container.dataset.rpPendingPinchZoom = String(nextZoom);
          return;
        }
        if (isPanDragging && e.touches.length === 1 && pdfZoomLevel > 1.05) {
          const dx = e.touches[0].clientX - panStartX;
          const dy = e.touches[0].clientY - panStartY;
          container.scrollLeft = panScrollLeft - dx;
          container.scrollTop = panScrollTop - dy;
        }
      }, { passive: false });

      const finishPinchGesture = () => {
        isPinching = false;
        setFallbackIframePointerEvents('auto');
        const canvasWrap = document.getElementById('pdf-zoomable-wrapper');
        if (canvasWrap) canvasWrap.style.transform = '';
        const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
        if (fallbackEl) fallbackEl.style.transform = '';
        const pendingZoom = parseFloat(container.dataset.rpPendingPinchZoom || '');
        delete container.dataset.rpPendingPinchZoom;
        if (Number.isFinite(pendingZoom) && Math.abs(pendingZoom - pdfZoomLevel) >= 0.03) {
          commitPdfZoomValue(pendingZoom);
        }
      };

      container.addEventListener('touchend', (e) => {
        if (isPinching && (!e.touches || e.touches.length < 2)) {
          finishPinchGesture();
          return;
        }
        isPanDragging = false;
        if (!e.changedTouches || e.changedTouches.length !== 1) return;
        const dt = Date.now() - swipeStartTime;
        const dx = e.changedTouches[0].clientX - swipeStartX;
        const dy = e.changedTouches[0].clientY - swipeStartY;

        // Double-tap quick zoom toggle (100% <-> 175%)
        if (dt < 260 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
          const now = Date.now();
          if (now - lastTapTime < 300) {
            lastTapTime = 0;
            commitPdfZoomValue(pdfZoomLevel > 1.15 ? 1.0 : 1.75);
            return;
          }
          lastTapTime = now;
          return;
        }

        // Horizontal finger swipe left/right to turn PDF pages
        if (dt < 750 && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          const atLeftEdge = container.scrollLeft <= 6;
          const atRightEdge = (container.scrollLeft + container.clientWidth) >= (container.scrollWidth - 8);
          if (pdfZoomLevel <= 1.08 || (dx < 0 && atRightEdge) || (dx > 0 && atLeftEdge)) {
            changeCustomPdfPage(dx < 0 ? 1 : -1);
          }
        }
      }, { passive: true });

      container.addEventListener('touchcancel', () => {
        if (isPinching) finishPinchGesture();
        isPanDragging = false;
      }, { passive: true });

      // iOS / Safari two-finger gesture events fallback
      let safariGestureBaseZoom = 1;
      container.addEventListener('gesturestart', (e) => {
        e.preventDefault();
        safariGestureBaseZoom = pdfZoomLevel || 1;
        setFallbackIframePointerEvents('none');
      }, { passive: false });
      container.addEventListener('gesturechange', (e) => {
        e.preventDefault();
        const scale = Number(e.scale || 1);
        const nextZoom = Math.max(0.5, Math.min(3.5, +(safariGestureBaseZoom * scale).toFixed(2)));
        const target = getActiveZoomTarget();
        if (target) {
          target.style.transformOrigin = 'top center';
          target.style.transform = `scale(${(nextZoom / Math.max(0.5, pdfZoomLevel || 1)).toFixed(3)})`;
        }
        container.dataset.rpPendingPinchZoom = String(nextZoom);
      }, { passive: false });
      container.addEventListener('gestureend', () => {
        finishPinchGesture();
      }, { passive: true });

      // Trackpad two-finger pinch zoom (Ctrl + wheel on desktop/laptop browsers)
      container.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const deltaScale = e.deltaY < 0 ? 0.12 : -0.12;
        const targetZoom = Math.max(0.5, Math.min(3.5, +(pdfZoomLevel + deltaScale).toFixed(2)));
        clearTimeout(wheelZoomCommitTimer);
        const target = getActiveZoomTarget();
        if (target) {
          target.style.transformOrigin = 'top center';
          target.style.transform = `scale(${(targetZoom / Math.max(0.5, pdfZoomLevel || 1)).toFixed(3)})`;
        }
        wheelZoomCommitTimer = setTimeout(() => {
          if (target) target.style.transform = '';
          commitPdfZoomValue(targetZoom);
        }, 70);
      }, { passive: false });
    }

export function updateCustomPdfIndicatorOnly() {
      const previewCap = Number(window.__activeReaderDocMeta?.maxPreviewPages || 0);
      const isUnboundedFallback = !customPdfDoc && customPdfFallbackUnbounded;
      const pageInput = document.getElementById('custom-pdf-page-input');
      if (pageInput) {
        pageInput.max = isUnboundedFallback ? String(previewCap || 9999) : String(customPdfTotalPages || 1);
        pageInput.value = String(customPdfPageNum || 1);
      }
      const indicator = document.getElementById('custom-pdf-page-indicator');
      if (indicator) {
        if (isUnboundedFallback && !previewCap) {
          indicator.innerText = `· ${Math.round(pdfZoomLevel * 100)}%`;
        } else {
          const shownTotal = isUnboundedFallback && previewCap > 0 ? previewCap : (customPdfTotalPages || 1);
          indicator.innerText = `/ ${shownTotal} · ${Math.round(pdfZoomLevel * 100)}%`;
        }
      }
      const prevBtn = document.getElementById('pdf-prev-page-btn');
      const nextBtn = document.getElementById('pdf-next-page-btn');
      if (prevBtn) prevBtn.disabled = customPdfPageNum <= 1;
      if (nextBtn) {
        nextBtn.disabled = isUnboundedFallback
          ? (previewCap > 0 && customPdfPageNum >= previewCap)
          : (customPdfPageNum >= customPdfTotalPages);
      }
    }

export function jumpToCustomPdfPage(rawPage) {
      const previewCap = Number(window.__activeReaderDocMeta?.maxPreviewPages || 0);
      const isUnboundedFallback = !customPdfDoc && customPdfFallbackUnbounded;
      const rawTotal = customPdfDoc
        ? (customPdfDoc.numPages || 1)
        : (isUnboundedFallback ? (previewCap || 9999) : (customPdfTotalPages || 1));
      const total = previewCap > 0 ? Math.min(rawTotal, previewCap) : rawTotal;
      customPdfTotalPages = total;
      const requested = parseInt(String(rawPage || '1'), 10) || 1;
      if (previewCap > 0 && requested > previewCap) {
        showToast(`Free preview is limited to the first ${previewCap} pages. Purchase the eBook to unlock all pages!`);
      }
      const target = Math.max(1, Math.min(total, requested));
      customPdfPageNum = target;
      if (customPdfDoc) {
        renderCustomPdfPage(customPdfPageNum);
      } else {
        _navigateFallbackPdfIframe(customPdfPageNum);
        updateCustomPdfIndicatorOnly();
      }
      const scrollContainer = document.getElementById('custom-pdf-scroll-container');
      if (scrollContainer && !customPdfFallbackIsDrivePreview) scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
    }

let _customPdfPendingPage = null;
let _customPdfResizeTimer = null;

if (typeof window !== 'undefined' && !window.__rpPdfResizeBound) {
      window.__rpPdfResizeBound = true;
      const schedulePdfViewportRelayout = () => {
        const modal = document.getElementById('reader-modal');
        if (!modal || modal.style.display === 'none') return;
        const pdfWrap = document.getElementById('custom-pdf-scroll-container');
        if (!pdfWrap) return;
        clearTimeout(_customPdfResizeTimer);
        _customPdfResizeTimer = setTimeout(() => {
          if (customPdfDoc) {
            renderCustomPdfPage(customPdfPageNum);
          } else {
            applyFallbackPdfZoomLayout();
          }
        }, 140);
      };
      window.addEventListener('resize', schedulePdfViewportRelayout);
      document.addEventListener('fullscreenchange', schedulePdfViewportRelayout);
      document.addEventListener('webkitfullscreenchange', schedulePdfViewportRelayout);
    }

function applyFallbackPdfZoomLayout() {
      const fallbackEl = document.getElementById('custom-pdf-fallback-frame');
      if (!fallbackEl || fallbackEl.style.display === 'none') return;
      const scrollContainer = document.getElementById('custom-pdf-scroll-container');
      const topBar = document.getElementById('reader-modal-top-bar');
      const topBarH = (topBar && topBar.style.display !== 'none') ? topBar.offsetHeight : 0;
      const containerW = (scrollContainer && scrollContainer.clientWidth > 120) ? scrollContainer.clientWidth : (window.innerWidth || 360);
      const containerH = (scrollContainer && scrollContainer.clientHeight > 120) ? scrollContainer.clientHeight : ((window.innerHeight || 640) - topBarH);
      const baseWidth = Math.max(240, containerW - 14);
      const baseHeight = Math.max(180, containerH - 14);
      const zoomedWidth = Math.round(baseWidth * pdfZoomLevel);
      const zoomedHeight = Math.round(baseHeight * pdfZoomLevel);

      fallbackEl.style.maxWidth = 'none';
      fallbackEl.style.transform = 'none';
      fallbackEl.style.width = `${zoomedWidth}px`;
      fallbackEl.style.height = `${zoomedHeight}px`;

      const innerBox = fallbackEl.firstElementChild;
      if (innerBox) {
        innerBox.style.width = `${zoomedWidth}px`;
        innerBox.style.height = `${zoomedHeight}px`;
      }
    }

export async function renderCustomPdfPage(pageNum) {
      if (!customPdfDoc) {
        applyFallbackPdfZoomLayout();
        updateCustomPdfIndicatorOnly();
        return;
      }
      if (customPdfRendering) {
        _customPdfPendingPage = pageNum;
        return;
      }
      customPdfRendering = true;
      _customPdfPendingPage = null;
      try {
        const page = await customPdfDoc.getPage(pageNum);
        let scrollContainer = document.getElementById('custom-pdf-scroll-container');
        if (scrollContainer && (scrollContainer.clientWidth < 120 || scrollContainer.clientHeight < 120)) {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          scrollContainer = document.getElementById('custom-pdf-scroll-container');
        }
        const topBar = document.getElementById('reader-modal-top-bar');
        const topBarH = (topBar && topBar.style.display !== 'none') ? topBar.offsetHeight : 42;
        const unscaledViewport = page.getViewport({ scale: 1.0 });
        const containerAvailW = Math.max(240, ((scrollContainer && scrollContainer.clientWidth > 120) ? scrollContainer.clientWidth : (window.innerWidth || 360)) - 24);
        const containerAvailH = Math.max(260, ((scrollContainer && scrollContainer.clientHeight > 120) ? scrollContainer.clientHeight : ((window.innerHeight || 640) - topBarH)) - 24);
        const fitWidthScale = containerAvailW / Math.max(1, unscaledViewport.width);
        const fitHeightScale = containerAvailH / Math.max(1, unscaledViewport.height);
        // True Fit-to-Screen: fits full page width & height inside the screen on open across mobile, tablet & desktop
        const fitScale = Math.min(fitWidthScale, fitHeightScale);
        const effectiveScale = Math.max(0.25, Math.min(4.5, fitScale * pdfZoomLevel));
        const viewport = page.getViewport({ scale: effectiveScale });

        const canvas = document.getElementById('custom-pdf-canvas');
        if (!canvas) {
          customPdfRendering = false;
          return;
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const ctx = canvas.getContext('2d');
        canvas.width = Math.round(viewport.width * dpr);
        canvas.height = Math.round(viewport.height * dpr);
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        await page.render({ canvasContext: ctx, viewport: viewport }).promise;

        // In-website viewer relies solely on the portal's .global-watermark-layer overlay (no baked canvas watermark).
        // Downloaded PDFs still receive per-page PDF watermarks via downloadItem / applyWatermarkToPdfBytes.
        updateCustomPdfIndicatorOnly();
      } finally {
        customPdfRendering = false;
        if (_customPdfPendingPage !== null) {
          const nextPage = _customPdfPendingPage;
          _customPdfPendingPage = null;
          renderCustomPdfPage(nextPage);
        }
      }
    }

export function changeCustomPdfPage(delta) {
      const previewCap = Number(window.__activeReaderDocMeta?.maxPreviewPages || 0);
      const isUnboundedFallback = !customPdfDoc && customPdfFallbackUnbounded;
      const rawTotal = customPdfDoc
        ? (customPdfDoc.numPages || 1)
        : (isUnboundedFallback ? (previewCap || 9999) : (customPdfTotalPages || 1));
      const total = previewCap > 0 ? Math.min(rawTotal, previewCap) : rawTotal;
      customPdfTotalPages = total;
      const next = customPdfPageNum + delta;
      if (next < 1) {
        updateCustomPdfIndicatorOnly();
        return;
      }
      if (next > total) {
        if (previewCap > 0 && rawTotal > previewCap) {
          showToast(`Free sample ends at page ${previewCap}. Buy the full eBook to read all ${rawTotal} pages!`);
        }
        updateCustomPdfIndicatorOnly();
        return;
      }
      customPdfPageNum = next;
      if (customPdfDoc) {
        renderCustomPdfPage(customPdfPageNum);
      } else {
        _navigateFallbackPdfIframe(customPdfPageNum);
        updateCustomPdfIndicatorOnly();
      }
      const scrollContainer = document.getElementById('custom-pdf-scroll-container');
      if (scrollContainer && !customPdfFallbackIsDrivePreview) scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
    }

export function adjustPdfZoom(amount) {
      pdfZoomLevel = Math.max(0.5, Math.min(3.5, +(pdfZoomLevel + amount).toFixed(2)));
      if (customPdfDoc) {
        renderCustomPdfPage(customPdfPageNum);
      } else {
        applyFallbackPdfZoomLayout();
      }
      updateCustomPdfIndicatorOnly();
    }

export function resetPdfZoom() {
      pdfZoomLevel = 1.0;
      if (customPdfDoc) {
        renderCustomPdfPage(customPdfPageNum);
      } else {
        applyFallbackPdfZoomLayout();
      }
      updateCustomPdfIndicatorOnly();
    }

export function stopAllPortalAudioAndMediaPlayback() {
      try {
        if (typeof activeFiveSecCountdownTimer !== 'undefined' && activeFiveSecCountdownTimer) {
          clearInterval(activeFiveSecCountdownTimer);
          activeFiveSecCountdownTimer = null;
        }
        if (typeof stopExamHallSynth === 'function') stopExamHallSynth();
        if (typeof stopTtsDictationSpeech === 'function') stopTtsDictationSpeech();
        if (typeof sendYouTubeAudioCommand === 'function') sendYouTubeAudioCommand('pauseVideo');
        if (typeof stopSynthMicRecording === 'function') stopSynthMicRecording(true);

        document.querySelectorAll('audio, video').forEach(mediaEl => {
          try {
            mediaEl.pause();
            mediaEl.currentTime = 0;
            mediaEl.removeAttribute('src');
            mediaEl.load();
          } catch (e) {}
        });

        ['stenoshala-youtube-audio'].forEach(ifrId => {
          const ifr = document.getElementById(ifrId);
          if (ifr) {
            try { ifr.src = 'about:blank'; } catch (e) {}
          }
        });

        const dynMount = document.getElementById('stenoshala-dynamic-media-mount');
        if (dynMount) {
          dynMount.querySelectorAll('iframe').forEach(ifr => {
            try { ifr.src = 'about:blank'; } catch (e) {}
          });
        }
      } catch (e) {}
    }

export function cancelStenoTest(forceSkipPrompt = false) {
      if (!forceSkipPrompt && typeof window.isAnyActiveExamRunning === 'function' && window.isAnyActiveExamRunning() && typeof window.promptSaveOrStayBeforeExamExit === 'function') {
        window.promptSaveOrStayBeforeExamExit(
          () => cancelStenoTest(true),
          'You can stay in the test, save & pause your draft to resume from any device, exit without submitting, or submit now.',
          () => {
            if (typeof window.clearActiveTypingExamDraft === 'function') window.clearActiveTypingExamDraft();
            cancelStenoTest(true);
            showToast('Exited exam without submitting.');
          }
        );
        return;
      }
      document.body.classList.remove('reading-time-fullscreen-lock');
      exitImmersiveFullscreenLock('active-test-modal');
      try {
        if (typeof portalState.testTimerInterval !== 'undefined' && portalState.testTimerInterval) {
          clearInterval(portalState.testTimerInterval);
          portalState.testTimerInterval = null;
        }
        if (window.activeTestTimer) {
          clearInterval(window.activeTestTimer);
          window.activeTestTimer = null;
        }
        if (typeof window.stopMinuteByMinuteTelemetryTracker === 'function') {
          window.stopMinuteByMinuteTelemetryTracker();
        }
        portalState.isTypingTimerStarted = false;
        portalState.isTestPaused = false;
        if (portalState.variableSpeedIntervalId) {
          clearInterval(portalState.variableSpeedIntervalId);
          portalState.variableSpeedIntervalId = null;
        }
        window.isVariableSpeedDictationEnabled = false;
        window._activeSurgeWpmDelta = 0;

        stopAllPortalAudioAndMediaPlayback();
        if (typeof toggleMobileExamFocusMode === 'function') toggleMobileExamFocusMode();

        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }

        const mainBody = document.getElementById('test-main-body-container');
        if (mainBody) mainBody.innerHTML = '';

        const statusBar = document.getElementById('live-typing-status-bar');
        if (statusBar) statusBar.style.display = 'none';
        const transcribeModal = document.getElementById('transcribe-exam-select-modal');
        if (transcribeModal) transcribeModal.style.display = 'none';
        const testModal = document.getElementById('active-test-modal');
        if (testModal) testModal.style.display = 'none';
        const activeTestInterface = document.getElementById('active-test-interface');
        if (activeTestInterface) activeTestInterface.style.display = 'none';
        const completePassageBtn = document.getElementById('btn-toggle-complete-passage');
        if (completePassageBtn) completePassageBtn.style.display = 'none';
        if (typeof window.stopLiveReadAloudChecker === 'function') {
          window.stopLiveReadAloudChecker(false);
        }
        if (typeof window.stopLiveExamProctoringHeartbeat === 'function') {
          window.stopLiveExamProctoringHeartbeat('ended');
        }
        const wasLiveTest = Boolean(window.activeScheduledLiveTestObj);
        const liveOriginTab = window.activeScheduledLiveTestObj?._originTab || '';
        window.isCountUpTimerMode = false;
        window._rpTypingScrollbarOnlyActive = false;
        window.activeScheduledLiveTestEndTime = null;
        window.activeScheduledLiveTestObj = null;
        window._rpActiveCombinedLiveTestState = null;
        updateTestSubmitMinTimeLockUI(999999);
        showToast('Exited test & stopped all audio playback.');
        if (typeof window.applyPendingSwUpdateIfReady === 'function' && window.applyPendingSwUpdateIfReady()) {
          return;
        }
        const returnTab = liveOriginTab || window.lastOriginTabBeforeTest || window.currentActiveViewName || portalState.activeTab || 'dashboard';
        if (portalState.activeTab !== returnTab) {
          navigateTo(returnTab, false, !wasLiveTest);
        }
        if (wasLiveTest || returnTab === 'livetests') {
          const ltGrid = document.getElementById('dedicated-livetests-grid');
          if (ltGrid && ltGrid.dataset) ltGrid.dataset.rpRenderSig = '';
          if (typeof renderDedicatedLiveTestsTab === 'function') renderDedicatedLiveTestsTab();
          if (typeof renderLiveTestsEverywhere === 'function') renderLiveTestsEverywhere();
        }
      } catch (err) {
        console.error('cancelStenoTest error:', err);
        stopAllPortalAudioAndMediaPlayback();
        const testModal = document.getElementById('active-test-modal');
        if (testModal) testModal.style.display = 'none';
      }
    }

export function togglePauseStenoTest() {
      portalState.isTestPaused = !portalState.isTestPaused;
      const pauseBtn = document.getElementById('test-pause-btn');
      const audioElem = document.getElementById('active-bg-audio') || document.getElementById('stenoshala-dictation-audio');
      const userInputEl = document.getElementById('test-user-input');

      if (portalState.isTestPaused) {
        if (pauseBtn) pauseBtn.innerHTML = '<i class="fa-solid fa-play"></i> Resume';
        if (audioElem) audioElem.pause();
        if (userInputEl) {
          window.__rpPausedInputSnapshot = userInputEl.value;
          userInputEl.readOnly = true;
          userInputEl.disabled = true;
          userInputEl.setAttribute('aria-disabled', 'true');
          userInputEl.blur();
          const wrap = userInputEl.parentElement;
          if (wrap) {
            if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
            let overlay = document.getElementById('test-paused-input-overlay');
            if (!overlay) {
              overlay = document.createElement('div');
              overlay.id = 'test-paused-input-overlay';
              overlay.style.cssText = 'position:absolute; inset:0; z-index:25; background:rgba(15,23,42,0.58); backdrop-filter:blur(2px); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; border-radius:inherit; color:#fff; text-align:center; padding:16px;';
              overlay.innerHTML = `
                <div style="font-size:15px; font-weight:900; letter-spacing:0.02em;"><i class="fa-solid fa-pause-circle"></i> Test Paused — Typing Locked</div>
                <div style="font-size:12px; color:#e2e8f0; max-width:320px;">Editing is disabled while paused. Click <strong>Resume</strong> to continue typing.</div>
                <button type="button" class="btn btn-primary btn-sm" onclick="togglePauseStenoTest()"><i class="fa-solid fa-play"></i> Resume Test</button>
              `;
              wrap.appendChild(overlay);
            }
          }
        }
        updateLiveTypingStatusBar('Paused (Input Locked)');
        if (typeof window.captureActiveExamAutosave === 'function') {
          window.captureActiveExamAutosave(true);
        }
        showToast('Test paused — typing box locked & progress synced to cloud.');
      } else {
        if (pauseBtn) pauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
        if (audioElem && !(window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce)) {
          if (typeof window._reapplyAuthoritativeDictationSpeed === 'function') {
            window._reapplyAuthoritativeDictationSpeed('resume');
          }
          audioElem.play().catch(() => {});
        }
        const overlay = document.getElementById('test-paused-input-overlay');
        if (overlay) overlay.remove();
        if (userInputEl) {
          userInputEl.readOnly = false;
          userInputEl.disabled = false;
          userInputEl.removeAttribute('aria-disabled');
          userInputEl.focus();
        }
        updateLiveTypingStatusBar('Typing Active');
        showToast('Test resumed — typing unlocked.');
      }
    }

export function handleTestPaste(event) {
      if (portalState.isTestPaused) {
        event.preventDefault();
        showToast('Test is paused — click Resume before editing.');
        return;
      }
      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
      const mode = String(rules.copyPasteMode || (rules.copyPasteRestricted === true ? 'no' : 'yes')).toLowerCase();
      if (mode === 'no' || mode === 'copy_only') {
        event.preventDefault();
        showToast(mode === 'copy_only' ? 'Paste is disabled (Copy-Only policy active for this exam).' : 'Copy & Paste is disabled for this exam.');
      }
    }

export function handleTestCopy(event) {
      if (portalState.isTestPaused) {
        event.preventDefault();
        return;
      }
      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
      const mode = String(rules.copyPasteMode || (rules.copyPasteRestricted === true ? 'no' : 'yes')).toLowerCase();
      if (mode === 'no' || mode === 'paste_only') {
        event.preventDefault();
        showToast(mode === 'paste_only' ? 'Copy is disabled (Paste-Only policy active for this exam).' : 'Copying text is disabled for this exam.');
      }
    }

export function handleTestCut(event) {
      if (portalState.isTestPaused) {
        event.preventDefault();
        showToast('Test is paused — click Resume before editing.');
        return;
      }
      const rules = window.currentExamRules || getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {};
      const mode = String(rules.copyPasteMode || (rules.copyPasteRestricted === true ? 'no' : 'yes')).toLowerCase();
      if (mode === 'no' || mode === 'paste_only') {
        event.preventDefault();
        showToast(mode === 'paste_only' ? 'Cutting text is disabled (Paste-Only policy active for this exam).' : 'Cutting text is disabled for this exam.');
      }
    }

export function handleTestInput() {
      if (portalState.isTestPaused) {
        const userInputEl = document.getElementById('test-user-input');
        if (userInputEl && typeof window.__rpPausedInputSnapshot === 'string') {
          userInputEl.value = window.__rpPausedInputSnapshot;
        }
        return;
      }
      if (!portalState.isTypingTimerStarted) {
        portalState.isTypingTimerStarted = true;
        portalState.testStartTime = Date.now();
        startTestTimer(portalState.testDurationMinutes * 60);
      }
      handleTypingInputProgress();
    }

let _lastEmbeddedImageScrollNavAt = 0;

export function initImageDragAndPan() {
      const stage = document.getElementById('embedded-image-scroll-stage');
      if (!stage) return;
      let isPanning = false;
      let panStartX = 0, panStartY = 0, scrollLeftStart = 0, scrollTopStart = 0;

      stage.onmousedown = (e) => {
        if (customImageZoomLevel <= 1) return;
        isPanning = true;
        stage.style.cursor = 'grabbing';
        panStartX = e.pageX - stage.offsetLeft;
        panStartY = e.pageY - stage.offsetTop;
        scrollLeftStart = stage.scrollLeft;
        scrollTopStart = stage.scrollTop;
        e.preventDefault();
      };
      stage.onmouseleave = () => { isPanning = false; stage.style.cursor = 'grab'; };
      stage.onmouseup = () => { isPanning = false; stage.style.cursor = 'grab'; };
      stage.onmousemove = (e) => {
        if (!isPanning) return;
        e.preventDefault();
        const x = e.pageX - stage.offsetLeft;
        const y = e.pageY - stage.offsetTop;
        stage.scrollLeft = scrollLeftStart - (x - panStartX);
        stage.scrollTop = scrollTopStart - (y - panStartY);
      };

      if (stage.dataset.entitledScrollNavBound !== '1') {
        stage.dataset.entitledScrollNavBound = '1';

        const triggerScrollStep = (dir) => {
          const meta = window.__activeEmbeddedImageMeta || {};
          if (meta.playlistSource !== 'words') return;
          const now = Date.now();
          if (now - _lastEmbeddedImageScrollNavAt < 320) return;
          _lastEmbeddedImageScrollNavAt = now;
          navigateEmbeddedImageModal(dir);
        };

        stage.addEventListener('wheel', (e) => {
          const meta = window.__activeEmbeddedImageMeta || {};
          if (meta.playlistSource !== 'words') return;
          if (e.ctrlKey || customImageZoomLevel > 1.05) return;
          const dx = e.deltaX || 0;
          const dy = e.deltaY || 0;
          const dominantDelta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
          if (Math.abs(dominantDelta) < 22) return;
          e.preventDefault();
          triggerScrollStep(dominantDelta > 0 ? 1 : -1);
        }, { passive: false });

        let touchStartX = 0;
        let touchStartY = 0;
        let touchStartTime = 0;
        let multiTouch = false;
        let pinchStartDist = 0;
        let pinchStartZoom = 1;
        let isTouchPanning = false;
        let touchPanScrollLeft = 0;
        let touchPanScrollTop = 0;
        let lastImgTapAt = 0;

        const calcTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

        stage.addEventListener('touchstart', (e) => {
          if (!e.touches) return;
          if (e.touches.length === 2) {
            multiTouch = true;
            isTouchPanning = false;
            pinchStartDist = Math.max(10, calcTouchDist(e.touches[0], e.touches[1]));
            pinchStartZoom = customImageZoomLevel || 1;
            return;
          }
          if (e.touches.length !== 1) {
            multiTouch = true;
            return;
          }
          multiTouch = false;
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
          touchStartTime = Date.now();
          if (customImageZoomLevel > 1.05) {
            isTouchPanning = true;
            touchPanScrollLeft = stage.scrollLeft;
            touchPanScrollTop = stage.scrollTop;
          } else {
            isTouchPanning = false;
          }
        }, { passive: true });

        stage.addEventListener('touchmove', (e) => {
          if (!e.touches) return;
          if (e.touches.length === 2) {
            e.preventDefault();
            multiTouch = true;
            const curDist = calcTouchDist(e.touches[0], e.touches[1]);
            const scaleFactor = curDist / Math.max(10, pinchStartDist);
            customImageZoomLevel = Math.max(0.5, Math.min(4.0, +(pinchStartZoom * scaleFactor).toFixed(2)));
            updateImageTransform();
            return;
          }
          if (isTouchPanning && e.touches.length === 1 && customImageZoomLevel > 1.05) {
            const dx = e.touches[0].clientX - touchStartX;
            const dy = e.touches[0].clientY - touchStartY;
            stage.scrollLeft = touchPanScrollLeft - dx;
            stage.scrollTop = touchPanScrollTop - dy;
          }
        }, { passive: false });

        stage.addEventListener('touchend', (e) => {
          isTouchPanning = false;
          if (multiTouch) {
            if (!e.touches || e.touches.length === 0) multiTouch = false;
            return;
          }
          if (!e.changedTouches || e.changedTouches.length !== 1) return;
          const dt = Date.now() - touchStartTime;
          const dx = e.changedTouches[0].clientX - touchStartX;
          const dy = e.changedTouches[0].clientY - touchStartY;
          if (dt < 260 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
            const now = Date.now();
            if (now - lastImgTapAt < 300) {
              lastImgTapAt = 0;
              customImageZoomLevel = customImageZoomLevel > 1.15 ? 1.0 : 2.0;
              updateImageTransform();
              return;
            }
            lastImgTapAt = now;
            return;
          }
          if (customImageZoomLevel > 1.05 || dt > 1000) return;
          if (Math.abs(dx) >= 34 && Math.abs(dx) >= Math.abs(dy) * 0.9) {
            triggerScrollStep(dx < 0 ? 1 : -1);
          } else if (Math.abs(dy) >= 48 && Math.abs(dy) > Math.abs(dx)) {
            triggerScrollStep(dy < 0 ? 1 : -1);
          }
        }, { passive: true });
      }

      if (typeof window !== 'undefined' && !window.__rpEmbeddedImageKeyNavBound) {
        window.__rpEmbeddedImageKeyNavBound = true;
        window.addEventListener('keydown', (e) => {
          const modal = document.getElementById('embedded-image-modal');
          if (!modal || modal.style.display === 'none') return;
          const meta = window.__activeEmbeddedImageMeta || {};
          if (meta.playlistSource !== 'words') return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            e.preventDefault();
            navigateEmbeddedImageModal(1);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            e.preventDefault();
            navigateEmbeddedImageModal(-1);
          }
        });
      }
    }

let _rpProctorHbTimer = null;
let _rpProctorHbCtx = null;

function _sendLiveExamProctorBeat(statusVal = 'active') {
  try {
    if (window._rpGasProxyUnavailable || (typeof window.isKnownStaticHost === 'function' && window.isKnownStaticHost())) return;
    const u = portalState.currentUser;
    const lt = _rpProctorHbCtx || window.activeScheduledLiveTestObj;
    if (!u || !u.userId || u.userId === 'GUEST' || !u.sessionToken || !lt) return;
    fetch('/api/proctoring-heartbeat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'x-rp-user-id': String(u.userId),
        'x-rp-session-token': String(u.sessionToken)
      },
      body: JSON.stringify({
        userId: u.userId,
        userName: u.name || u.userId,
        batch: u.batch || 'RP-Trail',
        liveTestId: String(lt.id || lt.title || 'LIVE_TEST'),
        liveTestTitle: String(lt.title || 'Live Exam'),
        examType: String(lt.category || 'Exam'),
        tabSwitches: Number(window._rpExamTabSwitchCount || 0),
        status: statusVal
      })
    }).catch(() => {});
  } catch (_e) {}
}

export function startLiveExamProctoringHeartbeat(ltObj) {
  if (_rpProctorHbTimer) { clearInterval(_rpProctorHbTimer); _rpProctorHbTimer = null; }
  _rpProctorHbCtx = ltObj || window.activeScheduledLiveTestObj || null;
  if (!_rpProctorHbCtx) return;
  _sendLiveExamProctorBeat('active');
  _rpProctorHbTimer = setInterval(() => _sendLiveExamProctorBeat('active'), 15000);
}

export function stopLiveExamProctoringHeartbeat(statusVal = 'ended') {
  if (_rpProctorHbTimer) { clearInterval(_rpProctorHbTimer); _rpProctorHbTimer = null; }
  _sendLiveExamProctorBeat(statusVal);
  _rpProctorHbCtx = null;
}

if (typeof window !== 'undefined') {
  window.startLiveExamProctoringHeartbeat = startLiveExamProctoringHeartbeat;
  window.stopLiveExamProctoringHeartbeat = stopLiveExamProctoringHeartbeat;
}

export let customImageRotationDeg = 0;

export function updateImageTransform() {
      const wrapper = document.getElementById('zoomable-image-wrapper');
      const img = document.getElementById('embedded-modal-img');
      const topBar = document.getElementById('embedded-image-top-bar');
      const isBarHidden = Boolean(topBar && topBar.style.display === 'none');
      const pct = Math.round(customImageZoomLevel * 100);
      if (img) {
        if (customImageZoomLevel === 1) {
          img.style.width = 'auto';
          img.style.maxWidth = '98%';
          img.style.maxHeight = isBarHidden ? 'calc(100dvh - 14px)' : 'calc(100dvh - 54px)';
        } else {
          img.style.width = `${pct}%`;
          img.style.maxWidth = 'none';
          img.style.maxHeight = 'none';
        }
        img.style.transform = `rotate(${customImageRotationDeg}deg)`;
      }
      if (wrapper) {
        wrapper.style.width = customImageZoomLevel > 1 ? `${pct}%` : '100%';
      }
      const badge = document.getElementById('embedded-image-zoom-badge');
      if (badge) {
        badge.innerText = `${pct}%`;
      }
    }

export function adjustCustomImageZoom(amount) {
      customImageZoomLevel = Math.max(0.5, Math.min(4, +(customImageZoomLevel + amount).toFixed(2)));
      updateImageTransform();
    }

export function rotateCustomImage(deg) {
      customImageRotationDeg = (customImageRotationDeg + deg) % 360;
      updateImageTransform();
    }

export function resetCustomImageZoom() {
      customImageZoomLevel = 1;
      customImageRotationDeg = 0;
      updateImageTransform();
    }

portalState.currentEvalRulesPage = 1;

export const EVAL_RULES_PER_PAGE = 30;

export function renderAdminEvaluationRulesTable() {
      const container = document.getElementById('admin-eval-rules-table-container');
      const pageIndicator = document.getElementById('admin-eval-rules-page-indicator');
      const searchInput = document.getElementById('admin-search-eval-rules');
      const categoryFilterSelect = document.getElementById('admin-filter-eval-category');
      
      if (!container) return;

      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      if (search && categoryFilterSelect) {
        categoryFilterSelect.value = 'ALL';
      }

      const categoryFilter = categoryFilterSelect ? categoryFilterSelect.value : 'ALL';
      let keys = Object.keys(portalState.allEvaluationRules || {});

      if (search) {
        keys = keys.filter(key => {
          const rule = portalState.allEvaluationRules[key];
          const ruleStr = JSON.stringify(rule).toLowerCase();
          return key.toLowerCase().includes(search) || ruleStr.includes(search);
        });
      }

      if (categoryFilter !== 'ALL') {
        keys = keys.filter(key => key.toLowerCase().startsWith(categoryFilter.toLowerCase()));
      }

      if (keys.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #dc2626; font-weight: 800;"><i class="fa-solid fa-triangle-exclamation"></i> No evaluation rule is there</div>`;
        if (pageIndicator) pageIndicator.innerText = `Page 1 of 1 (0 entries)`;
        return;
      }

      const totalPages = Math.ceil(keys.length / EVAL_RULES_PER_PAGE) || 1;
      if (portalState.currentEvalRulesPage > totalPages) portalState.currentEvalRulesPage = totalPages;
      if (portalState.currentEvalRulesPage < 1) portalState.currentEvalRulesPage = 1;

      const startIndex = (portalState.currentEvalRulesPage - 1) * EVAL_RULES_PER_PAGE;
      const paginatedKeys = keys.slice(startIndex, startIndex + EVAL_RULES_PER_PAGE);

      if (pageIndicator) {
        pageIndicator.innerText = `Page ${portalState.currentEvalRulesPage} of ${totalPages} (${keys.length} total rules)`;
      }

      let html = `<div class="table-responsive" style="overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; border: 1px solid var(--border);"><table class="rp-admin-clean-table" style="min-width: 840px; font-size: 12px;">
        <thead><tr>
          <th style="min-width: 185px;">Exam / Rule Key</th>
          <th style="min-width: 145px;">Word Count / CBT Marking</th>
          <th style="min-width: 165px;">Initial Passage / CBT Timer</th>
          <th style="min-width: 150px;">Total Marks / Passing (%)</th>
          <th style="min-width: 130px;">Backspace / Mode</th>
          <th style="min-width: 235px;">Actions</th>
        </tr></thead><tbody>`;

      paginatedKeys.forEach(key => {
        const rule = portalState.allEvaluationRules[key] || {};
        const isCbtRule = (rule.tabType === 'cbttest') || String(key).toLowerCase().startsWith('cbttest');
        const bsDisplay = isCbtRule
          ? (rule.cbtTimerMode === 'sectional' ? 'SECTIONAL TIMER' : 'FULL TIMER')
          : (rule.backspaceMode === 'limited'
              ? `LIMITED (${rule.backspaceLimit || 20})`
              : (rule.backspaceMode === 'until_space' ? 'UNTIL SPACEBAR' : (rule.backspaceMode || 'on').toUpperCase()));
        const wordRuleDisplay = isCbtRule
          ? `<span style="color:#16a34a;font-weight:800;">+${rule.cbtCorrectMarks ?? 1}</span> / <span style="color:#dc2626;font-weight:800;">-${rule.cbtWrongMarks ?? 0.25}</span>${Array.isArray(rule.cbtSectionGroups) && rule.cbtSectionGroups.length > 0 ? `<div style="font-size:10.5px;color:var(--text-muted);">${rule.cbtSectionGroups.length} Sec Group(s)</div>` : ''}`
          : (rule.wordCountRule === '5stroke' ? '5 Strokes = 1 Word' : '1 Space = 1 Word');
        const effInitMode = rule.initialWordsMode || rule.minInitialWordsMode || 'all';
        const effInitWords = parseInt(rule.initialWords ?? rule.minInitialWords) || 0;
        const initUnit = rule.wordCountRule === '5stroke' ? 'Strokes' : 'Words';
        const initWordsLabel = isCbtRule
          ? `${rule.timeLimit || 20}m (${rule.cbtTimerMode === 'sectional' ? `Sec: ${rule.cbtDefaultSectionTime || 20}m` : 'Full Exam'})`
          : ((effInitMode === 'all' || effInitMode === 'complete' || effInitWords <= 0)
              ? 'Complete Passage'
              : `${effInitWords} ${initUnit}`);
        const unifiedPass = rule.passingAccuracy !== undefined ? rule.passingAccuracy : (rule.passingMarks !== undefined ? rule.passingMarks : 85);

        const safeRowId = `adm-eval-full-row-${String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const safeKeyArg = String(key || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const fullDetailsHtml = typeof buildCompleteRuleDetailsGridHtml === 'function'
          ? buildCompleteRuleDetailsGridHtml(key, rule)
          : '';
        html += `<tr>
          <td><strong>${escapeHtml(key || '-')}</strong>${rule.examDisplayName ? `<div style="font-size:10.5px;color:var(--text-muted);">${escapeHtml(rule.examDisplayName)}</div>` : ''}</td>
          <td style="white-space:nowrap;">${wordRuleDisplay}</td>
          <td style="white-space:nowrap;">${initWordsLabel}</td>
          <td style="white-space:nowrap;">${rule.totalMarks || 100} / <strong>${unifiedPass}%</strong> (Pass: ${rule.passingMarks ?? unifiedPass})</td>
          <td><span class="role-badge" style="white-space:nowrap; background:${isCbtRule ? '#0284c7' : (rule.backspaceMode === 'off' ? 'var(--danger)' : (rule.backspaceMode === 'limited' || rule.backspaceMode === 'until_space' ? '#f59e0b' : 'var(--success)'))}">${bsDisplay}</span></td>
          <td style="min-width: 235px;">
            <div style="display:flex; gap:6px; flex-wrap:nowrap; align-items:center; white-space:nowrap;">
              <button type="button" class="btn btn-secondary btn-sm" style="white-space:nowrap; flex:0 0 auto;" onclick="window.toggleAdminEvalRulePreviewRow && window.toggleAdminEvalRulePreviewRow('${safeRowId}')"><i class="fa-solid fa-eye"></i> Full Rule</button>
              <button type="button" class="btn btn-primary btn-sm" style="white-space:nowrap; flex:0 0 auto;" onclick="loadSpecificSavedRule('${safeKeyArg}')">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" style="white-space:nowrap; flex:0 0 auto;" onclick="deleteEvaluationRuleByKey('${safeKeyArg}')">Delete</button>
            </div>
          </td>
        </tr>
        <tr id="${safeRowId}" style="display:none; background:var(--background);">
          <td colspan="6" style="padding:12px 14px; white-space: normal; overflow-wrap: anywhere;">
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px 14px; font-size:11.5px; color:var(--text); line-height:1.5; white-space: normal;">
              ${fullDetailsHtml}
            </div>
          </td>
        </tr>`;
      });

      html += `</tbody></table></div>`;
      container.innerHTML = html;
    }

window.toggleAdminEvalRulePreviewRow = function(rowId) {
      const row = document.getElementById(rowId);
      if (!row) return;
      row.style.display = (row.style.display === 'none' || !row.style.display) ? 'table-row' : 'none';
    };

export function paginateEvalRules(direction) {
      const searchInput = document.getElementById('admin-search-eval-rules');
      const categoryFilterSelect = document.getElementById('admin-filter-eval-category');
      
      const search = searchInput ? searchInput.value.toLowerCase().trim() : '';
      const categoryFilter = categoryFilterSelect ? categoryFilterSelect.value : 'ALL';
      let keys = Object.keys(portalState.allEvaluationRules || {});

      if (search) {
        keys = keys.filter(key => {
          const rule = portalState.allEvaluationRules[key];
          const ruleStr = JSON.stringify(rule).toLowerCase();
          return key.toLowerCase().includes(search) || ruleStr.includes(search);
        });
      }
      if (categoryFilter !== 'ALL') {
        keys = keys.filter(key => key.toLowerCase().startsWith(categoryFilter.toLowerCase()));
      }

      const totalPages = Math.ceil(keys.length / EVAL_RULES_PER_PAGE) || 1;

      if (direction === 1 && portalState.currentEvalRulesPage < totalPages) {
        portalState.currentEvalRulesPage++;
      } else if (direction === -1 && portalState.currentEvalRulesPage > 1) {
        portalState.currentEvalRulesPage--;
      }
      renderAdminEvaluationRulesTable();
    }

export async function deleteEvaluationRuleByKey(key, skipConfirm = false) {
      if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
        window.rpConfirmDelete('Delete Evaluation Rule?', `Permanently delete evaluation rule "${key}" from the portal?`, () => deleteEvaluationRuleByKey(key, true));
        return;
      }
      delete portalState.allEvaluationRules[key];
      try { localStorage.setItem('steno_all_eval_rules', JSON.stringify(portalState.allEvaluationRules)); } catch (_lsErr) {}
      
      if (typeof populateSavedRulesQuickDropdown === 'function') populateSavedRulesQuickDropdown();
      if (typeof renderAdminEvaluationRulesTable === 'function') renderAdminEvaluationRulesTable();

      const res = await apiCall('saveEvaluationRules', { ruleKey: key, ruleJson: '' });
      loadSelectedEvaluationRulesIntoForm();
      showToast(res.success ? 'Evaluation rule deleted and synced successfully.' : 'Evaluation rule deleted locally.');
    }

export function autoCalculateAudioWordsAndStrokes() {
      const text = document.getElementById('adm-upload-audio-passage')?.value || '';
      const statsElem = document.getElementById('adm-audio-auto-stats');
      if (!statsElem) return;

      const words = text.split(/\s+/).filter(Boolean).length;
      const strokes = text.length;
      statsElem.innerText = `Auto Count - Words: ${words} | Strokes (Characters): ${strokes} | 5-Stroke Words: ${Math.round(strokes / 5)}`;
    }

export function activateAllSubtabs(type) {
      const inputIdMap = {
        pdf: 'pdf-search-input',
        audio: 'audio-search-input',
        pitman: 'pitman-search-input',
        videocourse: 'videocourse-search-input',
        word: 'words-search'
      };
      const searchEl = document.getElementById(inputIdMap[type] || '');
      const hasQuery = Boolean(searchEl && String(searchEl.value || '').trim().length > 0);

      if (type === 'pdf' || type === 'audio') {
        if (hasQuery) {
          portalState.currentSubtabFilter[type] = 'ALL';
          const container = document.getElementById(`${type}-subtabs`);
          if (container) {
            container.querySelectorAll('.subtab-btn').forEach((btn, idx) => {
              if (idx === 0) btn.classList.add('active');
              else btn.classList.remove('active');
            });
          }
        }
        renderMaterialsList(type, portalState.currentSubtabFilter[type] || 'ALL');
      } else if (type === 'pitman') {
        if (hasQuery) {
          portalState.currentSubtabFilter.pitman = 'ALL';
          const container = document.getElementById('pitman-subtabs');
          if (container) {
            container.querySelectorAll('.subtab-btn').forEach((btn, idx) => {
              if (idx === 0) btn.classList.add('active');
              else btn.classList.remove('active');
            });
          }
        }
        renderPitmanList(portalState.currentSubtabFilter.pitman || 'ALL');
      } else if (type === 'videocourse') {
        if (hasQuery) {
          portalState.currentSubtabFilter.videocourse = 'ALL';
          const container = document.getElementById('videocourse-subtabs');
          if (container) {
            container.querySelectorAll('.subtab-btn').forEach((btn, idx) => {
              if (idx === 0) btn.classList.add('active');
              else btn.classList.remove('active');
            });
          }
        }
        renderVideoCourseList(portalState.currentSubtabFilter.videocourse || 'ALL');
      } else if (type === 'word') {
        if (hasQuery) {
          portalState.selectedCategoryFilter = 'ALL';
          portalState.selectedAlphabet = 'ALL';
          const catSelect = document.getElementById('words-category-filter');
          if (catSelect) catSelect.value = 'ALL';
          const alphabetBar = document.getElementById('alphabet-bar');
          if (alphabetBar) {
            alphabetBar.querySelectorAll('.alpha-btn').forEach((btn, idx) => {
              if (idx === 0) btn.classList.add('active');
              else btn.classList.remove('active');
            });
          }
        }
        renderWords(true);
      }
    }

portalState.examHallAudioCtx = null;

export let examHallIntervalId = null;

export let examHallNoiseNode = null;

export let examHallRoomGainNode = null;

portalState.isExamHallSoundActive = false;

window.examHallNoiseProfile = 'full_mix';

window.examHallNoiseVolumePct = 45;

export function playExamHallPaperRustleOrCough(ctx, volScale = 1.0) {
      if (!portalState.isExamHallSoundActive || !ctx || ctx.state !== 'running') return;
      try {
        const now = ctx.currentTime;
        const isCough = Math.random() > 0.55;
        const duration = isCough ? 0.16 : 0.24;
        const bufferSize = Math.floor(ctx.sampleRate * duration);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          const env = Math.sin((i / bufferSize) * Math.PI);
          data[i] = (Math.random() * 2 - 1) * env;
        }
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = isCough ? (380 + Math.random() * 220) : (2200 + Math.random() * 1200);
        filter.Q.value = isCough ? 3.5 : 1.4;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.045 * volScale, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
      } catch (e) {}
    }

export function triggerExamHallKeyClick(ctx = portalState.examHallAudioCtx, volumeScale = 1.0) {
      if (!portalState.isExamHallSoundActive) return;
      const audioCtx = ctx || portalState.examHallAudioCtx;
      if (!audioCtx || audioCtx.state !== 'running') return;
      const userVol = Math.max(0.05, Math.min(2.0, (window.examHallNoiseVolumePct || 45) / 50));
      try {
        const now = audioCtx.currentTime;
        const bufferSize = Math.floor(audioCtx.sampleRate * 0.028);
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          const env = Math.exp(-i / (bufferSize * 0.25));
          data[i] = (Math.random() * 2 - 1) * env;
        }
        const noise = audioCtx.createBufferSource();
        noise.buffer = buffer;

        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1100 + Math.random() * 1400;
        filter.Q.value = 2.2;

        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime((0.08 + Math.random() * 0.12) * volumeScale * userVol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(audioCtx.destination);
        noise.start(now);
      } catch (e) {}
    }

export function startExamHallSynth() {
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return false;
        stopExamHallSynth(true);
        if (!portalState.examHallAudioCtx) {
          portalState.examHallAudioCtx = new AudioContextClass();
        }
        if (portalState.examHallAudioCtx.state === 'suspended') {
          portalState.examHallAudioCtx.resume();
        }
        portalState.isExamHallSoundActive = true;

        const profileSel = document.getElementById('audio-exam-hall-noise-profile');
        if (profileSel && profileSel.value) window.examHallNoiseProfile = profileSel.value;
        const volSlider = document.getElementById('audio-exam-hall-noise-volume');
        if (volSlider && volSlider.value) window.examHallNoiseVolumePct = parseInt(volSlider.value, 10) || 45;

        const userVol = Math.max(0.05, Math.min(2.0, (window.examHallNoiseVolumePct || 45) / 50));
        const profile = window.examHallNoiseProfile || 'full_mix';

        if (examHallIntervalId) {
          clearInterval(examHallIntervalId);
          examHallIntervalId = null;
        }
        if (examHallNoiseNode) {
          try { examHallNoiseNode.stop(); } catch (_stErr) {}
          examHallNoiseNode = null;
        }
        if (profile !== 'keys_only') {
          const bufferSize = portalState.examHallAudioCtx.sampleRate * 2;
          const noiseBuffer = portalState.examHallAudioCtx.createBuffer(1, bufferSize, portalState.examHallAudioCtx.sampleRate);
          const output = noiseBuffer.getChannelData(0);
          for (let i = 0; i < bufferSize; i++) {
            output[i] = (Math.random() * 2 - 1) * (profile === 'fan_hum' ? 0.024 : 0.014);
          }
          examHallNoiseNode = portalState.examHallAudioCtx.createBufferSource();
          examHallNoiseNode.buffer = noiseBuffer;
          examHallNoiseNode.loop = true;

          const roomFilter = portalState.examHallAudioCtx.createBiquadFilter();
          roomFilter.type = 'lowpass';
          roomFilter.frequency.value = profile === 'fan_hum' ? 240 : 320;

          examHallRoomGainNode = portalState.examHallAudioCtx.createGain();
          examHallRoomGainNode.gain.value = userVol;

          examHallNoiseNode.connect(roomFilter);
          roomFilter.connect(examHallRoomGainNode);
          examHallRoomGainNode.connect(portalState.examHallAudioCtx.destination);
          examHallNoiseNode.start();
        }

        examHallIntervalId = setInterval(() => {
          if (!portalState.isExamHallSoundActive || !portalState.examHallAudioCtx) return;
          const activeProf = window.examHallNoiseProfile || 'full_mix';
          const vScale = Math.max(0.05, Math.min(2.0, (window.examHallNoiseVolumePct || 45) / 50));
          if (activeProf === 'full_mix' || activeProf === 'keys_only') {
            const burstCount = 1 + Math.floor(Math.random() * 3);
            for (let b = 0; b < burstCount; b++) {
              setTimeout(() => {
                if (portalState.isExamHallSoundActive) triggerExamHallKeyClick(portalState.examHallAudioCtx, 0.9);
              }, Math.random() * 85);
            }
          }
          if ((activeProf === 'full_mix' || activeProf === 'cough_rustle') && Math.random() < 0.08) {
            playExamHallPaperRustleOrCough(portalState.examHallAudioCtx, vScale);
          }
        }, 95);

        const masterChk = document.getElementById('audio-exam-hall-noise-Master-chk');
        if (masterChk) masterChk.checked = true;
        return true;
      } catch (err) {
        console.error('Exam hall sound synth error:', err);
        return false;
      }
    }

export function stopExamHallSynth(keepAudioCtxRunning = false) {
      portalState.isExamHallSoundActive = false;
      if (examHallIntervalId) {
        clearInterval(examHallIntervalId);
        examHallIntervalId = null;
      }
      if (examHallNoiseNode) {
        try { examHallNoiseNode.stop(); } catch (e) {}
        examHallNoiseNode = null;
      }
      examHallRoomGainNode = null;
      if (!keepAudioCtxRunning && portalState.examHallAudioCtx && portalState.examHallAudioCtx.state === 'running' && typeof portalState.examHallAudioCtx.suspend === 'function') {
        try { portalState.examHallAudioCtx.suspend().catch(() => {}); } catch (_sErr) {}
      }
      const examAudio = document.getElementById('exam-hall-audio');
      if (examAudio) {
        examAudio.pause();
        examAudio.currentTime = 0;
      }
      const masterChk = document.getElementById('audio-exam-hall-noise-Master-chk');
      if (masterChk) masterChk.checked = false;
    }

export function toggleAudioExamHallNoiseMaster(checked) {
      const optsEl = document.getElementById('rp-dictation-hall-noise-options');
      if (optsEl) optsEl.style.display = checked ? 'flex' : 'none';
      if (checked) {
        const ok = startExamHallSynth();
        if (ok) showToast('🔊 Exam Hall Background Noise Simulator activated!');
      } else {
        stopExamHallSynth();
        showToast('🔇 Exam Hall Background Noise Simulator turned off.');
      }
    }

export function changeExamHallNoiseProfile(profileVal) {
      window.examHallNoiseProfile = profileVal || 'full_mix';
      document.querySelectorAll('.exam-hall-profile-select').forEach(sel => {
        if (sel && sel.value !== window.examHallNoiseProfile) sel.value = window.examHallNoiseProfile;
      });
      if (portalState.isExamHallSoundActive) {
        startExamHallSynth();
        showToast(`🎧 Exam Hall Noise profile switched to: ${window.examHallNoiseProfile}`);
      }
    }

export function changeExamHallNoiseVolume(val) {
      const num = parseFloat(val);
      let pct = 45;
      if (!isNaN(num)) {
        // Support both float multipliers (0.4 / 0.8 / 1.35) and integer percentages (5..100)
        pct = num <= 2.5 ? Math.round(Math.max(10, Math.min(100, num * 75))) : Math.round(Math.max(5, Math.min(100, num)));
        window.examHallNoiseVolume = num <= 2.5 ? num : +(pct / 75).toFixed(2);
      }
      window.examHallNoiseVolumePct = pct;
      const label = document.getElementById('audio-exam-hall-noise-vol-label');
      if (label) label.innerText = `${pct}%`;
      if (examHallRoomGainNode) {
        examHallRoomGainNode.gain.value = Math.max(0.05, Math.min(2.0, pct / 50));
      }
    }

export let activeFiveSecCountdownTimer = null;

export function playCountdownToneBeep(freq = 880, durationSec = 0.14, isFinalGoBeep = false) {
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        if (!portalState.examHallAudioCtx) portalState.examHallAudioCtx = new AudioContextClass();
        if (portalState.examHallAudioCtx.state === 'suspended') portalState.examHallAudioCtx.resume();
        const now = portalState.examHallAudioCtx.currentTime;
        const osc = portalState.examHallAudioCtx.createOscillator();
        const gain = portalState.examHallAudioCtx.createGain();
        osc.type = isFinalGoBeep ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(isFinalGoBeep ? 0.26 : 0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
        osc.connect(gain);
        gain.connect(portalState.examHallAudioCtx.destination);
        osc.start(now);
        osc.stop(now + durationSec);
      } catch (e) {}
    }

export function runFiveSecondBeepCountdown(onCompleteCallback) {
      if (activeFiveSecCountdownTimer) {
        clearInterval(activeFiveSecCountdownTimer);
        activeFiveSecCountdownTimer = null;
      }
      let remaining = 5;
      const bannerOverlay = document.getElementById('audio-5sec-countdown-banner-overlay');
      const modalBanner = document.getElementById('modal-5sec-countdown-live-banner');
      if (bannerOverlay) bannerOverlay.style.display = 'block';
      if (modalBanner) modalBanner.style.display = 'flex';

      const updateCountdownText = (sec) => {
        const numEl = document.getElementById('audio-5sec-countdown-number');
        const txtEl = document.getElementById('audio-5sec-countdown-text');
        if (numEl) numEl.innerText = sec > 0 ? String(sec) : 'GO!';
        if (txtEl) {
          txtEl.innerText = sec > 0
            ? `Get Ready — Dictation starts in ${sec}... (Keep pencil on shorthand pad)`
            : `🔔 BEEP! Dictation Started Now!`;
        }
        if (modalBanner) {
          modalBanner.innerHTML = sec > 0
            ? `<i class="fa-solid fa-bell"></i> <span>Get Ready — Dictation starts in <strong>${sec}</strong>...</span>`
            : `<i class="fa-solid fa-volume-high"></i> <span>🔔 BEEP! Dictation Audio Playing Now!</span>`;
        }
      };

      updateCountdownText(remaining);
      playCountdownToneBeep(880, 0.14, false);

      activeFiveSecCountdownTimer = setInterval(() => {
        remaining--;
        if (remaining > 0) {
          updateCountdownText(remaining);
          playCountdownToneBeep(880, 0.14, false);
        } else {
          clearInterval(activeFiveSecCountdownTimer);
          activeFiveSecCountdownTimer = null;
          updateCountdownText(0);
          playCountdownToneBeep(1320, 0.42, true);
          setTimeout(() => {
            if (bannerOverlay) bannerOverlay.style.display = 'none';
            if (modalBanner) modalBanner.style.display = 'none';
          }, 1200);
          if (typeof onCompleteCallback === 'function') {
            onCompleteCallback();
          }
        }
      }, 1000);
    }

document.addEventListener("change", function (event) {
      if (event.target && (event.target.id === "exam-hall-sound-toggle" || event.target.classList.contains("exam-hall-sound-chk"))) {
        if (event.target.checked) {
          const started = startExamHallSynth();
          if (started) {
            showToast('🔊 Exam Hall Ambient Typing Sound enabled!');
          } else {
            showToast('⚠️ Could not start Exam Hall sound.');
            event.target.checked = false;
          }
        } else {
          stopExamHallSynth();
          showToast('🔇 Exam Hall Ambient Sound disabled.');
        }
      }
    });

portalState.pendingAudioDictationItem = null;

export let activePreAudioBeepTimeout = null;

export function stopOtherDictationSources(activeKind = 'none') {
      const dictAudio = document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      if (activeKind !== 'html5' && dictAudio) {
        try { dictAudio.pause(); } catch (e) {}
      }
      if (activeKind !== 'youtube') {
        if (ytIframe) {
          try { sendYouTubeAudioCommand('pauseVideo'); } catch (e) {}
        }
        window.__rpYtDictationPlaying = false;
        stopWordPauseYouTubeTimer();
      }
      if (activeKind !== 'tts' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }
    }

window.__rpWordPauseState = {
      targetWords: 0,
      fromWord: 1,
      toWord: 0,
      startAtSec: null,
      stopAtSec: null,
      wordsElapsed: 0,
      lastAudioTime: null,
      pausedAtLimit: false,
      ytTimer: null,
      ttsWordsSpoken: 0
    };

function _buildSpokenWordCumulativeWeights(wordsList) {
      const n = Array.isArray(wordsList) ? wordsList.length : 0;
      const cum = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) {
        const raw = String(wordsList[i] || '').trim();
        const cleaned = raw.replace(/^[^\p{L}\p{N}\u0900-\u097F]+|[^\p{L}\p{N}\u0900-\u097F]+$/gu, '');
        const charLen = Math.max(1, cleaned.length);
        // Calibrated stenography cadence: real speakers pace steadily by word & syllable with brief breath pauses
        const vowelGroups = (cleaned.match(/[aeiouyAEIOUY\u0905-\u0914\u093E-\u094C]+/g) || []).length;
        const syllableFactor = Math.max(1, vowelGroups);
        let weight = 1.0 + Math.min(0.85, charLen * 0.085) + Math.min(0.65, (syllableFactor - 1) * 0.22);
        if (/[.?!।]["'”’)\]]*$/.test(raw)) weight += 0.65;
        else if (/[;:]["'”’)\]]*$/.test(raw)) weight += 0.42;
        else if (/[,–—]["'”’)\]]*$/.test(raw)) weight += 0.28;
        cum[i + 1] = cum[i] + weight;
      }
      return cum;
    }

function _getUnifiedDictationQueueAndDurations(audioElArg) {
      const audioEl = audioElArg || document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const rawQueue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
      const b = _getActiveAudioBoundsForBar(audioEl);
      const tracks = rawQueue.length > 0
        ? rawQueue.map(tr => ({
            startSec: (tr && tr.startSec !== null && tr.startSec !== undefined) ? Number(tr.startSec) : 0,
            endSec: (tr && tr.endSec !== null && tr.endSec !== undefined && tr.endSec > 0) ? Number(tr.endSec) : null
          }))
        : [{
            startSec: b.startSec || 0,
            endSec: (b.effectiveEnd !== null && isFinite(b.effectiveEnd)) ? b.effectiveEnd : null
          }];
      const activeIdx = Math.max(0, Math.min(tracks.length - 1, Number(window.activeDictationTrackIndex || 0)));

      if (!Array.isArray(window.__rpMergedTrackRawDurations) || window.__rpMergedTrackRawDurations.length !== tracks.length) {
        window.__rpMergedTrackRawDurations = tracks.map(() => null);
      }
      if (audioEl && isFinite(audioEl.duration) && audioEl.duration > 0.4) {
        window.__rpMergedTrackRawDurations[activeIdx] = audioEl.duration;
      } else if (ytIframe && window.__rpDictationVirtualProgress && window.__rpDictationVirtualProgress.ytDurationSec > 0.5) {
        window.__rpMergedTrackRawDurations[activeIdx] = window.__rpDictationVirtualProgress.ytDurationSec;
      }

      const masterWords = (typeof _getActiveMasterWordsList === 'function') ? _getActiveMasterWordsList() : [];
      const totalWords = masterWords.length;
      const sourceWpm = Math.max(40, Math.min(240, Number(window.detectedSourceAudioBaseWpm || currentDictationWpm || 80)));
      const estTotal = Math.max(5, totalWords > 0 ? (totalWords / sourceWpm) * 60 : 60);

      const summary = normalizeTrackSegments(tracks, window.__rpMergedTrackRawDurations, estTotal);
      window.__rpMergedTrackDurations = summary.segments.map(seg => seg.clipDurationSec);
      return { ...summary, tracks, activeIdx, sourceWpm, totalWords, masterWords, estTotal };
    }

function _computeWordRangeAudioWindow(audioEl, fromW, toW, totalWords) {
      if (!totalWords || totalWords <= 0) return null;
      const uni = _getUnifiedDictationQueueAndDurations(audioEl);
      const cw = (uni.masterWords.length >= totalWords && totalWords > 1)
        ? _buildSpokenWordCumulativeWeights(uni.masterWords.slice(0, totalWords))
        : null;
      const res = computeNormalizedWordRangeTimeline({
        tracks: uni.tracks,
        knownRawDurations: window.__rpMergedTrackRawDurations,
        estimatedTotalSec: uni.estTotal,
        fromWord: fromW,
        toWord: toW,
        totalWords,
        cumWeights: cw,
        sourceWpm: uni.sourceWpm
      });
      const firstSeg = res.segments[0] || { rawStartSec: 0, rawEndSec: null };
      const lastSeg = res.segments[res.segments.length - 1] || firstSeg;
      return {
        ...res,
        baseStart: firstSeg.rawStartSec,
        baseEnd: lastSeg.rawEndSec !== null ? lastSeg.rawEndSec : (lastSeg.rawStartSec + lastSeg.clipDurationSec),
        baseDur: res.totalUnifiedSec,
        startSec: res.startAbsSec,
        endSec: res.stopAbsSec,
        isEstimated: !res.allDurationsKnown
      };
    }

function _probeAllMergedTrackDurations() {
      try {
        const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
        if (!queue.length) return;
        if (!Array.isArray(window.__rpMergedTrackRawDurations) || window.__rpMergedTrackRawDurations.length !== queue.length) {
          window.__rpMergedTrackRawDurations = queue.map(() => null);
        }
        queue.forEach((tr, idx) => {
          if (!tr || !tr.url) return;
          if (tr.startSec !== null && tr.endSec !== null && tr.endSec > tr.startSec) return;
          if (window.__rpMergedTrackRawDurations[idx] && window.__rpMergedTrackRawDurations[idx] > 0.5) return;
          if (tr._durProbed) return;
          tr._durProbed = true;
          const mInfo = classifyAndConvertVoiceMediaUrl(tr.url);
          if (mInfo.isYouTube && mInfo.ytVideoId && typeof probeYouTubeVideoDuration === 'function') {
            probeYouTubeVideoDuration(mInfo.ytVideoId, (dur) => {
              if (dur && isFinite(dur) && dur > 0.5) {
                window.__rpMergedTrackRawDurations[idx] = dur;
                _syncWordPauseStateToUnifiedWindow();
                const activeMat = window._activeAudioDictationMaterialItem;
                const liveAudioEl = document.getElementById('stenoshala-dictation-audio');
                if (activeMat && !window.__rpAudioBaseWpmExplicit && !window.__rpSessionBaseWpmLocked && !window.__rpUserManuallyChangedWpm && !window.activeScheduledLiveTestObj && (!liveAudioEl || liveAudioEl.dataset.rpSessionStarted !== 'true') && dur > 8 && idx === 0) {
                  const probedBase = detectBaseWpmFromAudioItem(activeMat, dur);
                  if (probedBase && probedBase !== window.detectedSourceAudioBaseWpm) {
                    window.detectedSourceAudioBaseWpm = probedBase;
                    window.__rpSessionBaseWpmLocked = true;
                    syncDictationWpmOptionsAndBounds({ preferBaseWpm: true });
                    if (window.isAudioSpeedSyncedWithWpm !== false) {
                      setAudioSpeed((currentDictationWpm || probedBase) / probedBase, null, currentDictationWpm || probedBase, { silent: true });
                    }
                  }
                }
                if (typeof window.updateDictationClipDurationDisplay === 'function') window.updateDictationClipDurationDisplay();
              }
            });
          } else if (mInfo.isDrive) {
            const match = String(tr.url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(tr.url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
            if (match && match[1] && typeof apiCall === 'function') {
              apiCall('getDriveFileBase64', { fileId: match[1] }, true)
                .then(res => {
                  if (res && res.success && res.dataUrl) {
                    tr._cachedDataUrl = res.dataUrl;
                    const probe = new Audio();
                    probe.preload = 'metadata';
                    probe.src = res.dataUrl;
                    probe.addEventListener('loadedmetadata', () => {
                      if (isFinite(probe.duration) && probe.duration > 0.5) {
                        window.__rpMergedTrackRawDurations[idx] = probe.duration;
                        _syncWordPauseStateToUnifiedWindow();
                        if (typeof window.updateDictationClipDurationDisplay === 'function') window.updateDictationClipDurationDisplay();
                      }
                    }, { once: true });
                  }
                })
                .catch(() => {});
            }
          } else if (mInfo.streamUrl && idx > 0) {
            const warm = new Audio();
            warm.preload = 'auto';
            warm.src = mInfo.streamUrl;
            warm.addEventListener('loadedmetadata', () => {
              if (isFinite(warm.duration) && warm.duration > 0.5) {
                window.__rpMergedTrackRawDurations[idx] = warm.duration;
                _syncWordPauseStateToUnifiedWindow();
                if (typeof window.updateDictationClipDurationDisplay === 'function') window.updateDictationClipDurationDisplay();
              }
            }, { once: true });
            try { warm.load(); } catch (_wlErr) {}
            window.__rpPrebufferedTrackAudios = window.__rpPrebufferedTrackAudios || [];
            window.__rpPrebufferedTrackAudios.push(warm);
          }
        });
      } catch (_probeErr) {}
    }

function _syncWordPauseStateToUnifiedWindow() {
      const st = window.__rpWordPauseState;
      if (!st) return null;
      const total = _getActiveMasterWordsList().length;
      if (total <= 0) return null;
      const fromW = Math.max(1, Number(st.fromWord || 1));
      const toW = st.toWord > 0 ? Math.min(total, st.toWord) : total;
      const isPartial = fromW > 1 || toW < total;
      const win = _computeWordRangeAudioWindow(document.getElementById('stenoshala-dictation-audio'), fromW, toW, total);
      if (win) {
        st.startTrackIdx = win.startTrackIdx;
        st.startRelSec = win.startRelSec;
        st.startAtSec = win.startAbsSec;
        st.stopTrackIdx = win.stopTrackIdx;
        st.stopRelSec = win.stopRelSec;
        st.stopAtSec = isPartial ? win.stopAbsSec : null;
        st.unifiedStartSec = win.unifiedStartSec;
        st.unifiedStopSec = win.unifiedStopSec;
        st.totalUnifiedSec = win.totalUnifiedSec;
      }
      return win;
    }

function _getWordControlBounds() {
      const words = _getActiveMasterWordsList();
      const total = words.length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');
      const rawCount = parseInt(String(countInp?.value || window.__rpWordPauseState?.targetWords || '0'), 10) || 0;
      const count = Math.max(0, Math.min(10000, rawCount));
      if (total <= 0) {
        return { words: [], total: 0, fromW: 1, toW: count, count, hasRangeRestriction: count > 0 };
      }
      let fromW = parseInt(String(fromInp?.value || window.__rpWordPauseState?.fromWord || '1'), 10);
      if (!isFinite(fromW) || fromW < 1) fromW = 1;
      if (fromW > total) fromW = total;
      let toW = parseInt(String(toInp?.value || window.__rpWordPauseState?.toWord || String(total)), 10);
      if (!isFinite(toW) || toW < fromW) {
        toW = count > 0 ? Math.min(total, fromW + count - 1) : total;
      }
      if (toW > total) toW = total;
      const hasRangeRestriction = (fromW > 1) || (toW < total) || (count > 0 && (toW - fromW + 1) < total);
      return { words, total, fromW, toW, count, hasRangeRestriction };
    }

function stopWordPauseYouTubeTimer() {
      const st = window.__rpWordPauseState;
      if (st && st.ytTimer) {
        clearInterval(st.ytTimer);
        st.ytTimer = null;
      }
    }

export function updateDictationWordPauseStatusUI(customMsg = null, isPausedNotice = false) {
      const statusEl = document.getElementById('dictation-word-pause-status');
      const rangeStatusEl = document.getElementById('dictation-word-range-status');
      const st = window.__rpWordPauseState || { targetWords: 0, fromWord: 1, toWord: 0, wordsElapsed: 0 };
      const applyText = (text, color) => {
        if (statusEl) {
          statusEl.textContent = text;
          statusEl.style.color = color;
        }
        if (rangeStatusEl && rangeStatusEl !== statusEl) {
          rangeStatusEl.textContent = '';
        }
      };
      if (customMsg) {
        applyText(customMsg, isPausedNotice ? '#d97706' : 'var(--primary)');
        return;
      }
      const total = _getActiveMasterWordsList().length;
      if (st.toWord > 0 && total > 0 && (st.fromWord > 1 || st.toWord < total || st.targetWords > 0)) {
        const span = Math.max(1, st.toWord - st.fromWord + 1);
        const done = Math.min(span, Math.floor(st.wordsElapsed || 0));
        if (done > 0) {
          applyText(`Words ${st.fromWord}–${st.toWord} (${done}/${span}w)`, 'var(--primary)');
        } else {
          applyText(`Range: Words ${st.fromWord}–${st.toWord} (${span}w)`, '#059669');
        }
        return;
      }
      if (!st.targetWords || st.targetWords <= 0) {
        applyText(total > 0 ? `Full Passage (${total} words · Continuous)` : 'Continuous (Auto-Pause Off)', 'var(--text-muted)');
        return;
      }
      const spoken = Math.min(st.targetWords, Math.floor(st.wordsElapsed || 0));
      applyText(`${spoken} / ${st.targetWords} words`, 'var(--primary)');
    }

function startWordPauseYouTubeTimer() {
      stopWordPauseYouTubeTimer();
      const st = window.__rpWordPauseState;
      const bounds = _getWordControlBounds();
      const chunkWords = st.targetWords > 0
        ? st.targetWords
        : (bounds.hasRangeRestriction ? Math.max(1, bounds.toW - bounds.fromW + 1) : 0);
      if (!st || chunkWords <= 0) return;
      st.wordsElapsed = st.wordsElapsed || 0;
      st.pausedAtLimit = false;
      updateDictationWordPauseStatusUI();
      st.ytTimer = setInterval(() => {
        if (!window.__rpYtDictationPlaying) {
          stopWordPauseYouTubeTimer();
          return;
        }
        // When YouTube reports live position & exact unified window is known, rely on updateDictationClipDurationDisplay's exact position check once it passes stopTrackIdx/stopAbsSec
        const activeWpm = Math.max(40, Math.min(320, Number(currentDictationWpm || 80)));
        st.wordsElapsed += (0.25 * activeWpm) / 60;
        if (st.wordsElapsed >= chunkWords) {
          st.wordsElapsed = chunkWords;
          st.pausedAtLimit = true;
          stopWordPauseYouTubeTimer();
          playOrVerifyStenoshalaDictationAudio('pause');
          const endW = st.toWord || chunkWords;
          const startW = st.fromWord || 1;
          updateDictationWordPauseStatusUI(`⏸ Completed Words ${startW}–${endW} — click Play/Replay to repeat`, true);
          if (typeof showToast === 'function' && !window.activeScheduledLiveTestObj) {
            showToast(`⏸️ Completed Words ${startW}–${endW}. Click Play/Replay to repeat, or change range manually.`);
          }
        } else {
          updateDictationWordPauseStatusUI();
        }
      }, 250);
    }

window._attachAudioStallRecoveryWatchdog = function(audioEl, rawDriveUrl = '') {
      if (!audioEl || audioEl.dataset.rpWatchdogBound === 'true') return;
      audioEl.dataset.rpWatchdogBound = 'true';
      let stallTimer = null;
      let retryCount = 0;

      const clearStallTimer = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };

      const attemptRecover = (reason) => {
        if (!audioEl || !audioEl.isConnected) return;
        if (audioEl.dataset.rpUserPaused === 'true' || audioEl.dataset.useTtsFallback === 'true') return;
        if (window.rpAudioSessionEndedByLimit) return;
        const stWp = audioEl.id === 'stenoshala-dictation-audio' ? window.__rpWordPauseState : null;
        if (stWp && stWp.pausedAtLimit) return;
        if (retryCount >= 4) return;
        retryCount += 1;

        const savedTime = Math.max(0, Number(audioEl.currentTime || 0));
        const savedRate = typeof window._getAuthoritativeDictationPlaybackRate === 'function'
          ? window._getAuthoritativeDictationPlaybackRate()
          : Math.max(0.45, Math.min(4.0, Number(audioEl.playbackRate || 1)));
        try {
          if ('preservesPitch' in audioEl) audioEl.preservesPitch = true;
          if ('mozPreservesPitch' in audioEl) audioEl.mozPreservesPitch = true;
          if ('webkitPreservesPitch' in audioEl) audioEl.webkitPreservesPitch = true;
        } catch (_pErr) {}

        // If connection prematurely ended or stalled hard (< readyState 2) mid-track, refresh stream or swap Drive cache
        const dur = isFinite(audioEl.duration) ? audioEl.duration : 0;
        const isPrematureDrop = reason === 'premature_end' || (reason === 'stalled' && audioEl.readyState < 2);
        if (isPrematureDrop) {
          const driveCached = rawDriveUrl && window.__rpDriveFallbackCache && window.__rpDriveFallbackCache[rawDriveUrl];
          if (driveCached && audioEl.src !== driveCached) {
            audioEl.src = driveCached;
          } else {
            const curSrc = audioEl.currentSrc || audioEl.src || audioEl.querySelector('source')?.src || '';
            if (curSrc && /^https?:|^\/api\//i.test(curSrc)) {
              const sep = curSrc.includes('?') ? '&' : '?';
              const cleanBase = curSrc.replace(/([?&])_rpr=\d+/g, '').replace(/[?&]$/, '');
              audioEl.src = `${cleanBase}${cleanBase.includes('?') ? '&' : sep}_rpr=${Date.now()}`;
            }
          }
          const onRecoveredMeta = () => {
            try {
              const authRate = typeof window._getAuthoritativeDictationPlaybackRate === 'function'
                ? window._getAuthoritativeDictationPlaybackRate()
                : savedRate;
              if (savedTime > 0.2 && (!dur || savedTime < dur - 0.5)) {
                audioEl.currentTime = savedTime;
              }
              audioEl.defaultPlaybackRate = authRate;
              audioEl.playbackRate = authRate;
            } catch (_re) {}
            audioEl.dataset.skipNextAutoBeep = 'true';
            audioEl.play().catch(() => {});
          };
          audioEl.addEventListener('loadedmetadata', onRecoveredMeta, { once: true });
          try { audioEl.load(); } catch (_ld) {}
          return;
        }

        // Mild buffer stall while trying to play: preserve authoritative rate and resume without flushing healthy buffer unnecessarily
        try {
          const authRate = typeof window._getAuthoritativeDictationPlaybackRate === 'function'
            ? window._getAuthoritativeDictationPlaybackRate()
            : savedRate;
          audioEl.defaultPlaybackRate = authRate;
          audioEl.playbackRate = authRate;
          audioEl.dataset.skipNextAutoBeep = 'true';
          if (audioEl.paused) audioEl.play().catch(() => {});
        } catch (_nudgeErr) {}
      };

      const scheduleStallCheck = () => {
        clearStallTimer();
        if (audioEl.paused || audioEl.dataset.rpUserPaused === 'true') return;
        const observedTimeAtWait = Number(audioEl.currentTime || 0);
        stallTimer = setTimeout(() => {
          const curAfterWait = Number(audioEl.currentTime || 0);
          const progressed = Math.abs(curAfterWait - observedTimeAtWait) > 0.15;
          if (!audioEl.paused && !progressed && audioEl.readyState < 3 && audioEl.dataset.rpUserPaused !== 'true') {
            attemptRecover('stalled');
          }
        }, 5000);
      };

      audioEl.addEventListener('waiting', scheduleStallCheck);
      audioEl.addEventListener('stalled', scheduleStallCheck);
      audioEl.addEventListener('playing', () => {
        clearStallTimer();
        retryCount = 0;
        audioEl.dataset.rpUserPaused = 'false';
        audioEl.dataset.rpSessionStarted = 'true';
      });
      audioEl.addEventListener('pause', clearStallTimer);
      audioEl.addEventListener('ended', () => {
        clearStallTimer();
        const dur = isFinite(audioEl.duration) ? audioEl.duration : 0;
        const stWp = audioEl.id === 'stenoshala-dictation-audio' ? window.__rpWordPauseState : null;
        if (stWp && stWp.pausedAtLimit) return;
        // Guard against truncated HTTP chunked stream where browser thinks track ended several seconds before true duration
        if (dur > 15 && audioEl.currentTime > 1 && audioEl.currentTime < dur - 3.5 && audioEl.dataset.rpUserPaused !== 'true') {
          attemptRecover('premature_end');
          return;
        }
        if (audioEl.id === 'stenoshala-dictation-audio' && window.activeScheduledLiveTestObj) {
          const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
          const curIdx = Number(window.activeDictationTrackIndex || 0);
          if (queue.length <= 1 || curIdx >= queue.length - 1) {
            if (typeof window._markLiveDictationCompletedOnce === 'function') {
              window._markLiveDictationCompletedOnce();
            }
          }
        }
      });
    };

function bindWordPauseToHtml5Audio(audioEl) {
      if (!audioEl || audioEl.dataset.rpWordPauseBound === 'true') return;
      audioEl.dataset.rpWordPauseBound = 'true';
      const unmuteAfterSeek = () => {
        if (audioEl.dataset.rpSeekMuted === 'true' || audioEl.dataset.rpClipSeekMuted === 'true') {
          audioEl.muted = false;
          delete audioEl.dataset.rpSeekMuted;
          delete audioEl.dataset.rpClipSeekMuted;
          delete audioEl.dataset.rpPrevMuted;
        }
        delete audioEl.dataset.pendingWordRangeSeekSec;
      };
      const enforceWordRangeSeekOnElement = (forceIfBeforeStart = true) => {
        const st = window.__rpWordPauseState;
        if (!st) return;
        const total = _getActiveMasterWordsList().length;
        const fromW = Math.max(1, Number(st.fromWord || 1));
        const toW = st.toWord > 0 ? Math.min(total || st.toWord, st.toWord) : (st.targetWords > 0 ? Math.min(total, fromW + Math.max(1, st.targetWords) - 1) : total);
        const isPartial = total > 0 && (fromW > 1 || (toW > 0 && toW < total));
        if (isPartial && total > 0) {
          const win = _computeWordRangeAudioWindow(audioEl, fromW, toW, total);
          if (win) {
            const curTrackIdx = Number(window.activeDictationTrackIndex || 0);
            st.startTrackIdx = win.startTrackIdx;
            st.startRelSec = win.startRelSec;
            st.startAtSec = win.startAbsSec;
            st.stopTrackIdx = win.stopTrackIdx;
            st.stopRelSec = win.stopRelSec;
            st.stopAtSec = win.stopAbsSec;
            st.unifiedStartSec = win.unifiedStartSec;
            st.unifiedStopSec = win.unifiedStopSec;
            st.totalUnifiedSec = win.totalUnifiedSec;

            if (curTrackIdx === win.startTrackIdx) {
              const hasPending = audioEl.dataset.pendingWordRangeSeekSec !== undefined && audioEl.dataset.pendingWordRangeSeekSec !== '';
              const pendingSec = hasPending ? Number(audioEl.dataset.pendingWordRangeSeekSec) : win.startAbsSec;
              const targetStart = isFinite(pendingSec) && pendingSec >= 0 ? pendingSec : win.startAbsSec;
              const maxAllowedOnStartTrack = (curTrackIdx === win.stopTrackIdx)
                ? (win.stopAbsSec + 0.5)
                : ((win.segments[curTrackIdx] && win.segments[curTrackIdx].rawEndSec) || Infinity);
              const beforeStart = targetStart > 0.2 && audioEl.currentTime < targetStart - 0.6;
              const pastEnd = audioEl.currentTime > maxAllowedOnStartTrack;
              if (forceIfBeforeStart && audioEl.readyState >= 1 && (beforeStart || pastEnd)) {
                try { audioEl.currentTime = targetStart; } catch (_seekErr) {}
              } else if (audioEl.currentTime >= Math.max(0, targetStart - 0.65) && audioEl.currentTime <= maxAllowedOnStartTrack) {
                unmuteAfterSeek();
              }
            } else {
              const curSeg = win.segments[curTrackIdx];
              const trMin = curSeg ? curSeg.rawStartSec : 0;
              if (audioEl.currentTime >= trMin - 0.35) {
                unmuteAfterSeek();
              }
            }
            st.lastAudioTime = audioEl.currentTime;
          }
        }
      };
      audioEl.addEventListener('loadedmetadata', () => enforceWordRangeSeekOnElement(true));
      audioEl.addEventListener('canplay', () => enforceWordRangeSeekOnElement(true));
      audioEl.addEventListener('play', () => {
        const st = window.__rpWordPauseState;
        if (!st) return;
        audioEl.dataset.rpUserPaused = 'false';
        audioEl.dataset.rpSessionStarted = 'true';
        st.lastAudioTime = audioEl.currentTime;
        enforceWordRangeSeekOnElement(true);
        updateDictationWordPauseStatusUI();
      });
      audioEl.addEventListener('playing', () => {
        enforceWordRangeSeekOnElement(true);
      });
      audioEl.addEventListener('seeked', () => {
        const st = window.__rpWordPauseState;
        if (st) st.lastAudioTime = audioEl.currentTime;
        const pendingSec = audioEl.dataset.pendingWordRangeSeekSec ? Number(audioEl.dataset.pendingWordRangeSeekSec) : 0;
        if (!pendingSec || audioEl.currentTime >= pendingSec - 0.75) {
          unmuteAfterSeek();
        }
      });
      audioEl.addEventListener('timeupdate', () => {
        const st = window.__rpWordPauseState;
        if (!st || audioEl.paused) return;
        let cur = audioEl.currentTime;
        const curTrackIdx = Number(window.activeDictationTrackIndex || 0);

        // Re-compute window if duration just became available and enforce startAtSec before playing from 00:00
        if (st.fromWord > 1 && (st.startAtSec === null || !isFinite(st.startAtSec))) {
          enforceWordRangeSeekOnElement(true);
          cur = audioEl.currentTime;
        }
        const pendingTarget = audioEl.dataset.pendingWordRangeSeekSec ? Number(audioEl.dataset.pendingWordRangeSeekSec) : null;
        if (curTrackIdx === Number(st.startTrackIdx || 0)) {
          const minStart = (pendingTarget !== null && isFinite(pendingTarget) && pendingTarget > 0.4)
            ? pendingTarget
            : ((st.startAtSec !== null && isFinite(st.startAtSec) && st.startAtSec > 0.4) ? st.startAtSec : 0);
          if (minStart > 0.4 && cur < minStart - 0.65) {
            try { audioEl.currentTime = minStart; } catch (_e) {}
            return;
          }
        }
        if (audioEl.dataset.rpSeekMuted === 'true') {
          unmuteAfterSeek();
        }

        // Path A: Exact unified passage-to-audio timestamp stop (supports multi-track & cropped ranges!)
        if (st.stopAtSec !== null && isFinite(st.stopAtSec) && st.stopAtSec > 0) {
          const stopIdx = (st.stopTrackIdx !== undefined && st.stopTrackIdx !== null) ? Number(st.stopTrackIdx) : 0;
          const total = _getActiveMasterWordsList().length;
          const uni = _getUnifiedDictationQueueAndDurations(audioEl);
          const curSeg = uni.segments[curTrackIdx] || { rawStartSec: 0, unifiedStartSec: 0 };
          const curRelInTrack = Math.max(0, cur - curSeg.rawStartSec);
          const curUnifiedPos = curSeg.unifiedStartSec + curRelInTrack;
          const uniStart = isFinite(st.unifiedStartSec) ? Number(st.unifiedStartSec) : 0;
          const uniStop = isFinite(st.unifiedStopSec) ? Number(st.unifiedStopSec) : Math.max(uniStart + 0.5, curUnifiedPos);
          const spanWords = Math.max(1, (st.toWord || st.targetWords || 1) - (st.fromWord || 1) + 1);
          const progressFrac = Math.max(0, Math.min(1, (curUnifiedPos - uniStart) / Math.max(0.25, uniStop - uniStart)));
          st.wordsElapsed = progressFrac * spanWords;

          if (curTrackIdx === stopIdx && cur >= st.stopAtSec) {
            st.wordsElapsed = spanWords;
            st.pausedAtLimit = true;
            audioEl.dataset.rpUserPaused = 'true';
            try { audioEl.pause(); } catch (e) {}
            if (window.activeScheduledLiveTestObj) {
              if (typeof window._markLiveDictationCompletedOnce === 'function') {
                window._markLiveDictationCompletedOnce();
              }
            } else {
              const statusBadge = document.getElementById('stenoshala-audio-verify-status');
              if (statusBadge) {
                statusBadge.style.color = '#d97706';
                statusBadge.innerHTML = `<i class="fa-solid fa-pause"></i> Completed Words ${st.fromWord}–${st.toWord}`;
              }
              updateDictationWordPauseStatusUI(
                `✅ Completed Words ${st.fromWord}–${st.toWord} — click Play/Replay to repeat`,
                true
              );
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
              if (typeof showToast === 'function') {
                showToast(`✅ Completed Words ${st.fromWord}–${st.toWord}. Press Play/Replay to repeat this range, or change Start/Stop words manually.`);
              }
            }
          } else {
            updateDictationWordPauseStatusUI();
          }
          return;
        }

        // Path B: WPM-based fallback (when audio has no master passage text)
        if (!st.targetWords || st.targetWords <= 0) return;
        if (st.lastAudioTime === null || st.lastAudioTime === undefined) {
          st.lastAudioTime = cur;
          return;
        }
        const rawDt = cur - st.lastAudioTime;
        st.lastAudioTime = cur;
        if (rawDt <= 0) return;
        const dt = Math.min(2.5, rawDt);
        const rate = Math.max(0.25, Number(audioEl.playbackRate || 1));
        const realDt = dt / rate;
        const activeWpm = Math.max(40, Math.min(320, Number(currentDictationWpm || 80)));
        st.wordsElapsed += realDt * (activeWpm / 60);
        if (st.wordsElapsed >= st.targetWords) {
          st.wordsElapsed = 0;
          st.pausedAtLimit = true;
          audioEl.dataset.rpUserPaused = 'true';
          try { audioEl.pause(); } catch (e) {}
          const statusBadge = document.getElementById('stenoshala-audio-verify-status');
          if (statusBadge) {
            statusBadge.style.color = '#d97706';
            statusBadge.innerHTML = `<i class="fa-solid fa-pause"></i> Auto-Paused after ${st.targetWords} words`;
          }
          updateDictationWordPauseStatusUI(`⏸ Paused at ${st.targetWords}w — click Play`, true);
          if (typeof showToast === 'function') showToast(`⏸️ Audio auto-paused after ${st.targetWords} words. Click Play to continue.`);
        } else {
          updateDictationWordPauseStatusUI();
        }
      });
    }

function _getActiveAudioBoundsForBar(audioEl) {
      const activeTrack = (Array.isArray(window.activeDictationTrackQueue) && window.activeDictationTrackQueue[window.activeDictationTrackIndex])
        ? window.activeDictationTrackQueue[window.activeDictationTrackIndex]
        : null;
      const orig = window.__rpOriginalDictationClip || { startSec: 0, endSec: null };
      const rawTotal = (audioEl && isFinite(audioEl.duration) && audioEl.duration > 0) ? audioEl.duration : null;

      const baseStart = Math.max(0, Number(orig.startSec || 0));
      const baseEndRaw = (orig.endSec !== null && orig.endSec !== undefined && isFinite(Number(orig.endSec)) && Number(orig.endSec) > baseStart)
        ? Number(orig.endSec)
        : rawTotal;
      const baseEnd = (baseEndRaw !== null && rawTotal !== null) ? Math.min(baseEndRaw, rawTotal) : baseEndRaw;
      const baseDuration = (baseEnd !== null && baseEnd >= baseStart) ? Math.max(0, baseEnd - baseStart) : null;

      const startSec = audioEl && audioEl.dataset.clipStartSec !== undefined && audioEl.dataset.clipStartSec !== ''
        ? Math.max(0, Number(audioEl.dataset.clipStartSec) || 0)
        : (activeTrack && activeTrack.startSec ? Math.max(0, Number(activeTrack.startSec) || 0) : baseStart);
      const rawEnd = audioEl && audioEl.dataset.clipEndSec !== undefined && audioEl.dataset.clipEndSec !== ''
        ? Number(audioEl.dataset.clipEndSec)
        : (activeTrack && activeTrack.endSec !== null && activeTrack.endSec !== undefined ? Number(activeTrack.endSec) : baseEnd);
      const effectiveEnd = (rawEnd !== null && isFinite(rawEnd) && rawEnd > startSec)
        ? (rawTotal ? Math.min(rawEnd, rawTotal) : rawEnd)
        : rawTotal;
      const clipDuration = (effectiveEnd !== null && effectiveEnd >= startSec) ? Math.max(0, effectiveEnd - startSec) : null;
      return { baseStart, baseEnd, baseDuration, startSec, effectiveEnd, clipDuration, rawTotal };
    }

window.__rpDictationScrubbing = false;
window.__rpDictationVirtualProgress = {
      mode: 'html5',
      elapsedSec: 0,
      totalSec: 0,
      lastTickMs: 0,
      ytCurrentSec: 0,
      ytDurationSec: 0,
      ytLastDeliveredAtMs: 0
    };

if (!window.__rpYtInfoMessageListenerAttached) {
      window.__rpYtInfoMessageListenerAttached = true;
      window.addEventListener('message', (ev) => {
        try {
          if (!ev || typeof ev.data !== 'string' || !ev.origin) return;
          const ytOriginHost = new URL(ev.origin).hostname.toLowerCase();
          if (ytOriginHost !== 'www.youtube.com' && ytOriginHost !== 'youtube.com' && ytOriginHost !== 'www.youtube-nocookie.com' && ytOriginHost !== 'youtube-nocookie.com') return;
          const parsed = JSON.parse(ev.data);
          if (parsed && parsed.event === 'infoDelivery' && parsed.info) {
            const vp = window.__rpDictationVirtualProgress;
            if (typeof parsed.info.currentTime === 'number' && isFinite(parsed.info.currentTime)) {
              vp.ytCurrentSec = parsed.info.currentTime;
              vp.ytLastDeliveredAtMs = Date.now();
            }
            if (typeof parsed.info.duration === 'number' && isFinite(parsed.info.duration) && parsed.info.duration > 0) {
              vp.ytDurationSec = parsed.info.duration;
              const idxNow = Number(window.activeDictationTrackIndex || 0);
              if (Array.isArray(window.__rpMergedTrackRawDurations)) {
                window.__rpMergedTrackRawDurations[idxNow] = parsed.info.duration;
              }
            }
            if (parsed.info.playerState === 1) {
              window.__rpYtDictationPlaying = true;
            } else if (parsed.info.playerState === 2 || parsed.info.playerState === 0) {
              window.__rpYtDictationPlaying = false;
              if (parsed.info.playerState === 0 && window.activeScheduledLiveTestObj) {
                const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
                const curIdx = Number(window.activeDictationTrackIndex || 0);
                if (queue.length <= 1 || curIdx >= queue.length - 1) {
                  if (typeof window._markLiveDictationCompletedOnce === 'function') {
                    window._markLiveDictationCompletedOnce();
                  }
                }
              }
            }
          }
        } catch (_ytMsgErr) {}
      });
    }

window._markLiveDictationCompletedOnce = function() {
      if (!window.activeScheduledLiveTestObj) return;
      window.__rpLiveDictationCompletedOnce = true;
      window.__rpYtDictationPlaying = false;
      const statusBadge = document.getElementById('stenoshala-audio-verify-status');
      if (statusBadge) {
        statusBadge.style.color = '#d97706';
        statusBadge.innerHTML = `<i class="fa-solid fa-lock"></i> Dictation Played Once (Locked)`;
      }
      if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') {
        window.syncStenoshalaPlayPauseButtonUI(false);
      }
      if (typeof window.syncTranscribeNowButtonState === 'function') {
        window.syncTranscribeNowButtonState();
      }
    };

window.isStenoshalaDictationCurrentlyPlaying = function() {
      if (window.__rpPreBeepInProgress) return true;
      const dictAudio = document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const html5Playing = Boolean(dictAudio && !dictAudio.paused && !dictAudio.ended);
      const ttsQueueActive = Boolean(window.__rpTtsQueueState && window.__rpTtsQueueState.active && !window.__rpTtsQueueState.paused);
      const ttsPlaying = Boolean(ttsQueueActive || ('speechSynthesis' in window && window.speechSynthesis.speaking && !window.speechSynthesis.paused));
      const ytPlaying = Boolean(ytIframe && window.__rpYtDictationPlaying);
      return html5Playing || ttsPlaying || ytPlaying;
    };

window.syncStenoshalaPlayPauseButtonUI = function(forceState) {
      const btn = document.getElementById('stenoshala-play-pause-toggle-btn');
      if (!btn) return;
      if (window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce) {
        btn.disabled = true;
        btn.className = 'btn btn-secondary btn-sm';
        btn.innerHTML = '<i class="fa-solid fa-lock"></i> Played Once (Locked)';
        btn.title = 'Live Exam audio can only be played once. Proceed to Step 2: Transcribe Now.';
        return;
      }
      btn.disabled = false;
      const isPlaying = typeof forceState === 'boolean' ? forceState : window.isStenoshalaDictationCurrentlyPlaying();
      if (isPlaying) {
        btn.className = 'btn btn-warning btn-sm';
        btn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
        btn.title = 'Pause dictation playback';
      } else {
        const bounds = typeof _getWordControlBounds === 'function' ? _getWordControlBounds() : null;
        const hasRange = Boolean(bounds && bounds.total > 0 && bounds.hasRangeRestriction && !window.activeScheduledLiveTestObj);
        btn.className = 'btn btn-success btn-sm';
        btn.innerHTML = hasRange
          ? `<i class="fa-solid fa-play"></i> Play (W ${bounds.fromW}–${bounds.toW})`
          : '<i class="fa-solid fa-play"></i> Play';
        btn.title = hasRange
          ? `Play selected Words ${bounds.fromW}–${bounds.toW}`
          : 'Play dictation playback';
      }
    };

window.toggleStenoshalaDictationPlayPause = function() {
      if (window.isStenoshalaDictationCurrentlyPlaying()) {
        playOrVerifyStenoshalaDictationAudio('pause');
      } else {
        playOrVerifyStenoshalaDictationAudio('play');
      }
    };

window.ensureDictationProgressTicker = function() {
      if (window._rpDictationProgressTicker) return;
      let hiddenTicks = 0;
      window._rpDictationProgressTicker = setInterval(() => {
        const scrubEl = document.getElementById('stenoshala-trimmed-scrub-bar');
        const modal = document.getElementById('active-test-modal');
        if (!scrubEl || !modal || modal.style.display === 'none') {
          hiddenTicks += 1;
          if (!scrubEl || hiddenTicks >= 12) {
            clearInterval(window._rpDictationProgressTicker);
            window._rpDictationProgressTicker = null;
          }
          return;
        }
        hiddenTicks = 0;
        window.updateDictationClipDurationDisplay();
        window.syncStenoshalaPlayPauseButtonUI();
      }, 150);
    };

function _prebufferNextMergedTrack(currentIdx) {
      try {
        const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
        const nextIdx = Number(currentIdx || 0) + 1;
        if (nextIdx >= queue.length) return;
        const nextTr = queue[nextIdx];
        if (!nextTr || !nextTr.url || nextTr._prebuffered) return;
        nextTr._prebuffered = true;
        const mInfo = classifyAndConvertVoiceMediaUrl(nextTr.url);
        if (mInfo.isYouTube) {
          if (mInfo.ytVideoId && typeof probeYouTubeVideoDuration === 'function') {
            probeYouTubeVideoDuration(mInfo.ytVideoId, (dur) => {
              if (dur && isFinite(dur) && dur > 0.5) {
                if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
                window.__rpMergedTrackRawDurations[nextIdx] = dur;
                _syncWordPauseStateToUnifiedWindow();
              }
            });
          }
          return;
        }
        if (mInfo.isDrive) {
          const match = String(nextTr.url).match(/\/d\/([a-zA-Z0-9_-]+)/) || String(nextTr.url).match(/[?&]id=([a-zA-Z0-9_-]+)/);
          if (match && match[1] && typeof apiCall === 'function') {
            apiCall('getDriveFileBase64', { fileId: match[1] }, true)
              .then(res => {
                if (res && res.success && res.dataUrl) {
                  nextTr._cachedDataUrl = res.dataUrl;
                  const probe = new Audio();
                  probe.preload = 'metadata';
                  probe.src = res.dataUrl;
                  probe.addEventListener('loadedmetadata', () => {
                    if (isFinite(probe.duration) && probe.duration > 0.5) {
                      if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
                      window.__rpMergedTrackRawDurations[nextIdx] = probe.duration;
                      _syncWordPauseStateToUnifiedWindow();
                    }
                  }, { once: true });
                }
              })
              .catch(() => {});
          }
        } else if (mInfo.streamUrl) {
          const warm = new Audio();
          warm.preload = 'auto';
          warm.src = mInfo.streamUrl;
          warm.addEventListener('loadedmetadata', () => {
            if (isFinite(warm.duration) && warm.duration > 0) {
              if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
              window.__rpMergedTrackRawDurations[nextIdx] = warm.duration;
              const s = (nextTr.startSec !== null && nextTr.startSec > 0) ? nextTr.startSec : 0;
              const e = (nextTr.endSec !== null && nextTr.endSec > s) ? Math.min(nextTr.endSec, warm.duration) : warm.duration;
              if (!Array.isArray(window.__rpMergedTrackDurations)) window.__rpMergedTrackDurations = [];
              window.__rpMergedTrackDurations[nextIdx] = Math.max(0.5, e - s);
              _syncWordPauseStateToUnifiedWindow();
            }
          }, { once: true });
          window.__rpPrebufferedTrackAudios = window.__rpPrebufferedTrackAudios || [];
          window.__rpPrebufferedTrackAudios.push(warm);
        }
      } catch (_pbErr) {}
    }

function _computeUnifiedMergedTimeline(curRelSingle, totalDurSingle, estimatedTotalSec) {
      const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
      if (queue.length <= 1) {
        return { isMerged: false, activeIdx: 0, trackDurs: [totalDurSingle], curUnified: curRelSingle, totalUnified: totalDurSingle };
      }
      const uni = _getUnifiedDictationQueueAndDurations(document.getElementById('stenoshala-dictation-audio'));
      const durs = uni.segments.map(s => s.clipDurationSec);
      const activeIdx = uni.activeIdx;
      const curSeg = uni.segments[activeIdx] || { unifiedStartSec: 0 };
      return {
        isMerged: true,
        activeIdx,
        trackDurs: durs,
        curUnified: curSeg.unifiedStartSec + Math.max(0, curRelSingle),
        totalUnified: uni.totalUnifiedSec
      };
    }

window.updateDictationClipDurationDisplay = function(audioElArg) {
      const audioEl = audioElArg || document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const clockEl = document.getElementById('stenoshala-clip-live-clock');
      const totalEl = document.getElementById('stenoshala-clip-total-clock');
      const scrubEl = document.getElementById('stenoshala-trimmed-scrub-bar');
      const fillEl = document.getElementById('stenoshala-trimmed-scrub-fill');
      const snapHintEl = document.getElementById('stenoshala-snap-range-hint');
      const statePillEl = document.getElementById('rp-dictation-player-state-pill');
      const liveSpeedReadoutEl = document.getElementById('rp-live-locked-speed-badge');
      const fmt = (s) => (typeof window.formatMediaClipSec === 'function' ? window.formatMediaClipSec(s) : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

      const voiceMode = document.getElementById('tts-voice-mode-select')?.value || 'cloud_url';
      const usingTtsFallback = Boolean(audioEl && audioEl.dataset.useTtsFallback === 'true');
      const ttsQueueActive = Boolean(window.__rpTtsQueueState && window.__rpTtsQueueState.active);
      const isTtsActive = Boolean(ttsQueueActive || (('speechSynthesis' in window) && (window.speechSynthesis.speaking || voiceMode === 'human' || voiceMode === 'computer' || usingTtsFallback)));
      const vp = window.__rpDictationVirtualProgress;
      const nowMs = Date.now();
      const dtSec = vp.lastTickMs > 0 ? Math.min(1.0, Math.max(0, (nowMs - vp.lastTickMs) / 1000)) : 0;
      vp.lastTickMs = nowMs;

      const rangeInfo = typeof _getSelectedDictationRangeInfo === 'function' ? _getSelectedDictationRangeInfo() : null;
      const wordsLen = Math.max(1, rangeInfo && rangeInfo.sliceWords.length > 0
        ? rangeInfo.sliceWords.length
        : (portalState.currentReferenceText || '').trim().split(/\s+/).filter(Boolean).length);
      const baseWpm = Math.max(40, Number(window.detectedSourceAudioBaseWpm || 80));
      const baseTargetWpm = Math.max(40, Math.min(320, Number(currentDictationWpm || 80)));
      const surgeDeltaDisplay = window.isVariableSpeedDictationEnabled ? (Number(window._activeSurgeWpmDelta) || 0) : 0;
      const activeWpm = Math.max(40, Math.min(320, baseTargetWpm + surgeDeltaDisplay));
      const desiredRate = window.isAudioSpeedSyncedWithWpm !== false
        ? Math.max(0.45, Math.min(4.0, Number((activeWpm / baseWpm).toFixed(4))))
        : 1.0;
      if (audioEl && !usingTtsFallback && Math.abs((Number(audioEl.playbackRate) || 1) - desiredRate) > 0.004) {
        try {
          audioEl.dataset.rpEnforcingRate = 'true';
          audioEl.defaultPlaybackRate = desiredRate;
          audioEl.playbackRate = desiredRate;
        } catch (_syncRateErr) {} finally {
          setTimeout(() => { try { delete audioEl.dataset.rpEnforcingRate; } catch (_dErr) {} }, 60);
        }
      }
      const effectiveRate = (audioEl && !usingTtsFallback && Number(audioEl.playbackRate) > 0.2)
        ? Number(audioEl.playbackRate)
        : desiredRate;
      const estimatedTotalSec = Math.max(5, (wordsLen / activeWpm) * 60);

      let curRel = 0;
      let totalDur = null;
      let displayCur = 0;
      let displayTotal = null;
      let playerStateLabel = 'Ready';
      let playerStateColor = '#64748b';

      if (isTtsActive && (!audioEl || audioEl.paused || usingTtsFallback)) {
        vp.mode = 'tts';
        vp.totalSec = estimatedTotalSec;
        const ttsPaused = Boolean((window.__rpTtsQueueState && window.__rpTtsQueueState.paused) || ('speechSynthesis' in window && window.speechSynthesis.paused));
        const ttsSpeaking = Boolean((ttsQueueActive && !ttsPaused) || ('speechSynthesis' in window && window.speechSynthesis.speaking && !ttsPaused));
        if (ttsSpeaking && !ttsPaused) {
          vp.elapsedSec = Math.min(vp.totalSec, (vp.elapsedSec || 0) + dtSec);
          playerStateLabel = 'Playing';
          playerStateColor = '#16a34a';
        } else if (ttsPaused) {
          playerStateLabel = 'Paused';
          playerStateColor = '#d97706';
        } else if ((vp.elapsedSec || 0) >= vp.totalSec - 0.5 && vp.elapsedSec > 0) {
          playerStateLabel = 'Completed';
          playerStateColor = '#2563eb';
        }
        curRel = vp.elapsedSec || 0;
        totalDur = vp.totalSec;
        displayCur = curRel;
        displayTotal = totalDur;
      } else if (ytIframe && !audioEl) {
        vp.mode = 'youtube';
        const ytRate = Math.max(0.25, Math.min(2.0, activeWpm / baseWpm));
        const uni = _getUnifiedDictationQueueAndDurations(null);
        const seg = uni.segments[uni.activeIdx] || { rawStartSec: 0, clipDurationSec: estimatedTotalSec * ytRate, unifiedStartSec: 0, unifiedEndSec: estimatedTotalSec * ytRate };
        const win = (rangeInfo && rangeInfo.isPartialRange && rangeInfo.total > 0)
          ? _computeWordRangeAudioWindow(null, rangeInfo.fromW, rangeInfo.toW, rangeInfo.total)
          : null;

        let curTrackRel = 0;
        const hasFreshYtTelemetry = Boolean(vp.ytLastDeliveredAtMs && (nowMs - vp.ytLastDeliveredAtMs) < 2500 && vp.ytCurrentSec > 0);
        if (hasFreshYtTelemetry) {
          curTrackRel = Math.max(0, vp.ytCurrentSec - seg.rawStartSec);
          vp.elapsedSec = curTrackRel;
        } else {
          if (window.__rpYtDictationPlaying) {
            vp.elapsedSec = Math.min(seg.clipDurationSec, (vp.elapsedSec || 0) + dtSec * ytRate);
          }
          curTrackRel = vp.elapsedSec || 0;
        }

        // Advance across merged tracks OR stop at cropped clip end
        const ytClipLimit = seg.hasKnownDuration ? seg.clipDurationSec : null;
        if (window.__rpYtDictationPlaying && ytClipLimit && curTrackRel >= ytClipLimit - 0.35 && window.__rpYtAdvancingTrack !== uni.activeIdx) {
          if (uni.activeIdx + 1 < uni.tracks.length && typeof window.switchDictationMergedTrack === 'function') {
            window.__rpYtAdvancingTrack = uni.activeIdx;
            window.__rpYtDictationPlaying = false;
            try { sendYouTubeAudioCommand('pauseVideo'); } catch (_ytP) {}
            setTimeout(() => window.switchDictationMergedTrack(uni.activeIdx + 1, true, 0, { preserveWordState: true }), 40);
          } else {
            window.__rpYtDictationPlaying = false;
            try { sendYouTubeAudioCommand('pauseVideo'); } catch (_ytP2) {}
            if (window.activeScheduledLiveTestObj && typeof window._markLiveDictationCompletedOnce === 'function') {
              window._markLiveDictationCompletedOnce();
            }
          }
        }

        const curUnifiedPos = seg.unifiedStartSec + curTrackRel;
        if (win && win.isPartialRange) {
          curRel = Math.max(0, curUnifiedPos - win.unifiedStartSec);
          totalDur = win.rangeDurationSec;
          if (window.__rpYtDictationPlaying && hasFreshYtTelemetry && uni.activeIdx === win.stopTrackIdx && curTrackRel >= win.stopRelSec - 0.15) {
            const st = window.__rpWordPauseState;
            if (st) st.pausedAtLimit = true;
            window.__rpYtDictationPlaying = false;
            stopWordPauseYouTubeTimer();
            try { sendYouTubeAudioCommand('pauseVideo'); } catch (_ytStopErr) {}
            if (window.activeScheduledLiveTestObj && typeof window._markLiveDictationCompletedOnce === 'function') {
              window._markLiveDictationCompletedOnce();
            } else {
              updateDictationWordPauseStatusUI(`⏸ Paused at Word ${rangeInfo.toW}`, true);
            }
          }
        } else {
          curRel = Math.max(0, curUnifiedPos);
          totalDur = uni.totalUnifiedSec;
        }

        playerStateLabel = window.__rpYtDictationPlaying ? 'Playing' : ((curRel > 0.5) ? 'Paused' : 'Ready');
        playerStateColor = window.__rpYtDictationPlaying ? '#16a34a' : ((curRel > 0.5) ? '#d97706' : '#64748b');
        displayCur = curRel / ytRate;
        displayTotal = totalDur !== null ? (totalDur / ytRate) : null;
      } else {
        vp.mode = 'html5';
        const uni = _getUnifiedDictationQueueAndDurations(audioEl);
        const seg = uni.segments[uni.activeIdx] || { rawStartSec: 0, clipDurationSec: estimatedTotalSec * effectiveRate, unifiedStartSec: 0 };
        const win = (rangeInfo && rangeInfo.isPartialRange && rangeInfo.total > 0)
          ? _computeWordRangeAudioWindow(audioEl, rangeInfo.fromW, rangeInfo.toW, rangeInfo.total)
          : null;

        const rawAudioCur = audioEl ? (audioEl.currentTime || 0) : 0;
        let curTrackRel = 0;
        if (audioEl && !audioEl.paused && !audioEl.ended) {
          if (rawAudioCur >= seg.rawStartSec - 0.15) {
            curTrackRel = Math.max(0, rawAudioCur - seg.rawStartSec);
            vp.elapsedSec = curTrackRel;
          } else {
            const fallbackStart = (win && uni.activeIdx === win.startTrackIdx) ? win.startRelSec : 0;
            vp.elapsedSec = Math.min(seg.clipDurationSec, Math.max(fallbackStart, (vp.elapsedSec || fallbackStart) + dtSec * effectiveRate));
            curTrackRel = vp.elapsedSec || fallbackStart;
          }
        } else {
          if (audioEl && rawAudioCur >= seg.rawStartSec - 0.15) {
            curTrackRel = Math.max(0, rawAudioCur - seg.rawStartSec);
          } else if (win && uni.activeIdx === win.startTrackIdx && !vp.elapsedSec) {
            curTrackRel = win.startRelSec;
          } else {
            curTrackRel = Math.max(0, vp.elapsedSec || 0);
          }
        }

        const curUnifiedPos = seg.unifiedStartSec + curTrackRel;
        if (win && win.isPartialRange) {
          curRel = Math.max(0, curUnifiedPos - win.unifiedStartSec);
          totalDur = win.rangeDurationSec;
        } else {
          curRel = Math.max(0, curUnifiedPos);
          totalDur = uni.totalUnifiedSec;
        }
        if (!totalDur || !isFinite(totalDur) || totalDur <= 0) {
          totalDur = Math.max(estimatedTotalSec * effectiveRate, curRel + 1);
        }

        const isOnLastMergedTrack = uni.tracks.length <= 1 || uni.activeIdx >= uni.tracks.length - 1;
        if (audioEl) {
          if (!audioEl.paused && !audioEl.ended) {
            playerStateLabel = audioEl.readyState < 3 ? 'Buffering...' : 'Playing';
            playerStateColor = audioEl.readyState < 3 ? '#0284c7' : '#16a34a';
          } else if ((audioEl.ended && isOnLastMergedTrack) || (window.__rpWordPauseState && window.__rpWordPauseState.pausedAtLimit)) {
            playerStateLabel = 'Completed';
            playerStateColor = '#2563eb';
          } else if (curRel > 0.5) {
            playerStateLabel = 'Paused';
            playerStateColor = '#d97706';
          }
        }
        displayCur = curRel / effectiveRate;
        displayTotal = (totalDur !== null && isFinite(totalDur) && totalDur > 0) ? (totalDur / effectiveRate) : estimatedTotalSec;
      }

      if (window.__rpPreBeepInProgress) {
        playerStateLabel = 'Starting...';
        playerStateColor = '#d97706';
      }

      const isYtModeDisplay = Boolean(ytIframe && !audioEl && !isTtsActive);
      const displayEffectiveRate = isYtModeDisplay
        ? Math.max(0.25, Math.min(2.0, activeWpm / baseWpm))
        : effectiveRate;
      const isYtCappedDisplay = Boolean(isYtModeDisplay && (activeWpm / baseWpm) > 2.005);
      const rawCalcWpm = Math.max(40, Math.round(baseWpm * displayEffectiveRate));
      const trueActualWpmDisplay = isTtsActive
        ? activeWpm
        : (!isYtCappedDisplay && !window.isVariableSpeedDictationEnabled && Math.abs(rawCalcWpm - activeWpm) <= 4
            ? activeWpm
            : rawCalcWpm);

      if (liveSpeedReadoutEl) {
        liveSpeedReadoutEl.textContent = isYtCappedDisplay
          ? `Actual: ${trueActualWpmDisplay} WPM (2.0x Limit · Req ${activeWpm})`
          : `Speed: ${trueActualWpmDisplay} WPM`;
      }

      if (snapHintEl) {
        const rangeTag = (rangeInfo && rangeInfo.isPartialRange && !window.activeScheduledLiveTestObj) ? ` · Words ${rangeInfo.fromW}–${rangeInfo.toW}` : '';
        if (displayTotal !== null && isFinite(displayTotal) && displayTotal > 0) {
          snapHintEl.textContent = isYtCappedDisplay
            ? `Time Snap: ${fmt(displayTotal)} @ ${trueActualWpmDisplay} WPM (2.0x Limit · Req ${activeWpm} WPM)${rangeTag}`
            : `Time Snap: ${fmt(displayTotal)} @ ${trueActualWpmDisplay} WPM (${displayEffectiveRate.toFixed(2)}x)${rangeTag}`;
        } else {
          snapHintEl.textContent = `Est. ${fmt(estimatedTotalSec)} @ ${trueActualWpmDisplay} WPM${rangeTag}`;
        }
      }

      const effDisplayTotal = (displayTotal !== null && isFinite(displayTotal) && displayTotal > 0) ? displayTotal : estimatedTotalSec;
      const clampedDisplayRel = Math.min(Math.max(0, displayCur), effDisplayTotal);
      if (clockEl) clockEl.textContent = fmt(clampedDisplayRel);
      if (totalEl) totalEl.textContent = fmt(effDisplayTotal);

      const effTotalDur = (totalDur && isFinite(totalDur) && totalDur > 0) ? totalDur : effDisplayTotal;
      const pct = effTotalDur > 0 ? Math.max(0, Math.min(100, (Math.min(curRel, effTotalDur) / effTotalDur) * 100)) : 0;
      if (scrubEl && !window.__rpDictationScrubbing) {
        scrubEl.value = String(Math.round(pct * 10));
      }
      if (fillEl) fillEl.style.width = `${pct.toFixed(2)}%`;

      if (statePillEl) {
        statePillEl.style.color = playerStateColor;
        statePillEl.textContent = `${playerStateLabel} · ${Math.round(pct)}%`;
      }
    };

window.seekDictationTrimmedTimeBar = function(sliderVal) {
      if (window.activeScheduledLiveTestObj) return; // Read-only progress bar during Live Test
      const frac = Math.max(0, Math.min(1, Number(sliderVal || 0) / 1000));
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const rangeInfo = typeof _getSelectedDictationRangeInfo === 'function' ? _getSelectedDictationRangeInfo() : null;
      const uni = _getUnifiedDictationQueueAndDurations(audioEl);
      const win = (rangeInfo && rangeInfo.isPartialRange && rangeInfo.total > 0)
        ? _computeWordRangeAudioWindow(audioEl, rangeInfo.fromW, rangeInfo.toW, rangeInfo.total)
        : null;

      const targetUnified = win && win.isPartialRange
        ? (win.unifiedStartSec + frac * win.rangeDurationSec)
        : (frac * uni.totalUnifiedSec);
      const target = mapUnifiedOffsetToTrackTarget(uni.segments, targetUnified, 'start');

      if (target.trackIndex !== uni.activeIdx && typeof window.switchDictationMergedTrack === 'function') {
        const wasPlaying = window.isStenoshalaDictationCurrentlyPlaying();
        window.switchDictationMergedTrack(target.trackIndex, wasPlaying, target.offsetWithinTrack, { preserveWordState: true });
        return;
      }

      const activeSeg = uni.segments[target.trackIndex];
      const clampedAbs = activeSeg && activeSeg.rawEndSec !== null
        ? Math.min(activeSeg.rawEndSec - 0.1, Math.max(activeSeg.rawStartSec, target.absSec))
        : Math.max(activeSeg ? activeSeg.rawStartSec : 0, target.absSec);

      const voiceModeNow = document.getElementById('tts-voice-mode-select')?.value || 'cloud_url';
      const isTtsScrub = Boolean(
        voiceModeNow === 'human' ||
        voiceModeNow === 'computer' ||
        (audioEl && audioEl.dataset.useTtsFallback === 'true') ||
        (window.__rpTtsQueueState && window.__rpTtsQueueState.active)
      );
      if (isTtsScrub && typeof window._seekChunkedTtsToFraction === 'function') {
        window._seekChunkedTtsToFraction(frac);
        window.updateDictationClipDurationDisplay();
        return;
      }
      if (audioEl && !audioEl.dataset.useTtsFallback) {
        try { audioEl.currentTime = clampedAbs; } catch (_e) {}
        if (window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.elapsedSec = target.offsetWithinTrack;
        }
        window.updateDictationClipDurationDisplay(audioEl);
        return;
      }
      if (ytIframe) {
        const vp = window.__rpDictationVirtualProgress;
        vp.elapsedSec = target.offsetWithinTrack;
        vp.ytCurrentSec = clampedAbs;
        sendYouTubeAudioCommand('seekTo', [clampedAbs, true]);
        window.updateDictationClipDurationDisplay();
      }
    };

// =========================================================================
// REQUIREMENT #15: TRANSCRIPTION VIEWER & WORD-RANGE PLAYBACK (e.g. 100 to 150)
// =========================================================================
function _getActiveMasterWordsList() {
      const raw = String(window.__originalFullAudioPassageText || portalState.currentReferenceText || window.__originalModalRefPlainText || '').trim();
      return raw ? raw.split(/\s+/).filter(Boolean) : [];
    }

function _getSelectedDictationRangeInfo() {
      const fullWords = _getActiveMasterWordsList();
      const total = fullWords.length;
      const wpState = window.__rpWordPauseState || {};
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');

      const rawFrom = parseInt(String(fromInp?.value || wpState.fromWord || '1'), 10);
      const rawTo = parseInt(String(toInp?.value || wpState.toWord || '0'), 10);
      const rawCount = parseInt(String(countInp?.value || wpState.targetWords || '0'), 10);

      if (total <= 0) {
        return { fullWords: [], total: 0, fromW: 1, toW: 0, sliceWords: [], sliceText: '', isPartialRange: false };
      }

      const fromW = (isFinite(rawFrom) && rawFrom >= 1) ? Math.min(total, rawFrom) : 1;
      let toW = total;
      if (isFinite(rawTo) && rawTo >= fromW) {
        toW = Math.min(total, rawTo);
      } else if (isFinite(rawCount) && rawCount > 0) {
        toW = Math.min(total, fromW + rawCount - 1);
      }
      const isPartialRange = (fromW > 1 || toW < total);
      const sliceWords = isPartialRange ? fullWords.slice(fromW - 1, toW) : fullWords;
      return {
        fullWords,
        total,
        fromW,
        toW,
        sliceWords,
        sliceText: sliceWords.join(' '),
        isPartialRange
      };
    }

function _syncActiveWordRangeToLiveReadAloudAndClock() {
      const st = window.__rpLiveReadAloudState;
      const rangeInfo = _getSelectedDictationRangeInfo();
      const statsBadge = document.getElementById('dictation-studio-word-stroke-stats');
      if (statsBadge && rangeInfo && rangeInfo.total > 0) {
        const activeW = rangeInfo.sliceWords.length;
        const activeS = rangeInfo.sliceText.length;
        statsBadge.textContent = (rangeInfo.isPartialRange && !window.activeScheduledLiveTestObj)
          ? `Words ${rangeInfo.fromW}–${rangeInfo.toW} · ${activeW} Words · ${activeS} Strokes`
          : `${activeW} Words · ${activeS} Strokes`;
      }
      if (st && !st.active && rangeInfo.sliceWords.length > 0) {
        st.words = rangeInfo.sliceWords;
        st.cursor = 0;
        st.correctCount = 0;
        st.errors = [];
        st.lastAlert = '';
        if (typeof window.renderLiveReadAloudStage === 'function') {
          window.renderLiveReadAloudStage();
        }
      }
      if (typeof window.populateExerciseHardWordsChips === 'function' && document.getElementById('stenoshala-exercise-hard-words-chips')) {
        const hwCard = document.getElementById('stenoshala-exercise-hard-words-card');
        const hwBtn = document.getElementById('dictation-toggle-hard-words-btn');
        const isHwVisible = Boolean(hwCard && hwCard.style.display !== 'none' && !hwCard.classList.contains('hidden'));
        if (isHwVisible) {
          const words = window.populateExerciseHardWordsChips(rangeInfo.sliceText || '');
          if (hwBtn) hwBtn.innerHTML = `<i class="fa-solid fa-eye-slash"></i> Hide Words (${Array.isArray(words) ? words.length : 0})`;
        } else if (hwBtn) {
          const words = window.populateExerciseHardWordsChips(rangeInfo.sliceText || '');
          hwBtn.innerHTML = `<i class="fa-solid fa-eye"></i> Show Words (${Array.isArray(words) ? words.length : 0})`;
        }
      }
      _syncWordPauseStateToUnifiedWindow();
      if (typeof window.updateDictationClipDurationDisplay === 'function') {
        window.updateDictationClipDurationDisplay();
      }
    }

window.toggleDictationTranscriptionBox = function(forceOpen) {
      const body = document.getElementById('dictation-transcription-viewer-body');
      const btn = document.getElementById('btn-toggle-dictation-transcription');
      if (!body) return;
      const open = forceOpen !== undefined ? Boolean(forceOpen) : (body.style.display === 'none' || !body.style.display);
      body.style.display = open ? 'flex' : 'none';
      if (btn) {
        btn.innerHTML = open
          ? '<i class="fa-solid fa-eye-slash"></i> Hide Transcription'
          : '<i class="fa-solid fa-file-lines"></i> View Transcription';
      }
      if (open) window.updateDictationTranscriptionPreview();
    };

window.onDictationWordControlInput = function(changedField) {
      const words = _getActiveMasterWordsList();
      const total = words.length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');
      const st = window.__rpWordPauseState;

      // Never overwrite the field the user is actively typing into!
      const rawFrom = parseInt(String(fromInp?.value || ''), 10);
      const rawTo = parseInt(String(toInp?.value || ''), 10);
      const rawCount = parseInt(String(countInp?.value || ''), 10);

      let fromW = (isFinite(rawFrom) && rawFrom >= 1) ? (total > 0 ? Math.min(total, rawFrom) : rawFrom) : 1;
      let count = (isFinite(rawCount) && rawCount > 0) ? Math.min(10000, rawCount) : 0;
      let toW = (isFinite(rawTo) && rawTo >= 1) ? (total > 0 ? Math.min(total, rawTo) : rawTo) : total;

      if (changedField === 'count') {
        if (count > 0) {
          toW = total > 0 ? Math.min(total, fromW + count - 1) : (fromW + count - 1);
          if (toInp) toInp.value = String(toW);
        } else {
          toW = total;
          if (toInp && total > 0) toInp.value = String(total);
        }
      } else if (changedField === 'from') {
        if (isFinite(rawTo) && rawTo >= fromW) {
          toW = total > 0 ? Math.min(total, rawTo) : rawTo;
          const span = toW - fromW + 1;
          count = (fromW === 1 && total > 0 && toW >= total) ? 0 : span;
          if (countInp) countInp.value = count > 0 ? String(count) : '';
        } else if (count > 0) {
          toW = total > 0 ? Math.min(total, fromW + count - 1) : (fromW + count - 1);
          if (toInp) toInp.value = String(toW);
        }
      } else if (changedField === 'to') {
        if (isFinite(rawTo) && rawTo >= fromW) {
          toW = total > 0 ? Math.min(total, rawTo) : rawTo;
          const span = toW - fromW + 1;
          count = (fromW === 1 && total > 0 && toW >= total) ? 0 : span;
          if (countInp) countInp.value = count > 0 ? String(count) : '';
        }
      }

      if (st) {
        st.fromWord = fromW;
        st.toWord = Math.max(fromW, toW || total || 0);
        st.targetWords = count;
        st.wordsElapsed = 0;
        st.pausedAtLimit = false;
        st.startAtSec = null;
        st.stopAtSec = null;
      }
      const preAudio = document.getElementById('stenoshala-dictation-audio');
      if (preAudio) {
        delete preAudio.dataset.pendingWordRangeSeekSec;
      }
      updateDictationWordPauseStatusUI();
      window.updateDictationTranscriptionPreview(true);
      _syncActiveWordRangeToLiveReadAloudAndClock();
      if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI();
      if (preAudio && preAudio.readyState === 0 && (preAudio.src || preAudio.querySelector('source'))) {
        try { preAudio.load(); } catch (_plErr) {}
      }
    };

window.normalizeDictationWordInputs = function() {
      const total = _getActiveMasterWordsList().length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');
      const st = window.__rpWordPauseState;
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      if (audioEl) delete audioEl.dataset.pendingWordRangeSeekSec;
      if (total <= 0) {
        const c = Math.max(0, Math.min(10000, parseInt(String(countInp?.value || '0'), 10) || 0));
        if (st) { st.targetWords = c; st.fromWord = 1; st.toWord = c; st.pausedAtLimit = false; }
        updateDictationWordPauseStatusUI();
        return;
      }
      let fromW = Math.max(1, Math.min(total, parseInt(String(fromInp?.value || '1'), 10) || 1));
      let toW = Math.max(fromW, Math.min(total, parseInt(String(toInp?.value || String(total)), 10) || total));
      const count = (fromW === 1 && toW >= total) ? 0 : Math.max(1, toW - fromW + 1);
      if (fromInp) { fromInp.max = String(total); fromInp.value = String(fromW); }
      if (toInp) { toInp.max = String(total); toInp.value = String(toW); }
      if (countInp) { countInp.value = count > 0 ? String(count) : ''; }
      if (st) {
        st.fromWord = fromW;
        st.toWord = toW;
        st.targetWords = count;
        st.pausedAtLimit = false;
      }
      updateDictationWordPauseStatusUI();
      window.updateDictationTranscriptionPreview(true);
      _syncActiveWordRangeToLiveReadAloudAndClock();
      if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI();
    };

window.applyDictationWordPreset = function(chunkSize) {
      const total = _getActiveMasterWordsList().length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');
      const st = window.__rpWordPauseState;
      const n = Math.max(0, parseInt(String(chunkSize || '0'), 10) || 0);

      const audioElPreset = document.getElementById('stenoshala-dictation-audio');
      if (audioElPreset) delete audioElPreset.dataset.pendingWordRangeSeekSec;

      if (n === 0) {
        if (fromInp) fromInp.value = '1';
        if (toInp) toInp.value = String(Math.max(1, total));
        if (countInp) countInp.value = '';
        if (st) {
          st.fromWord = 1;
          st.toWord = total;
          st.targetWords = 0;
          st.startAtSec = null;
          st.stopAtSec = null;
          st.wordsElapsed = 0;
          st.pausedAtLimit = false;
        }
        updateDictationWordPauseStatusUI();
        window.updateDictationTranscriptionPreview(true);
        _syncActiveWordRangeToLiveReadAloudAndClock();
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI();
        showToast('Continuous full playback enabled (auto-pause off).');
        return;
      }

      const curFrom = Math.max(1, Math.min(Math.max(1, total), parseInt(String(fromInp?.value || '1'), 10) || 1));
      const newTo = total > 0 ? Math.min(total, curFrom + n - 1) : (curFrom + n - 1);
      if (fromInp) fromInp.value = String(curFrom);
      if (toInp) toInp.value = String(newTo);
      if (countInp) countInp.value = String(n);
      if (st) {
        st.fromWord = curFrom;
        st.toWord = newTo;
        st.targetWords = n;
        st.startAtSec = null;
        st.stopAtSec = null;
        st.wordsElapsed = 0;
        st.pausedAtLimit = false;
      }
      updateDictationWordPauseStatusUI();
      window.updateDictationTranscriptionPreview(true);
      _syncActiveWordRangeToLiveReadAloudAndClock();
      if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI();
      showToast(`⏸️ Set Words ${curFrom}–${newTo} (locked until you change the range). Press Play to start.`);
    };

window.setDictationTranscriptionMode = function(mode) {
      const words = _getActiveMasterWordsList();
      const total = Math.max(1, words.length);
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');
      if (mode === 'full') {
        window.applyDictationWordPreset(0);
        return;
      } else if (mode === 'first100') {
        if (fromInp) fromInp.value = '1';
        if (toInp) toInp.value = String(Math.min(100, total));
        if (countInp) countInp.value = String(Math.min(100, total));
      } else if (mode === '100to150') {
        const f = Math.min(100, total);
        const t = Math.min(150, total);
        if (fromInp) fromInp.value = String(f);
        if (toInp) toInp.value = String(t);
        if (countInp) countInp.value = String(Math.max(1, t - f + 1));
      }
      window.normalizeDictationWordInputs();
    };

window.updateDictationTranscriptionPreview = function(skipInputRewrite = false) {
      const words = _getActiveMasterWordsList();
      const total = words.length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const textBox = document.getElementById('dictation-transcription-preview-text');
      const metaEl = document.getElementById('dictation-transcription-range-meta');
      if (!textBox) return;
      if (total === 0) {
        textBox.innerHTML = '<span style="color:var(--text-muted);">No transcription text available for this passage.</span>';
        return;
      }
      const fromW = Math.max(1, Math.min(total, parseInt(fromInp?.value || '1', 10) || 1));
      const toW = Math.max(fromW, Math.min(total, parseInt(toInp?.value || String(total), 10) || total));
      if (!skipInputRewrite) {
        if (fromInp) { fromInp.max = String(total); fromInp.value = String(fromW); }
        if (toInp) { toInp.max = String(total); toInp.value = String(toW); }
      }

      const slice = words.slice(fromW - 1, toW);
      if (metaEl) {
        metaEl.textContent = `Showing words ${fromW} – ${toW} (${slice.length} of ${total} words)`;
      }
      textBox.innerHTML = slice.map((w, idx) => {
        const wNum = fromW + idx;
        const showIdx = (wNum === fromW || wNum === toW || wNum % 25 === 0);
        return `${showIdx ? `<sup style="font-size:9px; color:var(--primary); font-weight:800; margin-right:2px;">[${wNum}]</sup>` : ''}${escapeHtml(w)}`;
      }).join(' ');
    };

window.playDictationWordRange = function(advanceToNextChunk = false) {
      const st = window.__rpWordPauseState;
      const words = _getActiveMasterWordsList();
      const total = words.length;
      const fromInp = document.getElementById('dict-trans-from-word');
      const toInp = document.getElementById('dict-trans-to-word');
      const countInp = document.getElementById('dictation-pause-after-words-input');

      if (total === 0) {
        // Fallback when audio has no master passage text: honor word-count auto-pause via main player
        const n = Math.max(0, parseInt(String(countInp?.value || st.targetWords || '0'), 10) || 0);
        st.targetWords = n;
        st.stopAtSec = null;
        st.startAtSec = null;
        st.wordsElapsed = 0;
        st.pausedAtLimit = false;
        playOrVerifyStenoshalaDictationAudio('play', { skipAutoBeep: true, fromWordEngine: true });
        return;
      }

      let fromW = Math.max(1, Math.min(total, parseInt(String(fromInp?.value || st.fromWord || '1'), 10) || 1));
      let toW = Math.max(fromW, Math.min(total, parseInt(String(toInp?.value || st.toWord || String(total)), 10) || total));
      let chunkSize = Math.max(0, parseInt(String(countInp?.value || st.targetWords || '0'), 10) || 0);
      if (chunkSize === 0 && (fromW > 1 || toW < total)) {
        chunkSize = Math.max(1, toW - fromW + 1);
      }

      // Never auto-change the user's selected word range after completion or on Replay;
      // only advance if the caller explicitly requests advanceToNextChunk === true.
      if (advanceToNextChunk === true && chunkSize > 0) {
        if (toW < total) {
          fromW = toW + 1;
          toW = Math.min(total, fromW + chunkSize - 1);
        } else {
          fromW = 1;
          toW = Math.min(total, chunkSize);
        }
        if (fromInp) fromInp.value = String(fromW);
        if (toInp) toInp.value = String(toW);
      }

      st.fromWord = fromW;
      st.toWord = toW;
      st.targetWords = (fromW === 1 && toW >= total) ? 0 : Math.max(1, chunkSize || (toW - fromW + 1));
      st.wordsElapsed = 0;
      st.pausedAtLimit = false;
      window.updateDictationTranscriptionPreview(true);

      const sliceWords = words.slice(fromW - 1, toW);
      const isPartialRange = (fromW > 1) || (toW < total);

      // Stop any previous playback cleanly & capture a monotonic playback token so rapid Stop/Replay never collides (#8)
      const myPlayToken = (window.__rpAudioPlaybackToken = (window.__rpAudioPlaybackToken || 0) + 1);
      cancelPreAudioStartAutoBeep();
      stopWordPauseYouTubeTimer();
      window.__rpYtDictationPlaying = false;
      stopOtherDictationSources('none');
      stopTtsDictationSpeech();

      const voiceMode = document.getElementById('tts-voice-mode-select')?.value || 'cloud_url';
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const canUseHtml5 = Boolean(audioEl && voiceMode === 'cloud_url' && audioEl.dataset.useTtsFallback !== 'true' && (audioEl.src || audioEl.querySelector('source')));
      const isLiveModeNow = Boolean(window.activeScheduledLiveTestObj);

      if (canUseHtml5) {
        const preWin = _computeWordRangeAudioWindow(audioEl, fromW, toW, total);
        if (preWin) {
          st.startTrackIdx = preWin.startTrackIdx;
          st.startRelSec = preWin.startRelSec;
          st.startAtSec = preWin.startAbsSec;
          st.stopTrackIdx = preWin.stopTrackIdx;
          st.stopRelSec = preWin.stopRelSec;
          st.stopAtSec = isPartialRange ? preWin.stopAbsSec : null;
          st.unifiedStartSec = preWin.unifiedStartSec;
          st.unifiedStopSec = preWin.unifiedStopSec;
          st.totalUnifiedSec = preWin.totalUnifiedSec;
        }
        const activeTrackIdxNow = Number(window.activeDictationTrackIndex || 0);
        if (preWin && preWin.startTrackIdx !== activeTrackIdxNow && typeof window.switchDictationMergedTrack === 'function') {
          window.switchDictationMergedTrack(preWin.startTrackIdx, true, preWin.startRelSec, { preserveWordState: true });
          updateDictationWordPauseStatusUI(`Playing Words ${fromW}–${toW} (${sliceWords.length}w)`);
          if (!isLiveModeNow) {
            showToast(`▶️ Playing Words ${fromW} to ${toW}${isPartialRange ? ' (auto-pauses at ' + toW + ')' : ''}.`);
          }
          return;
        }

        const launchHtml5Range = () => {
          if (myPlayToken !== window.__rpAudioPlaybackToken || !audioEl.isConnected) return;
          const win = _computeWordRangeAudioWindow(audioEl, fromW, toW, total);
          if (!win) {
            st.startTrackIdx = Number(window.activeDictationTrackIndex || 0);
            st.stopTrackIdx = st.startTrackIdx;
            st.startAtSec = null;
            st.stopAtSec = null;
            audioEl.dataset.skipNextAutoBeep = 'true';
            audioEl.play().then(() => {
              if (myPlayToken !== window.__rpAudioPlaybackToken) {
                try { audioEl.pause(); } catch (_p) {}
                return;
              }
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
            }).catch(() => {});
            return;
          }
          st.startTrackIdx = win.startTrackIdx;
          st.startRelSec = win.startRelSec;
          st.startAtSec = win.startAbsSec;
          st.stopTrackIdx = win.stopTrackIdx;
          st.stopRelSec = win.stopRelSec;
          st.stopAtSec = isPartialRange ? win.stopAbsSec : null;
          st.unifiedStartSec = win.unifiedStartSec;
          st.unifiedStopSec = win.unifiedStopSec;
          st.totalUnifiedSec = win.totalUnifiedSec;
          st.lastAudioTime = win.startAbsSec;

          if (win.startTrackIdx !== Number(window.activeDictationTrackIndex || 0) && typeof window.switchDictationMergedTrack === 'function') {
            window.switchDictationMergedTrack(win.startTrackIdx, true, win.startRelSec, { preserveWordState: true });
            return;
          }
          bindWordPauseToHtml5Audio(audioEl);

          const startAtExactOffset = () => {
            if (myPlayToken !== window.__rpAudioPlaybackToken || !audioEl.isConnected) return;
            const targetStartSec = Math.max(0, Number(win.startAbsSec || 0));
            const needsOffsetSeek = targetStartSec > 0.25;
            if (needsOffsetSeek) {
              audioEl.dataset.pendingWordRangeSeekSec = String(targetStartSec);
            } else {
              delete audioEl.dataset.pendingWordRangeSeekSec;
            }
            const applySeek = () => {
              try {
                // Always reset currentTime cleanly — including when targetStartSec === 0 (e.g. replaying Words 1–50 mid-way or after completion)!
                if (Math.abs((audioEl.currentTime || 0) - targetStartSec) > 0.15) {
                  audioEl.currentTime = targetStartSec;
                }
              } catch (e) {}
            };
            // Mute briefly while jumping to a non-zero Start Word so user never hears 00:00 bleed through
            if (needsOffsetSeek && (audioEl.currentTime || 0) < targetStartSec - 0.5) {
              audioEl.muted = true;
              audioEl.dataset.rpSeekMuted = 'true';
            }
            applySeek();
            const unmuteSafe = () => {
              if (audioEl.dataset.rpSeekMuted === 'true' || audioEl.dataset.rpClipSeekMuted === 'true') {
                audioEl.muted = false;
                delete audioEl.dataset.rpSeekMuted;
                delete audioEl.dataset.rpClipSeekMuted;
                delete audioEl.dataset.rpPrevMuted;
              }
            };
            setTimeout(() => {
              if (myPlayToken === window.__rpAudioPlaybackToken) unmuteSafe();
            }, 1350);

            const statusBadge = document.getElementById('stenoshala-audio-verify-status');
            audioEl.dataset.rpUserPaused = 'false';
            audioEl.dataset.rpSessionStarted = 'true';
            audioEl.dataset.skipNextAutoBeep = 'true';
            if (window.isAudioSpeedSyncedWithWpm !== false) {
              setAudioSpeed((currentDictationWpm || 80) / Math.max(40, window.detectedSourceAudioBaseWpm || 80), null, currentDictationWpm || 80, { silent: true });
            }
            if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
              window.applyCurrentWpmSurgeRate(false);
            }
            audioEl.play().then(() => {
              if (myPlayToken !== window.__rpAudioPlaybackToken) {
                unmuteSafe();
                try { audioEl.pause(); } catch (_p) {}
                return;
              }
              if (Math.abs((audioEl.currentTime || 0) - targetStartSec) > 0.5) {
                applySeek();
                [180, 480, 900].forEach(delayMs => {
                  setTimeout(() => {
                    if (myPlayToken !== window.__rpAudioPlaybackToken) return;
                    if (!audioEl.paused && needsOffsetSeek && audioEl.currentTime < targetStartSec - 0.65) {
                      applySeek();
                    } else if (audioEl.currentTime >= Math.max(0, targetStartSec - 0.65)) {
                      unmuteSafe();
                      delete audioEl.dataset.pendingWordRangeSeekSec;
                    }
                  }, delayMs);
                });
              } else {
                unmuteSafe();
                delete audioEl.dataset.pendingWordRangeSeekSec;
              }
              if (window.__rpDictationVirtualProgress) {
                window.__rpDictationVirtualProgress.elapsedSec = win.startRelSec || 0;
                window.__rpDictationVirtualProgress.lastTickMs = Date.now();
              }
              window.ensureDictationProgressTicker();
              window.updateDictationClipDurationDisplay(audioEl);
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
              if (statusBadge) {
                statusBadge.style.color = '#16a34a';
                statusBadge.innerHTML = isLiveModeNow
                  ? `<i class="fa-solid fa-volume-high"></i> Playing (${currentDictationWpm || 80} WPM)`
                  : `<i class="fa-solid fa-volume-high"></i> Playing Words ${fromW}–${toW}`;
              }
              updateDictationWordPauseStatusUI(`Playing Words ${fromW}–${toW} (${sliceWords.length}w)`);
              if (!isLiveModeNow) {
                showToast(`▶️ Playing Words ${fromW} to ${toW}${isPartialRange ? ' (auto-pauses at ' + toW + ')' : ''}.`);
              }
            }).catch((err) => {
              unmuteSafe();
              if (myPlayToken !== window.__rpAudioPlaybackToken) return;
              if (err && err.name === 'AbortError') return;
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
              showToast('⚠️ Click Play once to unlock browser audio, then press Play.');
            });
          };

          if (audioEl.readyState >= 1) {
            startAtExactOffset();
          } else {
            let sought = false;
            const onReady = () => {
              if (sought || myPlayToken !== window.__rpAudioPlaybackToken) return;
              sought = true;
              const freshWin = _computeWordRangeAudioWindow(audioEl, fromW, toW, total);
              if (freshWin) {
                st.startTrackIdx = freshWin.startTrackIdx;
                st.startRelSec = freshWin.startRelSec;
                st.startAtSec = freshWin.startAbsSec;
                st.stopTrackIdx = freshWin.stopTrackIdx;
                st.stopRelSec = freshWin.stopRelSec;
                st.stopAtSec = isPartialRange ? freshWin.stopAbsSec : null;
                st.unifiedStartSec = freshWin.unifiedStartSec;
                st.unifiedStopSec = freshWin.unifiedStopSec;
                st.totalUnifiedSec = freshWin.totalUnifiedSec;
                win.startAbsSec = freshWin.startAbsSec;
                win.stopAbsSec = freshWin.stopAbsSec;
                win.startRelSec = freshWin.startRelSec;
                win.startTrackIdx = freshWin.startTrackIdx;
              }
              if (win.startTrackIdx !== Number(window.activeDictationTrackIndex || 0) && typeof window.switchDictationMergedTrack === 'function') {
                window.switchDictationMergedTrack(win.startTrackIdx, true, win.startRelSec, { preserveWordState: true });
                return;
              }
              startAtExactOffset();
            };
            audioEl.addEventListener('loadedmetadata', onReady, { once: true });
            audioEl.addEventListener('canplay', onReady, { once: true });
          }
        };

        if (isFinite(audioEl.duration) && audioEl.duration > 0.5 && audioEl.readyState >= 1) {
          launchHtml5Range();
        } else {
          const statusBadge = document.getElementById('stenoshala-audio-verify-status');
          if (statusBadge) {
            statusBadge.style.color = '#0284c7';
            statusBadge.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Loading audio segment...`;
          }
          let done = false;
          const onMeta = () => {
            if (done || myPlayToken !== window.__rpAudioPlaybackToken) return;
            done = true;
            launchHtml5Range();
          };
          audioEl.addEventListener('loadedmetadata', onMeta, { once: true });
          audioEl.addEventListener('canplay', onMeta, { once: true });
          if (audioEl.readyState === 0) {
            try { audioEl.load(); } catch (e) {}
          }
          setTimeout(() => {
            if (!done && myPlayToken === window.__rpAudioPlaybackToken) {
              done = true;
              launchHtml5Range();
            }
          }, 4500);
        }
      } else if (ytIframe && voiceMode === 'cloud_url') {
        const vp = window.__rpDictationVirtualProgress;
        const ytWin = _computeWordRangeAudioWindow(null, fromW, toW, total);
        if (ytWin) {
          st.startTrackIdx = ytWin.startTrackIdx;
          st.startRelSec = ytWin.startRelSec;
          st.startAtSec = ytWin.startAbsSec;
          st.stopTrackIdx = ytWin.stopTrackIdx;
          st.stopRelSec = ytWin.stopRelSec;
          st.stopAtSec = isPartialRange ? ytWin.stopAbsSec : null;
          st.unifiedStartSec = ytWin.unifiedStartSec;
          st.unifiedStopSec = ytWin.unifiedStopSec;
          st.totalUnifiedSec = ytWin.totalUnifiedSec;
        }
        const activeYtIdxNow = Number(window.activeDictationTrackIndex || 0);
        if (ytWin && ytWin.startTrackIdx !== activeYtIdxNow && typeof window.switchDictationMergedTrack === 'function') {
          window.switchDictationMergedTrack(ytWin.startTrackIdx, true, ytWin.startRelSec, { preserveWordState: true });
          updateDictationWordPauseStatusUI(`Playing Words ${fromW}–${toW} (${sliceWords.length}w)`);
          if (!isLiveModeNow) showToast(`▶️ Playing Words ${fromW} to ${toW}.`);
          return;
        }
        const startSec = ytWin ? Math.max(0, Math.floor(ytWin.startAbsSec)) : 0;
        const sendYtSeek = () => {
          try {
            if (ytIframe.contentWindow) {
              ytIframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
              ytIframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [startSec, true] }), '*');
            }
          } catch (e) {}
        };
        sendYouTubeAudioCommand('playVideo');
        sendYtSeek();
        if (startSec > 0) {
          [380, 950].forEach(ms => {
            setTimeout(() => {
              if (myPlayToken === window.__rpAudioPlaybackToken && window.__rpYtDictationPlaying) {
                sendYtSeek();
              }
            }, ms);
          });
        }
        window.__rpYtDictationPlaying = true;
        if (vp) {
          vp.elapsedSec = ytWin ? (ytWin.startRelSec || 0) : 0;
          vp.ytCurrentSec = startSec;
          vp.ytLastDeliveredAtMs = 0;
          vp.lastTickMs = Date.now();
        }
        window.ensureDictationProgressTicker();
        window.updateDictationClipDurationDisplay();
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
        startWordPauseYouTubeTimer();
        updateDictationWordPauseStatusUI(`Playing Words ${fromW}–${toW} (${sliceWords.length}w)`);
        if (!isLiveModeNow) showToast(`▶️ Playing Words ${fromW} to ${toW}.`);
      } else {
        if (!('speechSynthesis' in window)) {
          showToast('Audio playback not supported in this browser.');
          return;
        }
        const sliceTextStr = sliceWords.join(' ');
        const wpm = Math.max(40, Math.min(250, Number(currentDictationWpm || 80)));
        updateDictationWordPauseStatusUI(`Speaking Words ${fromW}–${toW} (${sliceWords.length}w)`);
        if (!isLiveModeNow) showToast(`🔊 Playing Words ${fromW} to ${toW} (${sliceWords.length} words).`);
        _speakPassageInSafeChunks(sliceTextStr, {
          voiceMode: voiceMode === 'computer' ? 'computer' : 'human',
          baseWpm: wpm,
          fromWord: fromW,
          toWord: toW,
          totalMasterWords: total,
          isRangeChunk: true,
          onRangeComplete: () => {
            st.pausedAtLimit = isPartialRange;
            if (isLiveModeNow && typeof window._markLiveDictationCompletedOnce === 'function') {
              window._markLiveDictationCompletedOnce();
              return;
            }
            updateDictationWordPauseStatusUI(
              `✅ Completed Words ${fromW}–${toW} — click Play/Replay to repeat`,
              true
            );
            if (!isLiveModeNow) {
              showToast(`✅ Completed speaking Words ${fromW} to ${toW}. Press Play/Replay to repeat this range, or change it manually.`);
            }
          }
        });
      }
    };

// =========================================================================
// REQUIREMENT #12: LIVE READ-ALOUD ACCURACY CHECKER WITH INSTANT INSTRUCTION
// =========================================================================
window.__rpLiveReadAloudState = {
      active: false,
      recognition: null,
      words: [],
      cursor: 0,
      correctCount: 0,
      errors: [],
      lastAlert: null,
      lastHeardText: '',
      voiceFeedback: true,
      pausedForAlert: false
    };

function _normReadWord(w) {
      return String(w || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097F]/g, '').trim();
    }

function _speakReadAloudInstruction(msg, onDone) {
      const st = window.__rpLiveReadAloudState;
      if (!st.voiceFeedback || !('speechSynthesis' in window)) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(msg);
        u.lang = /[\u0900-\u097F]/.test(msg) ? 'hi-IN' : 'en-IN';
        u.rate = 1.05;
        u.onend = () => { if (typeof onDone === 'function') onDone(); };
        u.onerror = () => { if (typeof onDone === 'function') onDone(); };
        window.speechSynthesis.speak(u);
      } catch (e) {
        if (typeof onDone === 'function') onDone();
      }
    }

function _renderReadAloudAlertHtml(alertObj) {
      if (!alertObj) return '';
      if (typeof alertObj === 'string') {
        const plain = alertObj.replace(/<[^>]*>/g, '').trim();
        return escapeHtml(plain);
      }
      const title = escapeHtml(alertObj.title || 'Check Word');
      const spoken = escapeHtml(alertObj.spoken || '');
      const expected = escapeHtml(alertObj.expected || '');
      const prevWord = escapeHtml(alertObj.prevWord || '');
      const resumeCue = prevWord
        ? `Start again from <strong style="color:#059669;">"${expected}"</strong> (right after previous word <strong style="color:#1d4ed8;">"${prevWord}"</strong>).`
        : `Start again from <strong style="color:#059669;">"${expected}"</strong>.`;
      if (alertObj.kind === 'omission') {
        return `<strong>${title}:</strong> You skipped <strong style="color:#059669;">"${expected}"</strong> (heard "${spoken}"). ${resumeCue}`;
      }
      if (alertObj.kind === 'extra') {
        return `<strong>${title}:</strong> You repeated <span style="color:#7c3aed; font-weight:800;">"${spoken}"</span>. ${resumeCue}`;
      }
      return `<strong>${title}:</strong> You said <span style="color:#dc2626; font-weight:800;">"${spoken}"</span> instead of <strong style="color:#059669;">"${expected}"</strong>. ${resumeCue}`;
    }

window.renderLiveReadAloudStage = function() {
      const st = window.__rpLiveReadAloudState;
      const stageEl = document.getElementById('live-readaloud-words-stage');
      const statsEl = document.getElementById('live-readaloud-stats-bar');
      const alertEl = document.getElementById('live-readaloud-alert-box');
      if (!stageEl) return;

      const total = st.words.length;
      const checked = st.cursor;
      const errCount = st.errors.length;
      const accDisplay = (checked + errCount) > 0
        ? `${Math.max(0, Math.min(100, Math.round((st.correctCount / (st.correctCount + errCount)) * 100)))}%`
        : '—';

      if (statsEl) {
        statsEl.innerHTML = `
          <span>Progress: <strong>${checked} / ${total}</strong> words</span>
          <span style="color:#059669;">Correct: <strong>${st.correctCount}</strong></span>
          <span style="color:#dc2626;">Errors: <strong>${errCount}</strong></span>
          <span style="color:var(--primary);">Accuracy: <strong>${accDisplay}</strong></span>
        `;
      }

      if (alertEl) {
        if (st.lastAlert) {
          alertEl.style.display = 'flex';
          alertEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color:#dc2626; font-size:15px; flex-shrink:0; margin-top:2px;"></i><span style="line-height:1.45;">${_renderReadAloudAlertHtml(st.lastAlert)}</span>`;
        } else {
          alertEl.style.display = 'none';
          alertEl.innerHTML = '';
        }
      }

      const prevWordRaw = st.cursor > 0 ? st.words[st.cursor - 1] : '';
      const curWordRaw = st.cursor < total ? st.words[st.cursor] : '';
      const cueStripHtml = total > 0
        ? `<div style="width:100%; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding:7px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border); font-size:11.5px;">
             <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
               ${prevWordRaw ? `<span style="color:var(--text-muted); font-weight:700;">Previous Word: <strong style="color:#1d4ed8; background:rgba(37,99,235,0.1); padding:1px 6px; border-radius:5px;">${escapeHtml(prevWordRaw)}</strong></span><span style="color:var(--text-muted);">→</span>` : ''}
               ${curWordRaw ? `<span style="color:var(--secondary); font-weight:800;">Start Reading From: <strong style="color:#ffffff; background:#2563eb; padding:2px 8px; border-radius:6px;">${escapeHtml(curWordRaw)}</strong></span>` : '<span style="color:#059669; font-weight:800;">✅ Passage Completed!</span>'}
             </div>
             ${st.active || st.lastHeardText ? `<div style="font-size:11px; color:var(--text-muted); font-weight:700;"><i class="fa-solid fa-microphone" style="color:${st.active ? '#e11d48' : 'var(--text-muted)'};"></i> Heard: <strong style="color:var(--secondary);">${escapeHtml(st.lastHeardText || 'Listening...')}</strong></div>` : ''}
           </div>`
        : '';

      // Show a focused rolling window around the current word so long passages stay crisp & readable
      const winStart = Math.max(0, st.cursor - 12);
      const winEnd = Math.min(total, st.cursor + 28);
      const chips = [];
      for (let idx = winStart; idx < winEnd; idx++) {
        const wordTxt = escapeHtml(st.words[idx]);
        if (idx === st.cursor - 1) {
          chips.push(`<span title="Previous word (read right after this)" style="padding:2px 7px; border-radius:6px; background:rgba(37,99,235,0.14); border:1px solid rgba(37,99,235,0.35); color:#1d4ed8; font-weight:800;">${wordTxt}</span>`);
        } else if (idx < st.cursor) {
          chips.push(`<span style="padding:2px 6px; border-radius:5px; background:rgba(16,185,129,0.14); color:#047857; font-weight:700;">${wordTxt}</span>`);
        } else if (idx === st.cursor) {
          chips.push(`<span style="padding:3px 8px; border-radius:6px; background:#2563eb; color:#ffffff; font-weight:900; box-shadow:0 3px 10px rgba(37,99,235,0.35);">${wordTxt}</span>`);
        } else {
          chips.push(`<span style="padding:2px 5px; color:var(--text-muted); font-weight:600; cursor:pointer;" onclick="jumpReadAloudCursor(${idx})" title="Click to start reading from word #${idx + 1}">${wordTxt}</span>`);
        }
      }
      stageEl.innerHTML = chips.length > 0
        ? `${cueStripHtml}<div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center; width:100%;">${chips.join(' ')}</div>`
        : '<span style="color:var(--text-muted);">No master passage words available for read-aloud checking.</span>';
    };

window.jumpReadAloudCursor = function(idx) {
      const st = window.__rpLiveReadAloudState;
      if (!st.words.length) return;
      st.cursor = Math.max(0, Math.min(st.words.length - 1, Number(idx) || 0));
      st.lastAlert = null;
      st.lastHeardText = '';
      window.renderLiveReadAloudStage();
    };

window.skipCurrentReadAloudWord = function() {
      const st = window.__rpLiveReadAloudState;
      if (!st.words.length || st.cursor >= st.words.length) return;
      st.errors.push({
        index: st.cursor + 1,
        type: 'Omission / Skipped',
        expected: st.words[st.cursor],
        spoken: '(Skipped)'
      });
      st.cursor++;
      st.lastAlert = null;
      window.renderLiveReadAloudStage();
      if (st.cursor >= st.words.length) window.stopLiveReadAloudChecker(true);
    };

window.renderLiveReadAloudResultCard = function() {
      const st = window.__rpLiveReadAloudState;
      const resEl = document.getElementById('live-readaloud-result-summary');
      if (!resEl) return;
      const misread = st.errors.filter(e => e.type === 'Misread / Wrong Word').length;
      const omitted = st.errors.filter(e => e.type === 'Omission / Skipped').length;
      const extra = st.errors.filter(e => e.type === 'Extra Word').length;
      const totalErr = st.errors.length;
      const denom = st.correctCount + totalErr;
      const acc = denom > 0 ? ((st.correctCount / denom) * 100).toFixed(1) : '0.0';

      resEl.style.display = 'block';
      resEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid var(--border);">
          <strong style="font-size:13px; color:var(--secondary);"><i class="fa-solid fa-clipboard-check" style="color:var(--primary);"></i> Read-Aloud Evaluation Summary</strong>
          <span class="mono-num" style="font-size:12px; font-weight:900; color:${parseFloat(acc) >= 90 ? '#059669' : '#dc2626'};">Accuracy: ${acc}%</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:8px; margin-bottom:10px; font-size:11.5px;">
          <div style="padding:7px 9px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><div style="color:var(--text-muted); font-size:10px; font-weight:700;">CORRECT</div><strong style="font-size:15px; color:#059669;">${st.correctCount}</strong></div>
          <div style="padding:7px 9px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><div style="color:var(--text-muted); font-size:10px; font-weight:700;">TOTAL ERRORS</div><strong style="font-size:15px; color:#dc2626;">${totalErr}</strong></div>
          <div style="padding:7px 9px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><div style="color:var(--text-muted); font-size:10px; font-weight:700;">MISREAD</div><strong style="font-size:15px; color:#e11d48;">${misread}</strong></div>
          <div style="padding:7px 9px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><div style="color:var(--text-muted); font-size:10px; font-weight:700;">OMITTED</div><strong style="font-size:15px; color:#ea580c;">${omitted}</strong></div>
          <div style="padding:7px 9px; border-radius:8px; background:var(--surface); border:1px solid var(--border);"><div style="color:var(--text-muted); font-size:10px; font-weight:700;">EXTRA WORD</div><strong style="font-size:15px; color:#7c3aed;">${extra}</strong></div>
        </div>
        ${totalErr > 0 ? `
          <div style="max-height:160px; overflow-y:auto; display:flex; flex-direction:column; gap:5px; font-size:11.5px;">
            ${st.errors.map(er => `
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 9px; border-radius:7px; background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.22);">
                <span><strong>#${er.index}</strong> · <span style="color:#dc2626; font-weight:800;">${escapeHtml(er.type)}</span></span>
                <span>Expected: <strong style="color:#059669;">${escapeHtml(er.expected)}</strong> · Spoken: <strong style="color:#dc2626;">${escapeHtml(er.spoken)}</strong></span>
              </div>
            `).join('')}
          </div>
        ` : '<div style="font-size:12px; font-weight:700; color:#059669;"><i class="fa-solid fa-trophy"></i> Perfect read-aloud with zero errors!</div>'}
      `;
    };

function _processSpokenWordsForReadAloud(transcriptChunk) {
      const st = window.__rpLiveReadAloudState;
      if (!st.active || st.pausedForAlert) return;
      const cleanTranscript = String(transcriptChunk || '').trim();
      if (!cleanTranscript) return;
      st.lastHeardText = cleanTranscript.slice(-80);
      const spokenTokens = cleanTranscript.split(/\s+/).filter(Boolean);
      if (spokenTokens.length === 0) return;

      for (let i = 0; i < spokenTokens.length; i++) {
        if (st.cursor >= st.words.length) {
          window.stopLiveReadAloudChecker(true);
          return;
        }
        const spokenRaw = spokenTokens[i];
        const spokenNorm = _normReadWord(spokenRaw);
        if (!spokenNorm) continue;

        const expectedRaw = st.words[st.cursor];
        const expectedNorm = _normReadWord(expectedRaw);

        if (spokenNorm === expectedNorm) {
          st.correctCount++;
          st.cursor++;
          st.lastAlert = null;
          window.renderLiveReadAloudStage();
          continue;
        }

        const nextExpectedRaw = st.cursor + 1 < st.words.length ? st.words[st.cursor + 1] : '';
        const nextExpectedNorm = _normReadWord(nextExpectedRaw);
        const prevExpectedRaw = st.cursor > 0 ? st.words[st.cursor - 1] : '';
        const prevExpectedNorm = _normReadWord(prevExpectedRaw);
        const afterPrevSpeech = prevExpectedRaw ? `, right after ${prevExpectedRaw}` : '';

        let errorType = 'Misread / Wrong Word';
        let alertObj = {
          kind: 'misread',
          title: 'Incorrect (Misread)',
          spoken: spokenRaw,
          expected: expectedRaw,
          prevWord: prevExpectedRaw
        };
        let voiceInstruction = `Incorrect! You said ${spokenRaw}. The correct word is ${expectedRaw}. Please start again from ${expectedRaw}${afterPrevSpeech}.`;

        if (nextExpectedNorm && spokenNorm === nextExpectedNorm) {
          errorType = 'Omission / Skipped';
          alertObj = {
            kind: 'omission',
            title: 'Word Omitted',
            spoken: spokenRaw,
            expected: expectedRaw,
            prevWord: prevExpectedRaw
          };
          voiceInstruction = `Wait! You skipped ${expectedRaw}. Please start again from ${expectedRaw}${afterPrevSpeech}.`;
        } else if (prevExpectedNorm && spokenNorm === prevExpectedNorm) {
          errorType = 'Extra Word';
          alertObj = {
            kind: 'extra',
            title: 'Extra Word Detected',
            spoken: spokenRaw,
            expected: expectedRaw,
            prevWord: prevExpectedRaw
          };
          voiceInstruction = `Extra word ${spokenRaw}. Please continue from ${expectedRaw}${afterPrevSpeech}.`;
        }

        st.errors.push({
          index: st.cursor + 1,
          type: errorType,
          expected: expectedRaw,
          spoken: spokenRaw
        });
        st.lastAlert = alertObj;
        st.pausedForAlert = true;
        window.renderLiveReadAloudStage();
        window.renderLiveReadAloudResultCard();

        // Pause recognition briefly while instructing so mic doesn't capture system speech
        try { if (st.recognition) st.recognition.stop(); } catch (e) {}
        _speakReadAloudInstruction(voiceInstruction, () => {
          st.pausedForAlert = false;
          if (st.active) {
            try { if (st.recognition) st.recognition.start(); } catch (e) {}
          }
        });
        break;
      }

      if (st.cursor >= st.words.length) {
        window.stopLiveReadAloudChecker(true);
      }
    }

window.startLiveReadAloudChecker = function() {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        showToast('⚠️ Your browser does not support live Speech Recognition. Please use Chrome or Edge.');
        return;
      }
      const st = window.__rpLiveReadAloudState;
      const rangeInfo = _getSelectedDictationRangeInfo();
      const words = rangeInfo.sliceWords;
      if (words.length === 0) {
        showToast('No master passage found to check against.');
        return;
      }

      // Stop dictation playback so mic only hears the student
      playOrVerifyStenoshalaDictationAudio('pause');
      stopTtsDictationSpeech();

      if (st.words.length !== words.length || st.cursor >= words.length) {
        st.words = words;
        st.cursor = 0;
        st.correctCount = 0;
        st.errors = [];
        st.lastAlert = null;
        st.lastHeardText = '';
      }
      st.active = true;
      st.pausedForAlert = false;

      const rec = new SpeechRec();
      const hasHindi = /[\u0900-\u097F]/.test(words.join(' '));
      rec.lang = hasHindi ? 'hi-IN' : 'en-IN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        if (!st.active || st.pausedForAlert) return;
        let interimStr = '';
        for (let r = event.resultIndex; r < event.results.length; r++) {
          const resItem = event.results[r];
          const txt = resItem && resItem[0] ? String(resItem[0].transcript || '').trim() : '';
          if (!txt) continue;
          if (resItem.isFinal) {
            _processSpokenWordsForReadAloud(txt);
          } else {
            interimStr += (interimStr ? ' ' : '') + txt;
          }
        }
        if (interimStr && !st.pausedForAlert) {
          st.lastHeardText = interimStr.slice(-80);
          window.renderLiveReadAloudStage();
        }
      };
      rec.onerror = (ev) => {
        if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) {
          showToast('🎙️ Microphone permission denied. Please allow mic access to use Live Read-Aloud Checker.');
          window.stopLiveReadAloudChecker(false);
        }
      };
      rec.onend = () => {
        if (st.active && !st.pausedForAlert) {
          try { rec.start(); } catch (e) {}
        }
      };

      st.recognition = rec;
      try { rec.start(); } catch (e) {}

      const startBtn = document.getElementById('btn-live-readaloud-start');
      const stopBtn = document.getElementById('btn-live-readaloud-stop');
      const skipBtn = document.getElementById('btn-live-readaloud-skip');
      const pill = document.getElementById('live-readaloud-status-pill');
      if (startBtn) startBtn.disabled = true;
      if (stopBtn) stopBtn.disabled = false;
      if (skipBtn) skipBtn.disabled = false;
      if (pill) {
        pill.style.color = '#e11d48';
        pill.innerHTML = '<i class="fa-solid fa-microphone-lines fa-beat-fade"></i> Listening Live... Read from highlighted word';
      }
      window.renderLiveReadAloudStage();
      showToast('🎙️ Live Read-Aloud Checker active! Start reading from the highlighted word.');
    };

window.stopLiveReadAloudChecker = function(completed = false) {
      const st = window.__rpLiveReadAloudState;
      st.active = false;
      st.pausedForAlert = false;
      if (st.recognition) {
        try { st.recognition.onend = null; st.recognition.stop(); } catch (e) {}
        st.recognition = null;
      }
      const startBtn = document.getElementById('btn-live-readaloud-start');
      const stopBtn = document.getElementById('btn-live-readaloud-stop');
      const skipBtn = document.getElementById('btn-live-readaloud-skip');
      const pill = document.getElementById('live-readaloud-status-pill');
      if (startBtn) startBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
      if (skipBtn) skipBtn.disabled = true;
      if (pill) {
        pill.style.color = completed ? '#059669' : 'var(--text-muted)';
        pill.innerHTML = completed ? '<i class="fa-solid fa-circle-check"></i> Completed!' : 'Ready';
      }
      window.renderLiveReadAloudStage();
      window.renderLiveReadAloudResultCard();
    };

window.resetLiveReadAloudChecker = function() {
      window.stopLiveReadAloudChecker(false);
      const st = window.__rpLiveReadAloudState;
      const rangeInfo = _getSelectedDictationRangeInfo();
      st.words = rangeInfo.sliceWords;
      st.cursor = 0;
      st.correctCount = 0;
      st.errors = [];
      st.lastAlert = '';
      const skipBtn = document.getElementById('btn-live-readaloud-skip');
      if (skipBtn) skipBtn.disabled = true;
      const resEl = document.getElementById('live-readaloud-result-summary');
      if (resEl) { resEl.style.display = 'none'; resEl.innerHTML = ''; }
      window.renderLiveReadAloudStage();
    };

export function cancelPreAudioStartAutoBeep() {
      window.__rpPreBeepInProgress = false;
      if (activePreAudioBeepTimeout) {
        clearTimeout(activePreAudioBeepTimeout);
        activePreAudioBeepTimeout = null;
      }
      if (activeFiveSecCountdownTimer) {
        clearInterval(activeFiveSecCountdownTimer);
        activeFiveSecCountdownTimer = null;
      }
      const bannerOverlay = document.getElementById('audio-5sec-countdown-banner-overlay');
      const modalBanner = document.getElementById('modal-5sec-countdown-live-banner');
      if (bannerOverlay) bannerOverlay.style.display = 'none';
      if (modalBanner) modalBanner.style.display = 'none';
      const dictAudio = document.getElementById('stenoshala-dictation-audio');
      if (dictAudio && dictAudio.dataset) {
        delete dictAudio.dataset.autoBeepInProgress;
      }
    }

export function playPreAudioStartAutoBeep(onAfterBeep) {
      cancelPreAudioStartAutoBeep();
      window.__rpPreBeepInProgress = true;
      const statusBadge = document.getElementById('stenoshala-audio-verify-status');
      if (statusBadge) {
        statusBadge.style.color = '#d97706';
        statusBadge.innerHTML = `<i class="fa-solid fa-bell"></i> 5-Second Beep Countdown... Get ready!`;
      }
      runFiveSecondBeepCountdown(() => {
        window.__rpPreBeepInProgress = false;
        if (typeof onAfterBeep === 'function') onAfterBeep();
      });
    }

export function playOrVerifyStenoshalaDictationAudio(action = 'play', options = {}) {
      const statusBadge = document.getElementById('stenoshala-audio-verify-status');
      const dictAudio = document.getElementById('stenoshala-dictation-audio');
      const ytIframe = document.getElementById('stenoshala-youtube-audio');
      const voiceMode = document.getElementById('tts-voice-mode-select')?.value || 'cloud_url';

      if (window.activeScheduledLiveTestObj) {
        if (action === 'stop' || action === 'replay') {
          if (typeof showToast === 'function') showToast('🚫 Stop & Replay are disabled during Live Exam.', 'warning');
          return;
        }
        if (action === 'play' && window.__rpLiveDictationCompletedOnce) {
          if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
          if (typeof showToast === 'function') showToast('🔒 Live Exam audio can only be played once. Click Step 2: Transcribe Now.', 'warning');
          return;
        }
      }

      if (action === 'stop') {
        window.__rpAudioPlaybackToken = (window.__rpAudioPlaybackToken || 0) + 1;
        window.__rpTtsSessionToken = (window.__rpTtsSessionToken || 0) + 1;
        if (window.__rpTtsQueueState) window.__rpTtsQueueState.active = false;
        cancelPreAudioStartAutoBeep();
        stopWordPauseYouTubeTimer();
        window.__rpYtDictationPlaying = false;
        window.__rpYtAdvancingTrack = null;
        const stopTargetIdx = (window.__rpWordPauseState && window.__rpWordPauseState.startTrackIdx !== undefined && window.__rpWordPauseState.startTrackIdx !== null)
          ? Number(window.__rpWordPauseState.startTrackIdx)
          : 0;
        const stopTargetOffset = (window.__rpWordPauseState && window.__rpWordPauseState.startRelSec !== undefined && window.__rpWordPauseState.startRelSec !== null)
          ? Number(window.__rpWordPauseState.startRelSec)
          : 0;
        if (dictAudio) {
          dictAudio.dataset.rpUserPaused = 'true';
          delete dictAudio.dataset.rpSessionStarted;
        }
        if (Array.isArray(window.activeDictationTrackQueue) && window.activeDictationTrackQueue.length > 1 && Number(window.activeDictationTrackIndex || 0) !== stopTargetIdx && typeof window.switchDictationMergedTrack === 'function') {
          window.switchDictationMergedTrack(stopTargetIdx, false, stopTargetOffset, { preserveWordState: true });
        } else if (dictAudio) {
          try { dictAudio.pause(); } catch (e) {}
          const rangeStart = (window.__rpWordPauseState && isFinite(window.__rpWordPauseState.startAtSec) && window.__rpWordPauseState.startAtSec > 0 && Number(window.activeDictationTrackIndex || 0) === stopTargetIdx)
            ? window.__rpWordPauseState.startAtSec
            : (Number(dictAudio.dataset.clipStartSec || 0) || 0);
          try { dictAudio.currentTime = rangeStart; } catch (e) {}
        }
        if (ytIframe) {
          try { sendYouTubeAudioCommand('stopVideo'); } catch (_e) {}
        }
        if ('speechSynthesis' in window) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
        }
        if (window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.elapsedSec = 0;
          window.__rpDictationVirtualProgress.ytCurrentSec = 0;
        }
        if (window.__rpWordPauseState) {
          window.__rpWordPauseState.wordsElapsed = 0;
          window.__rpWordPauseState.ttsWordsSpoken = 0;
          window.__rpWordPauseState.pausedAtLimit = false;
        }
        window.updateDictationClipDurationDisplay(document.getElementById('stenoshala-dictation-audio'));
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
        if (statusBadge) {
          statusBadge.style.color = 'var(--text-muted)';
          statusBadge.innerHTML = `<i class="fa-solid fa-stop"></i> Stopped`;
        }
        return;
      }

      if (action === 'pause') {
        window.__rpAudioPlaybackToken = (window.__rpAudioPlaybackToken || 0) + 1;
        cancelPreAudioStartAutoBeep();
        stopWordPauseYouTubeTimer();
        window.__rpYtDictationPlaying = false;
        if (dictAudio) {
          dictAudio.dataset.rpUserPaused = 'true';
          try { dictAudio.pause(); } catch (_p) {}
        }
        if (ytIframe) {
          try { sendYouTubeAudioCommand('pauseVideo'); } catch (_y) {}
        }
        if ('speechSynthesis' in window && window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          try { window.speechSynthesis.pause(); } catch (_sp) {}
        }
        if (window.__rpTtsQueueState && window.__rpTtsQueueState.active) {
          window.__rpTtsQueueState.paused = true;
        }
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
        _saveActiveAudioSessionState();
        if (statusBadge) {
          statusBadge.style.color = '#d97706';
          statusBadge.innerHTML = `<i class="fa-solid fa-pause"></i> Paused`;
        }
        return;
      }

      const skipAutoBeep = Boolean(options && options.skipAutoBeep);
      const fromWordEngine = Boolean(options && options.fromWordEngine);

      // Strict anti-mixing guard: if Play is clicked while already playing or counting down, never start a second stream!
      if (action === 'play' && !skipAutoBeep) {
        if (window.__rpPreBeepInProgress) {
          if (typeof showToast === 'function') showToast('⏳ 5-Second countdown is already running...');
          return;
        }
        const html5Playing = Boolean(dictAudio && !dictAudio.paused && !dictAudio.ended);
        const ttsPlaying = Boolean(
          (window.__rpTtsQueueState && window.__rpTtsQueueState.active && !window.__rpTtsQueueState.paused) ||
          ('speechSynthesis' in window && window.speechSynthesis.speaking && !window.speechSynthesis.paused)
        );
        const ytPlaying = Boolean(ytIframe && window.__rpYtDictationPlaying);
        if (html5Playing || ttsPlaying || ytPlaying) {
          if (statusBadge) {
            statusBadge.style.color = '#16a34a';
            statusBadge.innerHTML = `<i class="fa-solid fa-volume-high"></i> Playing (${currentDictationWpm || 80} WPM)`;
          }
          return;
        }
      }

      const myPlayToken = (window.__rpAudioPlaybackToken = (window.__rpAudioPlaybackToken || 0) + 1);

      // Reset pausedAtLimit when audio has no passage text and user presses Play/Replay manually
      if ((action === 'play' || action === 'replay') && !fromWordEngine && window.__rpWordPauseState && window.__rpWordPauseState.pausedAtLimit) {
        const wCheck = _getWordControlBounds();
        if (wCheck.total === 0) {
          window.__rpWordPauseState.pausedAtLimit = false;
          window.__rpWordPauseState.wordsElapsed = 0;
        }
      }

      // Unified Word Range / Auto-Pause integration:
      // Route BOTH Play and Replay cleanly through playDictationWordRange when a word range is active (never start at 00:00!)
      if ((action === 'play' || action === 'replay') && !fromWordEngine && window.__rpWordPauseState) {
        const wBounds = _getWordControlBounds();
        const isLiveMidResumeAttempt = Boolean(window.activeScheduledLiveTestObj && action === 'play' && window.__rpLiveDictationStartedOnce && !window.__rpWordPauseState.pausedAtLimit);
        if (!isLiveMidResumeAttempt && wBounds.total > 0 && (window.__rpWordPauseState.pausedAtLimit || wBounds.hasRangeRestriction)) {
          const isSameRangeBound = Boolean(
            window.__rpWordPauseState.startAtSec !== null &&
            isFinite(window.__rpWordPauseState.startAtSec) &&
            Number(window.__rpWordPauseState.fromWord || 1) === wBounds.fromW &&
            Number(window.__rpWordPauseState.toWord || wBounds.total) === wBounds.toW
          );
          const curTrackIdxNow = Number(window.activeDictationTrackIndex || 0);
          const wpSt = window.__rpWordPauseState;
          const stStartIdx = (wpSt.startTrackIdx !== undefined && wpSt.startTrackIdx !== null) ? Number(wpSt.startTrackIdx) : 0;
          const stStopIdx = (wpSt.stopTrackIdx !== undefined && wpSt.stopTrackIdx !== null) ? Number(wpSt.stopTrackIdx) : stStartIdx;
          const isWithinActiveTracks = curTrackIdxNow >= stStartIdx && curTrackIdxNow <= stStopIdx;
          const pastTrackMin = curTrackIdxNow > stStartIdx || (dictAudio && dictAudio.currentTime > (wpSt.startAtSec || 0) + 0.5);
          const beforeTrackMax = wpSt.stopAtSec !== null && (curTrackIdxNow < stStopIdx || (dictAudio && dictAudio.currentTime < wpSt.stopAtSec - 0.5));
          const isHtml5MidResume = Boolean(
            action === 'play' &&
            isSameRangeBound &&
            !wpSt.pausedAtLimit &&
            dictAudio &&
            dictAudio.paused &&
            isWithinActiveTracks &&
            pastTrackMin &&
            beforeTrackMax
          );
          const isTtsMidResume = Boolean(
            action === 'play' &&
            isSameRangeBound &&
            !wpSt.pausedAtLimit &&
            (voiceMode === 'human' || voiceMode === 'computer' || (dictAudio && dictAudio.dataset.useTtsFallback === 'true')) &&
            window.__rpTtsQueueState &&
            window.__rpTtsQueueState.active &&
            window.__rpTtsQueueState.paused
          );
          const isYtMidResume = Boolean(
            action === 'play' &&
            isSameRangeBound &&
            !wpSt.pausedAtLimit &&
            ytIframe &&
            !window.__rpYtDictationPlaying &&
            window.__rpDictationVirtualProgress &&
            (window.__rpDictationVirtualProgress.elapsedSec || 0) > 0.5
          );
          if (isTtsMidResume) {
            window.__rpTtsQueueState.paused = false;
            try { window.speechSynthesis.resume(); } catch (_tr) {}
            if (typeof window._resumeChunkedTtsNextIfIdle === 'function') window._resumeChunkedTtsNextIfIdle();
            window.ensureDictationProgressTicker();
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
            return;
          }
          if (!isHtml5MidResume && !isYtMidResume) {
            // Keep the user's selected word range locked on both Play and Replay — never auto-advance!
            const shouldAdvance = false;
            if (dictAudio && dictAudio.readyState === 0 && (dictAudio.src || dictAudio.querySelector('source'))) {
              try { dictAudio.load(); } catch (_loadErr) {}
            }
            if (!skipAutoBeep) {
              stopOtherDictationSources('none');
              playPreAudioStartAutoBeep(() => {
                if (myPlayToken !== window.__rpAudioPlaybackToken) return;
                if (window.activeScheduledLiveTestObj) window.__rpLiveDictationStartedOnce = true;
                window.playDictationWordRange(shouldAdvance);
              });
              return;
            }
            if (window.activeScheduledLiveTestObj) window.__rpLiveDictationStartedOnce = true;
            window.playDictationWordRange(shouldAdvance);
            return;
          }
        }
      }

      if (window.activeScheduledLiveTestObj && action === 'play') {
        window.__rpLiveDictationStartedOnce = true;
        if (typeof window.syncTranscribeNowButtonState === 'function') window.syncTranscribeNowButtonState();
      }

      // If Human or Computer Voice (TTS) is selected in the unified Voice Source selector, route directly to TTS
      if (voiceMode === 'human' || voiceMode === 'computer') {
        if (action === 'play' && (('speechSynthesis' in window && window.speechSynthesis.paused) || (window.__rpTtsQueueState && window.__rpTtsQueueState.active && window.__rpTtsQueueState.paused))) {
          if (window.__rpTtsQueueState) window.__rpTtsQueueState.paused = false;
          try { window.speechSynthesis.resume(); } catch (_sr) {}
          if (typeof window._resumeChunkedTtsNextIfIdle === 'function') window._resumeChunkedTtsNextIfIdle();
          window.ensureDictationProgressTicker();
          if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
          if (statusBadge) {
            statusBadge.style.color = '#16a34a';
            statusBadge.innerHTML = `<i class="fa-solid fa-volume-high"></i> Speaking (${currentDictationWpm || 80} WPM)`;
          }
          return;
        }
        if (action === 'replay' && window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.elapsedSec = 0;
        }
        if (!skipAutoBeep) {
          stopOtherDictationSources('none');
          playPreAudioStartAutoBeep(() => {
            if (myPlayToken !== window.__rpAudioPlaybackToken) return;
            playOrVerifyStenoshalaDictationAudio(action, { skipAutoBeep: true });
          });
          return;
        }
        if (window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.elapsedSec = 0;
          window.__rpDictationVirtualProgress.lastTickMs = Date.now();
        }
        window.ensureDictationProgressTicker();
        startTtsDictationSpeech({ forceSpeechSynthesis: true, skipAutoBeep: true });
        return;
      }

      if (!skipAutoBeep && (action === 'play' || action === 'replay')) {
        if (action === 'replay') {
          stopOtherDictationSources('none');
          if (dictAudio) delete dictAudio.dataset.rpSessionStarted;
        }
        playPreAudioStartAutoBeep(() => {
          if (myPlayToken !== window.__rpAudioPlaybackToken) return;
          playOrVerifyStenoshalaDictationAudio(action, { skipAutoBeep: true });
        });
        return;
      }

      window.ensureDictationProgressTicker();

      if (action === 'replay') {
        const wReplayBounds = _getWordControlBounds();
        if (wReplayBounds && wReplayBounds.total > 0 && wReplayBounds.hasRangeRestriction && !fromWordEngine && typeof window.playDictationWordRange === 'function') {
          window.playDictationWordRange(false);
          return;
        }
        if (dictAudio) {
          delete dictAudio.dataset.rpSessionStarted;
          delete dictAudio.dataset.pendingWordRangeSeekSec;
          dictAudio.dataset.rpUserPaused = 'false';
        }
        if (Array.isArray(window.activeDictationTrackQueue) && window.activeDictationTrackQueue.length > 1 && Number(window.activeDictationTrackIndex || 0) > 0 && typeof window.switchDictationMergedTrack === 'function') {
          if (window.__rpWordPauseState) {
            window.__rpWordPauseState.wordsElapsed = 0;
            window.__rpWordPauseState.ttsWordsSpoken = 0;
            window.__rpWordPauseState.pausedAtLimit = false;
          }
          if (window.__rpDictationVirtualProgress) {
            window.__rpDictationVirtualProgress.elapsedSec = 0;
            window.__rpDictationVirtualProgress.ytCurrentSec = 0;
            window.__rpDictationVirtualProgress.lastTickMs = Date.now();
          }
          window.switchDictationMergedTrack(0, true);
          return;
        }
        if (window.__rpWordPauseState) {
          window.__rpWordPauseState.wordsElapsed = 0;
          window.__rpWordPauseState.ttsWordsSpoken = 0;
          window.__rpWordPauseState.pausedAtLimit = false;
        }
        if (window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.elapsedSec = 0;
          window.__rpDictationVirtualProgress.ytCurrentSec = 0;
          window.__rpDictationVirtualProgress.lastTickMs = Date.now();
        }
        if (ytIframe) {
          stopOtherDictationSources('youtube');
          const vidId = ytIframe.getAttribute('data-yt-id') || '';
          const activeTrYt = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue[window.activeDictationTrackIndex || 0] : null;
          const ytStartSec = (activeTrYt && activeTrYt.startSec > 0) ? Number(activeTrYt.startSec) : (Number(window.__rpOriginalDictationClip?.startSec || 0) || 0);
          const ytReplayRate = Math.max(0.25, Math.min(2.0, _getAuthoritativeDictationPlaybackRate()));
          window.__rpYtAdvancingTrack = null;
          if (vidId) {
            if (ytStartSec > 0) {
              sendYouTubeAudioCommand('seekTo', [ytStartSec, true]);
              sendYouTubeAudioCommand('playVideo');
            } else {
              restartYouTubeAudio(vidId, 0);
            }
            sendYouTubeAudioCommand('setPlaybackQuality', ['tiny']);
            [60, 300, 850, 1500].forEach((ms) => {
              setTimeout(() => sendYouTubeAudioCommand('setPlaybackRate', [ytReplayRate]), ms);
            });
            try { if (ytIframe.contentWindow) ytIframe.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*'); } catch (_e) {}
            window.__rpYtDictationPlaying = true;
            startWordPauseYouTubeTimer();
          }
          if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
          if (statusBadge) {
            statusBadge.style.color = '#16a34a';
            statusBadge.innerHTML = `<i class="fa-solid fa-bolt"></i> Audio Replaying (${currentDictationWpm || 80} WPM)`;
          }
          return;
        }
        if (dictAudio && (dictAudio.getAttribute('src') || dictAudio.querySelector('source')) && dictAudio.dataset.useTtsFallback !== 'true') {
          stopOtherDictationSources('html5');
          bindWordPauseToHtml5Audio(dictAudio);
          _reapplyAuthoritativeDictationSpeed('replay');
          const rangeStartSec = (window.__rpWordPauseState && isFinite(window.__rpWordPauseState.startAtSec) && window.__rpWordPauseState.startAtSec > 0)
            ? window.__rpWordPauseState.startAtSec
            : (Number(dictAudio.dataset.clipStartSec || 0) || 0);
          if (rangeStartSec > 0.2 && (dictAudio.readyState === 0 || dictAudio.currentTime < rangeStartSec - 0.25)) {
            dictAudio.dataset.rpPrevMuted = dictAudio.muted ? 'true' : 'false';
            dictAudio.muted = true;
            dictAudio.dataset.rpClipSeekMuted = 'true';
          }
          try { if (dictAudio.readyState >= 1) dictAudio.currentTime = rangeStartSec; } catch (_rsErr) {}
          dictAudio.dataset.skipNextAutoBeep = 'true';
          dictAudio.play().then(() => {
            if (myPlayToken !== window.__rpAudioPlaybackToken) {
              try { dictAudio.pause(); } catch (_p) {}
              return;
            }
            _reapplyAuthoritativeDictationSpeed('replay_started');
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
            if (statusBadge) {
              statusBadge.style.color = '#16a34a';
              statusBadge.innerHTML = `<i class="fa-solid fa-volume-high"></i> Playing (${currentDictationWpm || 80} WPM)`;
            }
          }).catch((err) => {
            if (myPlayToken !== window.__rpAudioPlaybackToken) return;
            if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
            startTtsDictationSpeech({ forceSpeechSynthesis: true, skipAutoBeep: true });
          });
          return;
        }
        startTtsDictationSpeech({ forceSpeechSynthesis: true, skipAutoBeep: true });
        return;
      }

      if (ytIframe) {
        stopOtherDictationSources('youtube');
        const activeTrYt = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue[window.activeDictationTrackIndex || 0] : null;
        const ytStartSec = (activeTrYt && activeTrYt.startSec > 0) ? Number(activeTrYt.startSec) : (Number(window.__rpOriginalDictationClip?.startSec || 0) || 0);
        const ytPlayRate = Math.max(0.25, Math.min(2.0, _getAuthoritativeDictationPlaybackRate()));
        window.__rpYtAdvancingTrack = null;
        if (ytStartSec > 0 && (!window.__rpDictationVirtualProgress || (window.__rpDictationVirtualProgress.elapsedSec || 0) < 0.2)) {
          sendYouTubeAudioCommand('seekTo', [ytStartSec, true]);
        }
        sendYouTubeAudioCommand('setPlaybackQuality', ['tiny']);
        sendYouTubeAudioCommand('playVideo');
        [80, 350, 900].forEach((ms) => {
          setTimeout(() => sendYouTubeAudioCommand('setPlaybackRate', [ytPlayRate]), ms);
        });
        try { if (ytIframe.contentWindow) ytIframe.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*'); } catch (_e) {}
        if (window.__rpDictationVirtualProgress) {
          window.__rpDictationVirtualProgress.lastTickMs = Date.now();
        }
        window.__rpYtDictationPlaying = true;
        startWordPauseYouTubeTimer();
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
        if (statusBadge) {
          statusBadge.style.color = '#16a34a';
          statusBadge.innerHTML = `<i class="fa-brands fa-youtube"></i> Audio Playing (${currentDictationWpm || 80} WPM)`;
        }
        return;
      }

      if (dictAudio && dictAudio.dataset.useTtsFallback !== 'true') {
        const srcEl = dictAudio.querySelector('source');
        const srcUrl = (srcEl ? srcEl.getAttribute('src') : dictAudio.getAttribute('src')) || '';
        const isPlayableUrl = /^https?:\/\//i.test(srcUrl) || srcUrl.startsWith('data:audio') || srcUrl.startsWith('blob:') || srcUrl.startsWith('/');
        if (isPlayableUrl) {
          stopOtherDictationSources('html5');
          bindWordPauseToHtml5Audio(dictAudio);
          const effClipStart = (window.__rpWordPauseState && isFinite(window.__rpWordPauseState.startAtSec) && window.__rpWordPauseState.startAtSec > 0)
            ? Number(window.__rpWordPauseState.startAtSec)
            : (Number(dictAudio.dataset.clipStartSec || 0) || 0);
          if (effClipStart > 0.2 && (dictAudio.readyState === 0 || dictAudio.currentTime < effClipStart - 0.25)) {
            dictAudio.dataset.rpPrevMuted = dictAudio.muted ? 'true' : 'false';
            dictAudio.muted = true;
            dictAudio.dataset.rpClipSeekMuted = 'true';
            try {
              if (dictAudio.readyState >= 1) dictAudio.currentTime = effClipStart;
              else dictAudio.load();
            } catch (_sk) {}
          }
          try {
            if (dictAudio.videoTracks && dictAudio.videoTracks.length > 0) {
              for (let vt = 0; vt < dictAudio.videoTracks.length; vt++) {
                dictAudio.videoTracks[vt].selected = false;
              }
            }
          } catch (e) {}
          dictAudio.dataset.rpUserPaused = 'false';
          dictAudio.dataset.rpSessionStarted = 'true';
          dictAudio.dataset.skipNextAutoBeep = 'true';
          dictAudio.play().then(() => {
            if (myPlayToken !== window.__rpAudioPlaybackToken) {
              try { dictAudio.pause(); } catch (_p) {}
              return;
            }
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
            if (statusBadge) {
              statusBadge.style.color = '#16a34a';
              const isVidConverted = dictAudio.dataset.videoConvertedToAudio === 'true';
              statusBadge.innerHTML = isVidConverted
                ? `<i class="fa-solid fa-compress"></i> Video Auto-Converted to Low-Bitrate Audio (0fps • ~48kbps • ${currentDictationWpm || 80} WPM)`
                : `<i class="fa-solid fa-circle-check"></i> Voice Audio Stream Playing (${currentDictationWpm || 80} WPM)`;
            }
          }).catch((err) => {
            if (myPlayToken !== window.__rpAudioPlaybackToken) return;
            if (err && err.name === 'AbortError') return;
            if (err && err.name === 'NotAllowedError') {
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
              showToast('⚠️ Click Play once to allow browser audio playback.');
              return;
            }
            dictAudio.dataset.useTtsFallback = 'true';
            if (statusBadge) {
              statusBadge.style.color = '#2563eb';
              statusBadge.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> Master Passage Voice Dictation Active (${currentDictationWpm || 80} WPM)`;
            }
            startTtsDictationSpeech({ forceSpeechSynthesis: true, skipAutoBeep: true });
          });
          return;
        }
      }

      if ('speechSynthesis' in window && (window.speechSynthesis.paused || (window.__rpTtsQueueState && window.__rpTtsQueueState.active && window.__rpTtsQueueState.paused))) {
        stopOtherDictationSources('tts');
        if (window.__rpWordPauseState) {
          window.__rpWordPauseState.pausedAtLimit = false;
        }
        if (window.__rpTtsQueueState) window.__rpTtsQueueState.paused = false;
        try { window.speechSynthesis.resume(); } catch (_sr) {}
        if (typeof window._resumeChunkedTtsNextIfIdle === 'function') window._resumeChunkedTtsNextIfIdle();
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
        if (statusBadge) {
          statusBadge.style.color = '#16a34a';
          statusBadge.innerHTML = `<i class="fa-solid fa-volume-high"></i> Voice Dictation Resumed (${currentDictationWpm || 80} WPM)`;
        }
        return;
      }

      if (statusBadge) {
        statusBadge.style.color = '#2563eb';
        statusBadge.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> Master Passage Voice Dictation Active (${currentDictationWpm || 80} WPM)`;
      }
      startTtsDictationSpeech({ forceSpeechSynthesis: true, skipAutoBeep: true });
    }

// Auto-beep before native <audio id="stenoshala-dictation-audio"> play when triggered directly from browser controls
if (!window.__stenoshalaNativeAudioAutoBeepBound) {
      window.__stenoshalaNativeAudioAutoBeepBound = true;
      document.addEventListener('play', (ev) => {
        const target = ev && ev.target;
        if (!target || target.id !== 'stenoshala-dictation-audio') return;
        if (window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce) {
          try { target.pause(); } catch (_lpErr) {}
          if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
          return;
        }
        if (window.activeScheduledLiveTestObj) {
          window.__rpLiveDictationStartedOnce = true;
        }
        stopOtherDictationSources('html5');
        bindWordPauseToHtml5Audio(target);
        if (target.dataset.skipNextAutoBeep === 'true' || target.dataset.rpSessionStarted === 'true' || (target.currentTime || 0) > 0.75) {
          delete target.dataset.skipNextAutoBeep;
          target.dataset.rpSessionStarted = 'true';
          return;
        }
        if (target.dataset.autoBeepInProgress === 'true' || window.__rpPreBeepInProgress) {
          try { target.pause(); } catch (e) {}
          return;
        }
        target.dataset.autoBeepInProgress = 'true';
        try { target.pause(); } catch (e) {}
        playPreAudioStartAutoBeep(() => {
          delete target.dataset.autoBeepInProgress;
          target.dataset.rpSessionStarted = 'true';
          target.dataset.skipNextAutoBeep = 'true';
          target.play().catch(() => {});
        });
      }, true);
    }

window.customUserDictationVoiceUrl = '';

export async function tryLoadDriveAudioIntoElement(rawUrl, audioElementId, opts = {}) {
      const clean = String(rawUrl || '').trim();
      const match = clean.match(/\/d\/([a-zA-Z0-9_-]+)/) || clean.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      if (!match || !match[1]) return false;
      const fileId = match[1];
      const forceOnError = Boolean(opts && opts.forceReplaceOnError);
      window.__rpDriveFallbackCache = window.__rpDriveFallbackCache || {};
      try {
        let dataUrl = window.__rpDriveFallbackCache[clean] || window.__rpDriveFallbackCache[fileId] || '';
        if (!dataUrl) {
          const res = await apiCall('getDriveFileBase64', { fileId }, true);
          if (res && res.success && res.dataUrl) {
            dataUrl = res.dataUrl;
            window.__rpDriveFallbackCache[clean] = dataUrl;
            window.__rpDriveFallbackCache[fileId] = dataUrl;
          }
        }
        if (dataUrl) {
          const audioEl = document.getElementById(audioElementId);
          if (audioEl) {
            // Never reload or interrupt an already-playing / buffered stream unless explicitly recovering from error!
            const alreadyActive = (!audioEl.paused && !audioEl.ended) || audioEl.readyState >= 2 || (audioEl.currentTime || 0) > 0.25 || audioEl.dataset.rpSessionStarted === 'true';
            if (!forceOnError && alreadyActive) {
              return true;
            }
            const wasPlaying = (!audioEl.paused && !audioEl.ended)
              || audioEl.dataset.rpAutoPlayWhenReady === 'true'
              || (audioEl.dataset.rpSessionStarted === 'true' && audioEl.dataset.rpUserPaused !== 'true');
            delete audioEl.dataset.rpAutoPlayWhenReady;
            const prevTime = audioEl.currentTime || 0;
            audioEl.src = dataUrl;
            delete audioEl.dataset.useTtsFallback;
            const restoreSeek = () => {
              const curIdxNow = Number(window.activeDictationTrackIndex || 0);
              if (audioElementId === 'stenoshala-dictation-audio' && isFinite(audioEl.duration) && audioEl.duration > 0.5) {
                if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
                window.__rpMergedTrackRawDurations[curIdxNow] = audioEl.duration;
              }
              const st = window.__rpWordPauseState;
              const total = typeof _getActiveMasterWordsList === 'function' ? _getActiveMasterWordsList().length : 0;
              const clipStart = Number(audioEl.dataset.clipStartSec || (window.__rpOriginalDictationClip && window.__rpOriginalDictationClip.startSec) || 0) || 0;
              let targetSec = Math.max(prevTime, clipStart);
              if (audioElementId === 'stenoshala-dictation-audio' && st && total > 0 && (st.fromWord > 1 || (st.toWord > 0 && st.toWord < total))) {
                const win = _computeWordRangeAudioWindow(audioEl, st.fromWord, st.toWord || total, total);
                if (win) {
                  st.startTrackIdx = win.startTrackIdx;
                  st.startRelSec = win.startRelSec;
                  st.startAtSec = win.startAbsSec;
                  st.stopTrackIdx = win.stopTrackIdx;
                  st.stopRelSec = win.stopRelSec;
                  st.stopAtSec = win.stopAbsSec;
                  st.unifiedStartSec = win.unifiedStartSec;
                  st.unifiedStopSec = win.unifiedStopSec;
                  st.totalUnifiedSec = win.totalUnifiedSec;
                  if (curIdxNow === win.startTrackIdx) {
                    const maxOnStart = curIdxNow === win.stopTrackIdx ? win.stopAbsSec - 0.2 : ((win.segments[curIdxNow] && win.segments[curIdxNow].rawEndSec) || Infinity);
                    targetSec = Math.max(win.startAbsSec, Math.min(maxOnStart, targetSec >= win.startAbsSec ? targetSec : win.startAbsSec));
                  }
                }
              }
              if (targetSec > 0.1) {
                try { audioEl.currentTime = targetSec; } catch (_se) {}
              }
              if (typeof window.updateDictationClipDurationDisplay === 'function') {
                window.updateDictationClipDurationDisplay(audioEl);
              }
              if (wasPlaying) {
                audioEl.dataset.skipNextAutoBeep = 'true';
                audioEl.play().catch(() => {});
              }
            };
            audioEl.addEventListener('loadedmetadata', restoreSeek, { once: true });
            audioEl.load();
            return true;
          }
        }
      } catch (e) {}
      return false;
    }

export function classifyAndConvertVoiceMediaUrl(rawInputUrl) {
      const clean = String(rawInputUrl || '').trim();
      if (!clean || clean === '-' || (!/^https?:\/\//i.test(clean) && !clean.startsWith('data:') && !clean.startsWith('blob:'))) {
        return { isValidMedia: false, isVideoConverted: false, isYouTube: false, isDrive: false, driveId: '', ytVideoId: '', streamUrl: '', label: 'Smart Voice Dictation Engine' };
      }

      const isYouTube = clean.includes('youtube.com') || clean.includes('youtu.be');
      if (isYouTube) {
        const ytId = extractYouTubeVideoId(clean);
        return {
          isValidMedia: Boolean(ytId),
          isVideoConverted: true,
          isYouTube: true,
          isDrive: false,
          driveId: '',
          ytVideoId: ytId,
          streamUrl: ytId ? `https://www.youtube.com/embed/${ytId}?autoplay=0&enablejsapi=1&vq=tiny&playsinline=1&controls=0&rel=0&origin=${encodeURIComponent(window.location.origin)}` : '',
          label: 'Audio'
        };
      }

      const isVideoExt = /\.(mp4|webm|mkv|mov|avi|m3u8|ogv|m4v|3gp|flv|ts)(\?.*)?$/i.test(clean) || /\/video\//i.test(clean);
      let finalUrl = getUniversalUrl(clean, 'audio');
      let isDrive = false;
      let driveId = '';
      let cloudProviderLabel = 'Audio';

      if (isGoogleDriveOrDocsUrl(clean)) {
        const extractedId = extractGoogleDriveFileId(clean);
        if (extractedId) {
          isDrive = true;
          driveId = extractedId;
          finalUrl = buildProtectedMediaProxyUrl(clean, 'audio');
          cloudProviderLabel = 'Audio';
        }
      } else if (clean.includes('github.com') || clean.includes('raw.githubusercontent.com')) {
        finalUrl = buildProtectedMediaProxyUrl(clean, 'audio');
        cloudProviderLabel = 'Audio';
      } else if (clean.includes('supabase.co') || clean.includes('supabase.in')) {
        finalUrl = buildProtectedMediaProxyUrl(clean, 'audio');
        cloudProviderLabel = 'Audio';
      } else if (clean.startsWith('blob:') || clean.startsWith('data:')) {
        finalUrl = clean;
        cloudProviderLabel = 'Recorded Audio';
      } else if (/^https?:\/\//i.test(clean)) {
        finalUrl = buildProtectedMediaProxyUrl(clean, 'audio');
      }

      return {
        isValidMedia: true,
        isVideoConverted: isVideoExt,
        isYouTube: false,
        isDrive: isDrive,
        driveId: driveId,
        ytVideoId: '',
        streamUrl: finalUrl,
        label: cloudProviderLabel
      };
    }

export let __activeReadingPhaseInterval = null;

export let __pendingReadingUnlockCallback = null;

window.toggleActiveTestToolsBar = function(forceShow) {
      const statusBar = document.getElementById('live-typing-status-bar');
      const toggleBtn = document.getElementById('test-tools-drawer-toggle-btn');
      if (!statusBar) return;
      const isHidden = statusBar.style.display === 'none' || !statusBar.style.display;
      const showNext = typeof forceShow === 'boolean' ? forceShow : isHidden;
      statusBar.style.display = showNext ? 'flex' : 'none';
      if (toggleBtn) {
        toggleBtn.innerHTML = showNext
          ? '<i class="fa-solid fa-chevron-up"></i> <span>Hide Tools</span>'
          : '<i class="fa-solid fa-sliders"></i> <span>Tools</span>';
        toggleBtn.classList.toggle('btn-primary', showNext);
        toggleBtn.classList.toggle('btn-secondary', !showNext);
      }
    };

export function configureActiveTestModalChrome(mode) {
      // mode: 'dictation_room' | 'audio_transcription' | 'pitman_transcription' | 'typing_exam' | 'learning_exercise'
      const isDictationRoom = mode === 'dictation_room';
      const isSplitTypingMode = mode === 'typing_exam' || mode === 'learning_exercise';
      const isPitmanMode = mode === 'pitman_transcription';
      const isCompactStartMode = mode === 'audio_transcription' || isPitmanMode || isSplitTypingMode;
      const isLiveLocked = Boolean(window.activeScheduledLiveTestObj);
      window._rpTypingScrollbarOnlyActive = isSplitTypingMode;

      const mainBody = document.getElementById('test-main-body-container');
      if (mainBody) {
        mainBody.classList.toggle('rp-typing-exam-body', isSplitTypingMode);
        mainBody.classList.toggle('rp-pitman-exam-body', isPitmanMode);
      }
      const zoomWrap = document.getElementById('test-header-font-zoom-wrap');
      const exitBtn = document.getElementById('test-header-exit-btn');
      const footerPauseBtn = document.getElementById('test-pause-btn');
      const timerWrap = document.getElementById('test-timer-pill-wrap');
      const liveHeaderWrap = document.getElementById('test-header-live-progress');
      const inlineWords = document.getElementById('test-header-inline-words');
      const inlineWpm = document.getElementById('test-header-inline-wpm');
      const inlineWpmSep = document.getElementById('test-header-inline-wpm-sep');
      const toolsToggleBtn = document.getElementById('test-tools-drawer-toggle-btn');
      const headerFsBtn = document.getElementById('test-header-fullscreen-btn');
      const statusBar = document.getElementById('live-typing-status-bar');
      const footerBar = document.getElementById('active-test-footer-bar');
      const hallSoundStatusWrap = document.getElementById('live-status-hall-sound-wrap');
      const hallOptionsWrap = document.getElementById('status-bar-hall-options-wrap');
      const hallChk = document.getElementById('status-bar-hall-sound-chk');
      const readingBanner = document.getElementById('mandatory-reading-phase-banner');
      const hardWordsDrawer = document.getElementById('modal-hard-words-glossary-box');
      const legacyComfortBar = document.getElementById('rp-mobile-test-comfort-bar');
      if (legacyComfortBar) legacyComfortBar.remove();
      document.body.classList.remove('mobile-exam-focus-mode');
      if (hardWordsDrawer) {
        hardWordsDrawer.classList.add('hidden');
        hardWordsDrawer.style.display = 'none';
      }

      const layoutToggleBtn = document.getElementById('test-split-layout-toggle-btn');
      const splitRatioWrap = document.getElementById('test-split-ratio-wrap');
      const availWrap = document.getElementById('live-stat-available-wrap');
      const allowSplitControls = isSplitTypingMode || isPitmanMode;

      if (typeof window.pushActiveExamHistoryGuard === 'function') {
        window.pushActiveExamHistoryGuard();
      }

      if (isDictationRoom) {
        // Step 1 Dictation Room: clean header with title + direct Fullscreen button + Exit button (no Tools button/drawer)
        document.body.classList.remove('reading-time-fullscreen-lock');
        if (zoomWrap) zoomWrap.style.display = 'none';
        if (timerWrap) timerWrap.style.display = 'none';
        if (liveHeaderWrap) liveHeaderWrap.style.display = 'none';
        if (inlineWords) inlineWords.style.display = 'none';
        if (toolsToggleBtn) toolsToggleBtn.style.display = 'none';
        if (headerFsBtn) headerFsBtn.style.display = 'inline-flex';
        if (layoutToggleBtn) layoutToggleBtn.style.display = 'none';
        if (splitRatioWrap) splitRatioWrap.style.display = 'none';
        if (availWrap) availWrap.style.display = 'none';
        const wordsStatWrap = document.getElementById('live-stat-words-wrap');
        const strokesStatWrap = document.getElementById('live-stat-strokes-wrap');
        const bsStatWrap = document.getElementById('live-stat-bs-wrap');
        if (wordsStatWrap) wordsStatWrap.style.display = 'none';
        if (strokesStatWrap) strokesStatWrap.style.display = 'none';
        if (bsStatWrap) bsStatWrap.style.display = 'none';
        if (typeof window.toggleActiveTestToolsBar === 'function') {
          window.toggleActiveTestToolsBar(false);
        } else if (statusBar) {
          statusBar.style.display = 'none';
        }
        if (footerBar) footerBar.style.display = 'none';
        if (readingBanner) {
          readingBanner.classList.add('hidden');
          readingBanner.classList.remove('reading-fullscreen-active');
          readingBanner.style.display = 'none';
        }
        if (exitBtn) exitBtn.style.display = 'inline-flex';
      } else {
        // Active Transcription / Pitman / Typing / Learning Test Started:
        const rulesNow = window.currentExamRules || {};
        const allowLiveWpm = !(rulesNow.showLiveWpm === false || rulesNow.hideLiveWpm === true || rulesNow.liveWpmMode === 'off' || isLiveLocked);
        if (zoomWrap) zoomWrap.style.display = (isDictationRoom || isSplitTypingMode) ? 'none' : 'inline-flex';
        if (exitBtn) exitBtn.style.display = 'none';
        if (headerFsBtn) headerFsBtn.style.display = 'inline-flex';
        if (footerPauseBtn) {
          footerPauseBtn.innerHTML = portalState.isTestPaused
            ? '<i class="fa-solid fa-play"></i> Resume'
            : '<i class="fa-solid fa-pause"></i> Pause';
        }
        const wordsStatWrap = document.getElementById('live-stat-words-wrap');
        const strokesStatWrap = document.getElementById('live-stat-strokes-wrap');
        const wpmStatWrap = document.getElementById('live-stat-wpm-wrap');
        const bsStatWrap = document.getElementById('live-stat-bs-wrap');
        if (availWrap) availWrap.style.display = 'inline-flex';
        if (wordsStatWrap) wordsStatWrap.style.display = 'inline';
        if (strokesStatWrap) strokesStatWrap.style.display = 'inline';
        if (wpmStatWrap) wpmStatWrap.style.display = allowLiveWpm ? 'inline' : 'none';
        if (bsStatWrap) bsStatWrap.style.display = 'inline';
        if (timerWrap) timerWrap.style.display = 'inline-flex';
        if (liveHeaderWrap) liveHeaderWrap.style.display = 'inline-flex';
        if (inlineWords) inlineWords.style.display = 'inline';
        if (inlineWpm) inlineWpm.style.display = allowLiveWpm ? 'inline' : 'none';
        if (inlineWpmSep) inlineWpmSep.style.display = allowLiveWpm ? 'inline' : 'none';
        if (toolsToggleBtn) toolsToggleBtn.style.display = 'inline-flex';
        if (layoutToggleBtn) layoutToggleBtn.style.display = allowSplitControls ? 'inline-flex' : 'none';
        if (splitRatioWrap) splitRatioWrap.style.display = allowSplitControls ? 'inline-flex' : 'none';
        if (footerBar) footerBar.style.display = 'flex';
        if (typeof window.toggleActiveTestToolsBar === 'function') {
          window.toggleActiveTestToolsBar(false);
        } else if (statusBar) {
          statusBar.style.display = 'none';
        }
        if (hallSoundStatusWrap) {
          hallSoundStatusWrap.style.display = 'inline-flex';
        }
        if (hallChk) {
          hallChk.checked = Boolean(portalState.isExamHallSoundActive);
        }
        if (hallOptionsWrap) {
          hallOptionsWrap.style.display = portalState.isExamHallSoundActive ? 'inline-flex' : 'none';
        }
        const statusProfSel = document.getElementById('status-bar-hall-profile-select');
        if (statusProfSel) {
          statusProfSel.value = window.examHallNoiseProfile || 'full_mix';
        }
        const statusVolSel = document.getElementById('status-bar-hall-vol-select');
        if (statusVolSel) {
          const curPct = Number(window.examHallNoiseVolumePct || 45);
          statusVolSel.value = curPct <= 35 ? '30' : (curPct >= 80 ? '95' : '60');
        }
      }
      if (typeof window.setActiveExamSplitRatio === 'function') {
        window.setActiveExamSplitRatio(50);
      }
      if (typeof window.refreshActiveTestAvailableTotals === 'function') {
        window.refreshActiveTestAvailableTotals();
      }
    }

export function toggleExamHallSoundFromStatusBar(checked) {
      portalState.isExamHallSoundActive = Boolean(checked);
      document.querySelectorAll('.exam-hall-sound-chk').forEach(el => {
        el.checked = portalState.isExamHallSoundActive;
      });
      const hallOptionsWrap = document.getElementById('status-bar-hall-options-wrap');
      if (hallOptionsWrap) {
        hallOptionsWrap.style.display = portalState.isExamHallSoundActive ? 'inline-flex' : 'none';
      }
      if (portalState.isExamHallSoundActive) {
        if (typeof startExamHallSynth === 'function') {
          startExamHallSynth();
        } else if (!portalState.examHallAudioCtx) {
          try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) portalState.examHallAudioCtx = new AudioCtx();
          } catch (e) {}
        }
      } else {
        if (typeof stopExamHallSynth === 'function') {
          stopExamHallSynth();
        }
      }
      showToast(portalState.isExamHallSoundActive ? '🔊 Exam Hall Mechanical Key Sound: ON' : '🔇 Exam Hall Sound: OFF');
    }

export function triggerRuleReadingTimeBeforeTest(rules, onUnlockStartTimer) {
      if (__activeReadingPhaseInterval) {
        clearInterval(__activeReadingPhaseInterval);
        __activeReadingPhaseInterval = null;
      }
      const readingBanner = document.getElementById('mandatory-reading-phase-banner');
      const timerDisplay = document.getElementById('mandatory-reading-timer-display');
      const ruleLabel = document.getElementById('mandatory-reading-rule-label');
      const inputEl = document.getElementById('test-user-input');

      const readingMins = (rules && rules.readingTimeMinutes !== undefined && !isNaN(rules.readingTimeMinutes))
        ? Math.max(0, Number(rules.readingTimeMinutes))
        : 2;

      if (readingMins <= 0 || !readingBanner || !timerDisplay) {
        document.body.classList.remove('reading-time-fullscreen-lock');
        if (readingBanner) {
          readingBanner.classList.add('hidden');
          readingBanner.classList.remove('reading-fullscreen-active');
          readingBanner.style.display = 'none';
        }
        if (inputEl) {
          inputEl.disabled = false;
          inputEl.focus();
        }
        if (typeof onUnlockStartTimer === 'function') onUnlockStartTimer();
        return;
      }

      const totalSec = Math.max(1, Math.round(readingMins * 60));
      let remainingSec = totalSec;
      __pendingReadingUnlockCallback = onUnlockStartTimer;

      const headingEl = document.getElementById('mandatory-reading-exam-heading');
      const exerciseTitleEl = document.getElementById('mandatory-reading-exercise-title');
      const backBtnEl = document.getElementById('mandatory-reading-back-btn');
      const activeExTitle = String(window.currentActivePassageTitle || portalState.pendingAudioDictationItem?.Title || '').trim();
      if (exerciseTitleEl) {
        if (activeExTitle) {
          exerciseTitleEl.textContent = activeExTitle;
          exerciseTitleEl.style.display = 'inline-block';
        } else {
          exerciseTitleEl.style.display = 'none';
        }
      }
      if (backBtnEl) {
        const isPitmanReading = portalState.currentTestMaterialType === 'pitman';
        backBtnEl.innerHTML = isPitmanReading ? '&larr; Back to Pitman Book' : '&larr; Back to Dictation Room';
        backBtnEl.style.display = window.activeScheduledLiveTestObj ? 'none' : 'inline-flex';
      }
      const skipReadingBtn = document.getElementById('mandatory-reading-skip-btn');
      const liveStrictNote = document.getElementById('mandatory-reading-strict-note');
      const isStrictLiveReading = Boolean(
        window.activeScheduledLiveTestObj &&
        window.activeScheduledLiveTestObj.customOverrides?.allowSkipReadingTime !== true
      );
      if (skipReadingBtn) {
        skipReadingBtn.style.display = isStrictLiveReading ? 'none' : 'inline-flex';
        skipReadingBtn.disabled = isStrictLiveReading;
      }
      if (liveStrictNote) {
        liveStrictNote.style.display = isStrictLiveReading ? 'inline-flex' : 'none';
      }
      if (headingEl) {
        headingEl.innerText = `${rules.examDisplayName || 'Commission Skill Test'} — ${readingMins} Min Reading Time`;
      }
      if (ruleLabel) {
        ruleLabel.innerText = `${readingMins}-minute shorthand read-back phase for ${rules.examDisplayName || 'this evaluation rule'}. Review your shorthand outlines peacefully before the transcription timer begins.`;
      }

      // Lock entire screen so ONLY the animated Reading Time screen is visible
      document.body.classList.add('reading-time-fullscreen-lock');
      readingBanner.classList.remove('hidden');
      readingBanner.classList.add('reading-fullscreen-active');
      readingBanner.style.display = 'flex';

      if (inputEl) {
        inputEl.disabled = true;
      }

      const progressCircle = document.getElementById('mandatory-reading-progress-circle');
      const circumference = 578;
      const renderFmt = (sec) => {
        const s = Math.max(0, Math.floor(sec));
        return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
      };
      const syncRing = () => {
        if (timerDisplay) timerDisplay.textContent = renderFmt(remainingSec);
        if (progressCircle) {
          const pctElapsed = Math.min(1, Math.max(0, (totalSec - remainingSec) / totalSec));
          progressCircle.style.strokeDashoffset = String(Math.round(circumference * pctElapsed));
        }
      };
      syncRing();

      __activeReadingPhaseInterval = setInterval(() => {
        remainingSec--;
        syncRing();
        if (remainingSec <= 0) {
          skipMandatoryReadingPhaseAndUnlock();
        }
      }, 1000);
    }

export function openLearningStudioPracticeScreen() {
      const setupScreen = document.getElementById('learning-studio-screen-setup');
      const practiceScreen = document.getElementById('learning-studio-screen-practice');
      const customInp = document.getElementById('learning-custom-text-input');
      const normalizedCustom = customInp ? customInp.value.replace(/\s+/g, ' ').trim() : '';
      if (normalizedCustom) {
        if (window.currentLearningTargetText !== normalizedCustom) {
          portalState.learningStartTime = null;
          portalState.learningBackspaces = 0;
          if (portalState.learningTimerInterval) {
            clearInterval(portalState.learningTimerInterval);
            portalState.learningTimerInterval = null;
          }
          const userInp = document.getElementById('learning-user-input');
          if (userInp) userInp.value = '';
        }
        window.currentLearningTargetText = normalizedCustom;
      }
      if (!window.currentLearningTargetText || !window.currentLearningTargetText.trim()) {
        const select = document.getElementById('learning-drill-select');
        const preferred = (select && select.value) ? select.value : '';
        if (preferred) loadLearningLesson(preferred);
      }
      if (!window.currentLearningTargetText || !window.currentLearningTargetText.trim()) {
        showToast('⚠️ No touch-typing lesson selected yet. Paste your own practice text or choose a lesson first.');
        return;
      }
      if (typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }
      if (setupScreen) setupScreen.style.display = 'none';
      if (practiceScreen) {
        if (practiceScreen.parentElement && practiceScreen.parentElement !== document.body) {
          window.__rpLearningPracticeHome = {
            parent: practiceScreen.parentElement,
            nextSibling: practiceScreen.nextSibling
          };
          document.body.appendChild(practiceScreen);
        }
        practiceScreen.classList.add('rp-practice-fs-on');
        practiceScreen.style.display = 'flex';
        practiceScreen.scrollTop = 0;
      }
      document.body.classList.add('rp-learning-practice-active');
      if (typeof window.syncVisualViewportMetrics === 'function') {
        try { window.syncVisualViewportMetrics(); } catch (_vvErr) {}
      }
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('learning-practice');
      setTimeout(() => {
        if (document.body.classList.contains('rp-learning-practice-active') && typeof window.requestExamNativeFullscreen === 'function') {
          window.requestExamNativeFullscreen(true);
        }
      }, 80);
      if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard();
      if (typeof window.refreshLearningStudioAvailableTotals === 'function') window.refreshLearningStudioAvailableTotals();
      window.__lastLearningKeystrokeTs = 0;
      renderLearningKeyboard();
      updateLearningStudioCompleteRules();
      const focusLearningBox = () => {
        const inp = document.getElementById('learning-user-input');
        if (!inp || !document.body.classList.contains('rp-learning-practice-active')) return;
        try {
          inp.focus({ preventScroll: true });
        } catch (_fErr) {
          try { inp.focus(); } catch (_f2) {}
        }
      };
      focusLearningBox();
      setTimeout(() => {
        focusLearningBox();
        const splitEl = document.getElementById('learning-studio-workspace-split');
        if (splitEl && typeof splitEl.scrollIntoView === 'function') {
          try { splitEl.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch (_sErr) {}
        }
      }, 90);
      setTimeout(focusLearningBox, 240);
      setTimeout(focusLearningBox, 420);
    }

export function openLearningStudioSetupScreen() {
      const setupScreen = document.getElementById('learning-studio-screen-setup');
      const practiceScreen = document.getElementById('learning-studio-screen-practice');
      if (practiceScreen) {
        practiceScreen.classList.remove('rp-practice-fs-on');
        practiceScreen.style.display = 'none';
        const home = window.__rpLearningPracticeHome;
        if (home && home.parent && home.parent.isConnected && practiceScreen.parentElement !== home.parent) {
          if (home.nextSibling && home.nextSibling.parentElement === home.parent) {
            home.parent.insertBefore(practiceScreen, home.nextSibling);
          } else {
            home.parent.appendChild(practiceScreen);
          }
        }
      }
      document.body.classList.remove('rp-learning-practice-active');
      if (typeof exitImmersiveFullscreenLock === 'function') exitImmersiveFullscreenLock('learning-practice');
      if (typeof window.exitExamNativeFullscreen === 'function') window.exitExamNativeFullscreen();
      if (setupScreen) setupScreen.style.display = 'flex';
    }

export function applyCustomTextToLearningStudio() {
      const inp = document.getElementById('learning-custom-text-input');
      const raw = inp ? inp.value.replace(/\s+/g, ' ').trim() : '';
      if (!raw) {
        showToast('Paste or type some practice text first.');
        return;
      }
      window.currentLearningTargetText = raw;
      portalState.learningStartTime = null;
      portalState.learningBackspaces = 0;
      if (portalState.learningTimerInterval) { clearInterval(portalState.learningTimerInterval); portalState.learningTimerInterval = null; }
      const userInp = document.getElementById('learning-user-input');
      if (userInp) userInp.value = '';
      updateLearningDisplayAndKeyHighlight();
      showToast('✅ Custom practice text loaded! Click "Start Touch-Typing Practice Screen" to begin.');
    }

export async function submitLearningStudioPracticeResult() {
      return rpWithActionLock('learning_studio_submit', null, async () => {
      const target = window.currentLearningTargetText || '';
      const inputEl = document.getElementById('learning-user-input') || document.getElementById('learning-typing-input');
      const typed = inputEl ? inputEl.value : '';
      if (!typed || typed.trim().length === 0) {
        showToast('⚠️ Please type at least a few words before saving your practice result.');
        return;
      }
      if (portalState.learningTimerInterval) {
        clearInterval(portalState.learningTimerInterval);
        portalState.learningTimerInterval = null;
      }
      const stats = updateLearningDisplayAndKeyHighlight();
      const elapsedSec = portalState.learningStartTime ? Math.max(1, Math.round((Date.now() - portalState.learningStartTime) / 1000)) : 60;
      const elapsedMin = Math.max(elapsedSec / 60, 0.05);
      const wcRule = (document.getElementById('learning-studio-wordrule-select'))?.value || '5stroke';
      const wpmByStroke = Math.round((stats.typedLen / 5) / elapsedMin);
      const wpmBySpace = Math.round(stats.typedWords / elapsedMin);
      const netSpeed = wcRule === '1word' ? wpmBySpace : wpmByStroke;
      const grossSpeed = Math.max(netSpeed, wpmByStroke);
      const acc = stats.typedLen > 0 ? Number(((stats.correctChars / stats.typedLen) * 100).toFixed(2)) : 100;
      const wrongChars = Math.max(0, stats.typedLen - stats.correctChars);
      const wrongWords = Math.max(0, Math.ceil(wrongChars / 5));
      const drillSel = document.getElementById('learning-drill-select');
      const drillTitle = (drillSel && drillSel.options[drillSel.selectedIndex])
        ? drillSel.options[drillSel.selectedIndex].text.replace(/^[^A-Za-z0-9]+/, '').trim()
        : 'Touch-Typing Studio Drill';

      const nowObj = new Date();
      const dateStr = getLocalDateString();
      const mmUsed = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
      const ssUsed = String(elapsedSec % 60).padStart(2, '0');

      const payload = {
        userId: portalState.currentUser ? (portalState.currentUser.userId || portalState.currentUser.mobile || portalState.currentUser.email || 'STUDENT') : 'GUEST',
        userName: portalState.currentUser ? (portalState.currentUser.name || 'Student') : 'Guest Student',
        examName: 'Touch-Typing Studio Practice',
        passageTitle: drillTitle,
        timeDuration: `${mmUsed}m ${ssUsed}s`,
        typingDate: nowObj.toLocaleString(),
        timeTaken: `${mmUsed}m ${ssUsed}s`,
        errorRelaxed: '0%',
        penaltyWord: '1',
        date: dateStr,
        grossSpeed: grossSpeed,
        netSpeed: netSpeed,
        totalWord: stats.totalWords,
        totalCharacter: stats.targetLen,
        totalTypedCharacter: stats.typedLen,
        totalTypedWords: stats.typedWords,
        totalBackspace: portalState.learningBackspaces,
        accuracyPercentage: acc,
        errorPercentage: Number((100 - acc).toFixed(2)),
        marksObtained: acc,
        totalMarks: 100,
        wrongTyped: wrongWords,
        wordLeft: Math.max(0, stats.totalWords - stats.typedWords),
        extraTyped: 0,
        paraNotChanged: 0,
        punctuationError: 0,
        capitalError: 0,
        status: acc >= 85 ? 'Qualified' : 'Practiced',
        timeUsed: `${mmUsed}:${ssUsed}`,
        userTranscription: typed,
        referenceText: target,
        timestamp: nowObj.toISOString(),
        correctWords: Math.max(0, stats.typedWords - wrongWords),
        wordCountRule: wcRule
      };

      const uiRow = {
        HistoryID: 'TST-' + Date.now(),
        UserID: payload.userId,
        UserName: payload.userName,
        ExamName: payload.examName,
        PassageTitle: payload.passageTitle,
        Date: payload.date,
        GrossSpeed: payload.grossSpeed,
        NetSpeed: payload.netSpeed,
        TotalWord: payload.totalWord,
        TotalTypedWords: payload.totalTypedWords,
        TotalBackspace: payload.totalBackspace,
        AccuracyPercentage: payload.accuracyPercentage,
        ErrorPercentage: payload.errorPercentage,
        MarksObtained: payload.marksObtained,
        TotalMarks: payload.totalMarks,
        Status: payload.status,
        TimeUsed: payload.timeUsed,
        UserTranscription: payload.userTranscription,
        ReferenceText: payload.referenceText,
        Timestamp: payload.timestamp
      };

      portalState.allTestHistoryList.unshift(uiRow);
      if (!portalState.globalData) portalState.globalData = {};
      if (!Array.isArray(portalState.globalData.userHistory)) portalState.globalData.userHistory = [];
      portalState.globalData.userHistory.unshift(uiRow);
      if (!Array.isArray(portalState.globalData.history)) portalState.globalData.history = [];
      portalState.globalData.history.unshift(uiRow);
      try {
        localStorage.setItem('steno_test_history', JSON.stringify(portalState.allTestHistoryList.slice(0, 150)));
      } catch (_lsErr) {}

      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('Saving Practice Result...', 1, 'Preparing Touch-Typing Practice Report…');
        window.showTestSubmissionProgressOverlay('Saving Practice Result...', 45, 'Saving Performance Metrics…');
      }
      if (typeof renderDailyPracticeGoalUI === 'function') renderDailyPracticeGoalUI();
      if (typeof window.renderTestHistoryTable === 'function') window.renderTestHistoryTable();
      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('Practice Result Saved!', 100, 'Touch-typing metrics recorded.');
      }
      if (typeof window.finishTestSubmissionProgressOverlay === 'function') {
        window.finishTestSubmissionProgressOverlay('Practice Result Saved!', 'Touch-typing metrics recorded.', 90)
          .then(() => { if (typeof window.hideTestSubmissionProgressOverlay === 'function') window.hideTestSubmissionProgressOverlay(); });
      } else {
        setTimeout(() => {
          if (typeof window.hideTestSubmissionProgressOverlay === 'function') {
            window.hideTestSubmissionProgressOverlay();
          }
        }, 140);
      }

      showToast(`✅ Touch-Typing Studio Result Saved! Net Speed: ${netSpeed} WPM | Accuracy: ${acc}%`);
      try {
        apiCall('saveTestHistory', { ...payload, _keepAliveOnNav: true }, true).catch(() => {});
      } catch (e) {}
      });
    }

export async function startAudioDictationTestById(id, overrideItemObj = null, isLiveLaunch = false) {
      if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('starting an Audio Dictation Test')) return;
      if (typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }
      if (!isLiveLaunch) {
        window.activeScheduledLiveTestObj = null;
        window.activeScheduledLiveTestEndTime = null;
      }
      const cleanId = String(id || overrideItemObj?.ID || overrideItemObj?.id || '').trim();
      const lockKey = `audio:${cleanId || 'generic'}`;
      if (!acquireMaterialOpenLock(lockKey, 12000)) return;
      const startTab = String(portalState.activeTab || '').trim();
      try {
      let item = overrideItemObj || (portalState.materialsData || []).find(m => m && String(m.ID || m.id) === cleanId) || null;
      if (!item || !isMaterialPayloadHydrated(item, 'audio')) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading Audio Dictation…', item?.Title || 'Preparing audio & passage', 15000);
        }
        window._rpDictationWordsHydrating = true;
        try {
          item = await resolveOrHydrateMaterialRecord(item || cleanId, { type: 'audio', materialId: cleanId, ignoreEpoch: Boolean(isLiveLaunch || window.activeScheduledLiveTestObj) }) || item;
        } finally {
          window._rpDictationWordsHydrating = false;
        }
        if (!isLiveLaunch && !window.activeScheduledLiveTestObj && startTab && portalState.activeTab && portalState.activeTab !== startTab) return;
      }
      if (!item || !isMaterialPayloadHydrated(item, 'audio')) {
        showToast(window.isPortalDataLoading ? 'This dictation material is loading. Please try again in a moment.' : 'Audio dictation exercise not found.');
        return;
      }

      const perms = checkMaterialAccessPermissions(item.AccessLevel, item);
      if (!perms.canView && !window.activeScheduledLiveTestObj) {
        showToast(`Access Denied: Restricted to ${perms.requiredRoleLabel}.`);
        return;
      }
      if (!window.activeScheduledLiveTestObj && typeof window.canUserStartOrReattemptTest === 'function') {
        if (!window.canUserStartOrReattemptTest({ materialId: item.ID || item.id, title: item.Title || item.title, material: item, moduleType: 'audio' })) {
          return;
        }
      }
      stopAllPortalAudioAndMediaPlayback();

      portalState.pendingAudioDictationItem = item;
      window.pendingPitmanDirectLaunch = false;
      if (!isLiveLaunch && !window.activeScheduledLiveTestObj) {
        if (typeof window.captureOriginTabForModal === 'function') window.captureOriginTabForModal('audio');
        else window.lastOriginTabBeforeTest = portalState.activeTab || 'audio';
      }
      if (typeof window.resetViewerAndExamScrollPositions === 'function') window.resetViewerAndExamScrollPositions();
      if (typeof window.pushActiveExamHistoryGuard === 'function') window.pushActiveExamHistoryGuard();
      window.isCountUpTimerMode = false;
      portalState.currentExamName = `Audio Dictation: ${item.Title}`;
      const _isUsableDictationText = (rawVal) => {
        const s = String(rawVal ?? '').trim();
        if (!s || s === '-') return false;
        return !/^(https?:\/\/|\/|\.\/|data:|blob:|STREAM_REF:|CBT_SHEET:)/i.test(s);
      };
      portalState.currentReferenceText = _isUsableDictationText(item.ThumbnailUrl)
        ? String(item.ThumbnailUrl).trim()
        : (_isUsableDictationText(item.ContentOrUrl) ? String(item.ContentOrUrl).trim() : '');
      if ((isLiveLaunch || window.activeScheduledLiveTestObj) && !portalState.currentReferenceText) {
        clearStuckLiveTestState();
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast('Master passage for this Live Audio Test is not loaded yet — test launch blocked so your attempt is not wasted at 0%.', 'warning');
        return;
      }
      window.fullMasterPassageText = portalState.currentReferenceText;
      window.showingCompletePassageOverride = false;
      window.__originalModalRefPlainText = portalState.currentReferenceText;
      window.__originalFullAudioPassageText = portalState.currentReferenceText;

      portalState.isTestPaused = false;
      const _resetInpEl = document.getElementById('test-user-input');
      if (_resetInpEl) {
        _resetInpEl.readOnly = false;
        _resetInpEl.disabled = false;
      }
      const _oldPausedOv = document.getElementById('test-paused-input-overlay');
      if (_oldPausedOv) _oldPausedOv.remove();
      portalState.isTypingTimerStarted = false;
      portalState.testBackspaces = 0;
      const keepNoiseOn = document.getElementById('audio-exam-hall-noise-Master-chk')?.checked;
      if (!keepNoiseOn) {
        stopExamHallSynth();
      }
      stopTtsDictationSpeech();

      if (typeof logPortalAction === 'function') {
        logPortalAction('OPEN_AUDIO_DICTATION', `Opened RP Skill Dictation: ${item.Title}`);
      }

      const titleEl = document.getElementById('test-modal-title');
      if (titleEl) titleEl.innerText = `RP Skill Dictation Room: ${item.Title}`;
      if (typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader('Preparing Audio Dictation Studio…', item.Title || 'Shorthand Dictation Room', 25000);
      }

      // Configure top header for Step 1 Dictation Room: clean header with direct Fullscreen & Exit only
      configureActiveTestModalChrome('dictation_room');

      window.currentActivePassageTitle = item.Title || 'Audio Dictation Passage';
      window.currentActiveExamRuleTitle = 'Audio Dictation Room';

      const rawAudioUrl = String(item.VoiceUrl || item.AudioUrl || item.ContentOrUrl || '').trim();
      const clipConfig = typeof window.resolveMaterialMediaClipConfig === 'function'
        ? window.resolveMaterialMediaClipConfig(rawAudioUrl, item.Title, item)
        : { startSec: null, endSec: null, startLabel: '', endLabel: '', tracks: [] };
      window.activeDictationTrackQueue = clipConfig.tracks.length > 0
        ? clipConfig.tracks
        : [];
      window.activeDictationTrackIndex = 0;
      window.__rpMergedTrackRawDurations = window.activeDictationTrackQueue.map(() => null);
      window.__rpMergedTrackDurations = window.activeDictationTrackQueue.map(tr =>
        (tr && tr.startSec !== null && tr.endSec !== null && tr.endSec > tr.startSec)
          ? Math.max(0.5, tr.endSec - tr.startSec)
          : null
      );
      window.__rpPrebufferedTrackAudios = [];
      window.__rpYtAdvancingTrack = null;

      const activeTrack = window.activeDictationTrackQueue[0] || {
        title: item.Title || 'Part 1',
        url: (/^https?:\/\//i.test(rawAudioUrl) || rawAudioUrl.startsWith('data:') || rawAudioUrl.startsWith('blob:')) ? rawAudioUrl : '',
        startSec: clipConfig.startSec,
        endSec: clipConfig.endSec,
        startLabel: clipConfig.startLabel,
        endLabel: clipConfig.endLabel
      };
      const effectiveInitialUrl = activeTrack.url || '';
      window.currentAdminAudioCloudUrl = effectiveInitialUrl;

      const mediaInfo = classifyAndConvertVoiceMediaUrl(effectiveInitialUrl);
      const isDirectMediaUrl = mediaInfo.isValidMedia;
      const isYouTube = mediaInfo.isYouTube;
      const ytVideoId = mediaInfo.ytVideoId;
      const audioFileUrl = mediaInfo.streamUrl;
      const ytClipQuery = typeof window.buildYouTubeClipQueryParams === 'function'
        ? window.buildYouTubeClipQueryParams(activeTrack.startSec, activeTrack.endSec)
        : '';
      const hasMergedTracks = window.activeDictationTrackQueue.length > 1;
      const hasClipWindow = activeTrack.startSec !== null || activeTrack.endSec !== null;
      _probeAllMergedTrackDurations();
      if (hasMergedTracks) _prebufferNextMergedTrack(0);

      const refWordsCount = portalState.currentReferenceText.trim().split(/\s+/).filter(Boolean).length;
      const refStrokesCount = portalState.currentReferenceText.length;

      window._activeAudioDictationMaterialItem = item;
      window.__rpSessionBaseWpmLocked = false;
      window.__rpUserManuallyChangedWpm = false;
      if (typeof window.assignFreshAttemptToken === 'function') {
        window.assignFreshAttemptToken({ materialId: item.ID || item.id, title: item.Title || item.title, moduleType: 'audio' });
      }
      const rawExplicitWpm = parseFloat(item.AudioBaseWpm ?? item.audioBaseWpm ?? item.BaseWpm ?? item.baseWpm ?? 0) || 0;
      window.__rpAudioBaseWpmExplicit = rawExplicitWpm >= 40 && rawExplicitWpm <= 250;
      const savedAudioSession = !isLiveLaunch ? _readSavedAudioSessionState(cleanId || item.ID || item.id || item.Title) : null;
      window.detectedSourceAudioBaseWpm = (savedAudioSession && savedAudioSession.baseWpm >= 40 && savedAudioSession.baseWpm <= 250 && !window.__rpAudioBaseWpmExplicit)
        ? savedAudioSession.baseWpm
        : detectBaseWpmFromAudioItem(item, 0);
      const initialWpmBounds = buildAllowedDictationWpmOptions(window.detectedSourceAudioBaseWpm, isYouTube, false);
      if (savedAudioSession && savedAudioSession.targetWpm >= 40) {
        currentDictationWpm = clampDictationWpmForSource(savedAudioSession.targetWpm, window.detectedSourceAudioBaseWpm, isYouTube, false);
        window.__rpUserManuallyChangedWpm = true;
        window.__rpSessionBaseWpmLocked = true;
        if (typeof savedAudioSession.syncEnabled === 'boolean') {
          window.isAudioSpeedSyncedWithWpm = savedAudioSession.syncEnabled;
        }
      } else {
        // Reset dictation WPM cleanly to this material's recorded base WPM when opening a fresh exercise
        currentDictationWpm = initialWpmBounds.defaultWpm;
      }
      window.__rpLiveDictationCompletedOnce = false;
      window.__rpLiveDictationStartedOnce = false;
      if (!isLiveLaunch) {
        if (portalState.variableSpeedIntervalId) {
          clearInterval(portalState.variableSpeedIntervalId);
          portalState.variableSpeedIntervalId = null;
        }
        window.isVariableSpeedDictationEnabled = false;
        window.varSpeedFluctuationProfile = 'realistic_5';
        window._activeSurgeStepCount = 0;
        window._activeSurgeWpmDelta = 0;
        window.isMultiSpeakerDictationEnabled = false;
        window.varSpeedSpeakerMode = 'multi';
        window.customPunctuationDictationMode = 'off';
        if (window.__pyramidDrillState) {
          window.__pyramidDrillState.active = false;
          window.__pyramidDrillState.stepIndex = 0;
          window.__pyramidDrillState.elapsedPlaySec = 0;
          window.__pyramidDrillState.lastTickPerfMs = 0;
        }
        window.selectedAudioWordsCount = 0;
        if (window.__rpWordPauseState) {
          window.__rpWordPauseState.fromWord = 1;
          window.__rpWordPauseState.toWord = refWordsCount || 0;
          window.__rpWordPauseState.targetWords = 0;
          window.__rpWordPauseState.startTrackIdx = 0;
          window.__rpWordPauseState.stopTrackIdx = Math.max(0, (window.activeDictationTrackQueue?.length || 1) - 1);
          window.__rpWordPauseState.startRelSec = 0;
          window.__rpWordPauseState.stopRelSec = null;
          window.__rpWordPauseState.startAtSec = null;
          window.__rpWordPauseState.stopAtSec = null;
          window.__rpWordPauseState.unifiedStartSec = 0;
          window.__rpWordPauseState.unifiedStopSec = null;
          window.__rpWordPauseState.totalUnifiedSec = null;
          window.__rpWordPauseState.wordsElapsed = 0;
          window.__rpWordPauseState.ttsWordsSpoken = 0;
          window.__rpWordPauseState.lastAudioTime = null;
          window.__rpWordPauseState.pausedAtLimit = false;
        }
      }

      const mainBody = document.getElementById('test-main-body-container');
      if (!mainBody) return;
      const isLiveExamRender = Boolean(window.activeScheduledLiveTestObj);
      mainBody.innerHTML = `
        <div class="rp-dictation-studio-shell rp-dictation-compact-shell${isLiveExamRender ? ' is-live-exam-mode' : ''}">
          <!-- 5-Second Countdown Live Banner -->
          <div id="modal-5sec-countdown-live-banner" style="display: none; align-items: center; justify-content: center; gap: 10px; background: linear-gradient(90deg, #dc2626, #ea580c); color: #fff; padding: 8px 14px; border-radius: 10px; font-size: 13px; font-weight: 800;">
            <i class="fa-solid fa-bell"></i> <span>Get Ready — Dictation starts in 5...</span>
          </div>

          <!-- STUDIO HEADER (Zero clipping, full-width responsive actions) -->
          <div class="rp-dictation-step1-header">
            <div class="rp-dictation-step1-title-block">
              <div class="rp-dictation-step1-kicker">
                <span>Step 1 of 2 · Dictation &amp; Shorthand Studio</span>
                <span aria-hidden="true">·</span>
                <span style="color:#e2e8f0;">${escapeHtml(item.Subtab || 'General')}</span>
                <span aria-hidden="true">·</span>
                <span id="dictation-studio-word-stroke-stats" class="mono-num" style="color: #7dd3fc;">${refWordsCount} Words · ${refStrokesCount} Strokes</span>
              </div>
              <h3 class="rp-dictation-step1-title">${escapeHtml(item.Title || 'Audio Dictation')}</h3>
            </div>
            <div class="rp-dictation-step1-actions">
              <button type="button" id="dictation-toggle-hard-words-btn" class="btn btn-secondary btn-sm" style="background: rgba(255,255,255,0.12); color: #f8fafc; border: 1px solid rgba(255,255,255,0.26); padding: 8px 12px; font-size: 12px; font-weight: 700;" onclick="toggleExerciseHardWordsPanel()">
                <i class="fa-solid fa-eye"></i> 50 Hard Words
              </button>
              <button type="button" id="dictation-transcribe-now-btn" class="btn btn-success btn-sm" style="padding: 8px 16px; font-size: 12.5px; font-weight: 800; box-shadow: 0 6px 16px rgba(16, 185, 129, 0.28);" onclick="window.openTranscribeExamSelector('audio')">
                <i class="fa-solid fa-keyboard"></i> Step 2: Transcribe Now &rarr;
              </button>
            </div>
          </div>

          <!-- HARD WORDS PANEL (Hidden by default in Step 1 of 2; toggleable in Practice, permanently hidden in Live Exam) -->
          <div id="stenoshala-exercise-hard-words-card" style="display: none; background: var(--surface); border: 1px solid rgba(16,185,129,0.4); border-radius: 12px; padding: 12px 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--border);">
              <div>
                <strong style="font-size: 13px; color: var(--secondary);"><i class="fa-solid fa-spell-check" style="color: #059669;"></i> Top 50 Hard Words + Non-Directory Words <span id="stenoshala-hard-words-range-badge" class="mono-num" style="font-size: 11px; font-weight: 800; color: #0284c7; background: rgba(2,132,199,0.1); padding: 2px 7px; border-radius: 6px; margin-left: 4px;"></span></strong>
              </div>
            </div>
            <div id="stenoshala-exercise-hard-words-chips" style="display: flex; flex-wrap: wrap; gap: 6px;"></div>
            <div id="stenoshala-exercise-non-directory-wrap" style="display: none; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border);">
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
                <strong style="font-size: 12px; color: #0369a1;"><i class="fa-solid fa-book-medical"></i> Not in Words Directory (<span id="stenoshala-non-dir-count">0</span>)</strong>
              </div>
              <div id="stenoshala-exercise-non-directory-chips" style="display: flex; flex-wrap: wrap; gap: 6px;"></div>
            </div>
          </div>

          <!-- MAIN 2-COLUMN COCKPIT (Left = Player, Speed & Acoustics; Right = Word Range & Transcription) -->
          <div class="rp-dictation-cockpit-grid">
            <!-- COLUMN 1: UNIFIED MASTER DICTATION PLAYER -->
            <div id="rp-dictation-player-card" class="rp-dictation-panel-card">
              <div class="rp-dictation-panel-head">
                <span class="rp-dictation-panel-title">
                  <i class="fa-solid fa-headphones" style="color: var(--primary);"></i> 1. Dictation Player &amp; Speed Control
                </span>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span id="stenoshala-audio-verify-status" style="display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 800; color: #059669; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.3); padding: 2px 8px; border-radius: 999px;">
                    <i class="fa-solid fa-circle-check" style="font-size: 10px;"></i> ${isDirectMediaUrl ? 'Audio Ready' : 'Voice Ready'}
                  </span>
                  <span id="tts-live-status-badge" style="display: none;">Voice Ready</span>
                </div>
              </div>

              <!-- Hidden Native Audio Engine -->
              <div id="stenoshala-dynamic-media-mount" style="position:relative; height:0; overflow:hidden;">
                ${isYouTube && ytVideoId ? `
                  <iframe id="stenoshala-youtube-audio" data-yt-id="${ytVideoId}" src="https://www.youtube.com/embed/${ytVideoId}?autoplay=0&enablejsapi=1&vq=tiny&playsinline=1&controls=0${ytClipQuery}&origin=${encodeURIComponent(window.location.origin)}" style="width:1px; height:1px; opacity:0; position:absolute; pointer-events:none; border:none;" allow="autoplay"></iframe>
                ` : `
                  <audio id="stenoshala-dictation-audio" preload="auto" data-video-converted-to-audio="${mediaInfo.isVideoConverted ? 'true' : 'false'}" ${!isDirectMediaUrl ? 'data-use-tts-fallback="true"' : ''} controlsList="nodownload" oncontextmenu="return false;" style="display:none;">
                    ${isDirectMediaUrl ? `<source src="${escapeHtml(activeTrack._cachedDataUrl || (window.rpAudioCacheManager && typeof window.rpAudioCacheManager.getCachedBlobUrl === 'function' && window.rpAudioCacheManager.getCachedBlobUrl(audioFileUrl)) || audioFileUrl)}">` : ''}
                  </audio>
                `}
              </div>

              <!-- Transport + Voice + WPM Pace Row -->
              <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; width: 100%; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                  <button type="button" id="stenoshala-play-pause-toggle-btn" class="btn btn-success btn-sm" style="min-width: 86px; font-weight: 800;" onclick="window.toggleStenoshalaDictationPlayPause()"><i class="fa-solid fa-play"></i> Play</button>
                  <button type="button" id="stenoshala-stop-btn" class="btn btn-danger btn-sm" style="min-width: 68px; font-weight: 800;" onclick="playOrVerifyStenoshalaDictationAudio('stop')"><i class="fa-solid fa-stop"></i> Stop</button>
                  <button type="button" id="stenoshala-replay-btn" class="btn btn-secondary btn-sm" onclick="playOrVerifyStenoshalaDictationAudio('replay')" title="Restart from 00:00"><i class="fa-solid fa-rotate-right"></i></button>
                  <button type="button" id="stenoshala-rewind-3s-btn" class="btn btn-secondary btn-sm" onclick="rewindAudioDictationByPedal(3)" title="Rewind 3s (Alt+Left / F7)">-3s</button>
                </div>

                <div id="rp-dictation-speed-voice-controls" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; max-width: 100%; min-width: 0;">
                  <select id="tts-voice-mode-select" onchange="handlePassageSynthSourceModeChange(this.value)" style="margin: 0; font-size: 11.5px; font-weight: 700; padding: 5px 8px; min-height: 34px; width: auto; max-width: 100%;" title="Select Dictation Voice Source">
                    <option value="cloud_url" selected>Official Audio</option>
                    <option value="human">Human Voice (TTS)</option>
                    <option value="computer">Computer Voice (TTS)</option>
                  </select>
                  <div id="rp-dictation-wpm-stepper-box" style="display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; background: var(--background); padding: 3px 6px; border-radius: 8px; border: 1px solid var(--border); max-width: 100%;">
                    <input type="checkbox" id="audio-tab-sync-wpm-toggle" ${window.isAudioSpeedSyncedWithWpm !== false ? 'checked' : ''} onchange="toggleSyncAudioSpeedWithWpm(this.checked)" style="width: 14px; height: 14px; accent-color: var(--primary); margin: 0;" title="Sync playback speed to Target WPM">
                    <button type="button" class="btn btn-sm btn-secondary" onclick="stepDictationWpmBy5(-5)" style="padding: 3px 7px; min-height: 28px; font-size: 11px; font-weight: 800;">-5</button>
                    <select id="audio-tab-target-wpm-select" onchange="window.__rpUserManuallyChangedWpm=true; setSyncedTargetWpmPace(this.value); if(typeof window.updatePyramidConfigFromInputs==='function') window.updatePyramidConfigFromInputs();" title="${initialWpmBounds.isYouTubeCapped ? `YouTube supports up to 2.0x (${initialWpmBounds.maxWpm} WPM for ${initialWpmBounds.baseWpm} WPM base)` : 'Target Dictation Speed'}" style="width: 92px; margin: 0; padding: 3px 5px; min-height: 28px; font-size: 11.5px; font-weight: 800;">
                      ${initialWpmBounds.options.map(w => `<option value="${w}" ${currentDictationWpm === w ? 'selected' : ''}>${w} WPM</option>`).join('')}
                    </select>
                    <button type="button" class="btn btn-sm btn-secondary" onclick="stepDictationWpmBy5(5)" style="padding: 3px 7px; min-height: 28px; font-size: 11px; font-weight: 800;">+5</button>
                    <span id="audio-wpm-sync-status-pill" class="mono-num" style="display: none;">${currentDictationWpm} WPM</span>
                  </div>
                  <div id="rp-dictation-ramp-inline-box" style="display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px; background: var(--background); padding: 3px 7px; border-radius: 8px; border: 1px solid var(--border); max-width: 100%;" title="Dynamic speed fluctuation & ±15 WPM ramp around target WPM">
                    <label style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 800; color: var(--secondary); cursor: pointer; margin: 0; white-space: nowrap;">
                      <input type="checkbox" id="dict-var-speed-chk" ${window.isVariableSpeedDictationEnabled ? 'checked' : ''} onchange="toggleVariableSpeedDictationMode(this.checked)" style="width: 14px; height: 14px; accent-color: #4f46e5; margin: 0;">
                      <span>Ramp</span>
                    </label>
                    <select id="var-speed-fluctuation-profile" onchange="updateVariableSpeedDictationConfig({ autoEnable: true })" style="width: auto; min-width: 112px; margin: 0; padding: 3px 6px; font-size: 11px; font-weight: 700; min-height: 28px;">
                      <option value="realistic_5" ${(window.varSpeedFluctuationProfile || 'realistic_5') === 'realistic_5' ? 'selected' : ''}>±5 WPM Hall</option>
                      <option value="court_10" ${window.varSpeedFluctuationProfile === 'court_10' ? 'selected' : ''}>±10 WPM Court</option>
                      <option value="swing_15" ${window.varSpeedFluctuationProfile === 'swing_15' ? 'selected' : ''}>±15 WPM Ramp</option>
                      <option value="progressive_ramp" ${window.varSpeedFluctuationProfile === 'progressive_ramp' ? 'selected' : ''}>+15 WPM Ramp Up</option>
                    </select>
                    <span id="var-speed-live-readout-badge" class="mono-num" style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); padding: 2px 6px; border-radius: 5px; background: var(--surface); border: 1px solid var(--border); white-space: nowrap;">STEADY</span>
                  </div>
                </div>
              </div>

              <!-- Live Moving Progress Bar -->
              <div style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 8px 11px; display: flex; flex-direction: column; gap: 5px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
                  <span id="rp-dictation-player-state-pill" class="mono-num" style="font-size: 11px; font-weight: 800; color: #64748b;">Ready · 0%</span>
                  <span id="audio-tab-source-base-wpm-label" class="mono-num" style="font-size: 10.5px; font-weight: 700; color: var(--text-muted);">Original: ${initialWpmBounds.baseWpm} WPM · 1.0x${initialWpmBounds.isYouTubeCapped ? ` (Max ${initialWpmBounds.maxWpm} WPM)` : ''}</span>
                  <span id="stenoshala-snap-range-hint" class="mono-num" style="display: none;">Time Snap: --:--</span>
                  <span id="rp-live-locked-speed-badge" class="mono-num" style="display: none; font-size: 11px; font-weight: 800; color: #1d4ed8; background: rgba(37,99,235,0.1); border: 1px solid rgba(37,99,235,0.28); padding: 2px 8px; border-radius: 6px;">Speed: ${currentDictationWpm} WPM</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                  <span id="stenoshala-clip-live-clock" class="mono-num" style="font-size: 11.5px; font-weight: 800; color: var(--primary); min-width: 40px;">00:00</span>
                  <div style="position: relative; flex: 1; min-width: 0; height: 20px; display: flex; align-items: center;">
                    <div style="position: absolute; left: 0; right: 0; height: 7px; border-radius: 999px; background: rgba(148,163,184,0.28); overflow: hidden; pointer-events: none;">
                      <div id="stenoshala-trimmed-scrub-fill" style="height: 100%; width: 0%; background: linear-gradient(90deg, #2563eb, #06b6d4); border-radius: 999px; transition: width 0.14s linear;"></div>
                    </div>
                    <input type="range" id="stenoshala-trimmed-scrub-bar" min="0" max="1000" value="0" onpointerdown="window.__rpDictationScrubbing=true" onpointerup="window.__rpDictationScrubbing=false" onpointercancel="window.__rpDictationScrubbing=false" onchange="window.__rpDictationScrubbing=false; seekDictationTrimmedTimeBar(this.value)" oninput="seekDictationTrimmedTimeBar(this.value)" style="position: relative; z-index: 2; width: 100%; margin: 0; accent-color: #2563eb; cursor: pointer; background: transparent;">
                  </div>
                  <span id="stenoshala-clip-total-clock" class="mono-num" style="font-size: 11.5px; font-weight: 800; color: var(--text-muted); min-width: 40px; text-align: right;">--:--</span>
                </div>
              </div>

              <!-- Compact Inline Exam Hall Ambient Noise -->
              <div id="rp-dictation-exam-hall-noise-card" style="background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 7px 10px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 800; color: var(--secondary); cursor: pointer; margin: 0;">
                  <input type="checkbox" id="exam-hall-noise-toggle" class="exam-hall-sound-chk" ${portalState.isExamHallSoundActive ? 'checked' : ''} onchange="toggleAudioExamHallNoiseMaster(this.checked)" style="width: 14px; height: 14px; accent-color: #d97706; margin: 0;">
                  <i class="fa-solid fa-volume-high" style="color: #d97706;"></i>
                  <span>Exam Hall Noise</span>
                </label>
                <div id="rp-dictation-hall-noise-options" style="display: ${portalState.isExamHallSoundActive ? 'flex' : 'none'}; align-items: center; gap: 6px; flex-wrap: wrap; max-width: 100%;">
                  <select id="exam-hall-noise-profile-select" onchange="changeExamHallNoiseProfile(this.value)" style="margin: 0; padding: 4px 7px; font-size: 11px; width: auto; max-width: 100%; min-height: 28px;">
                    <option value="full_mix" ${(window.examHallNoiseProfile || 'full_mix') === 'full_mix' ? 'selected' : ''}>Full Hall Mix</option>
                    <option value="keys_only" ${window.examHallNoiseProfile === 'keys_only' ? 'selected' : ''}>Keyboards</option>
                    <option value="fan_hum" ${window.examHallNoiseProfile === 'fan_hum' ? 'selected' : ''}>Fan &amp; AC</option>
                    <option value="cough_rustle" ${window.examHallNoiseProfile === 'cough_rustle' ? 'selected' : ''}>Paper Rustle</option>
                  </select>
                  <select id="exam-hall-noise-volume-select" onchange="changeExamHallNoiseVolume(this.value)" style="margin: 0; padding: 4px 7px; font-size: 11px; width: auto; max-width: 100%; min-height: 28px;">
                    <option value="0.4" ${window.examHallNoiseVolume === 0.4 ? 'selected' : ''}>Low</option>
                    <option value="0.8" ${(!window.examHallNoiseVolume || window.examHallNoiseVolume === 0.8) ? 'selected' : ''}>Med</option>
                    <option value="1.35" ${window.examHallNoiseVolume === 1.35 ? 'selected' : ''}>High</option>
                  </select>
                </div>
              </div>

              <!-- Collapsible Advanced Acoustics, Pyramid Ramp & TTS Controls (Collapsed by default, Hidden automatically in Live Exam Mode) -->
              <details id="rp-dictation-advanced-details" class="rp-dictation-adv-box">
                <summary class="rp-dictation-adv-box-head" style="cursor: pointer; list-style: none; user-select: none;">
                  <span><i class="fa-solid fa-sliders" style="color: #7c3aed;"></i> Advanced Audio Options</span>
                  <span class="rp-adv-chevron" aria-hidden="true" style="font-size: 11px; color: var(--text-muted); transition: transform 0.16s ease;">▾</span>
                </summary>
                <div id="stenoshala-advanced-acoustics-drawer" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 215px), 1fr)); gap: 10px; padding-top: 8px;">
                  <!-- Pyramid Speed-Ramp Custom Config Card -->
                  <div id="rp-pyramid-config-card" style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 9px 10px; display: flex; flex-direction: column; gap: 7px; min-width: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap;">
                      <span style="font-size: 11.5px; font-weight: 800; color: var(--secondary);"><i class="fa-solid fa-sliders" style="color: #7c3aed;"></i> Pyramid Ramp</span>
                      <button type="button" id="pyramid-drill-toggle-btn" class="btn btn-sm btn-secondary" style="padding: 3px 9px; font-size: 10.5px; font-weight: 800; min-height: 26px;" onclick="togglePyramidSpeedRampMode()">Pyramid: <strong id="pyramid-drill-status-label">OFF</strong></button>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px;">
                      <div style="min-width: 0;">
                        <label for="pyramid-direction-mode" style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); margin-bottom: 2px;">Direction</label>
                        <select id="pyramid-direction-mode" onchange="window.updatePyramidConfigFromInputs && window.updatePyramidConfigFromInputs()" style="width: 100%; margin: 0; padding: 4px 5px; font-size: 11px; font-weight: 800; min-height: 28px;">
                          <option value="up" ${(window.__pyramidDrillState?.direction || 'up') === 'up' ? 'selected' : ''}>Increase ↑</option>
                          <option value="down" ${window.__pyramidDrillState?.direction === 'down' ? 'selected' : ''}>Decrease ↓</option>
                          <option value="pyramid" ${window.__pyramidDrillState?.direction === 'pyramid' ? 'selected' : ''}>Up &amp; Down ⇅</option>
                        </select>
                      </div>
                      <div style="min-width: 0;">
                        <label for="pyramid-target-max-wpm" style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); margin-bottom: 2px;">Target WPM</label>
                        <input type="number" id="pyramid-target-max-wpm" min="35" max="${initialWpmBounds.isYouTubeCapped ? initialWpmBounds.maxWpm : 250}" step="5" value="${Math.min(initialWpmBounds.isYouTubeCapped ? initialWpmBounds.maxWpm : 250, Number(window.__pyramidDrillState?.targetWpm || window.__pyramidDrillState?.maxWpm || Math.min(initialWpmBounds.maxWpm, initialWpmBounds.baseWpm + 20)))}" oninput="window.updatePyramidConfigFromInputs && window.updatePyramidConfigFromInputs()" style="width: 100%; margin: 0; padding: 4px 5px; font-size: 11px; font-weight: 800; min-height: 28px;">
                      </div>
                      <div style="min-width: 0;">
                        <label for="pyramid-interval-sec" style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); margin-bottom: 2px;">Every (Sec)</label>
                        <input type="number" id="pyramid-interval-sec" min="10" max="600" step="5" value="${window.__pyramidDrillState?.stepIntervalSec || 60}" oninput="window.updatePyramidConfigFromInputs && window.updatePyramidConfigFromInputs()" style="width: 100%; margin: 0; padding: 4px 5px; font-size: 11px; font-weight: 800; min-height: 28px;">
                      </div>
                      <div style="min-width: 0;">
                        <label for="pyramid-step-wpm" style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); margin-bottom: 2px;">Step (±WPM)</label>
                        <input type="number" id="pyramid-step-wpm" min="2" max="50" step="2" value="${window.__pyramidDrillState?.stepIncrementWpm || 10}" oninput="window.updatePyramidConfigFromInputs && window.updatePyramidConfigFromInputs()" style="width: 100%; margin: 0; padding: 4px 5px; font-size: 11px; font-weight: 800; min-height: 28px;">
                      </div>
                    </div>
                    <div id="pyramid-ladder-preview-text" class="mono-num" style="font-size: 10.5px; font-weight: 700; color: #7c3aed; overflow-wrap: break-word;">
                      ${(currentDictationWpm || 80)} → ${window.__pyramidDrillState?.targetWpm || window.__pyramidDrillState?.maxWpm || 120} WPM (±${window.__pyramidDrillState?.stepIncrementWpm || 10} every ${window.__pyramidDrillState?.stepIntervalSec || 60}s)
                    </div>
                  </div>

                  <!-- Multi-Speaker & TTS Punctuation Card -->
                  <div id="rp-dictation-fluctuation-card" style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 9px 10px; display: flex; flex-direction: column; gap: 7px; min-width: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap;">
                      <label style="display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 800; color: var(--secondary); cursor: pointer; margin: 0;">
                        <input type="checkbox" id="dict-multi-speaker-chk" ${window.isMultiSpeakerDictationEnabled ? 'checked' : ''} onchange="toggleMultiSpeakerDictationMode(this.checked)" style="width: 14px; height: 14px; accent-color: #0284c7; margin: 0;">
                        <span>Multi-Speaker Voice</span>
                      </label>
                    </div>
                    <select id="var-speed-speaker-mode" onchange="window.varSpeedSpeakerMode=this.value; window.isMultiSpeakerDictationEnabled=(this.value!=='single'); updateVariableSpeedDictationConfig();" style="width: 100%; margin: 0; padding: 4px 6px; font-size: 11px; min-height: 28px;">
                      <option value="multi" ${(window.varSpeedSpeakerMode || 'multi') === 'multi' ? 'selected' : ''}>Parliament Dual</option>
                      <option value="dual_examiner" ${window.varSpeedSpeakerMode === 'dual_examiner' ? 'selected' : ''}>Indian English</option>
                      <option value="hindi_parliament" ${window.varSpeedSpeakerMode === 'hindi_parliament' ? 'selected' : ''}>Hindi / Bilingual</option>
                      <option value="single" ${window.varSpeedSpeakerMode === 'single' ? 'selected' : ''}>1-Speaker Steady</option>
                    </select>
                    <div id="rp-dictation-tts-punct-card" style="display: flex; flex-direction: column; gap: 3px;">
                      <label for="tts-punctuation-pause-mode-select" style="font-size: 10px; font-weight: 800; color: var(--text-muted); margin: 0;">TTS Punctuation Cues</label>
                      <select id="tts-punctuation-pause-mode-select" onchange="window.customPunctuationDictationMode=this.value; showToast('Punctuation Mode: ' + this.options[this.selectedIndex].text);" style="width: 100%; margin: 0; padding: 4px 6px; font-size: 11px; font-weight: 700; min-height: 28px;">
                        <option value="off" ${(!window.customPunctuationDictationMode || window.customPunctuationDictationMode === 'off') ? 'selected' : ''}>Standard Flow (No Cues)</option>
                        <option value="speak_punct" ${window.customPunctuationDictationMode === 'speak_punct' ? 'selected' : ''}>Speak Punctuation</option>
                        <option value="pause_only" ${window.customPunctuationDictationMode === 'pause_only' ? 'selected' : ''}>Extra Clause Pauses</option>
                        <option value="speak_and_pause" ${window.customPunctuationDictationMode === 'speak_and_pause' ? 'selected' : ''}>Speak + Clause Pauses</option>
                      </select>
                    </div>
                  </div>
                </div>
              </details>
            </div>

            ${isLiveExamRender ? '' : `<!-- COLUMN 2: WORD RANGE, AUTO-PAUSE & TRANSCRIPTION (Practice Mode Only) -->
            <div id="rp-dictation-word-range-card" class="rp-dictation-panel-card">
              <div class="rp-dictation-panel-head">
                <span class="rp-dictation-panel-title"><i class="fa-solid fa-sliders" style="color: #0284c7;"></i> 2. Word Range &amp; Auto-Pause</span>
                <button type="button" id="btn-toggle-dictation-transcription" class="btn btn-secondary btn-sm" style="font-weight: 800; padding: 4px 10px; min-height: 30px; font-size: 11.5px;" onclick="toggleDictationTranscriptionBox()">
                  <i class="fa-solid fa-file-lines"></i> View Transcription
                </button>
              </div>

              <div style="display: flex; flex-direction: column; gap: 8px; background: var(--background); padding: 10px; border-radius: 10px; border: 1px solid var(--border);">
                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; align-items: end;">
                  <div style="display: flex; flex-direction: column; gap: 3px; min-width: 0;">
                    <label for="dict-trans-from-word" style="font-size: 10.5px; font-weight: 800; color: var(--secondary); margin: 0;">Start Word</label>
                    <input type="number" id="dict-trans-from-word" min="1" max="${Math.max(1, refWordsCount)}" value="1" oninput="onDictationWordControlInput('from')" onblur="normalizeDictationWordInputs()" style="width: 100%; margin: 0; padding: 4px 7px; font-size: 12px; font-weight: 800; min-height: 32px;">
                  </div>
                  <div style="display: flex; flex-direction: column; gap: 3px; min-width: 0;">
                    <label for="dictation-pause-after-words-input" style="font-size: 10.5px; font-weight: 800; color: var(--secondary); margin: 0;">Auto-Pause</label>
                    <input type="number" id="dictation-pause-after-words-input" min="0" max="10000" placeholder="Off" value="${window.__rpWordPauseState?.targetWords > 0 ? window.__rpWordPauseState.targetWords : ''}" oninput="onDictationWordControlInput('count')" onblur="normalizeDictationWordInputs()" style="width: 100%; margin: 0; padding: 4px 7px; font-size: 12px; font-weight: 800; min-height: 32px;">
                  </div>
                  <div style="display: flex; flex-direction: column; gap: 3px; min-width: 0;">
                    <label for="dict-trans-to-word" style="font-size: 10.5px; font-weight: 800; color: var(--secondary); margin: 0;">Stop At</label>
                    <input type="number" id="dict-trans-to-word" min="1" max="${Math.max(1, refWordsCount)}" value="${Math.max(1, refWordsCount)}" oninput="onDictationWordControlInput('to')" onblur="normalizeDictationWordInputs()" style="width: 100%; margin: 0; padding: 4px 7px; font-size: 12px; font-weight: 800; min-height: 32px;">
                  </div>
                </div>

                <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                  <button type="button" class="btn btn-sm btn-secondary" style="padding: 3px 9px; min-height: 28px; font-size: 11px;" onclick="applyDictationWordPreset(50)">50w</button>
                  <button type="button" class="btn btn-sm btn-secondary" style="padding: 3px 9px; min-height: 28px; font-size: 11px;" onclick="applyDictationWordPreset(100)">100w</button>
                  <button type="button" class="btn btn-sm btn-secondary" style="padding: 3px 9px; min-height: 28px; font-size: 11px;" onclick="applyDictationWordPreset(200)">200w</button>
                  <button type="button" class="btn btn-sm btn-secondary" style="padding: 3px 9px; min-height: 28px; font-size: 11px;" onclick="setDictationTranscriptionMode('100to150')">100–150</button>
                  <button type="button" class="btn btn-sm btn-secondary" style="padding: 3px 9px; min-height: 28px; font-size: 11px;" onclick="applyDictationWordPreset(0)">Full (${refWordsCount}w)</button>
                </div>

                <div id="dictation-word-pause-status" class="mono-num" style="font-size: 11px; font-weight: 800; color: var(--text-muted);">${refWordsCount > 0 ? `Full Passage (${refWordsCount} words · Continuous)` : 'Continuous (Auto-Pause Off)'}</div>
              </div>

              <div id="dictation-transcription-viewer-body" style="display: none; flex-direction: column; gap: 6px;">
                <div id="dictation-transcription-range-meta" style="font-size: 11px; font-weight: 800; color: var(--primary);"></div>
                <div id="dictation-transcription-preview-text" style="max-height: 150px; overflow-y: auto; padding: 9px; border-radius: 9px; background: var(--background); border: 1px solid var(--border); font-size: 12px; line-height: 1.65; color: var(--secondary);"></div>
              </div>
            </div>`}
          </div>

          <!-- VISIBLE PRACTICE & PAD TOOLS ROW (Read-Aloud Checker + Shorthand Pad Photo) -->
          <div class="rp-dictation-optional-bar">
            <div id="rp-dictation-practice-tools-grid" class="rp-dictation-panel-card">
              <div class="rp-dictation-panel-head">
                <span class="rp-dictation-panel-title"><i class="fa-solid fa-microphone-lines" style="color: #e11d48;"></i> 3. Live Read-Aloud Accuracy Checker</span>
                <span id="live-readaloud-status-pill" style="font-size: 10.5px; font-weight: 800; color: var(--text-muted);">Ready</span>
              </div>
              <div style="display: flex; flex-direction: column; gap: 9px;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                  <button type="button" id="btn-live-readaloud-start" class="btn btn-danger btn-sm" style="font-weight: 800;" onclick="startLiveReadAloudChecker()">
                    <i class="fa-solid fa-microphone"></i> Start Reading Aloud
                  </button>
                  <button type="button" id="btn-live-readaloud-stop" class="btn btn-primary btn-sm" disabled style="font-weight: 800;" onclick="stopLiveReadAloudChecker(false)">
                    <i class="fa-solid fa-stop"></i> Stop &amp; Result
                  </button>
                  <button type="button" id="btn-live-readaloud-skip" class="btn btn-secondary btn-sm" disabled onclick="skipCurrentReadAloudWord()" title="Skip current word if mic mishears">
                    <i class="fa-solid fa-forward-step"></i> Skip
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" onclick="resetLiveReadAloudChecker()">
                    <i class="fa-solid fa-rotate-left"></i> Reset
                  </button>
                </div>
                <div id="live-readaloud-stats-bar" class="mono-num" style="display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--secondary); background: var(--background); padding: 6px 9px; border-radius: 8px; border: 1px solid var(--border);">
                  <span>Progress: <strong>0 / ${refWordsCount}</strong></span>
                  <span style="color:#059669;">Correct: <strong>0</strong></span>
                  <span style="color:#dc2626;">Errors: <strong>0</strong></span>
                  <span style="color:var(--primary);">Accuracy: <strong>—</strong></span>
                </div>
                <div id="live-readaloud-alert-box" style="display: none; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.35); font-size: 11.5px; color: var(--secondary);"></div>
                <div id="live-readaloud-words-stage" style="padding: 9px 10px; border-radius: 9px; background: var(--background); border: 1px solid var(--border); font-size: 12.5px; line-height: 1.9; max-height: 130px; overflow-y: auto; display: flex; flex-wrap: wrap; gap: 4px; align-items: center;"></div>
                <div id="live-readaloud-result-summary" style="display: none; padding: 10px; border-radius: 9px; background: var(--background); border: 1px solid var(--border);"></div>
              </div>
            </div>

            <div id="rp-dictation-shorthand-pad-card" class="rp-dictation-panel-card">
              <div class="rp-dictation-panel-head">
                <span class="rp-dictation-panel-title"><i class="fa-solid fa-pen-nib" style="color: var(--primary);"></i> ${isLiveExamRender ? '2' : '4'}. Shorthand Notebook Pad Photo</span>
                <span id="shorthand-pad-upload-status" style="font-size: 10.5px; font-weight: 700; color: var(--text-muted);">${(window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl) ? 'Photo Ready' : 'Optional · Attach'}</span>
              </div>
              <div style="display: flex; flex-direction: column; gap: 10px; flex: 1;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <button type="button" class="btn btn-primary btn-sm" onclick="openShorthandPadCameraModal()" style="font-weight: 700;">
                    <i class="fa-solid fa-camera"></i> Open Live Camera
                  </button>
                  <label class="btn btn-secondary btn-sm" style="cursor: pointer; margin: 0; font-weight: 700;">
                    <i class="fa-solid fa-image"></i> Upload From Device
                    <input type="file" id="steno-pad-camera-input" accept="image/*" onchange="handleShorthandPadPhotoUpload(this)" style="display: none;">
                  </label>
                </div>
                <label id="shorthand-pad-dropzone" for="steno-pad-camera-input" ondragover="event.preventDefault(); this.classList.add('is-dragover');" ondragleave="this.classList.remove('is-dragover');" ondrop="event.preventDefault(); this.classList.remove('is-dragover'); if(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) handleShorthandPadPhotoUpload({ files: event.dataTransfer.files });" style="display: ${(window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl) ? 'none' : 'flex'}; flex-direction: column; align-items: center; justify-content: center; gap: 5px; flex: 1; min-height: 92px; padding: 14px 12px; border: 1.5px dashed var(--border); border-radius: 10px; background: var(--background); text-align: center; cursor: pointer; margin: 0; transition: border-color 0.16s ease, background-color 0.16s ease;">
                  <i class="fa-regular fa-images" style="font-size: 20px; color: var(--primary); opacity: 0.85;"></i>
                  <span style="font-size: 12px; font-weight: 700; color: var(--secondary);">Drop shorthand pad photo here, or click to browse</span>
                  <span style="font-size: 10.5px; color: var(--text-muted);">Attach a photo of your handwritten outlines for faculty review</span>
                </label>
                <div id="shorthand-pad-preview-strip" style="display: ${(window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl) ? 'flex' : 'none'}; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; background: var(--background); padding: 10px; border-radius: 10px; border: 1px solid var(--border);">
                  <div style="display: flex; align-items: center; gap: 10px; flex: 1; min-width: 200px;">
                    <img id="shorthand-pad-preview-img" src="${escapeHtml(typeof window.rpSanitizeUrl === 'function' ? window.rpSanitizeUrl(window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl || '', 'image') : (window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl || ''))}" onclick="openShorthandPadLightbox(this.src, 'Attached Shorthand Pad Preview')" style="height: 64px; width: auto; max-width: 100px; border-radius: 8px; border: 1px solid var(--border); object-fit: cover; cursor: zoom-in;" title="Click to zoom">
                    <div style="display: flex; flex-direction: column; gap: 5px; flex: 1;">
                      <span id="steno-pad-photo-status-text" style="font-size: 11.5px; color: var(--secondary); font-weight: 700;">Shorthand notebook photo ready.</span>
                      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <select id="shorthand-pad-diagnosis-tag" onchange="window.currentShorthandPadDiagnosis=this.value;" style="margin: 0; padding: 4px 7px; font-size: 11px; width: auto;">
                          <option value="Pending Mentor Review">Pending Mentor Review</option>
                          <option value="Outline Formation Issue">Outline Formation Issue</option>
                          <option value="Outline Misreading Issue">Outline Misreading Issue</option>
                          <option value="Vowel / Hook Omission">Vowel / Hook Omission</option>
                        </select>
                        <input type="text" id="shorthand-pad-student-note" class="form-control" placeholder="Optional note for Monitor..." style="flex: 1; min-width: 140px; margin: 0; padding: 4px 8px; font-size: 11px; min-height: 28px;">
                      </div>
                    </div>
                  </div>
                  <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <button type="button" id="btn-upload-shorthand-pad-server" class="btn btn-success btn-sm" style="font-weight: 800; padding: 6px 12px;" onclick="uploadShorthandPadToServer()">
                      <i class="fa-solid fa-cloud-arrow-up"></i> Upload
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="clearShorthandPadPhotoUpload()">Clear</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      const activeTestModalEl = document.getElementById('active-test-modal');
      if (activeTestModalEl) {
        activeTestModalEl.classList.remove('hidden');
        activeTestModalEl.style.display = 'flex';
      }
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('dictation-room');
      if (typeof window.hideInstantPortalActionLoader === 'function') {
        requestAnimationFrame(() => setTimeout(() => window.hideInstantPortalActionLoader(), 140));
      }
      window.resetLiveReadAloudChecker();
      if (!window.activeScheduledLiveTestObj && typeof populateExerciseHardWordsChips === 'function') {
        try {
          const initialWords = populateExerciseHardWordsChips(portalState.currentReferenceText || '');
          const hwCard = document.getElementById('stenoshala-exercise-hard-words-card');
          const hwBtn = document.getElementById('dictation-toggle-hard-words-btn');
          if (hwCard) hwCard.style.display = 'none';
          if (hwBtn) hwBtn.innerHTML = `<i class="fa-solid fa-eye"></i> Show Words (${initialWords.length})`;
        } catch (_hwInitErr) {}
      }

      if (mediaInfo.isDrive) {
        tryLoadDriveAudioIntoElement(effectiveInitialUrl, 'stenoshala-dictation-audio');
      }

      if (window.rpAudioCacheManager && typeof window.rpAudioCacheManager.prepareAndPrebuffer === 'function') {
        window.rpAudioCacheManager.prepareAndPrebuffer(item, audioFileUrl, window.activeDictationTrackQueue, window.activeDictationTrackIndex);
      }

      window.__rpOriginalDictationClip = { startSec: activeTrack.startSec || null, endSec: activeTrack.endSec || null };
      window.__rpYtDictationPlaying = false;
      window.__rpDictationScrubbing = false;
      if (window.__rpDictationVirtualProgress) {
        window.__rpDictationVirtualProgress.elapsedSec = 0;
        window.__rpDictationVirtualProgress.totalSec = 0;
        window.__rpDictationVirtualProgress.ytCurrentSec = 0;
        window.__rpDictationVirtualProgress.ytDurationSec = 0;
        window.__rpDictationVirtualProgress.lastTickMs = Date.now();
      }
      stopWordPauseYouTubeTimer();
      if (window.__rpWordPauseState) {
        window.__rpWordPauseState.fromWord = 1;
        window.__rpWordPauseState.toWord = refWordsCount || 0;
        window.__rpWordPauseState.targetWords = 0;
        window.__rpWordPauseState.startTrackIdx = 0;
        window.__rpWordPauseState.stopTrackIdx = Math.max(0, (window.activeDictationTrackQueue?.length || 1) - 1);
        window.__rpWordPauseState.startRelSec = 0;
        window.__rpWordPauseState.stopRelSec = null;
        window.__rpWordPauseState.startAtSec = null;
        window.__rpWordPauseState.stopAtSec = null;
        window.__rpWordPauseState.unifiedStartSec = 0;
        window.__rpWordPauseState.unifiedStopSec = null;
        window.__rpWordPauseState.totalUnifiedSec = null;
        window.__rpWordPauseState.wordsElapsed = 0;
        window.__rpWordPauseState.ttsWordsSpoken = 0;
        window.__rpWordPauseState.lastAudioTime = null;
        window.__rpWordPauseState.pausedAtLimit = false;
      }

      // Requirement #11: When a Live Test is active, apply Admin pre-set Audio Mode, WPM Speed, Fluctuation, Word Range & Reading Time,
      // strictly HIDE Hard Words, Word Range, View Transcription, Live Read-Aloud, Acoustics/Loop, Pyramid & WPM speed display,
      // while KEEPING Exam Hall Ambient Noise & Upload Shorthand Pad Photo fully usable!
      window._activeSurgeWpmDelta = 0;
      window.__rpLiveDictationStartedOnce = false;
      window.__rpLiveDictationCompletedOnce = false;
      window.__rpLiveDictationFallbackUnlocked = false;
      if (window.activeScheduledLiveTestObj) {
        const liveOv = window.activeScheduledLiveTestObj.customOverrides || {};
        // 1. Apply Admin pre-chosen word slice internally (NO Word Range UI or text displayed in Live Test Step 1 of 2!)
        if ((liveOv.wordFrom || liveOv.wordTo) && refWordsCount > 0) {
          const fW = Math.max(1, Math.min(refWordsCount, Number(liveOv.wordFrom) || 1));
          const tW = Math.max(fW, Math.min(refWordsCount, Number(liveOv.wordTo) || refWordsCount));
          if (window.__rpWordPauseState) {
            window.__rpWordPauseState.fromWord = fW;
            window.__rpWordPauseState.toWord = tW;
            window.__rpWordPauseState.targetWords = (fW > 1 || tW < refWordsCount) ? (tW - fW + 1) : 0;
            window.__rpWordPauseState.startTrackIdx = 0;
            window.__rpWordPauseState.stopTrackIdx = Math.max(0, (window.activeDictationTrackQueue?.length || 1) - 1);
            window.__rpWordPauseState.startAtSec = null;
            window.__rpWordPauseState.stopAtSec = null;
          }
          _syncWordPauseStateToUnifiedWindow();
          const rangeInfoLive = _getSelectedDictationRangeInfo();
          const statsBadge = document.getElementById('dictation-studio-word-stroke-stats');
          if (statsBadge && rangeInfoLive && rangeInfoLive.sliceText) {
            const activeW = rangeInfoLive.sliceWords.length;
            const activeS = rangeInfoLive.sliceText.length;
            statsBadge.textContent = `${activeW} Words · ${activeS} Strokes`;
          }
        }
        // 2. Apply Admin pre-chosen WPM Speed (clamped to playable source bounds if Official Audio is YouTube)
        if (liveOv.speedWpm && Number(liveOv.speedWpm) >= 40) {
          const isTtsOv = (liveOv.voiceMode || 'cloud_url') === 'human' || (liveOv.voiceMode || 'cloud_url') === 'computer';
          currentDictationWpm = clampDictationWpmForSource(Number(liveOv.speedWpm), window.detectedSourceAudioBaseWpm || 80, isYouTube, isTtsOv);
          syncDictationWpmOptionsAndBounds({ isYouTube, isTtsMode: isTtsOv });
          setSyncedTargetWpmPace(currentDictationWpm);
        }
        // 3. Apply Admin pre-chosen Fluctuation profile and start surge loop cleanly in Live Test
        const targetFluct = liveOv.fluctuationMode || 'off';
        const fluctChk = document.getElementById('dict-var-speed-chk');
        const fluctProf = document.getElementById('var-speed-fluctuation-profile');
        const hasFluctuation = Boolean(targetFluct && targetFluct !== 'off');
        if (hasFluctuation) {
          window.varSpeedFluctuationProfile = targetFluct;
          if (fluctProf) fluctProf.value = targetFluct;
        }
        if (fluctChk) fluctChk.checked = hasFluctuation;
        if (typeof window.toggleVariableSpeedDictationMode === 'function') {
          try { window.toggleVariableSpeedDictationMode(hasFluctuation, { silent: true }); } catch (_flErr) {}
        } else {
          window.isVariableSpeedDictationEnabled = hasFluctuation;
        }
        // 4. Disable Pyramid during Live Exam
        if (window.__pyramidDrillState) window.__pyramidDrillState.active = false;
        // 5. Apply Admin pre-chosen Audio Voice Mode WITHOUT clobbering existing cropped/merged cloud mount!
        const targetVoiceMode = liveOv.voiceMode || 'cloud_url';
        const voiceSel = document.getElementById('tts-voice-mode-select');
        if (voiceSel) {
          voiceSel.value = targetVoiceMode;
          if (typeof handlePassageSynthSourceModeChange === 'function') {
            try {
              handlePassageSynthSourceModeChange(targetVoiceMode, {
                skipAutoPlay: true,
                skipReloadIfCloudReady: targetVoiceMode === 'cloud_url'
              });
            } catch (_vmErr) {}
          }
        }
        // 6. Strictly HIDE Hard Words, Speed Switcher/Stepper, Voice Mode Switcher, Acoustics/Loop, Pyramid, Fluctuation, Word Range, View Transcription, Live Read-Aloud, and Rewind
        // KEEP the Live Moving Progress Bar, Elapsed/Total Time, Player Status Pill, and READ-ONLY Set Speed Badge clearly visible!
        const hideSelectors = [
          '#dictation-toggle-hard-words-btn',
          '#stenoshala-exercise-hard-words-card',
          '#rp-dictation-speed-voice-controls',
          '#rp-dictation-wpm-stepper-box',
          '#stenoshala-snap-range-hint',
          '#rp-dictation-advanced-details',
          '#stenoshala-advanced-acoustics-drawer',
          '#rp-dictation-practice-tools-grid',
          '#rp-dictation-word-range-card',
          '#btn-toggle-dictation-transcription',
          '#dictation-transcription-viewer-body',
          '#pyramid-drill-toggle-btn',
          '#stenoshala-stop-btn',
          '#stenoshala-replay-btn',
          '#stenoshala-rewind-3s-btn'
        ];
        hideSelectors.forEach(sel => {
          const el = document.querySelector(sel);
          if (el) el.style.display = 'none';
        });

        // Switch studio shell cleanly into single-column Live Exam layout so zero empty columns remain
        const studioShellEl = document.querySelector('.rp-dictation-studio-shell');
        if (studioShellEl) studioShellEl.classList.add('is-live-exam-mode');

        // Show ONLY the configured WPM speed badge (read-only) & make the live progress bar read-only visual status
        const lockedSpeedEl = document.getElementById('rp-live-locked-speed-badge');
        if (lockedSpeedEl) {
          lockedSpeedEl.style.display = 'inline-flex';
          lockedSpeedEl.textContent = `Speed: ${currentDictationWpm || 80} WPM`;
        }
        const liveScrubInput = document.getElementById('stenoshala-trimmed-scrub-bar');
        if (liveScrubInput) {
          liveScrubInput.disabled = false;
          liveScrubInput.setAttribute('aria-readonly', 'true');
          liveScrubInput.tabIndex = -1;
          liveScrubInput.style.pointerEvents = 'none';
          liveScrubInput.style.opacity = '1';
          liveScrubInput.style.cursor = 'default';
          liveScrubInput.title = 'Live dictation progress (read-only)';
        }

        // Keep Exam Hall Ambient Noise (#rp-dictation-exam-hall-noise-card) & Upload Shorthand Pad Photo (#rp-dictation-shorthand-pad-card) VISIBLE & ACTIVE!
        const examNoiseCard = document.getElementById('rp-dictation-exam-hall-noise-card');
        if (examNoiseCard) examNoiseCard.style.display = 'flex';
        const padCard = document.getElementById('rp-dictation-shorthand-pad-card');
        if (padCard) padCard.style.display = 'flex';

        const mainWrap = document.getElementById('test-main-body-container');
        if (mainWrap) {
          const lockBanner = document.createElement('div');
          lockBanner.id = 'rp-live-exam-strict-lock-banner';
          lockBanner.style.cssText = 'background:rgba(220,38,38,0.1); border:1px solid rgba(220,38,38,0.45); color:#dc2626; padding:9px 14px; border-radius:10px; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;';
          lockBanner.innerHTML = `<span><i class="fa-solid fa-lock"></i> LIVE EXAM MODE — Set Speed: <strong>${currentDictationWpm || 80} WPM</strong> (Locked by Admin)</span><span style="font-size:11px; color:var(--text-muted);">Live Progress Bar, Exam Hall Noise &amp; Shorthand Pad Upload Active</span>`;
          const firstChild = mainWrap.firstElementChild;
          if (firstChild) firstChild.insertBefore(lockBanner, firstChild.firstChild);
        }
      }

      const dictAudioEl = document.getElementById('stenoshala-dictation-audio');
      if (dictAudioEl) {
        bindWordPauseToHtml5Audio(dictAudioEl);
        if (typeof window._attachAudioStallRecoveryWatchdog === 'function') {
          window._attachAudioStallRecoveryWatchdog(dictAudioEl, effectiveInitialUrl);
        }
        if (typeof window.bindHtml5MediaClipBounds === 'function') {
          window.bindHtml5MediaClipBounds(dictAudioEl, activeTrack.startSec, activeTrack.endSec, () => {
            if (Array.isArray(window.activeDictationTrackQueue) && window.activeDictationTrackIndex + 1 < window.activeDictationTrackQueue.length) {
              switchDictationMergedTrack(window.activeDictationTrackIndex + 1, true);
            } else if (window.activeScheduledLiveTestObj) {
              if (typeof window._markLiveDictationCompletedOnce === 'function') window._markLiveDictationCompletedOnce();
            } else if (activeTrack.endSec !== null) {
              showToast(`⏹️ Reached dictation end time (${activeTrack.endLabel}).`);
            }
          });
        }
        const onMetaOrDur = () => {
          if (dictAudioEl.duration && isFinite(dictAudioEl.duration) && dictAudioEl.duration > 0.5) {
            const curDur = dictAudioEl.duration;
            const prevHandled = Number(dictAudioEl._rpLastHandledDuration || 0);
            if (Math.abs(curDur - prevHandled) > 0.35) {
              dictAudioEl._rpLastHandledDuration = curDur;
              if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
              window.__rpMergedTrackRawDurations[Number(window.activeDictationTrackIndex || 0)] = curDur;
              _syncWordPauseStateToUnifiedWindow();
              const uniNow = _getUnifiedDictationQueueAndDurations(dictAudioEl);
              const effDur = uniNow && uniNow.totalUnifiedSec > 8 ? uniNow.totalUnifiedSec : curDur;
              const isInitialTrack0Unstarted = Number(window.activeDictationTrackIndex || 0) === 0
                && !window.__rpSessionBaseWpmLocked
                && !window.__rpUserManuallyChangedWpm
                && !window.__rpAudioBaseWpmExplicit
                && !window.activeScheduledLiveTestObj
                && dictAudioEl.dataset.rpSessionStarted !== 'true';
              if (effDur > 8 && isInitialTrack0Unstarted) {
                window.detectedSourceAudioBaseWpm = detectBaseWpmFromAudioItem(item, effDur);
                window.__rpSessionBaseWpmLocked = true;
                syncDictationWpmOptionsAndBounds({ preferBaseWpm: true });
                _reapplyAuthoritativeDictationSpeed('initial_meta_calibrated');
              }
            }
          }
          _reapplyAuthoritativeDictationSpeed('meta_or_dur');
          if (typeof window.updateDictationClipDurationDisplay === 'function') {
            window.updateDictationClipDurationDisplay(dictAudioEl);
          }
        };
        dictAudioEl.addEventListener('loadedmetadata', onMetaOrDur);
        dictAudioEl.addEventListener('durationchange', onMetaOrDur);
        const reapplyDictRate = () => {
          if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
            window.applyCurrentWpmSurgeRate(false);
          } else {
            _reapplyAuthoritativeDictationSpeed('audio_event');
          }
        };
        dictAudioEl.addEventListener('canplay', reapplyDictRate);
        dictAudioEl.addEventListener('ratechange', () => {
          if (dictAudioEl.dataset.rpEnforcingRate === 'true') return;
          const authRate = _getAuthoritativeDictationPlaybackRate();
          if (Math.abs(Number(dictAudioEl.playbackRate || 1) - authRate) > 0.004) {
            _reapplyAuthoritativeDictationSpeed('ratechange_restore');
          }
        });
        dictAudioEl.addEventListener('playing', () => {
          window.ensureDictationProgressTicker();
          reapplyDictRate();
          window.updateDictationClipDurationDisplay(dictAudioEl);
        });
        dictAudioEl.addEventListener('timeupdate', () => {
          if (typeof window.updateDictationClipDurationDisplay === 'function') {
            window.updateDictationClipDurationDisplay(dictAudioEl);
          }
          const nowSaveMs = Date.now();
          if (!dictAudioEl._rpLastSessionSaveMs || (nowSaveMs - dictAudioEl._rpLastSessionSaveMs) > 2000) {
            dictAudioEl._rpLastSessionSaveMs = nowSaveMs;
            _saveActiveAudioSessionState();
          }
        });
        dictAudioEl.addEventListener('error', async () => {
          if (mediaInfo.isDrive && dictAudioEl.dataset.rpDriveTriedOnError !== 'true') {
            dictAudioEl.dataset.rpDriveTriedOnError = 'true';
            const recovered = await tryLoadDriveAudioIntoElement(effectiveInitialUrl, 'stenoshala-dictation-audio', { forceReplaceOnError: true });
            if (recovered) return;
          }
          const driveFb = document.getElementById('stenoshala-drive-mp3-fallback');
          if (driveFb) {
            driveFb.style.display = 'block';
          }
          dictAudioEl.dataset.useTtsFallback = 'true';
          window.__rpLiveDictationFallbackUnlocked = true;
          if (typeof window.syncTranscribeNowButtonState === 'function') window.syncTranscribeNowButtonState();
          const statusBadge = document.getElementById('stenoshala-audio-verify-status');
          if (statusBadge) {
            statusBadge.style.color = '#2563eb';
            statusBadge.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> Ready with Smart Voice Dictation (${currentDictationWpm || 80} WPM) — Click Play`;
          }
        });
        // Eagerly kick off full audio download on modal open when a stream URL is attached
        if (isDirectMediaUrl && dictAudioEl.readyState === 0) {
          try { dictAudioEl.load(); } catch (_preloadErr) {}
        }
      }
      window.ensureDictationProgressTicker();
      const hasLiveSpeedOv = Number(window.activeScheduledLiveTestObj?.customOverrides?.speedWpm || 0) >= 40;
      const keepExistingSavedSpeed = Boolean(savedAudioSession && savedAudioSession.targetWpm >= 40);
      syncDictationWpmOptionsAndBounds({ preferBaseWpm: !hasLiveSpeedOv && !keepExistingSavedSpeed });
      window.updateDictationClipDurationDisplay(dictAudioEl);
      if (window.isAudioSpeedSyncedWithWpm !== false) {
        setAudioSpeed((currentDictationWpm || initialWpmBounds.defaultWpm) / Math.max(40, window.detectedSourceAudioBaseWpm || 80), null, currentDictationWpm || initialWpmBounds.defaultWpm, { silent: true });
      }
      syncTranscribeNowButtonState();
      if (savedAudioSession && savedAudioSession.trackIndex > 0 && Array.isArray(window.activeDictationTrackQueue) && savedAudioSession.trackIndex < window.activeDictationTrackQueue.length && typeof window.switchDictationMergedTrack === 'function') {
        window.switchDictationMergedTrack(savedAudioSession.trackIndex, false, Math.max(0, Number(savedAudioSession.currentTimeSec || 0)), { preserveWordState: true });
      }
    
  try { portalHooks.emit('afterAudioDictationStart', ...arguments); } catch (_hk) {}
      } finally {
        releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
}

window.switchDictationMergedTrack = function(nextIdx, autoPlayNow = true, seekOffsetWithinTrackSec = 0, switchOpts = {}) {
      const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
      if (!queue.length) return;
      if (nextIdx < 0 || nextIdx >= queue.length) {
        showToast(nextIdx >= queue.length ? '✅ Completed all merged dictation tracks.' : 'Already at Part 1.');
        return;
      }
      window.activeDictationTrackIndex = nextIdx;
      window.__rpYtAdvancingTrack = null;
      const tr = queue[nextIdx];
      window.__rpOriginalDictationClip = { startSec: tr.startSec !== undefined ? tr.startSec : null, endSec: tr.endSec !== undefined ? tr.endSec : null };
      const stWp = window.__rpWordPauseState;
      const hasWordRangeWindow = Boolean(stWp && (stWp.stopAtSec !== null || (stWp.fromWord > 1)));
      const effectiveRelOffset = (seekOffsetWithinTrackSec && seekOffsetWithinTrackSec > 0)
        ? Number(seekOffsetWithinTrackSec)
        : ((hasWordRangeWindow && Number(stWp.startTrackIdx) === nextIdx && isFinite(stWp.startRelSec)) ? Number(stWp.startRelSec) : 0);

      if (window.__rpDictationVirtualProgress) {
        window.__rpDictationVirtualProgress.elapsedSec = Math.max(0, effectiveRelOffset);
        window.__rpDictationVirtualProgress.ytCurrentSec = 0;
        window.__rpDictationVirtualProgress.ytDurationSec = 0;
        window.__rpDictationVirtualProgress.ytLastDeliveredAtMs = 0;
        window.__rpDictationVirtualProgress.lastTickMs = Date.now();
      }
      const mount = document.getElementById('stenoshala-dynamic-media-mount');
      const labelEl = document.getElementById('stenoshala-active-track-label');
      const clipBadge = document.getElementById('stenoshala-active-clip-badge');
      const statusBadge = document.getElementById('stenoshala-audio-verify-status');
      if (labelEl) labelEl.textContent = `Part ${nextIdx + 1} of ${queue.length}: ${tr.title || ('Part ' + (nextIdx + 1))}`;
      if (clipBadge) clipBadge.textContent = (tr.startSec !== null || tr.endSec !== null) ? `✂️ ${tr.startLabel || '00:00'} – ${tr.endLabel || 'End'}` : 'Full Track';

      const mediaInfo = classifyAndConvertVoiceMediaUrl(tr.url);
      const effTrackStart = (tr.startSec !== null && tr.startSec > 0 ? tr.startSec : 0) + Math.max(0, effectiveRelOffset);
      const ytClipQuery = typeof window.buildYouTubeClipQueryParams === 'function'
        ? window.buildYouTubeClipQueryParams(effTrackStart > 0 ? effTrackStart : tr.startSec, tr.endSec)
        : '';
      window.currentAdminAudioCloudUrl = tr.url;
      _prebufferNextMergedTrack(nextIdx);

      if (mount) {
        if (mediaInfo.isYouTube && mediaInfo.ytVideoId) {
          window.__rpYtDictationPlaying = Boolean(autoPlayNow);
          mount.innerHTML = `
            <iframe id="stenoshala-youtube-audio" data-yt-id="${mediaInfo.ytVideoId}" src="https://www.youtube.com/embed/${mediaInfo.ytVideoId}?autoplay=${autoPlayNow ? '1' : '0'}&enablejsapi=1&vq=tiny&playsinline=1&controls=0${ytClipQuery}&origin=${encodeURIComponent(window.location.origin)}" style="width:1px; height:1px; opacity:0; position:absolute; pointer-events:none; border:none;" allow="autoplay"></iframe>
          `;
          if (autoPlayNow) {
            startWordPauseYouTubeTimer();
            if (effTrackStart > 0) {
              setTimeout(() => {
                if (window.__rpYtDictationPlaying) sendYouTubeAudioCommand('seekTo', [Math.floor(effTrackStart), true]);
              }, 650);
            }
          }
        } else {
          const initialSrc = tr._cachedDataUrl ? tr._cachedDataUrl : mediaInfo.streamUrl;
          mount.innerHTML = `
            <audio id="stenoshala-dictation-audio" preload="auto" data-video-converted-to-audio="${mediaInfo.isVideoConverted ? 'true' : 'false'}" controlsList="nodownload" oncontextmenu="return false;" style="display:none;">
              <source src="${escapeHtml(initialSrc)}">
            </audio>
          `;
          const el = document.getElementById('stenoshala-dictation-audio');
          if (el) {
            if (mediaInfo.isDrive && !tr._cachedDataUrl) {
              if (autoPlayNow) el.dataset.rpAutoPlayWhenReady = 'true';
              tryLoadDriveAudioIntoElement(tr.url, 'stenoshala-dictation-audio');
            }
            if (effectiveRelOffset > 0 && effTrackStart > 0.2) {
              el.dataset.pendingWordRangeSeekSec = String(effTrackStart);
            }
            bindWordPauseToHtml5Audio(el);
            if (typeof window._attachAudioStallRecoveryWatchdog === 'function') {
              window._attachAudioStallRecoveryWatchdog(el, tr.url);
            }
            el.addEventListener('loadedmetadata', () => {
              if (isFinite(el.duration) && el.duration > 0.5) {
                if (!Array.isArray(window.__rpMergedTrackRawDurations)) window.__rpMergedTrackRawDurations = [];
                window.__rpMergedTrackRawDurations[nextIdx] = el.duration;
                _syncWordPauseStateToUnifiedWindow();
              }
              const targetSeek = (effectiveRelOffset > 0 && el.readyState >= 1) ? effTrackStart : ((tr.startSec !== null && tr.startSec > 0) ? tr.startSec : 0);
              if (targetSeek > 0.1 && el.readyState >= 1) {
                try { el.currentTime = targetSeek; } catch (_s) {}
              }
              _reapplyAuthoritativeDictationSpeed('track_switch_meta');
              window.updateDictationClipDurationDisplay(el);
            });
            el.addEventListener('durationchange', () => window.updateDictationClipDurationDisplay(el));
            el.addEventListener('timeupdate', () => window.updateDictationClipDurationDisplay(el));
            el.addEventListener('ratechange', () => {
              if (el.dataset.rpEnforcingRate === 'true') return;
              const authRate = _getAuthoritativeDictationPlaybackRate();
              if (Math.abs(Number(el.playbackRate || 1) - authRate) > 0.004) {
                _reapplyAuthoritativeDictationSpeed('track_ratechange_restore');
              }
            });
            el.addEventListener('playing', () => {
              if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
                window.applyCurrentWpmSurgeRate(false);
              } else {
                _reapplyAuthoritativeDictationSpeed('track_playing');
              }
            });
            el.addEventListener('error', async () => {
              if (mediaInfo.isDrive && el.dataset.rpDriveTriedOnError !== 'true') {
                el.dataset.rpDriveTriedOnError = 'true';
                const recovered = await tryLoadDriveAudioIntoElement(tr.url, 'stenoshala-dictation-audio', { forceReplaceOnError: true });
                if (recovered) return;
              }
            });
            if (typeof window.bindHtml5MediaClipBounds === 'function') {
              window.bindHtml5MediaClipBounds(el, tr.startSec, tr.endSec, () => {
                if (window.activeDictationTrackIndex + 1 < queue.length) {
                  window.switchDictationMergedTrack(window.activeDictationTrackIndex + 1, true, 0, { preserveWordState: true });
                } else if (window.activeScheduledLiveTestObj) {
                  if (typeof window._markLiveDictationCompletedOnce === 'function') window._markLiveDictationCompletedOnce();
                } else {
                  showToast('✅ Completed merged audio dictation!');
                }
              });
            }
            window.ensureDictationProgressTicker();
            _reapplyAuthoritativeDictationSpeed('track_switch_init');
            _saveActiveAudioSessionState();
            if (autoPlayNow) {
              if (effTrackStart > 0.2) {
                el.dataset.rpPrevMuted = el.muted ? 'true' : 'false';
                el.muted = true;
                el.dataset.rpClipSeekMuted = 'true';
              }
              el.dataset.rpUserPaused = 'false';
              el.dataset.rpSessionStarted = 'true';
              el.dataset.skipNextAutoBeep = 'true';
              el.play().catch(() => {});
            }
          }
        }
      }
      if (statusBadge && (!window.activeScheduledLiveTestObj || !autoPlayNow)) {
        statusBadge.style.color = '#059669';
        statusBadge.innerHTML = autoPlayNow
          ? `<i class="fa-solid fa-volume-high"></i> Playing (${currentDictationWpm || 80} WPM)`
          : `<i class="fa-solid fa-circle-check"></i> Audio Stream Ready`;
      }
      syncDictationWpmOptionsAndBounds({ isYouTube: Boolean(mediaInfo.isYouTube && mediaInfo.ytVideoId) });
      window.updateDictationClipDurationDisplay(document.getElementById('stenoshala-dictation-audio'));
    };

export let synthMediaRecorder = null;

export let synthRecordedChunks = [];

export let synthRecordInterval = null;

export let synthRecordSeconds = 0;

window.lastRecordedSynthAudioBlobUrl = '';

export function handlePassageSynthSourceModeChange(mode, options = {}) {
      const skipAutoPlay = Boolean(options && options.skipAutoPlay);
      const skipReloadIfCloudReady = Boolean(options && options.skipReloadIfCloudReady);
      const cloudPanel = document.getElementById('synth-cloud-url-panel');
      const micPanel = document.getElementById('synth-record-mic-panel');
      if (cloudPanel) cloudPanel.style.display = mode === 'cloud_url' ? 'flex' : 'none';
      if (micPanel) micPanel.style.display = mode === 'record_mic' ? 'flex' : 'none';
      const statusBadge = document.getElementById('tts-live-status-badge');
      const existingDictAudio = document.getElementById('stenoshala-dictation-audio');
      const wasAlreadyPlaying = Boolean(
        (existingDictAudio && !existingDictAudio.paused && !existingDictAudio.ended) ||
        ('speechSynthesis' in window && window.speechSynthesis.speaking)
      );
      const shouldAutoPlayCloud = !skipAutoPlay && wasAlreadyPlaying;
      if (statusBadge) {
        const labels = {
          human: 'Human Voice Ready',
          computer: 'Computer Voice Ready',
          cloud_url: shouldAutoPlayCloud ? 'Playing Admin Cloud Audio' : 'Admin Cloud Audio Ready',
          record_mic: 'Mic Recorder Ready'
        };
        statusBadge.innerText = labels[mode] || 'Ready';
      }
      // Load Uploaded Cloud Audio without auto-playing until user clicks Play (unless already actively playing)
      if (mode === 'cloud_url') {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        if (skipReloadIfCloudReady) {
          const existingEl = document.getElementById('stenoshala-dictation-audio') || document.getElementById('stenoshala-youtube-audio');
          if (existingEl) {
            syncDictationWpmOptionsAndBounds();
            return;
          }
        }
        loadAndPlayCloudMediaInSynthesizer(shouldAutoPlayCloud, true);
      }
      syncDictationWpmOptionsAndBounds();
    }

export function loadAndPlayCloudMediaInSynthesizer(autoPlayNow = true, preferAdminUrl = false) {
      const urlInp = document.getElementById('synth-cloud-media-url-input');
      const customTypedUrl = urlInp ? urlInp.value.trim() : '';
      const rawUrl = preferAdminUrl
        ? (window.currentAdminAudioCloudUrl || customTypedUrl || window.lastRecordedSynthAudioBlobUrl || '')
        : (customTypedUrl || window.currentAdminAudioCloudUrl || window.lastRecordedSynthAudioBlobUrl || '');

      if (!rawUrl) {
        // Fallback to existing playable media element if mounted, otherwise directly use Speech Synthesis
        // (avoids bouncing back into cloud_url mode and overflowing the call stack).
        const ytIframe = document.getElementById('stenoshala-youtube-audio');
        const dictAudio = document.getElementById('stenoshala-dictation-audio');
        const hasPlayableEl = Boolean(ytIframe) || Boolean(
          dictAudio && !dictAudio.dataset.useTtsFallback && (
            /^https?:\/\//i.test((dictAudio.querySelector('source')?.getAttribute('src') || dictAudio.getAttribute('src') || '')) ||
            (dictAudio.querySelector('source')?.getAttribute('src') || dictAudio.getAttribute('src') || '').startsWith('data:audio') ||
            (dictAudio.querySelector('source')?.getAttribute('src') || dictAudio.getAttribute('src') || '').startsWith('blob:')
          )
        );
        if (hasPlayableEl) {
          if (autoPlayNow) playOrVerifyStenoshalaDictationAudio('play');
        } else if (autoPlayNow) {
          startTtsDictationSpeech({ forceSpeechSynthesis: true });
        }
        return;
      }

      const mediaInfo = classifyAndConvertVoiceMediaUrl(rawUrl);
      if (!mediaInfo.isValidMedia) {
        showToast('⚠️ Invalid URL. Paste a valid https:// link from YouTube, Drive, GitHub, Supabase, or direct audio/video.');
        return;
      }

      const queue = Array.isArray(window.activeDictationTrackQueue) ? window.activeDictationTrackQueue : [];
      const activeTr = queue[window.activeDictationTrackIndex || 0] || window.__rpOriginalDictationClip || {};
      const activeStartSec = activeTr.startSec !== undefined ? activeTr.startSec : null;
      const activeEndSec = activeTr.endSec !== undefined ? activeTr.endSec : null;
      const ytClipQuery = typeof window.buildYouTubeClipQueryParams === 'function'
        ? window.buildYouTubeClipQueryParams(activeStartSec, activeEndSec)
        : '';

      const mount = document.getElementById('stenoshala-dynamic-media-mount');
      const verifyBadge = document.getElementById('stenoshala-audio-verify-status');
      const synthBadge = document.getElementById('tts-live-status-badge');
      const adminCloudText = document.getElementById('synth-admin-cloud-status-text');

      if (adminCloudText) {
        const isAdminSource = rawUrl === window.currentAdminAudioCloudUrl;
        adminCloudText.innerText = isAdminSource
          ? `Playing Admin's Uploaded Cloud Audio (${mediaInfo.label})`
          : `Playing Custom Cloud Audio (${mediaInfo.label})`;
      }
      if (verifyBadge) {
        verifyBadge.style.color = '#059669';
        verifyBadge.innerHTML = `<i class="fa-solid fa-wave-square"></i> ${mediaInfo.label}`;
      }
      if (synthBadge) {
        synthBadge.style.color = '#059669';
        synthBadge.innerText = mediaInfo.isVideoConverted ? '🎬→🔊 Video Converted to Audio' : '🔊 Cloud Audio Playing';
      }

      if (mount) {
        stopOtherDictationSources('none');
        if (mediaInfo.isYouTube && mediaInfo.ytVideoId) {
          mount.innerHTML = `
            <iframe id="stenoshala-youtube-audio" data-yt-id="${mediaInfo.ytVideoId}" src="https://www.youtube.com/embed/${mediaInfo.ytVideoId}?autoplay=${autoPlayNow ? '1' : '0'}&enablejsapi=1&vq=tiny&playsinline=1&controls=0${ytClipQuery}&origin=${encodeURIComponent(window.location.origin)}" style="width:1px; height:1px; opacity:0; position:absolute; pointer-events:none; border:none;" allow="autoplay"></iframe>
          `;
          window.__rpYtDictationPlaying = Boolean(autoPlayNow);
          window.__rpYtAdvancingTrack = null;
          if (autoPlayNow) startWordPauseYouTubeTimer();
        } else {
          const preCachedSrc = activeTr._cachedDataUrl
            || (window.rpAudioCacheManager && typeof window.rpAudioCacheManager.getCachedBlobUrl === 'function' && window.rpAudioCacheManager.getCachedBlobUrl(mediaInfo.streamUrl))
            || mediaInfo.streamUrl;
          mount.innerHTML = `
            <audio id="stenoshala-dictation-audio" preload="auto" data-video-converted-to-audio="${mediaInfo.isVideoConverted ? 'true' : 'false'}" controlsList="nodownload" oncontextmenu="return false;" style="display:none;" src="${escapeHtml(preCachedSrc)}"></audio>
          `;
          if (mediaInfo.isDrive && !activeTr._cachedDataUrl) tryLoadDriveAudioIntoElement(rawUrl, 'stenoshala-dictation-audio');
          const audioEl = document.getElementById('stenoshala-dictation-audio');
          if (audioEl) {
            bindWordPauseToHtml5Audio(audioEl);
            if (typeof window._attachAudioStallRecoveryWatchdog === 'function') {
              window._attachAudioStallRecoveryWatchdog(audioEl, rawUrl);
            }
            audioEl.addEventListener('ratechange', () => {
              if (audioEl.dataset.rpEnforcingRate === 'true') return;
              const authRate = _getAuthoritativeDictationPlaybackRate();
              if (Math.abs(Number(audioEl.playbackRate || 1) - authRate) > 0.004) {
                _reapplyAuthoritativeDictationSpeed('cloud_ratechange');
              }
            });
            audioEl.addEventListener('playing', () => {
              if (window.isVariableSpeedDictationEnabled && typeof window.applyCurrentWpmSurgeRate === 'function') {
                window.applyCurrentWpmSurgeRate(false);
              } else {
                _reapplyAuthoritativeDictationSpeed('cloud_playing');
              }
            });
            if (typeof window.bindHtml5MediaClipBounds === 'function') {
              window.bindHtml5MediaClipBounds(audioEl, activeStartSec, activeEndSec, () => {
                if (Array.isArray(window.activeDictationTrackQueue) && window.activeDictationTrackIndex + 1 < window.activeDictationTrackQueue.length) {
                  window.switchDictationMergedTrack(window.activeDictationTrackIndex + 1, true);
                } else if (window.activeScheduledLiveTestObj) {
                  if (typeof window._markLiveDictationCompletedOnce === 'function') window._markLiveDictationCompletedOnce();
                }
              });
            }
            audioEl.addEventListener('loadedmetadata', () => {
              _reapplyAuthoritativeDictationSpeed('cloud_meta');
              window.updateDictationClipDurationDisplay(audioEl);
            });
            audioEl.addEventListener('durationchange', () => window.updateDictationClipDurationDisplay(audioEl));
            audioEl.addEventListener('timeupdate', () => window.updateDictationClipDurationDisplay(audioEl));
            audioEl.onerror = () => {
              if (mediaInfo.isDrive && audioEl.dataset.rpDriveTriedOnError !== 'true') {
                audioEl.dataset.rpDriveTriedOnError = 'true';
                tryLoadDriveAudioIntoElement(rawUrl, 'stenoshala-dictation-audio', { forceReplaceOnError: true });
              }
            };
            window.ensureDictationProgressTicker();
            _reapplyAuthoritativeDictationSpeed('cloud_init');
            if (autoPlayNow) {
              const wBoundsNow = _getWordControlBounds();
              if (wBoundsNow && wBoundsNow.hasRangeRestriction && typeof window.playDictationWordRange === 'function') {
                window.playDictationWordRange(false);
              } else {
                if (activeStartSec && activeStartSec > 0.2) {
                  audioEl.dataset.rpPrevMuted = audioEl.muted ? 'true' : 'false';
                  audioEl.muted = true;
                  audioEl.dataset.rpClipSeekMuted = 'true';
                }
                audioEl.dataset.rpUserPaused = 'false';
                audioEl.dataset.rpSessionStarted = 'true';
                audioEl.dataset.skipNextAutoBeep = 'true';
                audioEl.play().catch(() => {});
              }
            }
          }
        }
      }

      syncDictationWpmOptionsAndBounds({ isYouTube: Boolean(mediaInfo.isYouTube && mediaInfo.ytVideoId), isTtsMode: false });
      if (autoPlayNow) showToast(`🔊 Playing ${mediaInfo.label}`);
    }

export function stopSynthMicRecording(silentAbort = false) {
      if (synthRecordInterval) {
        clearInterval(synthRecordInterval);
        synthRecordInterval = null;
      }
      if (synthMediaRecorder && synthMediaRecorder.state !== 'inactive') {
        if (silentAbort) {
          synthRecordedChunks = [];
        }
        try { synthMediaRecorder.stop(); } catch (e) {}
      }
      const startBtn = document.getElementById('btn-synth-mic-start');
      const stopBtn = document.getElementById('btn-synth-mic-stop');
      if (startBtn) startBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
    }

export let pendingTranscriptionSourceType = 'audio';

export function closeTranscribeExamSelector() {
      const modal = document.getElementById('transcribe-exam-select-modal');
      if (modal) modal.style.display = 'none';
    }

export let currentDictationWpm = 80;

export let activeTtsUtterance = null;

function _splitTtsTextIntoSafeChunks(passageText, maxWordsPerChunk = 13) {
      const sentences = String(passageText || '').trim().match(/[^.!?।\n]+[.!?।]*|\S[^.!?।\n]*/g) || [String(passageText || '')];
      const chunks = [];
      sentences.forEach((rawS) => {
        const s = String(rawS || '').trim();
        if (!s) return;
        const words = s.split(/\s+/).filter(Boolean);
        if (words.length <= maxWordsPerChunk) {
          chunks.push({ text: s, wordCount: words.length });
        } else {
          for (let i = 0; i < words.length; i += maxWordsPerChunk) {
            const sub = words.slice(i, i + maxWordsPerChunk);
            if (sub.length > 0) chunks.push({ text: sub.join(' '), wordCount: sub.length });
          }
        }
      });
      return chunks;
    }

window.__rpTtsQueueState = {
      active: false,
      paused: false,
      chunks: [],
      index: 0,
      spokenWords: 0,
      totalWords: 0,
      keepaliveId: null,
      speakNext: null
    };

window._resumeChunkedTtsNextIfIdle = function() {
      const q = window.__rpTtsQueueState;
      if (!q || !q.active || q.paused) return;
      if ('speechSynthesis' in window && !window.speechSynthesis.speaking && typeof q.speakNext === 'function') {
        q.speakNext();
      }
    };

window._seekChunkedTtsToFraction = function(frac) {
      const q = window.__rpTtsQueueState;
      if (!q || !Array.isArray(q.chunks) || q.chunks.length === 0) return;
      const clampedFrac = Math.max(0, Math.min(0.999, Number(frac) || 0));
      const targetChunkIdx = Math.min(q.chunks.length - 1, Math.floor(clampedFrac * q.chunks.length));
      let wordsBefore = 0;
      for (let i = 0; i < targetChunkIdx; i++) wordsBefore += (q.chunks[i]?.wordCount || 0);
      q.index = targetChunkIdx;
      q.spokenWords = wordsBefore;
      if (window.__rpDictationVirtualProgress) {
        const vp = window.__rpDictationVirtualProgress;
        vp.elapsedSec = clampedFrac * (vp.totalSec || 1);
        vp.lastTickMs = Date.now();
      }
      if (q.active && !q.paused && typeof q.speakNext === 'function') {
        try { window.speechSynthesis.cancel(); } catch (_c) {}
        setTimeout(() => {
          if (q.active && !q.paused) q.speakNext();
        }, 30);
      }
    };

function _speakPassageInSafeChunks(passageText, cfg = {}) {
      if (!('speechSynthesis' in window)) return;
      const mySession = (window.__rpTtsSessionToken = (window.__rpTtsSessionToken || 0) + 1);
      if (window.__rpTtsQueueState && window.__rpTtsQueueState.keepaliveId) {
        clearInterval(window.__rpTtsQueueState.keepaliveId);
        window.__rpTtsQueueState.keepaliveId = null;
      }
      try { window.speechSynthesis.cancel(); } catch (_cErr) {}

      const chunks = _splitTtsTextIntoSafeChunks(passageText, 12);
      if (chunks.length === 0) return;

      const totalWords = chunks.reduce((acc, ch) => acc + ch.wordCount, 0);
      const baseWpm = Math.max(40, Math.min(250, Number(cfg.baseWpm || currentDictationWpm || 80)));
      const voiceMode = cfg.voiceMode || 'human';
      const isMultiSpeaker = Boolean(cfg.isMultiSpeaker);
      const roles = Array.isArray(cfg.roles) ? cfg.roles : [];
      const statusBadge = document.getElementById('tts-live-status-badge');
      const mainVerifyBadge = document.getElementById('stenoshala-audio-verify-status');
      const speakerBadge = document.getElementById('var-speed-live-readout-badge');

      const estSec = Math.max(4, (totalWords / baseWpm) * 60);
      const vp = window.__rpDictationVirtualProgress;
      if (vp) {
        vp.mode = 'tts';
        vp.elapsedSec = 0;
        vp.totalSec = estSec;
        vp.lastTickMs = Date.now();
      }

      const qState = window.__rpTtsQueueState;
      qState.active = true;
      qState.paused = false;
      qState.chunks = chunks;
      qState.index = 0;
      qState.spokenWords = 0;
      qState.totalWords = totalWords;

      const voices = window.speechSynthesis.getVoices() || [];
      const hasDevanagari = /[\u0900-\u097F]/.test(passageText);
      const enVoices = voices.filter(v => String(v.lang || '').toLowerCase().startsWith(hasDevanagari ? 'hi' : 'en'));

      const finishAllChunks = () => {
        qState.active = false;
        qState.paused = false;
        if (qState.keepaliveId) {
          clearInterval(qState.keepaliveId);
          qState.keepaliveId = null;
        }
        if (vp) vp.elapsedSec = vp.totalSec || estSec;
        window.updateDictationClipDurationDisplay();
        if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
        if (window.activeScheduledLiveTestObj && typeof window._markLiveDictationCompletedOnce === 'function') {
          window._markLiveDictationCompletedOnce();
        }
        if (typeof cfg.onRangeComplete === 'function') {
          cfg.onRangeComplete();
        } else {
          if (statusBadge) {
            statusBadge.style.color = '#2563eb';
            statusBadge.innerText = isMultiSpeaker ? '✅ Multi-Speaker Dictation Completed' : '✅ Dictation Completed';
          }
          if (mainVerifyBadge && !window.activeScheduledLiveTestObj) {
            mainVerifyBadge.style.color = '#2563eb';
            mainVerifyBadge.innerHTML = `<i class="fa-solid fa-circle-check"></i> Voice Dictation Completed`;
          }
        }
      };

      let chunkStarted = false;
      let chunkFinished = false;
      let speakDispatchedAt = Date.now();
      let lastObservedSpeakMs = Date.now();

      const speakChunkAtIndex = () => {
        if (mySession !== window.__rpTtsSessionToken || !qState.active || qState.paused) return;
        if (qState.index >= qState.chunks.length) {
          finishAllChunks();
          return;
        }

        const chunkObj = qState.chunks[qState.index];
        chunkStarted = false;
        chunkFinished = false;
        speakDispatchedAt = Date.now();
        lastObservedSpeakMs = Date.now();

        const utter = new SpeechSynthesisUtterance(chunkObj.text);
        utter.lang = hasDevanagari ? 'hi-IN' : 'en-IN';
        const role = isMultiSpeaker && roles.length > 0 ? roles[qState.index % roles.length] : null;
        if (enVoices.length > 0) {
          if (role) {
            utter.voice = enVoices[role.voiceIdx % enVoices.length] || enVoices[0];
          } else if (voiceMode === 'human') {
            utter.voice = enVoices.find(v => /natural|neural|google|online|premium|india|uk/i.test(v.name)) || enVoices[0];
          } else {
            utter.voice = enVoices.find(v => !/natural|neural|online/i.test(v.name)) || enVoices[enVoices.length - 1];
          }
        }

        const liveBaseWpm = Math.max(40, Math.min(250, Number(currentDictationWpm || baseWpm || 80)));
        const surgeDelta = window.isVariableSpeedDictationEnabled ? (Number(window._activeSurgeWpmDelta) || 0) : 0;
        const roleDelta = (role && window.isVariableSpeedDictationEnabled) ? role.speedDelta : 0;
        const chunkWpm = Math.max(40, Math.min(250, liveBaseWpm + surgeDelta + roleDelta));
        // Calibrated Chromium Web Speech rate (standard 1.0x reads ~125 WPM) so ALL speeds 40..250 WPM stay reliable & never hang
        utter.rate = Math.max(0.42, Math.min(2.35, Number((chunkWpm / 125).toFixed(2))));
        utter.pitch = role ? role.pitch : (voiceMode === 'human' ? 1.02 : 0.92);

        const chunkStartWords = qState.spokenWords;
        let chunkBoundaryWords = 0;

        utter.onstart = () => {
          if (mySession !== window.__rpTtsSessionToken) return;
          chunkStarted = true;
          lastObservedSpeakMs = Date.now();
          if (vp) vp.lastTickMs = Date.now();
          window.ensureDictationProgressTicker();
          window.updateDictationClipDurationDisplay();
          if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(true);
          if (role) {
            if (statusBadge) {
              statusBadge.style.color = '#10b981';
              statusBadge.innerText = `${role.label} @ ${chunkWpm} WPM`;
            }
            if (speakerBadge) {
              speakerBadge.innerText = `${role.label} • ${chunkWpm} WPM`;
              speakerBadge.style.background = '#4f46e5';
              speakerBadge.style.color = '#fff';
            }
          } else {
            if (statusBadge) {
              statusBadge.style.color = '#10b981';
              statusBadge.innerText = `🔊 Speaking (${voiceMode === 'human' ? 'Human' : 'Computer'} @ ${chunkWpm} WPM)`;
            }
            if (mainVerifyBadge) {
              mainVerifyBadge.style.color = '#16a34a';
              mainVerifyBadge.innerHTML = `<i class="fa-solid fa-volume-high"></i> Speaking (${chunkWpm} WPM)`;
            }
          }
        };

        utter.onboundary = (ev) => {
          if (mySession !== window.__rpTtsSessionToken) return;
          lastObservedSpeakMs = Date.now();
          if (ev && typeof ev.charIndex === 'number' && chunkObj.text.length > 0 && vp) {
            const fracInChunk = Math.max(0, Math.min(1, ev.charIndex / chunkObj.text.length));
            const approxWords = chunkStartWords + fracInChunk * chunkObj.wordCount;
            vp.elapsedSec = (approxWords / Math.max(1, totalWords)) * (vp.totalSec || estSec);
            vp.lastTickMs = Date.now();
            window.updateDictationClipDurationDisplay();
          }
          if (ev && ev.name && ev.name !== 'word') return;
          chunkBoundaryWords += 1;
          const st = window.__rpWordPauseState;
          if (!st || !st.targetWords || st.targetWords <= 0 || cfg.isRangeChunk) return;
          st.ttsWordsSpoken = (st.ttsWordsSpoken || 0) + 1;
          st.wordsElapsed = st.ttsWordsSpoken;
          if (st.ttsWordsSpoken >= st.targetWords) {
            st.ttsWordsSpoken = 0;
            st.wordsElapsed = 0;
            st.pausedAtLimit = true;
            qState.paused = true;
            try { window.speechSynthesis.pause(); } catch (_pErr) {}
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
            updateDictationWordPauseStatusUI(`⏸ Paused at ${st.targetWords}w — click Play`, true);
            if (typeof showToast === 'function' && !window.activeScheduledLiveTestObj) {
              showToast(`⏸️ Voice paused after ${st.targetWords} words. Click Play to continue.`);
            }
          } else {
            updateDictationWordPauseStatusUI();
          }
        };

        utter.onend = () => {
          if (mySession !== window.__rpTtsSessionToken || chunkFinished) return;
          chunkFinished = true;
          qState.spokenWords = chunkStartWords + chunkObj.wordCount;
          if (vp) {
            vp.elapsedSec = (qState.spokenWords / Math.max(1, totalWords)) * (vp.totalSec || estSec);
            vp.lastTickMs = Date.now();
          }
          const st = window.__rpWordPauseState;
          if (st && st.targetWords > 0 && !cfg.isRangeChunk && !st.pausedAtLimit && chunkBoundaryWords === 0) {
            // Fallback word counter if browser voice doesn't emit 'word' boundary events
            st.ttsWordsSpoken = (st.ttsWordsSpoken || 0) + chunkObj.wordCount;
            st.wordsElapsed = st.ttsWordsSpoken;
            if (st.ttsWordsSpoken >= st.targetWords) {
              st.ttsWordsSpoken = 0;
              st.wordsElapsed = 0;
              st.pausedAtLimit = true;
              qState.paused = true;
              qState.index += 1;
              if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
              updateDictationWordPauseStatusUI(`⏸ Paused at ${st.targetWords}w — click Play`, true);
              return;
            }
          }
          qState.index += 1;
          if (!qState.paused) {
            speakChunkAtIndex();
          }
        };

        utter.onerror = (ev) => {
          if (mySession !== window.__rpTtsSessionToken) return;
          const errType = ev && ev.error ? String(ev.error) : '';
          if (errType === 'canceled' || errType === 'interrupted') return;
          chunkFinished = true;
          // Advance past a transient synthesis glitch instead of stopping the dictation dead!
          qState.spokenWords = chunkStartWords + chunkObj.wordCount;
          qState.index += 1;
          if (!qState.paused && qState.index < qState.chunks.length) {
            setTimeout(() => speakChunkAtIndex(), 80);
          } else {
            if (statusBadge) {
              statusBadge.style.color = '#64748b';
              statusBadge.innerText = 'Stopped';
            }
            qState.active = false;
            if (typeof window.syncStenoshalaPlayPauseButtonUI === 'function') window.syncStenoshalaPlayPauseButtonUI(false);
          }
        };

        activeTtsUtterance = utter;
        try {
          window.speechSynthesis.speak(utter);
        } catch (_spErr) {}
      };

      qState.speakNext = speakChunkAtIndex;
      // Chromium stall watchdog: only advance to next chunk if speech started and Chrome dropped onend (never interrupt initial start)
      qState.keepaliveId = setInterval(() => {
        if (mySession !== window.__rpTtsSessionToken || !qState.active) {
          clearInterval(qState.keepaliveId);
          qState.keepaliveId = null;
          return;
        }
        if (qState.paused || window.speechSynthesis.paused) {
          lastObservedSpeakMs = Date.now();
          speakDispatchedAt = Date.now();
          return;
        }
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          lastObservedSpeakMs = Date.now();
          return;
        }
        const curChunk = qState.chunks[qState.index];
        if (!curChunk) return;
        if (chunkStarted && !chunkFinished && (Date.now() - lastObservedSpeakMs > 1800)) {
          chunkFinished = true;
          qState.spokenWords += curChunk.wordCount;
          qState.index += 1;
          speakChunkAtIndex();
        } else if (!chunkStarted && (Date.now() - speakDispatchedAt > 3600)) {
          // Speech engine didn't start utterance within 3.6s -> nudge retry/next cleanly
          chunkFinished = true;
          qState.spokenWords += curChunk.wordCount;
          qState.index += 1;
          speakChunkAtIndex();
        }
      }, 900);

      window.ensureDictationProgressTicker();
      speakChunkAtIndex();
      window.updateDictationClipDurationDisplay();
    }

export function startTtsDictationSpeech(options = {}) {
      const forceSpeechSynthesis = Boolean(options && options.forceSpeechSynthesis);
      const skipAutoBeep = Boolean(options && options.skipAutoBeep);
      const modeSelect = document.getElementById('tts-voice-mode-select');
      const wpmSelect = document.getElementById('audio-tab-target-wpm-select');
      const statusBadge = document.getElementById('tts-live-status-badge');

      const voiceMode = modeSelect ? modeSelect.value : 'human';
      const targetWpm = Math.max(40, Math.min(250, wpmSelect ? (parseInt(wpmSelect.value) || 80) : (currentDictationWpm || 80)));
      currentDictationWpm = targetWpm;

      if (!skipAutoBeep) {
        if (window.__rpPreBeepInProgress) return;
        const dictAudioNow = document.getElementById('stenoshala-dictation-audio');
        if (voiceMode === 'cloud_url' && !forceSpeechSynthesis && dictAudioNow && !dictAudioNow.paused && !dictAudioNow.ended) {
          return;
        }
        if ((voiceMode === 'human' || voiceMode === 'computer' || forceSpeechSynthesis) && 'speechSynthesis' in window && window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          return;
        }
        playPreAudioStartAutoBeep(() => {
          startTtsDictationSpeech({ forceSpeechSynthesis, skipAutoBeep: true });
        });
        return;
      }

      // Mode 3: Uploaded Cloud Audio / Video URL (YouTube, Google Drive, GitHub, Supabase, MP4/MP3 -> Audio)
      if (voiceMode === 'cloud_url' && !forceSpeechSynthesis) {
        const urlInp = document.getElementById('synth-cloud-media-url-input');
        const hasCloudMediaUrl = Boolean(
          (urlInp && urlInp.value.trim()) ||
          window.currentAdminAudioCloudUrl ||
          window.lastRecordedSynthAudioBlobUrl
        );
        if (hasCloudMediaUrl) {
          stopOtherDictationSources('html5');
          loadAndPlayCloudMediaInSynthesizer(true);
          return;
        }
      }

      // Mode 4: Recorded Mic Audio
      if (voiceMode === 'record_mic') {
        stopOtherDictationSources('html5');
        if (window.lastRecordedSynthAudioBlobUrl) {
          const audioEl = document.getElementById('stenoshala-dictation-audio');
          if (audioEl) {
            bindWordPauseToHtml5Audio(audioEl);
            setSyncedTargetWpmPace(targetWpm);
            audioEl.dataset.rpUserPaused = 'false';
            audioEl.dataset.rpSessionStarted = 'true';
            audioEl.dataset.skipNextAutoBeep = 'true';
            audioEl.play().catch(() => {});
            if (statusBadge) {
              statusBadge.style.color = '#10b981';
              statusBadge.innerText = `🔊 Playing Recorded Audio (${targetWpm} WPM)`;
            }
            showToast(`🔊 Playing your recorded audio at ${targetWpm} WPM`);
            return;
          }
        }
        showToast('🎙️ Click "Start Recording" first to record your voice dictation.');
        return;
      }

      if (!('speechSynthesis' in window)) {
        showToast('Speech Synthesis is not supported in this browser.');
        return;
      }
      let rawPassage = (portalState.currentReferenceText || '').trim();
      if (!rawPassage) {
        showToast('No master passage text found for auto-generating voice dictation.');
        return;
      }
      // Respect configured word range (e.g., Live Test wordFrom–wordTo or student Word Range)
      const ttsBounds = _getWordControlBounds();
      if (ttsBounds && ttsBounds.hasRangeRestriction && ttsBounds.total > 0) {
        const allTtsWords = _getActiveMasterWordsList();
        const slicedTts = allTtsWords.slice(Math.max(0, ttsBounds.fromW - 1), ttsBounds.toW).join(' ').trim();
        if (slicedTts) rawPassage = slicedTts;
      }
      stopOtherDictationSources('tts');
      if (window.__rpWordPauseState) {
        window.__rpWordPauseState.ttsWordsSpoken = 0;
        window.__rpWordPauseState.wordsElapsed = 0;
        window.__rpWordPauseState.pausedAtLimit = false;
      }

      const punctModeSel = document.getElementById('tts-punctuation-pause-mode-select');
      const punctPauseMode = punctModeSel ? punctModeSel.value : (window.customPunctuationDictationMode || 'off');
      window.customPunctuationDictationMode = punctPauseMode;

      const formatPassageForPunctuationMode = (txt) => {
        let out = String(txt || '');
        if (punctPauseMode === 'speak_punct' || punctPauseMode === 'speak_and_pause') {
          out = out
            .replace(/\n\s*\n/g, ' ... new paragraph ... ')
            .replace(/,/g, ' comma ')
            .replace(/\./g, ' full stop ')
            .replace(/\?/g, ' question mark ')
            .replace(/;/g, ' semicolon ');
        }
        if (punctPauseMode === 'pause_only' || punctPauseMode === 'speak_and_pause') {
          out = out
            .replace(/,/g, ', ... ')
            .replace(/\./g, '. ... ... ');
        }
        return out;
      };
      const passage = formatPassageForPunctuationMode(rawPassage);
      const isMultiSpeaker = Boolean(window.isMultiSpeakerDictationEnabled || (window.varSpeedSpeakerMode && window.varSpeedSpeakerMode !== 'single'));
      const roles = window.varSpeedSpeakerMode === 'dual_examiner'
        ? [
            { label: '🎙️ Chief Examiner', pitch: 0.96, speedDelta: 0, voiceIdx: 0 },
            { label: '🗣️ Co-Reader', pitch: 1.10, speedDelta: 4, voiceIdx: 1 }
          ]
        : [
            { label: '⚖️ Judge', pitch: 0.88, speedDelta: -4, voiceIdx: 0 },
            { label: '🗣️ Counsel', pitch: 1.04, speedDelta: +6, voiceIdx: 1 },
            { label: '👤 Witness', pitch: 1.14, speedDelta: +2, voiceIdx: 2 }
          ];

      _speakPassageInSafeChunks(passage, {
        voiceMode,
        baseWpm: targetWpm,
        isMultiSpeaker,
        roles
      });

      if (isMultiSpeaker) {
        logPortalAction('AUTO_GENERATE_AUDIO_TTS', `Started Multi-Speaker Courtroom dictation at ${targetWpm} WPM`);
        showToast(`⚖️ Multi-Speaker Courtroom Dictation active (${targetWpm} WPM)`);
      } else {
        logPortalAction('AUTO_GENERATE_AUDIO_TTS', `Started ${voiceMode.toUpperCase()} voice dictation at ${targetWpm} WPM`);
        showToast(`🎙️ Speaking passage in ${voiceMode === 'human' ? 'Natural Human' : 'Computer'} Voice at ${targetWpm} WPM`);
      }
    }

export function stopTtsDictationSpeech() {
      window.__rpTtsSessionToken = (window.__rpTtsSessionToken || 0) + 1;
      if (window.__rpTtsQueueState) {
        window.__rpTtsQueueState.active = false;
        window.__rpTtsQueueState.paused = false;
        if (window.__rpTtsQueueState.keepaliveId) {
          clearInterval(window.__rpTtsQueueState.keepaliveId);
          window.__rpTtsQueueState.keepaliveId = null;
        }
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      const audioEl = document.getElementById('stenoshala-dictation-audio');
      if (audioEl) {
        audioEl.dataset.rpUserPaused = 'true';
        try {
          audioEl.pause();
          audioEl.currentTime = 0;
        } catch (e) {}
      }
      sendYouTubeAudioCommand('pauseVideo');
      const statusBadge = document.getElementById('tts-live-status-badge');
      if (statusBadge) {
        statusBadge.style.color = '#64748b';
        statusBadge.innerText = 'Stopped';
      }
    }

export function confirmExamAndStartTranscription(overrideRuleKey = '') {
      const _origArgs = arguments;
      return rpWithActionLock('confirm_transcribe', null, async () => {
      const checkSrcType = String(pendingTranscriptionSourceType || 'audio').toLowerCase().trim();
      if ((checkSrcType === 'audio' || checkSrcType === 'pitman') && !isDictationPassageReadyForTranscription(checkSrcType)) {
        const msg = (window._rpDictationWordsHydrating || window.isPortalDataLoading)
          ? '⏳ Passage words are still loading. Please wait until words finish loading before starting transcription.'
          : '⚠️ Master passage words are not loaded yet. Transcription cannot start without reference words.';
        showToast(msg, 'warning');
        return;
      }
      const select = document.getElementById('transcribe-exam-dropdown') || document.getElementById('transcribe-exam-rule-dropdown');
      const selectedRuleKey = String(overrideRuleKey || (select ? select.value : '') || '').trim();
      const baseRules = (window.activeScheduledLiveTestObj && window.activeScheduledLiveTestObj._clonedRule)
        || (selectedRuleKey ? getEvaluationRulesForTab(selectedRuleKey) : null);
      const rules = baseRules ? { ...baseRules } : null;
      if (!selectedRuleKey || !rules) {
        showToast('No evaluation rule is there');
        return;
      }
      if (typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }
      closeTranscribeExamSelector();

      stopTtsDictationSpeech();
      const dictAudio = document.getElementById('stenoshala-dictation-audio');
      if (dictAudio) dictAudio.pause();
      sendYouTubeAudioCommand('pauseVideo');

      if (pendingTranscriptionSourceType === 'pitman' && window.pendingPitmanDirectLaunch && portalState.pendingAudioDictationItem) {
        window.pendingPitmanDirectLaunch = false;
        startPitmanTest(portalState.pendingAudioDictationItem, selectedRuleKey);
        return;
      }
      if (typeof enterImmersiveFullscreenLock === 'function') {
        enterImmersiveFullscreenLock('active-test-modal');
      }

      portalState.activeTestSubtabKey = selectedRuleKey;
      window.currentExamRules = rules;
      const ruleDisplay = rules.examDisplayName || rules.examTitle || selectedRuleKey;

      const item = portalState.pendingAudioDictationItem;
      if (typeof window.assignFreshAttemptToken === 'function') {
        window.assignFreshAttemptToken({
          materialId: item ? (item.ID || item.id) : '',
          title: item ? (item.Title || item.title) : portalState.currentExamName,
          moduleType: checkSrcType === 'pitman' ? 'pitman' : 'audio'
        });
      }
      const baseTitle = item ? (item.Title || item.title) : portalState.currentExamName;
      portalState.currentTestMaterialType = pendingTranscriptionSourceType === 'pitman' ? 'pitman' : 'audio';
      window.lastOriginTabBeforeTest = window.activeScheduledLiveTestObj ? 'livetests' : (pendingTranscriptionSourceType === 'pitman' ? 'pitman' : 'audio');
      window.isCountUpTimerMode = false;
      // 👉 REQUIREMENT #5: Store distinct Exam Rule Title and Passage Title
      window.currentActiveExamRuleTitle = ruleDisplay;
      window.currentActivePassageTitle = baseTitle;
      if (pendingTranscriptionSourceType === 'pitman') {
        const cleanPitTitle = String(baseTitle || 'Pitman Exercise').trim();
        portalState.currentExamName = cleanPitTitle.toLowerCase().includes('pitman')
          ? `${cleanPitTitle} [${ruleDisplay}]`
          : `Pitman Book: ${cleanPitTitle} [${ruleDisplay}]`;
      } else {
        portalState.currentExamName = `Audio Dictation: ${baseTitle} [${ruleDisplay}]`;
      }
      const ruleDurationMins = Math.max(1, parseFloat(rules.timeLimit) || 10);
      portalState.testDurationMinutes = ruleDurationMins;
      if (window.activeScheduledLiveTestEndTime && Date.now() < window.activeScheduledLiveTestEndTime) {
        const windowRemMins = (window.activeScheduledLiveTestEndTime - Date.now()) / 60000;
        if (windowRemMins > 0 && windowRemMins < ruleDurationMins) {
          portalState.testDurationMinutes = Math.max(0.5, Number(windowRemMins.toFixed(2)));
        }
      }
      portalState.testBackspaces = 0;
      portalState.testStartTime = Date.now();
      portalState.isTestPaused = false;
      portalState.isTypingTimerStarted = false;

      const titleEl = document.getElementById('test-modal-title');
      if (titleEl) titleEl.innerText = portalState.currentExamName;
      const timerEl = document.getElementById('test-timer') || document.getElementById('test-timer-display');
      if (timerEl) {
        const initSec = Math.max(1, Math.round(portalState.testDurationMinutes * 60));
        timerEl.innerText = `${String(Math.floor(initSec / 60)).padStart(2, '0')}:${String(initSec % 60).padStart(2, '0')}`;
      }

      configureActiveTestModalChrome(pendingTranscriptionSourceType === 'pitman' ? 'pitman_transcription' : 'audio_transcription');

      // Immediately stop any active dictation playback (HTML5, YouTube, TTS, countdown, read-aloud, surge timer) before entering transcription
      try {
        playOrVerifyStenoshalaDictationAudio('stop');
        stopOtherDictationSources('none');
        stopTtsDictationSpeech();
        cancelPreAudioStartAutoBeep();
        if (portalState.variableSpeedIntervalId) {
          clearInterval(portalState.variableSpeedIntervalId);
          portalState.variableSpeedIntervalId = null;
        }
        window.isVariableSpeedDictationEnabled = false;
        window._activeSurgeWpmDelta = 0;
        if (typeof window.stopLiveReadAloudChecker === 'function') window.stopLiveReadAloudChecker(false);
        if (window.__pyramidDrillState) window.__pyramidDrillState.active = false;
      } catch (_stopErr) {}

      // Treat entered Audio word count / word range as the official Master Passage everywhere during transcription & evaluation
      let activeWordRangeBadgeHtml = '';
      let hasExplicitWordRangeSelected = false;
      if (pendingTranscriptionSourceType !== 'pitman' && (window.__originalFullAudioPassageText || portalState.currentReferenceText)) {
        const baseFullPassage = String(window.__originalFullAudioPassageText || portalState.currentReferenceText || '').trim();
        window.__originalFullAudioPassageText = baseFullPassage;
        const rangeInfo = _getSelectedDictationRangeInfo();
        const effectiveFrom = rangeInfo.fromW;
        const effectiveTo = rangeInfo.toW;
        hasExplicitWordRangeSelected = Boolean(rangeInfo.isPartialRange && rangeInfo.sliceText);

        if (hasExplicitWordRangeSelected) {
          portalState.currentReferenceText = rangeInfo.sliceText;
          window.fullMasterPassageText = rangeInfo.sliceText;
          if (!window.activeScheduledLiveTestObj) {
            window.__activeMasterWordRangeLabel = `Words ${effectiveFrom}–${effectiveTo}`;
            if (!portalState.currentExamName.includes(`Words ${effectiveFrom}–${effectiveTo}`)) {
              portalState.currentExamName = `${portalState.currentExamName} (Words ${effectiveFrom}–${effectiveTo})`;
              const tEl = document.getElementById('test-modal-title');
              if (tEl) tEl.innerText = portalState.currentExamName;
            }
            activeWordRangeBadgeHtml = ` · <span style="color:#059669; font-weight:900;">Master Range: Words ${effectiveFrom}–${effectiveTo} (${effectiveTo - effectiveFrom + 1}w)</span>`;
          } else {
            window.__activeMasterWordRangeLabel = '';
          }
        } else {
          portalState.currentReferenceText = baseFullPassage;
          window.fullMasterPassageText = baseFullPassage;
          window.__activeMasterWordRangeLabel = '';
        }
      }

      // Audio Dictation & Pitman always evaluate the full passage (when Full Passage is selected)
      // or the exact selected word range (when a partial range is selected) without rule initialWords truncation.
      window._adminMinInitialWords = 0;
      window._userModifiedLimit = false;
      window.manualUserLimitApplied = false;

      updateTestSubmitMinTimeLockUI(0);

      if (pendingTranscriptionSourceType === 'pitman' && document.getElementById('test-pitman-img')) {
        updateLiveTypingStatusBar('Ready');
        const inputEl = document.getElementById('test-user-input');
        if (inputEl) {
          inputEl.value = '';
          inputEl.style.fontSize = (rules.defaultTextSize || 16) + 'px';
          inputEl.focus();
        }
        startTestTimer(portalState.testDurationMinutes * 60);
        showToast(`Pitman Exam Rule applied: ${ruleDisplay}`);
        return;
      }

      // Clean Full-Height Step 2 Transcription Desk (Top rule/words/audio-room meta strip completely removed)
      const mainBody = document.getElementById('test-main-body-container');
      if (!mainBody) return;
      mainBody.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 1280px; margin: 0 auto; flex: 1; min-height: 0; min-width: 0; box-sizing: border-box;">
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
                    style="width: 100%; flex: 1 1 0%; min-height: 200px; resize: none; font-family: 'Segoe UI', monospace; padding: 16px; border-radius: 12px; font-size: ${(rules.defaultTextSize || 16)}px; line-height: 1.7; background: var(--surface);" 
                    placeholder="Type your shorthand transcription here..." 
                    oninput="handleTestInput()" 
                    onkeydown="handleTestKeyDown(event)" 
                    onpaste="handleTestPaste(event)" 
                    oncopy="handleTestCopy(event)" 
                    oncut="handleTestCut(event)"></textarea>
        </div>
      `;

      const initTransFontSize = parseInt(rules.defaultTextSize, 10) || 16;
      portalState.currentTestFontSize = initTransFontSize;
      portalState.currentPassageFontSize = initTransFontSize;
      document.documentElement.style.setProperty('--test-active-font-size', initTransFontSize + 'px');
      document.documentElement.style.setProperty('--mobile-test-font-size', initTransFontSize + 'px');
      const initTransInput = document.getElementById('test-user-input');
      if (initTransInput) initTransInput.style.setProperty('font-size', initTransFontSize + 'px', 'important');
      if (typeof window.enableActiveExamScrollbarOnlyMode === 'function') {
        window.enableActiveExamScrollbarOnlyMode([initTransInput]);
      }

      const fontSizeBadge = document.getElementById('test-header-font-size-badge');
      if (fontSizeBadge) fontSizeBadge.textContent = initTransFontSize + 'px';

      updateLiveTypingStatusBar('Ready');
      if (typeof window.resetActiveTestKeystrokeTelemetry === 'function') {
        window.resetActiveTestKeystrokeTelemetry();
      }
      // Auto-fetch Reading Time from Admin Evaluation Rule (with Skip option to start test immediately)
      triggerRuleReadingTimeBeforeTest(rules, () => {
        portalState.isTypingTimerStarted = true;
        portalState.testStartTime = Date.now();
        if (typeof window.resetActiveTestKeystrokeTelemetry === 'function') {
          window.resetActiveTestKeystrokeTelemetry();
        }
        startTestTimer(portalState.testDurationMinutes * 60);
        updateLiveTypingStatusBar('Live');
        const inputEl = document.getElementById('test-user-input');
        if (inputEl) {
          inputEl.disabled = false;
          inputEl.placeholder = 'Type your shorthand transcription here...';
          inputEl.focus();
        }
        showToast(`⏱️ Stenography Transcription Timer Started (${portalState.testDurationMinutes}:00) — Rule: ${ruleDisplay}`);
      });
    
  try { portalHooks.emit('afterTranscriptionConfirmed', ..._origArgs); } catch (_hk) {}
      });
}

export function getActiveEvaluationRules(subtabName, categoryType) {
      const cleanSubtab = subtabName ? String(subtabName).replace(/[^a-zA-Z0-9_]/g, '_') : 'General';
      const specificKey = categoryType ? `${categoryType}_${cleanSubtab}` : cleanSubtab;
      if (typeof getEvaluationRulesForTab === 'function') {
        const direct = getEvaluationRulesForTab(specificKey)
          || (subtabName ? getEvaluationRulesForTab(subtabName) : null)
          || (categoryType ? getEvaluationRulesForTab(categoryType) : null);
        if (direct) return direct;
      }
      const allRules = portalState.allEvaluationRules || {};
      return allRules[specificKey] ||
             allRules[subtabName] ||
             allRules[categoryType] ||
             null;
    }

export function adjustMasterPassageFontSize(amount) {
      const passageElem = document.getElementById('test-material-passage-text');
      const badge = document.getElementById('test-master-font-size-badge');
      const rules = (typeof getEvaluationRulesForTab === 'function' && portalState.activeTestSubtabKey)
        ? (getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {})
        : (window.currentExamRules || {});
      const defaultSize = parseInt(rules.defaultTextSize, 10) || 16;
      const badgeSize = badge ? parseInt(badge.textContent, 10) : NaN;
      const currentSize = Number(portalState.currentMasterFontSize)
        || (isFinite(badgeSize) ? badgeSize : 0)
        || (passageElem ? (parseInt(window.getComputedStyle(passageElem).fontSize, 10) || defaultSize) : defaultSize);
      const delta = Number(amount) || 0;
      const newSize = delta === 0 ? defaultSize : Math.max(12, Math.min(36, currentSize + delta));

      portalState.currentMasterFontSize = newSize;
      portalState.currentPassageFontSize = newSize;
      document.documentElement.style.setProperty('--master-passage-font-size', newSize + 'px');
      const modalRoot = document.getElementById('active-test-modal');
      if (modalRoot) modalRoot.style.setProperty('--master-passage-font-size', newSize + 'px');
      if (passageElem) passageElem.style.setProperty('font-size', newSize + 'px', 'important');
      if (badge) badge.textContent = newSize + 'px';
    }

export function adjustUserInputFontSize(amount) {
      const userInput = document.getElementById('test-user-input');
      const badge = document.getElementById('test-user-font-size-badge');
      const rules = (typeof getEvaluationRulesForTab === 'function' && portalState.activeTestSubtabKey)
        ? (getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {})
        : (window.currentExamRules || {});
      const defaultSize = parseInt(rules.defaultTextSize, 10) || 16;
      const badgeSize = badge ? parseInt(badge.textContent, 10) : NaN;
      const currentSize = Number(portalState.currentUserFontSize)
        || (isFinite(badgeSize) ? badgeSize : 0)
        || (userInput ? (parseInt(window.getComputedStyle(userInput).fontSize, 10) || defaultSize) : defaultSize);
      const delta = Number(amount) || 0;
      const newSize = delta === 0 ? defaultSize : Math.max(12, Math.min(36, currentSize + delta));

      portalState.currentUserFontSize = newSize;
      portalState.currentTestFontSize = newSize;
      document.documentElement.style.setProperty('--user-passage-font-size', newSize + 'px');
      const modalRoot = document.getElementById('active-test-modal');
      if (modalRoot) modalRoot.style.setProperty('--user-passage-font-size', newSize + 'px');
      if (userInput) userInput.style.setProperty('font-size', newSize + 'px', 'important');
      if (badge) badge.textContent = newSize + 'px';
    }

export function adjustTestFontSize(amount) {
      const userInput = document.getElementById('test-user-input');
      const passageElem = document.getElementById('test-material-passage-text');
      const refDisplayElem = document.getElementById('test-reference-display');
      const badge = document.getElementById('test-header-font-size-badge');
      const masterBadge = document.getElementById('test-master-font-size-badge');
      const userBadge = document.getElementById('test-user-font-size-badge');
      const rules = (typeof getEvaluationRulesForTab === 'function' && portalState.activeTestSubtabKey) ? (getEvaluationRulesForTab(portalState.activeTestSubtabKey) || {}) : {};
      const defaultSize = parseInt(rules.defaultTextSize, 10) || 16;
      const baseEl = userInput || passageElem || refDisplayElem;
      const badgeSize = badge ? parseInt(badge.textContent, 10) : NaN;
      let currentSize = Number(portalState.currentTestFontSize)
        || (isFinite(badgeSize) ? badgeSize : 0)
        || (baseEl ? (parseInt(window.getComputedStyle(baseEl).fontSize, 10) || defaultSize) : defaultSize);
      const delta = Number(amount) || 0;
      const newSize = delta === 0 ? defaultSize : Math.max(12, Math.min(36, currentSize + delta));

      portalState.currentTestFontSize = newSize;
      portalState.currentPassageFontSize = newSize;
      portalState.currentMasterFontSize = newSize;
      portalState.currentUserFontSize = newSize;
      document.documentElement.style.setProperty('--test-active-font-size', newSize + 'px');
      document.documentElement.style.setProperty('--master-passage-font-size', newSize + 'px');
      document.documentElement.style.setProperty('--user-passage-font-size', newSize + 'px');
      document.documentElement.style.setProperty('--mobile-test-font-size', newSize + 'px');
      const modalRoot = document.getElementById('active-test-modal');
      if (modalRoot) {
        modalRoot.style.setProperty('--test-active-font-size', newSize + 'px');
        modalRoot.style.setProperty('--master-passage-font-size', newSize + 'px');
        modalRoot.style.setProperty('--user-passage-font-size', newSize + 'px');
        modalRoot.style.setProperty('--mobile-test-font-size', newSize + 'px');
      }

      if (userInput) userInput.style.setProperty('font-size', newSize + 'px', 'important');
      if (passageElem) passageElem.style.setProperty('font-size', newSize + 'px', 'important');
      if (refDisplayElem && !passageElem) refDisplayElem.style.setProperty('font-size', newSize + 'px', 'important');
      if (badge) badge.textContent = newSize + 'px';
      if (masterBadge) masterBadge.textContent = newSize + 'px';
      if (userBadge) userBadge.textContent = newSize + 'px';
    }

portalState.currentPassageFontSize = 15;

portalState.variableSpeedIntervalId = null;

window.isVariableSpeedDictationEnabled = false;

window.varSpeedFluctuationProfile = 'realistic_5';

window.varSpeedSpeakerMode = 'multi';

window._activeSurgeStepCount = 0;
window._activeSurgeWpmDelta = 0;

window.applyCurrentWpmSurgeRate = function(advanceStep = false) {
      if (!window.isVariableSpeedDictationEnabled) return;
      if (advanceStep) {
        window._activeSurgeStepCount = (window._activeSurgeStepCount || 0) + 1;
      }
      const stepCount = window._activeSurgeStepCount || 0;
      const speakerRoles = window.varSpeedSpeakerMode === 'multi'
        ? ['⚖️ Judge', '🗣️ Counsel', '👤 Witness']
        : (window.varSpeedSpeakerMode === 'dual_examiner' ? ['🎙️ Chief Examiner', '🗣️ Co-Reader'] : ['🎙️ Narrator']);
      const baseTarget = (typeof currentDictationWpm !== 'undefined' && currentDictationWpm) ? currentDictationWpm : 80;
      const prof = window.varSpeedFluctuationProfile || 'realistic_5';
      let delta = 0;
      if (prof === 'realistic_5') {
        const offsets = [+5, -3, +4, -5, +3, 0];
        delta = offsets[stepCount % offsets.length];
      } else if (prof === 'court_10') {
        const offsets = [+8, -6, +10, -5, +6, -8];
        delta = offsets[stepCount % offsets.length];
      } else if (prof === 'swing_15') {
        const offsets = [+3, +6, +9, +12, +15, +12, +9, +6, +3, 0, -3, -6, -9, -12, -15, -12, -9, -6, -3, 0];
        delta = offsets[stepCount % offsets.length];
      } else if (prof === 'progressive_ramp') {
        delta = Math.min(15, Math.max(2, (stepCount + 1) * 2));
      }
      window._activeSurgeWpmDelta = delta;

      const dynamicWpm = Math.max(40, Math.min(320, baseTarget + delta));
      const sourceBase = Math.max(40, window.detectedSourceAudioBaseWpm || 80);
      // Allow smooth HTML5 playback rates up to 4.0x (pitch preserved) so high WPM speeds (>160 WPM) never cap flat at 2.0x
      const safeRate = Math.max(0.45, Math.min(4.0, Number((dynamicWpm / sourceBase).toFixed(3))));
      const activeSpeakerLabel = speakerRoles[stepCount % speakerRoles.length];

      ['universal-audio-player', 'active-audio-exam-player', 'stenoshala-dictation-audio'].forEach(id => {
        const el = document.getElementById(id);
        if (!el || el.dataset.useTtsFallback === 'true') return;
        try {
          if ('preservesPitch' in el) el.preservesPitch = true;
          if ('mozPreservesPitch' in el) el.mozPreservesPitch = true;
          if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = true;
          el.dataset.rpEnforcingRate = 'true';
          el.defaultPlaybackRate = safeRate;
          if (Math.abs((Number(el.playbackRate) || 1) - safeRate) >= 0.004) {
            el.playbackRate = safeRate;
          }
        } catch (_rateErr) {
          try {
            const fbRate = Math.max(0.5, Math.min(3.0, safeRate));
            el.defaultPlaybackRate = fbRate;
            el.playbackRate = fbRate;
          } catch (_r2) {
            try {
              const fb2 = Math.max(0.65, Math.min(2.0, safeRate));
              el.defaultPlaybackRate = fb2;
              el.playbackRate = fb2;
            } catch (_r3) {}
          }
        } finally {
          setTimeout(() => { try { delete el.dataset.rpEnforcingRate; } catch (_dErr) {} }, 90);
        }
      });
      sendYouTubeAudioCommand('setPlaybackRate', [Math.max(0.25, Math.min(2.0, safeRate))]);

      const badge = document.getElementById('var-speed-live-readout-badge');
      if (badge) {
        badge.innerText = `${dynamicWpm} WPM (${delta >= 0 ? '+' : ''}${delta})`;
        badge.title = `${activeSpeakerLabel}: ${dynamicWpm} WPM`;
        badge.style.background = '#4f46e5';
        badge.style.color = '#fff';
        badge.style.borderColor = '#4f46e5';
      }
      if (typeof window.updateDictationClipDurationDisplay === 'function') {
        window.updateDictationClipDurationDisplay();
      }
    };

export function toggleVariableSpeedDictationMode(isChecked, opts = {}) {
      const silent = Boolean(opts && opts.silent);
      window.isVariableSpeedDictationEnabled = Boolean(isChecked);
      const chkEl = document.getElementById('dict-var-speed-chk');
      if (chkEl && chkEl.checked !== window.isVariableSpeedDictationEnabled) {
        chkEl.checked = window.isVariableSpeedDictationEnabled;
      }
      const badge = document.getElementById('var-speed-live-readout-badge');
      if (portalState.variableSpeedIntervalId) {
        clearInterval(portalState.variableSpeedIntervalId);
        portalState.variableSpeedIntervalId = null;
      }
      if (window.isVariableSpeedDictationEnabled) {
        window._activeSurgeStepCount = 0;
        window._activeSurgeWpmDelta = 0;
        updateVariableSpeedDictationConfig({ silent: true });
        window.applyCurrentWpmSurgeRate(false);
        portalState.variableSpeedIntervalId = setInterval(() => {
          if (!window.isVariableSpeedDictationEnabled) return;
          const isPlayingNow = typeof window.isStenoshalaDictationCurrentlyPlaying === 'function'
            ? window.isStenoshalaDictationCurrentlyPlaying()
            : true;
          window.applyCurrentWpmSurgeRate(Boolean(isPlayingNow));
        }, 3500);
        if (!silent) {
          showToast('±WPM speed ramp enabled.');
        }
      } else {
        window._activeSurgeWpmDelta = 0;
        if (badge) {
          badge.innerText = 'STEADY';
          badge.style.background = 'var(--surface)';
          badge.style.color = 'var(--text-muted)';
          badge.style.borderColor = 'var(--border)';
        }
        setSyncedTargetWpmPace(currentDictationWpm || 80);
        if (!silent) {
          showToast('Dictation returned to steady pace.');
        }
      }
    }

export function toggleMultiSpeakerDictationMode(isChecked) {
      window.isMultiSpeakerDictationEnabled = Boolean(isChecked);
      window.varSpeedSpeakerMode = isChecked ? 'multi' : 'single';
      const spkEl = document.getElementById('var-speed-speaker-mode');
      if (spkEl) spkEl.value = window.varSpeedSpeakerMode;
      showToast(isChecked ? 'Multi-speaker alternating dictation enabled.' : 'Single-speaker dictation active.');
    }

export function updateVariableSpeedDictationConfig(opts = {}) {
      const silent = Boolean(opts && opts.silent);
      const autoEnable = Boolean(opts && opts.autoEnable);
      const profEl = document.getElementById('var-speed-fluctuation-profile');
      const spkEl = document.getElementById('var-speed-speaker-mode');
      if (profEl) window.varSpeedFluctuationProfile = profEl.value || 'realistic_5';
      if (spkEl) window.varSpeedSpeakerMode = spkEl.value || 'multi';
      window._activeSurgeStepCount = 0;
      if (autoEnable && !window.isVariableSpeedDictationEnabled) {
        toggleVariableSpeedDictationMode(true, { silent });
        return;
      }
      if (window.isVariableSpeedDictationEnabled) {
        window.applyCurrentWpmSurgeRate(false);
        if (!silent) {
          const profLabel = profEl && profEl.options[profEl.selectedIndex] ? profEl.options[profEl.selectedIndex].text : window.varSpeedFluctuationProfile;
          showToast(`Speed ramp updated: ${profLabel}`);
        }
      }
    }

export let _liveLobbyIntervalId = null;

export function openLiveBatchContestLobby(liveTestId) {
      const list = typeof getScheduledLiveTestsList === 'function' ? getScheduledLiveTestsList() : [];
      const lt = list.find(item => String(item.id) === String(liveTestId));
      if (!lt) {
        showToast('Live contest details not found.');
        return;
      }

      const existingAttempt = _collectLiveTestParticipantsAndUserStatus(lt);
      if (existingAttempt.attempted) {
        const announceState = getLiveTestResultAnnouncementState(lt);
        if (announceState.announced) {
          showToast('✅ You have already submitted this Live Test. Showing your live result and rank.');
        } else {
          showToast(`✅ You have already submitted this Live Test. Result announces on ${announceState.publishTimeLabel}.`);
        }
        openLiveBatchMeritListModal(lt.id);
        return;
      }

      let modal = document.getElementById('live-batch-contest-lobby-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'live-batch-contest-lobby-modal';
        modal.className = 'modal-backdrop';
        modal.style.cssText = 'z-index: 9450; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15,23,42,0.86);';
        modal.addEventListener('click', (ev) => {
          if (ev.target === modal) {
            closeLiveBatchContestLobbyModal();
          }
        });
        document.body.appendChild(modal);
      }

      // Pre-warm linked material & evaluation rules in background while user waits in the Countdown Lobby
      if (lt.materialId && typeof resolveOrHydrateMaterialRecord === 'function') {
        const lobbyCat = normalizeLiveTestCategoryKey(lt.category || lt.type, lt) || '';
        resolveOrHydrateMaterialRecord(lt.materialId, { type: lobbyCat, materialId: lt.materialId, ignoreEpoch: true }).catch(() => {});
      }
      if (typeof window.ensureEvaluationRulesHydrated === 'function') {
        window.ensureEvaluationRulesHydrated(lt.evalRuleKey || '').catch(() => {});
      }

      const sMs = new Date(lt.startTime).getTime();
      const initialDiffSec = Math.max(0, Math.floor((sMs - Date.now()) / 1000));
      if (initialDiffSec <= 0) {
        if (_liveLobbyIntervalId) {
          clearInterval(_liveLobbyIntervalId);
          _liveLobbyIntervalId = null;
        }
        modal.style.display = 'none';
        launchScheduledLiveTest(lt.id);
        return;
      }

      const lobbyCatKey = normalizeLiveTestCategoryKey(lt.category || lt.type, lt) || 'typingtest';
      const lobbyCatLabelMap = {
        audio: 'Audio Dictation',
        pitman: 'Pitman Book',
        typingtest: 'Skill Typing Test',
        cbttest: 'CBT Mock Exam',
        combined: 'Combined Multi-Stage'
      };
      const friendlyLobbyCat = lobbyCatLabelMap[lobbyCatKey] || 'Live Exam';
      const startDtObj = new Date(lt.startTime);
      const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const exactStartStr = !Number.isNaN(startDtObj.getTime())
        ? `${startDtObj.getDate()} ${MONTHS_SHORT[startDtObj.getMonth()] || ''} ${startDtObj.getFullYear()}, ${startDtObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`
        : 'Scheduled Time';
      const farAwayHintHtml = initialDiffSec > 1800
        ? `<div style="font-size: 11.5px; color: #0f766e; background: rgba(13,148,136,0.09); border: 1px solid rgba(13,148,136,0.25); padding: 7px 11px; border-radius: 9px; font-weight: 700; margin-bottom: 14px;">
             You can safely exit and return 5 minutes before the exam starts.
           </div>`
        : '';

      const lobbyMeta = _resolveLiveTestCardMeta(lt);
      // Render the countdown lobby DOM ONCE (prevents 1-second full-modal rebuild flicker)
      modal.innerHTML = `
        <div class="modal-content rp-lobby-modal-card" style="max-width: 560px; width: 100%; border-radius: 18px; padding: 24px; background: var(--surface); border: 2px solid #f59e0b; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.45); animation: none;">
          <div style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; background: linear-gradient(135deg, rgba(245,158,11,0.18), rgba(236,72,153,0.14)); color: #b45309; font-size: 11px; font-weight: 800; margin-bottom: 10px;">
            <i class="fa-solid fa-satellite-dish"></i> SIMULTANEOUS BATCH EXAM COUNTDOWN LOBBY
          </div>
          <h3 style="margin: 0 0 6px 0; color: var(--secondary); font-size: 18px; font-weight: 800;">${escapeHtml(lt.title || 'Live Test')}</h3>
          <p style="margin: 0 0 6px 0; font-size: 12.5px; color: var(--text-muted);">
            Target Batch: <strong>${escapeHtml(lt.targetBatch || 'All-India Open')}</strong> • Category: <strong>${escapeHtml(friendlyLobbyCat)}</strong>${lobbyMeta && lobbyMeta.evalDuration > 0 ? ` • Exam Duration: <strong>${escapeHtml(formatLiveExamDurationText(lobbyMeta.evalDuration))}</strong>` : ''}
          </p>
          <p style="margin: 0 0 14px 0; font-size: 12px; font-weight: 700; color: var(--primary);">
            <i class="fa-regular fa-calendar"></i> Scheduled Start: ${escapeHtml(exactStartStr)}
          </p>
          <div id="live-lobby-countdown-value" class="mono-num" style="font-family: 'JetBrains Mono', monospace; font-size: clamp(26px, 5vw, 38px); font-weight: 900; font-variant-numeric: tabular-nums; color: #ea580c; background: var(--background); padding: 16px; border-radius: 14px; border: 1.5px dashed #f59e0b; margin-bottom: 12px; letter-spacing: 0.02em;">
            ${formatLiveTestCountdown(initialDiffSec)}
          </div>
          <div style="width: 100%; height: 5px; border-radius: 999px; background: var(--border); overflow: hidden; margin-bottom: 14px;">
            <div id="live-lobby-progress-bar" style="width: 100%; height: 100%; background: linear-gradient(90deg, #f59e0b, #ec4899, #6366f1); transform-origin: left center; transform: scaleX(1); transition: transform 0.9s linear;"></div>
          </div>
          <div style="font-size: 12px; color: var(--secondary); font-weight: 700; margin-bottom: 12px;">
            Keep your keyboard &amp; shorthand pad ready — the exam will launch automatically when the countdown reaches 0m 00s!
          </div>
          ${farAwayHintHtml}
          <div style="display: flex; justify-content: center; gap: 10px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="closeLiveBatchContestLobbyModal()">Exit Lobby</button>
          </div>
        </div>
      `;

      const countdownEl = modal.querySelector('#live-lobby-countdown-value');
      const progressBarEl = modal.querySelector('#live-lobby-progress-bar');
      const totalWaitSec = Math.max(1, initialDiffSec);

      const updateLobbyCountdownOnly = () => {
        const nowMs = Date.now();
        const diffSec = Math.max(0, Math.floor((sMs - nowMs) / 1000));
        if (diffSec <= 0) {
          if (_liveLobbyIntervalId) {
            clearInterval(_liveLobbyIntervalId);
            _liveLobbyIntervalId = null;
          }
          modal.style.display = 'none';
          launchScheduledLiveTest(lt.id);
          return;
        }
        const nextLabel = formatLiveTestCountdown(diffSec);
        if (countdownEl && countdownEl.textContent !== nextLabel) {
          countdownEl.textContent = nextLabel;
        }
        if (progressBarEl) {
          const ratio = Math.max(0, Math.min(1, diffSec / totalWaitSec));
          progressBarEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
        }
      };

      if (_liveLobbyIntervalId) clearInterval(_liveLobbyIntervalId);
      modal.classList.remove('hidden');
      modal.style.display = 'flex';
      _liveLobbyIntervalId = setInterval(updateLobbyCountdownOnly, 1000);
    }

export function closeLiveBatchContestLobbyModal() {
      if (_liveLobbyIntervalId) {
        clearInterval(_liveLobbyIntervalId);
        _liveLobbyIntervalId = null;
      }
      const modal = document.getElementById('live-batch-contest-lobby-modal');
      if (modal) modal.style.display = 'none';
    }

export function openLiveBatchMeritListModal(liveTestId, fromAdminPanel = false) {
      const list = typeof getScheduledLiveTestsList === 'function' ? getScheduledLiveTestsList() : [];
      const lt = list.find(item => String(item.id) === String(liveTestId)) || { id: liveTestId, title: 'Live Test', targetBatch: 'All Batches' };
      const announceState = getLiveTestResultAnnouncementState(lt);
      const status = _collectLiveTestParticipantsAndUserStatus(lt);

      const isAdmin = portalState.currentUser && ['admin', 'superadmin'].includes(String(portalState.currentUser.role || '').toLowerCase());
      const allowAdminDirectInspect = Boolean(fromAdminPanel && isAdmin);

      let modal = document.getElementById('live-batch-merit-list-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'live-batch-merit-list-modal';
        modal.className = 'modal-backdrop';
        modal.style.cssText = 'z-index: 9460; display: flex; align-items: center; justify-content: center; padding: 10px; background: rgba(15,23,42,0.86);';
        document.body.appendChild(modal);
      }

      // Live Test Ranks MUST NOT be visible from student view until the user (including Admin/Superadmin/Monitor) attempts & submits this Live Test
      if (!allowAdminDirectInspect && !status.attempted) {
        modal.innerHTML = `
          <div class="modal-content" style="max-width: 560px; width: 95%; border-radius: 16px; padding: 26px; background: var(--surface); border: 1.5px solid var(--primary); box-shadow: 0 20px 50px rgba(0,0,0,0.4); text-align: center;">
            <div style="width: 54px; height: 54px; border-radius: 50%; background: rgba(79,70,229,0.12); color: var(--primary); display: inline-flex; align-items: center; justify-content: center; font-size: 22px; margin-bottom: 12px;">
              <i class="fa-solid fa-lock"></i>
            </div>
            <h4 style="margin: 0 0 8px; color: var(--secondary); font-size: 17px; font-weight: 800;">Attempt Live Test to Unlock Official Ranks</h4>
            <p style="margin: 0 0 18px; font-size: 13px; color: var(--text-muted); line-height: 1.55;">
              Live Test rankings for <strong>${escapeHtml(lt.title || 'this Live Test')}</strong> are visible only after you attempt and submit the test.
            </p>
            <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('live-batch-merit-list-modal').style.display='none'">Close</button>
          </div>
        `;
        modal.style.display = 'flex';
        return;
      }

      // Live Test Result & Rank list MUST be shown ONLY after the Live Test result is announced!
      if (!announceState.announced && !allowAdminDirectInspect) {
        const submittedBanner = status.attempted
          ? `<div style="margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background: rgba(5,150,105,0.1); border: 1px solid rgba(5,150,105,0.3); color: #047857; font-size: 12.5px; font-weight: 700;">
              <i class="fa-solid fa-circle-check"></i> Your attempt has been recorded! Re-attempting this Live Test is locked.
            </div>`
          : '';
        modal.innerHTML = `
          <div class="modal-content" style="max-width: 540px; width: 100%; border-radius: 16px; padding: 24px; background: var(--surface); border: 1.5px solid #f59e0b; box-shadow: 0 20px 50px rgba(0,0,0,0.4); text-align: center;">
            <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(245,158,11,0.14); color: #d97706; display: inline-flex; align-items: center; justify-content: center; font-size: 22px; margin-bottom: 12px;">
              <i class="fa-solid fa-calendar-check"></i>
            </div>
            <h4 style="margin: 0 0 8px; color: var(--secondary); font-size: 17px; font-weight: 800;">Result Announcement Scheduled</h4>
            ${submittedBanner}
            <p style="margin: 0 0 12px; font-size: 13px; color: var(--text-muted); line-height: 1.55;">
              Your score, scorecard, and official live rank for <strong>${escapeHtml(lt.title || 'this Live Test')}</strong> will be declared on:
            </p>
            <div style="margin: 0 auto 16px; padding: 10px 14px; border-radius: 10px; background: rgba(245,158,11,0.12); border: 1px dashed #d97706; color: #b45309; font-weight: 800; font-size: 14px; display: inline-flex; align-items: center; gap: 8px;">
              <i class="fa-solid fa-clock"></i> ${escapeHtml(announceState.publishTimeLabel || 'Scheduled by Admin')}
            </div>
            <div>
              <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('live-batch-merit-list-modal').style.display='none'">Close</button>
            </div>
          </div>
        `;
        modal.style.display = 'flex';
        return;
      }

      const matching = status.participants || [];
      const isCbtContest = String(lt.category || '').toLowerCase() === 'cbttest';
      const safeLiveIdAttr = String(lt.id || '').replace(/'/g, "\\'");

      let mySummaryCardHtml = '';
      if (status.attempted && status.userRecord) {
        const ur = status.userRecord;
        const myAttemptsList = Array.isArray(status.userAttempts) && status.userAttempts.length > 0 ? status.userAttempts : [ur];
        const myStatusText = String(ur.Status || ur.status || 'EVALUATED').toUpperCase();
        const myStatusColor = myStatusText.includes('PASS') || myStatusText.includes('QUALIF') ? '#059669' : '#dc2626';
        const attemptCountLabel = myAttemptsList.length > 1
          ? `${myAttemptsList.length} ATTEMPTS SUBMITTED`
          : '1 ATTEMPT SUBMITTED';
        const perAttemptButtonsHtml = myAttemptsList
          .map((att, aIdx) => {
            if (att._localOnly) return '';
            const lbl = myAttemptsList.length > 1
              ? `Scorecard #${att._attemptNumber || (aIdx + 1)} (${isCbtContest ? `${att._m ?? 0} Marks` : `${Number(att._a || 0).toFixed(1)}%`})`
              : 'View Full Scorecard';
            return `<button type="button" class="btn btn-primary btn-sm" style="background:#059669; border-color:#059669;" onclick="document.getElementById('live-batch-merit-list-modal').style.display='none'; openMyLiveTestScorecard('${safeLiveIdAttr}', ${allowAdminDirectInspect ? 'true' : 'false'}, ${aIdx})"><i class="fa-solid fa-file-lines"></i> ${escapeHtml(lbl)}</button>`;
          })
          .filter(Boolean)
          .join(' ');
        mySummaryCardHtml = `
          <div style="margin-bottom: 14px; padding: 14px 16px; border-radius: 12px; background: linear-gradient(135deg, rgba(5,150,105,0.11), rgba(37,99,235,0.08)); border: 1.5px solid rgba(5,150,105,0.35);">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 10px;">
              <div style="font-size: 12.5px; font-weight: 800; color: #047857; display: inline-flex; align-items: center; gap: 6px;">
                <i class="fa-solid fa-award"></i> YOUR LIVE RESULT &amp; RANK (${attemptCountLabel})
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px;">${perAttemptButtonsHtml}</div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); gap: 8px;">
              <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Best Live Rank</div>
                <div style="font-size: 17px; font-weight: 900; color: #b45309; font-family: 'JetBrains Mono', monospace;">#${status.userRank} <span style="font-size: 11px; color: var(--text-muted); font-weight: 700;">/ ${status.totalParticipants}</span></div>
              </div>
              ${!isCbtContest ? `
              <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Net Speed</div>
                <div style="font-size: 16px; font-weight: 900; color: var(--primary); font-family: 'JetBrains Mono', monospace;">${Number(ur._w || 0).toFixed(1)} WPM</div>
              </div>
              <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Accuracy</div>
                <div style="font-size: 16px; font-weight: 900; color: var(--secondary); font-family: 'JetBrains Mono', monospace;">${Number(ur._a || 0).toFixed(1)}%</div>
              </div>` : `
              <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Marks Obtained</div>
                <div style="font-size: 16px; font-weight: 900; color: #7c3aed; font-family: 'JetBrains Mono', monospace;">${escapeHtml(ur._m ?? ur.MarksObtained ?? 0)} / ${escapeHtml(ur.TotalMarks ?? lt.totalMarks ?? 100)}</div>
              </div>`}
              <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Result</div>
                <div style="font-size: 13px; font-weight: 900; color: ${myStatusColor}; margin-top: 2px;">${escapeHtml(myStatusText)}</div>
              </div>
            </div>
          </div>
        `;
      }

      const rowsHtml = matching.length === 0
        ? `<tr><td colspan="${isCbtContest ? 4 : 5}" style="text-align:center; padding:22px; color:var(--text-muted);">No candidate submissions were recorded for <strong>${escapeHtml(lt.title || 'this Live Test')}</strong>.</td></tr>`
        : matching.map((r, idx) => {
            const rowBg = r._isMe ? 'background: rgba(5, 150, 105, 0.12);' : '';
            const youTag = r._isMe ? ' <span style="display:inline-block; padding:1px 6px; border-radius:999px; background:#059669; color:#fff; font-size:10px; font-weight:800; margin-left:4px;">YOU</span>' : '';
            const attemptTag = Number(r._totalUserAttempts || 1) > 1
              ? ` <span style="display:inline-block; padding:1px 6px; border-radius:999px; background:rgba(37,99,235,0.14); color:var(--primary); font-size:10px; font-weight:800; margin-left:4px;">Attempt #${Number(r._attemptNumber || 1)}/${Number(r._totalUserAttempts || 1)}</span>`
              : '';
            return `
              <tr style="${rowBg}">
                <td><strong>#${idx + 1}</strong> ${idx === 0 ? '🥇' : (idx === 1 ? '🥈' : (idx === 2 ? '🥉' : ''))}</td>
                <td><strong>${escapeHtml(r.UserName || r.userName || r.UserID || 'Candidate')}</strong>${youTag}${attemptTag}</td>
                ${!isCbtContest ? `<td>${Number(r._w || 0).toFixed(1)} WPM</td><td>${Number(r._a || 0).toFixed(1)}%</td>` : `<td class="mono-num" style="color:#7c3aed; font-weight:800;">${escapeHtml(r._m ?? r.MarksObtained ?? 0)} / ${escapeHtml(r.TotalMarks ?? lt.totalMarks ?? 100)} Marks</td>`}
                <td><span class="role-badge" style="background:${String(r.Status || r.status || '').toUpperCase().includes('PASS') || String(r.Status || r.status || '').toUpperCase().includes('QUALIF') ? 'var(--success)' : 'var(--danger)'}">${escapeHtml(r.Status || r.status || 'EVALUATED')}</span></td>
              </tr>
            `;
          }).join('');

      modal.innerHTML = `
        <div class="modal-content" style="max-width: 1440px; width: 98vw; height: 94dvh; max-height: 94dvh; border-radius: 16px; padding: 20px 24px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 24px 60px rgba(0,0,0,0.45); display: flex; flex-direction: column; gap: 12px; box-sizing: border-box;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 12px; flex-shrink: 0; gap: 10px; flex-wrap: wrap;">
            <div>
              <h4 style="margin: 0; color: var(--secondary); font-size: 18px; font-weight: 800;"><i class="fa-solid fa-trophy" style="color: #d97706;"></i> Official Live Test Rank List — ${escapeHtml(lt.title || 'Live Test')}</h4>
              <p style="margin: 3px 0 0 0; font-size: 12px; color: var(--text-muted);">Live Leaderboard • ${matching.length} Total Attempt${matching.length === 1 ? '' : 's'} (${status.uniqueParticipantsCount || matching.length} Candidate${(status.uniqueParticipantsCount || matching.length) === 1 ? '' : 's'}) · Batch: <strong>${escapeHtml(lt.targetBatch || 'All-India Open')}</strong></p>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <button type="button" class="btn btn-danger btn-sm" onclick="document.getElementById('live-batch-merit-list-modal').style.display='none'"><i class="fa-solid fa-xmark"></i> Close</button>
            </div>
          </div>
          ${mySummaryCardHtml}
          <div style="flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--border); border-radius: 12px;">
            <table border="1" borderColor="var(--border)" cellpadding="10" style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <thead>
                <tr style="background: var(--background); text-align: left; position: sticky; top: 0; z-index: 2;">
                  <th>Rank</th><th>Candidate</th>${!isCbtContest ? '<th>Net Speed</th><th>Accuracy</th>' : '<th>Marks Obtained</th>'}<th>Result</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `;
      modal.classList.remove('hidden');
      modal.style.display = 'flex';
    }

if (typeof window !== 'undefined' && window.__rpPyramidDrillInterval) {
        clearInterval(window.__rpPyramidDrillInterval);
    }
    window.__rpPyramidDrillInterval = setInterval(() => {
        const st = window.__pyramidDrillState;
        if (!st || !st.active) return;
        const audio = getActiveDictationAudioElement();

        const isHtml5Playing = Boolean(audio && !audio.paused && !audio.ended && audio.dataset.useTtsFallback !== 'true');
        const isYtPlaying = Boolean(window.__rpYtDictationPlaying);
        const isTtsPlaying = Boolean(('speechSynthesis' in window) && window.speechSynthesis.speaking && !window.speechSynthesis.paused);
        const isAnyPlaying = isHtml5Playing || isYtPlaying || isTtsPlaying;

        const nowPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (isAnyPlaying) {
            if (st.lastTickPerfMs > 0) {
                const dt = Math.min(1.0, Math.max(0, (nowPerf - st.lastTickPerfMs) / 1000));
                st.elapsedPlaySec = (st.elapsedPlaySec || 0) + dt;
            }
            st.lastTickPerfMs = nowPerf;
        } else {
            st.lastTickPerfMs = 0;
        }

        const stepIntervalSec = Math.max(10, Number(st.stepIntervalSec || 60));
        const wpmSteps = Array.isArray(st.wpmSteps) && st.wpmSteps.length > 0 ? st.wpmSteps : [80, 90, 100, 110];
        const stageIdx = Math.min(wpmSteps.length - 1, Math.floor((st.elapsedPlaySec || 0) / stepIntervalSec));
        const lbl = document.getElementById('pyramid-drill-status-label');
        const nextStepIn = stageIdx < wpmSteps.length - 1
            ? Math.max(1, Math.ceil((stageIdx + 1) * stepIntervalSec - (st.elapsedPlaySec || 0)))
            : 0;

        if (stageIdx !== st.stepIndex) {
            const prevWpm = wpmSteps[st.stepIndex] || wpmSteps[0];
            st.stepIndex = stageIdx;
            const targetWpm = wpmSteps[stageIdx];
            if (typeof setSyncedTargetWpmPace === 'function') {
                setSyncedTargetWpmPace(targetWpm);
            } else if (audio) {
                audio.playbackRate = st.steps[stageIdx] || 1.0;
            }
            const verb = targetWpm < prevWpm ? 'Decreased ↓' : 'Increased ↑';
            if (typeof showToast === 'function') {
                showToast(`Pyramid Speed Ramp ${verb} to ${targetWpm} WPM (Stage ${stageIdx + 1}/${wpmSteps.length})!`, 'info');
            }
        }
        if (lbl) {
            const curWpm = wpmSteps[st.stepIndex] || wpmSteps[0];
            const nxtWpm = stageIdx < wpmSteps.length - 1 ? wpmSteps[stageIdx + 1] : null;
            const deltaVal = nxtWpm !== null ? (nxtWpm - curWpm) : 0;
            const deltaStr = deltaVal >= 0 ? `+${deltaVal}` : `${deltaVal}`;
            lbl.textContent = nextStepIn > 0
                ? `${curWpm} WPM (${st.stepIndex + 1}/${wpmSteps.length} · ${deltaStr} in ${nextStepIn}s)`
                : `${curWpm} WPM (Stage ${wpmSteps.length}/${wpmSteps.length})`;
        }
    }, 250);

document.addEventListener('keydown', (e) => {
        const audioView = document.getElementById('view-audio') || document.getElementById('view-audiodictation');
        const testModal = document.getElementById('active-test-modal');
        const audioViewVisible = isElementVisibleInDom(audioView) || isElementVisibleInDom(testModal);
        if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'F7') {
            if (audioViewVisible) {
                e.preventDefault();
                window.rewindAudioDictationByPedal(3);
            }
        }
    });

export let __mandatoryReadingInterval = null;

window.skipMandatoryReadingPhaseAndUnlock = function() {
        if (__mandatoryReadingInterval) {
            clearInterval(__mandatoryReadingInterval);
            __mandatoryReadingInterval = null;
        }
        if (typeof __activeReadingPhaseInterval !== 'undefined' && __activeReadingPhaseInterval) {
            clearInterval(__activeReadingPhaseInterval);
            __activeReadingPhaseInterval = null;
        }
        document.body.classList.remove('reading-time-fullscreen-lock');
        const banner = document.getElementById('mandatory-reading-phase-banner');
        const startTransBtn = document.getElementById('start-transcription-btn');
        if (banner) {
            banner.classList.add('hidden');
            banner.classList.remove('reading-fullscreen-active');
            banner.style.display = 'none';
        }
        if (startTransBtn) startTransBtn.disabled = false;
        const inputEl = document.getElementById('test-user-input');
        if (inputEl) {
            inputEl.disabled = false;
            inputEl.focus();
        }
        if (typeof __pendingReadingUnlockCallback === 'function') {
            const cb = __pendingReadingUnlockCallback;
            __pendingReadingUnlockCallback = null;
            cb();
        } else if (typeof window.startAudioTranscription === 'function') {
            window.startAudioTranscription();
        }
    };

window.backToDictationRoomFromReadingPhase = function() {
        if (__mandatoryReadingInterval) {
            clearInterval(__mandatoryReadingInterval);
            __mandatoryReadingInterval = null;
        }
        if (typeof __activeReadingPhaseInterval !== 'undefined' && __activeReadingPhaseInterval) {
            clearInterval(__activeReadingPhaseInterval);
            __activeReadingPhaseInterval = null;
        }
        __pendingReadingUnlockCallback = null;
        document.body.classList.remove('reading-time-fullscreen-lock');
        const banner = document.getElementById('mandatory-reading-phase-banner');
        if (banner) {
            banner.classList.add('hidden');
            banner.classList.remove('reading-fullscreen-active');
            banner.style.display = 'none';
        }
        if (portalState.currentTestMaterialType === 'audio' && portalState.pendingAudioDictationItem) {
            const pItem = portalState.pendingAudioDictationItem;
            startAudioDictationTestById(pItem.ID || pItem.id, pItem);
        } else if (typeof cancelStenoTest === 'function') {
            cancelStenoTest({ forceDirect: true });
        }
    };

export let __learningGhostInterval = null;

portalState.__modalGhostInterval = null;

window.toggleLearningGhostPacer = function(enabled) {
        if (__learningGhostInterval) {
            clearInterval(__learningGhostInterval);
            __learningGhostInterval = null;
        }
        if (!enabled) {
            document.querySelectorAll('.ghost-pacer-caret').forEach(el => el.classList.remove('ghost-pacer-caret', 'bg-amber-300/60', 'border-b-2', 'border-amber-500'));
            return;
        }
        const wpm = Number(document.getElementById('learning-ghost-pacer-wpm')?.value || 35);
        const charsPerSec = (wpm * 5) / 60;
        const startTs = Date.now();
        __learningGhostInterval = setInterval(() => {
            const container = document.getElementById('learning-target-display') || document.getElementById('learning-display-text');
            if (!container) return;
            const spans = container.querySelectorAll('span');
            if (!spans.length) return;
            const targetIdx = Math.min(spans.length - 1, Math.floor(((Date.now() - startTs) / 1000) * charsPerSec));
            spans.forEach((s, idx) => {
                if (idx === targetIdx) {
                    s.classList.add('ghost-pacer-caret', 'bg-amber-300/60', 'border-b-2', 'border-amber-500');
                } else if (s.classList.contains('ghost-pacer-caret')) {
                    s.classList.remove('ghost-pacer-caret', 'bg-amber-300/60', 'border-b-2', 'border-amber-500');
                }
            });
        }, 180);
    };

window.updateLearningGhostPacerWpm = function() {
        const toggle = document.getElementById('learning-ghost-pacer-toggle');
        if (toggle && toggle.checked) window.toggleLearningGhostPacer(true);
    };

window.__uploadedShorthandPadPhotoDataUrl = '';

window.__uploadedShorthandPadDataUrl = '';

window.__shorthandPadCameraStream = null;

window.__shorthandPadCameraFacing = 'environment';

window.__shorthandPadLightboxScale = 1;

window.__serverShorthandPadsCache = [];

export function compressCanvasToShorthandDataUrl(canvas) {
        let quality = 0.80;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 180000 && quality > 0.42) {
            quality -= 0.08;
            dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 180000) {
            const smallCanvas = document.createElement('canvas');
            const scale = 0.72;
            smallCanvas.width = Math.max(480, Math.round(canvas.width * scale));
            smallCanvas.height = Math.max(360, Math.round(canvas.height * scale));
            const sctx = smallCanvas.getContext('2d');
            if (sctx) {
                sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
                dataUrl = smallCanvas.toDataURL('image/jpeg', 0.68);
            }
        }
        return dataUrl;
    }

export function applySelectedShorthandPadDataUrl(dataUrl, labelText) {
        window.__uploadedShorthandPadPhotoDataUrl = dataUrl;
        window.__uploadedShorthandPadDataUrl = dataUrl;
        const previewStrip = document.getElementById('shorthand-pad-preview-strip') || document.getElementById('steno-pad-photo-preview-strip');
        const dropzoneEl = document.getElementById('shorthand-pad-dropzone');
        const thumb = document.getElementById('shorthand-pad-preview-img') || document.getElementById('steno-pad-photo-thumb');
        const statusTxt = document.getElementById('steno-pad-photo-status-text');
        const uploadBadge = document.getElementById('shorthand-pad-upload-status');
        if (thumb) thumb.src = dataUrl;
        if (dropzoneEl) dropzoneEl.style.display = 'none';
        if (previewStrip) previewStrip.style.display = 'flex';
        if (uploadBadge) {
            uploadBadge.textContent = 'Photo ready — click Upload to Monitor & Admin';
            uploadBadge.style.color = '#059669';
        }
        const kb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
        if (statusTxt) statusTxt.textContent = `${labelText} (${kb} KB) — ready to send to Monitor, Admin & Superadmin.`;
    }

export async function startShorthandPadCameraStream() {
        const video = document.getElementById('shorthand-pad-camera-video');
        const errBox = document.getElementById('shorthand-pad-camera-error');
        const snapBtn = document.getElementById('shorthand-pad-snap-btn');
        if (!video) return;

        if (window.__shorthandPadCameraStream) {
            try { window.__shorthandPadCameraStream.getTracks().forEach(t => t.stop()); } catch (e) {}
            window.__shorthandPadCameraStream = null;
        }
        if (errBox) {
            errBox.style.display = 'none';
            errBox.innerHTML = '';
        }
        video.style.display = 'block';
        if (snapBtn) snapBtn.disabled = false;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            video.style.display = 'none';
            if (snapBtn) snapBtn.disabled = true;
            if (errBox) {
                errBox.style.display = 'block';
                errBox.innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="font-size: 24px; color: #f59e0b; display: block; margin-bottom: 8px;"></i>Live camera API is unavailable in this browser/context.<br>Click <strong>Upload Image File Instead</strong> below to choose a photo from your device or phone camera.';
            }
            return;
        }

        try {
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: window.__shorthandPadCameraFacing || 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
                    audio: false
                });
            } catch (primaryErr) {
                stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
            window.__shorthandPadCameraStream = stream;
            video.srcObject = stream;
            await video.play().catch(() => {});
        } catch (err) {
            video.style.display = 'none';
            if (snapBtn) snapBtn.disabled = true;
            if (errBox) {
                errBox.style.display = 'block';
                errBox.innerHTML = `<i class="fa-solid fa-camera-slash" style="font-size: 24px; color: #f87171; display: block; margin-bottom: 8px;"></i>Camera access was blocked or no camera was detected (${escapeHtml(err.message || 'Permission denied')}).<br>Click <strong>Upload Image File Instead</strong> below to attach a photo from your device.`;
            }
        }
    }

window.openShorthandPadCameraModal = function() {
        const modal = document.getElementById('shorthand-pad-camera-modal');
        if (!modal) {
            document.getElementById('steno-pad-camera-input')?.click();
            return;
        }
        modal.style.display = 'flex';
        startShorthandPadCameraStream();
    };

window.closeShorthandPadCameraModal = function() {
        if (window.__shorthandPadCameraStream) {
            try { window.__shorthandPadCameraStream.getTracks().forEach(t => t.stop()); } catch (e) {}
            window.__shorthandPadCameraStream = null;
        }
        const video = document.getElementById('shorthand-pad-camera-video');
        if (video) video.srcObject = null;
        const modal = document.getElementById('shorthand-pad-camera-modal');
        if (modal) modal.style.display = 'none';
    };

window.switchShorthandPadCameraFacing = function() {
        window.__shorthandPadCameraFacing = window.__shorthandPadCameraFacing === 'environment' ? 'user' : 'environment';
        startShorthandPadCameraStream();
    };

window.captureShorthandPadPhotoFromCamera = function() {
        const video = document.getElementById('shorthand-pad-camera-video');
        if (!video || !video.videoWidth || !video.videoHeight) {
            if (typeof showToast === 'function') showToast('Camera preview is not ready yet. Please wait or upload from device.');
            return;
        }
        const maxDim = 960;
        let w = video.videoWidth;
        let h = video.videoHeight;
        if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, w, h);
        const dataUrl = compressCanvasToShorthandDataUrl(canvas);
        applySelectedShorthandPadDataUrl(dataUrl, 'Camera Capture');
        window.closeShorthandPadCameraModal();
        if (typeof showToast === 'function') showToast('Shorthand pad photo captured! Click "Upload to Monitor & Admin" to submit it.');
    };

window.handleShorthandPadPhotoUpload = async function(inputEl) {
        const file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) return;
        try {
            const rawDataUrl = await readFileAsDataUrlSafe(file);
            const img = new Image();
            img.onload = function() {
                const maxDim = 960;
                let w = img.naturalWidth || img.width || 800;
                let h = img.naturalHeight || img.height || 600;
                if (w > maxDim || h > maxDim) {
                    const ratio = Math.min(maxDim / w, maxDim / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(img, 0, 0, w, h);
                    const compressed = compressCanvasToShorthandDataUrl(canvas);
                    applySelectedShorthandPadDataUrl(compressed, file.name);
                } else {
                    applySelectedShorthandPadDataUrl(rawDataUrl, file.name);
                }
                if (typeof showToast === 'function') showToast('Photo attached! Click "Upload to Monitor & Admin" to send it for review.');
            };
            img.onerror = function() {
                applySelectedShorthandPadDataUrl(rawDataUrl, file.name);
            };
            img.src = rawDataUrl;
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast('❌ ' + ((err && err.message) || 'Could not read the selected photo. Please re-select it from local storage.'), true);
            }
            if (inputEl) inputEl.value = '';
        }
    };

window.clearShorthandPadPhotoUpload = function() {
        window.__uploadedShorthandPadPhotoDataUrl = '';
        window.__uploadedShorthandPadDataUrl = '';
        const inputEl = document.getElementById('steno-pad-camera-input');
        const previewStrip = document.getElementById('shorthand-pad-preview-strip') || document.getElementById('steno-pad-photo-preview-strip');
        const dropzoneEl = document.getElementById('shorthand-pad-dropzone');
        const statusTxt = document.getElementById('steno-pad-photo-status-text');
        const uploadBadge = document.getElementById('shorthand-pad-upload-status');
        const noteEl = document.getElementById('shorthand-pad-student-note');
        if (inputEl) inputEl.value = '';
        if (noteEl) noteEl.value = '';
        if (previewStrip) previewStrip.style.display = 'none';
        if (dropzoneEl) dropzoneEl.style.display = 'flex';
        if (uploadBadge) {
            uploadBadge.textContent = 'No photo selected';
            uploadBadge.style.color = 'var(--text-muted)';
        }
        if (statusTxt) statusTxt.textContent = 'Shorthand notebook photo ready.';
    };

window.uploadShorthandPadToServer = async function() {
        return rpWithActionLock('shorthand_pad_upload', 'btn-upload-shorthand-pad-server', async () => {
        const dataUrl = window.__uploadedShorthandPadDataUrl || window.__uploadedShorthandPadPhotoDataUrl || '';
        if (!dataUrl) {
            if (typeof showToast === 'function') showToast('Please capture or choose a shorthand notebook photo first.');
            return;
        }
        const activeUserId = (typeof portalState.currentUser !== 'undefined' && portalState.currentUser) ? (portalState.currentUser.userId || portalState.currentUser.id) : '';
        if (!activeUserId) {
            if (typeof showToast === 'function') showToast('Please sign in before uploading a shorthand pad photo.');
            return;
        }
        const btn = document.getElementById('btn-upload-shorthand-pad-server');
        const statusBadge = document.getElementById('shorthand-pad-upload-status');
        const diagEl = document.getElementById('shorthand-pad-diagnosis-tag');
        const noteEl = document.getElementById('shorthand-pad-student-note');
        const item = portalState.pendingAudioDictationItem || window.pendingAudioDictationItem || {};

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading...';
        }
        try {
            const cleanDataUrl = String(dataUrl || '').trim();
            const safeMatTitle = String(item.Title || portalState.currentExamName || 'Dictation Exercise');
            const safeFileName = `ShorthandPad_${activeUserId}_${Date.now()}.jpg`;
            const res = await apiCall('uploadShorthandPad', {
                userId: activeUserId,
                userName: portalState.currentUser.name || portalState.currentUser.email || 'Student',
                batch: portalState.currentUser.batch || 'RP-Trail',
                materialId: String(item.ID || item.id || ''),
                materialTitle: safeMatTitle,
                diagnosisTag: diagEl ? diagEl.value : 'Pending Mentor Review',
                notes: noteEl ? noteEl.value.trim() : '',
                fileName: safeFileName,
                mimeType: 'image/jpeg',
                imageDataUrl: cleanDataUrl
            });
            if (res && res.success) {
                const storedInDrive = Boolean(res.driveFileId || (res.photoUrl && String(res.photoUrl).includes('drive.google.com')));
                const resolvedPadUrl = String(res.photoUrl || res.imageUrl || res.driveUrl || cleanDataUrl || '').trim();
                const liveObj = window.activeScheduledLiveTestObj || null;
                const padIdVal = res.padId || res.id || ('PAD-' + Date.now());
                const nowMs = Date.now();
                const padRecord = {
                    ID: padIdVal,
                    id: padIdVal,
                    padId: padIdVal,
                    UserID: activeUserId,
                    userId: activeUserId,
                    MaterialID: String(item.ID || item.id || ''),
                    materialId: String(item.ID || item.id || ''),
                    LiveTestID: String(liveObj?.id || ''),
                    liveTestId: String(liveObj?.id || ''),
                    PassageTitle: safeMatTitle,
                    Title: safeMatTitle,
                    ExamName: String(liveObj?.title || portalState.currentExamName || safeMatTitle),
                    ImageUrl: resolvedPadUrl,
                    imageUrl: resolvedPadUrl,
                    PhotoUrl: resolvedPadUrl,
                    fileUrl: resolvedPadUrl,
                    uploadedAt: nowMs,
                    uploadedAtMs: nowMs
                };
                window.__lastUploadedShorthandPadMeta = padRecord;
                window.__lastUploadedShorthandPadDataUrl = resolvedPadUrl;
                if (!Array.isArray(window.allShorthandPadsList)) window.allShorthandPadsList = [];
                window.allShorthandPadsList.unshift(padRecord);
                if (!Array.isArray(window.__serverShorthandPadsCache)) window.__serverShorthandPadsCache = [];
                window.__serverShorthandPadsCache.unshift(padRecord);
                try {
                    const cacheKey = 'rp_user_shorthand_pads_v1';
                    const existing = JSON.parse(localStorage.getItem(cacheKey) || '[]');
                    const listArr = Array.isArray(existing) ? existing : [];
                    const storable = { ...padRecord, ImageUrl: resolvedPadUrl.length < 350000 ? resolvedPadUrl : String(res.photoUrl || ''), imageUrl: resolvedPadUrl.length < 350000 ? resolvedPadUrl : String(res.photoUrl || ''), PhotoUrl: resolvedPadUrl.length < 350000 ? resolvedPadUrl : String(res.photoUrl || ''), fileUrl: resolvedPadUrl.length < 350000 ? resolvedPadUrl : String(res.photoUrl || '') };
                    listArr.unshift(storable);
                    localStorage.setItem(cacheKey, JSON.stringify(listArr.slice(0, 8)));
                } catch (_lsErr) {}
                if (statusBadge) {
                    statusBadge.textContent = storedInDrive
                      ? 'Saved to Google Drive & Sheet'
                      : 'Submitted to Monitor & Admin';
                    statusBadge.style.color = '#059669';
                }
                if (typeof showToast === 'function') {
                    showToast(res.message || (storedInDrive
                      ? 'Shorthand pad photo saved to Google Drive & Sheet! Your Batch Monitor & Admin can now inspect it.'
                      : 'Shorthand pad photo uploaded! Your Batch Monitor & Admin can now inspect it.'));
                }
                if (typeof loadShorthandPadsFromServer === 'function') {
                    loadShorthandPadsFromServer('batchhub', false);
                    loadShorthandPadsFromServer('admin', false);
                }
            } else {
                throw new Error((res && (res.message || res.error)) || 'Upload failed on server');
            }
        } catch (err) {
            if (statusBadge) {
                statusBadge.textContent = 'Upload failed — retry';
                statusBadge.style.color = '#dc2626';
            }
            if (typeof showToast === 'function') showToast('Could not upload shorthand pad: ' + (err.message || err), true);
        } finally {
            window.__uploadedShorthandPadDataUrl = '';
            window.__uploadedShorthandPadPhotoDataUrl = '';
            if (noteEl) noteEl.value = '';
            if (diagEl) diagEl.selectedIndex = 0;
            const padFileInp = document.getElementById('shorthand-pad-file-input');
            if (padFileInp) padFileInp.value = '';
            const padCameraInp = document.getElementById('shorthand-pad-camera-input');
            if (padCameraInp) padCameraInp.value = '';
            const padPreview = document.getElementById('shorthand-pad-preview-img');
            if (padPreview) {
                padPreview.src = '';
                padPreview.style.display = 'none';
            }
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Upload to Monitor &amp; Admin';
            }
        }
        });
    };

window.openShorthandPadLightbox = function(src, title) {
        if (!src) return;
        const modal = document.getElementById('shorthand-pad-lightbox-modal');
        const img = document.getElementById('shorthand-pad-lightbox-img');
        const titleEl = document.getElementById('shorthand-pad-lightbox-title');
        if (!modal || !img) return;
        window.__shorthandPadLightboxScale = 1;
        const rawSrcStr = String(src).trim();
        img.dataset.rpOrigSrc = rawSrcStr;
        img.dataset.rpImgStage = '';
        img.referrerPolicy = 'no-referrer';
        img.onerror = function() {
          if (typeof window.rpHandleImageError === 'function') {
            window.rpHandleImageError(this, false);
          }
        };
        const resolvedLightboxSrc = rawSrcStr.startsWith('data:')
          ? rawSrcStr
          : (typeof getUniversalUrl === 'function' ? getUniversalUrl(rawSrcStr, 'image') : rawSrcStr);
        img.src = resolvedLightboxSrc;
        img.style.width = '100%';
        img.style.maxWidth = '100%';
        if (titleEl) titleEl.textContent = title || 'Shorthand Notebook Page Preview';
        const lbl = document.getElementById('shorthand-pad-lightbox-zoom-label');
        if (lbl) lbl.textContent = '100%';
        modal.style.display = 'flex';
    };

window.closeShorthandPadLightbox = function() {
        const modal = document.getElementById('shorthand-pad-lightbox-modal');
        if (modal) modal.style.display = 'none';
    };

window.adjustShorthandPadLightboxZoom = function(delta) {
        const img = document.getElementById('shorthand-pad-lightbox-img');
        const lbl = document.getElementById('shorthand-pad-lightbox-zoom-label');
        if (!img) return;
        const next = delta === 0 ? 1 : Math.max(0.5, Math.min(2.5, (window.__shorthandPadLightboxScale || 1) + delta));
        window.__shorthandPadLightboxScale = Math.round(next * 100) / 100;
        const pct = Math.round(window.__shorthandPadLightboxScale * 100);
        img.style.maxWidth = pct > 100 ? 'none' : '100%';
        img.style.width = pct + '%';
        if (lbl) lbl.textContent = pct + '%';
    };

window.loadShorthandPadsFromServer = async function(targetContext = 'batchhub', showToastOnDone = false) {
        if (!portalState.currentUser || !portalState.currentUser.userId) return;
        const listEl = document.getElementById(targetContext === 'admin' ? 'admin-shorthand-pads-list' : 'batchhub-shorthand-pads-list');
        if (listEl) {
            listEl.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 20px; color: var(--text-muted); font-size: 12.5px;"><i class="fa-solid fa-spinner fa-spin"></i> Loading shorthand pad submissions from server...</div>';
        }
        try {
            const res = await apiCall('getShorthandPads', {}, true);
            if (res && res.success) {
                window.__serverShorthandPadsCache = Array.isArray(res.pads) ? res.pads : [];
                window.__canReviewShorthandPads = Boolean(res.canReview);
                window.renderShorthandPadsGallery('batchhub');
                window.renderShorthandPadsGallery('admin');
                if (showToastOnDone && typeof showToast === 'function') {
                    showToast(`Loaded ${window.__serverShorthandPadsCache.length} shorthand pad submission(s) from server.`);
                }
            } else {
                throw new Error((res && (res.message || res.error)) || 'Failed to fetch shorthand pads');
            }
        } catch (err) {
            if (listEl) {
                listEl.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 18px; color: #dc2626; font-size: 12.5px; border: 1px dashed rgba(220,38,38,0.35); border-radius: 10px;">Unable to load shorthand pad submissions from server (${escapeHtml(err.message || 'Error')}).</div>`;
            }
        }
    };

window.renderShorthandPadsGallery = function(targetContext = 'batchhub') {
        const isAdminCtx = targetContext === 'admin';
        const listEl = document.getElementById(isAdminCtx ? 'admin-shorthand-pads-list' : 'batchhub-shorthand-pads-list');
        const countEl = document.getElementById(isAdminCtx ? 'admin-shorthand-pads-count' : 'batchhub-shorthand-pads-count');
        const statusSel = document.getElementById(isAdminCtx ? 'admin-pads-status-filter' : 'batchhub-pads-status-filter');
        const searchIn = isAdminCtx ? document.getElementById('admin-pads-search-input') : null;
        if (!listEl) return;

        const rawPads = Array.isArray(window.__serverShorthandPadsCache) ? window.__serverShorthandPadsCache : [];
        const statusVal = statusSel ? statusSel.value : 'ALL';
        const q = searchIn ? searchIn.value.trim().toLowerCase() : '';

        const filtered = rawPads.filter(p => {
            if (statusVal !== 'ALL' && String(p.ReviewStatus || 'Pending Review') !== statusVal) return false;
            if (q) {
                const hay = `${p.UserName || ''} ${p.Batch || ''} ${p.MaterialTitle || ''} ${p.DiagnosisTag || ''} ${p.Notes || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (countEl) {
            countEl.textContent = `${filtered.length} submission${filtered.length === 1 ? '' : 's'}`;
        }

        if (filtered.length === 0) {
            listEl.innerHTML = `
                <div style="grid-column: 1 / -1; text-align: center; padding: 22px; color: var(--text-muted); font-size: 12.5px; border: 1px dashed var(--border); border-radius: 10px;">
                    No shorthand notebook submissions found for this filter yet. Students can snap or upload their pad photo inside the <strong>Dictation &amp; Transcribe Room</strong>.
                </div>
            `;
            return;
        }

        const roleLower = String((typeof portalState.currentUser !== 'undefined' && portalState.currentUser && portalState.currentUser.role) || '').toLowerCase();
        const isReviewer = Boolean(window.__canReviewShorthandPads) || roleLower === 'admin' || roleLower === 'superadmin';

        listEl.innerHTML = filtered.map(pad => {
            const padId = String(pad.PadID || '');
            const safePadId = padId.replace(/'/g, "\\'");
            const imgSrc = String(pad.ImageDataOrUrl || pad.ImageUrl || pad.PhotoUrl || pad.fileUrl || '');
            const displayThumbSrc = imgSrc && !imgSrc.startsWith('data:') && typeof getUniversalUrl === 'function'
              ? getUniversalUrl(imgSrc, 'image')
              : imgSrc;
            const status = String(pad.ReviewStatus || 'Pending Review');
            const statusColor = status === 'Reviewed' ? '#059669' : (status === 'Needs Practice' ? '#d97706' : '#2563eb');
            const submittedAt = pad.SubmittedAt ? new Date(pad.SubmittedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
            const safeTitle = escapeHtml(`${pad.UserName || 'Student'} — ${pad.MaterialTitle || 'Shorthand Pad'}`).replace(/'/g, "\\'");
            const activeUid = (typeof portalState.currentUser !== 'undefined' && portalState.currentUser) ? (portalState.currentUser.userId || portalState.currentUser.id) : '';
            const canDelete = isReviewer || (Boolean(activeUid) && String(activeUid) === String(pad.UserID));

            return `
                <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                        <div style="min-width: 0;">
                            <div style="font-size: 13px; font-weight: 800; color: var(--secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(pad.UserName || 'Student')}</div>
                            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(pad.Batch || 'General')} &middot; ${escapeHtml(submittedAt)}</div>
                        </div>
                        <span style="font-size: 11px; font-weight: 700; color: ${statusColor}; white-space: nowrap;">${escapeHtml(status)}</span>
                    </div>

                    <div style="position: relative; border-radius: 8px; overflow: hidden; background: #0f172a; border: 1px solid var(--border); aspect-ratio: 4 / 3; cursor: zoom-in;" onclick="openShorthandPadLightbox(this.querySelector('img')?.src || '${imgSrc.replace(/'/g, "\\'")}', '${safeTitle}')">
                        <img src="${escapeHtml(displayThumbSrc)}" data-rp-orig-src="${escapeHtml(imgSrc)}" referrerpolicy="no-referrer" alt="Shorthand Notebook Submission" loading="lazy" style="width: 100%; height: 100%; object-fit: cover; display: block;" onerror="window.rpHandleImageError && window.rpHandleImageError(this, false)">
                        <span style="position: absolute; bottom: 6px; right: 6px; background: rgba(15,23,42,0.78); color: #fff; font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 6px;">
                            <i class="fa-solid fa-magnifying-glass-plus"></i> Zoom
                        </span>
                    </div>

                    <div style="font-size: 12px; color: var(--secondary); line-height: 1.45;">
                        <div><strong>Exercise:</strong> ${escapeHtml(pad.MaterialTitle || 'Dictation')}</div>
                        <div style="color: var(--text-muted); font-size: 11.5px; margin-top: 2px;"><strong>Tag:</strong> ${escapeHtml(pad.DiagnosisTag || 'Pending Mentor Review')}</div>
                        ${pad.Notes ? `<div style="color: var(--text-muted); font-size: 11.5px; margin-top: 3px;"><strong>Student Note:</strong> ${escapeHtml(pad.Notes)}</div>` : ''}
                    </div>

                    ${pad.ReviewerRemarks ? `
                        <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 11.5px; color: var(--secondary);">
                            <div style="font-weight: 800; color: #059669; margin-bottom: 2px;">Mentor / Admin Remark (${escapeHtml(pad.ReviewedBy || 'Reviewer')}${pad.ReviewerRole ? ' · ' + escapeHtml(pad.ReviewerRole) : ''}):</div>
                            <div>${escapeHtml(pad.ReviewerRemarks)}</div>
                        </div>
                    ` : ''}

                    ${isReviewer ? `
                        <div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--border); padding-top: 8px;">
                            <div style="display: flex; gap: 6px; align-items: center;">
                                <select id="pad-review-status-${targetContext}-${escapeHtml(padId)}" class="form-control" style="padding: 4px 8px; font-size: 11.5px; min-height: 30px; margin: 0; flex: 1;">
                                    <option value="Reviewed" ${status === 'Reviewed' ? 'selected' : ''}>Reviewed</option>
                                    <option value="Needs Practice" ${status === 'Needs Practice' ? 'selected' : ''}>Needs Practice</option>
                                    <option value="Pending Review" ${status === 'Pending Review' ? 'selected' : ''}>Pending Review</option>
                                </select>
                                <button type="button" class="btn btn-primary btn-sm" style="padding: 5px 10px; font-size: 11px;" onclick="submitShorthandPadReview('${safePadId}', '${targetContext}')">Save Review</button>
                                ${canDelete ? `<button type="button" class="btn btn-secondary btn-sm" style="padding: 5px 8px; font-size: 11px; color: #9f1239; border-color: rgba(225,29,72,0.28); background: transparent;" onclick="deleteShorthandPadSubmission('${safePadId}', '${targetContext}')" title="Delete Upload"><i class="fa-solid fa-trash"></i></button>` : ''}
                            </div>
                            <input type="text" id="pad-review-remarks-${targetContext}-${escapeHtml(padId)}" class="form-control" value="${escapeHtml(pad.ReviewerRemarks || '')}" placeholder="Write outline feedback or remarks for student..." style="padding: 5px 8px; font-size: 11.5px; min-height: 30px; margin: 0;">
                        </div>
                    ` : (canDelete ? `
                        <div style="display: flex; justify-content: flex-end; border-top: 1px solid var(--border); padding-top: 8px;">
                            <button type="button" class="btn btn-secondary btn-sm" style="padding: 4px 10px; font-size: 11px; color: #dc2626;" onclick="deleteShorthandPadSubmission('${safePadId}', '${targetContext}')"><i class="fa-solid fa-trash"></i> Remove My Upload</button>
                        </div>
                    ` : '')}
                </div>
            `;
        }).join('');
    };

window.submitShorthandPadReview = async function(padId, targetContext = 'batchhub') {
        const statusEl = document.getElementById(`pad-review-status-${targetContext}-${padId}`);
        const remarksEl = document.getElementById(`pad-review-remarks-${targetContext}-${padId}`);
        try {
            const res = await apiCall('reviewShorthandPad', {
                padId: padId,
                reviewStatus: statusEl ? statusEl.value : 'Reviewed',
                reviewerRemarks: remarksEl ? remarksEl.value.trim() : ''
            });
            if (res && res.success) {
                if (typeof showToast === 'function') showToast('Shorthand pad review saved!');
                window.loadShorthandPadsFromServer(targetContext, false);
            } else {
                throw new Error((res && (res.message || res.error)) || 'Could not save review');
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast('Review failed: ' + (err.message || err));
        }
    };

window.deleteShorthandPadSubmission = async function(padId, targetContext = 'batchhub') {
        try {
            const res = await apiCall('deleteShorthandPad', { padId: padId });
            if (res && res.success) {
                if (typeof showToast === 'function') showToast('Shorthand pad submission removed.');
                window.loadShorthandPadsFromServer(targetContext, false);
            } else {
                throw new Error((res && (res.message || res.error)) || 'Delete failed');
            }
        } catch (err) {
            if (typeof showToast === 'function') showToast('Delete failed: ' + (err.message || err));
        }
    };

window.showShorthandHoverTooltip = function(evt, word, index, totalWords) {
        const tip = document.getElementById('shorthand-outline-hover-tooltip');
        if (!tip) return;
        const clean = String(word || '').replace(/[^a-zA-Z0-9\u0900-\u097F'-]/g, '') || word;
        const wEl = document.getElementById('shorthand-tip-word');
        const sysEl = document.getElementById('shorthand-tip-system');
        const svgBox = document.getElementById('shorthand-tip-svg-box');
        const strokeEl = document.getElementById('shorthand-tip-stroke-desc');

        if (wEl) wEl.textContent = clean;
        const info = (typeof window.generatePitmanOutlineBreakdown === 'function')
            ? window.generatePitmanOutlineBreakdown(clean)
            : null;
        if (sysEl) sysEl.textContent = (info && info.category) || 'Pitman 2000';

        // Generate a clean, deterministic vector stroke path for the hovered word
        const chars = clean.toLowerCase();
        let dPath = 'M 20 35 ';
        let x = 20, y = 35;
        for (let i = 0; i < Math.min(6, chars.length); i++) {
            const c = chars.charCodeAt(i);
            const dx = 22 + (c % 11);
            const dy = ((c % 3) - 1) * 14;
            if (c % 2 === 0) {
                dPath += `Q ${x + dx / 2} ${y - 14} ${x + dx} ${Math.max(12, Math.min(48, y + dy))} `;
            } else {
                dPath += `L ${x + dx} ${Math.max(12, Math.min(48, y + dy))} `;
            }
            x += dx;
            y = Math.max(12, Math.min(48, y + dy));
        }
        if (svgBox) {
            svgBox.innerHTML = `<svg viewBox="0 0 190 56" class="w-full h-12"><path d="${dPath}" fill="none" stroke="#38bdf8" stroke-width="2.8" stroke-linecap="round"/><circle cx="${Math.min(175, x - 6)}" cy="${Math.max(10, y - 8)}" r="2.8" fill="#fbbf24"/></svg>`;
        }
        const secEst = Math.max(0, Math.round((Number(index || 0) / Math.max(1, Number(totalWords || 100))) * 300));
        const mm = String(Math.floor(secEst / 60)).padStart(2, '0');
        const ss = String(secEst % 60).padStart(2, '0');
        if (strokeEl) {
            const rawStrokeMsg = (info && info.strokeBreakdown) ? String(info.strokeBreakdown) : `Standard consonant stem + vowel indicator for "${clean}".`;
            strokeEl.innerHTML = `${escapeHtml(rawStrokeMsg)}<br><span style="color:#6ee7b7;font-weight:800;">🔊 Click word to jump Dictation Audio to ${mm}:${ss}</span>`;
        }

        tip.classList.remove('hidden');
        tip.style.display = 'block';
        const clientX = evt && evt.clientX ? evt.clientX : 200;
        const clientY = evt && evt.clientY ? evt.clientY : 200;
        tip.style.left = `${Math.min(window.innerWidth - 280, Math.max(12, clientX - 110))}px`;
        tip.style.top = `${Math.max(12, clientY - 155)}px`;
    };

window.hideShorthandHoverTooltip = function() {
        const tip = document.getElementById('shorthand-outline-hover-tooltip');
        if (tip) {
            tip.classList.add('hidden');
            tip.style.display = 'none';
        }
    };

window.jumpDictationAudioToWordTimestamp = function(wordIdx, totalWords, wordText) {
        const ratio = Math.max(0, Math.min(0.98, Number(wordIdx || 0) / Math.max(1, Number(totalWords || 100))));
        const audioEl = document.getElementById('stenoshala-dictation-audio') || document.getElementById('dictation-audio-player');
        if (audioEl && audioEl.src && isFinite(audioEl.duration) && audioEl.duration > 0) {
            audioEl.currentTime = Math.round(audioEl.duration * ratio);
            audioEl.play().catch(() => {});
            const mm = String(Math.floor(audioEl.currentTime / 60)).padStart(2, '0');
            const ss = String(Math.floor(audioEl.currentTime % 60)).padStart(2, '0');
            if (typeof showToast === 'function') showToast(`Karaoke Replay: Jumped dictation audio to "${wordText}" at ${mm}:${ss}!`, 'success');
            return;
        }
        // Fallback: speak the surrounding phrase using Web Speech API at the student's selected WPM & Accent
        if ('speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(String(wordText || ''));
                u.lang = 'en-IN';
                u.rate = 0.95;
                window.speechSynthesis.speak(u);
            } catch (e) {}
        }
        const estSec = Math.round(ratio * 300);
        const mm = String(Math.floor(estSec / 60)).padStart(2, '0');
        const ss = String(estSec % 60).padStart(2, '0');
        if (typeof showToast === 'function') showToast(`Karaoke Audio Replay: Replaying "${wordText}" (Timestamp ${mm}:${ss})`, 'info');
    };

export function isDictationPassageReadyForTranscription(sourceType = 'audio') {
    if (window._rpDictationWordsHydrating) return false;
    const src = String(sourceType || 'audio').toLowerCase().trim();
    if (src !== 'audio' && src !== 'pitman') return true;
    const candidateItem = portalState.pendingAudioDictationItem || window._activeAudioDictationMaterialItem || null;
    const rawRef = String(
      portalState.currentReferenceText
      || window.fullMasterPassageText
      || window.__originalFullAudioPassageText
      || (candidateItem && candidateItem.ThumbnailUrl && !/^https?:\/\//i.test(String(candidateItem.ThumbnailUrl)) ? candidateItem.ThumbnailUrl : '')
      || (candidateItem && candidateItem.ContentOrUrl && !/^https?:\/\//i.test(String(candidateItem.ContentOrUrl)) ? candidateItem.ContentOrUrl : '')
      || ''
    ).trim();
    if (!rawRef || rawRef === '-') return false;
    if (/^(https?:\/\/|\/|\.\/|data:|blob:|STREAM_REF:|CBT_SHEET:)/i.test(rawRef)) return false;
    if (/^(loading|syncing|preparing)\b/i.test(rawRef) && rawRef.length < 40) return false;
    const wordTokens = rawRef.split(/\s+/).filter(Boolean);
    return wordTokens.length >= 1;
  }
window.isDictationPassageReadyForTranscription = isDictationPassageReadyForTranscription;

export function syncTranscribeNowButtonState() {
    const btn = document.getElementById('dictation-transcribe-now-btn');
    if (!btn) return;
    const ready = isDictationPassageReadyForTranscription('audio');
    const isLiveGateLocked = Boolean(
      window.activeScheduledLiveTestObj &&
      window.__rpLiveDictationStartedOnce &&
      !window.__rpLiveDictationCompletedOnce &&
      !window.__rpLiveDictationFallbackUnlocked
    );
    const enabled = ready && !isLiveGateLocked;
    btn.disabled = !enabled;
    btn.style.opacity = enabled ? '1' : '0.55';
    btn.style.cursor = enabled ? 'pointer' : 'not-allowed';
    btn.title = !ready
      ? 'Passage words are not loaded yet — cannot start transcription until words finish loading.'
      : (isLiveGateLocked
          ? 'Dictation is in progress — Step 2 unlocks automatically once dictation finishes.'
          : 'Proceed to Step 2: Transcribe Now');
  }
window.syncTranscribeNowButtonState = syncTranscribeNowButtonState;

window.openTranscribeExamSelector = function(sourceType = 'audio') {
    purgeFakeInjectedRules();
    const normSrcType = String(sourceType || 'audio').toLowerCase().trim();
    if (!isDictationPassageReadyForTranscription(normSrcType)) {
      const msg = (window._rpDictationWordsHydrating || window.isPortalDataLoading)
        ? '⏳ Passage words are still loading. Please wait until words finish loading before clicking Transcribe Now.'
        : '⚠️ Master passage words are not loaded yet for this exercise. Transcription cannot start without reference words.';
      showToast(msg, 'warning');
      syncTranscribeNowButtonState();
      return;
    }
    if (
      normSrcType === 'audio' &&
      window.activeScheduledLiveTestObj &&
      window.__rpLiveDictationStartedOnce &&
      !window.__rpLiveDictationCompletedOnce &&
      !window.__rpLiveDictationFallbackUnlocked
    ) {
      showToast('🎧 Dictation is currently playing in Live Exam Mode — Step 2 will unlock automatically once dictation finishes.', 'warning');
      syncTranscribeNowButtonState();
      return;
    }
    pendingTranscriptionSourceType = normSrcType;

    // Immediately stop any active dictation audio/YouTube/TTS/countdown/read-aloud as soon as user clicks Transcribe!
    try {
      playOrVerifyStenoshalaDictationAudio('stop');
      stopOtherDictationSources('none');
      stopTtsDictationSpeech();
      cancelPreAudioStartAutoBeep();
      if (typeof window.stopLiveReadAloudChecker === 'function') window.stopLiveReadAloudChecker(false);
    } catch (_stopAudioErr) {}

    // When a Scheduled Live Test is active, NEVER re-ask the student to pick an evaluation rule — use the Live Test's pre-set rule directly!
    if (window.activeScheduledLiveTestObj) {
      const liveRuleKey = resolveLiveTestEvaluationRuleKey(window.activeScheduledLiveTestObj);
      if (liveRuleKey && portalState.allEvaluationRules && portalState.allEvaluationRules[liveRuleKey]) {
        confirmExamAndStartTranscription(liveRuleKey);
        return;
      }
    }

    const modal = document.getElementById('transcribe-exam-select-modal');
    const select = document.getElementById('transcribe-exam-dropdown') || document.getElementById('transcribe-exam-rule-dropdown');
    const grid = document.getElementById('transcribe-exam-cards-grid');
    const preview = document.getElementById('transcribe-exam-rule-preview');
    const searchInput = document.getElementById('transcribe-rule-search-input');
    const searchClearBtn = document.getElementById('transcribe-rule-search-clear-btn');
    const filterSelect = document.getElementById('transcribe-rule-filter-select');
    const sortSelect = document.getElementById('transcribe-rule-sort-select');
    const countBadge = document.getElementById('transcribe-rule-match-count');
    if (!modal || !select) return;

    modal.style.cssText = 'position:fixed; inset:0; z-index:99998; display:flex; align-items:center; justify-content:center; padding:8px; background:rgba(15,23,42,0.78); backdrop-filter:blur(4px);';

    select.innerHTML = '';
    const rawPrimaryKeys = window.getSectionEvaluationRuleKeys(pendingTranscriptionSourceType);
    const initialPinnedList = typeof window.getPinnedEvaluationRules === 'function' ? window.getPinnedEvaluationRules() : [];
    const initialPinnedOrder = new Map(initialPinnedList.map((rk, i) => [rk, i]));
    const primaryKeys = [...rawPrimaryKeys].sort((a, b) => {
      const ia = initialPinnedOrder.has(a) ? initialPinnedOrder.get(a) : 9999;
      const ib = initialPinnedOrder.has(b) ? initialPinnedOrder.get(b) : 9999;
      if (ia !== ib) return ia - ib;
      const ra = portalState.allEvaluationRules[a] || {};
      const rb = portalState.allEvaluationRules[b] || {};
      const na = String(ra.examDisplayName || ra.examTitle || a).toLowerCase();
      const nb = String(rb.examDisplayName || rb.examTitle || b).toLowerCase();
      return na.localeCompare(nb);
    });

    if (primaryKeys.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.innerText = 'No evaluation rule is there';
      select.appendChild(opt);
    } else {
      primaryKeys.forEach(k => {
        const r = portalState.allEvaluationRules[k] || {};
        const opt = document.createElement('option');
        opt.value = k;
        const pinPrefix = initialPinnedOrder.has(k) ? '★ ' : '';
        opt.innerText = pinPrefix + (r.examDisplayName || r.examTitle || k);
        select.appendChild(opt);
      });
    }

    if (searchInput) searchInput.value = '';
    if (searchClearBtn) searchClearBtn.style.display = 'none';
    if (filterSelect) filterSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'name_asc';

    // Auto-select the first pinned evaluation rule at the top (or first available rule if none pinned)
    const firstPinnedInSection = initialPinnedList.find(rk => primaryKeys.includes(rk));
    let activeKey = firstPinnedInSection || primaryKeys[0] || '';
    select.value = activeKey;

    const sectionTitleLabel = pendingTranscriptionSourceType === 'pitman'
      ? 'Pitman Shorthand'
      : (pendingTranscriptionSourceType === 'typingtest' ? 'Skill Typing Test' : 'Audio Dictation');
    const toolbarEl = document.getElementById('transcribe-rule-toolbar');
    if (toolbarEl) {
      toolbarEl.style.display = primaryKeys.length <= 1 ? 'none' : 'flex';
    }

    const getFilteredSortedKeys = () => {
      const q = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const f = filterSelect ? filterSelect.value : 'all';
      const s = sortSelect ? sortSelect.value : 'name_asc';

      let list = primaryKeys.filter(k => {
        const r = portalState.allEvaluationRules[k] || {};
        const dispName = String(r.examDisplayName || r.examTitle || k.replace(/^(audio|pitman|typing|typingtest|exam)_/, '').replace(/_/g, ' '));
        const timeLimit = Number(r.timeLimit || 10);
        const passAcc = Number(r.passingAccuracy ?? 90);
        const bsMode = String(r.backspaceMode || 'on').toLowerCase();
        const wordRule = String(r.wordCountRule || '1space').toLowerCase();

        if (f === 'short' && timeLimit > 10) return false;
        if (f === 'long' && timeLimit <= 10) return false;
        if (f === 'bs_locked' && bsMode === 'on') return false;
        if (f === '5stroke' && wordRule !== '5stroke') return false;
        if (f === '1space' && wordRule === '5stroke') return false;

        if (q) {
          const hay = `${dispName} ${k} ${timeLimit}m ${timeLimit} min ${passAcc}% ${bsMode} ${wordRule}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const pinnedSet = new Set(typeof window.getPinnedEvaluationRules === 'function' ? window.getPinnedEvaluationRules() : []);
      list.sort((a, b) => {
        const pa = pinnedSet.has(a) ? 0 : 1;
        const pb = pinnedSet.has(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const ra = portalState.allEvaluationRules[a] || {};
        const rb = portalState.allEvaluationRules[b] || {};
        const na = String(ra.examDisplayName || ra.examTitle || a).toLowerCase();
        const nb = String(rb.examDisplayName || rb.examTitle || b).toLowerCase();
        if (s === 'time_asc') return (Number(ra.timeLimit) || 10) - (Number(rb.timeLimit) || 10);
        if (s === 'time_desc') return (Number(rb.timeLimit) || 10) - (Number(ra.timeLimit) || 10);
        if (s === 'acc_desc') return (Number(rb.passingAccuracy ?? 90)) - (Number(ra.passingAccuracy ?? 90));
        return na.localeCompare(nb);
      });
      return list;
    };

    const renderCardsAndDetails = () => {
      const visibleKeys = getFilteredSortedKeys();
      const pinnedList = typeof window.getPinnedEvaluationRules === 'function' ? window.getPinnedEvaluationRules() : [];
      const sectionPinnedCount = primaryKeys.filter(k => pinnedList.includes(k)).length;
      if (countBadge) {
        countBadge.textContent = `${visibleKeys.length} of ${primaryKeys.length} rule${primaryKeys.length === 1 ? '' : 's'}${sectionPinnedCount ? ' · ' + sectionPinnedCount + ' pinned' : ''}`;
      }
      if (searchClearBtn && searchInput) {
        searchClearBtn.style.display = searchInput.value.trim() ? 'block' : 'none';
      }
      if (visibleKeys.length > 0 && !visibleKeys.includes(activeKey)) {
        activeKey = visibleKeys[0];
        select.value = activeKey;
      }

      if (grid) {
        grid.className = 'eval-rule-cards-grid';
        if (primaryKeys.length === 0) {
          grid.innerHTML = `
            <div style="grid-column: 1 / -1; padding: 18px; border-radius: 12px; background: rgba(245, 158, 11, 0.1); border: 1px dashed #f59e0b; color: #b45309; font-weight: 700; text-align: center;">
              No Evaluation Rule has been uploaded for the <strong>${escapeHtml(sectionTitleLabel)}</strong> section yet.
            </div>
          `;
        } else if (visibleKeys.length === 0) {
          grid.innerHTML = `
            <div style="grid-column: 1 / -1; padding: 18px; border-radius: 12px; background: var(--background); border: 1px dashed var(--border); color: var(--text-muted); font-weight: 600; text-align: center;">
              No evaluation rules match your search or filter. Clear the search box to see all ${primaryKeys.length} rules.
            </div>
          `;
        } else {
          grid.innerHTML = visibleKeys.map(k => {
            const r = portalState.allEvaluationRules[k] || {};
            const dispName = r.examDisplayName || r.examTitle || k.replace(/^(audio|pitman|typing|typingtest|exam)_/, '').replace(/_/g, ' ');
            const isSel = k === activeKey;
            const isPinned = pinnedList.includes(k);
            const bsShort = String(r.backspaceMode || 'on').toLowerCase() === 'on' ? 'BS On' : 'BS Limited';
            const readMins = (r.readingTimeMinutes !== undefined && r.readingTimeMinutes !== null && !isNaN(r.readingTimeMinutes))
              ? Math.max(0, Number(r.readingTimeMinutes))
              : 2;
            const readBadgeHtml = readMins > 0
              ? `<span>&middot;</span><span style="color:#d97706; font-weight:700;">+ ${readMins}m Read</span>`
              : '';
            return `
              <div class="eval-rule-select-card ${isSel ? 'selected' : ''}" data-rule-key="${escapeHtml(k)}" title="Click to select & view evaluation rule parameters">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
                  <span style="font-size:10.5px; font-weight:700; color:var(--primary);">${isPinned ? '★ Pinned · ' : ''}${escapeHtml(sectionTitleLabel)}</span>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <button type="button" class="rp-pin-rule-btn" data-pin-rule-key="${escapeHtml(k)}" title="${isPinned ? 'Unpin favourite rule' : 'Pin to top (max 3)'}" style="border:none; background:transparent; cursor:pointer; padding:0 3px; font-size:14px; color:${isPinned ? '#d97706' : 'var(--text-muted)'}; line-height:1;">
                      <i class="fa-${isPinned ? 'solid' : 'regular'} fa-star"></i>
                    </button>
                    ${isSel ? '<span style="font-size:10px; font-weight:800; color:#059669;"><i class="fa-solid fa-circle-check"></i> Selected</span>' : ''}
                  </div>
                </div>
                <div style="font-weight:800; font-size:13.5px; color:var(--secondary); margin-bottom:6px; line-height:1.3;">
                  ${escapeHtml(dispName)}
                </div>
                <div class="mono-num" style="font-size:11.5px; color:var(--text-muted); display:flex; flex-wrap:wrap; gap:6px 8px;">
                  <span>${r.timeLimit || 10}m</span>
                  ${readBadgeHtml}
                  <span>&middot;</span>
                  <span style="color:#059669; font-weight:700;">Pass ${r.passingAccuracy ?? 90}%</span>
                  <span>&middot;</span>
                  <span>${bsShort}</span>
                </div>
              </div>
            `;
          }).join('');

          grid.querySelectorAll('.rp-pin-rule-btn').forEach(pinBtn => {
            pinBtn.onclick = (ev) => {
              ev.stopPropagation();
              const rk = pinBtn.getAttribute('data-pin-rule-key');
              if (rk && typeof window.togglePinEvaluationRule === 'function') {
                window.togglePinEvaluationRule(rk);
                renderCardsAndDetails();
              }
            };
          });

          grid.querySelectorAll('.eval-rule-select-card').forEach(card => {
            card.onclick = () => {
              const k = card.getAttribute('data-rule-key');
              if (k) {
                activeKey = k;
                select.value = k;
                renderCardsAndDetails();
              }
            };
          });
        }
      }

      if (preview) {
        const r = activeKey ? (portalState.allEvaluationRules[activeKey] || getEvaluationRulesForTab(activeKey)) : null;
        if (!r && !activeKey) {
          preview.style.display = 'none';
          preview.innerHTML = '';
        } else {
          preview.style.display = 'block';
          preview.style.maxHeight = 'none';
          preview.style.overflowY = 'visible';
          preview.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding-bottom:6px; border-bottom:1px solid var(--border);">
              <strong style="font-size:12.5px; color:var(--secondary);"><i class="fa-solid fa-sliders" style="color:var(--primary); margin-right:5px;"></i>${escapeHtml((r && (r.examDisplayName || r.examTitle)) || activeKey || 'Selected Rule')} — Parameters</strong>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap:8px 12px; width:100%; box-sizing:border-box;">
              ${buildCompleteRuleDetailsGridHtml(activeKey, r)}
            </div>
          `;
        }
      }
    };

    if (searchInput) {
      searchInput.oninput = renderCardsAndDetails;
      if (primaryKeys.length > 1) setTimeout(() => searchInput.focus(), 40);
    }
    if (searchClearBtn) {
      searchClearBtn.onclick = () => {
        if (searchInput) searchInput.value = '';
        renderCardsAndDetails();
        if (searchInput) searchInput.focus();
      };
    }
    if (filterSelect) filterSelect.onchange = renderCardsAndDetails;
    if (sortSelect) sortSelect.onchange = renderCardsAndDetails;

    window.__toggleTranscribeRuleFullParams = () => {
      renderCardsAndDetails();
    };
    renderCardsAndDetails();
  };

window.previewSelectedTranscribeExamRule = function() {
    const select = document.getElementById('transcribe-exam-dropdown') || document.getElementById('transcribe-exam-rule-dropdown');
    const preview = document.getElementById('transcribe-exam-rule-preview');
    if (!select || !preview) return;
    const key = select.value;
    const r = key ? (portalState.allEvaluationRules[key] || getEvaluationRulesForTab(key)) : null;
    if (!r && !key) {
      preview.style.display = 'none';
      return;
    }
    preview.style.display = 'block';
    preview.style.maxHeight = 'none';
    preview.style.overflowY = 'visible';
    preview.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding-bottom:6px; border-bottom:1px solid var(--border);">
        <strong style="font-size:12.5px; color:var(--secondary);"><i class="fa-solid fa-sliders" style="color:var(--primary); margin-right:5px;"></i>${escapeHtml((r && (r.examDisplayName || r.examTitle)) || key || 'Selected Rule')} — Parameters</strong>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap:8px 12px; width:100%; box-sizing:border-box;">
        ${buildCompleteRuleDetailsGridHtml(key, r)}
      </div>
    `;
  };



export function extractTop50HardWordsFromPassage(passageText) {
    return extractHardWordsFromPassage(String(passageText || ''), 50);
  }
window.extractTop50HardWordsFromPassage = extractTop50HardWordsFromPassage;

function getWordsDirectoryTermList() {
    const allMats = [
      ...(portalState.globalData && Array.isArray(portalState.globalData.materials) ? portalState.globalData.materials : []),
      ...(Array.isArray(portalState.materialsData) ? portalState.materialsData : [])
    ];
    return allMats
      .filter((m) => m && String(m.Type || '').toLowerCase() === 'word')
      .map((m) => String(m.Title || m.Word || '').trim())
      .filter(Boolean);
  }

export function extractNonDirectory50WordsFromPassage(passageText, excludeWords = []) {
    return extractNonDirectoryWordsFromPassage(
      String(passageText || ''),
      getWordsDirectoryTermList(),
      50,
      excludeWords
    );
  }
window.extractNonDirectory50WordsFromPassage = extractNonDirectory50WordsFromPassage;

export function populateExerciseHardWordsChips(passageText) {
    const chips = document.getElementById('stenoshala-exercise-hard-words-chips');
    const nonDirWrap = document.getElementById('stenoshala-exercise-non-directory-wrap');
    const nonDirChips = document.getElementById('stenoshala-exercise-non-directory-chips');
    const nonDirCountEl = document.getElementById('stenoshala-non-dir-count');
    const rangeBadgeEl = document.getElementById('stenoshala-hard-words-range-badge');
    if (!chips) return [];
    const fallbackItem = portalState.pendingAudioDictationItem || window.pendingAudioDictationItem || null;
    const rangeInfo = (typeof _getSelectedDictationRangeInfo === 'function') ? _getSelectedDictationRangeInfo() : null;
    const hasDictationRangeControls = Boolean(document.getElementById('dict-trans-from-word') || document.getElementById('dict-trans-to-word'));
    const rangedSlice = (rangeInfo && rangeInfo.sliceText && rangeInfo.sliceText.trim()) ? rangeInfo.sliceText.trim() : '';
    const rawCandidate =
      ((hasDictationRangeControls || (rangeInfo && rangeInfo.isPartialRange)) && rangedSlice) ||
      (passageText && String(passageText).trim()) ||
      rangedSlice ||
      portalState.currentReferenceText ||
      window.currentReferenceText ||
      window.fullMasterPassageText ||
      document.getElementById('test-reference-text')?.textContent ||
      (fallbackItem && !/^https?:\/\//i.test(String(fallbackItem.ThumbnailUrl || '')) ? fallbackItem.ThumbnailUrl : '') ||
      (fallbackItem && !/^https?:\/\//i.test(String(fallbackItem.ContentOrUrl || '')) ? fallbackItem.ContentOrUrl : '') ||
      '';
    if (rangeBadgeEl) {
      if (rangeInfo && rangeInfo.total > 0) {
        rangeBadgeEl.textContent = rangeInfo.isPartialRange
          ? `Words ${rangeInfo.fromW}–${rangeInfo.toW} (${rangeInfo.sliceWords.length}w)`
          : `Full Passage (${rangeInfo.total}w)`;
      } else {
        rangeBadgeEl.textContent = '';
      }
    }
    const topWords = extractTop50HardWordsFromPassage(rawCandidate);
    const nonDirWords = extractNonDirectory50WordsFromPassage(rawCandidate, topWords);

    if (topWords.length === 0 && nonDirWords.length === 0) {
      chips.innerHTML = `<span style="font-size: 12px; color: var(--text-muted); font-weight: 600;">No passage transcript available to extract hard words for this dictation.</span>`;
      if (nonDirWrap) nonDirWrap.style.display = 'none';
      return [];
    }

    chips.innerHTML = topWords.map((w, i) => {
      const safeWord = escapeHtml(String(w));
      const safeJs = String(w).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return `
        <button type="button" onclick="inspectPitmanWordInVault('${safeJs}', false, 'audio')" style="padding: 5px 11px; border-radius: 8px; background: rgba(16,185,129,0.14); border: 1px solid rgba(16,185,129,0.42); color: var(--secondary); font-size: 12px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
          <span style="color: #059669; font-family: monospace;">#${i + 1}</span> ${safeWord} <i class="fa-solid fa-pen-nib" style="font-size: 10px; opacity: 0.75; color: #059669;"></i>
        </button>
      `;
    }).join('');

    if (nonDirWrap && nonDirChips) {
      if (nonDirWords.length > 0) {
        nonDirWrap.style.display = 'block';
        if (nonDirCountEl) nonDirCountEl.textContent = String(nonDirWords.length);
        nonDirChips.innerHTML = nonDirWords.map((w, i) => {
          const safeWord = escapeHtml(String(w));
          const safeJs = String(w).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          return `
            <button type="button" onclick="inspectPitmanWordInVault('${safeJs}', false, 'audio')" style="padding: 5px 11px; border-radius: 8px; background: rgba(2,132,199,0.12); border: 1px solid rgba(2,132,199,0.38); color: var(--secondary); font-size: 12px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
              <span style="color: #0369a1; font-family: monospace;">+${i + 1}</span> ${safeWord} <i class="fa-solid fa-pen-nib" style="font-size: 10px; opacity: 0.75; color: #0369a1;"></i>
            </button>
          `;
        }).join('');
      } else {
        nonDirWrap.style.display = 'none';
        nonDirChips.innerHTML = '';
      }
    }

    return [...topWords, ...nonDirWords];
  }
window.populateExerciseHardWordsChips = populateExerciseHardWordsChips;

export function toggleExerciseHardWordsPanel() {
    const card = document.getElementById('stenoshala-exercise-hard-words-card');
    const btn = document.getElementById('dictation-toggle-hard-words-btn');
    if (!card) return;
    const shouldShow = card.style.display === 'none' || card.classList.contains('hidden');

    if (shouldShow) {
      const rangeInfo = (typeof _getSelectedDictationRangeInfo === 'function') ? _getSelectedDictationRangeInfo() : null;
      const words = populateExerciseHardWordsChips(rangeInfo?.sliceText || '');
      card.classList.remove('hidden');
      card.style.display = 'block';
      if (btn) btn.innerHTML = `<i class="fa-solid fa-eye-slash"></i> Hide Words (${words.length})`;
    } else {
      card.style.display = 'none';
      const rangeInfo = (typeof _getSelectedDictationRangeInfo === 'function') ? _getSelectedDictationRangeInfo() : null;
      const words = populateExerciseHardWordsChips(rangeInfo?.sliceText || '');
      if (btn) btn.innerHTML = `<i class="fa-solid fa-eye"></i> Show Words (${words.length})`;
    }
  }
window.toggleExerciseHardWordsPanel = toggleExerciseHardWordsPanel;



window.toggleUniversalAudioJumpToolbar = function() {
    const row = document.getElementById('vc-audio-integrated-jump');
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const inp = document.getElementById('audio-lecture-jump-time-input');
      if (inp) inp.focus();
    }
  };

window.openUniversalMediaViewer = async function(rawUrl, title, isVideoCourseAudioMode = false, materialId = '') {
    if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('opening this media file')) return;
    const cleanMatId = String(materialId || '').trim();
    const startTabEpoch = window._rpTabActionEpoch || 0;
    let effectiveRawUrl = String(rawUrl || '').trim();
    let hydratedMatRec = null;
    if ((!effectiveRawUrl || effectiveRawUrl === '-' || effectiveRawUrl.startsWith('STREAM_REF:')) && cleanMatId) {
      if (typeof window.showInstantPortalActionLoader === 'function') {
        window.showInstantPortalActionLoader('Loading Media…', title || 'Syncing audio stream', 12000);
      }
      try {
        const rec = await resolveOrHydrateMaterialRecord(cleanMatId, { type: 'videocourse', materialId: cleanMatId });
        if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
        hydratedMatRec = rec || null;
        const rUrl = rec ? String(rec.ContentOrUrl || rec.VoiceUrl || rec.AudioUrl || '').trim() : '';
        if (rUrl && rUrl !== '-' && !rUrl.startsWith('STREAM_REF:')) {
          effectiveRawUrl = rUrl;
        }
      } finally {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      }
    }
    if (!effectiveRawUrl || effectiveRawUrl === '-' || effectiveRawUrl.startsWith('STREAM_REF:')) {
      showToast(window.isPortalDataLoading ? 'This media item is still syncing — please try again in a moment.' : 'No media link available for this item.');
      return;
    }
    rawUrl = effectiveRawUrl;

    const modal = document.getElementById('reader-modal');
    const viewport = document.getElementById('modal-viewport');
    const titleElem = document.getElementById('modal-title');
    const inlineControls = document.getElementById('reader-modal-inline-controls');

    let url = String(rawUrl).trim();
    const detectedResourceKind = isVideoCourseAudioMode === true
      ? 'audio'
      : (isVideoCourseAudioMode === false && getActiveViewName() === 'videocourse'
          ? 'video'
          : classifyUniversalResourceUrl(url, title));

    if (isVideoCourseAudioMode === 'auto' || detectedResourceKind !== 'audio') {
      if (detectedResourceKind === 'image' && typeof window.openEmbeddedImageModal === 'function') {
        window.openEmbeddedImageModal(url, title || 'Attached Study Image', 'public', '', { materialId: cleanMatId });
        return;
      }
      if (detectedResourceKind === 'pdf' && typeof window.openPdfModal === 'function') {
        window.openPdfModal(url, title || 'Attached Study Material', 'public', '', { materialId: cleanMatId, allowDownloadOverride: 'Yes' });
        return;
      }
      if (detectedResourceKind === 'video' && isVideoCourseAudioMode === 'auto' && typeof window.openReferenceVideoModal === 'function') {
        window.openReferenceVideoModal(url, title || 'Video Lecture', '', cleanMatId);
        return;
      }
      if (detectedResourceKind === 'external') {
        if (!modal || !viewport) return;
        modal.classList.remove('rp-reader-audio-dark-mode');
        const globalWmEl = document.getElementById('reader-modal-global-watermark');
        if (globalWmEl) globalWmEl.style.display = 'flex';
        if (titleElem) titleElem.innerText = title || 'Attached Resource Link';
        if (inlineControls) inlineControls.innerHTML = '';
        let hostLabel = 'External Resource';
        try { hostLabel = new URL(url).hostname; } catch (_uErr) {}
        const safeUrlJsAttr = url.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        viewport.innerHTML = `
          <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; width:100%; height:100%; padding:24px; box-sizing:border-box; background:var(--background);">
            <div style="max-width:560px; width:100%; background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:24px; text-align:center; box-shadow:0 12px 30px rgba(15,23,42,0.12); display:flex; flex-direction:column; gap:14px; align-items:center;">
              <div style="width:56px; height:56px; border-radius:14px; background:rgba(37,99,235,0.1); color:var(--primary); display:flex; align-items:center; justify-content:center; font-size:24px;">
                <i class="fa-solid fa-link"></i>
              </div>
              <div>
                <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; color:var(--primary); margin-bottom:4px;">Notice / Homework Attached Link (${escapeHtml(hostLabel)})</div>
                <h3 style="margin:0; font-size:16px; font-weight:800; color:var(--secondary);">${escapeHtml(title || 'Attached Resource')}</h3>
                <div style="margin-top:8px; font-size:12px; color:var(--text-muted); word-break:break-all; background:var(--background); padding:8px 10px; border-radius:8px; border:1px solid var(--border);">${escapeHtml(url)}</div>
              </div>
              <div style="display:flex; gap:10px; flex-wrap:wrap; justify-content:center; width:100%;">
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="text-decoration:none; font-weight:800;">
                  <i class="fa-solid fa-up-right-from-square"></i> Open Official Link
                </a>
                <button type="button" class="btn btn-secondary btn-sm" onclick="if(navigator.clipboard){navigator.clipboard.writeText('${safeUrlJsAttr}').then(()=>showToast('Link copied!'));}">
                  <i class="fa-regular fa-copy"></i> Copy Link
                </button>
              </div>
            </div>
          </div>
        `;
        modal.classList.remove('hidden');
        modal.style.removeProperty('background-color');
        modal.style.removeProperty('color-scheme');
        modal.style.background = 'var(--background)';
        modal.style.display = 'flex';
        if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('reader-modal');
        return;
      }
    }

    const isAudioUrl = detectedResourceKind === 'audio' || /\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(url);
    const isAudioLectureMode = Boolean(
      isVideoCourseAudioMode === true ||
      (isVideoCourseAudioMode !== 'auto' && getActiveViewName() === 'videocourse') ||
      (isVideoCourseAudioMode === 'auto' && isAudioUrl) ||
      String(title || '').toLowerCase().includes('audio')
    );

    const matchedAudioMat = hydratedMatRec || (portalState.materialsData || []).find(
      (m) => (cleanMatId && String(m?.ID || m?.id || '').trim() === cleanMatId) || String(m?.ContentOrUrl || '').trim() === String(rawUrl).trim() || (title && String(m?.Title || '').trim() === String(title).trim())
    ) || null;
    const effectiveMatId = cleanMatId || String(matchedAudioMat?.ID || matchedAudioMat?.id || '').trim();

    if (titleElem) {
      const topBarTitle = isAudioLectureMode
        ? ('Audio Only: ' + (title || 'Video Course Lecture'))
        : (title || 'Media Viewer');
      titleElem.innerText = topBarTitle;
      titleElem.title = topBarTitle;
    }

    if (url.includes('github.com') && url.includes('/blob/')) {
      url = url.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
    }

    const directStreamUrl = buildProtectedMediaProxyUrl(url, 'audio');
    const isDriveSource = isGoogleDriveOrDocsUrl(url);

    const ytId = typeof extractYouTubeVideoId === 'function' ? extractYouTubeVideoId(url) : null;
    const escJsArg = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    const safeTitleJs = escJsArg(title || 'Video Lecture');
    const safeUrlJs = escJsArg(rawUrl);
    const safeMatIdJs = escJsArg(effectiveMatId);
    const clipCfg = typeof window.resolveMaterialMediaClipConfig === 'function'
      ? window.resolveMaterialMediaClipConfig(rawUrl, title)
      : { startSec: null, endSec: null, startLabel: '', endLabel: '', tracks: [] };
    const ytClipQuery = typeof window.buildYouTubeClipQueryParams === 'function'
      ? window.buildYouTubeClipQueryParams(clipCfg.startSec, clipCfg.endSec)
      : '';
    const hasClipWindow = clipCfg.startSec !== null || clipCfg.endSec !== null;

    if (isAudioLectureMode) {
      if (!modal || !viewport) return;
      modal.classList.add('rp-reader-audio-dark-mode');
      modal.style.background = '#0f172a';
      modal.style.setProperty('color-scheme', 'dark', 'important');
      const globalWmEl = document.getElementById('reader-modal-global-watermark');
      if (globalWmEl) globalWmEl.style.display = 'none';

      let audioExtraMeta = {};
      try {
        if (matchedAudioMat?.ExtraMetaJson && matchedAudioMat.ExtraMetaJson !== '-') {
          audioExtraMeta = typeof matchedAudioMat.ExtraMetaJson === 'object'
            ? matchedAudioMat.ExtraMetaJson
            : JSON.parse(String(matchedAudioMat.ExtraMetaJson));
        }
      } catch (_amErr) {}
      const audioAttachedPdf = String(
        matchedAudioMat?.AttachedPdfUrl || matchedAudioMat?.attachedPdfUrl || audioExtraMeta?.AttachedPdfUrl || audioExtraMeta?.attachedPdfUrl || ''
      ).trim();
      const hasAudioAttachedPdf = Boolean((audioAttachedPdf && audioAttachedPdf !== '-') || matchedAudioMat?.HasAttachedPdf);
      const audioPdfDlVal = matchedAudioMat?.PdfDownloadable ?? matchedAudioMat?.pdfDownloadable ?? audioExtraMeta?.PdfDownloadable ?? audioExtraMeta?.pdfDownloadable ?? '';
      const audioPdfDlJs = String(audioPdfDlVal ?? '').trim();
      const safeAudioPdfJs = escJsArg(audioAttachedPdf && audioAttachedPdf !== '-' ? audioAttachedPdf : '');
      const safeAudioAccessJs = escJsArg(String(matchedAudioMat?.AccessLevel || 'user').toLowerCase());
      const safeAudioBatchJs = escJsArg(String(matchedAudioMat?.TargetBatch || ''));

      const hintedAudioMins = parseFloat(String(matchedAudioMat?.TimeLimit || '0'));
      const hintedAudioSec = Number.isFinite(hintedAudioMins) && hintedAudioMins > 0 ? Math.round(hintedAudioMins * 60) : 0;
      window.__rpAudioMetadataDurationSec = hintedAudioSec;
      universalVirtualTotalSec = hintedAudioSec;
      const initialAudioJumpPresetsHtml = buildMediaJumpPresetButtonsHtml(hintedAudioSec, 'rp-video-jump-pill');

      const matCategory = String(matchedAudioMat?.Subtab || matchedAudioMat?.Category || '').trim();
      const matBatch = String(matchedAudioMat?.TargetBatch || '').trim();
      const matRawDate = matchedAudioMat?.ExamDate || matchedAudioMat?.CreatedAt || matchedAudioMat?.UploadedDate || '';
      const matDateLabel = matRawDate && typeof formatHumanReadableDate === 'function' ? formatHumanReadableDate(matRawDate) : '';
      const matNotes = String(
        audioExtraMeta?.Notes || audioExtraMeta?.notes || matchedAudioMat?.Description || matchedAudioMat?.description || ''
      ).trim();
      const validMatNotes = (matNotes && matNotes !== '-' && matNotes !== url) ? matNotes : '';

      if (inlineControls) {
        inlineControls.innerHTML = `
          ${hasAudioAttachedPdf ? `<button type="button" class="btn btn-sm" style="padding:3px 10px; min-height:28px; gap:5px; font-size:11px; font-weight:800; background:#dc2626; color:#fff; border:1px solid #ef4444; white-space:nowrap;" onclick="openPdfModal('${safeAudioPdfJs}', '${safeTitleJs} — Lecture PDF', '${safeAudioAccessJs}', '${safeAudioBatchJs}', { materialId: '${safeMatIdJs}', preferAttachedPdf: true${audioPdfDlJs && audioPdfDlJs !== '-' ? `, allowDownloadOverride: '${escJsArg(audioPdfDlJs)}'` : ''} })" title="Open Attached Lecture PDF"><i class="fa-solid fa-file-pdf"></i> <span>Lecture PDF</span></button>` : ''}
          <button type="button" class="btn btn-sm rp-viewer-dark-btn" style="width:auto; padding:3px 10px; min-height:28px; gap:5px; font-size:11px; font-weight:700; white-space:nowrap;" onclick="openReferenceVideoModal('${safeUrlJs}', '${safeTitleJs}', '', '${safeMatIdJs}')" title="Switch to Full Video Mode"><i class="fa-solid fa-film"></i> <span>Video</span></button>
        `;
      }
      if (typeof window.toggleCompactViewerChrome === 'function') {
        window.toggleCompactViewerChrome('reader', false);
      }

      viewport.innerHTML = `
        <div class="rp-audio-only-stage" oncontextmenu="return false;">
          <div class="rp-audio-only-card">
            <div style="text-align:center; width:100%;">
              <div style="display:inline-flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <span style="font-size:11px; font-weight:800; color:#34d399; letter-spacing:0.05em; text-transform:uppercase;">
                  <i class="fa-solid fa-headphones"></i> Audio-Only Lecture Mode${hasClipWindow ? ` · ${escapeHtml(clipCfg.startLabel || '00:00')}–${escapeHtml(clipCfg.endLabel || 'End')}` : ''}
                </span>
                <span id="vc-audio-duration-chip" class="mono-num" style="display:${hintedAudioSec > 0 ? 'inline-flex' : 'none'}; align-items:center; gap:5px; font-size:11px; font-weight:800; color:#38bdf8; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.28); padding:2px 9px; border-radius:999px;">
                  <i class="fa-regular fa-clock"></i> ${hintedAudioSec > 0 ? escapeHtml(formatAudioTimeMmSs(hintedAudioSec)) : '--:--'}
                </span>
              </div>
              <h3 style="margin:0; font-size:clamp(16px, 2.2vw, 20px); font-weight:800; color:#f8fafc; line-height:1.35;">${escapeHtml(title || 'Video Course Lecture')}</h3>
            </div>

            <div id="vc-audio-eq-visualizer" class="rp-eq-paused" style="display:flex; align-items:flex-end; justify-content:center; gap:6px; height:28px;">
              <span class="rp-eq-bar" style="animation-delay:0s;"></span>
              <span class="rp-eq-bar" style="animation-delay:0.15s;"></span>
              <span class="rp-eq-bar" style="animation-delay:0.3s;"></span>
              <span class="rp-eq-bar" style="animation-delay:0.1s;"></span>
              <span class="rp-eq-bar" style="animation-delay:0.25s;"></span>
            </div>

            ${ytId ? `
              <iframe id="hidden-youtube-audio" src="https://www.youtube.com/embed/${encodeURIComponent(String(ytId).replace(/[^a-zA-Z0-9_-]/g, ''))}?autoplay=0&enablejsapi=1&playsinline=1&vq=tiny&controls=0${ytClipQuery}&origin=${encodeURIComponent(window.location.origin)}" style="width:1px; height:1px; opacity:0; position:absolute; pointer-events:none; border:none;" allow="autoplay; encrypted-media"></iframe>
            ` : `
              <audio id="universal-audio-player" preload="metadata" controlsList="nodownload" oncontextmenu="return false;" style="display:none;"
                     onplay="if(typeof window.syncUniversalAudioPlayPauseUI==='function') window.syncUniversalAudioPlayPauseUI(true)"
                     onpause="if(typeof window.syncUniversalAudioPlayPauseUI==='function') window.syncUniversalAudioPlayPauseUI(false)"
                     onended="if(typeof window.syncUniversalAudioPlayPauseUI==='function') window.syncUniversalAudioPlayPauseUI(false)"
                     src="${escapeHtml(directStreamUrl)}"></audio>
            `}

            <!-- Live Time & Progress Scrubber Bar -->
            <div style="width:100%; background:rgba(15,23,42,0.82); border:1px solid #334155; border-radius:12px; padding:12px 14px; display:flex; align-items:center; gap:12px; box-sizing:border-box;">
              <span id="universal-audio-cur-time" class="mono-num" style="font-size:12.5px; font-weight:800; color:#38bdf8; min-width:44px;">00:00</span>
              <div style="position:relative; flex:1; height:24px; display:flex; align-items:center;">
                <div style="position:absolute; left:0; right:0; height:7px; border-radius:999px; background:rgba(148,163,184,0.28); overflow:hidden; pointer-events:none;">
                  <div id="universal-audio-seek-fill" style="height:100%; width:0%; background:linear-gradient(90deg,#2563eb,#06b6d4); border-radius:999px; transition:width 0.14s linear;"></div>
                </div>
                <input type="range" id="universal-audio-seek-slider" min="0" max="${hintedAudioSec > 0 ? hintedAudioSec : 100}" value="0"
                       onpointerdown="window.__rpUniversalAudioScrubbing=true"
                       onpointerup="window.__rpUniversalAudioScrubbing=false"
                       onpointercancel="window.__rpUniversalAudioScrubbing=false"
                       oninput="seekUniversalAudioTimeline(this.value)"
                       onchange="window.__rpUniversalAudioScrubbing=false; seekUniversalAudioTimeline(this.value)"
                       style="position:relative; z-index:2; width:100%; margin:0; accent-color:#38bdf8; cursor:pointer; background:transparent;">
              </div>
              <span id="universal-audio-tot-time" class="mono-num" style="font-size:12.5px; font-weight:800; color:#94a3b8; min-width:44px; text-align:right;">${hintedAudioSec > 0 ? escapeHtml(formatAudioTimeMmSs(hintedAudioSec)) : '--:--'}</span>
            </div>

            <!-- Unified Single Play/Pause Toggle + Skip & Speed Controls -->
            <div style="display:flex; gap:10px; justify-content:center; align-items:center; flex-wrap:wrap; width:100%;">
              <button type="button" class="btn btn-sm rp-video-jump-pill" style="padding:7px 13px; min-height:36px; font-size:12px;" onclick="skipUniversalAudioSeconds(-10)" title="Rewind 10 seconds"><i class="fa-solid fa-backward"></i> -10s</button>
              <button type="button" id="vc-audio-play-pause-btn" data-playing="0" class="btn btn-success btn-sm" style="min-width:124px; padding:8px 22px; min-height:38px; border-radius:10px; font-weight:800; font-size:13px;" onclick="window.toggleUniversalAudioModePlayPause()"><i class="fa-solid fa-play"></i> Play</button>
              <button type="button" class="btn btn-sm rp-video-jump-pill" style="padding:7px 13px; min-height:36px; font-size:12px;" onclick="skipUniversalAudioSeconds(10)" title="Forward 10 seconds">+10s <i class="fa-solid fa-forward"></i></button>
              <select onchange="const rate=Math.max(0.5,Math.min(4.0,parseFloat(this.value)||1)); const a=document.getElementById('universal-audio-player'); if(a){try{if('preservesPitch' in a)a.preservesPitch=true;a.playbackRate=rate;}catch(_e){a.playbackRate=Math.min(2.0,rate);}} else {sendYouTubeAudioCommand('setPlaybackRate',[Math.min(2.0,rate)]);}" title="${ytId ? 'YouTube Playback Speed (up to 2.0x)' : 'Playback Speed (up to 4.0x)'}" style="width:82px; margin:0; padding:7px 8px; min-height:36px; border-radius:9px; background:#1e293b; color:#fff; border:1px solid #475569; font-size:12px; font-weight:800; flex-shrink:0;">
                <option value="0.5">0.5x</option>
                <option value="0.75">0.75x</option>
                <option value="1" selected>1.0x</option>
                <option value="1.25">1.25x</option>
                <option value="1.5">1.5x</option>
                <option value="1.75">1.75x</option>
                <option value="2">2.0x</option>
                ${ytId ? '' : `
                <option value="2.25">2.25x</option>
                <option value="2.5">2.5x</option>
                <option value="3">3.0x</option>
                <option value="3.5">3.5x</option>
                <option value="4">4.0x</option>`}
              </select>
            </div>

            <!-- Integrated Jump & Seeking Controls -->
            <div id="vc-audio-integrated-jump" class="rp-audio-integrated-jump">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span style="font-size:11px; font-weight:700; color:#94a3b8;"><i class="fa-solid fa-clock"></i> Jump:</span>
                <input type="text" id="audio-lecture-jump-time-input" placeholder="MM:SS" aria-label="Jump to time MM:SS" style="width:76px; padding:4px 8px; border-radius:7px; border:1px solid #475569; background:#0f172a; color:#fff; font-size:11.5px; font-weight:700; margin:0; min-height:28px;" onkeydown="if(event.key==='Enter'){event.preventDefault(); window.seekActiveMediaPlayerToInput('audio-lecture-jump-time-input');}">
                <button type="button" class="btn btn-sm btn-primary" style="padding:4px 10px; font-size:11px; min-height:28px;" onclick="window.seekActiveMediaPlayerToInput('audio-lecture-jump-time-input')">Go</button>
              </div>
              <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <button type="button" class="btn btn-sm rp-video-jump-pill" onclick="window.seekActiveMediaPlayerByOffset(-30)">-30s</button>
                <button type="button" class="btn btn-sm rp-video-jump-pill" onclick="window.seekActiveMediaPlayerByOffset(30)">+30s</button>
                <span id="vc-audio-dynamic-jump-presets" style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">${initialAudioJumpPresetsHtml}</span>
              </div>
            </div>
          </div>

          <!-- Lecture Details & Study Notes Panel Underneath -->
          <div class="rp-audio-only-notes">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
              <div>
                <div style="font-size:11px; font-weight:800; color:#38bdf8; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:4px;">Lecture Overview</div>
                <div style="font-size:14px; font-weight:700; color:#f1f5f9;">${escapeHtml(title || 'Audio Lecture')}</div>
                <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:6px; font-size:12px; color:#94a3b8;">
                  ${matCategory ? `<span><i class="fa-solid fa-folder-open" style="color:#38bdf8;"></i> ${escapeHtml(matCategory)}</span>` : ''}
                  ${matBatch ? `<span><i class="fa-solid fa-layer-group" style="color:#34d399;"></i> ${escapeHtml(matBatch)}</span>` : ''}
                  ${matDateLabel ? `<span><i class="fa-regular fa-calendar" style="color:#fbbf24;"></i> ${escapeHtml(matDateLabel)}</span>` : ''}
                  <span><i class="fa-regular fa-clock" style="color:#a78bfa;"></i> Duration: <strong id="vc-audio-meta-duration" class="mono-num" style="color:#e2e8f0;">${hintedAudioSec > 0 ? escapeHtml(formatAudioTimeMmSs(hintedAudioSec)) : 'Detecting...'}</strong></span>
                </div>
              </div>
              <button type="button" class="btn btn-sm rp-video-jump-pill" onclick="openReferenceVideoModal('${safeUrlJs}', '${safeTitleJs}', '', '${safeMatIdJs}')">
                <i class="fa-solid fa-film"></i> Watch Video Version
              </button>
            </div>
            ${validMatNotes ? `<p style="margin:10px 0 0 0; padding-top:10px; border-top:1px solid rgba(148,163,184,0.14); font-size:12.5px; color:#cbd5e1; line-height:1.55;">${escapeHtml(validMatNotes)}</p>` : ''}
          </div>
        </div>
      `;
      modal.style.display = 'flex';
      const audEl = document.getElementById('universal-audio-player');
      if (audEl) {
        const handleAudioMeta = () => {
          if (audEl.duration && Number.isFinite(audEl.duration) && audEl.duration > 0) {
            if (typeof window.updateUniversalAudioJumpPresets === 'function') {
              window.updateUniversalAudioJumpPresets(audEl.duration);
            }
          }
        };
        audEl.addEventListener('loadedmetadata', handleAudioMeta);
        audEl.addEventListener('durationchange', handleAudioMeta);
        if (typeof window.bindHtml5MediaClipBounds === 'function') {
          window.bindHtml5MediaClipBounds(audEl, clipCfg.startSec, clipCfg.endSec);
        }
        if (typeof window._attachAudioStallRecoveryWatchdog === 'function') {
          window._attachAudioStallRecoveryWatchdog(audEl, isDriveSource ? rawUrl : '');
        }
        if (isDriveSource) {
          audEl.onerror = () => {
            tryLoadDriveAudioIntoElement(rawUrl, 'universal-audio-player', { forceReplaceOnError: true });
          };
        }
      } else if (ytId && typeof probeYouTubeVideoDuration === 'function') {
        probeYouTubeVideoDuration(ytId, (durSec) => {
          if (durSec && durSec > 0) {
            window.__rpUniversalYtDurationSec = durSec;
            if (typeof window.updateUniversalAudioJumpPresets === 'function') {
              window.updateUniversalAudioJumpPresets(durSec);
            }
            if (matchedAudioMat) {
              matchedAudioMat.TimeLimit = String(Math.max(1, Math.round(durSec / 60)));
            }
          }
        });
      }
      if (typeof enterImmersiveFullscreenLock === 'function') enterImmersiveFullscreenLock('reader-modal');
      if (typeof startUniversalAudioTimeBarSync === 'function') startUniversalAudioTimeBarSync();
      return;
    }

    if (typeof openReferenceVideoModal === 'function') {
      openReferenceVideoModal(rawUrl, title, '', effectiveMatId);
    }
  };

window.parseTimeInputToSeconds = function(rawStr) {
    const str = String(rawStr || '').trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    const parts = str.split(':').map(p => parseInt(p.trim(), 10));
    if (parts.some(isNaN)) return null;
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
    if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
    return null;
  };

window.formatSecondsAsMmSs = function(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

window.seekActiveMediaPlayerToSeconds = function(targetSec) {
    const sec = Math.max(0, Math.floor(Number(targetSec) || 0));
    window.__lastMediaSeekSec = sec;

    const html5Vid = document.getElementById('ref-html5-video-player') || document.getElementById('ref-video-html5-player');
    if (html5Vid && html5Vid.style.display !== 'none') {
      html5Vid.currentTime = sec;
      html5Vid.play?.().catch(() => {});
      showToast(`⏱️ Jumped video to ${window.formatSecondsAsMmSs(sec)}`);
      return;
    }
    const html5Aud = document.getElementById('universal-audio-player');
    if (html5Aud) {
      html5Aud.currentTime = sec;
      html5Aud.play?.().catch(() => {});
      showToast(`⏱️ Jumped audio lecture to ${window.formatSecondsAsMmSs(sec)}`);
      return;
    }

    const ytFrame = document.getElementById('ref-youtube-video-iframe') || document.getElementById('ref-video-yt-iframe') || document.getElementById('hidden-youtube-audio');
    if (ytFrame && ytFrame.contentWindow) {
      try {
        ytFrame.contentWindow.postMessage(JSON.stringify({
          event: 'command',
          func: 'seekTo',
          args: [sec, true]
        }), '*');
        ytFrame.contentWindow.postMessage(JSON.stringify({
          event: 'command',
          func: 'playVideo',
          args: []
        }), '*');
      } catch (e) {}
      showToast(`⏱️ Jumped lecture stream to ${window.formatSecondsAsMmSs(sec)}`);
      return;
    }

    const driveFrame = document.getElementById('ref-drive-fallback-iframe') || document.getElementById('ref-video-drive-iframe');
    if (driveFrame) {
      const base = (driveFrame.getAttribute('src') || '').split('#')[0].split('?')[0];
      driveFrame.setAttribute('src', `${base}?t=${sec}s`);
      showToast(`⏱️ Jumped stream to ${window.formatSecondsAsMmSs(sec)}`);
    }
  };

window.seekActiveMediaPlayerByOffset = function(deltaSec) {
    const html5Vid = document.getElementById('ref-html5-video-player') || document.getElementById('ref-video-html5-player');
    if (html5Vid && html5Vid.style.display !== 'none') {
      window.seekActiveMediaPlayerToSeconds(Math.max(0, (html5Vid.currentTime || 0) + deltaSec));
      return;
    }
    const html5Aud = document.getElementById('universal-audio-player');
    if (html5Aud) {
      window.seekActiveMediaPlayerToSeconds(Math.max(0, (html5Aud.currentTime || 0) + deltaSec));
      return;
    }
    const baseSec = Number(window.__lastMediaSeekSec || 0);
    window.seekActiveMediaPlayerToSeconds(Math.max(0, baseSec + deltaSec));
  };

window.seekActiveMediaPlayerToInput = function(inputId) {
    const inp = document.getElementById(inputId);
    const val = inp ? inp.value.trim() : '';
    const sec = window.parseTimeInputToSeconds(val);
    if (sec === null || sec < 0) {
      showToast('⚠️ Enter a valid time in MM:SS (e.g. 05:30) or HH:MM:SS format.');
      return;
    }
    window.seekActiveMediaPlayerToSeconds(sec);
  };

const _rpActiveDriveUploads = new Set();

async function _compressImageForFastDriveUpload(fileObj) {
    if (!fileObj || !/^image\/(jpeg|jpg|png|webp)$/i.test(String(fileObj.type || ''))) {
      return null;
    }
    if (fileObj.size <= 650 * 1024) return null;
    try {
      const objUrl = URL.createObjectURL(fileObj);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = objUrl;
        });
        const maxDim = 1920;
        let w = img.naturalWidth || img.width || 1280;
        let h = img.naturalHeight || img.height || 720;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const isPng = /png/i.test(fileObj.type || '');
        if (!isPng) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        const outMime = isPng ? 'image/webp' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.84);
        if (dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length < fileObj.size * 1.25) {
          return { dataUrl, mimeType: outMime };
        }
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    } catch (_cmpErr) {
      return null;
    }
    return null;
  }

window.uploadSelectedAudioToDriveVault = async function (customBlob, customFileName) {
    if (_rpActiveDriveUploads.has('__audio__')) {
      safeNotify('An audio upload is already in progress. Please wait a moment.');
      return;
    }
    const fileInput = document.getElementById('adm-drive-audio-file-input');
    const statusEl = document.getElementById('adm-drive-audio-upload-status');
    const btn = document.getElementById('adm-drive-audio-upload-btn');
    const urlField = document.getElementById('adm-upload-url');

    const fileObj = customBlob || (fileInput && fileInput.files && fileInput.files[0]);
    if (!fileObj) {
      safeNotify('Please select an audio file (MP3 / WAV / M4A / OGG) first.');
      return;
    }

    const maxBytes = Math.round(10.5 * 1024 * 1024);
    if (fileObj.size > maxBytes) {
      safeNotify('Audio file exceeds the 10.5 MB direct upload limit. Please compress to MP3 or paste a Google Drive share link.');
      return;
    }

    const fileName = customFileName || fileObj.name || `dictation_${Date.now()}.mp3`;
    const mimeType = fileObj.type || 'audio/mpeg';

    _rpActiveDriveUploads.add('__audio__');
    if (btn) btn.disabled = true;
    if (statusEl) statusEl.innerHTML = `<span style="color: var(--primary); font-weight: 700;"><i class="fa-solid fa-spinner fa-spin"></i> Uploading "${escapeHtml(fileName)}" (${(fileObj.size / (1024 * 1024)).toFixed(1)} MB) to Google Drive Vault...</span>`;

    try {
      const base64Data = await readFileAsDataUrlSafe(fileObj);

      const titleVal = document.getElementById('adm-upload-title')?.value?.trim() || fileName;
      const res = await apiCall('uploadAudioToDrive', {
        base64Data: base64Data,
        fileName: fileName,
        mimeType: mimeType,
        title: titleVal
      }, true);

      if (res && res.success && res.streamUrl) {
        if (urlField) urlField.value = res.streamUrl;
        if (statusEl) {
          statusEl.innerHTML = `<span style="color: #059669; font-weight: 700;"><i class="fa-solid fa-circle-check"></i> Uploaded to <code>RP_Skill_Media_Vault/Dictation_Audio</code> — Streaming link auto-filled above!</span>`;
        }
        safeNotify('Audio uploaded to Google Drive Vault & streaming link filled!');
      } else {
        throw new Error((res && res.message) || 'Upload failed');
      }
    } catch (err) {
      if (statusEl) {
        statusEl.innerHTML = `<span style="color: #dc2626; font-weight: 700;">Upload failed: ${escapeHtml(err.message || err)}</span>`;
      }
      safeNotify('Google Drive audio upload failed: ' + (err.message || err));
    } finally {
      _rpActiveDriveUploads.delete('__audio__');
      if (btn) btn.disabled = false;
      if (fileInput) fileInput.value = '';
    }
  };

window.uploadFileToDriveVault = async function (fileInputId, targetUrlInputId, statusElId, folderName = 'Portal_Materials') {
    const uploadLockKey = String(fileInputId || targetUrlInputId || 'default');
    if (_rpActiveDriveUploads.has(uploadLockKey)) {
      safeNotify('Upload already in progress — please wait a moment.');
      return;
    }
    const fileInput = document.getElementById(fileInputId);
    const targetField = document.getElementById(targetUrlInputId);
    const statusEl = document.getElementById(statusElId);
    const fileObj = fileInput && fileInput.files && fileInput.files[0];
    if (!fileObj) {
      safeNotify('Please select a file first.');
      return;
    }
    let fileName = fileObj.name || `material_${Date.now()}`;
    let mimeType = fileObj.type || 'application/octet-stream';
    const isImageFile = /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType);
    const maxBytes = Math.round(10.5 * 1024 * 1024);
    if (!isImageFile && fileObj.size > maxBytes) {
      safeNotify('File exceeds the 10.5 MB direct upload limit. For larger PDFs/videos, upload directly to Google Drive and paste the share link.');
      if (fileInput) fileInput.value = '';
      return;
    }
    _rpActiveDriveUploads.add(uploadLockKey);
    if (statusEl) {
      statusEl.innerHTML = `<span style="color: var(--primary); font-weight: 700;"><i class="fa-solid fa-spinner fa-spin"></i> ${isImageFile && fileObj.size > 650 * 1024 ? 'Optimizing & uploading' : 'Uploading'} "${escapeHtml(fileName)}" to Google Drive Vault...</span>`;
    }
    try {
      let base64Data = '';
      if (isImageFile && fileObj.size > 650 * 1024) {
        const compressed = await _compressImageForFastDriveUpload(fileObj);
        if (compressed && compressed.dataUrl) {
          base64Data = compressed.dataUrl;
          mimeType = compressed.mimeType;
        }
      }
      if (!base64Data) {
        if (fileObj.size > maxBytes) {
          throw new Error('File exceeds 10.5 MB direct upload limit. Please compress or paste a Google Drive link.');
        }
        base64Data = await readFileAsDataUrlSafe(fileObj);
      }
      const res = await apiCall('uploadFileToDrive', {
        fileDataUrl: base64Data,
        fileName: fileName,
        mimeType: mimeType,
        folderName: folderName
      }, true);
      if (res && res.success && (res.url || res.previewUrl || res.imageUrl || res.streamUrl)) {
        const resolved = res.url || res.imageUrl || res.streamUrl || res.previewUrl;
        if (targetField) {
          targetField.value = resolved;
          targetField.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (statusEl) {
          statusEl.innerHTML = `<span style="color: #059669; font-weight: 700;"><i class="fa-solid fa-circle-check"></i> Saved to Cloud Media Vault (${escapeHtml(folderName)}) — link filled!</span>`;
        }
        safeNotify(`Uploaded "${fileName}" to Cloud Media Vault!`);
      } else {
        throw new Error((res && res.message) || 'Cloud upload failed');
      }
    } catch (err) {
      if (statusEl) {
        statusEl.innerHTML = `<span style="color: #dc2626; font-weight: 700;">Upload failed: ${escapeHtml(err.message || err)}</span>`;
      }
      safeNotify('Cloud upload failed: ' + (err.message || err));
    } finally {
      _rpActiveDriveUploads.delete(uploadLockKey);
      if (fileInput) fileInput.value = '';
    }
  };

export function getLocalPadAnnotationsMap() {
    try {
      const raw = JSON.parse(localStorage.getItem(PAD_ANNOTATIONS_KEY) || '{}');
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) {
      return {};
    }
  }

export function findMatchingShorthandPadForHistoryItem(historyItem) {
    if (!historyItem) return null;
    const directUrl = historyItem.shorthandPadUrl || historyItem.ShorthandPadUrl || historyItem.padImageUrl || historyItem.PhotoUrl || historyItem.photoUrl || '';
    if (directUrl) {
      return {
        id: historyItem.shorthandPadId || ('PAD-' + (historyItem.ID || Date.now())),
        imageUrl: directUrl,
        title: historyItem.PassageTitle || historyItem.ExamName || 'Shorthand Pad'
      };
    }
    const uid = String(historyItem.UserID || historyItem.userId || (typeof portalState.currentUser !== 'undefined' && portalState.currentUser ? portalState.currentUser.userId : '')).trim();
    const normTitle = (s) => String(s || '')
      .toLowerCase()
      .replace(/🔴\s*live\s*:\s*/gi, '')
      .replace(/^audio\s*(dictation|test)?\s*[:\-–]\s*/i, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const title = normTitle(historyItem.PassageTitle || historyItem.passageTitle || historyItem.ExamName || historyItem.examName || '');
    const histLiveId = String(historyItem.liveTestId || historyItem.LiveTestID || '').trim();
    const histMatId = String(historyItem.materialId || historyItem.MaterialID || '').trim();
    const pools = [];
    if (window.__lastUploadedShorthandPadMeta && (window.__lastUploadedShorthandPadMeta.imageUrl || window.__lastUploadedShorthandPadMeta.ImageUrl || window.__lastUploadedShorthandPadMeta.fileUrl)) {
      pools.push(window.__lastUploadedShorthandPadMeta);
    }
    if (Array.isArray(window.__serverShorthandPadsCache)) pools.push(...window.__serverShorthandPadsCache);
    if (Array.isArray(window.allShorthandPadsList)) pools.push(...window.allShorthandPadsList);
    if (typeof portalState.adminData !== 'undefined' && portalState.adminData && Array.isArray(portalState.adminData.shorthandPads)) pools.push(...portalState.adminData.shorthandPads);
    try {
      const localPads = JSON.parse(localStorage.getItem('rp_user_shorthand_pads_v1') || '[]');
      if (Array.isArray(localPads)) pools.push(...localPads);
    } catch (_e) {}

    const getPadImg = (p) => String(p?.ImageUrl || p?.imageUrl || p?.PhotoUrl || p?.photoUrl || p?.fileUrl || p?.FileUrl || p?.DriveUrl || p?.Url || '').trim();

    const exact = pools.find((p) => {
      if (!getPadImg(p)) return false;
      const pUid = String(p.UserID || p.userId || '').trim();
      if (uid && pUid && pUid !== uid) return false;
      const pLiveId = String(p.LiveTestID || p.liveTestId || '').trim();
      const pMatId = String(p.MaterialID || p.materialId || '').trim();
      if (histLiveId && pLiveId && histLiveId === pLiveId) return true;
      if (histMatId && pMatId && histMatId === pMatId) return true;
      const pTitle = normTitle(p.PassageTitle || p.MaterialTitle || p.ExamName || p.Title || '');
      return Boolean(title && pTitle && (pTitle.includes(title) || title.includes(pTitle)));
    });
    if (exact) {
      return {
        id: exact.ID || exact.id || exact.padId || ('PAD-' + Date.now()),
        imageUrl: getPadImg(exact),
        title: exact.PassageTitle || exact.Title || exact.MaterialTitle || 'Shorthand Pad'
      };
    }
    const latestForUser = pools.find((p) => uid && String(p.UserID || p.userId || '').trim() === uid && getPadImg(p));
    if (latestForUser) {
      return {
        id: latestForUser.ID || latestForUser.id || latestForUser.padId || ('PAD-' + Date.now()),
        imageUrl: getPadImg(latestForUser),
        title: latestForUser.PassageTitle || latestForUser.Title || latestForUser.MaterialTitle || 'Student Shorthand Pad'
      };
    }
    return null;
  }

export function injectSideBySideShorthandAnnotationStudio(historyItem) {
    const body = document.getElementById('modal-viewport');
    if (!body || !historyItem || typeof historyItem !== 'object') return;
    const isStrictAudio = isStrictAudioDictationReport(historyItem, historyItem?.evaluationRules || null, String(historyItem?.ExamName || historyItem?.examName || ''));
    if (!isStrictAudio) {
      document.getElementById('rp-pad-annotation-studio-card')?.remove();
      return;
    }

    const pad = findMatchingShorthandPadForHistoryItem(historyItem);

    const shell = body.querySelector('.rp-comparison-inner-shell') || body.firstElementChild || body;
    if (!shell) return;
    const existingCard = document.getElementById('rp-pad-annotation-studio-card');
    if (existingCard) existingCard.remove();

    const testKey = String(historyItem.HistoryID || historyItem.historyId || historyItem.ID || historyItem.id || `${historyItem.UserID || 'U'}_${historyItem.Date || historyItem.ExamName || 'T'}`);
    const savedMap = getLocalPadAnnotationsMap();
    const existingAnn = savedMap[testKey] || null;

    const card = document.createElement('div');
    card.id = 'rp-pad-annotation-studio-card';
    card.style.cssText = 'background: var(--surface); border: 1.5px solid rgba(79,70,229,0.28); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 12px;';

    const resolvedImg = pad && pad.imageUrl
      ? (typeof getUniversalUrl === 'function' ? getUniversalUrl(pad.imageUrl, 'image') : pad.imageUrl)
      : '';

    const cu = (typeof portalState !== 'undefined' && portalState.currentUser) ? portalState.currentUser : {};
    const cuRole = String(cu.role || cu.Role || '').toLowerCase();
    const monBatches = typeof getUserMonitorBatchesList === 'function' ? getUserMonitorBatchesList(cu) : [];
    const canEditPad = ['admin', 'superadmin', 'monitor'].includes(cuRole) || cu.isBatchMonitor === true || monBatches.length > 0;

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
        <div>
          <div style="font-size: 11px; font-weight: 800; color: var(--primary); text-transform: uppercase; letter-spacing: 0.04em;">Steno Pad &amp; Outline Review${canEditPad ? '' : ' (Read-Only)'}</div>
          <h4 style="margin: 2px 0 0 0; font-size: 15px; font-weight: 800; color: var(--secondary);">${canEditPad ? 'Shorthand Pad Annotation &amp; Comparison Studio' : 'Uploaded Shorthand Pad &amp; Reviewed Feedback'}</h4>
        </div>
        <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
          ${canEditPad ? `
            <button type="button" class="btn btn-primary btn-sm" id="rp-pad-ann-blank-sheet-btn" style="background: #4f46e5; border-color: #4f46e5;">
              <i class="fa-solid fa-pen-nib"></i> Draw Digital Pad
            </button>
            <label class="btn btn-secondary btn-sm" style="margin: 0; cursor: pointer;">
              <i class="fa-solid fa-image"></i> Load Pad Photo
              <input type="file" id="rp-pad-ann-local-file" accept="image/*" style="display: none;">
            </label>
          ` : ''}
          <button type="button" class="btn btn-secondary btn-sm" id="rp-pad-ann-toggle-side-btn">
            <i class="fa-solid fa-table-columns"></i> Side-by-Side Diff Mode
          </button>
        </div>
      </div>

      ${canEditPad ? `
        <div id="rp-pad-ann-toolbar" style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center; padding: 8px 10px; background: var(--background); border: 1px solid var(--border); border-radius: 8px;">
          <button type="button" class="btn btn-primary btn-sm" data-tool="pen">Pen</button>
          <button type="button" class="btn btn-secondary btn-sm" data-tool="highlighter">Highlighter</button>
          <button type="button" class="btn btn-secondary btn-sm" data-tool="text">Text Pin</button>
          <select id="rp-pad-ann-color" class="form-control" style="width: auto; min-height: 30px; padding: 2px 8px; font-size: 11.5px; margin: 0;">
            <option value="#dc2626">Red Ink</option>
            <option value="#2563eb">Blue Ink</option>
            <option value="#059669">Green Ink</option>
            <option value="#f59e0b">Amber Highlight</option>
          </select>
          <button type="button" class="btn btn-secondary btn-sm" id="rp-pad-ann-undo">Undo</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rp-pad-ann-clear">Clear</button>
          <button type="button" class="btn btn-primary btn-sm" id="rp-pad-ann-save" style="margin-left: auto; background: #059669; border-color: #059669;">
            <i class="fa-solid fa-cloud-arrow-up"></i> Save Annotation
          </button>
        </div>
      ` : ''}

      <div id="rp-pad-ann-split-wrap" style="display: grid; grid-template-columns: 1fr; gap: 12px; align-items: start;">
        <div style="position: relative; background: var(--background); border: 1px solid var(--border); border-radius: 10px; overflow: auto; min-height: 220px; max-height: 520px; display: flex; align-items: center; justify-content: center;">
          ${resolvedImg ? '' : `<div id="rp-pad-ann-empty-msg" style="padding: 28px; text-align: center; color: var(--text-muted); font-size: 12.5px;">${canEditPad ? 'No shorthand pad photo attached for this test yet. Click <strong>Load Pad Photo</strong> above to annotate &amp; compare side-by-side with the transcription diff.' : 'No shorthand pad photo was uploaded for this test.'}</div>`}
          <div id="rp-pad-ann-stage" style="position: relative; display: ${resolvedImg ? 'inline-block' : 'none'}; max-width: 100%;">
            <img id="rp-pad-ann-img" src="${escapeHtml(resolvedImg)}" data-rp-orig-src="${escapeHtml((pad && pad.imageUrl) || resolvedImg)}" referrerpolicy="no-referrer" style="display: block; max-width: 100%; height: auto; user-select: none;" onerror="window.rpHandleImageError && window.rpHandleImageError(this, false)">
            <canvas id="rp-pad-ann-canvas" style="position: absolute; inset: 0; width: 100%; height: 100%; cursor: ${canEditPad ? 'crosshair' : 'default'}; ${canEditPad ? 'touch-action: none;' : 'pointer-events: none;'}"></canvas>
          </div>
        </div>
        <div id="rp-pad-ann-side-diff-slot" style="display: none; background: var(--background); border: 1px solid var(--border); border-radius: 10px; padding: 12px; max-height: 520px; overflow-y: auto; font-size: 13px; line-height: 1.7;"></div>
      </div>

      ${canEditPad ? `
        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
          <input type="text" id="rp-pad-ann-feedback-note" class="form-control" value="${escapeHtml(existingAnn ? (existingAnn.feedbackNote || '') : '')}" placeholder="Faculty / Monitor outline feedback note (saved with annotation)..." style="flex: 1; min-width: 220px; font-size: 12px; min-height: 34px; margin: 0;">
          <span id="rp-pad-ann-status" style="font-size: 11.5px; color: var(--text-muted);">${existingAnn ? 'Saved annotation loaded' : ''}</span>
        </div>
      ` : `
        <div id="rp-pad-ann-readonly-note-wrap" style="display: ${existingAnn && existingAnn.feedbackNote ? 'flex' : 'none'}; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 12px; border-radius: 8px; background: rgba(79,70,229,0.08); border: 1px solid rgba(79,70,229,0.22); font-size: 12.5px;">
          <strong style="color: var(--primary);"><i class="fa-solid fa-comment-dots"></i> Faculty Review Note:</strong>
          <span id="rp-pad-ann-readonly-note-text" style="color: var(--secondary); font-weight: 600;">${escapeHtml(existingAnn ? (existingAnn.feedbackNote || '') : '')}</span>
          <span id="rp-pad-ann-status" style="margin-left: auto; font-size: 11px; color: var(--text-muted);">${existingAnn ? 'Reviewed' : ''}</span>
        </div>
        ${!(existingAnn && existingAnn.feedbackNote) ? `<span id="rp-pad-ann-status" style="font-size: 11.5px; color: var(--text-muted);"></span>` : ''}
      `}
    `;

    const passageGridEl = document.getElementById('comparison-passage-grid');
    if (passageGridEl && passageGridEl.parentElement === shell) {
      passageGridEl.insertAdjacentElement('afterend', card);
    } else {
      shell.appendChild(card);
    }

    // Wire up interactive Canvas Annotation Engine
    const imgEl = document.getElementById('rp-pad-ann-img');
    const canvas = document.getElementById('rp-pad-ann-canvas');
    const stageEl = document.getElementById('rp-pad-ann-stage');
    const emptyMsg = document.getElementById('rp-pad-ann-empty-msg');
    const colorSel = document.getElementById('rp-pad-ann-color');
    const noteIn = document.getElementById('rp-pad-ann-feedback-note');
    const statusEl = document.getElementById('rp-pad-ann-status');
    const ctx = canvas ? canvas.getContext('2d') : null;

    let activeTool = 'pen';
    let drawing = false;
    const strokes = (existingAnn && Array.isArray(existingAnn.strokes)) ? JSON.parse(JSON.stringify(existingAnn.strokes)) : [];
    let currentStroke = null;

    const resizeAndRedraw = () => {
      if (!canvas || !imgEl || !ctx) return;
      const w = imgEl.naturalWidth || imgEl.clientWidth || 720;
      const h = imgEl.naturalHeight || imgEl.clientHeight || 480;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      strokes.forEach((st) => {
        ctx.save();
        if (st.tool === 'text') {
          ctx.fillStyle = st.color || '#dc2626';
          ctx.font = `bold ${Math.max(18, Math.round(canvas.width * 0.025))}px Inter, sans-serif`;
          ctx.fillText(st.text || '', st.x * canvas.width, st.y * canvas.height);
        } else if (Array.isArray(st.points) && st.points.length > 0) {
          ctx.strokeStyle = st.color || '#dc2626';
          ctx.lineWidth = st.tool === 'highlighter' ? Math.max(12, canvas.width * 0.022) : Math.max(3, canvas.width * 0.005);
          ctx.globalAlpha = st.tool === 'highlighter' ? 0.32 : 0.92;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          st.points.forEach((pt, idx) => {
            const px = pt.x * canvas.width;
            const py = pt.y * canvas.height;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
        }
        ctx.restore();
      });
    };

    if (imgEl) {
      imgEl.onload = resizeAndRedraw;
      if (imgEl.complete && imgEl.naturalWidth) resizeAndRedraw();
    }

    const getNormPt = (ev) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width))),
        y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)))
      };
    };

    if (canvas && canEditPad) {
      canvas.onpointerdown = (ev) => {
        if (!imgEl || !imgEl.src) return;
        const pt = getNormPt(ev);
        if (activeTool === 'text') {
          const pinText = (noteIn && noteIn.value.trim()) ? noteIn.value.trim().slice(0, 32) : 'Review Outline';
          strokes.push({ tool: 'text', color: colorSel ? colorSel.value : '#dc2626', x: pt.x, y: pt.y, text: pinText });
          resizeAndRedraw();
          return;
        }
        drawing = true;
        canvas.setPointerCapture(ev.pointerId);
        currentStroke = { tool: activeTool, color: colorSel ? colorSel.value : '#dc2626', points: [pt] };
        strokes.push(currentStroke);
        resizeAndRedraw();
      };
      canvas.onpointermove = (ev) => {
        if (!drawing || !currentStroke) return;
        currentStroke.points.push(getNormPt(ev));
        resizeAndRedraw();
      };
      canvas.onpointerup = () => { drawing = false; currentStroke = null; };
      canvas.onpointercancel = () => { drawing = false; currentStroke = null; };
    }

    card.querySelectorAll('#rp-pad-ann-toolbar [data-tool]').forEach((tBtn) => {
      tBtn.onclick = () => {
        activeTool = tBtn.getAttribute('data-tool') || 'pen';
        card.querySelectorAll('#rp-pad-ann-toolbar [data-tool]').forEach((b) => {
          b.className = b === tBtn ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        });
      };
    });

    const undoBtn = document.getElementById('rp-pad-ann-undo');
    if (undoBtn) undoBtn.onclick = () => { strokes.pop(); resizeAndRedraw(); };
    const clearBtn = document.getElementById('rp-pad-ann-clear');
    if (clearBtn) clearBtn.onclick = () => { strokes.length = 0; resizeAndRedraw(); };

    const createRuledShorthandSheetDataUrl = () => {
      const c = document.createElement('canvas');
      c.width = 1000;
      c.height = 680;
      const g = c.getContext('2d');
      if (!g) return '';
      g.fillStyle = '#fffef7';
      g.fillRect(0, 0, c.width, c.height);
      g.strokeStyle = '#cbd5e1';
      g.lineWidth = 1.2;
      for (let y = 56; y < c.height; y += 44) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(c.width, y);
        g.stroke();
      }
      g.strokeStyle = '#f43f5e';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(c.width / 2, 0);
      g.lineTo(c.width / 2, c.height);
      g.stroke();
      g.fillStyle = '#64748b';
      g.font = 'bold 14px Inter, sans-serif';
      g.fillText('RP Skill Digital Shorthand Pad — Draw Outlines & Annotations', 18, 30);
      return c.toDataURL('image/jpeg', 0.82);
    };

    const blankPadBtn = document.getElementById('rp-pad-ann-blank-sheet-btn');
    if (blankPadBtn) {
      blankPadBtn.onclick = () => {
        const sheetUrl = createRuledShorthandSheetDataUrl();
        if (imgEl && sheetUrl) {
          imgEl.src = sheetUrl;
          if (stageEl) stageEl.style.display = 'inline-block';
          if (emptyMsg) emptyMsg.style.display = 'none';
          if (statusEl) statusEl.textContent = 'Ruled digital shorthand pad ready — draw outlines & click Save Annotation';
        }
      };
    }

    const fileIn = document.getElementById('rp-pad-ann-local-file');
    if (fileIn) {
      fileIn.onchange = async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        try {
          const rawUrl = await readFileAsDataUrlSafe(f);
          const tmpImg = new Image();
          tmpImg.onload = () => {
            try {
              const maxW = 1280;
              const scale = tmpImg.naturalWidth > maxW ? (maxW / tmpImg.naturalWidth) : 1;
              const c = document.createElement('canvas');
              c.width = Math.max(1, Math.round(tmpImg.naturalWidth * scale));
              c.height = Math.max(1, Math.round(tmpImg.naturalHeight * scale));
              const g = c.getContext('2d');
              if (g) {
                g.drawImage(tmpImg, 0, 0, c.width, c.height);
                const compressed = c.toDataURL('image/jpeg', 0.78);
                if (imgEl) imgEl.src = compressed;
              } else if (imgEl) {
                imgEl.src = rawUrl;
              }
            } catch (_compErr) {
              if (imgEl) imgEl.src = rawUrl;
            }
            if (stageEl) stageEl.style.display = 'inline-block';
            if (emptyMsg) emptyMsg.style.display = 'none';
          };
          tmpImg.src = rawUrl;
        } catch (readErr) {
          if (typeof showToast === 'function') {
            showToast('❌ ' + ((readErr && readErr.message) || 'Could not read pad photo. Please re-select the file.'), true);
          }
        } finally {
          try { ev.target.value = ''; } catch (_vErr) {}
        }
      };
    }

    // Side-by-side comparison toggle showing the test diff next to the annotated pad
    const toggleSideBtn = document.getElementById('rp-pad-ann-toggle-side-btn');
    const splitWrap = document.getElementById('rp-pad-ann-split-wrap');
    const diffSlot = document.getElementById('rp-pad-ann-side-diff-slot');
    if (toggleSideBtn && splitWrap && diffSlot) {
      let sideOn = false;
      toggleSideBtn.onclick = () => {
        sideOn = !sideOn;
        if (sideOn) {
          splitWrap.style.gridTemplateColumns = 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))';
          const diffSource = shell.querySelector('#diff-output-box, .diff-text-box, [id*="diff"], [id*="comparison"]');
          diffSlot.innerHTML = `<div style="font-size: 11px; font-weight: 800; color: var(--primary); margin-bottom: 8px; text-transform: uppercase;">Transcription Diff Reference</div>` +
            (diffSource ? diffSource.innerHTML : `<div style="white-space: pre-wrap;">${escapeHtml(historyItem.UserTypedText || historyItem.userTypedText || 'Diff preview synced with report below.')}</div>`);
          diffSlot.style.display = 'block';
          toggleSideBtn.className = 'btn btn-primary btn-sm';
        } else {
          splitWrap.style.gridTemplateColumns = '1fr';
          diffSlot.style.display = 'none';
          toggleSideBtn.className = 'btn btn-secondary btn-sm';
        }
      };
    }

    // Save Annotation to Google Sheets + Local Cache
    const saveBtn = document.getElementById('rp-pad-ann-save');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const payload = {
          padId: pad ? pad.id : testKey,
          testResultId: testKey,
          studentId: String(historyItem.UserID || historyItem.userId || ''),
          feedbackNote: noteIn ? noteIn.value.trim() : '',
          strokes: strokes,
          annotatedBy: (typeof portalState.currentUser !== 'undefined' && portalState.currentUser) ? portalState.currentUser.name : 'Reviewer',
          updatedAt: new Date().toISOString()
        };
        const map = getLocalPadAnnotationsMap();
        map[testKey] = payload;
        try { localStorage.setItem(PAD_ANNOTATIONS_KEY, JSON.stringify(map)); } catch (e) {}

        if (statusEl) statusEl.textContent = 'Saving annotation...';
        if (typeof apiCall === 'function') {
          await apiCall('saveShorthandPadAnnotation', {
            padId: payload.padId,
            testResultId: payload.testResultId,
            studentId: payload.studentId,
            feedbackNote: payload.feedbackNote,
            strokesCount: strokes.length,
            strokes: strokes.slice(0, 200),
            annotationSummary: `${strokes.length} stroke(s) | ${payload.feedbackNote || 'Annotated'}`,
            annotatedBy: payload.annotatedBy
          }, true);
        }
        if (statusEl) statusEl.textContent = 'Saved successfully';
        safeNotify('Shorthand Pad annotation & feedback saved!');
      };
    }

    // Pull server annotations & shorthand pad image ONLY for authenticated Steno/Audio/Pitman tests (never for Typing tests)
    const examNameLowForPad = String(historyItem.ExamName || historyItem.examName || '').toLowerCase();
    const tabTypeLowForPad = String(historyItem.TabType || historyItem.tabType || '').toLowerCase();
    const isStenoPadEligible = Boolean(
      resolvedImg ||
      examNameLowForPad.includes('audio') ||
      examNameLowForPad.includes('steno') ||
      examNameLowForPad.includes('pitman') ||
      tabTypeLowForPad === 'audio' ||
      tabTypeLowForPad === 'pitman'
    );
    if (typeof apiCall === 'function' && portalState.currentUser && portalState.currentUser.userId && isStenoPadEligible) {
      if (!resolvedImg) {
        apiCall('getShorthandPads', {}, true).then((padRes) => {
          if (padRes && padRes.success && Array.isArray(padRes.pads)) {
            window.__serverShorthandPadsCache = padRes.pads;
            const fetchedPad = findMatchingShorthandPadForHistoryItem(historyItem);
            if (fetchedPad && fetchedPad.imageUrl && imgEl) {
              const urlFinal = typeof getUniversalUrl === 'function' ? getUniversalUrl(fetchedPad.imageUrl, 'image') : fetchedPad.imageUrl;
              imgEl.src = urlFinal;
              if (stageEl) stageEl.style.display = 'inline-block';
              if (emptyMsg) emptyMsg.style.display = 'none';
            }
          }
        }).catch(() => {});
      }
      apiCall('getShorthandPadAnnotations', { testResultId: testKey, padId: pad ? pad.id : '' }, true).then((res) => {
        if (res && res.success && Array.isArray(res.annotations) && res.annotations.length > 0) {
          const latest = res.annotations[0];
          if (noteIn && !noteIn.value && latest.FeedbackNote) noteIn.value = latest.FeedbackNote;
          const roNoteWrap = document.getElementById('rp-pad-ann-readonly-note-wrap');
          const roNoteText = document.getElementById('rp-pad-ann-readonly-note-text');
          if (latest.FeedbackNote && roNoteWrap && roNoteText && !roNoteText.textContent.trim()) {
            roNoteText.textContent = latest.FeedbackNote;
            roNoteWrap.style.display = 'flex';
          }
          const serverStrokesRaw = latest.StrokesJson || latest.strokesJson || latest.strokes || latest.Strokes;
          if (strokes.length === 0 && serverStrokesRaw) {
            try {
              const parsed = typeof serverStrokesRaw === 'string' ? JSON.parse(serverStrokesRaw) : serverStrokesRaw;
              if (Array.isArray(parsed) && parsed.length > 0) {
                strokes.push(...parsed);
                resizeAndRedraw();
              }
            } catch (_stErr) {}
          }
          if (statusEl) statusEl.textContent = `Cloud note by ${latest.AnnotatedBy || 'Faculty'} loaded`;
        }
      }).catch(() => {});
    }
  }

export function scrollToShorthandAnnotationStudio() {
    let card = document.getElementById('rp-pad-annotation-studio-card');
    if (!card && window._currentComparisonItem) {
      try { injectSideBySideShorthandAnnotationStudio(window._currentComparisonItem); } catch (_e) {}
      card = document.getElementById('rp-pad-annotation-studio-card');
    }
    if (!card) {
      if (typeof showToast === 'function') showToast('Shorthand Pad & Annotation Studio is available for Steno/Typing/Audio/Pitman tests.');
      return;
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    card.style.boxShadow = '0 0 0 3px rgba(79,70,229,0.45)';
    setTimeout(() => { card.style.boxShadow = ''; }, 1400);
  }

