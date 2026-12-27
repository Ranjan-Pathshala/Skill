import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  areStenoEquivalentExpressions,
  buildEvaluationTokens,
  isAudioOrPitmanEquivalenceEnabled,
} from './evaluationEngine.ts';
import {
  buildAllowedDictationWpmOptions,
  clampDictationWpmForSource,
} from './performanceHelpers.ts';
import {
  getRestrictedAdminBatchScope,
  isBatchAllowedForRestrictedAdmin,
} from './permissions.ts';

const ROOT = path.resolve(process.cwd());
const readText = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function evaluateStenoPair(reference: string, typed: string) {
  const refTokens = buildEvaluationTokens(reference, 'all', true);
  const typedTokens = buildEvaluationTokens(typed, 'all', true);
  const mismatches: Array<{ idx: number; expected: unknown; typed: unknown }> = [];
  const maxLen = Math.max(refTokens.length, typedTokens.length);
  for (let i = 0; i < maxLen; i++) {
    const r = refTokens[i];
    const t = typedTokens[i];
    if (!r || !t || r.word !== t.word || r.punct !== t.punct) {
      mismatches.push({ idx: i, expected: r, typed: t });
    }
  }
  return { refTokens, typedTokens, mismatches, equivalentIgnorePunct: areStenoEquivalentExpressions(reference, typed) };
}

test('Issue #8: Numbers written in numerical form or alphabet/word form match in Steno evaluation', () => {
  const cases: Array<[string, string]> = [
    ['There are 25 students in the hall', 'There are twenty-five students in the hall'],
    ['He scored 100 marks', 'He scored a hundred marks'],
    ['The act was passed in 1995', 'The act was passed in nineteen ninety five'],
    ['Budget for 2024 was approved', 'Budget for twenty twenty four was approved'],
    ['The 21st century began', 'The twenty-first century began'],
    ['Amount of 500000 rupees', 'Amount of five lakh rupees'],
    ['Cost is 50,000.', 'Cost is fifty thousand.'],
    ['Balance is 0 today', 'Balance is zero today'],
  ];

  for (const [ref, typed] of cases) {
    const res = evaluateStenoPair(ref, typed);
    assert.equal(
      res.mismatches.length,
      0,
      `Expected zero mismatches between "${ref}" and "${typed}", got: ${JSON.stringify(res.mismatches)}`,
    );
  }
});

test('Issue #9: Honorific variants hon., Hon., Hounrable, Hon\'ble., and Honourable all match', () => {
  const variants = ['hon.', 'Hon.', 'Hounrable', "Hon'ble.", 'Honourable', 'Honorable'];
  for (const v of variants) {
    const res = evaluateStenoPair('The Honourable Speaker addressed the house.', `The ${v} Speaker addressed the house.`);
    assert.equal(
      res.mismatches.length,
      0,
      `Expected "${v}" to match "Honourable", got: ${JSON.stringify(res.mismatches)}`,
    );
  }

  // Clause punctuation after abbreviation should still match clause punctuation on full word
  const commaRes = evaluateStenoPair('Sir, Honourable, members are present.', 'Sir, Hon., members are present.');
  assert.equal(commaRes.mismatches.length, 0);
});

test('Issues #16 & #17: getRestrictedAdminBatchScope & isBatchAllowedForRestrictedAdmin enforce strict batch locks', () => {
  // Superadmin is never batch-restricted
  const superScope = getRestrictedAdminBatchScope({ role: 'superadmin', adminPermissions: 'MAT_BATCHES=SSC 2026' });
  assert.equal(superScope.isRestricted, false);

  // Unrestricted admin
  const fullAdminScope = getRestrictedAdminBatchScope({ role: 'admin', adminPermissions: 'ALL' });
  assert.equal(fullAdminScope.isRestricted, false);

  // Batch-locked admin (MAT_BATCHES)
  const lockedScope = getRestrictedAdminBatchScope({
    role: 'admin',
    adminPermissions: 'feedback,users;MAT_BATCHES=SSC 2026,Court Batch',
  });
  assert.equal(lockedScope.isRestricted, true);
  assert.deepEqual(lockedScope.allowedBatches, ['SSC 2026', 'Court Batch']);
  assert.equal(isBatchAllowedForRestrictedAdmin(lockedScope, 'SSC 2026'), true);
  assert.equal(isBatchAllowedForRestrictedAdmin(lockedScope, 'RP-Trail, Court Batch'), true);
  assert.equal(isBatchAllowedForRestrictedAdmin(lockedScope, 'Railway 2026'), false);
  assert.equal(isBatchAllowedForRestrictedAdmin(lockedScope, 'RP-Trail'), false);

  // Blocked-only admin (MAT_BLOCKED)
  const blockedOnlyScope = getRestrictedAdminBatchScope({
    role: 'admin',
    adminPermissions: 'ALL;MAT_BLOCKED=Secret Batch',
  });
  assert.equal(blockedOnlyScope.isRestricted, true);
  assert.equal(blockedOnlyScope.isBlockedOnly, true);
  assert.equal(isBatchAllowedForRestrictedAdmin(blockedOnlyScope, 'Secret Batch'), false);
  assert.equal(isBatchAllowedForRestrictedAdmin(blockedOnlyScope, 'SSC 2026'), true);
});

test('Issues #1-#7, #10-#15, #18: Architectural & regression invariants hold across frontend and backend', () => {
  const adminHtml = readText('src/templates/views/admin.html');
  const apiAndCore = readText('src/features/apiAndCore.js');
  const typingEval = readText('src/features/typingAndEvaluation.js');
  const mediaDict = readText('src/features/mediaAndDictation.js');
  const adminPanel = readText('src/features/adminPanel.js');
  const bookStore = readText('src/features/bookStore.js');
  const feesBilling = readText('src/features/feesAndBilling.js');
  const community = readText('src/features/communityAndAnalytics.js');
  const codeGs = readText('backend/Code.gs');

  // #1: Non-overlapping flex layout on Limit Words unit addon
  assert.ok(!adminHtml.includes('id="eval-initial-words-unit-badge" style="position: absolute'), 'Limit Words badge must not use position:absolute overlap');
  assert.ok(apiAndCore.includes("badgeEl.innerText = is5Stroke ? 'Strokes' : 'Words'"), 'Limit Words badge text should be compact');

  // #2 & #3: Complete weekly/daily reports without top-8 or top-35 truncation
  assert.ok(!codeGs.includes('var topRows = b.attempts.slice(0, 8)'), 'Daily/Weekly reports must not truncate at 8 rows');
  assert.ok(codeGs.includes('Complete Student-Wise Attempt Ledger'), 'Daily/Weekly PDF should include complete Student-Wise Attempt Ledger');
  assert.ok(!codeGs.includes('function handleSendWeeklyReportToAll'), 'Removed Weekly student/guardian report handler must stay deleted');

  // #4: Audio/video speed cap removed (>2x up to 4x)
  assert.ok(mediaDict.includes('Math.min(4.0,'), 'HTML5 audio/video speed ceiling must allow up to 4.0x');
  assert.ok(mediaDict.includes('Math.min(320,'), 'WPM dictation speed control must exceed 160 WPM up to 320 WPM');
  assert.ok(mediaDict.includes('ref-video-speed-select') && mediaDict.includes('setActiveRefVideoSpeed'), 'Reference video player must expose playback speed controls up to 4x');

  // #5: Punctuation Left & Highest-Mistake Words breakdown
  assert.ok(typingEval.includes('multiMistakeWords'), 'Evaluation must track multi-mistake words');
  assert.ok(typingEval.includes('Highest-Mistake Words'), 'Section-wise table must display Highest-Mistake Words breakdown');
  assert.ok(typingEval.includes('Punct Left'), 'Inline punctuation errors must label Punct Left explicitly');

  // #6 & #7: Drive sharing & cookie footprint hygiene
  assert.ok(codeGs.includes('function hardenDriveFileSharing_(file)'), 'Backend must centralize Drive sharing hardening');
  assert.ok(!apiAndCore.includes('https://drive.google.com/thumbnail?id='), 'Image error fallback must not ping drive.google.com/thumbnail directly');
  assert.ok(bookStore.includes("buildProtectedMediaProxyUrl(s, 'image')"), 'Book covers must route Drive links through protected media proxy');

  // #10: Live Test multi-attempt preservation across frontend & backend
  assert.ok(!codeGs.includes('var bestByUser = {};'), 'Backend handleGetAdminLiveTestRanks must not collapse multiple attempts via bestByUser');
  assert.ok(codeGs.includes('totalUserAttempts'), 'Backend live test ranks must tag totalUserAttempts');
  assert.ok(mediaDict.includes('totalUserAttempts'), 'Frontend live test merit/ranks must render multi-attempt badges');

  // #11: Pause locks test input textarea
  assert.ok(mediaDict.includes('test-paused-input-overlay'), 'Pause must render input lock overlay');
  assert.ok(mediaDict.includes('userInputEl.readOnly = true') && mediaDict.includes('userInputEl.disabled = true'), 'Pause must disable & lock #test-user-input');

  // #12: Master passage launch & submit guards (no dummy passage fallback)
  assert.ok(!typingEval.includes('Practice dictation passage for stenography speed'), 'Dummy fallback passage must be removed from submitStenoTest');
  assert.ok(mediaDict.includes('Master passage for this Live Audio Test is not loaded yet'), 'Audio Live Test launch must block missing master passage');

  // #13: Admin recorded base WPM input & persistence
  assert.ok(adminHtml.includes('id="adm-upload-audio-base-wpm"'), 'Admin audio upload form must include Recorded Speed (WPM) input');
  assert.ok(adminPanel.includes('audioBaseWpm: audioBaseWpmVal'), 'Admin upload payload must send audioBaseWpm');
  assert.ok(mediaDict.includes('item.AudioBaseWpm'), 'Audio player must prioritize explicit AudioBaseWpm as 1.0x');
  assert.ok(codeGs.includes("'AudioBaseWpm'"), 'Backend MATERIALS schema must include AudioBaseWpm');

  // #14 & #15 + Follow-up #4 & #7: Superadmin ALSO has NO bypass for Virtual eBooks, Expiry Alerts, Paid Batches, or Student Batch Leaderboard
  assert.ok(!bookStore.includes("roleLow !== 'superadmin'") && !bookStore.includes('isSuperAdminCaller'), 'Superadmin must NOT bypass Virtual eBook purchase verification');
  assert.ok(!feesBilling.includes("if (roleLow === 'superadmin') {"), 'Dashboard expiry alert must NOT exempt superadmin');
  assert.ok(!community.includes("if (roleLow === 'superadmin') return { expired: false, validUntil: '' };"), 'Batch validity status must NOT exempt superadmin');
  assert.ok(typingEval.includes('Batch Approval Required (Admin Panel):'), 'Superadmin must require Admin Panel batch approval for paid batch materials');
  assert.ok(!codeGs.includes("if (uRoleLow !== 'superadmin')"), 'Backend batch leaderboard must NOT exempt superadmin from batch validity expiry');

  // Follow-up #1: Daily reports parse all date formats; deleted weekly report helper _parseWeeklyAttemptMs_ stays removed
  assert.ok(codeGs.includes('_parseReportAttemptTimestampMs_') && !codeGs.includes('_parseWeeklyAttemptMs_'), 'Daily reports must parse ISO, DD/MM/YYYY, and TypingDate timestamps while deleted weekly report helper stays removed');
  assert.ok(codeGs.includes("var periodWord = String(periodLabel || 'Daily').toLowerCase() === 'weekly' ? 'This Week' : 'Today';"), 'Report formatter must handle dynamic period wording');

  // Follow-up #2: Honest >2x playback reporting & 320 WPM ceiling across dictation controls
  assert.ok(mediaDict.includes('__rpLastActualPlaybackState') && mediaDict.includes('audioElem.defaultPlaybackRate = effectiveRate'), 'Audio playback must enforce defaultPlaybackRate and report actual YouTube 2x cap honestly');

  // Follow-up #3: Explicit Counted vs Not Counted (0) labels on multi-mistake words
  assert.ok(typingEval.includes('✅ COUNTED') && typingEval.includes('🚫 NOT COUNTED (0)'), 'Multi-mistake breakdown must explicitly show Counted vs Not Counted (0)');

  // Follow-up #5: Live Test student email notification stop switch across frontend & backend
  assert.ok(adminHtml.includes('id="admin-livetest-student-email-toggle"'), 'Admin Panel must include Live Test student email ON/STOP toggle');
  assert.ok(community.includes('window.toggleAdminLiveTestStudentEmails'), 'Frontend must expose toggleAdminLiveTestStudentEmails handler');
  assert.ok(codeGs.includes('LIVE_TEST_STUDENT_EMAILS_ENABLED'), 'Backend must persist and enforce LIVE_TEST_STUDENT_EMAILS_ENABLED');

  // Follow-up #8: Clean repo ignores bun.lock (containers may auto-generate it) and removes unused icon.svg
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^bun\.lock$/m, 'bun.lock must be gitignored so it is never committed');
  assert.equal(fs.existsSync(path.join(ROOT, 'public/icon.svg')), false, 'Unused public/icon.svg should be removed');

  // #18: Result lock bypass strictly scoped to Admin Panel
  assert.ok(adminPanel.includes('window.openTestComparison(record, false, { fromAdminPanel: true })'), 'Admin Panel must pass explicit fromAdminPanel flag');
  assert.ok(mediaDict.includes('const allowAdminDirectInspect = Boolean(fromAdminPanel && isAdmin)'), 'Live Test tab must not allow early result bypass without fromAdminPanel');
});

test('Request #1: YouTube links auto-select uploaded base WPM (100/80) and hide unplayable >2x speeds only for YouTube', () => {
  // Uploaded at 100 WPM on YouTube -> defaults to 100 WPM and caps at 200 WPM (no 220/250)
  const yt100 = buildAllowedDictationWpmOptions(100, true, false);
  assert.equal(yt100.defaultWpm, 100);
  assert.equal(yt100.maxWpm, 200);
  assert.equal(yt100.isYouTubeCapped, true);
  assert.ok(yt100.options.includes(100));
  assert.ok(yt100.options.includes(200));
  assert.equal(yt100.options.some((w) => w > 200), false, 'YouTube 100 WPM base must exclude >200 WPM');
  assert.equal(clampDictationWpmForSource(250, 100, true, false), 200);

  // Uploaded at 80 WPM on YouTube -> defaults to 80 WPM and caps at 160 WPM (no 180/200/220/250)
  const yt80 = buildAllowedDictationWpmOptions(80, true, false);
  assert.equal(yt80.defaultWpm, 80);
  assert.equal(yt80.maxWpm, 160);
  assert.equal(yt80.options.some((w) => w > 160), false, 'YouTube 80 WPM base must exclude >160 WPM');
  assert.equal(clampDictationWpmForSource(200, 80, true, false), 160);

  // Non-YouTube audio keeps full range up to 320 WPM
  const direct100 = buildAllowedDictationWpmOptions(100, false, false);
  assert.equal(direct100.isYouTubeCapped, false);
  assert.equal(direct100.maxWpm, 320);
  assert.ok(direct100.options.includes(250) && direct100.options.includes(320));

  // TTS fallback on YouTube material still allows up to 250 WPM
  const ttsOnYt = buildAllowedDictationWpmOptions(80, true, true);
  assert.equal(ttsOnYt.isYouTubeCapped, false);
  assert.equal(ttsOnYt.maxWpm, 250);
  assert.ok(ttsOnYt.options.includes(200) && ttsOnYt.options.includes(250));

  const mediaDict = readText('src/features/mediaAndDictation.js');
  const apiCore = readText('src/features/apiAndCore.js');
  assert.ok(apiCore.includes('extraMeta.AudioBaseWpm'), 'apiAndCore.js must lift AudioBaseWpm from ExtraMetaJson');
  assert.ok(mediaDict.includes('syncDictationWpmOptionsAndBounds'), 'mediaAndDictation.js must define syncDictationWpmOptionsAndBounds');
  assert.ok(mediaDict.includes('openReferenceVideoModal') && mediaDict.includes('isRefVideoYouTube ?'), 'YouTube reference video player must also hide >2x playback options');
});

test('Requests #3 & #4: Number equivalence, honorifics, abbreviations, and UK/US variants work ONLY in Audio & Pitman', () => {
  // Scoping checks
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'audio' }), true);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'pitman' }), true);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ originTab: 'livetests', liveTestCategory: 'audio', examName: 'SSC Live Test' }), true);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ originTab: 'livetests', liveTestCategory: 'pitman', examName: 'SSC Pitman Test' }), true);

  // Must NEVER enable for Typing Test / Skill Typing / Learning / CBT, even if title says "Steno"
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'typingtest', examName: 'Steno Skill Typing Test' }), false);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ subtabKey: 'exam_ssc_steno_skill', activeTab: 'typingtest', examName: 'SSC Steno Skill Typing' }), false);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ materialType: 'typingtest', examName: 'Typing Test' }), false);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ activeTab: 'learningtyping', examName: 'Touch Typing' }), false);
  assert.equal(isAudioOrPitmanEquivalenceEnabled({ tabType: 'cbttest', examName: 'CBT Steno Mock' }), false);

  const stenoPairs: Array<[string, string]> = [
    ['The Rt. Hon. Speaker spoke at 5 a.m. today.', 'The Right Honourable Speaker spoke at five a.m today.'],
    ['The CJI and CAG met the MOS.', 'The Chief Justice of India and Comptroller and Auditor General met the Minister of State.'],
    ['Please favour our organisation in defence.', 'Please favor our organization in defense.'],
    ['This enquiry and judgement are bona fide, e.g., valid.', 'This inquiry and judgment are bonafide, for example, valid.'],
    ['The programme was despatched by the M.P., Hon\'ble. Sharma.', 'The program was dispatched by the Member of Parliament, Honourable Sharma.'],
  ];

  for (const [ref, typed] of stenoPairs) {
    const enabledRes = evaluateStenoPair(ref, typed);
    assert.equal(
      enabledRes.mismatches.length,
      0,
      `Expected Audio/Pitman match between "${ref}" and "${typed}", got: ${JSON.stringify(enabledRes.mismatches)}`,
    );

    // Strictly disallowed when enableStenoEquivalence = false (Typing Test)
    const strictRef = buildEvaluationTokens(ref, 'all', false);
    const strictTyped = buildEvaluationTokens(typed, 'all', false);
    const hasStrictDiff =
      strictRef.length !== strictTyped.length ||
      strictRef.some((t, i) => t.word !== strictTyped[i]?.word);
    assert.equal(hasStrictDiff, true, `Expected Typing mode (equivalence=false) to treat "${ref}" vs "${typed}" as distinct`);
  }

  // Numbers strictly rejected when enableStenoEquivalence = false
  const strictNumRef = buildEvaluationTokens('25 students', 'all', false);
  const strictNumTyped = buildEvaluationTokens('twenty-five students', 'all', false);
  assert.notEqual(strictNumRef[0]?.word, strictNumTyped[0]?.word);

  // "I am" preserves English verb root "be" (not conflated with time suffix "a.m.")
  const verbAmTokens = buildEvaluationTokens('I am going', 'all', true, (w) => (w === 'am' ? 'be' : w));
  assert.equal(verbAmTokens[1]?.word, 'am');
  assert.equal(verbAmTokens[1]?.verbRoot, 'be');

  const typingEval = readText('src/features/typingAndEvaluation.js');
  assert.ok(
    typingEval.includes('isAudioOrPitmanEquivalenceEnabled('),
    'typingAndEvaluation.js must delegate equivalence gating to isAudioOrPitmanEquivalenceEnabled',
  );
  assert.ok(
    !typingEval.includes("ruleKey.startsWith('exam_')"),
    'typingAndEvaluation.js must not enable steno equivalence for generic exam_ typing rules',
  );
});

test('Request #2: Rearranged executive detailed scorecard layout & dark-mode styling invariants', () => {
  const typingEval = readText('src/features/typingAndEvaluation.js');
  const themePolish = readText('src/styles/theme-polish.css');

  assert.ok(typingEval.includes('rp-sc-overview-grid'), 'Scorecard must use 2-column overview grid');
  assert.ok(typingEval.includes('id="comparison-passage-grid" class="rp-sc-passage-grid"'), 'Passage diff grid must render side-by-side layout');
  assert.ok(typingEval.includes('rp-sc-err-tile'), 'Error breakdown must render sleek top-accent tiles');
  assert.ok(typingEval.includes('is-zero'), 'Zero-mistake tiles should dim visually with .is-zero');

  assert.ok(themePolish.includes('.rp-sc-overview-grid'), 'theme-polish.css must define .rp-sc-overview-grid');
  assert.ok(themePolish.includes('#comparison-passage-grid.rp-sc-passage-grid'), 'theme-polish.css must style 2-column passage diff grid');
  assert.ok(themePolish.includes('[data-theme="dark"] .rp-sc-correct-pill'), 'theme-polish.css must ensure readable dark-mode exact-word pills');
});

