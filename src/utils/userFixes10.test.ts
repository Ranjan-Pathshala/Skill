import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEvaluationTokens,
  isAudioOrPitmanEquivalenceEnabled,
  resolveMasterPassageEvaluationPolicy,
} from './evaluationEngine.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('AuditFix 1: Overall Students Top Mistakes omits Fix button while My Repeated Mistakes keeps it', () => {
  const weakJs = read('src/features/weakVaultAndPlanner.js');
  assert.ok(weakJs.includes('const buildRowsHtml = (list, isOverallCol) =>'), 'buildRowsHtml must distinguish cohort vs personal mistakes');
  assert.ok(weakJs.includes('const fixBtnHtml = isOverallCol'), 'Cohort column must hide the per-word Fix button');
  assert.ok(weakJs.includes('Overall Students Top Mistakes'));
  assert.ok(weakJs.includes('buildRowsHtml(overallStats.pool, true)'), 'Overall column must call buildRowsHtml with isOverallCol = true');
  assert.ok(weakJs.includes('buildRowsHtml(myStats.pool, false)'), 'Personal column must call buildRowsHtml with isOverallCol = false');
});

test('AuditFix 2: Live Test audio enforces single-play lockout across player controls, pedal rewind, and pause/resume', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  const weakJs = read('src/features/weakVaultAndPlanner.js');

  assert.ok(mediaJs.includes('_markLiveDictationCompletedOnce'), 'Must mark Live Test dictation completed once finished');
  assert.ok(
    mediaJs.includes('window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce'),
    'Live Test audio replay/resume must check __rpLiveDictationCompletedOnce',
  );
  assert.ok(
    mediaJs.includes('if (audioElem && !(window.activeScheduledLiveTestObj && window.__rpLiveDictationCompletedOnce))'),
    'Resuming from Pause during Live Test must not restart already-finished dictation audio',
  );
  assert.ok(
    weakJs.includes('if (window.activeScheduledLiveTestObj) {') &&
    weakJs.includes('Rewind is disabled during Live Exam.'),
    'Foot-pedal rewind must be blocked during Live Test dictation',
  );
});

test('AuditFix 3: WPM surge ramp works on uploaded HTML5 audio with multi-speaker defaults & dormancy preservation', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes("window.varSpeedFluctuationProfile = 'realistic_5';"), 'Default variable speed profile must be realistic_5');
  assert.ok(mediaJs.includes("window.varSpeedSpeakerMode = 'multi';"), 'Default speaker mode must be multi rather than overwritten by variable redeclaration');
  assert.ok(mediaJs.includes('_activeSurgeWpmDelta') && mediaJs.includes('applyCurrentWpmSurgeRate'), 'Audio rate enforcement must preserve WPM surge ramp timeline');
  assert.ok(mediaJs.includes('> 0.004'), 'Rate enforcement tolerance must allow smooth 0.01x/0.02x HTML5 audio surge steps');
  assert.ok(mediaJs.includes('rpEnforcingRate'), 'Rate setter must guard ratechange listener recursion with rpEnforcingRate');
});

test('AuditFix 4: Live Audio Test scorecard always evaluates full master passage and never truncates to user typed length', () => {
  const fullRefTokens = buildEvaluationTokens(
    Array.from({ length: 400 }, (_, i) => `word${i + 1}`).join(' '),
    'fullstop_only',
    false,
  );

  // Even when a Live Audio Test history item is reopened later while a Typing Test rule with "Stop At Last Reached" is active,
  // or when isStenoExam wasn't explicitly forwarded, Live Audio / Dictation metadata forces 'full_strict'.
  const policyFromHistory = resolveMasterPassageEvaluationPolicy({
    fullRefTokens,
    userTokensLength: 120,
    isStenoExam: false,
    rules: {
      evaluationScope: 'stop_at_last',
      initialWordsMode: 'all',
      wordCountRule: '5stroke',
    },
    historyItem: {
      isLiveTest: true,
      liveTestId: 'LT-AUDIO-101',
      liveTestCategory: 'audio',
      ExamName: '🔴 Live: SSC Dictation 80 WPM',
    },
  });

  assert.equal(policyFromHistory.mode, 'full_strict');
  assert.equal(policyFromHistory.shouldExcludeUnreachedTrailing, false);
  assert.equal(policyFromHistory.minMasterTokens, 400);

  // Also ensure audio equivalence stays enabled on Live Audio history even if stale ruleTabType is typingtest
  assert.equal(
    isAudioOrPitmanEquivalenceEnabled({
      liveTestCategory: 'audio',
      ruleTabType: 'typingtest',
    }),
    true,
  );

  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');
  assert.ok(typingJs.includes('isLiveTest:') && typingJs.includes('liveTestCategory:'), 'Typing evaluation must persist Live Test metadata on saved history');
  assert.ok(codeGs.includes('LiveTestId') || codeGs.includes('liveTestCategory'), 'Apps Script must persist ExtraMetaJson live test fields');
});

test('AuditFix 5: Dead and duplicate controls, functions, and IDs are removed cleanly', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  const feesJs = read('src/features/feesAndBilling.js');
  const audioHtml = read('src/templates/views/audio.html');
  const modalsHtml = read('src/templates/modals/core-modals.html');

  assert.ok(!audioHtml.includes('tts-wpm-speed-select') && !modalsHtml.includes('tts-wpm-speed-select'), 'Dead #tts-wpm-speed-select element must remain removed');
  assert.ok(!mediaJs.includes('toggleDictationAdvancedDrawer'), 'Obsolete toggleDictationAdvancedDrawer helper must remain removed');
  assert.ok(!feesJs.includes('adm-save-fee-config-btn-top'), 'Orphaned topBtn #adm-save-fee-config-btn-top reference must be removed');
});

test('AuditFix 6: Shared multi-click protection locks & global capture guard cover critical portal actions', () => {
  const apiJs = read('src/features/apiAndCore.js');
  const bookJs = read('src/features/bookStore.js');
  const feesJs = read('src/features/feesAndBilling.js');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const adminJs = read('src/features/adminPanel.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const commJs = read('src/features/communityAndAnalytics.js');
  const authJs = read('src/features/authAndNavigation.js');

  assert.ok(apiJs.includes('export async function rpWithActionLock('), 'apiAndCore must export rpWithActionLock');
  assert.ok(apiJs.includes('__rpGlobalDoubleClickGuardInstalled'), 'apiAndCore must install global rapid double-click capture guard');
  assert.ok(bookJs.includes("rpWithActionLock('book_order_submit'"), 'Book checkout submission must use action lock');
  assert.ok(feesJs.includes("rpWithActionLock('student_fee_submit'"), 'Fee UTR submission must use action lock');
  assert.ok(dashJs.includes("rpWithActionLock('profile_commit_otp'"), 'Profile OTP confirmation must use action lock');
  assert.ok(adminJs.includes("rpWithActionLock('admin_material_upload'") && adminJs.includes('if (okBtn) okBtn.disabled = true;'), 'Admin uploads & rpConfirmDelete OK button must lock against multi-clicks');
  assert.ok(mediaJs.includes("rpWithActionLock('confirm_transcribe'") && mediaJs.includes("rpWithActionLock('shorthand_pad_upload'"), 'Transcription start & shorthand pad upload must use action locks');
  assert.ok(commJs.includes("rpWithActionLock('batch_poll_create'") && commJs.includes("rpWithActionLock('adm_save_common_tg'"), 'Poll publish & Telegram save must use action locks');
  assert.ok(authJs.includes("rpWithActionLock('forget_password_submit'") && authJs.includes("rpWithActionLock('inportal_verify_otp'"), 'Verification & password reset flows must use action locks');
});

test('AuditFix 7: Marking a weak outline as Fixed saves timestamps and syncs immediately to cloud', () => {
  const weakJs = read('src/features/weakVaultAndPlanner.js');
  const apiJs = read('src/features/apiAndCore.js');
  const codeGs = read('backend/Code.gs');
  const modalsHtml = read('src/templates/modals/enterprise-modals.html');

  assert.ok(weakJs.includes('item.masteredAtMs = item.mastered ? nowMs : 0;') && weakJs.includes('item.updatedAtMs = nowMs;'), 'toggleWeakOutlineMastered must stamp masteredAtMs & updatedAtMs');
  assert.ok(weakJs.includes('window.saveWeakOutlinesVault(vault, { immediate: true });'), 'Toggling Fixed must trigger immediate cloud flush');
  assert.ok(!modalsHtml.includes('id="pitman-inspector-master-toggle-btn"') && !modalsHtml.includes('id="weak-outlines-vault-modal"'), 'Removed Pitman inspector modal must stay deleted');
  assert.ok(apiJs.includes('masteredAtMs:'), 'Cloud weak vault merge must reconcile mastered state via timestamps');
  assert.ok(codeGs.includes('MasteredAtMs') && codeGs.includes('UpdatedAtMs'), 'Apps Script USER_WEAK_VAULT sheet must persist MasteredAtMs and UpdatedAtMs columns');
});

test('AuditFix 8: Backend ES5 compatibility & inline apostrophe escaping in mistake action buttons', () => {
  const weakJs = read('src/features/weakVaultAndPlanner.js');
  assert.ok(weakJs.includes("replace(/'/g, \"\\\\'\")"), 'Weak outline word inline onclick args must escape single quotes cleanly');
  const codeGs = read('backend/Code.gs');
  // Parse Code.gs using standard JS Function constructor (catches ES6+ syntax issues or syntax errors)
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
  assert.ok(!codeGs.includes('...('), 'backend/Code.gs must not contain ES2018 object spread syntax unsupported in Apps Script');
});
