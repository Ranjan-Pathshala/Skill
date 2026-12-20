import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildAllowedDictationWpmOptions, clampDictationWpmForSource } from './performanceHelpers.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Dictation WPM selector and clamping floor strictly to just-lower multiple of 5 while keeping exact baseWpm', () => {
  const yt97 = buildAllowedDictationWpmOptions(97, true, false);
  assert.equal(yt97.baseWpm, 97);
  assert.equal(yt97.defaultWpm, 95);
  assert.equal(yt97.maxWpm, 190);
  assert.ok(yt97.options.every((w) => w % 5 === 0), `Expected all options multiples of 5: ${yt97.options.join(', ')}`);
  assert.ok(!yt97.options.includes(97), 'Non-multiple-of-5 base WPM 97 must not appear in selector');
  assert.ok(!yt97.options.includes(194), 'Non-multiple-of-5 YouTube 2x cap 194 must not appear in selector');

  const direct97 = buildAllowedDictationWpmOptions(97, false, false);
  assert.equal(direct97.baseWpm, 97);
  assert.equal(direct97.defaultWpm, 95);
  assert.equal(direct97.maxWpm, 320);
  assert.ok(direct97.options.every((w) => w % 5 === 0));

  const yt98 = buildAllowedDictationWpmOptions(98, true, false);
  assert.equal(yt98.defaultWpm, 95);
  assert.equal(yt98.maxWpm, 195);

  const yt99 = buildAllowedDictationWpmOptions(99, true, false);
  assert.equal(yt99.defaultWpm, 95);
  assert.equal(yt99.maxWpm, 195);

  const ytDecLow = buildAllowedDictationWpmOptions(82.4, true, false);
  assert.equal(ytDecLow.baseWpm, 82.4);
  assert.equal(ytDecLow.defaultWpm, 80);
  assert.equal(ytDecLow.maxWpm, 160);

  const ytDecExact = buildAllowedDictationWpmOptions(82.5, true, false);
  assert.equal(ytDecExact.baseWpm, 82.5);
  assert.equal(ytDecExact.defaultWpm, 80);
  assert.equal(ytDecExact.maxWpm, 165);

  assert.equal(clampDictationWpmForSource(97, 97, false, false), 95);
  assert.equal(clampDictationWpmForSource(99, 99, false, false), 95);
  assert.equal(clampDictationWpmForSource(102, 97, false, false), 100);
  assert.equal(clampDictationWpmForSource(103, 97, false, false), 100);
  assert.equal(clampDictationWpmForSource(105, 97, false, false), 105);
  assert.equal(clampDictationWpmForSource(194, 97, true, false), 190);
  assert.equal(clampDictationWpmForSource(198, 100, true, false), 195);

  const adminHtml = read('src/templates/views/admin.html');
  assert.ok(adminHtml.includes('id="adm-upload-audio-base-wpm"') && adminHtml.includes('step="any"'), 'Admin audio speed input must allow any value (step="any")');

  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(!mediaJs.includes('id="audio-tab-custom-wpm-input"'), 'Duplicate enter-value speed input must be removed from Step 1 of 2');
  assert.ok(!mediaJs.includes('applyExactDictationWpmInput'), 'Dead applyExactDictationWpmInput helper must be removed');
});

test('All 7 student tabs render unified Enrolled / Not Enrolled badges without combining Enrolled and Unlocked', () => {
  const wordsHtml = read('src/templates/views/words.html');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(wordsHtml.includes('id="words-count-summary-badge"') && wordsHtml.includes('0 Words'));
  assert.ok(!evalJs.includes('Unlocked · Enrolled'));
  assert.ok(!videoJs.includes('Unlocked · Enrolled'));
  assert.ok(!cbtJs.includes('Unlocked · Enrolled'));

  assert.ok(evalJs.includes('rp-enroll-badge') && evalJs.includes('Not Enrolled') && evalJs.includes('Enrolled'));
  assert.ok(videoJs.includes('rp-enroll-badge') && videoJs.includes('Not Enrolled') && videoJs.includes('Enrolled'));
  assert.ok(cbtJs.includes('rp-enroll-badge') && cbtJs.includes('Not Enrolled') && cbtJs.includes('Enrolled'));

  assert.ok(polishCss.includes('.rp-enroll-badge.is-enrolled') && polishCss.includes('.rp-enroll-badge.is-not-enrolled'));
  assert.ok(polishCss.includes('.rp-enroll-badge.is-free') && polishCss.includes('.rp-enroll-badge.is-faculty'));
});

test('Submission screens display number of characters typed alongside words typed', () => {
  const evalJs = read('src/features/typingAndEvaluation.js');
  const commJs = read('src/features/communityAndAnalytics.js');

  assert.ok(evalJs.includes('rp-submit-prog-stats'));
  assert.ok(evalJs.includes('submitTypedCharsCount'));
  assert.ok(evalJs.includes('Characters'));
  assert.ok(commJs.includes('character${typedChars === 1 ? \'\' : \'s\'} typed'));
});

test('Rule pickers hide full details inside each card until toggled and move live stats into Tools drawer', () => {
  const modalsHtml = read('src/templates/modals/core-modals.html');
  const examsCss = read('src/styles/exams.css');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');

  assert.ok(!modalsHtml.includes('id="transcribe-rule-passage-stats"'));
  assert.ok(modalsHtml.includes('id="live-stat-words"') && modalsHtml.includes('id="live-stat-strokes"') && modalsHtml.includes('id="live-stat-wpm"'));
  assert.ok(!modalsHtml.includes('id="test-header-live-progress"'));
  assert.ok(!examsCss.includes('#typing-step-2.rp-eval-rule-fs-open'));
  assert.ok(examsCss.includes('var(--rp-vvh, 100dvh)'));

  assert.ok(mediaJs.includes('let expandedTranscribeRuleKey = \'\';'));
  assert.ok(mediaJs.includes('rp-card-view-rule-btn'));
  assert.ok(mediaJs.includes("enterImmersiveFullscreenLock('transcribe-rule-modal')"));
  assert.ok(mediaJs.includes("Chars"));

  assert.ok(evalJs.includes('let expandedTypingRuleKey = \'\';'));
  assert.ok(evalJs.includes('let expandedEphRuleKey = \'\';'));
  assert.ok(evalJs.includes("getElementById('live-stat-strokes')"));
  assert.ok(videoJs.includes('Chars'));
});

test('Batch Leaderboard controls use responsive non-overlapping layout for search and refresh', () => {
  const lbHtml = read('src/templates/views/batch-leaderboard.html');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(lbHtml.includes('rp-batch-lb-controls'));
  assert.ok(lbHtml.includes('rp-batch-lb-search-row'));
  assert.ok(lbHtml.includes('id="batch-lb-refresh-btn"'));
  assert.ok(!lbHtml.includes('flex-wrap: nowrap; align-items: center; overflow-x: auto;'));
  assert.ok(polishCss.includes('.rp-batch-lb-search-row') && polishCss.includes('grid-column: 1 / -1;'));
});

test('All 7 student catalog tabs include enrollment filter pills (All / Enrolled / Free / Not Enrolled)', () => {
  const tabs = ['audio', 'pdf', 'pitman', 'words', 'learningtyping', 'cbttest', 'videocourse'];
  for (const tab of tabs) {
    const html = read(`src/templates/views/${tab}.html`);
    assert.ok(html.includes(`id="${tab}-enroll-filter-bar"`), `Missing filter bar in ${tab}.html`);
    assert.ok(html.includes(`data-enroll-filter="ENROLLED"`), `Missing Enrolled pill in ${tab}.html`);
    assert.ok(html.includes(`data-enroll-filter="FREE"`), `Missing Free pill in ${tab}.html`);
    assert.ok(html.includes(`data-enroll-filter="NOT_ENROLLED"`), `Missing Not Enrolled pill in ${tab}.html`);
  }
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');
  assert.ok(evalJs.includes('export function setCatalogEnrollmentFilter'));
  assert.ok(evalJs.includes("applyCatalogEnrollmentFilter('pitman'"));
  assert.ok(evalJs.includes("applyCatalogEnrollmentFilter(\n      'words'"));
  assert.ok(evalJs.includes('applyCatalogEnrollmentFilter(normalizedTargetType'));
  assert.ok(videoJs.includes("applyCatalogEnrollmentFilter('videocourse'"));
  assert.ok(videoJs.includes("applyCatalogEnrollmentFilter('learningtyping'"));
  assert.ok(cbtJs.includes("applyCatalogEnrollmentFilter('cbttest'"));
});

test('Pre-submit summary confirmation modal shows words, characters, elapsed time, and backspaces', () => {
  const evalJs = read('src/features/typingAndEvaluation.js');
  assert.ok(evalJs.includes('rp-pre-submit-confirm-modal'));
  assert.ok(evalJs.includes('openPreSubmitSummaryModal'));
  assert.ok(evalJs.includes('Words Typed') && evalJs.includes('Characters Typed'));
  assert.ok(evalJs.includes('Time Elapsed') && evalJs.includes('Backspaces Used'));
  assert.ok(evalJs.includes('window._rpBypassPreSubmitConfirm = true'));
});

test('Characters and Strokes labels are standardized across active test bar, scorecard, and Touch-Typing Studio', () => {
  const modalsHtml = read('src/templates/modals/core-modals.html');
  const ltHtml = read('src/templates/views/learningtyping.html');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  assert.ok(modalsHtml.includes('Chars (Strokes):'));
  assert.ok(ltHtml.includes('5 Chars (Strokes) = 1 Word (SSC Standard)'));
  assert.ok(ltHtml.includes('(0 Chars/m)'));
  assert.ok(evalJs.includes('Accurate Chars (Strokes)'));
  assert.ok(evalJs.includes('Chars (Strokes)'));
  assert.ok(videoJs.includes('Chars/m') && videoJs.includes('Chars (Strokes):'));
});

test('Enroll pre-selects target batch, enrollment filters persist in sessionStorage, empty states reset filters, and Attempted badges render', () => {
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');
  const billingJs = read('src/features/feesAndBilling.js');
  const polishCss = read('src/styles/theme-polish.css');

  // Batch pre-selection & highlight
  assert.ok(evalJs.includes('export function openEnrollForBatch'));
  assert.ok(evalJs.includes('window._rpPendingEnrollBatch'));
  assert.ok(billingJs.includes('window._rpPendingEnrollBatch'));
  assert.ok(billingJs.includes('rp-plan-target-highlight'));
  assert.ok(polishCss.includes('.rp-plan-card.rp-plan-target-highlight'));
  assert.ok(videoJs.includes('openEnrollForBatch('));
  assert.ok(cbtJs.includes('openEnrollForBatch('));

  // sessionStorage persistence for enrollment filters
  assert.ok(evalJs.includes("rp_enroll_filters_v1"));
  assert.ok(evalJs.includes('_loadEnrollFilterStore') && evalJs.includes('_saveEnrollFilterStore'));

  // Unified empty states & Reset Search & Filters
  assert.ok(evalJs.includes('export function renderCatalogEmptyState'));
  assert.ok(evalJs.includes('export function resetCatalogFilters'));
  assert.ok(evalJs.includes('Reset Search &amp; Filters') || evalJs.includes('Reset Search & Filters'));
  assert.ok(videoJs.includes('renderCatalogEmptyState('));
  assert.ok(cbtJs.includes('renderCatalogEmptyState('));

  // Attempted badges
  assert.ok(evalJs.includes('export function getAttemptSummaryForItem'));
  assert.ok(evalJs.includes('rp-attempted-badge'));
  assert.ok(polishCss.includes('.rp-attempted-badge'));
  assert.ok(videoJs.includes('getAttemptSummaryForItem('));
  assert.ok(cbtJs.includes('getAttemptSummaryForItem('));

  // Pre-submit keyboard guards
  assert.ok(evalJs.includes('window._rpPreSubmitKeyGuard'));
  assert.ok(evalJs.includes("ev.key === 'Escape'") && evalJs.includes("ev.key === 'Enter'"));
  assert.ok(evalJs.includes("document.activeElement !== confirmBtn"));
});

test('Duplicate student-facing buttons and repeated info are removed', () => {
  const ltHtml = read('src/templates/views/learningtyping.html');
  const wordsHtml = read('src/templates/views/words.html');
  const dashHtml = read('src/templates/views/dashboard.html');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');

  assert.ok(!ltHtml.includes('id="learning-passages-lang-filter"'));
  assert.ok(!wordsHtml.includes('0 Available · 0 Not Enrolled'));
  assert.ok(dashHtml.includes('Weekly Error Insights'));
  assert.ok(!dashHtml.includes('Open Live Tests'));
  assert.ok(dashHtml.includes('View All'));
  assert.ok(!evalJs.includes('View enrollment info') && !evalJs.includes('View enrollment details'));
  assert.ok(!videoJs.includes('View enrollment info') && !videoJs.includes('View enrollment details'));
  assert.ok(!cbtJs.includes('View enrollment info') && !cbtJs.includes('View enrollment details'));
});

test('All 7 catalog tabs support search clear button, / shortcut, mobile Filters drawer, batch preview hints, and sr-only + focus polish', () => {
  const tabs = ['audio', 'pdf', 'pitman', 'words', 'learningtyping', 'cbttest', 'videocourse'];
  for (const tab of tabs) {
    const html = read(`src/templates/views/${tab}.html`);
    assert.ok(html.includes('rp-search-wrap'), `Missing search wrap in ${tab}.html`);
    assert.ok(html.includes('rp-search-clear-btn'), `Missing search clear button in ${tab}.html`);
    assert.ok(html.includes('rp-search-kbd-hint'), `Missing / hint in ${tab}.html`);
    assert.ok(html.includes(`id="${tab}-filters-toggle-btn"`), `Missing mobile Filters toggle in ${tab}.html`);
    assert.ok(html.includes(`id="${tab}-filters-panel"`), `Missing mobile Filters panel in ${tab}.html`);
    assert.ok(html.includes(`id="${tab}-filters-active-count"`), `Missing active count badge in ${tab}.html`);
  }
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');
  const commJs = read('src/features/communityAndAnalytics.js');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(evalJs.includes('export function syncCatalogSearchClearBtn'));
  assert.ok(evalJs.includes('export function clearCatalogSearch'));
  assert.ok(evalJs.includes('export function toggleCatalogFiltersDrawer'));
  assert.ok(evalJs.includes('export function updateCatalogMobileFilterCount'));
  assert.ok(evalJs.includes('export function announceCatalogResultCount'));
  assert.ok(evalJs.includes('export function getBatchEnrollPreviewHint'));
  assert.ok(evalJs.includes("rp-sr-catalog-announcer") && evalJs.includes('aria-live'));
  assert.ok(evalJs.includes('_ensureCatalogSearchSlashShortcut'));
  assert.ok(evalJs.includes('getBatchEnrollPreviewHint('));
  assert.ok(videoJs.includes('getBatchEnrollPreviewHint('));
  assert.ok(cbtJs.includes('getBatchEnrollPreviewHint('));
  assert.ok(commJs.includes('_rpLastModalTriggerEl'));
  assert.ok(polishCss.includes('.rp-mobile-filters-toggle-btn') && polishCss.includes('.rp-batch-preview-hint') && polishCss.includes('.rp-sr-only'));
});

test('GitHub Pages anti-blank-screen guards and Turn 9 UX improvements are wired (skipping #2, #12, #13)', () => {
  const indexHtml = read('index.html');
  const mainTs = read('src/main.ts');
  const swJs = read('public/sw.js');
  const helperJs = read('src/utils/catalogUxHelpers.js');
  const dashHtml = read('src/templates/views/dashboard.html');
  const vcHtml = read('src/templates/views/videocourse.html');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const polishCss = read('src/styles/theme-polish.css');

  // Anti-freeze / anti-blank-screen guards for GitHub Pages + GAS
  assert.ok(indexHtml.includes('rp-boot-recovery-box') && indexHtml.includes('rp-boot-recover-btn'));
  assert.ok(mainTs.includes('vite:preloadError') && mainTs.includes('rp_preload_reload_once'));
  assert.ok(mainTs.includes("./utils/catalogUxHelpers.js"));
  assert.ok(swJs.includes('NAVIGATE_NETWORK_TIMEOUT_MS = 1800'));

  // Implemented UX helpers & UI hooks (#1, #3, #4, #5, #6, #7, #8, #9, #10, #11, #14, #15)
  assert.ok(helperJs.includes('rp_unattempted_only_v1') && helperJs.includes('toggleUnattemptedOnlyFilter'));
  assert.ok(helperJs.includes('rp_recent_items_v1') && helperJs.includes('renderDashboardContinueStrip'));
  assert.ok(helperJs.includes('rp_saved_bookmarks_v1') && helperJs.includes('renderSaveBookmarkButtonHtml'));
  assert.ok(helperJs.includes('rp_daily_goal_v1') && helperJs.includes('renderDashboardDailyGoalRing'));
  assert.ok(helperJs.includes('rp_vc_audio_only_default_v1') && helperJs.includes('isVideoAudioOnlyDefault'));
  assert.ok(helperJs.includes('rp-audio-best-score-chip') && helperJs.includes('renderAudioBestScoreChipInPlayer'));
  assert.ok(helperJs.includes('renderCatalogRetryState') && helperJs.includes('rp-back-to-top-btn'));
  assert.ok(dashHtml.includes('rp-dashboard-personal-hub') && dashHtml.includes('rp-dashboard-goal-body') && dashHtml.includes('rp-dashboard-continue-body'));
  assert.ok(vcHtml.includes('videocourse-audio-only-default-chk'));

  // All 7 tabs have mobile active filter chips, sort select, and sticky subtab bar
  const tabs = ['audio', 'pdf', 'pitman', 'words', 'learningtyping', 'cbttest', 'videocourse'];
  for (const tab of tabs) {
    const html = read(`src/templates/views/${tab}.html`);
    assert.ok(html.includes(`id="${tab}-mobile-active-chips"`), `Missing mobile active chips in ${tab}.html`);
    assert.ok(html.includes('rp-sticky-subtabs'), `Missing sticky subtabs in ${tab}.html`);
    const sortId = tab === 'learningtyping' ? 'learning-passages-sort-select' : `${tab}-sort-select`;
    assert.ok(html.includes(`id="${sortId}"`), `Missing sort select in ${tab}.html`);
  }

  // Wiring in feature modules & window exports
  assert.ok(evalJs.includes('window.getAttemptSummaryForItem = getAttemptSummaryForItem'));
  assert.ok(evalJs.includes('window.getCatalogEnrollmentFilter = getCatalogEnrollmentFilter'));
  assert.ok(evalJs.includes('applyCatalogExtraFiltersAndSort('));
  assert.ok(evalJs.includes('renderCatalogRetryState('));
  assert.ok(evalJs.includes('renderSaveBookmarkButtonHtml('));
  assert.ok(evalJs.includes('renderDashboardDailyGoalRing'));
  assert.ok(videoJs.includes('isVideoAudioOnlyDefault') && videoJs.includes('studioEntries.sort'));
  assert.ok(cbtJs.includes('applyCatalogExtraFiltersAndSort(') && cbtJs.includes('renderCatalogRetryState('));
  assert.ok(mediaJs.includes('recordRecentOpenedItem') && mediaJs.includes('renderAudioBestScoreChipInPlayer'));
  // #8 Words keyboard/swipe already active
  assert.ok(mediaJs.includes('touchstart') && mediaJs.includes('ArrowRight'));
  assert.ok(polishCss.includes('.rp-dash-personal-hub') && polishCss.includes('.rp-back-to-top-btn') && polishCss.includes('.rp-sticky-subtabs'));

  // Verify explicitly skipped items #2, #12, #13 were NOT added
  assert.ok(!helperJs.includes('rp_last_subtab_resume'));
  assert.ok(!helperJs.includes('shareScorecardImage'));
  assert.ok(!helperJs.includes('cbtShortcutOverlay'));
});

test('Turn 10 student-portal enhancements are wired with zero state stored in HTML (skipping #5, #9)', () => {
  const enhJs = read('src/utils/studentPortalEnhancements.js');
  const mainTs = read('src/main.ts');
  const authJs = read('src/features/authAndNavigation.js');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const cbtJs = read('src/features/cbtArena.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(mainTs.includes("./utils/studentPortalEnhancements.js"));
  // #1 Connectivity banner + #2 12s slow-backend timeout guard
  assert.ok(enhJs.includes('updateLiveConnectivityBanner') && enhJs.includes('rp-net-status-banner'));
  assert.ok(enhJs.includes('startSlowBackendGuard') && enhJs.includes('12000'));
  assert.ok(authJs.includes("startSlowBackendGuard('login')") && authJs.includes("clearSlowBackendGuard('login')"));
  assert.ok(evalJs.includes("startSlowBackendGuard('submit')") && evalJs.includes("clearSlowBackendGuard('submit')"));
  assert.ok(cbtJs.includes("startSlowBackendGuard('cbt-submit')") && cbtJs.includes("clearSlowBackendGuard('cbt-submit')"));

  // #3 Weekly sparkline + #4 Streaks + #15 First-time 3-step checklist
  assert.ok(enhJs.includes('computeStudyStreaks') && enhJs.includes('_buildWeeklySparklineSvg'));
  assert.ok(enhJs.includes('rp-onboard-checklist-card') && enhJs.includes('dismissOnboardingChecklist'));
  assert.ok(evalJs.includes('renderDashboardInsightsAndChecklist'));

  // #6 Optional 3-2-1 cue + #7 Audio speed/volume prefs
  assert.ok(enhJs.includes('runOptional321CueThen') && enhJs.includes('rp_dictation_321_cue_v1'));
  assert.ok(enhJs.includes('bindAudioPrefsToElement') && enhJs.includes('rp_audio_prefs_v1'));
  assert.ok(mediaJs.includes('runOptional321CueThen') && mediaJs.includes('cancel321Cue'));

  // #8 Mistake filter + #10 PDF resume + #11 Video speed/resume
  assert.ok(enhJs.includes('applyScorecardMistakeFilter') && enhJs.includes('rp-sc-mistake-filter-bar'));
  assert.ok(enhJs.includes('savePdfLastPage') && enhJs.includes('getSavedPdfResumePage') && mediaJs.includes('getSavedPdfResumePage(') && mediaJs.includes('savePdfLastPage('));
  assert.ok(enhJs.includes('attachVideoSpeedAndResume') && mediaJs.includes('attachVideoSpeedAndResume(') && mediaJs.includes('saveVideoSpeedPref('));

  // #12 CBT section-jump pills + #13 Flagged Only review + #14 Font-size presets
  assert.ok(cbtJs.includes('rp-cbt-sec-pill') && cbtJs.includes('updateCbtFlaggedReviewButton'));
  assert.ok(enhJs.includes('updateCbtFlaggedReviewButton') && enhJs.includes('rp-cbt-flagged-jump-btn'));
  assert.ok(enhJs.includes('applyReadingPreset') && enhJs.includes('rp_reading_preset_v1'));
  assert.ok(polishCss.includes('.rp-net-status-banner') && polishCss.includes('.rp-mf-bar') && polishCss.includes('.rp-read-preset-bar'));

  // Zero-HTML-storage check: no hidden inputs or data-* state attributes created in studentPortalEnhancements.js
  assert.ok(!enhJs.includes('type="hidden"') && !enhJs.includes("type='hidden'"));
  assert.ok(!enhJs.includes('dataset.') && !enhJs.includes('setAttribute(\'data-'));

  // Skipped items #5 (Audio WPM quick chips) and #9 (60s warm-up drill) NOT added
  assert.ok(!enhJs.includes('warmupDrill') && !enhJs.includes('audioWpmQuickChips'));
});

test('Turn 11 requested items (#7, #8, #9, #11, #14) are implemented with zero HTML storage', () => {
  const enhJs = read('src/utils/studentPortalEnhancements.js');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const polishCss = read('src/styles/theme-polish.css');

  // #7 Today vs 7-Day Avg delta badge
  assert.ok(enhJs.includes('Today vs. 7-day avg:') && enhJs.includes('rp-delta-pill'));
  // #8 CBT question time-spent >2x avg indicator
  assert.ok(evalJs.includes('overallAvgQTimeSec') && evalJs.includes('rp-cbt-slow-q-badge'));
  // #9 CBT post-exam review filter (All / Wrong / Skipped / Correct + empty state)
  assert.ok(evalJs.includes("filterHistoryCbtReviewCards('skipped', this)") && evalJs.includes('rp-history-cbt-filter-empty'));
  // #11 Pitman exercise completion checkmark
  assert.ok(evalJs.includes('rp-pitman-done-check') && evalJs.includes("card.classList.add('is-practiced')"));
  // #14 Auto-clear stale offline drafts (>14 days old)
  assert.ok(enhJs.includes('pruneStaleOfflineDrafts(14)') && enhJs.includes('rp_active_cbt_autosave_v1') && enhJs.includes('rp_active_test_autosave_v1'));
  // Ensure queue of real pending submissions is never pruned as a stale draft
  assert.ok(enhJs.includes("k !== 'steno_pending_submission'"));
  assert.ok(polishCss.includes('.rp-delta-pill') && polishCss.includes('.rp-cbt-slow-q-badge') && polishCss.includes('.rp-pitman-done-check'));
});

test('Turn 12 requested items (#5, #10, #11, #15) are implemented with zero HTML storage', () => {
  const evalJs = read('src/features/typingAndEvaluation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const polishCss = read('src/styles/theme-polish.css');

  // #5 Real typing stamina / fatigue summary (only shown for >= 2 sampled minutes)
  assert.ok(evalJs.includes('recordTypingStaminaProgress') && evalJs.includes('finalizeTypingStaminaSummary'));
  assert.ok(evalJs.includes('if (samples.length < 2)') && evalJs.includes('rp-stamina-strip'));
  assert.ok(evalJs.includes('Fastest: Min') && evalJs.includes('Slowest: Min'));

  // #10 PDF Fit Width / Fit Page toggle
  assert.ok(mediaJs.includes("rp_pdf_fit_mode_v1") && mediaJs.includes('export function togglePdfFitMode'));
  assert.ok(mediaJs.includes("pdfFitMode === 'width' ? fitWidthScale : Math.min(fitWidthScale, fitHeightScale)"));
  assert.ok(mediaJs.includes('id="rp-pdf-fit-mode-btn"'));

  // #11 Video -10s / +10s quick skip for HTML5 + double-tap left/right gesture for both players
  assert.ok(mediaJs.includes('mountHtml5VideoSkipControls') && mediaJs.includes('rp-html5-skip-bar'));
  assert.ok(mediaJs.includes('window.skipActiveRefVideoByOffset') && mediaJs.includes('bindVideoDoubleTapSeek(playerHost)'));
  assert.ok(mediaJs.includes('showVideoSkipRipple') && mediaJs.includes('rp-vid-tap-ripple'));

  // #15 Escape inside any of the 7 catalog search boxes clears only search text
  assert.ok(evalJs.includes("ev.key === 'Escape'") && evalJs.includes('clearCatalogSearch(target.id, matchedEntry[0])'));

  // CSS styles present
  assert.ok(
    polishCss.includes('.rp-pdf-fit-btn') &&
    polishCss.includes('.rp-html5-skip-bar') &&
    polishCss.includes('.rp-vid-tap-ripple') &&
    polishCss.includes('.rp-stamina-strip')
  );
});

test('UX Polish Batch: Inline rule pickers (no fullscreen), Tools metrics chips, Finger Guide landscape & next-line auto-scroll, Passages gap & centered footer controls', () => {
  const modalsHtml = read('src/templates/modals/core-modals.html');
  const ltHtml = read('src/templates/views/learningtyping.html');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const examsCss = read('src/styles/exams.css');
  const layoutCss = read('src/styles/layout.css');
  const polishCss = read('src/styles/theme-polish.css');

  // 1 & 5. Fullscreen removed from Daily Typing Step 2 rule picker & Uploaded Passages rule modal
  assert.ok(!evalJs.includes('typing-step2-open-fs-btn'));
  assert.ok(!modalsHtml.includes('rp-exit-fs-btn" onclick="togglePortalFullscreen()" title="Exit Fullscreen (F11)'));
  assert.ok(!videoJs.includes("enterImmersiveFullscreenLock('learning-rule-modal')"));
  assert.ok(examsCss.includes('#learning-ephemeral-rule-modal > .modal-content'));
  assert.ok(!examsCss.includes('#typing-step-2.rp-eval-rule-fs-open'));

  // 2 & 7. Words, Characters & WPM moved from active test header into compact Tools drawer chips
  assert.ok(!modalsHtml.includes('id="test-header-live-progress"'));
  assert.ok(!modalsHtml.includes('id="test-header-inline-words"'));
  assert.ok(!modalsHtml.includes('id="test-header-inline-wpm"'));
  assert.ok(!evalJs.includes('test-header-inline-words'));
  assert.ok(!mediaJs.includes('test-header-inline-words'));
  assert.ok(modalsHtml.includes('rp-tools-bar-inner') && modalsHtml.includes('rp-tool-stat-chip'));
  assert.ok(examsCss.includes('.rp-tool-stat-chip'));

  // 3. Finger Guide telemetry containment, landscape visibility & reliable next-line auto-scroll
  assert.ok(ltHtml.includes('rp-telemetry-tile-wide') && ltHtml.includes('rp-telemetry-tile-next'));
  assert.ok(layoutCss.includes('.rp-telemetry-tile-wide') && examsCss.includes('#learning-studio-workspace-split.rp-learning-split-side'));
  assert.ok(!examsCss.includes('#learning-studio-screen-practice.rp-practice-fs-on .rp-learning-telemetry-grid {\n      display: none !important;'));
  assert.ok(videoJs.includes('getBoundingClientRect()') && videoJs.includes('nextLineBuffer'));

  // 4. Uploaded Passages header no longer uses vertical 220px flex-basis gap & hides empty subtab shell
  assert.ok(ltHtml.includes('class="rp-learning-passages-title-wrap" style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 auto;"'));
  assert.ok(layoutCss.includes('.rp-learning-passages-title-wrap'));
  assert.ok(videoJs.includes("subtabShell.style.display = 'none'"));

  // 6. Active test footer controls (Exit / Pause / Submit) balanced & centered across viewports
  assert.ok(modalsHtml.includes('id="active-test-footer-actions"'));
  assert.ok(!modalsHtml.includes('id="active-test-footer-left-group"'));
  assert.ok(!modalsHtml.includes('margin-left: auto;" onclick="submitStenoTest'));
  assert.ok(polishCss.includes('#active-test-modal #active-test-footer-actions'));
});

test('Portrait Finger Guide keeps user input visible, Uploaded Passages subtabs render, and CBT mobile/toolbar clutter is removed', () => {
  const ltHtml = read('src/templates/views/learningtyping.html');
  const cbtHtml = read('src/templates/views/cbttest.html');
  const examsCss = read('src/styles/exams.css');
  const layoutCss = read('src/styles/layout.css');
  const videoJs = read('src/features/videoAndTutor.js');
  const cbtJs = read('src/features/cbtArena.js');

  // 1. Finger Guide portrait mode: workspace split and #learning-user-input never collapse in vertical flex
  assert.ok(ltHtml.includes('id="learning-user-input"') && ltHtml.includes('display: block; flex: 0 0 auto;'));
  assert.ok(examsCss.includes('#learning-studio-screen-practice.rp-practice-fs-on > * {\n      flex-shrink: 0 !important;'));
  assert.ok(examsCss.includes('#learning-studio-screen-practice.rp-practice-fs-on #learning-user-input {\n      display: block !important;\n      visibility: visible !important;\n      opacity: 1 !important;'));
  assert.ok(layoutCss.includes('#learning-studio-screen-practice #learning-user-input {\n    display: block !important;\n    visibility: visible !important;\n    opacity: 1 !important;'));

  // 2. Uploaded Passages subtabs include real material Subtab categories & render whenever passages exist
  assert.ok(videoJs.includes("portalState.adminData && Array.isArray(portalState.adminData.subtabs)"));
  assert.ok(videoJs.includes("isMaterialTypeMatch(stbType, 'learningtyping')"));
  assert.ok(videoJs.includes('if (cnt > 0 && !subtabMap.has(low))'));
  assert.ok(videoJs.includes('if (subtabList.length > 1 || allExercises.length > 0)'));
  assert.ok(videoJs.includes('enhanceScrollableSubtabStrip(subtabBar);'));

  // 3.1 Mobile CBT hides bottom Submit Section & Submit Test (already in palette)
  assert.ok(examsCss.includes('#cbt-active-interface #cbt-bottom-submit-section-btn,\n  #cbt-active-interface #cbt-bottom-submit-test-btn {\n    display: none !important;\n  }'));
  assert.ok(cbtJs.includes('const isMobileViewport = typeof window !== \'undefined\' && window.innerWidth <= 1023;'));
  assert.ok(cbtJs.includes('(!isMobileViewport && showSecSubmit && paletteCollapsed)'));
  assert.ok(cbtJs.includes('(!isMobileViewport && (isSscDesktopTheme || paletteCollapsed))'));

  // 3.2 CBT Tools drawer removes Admin Rule: Section Locked & Default Paper Lang
  assert.ok(!cbtHtml.includes('id="cbt-sectional-lock-sim-btn"'));
  assert.ok(!cbtHtml.includes('Admin Rule: Section Locked'));
  assert.ok(!cbtHtml.includes('Default Paper Lang:'));
  assert.ok(!cbtHtml.includes('id="cbt-lang-select"'));

  // 3.3 CBT section bar pill shows only total question count (${secCount} Qs), no attempted or left counts
  assert.ok(cbtJs.includes('const progPill = `<span class="rp-cbt-sec-pill mono-num" title="${secCount} Question${secCount === 1 ? \'\' : \'s\'}">${secCount} Qs</span>`;'));
  assert.ok(!cbtJs.includes('${secAnswered}/${secCount}'));
  assert.ok(!cbtJs.includes('${secLeft} left'));
});

test('Pitman fullscreen launch, in-card full rule toggle, stripped rule clutter, and non-clipping Live Test cards', () => {
  const evalJs = read('src/features/typingAndEvaluation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const commJs = read('src/features/communityAndAnalytics.js');
  const enhJs = read('src/utils/studentPortalEnhancements.js');
  const apiJs = read('src/features/apiAndCore.js');
  const modalsHtml = read('src/templates/modals/core-modals.html');
  const examsCss = read('src/styles/exams.css');
  const polishCss = read('src/styles/theme-polish.css');

  // 1. Pitman Book mobile zoom controls & F11 fullscreen preserved across Transcribe -> startPitmanTest
  assert.ok(evalJs.includes('rp-pitman-zoom-controls') && evalJs.includes('rp-pitman-zoom-btn'));
  assert.ok(evalJs.includes("const isMobilePortraitNow = window.innerWidth <= 768 && window.innerHeight > window.innerWidth;"));
  assert.ok(examsCss.includes('#active-test-modal .rp-pitman-zoom-controls .rp-pitman-zoom-btn'));
  assert.ok(examsCss.includes('.rp-pitman-plate-head {\n        display: flex !important;') && examsCss.includes('z-index: 3 !important;'));
  assert.ok(evalJs.includes("window._rpUserExitedCbtFullscreen = false;\n        window.requestExamNativeFullscreen(true);"));
  assert.ok(evalJs.includes("window.enterImmersiveFullscreenLock('active-test-modal');"));
  assert.ok(mediaJs.includes('window._rpTransitioningToActiveExam = true;') && mediaJs.includes('await startPitmanTest('));
  assert.ok(commJs.includes('if (!stillActive && !window._rpTransitioningToActiveExam)'));

  const openRuleStart = mediaJs.indexOf('window.openTranscribeExamSelector = function');
  const openRuleSlice = mediaJs.slice(openRuleStart, mediaJs.indexOf('let expandedTranscribeRuleKey', openRuleStart));
  assert.ok(openRuleSlice.includes('window.requestExamNativeFullscreen(true);'));
  assert.ok(!openRuleSlice.includes('window.requestExamNativeFullscreen(false);'));

  // 2. View Full Rule & full parameters live inside each evaluation card only (transcribe, typing, ephemeral)
  assert.ok(mediaJs.includes('rp-card-view-rule-btn') && mediaJs.includes('rp-card-full-rule-details'));
  assert.ok(mediaJs.includes('View Full Rule') && mediaJs.includes('Hide Full Rule'));
  assert.ok(mediaJs.includes('${isExpanded ? `') && mediaJs.includes('buildCompleteRuleDetailsGridHtml(k, r)'));
  assert.ok(evalJs.includes('expandedTypingRuleKey') && evalJs.includes('expandedEphRuleKey'));
  assert.ok(examsCss.includes('.rp-card-view-rule-btn') && examsCss.includes('.rp-card-full-rule-details'));
  assert.ok(examsCss.includes('align-items: start !important;'));

  // 3. Useless rule selection clutter removed
  assert.ok(!modalsHtml.includes('id="transcribe-rule-mode-pill"'));
  assert.ok(!modalsHtml.includes('id="transcribe-rule-match-count"'));
  assert.ok(!modalsHtml.includes('id="transcribe-rule-passage-stats"'));
  assert.ok(!modalsHtml.includes('id="transcribe-rule-passage-subtitle"'));
  assert.ok(!modalsHtml.includes('id="transcribe-rule-filter-select"'));
  assert.ok(!modalsHtml.includes('id="transcribe-rule-sort-select"'));
  assert.ok(!enhJs.includes('rp-read-preset-transcribe'));

  // 4. Live Test card text wrapping prevents clipping of Words, Strokes, Exam Duration, and LIVE Ends in
  assert.ok(mediaJs.includes('rp-lt-status-pill') && mediaJs.includes('rp-lt-metric-chip'));
  assert.ok(mediaJs.includes("Words</span>") && mediaJs.includes("Strokes</span>"));
  assert.ok(polishCss.includes('#dedicated-livetests-grid > .rp-lt-card .rp-lt-metric-chip') && polishCss.includes('white-space: normal !important;'));
  assert.ok(polishCss.includes('.rp-live-reminder-card .rp-live-reminder-timer'));

  // 5. Stenography Step 1 audio loading status clearance & Play ready-gate preserved
  assert.ok(apiJs.includes('readResponseWithProgress') && apiJs.includes('isLowDataConnection') && apiJs.includes('setDictationAudioLoadingState'));
  assert.ok(mediaJs.includes('_syncVerifyStatusWhenAudioReady') && mediaJs.includes('_attachDictationAudioReadyGate'));
  assert.ok(mediaJs.includes("dictAudioEl.addEventListener('canplaythrough', _syncVerifyStatusWhenAudioReady);"));
});

test('4 Structured Training Tracks prevent card/track/pill clipping and non-admin grammar/labels are consistent', () => {
  const authHtml = read('src/templates/views/auth.html');
  const authJs = read('src/features/authAndNavigation.js');
  const polishCss = read('src/styles/theme-polish.css');
  const viewsCss = read('src/styles/views.css');
  const cbtHtml = read('src/templates/views/cbttest.html');
  const cbtJs = read('src/features/cbtArena.js');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const dashHtml = read('src/templates/views/dashboard.html');
  const permsTs = read('src/utils/permissions.ts');

  // 1. 4 Structured Training Tracks: full text wrapping, dynamic card width metrics, status bar, keyboard nav, no edge clipping
  assert.ok(authHtml.includes('id="rp-showcase-status-bar"'));
  assert.ok(authHtml.includes('Batch monitor discussions'));
  assert.ok(!authHtml.includes('Batch monitor comms'));
  assert.ok(authJs.includes('function _syncShowcaseCardMetrics('));
  assert.ok(authJs.includes('function _getShowcaseCardStep('));
  assert.ok(authJs.includes("e.key === 'ArrowLeft'") && authJs.includes("e.key === 'ArrowRight'"));
  assert.ok(polishCss.includes('white-space: normal;\n    overflow: visible;\n    text-overflow: clip;'));
  assert.ok(polishCss.includes('--rp-showcase-card-w'));
  assert.ok(polishCss.includes('scroll-snap-align: center;'));
  assert.ok(viewsCss.includes('overflow: visible;') && viewsCss.includes('overflow-wrap: break-word;'));

  // 2. Non-admin grammar, punctuation, and label consistency fixes
  assert.ok(cbtHtml.includes('Total Questions Answered <span>(All Parts)</span>:'));
  assert.ok(cbtHtml.includes('Question: 1'));
  assert.ok(!cbtHtml.includes('Question : 1'));
  assert.ok(cbtJs.includes('`Question: ${activeCbtQIndex + 1}'));
  assert.ok(!cbtJs.includes('No evaluation rule is there'));
  assert.ok(evalJs.includes('Detailed Test Comparison: ${examNameVal}'));
  assert.ok(!evalJs.includes('No evaluation rule is there'));
  assert.ok(mediaJs.includes("showToast('No evaluation rules available');"));
  assert.ok(dashJs.includes('formatDisplayBatchName') && dashJs.includes("`User ID: ${portalState.currentUser.userId || '-'}`"));
  assert.ok(dashHtml.includes('Typing for Beginners'));
  assert.ok(!dashHtml.includes('Touch-Typing Test'));
  assert.ok(permsTs.includes('Free Batch (RP-Trial)'));
});

test('Admin single-row pagination, responsive Maintenance grid, User role alerts toggle, 1-click CBT issue report, and mobile Attendance batch filter', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const adminCss = read('src/styles/admin.css');
  const polishCss = read('src/styles/theme-polish.css');
  const compCss = read('src/styles/components.css');
  const commJs = read('src/features/communityAndAnalytics.js');
  const authJs = read('src/features/authAndNavigation.js');
  const evalJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  // 1. Security & Logs, Subtab Manager, Leaderboard (+ other admin tabs) pagination keep Previous & Next on 1 row across CSS cascade
  assert.ok(adminHtml.includes('id="logs-page-indicator" class="rp-admin-page-indicator"'));
  assert.ok(adminHtml.includes('id="admin-subtabs-page-indicator" class="rp-admin-page-indicator"'));
  assert.ok(adminHtml.includes('id="admin-leaderboard-page-indicator" class="rp-admin-page-indicator"'));
  assert.ok((adminHtml.match(/class="rp-admin-pagination-bar"/g) || []).length >= 7);
  assert.ok(adminCss.includes('#view-admin .card > div.rp-admin-pagination-bar') && adminCss.includes('flex-wrap: nowrap !important;'));
  assert.ok(compCss.includes('.card > div:has(> .btn):not(.rp-admin-pagination-bar)'));
  assert.ok(polishCss.includes('.app-view .card > div[style*="display: flex"]:not(.rp-admin-pagination-bar)'));
  assert.ok(polishCss.includes('#view-admin .card > div.rp-admin-pagination-bar') && polishCss.includes('#view-admin .rp-admin-pagination-bar > .btn'));
  assert.ok(commJs.includes('class="rp-admin-pagination-bar"'));

  // 2. Site & Per-Tab Maintenance layout uses responsive grids without 300% overflow
  assert.ok(adminHtml.includes('id="admin-banner-maintenance-card"') && adminHtml.includes('class="rp-maint-fields-grid"'));
  assert.ok(adminHtml.includes('class="rp-maint-tabs-grid"'));
  assert.ok(!adminHtml.includes('minmax(min(100%, 340px), 1.4fr) repeat(2, minmax(min(100%, 190px), 1fr))'));
  assert.ok(adminCss.includes('.rp-maint-fields-grid') && adminCss.includes('.rp-maint-tabs-grid'));

  // 3. User / Student Alert ON/OFF control wired across UI (Card 1 + Card 6B auto-save), portal notifications, and GAS email dispatchers
  assert.ok(adminHtml.includes('id="suite-user-all-alerts-toggle"') && adminHtml.includes('id="suite-user-all-alerts-badge"'));
  assert.ok(adminHtml.includes('id="role-alert-user-enabled"') && adminHtml.includes('id="role-alert-user-badge"'));
  assert.ok(adminHtml.includes('id="role-alert-user-weeklyReportEmail"') && adminHtml.includes('id="role-alert-user-liveTestEmail"'));
  assert.ok(adminHtml.includes('id="role-alert-user-accountLifecycleEmail"') && adminHtml.includes('id="role-alert-user-portalAlerts"'));
  assert.ok(commJs.includes('ALERT_USER_ENABLED') && commJs.includes('scheduleRoleAlertAutoSave'));
  assert.ok(commJs.includes('suite-user-all-alerts-toggle') && commJs.includes('suite-user-all-alerts-badge'));
  assert.ok(authJs.includes("else if (roleLow === 'user' || roleLow === 'student' || roleLow === 'member' || !roleLow) roleKey = 'user';"));
  assert.ok(codeGs.includes("'ALERT_USER_ENABLED': ['user', 'enabled']"));
  assert.ok(codeGs.includes("if (!rk || rk === 'student' || rk === 'member') rk = 'user';"));
  assert.ok(codeGs.includes('allowUserWeeklyEmail') && codeGs.includes('allowUserLiveTestEmail') && codeGs.includes('allowUserAcctEmail'));
  assert.ok(codeGs.includes('roleAlertCfgSingle') && codeGs.includes('allowWelcomeEmailCsv'));

  // 4. 1-Click CBT Question / Answer Key Issue Report inside post-exam review cards (+ closes active CBT overlay cleanly)
  assert.ok(evalJs.includes('rp-cbt-report-q-btn') && evalJs.includes('Report Question / Answer Key'));
  assert.ok(evalJs.includes('window.reportCbtQuestionIssue = function(qIdx)'));
  assert.ok(evalJs.includes('window._activeCbtReviewReportContext') && evalJs.includes("navigateTo('feedback', true, true)"));
  assert.ok(evalJs.includes("exitImmersiveFullscreenLock('cbt-exam')") && evalJs.includes('ensureHelpDeskFeedbackFormVisible'));
  assert.ok(evalJs.includes("const targetVal = 'Exam / Evaluation Rule Query'"));

  // 5. Attendance tab batch filter box before Refresh clearly responsive on mobile
  assert.ok(adminHtml.includes('id="admin-attendance-batch-filter" class="form-control rp-att-batch-select"'));
  assert.ok(adminCss.includes('.rp-att-batch-select') && adminCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'));
});



