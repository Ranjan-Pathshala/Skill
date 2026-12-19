import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  areStenoEquivalentExpressions,
  buildEvaluationTokens,
  computeStenoAlignmentDpFlat,
  isAudioOrPitmanEquivalenceEnabled,
} from './evaluationEngine.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Money & sign/symbol equivalence is accepted in Audio Dictation / Pitman (enableStenoEquivalence: true) and rejected in Typing (false)', () => {
  const moneyRef = 'He paid Rs. 500/- plus $20 and i.e. 15% of €2.5 lakh at 90° under § 4.';
  const moneyUser = 'He paid five hundred rupees + twenty dollars & that is 15 per cent of two point five lakh euros @ 90 degrees under section 4.';

  assert.equal(areStenoEquivalentExpressions(moneyRef, moneyUser), true, 'Money & symbol sentence must match identically in Audio/Pitman');

  const symbolRef = 'Profit = revenue & interest @ 5% i.e. ₹100 + £10.';
  const symbolUser = 'Profit equals revenue and interest at 5 per cent that is 100 rupees plus 10 pounds.';
  assert.equal(areStenoEquivalentExpressions(symbolRef, symbolUser), true, 'Money & i.e./=/@/&/+/% symbols must match in Audio/Pitman');

  const strictRef = buildEvaluationTokens('Rs. 500 i.e. profit', 'ignore', false);
  const strictUser = buildEvaluationTokens('five hundred rupees that is profit', 'ignore', false);
  const strictDp = computeStenoAlignmentDpFlat(strictRef, strictUser);
  assert.ok(strictDp.lcsLength < strictRef.length, 'Typing tests must NOT accept shorthand money/symbol equivalence when enableStenoEquivalence is false');

  assert.equal(areStenoEquivalentExpressions('$', 'dollar'), true, 'Standalone $ must match dollar in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('$', 'dollars'), true, 'Standalone $ must match dollars in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('₹', 'rupee'), true, 'Standalone ₹ must match rupee in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('&', 'and'), true, 'Standalone & must match and in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('you&me', 'you and me'), true, 'Inline & must match spaced words in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('10+20=30', 'ten plus twenty equals thirty'), true, 'Inline +/= must match words in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('500$', '$ 500'), true, 'Trailing 500$ must match $ 500 in Audio/Pitman');
  assert.equal(areStenoEquivalentExpressions('15 per-cent', '15%'), true, 'Hyphenated per-cent must match % in Audio/Pitman');

  const strictInlineRef = buildEvaluationTokens('you&me $ 500', 'ignore', false);
  const strictInlineUser = buildEvaluationTokens('you and me dollar 500', 'ignore', false);
  const strictInlineDp = computeStenoAlignmentDpFlat(strictInlineRef, strictInlineUser);
  assert.ok(strictInlineDp.lcsLength < strictInlineUser.length, 'Typing tests must NOT accept & / $ steno equivalence');

  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'audio' }), true);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ materialType: 'pitman' }), true);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'typingtest', materialType: 'typingtest' }), false);
});

test('Live Tests resolve and display user exam duration (e.g. 17 Mins / 2 Hrs) without leaking 2-day live window durationMins', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('_resolveDurationFromStageOrTest'), 'mediaAndDictation.js must define _resolveDurationFromStageOrTest');
  assert.ok(!mediaJs.includes('lt.timeLimit || lt.durationMinutes || lt.durationMins'), '_resolveDurationFromStageOrTest must NOT read lt.durationMins (legacy live-window length)');
  assert.ok(!mediaJs.includes('const durMins = Math.max(1, Math.round((new Date(endTime).getTime() - new Date(startTime).getTime()) / 60000));'), 'handleSaveScheduledLiveTest must not save contest window span as durationMins');
  assert.ok(mediaJs.includes('evalDuration: evalDuration') || mediaJs.includes('evalDuration = durInfo.totalDuration'), 'Live test meta must resolve evalDuration');
  assert.ok(mediaJs.includes('formatLiveExamDurationText(meta.evalDuration)'), 'Live test cards and reminders must format Exam Duration cleanly (e.g. 17 Mins / 2 Hrs (120 Mins))');
  assert.ok(mediaJs.includes('Live Window: ${escapeHtml(scheduleWindowText)}'), 'Live test cards must label contest availability separately as Live Window');
  assert.ok(!mediaJs.includes('data-lt-prefix="LIVE • "'), 'Live test cards must not display window-closing countdown in place of LIVE NOW');
  assert.ok(!mediaJs.includes("LIVE NOW · ${formatLiveTestCountdown(secsLeftInExam)} left"), 'Auto-reminders must not display remaining window countdown as exam time');
  assert.ok(mediaJs.includes('Exam Duration: <strong>${escapeHtml(formatLiveExamDurationText(lobbyMeta.evalDuration))}</strong>'), 'Countdown lobby must display Exam Duration');
});

test('Audio Dictation, Words & Outlines, Studio, Editorial/PDF Library, and Video Course hide upload/creation dates on cards', () => {
  const videoJs = read('src/features/videoAndTutor.js');
  const typingJs = read('src/features/typingAndEvaluation.js');

  assert.ok(!videoJs.includes('vcDateHtml'), 'Video course cards must not render upload dates');
  assert.ok(!typingJs.includes('dateMetaHtml'), 'Audio Dictation & PDF Library cards must not render upload dates');

  const studioBlockMatch = videoJs.match(/export function renderLearningUploadedExercisesGrid[\s\S]*?^\s{4}\}/m);
  assert.ok(studioBlockMatch, 'renderLearningUploadedExercisesGrid block must exist');
  assert.ok(!studioBlockMatch[0].includes('UploadedDate') && !studioBlockMatch[0].includes('ExamDate'), 'Studio cards must not render dates');

  const wordsBlockMatch = typingJs.match(/export function renderWords\([\s\S]*?^\s{2}\}/m);
  assert.ok(wordsBlockMatch, 'renderWords block must exist');
  assert.ok(!wordsBlockMatch[0].includes('UploadedDate') && !wordsBlockMatch[0].includes('ExamDate'), 'Words & Outlines cards must not render dates');
});

test('All locked and open material cards show in catalogs and backend preserves locked metadata counts', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(!typingJs.includes("isAdminViewer && (rawAccess === 'admin'"), 'renderMaterialsList must not hide admin/locked cards from students');
  assert.ok(!dashJs.includes("if (!isAdminViewer && (rawAcc === 'admin'"), 'renderSubtabs must include locked/admin cards in category counts');
  assert.ok(videoJs.includes('studioEntries.sort') && videoJs.includes('Not Enrolled'), 'Studio catalog must render both unlocked and not-enrolled cards');
  assert.ok(codeGs.includes('HasPassageContent: hasPassageContent') && codeGs.includes('WordCount: precomputedWords'), 'redactLockedMaterialForCaller_ must attach safe WordCount/StrokeCount for locked cards');
});

test('Admin, superadmin, and monitor are included in user analytics, attendance, and overall mistakes while preserving RBAC', () => {
  const codeGs = read('backend/Code.gs');
  const commJs = read('src/features/communityAndAnalytics.js');
  const weakJs = read('src/features/weakVaultAndPlanner.js');
  const adminJs = read('src/features/adminPanel.js');

  const trackedFnMatch = codeGs.match(/function _isEligibleTrackedStudentRow_\([\s\S]*?^\}/m);
  assert.ok(trackedFnMatch, '_isEligibleTrackedStudentRow_ must exist');
  assert.ok(!trackedFnMatch[0].includes("role === 'admin'") && !trackedFnMatch[0].includes("role === 'monitor'"), '_isEligibleTrackedStudentRow_ must include admin, superadmin, and monitor');

  assert.ok(codeGs.includes('RP_ATTENDANCE_MAP_V3_'), 'Backend attendance cache key must be bumped to V3');
  assert.ok(codeGs.includes('RP_OVERALL_TOP_WORDS_V2'), 'Backend overall top words cache key must be bumped to V2');
  assert.ok(!weakJs.includes("if (isOverall && Boolean(item.isStaffOrMonitor)) return;"), 'Frontend overall top mistakes must include staff and monitors');
  assert.ok(!commJs.includes("role === 'admin' || role === 'superadmin' || role === 'monitor'"), 'Frontend attendance matrix must include admin, superadmin, and monitor');
  assert.ok(!adminJs.includes('String(u?.Role || \'\')'), 'adminPanel.js must normalize Role with lowercase role fallback');
});

test('Mobile CSS shows minimum 2 cards in portrait, increases cards in landscape, prevents overlap/cutting, and custom static hosts skip repeated 404 proxy trips', () => {
  const examsCss = read('src/styles/exams.css');
  const compCss = read('src/styles/components.css');
  const polishCss = read('src/styles/theme-polish.css');
  const cbtJs = read('src/features/cbtArena.js');
  const configTs = read('src/core/config.ts');
  const apiJs = read('src/features/apiAndCore.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(examsCss.includes('@media (max-width: 768px) and (orientation: portrait)') && examsCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr)) !important;'), 'exams.css must enforce minimum 2 cards per row in portrait');
  assert.ok(examsCss.includes('@media (max-width: 899px) and (orientation: landscape)') && examsCss.includes('grid-template-columns: repeat(3, minmax(0, 1fr)) !important;'), 'exams.css must show 3 cards per row in phone landscape');
  assert.ok(examsCss.includes('@media (min-width: 900px) and (max-width: 1180px) and (orientation: landscape)') && examsCss.includes('grid-template-columns: repeat(4, minmax(0, 1fr)) !important;'), 'exams.css must show 4 cards per row in wide landscape');
  assert.ok(compCss.includes('@media (max-width: 600px)') && compCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr)) !important;'), 'components.css must show 2 cards per row on <=600px mobile portrait');
  assert.ok(compCss.includes('overflow-x: clip; overflow-y: visible;') && compCss.includes('word-break: normal;'), 'components.css must prevent vertical word breaking and silent card clipping');
  assert.ok(polishCss.includes('.rp-mat-card-actions') && polishCss.includes('.rp-lt-card-actions') && polishCss.includes('writing-mode: horizontal-tb !important;') && polishCss.includes('white-space: normal !important;'), 'theme-polish.css must wrap card buttons cleanly in portrait & landscape');
  assert.ok(cbtJs.includes('rp-cbt-catalog-card'), 'CBT catalog cards must move category badges out of thumbnail overlay');
  assert.ok(configTs.includes('rp_gas_proxy_unavail_v1') && apiJs.includes('rp_gas_proxy_unavail_v1'), 'Static custom domains must cache missing /api/gas-proxy detection in sessionStorage');
  assert.ok(apiJs.includes('ensureGasPreconnectLinks'), 'Static host boot should preconnect Apps Script origins');
  assert.ok(codeGs.includes('enqueuePostLockTask_(function() {\n            handleLogActivity'), 'handleLogin should offload activity logging post-lock for faster concurrent logins');
});
