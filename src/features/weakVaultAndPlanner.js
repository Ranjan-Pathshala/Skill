// @ts-nocheck
/**
 * RP Skill Portal — Weak Outlines Vault, Pitman SVG Inspector, 7-Day Planner & Ghost Pacer
 * Clean Vite ES module (zero layered monkey-patch conflicts).
 */

import { portalState } from '../core/state.ts';
import { apiCall, showToast, syncUserCloudStateToBackend } from './apiAndCore.js';
import { configureActiveTestModalChrome } from './mediaAndDictation.js';
import { startTestTimer, updateLiveTypingStatusBar } from './typingAndEvaluation.js';
import { escapeHtml, formatLocalDate } from '../utils/formatting.ts';
import {
  classifyHistoryRecordStream,
  classifyWeakOutlineCanonicalSource,
  detectConfirmedUserHistoryStreams,
  reconcileSourceWithUserHistory
} from '../utils/weakVaultClassifier.ts';
import { shouldResetWeakVaultSyncedKeys } from '../utils/loadingStability.ts';
import { isKnownStaticHost } from '../core/config.ts';
import { buildMasteryDrillPassage, isCommonWeakVaultWord, stripRedundantWeakSourcePrefix } from '../utils/enterpriseHelpers.ts';

const getActiveViewName = () => (typeof window.currentActiveViewName === 'string' && window.currentActiveViewName ? window.currentActiveViewName : (portalState.activeTab || ''));

window._lastSelectedPostDictWord = '';

export function generatePitmanOutlineSvgForWord(word) {
      const clean = String(word || 'word').trim();
      let hash = 0;
      for (let i = 0; i < clean.length; i++) {
        hash = ((hash << 5) - hash) + clean.charCodeAt(i);
        hash |= 0;
      }
      const absH = Math.abs(hash);
      const yStart = 42 + (absH % 38);
      const yMid = 26 + ((absH >> 3) % 52);
      const yEnd = 45 + ((absH >> 6) % 36);
      const xMid = 105 + (absH % 45);
      const dotX = 95 + ((absH >> 2) % 60);
      const dotY = yMid - 8;

      const safeClean = String(clean)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

      return `
        <div style="font-size: 10.5px; font-weight: 800; color: #4f46e5; margin-bottom: 2px;">Outline: "${safeClean}"</div>
        <svg viewBox="0 0 250 92" width="100%" height="85">
          <line x1="15" y1="32" x2="235" y2="32" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4,4" />
          <line x1="15" y1="70" x2="235" y2="70" stroke="#94a3b8" stroke-width="2" />
          <text x="18" y="66" fill="#94a3b8" font-size="7.5" font-weight="700">PITMAN RULED LINE</text>
          <path d="M 55 ${yStart} Q ${xMid} ${yMid} 195 ${yEnd}" fill="none" stroke="#1e1b4b" stroke-width="3.8" stroke-linecap="round" />
          <circle cx="${dotX}" cy="${dotY}" r="3.5" fill="#dc2626" />
        </svg>
      `;
    }

export function seekPostDictationReviewWord(wordIndex, totalWords, wordText) {
      const cleanWord = String(wordText || '').trim();
      window._lastSelectedPostDictWord = cleanWord;
      const ratio = Math.max(0, Math.min(1, (Number(wordIndex) || 0) / Math.max(1, Number(totalWords) || 1)));

      const badge = document.getElementById('post-dict-selected-word-badge');
      const svgCard = document.getElementById('post-dictation-outline-svg-card');
      if (svgCard) {
        svgCard.innerHTML = generatePitmanOutlineSvgForWord(cleanWord);
      }

      const audioEl = document.getElementById('post-dictation-review-audio');
      if (audioEl && audioEl.duration && isFinite(audioEl.duration) && audioEl.duration > 2) {
        const targetSec = Math.max(0, Math.round(audioEl.duration * ratio));
        audioEl.currentTime = targetSec;
        audioEl.play().catch(() => {});
        const m = String(Math.floor(targetSec / 60)).padStart(2, '0');
        const s = String(targetSec % 60).padStart(2, '0');
        if (badge) badge.innerText = `🔊 Playing "${cleanWord}" @ ${m}:${s} (Word #${wordIndex + 1}/${totalWords})`;
        showToast(`🎧 Jumped to "${cleanWord}" at ${m}:${s} in dictation audio`);
        return;
      }

      if (badge) badge.innerText = `🔊 Speaking "${cleanWord}" (Word #${wordIndex + 1}/${totalWords}) • Pitman Outline Displayed`;
      if ('speechSynthesis' in window && cleanWord) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(cleanWord);
          u.rate = 0.9;
          window.speechSynthesis.speak(u);
        } catch (e) {}
      }
      showToast(`✏️ Showing Pitman Shorthand Outline & pronunciation for "${cleanWord}"`);
    }

export function replayPostDictationFromCurrentWord() {
      const word = window._lastSelectedPostDictWord || 'dictation';
      const audioEl = document.getElementById('post-dictation-review-audio');
      if (audioEl && audioEl.src && audioEl.duration && isFinite(audioEl.duration)) {
        audioEl.play().catch(() => {});
        return;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const ref = (window._lastEvaluatedSheetExportData && window._lastEvaluatedSheetExportData.refText) || word;
        const idx = ref.toLowerCase().indexOf(word.toLowerCase());
        const sliceText = idx >= 0 ? ref.slice(idx, idx + 220) : ref.slice(0, 220);
        const u = new SpeechSynthesisUtterance(sliceText);
        u.rate = 0.95;
        window.speechSynthesis.speak(u);
        showToast(`🔊 Replaying dictation segment starting from "${word}"`);
      }
    }

export const WEAK_VAULT_STORAGE_KEY = 'rp_skill_weak_outlines_vault_v1';

export function getCurrentLoggedInUserStorageUid() {
        const cu = portalState.currentUser || (typeof window !== 'undefined' ? window.currentUser : null);
        if (!cu) return '';
        const uid = String(cu.userId || cu.UserID || cu.email || cu.Email || '').trim().toLowerCase();
        if (!uid || uid === 'guest') return '';
        return uid;
    }

export function getScopedUserKey(baseKey) {
        const uid = getCurrentLoggedInUserStorageUid();
        return uid ? `${baseKey}::${uid}` : '';
    }

export function isLegacySeededWeakWordEntry(item) {
        if (typeof window.isLegacySeededWeakWordGlobal === 'function') {
            return window.isLegacySeededWeakWordGlobal(item);
        }
        if (!item || typeof item !== 'object' || !item.word) return true;
        const idStr = String(item.id || '').toLowerCase();
        if (idStr.startsWith('seed-') || idStr.startsWith('sample-') || idStr.startsWith('wk-seed') || idStr.startsWith('wk_def_')) return true;
        const catLower = String(item.category || '').toLowerCase().trim();
        if (catLower.includes('starter') || catLower.includes('sample') || catLower.includes('ssc legal') || catLower.includes('parliamentary')) return true;
        return false;
    }

let _weakTitleMatCacheKey = '';
let _weakTitleExactMap = new Map();
let _weakTitleLongEntries = [];
let _weakVaultMemoCache = { key: '', data: null };

export function invalidateWeakVaultMemoCache() {
        _weakVaultMemoCache.key = '';
        _weakVaultMemoCache.data = null;
    }
if (typeof window !== 'undefined') {
        window.invalidateWeakVaultMemoCache = invalidateWeakVaultMemoCache;
    }

function _matchMaterialTypeForWeakTitle(catText) {
        const raw = String(catText || '').trim();
        if (!raw) return '';
        const cleanedTitle = raw.replace(/^(pitman|audio|typing|skill\s+typing|learning)\s+(test|dictation|exercise|lookup|shorthand)\s*[·:\-–]\s*/i, '').trim().toLowerCase();
        if (!cleanedTitle) return '';
        const mats = Array.isArray(portalState.materialsData) ? portalState.materialsData : [];
        const firstId = mats[0] ? String(mats[0].ID || mats[0].id || '') : '';
        const lastId = mats.length > 0 && mats[mats.length - 1] ? String(mats[mats.length - 1].ID || mats[mats.length - 1].id || '') : '';
        const cacheKey = `${mats.length}:${firstId}:${lastId}`;
        if (_weakTitleMatCacheKey !== cacheKey) {
            _weakTitleExactMap = new Map();
            _weakTitleLongEntries = [];
            for (let i = 0; i < mats.length; i++) {
                const m = mats[i];
                if (!m) continue;
                const mt = String(m.Title || m.Name || '').trim().toLowerCase();
                if (!mt) continue;
                const mType = String(m.Type || '').toLowerCase().trim();
                const mapped = mType === 'audio'
                    ? 'audio'
                    : (mType === 'pitman' ? 'pitman' : ((mType === 'typingtest' || mType === 'learningtyping') ? 'typing' : ''));
                if (!mapped) continue;
                if (!_weakTitleExactMap.has(mt)) _weakTitleExactMap.set(mt, mapped);
                if (mt.length >= 6) _weakTitleLongEntries.push({ title: mt, type: mapped });
            }
            _weakTitleMatCacheKey = cacheKey;
        }
        const exact = _weakTitleExactMap.get(cleanedTitle);
        if (exact) return exact;
        for (let i = 0; i < _weakTitleLongEntries.length; i++) {
            const entry = _weakTitleLongEntries[i];
            if (cleanedTitle.includes(entry.title)) return entry.type;
        }
        return '';
    }

function _getConfirmedUserHistoryStreams() {
        const cu = portalState.currentUser || {};
        const myIdLow = String(cu.userId || cu.UserID || '').toLowerCase().trim();
        const myEmailLow = String(cu.email || cu.Email || '').toLowerCase().trim();
        const rawHist = [
            ...(Array.isArray(portalState.globalData?.userHistory) ? portalState.globalData.userHistory : []),
            ...(Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : []),
            ...(Array.isArray(portalState.globalData?.history) ? portalState.globalData.history : [])
        ];
        const ownHist = rawHist.filter(rec => {
            if (!rec || typeof rec !== 'object') return false;
            if (!myIdLow && !myEmailLow) return true;
            const rUid = String(rec.UserID || rec.userId || rec.StudentID || rec.studentId || '').toLowerCase().trim();
            const rEmail = String(rec.Email || rec.email || '').toLowerCase().trim();
            if (!rUid && !rEmail) return true;
            return (myIdLow && rUid === myIdLow) || (myEmailLow && rEmail === myEmailLow);
        });
        return detectConfirmedUserHistoryStreams(
            ownHist,
            _matchMaterialTypeForWeakTitle,
            typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory : undefined
        );
    }

function _userHasOnlyNonTypingHistory() {
        const streams = _getConfirmedUserHistoryStreams();
        return Boolean(streams.hasAudio && !streams.hasTyping && !streams.hasPitman);
    }

function _deriveSingleCanonicalWeakSource(item, historyStreamsOverride = null) {
        const streams = historyStreamsOverride || _getConfirmedUserHistoryStreams();
        return classifyWeakOutlineCanonicalSource(item, {
            matchMaterialTypeFn: _matchMaterialTypeForWeakTitle,
            classifyLeaderboardFn: typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory : undefined,
            historyStreams: streams
        });
    }

function _normalizeAndSplitWeakVaultEntries(list, uid) {
        const out = [];
        const dedup = new Map();
        let mutated = false;
        const historyStreams = _getConfirmedUserHistoryStreams();
        const healMisclassifiedTypingToAudio = Boolean(historyStreams.hasAudio && !historyStreams.hasTyping && !historyStreams.hasPitman);
        const healGhostAudioEntries = Boolean(historyStreams.totalNonCbt > 0 && !historyStreams.hasAudio);

        (Array.isArray(list) ? list : []).forEach(v => {
            if (!v || typeof v !== 'object' || isLegacySeededWeakWordEntry(v)) {
                mutated = true;
                return;
            }
            if (v.ownerUserId && String(v.ownerUserId).toLowerCase().trim() !== uid) {
                mutated = true;
                return;
            }
            const cleanWord = String(v.word || '').trim();
            if (!cleanWord) {
                mutated = true;
                return;
            }

            // If a legacy entry carried multiple mixed sourceTypes, split into clean single-source entries
            const rawMulti = Array.isArray(v.sourceTypes)
                ? Array.from(new Set(v.sourceTypes.map(s => String(s || '').toLowerCase().trim()).filter(s => s === 'audio' || s === 'pitman' || s === 'typing')))
                : [];
            const matchedMat = _matchMaterialTypeForWeakTitle(v.category || '');
            let targetSources = rawMulti.length > 1
                ? Array.from(new Set(rawMulti.map(s => reconcileSourceWithUserHistory(s, historyStreams, matchedMat))))
                : [_deriveSingleCanonicalWeakSource(v, historyStreams)];
            // Auto-heal existing misclassified Audio-with-Typing-Rule words when the student has ONLY Audio history
            if (healMisclassifiedTypingToAudio) {
                targetSources = Array.from(new Set(targetSources.map(s => (s === 'typing' ? 'audio' : s))));
            }
            // Auto-heal any legacy ghost 'audio' entries when confirmed history shows ZERO Audio tests
            // (never override explicit Audio Hard Words / Audio Lookup entries chosen in Dictation studio)
            const catStrLow = String(v.category || '').toLowerCase().trim();
            const isExplicitAudioLookup = catStrLow === 'audio hard words' ||
                catStrLow.startsWith('audio hard word') ||
                catStrLow.startsWith('audio lookup') ||
                (String(v.sourceType || '').toLowerCase().trim() === 'audio' && String(v.typed || '').toLowerCase().trim() === 'hard word lookup');
            if (healGhostAudioEntries && !isExplicitAudioLookup) {
                targetSources = Array.from(new Set(targetSources.map(s => reconcileSourceWithUserHistory(s, historyStreams, matchedMat))));
            }
            let healedCat = v.category;
            if (healMisclassifiedTypingToAudio && targetSources[0] === 'audio' && /^typing\s+test\s*·/i.test(String(healedCat || ''))) {
                healedCat = String(healedCat).replace(/^typing\s+test\s*·/i, 'Audio Test ·');
            } else if (healGhostAudioEntries && !isExplicitAudioLookup && targetSources[0] !== 'audio' && /^audio\s+test\s*·/i.test(String(healedCat || ''))) {
                const replacementPrefix = targetSources[0] === 'pitman' ? 'Pitman Test ·' : 'Typing Test ·';
                healedCat = String(healedCat).replace(/^audio\s+test\s*·/i, replacementPrefix);
            }

            if (rawMulti.length > 1 || v.sourceType !== targetSources[0] || !Array.isArray(v.sourceTypes) || v.sourceTypes.length !== 1 || v.sourceTypes[0] !== targetSources[0] || healedCat !== v.category) {
                mutated = true;
            }

            targetSources.forEach(src => {
                const key = `${cleanWord.toLowerCase()}::${src}`;
                const existing = dedup.get(key);
                if (existing) {
                    const addWrong = Math.max(1, Number(v.wrongCount ?? v.count) || 1);
                    existing.count = Math.max(Number(existing.count) || 1, addWrong);
                    existing.wrongCount = existing.count;
                    existing.correctCount = Math.max(Number(existing.correctCount) || 0, Number(v.correctCount) || 0);
                    const exMasterMs = Number(existing.masteredAtMs) || (existing.mastered ? (Number(existing.updatedAtMs) || 1) : 0);
                    const vMasterMs = Number(v.masteredAtMs) || (v.mastered ? (Number(v.updatedAtMs) || 1) : 0);
                    const exUpdMs = Math.max(Number(existing.updatedAtMs) || 0, exMasterMs, Number(existing.lastMissedAtMs) || 0);
                    const vUpdMs = Math.max(Number(v.updatedAtMs) || 0, vMasterMs, Number(v.lastMissedAtMs) || 0);
                    if (vUpdMs > exUpdMs) {
                        existing.mastered = Boolean(v.mastered);
                        existing.masteredAtMs = v.mastered ? Math.max(exMasterMs, vMasterMs) : 0;
                        existing.updatedAtMs = vUpdMs;
                    } else if (exUpdMs > vUpdMs) {
                        existing.mastered = Boolean(existing.mastered);
                        existing.masteredAtMs = existing.mastered ? Math.max(exMasterMs, vMasterMs) : 0;
                        existing.updatedAtMs = exUpdMs;
                    } else {
                        existing.mastered = Boolean(existing.mastered || v.mastered);
                        existing.masteredAtMs = existing.mastered ? Math.max(exMasterMs, vMasterMs) : 0;
                        existing.updatedAtMs = Math.max(exUpdMs, vUpdMs);
                    }
                    existing.lastMissedAtMs = Math.max(Number(existing.lastMissedAtMs) || 0, Number(v.lastMissedAtMs) || 0);
                    mutated = true;
                } else {
                    const clone = {
                        ...v,
                        category: healedCat,
                        word: cleanWord,
                        sourceType: src,
                        sourceTypes: [src],
                        ownerUserId: uid
                    };
                    dedup.set(key, clone);
                    out.push(clone);
                }
            });
        });
        return { cleaned: out, mutated };
    }

window.getWeakOutlinesVault = function() {
        try {
            const uid = getCurrentLoggedInUserStorageUid();
            if (!uid) return [];
            const scopedKey = `${WEAK_VAULT_STORAGE_KEY}::${uid}`;
            const raw = localStorage.getItem(scopedKey) || '';
            const matsLen = Array.isArray(portalState.materialsData) ? portalState.materialsData.length : 0;
            const ownHistLen = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList.length : 0;
            const memoKey = `${uid}|${matsLen}|${ownHistLen}|${raw}`;
            if (_weakVaultMemoCache.key === memoKey && Array.isArray(_weakVaultMemoCache.data)) {
                return _weakVaultMemoCache.data;
            }
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) {
                const { cleaned } = _normalizeAndSplitWeakVaultEntries(parsed, uid);
                _weakVaultMemoCache.key = `${uid}|${matsLen}|${ownHistLen}|${raw}`;
                _weakVaultMemoCache.data = cleaned;
                return cleaned;
            }
        } catch (e) {}
        return [];
    };

export let _weakVaultClearArmUntil = 0;

window.saveWeakOutlinesVault = function(list, opts = {}) {
        const isImmediate = Boolean(opts && opts.immediate);
        invalidateWeakVaultMemoCache();
        window.__rpWeakVaultBackfillSettledSig = '';
        try {
            const uid = getCurrentLoggedInUserStorageUid();
            if (!uid) return;
            const scopedKey = `${WEAK_VAULT_STORAGE_KEY}::${uid}`;
            const { cleaned } = _normalizeAndSplitWeakVaultEntries(list || [], uid);
            const tagged = cleaned.slice(0, 1000).map(item => ({ ...item, ownerUserId: uid }));
            const serialized = JSON.stringify(tagged);
            localStorage.setItem(scopedKey, serialized);
            const matsLen = Array.isArray(portalState.materialsData) ? portalState.materialsData.length : 0;
            const ownHistLen = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList.length : 0;
            _weakVaultMemoCache.key = `${uid}|${matsLen}|${ownHistLen}|${serialized}`;
            _weakVaultMemoCache.data = tagged;
        } catch (e) {}
        window.renderDashboardWeakOutlinesVault();
        if (typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') {
            window.renderDashboardWeeklyErrorTrendSummary();
        }
        if (typeof window.syncWeeklyErrorTrendToBackend === 'function') {
            window.syncWeeklyErrorTrendToBackend(list);
        }
        if (typeof syncUserCloudStateToBackend === 'function') {
            syncUserCloudStateToBackend({}, isImmediate);
        }
    };

window.classifyWeakWordSources = function(item) {
        return [_deriveSingleCanonicalWeakSource(item)];
    };

export function normalizeWeakVaultWord(raw) {
        const str = String(raw || '').trim();
        if (!str) return '';
        // Preserve English letters, digits, apostrophes/hyphens, and Devanagari/Unicode scripts (Hindi steno)
        return str
            .replace(/^[^\p{L}\p{N}\u0900-\u097F]+|[^\p{L}\p{N}\u0900-\u097F]+$/gu, '')
            .replace(/[^\p{L}\p{N}\u0900-\u097F'\-]/gu, '')
            .trim();
    }

function _isGenericWeakTypedLabel(val) {
        const s = String(val || '').trim().toLowerCase();
        return !s || s === '-' || s === 'omitted' || s === 'omitted / wrong' || s === 'missed' || s === 'skipped';
    }

window.extractAccurateWeakWordsFromDiff = function(refText, typedText) {
        const refRaw = String(refText || '').trim();
        if (!refRaw || refRaw === '-') return { missed: [], correct: [] };
        const typedRaw = String(typedText || '').trim();
        const refTokens = refRaw.split(/\s+/).filter(Boolean).map(w => normalizeWeakVaultWord(w)).filter(w => w.length >= 2);
        const typTokens = (typedRaw && typedRaw !== '-')
            ? typedRaw.split(/\s+/).filter(Boolean).map(w => normalizeWeakVaultWord(w)).filter(w => w.length >= 1)
            : [];

        if (refTokens.length === 0) return { missed: [], correct: [] };
        if (typTokens.length === 0) {
            return { missed: [], correct: [] };
        }

        const refLow = refTokens.map(w => w.toLowerCase());
        const typLow = typTokens.map(w => w.toLowerCase());
        const n = refLow.length;
        const m = typLow.length;

        // Exact LCS alignment for normal passages; chunked anchored alignment for very large passages
        const pairs = [];
        const alignChunk = (rStart, rEnd, tStart, tEnd) => {
            const rn = rEnd - rStart;
            const tn = tEnd - tStart;
            if (rn <= 0) return;
            if (tn <= 0) {
                for (let i = rStart; i < rEnd; i++) pairs.push({ rIdx: i, tIdx: -1, matched: false, unreachedBurst: true });
                return;
            }
            const stride = tn + 1;
            const dp = new Uint16Array((rn + 1) * stride);
            for (let i = rn - 1; i >= 0; i--) {
                const rw = refLow[rStart + i];
                const rowOff = i * stride;
                const nextOff = (i + 1) * stride;
                for (let j = tn - 1; j >= 0; j--) {
                    if (rw === typLow[tStart + j]) {
                        dp[rowOff + j] = dp[nextOff + j + 1] + 1;
                    } else {
                        const a = dp[nextOff + j];
                        const b = dp[rowOff + j + 1];
                        dp[rowOff + j] = a >= b ? a : b;
                    }
                }
            }
            let i = 0;
            let j = 0;
            while (i < rn || j < tn) {
                if (i < rn && j < tn && refLow[rStart + i] === typLow[tStart + j]) {
                    pairs.push({ rIdx: rStart + i, tIdx: tStart + j, matched: true });
                    i++;
                    j++;
                } else {
                    // Collect contiguous unmatched gap on both sides to pair true substitutions 1:1
                    const rGap = [];
                    const tGap = [];
                    while (i < rn || j < tn) {
                        if (i < rn && j < tn && refLow[rStart + i] === typLow[tStart + j]) break;
                        const moveR = i < rn && (j >= tn || dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]);
                        if (moveR) {
                            rGap.push(rStart + i);
                            i++;
                        } else if (j < tn) {
                            tGap.push(tStart + j);
                            j++;
                        } else {
                            break;
                        }
                    }
                    // Ignore large skipped paragraph gaps (> 5 words with no typed alignment) so unreached/skipped text never pollutes Weak Vault
                    const isLargeSkippedBurst = rGap.length > 5 && tGap.length === 0;
                    const isGrosslyMisalignedGap = rGap.length > 8 && Math.abs(rGap.length - tGap.length) > 6;
                    for (let g = 0; g < rGap.length; g++) {
                        const mappedT = g < tGap.length ? tGap[g] : -1;
                        pairs.push({
                            rIdx: rGap[g],
                            tIdx: mappedT,
                            matched: false,
                            unreachedBurst: isLargeSkippedBurst || (isGrosslyMisalignedGap && mappedT < 0)
                        });
                    }
                }
            }
        };

        if (n * m <= 250000) {
            alignChunk(0, n, 0, m);
        } else {
            const CHUNK = 350;
            let ri = 0;
            let ti = 0;
            while (ri < n) {
                const rNext = Math.min(n, ri + CHUNK);
                const estT = Math.min(m, ti + Math.round((rNext - ri) * (m / Math.max(1, n))) + 40);
                alignChunk(ri, rNext, ti, estT);
                ri = rNext;
                ti = Math.min(m, Math.round((ri / Math.max(1, n)) * m));
            }
        }

        // Determine student's furthest reached passage token so unreached trailing omissions are never stored
        let lastReachedPairIdx = -1;
        for (let pi = pairs.length - 1; pi >= 0; pi--) {
            if (pairs[pi].matched || pairs[pi].tIdx >= 0) {
                lastReachedPairIdx = pi;
                break;
            }
        }

        const missed = [];
        const correct = [];
        pairs.forEach((p, idx) => {
            const w = refTokens[p.rIdx];
            if (!w || w.length < 2) return;
            if (p.matched) {
                correct.push(w);
            } else if (idx <= lastReachedPairIdx && !p.unreachedBurst) {
                const candidateTyped = (p.tIdx >= 0 && typTokens[p.tIdx]) ? typTokens[p.tIdx] : '';
                const isRealSub = candidateTyped && candidateTyped.toLowerCase() !== w.toLowerCase();
                missed.push({
                    word: w,
                    typed: isRealSub ? candidateTyped : 'Omitted'
                });
            }
        });
        return { missed, correct };
    };

function _getAllWeakVaultHistoryKeys(rec) {
        if (!rec || typeof rec !== 'object') return [];
        const keys = [];
        const explicitId = String(rec.HistoryID || rec.historyId || rec.ID || rec.id || '').trim();
        if (explicitId && explicitId !== '-') {
            keys.push(`id::${explicitId}`);
        }
        const exam = String(rec.ExamName || rec.examName || rec.Title || '').trim().toLowerCase();
        const rawDate = String(rec.Date || rec.date || rec.Timestamp || rec.timestamp || '').trim();
        const dateDay = typeof formatLocalDate === 'function'
            ? (formatLocalDate(rawDate) || rawDate.slice(0, 10))
            : rawDate.slice(0, 10);
        const refLen = String(rec.ReferenceText || rec.referenceText || '').trim().length;
        const usrLen = String(rec.UserTranscription || rec.userTranscription || '').trim().length;
        if (exam || refLen > 0 || usrLen > 0) {
            keys.push(`sig2::${exam}|${dateDay}|${refLen}|${usrLen}`);
        }
        const subTime = String(rec.submissionTime || rec.submissionTimeFormatted || rec.TimeUsed || rec.timeUsed || '').trim().slice(0, 24);
        keys.push(`sig::${exam}|${rawDate.slice(0, 19)}|${subTime}|${refLen}|${usrLen}`);
        return Array.from(new Set(keys.filter(Boolean)));
    }

window.getCanonicalWeakVaultHistoryKey = function(rec) {
        const all = _getAllWeakVaultHistoryKeys(rec);
        return all[0] || '';
    };

window.markWeakVaultHistoryRecordSynced = function(rec) {
        try {
            const currentUid = getCurrentLoggedInUserStorageUid();
            if (!currentUid || !rec) return;
            const keys = _getAllWeakVaultHistoryKeys(rec);
            if (keys.length === 0) return;
            const scopedSyncedKey = `${WEAK_VAULT_SYNCED_HISTORY_KEY}::${currentUid}`;
            let syncedKeys = [];
            try {
                const raw = localStorage.getItem(scopedSyncedKey);
                if (raw) syncedKeys = JSON.parse(raw);
            } catch (e) {}
            const set = new Set(Array.isArray(syncedKeys) ? syncedKeys : []);
            keys.forEach(k => set.add(k));
            localStorage.setItem(scopedSyncedKey, JSON.stringify(Array.from(set).slice(-800)));
        } catch (e) {}
    };

window.recordWordsIntoWeakOutlinesVault = function(mistakeItems, sourceLabel, explicitSourceType = '') {
        if (!Array.isArray(mistakeItems) || mistakeItems.length === 0) return;
        const uid = getCurrentLoggedInUserStorageUid();
        if (!uid) return;
        const vault = window.getWeakOutlinesVault();
        const todayStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

        const resolveSrc = (item) => {
            const raw = String(item.sourceType || explicitSourceType || '').toLowerCase().trim();
            if (raw === 'audio' || raw === 'pitman' || raw === 'typing') return raw;
            return window.classifyWeakWordSources({ category: item.category || sourceLabel || '' })[0] || 'typing';
        };

        const vaultMap = new Map();
        for (let vi = 0; vi < vault.length; vi++) {
            const v = vault[vi];
            if (!v || !v.word) continue;
            const vSources = window.classifyWeakWordSources(v);
            if (vSources.length === 1) {
                const k = `${String(v.word).toLowerCase()}::${vSources[0]}`;
                if (!vaultMap.has(k)) vaultMap.set(k, v);
            }
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        mistakeItems.forEach(item => {
            const cleanWord = normalizeWeakVaultWord(item.word);
            if (!cleanWord || cleanWord.length < 2) return;
            const srcTag = resolveSrc(item);
            const cleanTyped = item.typed ? String(item.typed).trim() : '';
            const incomingTyped = cleanTyped && cleanTyped.toLowerCase() !== cleanWord.toLowerCase() ? cleanTyped : 'Omitted';
            const vKey = `${cleanWord.toLowerCase()}::${srcTag}`;
            const existing = vaultMap.get(vKey);
            if (existing) {
                const nextWrong = (Number(existing.wrongCount ?? existing.count) || 0) + 1;
                existing.count = nextWrong;
                existing.wrongCount = nextWrong;
                existing.correctCount = Number(existing.correctCount) || 0;
                // Never overwrite a specific mistyped word with generic 'Omitted'
                if (!_isGenericWeakTypedLabel(incomingTyped) || _isGenericWeakTypedLabel(existing.typed)) {
                    existing.typed = incomingTyped;
                }
                existing.category = stripRedundantWeakSourcePrefix(item.category || sourceLabel || existing.category, srcTag);
                existing.sourceType = srcTag;
                existing.sourceTypes = [srcTag];
                existing.lastSeen = item.lastSeen || todayStr;
                existing.lastMissedAt = nowIso;
                existing.lastMissedAtMs = nowMs;
                existing.updatedAtMs = nowMs;
                existing.mastered = false;
                existing.masteredAtMs = 0;
                existing.ownerUserId = uid;
            } else {
                const created = {
                    word: cleanWord,
                    typed: incomingTyped,
                    category: stripRedundantWeakSourcePrefix(item.category || sourceLabel || (srcTag === 'pitman' ? 'Pitman Shorthand' : (srcTag === 'typing' ? 'Typing Test' : 'Audio Dictation')), srcTag),
                    sourceType: srcTag,
                    sourceTypes: [srcTag],
                    count: 1,
                    wrongCount: 1,
                    correctCount: 0,
                    lastSeen: item.lastSeen || todayStr,
                    lastMissedAt: nowIso,
                    lastMissedAtMs: nowMs,
                    updatedAtMs: nowMs,
                    mastered: false,
                    masteredAtMs: 0,
                    ownerUserId: uid
                };
                vault.unshift(created);
                vaultMap.set(vKey, created);
            }
        });
        window.saveWeakOutlinesVault(vault);
    };

// ============================================================================
// WEEKLY ERROR-TREND SUMMARY (FRONTEND + BACKEND SYNC FOR STUDENT DASHBOARD)
// ============================================================================

let _weeklyTrendSyncTimer = null;
let _weeklyTrendFetchedUid = '';
let _weeklyTrendLastFetchAtMs = 0;
let _weeklyTrendFetchInFlight = false;
let _weeklyTrendServerEntries = [];
let _weeklyTrendActiveStream = 'all';

export function parseWeakVaultFlexibleTimestampMs(raw) {
    if (raw === null || raw === undefined || raw === '') return 0;
    const minValidMs = Date.UTC(2020, 0, 1);
    if (typeof raw === 'number') {
        return (Number.isFinite(raw) && raw >= minValidMs) ? raw : 0;
    }
    const str = String(raw).trim();
    if (!str || str === '-') return 0;
    if (/^\d{10,15}$/.test(str)) {
        const num = Number(str);
        return (Number.isFinite(num) && num >= minValidMs) ? num : 0;
    }
    // Check if string lacks a 4-digit year (e.g. "03 Apr", "12 May") — V8 defaults yearless dates to 2001!
    const hasFourDigitYear = /\b(?:19|20)\d{2}\b/.test(str);
    if (!hasFourDigitYear) {
        const nowYear = new Date().getFullYear();
        const withCurYear = Date.parse(`${str} ${nowYear}`);
        if (Number.isFinite(withCurYear) && withCurYear >= minValidMs) {
            if (withCurYear > Date.now() + 3 * 86400000) {
                const withPrevYear = Date.parse(`${str} ${nowYear - 1}`);
                if (Number.isFinite(withPrevYear) && withPrevYear >= minValidMs) return withPrevYear;
            }
            return withCurYear;
        }
    }
    const parsed = Date.parse(str);
    if (Number.isFinite(parsed) && parsed >= minValidMs) return parsed;
    return 0;
}

function _parseItemTimestampMs(item) {
    if (!item || typeof item !== 'object') return 0;
    const minValidMs = Date.UTC(2020, 0, 1);
    const direct = Number(item.lastMissedAtMs || item.updatedAtMs || 0);
    if (Number.isFinite(direct) && direct >= minValidMs) return direct;
    const candidates = [item.lastMissedAt, item.lastSeenAt, item.updatedAt, item.lastSeen];
    for (let i = 0; i < candidates.length; i++) {
        if (!candidates[i]) continue;
        const parsed = parseWeakVaultFlexibleTimestampMs(candidates[i]);
        if (parsed >= minValidMs) return parsed;
    }
    return 0;
}

let _weeklyTrendOverallEntries = [];
let _weeklyTrendActiveScope = 'both';

export function isCurrentUserStaffOrMonitor(user = portalState.currentUser || (typeof window !== 'undefined' ? window.currentUser : null)) {
    if (!user || typeof user !== 'object') return false;
    const role = String(user.role || user.Role || 'user').toLowerCase().trim();
    if (role === 'admin' || role === 'superadmin' || role === 'monitor' || role === 'batch_monitor') return true;
    if (Boolean(user.isMonitor || user.IsMonitor)) return true;
    if (Array.isArray(user.monitorBatches) && user.monitorBatches.length > 0) return true;
    const rawMon = String(user.MonitorBatches || user.monitorBatches || '').trim();
    if (rawMon && rawMon !== '-' && rawMon !== '[]') return true;
    const uidLow = String(user.userId || user.UserID || '').toLowerCase().trim();
    const emailLow = String(user.email || user.Email || '').toLowerCase().trim();
    const batchMonitors = portalState.globalData && portalState.globalData.batchMonitors;
    if (batchMonitors && typeof batchMonitors === 'object' && (uidLow || emailLow)) {
        for (const k of Object.keys(batchMonitors)) {
            const arr = Array.isArray(batchMonitors[k]) ? batchMonitors[k] : [];
            if (arr.some(m => {
                if (!m || typeof m !== 'object') return false;
                const mUid = String(m.userId || m.UserID || '').toLowerCase().trim();
                const mMail = String(m.email || m.Email || '').toLowerCase().trim();
                return (uidLow && mUid === uidLow) || (emailLow && mMail === emailLow);
            })) {
                return true;
            }
        }
    }
    return false;
}

let _weeklyTrendScrubbedEmptyUid = '';

window.resetWeeklyErrorTrendMemoryState = function() {
    if (_weeklyTrendSyncTimer) {
        clearTimeout(_weeklyTrendSyncTimer);
        _weeklyTrendSyncTimer = null;
    }
    _weeklyTrendFetchedUid = '';
    _weeklyTrendLastFetchAtMs = 0;
    _weeklyTrendFetchInFlight = false;
    _weeklyTrendScrubbedEmptyUid = '';
    _weeklyTrendServerEntries = [];
    _weeklyTrendOverallEntries = [];
};

window.syncWeeklyErrorTrendToBackend = function(vaultList, immediate = false) {
    try {
        const cu = portalState.currentUser || window.currentUser;
        if (!cu) return;
        const uid = String(cu.userId || cu.UserID || cu.email || '').trim();
        const sessionToken = String(cu.sessionToken || cu.token || '').trim();
        const hasCookieSession = Boolean(cu._cookieSession);
        if (!uid || (!sessionToken && !hasCookieSession) || uid.toUpperCase() === 'GUEST') return;
        const isStaffOrMon = isCurrentUserStaffOrMonitor(cu);
        const items = Array.isArray(vaultList) ? vaultList : window.getWeakOutlinesVault();
        const uidLow = uid.toLowerCase();
        const payloadEntries = items
            .filter(item => {
                if (!item || typeof item !== 'object') return false;
                const owner = String(item.ownerUserId || '').trim().toLowerCase();
                return owner === uidLow;
            })
            .slice(0, 80)
            .map(item => ({
                word: String(item.word || '').trim(),
                typed: String(item.typed || '').trim(),
                category: String(item.category || '').trim(),
                sources: window.classifyWeakWordSources(item),
                weeklyCount: Math.max(1, Number(item.wrongCount ?? item.count) || 1),
                lastMissedAtMs: _parseItemTimestampMs(item) || Date.now(),
                mastered: Boolean(item.mastered)
            }))
            .filter(e => e.word.length >= 2);

        if (_weeklyTrendFetchedUid === uidLow) {
            _weeklyTrendServerEntries = payloadEntries;
        }

        const pushSync = () => {
            if (typeof apiCall === 'function') {
                apiCall('saveWeeklyErrorTrend', {
                    userId: uid,
                    isStaffOrMonitor: isStaffOrMon,
                    entries: payloadEntries
                }, true).catch(() => {});
            }
            if (window.location && /^https?:$/i.test(window.location.protocol) && !window._rpGasProxyUnavailable && !isKnownStaticHost()) {
                const wtCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const wtTimer = wtCtrl ? setTimeout(() => { try { wtCtrl.abort(); } catch (_e) {} }, 8000) : null;
                fetch('/api/weekly-error-trend', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-rp-user-id': uid,
                        ...(sessionToken ? { 'x-rp-session-token': sessionToken } : {})
                    },
                    body: JSON.stringify({
                        userId: uid,
                        authUserId: uid,
                        ...(sessionToken ? { authSessionToken: sessionToken } : {}),
                        isStaffOrMonitor: isStaffOrMon,
                        entries: payloadEntries
                    }),
                    ...(wtCtrl ? { signal: wtCtrl.signal } : {})
                }).finally(() => { if (wtTimer) clearTimeout(wtTimer); }).catch(() => {});
            }
        };

        if (_weeklyTrendSyncTimer) clearTimeout(_weeklyTrendSyncTimer);
        if (immediate) {
            _weeklyTrendSyncTimer = null;
            pushSync();
        } else {
            _weeklyTrendSyncTimer = setTimeout(() => {
                _weeklyTrendSyncTimer = null;
                pushSync();
            }, 450);
        }
    } catch (e) {}
};

window.fetchWeeklyErrorTrendFromBackendOnce = function() {
    try {
        const cu = portalState.currentUser || window.currentUser;
        if (!cu) {
            _weeklyTrendFetchedUid = '';
            _weeklyTrendLastFetchAtMs = 0;
            _weeklyTrendFetchInFlight = false;
            _weeklyTrendServerEntries = [];
            _weeklyTrendOverallEntries = [];
            return;
        }
        const uid = String(cu.userId || cu.UserID || cu.email || '').trim();
        const sessionToken = String(cu.sessionToken || cu.token || '').trim();
        const hasCookieSession = Boolean(cu._cookieSession);
        if (!uid || (!sessionToken && !hasCookieSession) || uid.toUpperCase() === 'GUEST') {
            _weeklyTrendFetchedUid = '';
            _weeklyTrendLastFetchAtMs = 0;
            _weeklyTrendFetchInFlight = false;
            _weeklyTrendServerEntries = [];
            _weeklyTrendOverallEntries = [];
            return;
        }
        const lowerUid = uid.toLowerCase();
        const nowTs = Date.now();
        if (_weeklyTrendFetchedUid === lowerUid) {
            if (_weeklyTrendFetchInFlight) return;
            const cacheAge = nowTs - _weeklyTrendLastFetchAtMs;
            const hasOverall = Array.isArray(_weeklyTrendOverallEntries) && _weeklyTrendOverallEntries.length > 0;
            if ((hasOverall && cacheAge < 60000) || (!hasOverall && cacheAge < 10000)) {
                return;
            }
        } else {
            _weeklyTrendServerEntries = [];
            _weeklyTrendOverallEntries = [];
        }
        _weeklyTrendFetchedUid = lowerUid;
        _weeklyTrendLastFetchAtMs = nowTs;
        _weeklyTrendFetchInFlight = true;

        const allowedOwnIds = new Set(
            [cu.userId, cu.UserID, cu.email, cu.Email]
                .map(v => String(v || '').trim().toLowerCase())
                .filter(Boolean)
        );

        const applyTrendData = (data) => {
            if (_weeklyTrendFetchedUid !== lowerUid || !data || !data.success) return false;
            let updated = false;
            const returnedUid = String(data.weeklyErrorTrend?.userId || '').trim().toLowerCase();
            if ((!returnedUid || allowedOwnIds.has(returnedUid)) && data.weeklyErrorTrend && Array.isArray(data.weeklyErrorTrend.entries)) {
                _weeklyTrendServerEntries = data.weeklyErrorTrend.entries;
                updated = true;
            }
            const incomingOverall = Array.isArray(data.overallTopWords)
                ? data.overallTopWords
                : (Array.isArray(data.weeklyErrorTrend?.overallTopWords) ? data.weeklyErrorTrend.overallTopWords : null);
            if (Array.isArray(incomingOverall)) {
                _weeklyTrendOverallEntries = incomingOverall;
                if (incomingOverall.length > 0) updated = true;
            }
            if (updated && typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') {
                window.renderDashboardWeeklyErrorTrendSummary(true);
            }
            return Boolean(data && data.success && (data.weeklyErrorTrend || Array.isArray(incomingOverall)));
        };

        const fetchExpressFallback = () => {
            if (!window.location || !/^https?:$/i.test(window.location.protocol) || window._rpGasProxyUnavailable || isKnownStaticHost()) {
                return Promise.resolve(false);
            }
            const wtGetCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const wtGetTimer = wtGetCtrl ? setTimeout(() => { try { wtGetCtrl.abort(); } catch (_e) {} }, 8000) : null;
            return fetch(`/api/weekly-error-trend?userId=${encodeURIComponent(uid)}&includeOverall=true`, {
                method: 'GET',
                credentials: 'same-origin',
                headers: {
                    'x-rp-user-id': uid,
                    ...(sessionToken ? { 'x-rp-session-token': sessionToken } : {})
                },
                ...(wtGetCtrl ? { signal: wtGetCtrl.signal } : {})
            })
                .then(r => {
                    if (r && (r.status === 404 || r.status === 405)) {
                        window._rpGasProxyUnavailable = true;
                        window.__RP_MEDIA_PROXY_AVAILABLE__ = false;
                        try {
                            const origin = String(window.location?.origin || '').trim();
                            if (origin) {
                                sessionStorage.setItem('rp_gas_proxy_unavail_v1', origin);
                                localStorage.setItem('rp_gas_proxy_unavail_v1', JSON.stringify({ origin, exp: Date.now() + 24 * 60 * 60 * 1000 }));
                            }
                        } catch (_sErr) {}
                        return null;
                    }
                    return r && r.ok ? r.json() : null;
                })
                .then(resData => applyTrendData(resData))
                .finally(() => { if (wtGetTimer) clearTimeout(wtGetTimer); })
                .catch(() => false);
        };

        const done = () => {
            _weeklyTrendFetchInFlight = false;
        };

        if (typeof apiCall === 'function') {
            apiCall('getWeeklyErrorTrend', { userId: uid, includeOverall: true, _bypassCache: true }, true)
                .then(data => {
                    applyTrendData(data);
                    if (data && data.success) return true;
                    return fetchExpressFallback();
                })
                .catch(() => fetchExpressFallback())
                .finally(done);
        } else {
            fetchExpressFallback().finally(done);
        }
    } catch (e) {
        _weeklyTrendFetchInFlight = false;
    }
};

export function setWeeklyErrorTrendScope(scope) {
    const allowed = ['both', 'my', 'overall'];
    _weeklyTrendActiveScope = allowed.includes(scope) ? scope : 'both';
    document.querySelectorAll('#dashboard-weekly-error-trend-card .rp-trend-scope-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-scope') === _weeklyTrendActiveScope);
    });
    renderDashboardWeeklyErrorTrendSummary(true);
}

export function setWeeklyErrorTrendStream(stream) {
    const allowed = ['all', 'audio', 'pitman', 'typing'];
    _weeklyTrendActiveStream = allowed.includes(stream) ? stream : 'all';
    document.querySelectorAll('#dashboard-weekly-error-trend-card .rp-trend-filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-stream') === _weeklyTrendActiveStream);
    });
    renderDashboardWeeklyErrorTrendSummary(true);
}

export function launchWeeklyErrorTrendDrill(focusWord = '') {
    const cleanFocus = String(focusWord || '').trim();
    if (cleanFocus) {
        if (typeof window.navigateTo === 'function') {
            window.navigateTo('weak-vault', true, true);
        }
        setTimeout(() => {
            if (typeof window.setWeakVaultSourceTab === 'function') {
                window.setWeakVaultSourceTab(_weeklyTrendActiveStream || 'all');
            }
            const searchEl = document.getElementById('weak-vault-search-input');
            if (searchEl) {
                searchEl.value = cleanFocus;
                if (typeof window.renderDashboardWeakOutlinesVault === 'function') {
                    window.renderDashboardWeakOutlinesVault(true);
                }
            }
        }, 120);
        return;
    }

    if (typeof window.setWeakVaultSourceTab === 'function') {
        window.__weakVaultSourceTab = _weeklyTrendActiveStream || 'all';
    }
    const vault = typeof window.getWeakOutlinesVault === 'function' ? window.getWeakOutlinesVault() : [];
    const eligible = _weeklyTrendActiveStream === 'all'
        ? vault
        : vault.filter(v => window.classifyWeakWordSources(v).includes(_weeklyTrendActiveStream));
    if (eligible.length > 0 && typeof window.launchWeakOutlinesCustomDrill === 'function') {
        window.launchWeakOutlinesCustomDrill();
        return;
    }
    if (typeof window.navigateTo === 'function') {
        window.navigateTo('weak-vault', true, true);
    }
}

export function renderDashboardWeeklyErrorTrendSummary(skipRemoteFetch = false) {
    const bodyEl = document.getElementById('dashboard-weekly-error-trend-body');
    if (!bodyEl) return;

    const currentUid = getCurrentLoggedInUserStorageUid();
    if (!currentUid) {
        bodyEl.innerHTML = `<div class="rp-trend-col-empty">Sign in to view repeated mistake words.</div>`;
        return;
    }

    if (!skipRemoteFetch && typeof window.fetchWeeklyErrorTrendFromBackendOnce === 'function') {
        window.fetchWeeklyErrorTrendFromBackendOnce();
    }

    const esc = (s) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(s ?? ''))
        : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

    // Read-only vault snapshot during Dashboard paint — heavy LCS diff backfill runs gently in idle background slices
    const rawLocalVault = typeof window.getWeakOutlinesVault === 'function' ? window.getWeakOutlinesVault() : [];

    // Strict ownership guard: only logged-in user's own entries
    const localVault = (Array.isArray(rawLocalVault) ? rawLocalVault : []).filter(item => {
        if (!item || typeof item !== 'object') return false;
        const owner = String(item.ownerUserId || '').trim().toLowerCase();
        return owner === currentUid;
    });

    // Cross-check logged-in user's personal non-CBT test count when dashboard history has loaded
    const cu = portalState.currentUser || {};
    const myIdLow = String(cu.userId || cu.UserID || '').toLowerCase().trim();
    const myEmailLow = String(cu.email || cu.Email || '').toLowerCase().trim();
    const combinedOwnHistory = [
        ...(Array.isArray(portalState.globalData && portalState.globalData.userHistory) ? portalState.globalData.userHistory : []),
        ...(Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [])
    ].filter(rec => {
        if (!rec || typeof rec !== 'object') return false;
        const rUid = String(rec.UserID || rec.userId || rec.StudentID || rec.studentId || '').toLowerCase().trim();
        const rEmail = String(rec.Email || rec.email || '').toLowerCase().trim();
        const owned = (rUid && myIdLow && rUid === myIdLow) || (!rUid && rEmail && myEmailLow && rEmail === myEmailLow);
        if (!owned) return false;
        const rawCbt = rec.isCbtExam ?? rec.IsCbtExam;
        const examLow = String(rec.examName || rec.ExamName || '').toLowerCase();
        const isCbt = rawCbt === true || ['true', 'yes', '1'].includes(String(rawCbt || '').trim().toLowerCase()) || examLow.includes('cbt');
        return !isCbt;
    });
    const dashboardLoaded = Boolean(portalState.globalData && portalState.globalData._dashboardDataLoadedAtMs);
    const confirmedNoOwnData = Boolean(dashboardLoaded && localVault.length === 0 && combinedOwnHistory.length === 0);

    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const myMergedMap = new Map();
    const overallMergedMap = new Map();

    const ownHistoryStreams = detectConfirmedUserHistoryStreams(
        combinedOwnHistory,
        _matchMaterialTypeForWeakTitle,
        typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory : undefined
    );

    const absorbInto = (targetMap, item, fromServer = false, isOverall = false) => {
        if (!item || typeof item !== 'object') return;
        const rawWord = String(item.word || '').trim();
        if (rawWord.length < 2) return;
        const key = rawWord.toLowerCase();
        const count = Math.max(1, Number(item.totalCount ?? item.weeklyCount ?? item.wrongCount ?? item.count) || 1);
        const userCount = Math.max(1, Number(item.userCount ?? item.usersCount) || 1);
        let sources = Array.isArray(item.sources) && item.sources.length
            ? item.sources.map(s => String(s || '').toLowerCase()).filter(s => s === 'audio' || s === 'pitman' || s === 'typing')
            : window.classifyWeakWordSources(item);
        if (!isOverall && ownHistoryStreams.totalNonCbt > 0) {
            const itemMat = _matchMaterialTypeForWeakTitle(item.category || '');
            sources = Array.from(new Set(sources.map(s => reconcileSourceWithUserHistory(s, ownHistoryStreams, itemMat))));
        }
        const tsMs = _parseItemTimestampMs(item);
        const within7 = tsMs > 0 ? ((nowMs - tsMs) <= sevenDaysMs) : Boolean(item.withinLast7Days !== false);

        const prev = targetMap.get(key);
        if (prev) {
            prev.count = isOverall ? Math.max(prev.count, count) : Math.max(prev.count, count);
            prev.userCount = Math.max(prev.userCount || 1, userCount);
            prev.tsMs = Math.max(prev.tsMs, tsMs);
            prev.within7 = prev.within7 || within7;
            sources.forEach(s => { if (!prev.sources.includes(s)) prev.sources.push(s); });
            if (!fromServer && !isOverall) {
                prev.mastered = Boolean(item.mastered);
            }
        } else {
            targetMap.set(key, {
                word: rawWord,
                sources: Array.from(new Set(sources.length ? sources : ['typing'])),
                count,
                userCount: isOverall ? userCount : 1,
                tsMs,
                within7,
                mastered: isOverall ? false : Boolean(item.mastered)
            });
        }
    };

    // Hydrate any embedded weeklyErrorTrend / overallTopWords delivered inside getDashboardData
    const gd = portalState.globalData || {};
    if (gd.weeklyErrorTrend && typeof gd.weeklyErrorTrend === 'object') {
        const gdUid = String(gd.weeklyErrorTrend.userId || '').trim().toLowerCase();
        if ((!gdUid || gdUid === currentUid || gdUid === myIdLow) && Array.isArray(gd.weeklyErrorTrend.entries) && gd.weeklyErrorTrend.entries.length > 0) {
            if (_weeklyTrendFetchedUid !== currentUid || !Array.isArray(_weeklyTrendServerEntries) || _weeklyTrendServerEntries.length === 0) {
                _weeklyTrendFetchedUid = currentUid;
                _weeklyTrendServerEntries = gd.weeklyErrorTrend.entries;
            }
        }
    }
    if (Array.isArray(gd.overallTopWords) && gd.overallTopWords.length > 0) {
        if (!Array.isArray(_weeklyTrendOverallEntries) || _weeklyTrendOverallEntries.length === 0) {
            _weeklyTrendFetchedUid = currentUid;
            _weeklyTrendOverallEntries = gd.overallTopWords;
        }
    }

    localVault.forEach(item => absorbInto(myMergedMap, item, false, false));

    // Non-blocking fallback diff backfill: never block post-login Dashboard paint with synchronous DP diffs
    const myOwnCacheSig = `${currentUid}:${combinedOwnHistory.length}:${combinedOwnHistory[0]?.HistoryID || combinedOwnHistory[0]?.id || ''}`;
    if (myMergedMap.size === 0 && combinedOwnHistory.length > 0 && typeof window.extractAccurateWeakWordsFromDiff === 'function') {
        if (window.__rpCachedWeeklyOwnSig === myOwnCacheSig && Array.isArray(window.__rpCachedWeeklyOwnItems)) {
            window.__rpCachedWeeklyOwnItems.forEach(item => absorbInto(myMergedMap, item, false, false));
        } else if (window.__rpWeeklyOwnWorkerSig !== myOwnCacheSig) {
            window.__rpWeeklyOwnWorkerSig = myOwnCacheSig;
            const ownQueue = combinedOwnHistory.slice(0, 18);
            const ownCollected = new Map();
            let oIdx = 0;
            const stepOwn = () => {
                if (window.__rpWeeklyOwnWorkerSig !== myOwnCacheSig) return;
                if (oIdx >= ownQueue.length) {
                    window.__rpCachedWeeklyOwnSig = myOwnCacheSig;
                    window.__rpCachedWeeklyOwnItems = Array.from(ownCollected.values());
                    if (window.__rpCachedWeeklyOwnItems.length > 0 && typeof window.renderDashboardWeeklyErrorTrendSummary === 'function' && portalState.activeTab === 'dashboard') {
                        window.renderDashboardWeeklyErrorTrendSummary(true);
                    }
                    return;
                }
                const rec = ownQueue[oIdx++];
                let refText = String(rec.referenceText || rec.ReferenceText || rec.OriginalText || '').trim();
                let userText = String(rec.userTranscription || rec.UserTranscription || rec.TypedText || '').trim();
                if ((!refText || refText === '-') && typeof window.getCachedTestAttemptTranscripts === 'function') {
                    try {
                        const cachedT = window.getCachedTestAttemptTranscripts(rec);
                        if (cachedT) {
                            if (!refText || refText === '-') refText = String(cachedT.referenceText || '').trim();
                            if (!userText || userText === '-') userText = String(cachedT.userTranscription || '').trim();
                        }
                    } catch (_ce) {}
                }
                if (refText && refText !== '-') {
                    const examLow = String(rec.examName || rec.ExamName || rec.Title || '').toLowerCase();
                    const ruleLow = String(rec.evaluationRules?.tabType || rec.TabType || rec.TestType || rec.Type || '').toLowerCase();
                    const srcTag = (ruleLow.includes('pitman') || examLow.includes('pitman'))
                        ? 'pitman'
                        : ((ruleLow.includes('audio') || ruleLow.includes('dictation') || examLow.includes('audio') || examLow.includes('dictation')) ? 'audio' : 'typing');
                    const recMs = Date.parse(String(rec.date || rec.Date || rec.timestamp || rec.Timestamp || '')) || 0;
                    const { missed } = window.extractAccurateWeakWordsFromDiff(refText.slice(0, 6000), userText.slice(0, 6000));
                    missed.forEach(m => {
                        const clean = normalizeWeakVaultWord(m.word);
                        if (!clean || clean.length < 2) return;
                        const key = `${clean.toLowerCase()}::${srcTag}`;
                        const prev = ownCollected.get(key);
                        if (prev) {
                            prev.count += 1;
                            prev.lastMissedAtMs = Math.max(prev.lastMissedAtMs, recMs);
                            prev.withinLast7Days = prev.withinLast7Days || (recMs > 0 && ((Date.now() - recMs) <= sevenDaysMs));
                        } else {
                            ownCollected.set(key, {
                                word: clean,
                                count: 1,
                                sources: [srcTag],
                                lastMissedAtMs: recMs,
                                withinLast7Days: recMs > 0 ? ((Date.now() - recMs) <= sevenDaysMs) : false,
                                mastered: false
                            });
                        }
                    });
                }
                setTimeout(stepOwn, 24);
            };
            setTimeout(stepOwn, 40);
        }
    }

    if (confirmedNoOwnData) {
        if (_weeklyTrendFetchedUid === currentUid && Array.isArray(_weeklyTrendServerEntries) && _weeklyTrendServerEntries.length > 0 && _weeklyTrendScrubbedEmptyUid !== currentUid) {
            _weeklyTrendScrubbedEmptyUid = currentUid;
            _weeklyTrendServerEntries = [];
            if (typeof window.syncWeeklyErrorTrendToBackend === 'function') {
                window.syncWeeklyErrorTrendToBackend([], true);
            }
        }
    } else if (_weeklyTrendFetchedUid === currentUid && Array.isArray(_weeklyTrendServerEntries)) {
        if (localVault.length > 0 || combinedOwnHistory.length > 0 || _weeklyTrendServerEntries.length > 0) {
            _weeklyTrendServerEntries.forEach(item => absorbInto(myMergedMap, item, true, false));
        }
    }

    if (Array.isArray(_weeklyTrendOverallEntries) && _weeklyTrendOverallEntries.length > 0) {
        _weeklyTrendOverallEntries.forEach(item => absorbInto(overallMergedMap, item, true, true));
    }

    // Client-side cohort fallback: include all active accounts (including admin, superadmin, monitor) asynchronously so login never stalls
    if (myMergedMap.size > 0) {
        myMergedMap.forEach(item => {
            if (!item.mastered) {
                absorbInto(overallMergedMap, {
                    word: item.word,
                    count: item.count,
                    userCount: 1,
                    sources: item.sources,
                    lastMissedAtMs: item.tsMs,
                    withinLast7Days: item.within7
                }, false, true);
            }
        });
    }

    if (overallMergedMap.size === 0 && typeof window.extractAccurateWeakWordsFromDiff === 'function') {
        const studentHistPool = [
            ...(Array.isArray(gd.history) ? gd.history : []),
            ...(Array.isArray(gd.leaderboardHistory) ? gd.leaderboardHistory : []),
            ...(Array.isArray(portalState.adminData && portalState.adminData.testHistory) ? portalState.adminData.testHistory : [])
        ];
        const fallbackSig = `${studentHistPool.length}:${studentHistPool[0]?.HistoryID || studentHistPool[0]?.id || ''}:${studentHistPool[studentHistPool.length - 1]?.HistoryID || ''}`;
        if (window.__rpCachedWeeklyFallbackSig === fallbackSig && Array.isArray(window.__rpCachedWeeklyFallbackItems)) {
            window.__rpCachedWeeklyFallbackItems.forEach(item => absorbInto(overallMergedMap, item, false, true));
        } else if (studentHistPool.length > 0 && window.__rpWeeklyFallbackWorkerSig !== fallbackSig) {
            window.__rpWeeklyFallbackWorkerSig = fallbackSig;
            const excludedSystemIds = new Set(['guest', 'system', 'system_trigger', '-']);

            const perStudentFallback = new Map();
            const seenHistIds = new Set();
            let si = 0;
            let scannedCount = 0;
            const MAX_FALLBACK_DIFF_RECORDS = 15;
            const stepFallback = () => {
                if (window.__rpWeeklyFallbackWorkerSig !== fallbackSig) return;
                while (si < studentHistPool.length && scannedCount < MAX_FALLBACK_DIFF_RECORDS) {
                    const rec = studentHistPool[si++];
                    if (!rec || typeof rec !== 'object') continue;
                    const hid = String(rec.HistoryID || rec.historyId || rec.ID || rec.id || '').trim();
                    if (hid && seenHistIds.has(hid)) continue;
                    if (hid) seenHistIds.add(hid);

                    const rUid = String(rec.UserID || rec.userId || rec.StudentID || rec.studentId || '').toLowerCase().trim();
                    if (!rUid || excludedSystemIds.has(rUid)) continue;

                    const rawCbt = rec.isCbtExam ?? rec.IsCbtExam;
                    const examLow = String(rec.examName || rec.ExamName || rec.Title || '').toLowerCase();
                    const isCbt = rawCbt === true || ['true', 'yes', '1'].includes(String(rawCbt || '').trim().toLowerCase()) || examLow.includes('cbt');
                    if (isCbt) continue;

                    let refText = String(rec.referenceText || rec.ReferenceText || rec.OriginalText || '').trim();
                    let userText = String(rec.userTranscription || rec.UserTranscription || rec.TypedText || '').trim();
                    if ((!refText || refText === '-') && typeof window.getCachedTestAttemptTranscripts === 'function') {
                        try {
                            const cachedT = window.getCachedTestAttemptTranscripts(rec);
                            if (cachedT) {
                                if (!refText || refText === '-') refText = String(cachedT.referenceText || '').trim();
                                if (!userText || userText === '-') userText = String(cachedT.userTranscription || '').trim();
                            }
                        } catch (_ce) {}
                    }
                    if (!refText || refText === '-') continue;
                    scannedCount++;

                    const ruleLow = String(rec.evaluationRules?.tabType || rec.TabType || rec.TestType || rec.Type || '').toLowerCase();
                    const srcTag = (ruleLow.includes('pitman') || examLow.includes('pitman'))
                        ? 'pitman'
                        : ((ruleLow.includes('audio') || ruleLow.includes('dictation') || examLow.includes('audio') || examLow.includes('dictation')) ? 'audio' : 'typing');
                    const recMs = Date.parse(String(rec.date || rec.Date || rec.timestamp || rec.Timestamp || '')) || 0;
                    const { missed } = window.extractAccurateWeakWordsFromDiff(refText.slice(0, 6000), userText.slice(0, 6000));
                    if (!perStudentFallback.has(rUid)) perStudentFallback.set(rUid, new Map());
                    const sMap = perStudentFallback.get(rUid);
                    missed.forEach(m => {
                        const clean = normalizeWeakVaultWord(m.word);
                        if (!clean || clean.length < 2) return;
                        const wKey = clean.toLowerCase();
                        const prev = sMap.get(wKey);
                        if (prev) {
                            prev.count += 1;
                            prev.tsMs = Math.max(prev.tsMs, recMs);
                            if (!prev.sources.includes(srcTag)) prev.sources.push(srcTag);
                        } else {
                            sMap.set(wKey, { word: clean, count: 1, sources: [srcTag], tsMs: recMs });
                        }
                    });
                    setTimeout(stepFallback, 24);
                    return;
                }

                const rolledUp = new Map();
                perStudentFallback.forEach((sMap) => {
                    sMap.forEach((entry, wKey) => {
                        const agg = rolledUp.get(wKey);
                        if (agg) {
                            agg.count += entry.count;
                            agg.userCount += 1;
                            agg.tsMs = Math.max(agg.tsMs, entry.tsMs);
                            entry.sources.forEach(s => { if (!agg.sources.includes(s)) agg.sources.push(s); });
                        } else {
                            rolledUp.set(wKey, {
                                word: entry.word,
                                count: entry.count,
                                userCount: 1,
                                sources: [...entry.sources],
                                lastMissedAtMs: entry.tsMs,
                                withinLast7Days: entry.tsMs > 0 ? ((Date.now() - entry.tsMs) <= sevenDaysMs) : false
                            });
                        }
                    });
                });
                const rolledArr = Array.from(rolledUp.values());
                window.__rpCachedWeeklyFallbackSig = fallbackSig;
                window.__rpCachedWeeklyFallbackItems = rolledArr;
                if (rolledArr.length > 0 && typeof window.renderDashboardWeeklyErrorTrendSummary === 'function' && portalState.activeTab === 'dashboard') {
                    window.renderDashboardWeeklyErrorTrendSummary(true);
                }
            };
            setTimeout(stepFallback, 60);
        }
    }

    const filterByStream = (arr) => {
        const streamFiltered = _weeklyTrendActiveStream === 'all'
            ? arr
            : arr.filter(item => item.sources.includes(_weeklyTrendActiveStream));
        const withoutStopwords = streamFiltered.filter(x => !isCommonWeakVaultWord(x.word));
        const cleanStream = withoutStopwords.length > 0 ? withoutStopwords : streamFiltered;
        const unmastered = cleanStream.filter(x => !x.mastered);
        const baseCandidates = unmastered.length > 0 ? unmastered : cleanStream;
        const recent = baseCandidates.filter(x => x.within7);
        const pool = recent.length > 0 ? recent : baseCandidates;
        pool.sort((a, b) => (b.count - a.count) || ((b.userCount || 0) - (a.userCount || 0)) || ((b.tsMs || 0) - (a.tsMs || 0)));
        return { pool, allStream: cleanStream, usedFallback: recent.length === 0 && pool.length > 0 };
    };

    const myStats = filterByStream(Array.from(myMergedMap.values()));
    const overallStats = filterByStream(Array.from(overallMergedMap.values()));

    const syncBadge = document.getElementById('weekly-error-trend-sync-badge');
    if (syncBadge) {
        const myTot = myStats.pool.reduce((s, x) => s + x.count, 0);
        const allWordsCount = overallStats.pool.length;
        const windowLabel = (myStats.usedFallback || overallStats.usedFallback) ? '7d + All-Time' : 'Last 7d';
        syncBadge.innerHTML = `<i class="fa-solid fa-user-check"></i> Mine: ${myTot} (${myStats.pool.length} words) · Overall: ${allWordsCount} words · ${windowLabel}`;
    }

    const buildRowsHtml = (list, isOverallCol) => {
        const sliceLimit = _weeklyTrendActiveScope === 'both' ? 6 : 8;
        const topWords = list.slice(0, sliceLimit);
        const maxCount = Math.max(1, topWords[0]?.count || 1);
        return topWords.map((item, idx) => {
            const pct = Math.max(18, Math.round((item.count / maxCount) * 100));
            const rawWord = String(item.word || '');
            const safeWord = esc(rawWord);
            const safeJsWord = esc(rawWord.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
            const primarySrc = item.sources[0] || 'typing';
            const srcClass = primarySrc === 'pitman' ? 'is-pitman' : (primarySrc === 'typing' ? 'is-typing' : 'is-audio');
            const srcLabel = primarySrc === 'pitman' ? 'Pitman' : (primarySrc === 'typing' ? 'Typing' : 'Audio');
            const stuCnt = Math.max(1, Number(item.userCount || 1));
            const usersTag = isOverallCol
                ? `<span class="rp-trend-users-tag mono-num" title="Missed by ${stuCnt} student${stuCnt === 1 ? '' : 's'}">${stuCnt} ${stuCnt === 1 ? 'student' : 'students'}</span>`
                : '';
            const fixBtnHtml = isOverallCol
                ? ''
                : `<button type="button" class="btn btn-secondary btn-sm rp-trend-practice-btn" onclick="launchWeeklyErrorTrendDrill('${safeJsWord}')" title="Practice ${safeWord}">Fix</button>`;
            return `
              <div class="rp-trend-word-row">
                <span class="rp-trend-rank-num mono-num">${idx + 1}</span>
                <div class="rp-trend-word-main">
                  <div class="rp-trend-word-top">
                    <strong class="rp-trend-word-text" title="${safeWord}">${safeWord}</strong>
                    <span class="rp-trend-src-wrap">${usersTag}<span class="rp-trend-src-chip is-${primarySrc}">${srcLabel}</span></span>
                  </div>
                  <div class="rp-trend-bar-track">
                    <div class="rp-trend-bar-fill ${srcClass}" style="width: ${pct}%;"></div>
                  </div>
                </div>
                <div class="rp-trend-word-right">
                  <span class="rp-trend-count-pill mono-num">${item.count}x</span>
                  ${fixBtnHtml}
                </div>
              </div>
            `;
        }).join('');
    };

    const myTotalErrs = myStats.pool.reduce((s, x) => s + x.count, 0);
    const overallTotalErrs = overallStats.pool.reduce((s, x) => s + x.count, 0);
    const myWindowBadge = myStats.pool.length > 0
        ? (myStats.usedFallback ? ' · All-Time' : ' · 7d')
        : '';
    const overallWindowBadge = overallStats.pool.length > 0
        ? (overallStats.usedFallback ? ' · All-Time' : ' · 7d')
        : '';

    const isStaffViewer = typeof isCurrentUserStaffOrMonitor === 'function' ? isCurrentUserStaffOrMonitor() : false;
    const myColumnHtml = `
      <div class="rp-trend-col is-mine">
        <div class="rp-trend-col-head">
          <span><i class="fa-solid fa-user-pen"></i> My Repeated Mistakes</span>
          <span class="rp-trend-col-meta mono-num">${myStats.pool.length} words · ${myTotalErrs}x${myWindowBadge}</span>
        </div>
        ${myStats.pool.length > 0
            ? `<div class="rp-trend-words-list rp-trend-words-grid">${buildRowsHtml(myStats.pool, false)}</div>`
            : `<div class="rp-trend-col-empty">${isStaffViewer ? 'No repeated mistakes logged for your account yet. Your Audio, Pitman, and Typing tests count in overall rankings automatically.' : 'No repeated mistakes logged for your account yet. Complete an Audio, Pitman, or Typing test to track automatically.'}</div>`
        }
      </div>
    `;

    const overallColumnHtml = `
      <div class="rp-trend-col is-overall">
        <div class="rp-trend-col-head">
          <span><i class="fa-solid fa-users-line"></i> Overall Students Top Mistakes</span>
          <span class="rp-trend-col-meta mono-num">${overallStats.pool.length} words · ${overallTotalErrs}x${overallWindowBadge}</span>
        </div>
        ${overallStats.pool.length > 0
            ? `<div class="rp-trend-words-list rp-trend-words-grid">${buildRowsHtml(overallStats.pool, true)}</div>`
            : `<div class="rp-trend-col-empty">Waiting for student mistake trend data across Audio, Pitman, and Typing tests.</div>`
        }
      </div>
    `;

    document.querySelectorAll('#dashboard-weekly-error-trend-card .rp-trend-scope-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-scope') === _weeklyTrendActiveScope);
    });

    if (_weeklyTrendActiveScope === 'my') {
        bodyEl.innerHTML = `<div class="rp-trend-dual-grid is-single">${myColumnHtml}</div>`;
    } else if (_weeklyTrendActiveScope === 'overall') {
        bodyEl.innerHTML = `<div class="rp-trend-dual-grid is-single">${overallColumnHtml}</div>`;
    } else {
        bodyEl.innerHTML = `<div class="rp-trend-dual-grid is-dual">${myColumnHtml}${overallColumnHtml}</div>`;
    }
}

window.setWeeklyErrorTrendScope = setWeeklyErrorTrendScope;
window.setWeeklyErrorTrendStream = setWeeklyErrorTrendStream;
window.launchWeeklyErrorTrendDrill = launchWeeklyErrorTrendDrill;
window.renderDashboardWeeklyErrorTrendSummary = renderDashboardWeeklyErrorTrendSummary;
window.isCurrentUserStaffOrMonitor = isCurrentUserStaffOrMonitor;

window.recordCorrectWordsInWeakOutlinesVault = function(correctWordsList, explicitSourceType = '') {
        if (!Array.isArray(correctWordsList) || correctWordsList.length === 0) return;
        const vault = window.getWeakOutlinesVault();
        if (!vault.length) return;
        const normSrc = String(explicitSourceType || '').toLowerCase().trim();
        const hasSrcFilter = normSrc === 'audio' || normSrc === 'pitman' || normSrc === 'typing';
        const todayStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        const uniqueLower = new Set(
            correctWordsList
                .map(w => normalizeWeakVaultWord(w).toLowerCase())
                .filter(w => w.length >= 2)
        );
        let changed = false;
        vault.forEach(item => {
            const key = String(item.word || '').toLowerCase();
            if (uniqueLower.has(key)) {
                if (hasSrcFilter && window.classifyWeakWordSources(item)[0] !== normSrc) return;
                item.correctCount = (Number(item.correctCount) || 0) + 1;
                item.wrongCount = Number(item.wrongCount ?? item.count) || 0;
                item.lastSeen = todayStr;
                changed = true;
            }
        });
        if (changed) {
            window.saveWeakOutlinesVault(vault);
        }
    };

window.describePitmanShorthandOutline = function(word) {
        const w = String(word || '').trim();
        const lw = w.toLowerCase();
        const firstVowelMatch = lw.match(/[aeiouy]/);
        const firstVowel = firstVowelMatch ? firstVowelMatch[0] : 'a';
        let position = '2nd Position (On the Line)';
        let lineY = 95;
        let strokeStartY = 55;
        if (firstVowel === 'a' || firstVowel === 'o') {
            position = '1st Position (Above the Line)';
            strokeStartY = 38;
        } else if (firstVowel === 'i' || firstVowel === 'u') {
            position = '3rd Position (Through the Line)';
            strokeStartY = 72;
        }

        const consonants = lw.replace(/[aeiouy]/g, '').toUpperCase().split('').slice(0, 6);
        const hasShunHook = /(tion|sion|cian)$/.test(lw);
        const hasStLoop = /(st|str)$/.test(lw) || /^(st|str)/.test(lw);
        const hasRHook = /[pbtdkg]r/.test(lw);
        const hasLHook = /[pbtdkg]l/.test(lw);
        const isHalved = /(ed|t|d)$/.test(lw) && lw.length > 5;

        let pathD = `M 55 ${strokeStartY}`;
        let curX = 55;
        let curY = strokeStartY;
        if (/^(st|str|s)/.test(lw)) {
            pathD += ` a 9 9 0 1 1 14 6`;
            curX += 14;
            curY += 6;
        }
        consonants.slice(0, 4).forEach((c, idx) => {
            if ('PBTDJCH'.includes(c)) {
                curX += (c === 'P' || c === 'B') ? 22 : (c === 'T' || c === 'D') ? 2 : -16;
                curY += isHalved && idx === consonants.length - 1 ? 22 : 38;
                pathD += ` L ${curX} ${curY}`;
            } else if ('KGMN'.includes(c)) {
                const nextX = curX + 42;
                const ctrlY = (c === 'M') ? curY - 16 : (c === 'N') ? curY + 16 : curY;
                pathD += ` Q ${curX + 21} ${ctrlY} ${nextX} ${curY}`;
                curX = nextX;
            } else {
                const nextX = curX + 34;
                const nextY = curY - 18;
                pathD += ` Q ${curX + 16} ${curY - 22} ${nextX} ${nextY}`;
                curX = nextX;
                curY = nextY;
            }
        });
        if (hasShunHook) {
            pathD += ` c 14 -6, 16 14, 2 16`;
        }

        const svg = `
            <svg viewBox="0 0 280 130" class="w-full h-36">
                <defs>
                    <linearGradient id="pitmanStrokeGrad" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stop-color="#4f46e5"/>
                        <stop offset="100%" stop-color="#ec4899"/>
                    </linearGradient>
                </defs>
                <line x1="15" y1="${lineY}" x2="265" y2="${lineY}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"/>
                <text x="20" y="${lineY + 14}" font-size="9" fill="#64748b" font-family="monospace">PITMAN RULED LINE</text>
                <path d="${pathD}" fill="none" stroke="url(#pitmanStrokeGrad)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="${Math.min(230, curX - 18)}" cy="${Math.max(25, curY - 12)}" r="3.8" fill="#f59e0b"/>
            </svg>
        `;

            const safeEscW = w.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const rules = [
            `<b>Consonant Skeleton:</b> <span class="font-mono text-indigo-600 dark:text-indigo-400">${consonants.join(' - ') || safeEscW.toUpperCase()}</span>`,
            `<b>Line Placement:</b> ${position}`,
            hasShunHook ? `<b>Terminal Hook:</b> Large <span class="text-rose-600 font-bold">-TION / -SION Hook</span> at final stroke` : null,
            hasStLoop ? `<b>Loop Rule:</b> Use <span class="text-amber-600 font-bold">ST / STR Oval Loop</span> (half length of stroke)` : null,
            (hasRHook || hasLHook) ? `<b>Initial Blend:</b> Attach <span class="text-emerald-600 font-bold">${hasRHook ? 'Right (R) Hook' : 'Left (L) Hook'}</span> on straight downstroke` : null,
            isHalved ? `<b>Halving Principle:</b> Halve final stroke length to indicate <span class="text-purple-600 font-bold">past-tense -T / -D</span>` : null
        ].filter(Boolean);

        return { word: w, position, svg, rules };
    };

const WEAK_VAULT_SYNCED_HISTORY_KEY = 'rp_skill_weak_vault_synced_history_v4';

window.syncWeakVaultFromAudioAndPitmanHistory = function() {
        try {
            const currentUid = getCurrentLoggedInUserStorageUid();
            if (!currentUid) return [];
            const cu = portalState.currentUser || {};
            const myIdLow = String(cu.userId || cu.UserID || '').toLowerCase().trim();
            const myEmailLow = String(cu.email || cu.Email || '').toLowerCase().trim();
            const myMobileDigits = String(cu.mobile || cu.Mobile || '').replace(/\D/g, '').slice(-10);

            const isOwnedByLoggedInUser = (rec) => {
                if (!rec || typeof rec !== 'object') return false;
                const rUid = String(rec.UserID || rec.userId || rec.StudentID || rec.studentId || '').toLowerCase().trim();
                if (rUid && rUid !== '-' && rUid !== 'guest') {
                    return Boolean(myIdLow) && rUid === myIdLow;
                }
                const rEmail = String(rec.Email || rec.email || '').toLowerCase().trim();
                if (rEmail && rEmail !== '-') {
                    return Boolean(myEmailLow) && rEmail === myEmailLow;
                }
                const rMobile = String(rec.Mobile || rec.mobile || '').replace(/\D/g, '').slice(-10);
                if (rMobile && rMobile.length >= 10) {
                    return Boolean(myMobileDigits) && rMobile === myMobileDigits;
                }
                return false;
            };

            const ownPool = [
                ...(Array.isArray(portalState.globalData && portalState.globalData.userHistory)
                    ? portalState.globalData.userHistory.filter(r => isOwnedByLoggedInUser(r))
                    : []),
                ...(Array.isArray(portalState.allTestHistoryList)
                    ? portalState.allTestHistoryList.filter(r => isOwnedByLoggedInUser(r))
                    : [])
            ];
            if (ownPool.length === 0) return window.getWeakOutlinesVault();

            const scopedSyncedKey = `${WEAK_VAULT_SYNCED_HISTORY_KEY}::${currentUid}`;
            let syncedKeys = [];
            try {
                const rawSynced = localStorage.getItem(scopedSyncedKey);
                if (rawSynced) syncedKeys = JSON.parse(rawSynced);
            } catch (e) {}
            const syncedSet = new Set(Array.isArray(syncedKeys) ? syncedKeys : []);
            const vault = window.getWeakOutlinesVault();
            let vaultChanged = false;
            let keysChanged = false;
            // Never reset syncedSet when vault is empty — doing so causes an infinite 80ms CPU-locking LCS diff loop
            // for users with 100%-accuracy tests or manually cleared vaults.
            if (shouldResetWeakVaultSyncedKeys(vault.length, syncedSet.size)) {
                syncedSet.clear();
                keysChanged = true;
            }

            // Build O(1) lookup index by word::source so large vaults never stall (#11)
            const vaultIndexMap = new Map();
            for (let vi = 0; vi < vault.length; vi++) {
                const ve = vault[vi];
                if (!ve || !ve.word) continue;
                const vSources = window.classifyWeakWordSources(ve);
                if (vSources.length === 1) {
                    vaultIndexMap.set(`${String(ve.word).toLowerCase()}::${vSources[0]}`, ve);
                }
            }
            const seenRecKey = new Set();
            let processedInThisTick = 0;
            let hasRemainingUnprocessed = false;
            const MAX_DIFFS_PER_TICK = 2;
            const FRAME_BUDGET_MS = 12;
            const tickStartMs = (typeof performance !== 'undefined' && typeof performance.now === 'function')
                ? performance.now()
                : Date.now();
            for (let i = 0; i < ownPool.length; i++) {
                const rec = ownPool[i];
                if (!rec || typeof rec !== 'object') continue;

                let refText = String(rec.referenceText || rec.ReferenceText || rec.OriginalText || '').trim();
                let userText = String(rec.userTranscription || rec.UserTranscription || rec.TypedText || '').trim();
                if ((!refText || refText === '-') && typeof window.getCachedTestAttemptTranscripts === 'function') {
                    try {
                        const cachedT = window.getCachedTestAttemptTranscripts(rec);
                        if (cachedT) {
                            if (!refText || refText === '-') refText = String(cachedT.referenceText || '').trim();
                            if (!userText || userText === '-') userText = String(cachedT.userTranscription || '').trim();
                        }
                    } catch (_ce) {}
                }
                if (!refText || refText === '-') continue;

                const examName = String(rec.examName || rec.ExamName || rec.Title || '').trim();
                const examLow = examName.toLowerCase();
                const explicitSrc = String(rec.sourceType || '').toLowerCase().trim();
                const ruleTabLow = String(rec.evaluationRules?.tabType || rec.TabType || rec.TestType || rec.ExamCategory || rec.examCategory || rec.Type || rec.type || '').toLowerCase().trim();
                const rawCbtFlag = rec.isCbtExam ?? rec.IsCbtExam;
                const isCbtBool = rawCbtFlag === true || ['true', 'yes', '1'].includes(String(rawCbtFlag || '').trim().toLowerCase());
                const isCbt = isCbtBool || examLow.includes('cbt') || ruleTabLow === 'cbttest' || ruleTabLow === 'cbt';
                if (isCbt) continue;

                const srcTag = classifyHistoryRecordStream(
                    rec,
                    _matchMaterialTypeForWeakTitle,
                    typeof window.classifyLeaderboardCategory === 'function' ? window.classifyLeaderboardCategory : undefined
                );
                if (!srcTag) continue;
                const isPitman = srcTag === 'pitman';
                const isTyping = srcTag === 'typing';

                const recKeys = _getAllWeakVaultHistoryKeys({
                    ...rec,
                    referenceText: refText,
                    userTranscription: userText
                });
                if (recKeys.length === 0 || recKeys.some(k => seenRecKey.has(k) || syncedSet.has(k))) continue;

                // Strict frame-budgeted chunking so Weak Vault backfill NEVER freezes taps, clicks, or menus on mobile/desktop
                const elapsedMs = ((typeof performance !== 'undefined' && typeof performance.now === 'function')
                    ? performance.now()
                    : Date.now()) - tickStartMs;
                if (processedInThisTick >= MAX_DIFFS_PER_TICK || (processedInThisTick >= 1 && elapsedMs >= FRAME_BUDGET_MS)) {
                    hasRemainingUnprocessed = true;
                    break;
                }
                processedInThisTick++;

                recKeys.forEach(k => {
                    seenRecKey.add(k);
                    syncedSet.add(k);
                });
                keysChanged = true;

                const sourcePrefix = isPitman ? 'Pitman Test' : (isTyping ? 'Typing Test' : 'Audio Test');
                const sourceLabel = stripRedundantWeakSourcePrefix(examName ? `${sourcePrefix} · ${examName}` : sourcePrefix, srcTag);
                const dateLabel = String(rec.date || rec.Date || '').slice(0, 12) || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
                const parsedRecMs = parseWeakVaultFlexibleTimestampMs(rec.timestamp || rec.Timestamp || rec.date || rec.Date) || Date.now();
                const parsedRecIso = new Date(parsedRecMs).toISOString();

                const { missed } = window.extractAccurateWeakWordsFromDiff(refText.slice(0, 8000), userText.slice(0, 8000));
                missed.forEach(m => {
                    const clean = normalizeWeakVaultWord(m.word);
                    const low = clean.toLowerCase();
                    if (!clean || clean.length < 2) return;
                    const incomingTyped = m.typed && m.typed.toLowerCase() !== low ? m.typed : 'Omitted';
                    const mapKey = `${low}::${srcTag}`;
                    const existing = vaultIndexMap.get(mapKey);
                    if (existing) {
                        const nextWrong = (Number(existing.wrongCount ?? existing.count) || 0) + 1;
                        existing.count = nextWrong;
                        existing.wrongCount = nextWrong;
                        if (!_isGenericWeakTypedLabel(incomingTyped) || _isGenericWeakTypedLabel(existing.typed)) {
                            existing.typed = incomingTyped;
                        }
                        existing.sourceType = srcTag;
                        existing.sourceTypes = [srcTag];
                        existing.category = sourceLabel;
                        existing.lastSeen = dateLabel;
                        existing.lastMissedAt = parsedRecIso;
                        existing.lastMissedAtMs = Math.max(Number(existing.lastMissedAtMs) || 0, parsedRecMs);
                        const prevMasteredAtMs = Number(existing.masteredAtMs) || (existing.mastered ? (Number(existing.updatedAtMs) || 0) : 0);
                        if (!existing.mastered || (prevMasteredAtMs > 0 && parsedRecMs > prevMasteredAtMs)) {
                            existing.mastered = false;
                            existing.masteredAtMs = 0;
                        }
                        existing.updatedAtMs = Math.max(Number(existing.updatedAtMs) || 0, parsedRecMs);
                        existing.ownerUserId = currentUid;
                    } else {
                        const newEntry = {
                            word: clean,
                            typed: incomingTyped,
                            category: sourceLabel,
                            sourceType: srcTag,
                            sourceTypes: [srcTag],
                            count: 1,
                            wrongCount: 1,
                            correctCount: 0,
                            lastSeen: dateLabel,
                            lastMissedAt: parsedRecIso,
                            lastMissedAtMs: parsedRecMs,
                            updatedAtMs: parsedRecMs,
                            mastered: false,
                            masteredAtMs: 0,
                            ownerUserId: currentUid
                        };
                        vault.unshift(newEntry);
                        vaultIndexMap.set(mapKey, newEntry);
                    }
                    vaultChanged = true;
                });
            }

            if (keysChanged) {
                try {
                    localStorage.setItem(scopedSyncedKey, JSON.stringify(Array.from(syncedSet).slice(-800)));
                } catch (e) {}
            }
            if (vaultChanged) {
                try {
                    const scopedVaultKey = `${WEAK_VAULT_STORAGE_KEY}::${currentUid}`;
                    const taggedVault = vault.slice(0, 1000).map(item => (item && typeof item === 'object' ? { ...item, ownerUserId: currentUid } : item));
                    localStorage.setItem(scopedVaultKey, JSON.stringify(taggedVault));
                    invalidateWeakVaultMemoCache();
                    window.__rpWeakVaultBackfillSettledSig = '';
                    window.__rpWeakVaultPendingCloudSync = true;
                } catch (e) {}
            }

            if (hasRemainingUnprocessed && !window.__rpWeakVaultBackfillTimer) {
                window.__rpWeakVaultBackfillSettledSig = '';
                const runNextSlice = () => {
                    window.__rpWeakVaultBackfillTimer = null;
                    if (!portalState.currentUser) return;
                    if (document.body && (document.body.classList.contains('immersive-fullscreen-lock') || document.body.classList.contains('cbt-exam-fullscreen-lock'))) {
                        window.__rpWeakVaultBackfillTimer = setTimeout(runNextSlice, 2000);
                        return;
                    }
                    if (typeof window.syncWeakVaultFromAudioAndPitmanHistory === 'function') {
                        window.syncWeakVaultFromAudioAndPitmanHistory();
                    }
                };
                window.__rpWeakVaultBackfillTimer = setTimeout(() => {
                    if (typeof window.requestIdleCallback === 'function') {
                        window.requestIdleCallback(runNextSlice, { timeout: 1500 });
                    } else {
                        runNextSlice();
                    }
                }, 260);
            } else if (!hasRemainingUnprocessed) {
                const arrA = Array.isArray(portalState.globalData && portalState.globalData.userHistory) ? portalState.globalData.userHistory : [];
                const arrB = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [];
                const histEdgeKey = (arr) => {
                    if (!arr.length) return '0';
                    const f = arr[0] || {};
                    const l = arr[arr.length - 1] || {};
                    return `${arr.length}:${String(f.ResultID || f.resultId || f.Timestamp || f.Date || '')}:${String(l.ResultID || l.resultId || l.Timestamp || l.Date || '')}`;
                };
                window.__rpWeakVaultBackfillSettledSig = `${currentUid}|${histEdgeKey(arrA)}|${histEdgeKey(arrB)}|${vault.length}`;
                if (window.__rpWeakVaultPendingCloudSync) {
                    window.__rpWeakVaultPendingCloudSync = false;
                    if (typeof syncUserCloudStateToBackend === 'function') syncUserCloudStateToBackend();
                    if (portalState.activeTab === 'weak-vault' && typeof window.renderDashboardWeakOutlinesVault === 'function') {
                        window.renderDashboardWeakOutlinesVault();
                    } else if (portalState.activeTab === 'dashboard' && typeof window.renderDashboardWeeklyErrorTrendSummary === 'function') {
                        window.renderDashboardWeeklyErrorTrendSummary(true);
                    }
                }
            }
            return vault;
        } catch (e) {
            return window.getWeakOutlinesVault();
        }
    };

window.seedWeakVaultFromHistoryOrMaterials = function() {
        // Auto-populate all real Audio Test & Pitman Test errors from logged-in user's test history without any fake/seeded sample words.
        const currentUid = getCurrentLoggedInUserStorageUid();
        if (!currentUid) return [];
        let vault = window.getWeakOutlinesVault();
        const legacySeeds = ['jurisprudence', 'appropriation', 'notwithstanding', 'administration', 'infrastructure', 'constitutional'];
        if (
            Array.isArray(vault) &&
            vault.length === 6 &&
            legacySeeds.every(k => vault.some(v => String(v.word || '').toLowerCase() === k && String(v.typed || '') === 'Outline Drill'))
        ) {
            vault = [];
            window.__rpWeakVaultBackfillSettledSig = '';
            try { localStorage.setItem(`${WEAK_VAULT_STORAGE_KEY}::${currentUid}`, '[]'); } catch (e) {}
        }
        const arrA = Array.isArray(portalState.globalData && portalState.globalData.userHistory) ? portalState.globalData.userHistory : [];
        const arrB = Array.isArray(portalState.allTestHistoryList) ? portalState.allTestHistoryList : [];
        const histEdgeKey = (arr) => {
            if (!arr.length) return '0';
            const f = arr[0] || {};
            const l = arr[arr.length - 1] || {};
            return `${arr.length}:${String(f.ResultID || f.resultId || f.Timestamp || f.Date || '')}:${String(l.ResultID || l.resultId || l.Timestamp || l.Date || '')}`;
        };
        const fastSig = `${currentUid}|${histEdgeKey(arrA)}|${histEdgeKey(arrB)}|${vault.length}`;
        if (!window.__rpWeakVaultBackfillTimer && window.__rpWeakVaultBackfillSettledSig === fastSig) {
            return vault;
        }
        return window.syncWeakVaultFromAudioAndPitmanHistory();
    };

let _weakMasterToggleLockUntil = 0;
window.toggleWeakOutlineMastered = function(word, sourceType = '') {
        const nowMs = Date.now();
        if (nowMs < _weakMasterToggleLockUntil) return;
        _weakMasterToggleLockUntil = nowMs + 260;
        const target = String(word || '').trim().toLowerCase();
        const src = String(sourceType || '').trim().toLowerCase();
        if (!target) return;
        const vault = window.getWeakOutlinesVault();
        const item = (src
            ? vault.find(v => String(v.word || '').trim().toLowerCase() === target && window.classifyWeakWordSources(v)[0] === src)
            : null) || vault.find(v => String(v.word || '').trim().toLowerCase() === target);
        if (!item) return;
        item.mastered = !item.mastered;
        item.masteredAtMs = item.mastered ? nowMs : 0;
        item.updatedAtMs = nowMs;
        item.lastSeen = new Date(nowMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        if (item.mastered) {
            item.correctCount = Math.max(Number(item.correctCount) || 0, 1);
        }
        window.saveWeakOutlinesVault(vault, { immediate: true });
        window.renderWeakOutlinesVaultModalList();
        window.renderDashboardWeakOutlinesVault(true);
        const modalMasterBtn = document.getElementById('pitman-inspector-master-toggle-btn');
        if (modalMasterBtn && String(window.__currentInspectedPitmanWord || '').trim().toLowerCase() === target) {
            modalMasterBtn.className = `btn btn-sm ${item.mastered ? 'btn-success' : 'btn-primary'}`;
            modalMasterBtn.innerHTML = item.mastered
                ? '<i class="fas fa-check-circle"></i> Marked Fixed (Undo)'
                : '<i class="fas fa-check"></i> Mark as Fixed';
        }
        if (typeof showToast === 'function') {
            showToast(item.mastered ? `Marked "${item.word}" as Mastered & Saved.` : `Moved "${item.word}" back to Needs Practice.`, 'success');
        }
    };

window.toggleCurrentInspectedWeakWordMastered = function() {
        const w = String(window.__currentInspectedPitmanWord || '').trim();
        if (!w) {
            if (typeof showToast === 'function') showToast('Select a word first to mark as fixed.');
            return;
        }
        window.toggleWeakOutlineMastered(w, window.__currentInspectedPitmanSource || '');
    };

window.__selectedWeakVaultWords = window.__selectedWeakVaultWords || new Set();
window.__lastFilteredWeakVaultWords = window.__lastFilteredWeakVaultWords || [];

window.syncWeakVaultBulkBar = function() {
        const countEl = document.getElementById('weak-vault-selected-count');
        const delBtn = document.getElementById('btn-weak-vault-delete-selected');
        const selAllChk = document.getElementById('weak-vault-select-all-chk');
        const visible = Array.isArray(window.__lastFilteredWeakVaultWords) ? window.__lastFilteredWeakVaultWords : [];
        const selSet = window.__selectedWeakVaultWords || new Set();
        const selectedCount = selSet.size;
        if (countEl) countEl.textContent = `${selectedCount} selected`;
        if (delBtn) delBtn.disabled = selectedCount === 0;
        if (selAllChk) {
            const allChecked = visible.length > 0 && visible.every(w => selSet.has(w));
            selAllChk.checked = allChecked;
            selAllChk.indeterminate = !allChecked && visible.some(w => selSet.has(w));
        }
    };

window.toggleSelectWeakVaultWord = function(word, checked, sourceType = '') {
        const wLow = String(word || '').trim().toLowerCase();
        const src = String(sourceType || '').trim().toLowerCase();
        if (!wLow) return;
        const key = src ? `${wLow}::${src}` : wLow;
        if (!window.__selectedWeakVaultWords) window.__selectedWeakVaultWords = new Set();
        if (checked) window.__selectedWeakVaultWords.add(key);
        else window.__selectedWeakVaultWords.delete(key);
        window.syncWeakVaultBulkBar();
    };

window.toggleSelectAllWeakVaultWords = function(checked) {
        if (!window.__selectedWeakVaultWords) window.__selectedWeakVaultWords = new Set();
        const visible = Array.isArray(window.__lastFilteredWeakVaultWords) ? window.__lastFilteredWeakVaultWords : [];
        visible.forEach(w => {
            if (checked) window.__selectedWeakVaultWords.add(w);
            else window.__selectedWeakVaultWords.delete(w);
        });
        window.renderDashboardWeakOutlinesVault(true);
    };

window.deleteSelectedWeakOutlineWords = function() {
        const selSet = window.__selectedWeakVaultWords || new Set();
        if (selSet.size === 0) {
            if (typeof showToast === 'function') showToast('Please select at least one word to delete.');
            return;
        }
        const count = selSet.size;
        const doBulkDelete = () => {
            const vault = window.getWeakOutlinesVault().filter(v => {
                const wLow = String(v.word || '').trim().toLowerCase();
                const src = window.classifyWeakWordSources(v)[0];
                return !selSet.has(`${wLow}::${src}`) && !selSet.has(wLow);
            });
            selSet.clear();
            window.saveWeakOutlinesVault(vault, { immediate: true });
            window.renderWeakOutlinesVaultModalList();
            window.renderDashboardWeakOutlinesVault(true);
            if (typeof showToast === 'function') showToast(`Deleted ${count} selected word${count === 1 ? '' : 's'} from Weak Outlines Vault.`);
        };
        if (typeof window.rpConfirmDelete === 'function') {
            window.rpConfirmDelete(
                `Delete ${count} Selected Word${count === 1 ? '' : 's'}?`,
                `Are you sure you want to permanently remove ${count} selected word${count === 1 ? '' : 's'} from your Weak Outlines Vault?`,
                doBulkDelete
            );
        } else {
            doBulkDelete();
        }
    };

window.deleteWeakOutlineWord = function(word, skipConfirm = false, sourceType = '') {
        const target = String(word || '').trim().toLowerCase();
        const src = String(sourceType || '').trim().toLowerCase();
        if (!target) return;
        const doDelete = () => {
            const vault = window.getWeakOutlinesVault().filter(v => {
                const sameWord = String(v.word || '').trim().toLowerCase() === target;
                if (!sameWord) return true;
                if (src) return window.classifyWeakWordSources(v)[0] !== src;
                return false;
            });
            if (window.__selectedWeakVaultWords) {
                window.__selectedWeakVaultWords.delete(src ? `${target}::${src}` : target);
            }
            window.saveWeakOutlinesVault(vault, { immediate: true });
            window.renderWeakOutlinesVaultModalList();
            window.renderDashboardWeakOutlinesVault(true);
            if (typeof showToast === 'function') showToast(`Removed "${word}" from your Weak Outlines Vault.`);
        };
        if (!skipConfirm && typeof window.rpConfirmDelete === 'function') {
            window.rpConfirmDelete(
                'Delete Word from Vault?',
                `Are you sure you want to permanently delete "${word}" from your Weak Outlines Vault?`,
                doDelete
            );
            return;
        }
        doDelete();
    };

window.clearAllWeakOutlinesVault = function() {
        const vault = window.getWeakOutlinesVault();
        if (!vault.length) {
            if (typeof showToast === 'function') showToast('Your Weak Outlines Vault is already empty.');
            return;
        }
        const doClearAll = () => {
            if (window.__selectedWeakVaultWords) window.__selectedWeakVaultWords.clear();
            window.saveWeakOutlinesVault([], { immediate: true });
            window.renderWeakOutlinesVaultModalList();
            window.renderDashboardWeakOutlinesVault(true);
            if (typeof showToast === 'function') showToast('Cleared all words from your Weak Outlines Vault.');
        };
        if (typeof window.rpConfirmDelete === 'function') {
            window.rpConfirmDelete(
                'Clear Entire Weak Outlines Vault?',
                `Are you sure you want to permanently delete all ${vault.length} saved word${vault.length === 1 ? '' : 's'} from your Weak Outlines Vault?`,
                doClearAll
            );
        } else {
            doClearAll();
        }
    };

window.renderInlinePitmanInspectorEmpty = function() {
        const wordTitle = document.getElementById('inline-pitman-word-title');
        const posBadge = document.getElementById('inline-pitman-position-badge');
        const stage = document.getElementById('inline-pitman-svg-stage');
        const notes = document.getElementById('inline-pitman-notes');
        const input = document.getElementById('inline-pitman-practice-input');
        const progressEl = document.getElementById('inline-pitman-practice-progress');
        if (wordTitle) wordTitle.textContent = 'Select or add a word';
        if (posBadge) posBadge.textContent = 'Stroke Guide';
        if (stage) {
            stage.innerHTML = `<div style="padding:26px 14px; text-align:center; color:var(--text-muted); font-size:12.5px;">Click any saved word on the left — or add a difficult word above — to view its Pitman consonant skeleton, line placement, and 5x mastery drill.</div>`;
        }
        if (notes) notes.innerHTML = '';
        if (input) {
            input.value = '';
            input.disabled = true;
            input.placeholder = 'Select a word first to start 5x practice...';
        }
        if (progressEl) progressEl.textContent = '0 / 5 reps';
    };

window.closeWeakOutlinesVaultModal = function() {
        const modal = document.getElementById('weak-outlines-vault-modal');
        if (!modal) return;
        modal.classList.add('hidden');
        modal.style.display = 'none';
    };

window.getWeakVaultWordTabStatus = function(rawWord) {
        const cleanWord = String(rawWord || '').trim();
        if (!cleanWord) return { exists: false, unlocked: false, entry: null, outlineUrl: '', requiredRoleLabel: '' };
        const entry = typeof window.findExistingWordInWordsTabData === 'function'
          ? window.findExistingWordInWordsTabData(cleanWord)
          : null;
        if (!entry) return { exists: false, unlocked: false, entry: null, outlineUrl: '', requiredRoleLabel: '' };

        const accessLevel = String(entry.AccessLevel || 'public').toLowerCase();
        const perms = typeof window.checkMaterialAccessPermissions === 'function'
          ? window.checkMaterialAccessPermissions(accessLevel, entry)
          : { canView: true, requiredRoleLabel: '' };
        const unlocked = Boolean(perms && perms.canView);
        const requiredRoleLabel = String((perms && perms.requiredRoleLabel) || 'Authorized Batch / Plan').trim();

        if (!unlocked) {
          return { exists: true, unlocked: false, entry, outlineUrl: '', requiredRoleLabel };
        }

        const rawUrl = String(entry.ContentOrUrl || entry.ThumbnailUrl || entry.LogoUrl || '').trim();
        const isValidImg = Boolean(rawUrl && rawUrl !== '-' && (/^(https?:\/\/|data:image\/|\/api\/media-proxy)/i.test(rawUrl)));
        const outlineUrl = isValidImg
          ? (typeof window.getUniversalUrl === 'function' ? window.getUniversalUrl(rawUrl, 'image') : rawUrl)
          : '';
        return { exists: true, unlocked: true, entry, outlineUrl, requiredRoleLabel };
    };

window.openLockedWordInWordsTab = function(rawWord) {
        const cleanWord = String(rawWord || '').trim();
        const status = window.getWeakVaultWordTabStatus(cleanWord);
        if (typeof window.navigateTo === 'function') {
          window.navigateTo('words', true, true);
        }
        setTimeout(() => {
          if (typeof window.switchWordsSubtab === 'function') {
            window.switchWordsSubtab('dictionary');
          }
          const searchEl = document.getElementById('words-search');
          if (searchEl) {
            searchEl.value = cleanWord;
          }
          if (typeof window.renderWords === 'function') {
            window.renderWords();
          }
          if (typeof showToast === 'function') {
            const lockNote = status.requiredRoleLabel ? ` (Locked for ${status.requiredRoleLabel})` : '';
            showToast(`"${cleanWord}" is available in the Words & Outlines tab${lockNote}.`);
          }
        }, 60);
    };

window.inspectPitmanWordInVault = function(word, inlineOnly = false, preferredSourceType = '') {
        const cleanWord = String(word || '').trim();
        if (!cleanWord) {
            window.renderInlinePitmanInspectorEmpty();
            return;
        }
        const vault = window.seedWeakVaultFromHistoryOrMaterials();
        const prefNorm = String(preferredSourceType || '').trim().toLowerCase();
        const tabNorm = String(window.__weakVaultSourceTab || '').trim().toLowerCase();
        const existingMatch = vault.find(v => String(v.word || '').toLowerCase() === cleanWord.toLowerCase());
        const resolvedSrc = (prefNorm === 'audio' || prefNorm === 'pitman' || prefNorm === 'typing')
            ? prefNorm
            : ((tabNorm === 'audio' || tabNorm === 'pitman' || tabNorm === 'typing')
                ? tabNorm
                : (existingMatch ? (window.classifyWeakWordSources(existingMatch)[0] || 'pitman') : 'pitman'));

        const existsInSameSource = vault.some(v =>
            String(v.word || '').toLowerCase() === cleanWord.toLowerCase() &&
            (window.classifyWeakWordSources(v)[0] || '') === resolvedSrc
        );
        if (!existsInSameSource) {
            const catLabel = resolvedSrc === 'audio'
                ? 'Audio Hard Words'
                : (resolvedSrc === 'typing' ? 'Typing Lookup' : 'Pitman Lookup');
            const typedTag = resolvedSrc === 'audio' ? 'Hard Word Lookup' : 'Stroke Lookup';
            window.recordWordsIntoWeakOutlinesVault(
                [{ word: cleanWord, typed: typedTag, category: catLabel, sourceType: resolvedSrc }],
                catLabel,
                resolvedSrc
            );
        }

        const info = window.describePitmanShorthandOutline(cleanWord);
        window.__currentInspectedPitmanWord = info.word;
        window.__currentInspectedPitmanSource = resolvedSrc;

        // Check Words & Outlines availability AND user access permissions (never leak locked outline images)
        const wordStatus = window.getWeakVaultWordTabStatus(cleanWord);
        const resolvedExistingOutlineUrl = (wordStatus.exists && wordStatus.unlocked) ? wordStatus.outlineUrl : '';
        const isLockedInWordsTab = Boolean(wordStatus.exists && !wordStatus.unlocked);
        const safeOutlineUrlJs = window.escapeHtml(resolvedExistingOutlineUrl.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const safeWordJs = window.escapeHtml(String(info.word || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
        const stageVisualHtml = isLockedInWordsTab
          ? `<div style="width:100%; max-width:320px; margin:0 auto; text-align:center; padding:16px 14px; border-radius:10px; background:var(--background); border:1px solid var(--border);">
               <div style="font-size:13px; font-weight:800; color:var(--secondary); margin-bottom:4px;"><i class="fa-solid fa-lock" style="color:#d97706; margin-right:5px;"></i>Available in Words Tab</div>
               <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:10px;">This outline is uploaded in the Words &amp; Outlines tab (${window.escapeHtml(wordStatus.requiredRoleLabel)}).</div>
               <button type="button" class="btn btn-secondary btn-sm" onclick="window.openLockedWordInWordsTab('${safeWordJs}')"><i class="fa-solid fa-arrow-up-right-from-square"></i> View in Words Tab</button>
             </div>`
          : (resolvedExistingOutlineUrl
              ? `<div style="width:100%; max-width:300px; margin:0 auto; text-align:center;">
                   <img src="${window.escapeHtml(resolvedExistingOutlineUrl)}" alt="${window.escapeHtml(info.word)}" style="max-width:100%; max-height:190px; object-fit:contain; border-radius:8px; background:#ffffff; padding:6px; border:1px solid var(--border); cursor:pointer;" onclick="if(typeof openEmbeddedImageModal==='function') openEmbeddedImageModal('${safeOutlineUrlJs}', '${safeWordJs}')" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
                   <div style="display:none; width:100%; max-width:290px; margin:0 auto;">${info.svg}</div>
                 </div>`
              : `<div style="width:100%; max-width:290px; margin:0 auto;">${info.svg}</div>`);

        // 1. Update Inline Studio Inspector inside #view-weak-vault
        const inlineTitle = document.getElementById('inline-pitman-word-title');
        const inlinePos = document.getElementById('inline-pitman-position-badge');
        const inlineStage = document.getElementById('inline-pitman-svg-stage');
        const inlineNotes = document.getElementById('inline-pitman-notes');
        const inlineInput = document.getElementById('inline-pitman-practice-input');
        const inlineProgress = document.getElementById('inline-pitman-practice-progress');
        if (inlineTitle) inlineTitle.textContent = info.word;
        if (inlinePos) inlinePos.textContent = isLockedInWordsTab ? 'Available in Words Tab' : (resolvedExistingOutlineUrl ? info.word : info.position);
        if (inlineStage) {
            inlineStage.innerHTML = stageVisualHtml;
        }
        if (inlineNotes) {
            inlineNotes.innerHTML = (resolvedExistingOutlineUrl || isLockedInWordsTab)
              ? ''
              : info.rules.map(r => `<div style="display:flex; align-items:flex-start; gap:8px; background:var(--background); padding:8px 10px; border-radius:8px; border:1px solid var(--border); font-size:12px; color:var(--secondary);"><i class="fas fa-check-circle" style="color:var(--primary); margin-top:2px; flex-shrink:0;"></i><span>${r}</span></div>`).join('');
        }
        if (inlineInput) {
            inlineInput.disabled = false;
            inlineInput.value = '';
            inlineInput.placeholder = `Type "${info.word}" 5 times separated by spaces to master...`;
        }
        if (inlineProgress) inlineProgress.textContent = '0 / 5 reps';

        // 2. Unified single-section layout: when inside #view-weak-vault, NEVER pop open the duplicate modal
        const vaultViewEl = document.getElementById('view-weak-vault');
        const isVaultTabOpen = getActiveViewName() === 'weak-vault'
            || (typeof portalState.activeTab !== 'undefined' && portalState.activeTab === 'weak-vault')
            || Boolean(vaultViewEl && vaultViewEl.style.display && vaultViewEl.style.display !== 'none');
        const modal = document.getElementById('weak-outlines-vault-modal');
        if (modal && !inlineOnly && !isVaultTabOpen) {
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
        }
        window.renderWeakOutlinesVaultModalList();

        const posBadge = document.getElementById('pitman-inspector-position-badge');
        const stage = document.getElementById('pitman-outline-svg-stage');
        const notes = document.getElementById('pitman-outline-Coaching-notes');
        const input = document.getElementById('pitman-inspector-practice-input');
        const modalMasterBtn = document.getElementById('pitman-inspector-master-toggle-btn');
        if (modalMasterBtn) {
            const inspectedItem = vault.find(v => String(v.word || '').trim().toLowerCase() === String(info.word || '').trim().toLowerCase() && window.classifyWeakWordSources(v)[0] === resolvedSrc)
                || vault.find(v => String(v.word || '').trim().toLowerCase() === String(info.word || '').trim().toLowerCase());
            const isMasteredNow = Boolean(inspectedItem && inspectedItem.mastered);
            modalMasterBtn.style.display = 'inline-flex';
            modalMasterBtn.className = `btn btn-sm ${isMasteredNow ? 'btn-success' : 'btn-primary'}`;
            modalMasterBtn.innerHTML = isMasteredNow
                ? '<i class="fas fa-check-circle"></i> Marked Fixed (Undo)'
                : '<i class="fas fa-check"></i> Mark as Fixed';
        }
        if (posBadge) posBadge.textContent = resolvedExistingOutlineUrl ? info.word : info.position;
        if (stage) {
            stage.innerHTML = `
                <div style="font-size: 16px; font-weight: 900; color: var(--secondary); letter-spacing: 0.6px; text-transform: uppercase; margin-bottom: 6px;">${window.escapeHtml(info.word)}</div>
                ${stageVisualHtml}
            `;
        }
        if (notes) {
            notes.innerHTML = resolvedExistingOutlineUrl
              ? ''
              : info.rules.map(r => `<div style="display:flex; align-items:flex-start; gap:8px; background:var(--surface); padding:6px 10px; border-radius:8px; border:1px solid var(--border);"><i class="fas fa-check-circle" style="color:var(--primary); margin-top:3px;"></i><span>${r}</span></div>`).join('');
        }
        if (input) {
            input.value = '';
            input.placeholder = `Type "${info.word}" 5x separated by space...`;
        }

        // Highlight active item in inline list
        window.renderDashboardWeakOutlinesVault(true);
    };

window.checkPitmanInspectorPracticeInput = function(inputEl) {
        const target = String(window.__currentInspectedPitmanWord || '').toLowerCase().trim();
        if (!target) return;
        const tokens = String(inputEl.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = tokens.filter(t => t === target).length;
        const progressEl = document.getElementById('inline-pitman-practice-progress');
        if (progressEl) {
            progressEl.textContent = `${Math.min(5, matches)} / 5 reps`;
            progressEl.style.color = matches >= 5 ? '#059669' : 'var(--primary)';
        }
        if (matches >= 5) {
            const nowMs = Date.now();
            const vault = window.getWeakOutlinesVault();
            const prefSrc = String(window.__currentInspectedPitmanSource || '').toLowerCase().trim();
            const item = (prefSrc
                ? vault.find(v => String(v.word || '').toLowerCase() === target && (window.classifyWeakWordSources(v)[0] || '') === prefSrc)
                : null) || vault.find(v => String(v.word || '').toLowerCase() === target);
            if (item) {
                item.mastered = true;
                item.masteredAtMs = nowMs;
                item.updatedAtMs = nowMs;
                item.correctCount = (Number(item.correctCount) || 0) + 1;
                item.lastSeen = new Date(nowMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            }
            window.saveWeakOutlinesVault(vault, { immediate: true });
            window.renderWeakOutlinesVaultModalList();
            window.renderDashboardWeakOutlinesVault(true);
            inputEl.value = '';
            if (progressEl) progressEl.textContent = '5 / 5 Mastered';
            if (typeof showToast === 'function') showToast(`Mastered "${window.__currentInspectedPitmanWord}"! Marked complete in your Vault.`, 'success');
        }
    };

window.__weakVaultFilterMode = window.__weakVaultFilterMode || 'all';
window.__weakVaultSourceTab = window.__weakVaultSourceTab || 'all';
if (window.__weakVaultHideCommonWords === undefined) window.__weakVaultHideCommonWords = true;

window.toggleWeakVaultHideCommonWords = function(checked) {
        window.__weakVaultHideCommonWords = Boolean(checked);
        window.renderDashboardWeakOutlinesVault(true);
    };

window.setWeakVaultSourceTab = function(srcTab) {
        window.__weakVaultSourceTab = (srcTab === 'audio' || srcTab === 'pitman' || srcTab === 'typing') ? srcTab : 'all';
        ['all', 'audio', 'pitman', 'typing'].forEach(t => {
            const btn = document.getElementById(`weak-vault-src-${t}`);
            if (btn) btn.classList.toggle('active', window.__weakVaultSourceTab === t);
        });
        window.renderDashboardWeakOutlinesVault(true);
    };

window.setWeakVaultFilterMode = function(mode) {
        window.__weakVaultFilterMode = mode || 'all';
        ['all', 'pending', 'mastered'].forEach(m => {
            const btn = document.getElementById(`weak-vault-filter-${m}`);
            if (btn) btn.className = (window.__weakVaultFilterMode === m) ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        });
        window.renderDashboardWeakOutlinesVault(true);
    };

window.renderDashboardWeakOutlinesVault = function(skipAutoInspect = false) {
        const vault = window.seedWeakVaultFromHistoryOrMaterials();
        const activeSrc = window.__weakVaultSourceTab || 'all';
        const q = String(document.getElementById('weak-vault-search-input')?.value || '').toLowerCase().trim();
        const mode = window.__weakVaultFilterMode || 'all';
        const hideCommonWords = window.__weakVaultHideCommonWords !== false;
        const hideChk = document.getElementById('weak-vault-hide-stopwords-chk');
        if (hideChk && hideChk.checked !== hideCommonWords) {
            hideChk.checked = hideCommonWords;
        }

        const srcCounts = { all: vault.length, audio: 0, pitman: 0, typing: 0 };
        let totalPendingBadge = 0;
        let scopedTotalCount = 0;
        let pendingCount = 0;
        let masteredCount = 0;
        let accurateWordsTotal = 0;
        let hiddenCommonCount = 0;
        let highestMistakeItem = null;
        let highestMistakeCount = 0;
        const validKeys = new Set();
        const filteredRows = [];

        // Single-pass classification + timestamp extraction + filtering so 5,000+ words never lag or freeze
        for (let i = 0; i < vault.length; i++) {
            const item = vault[i];
            if (!item || !item.word) continue;
            const srcs = window.classifyWeakWordSources(item);
            const primarySrc = srcs[0] || 'typing';
            if (srcs.includes('audio')) srcCounts.audio++;
            if (srcs.includes('pitman')) srcCounts.pitman++;
            if (srcs.includes('typing')) srcCounts.typing++;
            if (!item.mastered) totalPendingBadge++;

            const wordKey = String(item.word || '').trim().toLowerCase();
            const itemKey = `${wordKey}::${primarySrc}`;
            validKeys.add(itemKey);

            if (activeSrc !== 'all' && !srcs.includes(activeSrc)) continue;
            scopedTotalCount++;
            const wrongNum = Number(item.wrongCount ?? item.count) || 0;
            const correctNum = Number(item.correctCount) || 0;
            accurateWordsTotal += correctNum;
            if (!item.mastered && wrongNum > highestMistakeCount) {
                highestMistakeCount = wrongNum;
                highestMistakeItem = item;
            } else if (!highestMistakeItem && wrongNum > highestMistakeCount) {
                highestMistakeCount = wrongNum;
                highestMistakeItem = item;
            }
            if (item.mastered) masteredCount++;
            else pendingCount++;

            if (mode === 'pending' && item.mastered) continue;
            if (mode === 'mastered' && !item.mastered) continue;
            if (hideCommonWords && isCommonWeakVaultWord(item.word)) {
                hiddenCommonCount++;
                continue;
            }
            if (q) {
                const hay = `${item.word || ''} ${item.category || ''} ${item.typed || ''}`.toLowerCase();
                if (!hay.includes(q)) continue;
            }
            filteredRows.push({
                item,
                primarySrc,
                itemKey,
                wordKey,
                wrongNum: wrongNum || 1,
                correctNum,
                tsMs: _parseItemTimestampMs(item)
            });
        }

        ['all', 'audio', 'pitman', 'typing'].forEach(t => {
            const cntEl = document.getElementById(`weak-vault-src-count-${t}`);
            if (cntEl) cntEl.textContent = `(${srcCounts[t]})`;
            const tabBtn = document.getElementById(`weak-vault-src-${t}`);
            if (tabBtn) tabBtn.classList.toggle('active', activeSrc === t);
        });

        filteredRows.sort((a, b) => {
            if (Boolean(a.item.mastered) !== Boolean(b.item.mastered)) return a.item.mastered ? 1 : -1;
            const wrongDiff = b.wrongNum - a.wrongNum;
            if (wrongDiff !== 0) return wrongDiff;
            return b.tsMs - a.tsMs;
        });

        // Update KPI counters in #view-weak-vault
        const totalKpi = document.getElementById('weak-vault-kpi-total');
        const pendingKpi = document.getElementById('weak-vault-kpi-pending');
        const masteredKpi = document.getElementById('weak-vault-kpi-mastered');
        const highestKpi = document.getElementById('weak-vault-kpi-highest');
        const accurateKpi = document.getElementById('weak-vault-kpi-accurate');
        const badgeEl = document.getElementById('weak-outlines-count-badge');
        if (totalKpi) totalKpi.textContent = String(scopedTotalCount);
        if (pendingKpi) pendingKpi.textContent = String(pendingCount);
        if (masteredKpi) masteredKpi.textContent = String(masteredCount);
        if (highestKpi) {
            highestKpi.textContent = highestMistakeItem
                ? `${highestMistakeItem.word} (${highestMistakeCount}x)`
                : '0';
            highestKpi.title = highestMistakeItem
                ? `Most frequently missed word: ${highestMistakeItem.word} (${highestMistakeCount} mistakes)`
                : 'No mistakes recorded';
        }
        if (accurateKpi) accurateKpi.textContent = String(accurateWordsTotal);
        if (badgeEl) badgeEl.textContent = `${totalPendingBadge} Needs Practice`;

        // Render clean inline list inside #view-weak-vault
        const inlineListEl = document.getElementById('weak-vault-inline-list');
        if (inlineListEl) {
            if (scopedTotalCount === 0) {
                window.__lastFilteredWeakVaultWords = [];
                if (window.__selectedWeakVaultWords) window.__selectedWeakVaultWords.clear();
                const tabFriendly = activeSrc === 'audio' ? 'Audio Dictation' : (activeSrc === 'pitman' ? 'Pitman Shorthand' : (activeSrc === 'typing' ? 'Typing Test' : 'Weak Outlines Vault'));
                inlineListEl.innerHTML = window.buildRpEmptyStateHtml(
                    `No saved wrong words in ${tabFriendly}`,
                    activeSrc === 'all'
                        ? 'Words you miss or misspell in Audio Dictation, Pitman Shorthand, and Typing tests appear here automatically.'
                        : `Complete a ${tabFriendly} test — any missed or misspelled words will automatically appear in this dedicated tab.`,
                    activeSrc === 'all' ? 'Go to Audio Dictation' : 'View All Sources',
                    activeSrc === 'all' ? "navigateTo('audio')" : "window.setWeakVaultSourceTab('all')"
                );
                window.syncWeakVaultBulkBar();
            } else if (filteredRows.length === 0) {
                window.__lastFilteredWeakVaultWords = [];
                if (hideCommonWords && hiddenCommonCount > 0 && !q) {
                    inlineListEl.innerHTML = `<div style="padding:20px; text-align:center; font-size:12.5px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px;">All ${hiddenCommonCount} saved word${hiddenCommonCount === 1 ? '' : 's'} here are common filler words (hidden). <button type="button" class="btn btn-secondary btn-sm" style="margin-left:8px;" onclick="window.toggleWeakVaultHideCommonWords(false)">Show Common Words</button></div>`;
                } else {
                    inlineListEl.innerHTML = `<div style="padding:20px; text-align:center; font-size:12.5px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px;">No saved words match this filter or search query.</div>`;
                }
                window.syncWeakVaultBulkBar();
            } else {
                if (window.__selectedWeakVaultWords) {
                    Array.from(window.__selectedWeakVaultWords).forEach(k => { if (!validKeys.has(k)) window.__selectedWeakVaultWords.delete(k); });
                } else {
                    window.__selectedWeakVaultWords = new Set();
                }
                window.__lastFilteredWeakVaultWords = filteredRows.map(r => r.itemKey);

                // Paginate Weak Vault list + O(1) Words lookup so 1,000+ words never freeze the browser
                const visibleLimit = Math.max(25, Number(window.__weakVaultVisibleLimit) || 25);
                const visibleSlice = filteredRows.slice(0, visibleLimit);
                const remainingCount = Math.max(0, filteredRows.length - visibleSlice.length);

                // Pre-index word outline status once for visible slice
                const wordStatusCache = new Map();
                const getFastWordStatus = (rawWord) => {
                    const wk = String(rawWord || '').trim().toLowerCase();
                    if (!wk) return { exists: false, unlocked: false, outlineUrl: '', requiredRoleLabel: '' };
                    if (wordStatusCache.has(wk)) return wordStatusCache.get(wk);
                    const res = window.getWeakVaultWordTabStatus(rawWord);
                    wordStatusCache.set(wk, res);
                    return res;
                };

                inlineListEl.innerHTML = visibleSlice.map(({ item, primarySrc: itemSrc, itemKey, wordKey, wrongNum: wrongTimes, correctNum: correctTimes }) => {
                    const rawWord = String(item.word || '');
                    const safeWord = window.escapeHtml(rawWord);
                    const safeJs = window.escapeHtml(rawWord.replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
                    const isChecked = Boolean(window.__selectedWeakVaultWords && (window.__selectedWeakVaultWords.has(itemKey) || window.__selectedWeakVaultWords.has(wordKey)));
                    const totalTimes = wrongTimes + correctTimes;

                    const wordTabStatus = getFastWordStatus(rawWord);
                    const isUnlockedWord = Boolean(wordTabStatus.exists && wordTabStatus.unlocked && wordTabStatus.outlineUrl);
                    const isLockedWord = Boolean(wordTabStatus.exists && !wordTabStatus.unlocked);
                    const safeOutlineJs = window.escapeHtml(String(wordTabStatus.outlineUrl || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
                    const wordActionBtnHtml = isUnlockedWord
                      ? `<button type="button" class="btn btn-sm btn-secondary" style="padding:4px 9px; font-size:11px; white-space:nowrap;" onclick="if(typeof openEmbeddedImageModal==='function') openEmbeddedImageModal('${safeOutlineJs}', '${safeJs}')"><i class="fa-regular fa-image"></i> Outline</button>`
                      : (isLockedWord
                          ? `<button type="button" class="btn btn-sm btn-secondary rp-vault-locked-word-btn" style="padding:4px 10px; font-size:11px; white-space:nowrap;" onclick="window.openLockedWordInWordsTab('${safeJs}')" title="Available in Words & Outlines tab (${window.escapeHtml(wordTabStatus.requiredRoleLabel)})"><i class="fa-solid fa-lock"></i> Available in Words Tab</button>`
                          : '');
                    const srcColor = itemSrc === 'pitman' ? '#7c3aed' : (itemSrc === 'typing' ? '#059669' : '#0284c7');
                    const srcText = itemSrc === 'pitman' ? 'Pitman' : (itemSrc === 'typing' ? 'Typing' : 'Audio');
                    const cleanCategoryLabel = stripRedundantWeakSourcePrefix(item.category || srcText, itemSrc);

                    return `
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:10px 12px; border-radius:10px; background:${isChecked ? 'rgba(37,99,235,0.06)' : 'var(--background)'}; border:1px solid ${isChecked ? 'var(--primary)' : (item.mastered ? 'rgba(16,185,129,0.4)' : 'var(--border)')}; transition:border-color 0.15s ease, background 0.15s ease;">
                            <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1 1 220px;">
                                <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="window.toggleSelectWeakVaultWord('${safeJs}', this.checked, '${itemSrc}')" aria-label="Select ${safeWord}" style="width:16px; height:16px; accent-color:var(--primary); cursor:pointer; flex-shrink:0;">
                                <span style="min-width:30px; height:28px; border-radius:6px; background:${item.mastered ? 'rgba(16,185,129,0.14)' : 'rgba(225,29,72,0.12)'}; color:${item.mastered ? '#059669' : '#e11d48'}; font-size:11px; font-weight:800; font-variant-numeric:tabular-nums; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;" title="Written wrong ${wrongTimes} time(s)">
                                    ${item.mastered ? '✓' : `${wrongTimes}x`}
                                </span>
                                <div style="min-width:0; flex:1;">
                                    <div style="font-size:13.5px; font-weight:800; color:var(--secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${safeWord}</div>
                                    <div style="font-size:11px; color:var(--text-muted); display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px; font-variant-numeric:tabular-nums;">
                                        <span style="font-weight:800; color:${srcColor};">${srcText}</span>
                                        <span>&middot;</span>
                                        <span style="color:#dc2626; font-weight:800;">Wrong: ${wrongTimes}x</span>
                                        <span>&middot;</span>
                                        <span style="color:#059669; font-weight:800;">Correct: ${correctTimes}x</span>
                                        <span>&middot;</span>
                                        <span>Total: ${totalTimes}x</span>
                                        <span>&middot;</span>
                                        <span>${window.escapeHtml(cleanCategoryLabel)}${item.typed ? ' (' + window.escapeHtml(item.typed) + ')' : ''}</span>
                                    </div>
                                </div>
                            </div>
                            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end;">
                                ${wordActionBtnHtml}
                                <button type="button" class="btn btn-sm ${item.mastered ? 'btn-success' : 'btn-secondary'}" style="padding:4px 8px; font-size:11px;" onclick="toggleWeakOutlineMastered('${safeJs}', '${itemSrc}')" title="${item.mastered ? 'Mark as Needs Practice' : 'Mark as Mastered'}" aria-label="${item.mastered ? 'Mark as Needs Practice' : 'Mark as Mastered'}">
                                    <i class="fa-solid ${item.mastered ? 'fa-rotate-left' : 'fa-check'}"></i>
                                </button>
                                <button type="button" class="btn btn-sm rp-vault-row-delete-btn" style="padding:4px 8px; font-size:11px;" onclick="deleteWeakOutlineWord('${safeJs}', false, '${itemSrc}')" title="Remove word from vault" aria-label="Remove word from vault">
                                    <i class="fa-solid fa-trash-can"></i>
                                </button>
                            </div>
                        </div>
                    `;
                }).join('') + (remainingCount > 0 ? `
                    <div style="display:flex; justify-content:center; align-items:center; gap:10px; padding:12px 0;">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="window.__weakVaultVisibleLimit = (Number(window.__weakVaultVisibleLimit) || 25) + 50; window.renderDashboardWeakOutlinesVault();">
                            <i class="fa-solid fa-angles-down"></i> Load More (${remainingCount} remaining)
                        </button>
                    </div>
                ` : '');
                window.syncWeakVaultBulkBar();
            }
        }

        // Keep legacy dashboard preview list in sync if present anywhere
        const listEl = document.getElementById('dashboard-weak-outlines-list');
        if (listEl) {
            const activeItems = vault.filter(v => !v.mastered);
            if (activeItems.length === 0) {
                listEl.innerHTML = window.buildRpEmptyStateHtml(
                    'No weak outlines recorded yet',
                    'Complete any dictation or typing test to automatically capture missed words, or add a difficult shorthand word manually.',
                    'Open Weak Outlines Vault',
                    "navigateTo('weak-vault')"
                );
            } else {
                listEl.innerHTML = activeItems.slice(0, 8).map(item => {
                    const wrongTimes = Number(item.wrongCount ?? item.count) || 1;
                    const correctTimes = Number(item.correctCount) || 0;
                    return `
                    <div onclick="navigateTo('weak-vault')" style="display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-radius: 10px; background: var(--background); border: 1px solid var(--border); cursor: pointer;">
                        <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
                            <span style="min-width: 24px; height: 24px; border-radius: 6px; background: rgba(225,29,72,0.14); color: #e11d48; font-size: 10.5px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center;">${wrongTimes}x</span>
                            <strong style="font-size: 12.5px; color: var(--secondary);">${window.escapeHtml(item.word)}</strong>
                            <span style="font-size: 10.5px; color: #059669; font-weight: 700;">✓${correctTimes}x</span>
                        </div>
                        <span style="font-size: 11px; font-weight: 800; color: var(--primary);">Open Vault</span>
                    </div>
                `;
                }).join('');
            }
        }
    };

window.renderWeakOutlinesVaultModalList = function() {
        const container = document.getElementById('weak-outlines-vault-modal-list');
        if (!container) return;
        const q = String(document.getElementById('weak-outlines-search-input')?.value || '').toLowerCase().trim();
        const vault = window.getWeakOutlinesVault().filter(v => !q || String(v.word || '').toLowerCase().includes(q) || String(v.category || '').toLowerCase().includes(q));
        if (vault.length === 0) {
            container.innerHTML = `<div style="padding: 20px; text-align: center; font-size: 12.5px; color: var(--text-muted); background: var(--background); border-radius: 12px; border: 1px dashed var(--border);">No saved weak words yet. Complete a skill test or type any difficult word above to add &amp; inspect its stroke.</div>`;
            return;
        }
        container.innerHTML = vault.map(item => {
            const wrongTimes = Number(item.wrongCount ?? item.count) || 1;
            const correctTimes = Number(item.correctCount) || 0;
            const totalTimes = wrongTimes + correctTimes;
            const itemSrc = window.classifyWeakWordSources(item)[0] || 'pitman';
            const safeWord = window.escapeHtml(String(item.word || ''));
            const safeJsWord = window.escapeHtml(String(item.word || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
            return `
            <div onclick="inspectPitmanWordInVault('${safeJsWord}', false, '${itemSrc}')" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-radius: 12px; border: 1.5px solid ${item.mastered ? 'rgba(16,185,129,0.4)' : 'var(--border)'}; background: ${item.mastered ? 'rgba(16,185,129,0.06)' : 'var(--background)'}; cursor: pointer; transition: all 0.15s ease;">
                <div style="min-width: 0; flex: 1;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <strong style="font-size: 14px; color: var(--secondary);">${safeWord}</strong>
                        <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted);">${window.escapeHtml(item.category || 'Steno')}</span>
                        <span style="font-size: 10.5px; font-weight: 800; color: #e11d48; font-variant-numeric:tabular-nums;">Wrong: ${wrongTimes}x</span>
                        <span style="font-size: 10.5px; font-weight: 800; color: #059669; font-variant-numeric:tabular-nums;">Correct: ${correctTimes}x</span>
                        <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); font-variant-numeric:tabular-nums;">Total: ${totalTimes}x</span>
                        ${item.mastered ? '<span style="font-size: 10.5px; font-weight: 800; color: #059669;"><i class="fas fa-check-circle"></i> Mastered</span>' : ''}
                    </div>
                    <div style="font-size: 11px; color: var(--text-muted); margin-top: 3px;">Last Typed: <span class="mono-num" style="color: #e11d48; font-weight: 700;">${window.escapeHtml(item.typed || 'Outline Drill')}</span> &bull; ${window.escapeHtml(item.lastSeen || 'Active')}</div>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                    <button type="button" onclick="event.stopPropagation(); toggleWeakOutlineMastered('${safeJsWord}', '${itemSrc}')" class="btn btn-sm ${item.mastered ? 'btn-success' : 'btn-secondary'}" style="font-size: 11px; font-weight: 800; padding: 5px 9px;" title="${item.mastered ? 'Marked Fixed (Click to Undo)' : 'Mark as Fixed / Mastered'}">
                        <i class="fas ${item.mastered ? 'fa-rotate-left' : 'fa-check'}"></i> ${item.mastered ? 'Fixed' : 'Mark Fix'}
                    </button>
                    <button type="button" class="btn btn-sm btn-secondary" style="font-size: 11px; font-weight: 800; padding: 5px 10px; color: var(--primary);">
                        <i class="fas fa-pen-nib"></i> View Stroke
                    </button>
                </div>
            </div>
        `;
        }).join('');
    };

window.clearMasteredWeakOutlines = function() {
        const vault = window.getWeakOutlinesVault().filter(v => !v.mastered);
        window.saveWeakOutlinesVault(vault, { immediate: true });
        window.renderWeakOutlinesVaultModalList();
        if (typeof showToast === 'function') showToast('Cleared mastered words from Weak Outlines Vault.');
    };

if (window.__weakDrillHideCommonWords === undefined) window.__weakDrillHideCommonWords = true;

window.toggleWeakDrillCommonWords = function() {
        window.__weakDrillHideCommonWords = !(window.__weakDrillHideCommonWords !== false);
        window.launchWeakOutlinesCustomDrill();
    };

window.launchWeakOutlinesCustomDrill = function() {
        window.closeWeakOutlinesVaultModal();
        if (typeof window.requestExamNativeFullscreen === 'function') {
            window.requestExamNativeFullscreen(true);
        }
        const activeSrc = window.__weakVaultSourceTab || 'all';
        const seededVault = window.seedWeakVaultFromHistoryOrMaterials();
        const scoped = activeSrc === 'all' ? seededVault : seededVault.filter(v => window.classifyWeakWordSources(v).includes(activeSrc));
        const unmastered = scoped.filter(v => !v.mastered);
        const rawWords = (unmastered.length > 0 ? unmastered : scoped).map(v => v.word);
        if (rawWords.length === 0) {
            if (typeof showToast === 'function') showToast('Add at least 1 weak word to this tab (or finish a test) before starting a Weak Words Drill.');
            return;
        }

        const hideCommon = window.__weakDrillHideCommonWords !== false;
        const drillPlan = buildMasteryDrillPassage(rawWords, { excludeCommonWords: hideCommon, minSentences: 6 });
        const words = drillPlan.focusWords;
        const passage = drillPlan.passage;

        if (typeof window.captureOriginTabForModal === 'function') window.captureOriginTabForModal('weak-vault');
        else window.lastOriginTabBeforeTest = portalState.activeTab || 'weak-vault';
        if (typeof window.resetViewerAndExamScrollPositions === 'function') window.resetViewerAndExamScrollPositions();
        window.isCountUpTimerMode = true;
        window.currentActiveExamRuleTitle = 'Weak Outlines Mastery Drill';
        window.currentActivePassageTitle = `Weak Words Drill (${words.slice(0, 5).join(', ')})`;
        portalState.currentExamName = 'Weak Outlines Vault — Custom Mastery Drill';
        portalState.currentReferenceText = passage;
        window.fullMasterPassageText = passage;
        window.__originalModalRefPlainText = passage;
        portalState.testDurationMinutes = 0;
        portalState.testBackspaces = 0;
        portalState.testStartTime = Date.now();
        portalState.isTestPaused = false;
        portalState.isTypingTimerStarted = false;
        window.currentExamRules = {
            examDisplayName: 'Weak Outlines Mastery Drill',
            timeLimit: 0,
            wordCountRule: '1word',
            backspaceMode: 'on',
            highlightMode: 'on',
            autoScrollMode: 'on'
        };

        const titleEl = document.getElementById('test-modal-title');
        if (titleEl) titleEl.textContent = portalState.currentExamName;
        configureActiveTestModalChrome('learning_exercise');

        const escDrill = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const focusSetLower = new Set(words.map(w => String(w || '').toLowerCase()));
        const highlightedPassageHtml = passage
            .split(/(\b[A-Za-z0-9'-]+\b)/)
            .map(tok => (focusSetLower.has(tok.toLowerCase()) ? `<span class="rp-drill-focus-word">${escDrill(tok)}</span>` : escDrill(tok)))
            .join('');

        const initDrillFont = parseInt(portalState.currentPassageFontSize, 10) || 17;
        const sharedDrillFontFamily = "'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, Roboto, sans-serif";
        portalState.currentTestFontSize = initDrillFont;
        portalState.currentMasterFontSize = initDrillFont;
        portalState.currentUserFontSize = initDrillFont;

        const mainBody = document.getElementById('test-main-body-container');
        if (mainBody) {
            mainBody.innerHTML = `
                <div class="rp-typing-equal-split rp-drill-compact-split">
                    <div id="test-reference-display">
                        <div class="rp-typing-pane-head" style="background: rgba(225,29,72,0.08); border-bottom: 1px solid rgba(225,29,72,0.22); padding: 6px 10px; border-radius: 8px; font-size: 12px; font-weight: 700; color: var(--secondary); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; flex-shrink: 0;">
                            <span style="min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"><i class="fas fa-bolt" style="color: #e11d48; margin-right: 4px;"></i> Focus: <strong style="color: var(--primary);">${escDrill(words.slice(0, 8).join(', '))}</strong></span>
                            <div style="display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap;">
                                <span class="mono-num" style="font-size: 11px; color: var(--text-muted);">${words.length} target word${words.length === 1 ? '' : 's'}</span>
                                <button type="button" class="btn btn-sm btn-secondary" onclick="window.toggleWeakDrillCommonWords()" style="padding: 2px 8px; font-size: 10.5px; font-weight: 700;" title="Toggle excluding common words like 'the', 'and', 'of'">
                                    <i class="fa-solid fa-filter"></i> ${hideCommon ? 'Common Words Hidden' : 'Showing All Words'}
                                </button>
                                <div class="rp-pane-font-ctrl" title="Adjust Master Passage Font Size Only">
                                    <span class="rp-pane-font-label">Master</span>
                                    <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(-2)" aria-label="Decrease master passage text size">A-</button>
                                    <span id="test-master-font-size-badge" class="rp-pane-font-badge mono-num">${initDrillFont}px</span>
                                    <button type="button" class="rp-pane-font-btn" onclick="adjustMasterPassageFontSize(2)" aria-label="Increase master passage text size">A+</button>
                                    <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustMasterPassageFontSize(0)" title="Reset Master passage text size" aria-label="Reset master passage text size">↺</button>
                                </div>
                            </div>
                        </div>
                        <div id="test-material-passage-text" style="flex: 1 1 0%; min-height: 0; overflow-y: auto; overscroll-behavior: contain; background: var(--surface); padding: 12px 16px; border-radius: 10px; font-family: ${sharedDrillFontFamily}; font-size: ${initDrillFont}px; line-height: 1.65; user-select: none; white-space: pre-wrap;">${highlightedPassageHtml}</div>
                    </div>
                    <div class="rp-typing-input-pane">
                        <div class="rp-typing-pane-head" style="display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11.5px; color: var(--text-muted); font-weight: 700; flex-shrink: 0; padding: 0 2px; flex-wrap: wrap;">
                            <span><i class="fa-solid fa-keyboard" style="color: var(--primary);"></i> Your Typing Area</span>
                            <div style="display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap;">
                                <span class="rp-typing-start-hint" style="font-size: 11px;">Timer starts on first keystroke</span>
                                <div class="rp-pane-font-ctrl" title="Adjust Your Typing Text Size Only">
                                    <span class="rp-pane-font-label">Your Text</span>
                                    <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(-2)" aria-label="Decrease your typing text size">A-</button>
                                    <span id="test-user-font-size-badge" class="rp-pane-font-badge mono-num">${initDrillFont}px</span>
                                    <button type="button" class="rp-pane-font-btn" onclick="adjustUserInputFontSize(2)" aria-label="Increase your typing text size">A+</button>
                                    <button type="button" class="rp-pane-font-btn rp-pane-font-reset" onclick="adjustUserInputFontSize(0)" title="Reset your typing text size" aria-label="Reset your typing text size">↺</button>
                                </div>
                            </div>
                        </div>
                        <textarea id="test-user-input" class="form-control" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" style="flex: 1; font-family: ${sharedDrillFontFamily}; font-size: ${initDrillFont}px; line-height: 1.65; padding: 12px 14px;" placeholder="Start typing the mastery drill here..." oninput="handleTypingInputProgress()" onkeydown="handleTestKeyDown(event)"></textarea>
                    </div>
                </div>
            `;
        }
        const activeModal = document.getElementById('active-test-modal');
        if (activeModal) {
            activeModal.classList.remove('hidden');
            activeModal.style.display = 'flex';
            if (typeof window.enterImmersiveFullscreenLock === 'function') {
                window.enterImmersiveFullscreenLock('active-test-modal');
            }
        }
        updateLiveTypingStatusBar('Ready');
        startTestTimer(0);
        const inputBox = document.getElementById('test-user-input');
        if (inputBox) setTimeout(() => inputBox.focus(), 60);
    };

export const STUDY_PLANNER_STORAGE_KEY = 'rp_skill_weekly_study_planner_v1';

export const STUDY_PLAN_TEMPLATES = {};

export function getStudyPlannerState() {
        try {
            const scopedKey = getScopedUserKey(STUDY_PLANNER_STORAGE_KEY);
            if (!scopedKey) {
                return {
                    track: 'custom',
                    presetLoaded: false,
                    selectedDayIdx: new Date().getDay(),
                    customTasksByDay: {},
                    completedMap: {}
                };
            }
            const raw = localStorage.getItem(scopedKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    if (!parsed.customTasksByDay || typeof parsed.customTasksByDay !== 'object') parsed.customTasksByDay = {};
                    if (!parsed.completedMap || typeof parsed.completedMap !== 'object') parsed.completedMap = {};
                    return parsed;
                }
            }
        } catch (e) {}
        return {
            track: 'custom',
            presetLoaded: false,
            selectedDayIdx: new Date().getDay(),
            customTasksByDay: {},
            completedMap: {}
        };
    }

export function saveStudyPlannerState(st) {
        const stamped = { ...(st || {}), updatedAt: Date.now() };
        try {
            const scopedKey = getScopedUserKey(STUDY_PLANNER_STORAGE_KEY);
            if (!scopedKey) return;
            localStorage.setItem(scopedKey, JSON.stringify(stamped));
        } catch (e) {}
        if (portalState.currentUser && portalState.currentUser.userId && portalState.currentUser.userId !== 'GUEST') {
            apiCall('saveWeeklyStudyPlanner', {
                userId: portalState.currentUser.userId,
                planner: stamped
            }, true);
        }
        if (typeof syncUserCloudStateToBackend === 'function') {
            syncUserCloudStateToBackend({ weeklyStudyPlanner: stamped }, true);
        }
    }

window.addCustomStudyPlannerTask = function() {
        const inp = document.getElementById('study-planner-new-task-input');
        const viewSel = document.getElementById('study-planner-new-task-view');
        const title = inp ? inp.value.trim() : '';
        if (!title) {
            if (typeof showToast === 'function') showToast('Enter a study task title first.');
            if (inp) inp.focus();
            return;
        }
        const st = getStudyPlannerState();
        const dayKey = String(st.selectedDayIdx);
        if (!Array.isArray(st.customTasksByDay[dayKey])) st.customTasksByDay[dayKey] = [];
        st.customTasksByDay[dayKey].push({
            id: 'custom_' + Date.now(),
            icon: 'fa-check-circle',
            color: '#4f46e5',
            title: title,
            actionView: viewSel ? viewSel.value : 'audio',
            isCustom: true
        });
        saveStudyPlannerState(st);
        if (inp) inp.value = '';
        window.renderWeeklyStudyPlanner();
    };

window.removeCustomStudyPlannerTask = function(dayIdx, taskId) {
        const st = getStudyPlannerState();
        const dayKey = String(dayIdx);
        if (Array.isArray(st.customTasksByDay[dayKey])) {
            st.customTasksByDay[dayKey] = st.customTasksByDay[dayKey].filter(t => t.id !== taskId);
            saveStudyPlannerState(st);
            window.renderWeeklyStudyPlanner();
        }
    };

window.selectWeeklyStudyPlannerDay = function(dayIdx) {
        const st = getStudyPlannerState();
        st.selectedDayIdx = Number(dayIdx);
        saveStudyPlannerState(st);
        window.renderWeeklyStudyPlanner();
    };

window.toggleWeeklyStudyPlannerTask = function(dayIdx, taskId) {
        const st = getStudyPlannerState();
        const key = `${st.track}_d${dayIdx}_${taskId}`;
        st.completedMap[key] = !st.completedMap[key];
        saveStudyPlannerState(st);
        window.renderWeeklyStudyPlanner();
    };

let _pendingClearWeekConfirm = false;

window.confirmClearWeeklyStudyPlanner = function() {
        const st = getStudyPlannerState();
        st.completedMap = {};
        st.presetLoaded = false;
        st.customTasksByDay = {};
        st.selectedDayIdx = new Date().getDay();
        _pendingClearWeekConfirm = false;
        saveStudyPlannerState(st);
        window.renderWeeklyStudyPlanner();
        if (typeof showToast === 'function') showToast('Weekly study planner cleared.');
    };

window.cancelClearWeeklyStudyPlanner = function() {
        _pendingClearWeekConfirm = false;
        window.renderWeeklyStudyPlanner();
    };

window.regenerateWeeklyStudyPlanner = function(resetChecks) {
        const st = getStudyPlannerState();
        if (resetChecks) {
            const hasTasks = Object.values(st.customTasksByDay || {}).some(arr => Array.isArray(arr) && arr.length > 0);
            const hasCompleted = Object.values(st.completedMap || {}).some(Boolean);
            if (!hasTasks && !hasCompleted) {
                if (typeof showToast === 'function') showToast('Study planner is already empty.');
                return;
            }
            _pendingClearWeekConfirm = true;
            window.renderWeeklyStudyPlanner();
            return;
        }
        _pendingClearWeekConfirm = false;
        st.selectedDayIdx = new Date().getDay();
        saveStudyPlannerState(st);
        window.renderWeeklyStudyPlanner();
        if (typeof showToast === 'function') showToast('Jumped to today in 7-Day Study Planner.');
    };

window.renderWeeklyStudyPlanner = function() {
        const daysBar = document.getElementById('weekly-study-planner-days-bar');
        const listEl = document.getElementById('weekly-study-planner-checklist');
        const badgeEl = document.getElementById('study-planner-benchmark-badge');
        const summaryEl = document.getElementById('weekly-study-planner-active-summary');
        if (!daysBar || !listEl) return;

        const st = getStudyPlannerState();
        const customTotal = Object.values(st.customTasksByDay || {}).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
        const hasAnyPlan = customTotal > 0;
        if (badgeEl) {
            badgeEl.textContent = customTotal > 0 ? `Custom Plan (${customTotal} Task${customTotal === 1 ? '' : 's'})` : 'Custom Plan';
        }

        const getTasksForDay = (idx) => {
            return Array.isArray(st.customTasksByDay && st.customTasksByDay[String(idx)]) ? st.customTasksByDay[String(idx)] : [];
        };

        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const todayIdx = todayStart.getDay();

        // Build rolling 7 days starting from Today so dates and weekdays are always 100% accurate
        const rollingDays = Array.from({ length: 7 }, (_, offset) => {
            const dt = new Date(todayStart.getTime() + offset * 86400000);
            return {
                offset,
                dayIdx: dt.getDay(),
                weekday: dayNames[dt.getDay()],
                dateNum: String(dt.getDate()).padStart(2, '0'),
                monthStr: monthShort[dt.getMonth()],
                fullLabel: `${dayNames[dt.getDay()]}, ${String(dt.getDate()).padStart(2, '0')} ${monthShort[dt.getMonth()]}`,
                isToday: offset === 0
            };
        });

        // Default to Today whenever selectedDayIdx is missing or out of bounds
        if (typeof st.selectedDayIdx !== 'number' || st.selectedDayIdx < 0 || st.selectedDayIdx > 6) {
            st.selectedDayIdx = todayIdx;
        }
        const selectedDayMeta = rollingDays.find(r => r.dayIdx === st.selectedDayIdx) || rollingDays[0];
        const safeEsc = (val) => (typeof window.escapeHtml === 'function' ? window.escapeHtml(String(val ?? '')) : String(val ?? ''));

        let weeklyTotalTasks = 0;
        let weeklyDoneTasks = 0;
        rollingDays.forEach((dObj) => {
            const dTasks = getTasksForDay(dObj.dayIdx);
            weeklyTotalTasks += dTasks.length;
            weeklyDoneTasks += dTasks.filter(t => st.completedMap[`${st.track}_d${dObj.dayIdx}_${t.id}`]).length;
        });
        const weeklyPct = weeklyTotalTasks > 0 ? Math.round((weeklyDoneTasks / weeklyTotalTasks) * 100) : 0;

        if (summaryEl) {
            if (_pendingClearWeekConfirm) {
                summaryEl.style.display = 'flex';
                summaryEl.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 14px; border-radius:10px; background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.34); font-size:12px;';
                summaryEl.innerHTML = `
                    <div style="display:flex; align-items:center; gap:8px; color:var(--danger); font-weight:700;">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <span>Clear all tasks and completed checkmarks for this week?</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                        <button type="button" class="btn btn-sm" style="background:var(--danger); color:#fff; border:none; min-height:30px; padding:4px 12px; font-weight:700; font-size:11.5px;" onclick="confirmClearWeeklyStudyPlanner()">Yes, Clear Week</button>
                        <button type="button" class="btn btn-secondary btn-sm" style="min-height:30px; padding:4px 12px; font-weight:700; font-size:11.5px;" onclick="cancelClearWeeklyStudyPlanner()">Cancel</button>
                    </div>
                `;
            } else if (hasAnyPlan) {
                summaryEl.style.display = 'flex';
                summaryEl.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 14px; border-radius:10px; background:rgba(79,70,229,0.08); border:1px solid rgba(79,70,229,0.28); font-size:12px;';
                summaryEl.innerHTML = `
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <i class="fa-solid fa-circle-check" style="color:#059669; font-size:14px;"></i>
                        <strong style="color:var(--secondary);">Active 7-Day Plan:</strong>
                        <span style="color:var(--primary); font-weight:800;">Custom Study Schedule</span>
                    </div>
                    <div class="mono-num" style="display:flex; align-items:center; gap:10px; font-weight:800; color:var(--secondary);">
                        <span>${weeklyDoneTasks}/${weeklyTotalTasks} Done (${weeklyPct}%)</span>
                        <span style="color:var(--primary);">${selectedDayMeta.isToday ? 'Today · ' : ''}${safeEsc(selectedDayMeta.fullLabel)}</span>
                    </div>
                `;
            } else {
                summaryEl.style.display = 'none';
                summaryEl.innerHTML = '';
            }
        }

        const iconColorMap = { indigo: '#4f46e5', emerald: '#059669', amber: '#d97706', sky: '#0284c7', rose: '#e11d48', purple: '#7c3aed' };

        daysBar.innerHTML = rollingDays.map((dObj) => {
            const idx = dObj.dayIdx;
            const dayTasks = getTasksForDay(idx);
            const doneCount = dayTasks.filter(t => st.completedMap[`${st.track}_d${idx}_${t.id}`]).length;
            const isSelected = idx === st.selectedDayIdx;
            const isToday = dObj.isToday;
            const hasDayTasks = dayTasks.length > 0;
            const allDone = hasDayTasks && doneCount === dayTasks.length;
            const btnStyle = isSelected
                ? 'padding:8px 4px; border-radius:10px; border:1.5px solid #4f46e5; background:#4f46e5; color:#ffffff; text-align:center; cursor:pointer; box-shadow:0 4px 10px rgba(79,70,229,0.25); transition:all 0.15s ease; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:58px;'
                : `padding:8px 4px; border-radius:10px; border:1px solid ${isToday ? 'var(--primary)' : (hasDayTasks ? 'rgba(79,70,229,0.35)' : 'var(--border)')}; background:${hasDayTasks ? 'rgba(79,70,229,0.05)' : 'var(--background)'}; color:var(--secondary); text-align:center; cursor:pointer; transition:all 0.15s ease; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:58px;`;
            const countColor = isSelected ? '#e0e7ff' : (allDone ? '#059669' : '#4f46e5');
            const subDateColor = isSelected ? '#c7d2fe' : (isToday ? 'var(--primary)' : 'var(--text-muted)');
            return `
                <button type="button" onclick="selectWeeklyStudyPlannerDay(${idx})" style="${btnStyle}" title="${safeEsc(dObj.fullLabel)}">
                    <div style="font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.03em;">${dObj.weekday}${isToday ? ' ★' : ''}</div>
                    <div class="mono-num" style="font-size:10px; font-weight:700; color:${subDateColor}; margin-top:2px;">${dObj.dateNum} ${dObj.monthStr}</div>
                    ${hasDayTasks ? `<div class="mono-num" style="font-size:10px; font-weight:800; margin-top:3px; color:${countColor};">${doneCount}/${dayTasks.length}</div>` : ''}
                </button>
            `;
        }).join('');

        const activeTasks = getTasksForDay(st.selectedDayIdx);
        const addTaskBarHtml = `
            <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:4px; padding:10px; border-radius:10px; border:1px solid var(--border); background:var(--background);">
                <input type="text" id="study-planner-new-task-input" class="form-control" placeholder="Add a custom study task for ${safeEsc(selectedDayMeta.fullLabel)}..." style="width:100%; box-sizing:border-box; margin:0; padding:8px 11px; font-size:12.5px; min-height:36px;" onkeydown="if(event.key==='Enter'){event.preventDefault();addCustomStudyPlannerTask();}">
                <div style="display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
                    <select id="study-planner-new-task-view" class="form-control" style="flex:1; min-width:150px; margin:0; padding:6px 10px; font-size:12px; min-height:34px;">
                        <option value="audio">Audio Dictation</option>
                        <option value="pitman">Pitman Book</option>
                        <option value="learningtyping">Typing Studio</option>
                        <option value="typingtest">Skill Typing</option>
                        <option value="cbttest">CBT Exam</option>
                    </select>
                    <button type="button" class="btn btn-primary btn-sm" onclick="addCustomStudyPlannerTask()" style="white-space:nowrap; min-height:34px; padding:6px 14px; font-weight:700;">+ Add Task</button>
                </div>
            </div>
        `;

        if (activeTasks.length === 0) {
            listEl.innerHTML = addTaskBarHtml + `
                <div class="rp-saas-empty-state" style="padding:20px 16px;">
                    <div class="rp-empty-svg-badge" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8"/><path d="M8 11h5"/></svg></div>
                    <div class="rp-empty-title">No study tasks planned for ${safeEsc(selectedDayMeta.fullLabel)} yet</div>
                    <p class="rp-empty-desc">Use the box above to add your own study tasks for this day.</p>
                </div>
            `;
            return;
        }

        listEl.innerHTML = addTaskBarHtml + activeTasks.map(t => {
            const key = `${st.track}_d${st.selectedDayIdx}_${t.id}`;
            const checked = !!st.completedMap[key];
            const safeTitle = safeEsc(t.title);
            const safeTaskId = safeEsc(t.id);
            const safeActionView = safeEsc(t.actionView || 'audio');
            const safeIcon = /^[a-z0-9-]+$/i.test(String(t.icon || '')) ? String(t.icon) : 'fa-check-circle';
            const iconHex = iconColorMap[t.color] || (/^#[0-9a-f]{3,8}$/i.test(String(t.color || '')) ? String(t.color) : '#4f46e5');
            const rowBg = checked ? 'rgba(16,185,129,0.08)' : 'var(--background)';
            const rowBorder = checked ? 'rgba(16,185,129,0.35)' : 'var(--border)';
            return `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border-radius:10px; border:1px solid ${rowBorder}; background:${rowBg};">
                    <label style="display:flex; align-items:center; gap:10px; cursor:pointer; flex:1; min-width:0; margin:0;">
                        <input type="checkbox" ${checked ? 'checked' : ''} data-day-idx="${Number(st.selectedDayIdx)}" data-task-id="${safeTaskId}" onchange="toggleWeeklyStudyPlannerTask(Number(this.dataset.dayIdx), this.dataset.taskId)" style="width:16px; height:16px; accent-color:#4f46e5; flex-shrink:0; margin:0;">
                        <i class="fas ${safeIcon}" style="font-size:13px; color:${iconHex}; flex-shrink:0;"></i>
                        <span style="font-size:12.5px; font-weight:700; color:${checked ? 'var(--text-muted)' : 'var(--secondary)'}; text-decoration:${checked ? 'line-through' : 'none'}; line-height:1.35;">${safeTitle}</span>
                    </label>
                    <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                        <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 10px; min-height:28px; font-size:11px; font-weight:700;" data-action-view="${safeActionView}" onclick="(function(v){var map={audiodictation:'audio',learning:'learningtyping',typing:'typingtest'};var target=map[v]||v;if(typeof navigateTo==='function'){navigateTo(target,true,true);}})(this.dataset.actionView)">
                            Go <i class="fas fa-arrow-right" style="margin-left:3px;"></i>
                        </button>
                        ${t.isCustom ? `<button type="button" class="btn btn-secondary btn-sm" data-day-idx="${Number(st.selectedDayIdx)}" data-task-id="${safeTaskId}" onclick="removeCustomStudyPlannerTask(Number(this.dataset.dayIdx), this.dataset.taskId)" title="Remove task" style="padding:4px 8px; min-height:28px; font-size:11px; color:var(--danger);">✕</button>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    };

window.__audioAbLoop = { a: null, b: null, active: false };

function _loadSavedPyramidConfig() {
        try {
            const raw = localStorage.getItem('rp_pyramid_config_v1');
            if (raw) {
                const parsed = JSON.parse(raw);
                const dir = ['up', 'down', 'pyramid'].includes(parsed.direction) ? parsed.direction : 'up';
                return {
                    direction: dir,
                    targetWpm: Math.max(35, Math.min(250, parseInt(parsed.targetWpm || parsed.maxWpm, 10) || 120)),
                    maxWpm: Math.max(35, Math.min(250, parseInt(parsed.targetWpm || parsed.maxWpm, 10) || 120)),
                    stepIntervalSec: Math.max(10, Math.min(600, parseInt(parsed.stepIntervalSec, 10) || 60)),
                    stepIncrementWpm: Math.max(2, Math.min(50, parseInt(parsed.stepIncrementWpm, 10) || 10))
                };
            }
        } catch (_e) {}
        return { direction: 'up', targetWpm: 120, maxWpm: 120, stepIntervalSec: 60, stepIncrementWpm: 10 };
    }

const _initPyrCfg = _loadSavedPyramidConfig();

window.__pyramidDrillState = {
        active: false,
        direction: _initPyrCfg.direction,
        stepIndex: 0,
        elapsedPlaySec: 0,
        lastTickPerfMs: 0,
        stepIntervalSec: _initPyrCfg.stepIntervalSec,
        stepIncrementWpm: _initPyrCfg.stepIncrementWpm,
        targetWpm: _initPyrCfg.targetWpm,
        maxWpm: _initPyrCfg.maxWpm,
        baseWpm: 80,
        wpmSteps: [80, 90, 100, 110, 120],
        steps: [1.0, 1.125, 1.25, 1.375, 1.5],
        labels: ['80 WPM (1/5)', '90 WPM (2/5)', '100 WPM (3/5)', '110 WPM (4/5)', '120 WPM (5/5)']
    };

function _buildPyramidWpmLadder(startWpm, targetWpm, stepInc, direction = 'up') {
        const s = Math.max(35, Math.min(220, parseInt(startWpm, 10) || 80));
        const inc = Math.max(2, Math.min(50, parseInt(stepInc, 10) || 10));
        let target = Math.max(35, Math.min(250, parseInt(targetWpm, 10) || (direction === 'down' ? Math.max(35, s - 20) : Math.min(250, s + 30))));

        // Automatically adjust target if user picked Increase/Decrease without moving target yet
        if (direction === 'down' && target >= s) {
            target = Math.max(35, s - Math.max(inc * 2, 20));
        } else if (direction === 'up' && target <= s) {
            target = Math.min(250, s + Math.max(inc * 2, 20));
        } else if (direction === 'pyramid' && target === s) {
            target = Math.min(250, s + Math.max(inc * 2, 20));
        }

        const goingDown = direction === 'down' || (direction === 'pyramid' && target < s);
        const leg = [s];
        let cur = s;
        while (leg.length < 20) {
            if (goingDown) {
                if (cur <= target) break;
                cur = Math.max(target, cur - inc);
                if (cur < leg[leg.length - 1]) leg.push(cur);
                else break;
            } else {
                if (cur >= target) break;
                cur = Math.min(target, cur + inc);
                if (cur > leg[leg.length - 1]) leg.push(cur);
                else break;
            }
        }
        if (direction === 'pyramid' && leg.length > 1) {
            const descent = leg.slice(0, -1).reverse();
            return [...leg, ...descent];
        }
        return leg;
    }

window.updatePyramidConfigFromInputs = function() {
        const st = window.__pyramidDrillState;
        const dirEl = document.getElementById('pyramid-direction-mode');
        const maxEl = document.getElementById('pyramid-target-max-wpm');
        const intEl = document.getElementById('pyramid-interval-sec');
        const incEl = document.getElementById('pyramid-step-wpm');
        const wpmSelect = document.getElementById('audio-tab-target-wpm-select');
        const startWpm = Math.max(35, Math.min(220, parseInt(wpmSelect?.value || String(st.baseWpm || window.detectedSourceAudioBaseWpm || 80), 10) || 80));
        const inputCeiling = parseInt(maxEl?.max || '250', 10);
        const effMaxWpm = (Number.isFinite(inputCeiling) && inputCeiling >= 80 && inputCeiling <= 320) ? inputCeiling : 250;

        const direction = dirEl && ['up', 'down', 'pyramid'].includes(dirEl.value) ? dirEl.value : (st.direction || 'up');
        let targetWpm = Math.max(35, Math.min(effMaxWpm, parseInt(maxEl?.value || String(st.targetWpm || 120), 10) || 120));
        // If user switches to Decrease and target is still above startWpm, snap target below startWpm for immediate clarity
        if (dirEl && st.direction !== direction) {
            if (direction === 'down' && targetWpm >= startWpm) {
                targetWpm = Math.max(35, startWpm - 20);
                if (maxEl) maxEl.value = String(targetWpm);
            } else if (direction === 'up' && targetWpm <= startWpm) {
                targetWpm = Math.min(effMaxWpm, startWpm + 30);
                if (maxEl) maxEl.value = String(targetWpm);
            }
        }
        const stepIntervalSec = Math.max(10, Math.min(600, parseInt(intEl?.value || String(st.stepIntervalSec || 60), 10) || 60));
        const stepIncrementWpm = Math.max(2, Math.min(50, parseInt(incEl?.value || String(st.stepIncrementWpm || 10), 10) || 10));

        st.direction = direction;
        st.targetWpm = targetWpm;
        st.maxWpm = targetWpm;
        st.stepIntervalSec = stepIntervalSec;
        st.stepIncrementWpm = stepIncrementWpm;
        try {
            localStorage.setItem('rp_pyramid_config_v1', JSON.stringify({ direction, targetWpm, maxWpm: targetWpm, stepIntervalSec, stepIncrementWpm }));
        } catch (_e) {}
        if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
            window.syncUserCloudStateToBackend({}, false);
        }

        const ladder = _buildPyramidWpmLadder(st.active ? st.baseWpm : startWpm, targetWpm, stepIncrementWpm, direction);
        if (st.active) {
            st.wpmSteps = ladder;
            st.steps = ladder.map(w => Number((w / (st.baseWpm || startWpm)).toFixed(4)));
            st.labels = ladder.map((w, idx) => `${w} WPM (${idx + 1}/${ladder.length})`);
            st.stepIndex = Math.min(st.stepIndex, ladder.length - 1);
        }
        const signStr = direction === 'down' ? `-${stepIncrementWpm}` : (direction === 'pyramid' ? `±${stepIncrementWpm}` : `+${stepIncrementWpm}`);
        const previewEl = document.getElementById('pyramid-ladder-preview-text');
        if (previewEl) {
            previewEl.textContent = `${ladder.join(' → ')} WPM (${signStr} every ${stepIntervalSec}s)`;
        }
    };

export function getActiveDictationAudioElement() {
        return document.getElementById('stenoshala-dictation-audio')
            || document.getElementById('dictation-audio')
            || document.querySelector('#active-test-modal audio')
            || document.querySelector('#view-audio audio')
            || document.querySelector('#view-audiodictation audio');
    }

window.rewindAudioDictationByPedal = function(seconds) {
        if (window.activeScheduledLiveTestObj) {
            if (typeof showToast === 'function') showToast('🚫 Rewind is disabled during Live Exam.', 'warning');
            return;
        }
        const delta = Math.max(1, Number(seconds) || 3);
        const audio = getActiveDictationAudioElement();
        if (audio && isFinite(audio.currentTime) && audio.readyState >= 1) {
            const minStart = Number(audio.dataset.clipStartSec || 0) || 0;
            try {
                audio.currentTime = Math.max(minStart, audio.currentTime - delta);
                if (typeof window.updateDictationClipDurationDisplay === 'function') {
                    window.updateDictationClipDurationDisplay(audio);
                }
                if (typeof showToast === 'function') showToast(`Foot Pedal: Rewound ${delta} seconds`, 'info');
            } catch (_rwErr) {}
            return;
        }
        const ytIframe = document.getElementById('stenoshala-youtube-audio');
        if (ytIframe && typeof window.sendYouTubeAudioCommand === 'function') {
            const vp = window.__rpDictationVirtualProgress || {};
            const tr = Array.isArray(window.activeDictationTrackQueue)
                ? window.activeDictationTrackQueue[Number(window.activeDictationTrackIndex || 0)]
                : null;
            const minStart = (tr && tr.startSec > 0) ? Number(tr.startSec) : 0;
            const curAbs = isFinite(vp.ytCurrentSec) && vp.ytCurrentSec > 0
                ? Number(vp.ytCurrentSec)
                : (minStart + Math.max(0, Number(vp.elapsedSec || 0)));
            const targetAbs = Math.max(minStart, curAbs - delta);
            vp.elapsedSec = Math.max(0, targetAbs - minStart);
            vp.ytCurrentSec = targetAbs;
            try { window.sendYouTubeAudioCommand('seekTo', [targetAbs, true]); } catch (_ytRwErr) {}
            if (typeof window.updateDictationClipDurationDisplay === 'function') {
                window.updateDictationClipDurationDisplay();
            }
            if (typeof showToast === 'function') showToast(`Foot Pedal: Rewound ${delta} seconds`, 'info');
        }
    };

window.togglePyramidSpeedRampMode = function() {
        const st = window.__pyramidDrillState;
        if (typeof window.updatePyramidConfigFromInputs === 'function') {
            window.updatePyramidConfigFromInputs();
        }
        st.active = !st.active;
        st.stepIndex = 0;
        st.elapsedPlaySec = 0;
        st.lastTickPerfMs = 0;
        const lbl = document.getElementById('pyramid-drill-status-label');
        const btn = document.getElementById('pyramid-drill-toggle-btn');
        const audio = getActiveDictationAudioElement();
        const wpmSelect = document.getElementById('audio-tab-target-wpm-select');
        const maxEl = document.getElementById('pyramid-target-max-wpm');
        const inputCeiling = parseInt(maxEl?.max || '250', 10);
        const effMaxWpm = (Number.isFinite(inputCeiling) && inputCeiling >= 80 && inputCeiling <= 320) ? inputCeiling : 250;
        const startWpm = Math.max(35, Math.min(220, parseInt(wpmSelect?.value || String(window.detectedSourceAudioBaseWpm || 80), 10) || 80));

        if (st.active) {
            st.baseWpm = startWpm;
            const direction = st.direction || 'up';
            const targetWpm = Math.max(35, Math.min(effMaxWpm, Number(st.targetWpm || st.maxWpm || (direction === 'down' ? startWpm - 20 : startWpm + 30))));
            const stepInc = Math.max(2, Math.min(50, Number(st.stepIncrementWpm || 10)));
            const intervalSec = Math.max(10, Math.min(600, Number(st.stepIntervalSec || 60)));
            st.targetWpm = targetWpm;
            st.maxWpm = targetWpm;
            st.stepIncrementWpm = stepInc;
            st.stepIntervalSec = intervalSec;
            st.wpmSteps = _buildPyramidWpmLadder(startWpm, targetWpm, stepInc, direction);
            st.steps = st.wpmSteps.map(w => Number((w / startWpm).toFixed(4)));
            st.labels = st.wpmSteps.map((w, idx) => `${w} WPM (${idx + 1}/${st.wpmSteps.length})`);

            const signStr = direction === 'down' ? `-${stepInc}` : (direction === 'pyramid' ? `±${stepInc}` : `+${stepInc}`);
            const previewEl = document.getElementById('pyramid-ladder-preview-text');
            if (previewEl) {
                previewEl.textContent = `${st.wpmSteps.join(' → ')} WPM (${signStr} every ${intervalSec}s)`;
            }
            if (typeof window.setSyncedTargetWpmPace === 'function') {
                window.setSyncedTargetWpmPace(st.wpmSteps[0]);
            } else if (audio) {
                audio.playbackRate = st.steps[0];
            }
            const firstDelta = st.wpmSteps.length > 1 ? (st.wpmSteps[1] - st.wpmSteps[0]) : 0;
            const firstDeltaStr = firstDelta >= 0 ? `+${firstDelta}` : `${firstDelta}`;
            if (lbl) lbl.textContent = `${st.wpmSteps[0]} WPM (1/${st.wpmSteps.length} · ${firstDeltaStr} in ${intervalSec}s)`;
            if (btn) {
                btn.classList.remove('btn-secondary');
                btn.classList.add('btn-primary');
            }
            if (typeof showToast === 'function') {
                showToast(`Pyramid Speed-Ramp ON: ${st.wpmSteps.join(' → ')} WPM (${signStr} WPM every ${intervalSec}s)!`, 'success');
            }
        } else {
            if (typeof window.setSyncedTargetWpmPace === 'function') {
                window.setSyncedTargetWpmPace(st.baseWpm || 80);
            } else if (audio) {
                audio.playbackRate = 1.0;
            }
            if (lbl) lbl.textContent = 'OFF';
            if (btn) {
                btn.classList.remove('btn-primary');
                btn.classList.add('btn-secondary');
            }
            if (typeof showToast === 'function') showToast('Pyramid Speed-Ramp OFF — Speed Restored To Base Pace.', 'info');
        }
    };

export let __speechRec = null;

export let __speechRecActive = false;

window.loadSamplePassageIntoVoiceReadback = function() {
        const masterBox = document.getElementById('voice-readback-master-text');
        if (!masterBox) return;
        let passage = window.fullMasterPassageText || portalState.currentReferenceText || window.currentAudioOriginalText || '';
        if (!passage && Array.isArray(window.materialsData)) {
            const found = window.materialsData.find(m => m.ContentOrUrl && !String(m.ContentOrUrl).startsWith('http'));
            if (found) passage = found.ContentOrUrl;
        }
        if (!passage) {
            if (typeof showToast === 'function') showToast('No uploaded reference passage found yet. Open a dictation/typing passage or paste your own text.');
            return;
        }
        masterBox.value = String(passage).trim();
        if (typeof showToast === 'function') showToast('Loaded reference passage for Voice Read-Back Self-Check!');
    };

window.closeVoiceReadbackSelfCheckModal = function() {
        if (__speechRec && __speechRecActive) {
            try { __speechRec.stop(); } catch (e) {}
            __speechRecActive = false;
        }
        const modal = document.getElementById('voice-readback-selfcheck-modal');
        if (modal) {
            modal.classList.add('hidden');
            modal.style.display = 'none';
        }
    };

window.toggleVoiceReadbackRecognition = function() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        const statusPill = document.getElementById('voice-readback-status-pill');
        const btnLabel = document.getElementById('voice-readback-mic-label');
        const spokenBox = document.getElementById('voice-readback-spoken-text');

        if (!SpeechRecognition) {
            if (statusPill) statusPill.textContent = '⚠️ Web Speech API not supported in this browser — type or paste your read-back directly.';
            if (spokenBox) spokenBox.focus();
            return;
        }
        if (__speechRecActive && __speechRec) {
            try { __speechRec.stop(); } catch (e) {}
            __speechRecActive = false;
            if (btnLabel) btnLabel.textContent = 'Start Speaking Read-Back';
            if (statusPill) statusPill.textContent = '⏸️ Microphone Paused';
            return;
        }
        try {
            __speechRec = new SpeechRecognition();
            __speechRec.lang = 'en-IN';
            __speechRec.continuous = true;
            __speechRec.interimResults = true;
            const baseText = spokenBox ? spokenBox.value.trim() : '';

            __speechRec.onresult = (event) => {
                let transcript = '';
                for (let i = 0; i < event.results.length; i++) {
                    transcript += event.results[i][0].transcript + ' ';
                }
                if (spokenBox) spokenBox.value = (baseText ? baseText + ' ' : '') + transcript.trim();
            };
            __speechRec.onend = () => {
                __speechRecActive = false;
                if (btnLabel) btnLabel.textContent = 'Start Speaking Read-Back';
            };
            __speechRec.start();
            __speechRecActive = true;
            if (btnLabel) btnLabel.textContent = 'Stop Microphone';
            if (statusPill) statusPill.textContent = '🔴 Listening live to your shorthand read-back...';
        } catch (err) {
            if (statusPill) statusPill.textContent = '⚠️ Could not start microphone. Check browser mic permissions.';
        }
    };

window.evaluateVoiceReadbackAgainstMaster = function() {
        const master = String(document.getElementById('voice-readback-master-text')?.value || '').trim();
        const spoken = String(document.getElementById('voice-readback-spoken-text')?.value || '').trim();
        const diffBox = document.getElementById('voice-readback-diff-result');
        if (!diffBox) return;
        diffBox.classList.remove('hidden');
        diffBox.style.display = 'block';
        if (!master || !spoken) {
            diffBox.innerHTML = `<p style="margin:0; font-size:12.5px; color:#e11d48; font-weight:800;"><i class="fas fa-exclamation-circle"></i> Please provide both the Master Reference Passage (or click "Load Latest Passage") and your Spoken Read-Back Transcript.</p>`;
            return;
        }
        const mWords = master.split(/\s+/);
        const sWords = spoken.split(/\s+/);
        let matched = 0;
        const normalizeVoiceWord = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');
        const sSet = new Set(sWords.map(normalizeVoiceWord).filter(Boolean));
        const wordTokensHtml = mWords.map(w => {
            const norm = normalizeVoiceWord(w);
            const safeW = escapeHtml(w);
            if (norm && sSet.has(norm)) {
                matched++;
                return `<span style="color: #059669; font-weight: 700;">${safeW}</span>`;
            }
            return `<span style="background: rgba(225,29,72,0.14); color: #e11d48; padding: 1px 5px; border-radius: 5px; font-weight: 800;" title="Missed or misread in spoken read-back">${safeW}</span>`;
        }).join(' ');
        const accuracy = ((matched / Math.max(1, mWords.length)) * 100).toFixed(1);
        diffBox.innerHTML = `
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--border);">
                <span style="font-size: 12px; font-weight: 900; text-transform: uppercase; color: var(--primary);"><i class="fas fa-poll-h"></i> Shorthand Read-Back Verification Result</span>
                <div style="display: flex; align-items: center; gap: 12px; font-size: 12.5px; font-weight: 800;">
                    <span style="color: #059669;">Read-Back Accuracy: ${accuracy}%</span>
                    <span style="color: var(--secondary);">Matched: ${matched} / ${mWords.length} Words</span>
                </div>
            </div>
            <div style="font-size: 13px; line-height: 1.75; max-height: 180px; overflow-y: auto;">${wordTokensHtml}</div>
        `;
    };

window.__ghostRaceState = {
        active: false,
        opponentName: '',
        opponentWpm: 45,
        testTitle: '',
        startTime: 0,
        totalWords: 200
    };

window.startBatchmateGhostRace = function(opponentName, opponentWpm, testTitle) {
        const wpm = Math.max(20, Number(opponentWpm) || 45);
        const name = opponentName || 'Batch Topper';
        window.__ghostRaceState = {
            active: true,
            opponentName: name,
            opponentWpm: wpm,
            testTitle: testTitle || 'Skill Challenge',
            startTime: Date.now(),
            totalWords: 250
        };

        const modal = document.getElementById('active-test-modal');
        const isTestModalOpen = Boolean(modal && modal.style.display === 'flex' && !modal.classList.contains('hidden'));
        if (!isTestModalOpen && typeof window.navigateTo === 'function') {
            window.navigateTo('typingtest');
        }
        const banner = document.getElementById('ghost-race-live-banner');
        const oppLabel = document.getElementById('ghost-race-opponent-label');
        const oppWpmEl = document.getElementById('ghost-race-opp-wpm');
        if (banner) banner.classList.remove('hidden');
        if (oppLabel) oppLabel.textContent = `You vs. ${name} (${wpm} WPM Pace)`;
        if (oppWpmEl) oppWpmEl.textContent = String(wpm);
        if (typeof showToast === 'function') showToast(`Head-to-Head Ghost Race armed against ${name} (${wpm} WPM)! Pick any passage to begin.`, 'success');
    };

window.__tickBatchmateGhostRace = function() {
        const st = window.__ghostRaceState;
        if (!st || !st.active) return;
        const inputEl = document.getElementById('test-user-input');
        const refEl = document.getElementById('test-material-passage-text') || document.getElementById('test-reference-text');
        const typedWords = String(inputEl?.value || '').trim().split(/\s+/).filter(Boolean).length;
        const totalWords = Math.max(50, String(refEl?.textContent || '').trim().split(/\s+/).filter(Boolean).length || 200);
        const elapsedMin = Math.max(0.05, (Date.now() - st.startTime) / 60000);
        const yourWpm = Math.round(typedWords / elapsedMin);
        const oppWords = Math.min(totalWords, Math.round(st.opponentWpm * elapsedMin));

        const yourPct = Math.min(100, Math.round((typedWords / totalWords) * 100));
        const oppPct = Math.min(100, Math.round((oppWords / totalWords) * 100));

        const yourWpmEl = document.getElementById('ghost-race-your-wpm');
        const yourBar = document.getElementById('ghost-race-your-bar');
        const oppBar = document.getElementById('ghost-race-opp-bar');
        const leadBadge = document.getElementById('ghost-race-lead-badge');

        if (yourWpmEl) yourWpmEl.textContent = String(yourWpm);
        if (yourBar) yourBar.style.width = `${yourPct}%`;
        if (oppBar) oppBar.style.width = `${oppPct}%`;
        if (leadBadge) {
            const diff = typedWords - oppWords;
            leadBadge.textContent = diff >= 0 ? `Leading by +${diff} words` : `Trailing by ${diff} words`;
            leadBadge.className = `px-2 py-0.5 rounded text-[10px] font-bold ${diff >= 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`;
        }
    };

export const CBT_BOOKMARKS_STORAGE_KEY = 'rp_skill_cbt_saved_mcqs_v1';

export const CBT_MISTAKES_STORAGE_KEY = 'rp_skill_cbt_mistake_bank_v1';
