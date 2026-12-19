// @ts-nocheck
/**
 * Centralized Lifecycle Hook Registrations.
 *
 * Permanently replaces all 22 legacy multi-script monkey-patch chains
 * (`const orig = window.foo; window.foo = function(...) { orig(...); ... }`)
 * with clean, transparent `portalHooks.on(...)` subscriptions.
 */

import { portalHooks } from '../core/hooks.ts';
import { portalState } from '../core/state.ts';
import {
  computeTypedSpanLineSkipStreak,
  parseDurationMinutesFromLabel,
} from '../utils/portalStats.ts';
import {
  syncAuthHeaderAndMenuVisibility,
  isUserAuthenticated,
  switchAuthTab,
} from './authAndNavigation.js';
import {
  purgeFakeInjectedRules,
} from './videoAndTutor.js';
import {
  renderTypingStep2RuleCards,
} from './typingAndEvaluation.js';
import {
  makeCommandDeckShowAllData,
} from './dashboardAndProfile.js';
import {
  renderDashboardBatchMonitoringHub,
} from './adminPanel.js';
import {
  apiCall,
  mountServerPaginationToolbar,
} from './apiAndCore.js';
import {
  injectSideBySideShorthandAnnotationStudio,
} from './mediaAndDictation.js';
import {
  removeUselessPreTranscribeToolbars,
  updateCbtRevisionCountsUI,
} from './cbtArena.js';
import {
  isStrictAudioDictationReport,
} from '../utils/evaluationEngine.ts';

let _hooksRegistered = false;

export function registerPortalHooks() {
  if (_hooksRegistered) return;
  _hooksRegistered = true;
  if (typeof window !== 'undefined' && typeof window.apiCall !== 'function') {
    window.apiCall = apiCall;
  }

  // 1. Auth & Header / Navigation Visibility Sync
  portalHooks.on('afterAuthViewRender', () => {
    if (typeof syncAuthHeaderAndMenuVisibility === 'function') syncAuthHeaderAndMenuVisibility();
  });
  portalHooks.on('afterAuthenticatedSetup', () => {
    if (typeof syncAuthHeaderAndMenuVisibility === 'function') syncAuthHeaderAndMenuVisibility();
    setTimeout(() => {
      if (typeof makeCommandDeckShowAllData === 'function') makeCommandDeckShowAllData();
      if (typeof window.hydrateStudentEnhancementPrefsFromCloud === 'function') {
        window.hydrateStudentEnhancementPrefsFromCloud();
      }
    }, 120);
  });
  portalHooks.on('afterNavMenuToggle', () => {
    if (typeof syncAuthHeaderAndMenuVisibility === 'function') syncAuthHeaderAndMenuVisibility();
  });

  // 2. Unified Navigation Guard & Post-Navigation Refresh Pipeline
  portalHooks.on('beforeNavigate', (ctx) => {
    if (!isUserAuthenticated()) {
      syncAuthHeaderAndMenuVisibility();
      if (typeof switchAuthTab === 'function') switchAuthTab('login');
      ctx.blocked = true;
      return;
    }
    if (ctx.tabName !== 'learningtyping' && typeof window.openLearningStudioSetupScreen === 'function') {
      window.openLearningStudioSetupScreen();
    }
    if (typeof purgeFakeInjectedRules === 'function') purgeFakeInjectedRules();
    if (typeof removeUselessPreTranscribeToolbars === 'function') removeUselessPreTranscribeToolbars();
  });

  portalHooks.on('afterNavigate', (rawTab) => {
    let tabName = rawTab;
    if (tabName === 'official-contacts') tabName = 'feedback';

    ['view-weak-vault', 'view-batchhub', 'view-cbt-revision'].forEach((secId) => {
      const sec = document.getElementById(secId);
      if (sec) {
        const isTarget = secId === `view-${tabName}`;
        sec.style.display = isTarget ? 'block' : 'none';
        sec.classList.toggle('active', isTarget);
      }
    });

    setTimeout(() => {
      if (tabName === 'dashboard') {
        if (typeof makeCommandDeckShowAllData === 'function') makeCommandDeckShowAllData();
        if (typeof window.renderDashboardPinnedDirectivesOnly === 'function') window.renderDashboardPinnedDirectivesOnly();
      } else if (tabName === 'planner-goals') {
        if (typeof window.refreshPlannerAndGoalsTab === 'function') window.refreshPlannerAndGoalsTab();
      } else if (tabName === 'words') {
        if (typeof window.switchWordsSubtab === 'function') window.switchWordsSubtab('dictionary');
        if (typeof window.loadAndRenderOutlineRequestsTracker === 'function') {
          window.loadAndRenderOutlineRequestsTracker(false, false);
        }
      } else if (tabName === 'weak-vault') {
        if (typeof window.renderDashboardWeakOutlinesVault === 'function') window.renderDashboardWeakOutlinesVault();
      } else if (tabName === 'batchhub') {
        const bCard = document.getElementById('dashboard-batch-monitoring-card');
        if (bCard) bCard.style.display = 'block';
        if (typeof renderDashboardBatchMonitoringHub === 'function') renderDashboardBatchMonitoringHub();
        if (typeof window.renderBatchShorthandDoubtWall === 'function') window.renderBatchShorthandDoubtWall();
        if (typeof window.renderBatchPollsWidget === 'function') window.renderBatchPollsWidget();
        if (typeof window.loadShorthandPadsFromServer === 'function') window.loadShorthandPadsFromServer('batchhub', false);
      } else if (tabName === 'cbt-revision') {
        if (typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
      } else if (tabName === 'batch-leaderboard') {
        if (typeof window.renderBatchLeaderboardTab === 'function') window.renderBatchLeaderboardTab(false);
      } else if (tabName === 'attendance-matrix') {
        if (typeof window.renderStudentAttendanceMatrixView === 'function') window.renderStudentAttendanceMatrixView();
      }

      const activeView =
        document.getElementById(`view-${rawTab}`) || document.querySelector('.app-view.active');
      if (typeof window.initRpScrollRevealAnimations === 'function') {
        window.initRpScrollRevealAnimations(activeView);
      }
      if (typeof window.initExpandableSearchControls === 'function') {
        window.initExpandableSearchControls(activeView);
      }
    }, 35);
  });

  // 3. Admin Subtab Post-Switch Hooks
  portalHooks.on('afterAdminTabSwitch', (subTab) => {
    const evalPane = document.getElementById('admin-sub-evaluation');
    if (evalPane && evalPane.classList.contains('rp-eval-fullscreen-active')) {
      evalPane.classList.remove('rp-eval-fullscreen-active');
    }
    if (subTab === 'banner' && typeof window.resetBannerPromoCardSelection === 'function') {
      window.resetBannerPromoCardSelection();
    } else if (subTab === 'attendance-matrix' && typeof window.renderAdminMonthlyAttendanceMatrix === 'function') {
      setTimeout(() => window.renderAdminMonthlyAttendanceMatrix(), 30);
    } else if (subTab === 'outline-replies' && typeof window.renderAdminOutlineRepliesDesk === 'function') {
      setTimeout(() => window.renderAdminOutlineRepliesDesk(true), 30);
    } else if (subTab === 'users') {
      setTimeout(() => {
        if (typeof window.populateMonitorCandidatesForSelectedBatch === 'function') {
          window.populateMonitorCandidatesForSelectedBatch();
        }
        if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
          window.renderBulkAssignMultiUserChecklist();
        }
        if (typeof window.enhanceAdminUsersTableWithDeviceLocks === 'function') {
          window.enhanceAdminUsersTableWithDeviceLocks();
        }
      }, 40);
    } else if (subTab === 'logs') {
      setTimeout(() => {
        if (typeof mountServerPaginationToolbar === 'function') mountServerPaginationToolbar();
      }, 40);
    } else if ((subTab === 'enterprise-ops' || subTab === 'enterprise') && typeof window.renderAdminEnterpriseOpsSubtab === 'function') {
      setTimeout(() => window.renderAdminEnterpriseOpsSubtab(), 30);
    } else if ((subTab === 'banner' || subTab === 'maintenance' || subTab === 'scheduled-alerts') && typeof window.loadAdminSystemAutomationStatus === 'function') {
      setTimeout(() => window.loadAdminSystemAutomationStatus(true), 40);
    }

    setTimeout(() => {
      const panel = document.getElementById(`admin-sub-${subTab}`);
      if (panel) {
        if (typeof window.initRpScrollRevealAnimations === 'function') {
          window.initRpScrollRevealAnimations(panel);
        }
        if (typeof window.initExpandableSearchControls === 'function') {
          window.initExpandableSearchControls(panel);
        }
      }
    }, 45);
  });

  // 4. Batch Dropdowns Validity Badges & Monitor/Bulk-Assign Sync
  portalHooks.on('afterBatchDropdownsPopulated', () => {
    const vMap = typeof window.getBatchValidityMap === 'function' ? window.getBatchValidityMap() : {};
    const chipsBar = document.getElementById('admin-batches-chips-bar');
    if (chipsBar) {
      chipsBar.querySelectorAll('span[onclick*="quickFilterAdminUsersByBatch"]').forEach((spanEl) => {
        const text = spanEl.textContent || '';
        const bName = text.split('•')[0].trim();
        const exp = vMap[bName];
        if (exp && !spanEl.textContent.includes(exp)) {
          const small = document.createElement('span');
          small.style.cssText = 'font-size:10px; color:#059669; font-weight:700; margin-left:4px;';
          small.textContent = `(Exp: ${exp})`;
          spanEl.appendChild(small);
        }
      });
    }
    if (typeof window.populateMonitorCandidatesForSelectedBatch === 'function') {
      window.populateMonitorCandidatesForSelectedBatch();
    }
    if (typeof window.renderBulkAssignMultiUserChecklist === 'function') {
      window.renderBulkAssignMultiUserChecklist();
    }
  });

  // 5. Typing Wizard & Saved Rules Hooks
  portalHooks.on('afterTypingMediumSelected', () => {
    if (typeof purgeFakeInjectedRules === 'function') purgeFakeInjectedRules();
    if (typeof renderTypingStep2RuleCards === 'function') renderTypingStep2RuleCards();
  });

  portalHooks.on('afterSavedRulesPopulated', () => {
    if (typeof purgeFakeInjectedRules === 'function') purgeFakeInjectedRules();
  });

  // 6. Audio Dictation & Transcription Hooks
  portalHooks.on('afterAudioDictationStart', (item) => {
    if (typeof purgeFakeInjectedRules === 'function') purgeFakeInjectedRules();
    if (typeof removeUselessPreTranscribeToolbars === 'function') removeUselessPreTranscribeToolbars();
    if (typeof window.populateExerciseHardWordsChips === 'function' && item) {
      window.populateExerciseHardWordsChips(item.content || item.Content || '');
    }
  });

  portalHooks.on('afterTranscriptionConfirmed', () => {
    if (typeof removeUselessPreTranscribeToolbars === 'function') removeUselessPreTranscribeToolbars();
  });

  // 7. Active Test Timer, Proctoring, Minute-by-Minute Telemetry & Crash Recovery
  portalHooks.on('afterTestTimerStart', () => {
    if (typeof window.startExamProctoringMonitor === 'function') {
      window.startExamProctoringMonitor('Skill Evaluation');
    }
    if (typeof window.startMinuteByMinuteTelemetryTracker === 'function') {
      window.startMinuteByMinuteTelemetryTracker(
        () =>
          document.getElementById('test-user-input')?.value ||
          document.getElementById('audio-transcription-box')?.value ||
          '',
        () =>
          window.__originalModalRefPlainText ||
          document.getElementById('test-reference-text')?.textContent ||
          (window.activeTestObj && window.activeTestObj.content) ||
          '',
      );
    }
  });

  portalHooks.on('beforeStenoTestSubmit', () => {
    if (typeof window.clearExamCrashRecoveryDraft === 'function') {
      window.clearExamCrashRecoveryDraft('typing');
    }
  });

  // 8. Detailed Test Comparison Modal Diagnostics + Weak Outlines + Shorthand Annotation Studio
  portalHooks.on('afterComparisonOpen', (index) => {
    try {
      try {
                    const hList = Array.isArray(window.filteredHistoryCache) && window.filteredHistoryCache.length > 0
                        ? window.filteredHistoryCache
                        : (typeof portalState.cachedTestHistory !== 'undefined' && Array.isArray(portalState.cachedTestHistory) && portalState.cachedTestHistory.length > 0
                            ? portalState.cachedTestHistory
                            : (window.userTestHistory || []));
                    const item = (index && typeof index === 'object') ? index : (hList[index] || {});
                    const origText = String(item.ReferenceText || item.referenceText || item.OriginalText || item.originalText || '').trim();
                    const typedText = String(item.UserTranscription || item.userTranscription || item.TypedText || item.typedText || '').trim();

                    // Guard against double-counting or replacing Weak Outlines whenever a student re-opens View Material & Typed
                    window.__weakVaultCapturedComparisonKeys = window.__weakVaultCapturedComparisonKeys || new Set();
                    const compCaptureKey = typeof window.getCanonicalWeakVaultHistoryKey === 'function'
                        ? window.getCanonicalWeakVaultHistoryKey(item)
                        : String(item.HistoryID || item.historyId || item.ID || item.id || `${item.ExamName || item.examName || ''}|${item.Date || item.date || ''}|${origText.slice(0, 30)}`);
                    if (origText && typedText && compCaptureKey && !window.__weakVaultCapturedComparisonKeys.has(compCaptureKey)) {
                        window.__weakVaultCapturedComparisonKeys.add(compCaptureKey);
                        const existingVault = typeof window.getWeakOutlinesVault === 'function' ? window.getWeakOutlinesVault() : [];
                        const histLabel = String(item.ExamName || item.examName || item.TestType || 'Skill Test');
                        const classified = typeof window.classifyLeaderboardCategory === 'function'
                            ? window.classifyLeaderboardCategory(item)
                            : 'typing';
                        if (classified !== 'cbt') {
                            const histSrcType = classified === 'pitman'
                                ? 'pitman'
                                : (classified === 'audio' ? 'audio' : 'typing');
                            const existingScopedSet = new Set(existingVault.map(v => {
                                const src = (typeof window.classifyWeakWordSources === 'function' ? window.classifyWeakWordSources(v)[0] : (v.sourceType || 'audio'));
                                return `${String(v.word || '').toLowerCase()}::${src}`;
                            }));
                            const sourcePrefix = histSrcType === 'pitman' ? 'Pitman Test' : (histSrcType === 'audio' ? 'Audio Test' : 'Typing Test');
                            const fullLabel = `${sourcePrefix} · ${histLabel}`;
                            const diffRes = typeof window.extractAccurateWeakWordsFromDiff === 'function'
                                ? window.extractAccurateWeakWordsFromDiff(origText, typedText)
                                : { missed: [] };
                            const missedNewOnly = [];
                            const seenNew = new Set();
                            (diffRes.missed || []).forEach(m => {
                                const low = String(m.word || '').toLowerCase();
                                const scopedKey = `${low}::${histSrcType}`;
                                if (m.word && m.word.length >= 2 && !existingScopedSet.has(scopedKey) && !seenNew.has(scopedKey)) {
                                    seenNew.add(scopedKey);
                                    missedNewOnly.push({ word: m.word, typed: m.typed || 'Omitted', category: fullLabel, sourceType: histSrcType });
                                }
                            });
                            if (typeof window.markWeakVaultHistoryRecordSynced === 'function') {
                                window.markWeakVaultHistoryRecordSynced(item);
                            }
                            if (missedNewOnly.length > 0 && typeof window.recordWordsIntoWeakOutlinesVault === 'function') {
                                window.recordWordsIntoWeakOutlinesVault(missedNewOnly.slice(0, 40), fullLabel, histSrcType);
                            }
                        }
                    }

                    const compBody = document.getElementById('modal-viewport');
                    const compShell = compBody ? (compBody.querySelector('.rp-comparison-inner-shell') || compBody) : null;
                    if (compShell && origText) {
                        let diagPanel = document.getElementById('rp-advanced-comparison-diagnostics');
                        if (!diagPanel) {
                            diagPanel = document.createElement('div');
                            diagPanel.id = 'rp-advanced-comparison-diagnostics';
                            diagPanel.style.cssText = 'display:flex; flex-direction:column; gap:14px; margin-top:4px; width:100%; box-sizing:border-box;';
                            compShell.appendChild(diagPanel);
                        }

                        const escDiag = (v) => (typeof window.escapeHtml === 'function')
                            ? window.escapeHtml(String(v ?? ''))
                            : String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

                        const oTokens = origText.split(/\s+/).filter(Boolean);
                        const tTokens = typedText ? typedText.split(/\s+/).filter(Boolean) : [];
                        const tLowerSet = new Set(tTokens.map(w => w.toLowerCase().replace(/[^a-z0-9]/g, '')));

                        const isAudioOrTranscribeComparison = isStrictAudioDictationReport(item, item?.evaluationRules || null, String(item.ExamName || item.examName || item.TestTitle || ''));

                        // Build Interactive Shorthand Outline Hover Dictionary + Synchronized Audio-to-Word Karaoke Replay strip (Audio/Transcribe ONLY)
                        const interactiveWordsHtml = isAudioOrTranscribeComparison ? oTokens.slice(0, 90).map((word, wIdx) => {
                            const cleanW = word.replace(/[^a-zA-Z0-9\u0900-\u097F'-]/g, '');
                            const safeJsWord = cleanW.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                            const isMistypedOrOmitted = cleanW && !tLowerSet.has(cleanW.toLowerCase());
                            const tokenStyle = isMistypedOrOmitted
                                ? 'background:rgba(225,29,72,0.14); color:#e11d48; border:1px solid rgba(225,29,72,0.4); font-weight:800;'
                                : 'background:var(--background); color:var(--secondary); border:1px solid var(--border); font-weight:600;';
                            return `<span onmouseenter="showShorthandHoverTooltip(event, '${safeJsWord}', ${wIdx}, ${oTokens.length})" onmouseleave="hideShorthandHoverTooltip()" onclick="jumpDictationAudioToWordTimestamp(${wIdx}, ${oTokens.length}, '${safeJsWord}')" style="display:inline-block; padding:3px 8px; border-radius:7px; font-size:12px; cursor:pointer; transition:all 0.15s; ${tokenStyle}" title="Hover for Pitman/Gregg Outline • Click for Synchronized Audio Replay">${escDiag(word)}</span>`;
                        }).join(' ') : '';

                        const shorthandHoverCardHtml = isAudioOrTranscribeComparison ? `
                            <div style="background:var(--surface); padding:16px; border-radius:14px; border:1px solid var(--border); display:flex; flex-direction:column; gap:10px;">
                                <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px;">
                                    <span style="font-size:12.5px; font-weight:900; text-transform:uppercase; letter-spacing:0.4px; color:var(--primary);">
                                        <i class="fa-solid fa-wand-magic-sparkles"></i> Interactive Shorthand Outline Hover Dictionary &amp; Karaoke Audio Replay
                                    </span>
                                    <span style="font-size:11px; font-weight:700; color:#059669; background:rgba(16,185,129,0.12); padding:3px 10px; border-radius:999px;">
                                        Hover any word for Pitman/Gregg SVG • Click any red/missed word to jump Dictation Audio
                                    </span>
                                </div>
                                <div style="display:flex; flex-wrap:wrap; gap:6px; max-height:150px; overflow-y:auto; padding:10px; border-radius:10px; background:var(--background); border:1px solid var(--border);">
                                    ${interactiveWordsHtml}
                                </div>
                            </div>
                        ` : '';

                        const rawPadPhotoUrl = isAudioOrTranscribeComparison ? (item.shorthandPadPhoto || window.__uploadedShorthandPadPhotoDataUrl || '') : '';
                        const padPhotoUrl = (rawPadPhotoUrl && typeof window.rpSanitizeUrl === 'function')
                            ? window.rpSanitizeUrl(rawPadPhotoUrl)
                            : (/^(https?:\/\/|\/(?!\/)|blob:|data:image\/(?:png|jpe?g|gif|webp|avif);)/i.test(String(rawPadPhotoUrl).trim()) ? String(rawPadPhotoUrl).trim() : '');
                        const padReviewBlock = (isAudioOrTranscribeComparison && padPhotoUrl) ? `
                            <div style="background:var(--surface); padding:14px 16px; border-radius:12px; border:1px solid #f59e0b; display:flex; flex-wrap:wrap; align-items:center; gap:14px;">
                                <img src="${escDiag(padPhotoUrl)}" alt="Shorthand Pad Upload" style="width:110px; height:78px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />
                                <div style="flex:1; min-width:200px;">
                                    <div style="font-size:12px; font-weight:900; text-transform:uppercase; color:#d97706;"><i class="fa-solid fa-camera-retro"></i> Attached Shorthand Pad Notebook Page (Peer / Faculty Review)</div>
                                    <p style="font-size:11.5px; color:var(--text-muted); margin:4px 0 0 0; line-height:1.5;">Inspect physical Pitman/Gregg stroke proportions and vowel placement side-by-side with mistyped tokens to distinguish outline formation errors from transcription misreads.</p>
                                </div>
                            </div>
                        ` : '';

                        const swaps = [];
                        const homophones = [];
                        const casePunctSamples = [];
                        let maxOmittedStreak = 0;
                        const minLen = Math.min(oTokens.length, tTokens.length);
                        for (let i = 0; i < minLen; i++) {
                            const o1 = oTokens[i], t1 = tTokens[i];
                            const oLow = o1.toLowerCase(), tLow = t1.toLowerCase();
                            if (i + 1 < minLen) {
                                const o2 = oTokens[i + 1], t2 = tTokens[i + 1];
                                if (oLow === t2.toLowerCase() && o2.toLowerCase() === tLow && oLow !== o2.toLowerCase()) {
                                    swaps.push(`${o1} ${o2} ↔ ${t1} ${t2}`);
                                }
                            }
                            if (typeof window.isHomophoneConfusionPair === 'function' && window.isHomophoneConfusionPair(o1, t1)) {
                                homophones.push(`${o1} → ${t1}`);
                            }
                            if (o1 !== t1) {
                                const oAlpha = o1.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, '').toLowerCase();
                                const tAlpha = t1.replace(/[^a-zA-Z0-9\u0900-\u097F]/g, '').toLowerCase();
                                if (oAlpha && oAlpha === tAlpha) {
                                    casePunctSamples.push(`${o1} → ${t1}`);
                                }
                            }
                        }
                        maxOmittedStreak = computeTypedSpanLineSkipStreak(oTokens, tTokens, 7);
                        const proctorRep = typeof window.getProctoringSummaryReport === 'function' ? window.getProctoringSummaryReport() : {};
                        const integrityScore = Math.max(0, Math.min(100, Math.round(Number(item.proctoringIntegrityScore ?? proctorRep.integrityScore ?? 100) || 100)));
                        const integrityLevel = integrityScore >= 90 ? 'high' : (integrityScore >= 70 ? 'mid' : 'low');
                        const integrityLabel = integrityScore >= 90 ? 'Verified Clean' : (integrityScore >= 70 ? 'Moderate Alert' : 'Needs Review');
                        const safePaceExamName = String(item.ExamName || item.examName || item.TestTitle || 'Skill Test')
                            .replace(/\\/g, '\\\\')
                            .replace(/'/g, "\\'")
                            .replace(/"/g, '&quot;');

                        const baseWpm = Math.max(15, parseFloat(item.WPM || item.wpm || item.NetSpeed || item.netSpeed || 40));
                        const parsedTakenMins = parseDurationMinutesFromLabel(item.TimeTaken || item.timeTaken || item.TimeUsed || item.timeUsed);
                        const parsedRuleMins = parseDurationMinutesFromLabel(item.TimeDuration || item.timeDuration);
                        const targetMinutesCount = Math.max(
                            2,
                            Math.min(20, Math.round(parsedTakenMins || parsedRuleMins || 5))
                        );
                        const buildEstimatedDurationSlices = (minsCount, avgSpeed) => {
                            const factors = [1.04, 1.07, 1.03, 0.99, 0.96, 0.94, 0.97, 0.95, 0.98, 1.0];
                            const out = [];
                            for (let m = 1; m <= minsCount; m++) {
                                const f = factors[(m - 1) % factors.length];
                                out.push({
                                    minute: m,
                                    wpm: Math.max(5, Math.round(avgSpeed * f)),
                                    errors: 0
                                });
                            }
                            return out;
                        };
                        const savedSlices = Array.isArray(item.minuteByMinuteSlices) ? item.minuteByMinuteSlices : [];
                        const activeLiveSlices = Array.isArray(window.__activeTestMinuteSlices) ? window.__activeTestMinuteSlices : [];
                        const isLiveCurrentAttempt = Boolean(
                            activeLiveSlices.length > 0 &&
                            (activeLiveSlices.length >= Math.max(2, targetMinutesCount - 1) || targetMinutesCount <= 2)
                        );
                        const hasRecordedSlices = savedSlices.length > 1 || isLiveCurrentAttempt;
                        const rawSlices = savedSlices.length > 1
                            ? savedSlices
                            : (isLiveCurrentAttempt
                                ? activeLiveSlices
                                : buildEstimatedDurationSlices(targetMinutesCount, baseWpm));
                        const slices = rawSlices.map((s, idx) => ({
                            minute: Number(s.minute || idx + 1),
                            wpm: Math.max(0, Math.round(Number(s.wpm) || 0)),
                            errors: Math.max(0, Math.round(Number(s.errors) || 0))
                        }));
                        const peakWpm = Math.max(...slices.map(s => s.wpm), 1);
                        const minWpmVal = Math.min(...slices.map(s => s.wpm));
                        const avgWpmVal = Math.round(slices.reduce((acc, s) => acc + s.wpm, 0) / Math.max(1, slices.length));
                        const totalSliceErrs = slices.reduce((acc, s) => acc + s.errors, 0);
                        const fatigueDropPct = peakWpm > 0 ? Math.max(0, Math.round(((peakWpm - slices[slices.length - 1].wpm) / peakWpm) * 100)) : 0;

                        // High-clarity responsive SVG coordinate space (640 x 240)
                        const svgW = 640, svgH = 240;
                        const padL = 54, padR = 28, padT = 32, padB = 54;
                        const plotW = svgW - padL - padR;
                        const plotH = svgH - padT - padB;
                        const yCeil = Math.max(20, Math.ceil((peakWpm * 1.18) / 10) * 10);
                        const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => ({
                            val: Math.round(yCeil * f),
                            y: Math.round(padT + plotH - f * plotH)
                        }));
                        const pts = slices.map((s, idx) => {
                            const x = slices.length === 1
                                ? padL + plotW / 2
                                : Math.round(padL + (idx * (plotW / (slices.length - 1))));
                            const y = Math.round(padT + plotH - Math.min(1, s.wpm / yCeil) * plotH);
                            return { x, y, ...s };
                        });
                        const polyPoints = pts.map(p => `${p.x},${p.y}`).join(' ');
                        const areaPath = pts.length > 0
                            ? `M ${pts[0].x},${padT + plotH} L ${pts.map(p => `${p.x},${p.y}`).join(' L ')} L ${pts[pts.length - 1].x},${padT + plotH} Z`
                            : '';
                        const labelStep = slices.length > 12 ? Math.ceil(slices.length / 8) : 1;

                        diagPanel.innerHTML = `
                            ${shorthandHoverCardHtml}
                            ${padReviewBlock}
                            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap:14px; align-items:stretch;">
                                <div class="rp-diag-panel-card" style="background:var(--surface); padding:16px; border-radius:14px; border:1px solid var(--border); display:flex; flex-direction:column; gap:10px; min-width:0;">
                                    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                                        <span style="font-size:12.5px; font-weight:900; text-transform:uppercase; letter-spacing:0.4px; color:var(--primary);"><i class="fas fa-chart-area"></i> Minute-by-Minute WPM &amp; Fatigue Curve</span>
                                        <div style="display:flex; align-items:center; gap:10px; font-size:11px; font-weight:700; color:var(--text-muted);">
                                            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:9px; height:9px; border-radius:50%; background:#4f46e5; display:inline-block;"></span> WPM Pace</span>
                                            <span style="display:inline-flex; align-items:center; gap:4px;"><span style="width:9px; height:9px; border-radius:50%; background:#e11d48; display:inline-block;"></span> Error Spike (≥3)</span>
                                        </div>
                                    </div>
                                    <div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:6px; text-align:center;">
                                        <div style="background:var(--background); border:1px solid var(--border); border-radius:8px; padding:6px 4px;">
                                            <div style="font-size:10px; color:var(--text-muted); font-weight:700;">Peak WPM</div>
                                            <div class="mono-num" style="font-size:13.5px; font-weight:900; color:#10b981;">${peakWpm}</div>
                                        </div>
                                        <div style="background:var(--background); border:1px solid var(--border); border-radius:8px; padding:6px 4px;">
                                            <div style="font-size:10px; color:var(--text-muted); font-weight:700;">Avg WPM</div>
                                            <div class="mono-num" style="font-size:13.5px; font-weight:900; color:#4f46e5;">${avgWpmVal}</div>
                                        </div>
                                        <div style="background:var(--background); border:1px solid var(--border); border-radius:8px; padding:6px 4px;">
                                            <div style="font-size:10px; color:var(--text-muted); font-weight:700;">Min WPM</div>
                                            <div class="mono-num" style="font-size:13.5px; font-weight:900; color:#f59e0b;">${minWpmVal}</div>
                                        </div>
                                        <div style="background:var(--background); border:1px solid var(--border); border-radius:8px; padding:6px 4px;">
                                            <div style="font-size:10px; color:var(--text-muted); font-weight:700;">Fatigue Drop</div>
                                            <div class="mono-num" style="font-size:13.5px; font-weight:900; color:${fatigueDropPct > 15 ? '#e11d48' : '#0284c7'};">${fatigueDropPct}%</div>
                                        </div>
                                    </div>
                                    <div style="width:100%; overflow-x:auto; background:var(--background); border:1px solid var(--border); border-radius:10px; padding:6px 4px;">
                                        <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%; min-width:300px; height:auto; min-height:200px; display:block;" role="img" aria-label="Minute by minute WPM and fatigue curve">
                                            <defs>
                                                <linearGradient id="rpWpmAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.32"/>
                                                    <stop offset="100%" stop-color="#4f46e5" stop-opacity="0.02"/>
                                                </linearGradient>
                                            </defs>
                                            ${yTicks.map(t => `
                                                <line x1="${padL}" y1="${t.y}" x2="${svgW - padR}" y2="${t.y}" stroke="${t.val === 0 ? '#94a3b8' : 'var(--border)'}" stroke-width="${t.val === 0 ? '1.5' : '1'}" stroke-dasharray="${t.val === 0 ? '' : '4,4'}"/>
                                                <text x="${padL - 8}" y="${t.y + 4}" text-anchor="end" font-size="11" font-weight="700" fill="#64748b">${t.val}</text>
                                            `).join('')}
                                            <text x="14" y="${padT + plotH / 2}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#64748b" transform="rotate(-90 14 ${padT + plotH / 2})">WPM</text>
                                            ${areaPath ? `<path d="${areaPath}" fill="url(#rpWpmAreaGrad)"/>` : ''}
                                            <polyline fill="none" stroke="#4f46e5" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" points="${polyPoints}"/>
                                            ${pts.map((p, idx) => {
                                                const showLbl = (idx % labelStep === 0) || idx === pts.length - 1;
                                                const isSpike = (p.errors || 0) >= 3;
                                                const dotColor = isSpike ? '#e11d48' : '#4f46e5';
                                                const lblY = p.y <= padT + 18 ? p.y + 18 : p.y - 11;
                                                return `
                                                    <circle cx="${p.x}" cy="${p.y}" r="5.5" fill="${dotColor}" stroke="#ffffff" stroke-width="2">
                                                        <title>Minute ${p.minute}: ${p.wpm} WPM · ${p.errors} error(s)</title>
                                                    </circle>
                                                    ${showLbl ? `<text x="${p.x}" y="${lblY}" text-anchor="middle" font-size="11.5" font-weight="800" fill="var(--secondary)">${p.wpm}</text>` : ''}
                                                    ${showLbl ? `<text x="${p.x}" y="${padT + plotH + 18}" text-anchor="middle" font-size="11" font-weight="700" fill="#64748b">M${p.minute}</text>` : ''}
                                                    ${showLbl ? `<text x="${p.x}" y="${padT + plotH + 34}" text-anchor="middle" font-size="10" font-weight="800" fill="${isSpike ? '#e11d48' : '#94a3b8'}">${p.errors} err</text>` : ''}
                                                `;
                                            }).join('')}
                                        </svg>
                                    </div>
                                    <div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                                        <span>Total Tracked Intervals: <strong>M1–M${slices.length} (${slices.length} min)</strong> · ${hasRecordedSlices ? 'Recorded live pace' : 'Estimated pace curve'}</span>
                                        <span>Errors Logged Across Intervals: <strong>${totalSliceErrs}</strong></span>
                                    </div>
                                </div>
                                <div class="rp-forensic-card">
                                    <div class="rp-forensic-header">
                                        <div class="rp-forensic-title-wrap">
                                            <div class="rp-forensic-icon"><i class="fas fa-microscope"></i></div>
                                            <div>
                                                <div class="rp-forensic-title">Forensic Error Diagnostics</div>
                                                <div class="rp-forensic-subtitle">Automated mistake pattern &amp; proctoring integrity audit</div>
                                            </div>
                                        </div>
                                        <div class="rp-forensic-integrity is-${integrityLevel}">
                                            <div class="rp-forensic-integrity-label">${integrityLabel}</div>
                                            <div class="rp-forensic-integrity-score mono-num">${integrityScore}%</div>
                                        </div>
                                    </div>
                                    <div class="rp-forensic-integrity-bar-wrap" aria-label="Proctoring Integrity ${integrityScore}%">
                                        <div class="rp-forensic-integrity-bar-fill is-${integrityLevel}" style="width:${integrityScore}%;"></div>
                                    </div>
                                    <div class="rp-forensic-kpi-grid">
                                        <div class="rp-forensic-kpi kpi-amber">
                                            <div class="rp-forensic-kpi-head"><i class="fa-solid fa-right-left"></i> Word-Swaps</div>
                                            <div class="rp-forensic-kpi-val mono-num">${swaps.length}</div>
                                            <div class="rp-forensic-kpi-meta">0.5 penalty each</div>
                                        </div>
                                        <div class="rp-forensic-kpi kpi-violet">
                                            <div class="rp-forensic-kpi-head"><i class="fa-solid fa-ear-listen"></i> Homophones</div>
                                            <div class="rp-forensic-kpi-val mono-num">${homophones.length}</div>
                                            <div class="rp-forensic-kpi-meta">Sound-alike pairs</div>
                                        </div>
                                        <div class="rp-forensic-kpi kpi-rose">
                                            <div class="rp-forensic-kpi-head"><i class="fa-solid fa-scissors"></i> Line-Skip</div>
                                            <div class="rp-forensic-kpi-val mono-num">${maxOmittedStreak >= 7 ? maxOmittedStreak + 'w' : 'None'}</div>
                                            <div class="rp-forensic-kpi-meta">${maxOmittedStreak >= 7 ? 'Mid-passage skip' : 'Clean continuity'}</div>
                                        </div>
                                        <div class="rp-forensic-kpi kpi-teal">
                                            <div class="rp-forensic-kpi-head"><i class="fa-solid fa-spell-check"></i> Case / Punct.</div>
                                            <div class="rp-forensic-kpi-val mono-num">${casePunctSamples.length}</div>
                                            <div class="rp-forensic-kpi-meta">Formatting slips</div>
                                        </div>
                                    </div>
                                    ${(swaps.length > 0 || homophones.length > 0 || casePunctSamples.length > 0) ? `
                                    <div class="rp-forensic-findings">
                                        ${swaps.length > 0 ? `
                                        <div class="rp-forensic-finding-row">
                                            <span class="rp-forensic-finding-key"><i class="fa-solid fa-right-left" style="color:var(--accent-amber);"></i> Transpositions</span>
                                            <span class="rp-forensic-finding-val">${escDiag(swaps.slice(0, 4).join(' · '))}</span>
                                        </div>` : ''}
                                        ${homophones.length > 0 ? `
                                        <div class="rp-forensic-finding-row">
                                            <span class="rp-forensic-finding-key"><i class="fa-solid fa-ear-listen" style="color:var(--accent-violet);"></i> Homophones</span>
                                            <span class="rp-forensic-finding-val">${escDiag(homophones.slice(0, 4).join(' · '))}</span>
                                        </div>` : ''}
                                        ${casePunctSamples.length > 0 ? `
                                        <div class="rp-forensic-finding-row">
                                            <span class="rp-forensic-finding-key"><i class="fa-solid fa-spell-check" style="color:var(--accent-teal);"></i> Case &amp; Punct.</span>
                                            <span class="rp-forensic-finding-val">${escDiag(casePunctSamples.slice(0, 4).join(' · '))}</span>
                                        </div>` : ''}
                                    </div>` : ''}
                                    <div class="rp-forensic-footer">
                                        <div class="rp-forensic-footer-note"><i class="fa-solid fa-bolt" style="color:var(--accent-indigo);"></i> Beat your recorded speed in ghost-pacer mode</div>
                                        <button type="button" class="btn btn-primary btn-sm rp-forensic-race-btn" onclick="if(typeof closeModal==='function') closeModal(); startBatchmateGhostRace('Your Past Attempt', ${Math.round(baseWpm)}, '${safePaceExamName}')">
                                            <i class="fas fa-flag-checkered"></i> Race Against ${Math.round(baseWpm)} WPM
                                        </button>
                                    </div>
                                </div>
                            </div>
                        `;
                    }
                } catch (err) {}
    } catch (err) {
      console.warn('[afterComparisonOpen] diagnostics hook warning:', err);
    }
    setTimeout(() => {
      const compItem = window._currentComparisonItem;
      const existingPadStudio = document.getElementById('rp-pad-annotation-studio-card');
      const isStrictAudio = isStrictAudioDictationReport(compItem, compItem?.evaluationRules || null, String(compItem?.ExamName || compItem?.examName || ''));
      if (!isStrictAudio) {
        if (existingPadStudio) existingPadStudio.remove();
        return;
      }
      if (compItem && !existingPadStudio && typeof injectSideBySideShorthandAnnotationStudio === 'function') {
        injectSideBySideShorthandAnnotationStudio(compItem);
      }
    }, 60);
  });

  // 9. CBT Exam Lifecycle Hooks (Proctoring + Autosave Clear + Mistake Bank Capture)
  portalHooks.on('afterCbtTestStart', () => {
    if (typeof window.startExamProctoringMonitor === 'function') {
      window.startExamProctoringMonitor('CBT Mock Exam');
    }
  });

  portalHooks.on('beforeCbtSubmit', () => {
    if (typeof window.clearExamCrashRecoveryDraft === 'function') {
      window.clearExamCrashRecoveryDraft('cbt');
    }
  });

  portalHooks.on('afterCbtSubmit', () => {
    try {
      if (typeof window.stopExamProctoringMonitor === 'function') {
        window.stopExamProctoringMonitor();
      }
      if (typeof updateCbtRevisionCountsUI === 'function') updateCbtRevisionCountsUI();
      if (typeof window.renderDedicatedCbtRevisionTab === 'function') window.renderDedicatedCbtRevisionTab();
    } catch (_e) {}
  });
}
