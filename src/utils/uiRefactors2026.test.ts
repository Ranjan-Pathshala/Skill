import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WEAK_VAULT_STOPWORDS,
  isCommonWeakVaultWord,
  stripRedundantWeakSourcePrefix,
  buildMasteryDrillPassage,
  computeWordsQuickJumpIntervals,
} from './enterpriseHelpers';
import {
  classifyUniversalResourceUrl,
  classifyExternalPortalLinkLabel,
} from './mediaProxy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const readSrc = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

test('WEAK_VAULT_STOPWORDS and isCommonWeakVaultWord accurately filter filler words', () => {
  assert.ok(WEAK_VAULT_STOPWORDS.has('the'));
  assert.equal(isCommonWeakVaultWord('the'), true);
  assert.equal(isCommonWeakVaultWord('AND,'), true);
  assert.equal(isCommonWeakVaultWord('a'), true);
  assert.equal(isCommonWeakVaultWord('parliamentary'), false);
  assert.equal(isCommonWeakVaultWord('jurisdiction'), false);
});

test('stripRedundantWeakSourcePrefix collapses duplicate test-source prefixes cleanly', () => {
  assert.equal(
    stripRedundantWeakSourcePrefix('Audio Test · Audio Dictation: Parliamentary Debate 01', 'audio'),
    'Audio Dictation: Parliamentary Debate 01'
  );
  assert.equal(
    stripRedundantWeakSourcePrefix('Pitman Test · Pitman Book: Exercise 42', 'pitman'),
    'Pitman Book: Exercise 42'
  );
  assert.equal(
    stripRedundantWeakSourcePrefix('Typing Test · Typing: Matter 05', 'typing'),
    'Typing: Matter 05'
  );
  assert.equal(
    stripRedundantWeakSourcePrefix('Audio Test · SpecialPassage', 'audio'),
    'Audio Test · SpecialPassage'
  );
  assert.equal(
    stripRedundantWeakSourcePrefix('', 'pitman'),
    'Pitman Shorthand'
  );
});

test('buildMasteryDrillPassage excludes stopwords by default and builds varied non-boilerplate sentences', () => {
  const res = buildMasteryDrillPassage(['the', 'and', 'constitutional', 'jurisdiction', 'amendment', 'of']);
  assert.deepEqual(res.focusWords, ['constitutional', 'jurisdiction', 'amendment']);
  assert.equal(res.skippedCommonWords, 3);
  assert.ok(res.passage.includes('constitutional'));
  assert.ok(res.passage.includes('jurisdiction'));
  assert.ok(res.passage.includes('amendment'));
  assert.ok(!res.passage.includes('were carefully examined under'), 'Should use varied templates rather than single repeating sentence');

  const withStopwords = buildMasteryDrillPassage(['the', 'parliament'], { excludeCommonWords: false });
  assert.deepEqual(withStopwords.focusWords, ['the', 'parliament']);
  assert.equal(withStopwords.skippedCommonWords, 0);
});

test('computeWordsQuickJumpIntervals returns evenly spaced human milestones for large dictionaries', () => {
  assert.deepEqual(computeWordsQuickJumpIntervals(8904), [1, 1000, 2500, 5000, 7500, 8904]);
  assert.deepEqual(computeWordsQuickJumpIntervals(12), []);
});

test('Weak Vault, Mastery Drill, Live Screens, and Words Viewer fixes are wired cleanly', () => {
  const weakJs = readSrc('features/weakVaultAndPlanner.js');
  const dashJs = readSrc('features/dashboardAndProfile.js');
  const evalJs = readSrc('features/typingAndEvaluation.js');
  const mediaJs = readSrc('features/mediaAndDictation.js');
  const coreModals = readSrc('templates/modals/core-modals.html');
  const apiJs = readSrc('features/apiAndCore.js');

  // Part 8: Weak Vault & Mastery Drill
  assert.ok(dashJs.includes('Most Missed Word') && dashJs.includes('Correct Repetitions'));
  assert.ok(dashJs.includes('weak-vault-hide-stopwords-chk'));
  assert.ok(weakJs.includes('rp-drill-compact-split') && weakJs.includes('rp-drill-focus-word'));
  assert.ok(weakJs.includes('rp-vault-row-delete-btn'));
  assert.ok(weakJs.includes('lastReachedPairIdx'));
  assert.ok(evalJs.includes('detectedMistakeWordsInTest.filter((mk) => !mk.unreached)'));
  assert.ok(apiJs.includes("pill.style.display = 'none'") && apiJs.includes('window.isPortalDataLoading = false'));

  // Part 4 & 5: Reading time back navigation & Live screens
  assert.ok(mediaJs.includes('backToDictationRoomFromReadingPhase'));
  assert.ok(!mediaJs.includes('startAudioDictationTest('), 'Must use valid startAudioDictationTestById');
  assert.ok(evalJs.includes('setTestPhotoZoomPercent'));
  assert.ok(!coreModals.includes('(1-Space)'));

  // Part 7: Words Viewer confined watermark & jump popover & Asked Outlines count badge ID
  assert.ok(coreModals.includes('embedded-image-jump-popover') && coreModals.includes('embedded-image-frame'));
  assert.ok(coreModals.includes('Show Bar'));
  const commJs = readSrc('features/communityAndAnalytics.js');
  assert.ok(commJs.includes("getElementById('words-outline-req-count-badge')"));

  // Regression guard: inline template handlers must use window.portalState (never bare portalState)
  const audioHtml = readSrc('templates/views/audio.html');
  assert.ok(audioHtml.includes('window.portalState'));
  assert.ok(!/on[a-z]+\s*=\s*"[^"]*(?<!window\.)\bportalState\./i.test(audioHtml));
});

test('External resource classifier & portal CTA labels classify Telegram channels, groups, and websites cleanly', () => {
  assert.equal(classifyUniversalResourceUrl('https://t.me/ranjanpathshala'), 'external');
  assert.equal(classifyUniversalResourceUrl('https://youtube.com/@ranjanpathshala'), 'external');
  assert.equal(classifyExternalPortalLinkLabel('https://t.me/ranjanpathshala', 'Daily Notice'), 'Join Telegram Channel');
  assert.equal(classifyExternalPortalLinkLabel('https://t.me/+abcXYZ123', 'Batch Doubts'), 'Join Telegram Group');
  assert.equal(classifyExternalPortalLinkLabel('https://t.me/steno_chat', 'Official Doubt Group'), 'Join Telegram Group');
  assert.equal(classifyExternalPortalLinkLabel('https://ranjanpathshala.example.com/notice', 'Results'), 'Visit Website');
});

test('Dashboard, Live Tests, Live Exam, Batch Monitor, Leaderboard & Footer refactors are wired cleanly', () => {
  const dashHtml = readSrc('templates/views/dashboard.html');
  const dashJs = readSrc('features/dashboardAndProfile.js');
  const liveHtml = readSrc('templates/views/livetests.html');
  const mediaJs = readSrc('features/mediaAndDictation.js');
  const coreModals = readSrc('templates/modals/core-modals.html');
  const adminJs = readSrc('features/adminPanel.js');
  const shellHtml = readSrc('templates/shell.html');
  const lbHtml = readSrc('templates/views/batch-leaderboard.html');
  const commJs = readSrc('features/communityAndAnalytics.js');
  const apiJs = readSrc('features/apiAndCore.js');
  const viewsCss = readSrc('styles/views.css');
  const polishCss = readSrc('styles/theme-polish.css');

  // Part 1: Dashboard
  assert.ok(viewsCss.includes('.rp-dash-carousel-blur-bg') && dashJs.includes('rp-dash-carousel-blur-bg'));
  assert.ok(dashJs.includes('toppers-scroll-right-fade'));
  assert.ok(!dashJs.includes('Test test'));
  assert.ok(dashHtml.includes('0 Homework Tasks') && !dashHtml.includes('Homeworks Uploaded'));
  assert.ok(dashHtml.includes('id="announcement-pagination-controls"'));

  // Part 2: Live Tests & Countdown Lobby
  assert.ok(mediaJs.includes('formatLiveTestScheduleWindow'));
  assert.ok(mediaJs.includes('Exit Lobby'));
  assert.ok(liveHtml.includes('rp-livetests-filter-bar') && liveHtml.includes('livetests-category-filter') && liveHtml.includes('livetests-scope-filter'));
  assert.ok(!liveHtml.includes('flex-wrap: nowrap'));

  // Part 3: Live Exam Mode & Reading Time
  assert.ok(polishCss.includes('#active-test-modal #active-test-footer-bar'));
  assert.ok(coreModals.includes('id="mandatory-reading-skip-btn"') && coreModals.includes('id="mandatory-reading-strict-note"'));
  assert.ok(!mediaJs.includes('2.00x YouTube Max') && !mediaJs.includes('YouTube 2x Cap'));

  // Part 4: Batch Monitor & Communication
  assert.ok(shellHtml.includes('Batch Monitor &amp; Communication'));
  assert.ok(dashJs.includes("label: 'Batch Monitor & Communication'"));
  assert.ok(adminJs.includes('across 3+ tests'));
  assert.ok(adminJs.includes('No queries yet'));
  assert.ok(adminJs.includes('Set Target'));
  assert.ok(adminJs.includes('feedDirectives'));
  assert.ok(!mediaJs.includes('class="btn btn-danger btn-sm" style="padding: 5px 8px; font-size: 11px;" onclick="deleteShorthandPadSubmission'));

  // Part 5: Batch Leaderboard & Global Footer
  assert.ok(lbHtml.includes('Ranks students within their respective batches'));
  assert.ok(commJs.includes('isFlaggedAttempt') && commJs.includes('Short / Capped'));
  assert.ok(commJs.includes('Allotted-Time Net WPM'));
  assert.ok(!commJs.includes('max-height:185px; overflow-y:auto;'));
  assert.ok(commJs.includes("toLocaleString('en-US')"));
  assert.ok(apiJs.includes("toLocaleString('en-US')"));
});

test('Profile, Enrolled Batches, Buy Plans, Fee History & Receipt Modal refactors are wired cleanly', () => {
  const profileHtml = readSrc('templates/views/profile.html');
  const enterpriseModals = readSrc('templates/modals/enterprise-modals.html');
  const coreModals = readSrc('templates/modals/core-modals.html');
  const dashJs = readSrc('features/dashboardAndProfile.js');
  const commJs = readSrc('features/communityAndAnalytics.js');
  const apiJs = readSrc('features/apiAndCore.js');
  const feesJs = readSrc('features/feesAndBilling.js');
  const permissionsTs = readSrc('utils/permissions.ts');
  const polishCss = readSrc('styles/theme-polish.css');
  const compCss = readSrc('styles/components.css');

  // Part 1: Profile & Parents Details
  assert.ok(profileHtml.includes('id="prof-password-confirm"'));
  assert.ok(dashJs.includes('prof-password-confirm'));
  assert.ok(profileHtml.includes('class="rp-perm-grid-2x2"'));
  assert.ok(profileHtml.includes('id="rp-perm-btn-notif"') && profileHtml.includes('id="rp-perm-btn-clip"'));
  assert.ok(commJs.includes('Enabled <i class="fa-solid fa-check"></i>') && commJs.includes("btn.classList.add('is-enabled')"));
  assert.ok(profileHtml.includes('Uses your own contact details by default unless you enter separate parent/guardian details below.'));
  assert.ok(!profileHtml.includes('id="prof-parent-fallback-badge"') && !profileHtml.includes('id="prof-parent-same-tick-box"'));
  assert.ok(profileHtml.includes('id="prof-parent-save-btn"') && profileHtml.includes('disabled onclick="saveParentDetailsFromProfile()"'));
  assert.ok(dashJs.includes('window.updateParentDetailsSaveButtonState = updateParentDetailsSaveButtonState'));

  // Part 2: Enrolled Batches & Floating Sync Pill
  assert.ok(feesJs.includes('window.openEnrolledBatchWorkspace = function'));
  assert.ok(feesJs.includes('Start Free Practice') && feesJs.includes('View Courses'));
  assert.ok(coreModals.includes('id="bg-sync-status-pill"') && coreModals.includes('bottom: 58px;'));
  assert.ok(apiJs.includes('let bgSyncIncremented = false;') && apiJs.includes('else if (bgSyncIncremented)'));

  // Part 3: Buy Plans & Comparison Matrix
  assert.ok(compCss.includes('grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr))'));
  assert.ok(feesJs.includes('RP-Trial (Free Forever)') && feesJs.includes('rp-trial'));
  assert.ok(feesJs.includes('function formatCleanPlanCopy(') && feesJs.includes('function computeCycleSavingsPercent('));
  assert.ok(feesJs.includes('rp-promo-count-badge') && feesJs.includes('rp-buy-plans-promo-drawer'));
  assert.ok(feesJs.includes('window.syncPlanCompareScrollHint'));
  assert.ok(permissionsTs.includes("'Words & Outlines'") && !permissionsTs.includes("'Words & Outline'"));

  // Part 4 & 5: Fee Payment History & Receipt Modal
  assert.ok(profileHtml.includes('Refresh History') && !profileHtml.includes('GST-compliant Receipts'));
  assert.ok(polishCss.includes('.rp-fee-table-wrap table.data-table {\n  width: 100%;\n  min-width: 0;'));
  assert.ok(feesJs.includes('Total Receipts') && !feesJs.includes('Total Ledger Records'));
  assert.ok(feesJs.includes('function resolveFormattedReceiptValidUntil(') && feesJs.includes('function resolveReceiptGstContext('));
  assert.ok(enterpriseModals.includes('id="rp-fee-receipt-modal"') && enterpriseModals.includes('Download PDF'));
});

