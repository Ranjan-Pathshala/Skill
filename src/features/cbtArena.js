// @ts-nocheck
/**
 * RP Skill Portal — Bilingual TCS-iON CBT Mock Arena, Sectional Lock & SRS Revision
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { portalHooks } from '../core/hooks.ts';
import { DEFAULT_LOGO_URL, apiCall, getEvaluationRulesForTab, isMaterialPayloadHydrated, isMaterialPublishedAndVisible, isMaterialTypeMatch, logPortalAction, renderGlobalWatermark, resolveOrHydrateMaterialRecord, showToast, syncUserCloudStateToBackend } from './apiAndCore.js';
import { closeAllDeviceNavMenu, isActionBlockedByUnverifiedEmail, navigateTo, sortMaterialsLatestFirst } from './authAndNavigation.js';
import { createInlineDataLoadStatusEl, getThumbnailUrl, isCbtSectionAutoLockActive, streamRenderCardsToContainer } from './dashboardAndProfile.js';
import { applyCatalogEnrollmentFilter, checkMaterialAccessPermissions, getAttemptSummaryForItem, getBatchEnrollPreviewHint, getEnrollmentFilterBucket, getUniversalUrl, renderCatalogEmptyState, renderTestHistoryTable } from './typingAndEvaluation.js';
import { escapeHtml, getLocalDateString, rpSanitizeUrl } from '../utils/formatting.ts';
import { escapeJsSingleQuoteArg } from '../utils/htmlSafe.ts';
import { parseCbtQuestionsPayload } from '../utils/cbtParser.ts';
import { autoCalculateWordsAndStrokes, checkAndTriggerHighScoreNotification, pushAdminRealtimeNotification } from './adminPanel.js';
import { CBT_BOOKMARKS_STORAGE_KEY, CBT_MISTAKES_STORAGE_KEY } from './weakVaultAndPlanner.js';
import { getPunctRuleModeLabel } from '../utils/evaluationEngine.ts';
import { computeBatchAndAllIndiaPercentile, computeCbtSectionTimeAnalytics } from '../utils/enterpriseHelpers.ts';
import { readFileAsTextSafe } from '../utils/fileReadHelpers.ts';
import { isKnownStaticHost } from '../core/config.ts';
import { computeCbtTimeBudget, matchesCbtPaletteFilter } from '../utils/featurePack2026.ts';
import {
  buildCbtSectionChartRows,
  readSavedCbtFontSize,
  saveCbtFontSize,
} from '../utils/featurePack2026B.ts';
import {
  CBT_PRE_EXAM_BLUEPRINTS,
  generateBilingualCbtCsvTemplate,
  getCbtPreExamBlueprint,
  looksLikeBilingualCbtCsv,
  parseBilingualCbtCsv,
} from '../utils/cbtBilingualCsv.ts';
import {
  nextCbtLanguageMode,
  getCbtLanguageButtonLabel,
  formatCbtQuestionDisplay,
} from '../utils/cbtBilingualHelper.ts';
import { evaluateExamQualification } from '../utils/scorecardQualification.ts';

const renderCbtSectionsBar = (...args) => (typeof window.renderCbtSectionsBar === 'function' ? window.renderCbtSectionsBar(...args) : undefined);
const renderCbtPalette = (...args) => (typeof window.renderCbtPalette === 'function' ? window.renderCbtPalette(...args) : undefined);
const jumpToCbtQuestion = (...args) => (typeof window.jumpToCbtQuestion === 'function' ? window.jumpToCbtQuestion(...args) : undefined);

portalState.activeCbtTest = null;

export let activeCbtQIndex = 0;

export let activeCbtLang = 'EN';

export let cbtUserResponses = {};

export let cbtQuestionStatus = {};

portalState.cbtTimerInterval = null;

export let cbtSecondsLeft = 0;

export let activeCbtCategoryFilter = 'ALL';

export let cbtSectionTimersMap = {};

export let activeCbtSectionName = '';

let _cbtRulesFetchInFlight = null;
let _cbtRulesLastFetchedAt = 0;
const _cbtRemoteQuestionsMemCache = new Map();
const _CBT_REMOTE_Q_CACHE_PREFIX = 'rp_cbt_remote_q_v1:';

function _hydrateCbtRulesFromLocalCache() {
      if (!portalState.allEvaluationRules || typeof portalState.allEvaluationRules !== 'object' || Array.isArray(portalState.allEvaluationRules)) {
        portalState.allEvaluationRules = {};
      }
      let hydrated = false;
      try {
        for (const cacheKey of ['steno_all_eval_rules', 'rp_eval_rules_cache_v1']) {
          const raw = localStorage.getItem(cacheKey);
          if (!raw || raw === 'undefined') continue;
          const cached = JSON.parse(raw);
          if (cached && typeof cached === 'object' && !Array.isArray(cached) && Object.keys(cached).length > 0) {
            portalState.allEvaluationRules = { ...cached, ...portalState.allEvaluationRules };
            window.allEvaluationRules = portalState.allEvaluationRules;
            hydrated = true;
            break;
          }
        }
      } catch (_cacheErr) {}
      return hydrated;
}

function _readCachedRemoteCbtQuestions(url) {
      const key = String(url || '').trim();
      if (!key) return null;
      if (_cbtRemoteQuestionsMemCache.has(key)) return _cbtRemoteQuestionsMemCache.get(key);
      try {
        const raw = sessionStorage.getItem(_CBT_REMOTE_Q_CACHE_PREFIX + key) || localStorage.getItem(_CBT_REMOTE_Q_CACHE_PREFIX + key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            _cbtRemoteQuestionsMemCache.set(key, parsed);
            return parsed;
          }
        }
      } catch (_e) {}
      return null;
}

function _writeCachedRemoteCbtQuestions(url, questions) {
      const key = String(url || '').trim();
      if (!key || !Array.isArray(questions) || questions.length === 0) return;
      _cbtRemoteQuestionsMemCache.set(key, questions);
      try {
        if (questions.length <= 250) {
          const json = JSON.stringify(questions);
          sessionStorage.setItem(_CBT_REMOTE_Q_CACHE_PREFIX + key, json);
          if (json.length < 250000) {
            localStorage.setItem(_CBT_REMOTE_Q_CACHE_PREFIX + key, json);
          }
        }
      } catch (_e) {}
}

function _hasAnyCbtRuleInState() {
      const rules = portalState.allEvaluationRules || {};
      return Object.keys(rules).some(k => {
        const lk = String(k || '').toLowerCase();
        const r = rules[k];
        return lk === 'cbttest' || lk.startsWith('cbttest_') || String(r?.tabType || '').toLowerCase() === 'cbttest';
      });
}

export async function ensureCbtEvaluationRulesLoaded(force = false) {
      if (!portalState.allEvaluationRules || typeof portalState.allEvaluationRules !== 'object') {
        portalState.allEvaluationRules = {};
      }
      // ALWAYS hydrate localStorage cache first (even when force=true) so cold CBT Start Test never ignores cached rules
      if (!_hasAnyCbtRuleInState()) {
        _hydrateCbtRulesFromLocalCache();
      }
      const now = Date.now();
      if (!force && _hasAnyCbtRuleInState()) {
        return portalState.allEvaluationRules;
      }
      if (!force && _cbtRulesLastFetchedAt > 0 && (now - _cbtRulesLastFetchedAt) < 8000 && !_cbtRulesFetchInFlight) {
        return portalState.allEvaluationRules;
      }
      if (_cbtRulesFetchInFlight) {
        return _cbtRulesFetchInFlight;
      }
      _cbtRulesFetchInFlight = (async () => {
        try {
          const res = await apiCall('getEvaluationRules', {}, true);
          const fetched = (res && res.success)
            ? (
              (res.rulesMap && typeof res.rulesMap === 'object' && res.rulesMap) ||
              (res.evaluationRulesMap && typeof res.evaluationRulesMap === 'object' && res.evaluationRulesMap) ||
              (res.rules && typeof res.rules === 'object' && res.rules) ||
              ((res.data && typeof res.data === 'object' && !Array.isArray(res.data)) ? res.data : null)
            )
            : null;
          if (fetched && Object.keys(fetched).length > 0) {
            portalState.allEvaluationRules = force
              ? { ...fetched }
              : { ...(portalState.allEvaluationRules || {}), ...fetched };
            window.allEvaluationRules = portalState.allEvaluationRules;
            const serialized = JSON.stringify(portalState.allEvaluationRules);
            try {
              if (localStorage.getItem('steno_all_eval_rules') !== serialized) {
                localStorage.setItem('steno_all_eval_rules', serialized);
              }
              if (localStorage.getItem('rp_eval_rules_cache_v1') !== serialized) {
                localStorage.setItem('rp_eval_rules_cache_v1', serialized);
              }
            } catch (_lsErr) {}
          }
        } catch (_err) {
          // Non-fatal: caller will handle missing rule cleanly
        } finally {
          _cbtRulesLastFetchedAt = Date.now();
          window._rpCbtRulesInitialFetchDone = true;
          _cbtRulesFetchInFlight = null;
        }
        return portalState.allEvaluationRules;
      })();
      return _cbtRulesFetchInFlight;
}

export function getCbtOrderedSections(testObj) {
      const qs = Array.isArray(testObj?.questions) ? testObj.questions : [];
      const seen = new Set();
      const out = [];
      for (let i = 0; i < qs.length; i++) {
        const s = String(qs[i]?.section || 'General').trim() || 'General';
        const k = s.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          out.push(s);
        }
      }
      return out;
}

export function isCbtStrictSectionalLockActive(testObj, sectionsList = null) {
      const secs = Array.isArray(sectionsList) ? sectionsList : getCbtOrderedSections(testObj);
      if (secs.length <= 1) return false;
      const lockModeRaw = String(testObj?.cbtSectionLockMode || '').toLowerCase().trim();
      // If Admin explicitly set 'locked', ALWAYS block switching sections without submitting.
      if (lockModeRaw === 'locked') return true;
      // If Admin explicitly set 'free' (or legacy 'free_unlocked'), allow switching sections freely.
      if (lockModeRaw === 'free' || lockModeRaw === 'free_unlocked') return false;
      // Default when multi-section (including sectional timer): strict lock until section is submitted.
      return true;
}

export function getCbtRuleConfigForCategory(examCategoryName, explicitEvalRuleKey = '') {
      const rawKey = String(explicitEvalRuleKey || '').trim();
      const rawCat = String(examCategoryName || '').trim();
      const cleanSub = rawCat.replace(/[^a-zA-Z0-9_]/g, '_');
      const lowerSub = cleanSub.toLowerCase();
      const lowerCat = rawCat.toLowerCase();
      const lowerKey = rawKey.toLowerCase();
      const rulesMap = (portalState.allEvaluationRules && typeof portalState.allEvaluationRules === 'object')
        ? portalState.allEvaluationRules
        : {};
      let ruleObj = null;

      if (rawKey && rulesMap[rawKey]) {
        ruleObj = rulesMap[rawKey];
      } else if (rawCat && rulesMap[rawCat]) {
        ruleObj = rulesMap[rawCat];
      } else if (cleanSub && rulesMap[`cbttest_${cleanSub}`]) {
        ruleObj = rulesMap[`cbttest_${cleanSub}`];
      } else if (rawCat && rulesMap[`cbttest::${rawCat}`]) {
        ruleObj = rulesMap[`cbttest::${rawCat}`];
      } else if (cleanSub && rulesMap[`cbttest::${cleanSub}`]) {
        ruleObj = rulesMap[`cbttest::${cleanSub}`];
      } else {
        const allKeys = Object.keys(rulesMap);
        const foundKey = allKeys.find(k => {
          const kl = k.toLowerCase();
          if (lowerKey && kl === lowerKey) return true;
          if (lowerSub && (kl === `cbttest_${lowerSub}` || kl === `cbttest::${lowerSub}`)) return true;
          if (lowerCat && (kl === lowerCat || kl === `cbttest::${lowerCat}` || kl === `cbttest_${lowerCat}`)) return true;
          const r = rulesMap[k];
          if (r && (r.tabType === 'cbttest' || kl.startsWith('cbttest'))) {
            const disp = String(r.examDisplayName || r.examTitle || '').trim().toLowerCase();
            if (lowerCat && disp && disp === lowerCat) return true;
          }
          return false;
        });
        if (foundKey) ruleObj = rulesMap[foundKey];
      }
      if (!ruleObj) {
        ruleObj = rulesMap['cbttest'] || getEvaluationRulesForTab('cbttest') || null;
      }
      const secTimingOpt = ruleObj?.cbtSectionTimingOption || ((parseInt(ruleObj?.cbtPerSectionTiming) === 0 || ruleObj?.cbtTimerMode === 'full') ? 'no_section_timing' : 'with_section_timing');
      const effectiveTimerMode = secTimingOpt === 'no_section_timing' ? 'full' : (ruleObj?.cbtTimerMode || 'full');
      if (!ruleObj) {
        return {
          hasValidRule: false,
          ruleDisplayName: 'No evaluation rules available',
          timeLimit: 0,
          positiveMarks: null,
          negativeMarks: null,
          unattemptedMarks: null,
          totalMarks: null,
          passingMarks: null,
          passingAccuracy: null,
          cbtSectionTimingOption: 'no_section_timing',
          cbtTimerMode: 'full',
          cbtDefaultSectionTime: 0,
          cbtSectionLockMode: 'locked',
          cbtNumSections: 0,
          cbtQuestionsPerSection: 0,
          cbtPerSectionTiming: 0,
          cbtInterfaceMode: 'ssc',
          cbtSectionGroups: []
        };
      }
      const parsedNumSecs = parseInt(ruleObj.cbtNumSections) || 0;
      const parsedQPerSec = parseInt(ruleObj.cbtQuestionsPerSection) || 0;
      const parsedGroups = Array.isArray(ruleObj.cbtSectionGroups) ? ruleObj.cbtSectionGroups : [];
      const hasExplicitSectionSplit = parsedNumSecs > 1 || parsedQPerSec > 0 || parsedGroups.length > 1;
      const rawLockMode = String(ruleObj.cbtSectionLockMode || '').toLowerCase().trim();
      const resolvedLockMode = rawLockMode
        ? rawLockMode
        : (hasExplicitSectionSplit || secTimingOpt !== 'no_section_timing' ? 'locked' : 'free');
      return {
        hasValidRule: true,
        ruleDisplayName: ruleObj.examDisplayName || ruleObj.examTitle || rawCat,
        timeLimit: parseInt(ruleObj.timeLimit) || 0,
        positiveMarks: (ruleObj.cbtCorrectMarks !== undefined && !isNaN(ruleObj.cbtCorrectMarks)) ? Number(ruleObj.cbtCorrectMarks) : 0,
        negativeMarks: (ruleObj.cbtWrongMarks !== undefined && !isNaN(ruleObj.cbtWrongMarks)) ? Number(ruleObj.cbtWrongMarks) : 0,
        unattemptedMarks: (ruleObj.cbtUnattemptedMarks !== undefined && !isNaN(ruleObj.cbtUnattemptedMarks)) ? Number(ruleObj.cbtUnattemptedMarks) : 0,
        totalMarks: (ruleObj.totalMarks !== undefined && !isNaN(ruleObj.totalMarks)) ? Number(ruleObj.totalMarks) : 0,
        passingMarks: (ruleObj.cbtPassingMarks !== undefined && !isNaN(ruleObj.cbtPassingMarks))
          ? Number(ruleObj.cbtPassingMarks)
          : ((ruleObj.passingMarks !== undefined && !isNaN(ruleObj.passingMarks)) ? Number(ruleObj.passingMarks) : 0),
        passingAccuracy: (ruleObj.passingAccuracy !== undefined && !isNaN(ruleObj.passingAccuracy)) ? Number(ruleObj.passingAccuracy) : 0,
        cbtSectionTimingOption: secTimingOpt,
        cbtTimerMode: effectiveTimerMode,
        cbtDefaultSectionTime: secTimingOpt === 'no_section_timing' ? 0 : (parseInt(ruleObj.cbtDefaultSectionTime) || 0),
        cbtSectionLockMode: resolvedLockMode,
        cbtNumSections: parsedNumSecs,
        cbtQuestionsPerSection: parsedQPerSec,
        cbtPerSectionTiming: secTimingOpt === 'no_section_timing' ? 0 : (parseInt(ruleObj.cbtPerSectionTiming) || parseInt(ruleObj.cbtDefaultSectionTime) || 0),
        cbtInterfaceMode: String(ruleObj.cbtInterfaceMode || 'ssc').toLowerCase().trim() === 'tcs' ? 'tcs' : 'ssc',
        cbtSectionGroups: parsedGroups
      };
    }

export function getCbtDurationFromEvaluationRules(examCategoryName, explicitEvalRuleKey = '') {
      return getCbtRuleConfigForCategory(examCategoryName, explicitEvalRuleKey).timeLimit;
    }

export function applyCbtSectionArrangementToQuestions(rawQuestions, ruleCfg) {
      const list = Array.isArray(rawQuestions) ? rawQuestions : [];
      const totalQs = Math.max(1, list.length || 1);
      const groups = Array.isArray(ruleCfg?.cbtSectionGroups) ? ruleCfg.cbtSectionGroups : [];
      const configuredQPerSec = parseInt(ruleCfg?.cbtQuestionsPerSection) || 0;
      const configuredMaxSecs = parseInt(ruleCfg?.cbtNumSections) || 0;
      const inferredSecsFromQ = configuredQPerSec > 0 ? Math.max(1, Math.ceil(totalQs / configuredQPerSec)) : 0;
      const maxSecs = configuredMaxSecs > 0
        ? configuredMaxSecs
        : (inferredSecsFromQ > 0 ? inferredSecsFromQ : Math.max(1, groups.length || 1));
      const qPerSec = configuredQPerSec > 0
        ? configuredQPerSec
        : (configuredMaxSecs > 1 ? Math.max(1, Math.ceil(totalQs / configuredMaxSecs)) : totalQs);
      const enforceRuleBuckets = (configuredQPerSec > 0 && totalQs > configuredQPerSec) || (configuredMaxSecs > 1 && totalQs > 1);
      const isNoSecTiming = ruleCfg?.cbtSectionTimingOption === 'no_section_timing' || ruleCfg?.cbtTimerMode === 'full';
      const defaultSecTime = isNoSecTiming ? 0 : (parseInt(ruleCfg?.cbtPerSectionTiming) || parseInt(ruleCfg?.cbtDefaultSectionTime) || 0);

      const cloned = list.map((q, idx) => {
        const autoSecIdx = Math.min(maxSecs - 1, Math.floor(idx / qPerSec));
        const grpCfg = groups[autoSecIdx] || null;
        const rawSec = String(q.section || '').trim();
        const isGenericSec = !rawSec || rawSec.toLowerCase() === 'general' || /^section\s*\d+(?:\s*\([^)]*\))?$/i.test(rawSec);
        const secStartNum = autoSecIdx * qPerSec + 1;
        const secEndNum = (autoSecIdx === maxSecs - 1) ? totalQs : Math.min(totalQs, (autoSecIdx + 1) * qPerSec);
        const bucketLabel = grpCfg?.displayName || grpCfg?.sec1 || `Section ${autoSecIdx + 1} (Q${secStartNum}–Q${secEndNum})`;
        const computedSecName = enforceRuleBuckets
          ? bucketLabel
          : ((isGenericSec && (configuredQPerSec > 0 || groups.length > 0))
              ? bucketLabel
              : (rawSec || `Section ${autoSecIdx + 1}`));
        const computedSecTime = isNoSecTiming ? 0 : ((grpCfg && parseInt(grpCfg.timeMinutes)) ? parseInt(grpCfg.timeMinutes) : defaultSecTime);
        const normQEn = q.qEn || q.question || `Question ${idx + 1}`;
        const normQHi = q.qHi || q.questionHi || normQEn;
        const normOptsEn = Array.isArray(q.optionsEn) ? q.optionsEn : (Array.isArray(q.options) ? q.options : ['Option A', 'Option B', 'Option C', 'Option D']);
        const normOptsHi = Array.isArray(q.optionsHi) ? q.optionsHi : normOptsEn;
        const normCorrectIdx = typeof q.correctIndex === 'number' ? q.correctIndex : (typeof q.answer === 'number' ? q.answer : 0);
        return {
          ...q,
          qEn: normQEn,
          qHi: normQHi,
          optionsEn: normOptsEn,
          optionsHi: normOptsHi,
          correctIndex: normCorrectIdx,
          originalSection: rawSec || computedSecName,
          section: computedSecName,
          _groupTimeMinutes: computedSecTime
        };
      });

      if (groups.length > 0) {
        const lastGrpIdx = groups.length - 1;
        cloned.forEach((q, idx) => {
          const qSecLower = String(q.originalSection || '').toLowerCase().trim();
          const qNum = idx + 1;
          for (let gIdx = 0; gIdx < groups.length; gIdx++) {
            const grp = groups[gIdx];
            const rStart = parseInt(grp.qRangeStart) || 0;
            const rawREnd = parseInt(grp.qRangeEnd) || 0;
            const isLastGroupUncapped = (gIdx === lastGrpIdx && rStart > 0 && rawREnd >= rStart && rawREnd < totalQs && !groups.some((other, oi) => oi !== gIdx && (parseInt(other.qRangeStart) || 0) > rawREnd));
            const rEnd = isLastGroupUncapped ? totalQs : rawREnd;
            const s1 = String(grp.sec1 || '').toLowerCase().trim();
            const s2 = String(grp.sec2 || '').toLowerCase().trim();
            const disp = String(grp.displayName || (grp.sec1 && grp.sec2 ? `${grp.sec1} + ${grp.sec2}` : (grp.sec1 || grp.sec2 || 'Combined Section'))).trim();

            const matchesByName = (s1 && (qSecLower === s1 || qSecLower.includes(s1) || s1.includes(qSecLower))) ||
                                  (s2 && (qSecLower === s2 || qSecLower.includes(s2) || s2.includes(qSecLower)));
            const matchesByRange = (!s2 && rStart > 0 && rEnd >= rStart && qNum >= rStart && qNum <= rEnd);

            if (matchesByName || matchesByRange) {
              q.section = disp;
              q._groupTimeMinutes = isNoSecTiming ? 0 : (parseInt(grp.timeMinutes) || defaultSecTime);
              break;
            }
          }
        });
      }

      // Normalize any explicit "(Qstart–Qend)" label inside section titles to match the true question indices in that section
      const secMinMax = new Map();
      cloned.forEach((q, idx) => {
        const key = String(q.section || 'General').trim() || 'General';
        const qNum = idx + 1;
        const prev = secMinMax.get(key);
        if (!prev) secMinMax.set(key, { min: qNum, max: qNum });
        else {
          if (qNum < prev.min) prev.min = qNum;
          if (qNum > prev.max) prev.max = qNum;
        }
      });
      cloned.forEach((q) => {
        const secTitle = String(q.section || '').trim();
        const bounds = secMinMax.get(secTitle);
        if (bounds && /\(Q\s*\d+\s*[–-]\s*Q?\s*\d+\)/i.test(secTitle)) {
          q.section = secTitle.replace(/\(Q\s*\d+\s*[–-]\s*Q?\s*\d+\)/i, `(Q${bounds.min}–Q${bounds.max})`);
        }
      });

      return cloned;
    }

export function getCbtResolvedTimerAndSectionsMeta(testObj) {
      const t = testObj || {};
      const qs = Array.isArray(t.questions) ? t.questions : [];
      const secOrder = [];
      const secMap = new Map();
      const defaultPerSec = Number(t.cbtPerSectionTiming || t.cbtDefaultSectionTime || 0) || 0;
      const isSectional = t.cbtTimerMode === 'sectional';

      qs.forEach((q, idx) => {
        const name = String(q?.section || 'General').trim() || 'General';
        const qNum = idx + 1;
        if (!secMap.has(name)) {
          secMap.set(name, {
            name,
            count: 0,
            startQ: qNum,
            endQ: qNum,
            timeMinutes: isSectional ? (Number(q?._groupTimeMinutes) > 0 ? Number(q._groupTimeMinutes) : defaultPerSec) : 0
          });
          secOrder.push(name);
        }
        const entry = secMap.get(name);
        entry.count++;
        entry.endQ = qNum;
        if (isSectional && !(entry.timeMinutes > 0) && Number(q?._groupTimeMinutes) > 0) {
          entry.timeMinutes = Number(q._groupTimeMinutes);
        }
      });

      const sections = secOrder.map((name) => secMap.get(name));
      const sumSectionMins = isSectional ? sections.reduce((acc, s) => acc + (Number(s.timeMinutes) || 0), 0) : 0;
      const rawRuleMins = Number(t.durationMinutes || getCbtDurationFromEvaluationRules(t.examCategory, t.cbtEvalRuleKey) || 0) || 0;
      const totalMinutes = (isSectional && sumSectionMins > 0) ? sumSectionMins : rawRuleMins;

      if (!isSectional && sections.length > 0 && totalMinutes > 0) {
        const totalQsSafe = Math.max(1, qs.length);
        sections.forEach((s) => {
          if (!(s.timeMinutes > 0)) {
            s.timeMinutes = Math.max(1, Math.round((s.count / totalQsSafe) * totalMinutes));
          }
        });
      }

      const uniqueTimes = [...new Set(sections.map(s => Number(s.timeMinutes) || 0).filter(v => v > 0))];
      let cardTimerLabel = '';
      if (isSectional) {
        if (sections.length > 0 && uniqueTimes.length === 1 && totalMinutes > 0) {
          cardTimerLabel = `${totalMinutes} Mins (${sections.length}×${uniqueTimes[0]}m)`;
        } else if (totalMinutes > 0) {
          const perPart = sections.map(s => `${Number(s.timeMinutes) || 0}m`).filter(Boolean);
          cardTimerLabel = perPart.length > 1 && perPart.length <= 4
            ? `${totalMinutes} Mins (${perPart.join('+')})`
            : `${totalMinutes} Mins (Sectional)`;
        } else if (defaultPerSec > 0) {
          cardTimerLabel = `${defaultPerSec}m / Sec`;
        } else {
          cardTimerLabel = 'Sectional Timer';
        }
      } else {
        cardTimerLabel = totalMinutes > 0 ? `${totalMinutes} Mins` : 'Timer Not Set';
      }

      return {
        isSectional,
        totalMinutes,
        sections,
        cardTimerLabel
      };
    }

export function getAllAvailableCbtTests(opts = {}) {
      const options = (opts && typeof opts === 'object') ? opts : {};
      const includeAdminPool = Boolean(options.includeAdminPool);
      const includeUnpublished = Boolean(options.includeUnpublished);
      const allowMaterialIdLow = String(options.allowMaterialId || '').replace(/^custom_cbt_/, '').trim().toLowerCase();
      const customTests = [];
      if (Array.isArray(window.__customRuntimeCbtTests) && window.__customRuntimeCbtTests.length > 0) {
        window.__customRuntimeCbtTests.forEach(rt => {
          if (rt && Array.isArray(rt.questions) && rt.questions.length > 0) {
            customTests.push(rt);
          }
        });
      }

      // Combine materialsData, globalData.materials, and optionally adminData.materials (deduped, case-insensitive)
      const rawPool = [];
      const seenMatIds = new Set();
      const pushPool = (arr) => {
        if (!Array.isArray(arr)) return;
        for (let i = 0; i < arr.length; i++) {
          const m = arr[i];
          if (!m || !isMaterialTypeMatch(m.Type || m.type, 'cbttest')) continue;
          const mid = String(m.ID || m.id || '').trim();
          const midLow = mid.toLowerCase();
          const isExplicitlyAllowed = Boolean(allowMaterialIdLow && midLow === allowMaterialIdLow);
          if (!includeUnpublished && !isExplicitlyAllowed && !isMaterialPublishedAndVisible(m)) continue;
          if (midLow) {
            if (seenMatIds.has(midLow)) continue;
            seenMatIds.add(midLow);
          }
          rawPool.push(m);
        }
      };
      if (includeAdminPool && portalState.adminData && Array.isArray(portalState.adminData.materials)) {
        pushPool(portalState.adminData.materials);
      }
      pushPool(portalState.materialsData);
      pushPool(portalState.globalData && portalState.globalData.materials);

      const adminCbts = sortMaterialsLatestFirst(rawPool);
      adminCbts.forEach(item => {
        try {
          const payloadCandidates = [
            item.ContentOrUrl,
            item.Content,
            item.Questions,
            item.questions,
            item.Details,
            item.Description,
            item.FileUrl,
            item.Url,
            item.JsonUrl
          ];
          let parsed = { questions: [], remoteUrl: null };
          for (let c = 0; c < payloadCandidates.length; c++) {
            const cand = payloadCandidates[c];
            if (!cand) continue;
            const res = parseCbtQuestionsPayload(cand);
            if ((Array.isArray(res.questions) && res.questions.length > 0) || res.remoteUrl) {
              parsed = res;
              break;
            }
          }
          const hasQuestions = Array.isArray(parsed.questions) && parsed.questions.length > 0;
          const hasRemoteUrl = Boolean(parsed.remoteUrl);
          const rawSub = String(item.Subtab || '').trim();
          const catName = (rawSub && rawSub !== '-') ? rawSub : 'Custom CBT';
          const boundRuleKey = item.CbtEvalRuleKey || item.cbtEvalRuleKey || (String(item.Category || '').toLowerCase().startsWith('cbttest') ? item.Category : '');
          const rCfg = getCbtRuleConfigForCategory(catName, boundRuleKey);
          const arrangedQuestions = hasQuestions ? applyCbtSectionArrangementToQuestions(parsed.questions, rCfg) : [];
          customTests.push({
            id: `custom_cbt_${item.ID || item.id || customTests.length + 1}`,
            ID: item.ID || item.id || `cbt_${customTests.length + 1}`,
            Type: 'cbttest',
            title: item.Title || item.Name || 'CBT Mock Test',
            Title: item.Title || item.Name || 'CBT Mock Test',
            examCategory: catName,
            Subtab: catName,
            AccessLevel: item.AccessLevel || item.accessLevel || 'public',
            TargetBatch: item.TargetBatch || item.targetBatch || item.Batch || '',
            Batch: item.Batch || item.TargetBatch || '',
            Locked: Boolean(item.Locked || item.locked),
            QuestionsCount: Number(item.QuestionsCount || item.questionsCount || 0) || (arrangedQuestions.length || 0),
            ThumbnailUrl: item.ThumbnailUrl || item.LogoUrl || '',
            LogoUrl: item.LogoUrl || item.ThumbnailUrl || '',
            cbtEvalRuleKey: boundRuleKey,
            hasValidRule: Boolean(rCfg.hasValidRule),
            ruleDisplayName: rCfg.ruleDisplayName,
            durationMinutes: rCfg.timeLimit,
            positiveMarks: rCfg.positiveMarks,
            negativeMarks: rCfg.negativeMarks,
            unattemptedMarks: rCfg.unattemptedMarks,
            passingMarks: rCfg.passingMarks,
            cbtTimerMode: rCfg.cbtTimerMode,
            cbtDefaultSectionTime: rCfg.cbtDefaultSectionTime,
            cbtSectionLockMode: rCfg.cbtSectionLockMode,
            cbtNumSections: rCfg.cbtNumSections,
            cbtQuestionsPerSection: rCfg.cbtQuestionsPerSection,
            cbtPerSectionTiming: rCfg.cbtPerSectionTiming,
            cbtInterfaceMode: rCfg.cbtInterfaceMode || 'ssc',
            cbtSectionGroups: rCfg.cbtSectionGroups,
            scheduledStartTime: item.ScheduledStartTime || item.scheduledStartTime || '',
            scheduledEndTime: item.ScheduledEndTime || item.scheduledEndTime || '',
            remoteQuestionsUrl: parsed.remoteUrl || '',
            hasEmptyQuestions: !hasQuestions && !hasRemoteUrl,
            questions: arrangedQuestions
          });
        } catch (e) {}
      });

      return customTests;
    }

export function filterCbtCatalogByCategory(cat, btn) {
      activeCbtCategoryFilter = cat || 'ALL';
      if (portalState.currentSubtabFilter) {
        portalState.currentSubtabFilter.cbttest = activeCbtCategoryFilter;
      }
      if (btn && btn.parentElement) {
        btn.parentElement.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      }
      renderCbtTestCatalog();
    }

export function renderCbtTestCatalog() {
      const catSec = document.getElementById('cbt-catalog-container') || document.getElementById('cbt-catalog-section');
      const examSec = document.getElementById('cbt-active-interface') || document.getElementById('cbt-exam-interface');
      if (!window.isCbtExamActive) {
        if (catSec && catSec.style.display === 'none') catSec.style.display = 'block';
        if (examSec && examSec.style.display !== 'none') examSec.style.display = 'none';
      }

      const container = document.getElementById('cbttest-grid') || document.getElementById('cbt-test-list');
      if (!container) return;
      if (container.style.display === 'none') container.style.display = 'grid';

      // Proactively hydrate CBT evaluation rules from local cache synchronously, then refresh in background if missing
      if (!_hasAnyCbtRuleInState()) {
        _hydrateCbtRulesFromLocalCache();
      }
      if (!_hasAnyCbtRuleInState() && !window._rpCbtRulesInitialFetchDone) {
        ensureCbtEvaluationRulesLoaded(false).then(() => {
          if (!window.isCbtExamActive) renderCbtTestCatalog();
        });
      }

      const allTests = getAllAvailableCbtTests();
      const subtabBar = document.getElementById('cbttest-subtabs');

      // Merge admin-created CBT subtabs from subtabsData + categories found on CBT tests
      const categories = [];
      const seenCatLower = new Set();
      const addCategory = (rawName) => {
        const clean = String(rawName || '').trim();
        if (!clean || clean === '-' || clean.toUpperCase() === 'ALL') return;
        const low = clean.toLowerCase();
        if (seenCatLower.has(low)) return;
        seenCatLower.add(low);
        categories.push(clean);
      };

      const subtabPool = [
        ...(Array.isArray(portalState.subtabsData) ? portalState.subtabsData : []),
        ...(Array.isArray(portalState.globalData && portalState.globalData.subtabs) ? portalState.globalData.subtabs : [])
      ];
      subtabPool.forEach(s => {
        if (s && isMaterialTypeMatch(s.Type || s.type, 'cbttest')) {
          addCategory(s.SubtabName || s.name || s.Subtab);
        }
      });
      allTests.forEach(t => addCategory(t.examCategory));

      if (activeCbtCategoryFilter !== 'ALL' && categories.length > 0 && !seenCatLower.has(String(activeCbtCategoryFilter).toLowerCase().trim())) {
        activeCbtCategoryFilter = 'ALL';
      }

      if (subtabBar) {
        subtabBar.style.display = 'flex';
        const activeLow = String(activeCbtCategoryFilter || 'ALL').toLowerCase().trim();
        subtabBar.innerHTML = `<button type="button" class="subtab-btn ${activeCbtCategoryFilter === 'ALL' ? 'active' : ''}" onclick="filterCbtCatalogByCategory('ALL', this)">All CBT Exams (${allTests.length})</button>` +
          categories.map(cat => {
            const safeJs = cat.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const catLow = cat.toLowerCase().trim();
            const isActive = activeLow === catLow;
            const catCount = allTests.filter(t => String(t.examCategory || '').toLowerCase().trim() === catLow).length;
            return `<button type="button" class="subtab-btn ${isActive ? 'active' : ''}" onclick="filterCbtCatalogByCategory('${safeJs}', this)">${escapeHtml(cat)} (${catCount})</button>`;
          }).join('');
      }

      const searchEl = document.getElementById('cbttest-search-input');
      const query = searchEl ? searchEl.value.toLowerCase().trim() : '';

      let tests = allTests;
      if (activeCbtCategoryFilter !== 'ALL' && !query) {
        const filterLow = String(activeCbtCategoryFilter).toLowerCase().trim();
        tests = tests.filter(t => String(t.examCategory || '').toLowerCase().trim() === filterLow);
      }
      if (query) {
        tests = tests.filter(t =>
          String(t.title || '').toLowerCase().includes(query) ||
          String(t.examCategory || '').toLowerCase().includes(query)
        );
      }

      tests = applyCatalogEnrollmentFilter('cbttest', tests, (t) => {
        const acc = String(t.AccessLevel || t.accessLevel || 'public').toLowerCase();
        return getEnrollmentFilterBucket(acc, checkMaterialAccessPermissions(acc, t));
      });
      if (typeof window.applyCatalogExtraFiltersAndSort === 'function') {
        tests = window.applyCatalogExtraFiltersAndSort('cbttest', tests, {
          sortSelectId: 'cbttest-sort-select',
          getLengthFn: (t) => Number(t.totalQuestions || (Array.isArray(t.questions) ? t.questions.length : 0)) || 0
        });
      }

      if (tests.length === 0) {
        container.classList.remove('rp-single-card-grid');
        container.innerHTML = '';
        const isCbtLoading = (typeof window.isMaterialTypeLoading === 'function')
          ? window.isMaterialTypeLoading('cbttest', { itemCount: 0, hasActiveFilter: Boolean(query || activeCbtCategoryFilter !== 'ALL') })
          : Boolean(window.isPortalDataLoading);
        if (isCbtLoading) {
          container.appendChild(createInlineDataLoadStatusEl(true));
        } else {
          const cbtOffline = (typeof navigator !== 'undefined' && navigator.onLine === false) || Boolean(window._rpMaterialsLoadFailed);
          const hasAnyCbt = Array.isArray(allTests) && allTests.length > 0;
          if (cbtOffline && !hasAnyCbt && typeof window.renderCatalogRetryState === 'function') {
            container.innerHTML = window.renderCatalogRetryState('cbttest');
          } else {
            container.innerHTML = renderCatalogEmptyState('cbttest', 'No matching CBT mock exams found', 'Try adjusting your search, category, or access filter.');
          }
        }
        return;
      }

      container.classList.toggle('rp-single-card-grid', tests.length === 1);

      // 👉 REQUIREMENT #5, #7 & #9: Progressive Card-by-Card Rendering for CBT Exam Catalog with Thumbnail Banner, Marking, Passing Marks, Timer Mode, Scheduled Window, and Combined Sections
      streamRenderCardsToContainer(container, tests, (t) => {
        const timerMeta = getCbtResolvedTimerAndSectionsMeta(t);
        const hasRule = Boolean(t.hasValidRule);
        const isSyncingRules = !hasRule && Boolean(_cbtRulesFetchInFlight || !window._rpCbtRulesInitialFetchDone);
        const timerBadge = isSyncingRules
          ? '⏳ Syncing CBT Rule…'
          : (!hasRule
            ? '⏱️ Rule Not Configured'
            : `⏱️ ${timerMeta.cardTimerLabel}`);
        const uniqueSections = timerMeta.sections.map(s => s.name);
        const nowMs = Date.now();
        const startMs = t.scheduledStartTime ? new Date(t.scheduledStartTime).getTime() : 0;
        const endMs = t.scheduledEndTime ? new Date(t.scheduledEndTime).getTime() : 0;
        const isLockedWindow = startMs > nowMs;
        const isWindowClosed = endMs > 0 && nowMs > endMs;
        const windowBanner = (startMs > 0 || endMs > 0)
          ? `<div style="font-size:11px; font-weight:800; padding:5px 9px; border-radius:6px; background:${isLockedWindow ? 'rgba(245,158,11,0.12)' : (isWindowClosed ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)')}; color:${isLockedWindow ? '#d97706' : (isWindowClosed ? '#059669' : '#dc2626')}; margin-top:6px;">
               <i class="fa-solid fa-calendar-clock"></i> ${isLockedWindow ? '🔒 Scheduled Window Unlocks: ' + new Date(startMs).toLocaleString() : (isWindowClosed ? '🏆 Window Closed — Unified All-India Rank List Published' : '🔴 LIVE ALL-INDIA / BATCH WINDOW OPEN NOW')}
             </div>`
          : '';
        const resolvedThumb = (typeof getThumbnailUrl === 'function')
          ? getThumbnailUrl(Object.assign({ Type: 'cbttest', Title: t.title, Subtab: t.examCategory }, t))
          : (t.ThumbnailUrl || t.LogoUrl || DEFAULT_LOGO_URL);
        const cbtPerms = checkMaterialAccessPermissions(t.AccessLevel || t.accessLevel || 'public', t);
        const safeCbtTitleHtml = escapeHtml(t.title || 'CBT Exam');
        const safeCbtCatHtml = escapeHtml(t.examCategory || 'General');
        const safeCbtBatchHtml = escapeHtml(cbtPerms.targetBatch || '');
        const safeCbtRoleHtml = escapeHtml(cbtPerms.requiredRoleLabel || '');
        const safeCbtRoleJs = String(cbtPerms.requiredRoleLabel || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const qCountKnown = (t.questions && t.questions.length > 0) ? t.questions.length : (Number(t.QuestionsCount || t.questionsCount || 0) || 0);
        const mcqBadgeStr = qCountKnown > 0 ? `${qCountKnown} MCQs` : (t.remoteQuestionsUrl ? 'Cloud JSON' : (t.Locked ? 'Protected MCQs' : '0 MCQs'));
        const mcqMetaStr = qCountKnown > 0 ? `${qCountKnown} Qs${uniqueSections.length > 0 ? ` (${uniqueSections.length} Sec)` : ''}` : (t.remoteQuestionsUrl ? 'Loads on Start' : (t.Locked ? 'Protected Exam' : 'Check Questions JSON'));
        const cbtAccRaw = String(t.AccessLevel || t.accessLevel || 'public').toLowerCase().trim();
        const cbtEnrollLabel = (cbtAccRaw === 'public' || cbtAccRaw === 'free')
          ? 'Free'
          : ((cbtAccRaw === 'admin' || cbtAccRaw === 'superadmin')
              ? 'Faculty Only'
              : (cbtPerms.canView ? 'Enrolled' : 'Not Enrolled'));
        const cbtEnrollClass = cbtEnrollLabel === 'Free' ? 'is-free' : (cbtEnrollLabel === 'Enrolled' ? 'is-enrolled' : (cbtEnrollLabel === 'Faculty Only' ? 'is-faculty' : 'is-not-enrolled'));
        const cbtEnrollIcon = cbtEnrollLabel === 'Free' ? 'fa-circle-check' : (cbtEnrollLabel === 'Enrolled' ? 'fa-user-check' : 'fa-lock');
        return `
        <div class="card rp-cbt-catalog-card" style="display: flex; flex-direction: column; justify-content: space-between; gap: 8px; padding: 12px 13px; border-top: 3px solid #0284c7;">
          <div style="display: flex; flex-direction: column; gap: 6px; min-width: 0;">
            <div class="rp-thumb-frame" style="${cbtPerms.canView ? '' : 'cursor:pointer; position:relative;'} margin-bottom: 2px;" ${cbtPerms.canView ? '' : `onclick="showToast('Access Denied: Restricted to ${safeCbtRoleJs}')"`}>
              <img src="${escapeHtml(rpSanitizeUrl(resolvedThumb) || DEFAULT_LOGO_URL)}" class="card-thumb" style="${cbtPerms.canView ? '' : 'filter:blur(6px); opacity:0.65;'}" alt="${safeCbtTitleHtml}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_LOGO_URL}';">
              ${cbtPerms.canView ? '' : `<div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:4px; background:rgba(15,23,42,0.42);"><span style="color:#fff; font-weight:700; font-size:10px; line-height:1.2; text-align:center; max-width:100%; background:rgba(220,38,38,0.92); padding:3px 7px; border-radius:6px;"><i class="fa-solid fa-lock"></i> ${safeCbtRoleHtml}</span></div>`}
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 4px;">
              <span style="background: rgba(14,165,233,0.12); color: #0369a1; border: 1px solid rgba(14,165,233,0.28); padding: 2px 7px; border-radius: 999px; font-size: 9.5px; font-weight: 800; max-width: 100%; overflow-wrap: break-word;">
                🖥️ ${safeCbtCatHtml}
              </span>
              <span class="rp-enroll-badge ${cbtEnrollClass}"><i class="fa-solid ${cbtEnrollIcon}"></i> ${escapeHtml(cbtEnrollLabel)}</span>
              <span style="background: rgba(15,23,42,0.08); color: var(--secondary); padding: 2px 7px; border-radius: 6px; font-size: 9.5px; font-weight: 800;">
                ${escapeHtml(mcqBadgeStr)}
              </span>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 4px;">
              ${cbtPerms.targetBatch ? `<span style="background: rgba(2,132,199,0.12); color: #0284c7; padding: 2px 7px; border-radius: 10px; font-size: 10px; font-weight: 800;">${safeCbtBatchHtml}</span>` : ''}
              <span style="font-size: 10.5px; color: ${hasRule ? '#16a34a' : (isSyncingRules ? '#0284c7' : '#dc2626')}; font-weight: 800;">
                ${hasRule ? `+${escapeHtml(t.positiveMarks)} / -${escapeHtml(t.negativeMarks)} • Pass: ${escapeHtml(t.passingMarks)}` : (isSyncingRules ? '⏳ Fetching CBT Rule…' : '⚠️ No CBT Evaluation Rule')}
              </span>
            </div>
            <h4 class="rp-mat-card-title" style="margin: 0; font-size: 13.5px; line-height: 1.35; font-weight: 800; color: var(--secondary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${safeCbtTitleHtml}</h4>
            <div style="display: flex; gap: 6px 10px; font-size: 11px; color: var(--text-muted); font-weight: 600; flex-wrap: wrap; align-items: center;">
              <span><i class="fa-solid fa-list-ol"></i> ${escapeHtml(mcqMetaStr)}</span>
              <span style="color: var(--primary); font-weight: 800;">${escapeHtml(timerBadge)}</span>
              <span><i class="fa-solid fa-language"></i> EN ⇄ HI</span>
            </div>
            ${(() => { const att = getAttemptSummaryForItem(t); return att ? `<div style="margin-top:2px;">${att.html}</div>` : ''; })()}
            ${windowBanner}
          </div>
          ${cbtPerms.canView
            ? (() => {
                const isCbtHydrating = Boolean(window.isPortalDataLoading) && !Boolean(t.Locked) && (!Array.isArray(t.questions) || t.questions.length === 0) && !t.remoteQuestionsUrl;
                return `<button class="btn btn-primary btn-sm" ${isCbtHydrating ? 'data-rp-syncing="1"' : ''} style="width: 100%; font-size: 12px; padding: 8px 12px; margin-top: 4px; font-weight: 800;" onclick="startCbtMockTest('${escapeHtml(String(t.id || ''))}')">
                  ${isCbtHydrating ? '<i class="fa-solid fa-spinner fa-spin"></i> Syncing…' : '<i class="fa-solid fa-desktop"></i> Start CBT Exam'}
                </button>`;
              })()
            : (cbtEnrollLabel === 'Faculty Only'
                ? `<button class="btn btn-secondary btn-sm" style="width: 100%; font-size: 12px; padding: 8px 12px; margin-top: 4px; background: var(--border); color: var(--text-muted);" onclick="showToast('Access Denied: Restricted to ${safeCbtRoleJs}')">
                    <i class="fa-solid fa-lock"></i> Faculty Only
                  </button>`
                : `<div style="margin-top:4px;">${getBatchEnrollPreviewHint(cbtPerms.targetBatch, cbtPerms.requiredRoleLabel)}<button type="button" class="btn btn-primary btn-sm" style="width: 100%; font-size: 12px; padding: 8px 12px; font-weight: 800;" onclick="openEnrollForBatch('${escapeJsSingleQuoteArg(cbtPerms.targetBatch || '')}', '${safeCbtRoleJs}')">
                    <i class="fa-solid fa-graduation-cap"></i> Enroll
                  </button></div>`)}
        </div>
      `;
      });
    }

export let cbtQuestionConfidenceMap = {};

export let cbtQuestionTimeSpentSecMap = {};

portalState.cbtCurrentQuestionEnteredAtMs = 0;

window.cbtPerQuestionLangOverride = {};

export function syncGlobalCbtWindowState() {
      if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
      window.activeCbtTest = portalState.activeCbtTest;
      window.activeCbtQIndex = activeCbtQIndex;
      window.activeCbtLang = activeCbtLang;
      window.activeCbtSectionName = activeCbtSectionName;
      window.cbtSectionTimersMap = cbtSectionTimersMap;
      window.cbtUserResponses = cbtUserResponses;
      window.cbtQuestionStatus = cbtQuestionStatus;
      window.cbtQuestionConfidenceMap = cbtQuestionConfidenceMap;
      window.cbtQuestionTimeSpentSecMap = cbtQuestionTimeSpentSecMap;
      window.cbtState = {
        activeTest: portalState.activeCbtTest,
        currentIndex: activeCbtQIndex,
        responses: cbtUserResponses,
        questionStatus: cbtQuestionStatus,
        guessTags: cbtQuestionConfidenceMap,
        timeSpentPerQ: cbtQuestionTimeSpentSecMap,
        timeLeftSec: cbtSecondsLeft,
        timerMode: portalState.activeCbtTest?.cbtTimerMode || 'full',
        activeSectionName: activeCbtSectionName,
        sectionTimers: cbtSectionTimersMap,
        submittedSections: Array.from(window.cbtSubmittedSectionsSet)
      };
    }

window.toggleCbtFullScreen = function() {
      if (typeof window.togglePortalFullscreen === 'function') {
        window.togglePortalFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (document.documentElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    };

window.applyCbtCrashRecoveryDraft = function(savedResponses, savedIdx, savedTimeSec = 0, extraDraftMeta = null) {
      if (!portalState.activeCbtTest || !Array.isArray(portalState.activeCbtTest.questions)) return false;
      const totalQ = portalState.activeCbtTest.questions.length;
      const meta = (extraDraftMeta && typeof extraDraftMeta === 'object') ? extraDraftMeta : {};
      if (savedResponses && typeof savedResponses === 'object') {
        Object.keys(savedResponses).forEach((k) => {
          const qi = Number(k);
          const ansVal = savedResponses[k];
          if (Number.isInteger(qi) && qi >= 0 && qi < totalQ && ansVal !== undefined && ansVal !== null && ansVal !== '') {
            cbtUserResponses[qi] = ansVal;
            cbtQuestionStatus[qi] = 'answered';
          }
        });
      }
      if (meta.questionStatus && typeof meta.questionStatus === 'object') {
        Object.keys(meta.questionStatus).forEach((k) => {
          const qi = Number(k);
          const stVal = String(meta.questionStatus[k] || '').trim();
          if (Number.isInteger(qi) && qi >= 0 && qi < totalQ && ['not_visited', 'not_answered', 'answered', 'review', 'answered_review'].includes(stVal)) {
            cbtQuestionStatus[qi] = stVal;
          }
        });
      }
      if (Array.isArray(meta.submittedSections)) {
        if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
        meta.submittedSections.forEach((secName) => {
          const clean = String(secName || '').trim().toLowerCase();
          if (clean) window.cbtSubmittedSectionsSet.add(clean);
        });
      }
      if (meta.sectionTimers && typeof meta.sectionTimers === 'object') {
        Object.keys(meta.sectionTimers).forEach((secKey) => {
          const v = Number(meta.sectionTimers[secKey]);
          if (Number.isFinite(v) && v >= 0 && Object.prototype.hasOwnProperty.call(cbtSectionTimersMap, secKey)) {
            cbtSectionTimersMap[secKey] = Math.min(cbtSectionTimersMap[secKey], Math.floor(v));
          }
        });
      }
      if (typeof savedIdx === 'number' && Number.isFinite(savedIdx) && savedIdx >= 0 && savedIdx < totalQ) {
        const candidateIdx = Math.floor(savedIdx);
        const sections = getCbtOrderedSections(portalState.activeCbtTest);
        const candSecRaw = String(portalState.activeCbtTest.questions[candidateIdx]?.section || meta.activeSectionName || sections[0] || 'General').trim() || 'General';
        const candSecLower = candSecRaw.toLowerCase();
        if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
        if (!window.cbtSubmittedSectionsSet.has(candSecLower)) {
          activeCbtQIndex = candidateIdx;
          activeCbtSectionName = candSecRaw;
        } else {
          const openSec = sections.find((s) => !window.cbtSubmittedSectionsSet.has(s.toLowerCase()));
          if (openSec) {
            const firstOpenIdx = portalState.activeCbtTest.questions.findIndex((q) => (String(q?.section || 'General').trim() || 'General').toLowerCase() === openSec.toLowerCase());
            activeCbtSectionName = openSec;
            activeCbtQIndex = firstOpenIdx >= 0 ? firstOpenIdx : candidateIdx;
          } else {
            activeCbtQIndex = candidateIdx;
          }
        }
      }
      if (portalState.activeCbtTest.cbtTimerMode === 'sectional') {
        const curSec = portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General';
        if (typeof cbtSectionTimersMap[curSec] === 'number' && Number.isFinite(cbtSectionTimersMap[curSec])) {
          if (typeof savedTimeSec === 'number' && Number.isFinite(savedTimeSec) && savedTimeSec > 0 && !meta.sectionTimers) {
            cbtSectionTimersMap[curSec] = Math.min(cbtSectionTimersMap[curSec], Math.floor(savedTimeSec));
          }
          cbtSecondsLeft = cbtSectionTimersMap[curSec];
        }
      } else if (typeof savedTimeSec === 'number' && Number.isFinite(savedTimeSec) && savedTimeSec > 10 && typeof cbtSecondsLeft === 'number') {
        cbtSecondsLeft = Math.min(cbtSecondsLeft, Math.floor(savedTimeSec));
      }
      const timerEl = document.getElementById('cbt-timer-display');
      if (timerEl) {
        const safeSecs = Math.max(0, Math.floor(Number(cbtSecondsLeft) || 0));
        if (portalState.activeCbtTest.cbtTimerMode === 'sectional') {
          timerEl.innerText = `Sec: ${String(Math.floor(safeSecs / 60)).padStart(2, '0')}:${String(safeSecs % 60).padStart(2, '0')}`;
        } else {
          const h = Math.floor(safeSecs / 3600);
          const m = Math.floor((safeSecs % 3600) / 60);
          const s = safeSecs % 60;
          timerEl.innerText = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
      }
      syncGlobalCbtWindowState();
      if (typeof renderCbtSectionsBar === 'function') renderCbtSectionsBar();
      if (typeof renderCbtQuestion === 'function') renderCbtQuestion();
      if (typeof window.renderCbtPalette === 'function') window.renderCbtPalette();
      return true;
    };

export function toggleSingleCbtQuestionLanguage() {
      if (!portalState.activeCbtTest) return;
      if (!window.cbtPerQuestionLangOverride) window.cbtPerQuestionLangOverride = {};
      const curOverride = window.cbtPerQuestionLangOverride[activeCbtQIndex] || activeCbtLang || 'EN';
      const nextLang = nextCbtLanguageMode(curOverride);
      window.cbtPerQuestionLangOverride[activeCbtQIndex] = nextLang;
      renderCbtQuestion();
      const modeDesc = nextLang === 'BOTH' ? 'Bilingual (EN + हिंदी)' : (nextLang === 'HI' ? 'Hindi (हिंदी)' : 'English');
      showToast(`🌐 Instant Language Switcher: Question #${activeCbtQIndex + 1} switched to ${modeDesc}`);
    }


export function recordCurrentCbtQuestionTimeElapsed() {
      if (!window.isCbtExamActive || !portalState.activeCbtTest) return;
      const now = Date.now();
      if (portalState.cbtCurrentQuestionEnteredAtMs > 0) {
        const deltaSec = Math.max(0, Math.round((now - portalState.cbtCurrentQuestionEnteredAtMs) / 1000));
        cbtQuestionTimeSpentSecMap[activeCbtQIndex] = (cbtQuestionTimeSpentSecMap[activeCbtQIndex] || 0) + deltaSec;
      }
      portalState.cbtCurrentQuestionEnteredAtMs = now;
      syncGlobalCbtWindowState();
    }

export function setCbtQuestionConfidence(confType = 'sure') {
      if (!portalState.activeCbtTest) return;
      const current = cbtQuestionConfidenceMap[activeCbtQIndex];
      if (current === confType) {
        delete cbtQuestionConfidenceMap[activeCbtQIndex];
      } else {
        cbtQuestionConfidenceMap[activeCbtQIndex] = confType;
      }
      syncGlobalCbtWindowState();
      updateCbtConfidenceButtonsUI();
      const label = cbtQuestionConfidenceMap[activeCbtQIndex] === 'sure'
        ? '✅ Tagged as 100% Sure Shot'
        : (cbtQuestionConfidenceMap[activeCbtQIndex] === 'guess' ? '🤔 Tagged as 50-50 Guess / Eliminated' : 'Cleared confidence tag');
      showToast(label);
    }

export function updateCbtConfidenceButtonsUI() {
      const sureBtn = document.getElementById('cbt-conf-btn-sure');
      const guessBtn = document.getElementById('cbt-conf-btn-guess');
      const activeTag = cbtQuestionConfidenceMap[activeCbtQIndex] || '';
      if (sureBtn) {
        const isSure = activeTag === 'sure';
        sureBtn.style.background = isSure ? '#10b981' : '';
        sureBtn.style.color = isSure ? '#fff' : '';
        sureBtn.style.borderColor = isSure ? '#059669' : '';
      }
      if (guessBtn) {
        const isGuess = activeTag === 'guess';
        guessBtn.style.background = isGuess ? '#f59e0b' : '';
        guessBtn.style.color = isGuess ? '#fff' : '';
        guessBtn.style.borderColor = isGuess ? '#d97706' : '';
      }
      // Also update Bookmark button state for current question
      if (portalState.activeCbtTest && portalState.activeCbtTest.questions && portalState.activeCbtTest.questions[activeCbtQIndex] && typeof window.getCbtBookmarkedMcqs === 'function') {
        const qObj = portalState.activeCbtTest.questions[activeCbtQIndex];
        const qText = String(qObj.qEn || qObj.q || qObj.question || '').trim();
        const isSaved = window.getCbtBookmarkedMcqs().some(item => item.q === qText);
        const iconEl = document.getElementById('cbt-bookmark-question-icon');
        const txtEl = document.getElementById('cbt-bookmark-question-btn-text');
        if (iconEl) iconEl.className = isSaved ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
        if (txtEl) txtEl.textContent = isSaved ? 'Bookmarked ✓' : 'Bookmark MCQ';
      }
    }

function _openCbtSscInstructionsModal(found, testId, overrideLiveMinutes) {
      let overlay = document.getElementById('rp-cbt-ssc-instructions-overlay');
      if (overlay) overlay.remove();

      const totalQ = Array.isArray(found.questions) ? found.questions.length : 0;
      const timerMeta = getCbtResolvedTimerAndSectionsMeta(found);
      const mins = Number(timerMeta.totalMinutes || found.durationMinutes || 0);
      const posMarks = (found.positiveMarks !== undefined && found.positiveMarks !== null) ? found.positiveMarks : null;
      const negMarks = (found.negativeMarks !== undefined && found.negativeMarks !== null) ? found.negativeMarks : null;
      const marksLabel = (posMarks !== null && negMarks !== null) ? `+${posMarks}/-${negMarks}` : 'Rule Not Set';
      const durationLabel = mins > 0 ? `${mins}m` : 'Not Set';
      const sections = timerMeta.sections.map(s => s.name);
      const isSectionalLock = isCbtStrictSectionalLockActive(found, sections);
      const isLiveCbtDirect = Boolean(window.activeScheduledLiveTestObj);
      const sectionsBreakdownHtml = timerMeta.sections.length > 0
        ? timerMeta.sections.map((s) => {
            const hasRangeInTitle = /\(Q\s*\d+\s*[–-]\s*Q?\s*\d+\)/i.test(s.name);
            const rangePart = hasRangeInTitle ? '' : `Q${s.startQ}–Q${s.endQ}`;
            const timePart = (timerMeta.isSectional && s.timeMinutes > 0) ? `${s.timeMinutes}m` : '';
            const metaSuffix = [rangePart, timePart].filter(Boolean).join(' · ');
            return `<span style="display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:7px; background:var(--surface); border:1px solid var(--border); font-size:11.5px; font-weight:700; color:var(--secondary);">${escapeHtml(s.name)}${metaSuffix ? ` <span style="color:var(--primary); font-weight:800;">(${escapeHtml(metaSuffix)})</span>` : ''}</span>`;
          }).join('')
        : '<span style="color:var(--text-muted); font-size:12px;">General Section</span>';

      overlay = document.createElement('div');
      overlay.id = 'rp-cbt-ssc-instructions-overlay';
      overlay.style.cssText = 'position:fixed; inset:0; z-index:10050; background:rgba(15,23,42,0.78); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:14px; overflow:auto;';

      if (isLiveCbtDirect) {
        overlay.innerHTML = `
          <div style="background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:16px; width:100%; max-width:500px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 24px 60px rgba(0,0,0,0.4);">
            <div style="background:linear-gradient(135deg, #1e1b4b 0%, #4338ca 60%, #0f766e 100%); color:#fff; padding:16px 20px; display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
              <div style="flex:1 1 auto; min-width:0;">
                <div style="font-size:10.5px; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; color:#a5f3fc;">Live CBT Examination</div>
                <h3 style="margin:3px 0 0 0; font-size:16.5px; font-weight:800; color:#fff; word-break:break-word;">${escapeHtml(found.title || 'Live CBT Exam')}</h3>
              </div>
              <button type="button" id="rp-cbt-inst-close-btn" style="background:rgba(255,255,255,0.18); color:#fff; border:none; width:32px; height:32px; border-radius:8px; cursor:pointer; font-size:15px; font-weight:800; flex-shrink:0;">✕</button>
            </div>
            <div style="padding:18px 20px; display:flex; flex-direction:column; gap:14px;">
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 95px), 1fr)); gap:8px; text-align:center;">
                <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:8px;"><div style="font-size:10px; color:var(--text-muted); font-weight:700;">Questions</div><strong class="mono-num" style="font-size:15px; color:var(--primary);">${totalQ}</strong></div>
                <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:8px;"><div style="font-size:10px; color:var(--text-muted); font-weight:700;">Duration</div><strong class="mono-num" style="font-size:15px; color:var(--secondary);">${escapeHtml(durationLabel)}</strong></div>
                <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:8px;"><div style="font-size:10px; color:var(--text-muted); font-weight:700;">Marks</div><strong class="mono-num" style="font-size:13.5px; color:#059669;">${escapeHtml(marksLabel)}</strong></div>
              </div>
              <div style="background:rgba(79,70,229,0.08); border:1.5px solid rgba(79,70,229,0.3); border-radius:12px; padding:14px;">
                <label for="rp-cbt-default-lang-picker" style="display:block; margin:0 0 8px 0; font-weight:800; color:var(--secondary); font-size:13.5px;">
                  <i class="fa-solid fa-language" style="color:var(--primary);"></i> Choose Examination Medium <span style="color:#ef4444;">*</span>
                </label>
                <select id="rp-cbt-default-lang-picker" class="form-control" style="width:100%; min-height:42px; font-weight:800; font-size:14px;">
                  <option value="EN">🇬🇧 English Medium</option>
                  <option value="HI">🇮🇳 Hindi Medium / हिंदी माध्यम</option>
                </select>
              </div>
            </div>
            <div style="padding:12px 20px; border-top:1px solid var(--border); background:var(--background); display:flex; justify-content:flex-end; align-items:center; gap:10px;">
              <button type="button" id="rp-cbt-inst-cancel-btn" class="btn btn-secondary">Cancel</button>
              <button type="button" id="rp-cbt-inst-begin-btn" class="btn btn-primary" style="font-weight:800; padding:10px 22px;">
                <i class="fa-solid fa-play"></i> Start Live Exam Now
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);
        const closeOverlay = (cancelled = true) => {
          overlay.remove();
          if (cancelled) {
            window.activeScheduledLiveTestObj = null;
            window.activeScheduledLiveTestEndTime = null;
          }
        };
        overlay.querySelector('#rp-cbt-inst-close-btn')?.addEventListener('click', () => closeOverlay(true));
        overlay.querySelector('#rp-cbt-inst-cancel-btn')?.addEventListener('click', () => closeOverlay(true));
        const langPicker = overlay.querySelector('#rp-cbt-default-lang-picker');
        if (langPicker) langPicker.value = activeCbtLang === 'HI' ? 'HI' : 'EN';
        overlay.querySelector('#rp-cbt-inst-begin-btn')?.addEventListener('click', () => {
          const chosen = langPicker && langPicker.value === 'HI' ? 'HI' : 'EN';
          activeCbtLang = chosen;
          const headerLangSel = document.getElementById('cbt-lang-select');
          if (headerLangSel) headerLangSel.value = chosen === 'HI' ? 'hi' : 'en';
          if (typeof window.requestExamNativeFullscreen === 'function') {
            window.requestExamNativeFullscreen(true);
          }
          closeOverlay(false);
          startCbtMockTest(testId, overrideLiveMinutes, true);
        });
        return;
      }

      overlay.innerHTML = `
        <div style="background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:16px; width:100%; max-width:760px; max-height:92dvh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 24px 60px rgba(0,0,0,0.38);">
          <div style="background:linear-gradient(135deg, #1e1b4b 0%, #312e81 55%, #0f766e 100%); color:#fff; padding:16px 20px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
            <div>
              <div style="font-size:10.5px; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; color:#a5f3fc;">Computer-Based Mock Test</div>
              <h3 style="margin:3px 0 0 0; font-size:16.5px; font-weight:800; color:#fff;">${escapeHtml(found.title || 'CBT Examination')} — General Instructions</h3>
            </div>
            <button type="button" id="rp-cbt-inst-close-btn" style="background:rgba(255,255,255,0.18); color:#fff; border:none; width:32px; height:32px; border-radius:8px; cursor:pointer; font-size:15px; font-weight:800;">✕</button>
          </div>
          <div style="padding:18px 20px; overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:14px; font-size:13px; line-height:1.6;">
            <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px;">
              <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:9px 12px;"><div style="font-size:10.5px; color:var(--text-muted); font-weight:700;">Total Questions</div><strong style="font-size:15px; color:var(--primary);">${totalQ} MCQs</strong></div>
              <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:9px 12px;"><div style="font-size:10.5px; color:var(--text-muted); font-weight:700;">Total Duration</div><strong style="font-size:15px; color:var(--secondary);">${mins} Minutes</strong></div>
              <div style="background:var(--background); border:1px solid var(--border); border-radius:10px; padding:9px 12px;"><div style="font-size:10.5px; color:var(--text-muted); font-weight:700;">Marking Scheme</div><strong style="font-size:14px; color:#059669;">+${posMarks}</strong> / <strong style="color:#dc2626;">-${negMarks}</strong></div>
              <div style="grid-column: 1 / -1; background:var(--background); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
                <div style="font-size:10.5px; color:var(--text-muted); font-weight:700; margin-bottom:6px;">Sections (${sections.length})${timerMeta.isSectional ? ' — Per-Section Time Allocation' : ''}</div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">${sectionsBreakdownHtml}</div>
              </div>
            </div>

            <div style="background:var(--background); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
              <strong style="display:block; margin-bottom:6px; color:var(--secondary);"><i class="fa-solid fa-list-check" style="color:var(--primary);"></i> Please read the Examination Guidelines carefully:</strong>
              <ol style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:5px; color:var(--text);">
                <li>The countdown timer in the top-right corner displays remaining time. When the timer reaches zero, the exam submits automatically.</li>
                <li>Each correct answer awards <strong>+${posMarks} mark(s)</strong> and each wrong answer deducts <strong>-${negMarks} mark(s)</strong>. Unattempted questions carry <strong>0</strong> marks.</li>
                <li>Use <strong>Save &amp; Next</strong> to save your response and move ahead, <strong>Clear Response</strong> to deselect an option, and <strong>Mark for Review</strong> to revisit a question later.</li>
                ${isSectionalLock ? '<li><strong>Sectional Lock Active:</strong> Sections are timed individually. Use <strong>Submit Section</strong> when finished to unlock the next section.</li>' : ''}
                <li>You can switch the language of any individual question anytime during the exam using the <strong>EN ⇄</strong> button.</li>
              </ol>
            </div>

            <div style="background:var(--background); border:1px solid var(--border); border-radius:12px; padding:10px 14px;">
              <strong style="display:block; margin-bottom:7px; font-size:12px; color:var(--secondary);">Question Palette Colour Legend:</strong>
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:7px; font-size:12px; font-weight:700;">
                <span style="display:inline-flex; align-items:center; gap:6px;"><span style="width:18px; height:18px; border-radius:4px; background:#cbd5e1; border:1px solid #94a3b8; display:inline-block;"></span> Not Visited</span>
                <span style="display:inline-flex; align-items:center; gap:6px;"><span style="width:18px; height:18px; border-radius:4px; background:#dc2626; display:inline-block;"></span> Not Answered</span>
                <span style="display:inline-flex; align-items:center; gap:6px;"><span style="width:18px; height:18px; border-radius:4px; background:#16a34a; display:inline-block;"></span> Answered</span>
                <span style="display:inline-flex; align-items:center; gap:6px;"><span style="width:18px; height:18px; border-radius:50%; background:#7c3aed; display:inline-block;"></span> Marked for Review</span>
              </div>
            </div>

            <div style="background:rgba(79,70,229,0.08); border:1.5px solid rgba(79,70,229,0.3); border-radius:12px; padding:12px 14px; display:flex; flex-direction:column; gap:10px;">
              <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
                <span style="font-weight:800; color:var(--secondary); font-size:13px;">
                  <i class="fa-solid fa-desktop" style="color:var(--primary);"></i> Configured Exam Interface:
                </span>
                <span style="display:inline-flex; align-items:center; gap:6px; padding:4px 12px; border-radius:999px; background:var(--surface); border:1px solid rgba(79,70,229,0.35); font-size:12px; font-weight:800; color:var(--primary);">
                  ${found.cbtInterfaceMode === 'tcs' ? '💻 TCS iON Exam Interface' : '🏛️ SSC Official Interface'}
                </span>
              </div>
              <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
                <label for="rp-cbt-default-lang-picker" style="margin:0; font-weight:800; color:var(--secondary); font-size:13px;">
                  <i class="fa-solid fa-language" style="color:var(--primary);"></i> Choose Your Default Exam Language: <span style="color:#ef4444;">*</span>
                </label>
                <select id="rp-cbt-default-lang-picker" class="form-control" style="max-width:240px; min-height:36px; font-weight:800;">
                  <option value="EN">🇬🇧 English</option>
                  <option value="HI">🇮🇳 Hindi / हिंदी</option>
                </select>
              </div>
              <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer; font-size:12.5px; font-weight:700; color:var(--secondary); margin:0;">
                <input type="checkbox" id="rp-cbt-inst-confirm-chk" style="width:17px; height:17px; margin-top:2px; flex-shrink:0; cursor:pointer;">
                <span>I have read and understood all the instructions and agree to abide by the examination rules.</span>
              </label>
            </div>
          </div>
          <div style="padding:12px 20px; border-top:1px solid var(--border); background:var(--background); display:flex; justify-content:flex-end; align-items:center; gap:10px; flex-wrap:wrap;">
            <button type="button" id="rp-cbt-inst-cancel-btn" class="btn btn-secondary">Cancel</button>
            <button type="button" id="rp-cbt-inst-begin-btn" class="btn btn-primary" disabled style="opacity:0.55; cursor:not-allowed; font-weight:800; padding:9px 20px;">
              <i class="fa-solid fa-play"></i> I am ready to begin
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      const closeOverlay = (cancelledByUser = false) => {
        overlay.remove();
        if (cancelledByUser && window.activeScheduledLiveTestObj && !window.isCbtExamActive) {
          const liveOrigin = window.activeScheduledLiveTestObj._originTab || window.lastOriginTabBeforeTest || 'livetests';
          window.activeScheduledLiveTestObj = null;
          window.activeScheduledLiveTestEndTime = null;
          if (portalState.activeTab !== liveOrigin && typeof navigateTo === 'function') {
            navigateTo(liveOrigin, false, false);
          }
        }
      };
      overlay.querySelector('#rp-cbt-inst-close-btn')?.addEventListener('click', () => closeOverlay(true));
      overlay.querySelector('#rp-cbt-inst-cancel-btn')?.addEventListener('click', () => closeOverlay(true));

      const chk = overlay.querySelector('#rp-cbt-inst-confirm-chk');
      const beginBtn = overlay.querySelector('#rp-cbt-inst-begin-btn');
      const langPicker = overlay.querySelector('#rp-cbt-default-lang-picker');
      if (langPicker) langPicker.value = activeCbtLang === 'HI' ? 'HI' : 'EN';

      chk?.addEventListener('change', () => {
        if (!beginBtn) return;
        const ok = Boolean(chk.checked);
        beginBtn.disabled = !ok;
        beginBtn.style.opacity = ok ? '1' : '0.55';
        beginBtn.style.cursor = ok ? 'pointer' : 'not-allowed';
      });

      beginBtn?.addEventListener('click', () => {
        const chosen = langPicker && langPicker.value === 'HI' ? 'HI' : 'EN';
        activeCbtLang = chosen;
        const headerLangSel = document.getElementById('cbt-lang-select');
        if (headerLangSel) headerLangSel.value = chosen === 'HI' ? 'hi' : 'en';
        if (typeof window.requestExamNativeFullscreen === 'function') {
          window.requestExamNativeFullscreen(true);
        }
        closeOverlay(false);
        startCbtMockTest(testId, overrideLiveMinutes, true);
      });
    }

export async function startCbtMockTest(testId, overrideLiveMinutes = null, _skipInstructions = false, _bypassDraftPrompt = false) {
      if (typeof isActionBlockedByUnverifiedEmail === 'function' && isActionBlockedByUnverifiedEmail('starting a CBT Mock Exam')) return;
      window._rpUserExitedCbtFullscreen = false;
      if (_skipInstructions && typeof window.requestExamNativeFullscreen === 'function') {
        window.requestExamNativeFullscreen(true);
      }
      const cleanTargetId = String(testId || '').trim();
      const lockKey = `cbt:${cleanTargetId || 'generic'}:${_skipInstructions ? 'run' : 'init'}`;
      if (typeof window.acquireMaterialOpenLock === 'function' && !window.acquireMaterialOpenLock(lockKey, 12000)) return;
      const isLiveCbtLaunch = Boolean(window.activeScheduledLiveTestObj);
      const startTabEpoch = window._rpTabActionEpoch || 0;
      const safeOverrideMins = (overrideLiveMinutes !== null && overrideLiveMinutes !== undefined && overrideLiveMinutes !== '' && Number.isFinite(Number(overrideLiveMinutes)) && Number(overrideLiveMinutes) > 0)
        ? Number(overrideLiveMinutes)
        : null;
      try {
      const activeLiveObjForCbt = window.activeScheduledLiveTestObj || null;
      const activeLiveIdForCbt = String(activeLiveObjForCbt?._combinedParentId || activeLiveObjForCbt?.id || '').trim();
      const cleanTargetLow = cleanTargetId.toLowerCase();
      const rawCleanTargetLow = cleanTargetId.replace(/^custom_cbt_/, '').trim().toLowerCase();
      const cbtLookupOpts = isLiveCbtLaunch
        ? { includeAdminPool: true, includeUnpublished: true, allowMaterialId: rawCleanTargetLow }
        : {};
      let tests = getAllAvailableCbtTests(cbtLookupOpts);
      const matchTestById = (arr) => cleanTargetId
        ? arr.find(t => {
            const tid = String(t.id || '').trim().toLowerCase();
            const tID = String(t.ID || '').trim().toLowerCase();
            return tid === cleanTargetLow || tID === cleanTargetLow || (rawCleanTargetLow && (tID === rawCleanTargetLow || tid === `custom_cbt_${rawCleanTargetLow}`));
          })
        : arr[0];
      let foundRaw = matchTestById(tests);
      const rawMatId = String(foundRaw?.ID || foundRaw?.id || cleanTargetId || '').replace(/^custom_cbt_/, '').trim();
      const needsHydrate = !foundRaw || ((!Array.isArray(foundRaw.questions) || foundRaw.questions.length === 0) && !foundRaw.remoteQuestionsUrl && rawMatId);
      if (needsHydrate && rawMatId) {
        if (typeof window.showInstantPortalActionLoader === 'function') {
          window.showInstantPortalActionLoader('Loading CBT Exam…', foundRaw?.title || 'Syncing questions…', 25000);
        }
        // Fetch material payload and evaluation rules in parallel to cut cold-start latency in half
        if (!_hasAnyCbtRuleInState()) _hydrateCbtRulesFromLocalCache();
        const parallelTasks = [
          resolveOrHydrateMaterialRecord(rawMatId, {
            type: 'cbttest',
            materialId: rawMatId,
            liveTestId: activeLiveIdForCbt,
            ignoreEpoch: isLiveCbtLaunch
          })
        ];
        if (!_hasAnyCbtRuleInState()) {
          parallelTasks.push(ensureCbtEvaluationRulesLoaded(false).catch(() => null));
        }
        await Promise.all(parallelTasks);
        if (!isLiveCbtLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          return;
        }
        tests = getAllAvailableCbtTests(cbtLookupOpts);
        foundRaw = matchTestById(tests) || foundRaw;
        if (!foundRaw && typeof window.hideInstantPortalActionLoader === 'function') {
          window.hideInstantPortalActionLoader();
        }
      }
      if (!foundRaw) {
        if (isLiveCbtLaunch && typeof window.clearStuckLiveTestState === 'function') window.clearStuckLiveTestState();
        showToast(window.isPortalDataLoading ? 'This CBT exam is still syncing. Please try again in a moment.' : 'CBT mock exam not found.');
        return;
      }
      const preActiveLiveObj = window.activeScheduledLiveTestObj || foundRaw._liveTestObj || null;
      const preCbtPerms = checkMaterialAccessPermissions(foundRaw.AccessLevel || foundRaw.accessLevel || 'public', foundRaw);
      if (!preCbtPerms.canView && !preActiveLiveObj) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast(`Access Denied: Restricted to ${preCbtPerms.requiredRoleLabel}.`);
        return;
      }
      if (!preActiveLiveObj && typeof window.canUserStartOrReattemptTest === 'function') {
        if (!window.canUserStartOrReattemptTest({ materialId: foundRaw.ID || foundRaw.id, title: foundRaw.title || foundRaw.Title, material: foundRaw, moduleType: 'cbttest' })) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          if (typeof window.clearActiveCbtExamDraft === 'function') {
            window.clearActiveCbtExamDraft(String(foundRaw.ID || foundRaw.id || testId || ''));
          }
          return;
        }
      }
      // If a paused local or cross-device cloud draft exists for this CBT exam, ask Resume vs Start Fresh!
      if (!_bypassDraftPrompt && !window.activeScheduledLiveTestObj && typeof window.promptResumeOrStartFreshDraft === 'function') {
        try {
          const targetIdStr = String(foundRaw.ID || foundRaw.id || testId || '');
          let matchedDraft = null;
          try {
            const loc = JSON.parse(localStorage.getItem('rp_active_cbt_autosave_v1') || 'null');
            if (loc && String(loc.testId || '') === targetIdStr && (Number(loc.answeredCount || 0) > 0 || Number(loc.timeLeftSec || 0) > 0)) {
              matchedDraft = loc;
            }
          } catch (_e) {}
          if (!matchedDraft && Array.isArray(portalState.cloudExamDrafts)) {
            const cRec = portalState.cloudExamDrafts.find(d => String(d.examKey || d.ExamKey || '') === `cbt:${targetIdStr}`);
            if (cRec && cRec.draftData) {
              try {
                const p = typeof cRec.draftData === 'string' ? JSON.parse(cRec.draftData) : cRec.draftData;
                if (p && (Number(p.answeredCount || 0) > 0 || Number(p.timeLeftSec || 0) > 0)) {
                  matchedDraft = p;
                  try { localStorage.setItem('rp_active_cbt_autosave_v1', JSON.stringify(p)); } catch (_lsErr) {}
                }
              } catch (_parseErr) {}
            }
          }
          if (matchedDraft) {
            if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
            const minsLeft = matchedDraft.timeLeftSec > 0 ? `${Math.ceil(matchedDraft.timeLeftSec / 60)} min(s) left` : 'saved progress';
            const detail = `Saved progress found (${matchedDraft.answeredCount || 0} answer(s), ${minsLeft}). Resume right from Question #${(Number(matchedDraft.currentIdx || 0) + 1)} or start a fresh attempt?`;
            window.promptResumeOrStartFreshDraft(
              foundRaw.title || foundRaw.Title || 'CBT Mock Exam',
              detail,
              () => {
                if (typeof window.requestExamNativeFullscreen === 'function') {
                  window.requestExamNativeFullscreen(true);
                }
                const isSectionalSavedDraft = matchedDraft.timerMode === 'sectional' || Boolean(matchedDraft.sectionTimers);
                const ovMins = (!isSectionalSavedDraft && matchedDraft.timeLeftSec > 30) ? Number((matchedDraft.timeLeftSec / 60).toFixed(2)) : overrideLiveMinutes;
                Promise.resolve(startCbtMockTest(testId, ovMins, true, true)).then(() => {
                  const applyDraftNow = () => {
                    if (typeof window.applyCbtCrashRecoveryDraft === 'function') {
                      window.applyCbtCrashRecoveryDraft(matchedDraft.answers || {}, matchedDraft.currentIdx, matchedDraft.timeLeftSec, matchedDraft);
                    }
                    if (typeof showToast === 'function') {
                      showToast(`✅ Resumed "${foundRaw.title || 'CBT Exam'}" with ${matchedDraft.answeredCount || 0} saved answer(s)!`);
                    }
                  };
                  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyDraftNow);
                  else applyDraftNow();
                });
              },
              () => {
                if (typeof window.requestExamNativeFullscreen === 'function') {
                  window.requestExamNativeFullscreen(true);
                }
                if (typeof window.clearActiveCbtExamDraft === 'function') window.clearActiveCbtExamDraft(targetIdStr);
                startCbtMockTest(testId, overrideLiveMinutes, _skipInstructions, true);
              }
            );
            return;
          }
        } catch (_draftErr) {}
      }
      const found = { ...foundRaw };
      // When launched from a Scheduled Live Test with an explicit Evaluation Rule, strictly enforce that rule's exact timer & scoring settings
      const activeLiveObj = window.activeScheduledLiveTestObj || foundRaw._liveTestObj || null;
      if (activeLiveObj) {
        found._liveTestId = String(activeLiveObj.id || '');
        found._liveTestObj = activeLiveObj;
        if (activeLiveObj.title) found.title = activeLiveObj.title;
      }
      const liveRuleKey = activeLiveObj ? String(activeLiveObj._resolvedEvalRuleKey || activeLiveObj.evalRuleKey || '').trim() : '';

      // Hydrate cached evaluation rules synchronously FIRST so Start Test launches immediately when cached!
      const isPracticeSession = Boolean(found.isPracticeSession);
      if (!isPracticeSession) {
        if (!_hasAnyCbtRuleInState()) _hydrateCbtRulesFromLocalCache();
        const preRuleKey = liveRuleKey || found.cbtEvalRuleKey || found.CbtEvalRule || found.cbtEvalRule || '';
        const preExamCat = found.examCategory || found.Subtab || found.subtab || found.Category || found.category || '';
        const preRuleCfg = (typeof getCbtRuleConfigForCategory === 'function')
          ? getCbtRuleConfigForCategory(preExamCat, preRuleKey)
          : null;
        const hasCachedValidRule = Boolean(preRuleCfg && preRuleCfg.hasValidRule === true);
        if (hasCachedValidRule) {
          found.hasValidRule = true;
          // Refresh rules silently in background without blocking exam start
          if (Date.now() - _cbtRulesLastFetchedAt > 60000) {
            ensureCbtEvaluationRulesLoaded(false).catch(() => {});
          }
        } else if (!found.hasValidRule || !_hasAnyCbtRuleInState()) {
          if (typeof window.showInstantPortalActionLoader === 'function') {
            window.showInstantPortalActionLoader('Fetching CBT Evaluation Rules…', found.title || 'Verifying Exam Configuration', 25000);
          }
          await ensureCbtEvaluationRulesLoaded(false);
          if (!isLiveCbtLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) {
            if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
            return;
          }
        }
      }

      const resolvedRuleKey = liveRuleKey || found.cbtEvalRuleKey || found.CbtEvalRule || found.cbtEvalRule || '';
      const resolvedExamCategory = found.examCategory || found.Subtab || found.subtab || found.Category || found.category || '';
      if (!isPracticeSession && typeof getCbtRuleConfigForCategory === 'function') {
        const freshRuleCfg = getCbtRuleConfigForCategory(resolvedExamCategory, resolvedRuleKey);
        if (freshRuleCfg && freshRuleCfg.hasValidRule === true) {
          found.cbtEvalRuleKey = resolvedRuleKey || found.cbtEvalRuleKey;
          found.hasValidRule = true;
          found.ruleDisplayName = freshRuleCfg.ruleDisplayName || found.ruleDisplayName;
          if (freshRuleCfg.timeLimit > 0) found.durationMinutes = freshRuleCfg.timeLimit;
          if (freshRuleCfg.cbtSectionTimingOption) found.cbtSectionTimingOption = freshRuleCfg.cbtSectionTimingOption;
          if (freshRuleCfg.cbtTimerMode) found.cbtTimerMode = freshRuleCfg.cbtTimerMode;
          if (freshRuleCfg.cbtSectionLockMode) found.cbtSectionLockMode = freshRuleCfg.cbtSectionLockMode;
          if (freshRuleCfg.cbtPerSectionTiming !== undefined) found.cbtPerSectionTiming = freshRuleCfg.cbtPerSectionTiming;
          if (freshRuleCfg.cbtDefaultSectionTime !== undefined) found.cbtDefaultSectionTime = freshRuleCfg.cbtDefaultSectionTime;
          if (freshRuleCfg.cbtNumSections !== undefined) found.cbtNumSections = freshRuleCfg.cbtNumSections;
          if (freshRuleCfg.cbtQuestionsPerSection !== undefined) found.cbtQuestionsPerSection = freshRuleCfg.cbtQuestionsPerSection;
          if (Array.isArray(freshRuleCfg.cbtSectionGroups)) found.cbtSectionGroups = freshRuleCfg.cbtSectionGroups;
          if (freshRuleCfg.positiveMarks !== undefined && freshRuleCfg.positiveMarks !== null) found.positiveMarks = freshRuleCfg.positiveMarks;
          if (freshRuleCfg.negativeMarks !== undefined && freshRuleCfg.negativeMarks !== null) found.negativeMarks = freshRuleCfg.negativeMarks;
          if (freshRuleCfg.unattemptedMarks !== undefined && freshRuleCfg.unattemptedMarks !== null) found.unattemptedMarks = freshRuleCfg.unattemptedMarks;
          if (freshRuleCfg.passingMarks !== undefined && freshRuleCfg.passingMarks !== null) found.passingMarks = freshRuleCfg.passingMarks;
          if (freshRuleCfg.totalMarks !== undefined && freshRuleCfg.totalMarks !== null) found.totalMarks = freshRuleCfg.totalMarks;
          if (freshRuleCfg.cbtInterfaceMode) found.cbtInterfaceMode = freshRuleCfg.cbtInterfaceMode;
          if (Array.isArray(found.questions) && found.questions.length > 0 && typeof applyCbtSectionArrangementToQuestions === 'function') {
            found.questions = applyCbtSectionArrangementToQuestions(found.questions, freshRuleCfg);
          }
        } else {
          found.hasValidRule = false;
        }
      }
      const cbtStartPerms = checkMaterialAccessPermissions(found.AccessLevel || found.accessLevel || 'public', found);
      if (!cbtStartPerms.canView && !activeLiveObj) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast(`Access Denied: Restricted to ${cbtStartPerms.requiredRoleLabel}.`);
        return;
      }
      if (!activeLiveObj && typeof window.canUserStartOrReattemptTest === 'function') {
        if (!window.canUserStartOrReattemptTest({ materialId: found.ID || found.id, title: found.title || found.Title, material: found, moduleType: 'cbttest' })) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          return;
        }
      }
      if (!isPracticeSession && found.hasValidRule !== true) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        showToast('⚠️ No CBT evaluation rule is configured for this exam category! Admin must save a CBT Evaluation Rule before this exam can start.');
        return;
      }

      // Enforce Scheduled Live All-India / Batch Mock Window if configured
      if (found.scheduledStartTime) {
        const startMs = new Date(found.scheduledStartTime).getTime();
        if (startMs > Date.now()) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          showToast(`🔒 Scheduled Live Mock Window opens at ${new Date(startMs).toLocaleString()}.`);
          return;
        }
      }

      const timedCbtFetch = async (url, init = {}, ms = 6000) => {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_a) {} }, ms) : null;
        try {
          return await fetch(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      // If this CBT exam stores a remote JSON URL instead of inline questions, check cache first then fetch & parse on demand
      if ((!Array.isArray(found.questions) || found.questions.length === 0) && found.remoteQuestionsUrl) {
        try {
          const rUrl = String(found.remoteQuestionsUrl).trim();
          const cachedRemoteQs = _readCachedRemoteCbtQuestions(rUrl);
          if (cachedRemoteQs && cachedRemoteQs.length > 0) {
            const rCfg = getCbtRuleConfigForCategory(found.examCategory, found.cbtEvalRuleKey);
            if (rCfg && rCfg.cbtSectionLockMode) found.cbtSectionLockMode = rCfg.cbtSectionLockMode;
            found.questions = applyCbtSectionArrangementToQuestions(cachedRemoteQs, rCfg);
          } else {
            if (typeof window.showInstantPortalActionLoader === 'function') {
              window.showInstantPortalActionLoader('Loading CBT Exam…', found.title || 'Preparing Question Paper', 25000);
            }
            let remoteText = '';
            const canUseMediaProxy = !isKnownStaticHost() && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false;
            if (rUrl.includes('drive.google.com') || rUrl.includes('docs.google.com')) {
              const driveMatch = rUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
              if (driveMatch && driveMatch[1] && canUseMediaProxy) {
                try {
                  const pResp = await timedCbtFetch(`/api/media-proxy?driveId=${encodeURIComponent(driveMatch[1])}&kind=file`, { credentials: 'same-origin' });
                  const pCt = String(pResp.headers.get('content-type') || '').toLowerCase();
                  if (pResp.ok && !pCt.includes('text/html')) remoteText = await pResp.text();
                } catch (_proxyErr) {}
              }
              if (!remoteText && (isLiveCbtLaunch || (window._rpTabActionEpoch || 0) === startTabEpoch)) {
                const proxyRes = await apiCall('getDriveFileBase64', { fileUrl: rUrl, url: rUrl }, true);
                if (proxyRes && proxyRes.success && proxyRes.base64) {
                  const binStr = atob(proxyRes.base64);
                  const bytes = Uint8Array.from(binStr, (c) => c.charCodeAt(0));
                  remoteText = new TextDecoder('utf-8').decode(bytes);
                }
              }
            } else {
              let fetchUrl = rUrl;
              if (fetchUrl.includes('github.com') && fetchUrl.includes('/blob/')) {
                fetchUrl = fetchUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
              } else if (/dropbox\.com/i.test(fetchUrl)) {
                fetchUrl = fetchUrl.replace(/[?&]dl=0\b/i, (m) => m[0] + 'dl=1');
                if (!/[?&]dl=1\b/i.test(fetchUrl)) fetchUrl += (fetchUrl.includes('?') ? '&' : '?') + 'dl=1';
              }
              if (canUseMediaProxy) {
                try {
                  const resp = await timedCbtFetch(`/api/media-proxy?url=${encodeURIComponent(fetchUrl)}&kind=file`, { credentials: 'same-origin' });
                  const rCt = String(resp.headers.get('content-type') || '').toLowerCase();
                  if (resp.ok && !rCt.includes('text/html')) remoteText = await resp.text();
                } catch (_proxyErr) {}
              }
              if (!remoteText && (isLiveCbtLaunch || (window._rpTabActionEpoch || 0) === startTabEpoch)) {
                try {
                  const directResp = await timedCbtFetch(fetchUrl);
                  if (directResp.ok) remoteText = await directResp.text();
                } catch (_directErr) {}
              }
            }
            if (!isLiveCbtLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) {
              if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
              return;
            }
            const remoteParsed = parseCbtQuestionsPayload(remoteText);
            if (remoteParsed.questions.length > 0) {
              _writeCachedRemoteCbtQuestions(rUrl, remoteParsed.questions);
              const rCfg = getCbtRuleConfigForCategory(found.examCategory, found.cbtEvalRuleKey);
              if (rCfg && rCfg.cbtSectionLockMode) found.cbtSectionLockMode = rCfg.cbtSectionLockMode;
              found.questions = applyCbtSectionArrangementToQuestions(remoteParsed.questions, rCfg);
            }
          }
        } catch (err) {
          console.warn('Failed to fetch remote CBT questions:', err);
        }
        if (!isLiveCbtLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          return;
        }
        if (!Array.isArray(found.questions) || found.questions.length === 0) {
          if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
          if (typeof window.exitExamNativeFullscreen === 'function') window.exitExamNativeFullscreen();
          showToast('⚠️ Could not load CBT questions from the configured link.');
          return;
        }
      }

      if (!isLiveCbtLaunch && (window._rpTabActionEpoch || 0) !== startTabEpoch) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        return;
      }

      if (!Array.isArray(found.questions) || found.questions.length === 0) {
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
        if (typeof window.exitExamNativeFullscreen === 'function') window.exitExamNativeFullscreen();
        showToast('⚠️ This CBT test has no valid MCQ JSON questions configured yet. Please check the material content in Admin Panel.');
        return;
      }

      if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      // Show SSC/TCS Pre-Exam Instructions & Language Picker before launching the timer
      if (!_skipInstructions) {
        _openCbtSscInstructionsModal(found, testId, safeOverrideMins);
        return;
      }

      try {
        // Clear any stale offline-pause latch if browser is online so CBT timer never starts stuck
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          window.__examOfflinePaused = false;
        }
        // Set active exam flag BEFORE navigateTo so renderCbtTestCatalog() never hides #cbt-active-interface
        window.isCbtExamActive = true;
        window.cbtExamStartedAtMs = Date.now();
        try {
          const savedPx = readSavedCbtFontSize();
          document.documentElement.style.setProperty('--mobile-test-font-size', savedPx + 'px');
        } catch (_fsErr) {}
        if (typeof navigateTo === 'function' && portalState.activeTab !== 'cbttest') {
          navigateTo('cbttest', false, false);
        }

      if (typeof window.captureOriginTabForModal === 'function') {
        window.captureOriginTabForModal(activeLiveObj ? (activeLiveObj._originTab || window.lastOriginTabBeforeTest || 'livetests') : portalState.activeTab);
      }
      if (!activeLiveObj) {
        window.lastOriginTabBeforeTest = window.lastOriginTabBeforeTest || 'cbttest';
      } else {
        window.lastOriginTabBeforeTest = activeLiveObj._originTab || window.lastOriginTabBeforeTest || 'livetests';
      }
      overrideLiveMinutes = safeOverrideMins;
      const cbtHallChk = document.getElementById('cbt-header-hall-sound-chk');
      if (cbtHallChk) cbtHallChk.checked = Boolean(portalState.isExamHallSoundActive);
      const cbtHallProf = document.getElementById('cbt-header-hall-profile-select');
      if (cbtHallProf) cbtHallProf.value = window.examHallNoiseProfile || 'full_mix';
      portalState.activeCbtTest = found;
      if (typeof window.assignFreshAttemptToken === 'function') {
        window.assignFreshAttemptToken({ materialId: found.ID || found.id, title: found.title || found.Title, moduleType: 'cbttest' });
      }
      activeCbtQIndex = 0;
      cbtUserResponses = {};
      cbtQuestionStatus = {};
      cbtQuestionConfidenceMap = {};
      cbtQuestionTimeSpentSecMap = {};
      window.cbtPerQuestionLangOverride = {};
      portalState.cbtCurrentQuestionEnteredAtMs = Date.now();
      found.questions.forEach((_, idx) => {
        cbtQuestionStatus[idx] = idx === 0 ? 'not_answered' : 'not_visited';
        cbtQuestionTimeSpentSecMap[idx] = 0;
      });
      window.cbtSubmittedSectionsSet = new Set();
      syncGlobalCbtWindowState();

      const catSec = document.getElementById('cbt-catalog-container') || document.getElementById('cbt-catalog-section');
      const resSec = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
      const examSec = document.getElementById('cbt-active-interface') || document.getElementById('cbt-exam-interface');
      const titleEl = document.getElementById('cbt-exam-header-title') || document.getElementById('cbt-active-exam-title');
      const candEl = document.getElementById('cbt-candidate-name');

      if (catSec) catSec.style.display = 'none';
      if (resSec) resSec.style.display = 'none';
      if (typeof closeAllDeviceNavMenu === 'function') {
        closeAllDeviceNavMenu(true);
      }
      const navDrawer = document.getElementById('main-nav-tabs');
      const navBackdrop = document.getElementById('nav-menu-backdrop');
      if (navDrawer) navDrawer.classList.remove('mobile-open');
      if (navBackdrop) navBackdrop.classList.remove('active');
      document.body.classList.add('cbt-exam-fullscreen-lock');
      if (examSec) {
        examSec.style.display = 'flex';
        examSec.style.flexDirection = 'column';
        examSec.classList.add('cbt-fullscreen-active');
        if (!examSec.dataset.rpFsFallbackBound) {
          examSec.dataset.rpFsFallbackBound = '1';
          examSec.addEventListener('pointerdown', () => {
            if (!window.isCbtExamActive || window._rpUserExitedCbtFullscreen) return;
            const fsNow = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
            if (!fsNow && typeof window.requestExamNativeFullscreen === 'function') {
              window.requestExamNativeFullscreen(true);
            }
          }, { passive: true });
        }
      }
      if (typeof window.__syncRpHeaderBottom === 'function') {
        window.__syncRpHeaderBottom();
      }
      if (typeof window.__syncRpTaskbarSafePadding === 'function') {
        window.__syncRpTaskbarSafePadding();
        setTimeout(() => { window.__syncRpHeaderBottom?.(); window.__syncRpTaskbarSafePadding?.(); }, 110);
        setTimeout(() => { window.__syncRpHeaderBottom?.(); window.__syncRpTaskbarSafePadding?.(); }, 320);
      }
      renderGlobalWatermark();
      // toggleCbtFullScreen & applyCbtCrashRecoveryDraft are unified at module top-level above
      window.applyCbtInterfaceTheme = function(mode) {
        const cleanMode = String(mode || '').toLowerCase().trim() === 'tcs' ? 'tcs' : 'ssc';
        window._rpActiveCbtInterfaceTheme = cleanMode;
        const cbtIface = document.getElementById('cbt-active-interface');
        if (cbtIface) {
          cbtIface.classList.toggle('rp-cbt-theme-tcs', cleanMode === 'tcs');
          cbtIface.classList.toggle('rp-cbt-theme-ssc', cleanMode !== 'tcs');
        }
        const badge = document.getElementById('cbt-interface-brand-badge');
        if (badge) {
          badge.textContent = cleanMode === 'tcs' ? 'TCS iON' : 'SSC ONLINE TEST';
        }
        const candSub = document.getElementById('cbt-header-candidate-subtitle');
        if (candSub) {
          const uName = (portalState.currentUser && (portalState.currentUser.name || portalState.currentUser.fullName)) || 'Candidate';
          const rawRoll = (portalState.currentUser && (
            portalState.currentUser.rollNo ||
            portalState.currentUser.studentId ||
            portalState.currentUser.userId ||
            portalState.currentUser.UserID ||
            portalState.currentUser.uid
          )) || '';
          const cleanRoll = (rawRoll && !String(rawRoll).includes('@')) ? String(rawRoll).trim() : '';
          candSub.textContent = cleanMode === 'tcs'
            ? `Candidate: ${uName}`
            : (cleanRoll ? `Roll No: ${cleanRoll} · ${uName}` : `Candidate: ${uName}`);
        }
        const toolsHelpersWrap = document.getElementById('cbt-tools-practice-helpers');
        if (toolsHelpersWrap) {
          toolsHelpersWrap.style.display = cleanMode === 'ssc' ? 'none' : 'inline-flex';
        }
        const timerPrefix = document.getElementById('cbt-timer-label-prefix');
        if (timerPrefix) {
          timerPrefix.textContent = cleanMode === 'tcs' ? 'Section Time' : 'PART-A Time Left';
        }
        const sideAvatar = document.getElementById('cbt-candidate-avatar-img');
        const sscHeaderAvatar = document.getElementById('cbt-ssc-header-avatar-img');
        if (sideAvatar && sscHeaderAvatar && sideAvatar.getAttribute('src')) {
          sscHeaderAvatar.src = sideAvatar.getAttribute('src');
        }
        const reviewLbl = document.getElementById('cbt-review-next-label');
        if (reviewLbl) reviewLbl.textContent = cleanMode === 'tcs' ? 'MARK FOR REVIEW & NEXT' : 'Mark for Review';
        const clearLbl = document.getElementById('cbt-clear-response-label');
        if (clearLbl) clearLbl.textContent = cleanMode === 'tcs' ? 'CLEAR RESPONSE' : 'Clear Response';
        const saveLbl = document.getElementById('cbt-save-next-label');
        if (saveLbl) saveLbl.textContent = cleanMode === 'tcs' ? 'SAVE & NEXT' : 'Save & Next';
        const submitLbl = document.getElementById('cbt-palette-submit-label');
        if (submitLbl) submitLbl.textContent = cleanMode === 'tcs' ? 'SUBMIT TEST' : 'Submit Test';
        if (typeof window.renderCbtSectionsBar === 'function') window.renderCbtSectionsBar();
        if (typeof window.renderCbtPalette === 'function') window.renderCbtPalette();
      };
      window.showCbtOverallSummaryToast = function() {
        if (!portalState.activeCbtTest) return;
        const total = portalState.activeCbtTest.questions.length;
        let ans = 0, rev = 0, notAns = 0, notVis = 0;
        for (let i = 0; i < total; i++) {
          const st = cbtQuestionStatus[i] || 'not_visited';
          if (st === 'answered') ans++;
          else if (st === 'review' || st === 'answered_review') rev++;
          else if (st === 'not_answered') notAns++;
          else notVis++;
        }
        showToast(`📊 Overall Summary — Answered: ${ans}/${total} | Not Answered: ${notAns} | Not Visited: ${notVis} | Review: ${rev}`);
      };
      window.toggleCbtQuestionSplitView = function() {
        // Split L/R is configured per question from Admin Panel only
      };
      const adminRuleTheme = String(found.cbtInterfaceMode || 'ssc').toLowerCase().trim() === 'tcs' ? 'tcs' : 'ssc';
      window.applyCbtInterfaceTheme(adminRuleTheme);
      if (typeof window.pushActiveExamBackGuard === 'function') {
        window.pushActiveExamBackGuard('cbt');
      }

      window.toggleCbtHeaderToolsBar = function(forceShow) {
        const drawer = document.getElementById('cbt-header-tools-drawer');
        const btn = document.getElementById('cbt-header-tools-toggle-btn');
        if (!drawer) return;
        const nextShow = typeof forceShow === 'boolean' ? forceShow : (drawer.style.display === 'none' || !drawer.style.display);
        drawer.style.display = nextShow ? 'flex' : 'none';
        if (btn) {
          btn.style.borderColor = nextShow ? '#38bdf8' : '#475569';
          btn.style.background = nextShow ? '#0369a1' : '#1e293b';
          btn.innerHTML = nextShow
            ? '<i class="fa-solid fa-chevron-up"></i> <span>Hide Tools</span>'
            : '<i class="fa-solid fa-sliders"></i> <span>Tools</span>';
        }
      };
      window.toggleCbtPaletteDrawer = function(forceOpen) {
        const aside = document.getElementById('cbt-palette-aside');
        const arrowBtn = document.getElementById('cbt-palette-edge-arrow-btn');
        const cbtIface = document.getElementById('cbt-active-interface');
        if (!aside) return;
        const currentlyHidden = aside.classList.contains('is-collapsed') || aside.classList.contains('rp-mobile-palette-collapsed');
        const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : currentlyHidden;
        aside.classList.toggle('is-collapsed', !nextOpen);
        aside.classList.toggle('rp-mobile-palette-collapsed', !nextOpen);
        if (cbtIface) cbtIface.classList.toggle('rp-cbt-palette-hidden', !nextOpen);
        if (arrowBtn) {
          arrowBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
          arrowBtn.setAttribute('title', nextOpen ? 'Hide Question Palette' : 'Show Question Palette');
          arrowBtn.innerHTML = nextOpen
            ? '<i class="fa-solid fa-chevron-right"></i>'
            : '<i class="fa-solid fa-chevron-left"></i>';
        }
        if (typeof window.syncCbtSubmitButtonsState === 'function') {
          window.syncCbtSubmitButtonsState();
        }
      };
      if (!window._rpCbtPaletteOutsideTapBound) {
        window._rpCbtPaletteOutsideTapBound = true;
        document.addEventListener('pointerdown', (ev) => {
          try {
            if (window.innerWidth > 768) return;
            const cbtIface = document.getElementById('cbt-active-interface');
            const aside = document.getElementById('cbt-palette-aside');
            if (!cbtIface || !aside || cbtIface.style.display === 'none') return;
            if (cbtIface.classList.contains('rp-cbt-palette-hidden') || aside.classList.contains('is-collapsed') || aside.classList.contains('rp-mobile-palette-collapsed')) return;
            const target = ev.target;
            if (!target || !target.closest) return;
            if (target.closest('#cbt-palette-aside') || target.closest('#cbt-palette-edge-arrow-btn') || target.closest('.rp-cbt-palette-toggle-btn')) return;
            if (!target.closest('#cbt-active-interface')) return;
            if (typeof window.toggleCbtPaletteDrawer === 'function') {
              window.toggleCbtPaletteDrawer(false);
            }
          } catch (_e) {}
        }, true);
      }
      window.isCbtExamPaused = false;
      const syncCbtPauseUi = (pausedNow) => {
        const cbtIface = document.getElementById('cbt-active-interface');
        const pauseOv = document.getElementById('rp-cbt-pause-overlay');
        const pauseBtn = document.getElementById('cbt-pause-exam-btn');
        const pauseLbl = document.getElementById('cbt-pause-exam-label');
        const pauseNote = document.getElementById('rp-cbt-pause-note');
        if (cbtIface) cbtIface.classList.toggle('rp-cbt-paused-blur', pausedNow);
        if (pauseOv) {
          pauseOv.classList.toggle('is-paused', pausedNow);
          pauseOv.setAttribute('aria-hidden', pausedNow ? 'false' : 'true');
        }
        if (pauseBtn) {
          pauseBtn.classList.toggle('is-paused-state', pausedNow);
          const icon = pauseBtn.querySelector('i');
          if (icon) icon.className = pausedNow ? 'fa-solid fa-play' : 'fa-solid fa-pause';
        }
        if (pauseLbl) pauseLbl.textContent = pausedNow ? 'Resume' : 'Pause';
        if (pauseNote && pausedNow) {
          pauseNote.textContent = window.activeScheduledLiveTestEndTime
            ? 'Your personal CBT timer is paused and answers are safe. Note: Live Test global window end time still applies.'
            : 'Your CBT countdown timer is paused and your saved responses remain completely safe. Click Resume whenever you are ready to continue.';
        }
      };
      syncCbtPauseUi(false);
      const simLbl = document.getElementById('cbt-sectional-lock-sim-label');
      if (simLbl && portalState.activeCbtTest) {
        const strictLockedNow = isCbtStrictSectionalLockActive(portalState.activeCbtTest);
        simLbl.innerText = strictLockedNow ? 'Admin Rule: Section Locked' : 'Admin Rule: Free Switch';
      }
      window.toggleCbtExamPause = function(forceState) {
        if (!window.isCbtExamActive || !portalState.activeCbtTest) return;
        const nextPaused = typeof forceState === 'boolean' ? forceState : !window.isCbtExamPaused;
        if (nextPaused === Boolean(window.isCbtExamPaused)) return;
        if (nextPaused) {
          if (typeof recordCurrentCbtQuestionTimeElapsed === 'function') {
            recordCurrentCbtQuestionTimeElapsed();
          }
          portalState.cbtCurrentQuestionEnteredAtMs = 0;
          if (typeof window.stopExamHallSynth === 'function') window.stopExamHallSynth();
          window.isCbtExamPaused = true;
          syncCbtPauseUi(true);
          if (typeof window.captureActiveExamAutosave === 'function') {
            window.captureActiveExamAutosave(true);
          }
        } else {
          window.isCbtExamPaused = false;
          portalState.cbtCurrentQuestionEnteredAtMs = Date.now();
          syncCbtPauseUi(false);
        }
      };

      const legacyCbtComfortBar = document.getElementById('rp-mobile-cbt-comfort-bar');
      if (legacyCbtComfortBar) legacyCbtComfortBar.remove();
      window.toggleCbtHeaderToolsBar(false);
      // Show Question Palette open by default on desktop; keep collapsed on mobile/narrow screens so full question area is visible
      window.toggleCbtPaletteDrawer(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
      if (!window.__rpCbtMobileResizeBound && typeof window !== 'undefined') {
        window.__rpCbtMobileResizeBound = true;
        window.addEventListener('resize', () => {
          if (!window.isCbtExamActive) return;
          if (typeof window.syncCbtSubmitButtonsState === 'function') {
            window.syncCbtSubmitButtonsState();
          }
        });
      }
      document.body.classList.add('cbt-exam-fullscreen-lock');
      if (typeof window.enterImmersiveFullscreenLock === 'function') {
        window.enterImmersiveFullscreenLock('cbt-exam');
      }
      if (typeof window.pushActiveExamHistoryGuard === 'function') {
        window.pushActiveExamHistoryGuard();
      }
      const cbtToastEl = document.getElementById('center-toast');
      if (cbtToastEl) cbtToastEl.style.display = 'none';
      if (typeof window.resetViewerAndExamScrollPositions === 'function') {
        window.resetViewerAndExamScrollPositions();
      }
      if (typeof window.renderCombinedExamSectionsBar === 'function') {
        window.renderCombinedExamSectionsBar();
      }
      window.scrollTo(0, 0);
      if (titleEl) titleEl.innerText = found.title || 'Active CBT Examination';
      if (candEl && portalState.currentUser) candEl.innerText = portalState.currentUser.name || 'Candidate';
      const candMetaEl = document.getElementById('cbt-candidate-meta');
      if (candMetaEl && portalState.currentUser) {
        const uBatch = portalState.currentUser.batch || portalState.currentUser.Batch || '';
        const uId = portalState.currentUser.userId || portalState.currentUser.UserID || '';
        candMetaEl.innerText = [uId, uBatch].filter(Boolean).join(' · ') || 'RP Skill CBT Examinee';
      }
      const candImgEl = document.getElementById('cbt-candidate-avatar-img');
      const sscHeaderAvatarEl = document.getElementById('cbt-ssc-header-avatar-img');
      const userPhoto = String(
        portalState.currentUser?.photoUrl ||
        portalState.currentUser?.PhotoUrl ||
        portalState.currentUser?.avatar ||
        portalState.currentUser?.preferences?.profilePhoto ||
        ''
      ).trim();
      const resolvedAvatar = userPhoto
        ? (typeof getUniversalUrl === 'function' ? getUniversalUrl(userPhoto, 'image') : userPhoto)
        : './logo.png';
      if (candImgEl) candImgEl.src = resolvedAvatar;
      if (sscHeaderAvatarEl) sscHeaderAvatarEl.src = resolvedAvatar;

      logPortalAction('START_CBT_EXAM', `Started CBT Exam: ${found.title} (${found.id})`);

      // 👉 Requirement #9: Support both Full Exam Timer and Sectional Timer (including Combined 2-in-1 Sections)
      const sections = getCbtOrderedSections(found);
      activeCbtSectionName = sections[0] || 'General';
      cbtSectionTimersMap = {};

      const liveWindowRemMins = (window.activeScheduledLiveTestEndTime && Date.now() < window.activeScheduledLiveTestEndTime)
        ? Math.max(0.5, (window.activeScheduledLiveTestEndTime - Date.now()) / 60000)
        : null;

      const resolveSafeFullMinutes = () => {
        const ruleMins = Number(found.durationMinutes || getCbtDurationFromEvaluationRules(found.examCategory, found.cbtEvalRuleKey) || 0);
        let baseMins = (isFinite(ruleMins) && ruleMins > 0) ? Math.max(1, ruleMins) : 30;
        if (overrideLiveMinutes && isFinite(Number(overrideLiveMinutes)) && Number(overrideLiveMinutes) > 0) {
          baseMins = Math.min(baseMins, Number(overrideLiveMinutes));
        }
        if (liveWindowRemMins !== null && liveWindowRemMins < baseMins) {
          baseMins = Math.max(0.5, liveWindowRemMins);
        }
        return baseMins;
      };

      if (found.cbtTimerMode === 'sectional') {
        const fallbackPerSec = Number(found.cbtPerSectionTiming || found.cbtDefaultSectionTime || 0);
        sections.forEach(sec => {
          const sampleQ = found.questions.find(q => (q.section || 'General') === sec);
          const secMins = (sampleQ && Number(sampleQ._groupTimeMinutes) > 0) ? Number(sampleQ._groupTimeMinutes) : fallbackPerSec;
          cbtSectionTimersMap[sec] = Math.max(0, Math.round(secMins * 60));
        });
        const totalSecSeconds = Object.values(cbtSectionTimersMap).reduce((a, b) => a + b, 0);
        const firstSecSeconds = cbtSectionTimersMap[activeCbtSectionName] || 0;
        if (totalSecSeconds <= 0 || firstSecSeconds <= 0) {
          const safeMins = resolveSafeFullMinutes();
          portalState.activeCbtTest.cbtTimerMode = 'full';
          portalState.activeCbtTest.durationMinutes = Math.round(safeMins);
          cbtSecondsLeft = Math.max(30, Math.round(safeMins * 60));
        } else {
          const cappedFirst = liveWindowRemMins !== null ? Math.min(firstSecSeconds, Math.max(30, Math.round(liveWindowRemMins * 60))) : firstSecSeconds;
          cbtSectionTimersMap[activeCbtSectionName] = cappedFirst;
          cbtSecondsLeft = cappedFirst;
          portalState.activeCbtTest.durationMinutes = Math.max(1, Math.round(totalSecSeconds / 60));
        }
      } else {
        const safeMins = resolveSafeFullMinutes();
        portalState.activeCbtTest.durationMinutes = Math.round(safeMins);
        cbtSecondsLeft = Math.max(30, Math.round(safeMins * 60));
      }

      const paintCbtTimerDisplay = (secsVal, isSectionalMode) => {
        const safeSecs = Math.max(0, Math.floor(Number(secsVal) || 0));
        const tEl = document.getElementById('cbt-timer-display');
        if (!tEl) return;
        if (isSectionalMode) {
          const m = Math.floor(safeSecs / 60);
          const s = safeSecs % 60;
          tEl.innerText = `Sec: ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        } else {
          const h = Math.floor(safeSecs / 3600);
          const m = Math.floor((safeSecs % 3600) / 60);
          const s = safeSecs % 60;
          tEl.innerText = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        const budgetEl = document.getElementById('cbt-time-budget-pill');
        if (budgetEl && portalState.activeCbtTest && Array.isArray(portalState.activeCbtTest.questions)) {
          const totalQ = portalState.activeCbtTest.questions.length;
          const ansQ = Object.values(cbtQuestionStatus || {}).filter((st) => st === 'answered' || st === 'answered_review').length;
          const durSec = Math.max(safeSecs, (Number(portalState.activeCbtTest.durationMinutes) || 20) * 60);
          const bud = computeCbtTimeBudget(totalQ, ansQ, safeSecs, durSec);
          if (bud.label) {
            const isDarkTheme = document.body.classList.contains('dark-mode') || document.documentElement.getAttribute('data-theme') === 'dark';
            budgetEl.style.display = 'inline-flex';
            budgetEl.textContent = bud.label;
            if (bud.status === 'tight') {
              budgetEl.style.background = isDarkTheme ? 'rgba(220,38,38,0.24)' : 'rgba(220,38,38,0.12)';
              budgetEl.style.color = isDarkTheme ? '#fecaca' : '#b91c1c';
              budgetEl.style.borderColor = isDarkTheme ? 'rgba(248,113,113,0.45)' : 'rgba(220,38,38,0.35)';
            } else if (bud.status === 'ahead') {
              budgetEl.style.background = isDarkTheme ? 'rgba(16,185,129,0.22)' : 'rgba(5,150,105,0.12)';
              budgetEl.style.color = isDarkTheme ? '#a7f3d0' : '#047857';
              budgetEl.style.borderColor = isDarkTheme ? 'rgba(52,211,153,0.45)' : 'rgba(5,150,105,0.35)';
            } else {
              budgetEl.style.background = isDarkTheme ? 'rgba(56,189,248,0.18)' : 'rgba(2,132,199,0.12)';
              budgetEl.style.color = isDarkTheme ? '#bae6fd' : '#0369a1';
              budgetEl.style.borderColor = isDarkTheme ? 'rgba(56,189,248,0.38)' : 'rgba(2,132,199,0.35)';
            }
          }
        }
      };

      // Immediately paint initial timer before first 1-second interval tick
      paintCbtTimerDisplay(cbtSecondsLeft, portalState.activeCbtTest.cbtTimerMode === 'sectional');

      if (portalState.cbtTimerInterval) clearInterval(portalState.cbtTimerInterval);
      // Preload & cache active CBT exam locally so the exam succeeds completely offline without clock hangs
      try {
        localStorage.setItem('rp_active_cbt_offline_bundle_v1', JSON.stringify({
          testId: portalState.activeCbtTest?.id || '',
          title: portalState.activeCbtTest?.title || '',
          savedAt: Date.now(),
          questionsCount: Array.isArray(portalState.activeCbtTest?.questions) ? portalState.activeCbtTest.questions.length : 0
        }));
      } catch (_cbtCacheErr) {}

      const getMonotonicMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      let lastTickPerfMs = getMonotonicMs();
      let cbtRemainderMs = 0;
      const liveEndRemainingAtStartMs = (window.activeScheduledLiveTestEndTime && window.activeScheduledLiveTestEndTime > Date.now())
        ? (window.activeScheduledLiveTestEndTime - Date.now())
        : null;
      const cbtStartPerfMs = lastTickPerfMs;

      if (portalState.cbtTimerInterval) {
        clearInterval(portalState.cbtTimerInterval);
        portalState.cbtTimerInterval = null;
      }
      portalState.cbtTimerInterval = setInterval(() => {
        try {
          if (!window.isCbtExamActive || !portalState.activeCbtTest) {
            clearInterval(portalState.cbtTimerInterval);
            portalState.cbtTimerInterval = null;
            return;
          }

          const nowPerf = getMonotonicMs();
          if (window.isCbtExamPaused || window.__examOfflinePaused) {
            lastTickPerfMs = nowPerf;
            if (window.activeScheduledLiveTestEndTime && Date.now() >= window.activeScheduledLiveTestEndTime) {
              window.isCbtExamPaused = false;
              clearInterval(portalState.cbtTimerInterval);
              portalState.cbtTimerInterval = null;
              showToast('⏰ Scheduled Live CBT Exam End Time Reached! Auto-submitting...');
              submitCbtExam(true);
            }
            return;
          }
          // Strictly monotonic delta immune to OS clock/NTP time changes and offline transitions
          const deltaMs = Math.max(0, Math.min(5000, nowPerf - lastTickPerfMs));
          lastTickPerfMs = nowPerf;
          cbtRemainderMs += deltaMs;
          if (cbtRemainderMs < 1000) return;

          const elapsedSec = Math.floor(cbtRemainderMs / 1000);
          cbtRemainderMs -= elapsedSec * 1000;

          const nowMs = Date.now();
          const liveDeltaSec = portalState.cbtCurrentQuestionEnteredAtMs > 0 ? Math.max(0, Math.round((nowMs - portalState.cbtCurrentQuestionEnteredAtMs) / 1000)) : 0;

          if ((liveEndRemainingAtStartMs !== null && (nowPerf - cbtStartPerfMs) >= liveEndRemainingAtStartMs) || (window.activeScheduledLiveTestEndTime && Date.now() >= window.activeScheduledLiveTestEndTime)) {
            clearInterval(portalState.cbtTimerInterval);
            portalState.cbtTimerInterval = null;
            showToast('⏰ Scheduled Live CBT Exam End Time Reached! Auto-submitting...');
            submitCbtExam(true);
            return;
          }

          if (portalState.activeCbtTest.cbtTimerMode === 'sectional') {
            const curSec = portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General';
            if (typeof cbtSectionTimersMap[curSec] !== 'number' || !Number.isFinite(cbtSectionTimersMap[curSec])) {
              cbtSectionTimersMap[curSec] = Math.max(0, Math.floor(Number(cbtSecondsLeft) || 0));
            }
            cbtSectionTimersMap[curSec] = Math.max(0, cbtSectionTimersMap[curSec] - elapsedSec);
            cbtSecondsLeft = cbtSectionTimersMap[curSec];
            paintCbtTimerDisplay(cbtSecondsLeft, true);

            const secTabBadges = document.querySelectorAll('#cbt-section-tabs [data-cbt-sec-timer]');
            secTabBadges.forEach((badgeEl) => {
              if (badgeEl.getAttribute('data-cbt-sec-timer') === curSec) {
                const mm = String(Math.floor(cbtSecondsLeft / 60)).padStart(2, '0');
                const ss = String(cbtSecondsLeft % 60).padStart(2, '0');
                badgeEl.textContent = `(${mm}:${ss})`;
              }
            });

            if (cbtSecondsLeft <= 0) {
              if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
              window.cbtSubmittedSectionsSet.add(String(curSec || 'General').trim().toLowerCase());
              const allSecs = getCbtOrderedSections(portalState.activeCbtTest);
              const nextSec = allSecs.find(sec => !window.cbtSubmittedSectionsSet.has(sec.toLowerCase()) && (cbtSectionTimersMap[sec] || 0) > 0);
              if (nextSec) {
                recordCurrentCbtQuestionTimeElapsed();
                const nextIdx = portalState.activeCbtTest.questions.findIndex(q => (String(q.section || 'General').trim() || 'General').toLowerCase() === nextSec.toLowerCase());
                activeCbtSectionName = nextSec;
                activeCbtQIndex = nextIdx >= 0 ? nextIdx : 0;
                cbtSecondsLeft = cbtSectionTimersMap[nextSec] || 0;
                paintCbtTimerDisplay(cbtSecondsLeft, true);
                showToast(`⏰ Section time up! Auto-switched to next section: ${nextSec}`);
                renderCbtQuestion();
              } else {
                clearInterval(portalState.cbtTimerInterval);
                portalState.cbtTimerInterval = null;
                submitCbtExam(true);
              }
            }
          } else {
            cbtSecondsLeft = Math.max(0, (Number(cbtSecondsLeft) || 0) - elapsedSec);
            paintCbtTimerDisplay(cbtSecondsLeft, false);
            if (cbtSecondsLeft <= 0) {
              clearInterval(portalState.cbtTimerInterval);
              portalState.cbtTimerInterval = null;
              submitCbtExam(true);
            }
          }
        } catch (tickErr) {
          console.warn('CBT timer tick warning:', tickErr);
        }
      }, 250);

      renderCbtSectionsBar();
      renderCbtQuestion();
      } catch (cbtStartErr) {
        console.error('CBT start error:', cbtStartErr);
        window.isCbtExamActive = false;
        if (portalState.cbtTimerInterval) clearInterval(portalState.cbtTimerInterval);
        document.body.classList.remove('cbt-exam-fullscreen-lock');
        if (typeof window.exitImmersiveFullscreenLock === 'function') window.exitImmersiveFullscreenLock('cbt-exam');
        const examSecEl = document.getElementById('cbt-active-interface');
        const catSecEl = document.getElementById('cbt-catalog-container');
        if (examSecEl) examSecEl.style.display = 'none';
        if (catSecEl) catSecEl.style.display = 'block';
        showToast('⚠️ Could not launch this CBT exam. Please check the test questions or evaluation rule.');
        return;
      }

  try { portalHooks.emit('afterCbtTestStart', ...arguments); } catch (_hk) {}
      } finally {
        if (typeof window.releaseMaterialOpenLock === 'function') window.releaseMaterialOpenLock(lockKey);
        if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();
      }
}

export function renderCurrentCbtQuestion() {
      const langSelect = document.getElementById('cbt-lang-select');
      if (langSelect) {
        activeCbtLang = langSelect.value === 'hi' ? 'HI' : 'EN';
      }
      renderCbtQuestion();
    }

export function renderCbtQuestion() {
      if (!portalState.activeCbtTest) return;
      syncGlobalCbtWindowState();
      const q = portalState.activeCbtTest.questions[activeCbtQIndex];
      if (!q) return;

      if (cbtQuestionStatus[activeCbtQIndex] === 'not_visited') {
        cbtQuestionStatus[activeCbtQIndex] = 'not_answered';
      }

      const qNumEl = document.getElementById('cbt-question-number-label') || document.getElementById('cbt-q-number-badge');
      const qTextEl = document.getElementById('cbt-question-text') || document.getElementById('cbt-q-text');
      const posBadge = document.getElementById('cbt-pos-marks-badge');
      const negBadge = document.getElementById('cbt-neg-marks-badge');
      const conceptBadge = document.getElementById('cbt-q-concept-tag-badge');
      const tcsLangLbl = document.getElementById('cbt-tcs-ion-q-lang-label');

      // TCS iON per-question language override or default exam language
      const effectiveQLang = (window.cbtPerQuestionLangOverride && window.cbtPerQuestionLangOverride[activeCbtQIndex])
        ? window.cbtPerQuestionLangOverride[activeCbtQIndex]
        : activeCbtLang;
      const isTcsModeNow = window._rpActiveCbtInterfaceTheme === 'tcs';
      if (tcsLangLbl) {
        tcsLangLbl.innerText = getCbtLanguageButtonLabel(effectiveQLang);
      }

      const normSec = String(q.section || '').trim().toLowerCase();
      const normOrig = String(q.originalSection || '').trim().toLowerCase();
      const origIsGeneric = !normOrig || normOrig === 'general' || /^section\s*\d+(?:\s*\([^)]*\))?$/i.test(normOrig);
      const origNote = (!origIsGeneric && normOrig !== normSec && !normSec.includes(normOrig)) ? ` · ${q.originalSection}` : '';
      const spentSoFar = cbtQuestionTimeSpentSecMap[activeCbtQIndex] || 0;
      if (qNumEl) {
        qNumEl.innerText = isTcsModeNow
          ? `Question No. ${activeCbtQIndex + 1}${origNote}`
          : `Question: ${activeCbtQIndex + 1} / ${portalState.activeCbtTest.questions.length}${origNote}`;
      }
      const timerPrefixEl = document.getElementById('cbt-timer-label-prefix');
      if (timerPrefixEl) {
        if (isTcsModeNow) {
          timerPrefixEl.textContent = 'Section Time';
        } else {
          const allSecNames = [...new Set(portalState.activeCbtTest.questions.map(item => String(item.section || 'General').trim() || 'General'))];
          const curSecLabel = String(q.section || activeCbtSectionName || 'General').trim() || 'General';
          const partIdx = Math.max(0, allSecNames.indexOf(curSecLabel));
          timerPrefixEl.textContent = `PART-${String.fromCharCode(65 + (partIdx % 26))} Time Left`;
        }
      }
      if (conceptBadge && typeof window.classifyCbtQuestionSubTopic === 'function') {
        try {
          conceptBadge.innerHTML = `<i class="fa-solid fa-tag"></i> ${escapeHtml(String(window.classifyCbtQuestionSubTopic(q) || q.section || 'General'))}`;
        } catch (_cErr) {}
      }
      const displayQ = formatCbtQuestionDisplay({
        q: String(q.qEn || q.q || ''),
        qHi: String(q.qHi || ''),
        passage: String(q.passageEn || q.passage || q.comprehension || q.context || q.clozePassage || q.direction || q.directions || ''),
        passageHi: String(q.passageHi || ''),
        options: Array.isArray(q.optionsEn) ? q.optionsEn : (q.options || []),
        optionsHi: Array.isArray(q.optionsHi) ? q.optionsHi : []
      }, effectiveQLang);

      const fullQText = displayQ.stemSecondary ? `${displayQ.stemPrimary}\n${displayQ.stemSecondary}` : displayQ.stemPrimary;
      const explicitPassage = displayQ.passageSecondary ? `${displayQ.passagePrimary}\n${displayQ.passageSecondary}` : displayQ.passagePrimary;

      let passageBodyText = explicitPassage;
      let questionStemText = fullQText;
      const adminSplitFlag = q.splitLayout === true ||
        q.splitView === true ||
        ['split', 'split_lr', 'lr', 'left_right', 'true', 'yes', '1'].includes(String(q.layout ?? q.splitLayout ?? '').trim().toLowerCase());

      if (adminSplitFlag && !passageBodyText) {
        const paraParts = fullQText.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
        if (paraParts.length >= 2) {
          questionStemText = paraParts.pop();
          passageBodyText = paraParts.join('\n\n');
        } else {
          const qSplitMatch = fullQText.match(/([\s\S]{100,}?)(\b(?:Select|Choose|Fill|Which|What|Who|Why|How|According\s+to|Find|Identify|Q\.\s*\d+|Question\s*:?)[\s\S]*)$/i);
          if (qSplitMatch && qSplitMatch[1] && qSplitMatch[2]) {
            passageBodyText = qSplitMatch[1].trim();
            questionStemText = qSplitMatch[2].trim();
          }
        }
      }

      const hasDetectedPassage = Boolean(passageBodyText);
      const shouldUseSplitView = adminSplitFlag;

      const layoutWrap = document.getElementById('cbt-q-content-layout');
      const passageTextEl = document.getElementById('cbt-passage-text');
      const passageHdrEl = document.getElementById('cbt-passage-pane-header');
      const optionsHdrEl = document.getElementById('cbt-options-pane-header');
      const splitSubQEl = document.getElementById('cbt-split-subquestion-text');

      if (layoutWrap) layoutWrap.classList.toggle('rp-cbt-split-active', shouldUseSplitView);

      const activeCbtFontSize = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mobile-test-font-size') || '16') || 16;

      if (shouldUseSplitView) {
        if (passageHdrEl) {
          passageHdrEl.style.display = 'flex';
          passageHdrEl.innerHTML = hasDetectedPassage
            ? '<i class="fa-solid fa-book-open"></i> Passage / Cloze Context'
            : '<i class="fa-solid fa-circle-question"></i> Question';
        }
        if (optionsHdrEl) {
          optionsHdrEl.style.display = 'flex';
          optionsHdrEl.innerHTML = hasDetectedPassage
            ? '<i class="fa-solid fa-list-ul"></i> Question &amp; Options'
            : '<i class="fa-solid fa-list-check"></i> Select Option';
        }
        if (hasDetectedPassage) {
          if (passageTextEl) {
            passageTextEl.style.display = 'block';
            passageTextEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
            passageTextEl.innerText = passageBodyText;
          }
          if (qTextEl) qTextEl.style.display = 'none';
          if (splitSubQEl) {
            splitSubQEl.style.display = 'block';
            splitSubQEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
            splitSubQEl.innerText = questionStemText;
          }
        } else {
          if (passageTextEl) passageTextEl.style.display = 'none';
          if (qTextEl) {
            qTextEl.style.display = 'block';
            qTextEl.innerText = fullQText;
            qTextEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
          }
          if (splitSubQEl) splitSubQEl.style.display = 'none';
        }
      } else {
        if (passageHdrEl) passageHdrEl.style.display = 'none';
        if (optionsHdrEl) optionsHdrEl.style.display = 'none';
        if (splitSubQEl) splitSubQEl.style.display = 'none';
        if (hasDetectedPassage && passageTextEl) {
          passageTextEl.style.display = 'block';
          passageTextEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
          passageTextEl.innerText = passageBodyText;
          if (qTextEl) {
            qTextEl.style.display = 'block';
            qTextEl.innerText = questionStemText;
            qTextEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
          }
        } else {
          if (passageTextEl) passageTextEl.style.display = 'none';
          if (qTextEl) {
            qTextEl.style.display = 'block';
            qTextEl.innerText = fullQText;
            qTextEl.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
          }
        }
      }

      if (posBadge) posBadge.innerText = portalState.activeCbtTest.positiveMarks !== undefined && portalState.activeCbtTest.positiveMarks !== null ? `+${portalState.activeCbtTest.positiveMarks}` : 'Rule Not Set';
      if (negBadge) negBadge.innerText = portalState.activeCbtTest.negativeMarks !== undefined && portalState.activeCbtTest.negativeMarks !== null ? `-${portalState.activeCbtTest.negativeMarks}` : 'Rule Not Set';

      const options = displayQ.options;
      const selectedOpt = cbtUserResponses[activeCbtQIndex];

      const optContainer = document.getElementById('cbt-options-list') || document.getElementById('cbt-options-container');
      if (optContainer) {
        optContainer.style.setProperty('font-size', activeCbtFontSize + 'px', 'important');
        optContainer.innerHTML = options.map((optItem, optIdx) => {
          const isChecked = selectedOpt === optIdx;
          const safeOptPrimary = escapeHtml(String(optItem?.primary ?? ''));
          const safeOptSecondary = optItem?.secondary ? escapeHtml(String(optItem.secondary)) : '';
          return `
            <label class="cbt-option-label" onclick="selectCbtOption(${optIdx})" style="display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 10px; border: 1.5px solid ${isChecked ? 'var(--primary)' : 'var(--border)'}; background: ${isChecked ? 'rgba(79,70,229,0.08)' : 'var(--background)'}; color: var(--secondary); cursor: pointer; font-weight: ${isChecked ? '700' : '500'}; font-size: ${activeCbtFontSize}px; line-height: 1.5; transition: all 0.15s;">
              <input type="radio" name="cbt_opt" ${isChecked ? 'checked' : ''} style="width: 17px; height: 17px; flex-shrink: 0; pointer-events: none;">
              <span class="cbt-option-text" style="font-size: ${activeCbtFontSize}px;"><strong>(${String.fromCharCode(65 + optIdx)})</strong> ${safeOptPrimary}${safeOptSecondary ? `<br><small style="color:var(--text-muted); font-weight:600;">${safeOptSecondary}</small>` : ''}</span>
            </label>
          `;
        }).join('');
      }

      try { updateCbtConfidenceButtonsUI(); } catch (_uErr) {}
      try { renderCbtSectionsBar(); } catch (_sErr) {}
      try { renderCbtPalette(); } catch (_pErr) {}
      try { initCbtQuestionSwipeAndScrollNavigation(); } catch (_gErr) {}
    }

let _lastCbtHorizontalNavAt = 0;

export function initCbtQuestionSwipeAndScrollNavigation() {
      const stageEl = document.getElementById('cbt-main-exam-screen') || document.querySelector('#view-cbttest .cbt-question-stage') || document.getElementById('cbt-q-content-layout');
      if (!stageEl || stageEl.dataset.cbtHorizNavBound === '1') return;
      stageEl.dataset.cbtHorizNavBound = '1';
      stageEl.style.touchAction = 'pan-y';

      let touchStartX = 0;
      let touchStartY = 0;
      let touchStartTime = 0;
      let touchIgnore = false;

      const isInsideHorizontallyScrollableChild = (target) => {
        if (!target || typeof target.closest !== 'function') return false;
        if (target.closest('input, textarea, select, [contenteditable="true"], #cbt-question-palette-grid')) return true;
        let node = target;
        while (node && node !== stageEl && node !== document.body) {
          if (node.scrollWidth > node.clientWidth + 8) {
            const style = window.getComputedStyle ? window.getComputedStyle(node) : null;
            const ox = style ? style.overflowX : '';
            if (ox === 'auto' || ox === 'scroll') return true;
          }
          node = node.parentElement;
        }
        return false;
      };

      const triggerCbtHorizontalStep = (dir) => {
        if (!portalState.activeCbtTest || !window.isCbtExamActive || window.isCbtExamPaused) return;
        const now = Date.now();
        if (now - _lastCbtHorizontalNavAt < 300) return;
        _lastCbtHorizontalNavAt = now;
        if (dir > 0) {
          if (typeof window.cbtSaveAndNext === 'function') window.cbtSaveAndNext();
        } else if (dir < 0) {
          cbtNavigatePrev();
        }
      };

      stageEl.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) {
          touchIgnore = true;
          return;
        }
        touchIgnore = isInsideHorizontallyScrollableChild(e.target);
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      }, { passive: true });

      stageEl.addEventListener('touchend', (e) => {
        if (touchIgnore || !e.changedTouches || e.changedTouches.length !== 1) return;
        const dt = Date.now() - touchStartTime;
        if (dt > 1000) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          // Swipe left (dx < 0) -> Next question; Swipe right (dx > 0) -> Previous question
          triggerCbtHorizontalStep(dx < 0 ? 1 : -1);
        }
      }, { passive: true });

      stageEl.addEventListener('wheel', (e) => {
        if (!portalState.activeCbtTest || !window.isCbtExamActive || window.isCbtExamPaused) return;
        if (e.ctrlKey || isInsideHorizontallyScrollableChild(e.target)) return;
        const absX = Math.abs(e.deltaX || 0);
        const absY = Math.abs(e.deltaY || 0);
        // Horizontal trackpad/wheel scroll or Shift+Wheel scroll
        if (absX >= 26 && absX > absY * 1.25) {
          e.preventDefault();
          triggerCbtHorizontalStep(e.deltaX > 0 ? 1 : -1);
        } else if (e.shiftKey && absY >= 26) {
          e.preventDefault();
          triggerCbtHorizontalStep(e.deltaY > 0 ? 1 : -1);
        }
      }, { passive: false });
    }

export function selectCbtOption(optIdx) {
      if (!portalState.activeCbtTest) return;
      if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
      const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
      if (window.cbtSubmittedSectionsSet.has(curSec.toLowerCase())) {
        showToast('🔒 All sections are submitted! Click "Submit Test" to finish and view your scorecard.');
        return;
      }
      cbtUserResponses[activeCbtQIndex] = optIdx;
      if (!cbtQuestionConfidenceMap[activeCbtQIndex]) {
        cbtQuestionConfidenceMap[activeCbtQIndex] = 'sure';
      }
      syncGlobalCbtWindowState();
      if (typeof window.captureActiveExamAutosave === 'function') {
        try { window.captureActiveExamAutosave(false); } catch (_saveErr) {}
      }
      renderCbtQuestion();
    }

export function cbtNavigatePrev() {
      if (!portalState.activeCbtTest) return;
      if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
      const sections = getCbtOrderedSections(portalState.activeCbtTest);
      const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
      const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
      let prevIdx = activeCbtQIndex - 1;
      while (prevIdx >= 0) {
        const candidateSec = String(portalState.activeCbtTest.questions[prevIdx]?.section || 'General').trim() || 'General';
        if (strictLock && candidateSec.toLowerCase() !== curSec.toLowerCase()) {
          prevIdx = -1;
          break;
        }
        if (!window.cbtSubmittedSectionsSet.has(candidateSec.toLowerCase())) break;
        prevIdx--;
      }
      if (prevIdx >= 0) {
        jumpToCbtQuestion(prevIdx);
      } else {
        showToast('ℹ️ You are on the first question of this section.');
      }

  try { portalHooks.emit('afterCbtNavigatePrev'); } catch (_hk) {}
}

export function cbtClearResponse() {
      if (!portalState.activeCbtTest) return;
      if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
      const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
      if (window.cbtSubmittedSectionsSet.has(curSec.toLowerCase())) {
        showToast('🔒 This section is already submitted. Click "Submit Test" to finish.');
        return;
      }
      delete cbtUserResponses[activeCbtQIndex];
      delete cbtQuestionConfidenceMap[activeCbtQIndex];
      cbtQuestionStatus[activeCbtQIndex] = 'not_answered';
      syncGlobalCbtWindowState();
      renderCbtQuestion();
    }

const _cbtSubmittedAttemptTokens = new Set();

export async function submitCbtExam(forceAutoSubmit = false) {
  if (window._rpCbtSubmitting) return;
  if (!portalState.activeCbtTest) return;
  const activeAttemptToken = String(window._rpActiveExamAttemptToken || window._rpCurrentAttemptToken || '').trim();
  if (activeAttemptToken && _cbtSubmittedAttemptTokens.has(activeAttemptToken)) {
    if (forceAutoSubmit !== true) showToast('This CBT exam has already been submitted.');
    return;
  }
  const activeLiveCheck = window.activeScheduledLiveTestObj || portalState.activeCbtTest._liveTestObj || null;
  const cbtCheckMatId = String(portalState.activeCbtTest.ID || portalState.activeCbtTest.id || '').trim();
  if (!activeLiveCheck && typeof window.canUserStartOrReattemptTest === 'function') {
    if (!window.canUserStartOrReattemptTest({
      materialId: cbtCheckMatId,
      title: portalState.activeCbtTest.title || portalState.activeCbtTest.Title,
      material: portalState.activeCbtTest,
      moduleType: 'cbttest',
      isSubmitting: true
    })) {
      return;
    }
  }
  if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
  const orderedSections = getCbtOrderedSections(portalState.activeCbtTest);
  const strictSectionLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, orderedSections);
  const isForce = forceAutoSubmit === true;
  if (!isForce && strictSectionLock && orderedSections.length > 1) {
    const submittedCount = orderedSections.filter(s => window.cbtSubmittedSectionsSet.has(s.toLowerCase())).length;
    if (submittedCount < orderedSections.length) {
      const rem = orderedSections.length - submittedCount;
      showToast(`🔒 Submit Test is locked until all sections are submitted (${submittedCount}/${orderedSections.length} done, ${rem} remaining). Click "Submit Section" first.`);
      return;
    }
  }
  const isPracticeModePre = Boolean(portalState.activeCbtTest.isPracticeSession);
  if (!isPracticeModePre && (!portalState.activeCbtTest.hasValidRule || portalState.activeCbtTest.positiveMarks === undefined || portalState.activeCbtTest.negativeMarks === undefined)) {
    if (typeof window.hideTestSubmissionProgressOverlay === 'function') window.hideTestSubmissionProgressOverlay();
    showToast('CBT Evaluation Rule is not configured for this exam. Please configure it in Admin -> Evaluation Rules.');
    return;
  }
  window._rpCbtSubmitting = true;
  if (activeAttemptToken) _cbtSubmittedAttemptTokens.add(activeAttemptToken);
  if (typeof window.markAttemptSubmittedLocally === 'function') {
    window.markAttemptSubmittedLocally({
      materialId: cbtCheckMatId,
      title: portalState.activeCbtTest.title || portalState.activeCbtTest.Title,
      moduleType: 'cbttest'
    });
  }
  const cbtSubmitBtns = ['cbt-bottom-submit-test-btn', 'cbt-palette-submit-btn']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  cbtSubmitBtns.forEach((b) => { b.disabled = true; });
  const _yieldCbtFrame = () => new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
  let _cbtSubmittedCompleted = false;
  try {
  try { portalHooks.emit('beforeCbtSubmit', ...arguments); } catch (_hk) {}

      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('Submitting CBT Exam...', 1, 'Locking your answers & stopping exam timer...');
      }
      await _yieldCbtFrame();

      if (portalState.cbtTimerInterval) clearInterval(portalState.cbtTimerInterval);
      if (typeof window.stopExamHallSynth === 'function') window.stopExamHallSynth();
      if (!portalState.activeCbtTest) return;
      recordCurrentCbtQuestionTimeElapsed();
      syncGlobalCbtWindowState();
      if (typeof window.clearActiveCbtExamDraft === 'function') {
        window.clearActiveCbtExamDraft(portalState.activeCbtTest.ID || portalState.activeCbtTest.id || '');
      }
      window.__lastSubmittedCbtTest = portalState.activeCbtTest;

      let correct = 0, wrong = 0, unattempted = 0;
      let sureCorrect = 0, sureWrong = 0, guessCorrect = 0, guessWrong = 0;
      let totalTimeCorrectSec = 0, totalTimeWrongSec = 0;
      let timeTrapCount = 0;
      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('Submitting CBT Exam...', 22, 'Evaluating your responses & calculating accuracy...');
      }

      const isPracticeMode = Boolean(portalState.activeCbtTest.isPracticeSession);
      const pos = isPracticeMode ? (Number(portalState.activeCbtTest.positiveMarks) || 1) : Number(portalState.activeCbtTest.positiveMarks);
      const neg = isPracticeMode ? (Number(portalState.activeCbtTest.negativeMarks) || 0) : Number(portalState.activeCbtTest.negativeMarks);
      const unattMark = portalState.activeCbtTest.unattemptedMarks !== undefined ? Number(portalState.activeCbtTest.unattemptedMarks) : 0;

      const reviewHtmlParts = [];
      let reviewHtml = '';
      const cbtQuestionsReview = [];
      const cbtQuestionsList = Array.isArray(portalState.activeCbtTest.questions) ? portalState.activeCbtTest.questions : [];
      const totalCbtQCount = Math.max(1, cbtQuestionsList.length);
      const cbtNowFn = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
      let cbtSliceStartMs = cbtNowFn();
      for (let idx = 0; idx < cbtQuestionsList.length; idx++) {
        const q = cbtQuestionsList[idx];
        const userAns = cbtUserResponses[idx];
        const qTimeSec = Math.max(1, cbtQuestionTimeSpentSecMap[idx] || 0);
        const confTag = cbtQuestionConfidenceMap[idx] || (userAns !== undefined ? 'sure' : 'none');
        const subTopicTag = typeof window.classifyCbtQuestionSubTopic === 'function' ? window.classifyCbtQuestionSubTopic(q) : (q.section || 'General');

        // Use real peer benchmarks only when provided; never fabricate batchAvgSec / topperSec
        const batchAvgSec = Number(q.batchAvgSec) > 0 ? Number(q.batchAvgSec) : null;
        const topperSec = Number(q.topperSec) > 0 ? Number(q.topperSec) : null;
        const isTimeTrap = batchAvgSec
          ? (qTimeSec > Math.max(32, Math.round(batchAvgSec * 1.45)) || (qTimeSec >= 25 && userAns !== q.correctIndex))
          : (qTimeSec >= 35 && userAns !== q.correctIndex);
        if (isTimeTrap) timeTrapCount++;

        cbtQuestionsReview.push({
          section: q.section || 'General',
          subTopic: subTopicTag,
          q: q.qEn || q.qHi || q.q || '',
          qEn: q.qEn || q.q || '',
          qHi: (q.qHi && q.qHi !== q.qEn) ? q.qHi : '',
          options: q.optionsEn || q.optionsHi || q.options || [],
          optionsHi: Array.isArray(q.optionsHi) ? q.optionsHi : [],
          correctAnswer: q.correctIndex,
          userChoice: userAns !== undefined ? userAns : -1,
          timeSpentSec: qTimeSec,
          batchAvgSec,
          topperSec,
          isTimeTrap,
          confidenceTag: confTag,
          explanation: q.explanation || q.shortcutTrick || '',
          shortcutTrick: q.shortcutTrick || ''
        });
        let statusBadge = '';
        if (userAns === undefined) {
          unattempted++;
          statusBadge = `<span style="color:#64748b; font-weight:800;">Unattempted (${unattMark}) • ⏱️ ${qTimeSec}s</span>`;
        } else if (userAns === q.correctIndex) {
          correct++;
          totalTimeCorrectSec += qTimeSec;
          if (confTag === 'guess') guessCorrect++;
          else sureCorrect++;
          statusBadge = `<span style="color:#16a34a; font-weight:800;">Correct (+${pos}) • ${confTag === 'guess' ? '🤔 50-50 Guess' : '✅ Sure Shot'} • ⏱️ ${qTimeSec}s</span>`;
        } else {
          wrong++;
          totalTimeWrongSec += qTimeSec;
          if (confTag === 'guess') guessWrong++;
          else sureWrong++;
          statusBadge = `<span style="color:#dc2626; font-weight:800;">Wrong (-${neg}) • ${confTag === 'guess' ? '🤔 50-50 Guess' : '✅ Sure Shot'} • ⏱️ ${qTimeSec}s</span>`;
        }

        const timeTrapBadgeHtml = isTimeTrap
          ? `<span style="background:rgba(225,29,72,0.12); color:#e11d48; border:1px solid rgba(225,29,72,0.35); padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:900;"><i class="fa-solid fa-triangle-exclamation"></i> TIME TRAP (${topperSec ? `${qTimeSec}s vs Topper ${topperSec}s` : `${qTimeSec}s spent`})</span>`
          : `<span style="background:rgba(16,185,129,0.12); color:#059669; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800;">⚡ Optimal Pace (${topperSec ? `${qTimeSec}s vs Topper ${topperSec}s` : `${qTimeSec}s`})</span>`;

        const shortcutNote = q.shortcutTrick || q.explanation || 'Use option elimination and core concept verification for rapid 12-second solving.';
        const safeSection = escapeHtml(q.section || 'General');
        const safeSubTopic = escapeHtml(subTopicTag);
        const safeQEn = escapeHtml(q.qEn || q.q || '');
        const safeQHi = q.qHi && q.qHi !== q.qEn ? escapeHtml(q.qHi) : '';
        const safeCorrectOpt = escapeHtml((q.optionsEn || q.options || [])[q.correctIndex] ?? '');
        const safeUserOpt = (userAns !== undefined && userAns !== q.correctIndex)
          ? escapeHtml((q.optionsEn || q.options || [])[userAns] ?? '')
          : '';
        const safeShortcutNote = escapeHtml(shortcutNote);

        const qStatusKey = userAns === undefined ? 'unattempted' : (userAns === q.correctIndex ? 'correct' : 'wrong');
        reviewHtmlParts.push(`
          <div class="rp-cbt-scorecard-q-card" data-q-status="${qStatusKey}" data-q-section="${safeSection}" style="padding: 14px; border-radius: 10px; border: 1px solid ${isTimeTrap ? 'rgba(225,29,72,0.45)' : 'var(--border)'}; margin-bottom: 12px; background: var(--background);">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong>Q.${idx + 1} (${safeSection})</strong>
                <span style="background:rgba(99,102,241,0.12); color:#4f46e5; padding:2px 8px; border-radius:999px; font-size:10.5px; font-weight:800;"><i class="fa-solid fa-tag"></i> ${safeSubTopic}</span>
                ${timeTrapBadgeHtml}
              </div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                ${statusBadge}
                <button type="button" id="cbt-scorecard-bm-btn-${idx}" class="btn btn-sm btn-secondary" onclick="bookmarkCbtQuestionFromScorecard(${idx}, this)" style="padding:3px 9px; font-size:11px; font-weight:800; border-color:#6366f1; color:#4f46e5;">
                  <i class="fa-regular fa-bookmark"></i> Bookmark MCQ
                </button>
              </div>
            </div>
            <div style="font-size:14px; font-weight:600; margin-bottom:8px;">${safeQEn}</div>
            ${safeQHi ? `<div style="font-size:12.5px; color:var(--text-muted); margin-bottom:8px;">🇮🇳 ${safeQHi}</div>` : ''}
            <div style="font-size:12px; color:#16a34a; font-weight:700;">✔ Correct Option: (${String.fromCharCode(65 + q.correctIndex)}) ${safeCorrectOpt}</div>
            ${userAns !== undefined && userAns !== q.correctIndex ? `<div style="font-size:12px; color:#dc2626; font-weight:700;">✖ Your Answer: (${String.fromCharCode(65 + userAns)}) ${safeUserOpt}</div>` : ''}
            <div style="display:flex; gap:14px; flex-wrap:wrap; font-size:11px; font-weight:700; color:var(--secondary); background:var(--surface); padding:6px 10px; border-radius:8px; border:1px solid var(--border); margin-top:8px;">
              <span>⏱️ Time Spent: <strong>${qTimeSec}s</strong></span>
              ${batchAvgSec ? `<span>👥 Batch Avg: <strong>${batchAvgSec}s</strong></span>` : ''}
              ${topperSec ? `<span style="color:#059669;">🏆 Topper #1 Time: <strong>${topperSec}s</strong></span>` : ''}
            </div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:8px; padding:8px 10px; background:rgba(79,70,229,0.05); border-left:3px solid #4f46e5; border-radius:6px;">
              <strong>💡 Concept Solution &amp; Shortcut Trick:</strong> ${safeShortcutNote}
            </div>
          </div>
        `);
        if ((idx + 1) % 10 === 0 || idx === cbtQuestionsList.length - 1) {
          if (typeof window.showTestSubmissionProgressOverlay === 'function') {
            const evalPct = Math.min(72, 24 + Math.round(((idx + 1) / totalCbtQCount) * 48));
            window.showTestSubmissionProgressOverlay('Submitting CBT Exam...', evalPct, `Evaluating question ${idx + 1} of ${cbtQuestionsList.length}...`);
          }
          if (idx < cbtQuestionsList.length - 1 && (cbtNowFn() - cbtSliceStartMs) >= 12) {
            await _yieldCbtFrame();
            cbtSliceStartMs = cbtNowFn();
          }
        }
      }
      reviewHtml = reviewHtmlParts.join('');
      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('Submitting CBT Exam...', 84, 'Generating section analytics & scorecard...');
      }
      await _yieldCbtFrame();

      const netScore = Math.max(0, (correct * pos) - (wrong * neg) + (unattempted * unattMark)).toFixed(2);
      const maxMarks = (portalState.activeCbtTest.questions.length * pos).toFixed(2);
      const passingThreshold = portalState.activeCbtTest.passingMarks !== undefined && portalState.activeCbtTest.passingMarks !== null && portalState.activeCbtTest.passingMarks !== ''
        ? Number(portalState.activeCbtTest.passingMarks)
        : 0;
      const isPassedCbt = passingThreshold > 0 ? parseFloat(netScore) >= passingThreshold : true;
      const attempted = correct + wrong;
      const accuracy = attempted > 0 ? ((correct / attempted) * 100).toFixed(1) : '0.0';
      const elapsedMins = window.cbtExamStartedAtMs ? Math.max(0.1, ((Date.now() - window.cbtExamStartedAtMs) / 60000)).toFixed(2) : (portalState.activeCbtTest.durationMinutes || 0);
      const avgTimeCorrect = correct > 0 ? Math.round(totalTimeCorrectSec / correct) : 0;
      const avgTimeWrong = wrong > 0 ? Math.round(totalTimeWrongSec / wrong) : 0;
      const guessNetMarksImpact = ((guessCorrect * pos) - (guessWrong * neg)).toFixed(2);

      const activeLiveTestObj = window.activeScheduledLiveTestObj
        || (portalState.activeCbtTest && portalState.activeCbtTest._liveTestObj)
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

      // Auto-record every wrong CBT question directly into My Saved MCQs & Error Logbook
      let autoLoggedWrongCount = 0;
      if (typeof window.recordWrongCbtQuestionsToLogbook === 'function') {
        autoLoggedWrongCount = window.recordWrongCbtQuestionsToLogbook(
          portalState.activeCbtTest,
          cbtUserResponses,
          cbtQuestionConfidenceMap
        );
      }

      const examSec = document.getElementById('cbt-active-interface') || document.getElementById('cbt-exam-interface');
      const resSec = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
      // Hide CBT interface FIRST so exitImmersiveFullscreenLock sees stillActive === false and cleanly restores scroll/chrome!
      if (examSec) {
        examSec.style.display = 'none';
        examSec.classList.remove('cbt-fullscreen-active');
      }
      window.isCbtExamActive = false;
      window.activeScheduledLiveTestEndTime = null;
      window.activeScheduledLiveTestObj = null;
      if (typeof window.stopExamProctoringMonitor === 'function') {
        try { window.stopExamProctoringMonitor(); } catch (_p) {}
      }
      document.body.classList.remove('cbt-exam-fullscreen-lock');
      if (typeof window.exitImmersiveFullscreenLock === 'function') {
        window.exitImmersiveFullscreenLock('cbt-exam');
      }
      document.documentElement.classList.remove('rp-scroll-locked');
      document.documentElement.style.overflow = '';
      document.body.classList.remove('immersive-fullscreen-lock');
      if (typeof window.exitExamNativeFullscreen === 'function') {
        window.exitExamNativeFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }

      const safeTestTitle = escapeHtml(portalState.activeCbtTest.title || 'CBT Mock Test');
      const cbtHistoryId = `CBT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const cbtMatId = String(portalState.activeCbtTest.ID || portalState.activeCbtTest.id || '').trim();
      const resolvedCbtLiveId = activeLiveTestObj ? (activeLiveTestObj.id || 'LIVE') : undefined;
      const cbtHistoryRecord = {
        historyId: cbtHistoryId,
        HistoryID: cbtHistoryId,
        materialId: cbtMatId,
        MaterialID: cbtMatId,
        userId: portalState.currentUser ? portalState.currentUser.userId : 'GUEST',
        userName: portalState.currentUser ? portalState.currentUser.name : 'Candidate',
        batch: portalState.currentUser ? (portalState.currentUser.batch || 'General') : 'General',
        isCbtExam: true,
        isLiveTest: Boolean(activeLiveTestObj),
        IsLiveTest: Boolean(activeLiveTestObj),
        examCategory: activeLiveTestObj ? 'live_cbt' : 'cbt',
        ExamCategory: activeLiveTestObj ? 'Live Test (CBT MCQ Exam)' : 'cbt',
        testType: 'cbttest',
        tabType: 'cbttest',
        sourceType: 'cbt',
        examName: `CBT Exam: ${portalState.activeCbtTest.title}`,
        ExamName: `CBT Exam: ${portalState.activeCbtTest.title}`,
        passageTitle: (activeLiveTestObj && activeLiveTestObj.title) ? activeLiveTestObj.title : (portalState.activeCbtTest.examCategory || 'SSC CBT Mock'),
        PassageTitle: (activeLiveTestObj && activeLiveTestObj.title) ? activeLiveTestObj.title : (portalState.activeCbtTest.examCategory || 'SSC CBT Mock'),
        timeDuration: `${portalState.activeCbtTest.durationMinutes || 0} Mins`,
        TimeDuration: `${portalState.activeCbtTest.durationMinutes || 0} Mins`,
        timeUsed: `${elapsedMins} mins`,
        TimeUsed: `${elapsedMins} mins`,
        typingDate: getLocalDateString(),
        date: getLocalDateString(),
        Date: new Date().toISOString(),
        submissionTime: new Date().toLocaleTimeString(),
        grossSpeed: 0,
        netSpeed: 0,
        totalWord: portalState.activeCbtTest.questions.length,
        TotalWord: portalState.activeCbtTest.questions.length,
        correctWords: correct,
        CorrectWords: correct,
        correctCount: correct,
        wrongCount: wrong,
        unansweredCount: unattempted,
        accuracyPercentage: accuracy,
        AccuracyPercentage: accuracy,
        marksObtained: netScore,
        MarksObtained: netScore,
        totalMarks: maxMarks,
        TotalMarks: maxMarks,
        wrongTyped: wrong,
        WrongTyped: wrong,
        wordLeft: unattempted,
        WordLeft: unattempted,
        status: isPassedCbt ? 'PASSED' : 'COMPLETED',
        Status: isPassedCbt ? 'PASSED' : 'COMPLETED',
        userTranscription: `Attempted: ${attempted}/${portalState.activeCbtTest.questions.length} | Correct: ${correct} (+${pos}) | Wrong: ${wrong} (-${neg}) | Unanswered: ${unattempted} | Net Score: ${netScore}/${maxMarks} (Passing: ${passingThreshold})`,
        referenceText: portalState.activeCbtTest.questions.map((q, i) => `Q${i + 1}: ${q.qEn || q.qHi || q.q || ''} [Correct Ans: ${(q.optionsEn || q.optionsHi || q.options || [])[q.correctIndex] ?? ''}]`).join('\n'),
        cbtQuestionsReview: cbtQuestionsReview,
        cbtAnalytics: {
          sureCorrect,
          sureWrong,
          guessCorrect,
          guessWrong,
          avgTimeCorrect,
          avgTimeWrong
        },
        liveTestId: resolvedCbtLiveId,
        LiveTestID: resolvedCbtLiveId,
        LiveTestId: resolvedCbtLiveId,
        attemptToken: activeAttemptToken || cbtHistoryId,
        AttemptToken: activeAttemptToken || cbtHistoryId,
        reattemptLocked: typeof window.isReattemptLockedAfterAttempt === 'function'
          ? window.isReattemptLockedAfterAttempt({
              liveTest: activeLiveTestObj,
              materialId: cbtCheckMatId,
              material: portalState.activeCbtTest,
              moduleType: 'cbttest',
            })
          : false,
        liveResultDisplayMode: liveResultDisplayMode,
        liveResultPublishTimeMs: liveResultPublishTimeMs
      };
      window._lastSubmittedCbtRecord = cbtHistoryRecord;
      window._rpLastCbtLiveOriginTab = activeLiveTestObj
        ? (activeLiveTestObj._originTab || window.lastOriginTabBeforeTest || 'livetests')
        : '';
      const backBtnLabel = activeLiveTestObj
        ? (window._rpLastCbtLiveOriginTab === 'dashboard' ? 'Back to Dashboard' : 'Back to Live Tests')
        : 'Back to CBT Mock Catalog';

      if (resSec) {
        resSec.style.display = 'block';
        if (liveResultPublishTimeMs > 0 && Date.now() < liveResultPublishTimeMs) {
          const pubStr = escapeHtml(new Date(liveResultPublishTimeMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
          resSec.innerHTML = `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:36px 24px; text-align:center; background:var(--surface); border:2px solid var(--primary); border-radius:16px;">
              <h3 style="color:var(--primary); margin-bottom:8px;">🔴 Live CBT Exam Submitted!</h3>
              <p style="font-size:14px; color:var(--text-muted); margin-bottom:14px;">Your responses for <strong>${safeTestTitle}</strong> have been saved.</p>
              <div style="background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.4); color:#b45309; padding:12px 18px; border-radius:10px; font-size:13px; font-weight:700; margin-bottom:18px;">
                🔒 As configured by Admin Panel, the CBT Scorecard &amp; Solutions will be displayed at: <strong>${pubStr}</strong>
              </div>
              <button class="btn btn-primary" onclick="exitCbtExam()"><i class="fa-solid fa-arrow-left"></i> ${backBtnLabel}</button>
            </div>
          `;
        } else {
          const cbtSectionSecondsMap = {};
          const cbtAnswerMap = {};
          (cbtQuestionsReview || []).forEach((qr, qIdx) => {
            const secName = String(qr?.section || 'General').trim() || 'General';
            cbtSectionSecondsMap[secName] = (cbtSectionSecondsMap[secName] || 0) + Math.max(0, Number(qr?.timeSpentSec || 0));
            if (qr && qr.userChoice !== undefined && qr.userChoice !== null && qr.userChoice !== -1) {
              cbtAnswerMap[qIdx] = qr.userChoice;
            }
          });
          const negPerWrong = Math.max(0, Number(portalState.activeCbtTest?.negativeMarks ?? 0.25) || 0);
          const sectionBreakdown = computeCbtSectionTimeAnalytics(cbtQuestionsReview, cbtAnswerMap, cbtSectionSecondsMap).map((sb) => {
            const wrongCnt = Math.max(0, Number(sb.attempted || 0) - Number(sb.correct || 0));
            const negLost = Number((wrongCnt * negPerWrong).toFixed(2));
            return { ...sb, wrong: wrongCnt, negativeMarksLost: negLost };
          });
          const allHistPool = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [];
          const peerPool = Array.isArray(portalState.globalData?.history) && portalState.globalData.history.length > 0
            ? portalState.globalData.history
            : (Array.isArray(portalState.globalData?.cbtLeaderboard) ? portalState.globalData.cbtLeaderboard : []);
          const myBatchStr = portalState.currentUser?.batch || 'RP-Trail';
          const myUidStr = portalState.currentUser?.userId || 'GUEST';
          const combinedHist = [...peerPool, ...allHistPool];
          const seenHistSigs = new Set();
          const peerCbtRows = [];
          combinedHist.forEach((h) => {
            if (!h || !String(h.TestType || h.testType || h.ExamName || h.examName || '').toLowerCase().includes('cbt')) return;
            const rUid = String(h.UserID || h.userId || '').trim();
            const rSig = String(h.HistoryID || h.historyId || `${rUid.toLowerCase()}|${h.Date || h.date || ''}|${h.MarksObtained ?? ''}`);
            if (seenHistSigs.has(rSig)) return;
            seenHistSigs.add(rSig);
            peerCbtRows.push({
              userId: rUid,
              batch: String(h.Batch || h.batch || 'RP-Trail'),
              score: Number(h.MarksObtained ?? h.marksObtained ?? h.AccuracyPercentage ?? 0)
            });
          });
          peerCbtRows.push({
            userId: String(myUidStr),
            batch: String(myBatchStr),
            score: Number(netScore || 0)
          });
          const distinctPeerCount = new Set(peerCbtRows.map(r => String(r.userId || '').toLowerCase()).filter(Boolean)).size;
          const percentileInfo = computeBatchAndAllIndiaPercentile(peerCbtRows, String(myUidStr), String(myBatchStr));
          const weakestSec = sectionBreakdown.reduce((w, s) => (!w || (s.attempted > 0 && s.accuracyPct < w.accuracyPct)) ? s : w, null);
          const slowestSec = sectionBreakdown.reduce((w, s) => (!w || s.avgSecPerQuestion > w.avgSecPerQuestion) ? s : w, null);
          const secInsightParts = [];
          if (slowestSec && slowestSec.avgSecPerQuestion > 0) {
            secInsightParts.push(`Slowest pace: <strong>${escapeHtml(slowestSec.section)}</strong> (${slowestSec.avgSecPerQuestion}s/Q)`);
          }
          if (weakestSec && weakestSec.attempted > 0) {
            secInsightParts.push(`Needs accuracy focus: <strong>${escapeHtml(weakestSec.section)}</strong> (${weakestSec.accuracyPct}%)`);
          }
          const secTableHtml = sectionBreakdown.length > 0 ? `
            <div style="width:100%; max-width:780px; text-align:left; margin-top:6px; border:1px solid var(--border); border-radius:10px; overflow:hidden; background:var(--background);">
              <div style="padding:8px 12px; font-size:12px; font-weight:800; color:var(--secondary); border-bottom:1px solid var(--border);"><i class="fa-solid fa-stopwatch" style="color:var(--primary);"></i> Section-Wise Time Management &amp; Accuracy Analytics</div>
              <div style="overflow-x:auto;">
                <table style="width:100%; border-collapse:collapse; font-size:11.5px;">
                  <thead><tr style="background:var(--surface); border-bottom:1px solid var(--border);"><th style="padding:6px 10px;">Section</th><th style="padding:6px 10px;">Time Spent</th><th style="padding:6px 10px;">Avg / Q</th><th style="padding:6px 10px;">Attempted</th><th style="padding:6px 10px;">Correct</th><th style="padding:6px 10px;">Wrong</th><th style="padding:6px 10px;">Neg Marks Lost</th><th style="padding:6px 10px;">Accuracy</th></tr></thead>
                  <tbody>
                    ${sectionBreakdown.map((sb) => `<tr style="border-bottom:1px solid var(--border);"><td style="padding:6px 10px; font-weight:700;">${escapeHtml(sb.section)}</td><td class="mono-num" style="padding:6px 10px; color:var(--primary); font-weight:800; font-variant-numeric:tabular-nums;">${sb.timeMinutes} min (${sb.timeSeconds}s)</td><td class="mono-num" style="padding:6px 10px; font-variant-numeric:tabular-nums;">${sb.avgSecPerQuestion}s</td><td class="mono-num" style="padding:6px 10px; font-variant-numeric:tabular-nums;">${sb.attempted}/${sb.totalQuestions}</td><td class="mono-num" style="padding:6px 10px; color:#059669; font-weight:700; font-variant-numeric:tabular-nums;">${sb.correct}</td><td class="mono-num" style="padding:6px 10px; color:#dc2626; font-weight:700; font-variant-numeric:tabular-nums;">${sb.wrong}</td><td class="mono-num" style="padding:6px 10px; color:#b91c1c; font-weight:800; font-variant-numeric:tabular-nums;">-${sb.negativeMarksLost}</td><td class="mono-num" style="padding:6px 10px; font-weight:800; font-variant-numeric:tabular-nums;">${sb.accuracyPct}%</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
              ${secInsightParts.length > 0 ? `<div style="padding:7px 12px; font-size:11px; color:var(--text-muted); border-top:1px solid var(--border); background:var(--surface);">${secInsightParts.join(' · ')}</div>` : ''}
            </div>
            ${(() => {
              const chartRows = buildCbtSectionChartRows(sectionBreakdown);
              if (!chartRows.length) return '';
              return `<div style="width:100%; max-width:780px; text-align:left; margin-top:4px; border:1px solid var(--border); border-radius:10px; padding:10px 12px; background:var(--background); display:flex; flex-direction:column; gap:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11.5px; font-weight:800; color:var(--secondary);">
                  <span><i class="fa-solid fa-chart-bar" style="color:var(--primary);"></i> Section-Wise Accuracy vs Pace</span>
                  <span style="font-size:10.5px; font-weight:700; color:var(--text-muted);">Top bar: Accuracy % · Bottom bar: Avg seconds/Q</span>
                </div>
                ${chartRows.map((cr) => {
                  const accColor = cr.accuracyPct >= 75 ? '#10b981' : (cr.accuracyPct >= 50 ? '#f59e0b' : '#ef4444');
                  return `<div style="display:flex; flex-direction:column; gap:3px;">
                    <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; color:var(--secondary);">
                      <span>${escapeHtml(cr.section)}</span>
                      <span class="mono-num" style="color:var(--text-muted);">${cr.accuracyPct}% acc · ${cr.avgSecPerQuestion}s/Q</span>
                    </div>
                    <div style="height:6px; border-radius:999px; background:rgba(148,163,184,0.2); overflow:hidden;">
                      <div style="height:100%; width:${cr.accuracyPct}%; background:${accColor}; border-radius:999px;"></div>
                    </div>
                    <div style="height:5px; border-radius:999px; background:rgba(148,163,184,0.16); overflow:hidden;">
                      <div style="height:100%; width:${cr.speedBarPct}%; background:#3b82f6; border-radius:999px;"></div>
                    </div>
                  </div>`;
                }).join('')}
              </div>`;
            })()}` : '';
          const hasPeerBenchmarks = distinctPeerCount > 1;
          const percentileHtml = hasPeerBenchmarks ? `
            <div style="display:flex; gap:10px; flex-wrap:wrap; justify-content:center; width:100%; max-width:680px;">
              <div style="flex:1 1 200px; padding:8px 12px; border-radius:9px; background:rgba(37,99,235,0.08); border:1px solid rgba(37,99,235,0.25); font-size:12px;">
                <div style="color:var(--text-muted); font-size:10.5px; font-weight:700;">BATCH RANK (${escapeHtml(myBatchStr)})</div>
                <strong style="color:var(--primary); font-size:14px;">#${percentileInfo.batchRank} of ${percentileInfo.batchTotal} · ${percentileInfo.batchPercentile}%ile</strong>
              </div>
              <div style="flex:1 1 200px; padding:8px 12px; border-radius:9px; background:rgba(16,185,129,0.09); border:1px solid rgba(16,185,129,0.28); font-size:12px;">
                <div style="color:var(--text-muted); font-size:10.5px; font-weight:700;">ALL-INDIA PORTAL PERCENTILE</div>
                <strong style="color:#059669; font-size:14px;">#${percentileInfo.allIndiaRank} of ${percentileInfo.allIndiaTotal} · ${percentileInfo.allIndiaPercentile}%ile</strong>
              </div>
            </div>` : `
            <div style="display:flex; gap:10px; flex-wrap:wrap; justify-content:center; width:100%; max-width:680px;">
              <div style="flex:1 1 260px; padding:8px 12px; border-radius:9px; background:rgba(37,99,235,0.08); border:1px solid rgba(37,99,235,0.25); font-size:12px;">
                <div style="color:var(--text-muted); font-size:10.5px; font-weight:700;">PERSONAL ATTEMPT STANDING (${escapeHtml(myBatchStr)})</div>
                <strong style="color:var(--primary); font-size:14px;">#${percentileInfo.allIndiaRank} across ${percentileInfo.allIndiaTotal} personal attempt(s)</strong>
              </div>
            </div>`;
          const liveCbtQual = evaluateExamQualification({
            examName: portalState.activeCbtTest?.title || 'CBT Mock Exam',
            examCategory: 'cbt',
            status: isPassedCbt ? 'PASSED' : 'COMPLETED',
            marksObtained: netScore,
            totalMarks: maxMarks,
            accuracyPct: accuracy,
            isCbt: true
          });
          resSec.innerHTML = `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; padding:30px 22px; text-align:center; background:var(--surface); border:1.5px solid var(--border); border-radius:16px; gap:12px;">
              <div style="width:58px; height:58px; border-radius:50%; background:rgba(16,185,129,0.14); color:#059669; display:flex; align-items:center; justify-content:center; font-size:26px;">
                <i class="fa-solid fa-square-poll-vertical"></i>
              </div>
              <h3 style="margin:0; color:var(--secondary);">${safeTestTitle} — Submitted!</h3>
              <div style="font-size:14px; font-weight:800; color:var(--primary);">Score: ${netScore} / ${maxMarks} Marks • Correct: ${correct} • Wrong: ${wrong} • Unattempted: ${unattempted}</div>
              <div class="rp-qual-banner ${liveCbtQual.qualified ? 'is-qualified' : 'is-needs-practice'}" style="width:100%; max-width:680px; text-align:left;">
                <span class="rp-qual-status-label">
                  <i class="fa-solid ${liveCbtQual.qualified ? 'fa-circle-check' : 'fa-circle-exclamation'}" aria-hidden="true"></i>
                  <span>${escapeHtml(liveCbtQual.badgeTitle)}</span>
                </span>
                <span class="rp-qual-benchmark-meta">${escapeHtml(liveCbtQual.benchmarkLabel)} · ${escapeHtml(liveCbtQual.detailText)}</span>
              </div>
              ${percentileHtml}
              ${secTableHtml}
              <div style="display:flex; gap:10px; flex-wrap:wrap; justify-content:center; margin-top:4px;">
                <button type="button" class="btn btn-primary" onclick="if(window._lastSubmittedCbtRecord && typeof window.openTestComparison==='function') window.openTestComparison(window._lastSubmittedCbtRecord);">
                  <i class="fa-solid fa-file-invoice"></i> View Official CBT Scorecard
                </button>
                ${(wrong + unattempted) > 0 ? `<button type="button" class="btn" style="background:#d97706; color:#fff; border:none; font-weight:800;" onclick="window.launchCbtMistakesOnlyRetest && window.launchCbtMistakesOnlyRetest();">
                  <i class="fa-solid fa-rotate-right"></i> Re-Test Wrong &amp; Skipped (${wrong + unattempted})
                </button>` : ''}
                <button type="button" class="btn btn-success" onclick="if(window._lastSubmittedCbtRecord && typeof window.triggerSubmittedCbtPdf==='function') window.triggerSubmittedCbtPdf('download');">
                  <i class="fa-solid fa-file-pdf"></i> Download CBT PDF (With Solutions)
                </button>
                <button type="button" class="btn btn-secondary" onclick="if(window._lastSubmittedCbtRecord && typeof window.triggerSubmittedCbtPdf==='function') window.triggerSubmittedCbtPdf('email');">
                  <i class="fa-solid fa-envelope"></i> Email CBT PDF
                </button>
                <button type="button" class="btn btn-secondary" onclick="exitCbtExam()">
                  <i class="fa-solid fa-arrow-left"></i> ${backBtnLabel}
                </button>
              </div>
            </div>
          `;
          if (activeLiveTestObj && activeLiveTestObj._isCombinedStage && typeof window.advanceCombinedLiveTestStage === 'function') {
            if (typeof window.hideTestSubmissionProgressOverlay === 'function') {
              window.hideTestSubmissionProgressOverlay();
            }
            const hasNextStage = window.advanceCombinedLiveTestStage({
              stageTitle: cbtHistoryRecord.examName,
              testType: 'cbttest',
              marksObtained: netScore,
              totalMarks: maxMarks
            });
            if (hasNextStage) return;
          }
          if (typeof window.openTestComparison === 'function') {
            setTimeout(() => window.openTestComparison(cbtHistoryRecord), 180);
          }
        }
      }

      if (typeof checkAndTriggerHighScoreNotification === 'function') {
        checkAndTriggerHighScoreNotification(cbtHistoryRecord, true);
      }
      if (typeof window.cacheTestAttemptTranscripts === 'function') {
        window.cacheTestAttemptTranscripts(cbtHistoryRecord);
      }

      portalState.allTestHistoryList.unshift(cbtHistoryRecord);
      if (portalState.globalData && Array.isArray(portalState.globalData.history)) portalState.globalData.history.unshift(cbtHistoryRecord);
      if (portalState.globalData && Array.isArray(portalState.globalData.userHistory)) portalState.globalData.userHistory.unshift(cbtHistoryRecord);
      if (activeLiveTestObj && typeof window.recordUserLiveTestAttempt === 'function') {
        window.recordUserLiveTestAttempt(activeLiveTestObj, cbtHistoryRecord);
        if (typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere();
        if (typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab();
      }
      const compactCbtReview = Array.isArray(cbtQuestionsReview)
        ? cbtQuestionsReview.map((qr, idx) => ({
            qIndex: qr.qIndex !== undefined ? qr.qIndex : idx,
            id: qr.id || (`Q-${idx + 1}`),
            section: qr.section,
            subTopic: qr.subTopic,
            qText: String(qr.qText || qr.q || qr.qEn || '').slice(0, 600),
            options: Array.isArray(qr.options) ? qr.options.map((o) => String(o || '').slice(0, 220)) : [],
            correctIndex: qr.correctIndex !== undefined ? qr.correctIndex : qr.correctAnswer,
            userChoice: qr.userChoice,
            timeSpentSec: qr.timeSpentSec,
            confidenceTag: qr.confidenceTag,
            explanation: String(qr.explanation || '').slice(0, 600)
          }))
        : [];
      const cbtSavePayload = {
        ...cbtHistoryRecord,
        referenceText: String(cbtHistoryRecord.referenceText || '-').slice(0, 40000),
        cbtQuestionsReview: compactCbtReview,
        userEmail: (portalState.currentUser && portalState.currentUser.email) ? String(portalState.currentUser.email).trim() : '',
        batch: cbtHistoryRecord.batch || (portalState.currentUser ? (portalState.currentUser.batch || '') : ''),
        sendResultPdf: false,
        _keepAliveOnNav: true
      };
      try {
        localStorage.setItem('steno_pending_submission', JSON.stringify({
          ...cbtSavePayload,
          cbtQuestionsReview: compactCbtReview.slice(0, 120)
        }));
      } catch (_cbtLsErr) {}

      logPortalAction('SUBMIT_CBT_EXAM', `Submitted CBT Exam: ${portalState.activeCbtTest.title} | Score: ${netScore}/${maxMarks}`);

      if (typeof window.startSlowBackendGuard === 'function') window.startSlowBackendGuard('cbt-submit');
      const cbtSavePromise = apiCall('saveTestHistory', cbtSavePayload, true).then((res) => {
        if (res && res.duplicateBlocked) {
          try { localStorage.removeItem('steno_pending_submission'); } catch (_rmErr) {}
          portalState.allTestHistoryList = portalState.allTestHistoryList.filter(r => String(r.HistoryID || r.historyId || '') !== cbtHistoryId);
          if (portalState.globalData && Array.isArray(portalState.globalData.history)) {
            portalState.globalData.history = portalState.globalData.history.filter(r => String(r.HistoryID || r.historyId || '') !== cbtHistoryId);
          }
          if (portalState.globalData && Array.isArray(portalState.globalData.userHistory)) {
            portalState.globalData.userHistory = portalState.globalData.userHistory.filter(r => String(r.HistoryID || r.historyId || '') !== cbtHistoryId);
          }
          if (typeof renderTestHistoryTable === 'function') renderTestHistoryTable();
          showToast(res.message || 'This test has already been submitted and is locked against multiple submissions.');
          return res;
        }
        if (res && res.success) {
          try { localStorage.removeItem('steno_pending_submission'); } catch (_rmErr) {}
          if (res.isNewHighScore && typeof pushAdminRealtimeNotification === 'function') {
            pushAdminRealtimeNotification({
              type: 'HIGH_SCORE',
              title: '🏆 High-Score Record Broken (CBT Exam)',
              message: `${cbtHistoryRecord.userName} set a new ${res.newRecordValue || netScore} Marks record in ${cbtHistoryRecord.examName} (Prev Best: ${res.previousBest || 0} Marks)!`,
              userName: cbtHistoryRecord.userName,
              examName: cbtHistoryRecord.examName,
              timestamp: new Date().toISOString()
            });
          }
        } else if (res && res.success === false) {
          showToast(res.message ? `⚠️ CBT result saved locally, but cloud sync failed: ${res.message}` : '⚠️ CBT result saved locally, but cloud sync failed. Please stay online to finish syncing.', 'warning');
        }
        return res;
      }).catch((cbtSyncErr) => {
        console.warn('CBT cloud sync error:', cbtSyncErr);
        showToast('⚠️ CBT result saved locally, but cloud sync failed. Please check your connection.', 'warning');
        return { success: false };
      }).finally(() => {
        if (typeof window.clearSlowBackendGuard === 'function') window.clearSlowBackendGuard('cbt-submit');
      });

      // Wait briefly so Live CBT submissions finish reaching Google Sheets before user exits or closes the tab
      await Promise.race([
        cbtSavePromise,
        new Promise((resolve) => setTimeout(resolve, activeLiveTestObj ? 3500 : 1800))
      ]);

      if (typeof window.showTestSubmissionProgressOverlay === 'function') {
        window.showTestSubmissionProgressOverlay('CBT Scorecard Ready!', 100, 'Evaluation completed successfully.');
      }
      if (typeof window.finishTestSubmissionProgressOverlay === 'function') {
        await window.finishTestSubmissionProgressOverlay('CBT Scorecard Ready!', 'Evaluation completed successfully.', 95);
      }
      setTimeout(() => {
        try { renderTestHistoryTable(); } catch (_rtErr) {}
      }, 40);

      showToast(
        autoLoggedWrongCount > 0
          ? `CBT Exam Submitted! Score: ${netScore} / ${maxMarks} • ${autoLoggedWrongCount} wrong/unanswered Q(s) auto-saved to Error Logbook.`
          : `CBT Exam Submitted! Score: ${netScore} / ${maxMarks}`
      );
      _cbtSubmittedCompleted = true;

  try { portalHooks.emit('afterCbtSubmit', ...arguments); } catch (_hk) {}
  } finally {
    window._rpCbtSubmitting = false;
    if (!_cbtSubmittedCompleted) {
      if (activeAttemptToken) _cbtSubmittedAttemptTokens.delete(activeAttemptToken);
      cbtSubmitBtns.forEach((b) => { b.disabled = false; });
    }
    if (typeof window.hideTestSubmissionProgressOverlay === 'function') {
      window.hideTestSubmissionProgressOverlay();
    }
    if (typeof window.hideInstantPortalActionLoader === 'function') {
      window.hideInstantPortalActionLoader();
    }
  }
}

export function confirmAndExitCbtExam() {
      if (window.isCbtExamActive && typeof window.promptSaveOrStayBeforeExamExit === 'function') {
        window.promptSaveOrStayBeforeExamExit(
          () => {
            if (typeof window.captureActiveExamAutosave === 'function') window.captureActiveExamAutosave(true);
            exitCbtExam(true);
            showToast('Draft paused & synced! Resume from where you left off on any device.');
          },
          'Your CBT answers and remaining time can be saved to resume on any device, or you can exit without submitting.',
          () => {
            if (typeof window.clearActiveCbtExamDraft === 'function') {
              window.clearActiveCbtExamDraft(portalState.activeCbtTest?.ID || portalState.activeCbtTest?.id || '');
            }
            exitCbtExam(false);
            showToast('Exited CBT Exam without submitting.');
          }
        );
        return;
      }
      exitCbtExam(true);
      showToast('Exited CBT Exam — returned to CBT Exam Catalog.');
    }

export function exitCbtExam(preserveDraft = false) {
      try {
        if (portalState.cbtTimerInterval) {
          clearInterval(portalState.cbtTimerInterval);
          portalState.cbtTimerInterval = null;
        }
        if (typeof window.stopExamHallSynth === 'function') window.stopExamHallSynth();
        if (typeof window.stopExamProctoringMonitor === 'function') window.stopExamProctoringMonitor();
        if (!preserveDraft && typeof window.clearExamCrashRecoveryDraft === 'function') window.clearExamCrashRecoveryDraft('cbt');

        const instrOverlay = document.getElementById('rp-cbt-ssc-instructions-overlay');
        if (instrOverlay) instrOverlay.remove();

        // Hide CBT active interface BEFORE releasing immersive fullscreen lock so stillActive evaluates to false!
        const examSec = document.getElementById('cbt-active-interface') || document.getElementById('cbt-exam-interface');
        const resSec = document.getElementById('cbt-result-container') || document.getElementById('cbt-result-section');
        const catSec = document.getElementById('cbt-catalog-container') || document.getElementById('cbt-catalog-section');
        if (examSec) {
          examSec.style.display = 'none';
          examSec.classList.remove('cbt-fullscreen-active', 'rp-cbt-paused-blur');
        }
        const pauseOvEl = document.getElementById('rp-cbt-pause-overlay');
        if (pauseOvEl) {
          pauseOvEl.classList.remove('is-paused');
          pauseOvEl.setAttribute('aria-hidden', 'true');
        }
        window.isCbtExamPaused = false;
        if (resSec) resSec.style.display = 'none';
        if (catSec) catSec.style.display = 'block';

        const wasLiveCbt = Boolean(
          window.activeScheduledLiveTestObj ||
          portalState.activeCbtTest?._liveTestObj ||
          window._rpLastCbtLiveOriginTab
        );
        const liveReturnTab = window.activeScheduledLiveTestObj?._originTab ||
          portalState.activeCbtTest?._liveTestObj?._originTab ||
          window._rpLastCbtLiveOriginTab ||
          window.lastOriginTabBeforeTest ||
          'livetests';

        window.isCbtExamActive = false;
        portalState.activeCbtTest = null;
        window.activeScheduledLiveTestEndTime = null;
        window.activeScheduledLiveTestObj = null;
        window._rpLastCbtLiveOriginTab = '';

        document.body.classList.remove('cbt-exam-fullscreen-lock');
        document.body.classList.remove('immersive-fullscreen-lock');
        document.documentElement.classList.remove('rp-scroll-locked');
        document.documentElement.style.overflow = '';
        if (typeof window.exitImmersiveFullscreenLock === 'function') {
          window.exitImmersiveFullscreenLock('cbt-exam');
        }
        if (typeof window.exitExamNativeFullscreen === 'function') {
          window.exitExamNativeFullscreen();
        } else if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        if (typeof window.applyPendingSwUpdateIfReady === 'function') {
          window.applyPendingSwUpdateIfReady();
        }

        if (!window._rpCombinedStageSwitching) {
          window._rpActiveCombinedLiveTestState = null;
        }
        if (typeof window.renderCombinedExamSectionsBar === 'function') {
          window.renderCombinedExamSectionsBar();
        }
        if (typeof logPortalAction === 'function') {
          logPortalAction('EXIT_CBT_EXAM', wasLiveCbt ? `Exited Live CBT Exam to ${liveReturnTab}` : 'Exited CBT Exam to origin tab');
        }
        if (wasLiveCbt) {
          if (portalState.activeTab !== liveReturnTab && typeof navigateTo === 'function') {
            navigateTo(liveReturnTab, false, false);
          }
          const ltGrid = document.getElementById('dedicated-livetests-grid');
          if (ltGrid && ltGrid.dataset) ltGrid.dataset.rpRenderSig = '';
          if (typeof window.renderDedicatedLiveTestsTab === 'function') window.renderDedicatedLiveTestsTab();
          if (typeof window.renderLiveTestsEverywhere === 'function') window.renderLiveTestsEverywhere();
        } else {
          try {
            if (typeof renderCbtTestCatalog === 'function') renderCbtTestCatalog();
          } catch (catErr) {
            console.warn('CBT catalog render warning on exit:', catErr);
          }
          if (typeof window.restoreOriginTabAfterModal === 'function') {
            window.restoreOriginTabAfterModal('cbttest');
          } else if (portalState.activeTab !== 'cbttest' && typeof navigateTo === 'function') {
            navigateTo('cbttest', false, true);
          }
        }
      } catch (exitErr) {
        console.error('CBT exit recovery fallback:', exitErr);
        window.isCbtExamActive = false;
        portalState.activeCbtTest = null;
        window._rpLastCbtLiveOriginTab = '';
        document.body.classList.remove('cbt-exam-fullscreen-lock', 'immersive-fullscreen-lock');
        document.documentElement.classList.remove('rp-scroll-locked');
        document.documentElement.style.overflow = '';
      }
    }

export function downloadBilingualCbtCsvTemplate(presetKeyArg) {
      const selEl = document.getElementById('bulk-cbt-blueprint-select');
      const chosenKey = String(presetKeyArg || (selEl ? selEl.value : '') || 'sample').trim();
      const csvContent = generateBilingualCbtCsvTemplate(chosenKey);
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rp_cbt_bilingual_template_${chosenKey || 'sample'}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (_) {}
      }, 250);
      showToast('Downloaded bilingual EN/HI CBT CSV template! Edit in Excel or Sheets and upload here.');
    }

export function applyCbtPreExamBlueprintToUploadForm(presetKeyArg) {
      const selEl = document.getElementById('bulk-cbt-blueprint-select');
      const key = String(presetKeyArg || (selEl ? selEl.value : '') || '').trim();
      const bp = getCbtPreExamBlueprint(key);
      if (!bp) {
        showToast('Select a CBT Pre-Exam Blueprint first.');
        return;
      }
      const secInput = document.getElementById('bulk-cbt-default-section');
      if (secInput && bp.sections.length > 0 && !secInput.value.trim()) {
        secInput.value = bp.sections[0].name;
      }
      const pasteEl = document.getElementById('bulk-cbt-raw-paste-input');
      if (pasteEl && !pasteEl.value.trim()) {
        pasteEl.value = generateBilingualCbtCsvTemplate(bp.key);
      }
      const titleInput = document.getElementById('adm-upload-title');
      if (titleInput && !titleInput.value.trim()) {
        titleInput.value = bp.defaultTitle;
      }
      const durInput = document.getElementById('adm-upload-time-limit');
      if (durInput && !durInput.value.trim()) {
        durInput.value = String(bp.durationMinutes);
      }
      const statusEl = document.getElementById('bulk-cbt-parse-status');
      if (statusEl) {
        const secNames = bp.sections.map((s) => `${s.name} (${s.questionCount})`).join(' · ');
        statusEl.innerText = `Blueprint loaded: ${secNames}`;
      }
      showToast(`Applied ${bp.label} starter CSV & CBT Upload defaults!`);
    }

export function openBulkCbtQuestionImporterModal() {
      let modal = document.getElementById('bulk-cbt-importer-modal');
      if (!modal) {
        const bpOptionsHtml = Object.values(CBT_PRE_EXAM_BLUEPRINTS)
          .map((bp) => `<option value="${escapeHtml(bp.key)}">${escapeHtml(bp.label)}</option>`)
          .join('');
        modal = document.createElement('div');
        modal.id = 'bulk-cbt-importer-modal';
        modal.className = 'modal-backdrop';
        modal.style.cssText = 'z-index: 9400; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15,23,42,0.82);';
        modal.innerHTML = `
          <div class="modal-content" style="max-width: 820px; width: 100%; max-height: 92dvh; overflow-y: auto; border-radius: 16px; padding: 20px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 20px 50px rgba(0,0,0,0.4);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 12px;">
              <div>
                <h4 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--secondary);"><i class="fa-solid fa-file-import" style="color: #7c3aed;"></i> Bulk CBT Question Importer (Bilingual CSV / JSON / Raw MCQ)</h4>
                <p style="margin: 2px 0 0 0; font-size: 11.5px; color: var(--text-muted);">Upload a bilingual EN+HI CSV (Question_EN, Question_HI, OptA..D EN/HI, Answer), JSON array, or paste numbered MCQs.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('bulk-cbt-importer-modal').style.display='none'">✕</button>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; padding: 9px 11px; border-radius: 10px; background: var(--background); border: 1px solid var(--border);">
              <select id="bulk-cbt-blueprint-select" class="form-control" style="flex: 1; min-width: 210px; margin: 0; font-size: 12px; font-weight: 700;">
                <option value="sample">Sample Bilingual CSV (Standard + Split L/R)</option>
                ${bpOptionsHtml}
              </select>
              <button type="button" class="btn btn-secondary btn-sm" style="white-space: nowrap; font-weight: 700;" onclick="applyCbtPreExamBlueprintToUploadForm()">
                <i class="fa-solid fa-layer-group" style="color: #2563eb;"></i> Load Section Blueprint
              </button>
              <button type="button" class="btn btn-secondary btn-sm" style="white-space: nowrap; font-weight: 700;" onclick="downloadBilingualCbtCsvTemplate()">
                <i class="fa-solid fa-download" style="color: #059669;"></i> Download Bilingual CSV Template
              </button>
            </div>
            <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 10px;">
              <input type="text" id="bulk-cbt-default-section" class="form-control" value="" placeholder="Default Section Name (if CSV column blank)" style="flex: 1; min-width: 180px; margin: 0;">
              <select id="bulk-cbt-default-layout" class="form-control" style="width: auto; min-width: 185px; margin: 0; font-size: 12px; font-weight: 700;" title="Default Layout for imported questions (can be overridden per question using Layout: split)">
                <option value="standard" selected>Layout: Standard (Stacked)</option>
                <option value="split">Layout: Split L/R (Passage Left / Options Right)</option>
              </select>
              <label class="btn btn-secondary btn-sm" style="cursor: pointer; margin: 0;">
                <i class="fa-solid fa-file-csv" style="color: #059669;"></i> Upload CSV / JSON File
                <input type="file" accept=".csv,.json,.txt" style="display: none;" onchange="handleBulkCbtFileUpload(event)">
              </label>
            </div>
            <textarea id="bulk-cbt-raw-paste-input" class="form-control" rows="9" style="font-family: monospace; font-size: 12px;" placeholder="Paste CSV (with Section,Question_EN,Question_HI,OptA_EN...), JSON array, or numbered MCQs here..."></textarea>
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px;">
              <span id="bulk-cbt-parse-status" style="font-size: 12px; font-weight: 800; color: var(--primary);">Ready to parse Bilingual CSV, JSON, or numbered MCQs</span>
              <div style="display: flex; gap: 8px;">
                <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('bulk-cbt-importer-modal').style.display='none'">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm" style="background: #7c3aed; border-color: #7c3aed; font-weight: 800;" onclick="parseAndApplyBulkCbtQuestions()"><i class="fa-solid fa-check-double"></i> Parse &amp; Fill CBT Questions JSON</button>
              </div>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
      } else {
        modal.style.display = 'flex';
      }
    }


export async function handleBulkCbtFileUpload(event) {
      const inputEl = event && event.target ? event.target : null;
      const file = inputEl && inputEl.files && inputEl.files[0];
      if (!file) return;
      try {
        const text = String(await readFileAsTextSafe(file) || '');
        const inp = document.getElementById('bulk-cbt-raw-paste-input');
        if (inp) inp.value = text;
        showToast(`📂 Loaded "${file.name}" — Click "Parse & Fill CBT Questions JSON"`);
      } catch (err) {
        showToast('❌ ' + ((err && err.message) || 'Could not read selected MCQ file.'));
      } finally {
        if (inputEl) inputEl.value = '';
      }
    }

export function parseAndApplyBulkCbtQuestions() {
      const raw = (document.getElementById('bulk-cbt-raw-paste-input')?.value || '').trim();
      const defaultSection = (document.getElementById('bulk-cbt-default-section')?.value || '').trim() || 'General';
      const defaultSplit = (document.getElementById('bulk-cbt-default-layout')?.value || 'standard') === 'split';
      if (!raw) {
        showToast('⚠️ Please paste CSV / JSON / numbered MCQs or upload a file first.');
        return;
      }

      let parsedQuestions = [];
      let sourceKind = 'MCQs';

      // 1. JSON array or object payload
      if (raw.startsWith('[') || raw.startsWith('{')) {
        const parsedJson = parseCbtQuestionsPayload(raw);
        if (Array.isArray(parsedJson?.questions) && parsedJson.questions.length > 0) {
          parsedQuestions = parsedJson.questions;
          sourceKind = 'JSON';
        }
      }

      // 2. Bilingual CSV (RFC-4180 CSV with Question_EN / Question_HI columns)
      if (parsedQuestions.length === 0 && looksLikeBilingualCbtCsv(raw)) {
        parsedQuestions = parseBilingualCbtCsv(raw, defaultSection, defaultSplit);
        if (parsedQuestions.length > 0) {
          sourceKind = 'Bilingual CSV';
        }
      }

      // 3. Fallback numbered plain-text Q&A blocks
      if (parsedQuestions.length === 0) {
        const blocks = raw.split(/\n\s*(?=(?:Q\.?\s*)?\d+[\.\)\:])/i).map(b => b.trim()).filter(Boolean);
        blocks.forEach((blk) => {
          const lines = blk.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          if (lines.length < 2) return;
          const qLine = lines[0].replace(/^(?:Q\.?\s*)?\d+[\.\)\:]\s*/i, '').trim();
          const opts = [];
          let ansIndex = 0;
          let explanation = '';
          let passage = '';
          let isSplit = defaultSplit;

          lines.slice(1).forEach(line => {
            const passageMatch = line.match(/^(?:Passage|Context|Cloze)\s*[\:\-]\s*(.+)$/i);
            const layoutMatch = line.match(/^(?:Layout|Split|SplitLayout)\s*[\:\-]\s*(.+)$/i);
            const optMatch = line.match(/^\(?([A-Da-d1-4])[\.\)\:]\s*(.+)$/);
            const ansMatch = line.match(/^(?:Ans|Answer|Correct)\s*[\:\-]?\s*\(?([A-Da-d1-4])\)?/i);
            const expMatch = line.match(/^(?:Exp|Explanation|Solution)\s*[\:\-]?\s*(.+)$/i);
            if (passageMatch) {
              passage = passageMatch[1].trim();
            } else if (layoutMatch) {
              const lv = layoutMatch[1].trim().toLowerCase();
              isSplit = ['split', 'split_lr', 'lr', 'left_right', 'yes', 'true', 'on', '1'].includes(lv);
            } else if (ansMatch) {
              const token = ansMatch[1].toUpperCase();
              ansIndex = 'ABCD'.includes(token) ? 'ABCD'.indexOf(token) : Math.max(0, (parseInt(token, 10) || 1) - 1);
            } else if (expMatch) {
              explanation = expMatch[1].trim();
            } else if (optMatch && opts.length < 4) {
              opts.push(optMatch[2].trim());
            }
          });

          while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
          const cleanOpts = opts.slice(0, 4);
          const qObj = {
            section: defaultSection,
            qEn: qLine,
            qHi: qLine,
            optionsEn: cleanOpts,
            optionsHi: cleanOpts,
            correctIndex: ansIndex,
            explanation: explanation,
            splitLayout: Boolean(isSplit),
            layout: isSplit ? 'split' : 'standard'
          };
          if (passage) {
            qObj.passageEn = passage;
            qObj.passageHi = passage;
          }
          parsedQuestions.push(qObj);
        });
      }

      if (parsedQuestions.length === 0) {
        showToast('⚠️ Could not detect questions. Check Bilingual CSV headers, JSON, or numbered Q1/A/B/C/D/Ans format.');
        return;
      }

      const urlBox = document.getElementById('adm-upload-url');
      if (urlBox) {
        urlBox.value = JSON.stringify(parsedQuestions, null, 2);
        if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
      }
      const statusEl = document.getElementById('bulk-cbt-parse-status');
      if (statusEl) statusEl.innerText = `✅ Imported ${parsedQuestions.length} ${sourceKind} question(s)!`;
      const modal = document.getElementById('bulk-cbt-importer-modal');
      if (modal) modal.style.display = 'none';
      showToast(`✅ Imported ${parsedQuestions.length} CBT question(s) from ${sourceKind}!`);
    }

window.downloadBilingualCbtCsvTemplate = downloadBilingualCbtCsvTemplate;
window.applyCbtPreExamBlueprintToUploadForm = applyCbtPreExamBlueprintToUploadForm;

window.openSingleCbtQuestionBuilderModal = function() {
      let modal = document.getElementById('rp-single-cbt-q-builder-modal');
      if (modal) modal.remove();

      const selectedRuleKey = String(document.getElementById('adm-upload-cbt-eval-rule')?.value || '').trim();
      const selectedRule = (selectedRuleKey && portalState.allEvaluationRules) ? portalState.allEvaluationRules[selectedRuleKey] : null;
      const ruleSections = [];
      if (selectedRule && Array.isArray(selectedRule.cbtSectionGroups) && selectedRule.cbtSectionGroups.length > 0) {
        selectedRule.cbtSectionGroups.forEach((g, idx) => {
          const nm = String(g.displayName || g.sec1 || `Section ${idx + 1}`).trim();
          if (nm && !ruleSections.includes(nm)) ruleSections.push(nm);
        });
      }
      if (ruleSections.length === 0) {
        ['General Intelligence & Reasoning', 'General Awareness', 'English Language & Comprehension', 'General'].forEach(s => ruleSections.push(s));
      }
      const sectionOptionsHtml = ruleSections.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');

      modal = document.createElement('div');
      modal.id = 'rp-single-cbt-q-builder-modal';
      modal.className = 'modal-backdrop';
      modal.style.cssText = 'z-index: 9450; display: flex; align-items: center; justify-content: center; padding: 14px; background: rgba(15,23,42,0.82);';
      modal.innerHTML = `
        <div class="modal-content" style="max-width: 720px; width: 100%; max-height: 92dvh; overflow-y: auto; border-radius: 16px; padding: 18px 20px; background: var(--surface); border: 1px solid var(--border); box-shadow: 0 24px 60px rgba(0,0,0,0.45); display: flex; flex-direction: column; gap: 10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border); padding-bottom:10px;">
            <div>
              <h4 style="margin:0; font-size:15.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-plus-circle" style="color:#0d9488;"></i> Add CBT Question</h4>
              <p style="margin:2px 0 0 0; font-size:11.5px; color:var(--text-muted);">Choose Standard Stacked or Split L/R layout, section, and optional Hindi translation.</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="rp-sq-close-btn">✕</button>
          </div>
          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
            <div>
              <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:4px;">Section Name</label>
              <select id="rp-sq-section" class="form-control" style="margin:0; font-weight:700;">${sectionOptionsHtml}</select>
            </div>
            <div>
              <label style="font-size:11.5px; font-weight:800; color:#0d9488; display:block; margin-bottom:4px;"><i class="fa-solid fa-table-columns"></i> Question Display Layout</label>
              <select id="rp-sq-layout" class="form-control" style="margin:0; font-weight:700;">
                <option value="standard">Standard (Question Top, Options Below)</option>
                <option value="split">Split L/R (Passage Left, Options Right)</option>
              </select>
            </div>
          </div>
          <div>
            <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:4px;">Passage / Cloze Context (Optional — Left Pane in Split L/R)</label>
            <textarea id="rp-sq-passage" class="form-control" rows="2" placeholder="Paste comprehension passage or cloze paragraph here..." style="margin:0;"></textarea>
          </div>
          <div>
            <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:4px;">Question Text (English) <span style="color:#ef4444;">*</span></label>
            <textarea id="rp-sq-text" class="form-control" rows="2" placeholder="Enter question stem..." style="margin:0;"></textarea>
          </div>
          <div class="rp-cbt-opts-2x2">
            <input type="text" id="rp-sq-opt-0" class="form-control" placeholder="Option A *" style="margin:0;">
            <input type="text" id="rp-sq-opt-1" class="form-control" placeholder="Option B *" style="margin:0;">
            <input type="text" id="rp-sq-opt-2" class="form-control" placeholder="Option C" style="margin:0;">
            <input type="text" id="rp-sq-opt-3" class="form-control" placeholder="Option D" style="margin:0;">
          </div>
          <details style="border:1px solid var(--border); border-radius:9px; padding:8px 10px; background:var(--background);">
            <summary style="font-size:11.5px; font-weight:800; color:var(--secondary); cursor:pointer;">Optional Hindi Version (For Bilingual Exams)</summary>
            <div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">
              <textarea id="rp-sq-text-hi" class="form-control" rows="2" placeholder="प्रश्न (हिंदी में — वैकल्पिक)" style="margin:0;"></textarea>
              <div class="rp-cbt-opts-2x2">
                <input type="text" id="rp-sq-opt-hi-0" class="form-control" placeholder="विकल्प A (हिंदी)" style="margin:0;">
                <input type="text" id="rp-sq-opt-hi-1" class="form-control" placeholder="विकल्प B (हिंदी)" style="margin:0;">
                <input type="text" id="rp-sq-opt-hi-2" class="form-control" placeholder="विकल्प C (हिंदी)" style="margin:0;">
                <input type="text" id="rp-sq-opt-hi-3" class="form-control" placeholder="विकल्प D (हिंदी)" style="margin:0;">
              </div>
            </div>
          </details>
          <div style="display:grid; grid-template-columns: 160px 1fr; gap:10px; align-items:center;">
            <div>
              <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:4px;">Correct Option</label>
              <select id="rp-sq-ans" class="form-control" style="margin:0; font-weight:700;">
                <option value="0">Option A</option>
                <option value="1">Option B</option>
                <option value="2">Option C</option>
                <option value="3">Option D</option>
              </select>
            </div>
            <div>
              <label style="font-size:11.5px; font-weight:800; color:var(--secondary); display:block; margin-bottom:4px;">Explanation (Optional)</label>
              <input type="text" id="rp-sq-exp" class="form-control" placeholder="Short solution explanation..." style="margin:0;">
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; padding-top:8px; border-top:1px solid var(--border);">
            <button type="button" class="btn btn-secondary btn-sm" id="rp-sq-cancel-btn">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="rp-sq-add-btn" style="background:#0d9488; border-color:#0d9488; font-weight:800;"><i class="fa-solid fa-plus"></i> Add Question</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const closeM = () => modal.remove();
      modal.querySelector('#rp-sq-close-btn')?.addEventListener('click', closeM);
      modal.querySelector('#rp-sq-cancel-btn')?.addEventListener('click', closeM);
      modal.querySelector('#rp-sq-add-btn')?.addEventListener('click', () => {
        const qText = (modal.querySelector('#rp-sq-text')?.value || '').trim();
        const optsRaw = [0, 1, 2, 3].map(i => (modal.querySelector(`#rp-sq-opt-${i}`)?.value || '').trim());
        const opts = optsRaw.filter(Boolean);
        if (!qText || opts.length < 2) {
          showToast('Please enter Question Text and at least 2 Options.');
          return;
        }
        const qHiText = (modal.querySelector('#rp-sq-text-hi')?.value || '').trim() || qText;
        const optsHi = optsRaw.map((enVal, i) => {
          if (!enVal) return '';
          const hiVal = (modal.querySelector(`#rp-sq-opt-hi-${i}`)?.value || '').trim();
          return hiVal || enVal;
        }).filter(Boolean);
        const isSplit = modal.querySelector('#rp-sq-layout')?.value === 'split';
        const passage = (modal.querySelector('#rp-sq-passage')?.value || '').trim();
        const section = (modal.querySelector('#rp-sq-section')?.value || 'General').trim();
        const correctIndex = Math.min(opts.length - 1, Math.max(0, parseInt(modal.querySelector('#rp-sq-ans')?.value || '0', 10) || 0));
        const explanation = (modal.querySelector('#rp-sq-exp')?.value || '').trim();

        const urlBox = document.getElementById('adm-upload-url');
        let list = [];
        if (urlBox && urlBox.value.trim()) {
          const parsed = parseCbtQuestionsPayload(urlBox.value);
          if (parsed && Array.isArray(parsed.questions)) list = parsed.questions;
        }
        const newQ = {
          section,
          qEn: qText,
          qHi: qHiText,
          optionsEn: opts,
          optionsHi: optsHi,
          correctIndex,
          explanation,
          splitLayout: isSplit,
          layout: isSplit ? 'split' : 'standard'
        };
        if (passage) {
          newQ.passageEn = passage;
          newQ.passageHi = passage;
        }
        list.push(newQ);
        if (urlBox) {
          urlBox.value = JSON.stringify(list, null, 2);
          if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
          if (typeof window.syncAdminUploadSubmitButtonState === 'function') window.syncAdminUploadSubmitButtonState();
        }
        showToast(`Added Question #${list.length} (${isSplit ? 'Split L/R' : 'Standard'})!`);
        closeM();
      });
    };

window.openCbtQuestionLayoutManagerModal = function() {
      const urlBox = document.getElementById('adm-upload-url');
      const rawVal = String(urlBox?.value || '').trim();
      if (!rawVal) {
        showToast('Paste or import CBT Questions JSON first, or use "Add Question (Split L/R)".');
        return;
      }
      const parsed = parseCbtQuestionsPayload(rawVal);
      const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
      if (questions.length === 0) {
        showToast('No inline CBT questions found in the Questions box. (Remote JSON links must set "splitLayout": true inside the JSON file.)');
        return;
      }
      let modal = document.getElementById('rp-cbt-layout-mgr-modal');
      if (modal) modal.remove();
      modal = document.createElement('div');
      modal.id = 'rp-cbt-layout-mgr-modal';
      modal.className = 'modal-backdrop';
      modal.style.cssText = 'z-index: 9450; display: flex; align-items: center; justify-content: center; padding: 14px; background: rgba(15,23,42,0.84);';
      const rowsHtml = questions.map((q, idx) => {
        const isSplit = q.splitLayout === true || q.splitView === true || ['split', 'split_lr', 'lr'].includes(String(q.layout || '').toLowerCase());
        const qPreview = escapeHtml(String(q.qEn || q.question || q.q || `Question ${idx + 1}`).slice(0, 110));
        const secLabel = escapeHtml(String(q.section || 'General'));
        return `
          <label style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); cursor:pointer;">
            <div style="min-width:0; flex:1;">
              <div style="font-size:11px; font-weight:800; color:var(--primary);">Q${idx + 1} · ${secLabel}</div>
              <div style="font-size:12px; color:var(--secondary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${qPreview}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; font-size:11.5px; font-weight:800; color:#0d9488;">
              <input type="checkbox" class="rp-cbt-q-split-chk" data-q-idx="${idx}" ${isSplit ? 'checked' : ''} style="width:16px; height:16px; margin:0; cursor:pointer;">
              <span>Split L/R</span>
            </div>
          </label>
        `;
      }).join('');
      modal.innerHTML = `
        <div class="modal-content" style="max-width: 760px; width: 100%; max-height: 90dvh; border-radius: 16px; padding: 18px 20px; background: var(--surface); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; box-shadow: 0 24px 60px rgba(0,0,0,0.45);">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border); padding-bottom:10px;">
            <div>
              <h4 style="margin:0; font-size:15.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-table-columns" style="color:#0d9488;"></i> Per-Question Split L/R Manager (${questions.length} Questions)</h4>
              <p style="margin:2px 0 0 0; font-size:11.5px; color:var(--text-muted);">Tick <strong>Split L/R</strong> on Cloze Test or Passage questions so students see Passage/Question Left &amp; Options Right.</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="rp-lm-close-btn">✕</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="rp-lm-all-on">Enable Split L/R on All</button>
            <button type="button" class="btn btn-secondary btn-sm" id="rp-lm-all-off">Set All Standard</button>
          </div>
          <div style="flex:1; min-height:200px; max-height:58dvh; overflow-y:auto; display:flex; flex-direction:column; gap:6px; padding-right:4px;">
            ${rowsHtml}
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; padding-top:8px; border-top:1px solid var(--border);">
            <button type="button" class="btn btn-secondary btn-sm" id="rp-lm-cancel-btn">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="rp-lm-save-btn" style="background:#0d9488; border-color:#0d9488; font-weight:800;"><i class="fa-solid fa-check"></i> Apply Split L/R Settings</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      const closeM = () => modal.remove();
      modal.querySelector('#rp-lm-close-btn')?.addEventListener('click', closeM);
      modal.querySelector('#rp-lm-cancel-btn')?.addEventListener('click', closeM);
      modal.querySelector('#rp-lm-all-on')?.addEventListener('click', () => {
        modal.querySelectorAll('.rp-cbt-q-split-chk').forEach(c => { c.checked = true; });
      });
      modal.querySelector('#rp-lm-all-off')?.addEventListener('click', () => {
        modal.querySelectorAll('.rp-cbt-q-split-chk').forEach(c => { c.checked = false; });
      });
      modal.querySelector('#rp-lm-save-btn')?.addEventListener('click', () => {
        let splitCount = 0;
        modal.querySelectorAll('.rp-cbt-q-split-chk').forEach(chk => {
          const i = parseInt(chk.getAttribute('data-q-idx'), 10);
          if (!isNaN(i) && questions[i]) {
            const on = Boolean(chk.checked);
            questions[i].splitLayout = on;
            questions[i].layout = on ? 'split' : 'standard';
            if (on) splitCount++;
          }
        });
        if (urlBox) {
          urlBox.value = JSON.stringify(questions, null, 2);
          if (typeof autoCalculateWordsAndStrokes === 'function') autoCalculateWordsAndStrokes();
        }
        showToast(`Saved per-question layout: ${splitCount} Split L/R, ${questions.length - splitCount} Standard.`);
        closeM();
      });
    };

window.__cbtNotebookMode = 'all';

window.classifyCbtQuestionSubTopic = function(qObj) {
        if (!qObj) return 'General Aptitude';
        if (qObj.subTopic) return qObj.subTopic;
        const txt = ((qObj.q || qObj.qEn || qObj.question || '') + ' ' + (qObj.section || '') + ' ' + (qObj.explanation || '')).toLowerCase();
        if (/passive|active voice|voice/.test(txt)) return 'Active / Passive Voice';
        if (/direct|indirect|narration|reported speech/.test(txt)) return 'Direct / Indirect Speech';
        if (/cloze|fill in the blank/.test(txt)) return 'Cloze Test & Fillers';
        if (/synonym|antonym|vocab|idiom|phrase/.test(txt)) return 'Vocabulary & Idioms';
        if (/error|grammar|spotting|sentence improvement/.test(txt)) return 'Error Spotting & Grammar';
        if (/syllogism|statement|conclusion/.test(txt)) return 'Syllogism & Logic';
        if (/coding|decoding|series|analogy|odd one/.test(txt)) return 'Coding, Series & Analogy';
        if (/blood relation|direction|seating/.test(txt)) return 'Puzzles & Relations';
        if (/constitution|article|parliament|polity|fundamental/.test(txt)) return 'Indian Polity & Constitution';
        if (/history|mughal|freedom|ancient|medieval|modern/.test(txt)) return 'History & Culture';
        if (/pitman|stroke|hook|halving|shorthand|vowel|grammalogue/.test(txt)) return 'Pitman Shorthand Theory';
        if (/shortcut|ctrl|ms word|excel|computer|ram|cpu|protocol/.test(txt)) return 'Computer & MS Office';
        return qObj.section || 'General Awareness & Reasoning';
    };

export function isLegacySeededCbtMcqEntry(item) {
        if (typeof window.isLegacySeededCbtMcqGlobal === 'function') {
            return window.isLegacySeededCbtMcqGlobal(item);
        }
        if (!item || typeof item !== 'object') return true;
        const idStr = String(item.id || '').toLowerCase();
        if (idStr.startsWith('seed-') || idStr.startsWith('sample-') || idStr.startsWith('bm-seed') || idStr.startsWith('bm_def_') || idStr.startsWith('mcq_def_') || idStr.startsWith('err-seed')) return true;
        const title = String(item.testTitle || '').toLowerCase().trim();
        if (title === 'ssc steno mock test' || title === 'ssc steno grade c & d mock' || title === 'ssc steno mock #1' || title === 'pitman theory diagnostic' || title === 'sample cbt mock') return true;
        return false;
    }

export function normalizeCbtRevisionItem(item, isMistake = false) {
        if (!item || typeof item !== 'object') return null;
        const qText = String(item.q || item.qEn || item.question || item.qHi || '').trim();
        if (!qText) return null;
        const opts = Array.isArray(item.options) && item.options.length > 0
            ? item.options
            : (Array.isArray(item.optionsEn) && item.optionsEn.length > 0
                ? item.optionsEn
                : (Array.isArray(item.optionsHi) ? item.optionsHi : []));
        const rawAns = item.answer !== undefined ? item.answer : (item.correctIndex !== undefined ? item.correctIndex : (item.answerIndex !== undefined ? item.answerIndex : 0));
        const ansIdx = Number.isFinite(Number(rawAns)) ? Number(rawAns) : 0;
        const mistakeType = item.mistakeType === 'unattempted'
            ? 'unattempted'
            : (isMistake ? 'wrong' : (item.mistakeType || 'bookmark'));
        const unattemptedCount = Number(item.unattemptedCount ?? (mistakeType === 'unattempted' ? 1 : 0)) || 0;
        const wrongCount = Number(item.wrongCount ?? (isMistake && mistakeType !== 'unattempted' ? 1 : 0)) || 0;
        const correctCount = Number(item.correctCount) || 0;
        const attemptCount = Number(item.attemptCount) || (wrongCount + correctCount);
        const srsDays = Number(item.srsIntervalDays || (item.mastered ? 14 : 1)) || 1;
        return {
            ...item,
            q: qText,
            qEn: item.qEn || qText,
            qHi: item.qHi || qText,
            options: opts,
            optionsEn: Array.isArray(item.optionsEn) && item.optionsEn.length > 0 ? item.optionsEn : opts,
            optionsHi: Array.isArray(item.optionsHi) && item.optionsHi.length > 0 ? item.optionsHi : opts,
            answer: ansIdx,
            correctIndex: ansIdx,
            mistakeType,
            explanation: String(item.explanation || item.shortcutTrick || '').trim(),
            section: String(item.section || 'General').trim(),
            subTopic: String(item.subTopic || item.section || 'General').trim(),
            testTitle: String(item.testTitle || 'CBT Mock').trim(),
            savedAt: item.savedAt || (item.capturedAt ? new Date(item.capturedAt).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN')),
            wrongCount,
            unattemptedCount,
            correctCount,
            attemptCount,
            srsIntervalDays: srsDays,
            nextReviewTs: Number(item.nextReviewTs) || Date.now()
        };
    }

window.recordWrongCbtQuestionsToLogbook = function(testObj, responsesMap, confidenceMap = {}) {
        if (!testObj || !Array.isArray(testObj.questions) || !responsesMap) return 0;
        const bank = typeof window.getCbtMistakeHistoryBank === 'function' ? window.getCbtMistakeHistoryBank() : [];
        let changedCount = 0;
        const nowIso = new Date().toISOString();
        const todayLabel = new Date().toLocaleDateString('en-IN');

        testObj.questions.forEach((q, idx) => {
            const userAns = responsesMap[idx];
            const isUnattempted = (userAns === undefined || userAns === null || userAns === '');
            const correctAns = Number(q.correctIndex ?? q.answer ?? q.answerIndex ?? q.ans ?? 0);
            const pickedIdx = isUnattempted ? -1 : Number(userAns);
            if (!isUnattempted && (!Number.isFinite(pickedIdx) || pickedIdx === correctAns)) return;

            const qText = String(q.qEn || q.q || q.question || q.qHi || '').trim();
            if (!qText) return;
            const opts = Array.isArray(q.optionsEn) && q.optionsEn.length > 0
                ? q.optionsEn
                : (Array.isArray(q.options) ? q.options : (Array.isArray(q.optionsHi) ? q.optionsHi : []));
            const optsHi = Array.isArray(q.optionsHi) && q.optionsHi.length > 0 ? q.optionsHi : opts;
            const subTopic = typeof window.classifyCbtQuestionSubTopic === 'function'
                ? window.classifyCbtQuestionSubTopic(q)
                : (q.section || testObj.examCategory || 'General');
            const confTag = isUnattempted ? 'unattempted' : ((confidenceMap && confidenceMap[idx]) || 'sure');
            const mType = isUnattempted ? 'unattempted' : 'wrong';

            const existingIdx = bank.findIndex(b => String(b.q || b.qEn || b.question || '').trim() === qText);
            if (existingIdx >= 0) {
                const existing = bank.splice(existingIdx, 1)[0];
                const nextWrong = isUnattempted ? (Number(existing.wrongCount) || 0) : ((Number(existing.wrongCount) || 0) + 1);
                const nextUnattempted = isUnattempted ? ((Number(existing.unattemptedCount) || 0) + 1) : (Number(existing.unattemptedCount) || 0);
                const prevCorrect = Number(existing.correctCount) || 0;
                bank.unshift(normalizeCbtRevisionItem({
                    ...existing,
                    q: qText,
                    qEn: qText,
                    qHi: q.qHi || existing.qHi || qText,
                    options: opts.length ? opts : existing.options,
                    optionsEn: opts.length ? opts : existing.optionsEn,
                    optionsHi: optsHi.length ? optsHi : existing.optionsHi,
                    answer: correctAns,
                    correctIndex: correctAns,
                    userPicked: pickedIdx,
                    mistakeType: mType,
                    explanation: q.explanation || q.shortcutTrick || existing.explanation || '',
                    section: q.section || existing.section || 'General',
                    subTopic: subTopic || existing.subTopic || 'General',
                    testTitle: testObj.title || existing.testTitle || 'CBT Mock',
                    confidenceTag: confTag,
                    wrongCount: nextWrong,
                    unattemptedCount: nextUnattempted,
                    correctCount: prevCorrect,
                    attemptCount: nextWrong + prevCorrect,
                    savedAt: todayLabel,
                    capturedAt: nowIso,
                    srsIntervalDays: 1,
                    nextReviewTs: Date.now(),
                    mastered: false
                }, true));
                changedCount++;
            } else {
                bank.unshift(normalizeCbtRevisionItem({
                    id: `cbt_err_${Date.now()}_${idx}`,
                    q: qText,
                    qEn: qText,
                    qHi: q.qHi || qText,
                    options: opts,
                    optionsEn: opts,
                    optionsHi: optsHi,
                    answer: correctAns,
                    correctIndex: correctAns,
                    userPicked: pickedIdx,
                    mistakeType: mType,
                    explanation: q.explanation || q.shortcutTrick || '',
                    section: q.section || testObj.examCategory || 'General',
                    subTopic,
                    testTitle: testObj.title || 'CBT Mock',
                    confidenceTag: confTag,
                    wrongCount: isUnattempted ? 0 : 1,
                    unattemptedCount: isUnattempted ? 1 : 0,
                    correctCount: 0,
                    attemptCount: isUnattempted ? 0 : 1,
                    savedAt: todayLabel,
                    capturedAt: nowIso,
                    srsIntervalDays: 1,
                    nextReviewTs: Date.now(),
                    mastered: false
                }, true));
                changedCount++;
            }
        });

        if (changedCount > 0 && typeof window.saveCbtMistakeHistoryBank === 'function') {
            window.saveCbtMistakeHistoryBank(bank.slice(0, 400));
            if (typeof window.renderDedicatedCbtRevisionTab === 'function') {
                window.renderDedicatedCbtRevisionTab();
            }
        }
        return changedCount;
    };

function getCbtCurrentUserScopeUid() {
        const cu = portalState.currentUser || (typeof window !== 'undefined' ? window.currentUser : null);
        if (!cu) return '';
        const uid = String(cu.userId || cu.UserID || cu.email || cu.Email || '').trim().toLowerCase();
        return (uid && uid !== 'guest') ? uid : '';
    }

window.getCbtBookmarkedMcqs = function() {
        try {
            const uid = getCbtCurrentUserScopeUid();
            if (!uid) return [];
            const scopedKey = `${CBT_BOOKMARKS_STORAGE_KEY}::${uid}`;
            const raw = localStorage.getItem(scopedKey);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            const cleaned = parsed
                .filter(item => !isLegacySeededCbtMcqEntry(item))
                .filter(item => !item.ownerUserId || String(item.ownerUserId).toLowerCase().trim() === uid)
                .map(item => {
                    const norm = normalizeCbtRevisionItem(item, false);
                    return norm ? { ...norm, ownerUserId: uid } : null;
                })
                .filter(Boolean);
            if (cleaned.length !== parsed.length) {
                try { localStorage.setItem(scopedKey, JSON.stringify(cleaned)); } catch (e) {}
                if (typeof syncUserCloudStateToBackend === 'function') syncUserCloudStateToBackend();
            }
            return cleaned;
        } catch (e) { return []; }
    };

window.saveCbtBookmarkedMcqs = function(list) {
        try {
            const uid = getCbtCurrentUserScopeUid();
            if (!uid) return;
            const scopedKey = `${CBT_BOOKMARKS_STORAGE_KEY}::${uid}`;
            const cleaned = (Array.isArray(list) ? list : [])
                .filter(item => !isLegacySeededCbtMcqEntry(item))
                .map(item => {
                    const norm = normalizeCbtRevisionItem(item, false);
                    return norm ? { ...norm, ownerUserId: uid } : null;
                })
                .filter(Boolean)
                .slice(0, 300);
            localStorage.setItem(scopedKey, JSON.stringify(cleaned));
        } catch (e) {}
        updateCbtRevisionCountsUI();
        if (typeof syncUserCloudStateToBackend === 'function') syncUserCloudStateToBackend();
    };

window.getCbtMistakeHistoryBank = function() {
        try {
            const uid = getCbtCurrentUserScopeUid();
            if (!uid) return [];
            const scopedKey = `${CBT_MISTAKES_STORAGE_KEY}::${uid}`;
            const raw = localStorage.getItem(scopedKey);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            let needsRepair = false;
            const cleaned = [];
            parsed.forEach(item => {
                if (isLegacySeededCbtMcqEntry(item)) {
                    needsRepair = true;
                    return;
                }
                if (item && item.ownerUserId && String(item.ownerUserId).toLowerCase().trim() !== uid) {
                    needsRepair = true;
                    return;
                }
                if (!item.q || !Array.isArray(item.options) || item.answer === undefined) {
                    needsRepair = true;
                }
                const norm = normalizeCbtRevisionItem(item, true);
                if (norm) cleaned.push({ ...norm, ownerUserId: uid });
                else needsRepair = true;
            });
            if (needsRepair) {
                try { localStorage.setItem(scopedKey, JSON.stringify(cleaned)); } catch (e) {}
            }
            return cleaned;
        } catch (e) { return []; }
    };

window.saveCbtMistakeHistoryBank = function(list) {
        try {
            const uid = getCbtCurrentUserScopeUid();
            if (!uid) return;
            const scopedKey = `${CBT_MISTAKES_STORAGE_KEY}::${uid}`;
            const cleaned = (Array.isArray(list) ? list : [])
                .filter(item => !isLegacySeededCbtMcqEntry(item))
                .map(item => {
                    const norm = normalizeCbtRevisionItem(item, true);
                    return norm ? { ...norm, ownerUserId: uid } : null;
                })
                .filter(Boolean)
                .slice(0, 400);
            localStorage.setItem(scopedKey, JSON.stringify(cleaned));
        } catch (e) {}
        updateCbtRevisionCountsUI();
        if (typeof syncUserCloudStateToBackend === 'function') syncUserCloudStateToBackend();
    };


export function updateCbtRevisionCountsUI() {
        const savedPill = document.getElementById('cbt-saved-mcqs-count-pill');
        const mistakePill = document.getElementById('cbt-mistake-bank-count-pill');
        const saved = window.getCbtBookmarkedMcqs();
        const mistakes = window.getCbtMistakeHistoryBank();
        if (savedPill) savedPill.textContent = `${saved.length} Saved MCQs`;
        if (mistakePill) mistakePill.textContent = `${mistakes.length} Past Mistakes / 50-50 Guesses`;
    }

window.toggleCbtCurrentQuestionBookmark = function() {
        if (typeof window.syncGlobalCbtWindowState === 'function') window.syncGlobalCbtWindowState();
        const st = window.cbtState;
        const activeTest = (st && st.activeTest) || window.activeCbtTest;
        if (!activeTest || !Array.isArray(activeTest.questions)) {
            if (typeof showToast === 'function') showToast('Open any CBT test to bookmark the current question, or add custom notes inside My Saved MCQs Notebook.', 'info');
            return;
        }
        const curIdx = typeof st?.currentIndex === 'number' ? st.currentIndex : 0;
        const qObj = activeTest.questions[curIdx];
        if (!qObj) return;
        const qText = String(qObj.q || qObj.qEn || qObj.question || '').trim();
        if (!qText) return;

        const list = window.getCbtBookmarkedMcqs();
        const existingIdx = list.findIndex(item => String(item.q || '').trim() === qText);
        const iconEl = document.getElementById('cbt-bookmark-question-icon');
        const txtEl = document.getElementById('cbt-bookmark-question-btn-text');

        if (existingIdx >= 0) {
            list.splice(existingIdx, 1);
            if (iconEl) iconEl.className = 'fa-regular fa-bookmark';
            if (txtEl) txtEl.textContent = 'Bookmark MCQ';
            if (typeof showToast === 'function') showToast('Removed from Saved MCQs Notebook', 'info');
        } else {
            const opts = Array.isArray(qObj.optionsEn) ? qObj.optionsEn : (Array.isArray(qObj.options) ? qObj.options : []);
            const ansIdx = Number(qObj.correctIndex ?? qObj.answer ?? 0);
            list.unshift({
                q: qText,
                qHi: qObj.qHi || qText,
                options: opts,
                optionsHi: Array.isArray(qObj.optionsHi) ? qObj.optionsHi : opts,
                answer: ansIdx,
                explanation: qObj.explanation || '',
                section: qObj.section || 'General',
                subTopic: window.classifyCbtQuestionSubTopic(qObj),
                testTitle: activeTest.title || 'CBT Mock',
                savedAt: new Date().toLocaleDateString('en-IN'),
                srsIntervalDays: 1,
                nextReviewTs: Date.now()
            });
            if (iconEl) iconEl.className = 'fa-solid fa-bookmark text-indigo-600';
            if (txtEl) txtEl.textContent = 'Bookmarked';
            if (typeof showToast === 'function') showToast('Saved to My Saved MCQs Revision Notebook!', 'success');
        }
        window.saveCbtBookmarkedMcqs(list);
    };

window.bookmarkCbtQuestionFromScorecard = function(qIdx) {
        if (typeof window.syncGlobalCbtWindowState === 'function') window.syncGlobalCbtWindowState();
        const activeTest = (window.cbtState && window.cbtState.activeTest) || window.activeCbtTest;
        if (!activeTest || !Array.isArray(activeTest.questions)) return;
        const qObj = activeTest.questions[Number(qIdx)];
        if (!qObj) return;
        const qText = String(qObj.q || qObj.qEn || qObj.question || '').trim();
        if (!qText) return;

        const list = window.getCbtBookmarkedMcqs();
        const existingIdx = list.findIndex(item => String(item.q || '').trim() === qText);
        const btnEl = document.getElementById(`cbt-scorecard-bm-btn-${qIdx}`);
        if (existingIdx >= 0) {
            list.splice(existingIdx, 1);
            if (btnEl) {
                btnEl.style.background = 'rgba(79,70,229,0.08)';
                btnEl.innerHTML = `<i class="fa-regular fa-bookmark"></i> Bookmark for 1-Click Revision`;
            }
            if (typeof showToast === 'function') showToast('Removed from My Saved MCQs Notebook', 'info');
        } else {
            const opts = Array.isArray(qObj.optionsEn) ? qObj.optionsEn : (Array.isArray(qObj.options) ? qObj.options : []);
            const ansIdx = Number(qObj.correctIndex ?? qObj.answer ?? 0);
            list.unshift({
                q: qText,
                qHi: qObj.qHi || qText,
                options: opts,
                optionsHi: Array.isArray(qObj.optionsHi) ? qObj.optionsHi : opts,
                answer: ansIdx,
                explanation: qObj.explanation || '',
                section: qObj.section || 'General',
                subTopic: window.classifyCbtQuestionSubTopic(qObj),
                testTitle: activeTest.title || 'CBT Scorecard Review',
                savedAt: new Date().toLocaleDateString('en-IN'),
                srsIntervalDays: 1,
                nextReviewTs: Date.now()
            });
            if (btnEl) {
                btnEl.style.background = 'rgba(79,70,229,0.22)';
                btnEl.innerHTML = `<i class="fa-solid fa-bookmark"></i> Saved in Notebook`;
            }
            if (typeof showToast === 'function') showToast('Question bookmarked to My Saved MCQs Notebook!', 'success');
        }
        window.saveCbtBookmarkedMcqs(list);
    };

window.openCbtSavedMcqsNotebookModal = function(initialMode) {
        const modal = document.getElementById('cbt-saved-mcqs-notebook-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
        if (initialMode === 'flashcards' || initialMode === 'bookmarks') {
            window.__cbtNotebookMode = initialMode;
        }
        window.switchCbtNotebookMode(window.__cbtNotebookMode || 'bookmarks');
    };

window.closeCbtSavedMcqsNotebookModal = function() {
        const modal = document.getElementById('cbt-saved-mcqs-notebook-modal');
        if (!modal) return;
        modal.classList.add('hidden');
        modal.style.display = 'none';
    };

window.switchCbtNotebookMode = function(mode) {
        window.__cbtNotebookMode = mode === 'flashcards' ? 'flashcards' : 'bookmarks';
        const bmBtn = document.getElementById('cbt-nb-mode-bookmarks');
        const fcBtn = document.getElementById('cbt-nb-mode-flashcards');
        const srsFilter = document.getElementById('cbt-notebook-srs-filter');
        if (bmBtn && fcBtn) {
            if (window.__cbtNotebookMode === 'bookmarks') {
                bmBtn.className = 'px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-extrabold';
                fcBtn.className = 'px-2.5 py-1 rounded-lg text-white hover:bg-white/10 font-bold';
                if (srsFilter) srsFilter.classList.add('hidden');
            } else {
                fcBtn.className = 'px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-extrabold';
                bmBtn.className = 'px-2.5 py-1 rounded-lg text-white hover:bg-white/10 font-bold';
                if (srsFilter) srsFilter.classList.remove('hidden');
            }
        }
        window.renderCbtSavedMcqsNotebookList();
    };

window.scheduleSpacedRepetitionMcq = function(sourceMode, idxOrKey, days) {
        const d = Number(days) || 1;
        const list = sourceMode === 'flashcards' ? window.getCbtMistakeHistoryBank() : window.getCbtBookmarkedMcqs();
        let targetIdx = -1;
        if (typeof idxOrKey === 'number' && Number.isInteger(idxOrKey) && list[idxOrKey]) {
            targetIdx = idxOrKey;
        } else {
            const keyStr = String(idxOrKey || '').trim();
            targetIdx = list.findIndex(item => String(item.q || item.qEn || '').trim() === keyStr);
        }
        if (targetIdx < 0 || !list[targetIdx]) return;
        list[targetIdx].srsIntervalDays = d;
        list[targetIdx].nextReviewTs = Date.now() + (d * 24 * 60 * 60 * 1000);
        list[targetIdx].lastReviewedAt = new Date().toLocaleDateString('en-IN');
        if (sourceMode === 'flashcards') {
            window.saveCbtMistakeHistoryBank(list);
        } else {
            window.saveCbtBookmarkedMcqs(list);
        }
        window.renderCbtSavedMcqsNotebookList();
        if (typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
        if (typeof showToast === 'function') showToast(`Scheduled for Spaced-Repetition Review in +${d} day(s)!`, 'success');
    };

window.renderCbtSavedMcqsNotebookList = function() {
        const container = document.getElementById('cbt-saved-mcqs-notebook-list');
        const filterEl = document.getElementById('cbt-notebook-topic-filter');
        const modeSelect = document.getElementById('cbt-notebook-mode-select');
        if (!container) return;

        const activeMode = window.__cbtNotebookMode || 'all';
        const isFlashcardMode = activeMode === 'flashcards';
        if (modeSelect && modeSelect.value !== activeMode) {
            modeSelect.value = activeMode;
        }
        const taggedBookmarks = window.getCbtBookmarkedMcqs().map(item => ({ ...item, _nbSource: 'bookmarks' }));
        const taggedMistakes = window.getCbtMistakeHistoryBank().map(item => ({ ...item, _nbSource: 'flashcards' }));
        const rawList = activeMode === 'bookmarks'
            ? taggedBookmarks
            : [...taggedMistakes, ...taggedBookmarks];

        const list = [];
        const seen = new Set();
        rawList.forEach(item => {
            const k = String(item.q || item.qEn || '').trim();
            if (k && !seen.has(k)) {
                seen.add(k);
                list.push(item);
            }
        });

        const topics = Array.from(new Set(list.map(i => i.subTopic || 'General')));
        const currentTopic = filterEl?.value || 'ALL';
        if (filterEl) {
            filterEl.innerHTML = `<option value="ALL">All Sub-Topics (${list.length})</option>` +
                topics.map(t => `<option value="${escapeHtml(t)}" ${t === currentTopic ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('');
        }
        const selectedTopic = filterEl?.value || 'ALL';
        const filtered = list.filter(i => selectedTopic === 'ALL' || (i.subTopic || 'General') === selectedTopic);

        const dueTodayCount = list.filter(i => !i.nextReviewTs || i.nextReviewTs <= Date.now()).length;
        const masteredCount = list.filter(i => Number(i.srsIntervalDays || 1) >= 7).length;

        const summaryBarHtml = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 4px;">
                <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Total Cards in Deck</div>
                        <div class="mono-num" style="font-size: 18px; font-weight: 900; color: var(--primary);">${list.length}</div>
                    </div>
                    <i class="fa-solid fa-layer-group" style="font-size: 18px; color: var(--primary); opacity: 0.75;"></i>
                </div>
                <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">SRS Due for Review</div>
                        <div class="mono-num" style="font-size: 18px; font-weight: 900; color: #d97706;">${dueTodayCount}</div>
                    </div>
                    <i class="fa-solid fa-clock-rotate-left" style="font-size: 18px; color: #d97706; opacity: 0.75;"></i>
                </div>
                <div style="background: var(--background); border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Long-Term Mastered (7d+)</div>
                        <div class="mono-num" style="font-size: 18px; font-weight: 900; color: #059669;">${masteredCount}</div>
                    </div>
                    <i class="fa-solid fa-award" style="font-size: 18px; color: #059669; opacity: 0.75;"></i>
                </div>
            </div>
        `;

        if (filtered.length === 0) {
            container.innerHTML = summaryBarHtml + `
                <div style="padding: 32px 20px; text-align: center; background: var(--background); border: 1.5px dashed var(--border); border-radius: 14px; color: var(--text-muted);">
                    <i class="fa-solid fa-book-bookmark" style="font-size: 28px; color: var(--primary); margin-bottom: 8px; display: block;"></i>
                    <div style="font-size: 14px; font-weight: 800; color: var(--secondary); margin-bottom: 4px;">Your Saved MCQs &amp; Spaced-Repetition Deck is Empty</div>
                    <div style="font-size: 12px;">Use the <strong>Quick-Save bar above</strong> to add any tricky question or formula, or click <strong>"Bookmark MCQ"</strong> during any Live CBT Mock Exam!</div>
                </div>`;
            return;
        }

        container.innerHTML = summaryBarHtml + filtered.map((item, idx) => {
            const opts = Array.isArray(item.options) ? item.options : (Array.isArray(item.optionsEn) ? item.optionsEn : []);
            const ansIdx = Number(item.answer ?? item.correctIndex ?? 0);
            const ansText = opts[ansIdx] !== undefined ? opts[ansIdx] : item.answer;
            const srsDays = Number(item.srsIntervalDays || 1);
            const modeKey = item._nbSource === 'flashcards' ? 'flashcards' : 'bookmarks';
            const rawKey = String(item.q || item.qEn || '').trim();
            const safeJsKey = JSON.stringify(rawKey).replace(/"/g, '&quot;');

            return `
                <div class="srs-flashcard-item">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px;">
                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                            <span style="padding: 3px 10px; border-radius: 999px; background: rgba(79,70,229,0.14); color: var(--primary); font-size: 11px; font-weight: 800;"><i class="fa-solid fa-tag"></i> ${escapeHtml(item.subTopic || 'General')}</span>
                            <span style="padding: 3px 10px; border-radius: 999px; background: rgba(245,158,11,0.16); color: #d97706; font-size: 11px; font-weight: 800;">⏱️ SRS Interval: ${srsDays}d</span>
                            <span style="font-size: 11px; color: var(--text-muted); font-weight: 700;">${escapeHtml(item.testTitle || 'CBT Notebook')} &bull; ${escapeHtml(item.savedAt || 'Saved')}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                            <span style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); margin-right: 2px;">Next Review:</span>
                            <button type="button" onclick="scheduleSpacedRepetitionMcq('${modeKey}', ${safeJsKey}, 1)" style="padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); font-size: 11px; font-weight: 800; cursor: pointer; background: ${srsDays===1?'#e11d48':'var(--background)'}; color: ${srsDays===1?'#fff':'var(--secondary)'};">1d</button>
                            <button type="button" onclick="scheduleSpacedRepetitionMcq('${modeKey}', ${safeJsKey}, 3)" style="padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); font-size: 11px; font-weight: 800; cursor: pointer; background: ${srsDays===3?'#d97706':'var(--background)'}; color: ${srsDays===3?'#fff':'var(--secondary)'};">3d</button>
                            <button type="button" onclick="scheduleSpacedRepetitionMcq('${modeKey}', ${safeJsKey}, 7)" style="padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); font-size: 11px; font-weight: 800; cursor: pointer; background: ${srsDays===7?'#059669':'var(--background)'}; color: ${srsDays===7?'#fff':'var(--secondary)'};">7d</button>
                            <button type="button" onclick="scheduleSpacedRepetitionMcq('${modeKey}', ${safeJsKey}, 14)" style="padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); font-size: 11px; font-weight: 800; cursor: pointer; background: ${srsDays===14?'#4f46e5':'var(--background)'}; color: ${srsDays===14?'#fff':'var(--secondary)'};">14d</button>
                            ${!isFlashcardMode ? `<button type="button" onclick="removeBookmarkFromCbtNotebook({ source: '${modeKey}', key: ${safeJsKey} })" style="padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(225,29,72,0.3); background: rgba(225,29,72,0.1); color: #e11d48; font-size: 11px; font-weight: 800; cursor: pointer; margin-left: 4px;"><i class="fa-solid fa-trash-can"></i></button>` : ''}
                        </div>
                    </div>
                    <div style="font-size: 14px; font-weight: 800; color: var(--secondary); margin-bottom: 10px; line-height: 1.5;">Q${idx + 1}. ${escapeHtml(item.q || item.qEn || '')}</div>
                    ${opts.length > 0 && !isFlashcardMode ? `
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 8px; margin-bottom: 10px;">
                            ${opts.map((o, oIdx) => `
                                <div style="font-size: 12px; padding: 7px 11px; border-radius: 8px; border: 1px solid ${oIdx === ansIdx ? 'rgba(16,185,129,0.5)' : 'var(--border)'}; background: ${oIdx === ansIdx ? 'rgba(16,185,129,0.12)' : 'var(--background)'}; color: ${oIdx === ansIdx ? '#059669' : 'var(--text-main)'}; font-weight: ${oIdx === ansIdx ? '800' : '600'};">
                                    ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(o)}
                                </div>
                            `).join('')}
                        </div>
                    ` : ''}
                    <details ${!isFlashcardMode ? 'open' : ''} style="background: var(--background); border-radius: 10px; border: 1px solid var(--border); padding: 10px 14px;">
                        <summary style="cursor: pointer; font-size: 12px; font-weight: 800; color: var(--primary); display: flex; align-items: center; justify-content: space-between;">
                            <span><i class="fa-solid fa-lightbulb" style="color: #f59e0b; margin-right: 6px;"></i> ${isFlashcardMode ? 'Click to Flip Flashcard &amp; Reveal Answer + Trick' : 'Verified Answer &amp; Concept Note'}</span>
                            <span style="font-size: 10.5px; color: var(--text-muted);">Toggle</span>
                        </summary>
                        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border); font-size: 12.5px;">
                            <div style="color: #059669; font-weight: 900; margin-bottom: 4px;"><i class="fa-solid fa-circle-check"></i> Correct Answer: ${escapeHtml(ansText)}</div>
                            ${item.explanation ? `<div style="color: var(--secondary); line-height: 1.55;"><strong>Shortcut Trick / Explanation:</strong> ${escapeHtml(item.explanation)}</div>` : ''}
                        </div>
                    </details>
                </div>
            `;
        }).join('');
    };

window.removeBookmarkFromCbtNotebook = function(idxOrTarget, skipConfirm = false) {
        const doRemove = () => {
            if (idxOrTarget && typeof idxOrTarget === 'object') {
                const src = idxOrTarget.source === 'flashcards' ? 'flashcards' : 'bookmarks';
                const keyStr = String(idxOrTarget.key || '').trim();
                const list = src === 'flashcards' ? window.getCbtMistakeHistoryBank() : window.getCbtBookmarkedMcqs();
                const matchIdx = list.findIndex(item => String(item.q || item.qEn || '').trim() === keyStr);
                if (matchIdx >= 0) {
                    list.splice(matchIdx, 1);
                    if (src === 'flashcards') window.saveCbtMistakeHistoryBank(list);
                    else window.saveCbtBookmarkedMcqs(list);
                }
            } else if (typeof idxOrTarget === 'string') {
                const keyStr = idxOrTarget.trim();
                const bList = window.getCbtBookmarkedMcqs();
                const bIdx = bList.findIndex(item => String(item.q || item.qEn || '').trim() === keyStr);
                if (bIdx >= 0) {
                    bList.splice(bIdx, 1);
                    window.saveCbtBookmarkedMcqs(bList);
                } else {
                    const mList = window.getCbtMistakeHistoryBank();
                    const mIdx = mList.findIndex(item => String(item.q || item.qEn || '').trim() === keyStr);
                    if (mIdx >= 0) {
                        mList.splice(mIdx, 1);
                        window.saveCbtMistakeHistoryBank(mList);
                    }
                }
            } else {
                const idx = Number(idxOrTarget);
                const list = window.getCbtBookmarkedMcqs();
                if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
                    list.splice(idx, 1);
                    window.saveCbtBookmarkedMcqs(list);
                }
            }
            window.renderCbtSavedMcqsNotebookList();
            if (typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
        };
        if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
            window.rpConfirmDelete(
                'Delete Saved MCQ?',
                'Are you sure you want to remove this saved MCQ from your Revision Logbook?',
                doRemove
            );
            return;
        }
        doRemove();
    };

window.clearCbtRevisionNotebookList = function() {
        const mode = window.__cbtNotebookMode || 'all';
        const label = mode === 'bookmarks'
            ? 'all Saved Bookmarks'
            : (mode === 'flashcards' ? 'all Wrong Answers' : (mode === 'unattempted' ? 'all Not Answered MCQs' : 'all Saved MCQs & Error Logbook items'));
        const doClear = () => {
            if (mode === 'bookmarks') {
                window.saveCbtBookmarkedMcqs([]);
            } else if (mode === 'flashcards') {
                const kept = window.getCbtMistakeHistoryBank().filter(x => x.mistakeType === 'unattempted');
                window.saveCbtMistakeHistoryBank(kept);
            } else if (mode === 'unattempted') {
                const kept = window.getCbtMistakeHistoryBank().filter(x => x.mistakeType !== 'unattempted');
                window.saveCbtMistakeHistoryBank(kept);
            } else {
                window.saveCbtBookmarkedMcqs([]);
                window.saveCbtMistakeHistoryBank([]);
            }
            if (window.__selectedCbtRevisionKeys) window.__selectedCbtRevisionKeys.clear();
            if (typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
            if (typeof showToast === 'function') showToast(`Cleared ${label}.`);
        };
        if (typeof window.rpConfirmDelete === 'function') {
            window.rpConfirmDelete(
                'Clear Revision Logbook?',
                `Are you sure you want to permanently delete ${label}? This action cannot be undone.`,
                doClear
            );
        } else {
            doClear();
        }
    };

window.launchCustomCbtMistakeMiniQuiz = function(limitCount, sourceType) {
        const count = Number(limitCount) || 15;
        window.closeCbtSavedMcqsNotebookModal();

        let pool = sourceType === 'bookmarks'
            ? [...window.getCbtBookmarkedMcqs()]
            : [...window.getCbtMistakeHistoryBank(), ...window.getCbtBookmarkedMcqs()];

        if (typeof window.getAllAvailableCbtTests === 'function') {
            const allCatalogTests = window.getAllAvailableCbtTests();
            allCatalogTests.forEach(t => {
                (t.questions || []).forEach(q => {
                    if (pool.length < count * 3) pool.push(q);
                });
            });
        }

        const uniqueQuestions = [];
        const seenQ = new Set();
        pool.forEach(q => {
            const qText = String(q.q || q.qEn || q.question || '').trim();
            const optsEn = Array.isArray(q.optionsEn) ? q.optionsEn : (Array.isArray(q.options) ? q.options : []);
            const optsHi = Array.isArray(q.optionsHi) ? q.optionsHi : optsEn;
            const correctIdx = Number(q.correctIndex ?? q.answer ?? 0);
            if (qText && !seenQ.has(qText) && optsEn.length >= 2) {
                seenQ.add(qText);
                const subTopic = window.classifyCbtQuestionSubTopic(q);
                uniqueQuestions.push({
                    q: qText,
                    qEn: qText,
                    qHi: q.qHi || qText,
                    options: optsEn,
                    optionsEn: optsEn,
                    optionsHi: optsHi,
                    answer: correctIdx,
                    correctIndex: correctIdx,
                    explanation: q.explanation || 'Review core concept, rule of elimination, and RP Skill exam time-saving strategy.',
                    section: q.section || subTopic,
                    subTopic
                });
            }
        });

        const selected = uniqueQuestions.slice(0, count);
        if (selected.length === 0) {
            if (typeof showToast === 'function') showToast('No wrong or saved CBT questions found yet. Attempt a CBT Mock first to collect questions for practice.', 'info');
            return;
        }
        const customTestId = 'custom_mistake_miniquiz_' + Date.now();
        const practiceMins = Math.max(5, Math.ceil(selected.length * 1.5));
        const customTestObj = {
            id: customTestId,
            title: sourceType === 'bookmarks'
                ? `Practice Session: Saved MCQs (${selected.length} Qs)`
                : `Practice Session: Wrong Answers Drill (${selected.length} Qs)`,
            category: 'Practice Session',
            examCategory: 'Practice Session',
            isPracticeSession: true,
            hasValidRule: true,
            durationMins: practiceMins,
            durationMinutes: practiceMins,
            positiveMarks: 1,
            negativeMarks: 0,
            unattemptedMarks: 0,
            passingMarks: 0,
            totalMarks: selected.length,
            questions: selected
        };
        if (!Array.isArray(window.__customRuntimeCbtTests)) window.__customRuntimeCbtTests = [];
        window.__customRuntimeCbtTests.unshift(customTestObj);

        if (typeof window.navigateTo === 'function') {
            window.navigateTo('cbttest', true, true);
        } else if (typeof window.switchView === 'function') {
            window.switchView('cbttest');
        }
        if (typeof window.requestExamNativeFullscreen === 'function') {
            window.requestExamNativeFullscreen(true);
        }
        if (typeof window.startCbtMockTest === 'function') {
            window.startCbtMockTest(customTestId, null, true);
            if (typeof showToast === 'function') showToast(`🎯 Started ${customTestObj.title} (Practice Mode — No Negative Marking)!`, 'success');
        }
    };

window.syncCbtSubmitButtonsState = function() {
    if (!portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const isMultiSection = sections.length > 1;
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
    const submittedCount = sections.filter(s => window.cbtSubmittedSectionsSet.has(s.toLowerCase())).length;
    const allSectionsDone = !isMultiSection || !strictLock || submittedCount >= sections.length;
    const isTcsSecMode = window._rpActiveCbtInterfaceTheme === 'tcs';

    const secSubmitBtn = document.getElementById('cbt-palette-submit-section-btn');
    const secSubmitLbl = document.getElementById('cbt-palette-submit-section-label');
    const bottomSecSubmitBtn = document.getElementById('cbt-bottom-submit-section-btn');
    const mobSecSubmitBtn = document.getElementById('cbt-mobile-submit-section-btn');
    const paletteAside = document.getElementById('cbt-palette-aside');
    const cbtIfaceEl = document.getElementById('cbt-active-interface');
    const paletteCollapsed = Boolean(
      paletteAside && (
        paletteAside.classList.contains('is-collapsed') ||
        paletteAside.classList.contains('rp-mobile-palette-collapsed') ||
        (typeof window !== 'undefined' && window.getComputedStyle(paletteAside).display === 'none')
      )
    );
    if (cbtIfaceEl) {
      cbtIfaceEl.classList.toggle('rp-cbt-palette-hidden', paletteCollapsed);
    }
    const showSecSubmit = isMultiSection && strictLock && submittedCount < sections.length;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 1023;
    // Strictly show Submit Section & Submit Test only in the palette on mobile; on desktop show in bottom bar only when palette is collapsed
    if (secSubmitBtn) {
      secSubmitBtn.style.setProperty('display', (showSecSubmit && !paletteCollapsed) ? 'inline-flex' : 'none', 'important');
      secSubmitBtn.disabled = !showSecSubmit;
    }
    if (bottomSecSubmitBtn) {
      bottomSecSubmitBtn.style.setProperty('display', (!isMobileViewport && showSecSubmit && paletteCollapsed) ? 'inline-flex' : 'none', 'important');
      bottomSecSubmitBtn.disabled = !showSecSubmit;
    }
    if (secSubmitLbl) {
      secSubmitLbl.textContent = isTcsSecMode ? `SUBMIT SECTION (${submittedCount + 1}/${sections.length})` : `Submit Section (${submittedCount + 1}/${sections.length})`;
    }
    if (mobSecSubmitBtn) {
      mobSecSubmitBtn.classList.toggle('is-multi-sec', showSecSubmit);
      mobSecSubmitBtn.style.display = 'none';
    }

    const submitTestBtn = document.getElementById('cbt-palette-submit-btn');
    const submitTestLbl = document.getElementById('cbt-palette-submit-label');
    const bottomSubmitTestBtn = document.getElementById('cbt-bottom-submit-test-btn');
    if (submitTestBtn) {
      submitTestBtn.style.setProperty('display', !paletteCollapsed ? 'inline-flex' : 'none', 'important');
      submitTestBtn.disabled = !allSectionsDone;
      submitTestBtn.setAttribute('aria-disabled', allSectionsDone ? 'false' : 'true');
      submitTestBtn.classList.toggle('is-locked-until-sections-done', !allSectionsDone);
      submitTestBtn.classList.toggle('is-ready-to-submit', isMultiSection && strictLock && allSectionsDone);
      submitTestBtn.title = allSectionsDone
        ? 'Click to submit your CBT exam and view your scorecard'
        : `Submit all sections first (${submittedCount}/${sections.length} submitted) to unlock Submit Test`;
    }
    if (submitTestLbl) {
      if (!allSectionsDone) {
        submitTestLbl.textContent = isTcsSecMode
          ? `SUBMIT TEST (${submittedCount}/${sections.length} SEC)`
          : `Submit Test (${submittedCount}/${sections.length} Sec)`;
      } else {
        submitTestLbl.textContent = isTcsSecMode ? 'SUBMIT TEST' : 'Submit Test';
      }
    }
    if (bottomSubmitTestBtn) {
      const isSscDesktopTheme = window._rpActiveCbtInterfaceTheme === 'ssc';
      bottomSubmitTestBtn.style.setProperty('display', (!isMobileViewport && (isSscDesktopTheme || paletteCollapsed)) ? 'inline-flex' : 'none', 'important');
      bottomSubmitTestBtn.disabled = !allSectionsDone;
      bottomSubmitTestBtn.setAttribute('aria-disabled', allSectionsDone ? 'false' : 'true');
      bottomSubmitTestBtn.classList.toggle('is-locked-until-sections-done', !allSectionsDone);
      bottomSubmitTestBtn.classList.toggle('is-ready-to-submit', isMultiSection && strictLock && allSectionsDone);
    }

    const readyBanner = document.getElementById('cbt-all-sections-done-banner');
    if (readyBanner) {
      readyBanner.style.display = (isMultiSection && strictLock && allSectionsDone) ? 'flex' : 'none';
    }
  };

window.renderCbtSectionsBar = function() {
    const bar = document.getElementById('cbt-section-tabs');
    if (!bar || !portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const currentSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || sections[0] || 'General').trim() || 'General';
    activeCbtSectionName = currentSec;
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);

    const isTcsSecMode = window._rpActiveCbtInterfaceTheme === 'tcs';
    bar.innerHTML = sections.map((sec, sIdx) => {
      const secIndices = [];
      let secAnswered = 0;
      portalState.activeCbtTest.questions.forEach((q, qi) => {
        if ((String(q.section || 'General').trim() || 'General').toLowerCase() === sec.toLowerCase()) {
          secIndices.push(qi);
          const st = cbtQuestionStatus[qi];
          if (st === 'answered' || st === 'answered_review') secAnswered++;
        }
      });
      const firstIdx = secIndices.length > 0 ? secIndices[0] : 0;
      const secCount = secIndices.length;
      const secLeft = Math.max(0, secCount - secAnswered);
      const isActive = sec.toLowerCase() === currentSec.toLowerCase();
      const remSec = cbtSectionTimersMap[sec];
      const isSubmitted = window.cbtSubmittedSectionsSet.has(sec.toLowerCase());
      const isExpired = isSubmitted || (portalState.activeCbtTest.cbtTimerMode === 'sectional' && remSec !== undefined && remSec <= 0);
      const isLockedOther = isExpired || (strictLock && !isActive);

      const lockIcon = isSubmitted ? '✅ ' : (isLockedOther ? '🔒 ' : '');
      const progPill = `<span class="rp-cbt-sec-pill mono-num" title="${secCount} Question${secCount === 1 ? '' : 's'}">${secCount} Qs</span>`;
      const partLabel = `PART-${String.fromCharCode(65 + (sIdx % 26))} ${progPill}`;
      const displayLabel = isTcsSecMode ? `${escapeHtml(sec)} ${progPill}` : partLabel;
      const disabledAttr = (isLockedOther || isSubmitted) ? 'disabled aria-disabled="true"' : '';
      return `<button type="button" class="btn btn-sm ${isActive && !isSubmitted ? 'btn-primary' : 'btn-secondary'}" ${disabledAttr} title="${escapeHtml(sec)} (${secCount} Questions)" style="flex:0 0 auto; white-space:nowrap; display:inline-flex; align-items:center; gap:5px; ${(isLockedOther || isSubmitted) ? 'opacity:0.58; cursor:not-allowed;' : ''}" onclick="jumpToCbtQuestion(${firstIdx})">${lockIcon}${displayLabel}</button>`;
    }).join('');

    window.syncCbtSubmitButtonsState();
  };

window.submitCbtCurrentSection = function() {
    if (!portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || sections[0] || 'General').trim() || 'General';
    if (window.cbtSubmittedSectionsSet.has(curSec.toLowerCase())) {
      showToast('✅ This section is already submitted.');
      return;
    }
    const remainingOpenSections = sections.filter(s => s.toLowerCase() !== curSec.toLowerCase() && !window.cbtSubmittedSectionsSet.has(s.toLowerCase()) && !(portalState.activeCbtTest.cbtTimerMode === 'sectional' && cbtSectionTimersMap[s] !== undefined && cbtSectionTimersMap[s] <= 0));

    let secTotal = 0, secAns = 0, secRev = 0, secUnans = 0;
    portalState.activeCbtTest.questions.forEach((q, idx) => {
      if ((String(q.section || 'General').trim() || 'General').toLowerCase() !== curSec.toLowerCase()) return;
      secTotal++;
      const st = cbtQuestionStatus[idx] || 'not_visited';
      if (st === 'answered') secAns++;
      else if (st === 'review' || st === 'answered_review') secRev++;
      else secUnans++;
    });

    const isFinalSec = remainingOpenSections.length === 0;
    const nextSecName = remainingOpenSections[0] || '';
    const existingModal = document.getElementById('rp-cbt-section-submit-modal');
    if (existingModal) existingModal.remove();

    const modal = document.createElement('div');
    modal.id = 'rp-cbt-section-submit-modal';
    modal.className = 'modal-backdrop';
    modal.style.cssText = 'display:flex; z-index:2147483000; background:rgba(15,23,42,0.72); align-items:center; justify-content:center; padding:14px;';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:440px; width:100%; border-radius:16px; padding:20px 22px; background:var(--surface, #ffffff); border:1px solid var(--border, #cbd5e1); box-shadow:0 24px 60px rgba(0,0,0,0.4);">
        <h4 style="margin:0 0 6px; font-size:16.5px; font-weight:900; color:var(--secondary, #0f172a);">
          <i class="fa-solid fa-layer-group" style="color:#0284c7;"></i> ${isFinalSec ? `Submit Final Section: ${escapeHtml(curSec)}?` : `Submit Section: ${escapeHtml(curSec)}?`}
        </h4>
        <p style="margin:0 0 12px; font-size:12.5px; color:var(--text-muted, #475569); line-height:1.5;">
          ${isFinalSec
            ? `Once submitted, <strong>${escapeHtml(curSec)}</strong> will be locked and the <strong>Submit Test</strong> button will become active so you can finish your CBT exam.`
            : `Once submitted, questions in <strong>${escapeHtml(curSec)}</strong> will be locked and you will move directly to <strong>${escapeHtml(nextSecName)}</strong>.`}
        </p>
        <div style="display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px; margin-bottom:16px;">
          <div style="padding:8px; border-radius:9px; background:rgba(22,163,74,0.12); border:1px solid rgba(22,163,74,0.35); text-align:center;">
            <div style="font-size:16px; font-weight:900; color:var(--success);" class="mono-num">${secAns}/${secTotal}</div>
            <div style="font-size:10.5px; font-weight:700; color:var(--success);">Answered</div>
          </div>
          <div style="padding:8px; border-radius:9px; background:rgba(124,58,237,0.12); border:1px solid rgba(124,58,237,0.35); text-align:center;">
            <div style="font-size:16px; font-weight:900; color:var(--accent);" class="mono-num">${secRev}</div>
            <div style="font-size:10.5px; font-weight:700; color:var(--accent);">Review</div>
          </div>
          <div style="padding:8px; border-radius:9px; background:rgba(220,38,38,0.12); border:1px solid rgba(220,38,38,0.35); text-align:center;">
            <div style="font-size:16px; font-weight:900; color:var(--danger);" class="mono-num">${secUnans}</div>
            <div style="font-size:10.5px; font-weight:700; color:var(--danger);">Unanswered</div>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
          <button type="button" id="rp-cbt-sec-cancel-btn" class="btn btn-secondary btn-sm">Cancel</button>
          <button type="button" id="rp-cbt-sec-confirm-btn" class="btn btn-primary btn-sm" style="background:#0284c7; border-color:#0369a1; font-weight:800;">
            ${isFinalSec ? 'Lock Final Section & Activate Submit Test' : `Lock & Move to ${escapeHtml(nextSecName)}`}
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#rp-cbt-sec-cancel-btn')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.remove(); });
    modal.querySelector('#rp-cbt-sec-confirm-btn')?.addEventListener('click', () => {
      modal.remove();
      recordCurrentCbtQuestionTimeElapsed();
      window.cbtSubmittedSectionsSet.add(curSec.toLowerCase());
      if (portalState.activeCbtTest.cbtTimerMode === 'sectional') {
        cbtSectionTimersMap[curSec] = 0;
      }
      if (isFinalSec) {
        syncGlobalCbtWindowState();
        renderCbtQuestion();
        window.syncCbtSubmitButtonsState();
        if (window.innerWidth < 1024 && typeof window.toggleCbtPaletteDrawer === 'function') {
          window.toggleCbtPaletteDrawer(true);
        }
        showToast('✅ All sections submitted! "Submit Test" is now active — click it to finish your exam.');
        return;
      }
      const nextIdx = portalState.activeCbtTest.questions.findIndex(q => (String(q.section || 'General').trim() || 'General').toLowerCase() === nextSecName.toLowerCase());
      activeCbtSectionName = nextSecName;
      if (portalState.activeCbtTest.cbtTimerMode === 'sectional') {
        cbtSecondsLeft = cbtSectionTimersMap[nextSecName] || 0;
      }
      activeCbtQIndex = nextIdx >= 0 ? nextIdx : 0;
      syncGlobalCbtWindowState();
      renderCbtQuestion();
      if (window.innerWidth < 1024 && typeof window.toggleCbtPaletteDrawer === 'function') {
        window.toggleCbtPaletteDrawer(false);
      }
      showToast(`✅ Section "${curSec}" submitted & locked. Unlocked "${nextSecName}".`);
    });
  };

window.renderCbtPalette = function() {
    const grid = document.getElementById('cbt-palette-grid');
    if (!grid || !portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();

    let countAns = 0, countNotAns = 0, countNotVis = 0, countRev = 0;
    let secAns = 0, secNotAns = 0, secNotVis = 0, secRev = 0;
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
    const isTcsTheme = window._rpActiveCbtInterfaceTheme === 'tcs';

    const secBarEl = document.getElementById('cbt-palette-section-bar');
    if (secBarEl) {
      const secPos = Math.max(1, sections.findIndex(s => s.toLowerCase() === curSec.toLowerCase()) + 1);
      const secTitleText = isTcsTheme ? curSec.toUpperCase() : curSec;
      secBarEl.textContent = (strictLock && sections.length > 1)
        ? `${secTitleText} (${secPos}/${sections.length} · Locked)`
        : secTitleText;
    }

    const palButtonsHtml = [];
    portalState.activeCbtTest.questions.forEach((qObj, idx) => {
      const st = cbtQuestionStatus[idx] || 'not_visited';
      const qSec = String(qObj.section || 'General').trim() || 'General';
      const isCurSec = qSec.toLowerCase() === curSec.toLowerCase();

      let bg = isTcsTheme ? '#ffffff' : '#cbd5e1';
      let txtCol = '#1e293b';
      let borderStyle = isTcsTheme ? '1px solid #cbd5e1' : '1px solid #94a3b8';
      let shapeClass = 'rp-pal-not-visited';
      if (st === 'answered') {
        bg = '#16a34a'; txtCol = '#ffffff'; borderStyle = 'none'; shapeClass = 'rp-pal-answered';
        countAns++; if (isCurSec) secAns++;
      } else if (st === 'not_answered') {
        bg = '#dc2626'; txtCol = '#ffffff'; borderStyle = 'none'; shapeClass = 'rp-pal-not-answered';
        countNotAns++; if (isCurSec) secNotAns++;
      } else if (st === 'review' || st === 'answered_review') {
        bg = '#7c3aed'; txtCol = '#ffffff'; borderStyle = 'none'; shapeClass = st === 'answered_review' ? 'rp-pal-ans-review' : 'rp-pal-review';
        countRev++; if (isCurSec) secRev++;
      } else {
        countNotVis++; if (isCurSec) secNotVis++;
      }

      // In strict sectional lock mode, only expose the active section's questions in the palette (locked sections stay inaccessible until submitted)
      if (strictLock && sections.length > 1 && !isCurSec) {
        return;
      }

      const activePalFilter = window._rpCbtPaletteFilter || 'all';
      if (!matchesCbtPaletteFilter(st, activePalFilter)) {
        return;
      }

      const isSecSubmitted = window.cbtSubmittedSectionsSet.has(qSec.toLowerCase());
      const isSecExpired = portalState.activeCbtTest.cbtTimerMode === 'sectional' && cbtSectionTimersMap[qSec] !== undefined && cbtSectionTimersMap[qSec] <= 0;
      const isOtherSecLocked = isSecSubmitted || isSecExpired || (strictLock && !isCurSec);
      const confTag = cbtQuestionConfidenceMap[idx];
      const confDot = isOtherSecLocked ? '🔒' : (confTag === 'guess' ? '🤔' : (confTag === 'sure' ? '✓' : ''));
      const activeCls = idx === activeCbtQIndex ? ' rp-pal-current' : '';
      const disabledAttr = isOtherSecLocked ? 'disabled aria-disabled="true"' : '';
      palButtonsHtml.push(`<button type="button" class="rp-cbt-pal-btn ${shapeClass}${activeCls}" ${disabledAttr} onclick="jumpToCbtQuestion(${idx})" title="${isOtherSecLocked ? 'Locked — submit current section first' : `Q${idx + 1} (${escapeHtml(qSec)})`}" style="background: ${bg}; color: ${txtCol}; border: ${borderStyle}; font-weight: 800; font-size: 12px; cursor: ${isOtherSecLocked ? 'not-allowed' : 'pointer'}; opacity: ${isOtherSecLocked ? '0.42' : '1'}; position: relative;">${idx + 1}<sup style="font-size:8px;">${confDot}</sup></button>`);
    });
    grid.innerHTML = palButtonsHtml.length > 0
      ? palButtonsHtml.join('')
      : '<div style="grid-column:1/-1; font-size:11px; color:var(--text-muted); text-align:center; padding:10px 4px;">No questions match this filter.</div>';
    if (typeof window.updateCbtFlaggedReviewButton === 'function') {
      window.updateCbtFlaggedReviewButton(cbtQuestionStatus, activeCbtQIndex, portalState.activeCbtTest.questions, strictLock, curSec);
    }

    const elAns = document.getElementById('cbt-count-answered');
    const elNotAns = document.getElementById('cbt-count-not-answered');
    const elNotVis = document.getElementById('cbt-count-not-visited');
    const elRev = document.getElementById('cbt-count-review');

    if (elAns) elAns.innerText = countAns;
    if (elNotAns) elNotAns.innerText = countNotAns;
    if (elNotVis) elNotVis.innerText = countNotVis;
    if (elRev) elRev.innerText = countRev;

    const sscTotalAnsEl = document.getElementById('cbt-ssc-total-answered-count');
    if (sscTotalAnsEl) sscTotalAnsEl.innerText = countAns;

    const partIdx = Math.max(0, sections.indexOf(curSec));
    const partCode = `PART-${String.fromCharCode(65 + (partIdx % 26))}`;
    const sscAnTitle = document.getElementById('cbt-ssc-an-title');
    const sscAnAns = document.getElementById('cbt-ssc-an-ans');
    const sscAnNotAns = document.getElementById('cbt-ssc-an-notans');
    const sscAnRev = document.getElementById('cbt-ssc-an-rev');
    const sscAnNotVis = document.getElementById('cbt-ssc-an-notvis');
    if (sscAnTitle) sscAnTitle.innerText = `${partCode} Analysis`;
    if (sscAnAns) sscAnAns.innerText = secAns;
    if (sscAnNotAns) sscAnNotAns.innerText = secNotAns;
    if (sscAnRev) sscAnRev.innerText = secRev;
    if (sscAnNotVis) sscAnNotVis.innerText = secNotVis;
    window.syncCbtSubmitButtonsState();
  };

window.jumpToCbtQuestion = function(idx) {
    if (!portalState.activeCbtTest || !portalState.activeCbtTest.questions[idx]) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
    const targetSec = String(portalState.activeCbtTest.questions[idx].section || 'General').trim() || 'General';
    const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
    if (window.cbtSubmittedSectionsSet.has(targetSec.toLowerCase())) {
      showToast(`🔒 Section "${targetSec}" has already been submitted and locked.`);
      return;
    }
    if (strictLock && targetSec.toLowerCase() !== curSec.toLowerCase()) {
      showToast(`🔒 Section Locked! Complete & click "Submit Section" for "${curSec}" before opening "${targetSec}".`);
      return;
    }
    if (portalState.activeCbtTest.cbtTimerMode === 'sectional' && targetSec.toLowerCase() !== curSec.toLowerCase()) {
      if (cbtSectionTimersMap[targetSec] !== undefined && cbtSectionTimersMap[targetSec] <= 0) {
        showToast('🔒 Section "' + targetSec + '" timer has already expired and is locked!');
        return;
      }
      if (curSec) cbtSectionTimersMap[curSec] = cbtSecondsLeft;
      activeCbtSectionName = targetSec;
      cbtSecondsLeft = cbtSectionTimersMap[targetSec] !== undefined ? cbtSectionTimersMap[targetSec] : cbtSecondsLeft;
    }
    recordCurrentCbtQuestionTimeElapsed();
    activeCbtQIndex = idx;
    syncGlobalCbtWindowState();
    renderCbtQuestion();
    if (window.innerWidth < 1024 && typeof window.toggleCbtPaletteDrawer === 'function') {
      window.toggleCbtPaletteDrawer(false);
    }
  };

window.cbtSaveAndNext = function() {
    if (!portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
    const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
    if (window.cbtSubmittedSectionsSet.has(curSec.toLowerCase())) {
      showToast('✅ All sections are submitted! Click "Submit Test" to finish.');
      return;
    }
    if (cbtUserResponses[activeCbtQIndex] !== undefined) {
      cbtQuestionStatus[activeCbtQIndex] = 'answered';
    } else {
      cbtQuestionStatus[activeCbtQIndex] = 'not_answered';
    }
    let nextIdx = activeCbtQIndex + 1;
    while (nextIdx < portalState.activeCbtTest.questions.length) {
      const candidateSec = String(portalState.activeCbtTest.questions[nextIdx]?.section || 'General').trim() || 'General';
      if (!window.cbtSubmittedSectionsSet.has(candidateSec.toLowerCase())) break;
      nextIdx++;
    }
    if (nextIdx < portalState.activeCbtTest.questions.length) {
      const nextSec = String(portalState.activeCbtTest.questions[nextIdx]?.section || 'General').trim() || 'General';
      if (strictLock && nextSec.toLowerCase() !== curSec.toLowerCase()) {
        const firstIdxOfCurSec = portalState.activeCbtTest.questions.findIndex(q => (String(q.section || 'General').trim() || 'General').toLowerCase() === curSec.toLowerCase());
        recordCurrentCbtQuestionTimeElapsed();
        activeCbtQIndex = firstIdxOfCurSec >= 0 ? firstIdxOfCurSec : activeCbtQIndex;
        syncGlobalCbtWindowState();
        renderCbtQuestion();
        showToast('🔒 End of "' + curSec + '" reached! Review your answers or click "Submit Section" to unlock the next section.');
        return;
      }
      window.jumpToCbtQuestion(nextIdx);
    } else {
      recordCurrentCbtQuestionTimeElapsed();
      renderCbtQuestion();
      if (sections.length > 1) {
        showToast('ℹ️ End of "' + curSec + '" reached! Click "Submit Section" when ready.');
      }
    }
  };

window.cbtMarkForReviewAndNext = function() {
    if (!portalState.activeCbtTest) return;
    if (!(window.cbtSubmittedSectionsSet instanceof Set)) window.cbtSubmittedSectionsSet = new Set();
    const sections = getCbtOrderedSections(portalState.activeCbtTest);
    const strictLock = isCbtStrictSectionalLockActive(portalState.activeCbtTest, sections);
    const curSec = String(portalState.activeCbtTest.questions[activeCbtQIndex]?.section || activeCbtSectionName || 'General').trim() || 'General';
    if (window.cbtSubmittedSectionsSet.has(curSec.toLowerCase())) {
      showToast('✅ All sections are submitted! Click "Submit Test" to finish.');
      return;
    }
    cbtQuestionStatus[activeCbtQIndex] = cbtUserResponses[activeCbtQIndex] !== undefined ? 'answered_review' : 'review';
    let nextIdx = activeCbtQIndex + 1;
    while (nextIdx < portalState.activeCbtTest.questions.length) {
      const candidateSec = String(portalState.activeCbtTest.questions[nextIdx]?.section || 'General').trim() || 'General';
      if (!window.cbtSubmittedSectionsSet.has(candidateSec.toLowerCase())) break;
      nextIdx++;
    }
    if (nextIdx < portalState.activeCbtTest.questions.length) {
      const nextSec = String(portalState.activeCbtTest.questions[nextIdx]?.section || 'General').trim() || 'General';
      if (strictLock && nextSec.toLowerCase() !== curSec.toLowerCase()) {
        const firstIdxOfCurSec = portalState.activeCbtTest.questions.findIndex(q => (String(q.section || 'General').trim() || 'General').toLowerCase() === curSec.toLowerCase());
        recordCurrentCbtQuestionTimeElapsed();
        activeCbtQIndex = firstIdxOfCurSec >= 0 ? firstIdxOfCurSec : activeCbtQIndex;
        syncGlobalCbtWindowState();
        renderCbtQuestion();
        showToast('🔒 Marked for Review! Review or click "Submit Section" to unlock the next section.');
        return;
      }
      window.jumpToCbtQuestion(nextIdx);
    } else {
      recordCurrentCbtQuestionTimeElapsed();
      renderCbtQuestion();
    }
  };

export function buildCompleteRuleDetailsGridHtml(key, r, opts = {}) {
    if (!r) {
      if (opts && opts.noRulesForCategory) {
        return '<div style="grid-column:1/-1; padding:12px 14px; color:#b91c1c; font-weight:700; text-align:center; background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.25); border-radius:10px;"><i class="fa-solid fa-triangle-exclamation"></i> No evaluation rule is uploaded for this category yet. Create one in Admin → Evaluation Rules.</div>';
      }
      return '<div style="grid-column:1/-1; padding:12px 14px; color:var(--text-muted); font-weight:600; text-align:center; background:var(--background); border:1px dashed var(--border); border-radius:10px;"><i class="fa-solid fa-circle-info" style="color:var(--primary); margin-right:6px;"></i>Select a category and rule above to inspect its specifications.</div>';
    }
    const dispName = escapeHtml(r.examDisplayName || r.examTitle || key || 'Evaluation Rule');
    const isCbt = String(r.tabType || '').toLowerCase() === 'cbttest' || String(key || '').toLowerCase().startsWith('cbttest');
    const showVal = (v, suffix = '') => (v !== undefined && v !== null && v !== '' ? `${escapeHtml(v)}${suffix}` : 'Not Set');
    if (isCbt) {
      const posMarks = r.cbtCorrectMarks ?? r.positiveMarks;
      const negMarks = r.cbtWrongMarks ?? r.negativeMarks;
      const totalM = r.totalMarks;
      const passM = r.cbtPassingMarks ?? r.passingMarks;
      const durVal = r.timeLimit || r.durationMinutes;
      const perSecTime = r.cbtPerSectionTiming || r.cbtDefaultSectionTime;
      const timerMode = r.cbtTimerMode === 'sectional'
        ? `Sectional Timer (${showVal(perSecTime, 'm/Sec')})`
        : `Overall Exam Timer (${showVal(durVal, ' Mins')})`;
      const lockMode = String(r.cbtSectionLockMode || '').toLowerCase() === 'free' ? 'Free Section Switching' : 'Strict Sectional Lock (Submit Section First)';
      const secGroups = Array.isArray(r.cbtSectionGroups) ? r.cbtSectionGroups : [];
      let secRangeCursor = 1;
      const secSummary = secGroups.length > 0
        ? secGroups.map((g, i) => {
            const qCnt = Math.max(1, parseInt(g.questionCount || g.questionsCount || r.cbtQuestionsPerSection || 25, 10) || 25);
            const startQ = secRangeCursor;
            const endQ = startQ + qCnt - 1;
            secRangeCursor = endQ + 1;
            const tM = Math.max(1, parseInt(g.timeMinutes || g.durationMinutes || perSecTime || 15, 10) || 15);
            return `${i + 1}. ${escapeHtml(g.displayName || g.sec1 || 'Section')}${g.sec2 ? ` + ${escapeHtml(g.sec2)}` : ''} (Q${startQ}–Q${endQ} · ${qCnt} Qs · ${tM}m)`;
          }).join(' | ')
        : (r.cbtNumSections || r.cbtQuestionsPerSection
            ? `${showVal(r.cbtNumSections)} Sections × ${showVal(r.cbtQuestionsPerSection)} Qs (${showVal(perSecTime, 'm/Sec')})`
            : 'Not Configured');
      const marksPill = (posMarks !== undefined && posMarks !== null && negMarks !== undefined && negMarks !== null)
        ? `+${escapeHtml(posMarks)} / -${escapeHtml(negMarks)} Marks`
        : 'Marking Not Set';
      return `
        <div style="grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:1px solid rgba(79,70,229,0.25); padding-bottom:8px; margin-bottom:4px;">
          <div>
            <span style="background:#7c3aed; color:#fff; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;">COMPLETE CBT EVALUATION RULE</span>
            <div style="font-size:14px; font-weight:900; color:var(--secondary); margin-top:3px;">⚖️ ${dispName}</div>
          </div>
          <span style="background:rgba(16,185,129,0.14); color:#059669; font-weight:800; font-size:11.5px; padding:4px 10px; border-radius:8px;">
            ⏱️ ${showVal(durVal, ' Mins')} • ${marksPill}
          </span>
        </div>
        <div style="min-width:0; overflow-wrap:anywhere;"><strong>1. Exam / Rule Name:</strong> ${dispName}</div>
        <div style="min-width:0; overflow-wrap:anywhere;"><strong>2. Timer Mode:</strong> ${escapeHtml(timerMode)}</div>
        <div style="min-width:0; overflow-wrap:anywhere;"><strong>3. Marking Scheme:</strong> +${showVal(posMarks)} Correct / -${showVal(negMarks)} Wrong</div>
        <div style="min-width:0; overflow-wrap:anywhere;"><strong>4. Total / Passing Marks:</strong> ${showVal(totalM)} / ${showVal(passM)} Marks</div>
        <div style="min-width:0; overflow-wrap:anywhere;"><strong>5. Section Lock Mode:</strong> ${escapeHtml(lockMode)}</div>
        <div style="grid-column: 1 / -1; min-width:0; overflow-wrap:anywhere;"><strong>6. Section Arrangement:</strong> ${secSummary}</div>
      `;
    }

    const bsInfo = r.backspaceMode === 'limited'
      ? 'Limited (' + showVal(r.backspaceLimit) + ' Max)'
      : (r.backspaceMode === 'until_space' ? 'Current Word Only (Until Space)' : String(r.backspaceMode || 'Not Set').toUpperCase());
    const wordMode = r.wordCountRule === '5stroke' ? '5 Chars (Strokes) = 1 Word' : (r.wordCountRule ? '1 Space = 1 Word (Actual Words)' : 'Not Set');
    const punctMode = getPunctRuleModeLabel(r.punctRuleMode, false);
    const minInitialVal = parseInt(r.minInitialWordsShown || r.initialWords, 10) || 0;
    const minInitialUnit = r.wordCountRule === '5stroke' ? 'Chars (Strokes)' : 'Words';
    const minInitialLabel = minInitialVal > 0 ? ('First ' + minInitialVal + ' ' + minInitialUnit) : 'Complete Passage';
    const rawReadSec = (r.readingTimeSeconds !== undefined && r.readingTimeSeconds !== null && Number(r.readingTimeSeconds) >= 0)
      ? Math.round(Number(r.readingTimeSeconds))
      : Math.round((Number(r.readingTimeMinutes) || 0) * 60);
    const readDurLabel = rawReadSec <= 0
      ? '0 Sec'
      : (rawReadSec < 60
        ? `${rawReadSec} Sec`
        : (rawReadSec % 60 === 0 ? `${Math.round(rawReadSec / 60)} Mins` : `${Math.floor(rawReadSec / 60)}m ${rawReadSec % 60}s`));
    const isAudioOrPitmanRule = String(r.tabType || '').toLowerCase() === 'audio' || String(r.tabType || '').toLowerCase() === 'pitman' || String(key || '').toLowerCase().startsWith('audio_') || String(key || '').toLowerCase().startsWith('pitman_');

    return `
      <div style="grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:1px solid rgba(79,70,229,0.25); padding-bottom:8px; margin-bottom:4px;">
        <div>
          <span style="background:#4f46e5; color:#fff; font-size:10px; font-weight:800; padding:2px 8px; border-radius:999px;">SELECTED EVALUATION RULE DETAILS (COMPLETE PARAMETERS)</span>
          <div style="font-size:14.5px; font-weight:900; color:var(--secondary); margin-top:3px;">⚖️ ${dispName}</div>
        </div>
        <span style="background:rgba(16,185,129,0.14); color:#059669; font-weight:800; font-size:11.5px; padding:4px 10px; border-radius:8px;">
          ⏱️ ${showVal(r.timeLimit, ' Mins')} • 🎯 Pass Accuracy: ${showVal(r.passingAccuracy, '%')}
        </span>
      </div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>1. Exam Name:</strong> ${dispName}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>2. Duration:</strong> ${showVal(r.timeLimit, ' Mins')}${isAudioOrPitmanRule ? ` · Read: ${escapeHtml(readDurLabel)}` : ''}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>3. Word Count Rule:</strong> ${escapeHtml(wordMode)}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>4. Total / Passing Marks:</strong> ${showVal(r.totalMarks)} / ${showVal(r.passingMarks)} Marks</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>5. Passing Accuracy:</strong> ${showVal(r.passingAccuracy, '%')} (Ignored Error Grace: ${showVal(r.ignoredErrorPct ?? r.ignoreErrorPct ?? 0, '%')})</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>6. Backspace Rule:</strong> ${escapeHtml(bsInfo)}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>7. Highlight &amp; Auto-Scroll:</strong> Highlight ${escapeHtml(String(r.highlightMode || 'Not Set').toUpperCase())} • Scroll ${escapeHtml(String(r.autoScrollMode || 'Not Set').toUpperCase())}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>8. Full / Half Mistake Weight:</strong> Full ${showVal(r.fullMistakeWeight)} / Half ${showVal(r.halfMistakeWeight)} (Wrong -${showVal(r.deductWrong)}, Omit -${showVal(r.deductOmission)})</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>9. Extra / Sing-Plural:</strong> -${showVal(r.deductExtraWord)} / -${showVal(r.deductSingularPlural)}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>10. Punctuation Rule:</strong> ${escapeHtml(punctMode)} (-${showVal(r.deductPunctuation)})</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>11. Capital / Para Change:</strong> -${showVal(r.deductCapital)} / -${showVal(r.deductParaChange ?? r.deductParaNotChanged)}</div>
      <div style="min-width:0; word-break:normal; overflow-wrap:break-word;"><strong>12. Min Gross Stroke &amp; View:</strong> ${showVal(r.minGrossStrokePct ?? 0, '%')} • ${escapeHtml(minInitialLabel)}</div>
    `;
  }

window.toggleRevisionItemMastered = function(src, idx) {
    const isBm = src === 'bm';
    const list = isBm
      ? (typeof window.getCbtBookmarkedMcqs === 'function' ? window.getCbtBookmarkedMcqs() : [])
      : (typeof window.getCbtMistakeHistoryBank === 'function' ? window.getCbtMistakeHistoryBank() : []);
    if (!list[idx]) return;
    const currentlyMastered = Number(list[idx].srsIntervalDays || 1) >= 7;
    const nextDays = currentlyMastered ? 1 : 14;
    list[idx].srsIntervalDays = nextDays;
    list[idx].nextReviewTs = Date.now() + nextDays * 86400000;
    if (isBm && typeof window.saveCbtBookmarkedMcqs === 'function') window.saveCbtBookmarkedMcqs(list);
    else if (!isBm && typeof window.saveCbtMistakeHistoryBank === 'function') window.saveCbtMistakeHistoryBank(list);
    window.renderDedicatedCbtRevisionTab();
    showToast(currentlyMastered ? 'Moved question back to Needs Review.' : 'Marked question as Mastered!');
  };

window.renderDedicatedCbtRevisionTab = function() {
    if (typeof window.renderCbtSavedMcqsNotebookList === 'function') {
      window.renderCbtSavedMcqsNotebookList();
    }

    const bookmarks = typeof window.getCbtBookmarkedMcqs === 'function' ? window.getCbtBookmarkedMcqs() : [];
    const mistakes = typeof window.getCbtMistakeHistoryBank === 'function' ? window.getCbtMistakeHistoryBank() : [];
    const wrongOnly = mistakes.map((item, i) => ({ item, i })).filter(x => x.item.mistakeType !== 'unattempted');
    const unattemptedOnly = mistakes.map((item, i) => ({ item, i })).filter(x => x.item.mistakeType === 'unattempted');
    const mode = window.__cbtNotebookMode || 'all';
    const totalAll = bookmarks.length + mistakes.length;

    const bmBtn = document.getElementById('rev-tab-btn-bookmarks');
    const fcBtn = document.getElementById('rev-tab-btn-flashcards');
    const unBtn = document.getElementById('rev-tab-btn-unattempted');
    const allBtn = document.getElementById('rev-tab-btn-all');
    if (bmBtn) {
      bmBtn.className = mode === 'bookmarks' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      bmBtn.textContent = `Saved Bookmarks (${bookmarks.length})`;
    }
    if (fcBtn) {
      fcBtn.className = mode === 'flashcards' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      fcBtn.textContent = `Wrong Answers (${wrongOnly.length})`;
    }
    if (unBtn) {
      unBtn.className = mode === 'unattempted' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      unBtn.textContent = `Not Answered (${unattemptedOnly.length})`;
    }
    if (allBtn) {
      allBtn.className = mode === 'all' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      allBtn.textContent = `All Questions (${totalAll})`;
    }

    const masteredCount = [...bookmarks, ...mistakes].filter(x => Number(x.srsIntervalDays || 1) >= 7).length;
    const needsReviewCount = Math.max(0, totalAll - masteredCount);

    const kpiStrip = document.getElementById('cbt-revision-kpi-strip');
    if (kpiStrip) {
      kpiStrip.innerHTML = `
        <div style="padding:10px 14px; border-radius:10px; background:rgba(124,58,237,0.06); border:1px solid rgba(124,58,237,0.22);">
          <div style="font-size:11px; color:var(--text-muted); font-weight:700;">Saved Bookmarks</div>
          <div style="font-size:21px; font-weight:900; color:#7c3aed; font-variant-numeric:tabular-nums;">${bookmarks.length}</div>
        </div>
        <div style="padding:10px 14px; border-radius:10px; background:rgba(225,29,72,0.06); border:1px solid rgba(225,29,72,0.22);">
          <div style="font-size:11px; color:var(--text-muted); font-weight:700;">Wrong Answers</div>
          <div style="font-size:21px; font-weight:900; color:#e11d48; font-variant-numeric:tabular-nums;">${wrongOnly.length}</div>
        </div>
        <div style="padding:10px 14px; border-radius:10px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.28);">
          <div style="font-size:11px; color:var(--text-muted); font-weight:700;">Not Answered</div>
          <div style="font-size:21px; font-weight:900; color:#d97706; font-variant-numeric:tabular-nums;">${unattemptedOnly.length}</div>
        </div>
        <div style="padding:10px 14px; border-radius:10px; background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.22);">
          <div style="font-size:11px; color:var(--text-muted); font-weight:700;">Mastered / Review</div>
          <div style="font-size:21px; font-weight:900; color:#059669; font-variant-numeric:tabular-nums;">${masteredCount} <span style="font-size:12px; color:#d97706; font-weight:800;">/ ${needsReviewCount}</span></div>
        </div>
      `;
    }

    const inlineList = document.getElementById('cbt-revision-inline-list');
    if (!inlineList) return;

    let rawItems = [];
    if (mode === 'bookmarks') {
      rawItems = bookmarks.map((item, i) => Object.assign({}, item, { _src: 'bm', _idx: i }));
    } else if (mode === 'flashcards') {
      rawItems = wrongOnly.map(({ item, i }) => Object.assign({}, item, { _src: 'err', _idx: i }));
    } else if (mode === 'unattempted') {
      rawItems = unattemptedOnly.map(({ item, i }) => Object.assign({}, item, { _src: 'err', _idx: i }));
    } else {
      rawItems = [
        ...mistakes.map((item, i) => Object.assign({}, item, { _src: 'err', _idx: i })),
        ...bookmarks.map((item, i) => Object.assign({}, item, { _src: 'bm', _idx: i }))
      ];
    }

    const q = (document.getElementById('cbt-rev-search-input')?.value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('cbt-rev-srs-filter')?.value || 'ALL';

    if (q) {
      rawItems = rawItems.filter(item =>
        String(item.q || '').toLowerCase().includes(q) ||
        String(item.section || '').toLowerCase().includes(q) ||
        String(item.subTopic || '').toLowerCase().includes(q) ||
        String(item.explanation || '').toLowerCase().includes(q)
      );
    }
    if (statusFilter === 'NEEDS_REVIEW' || statusFilter === 'DUE') {
      rawItems = rawItems.filter(item => Number(item.srsIntervalDays || 1) < 7);
    } else if (statusFilter === 'MASTERED') {
      rawItems = rawItems.filter(item => Number(item.srsIntervalDays || 1) >= 7);
    }

    if (!window.__selectedCbtRevisionKeys) window.__selectedCbtRevisionKeys = new Set();

    const clearBtn = document.getElementById('btn-cbt-rev-clear-list');
    const quizBtn = document.getElementById('btn-cbt-rev-practice-quiz');
    if (clearBtn) {
      clearBtn.disabled = rawItems.length === 0;
      clearBtn.style.opacity = rawItems.length === 0 ? '0.5' : '1';
      clearBtn.style.cursor = rawItems.length === 0 ? 'not-allowed' : 'pointer';
    }
    if (quizBtn) {
      quizBtn.disabled = totalAll === 0;
      quizBtn.style.opacity = totalAll === 0 ? '0.5' : '1';
      quizBtn.style.cursor = totalAll === 0 ? 'not-allowed' : 'pointer';
    }
    if (!window.isPortalDataLoading) {
      const syncToast = document.getElementById('bg-sync-status-pill');
      if (syncToast) syncToast.style.display = 'none';
    }

    if (rawItems.length === 0) {
      window.__lastFilteredCbtRevisionKeys = [];
      window.__selectedCbtRevisionKeys.clear();
      const emptyMsg = mode === 'unattempted'
        ? 'No unanswered CBT questions logged yet. Any question you leave unanswered in a CBT Mock Exam will appear here automatically.'
        : (mode === 'flashcards'
            ? 'No wrong answers logged yet. Take a CBT Mock Exam and any wrong question will appear here automatically.'
            : (mode === 'bookmarks'
                ? 'No saved bookmarks yet. Click Bookmark during any CBT Mock Exam to save questions for quick revision.'
                : 'No saved questions here yet. Take a CBT Mock Exam and any wrong, unanswered, or bookmarked questions will appear here automatically.'));
      inlineList.innerHTML = `<div style="padding:28px; text-align:center; color:var(--text-muted); border:1px dashed var(--border); border-radius:12px; font-size:12.5px;">${escapeHtml(emptyMsg)}</div>`;
      if (typeof window.syncCbtRevisionBulkBar === 'function') window.syncCbtRevisionBulkBar();
      return;
    }

    const visibleKeyList = rawItems.map(item => `${item._src}:${item._idx}`);
    const visibleKeySet = new Set(visibleKeyList);
    Array.from(window.__selectedCbtRevisionKeys).forEach(k => {
      if (!visibleKeySet.has(k)) window.__selectedCbtRevisionKeys.delete(k);
    });
    window.__lastFilteredCbtRevisionKeys = visibleKeyList;

    inlineList.innerHTML = rawItems.map((item, cardIdx) => {
      const opts = Array.isArray(item.options) && item.options.length > 0 ? item.options : (Array.isArray(item.optionsEn) ? item.optionsEn : []);
      const correctIdx = Number(item.answer ?? item.correctIndex ?? 0);
      const isMastered = Number(item.srsIntervalDays || 1) >= 7;
      const isErr = item._src === 'err';
      const isUnattempted = isErr && item.mistakeType === 'unattempted';
      const revKey = `${item._src}:${item._idx}`;
      const isChecked = window.__selectedCbtRevisionKeys.has(revKey);
      const cardDomId = `rev-interactive-card-${item._src}-${item._idx}-${cardIdx}`;
      const wrongTimes = Number(item.wrongCount ?? (isErr && !isUnattempted ? 1 : 0)) || 0;
      const unattemptedTimes = Number(item.unattemptedCount ?? (isUnattempted ? 1 : 0)) || 0;
      const correctTimes = Number(item.correctCount) || 0;
      const attemptTimes = Number(item.attemptCount) || (wrongTimes + correctTimes);
      const userPickedIdx = (!isUnattempted && item.userPicked !== undefined && item.userPicked !== null && Number.isFinite(Number(item.userPicked)) && Number(item.userPicked) >= 0)
        ? Number(item.userPicked)
        : -1;
      const userPickedText = (userPickedIdx >= 0 && opts[userPickedIdx] !== undefined)
        ? `(${String.fromCharCode(65 + userPickedIdx)}) ${opts[userPickedIdx]}`
        : '';
      const borderLeftColor = isMastered ? '#10b981' : (isUnattempted ? '#f59e0b' : (isErr ? '#e11d48' : '#7c3aed'));
      const typeLabelColor = isUnattempted ? '#b45309' : (isErr ? '#be123c' : '#6d28d9');
      const typeLabelText = isUnattempted
        ? 'Not Answered'
        : (isErr ? (item.confidenceTag === 'guess' ? '50-50 Guess' : 'Wrong Answer') : 'Saved Bookmark');

      return `
        <div id="${cardDomId}" style="background:${isChecked ? 'rgba(37,99,235,0.05)' : 'var(--background)'}; border:1px solid ${isChecked ? 'var(--primary)' : 'var(--border)'}; border-left:4px solid ${borderLeftColor}; border-radius:12px; padding:14px 16px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; font-size:11.5px; font-variant-numeric:tabular-nums;">
              <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="window.toggleSelectCbtRevisionItem('${revKey}', this.checked)" aria-label="Select question ${cardIdx + 1}" style="width:16px; height:16px; accent-color:var(--primary); cursor:pointer; flex-shrink:0;">
              <strong style="color:${typeLabelColor};">${typeLabelText}</strong>
              <span style="color:var(--text-muted);">&middot;</span>
              <span style="color:var(--secondary); font-weight:700;">${window.escapeHtml(item.section || 'General')}${item.subTopic && item.subTopic !== item.section ? ' / ' + window.escapeHtml(item.subTopic) : ''}</span>
              ${item.testTitle ? `<span style="color:var(--text-muted);">&middot;</span><span style="color:var(--text-muted); font-weight:600;">${window.escapeHtml(item.testTitle)}</span>` : ''}
              <span style="color:var(--text-muted);">&middot;</span>
              <span style="font-weight:800; color:${isMastered ? '#059669' : '#d97706'};">${isMastered ? 'Mastered' : 'Needs Review'}</span>
              <span style="color:var(--text-muted);">&middot;</span>
              <span class="rev-item-stats-readout" style="display:inline-flex; gap:8px; align-items:center; font-weight:800;">
                ${unattemptedTimes > 0 ? `<span style="color:#d97706;">Skipped: ${unattemptedTimes}x</span>` : ''}
                <span style="color:#dc2626;">Wrong: ${wrongTimes}x</span>
                <span style="color:#059669;">Correct: ${correctTimes}x</span>
                <span style="color:var(--text-muted);">Answered: ${attemptTimes}x</span>
              </span>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-sm ${isMastered ? 'btn-secondary' : 'btn-success'}" style="padding:4px 10px; font-size:11px; min-height:28px;" onclick="window.toggleRevisionItemMastered('${item._src}', ${item._idx})">
                <i class="fa-solid ${isMastered ? 'fa-rotate-left' : 'fa-check'}"></i> ${isMastered ? 'Mark Needs Review' : 'Mark Mastered'}
              </button>
              <button type="button" class="btn btn-sm btn-danger" style="padding:4px 8px; font-size:11px; min-height:28px;" onclick="window.deleteRevisionItem('${item._src}', ${item._idx})" title="Delete question">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </div>

          <div style="font-size:14px; font-weight:800; color:var(--secondary); line-height:1.45;">
            Q${cardIdx + 1}. ${window.escapeHtml(item.q || item.qEn || '')}
          </div>
          ${isUnattempted
            ? `<div style="font-size:11.5px; font-weight:700; color:#b45309; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.3); padding:5px 10px; border-radius:7px;">⏭️ Not Answered in CBT Exam — click an option below to practice it now</div>`
            : (isErr && userPickedText ? `<div style="font-size:11.5px; font-weight:700; color:#dc2626; background:rgba(220,38,38,0.08); border:1px solid rgba(220,38,38,0.22); padding:5px 10px; border-radius:7px;">✖ Last Wrong Pick: ${window.escapeHtml(userPickedText)}</div>` : '')}

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px;">
            ${opts.map((optText, oIdx) => `
              <button type="button"
                      onclick="window.checkRevisionMcqOption('${cardDomId}', ${oIdx}, ${correctIdx}, '${item._src}', ${item._idx})"
                      data-opt-idx="${oIdx}"
                      style="text-align:left; padding:9px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--secondary); font-size:12.5px; font-weight:600; cursor:pointer; transition:all 0.15s;">
                <strong>(${String.fromCharCode(65 + oIdx)})</strong> ${window.escapeHtml(optText || '')}
              </button>
            `).join('')}
          </div>

          <div class="rev-exp-box" style="display:none; padding:10px 12px; border-radius:8px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.3); font-size:12px; color:var(--secondary);">
            <strong style="color:#059669;">Correct Answer: Option (${String.fromCharCode(65 + correctIdx)}) — ${window.escapeHtml(opts[correctIdx] || '')}</strong>
            <div style="margin-top:4px; color:var(--text-muted);">${window.escapeHtml(item.explanation || 'Review this concept carefully for upcoming exams.')}</div>
          </div>
          <div>
            <button type="button" class="btn btn-secondary btn-sm" style="font-size:11px; padding:4px 10px;" onclick="const b=document.querySelector('#${cardDomId} .rev-exp-box'); if(b) b.style.display = b.style.display==='none' ? 'block' : 'none';">
              Show / Hide Solution
            </button>
          </div>
        </div>
      `;
    }).join('');
    if (typeof window.syncCbtRevisionBulkBar === 'function') window.syncCbtRevisionBulkBar();
  };

window.checkRevisionMcqOption = function(cardDomId, chosenIdx, correctIdx, src, itemIdx) {
    const card = document.getElementById(cardDomId);
    if (!card) return;
    card.querySelectorAll('button[data-opt-idx]').forEach(btn => {
      const idx = Number(btn.getAttribute('data-opt-idx'));
      if (idx === correctIdx) {
        btn.style.background = 'rgba(16,185,129,0.18)';
        btn.style.borderColor = '#10b981';
        btn.style.color = '#065f46';
      } else if (idx === chosenIdx && chosenIdx !== correctIdx) {
        btn.style.background = 'rgba(239,68,68,0.16)';
        btn.style.borderColor = '#ef4444';
        btn.style.color = '#991b1b';
      }
    });
    const exp = card.querySelector('.rev-exp-box');
    if (exp) exp.style.display = 'block';

    // Record answered attempt count (Wrong vs Correct) and persist
    if (src && itemIdx !== undefined && itemIdx !== null) {
      const isRight = Number(chosenIdx) === Number(correctIdx);
      const list = (src === 'bm')
        ? (typeof window.getCbtBookmarkedMcqs === 'function' ? window.getCbtBookmarkedMcqs() : [])
        : (typeof window.getCbtMistakeHistoryBank === 'function' ? window.getCbtMistakeHistoryBank() : []);
      const target = list[itemIdx];
      if (target) {
        const curWrong = Number(target.wrongCount ?? (src === 'err' ? 1 : 0)) || 0;
        const curCorrect = Number(target.correctCount) || 0;
        target.wrongCount = isRight ? curWrong : curWrong + 1;
        target.correctCount = isRight ? curCorrect + 1 : curCorrect;
        target.attemptCount = (Number(target.attemptCount) || (curWrong + curCorrect)) + 1;
        target.lastAttemptedAt = new Date().toISOString();
        if (src === 'bm' && typeof window.saveCbtBookmarkedMcqs === 'function') {
          window.saveCbtBookmarkedMcqs(list);
        } else if (src === 'err' && typeof window.saveCbtMistakeHistoryBank === 'function') {
          window.saveCbtMistakeHistoryBank(list);
        }
        const statsEl = card.querySelector('.rev-item-stats-readout');
        if (statsEl) {
          statsEl.innerHTML = `
            <span style="color:#dc2626;">Wrong: ${target.wrongCount}x</span>
            <span style="color:#059669;">Correct: ${target.correctCount}x</span>
            <span style="color:var(--text-muted);">Answered: ${target.attemptCount}x</span>
          `;
        }
      }
    }
  };

window.syncCbtRevisionBulkBar = function() {
    const bulkBar = document.getElementById('cbt-rev-bulk-bar');
    const countEl = document.getElementById('cbt-rev-selected-count');
    const delBtn = document.getElementById('btn-cbt-rev-delete-selected');
    const selAllChk = document.getElementById('cbt-rev-select-all-chk');
    const visible = Array.isArray(window.__lastFilteredCbtRevisionKeys) ? window.__lastFilteredCbtRevisionKeys : [];
    const selSet = window.__selectedCbtRevisionKeys || new Set();
    const count = selSet.size;
    if (bulkBar) bulkBar.style.display = visible.length > 0 ? 'flex' : 'none';
    if (countEl) countEl.textContent = `${count} selected`;
    if (delBtn) delBtn.disabled = count === 0 || visible.length === 0;
    if (selAllChk) {
      const allChecked = visible.length > 0 && visible.every(k => selSet.has(k));
      selAllChk.checked = allChecked;
      selAllChk.indeterminate = !allChecked && visible.some(k => selSet.has(k));
    }
  };

window.toggleSelectCbtRevisionItem = function(revKey, checked) {
    if (!revKey) return;
    if (!window.__selectedCbtRevisionKeys) window.__selectedCbtRevisionKeys = new Set();
    if (checked) window.__selectedCbtRevisionKeys.add(revKey);
    else window.__selectedCbtRevisionKeys.delete(revKey);
    window.syncCbtRevisionBulkBar();
  };

window.toggleSelectAllCbtRevisionItems = function(checked) {
    if (!window.__selectedCbtRevisionKeys) window.__selectedCbtRevisionKeys = new Set();
    const visible = Array.isArray(window.__lastFilteredCbtRevisionKeys) ? window.__lastFilteredCbtRevisionKeys : [];
    visible.forEach(k => {
      if (checked) window.__selectedCbtRevisionKeys.add(k);
      else window.__selectedCbtRevisionKeys.delete(k);
    });
    window.renderDedicatedCbtRevisionTab();
  };

window.deleteSelectedCbtRevisionItems = function() {
    const selSet = window.__selectedCbtRevisionKeys || new Set();
    if (selSet.size === 0) {
      showToast('Please select at least one question to delete.');
      return;
    }
    const count = selSet.size;
    const doBulkDelete = () => {
      const bmIndices = [];
      const errIndices = [];
      selSet.forEach(k => {
        const [src, idxStr] = String(k).split(':');
        const idx = parseInt(idxStr, 10);
        if (!isNaN(idx) && idx >= 0) {
          if (src === 'bm') bmIndices.push(idx);
          else if (src === 'err') errIndices.push(idx);
        }
      });
      if (bmIndices.length > 0 && typeof window.getCbtBookmarkedMcqs === 'function') {
        const bmList = window.getCbtBookmarkedMcqs();
        bmIndices.sort((a, b) => b - a).forEach(i => { if (i < bmList.length) bmList.splice(i, 1); });
        window.saveCbtBookmarkedMcqs(bmList);
      }
      if (errIndices.length > 0 && typeof window.getCbtMistakeHistoryBank === 'function') {
        const errList = window.getCbtMistakeHistoryBank();
        errIndices.sort((a, b) => b - a).forEach(i => { if (i < errList.length) errList.splice(i, 1); });
        window.saveCbtMistakeHistoryBank(errList);
      }
      selSet.clear();
      window.renderDedicatedCbtRevisionTab();
      showToast(`Deleted ${count} selected MCQ${count === 1 ? '' : 's'} from Revision Logbook.`);
    };
    if (typeof window.rpConfirmDelete === 'function') {
      window.rpConfirmDelete(
        `Delete ${count} Selected Question${count === 1 ? '' : 's'}?`,
        `Are you sure you want to permanently remove ${count} selected MCQ${count === 1 ? '' : 's'} from your Saved MCQs & Error Logbook?`,
        doBulkDelete
      );
    } else {
      doBulkDelete();
    }
  };

window.deleteRevisionItem = function(src, idx, skipConfirm = false) {
    const doDelete = () => {
      if (src === 'bm') {
        const list = typeof window.getCbtBookmarkedMcqs === 'function' ? window.getCbtBookmarkedMcqs() : [];
        list.splice(idx, 1);
        window.saveCbtBookmarkedMcqs(list);
      } else {
        const list = typeof window.getCbtMistakeHistoryBank === 'function' ? window.getCbtMistakeHistoryBank() : [];
        list.splice(idx, 1);
        window.saveCbtMistakeHistoryBank(list);
      }
      if (window.__selectedCbtRevisionKeys) window.__selectedCbtRevisionKeys.clear();
      window.renderDedicatedCbtRevisionTab();
      showToast('Removed question from Revision Notebook.');
    };
    if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
      window.rpConfirmDelete(
        'Delete Question from Logbook?',
        'Are you sure you want to permanently remove this question from your Saved MCQs & Error Logbook?',
        doDelete
      );
      return;
    }
    doDelete();
  };

export function removeUselessPreTranscribeToolbars() {
    document.querySelectorAll('.rp-pre-transcribe-toolbar').forEach(el => el.remove());
  }

// #12 Palette status filter setter
window._rpCbtPaletteFilter = 'all';
window.setCbtPaletteFilter = function(filter) {
  window._rpCbtPaletteFilter = String(filter || 'all');
  document.querySelectorAll('.rp-cbt-pal-filter-btn').forEach((btn) => {
    const isAct = btn.getAttribute('data-pal-filter') === window._rpCbtPaletteFilter;
    btn.classList.toggle('active', isAct);
    btn.style.background = isAct ? 'var(--primary)' : 'var(--surface)';
    btn.style.color = isAct ? '#fff' : 'var(--secondary)';
  });
  if (typeof window.renderCbtPalette === 'function') window.renderCbtPalette();
};

// #11 Mistake-only rapid review quiz (local untimed practice copy; never overwrites history)
window.launchCbtMistakesOnlyRetest = function() {
  const lastRec = window._lastSubmittedCbtRecord;
  const reviewList = Array.isArray(lastRec?.cbtQuestionsReview) ? lastRec.cbtQuestionsReview : [];
  const missed = reviewList.filter((qr) => {
    if (!qr) return false;
    const uChoice = qr.userChoice;
    const cIdx = qr.correctIndex !== undefined ? qr.correctIndex : qr.correctAnswer;
    return uChoice === undefined || uChoice === null || uChoice === -1 || Number(uChoice) !== Number(cIdx);
  });
  if (missed.length === 0) {
    showToast('🎉 Awesome! No wrong or skipped questions to re-test.');
    return;
  }
  const existing = document.getElementById('rp-cbt-mistake-retest-modal');
  if (existing) existing.remove();
  let cur = 0;
  let picked = null;
  let score = 0;
  const modal = document.createElement('div');
  modal.id = 'rp-cbt-mistake-retest-modal';
  modal.className = 'modal-overlay';
  modal.style.cssText = 'position:fixed; inset:0; z-index:10020; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,0.68);';
  document.body.appendChild(modal);

  const renderQ = () => {
    if (cur >= missed.length) {
      modal.innerHTML = `<div class="card" style="width:100%; max-width:520px; padding:24px; border-radius:14px; text-align:center;">
        <h3 style="margin:0 0 8px 0; color:var(--primary);">Mistake Review Complete!</h3>
        <p style="font-size:15px; font-weight:800; margin:0 0 14px 0;">You got <span style="color:#059669;">${score}</span> / ${missed.length} right on your second pass.</p>
        <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('rp-cbt-mistake-retest-modal')?.remove()">Done</button>
      </div>`;
      return;
    }
    const q = missed[cur];
    const opts = Array.isArray(q.options) ? q.options : [];
    const correctIdx = Number(q.correctIndex !== undefined ? q.correctIndex : q.correctAnswer);
    const revealed = picked !== null;
    modal.innerHTML = `<div class="card" style="width:100%; max-width:640px; max-height:88vh; overflow:auto; padding:20px; border-radius:14px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong style="font-size:12.5px; color:#d97706;"><i class="fa-solid fa-bolt"></i> Mistake Re-Test · Q${cur + 1} / ${missed.length} (Untimed)</strong>
        <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('rp-cbt-mistake-retest-modal')?.remove()"><i class="fa-solid fa-xmark"></i> Close</button>
      </div>
      <div style="font-size:14.5px; font-weight:700; color:var(--secondary); line-height:1.5; margin-bottom:12px;">${escapeHtml(String(q.qText || q.q || q.qEn || ''))}</div>
      <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:12px;">
        ${opts.map((opt, idx) => {
          let bg = 'var(--background)';
          let bd = 'var(--border)';
          if (revealed) {
            if (idx === correctIdx) { bg = 'rgba(16,185,129,0.14)'; bd = '#059669'; }
            else if (idx === picked) { bg = 'rgba(239,68,68,0.14)'; bd = '#dc2626'; }
          }
          return `<button type="button" data-mr-opt="${idx}" ${revealed ? 'disabled' : ''} style="text-align:left; padding:9px 12px; border-radius:9px; border:1.5px solid ${bd}; background:${bg}; color:var(--text); font-size:13px; font-weight:600; cursor:${revealed ? 'default' : 'pointer'};"><strong>${String.fromCharCode(65 + idx)}.</strong> ${escapeHtml(String(opt || ''))}</button>`;
        }).join('')}
      </div>
      ${revealed && q.explanation ? `<div style="padding:10px 12px; border-radius:9px; background:rgba(37,99,235,0.08); font-size:12px; color:var(--secondary); margin-bottom:12px;"><strong>Explanation:</strong> ${escapeHtml(String(q.explanation))}</div>` : ''}
      <div style="display:flex; justify-content:flex-end;">
        ${revealed ? `<button type="button" class="btn btn-primary btn-sm" id="rp-mr-next-btn">${cur + 1 < missed.length ? 'Next Question →' : 'See Summary'}</button>` : '<span style="font-size:11.5px; color:var(--text-muted);">Tap an option to check instantly</span>'}
      </div>
    </div>`;
    modal.querySelectorAll('[data-mr-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        picked = Number(btn.getAttribute('data-mr-opt'));
        if (picked === correctIdx) score += 1;
        renderQ();
      });
    });
    const nextBtn = modal.querySelector('#rp-mr-next-btn');
    if (nextBtn) nextBtn.addEventListener('click', () => { cur += 1; picked = null; renderQ(); });
  };
  renderQ();
};

// #9 Full keyboard navigation inside active CBT exam
if (!window._rpCbtKeyNavBound) {
  window._rpCbtKeyNavBound = true;
  document.addEventListener('keydown', (e) => {
    if (!e || e.isComposing || e.keyCode === 229 || !e.key) return;
    if (!portalState.activeCbtTest || !window.isCbtExamActive || window.isCbtExamPaused) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = String(document.activeElement?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
    const activeUi = document.getElementById('cbt-active-interface');
    if (!activeUi || activeUi.style.display === 'none') return;
    const key = e.key;
    if (key >= '1' && key <= '4') {
      e.preventDefault();
      selectCbtOption(Number(key) - 1);
    } else if (key === 's' || key === 'S') {
      e.preventDefault();
      if (typeof window.cbtSaveAndNext === 'function') window.cbtSaveAndNext();
    } else if (key === 'm' || key === 'M') {
      e.preventDefault();
      if (typeof window.cbtMarkForReviewAndNext === 'function') window.cbtMarkForReviewAndNext();
    } else if (key === 'c' || key === 'C') {
      e.preventDefault();
      cbtClearResponse();
    } else if (key === 'ArrowRight') {
      e.preventDefault();
      if (typeof window.cbtSaveAndNext === 'function') window.cbtSaveAndNext();
    } else if (key === 'ArrowLeft') {
      e.preventDefault();
      cbtNavigatePrev();
    }
  });
}

// #10 Persistent CBT Question Font-Size Quick Stepper
window.adjustCbtQuestionFontSize = function(delta) {
  const cur = readSavedCbtFontSize();
  const next = saveCbtFontSize(cur + (Number(delta) || 0));
  document.documentElement.style.setProperty('--mobile-test-font-size', next + 'px');
  const qEl = document.getElementById('cbt-question-text');
  if (qEl) qEl.style.setProperty('font-size', next + 'px', 'important');
  const passageEl = document.getElementById('cbt-passage-text');
  if (passageEl) passageEl.style.setProperty('font-size', next + 'px', 'important');
  const splitSubEl = document.getElementById('cbt-split-subquestion-text');
  if (splitSubEl) splitSubEl.style.setProperty('font-size', next + 'px', 'important');
  const optsEl = document.getElementById('cbt-options-list');
  if (optsEl) {
    optsEl.style.setProperty('font-size', next + 'px', 'important');
    optsEl.querySelectorAll('.cbt-option-label, .cbt-option-text').forEach((el) => {
      el.style.setProperty('font-size', next + 'px', 'important');
    });
  }
  if (typeof showToast === 'function') showToast(`Question text size: ${next}px`);
};


