import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEvaluationTokens,
  computeStenoAlignmentDpAsync,
  findOptimalReachedRefCount,
  isSpellingMistake,
} from './evaluationEngine.ts';
import { computeTopMistakeAndAccuracySummary } from './enterpriseHelpers.ts';
import { resolveAuthoritativeFooterStats } from './portalStats.ts';
import { classifyWeakOutlineCanonicalSource } from './weakVaultClassifier.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('UserFix 1 & 4: Up-to-last-reached evaluation trims master passage accurately and excludes left trailing words', async () => {
  const sampleWords = [
    'The', 'commission', 'examined', 'every', 'proposal', 'submitted', 'by', 'regional', 'officers', 'regarding',
    'transparent', 'governance', 'and', 'financial', 'discipline.', 'Moreover,', 'citizens', 'expect', 'timely', 'delivery',
    'of', 'essential', 'public', 'services', 'across', 'every', 'district.', 'Finally,', 'the', 'report',
    'emphasized', 'that', 'the', 'state', 'of', 'affairs', 'in', 'the', 'capital', 'remained', 'steady.'
  ];
  const fullMaster = sampleWords.join(' ');
  const typedPartial = sampleWords.slice(0, 10).join(' ');

  const refTokens = buildEvaluationTokens(fullMaster, 'fullstop_only', true);
  const userTokens = buildEvaluationTokens(typedPartial, 'fullstop_only', true);
  const dpRes = await computeStenoAlignmentDpAsync(refTokens, userTokens);

  const reachedCount = findOptimalReachedRefCount(dpRes.dpFlat, dpRes.stride, dpRes.m, dpRes.n);
  assert.equal(reachedCount, 10, 'findOptimalReachedRefCount must stop right at the 10th reached word without pulling into unreached text');

  // Even when a trailing common word ("the") appears right before stopping, cutoff must not jump far into unreached text.
  const commonTailWords = [...sampleWords.slice(0, 9), 'the'];
  const commonUserTokens = buildEvaluationTokens(commonTailWords.join(' '), 'fullstop_only', true);
  const dpCommon = await computeStenoAlignmentDpAsync(refTokens, commonUserTokens);
  const commonCutoff = findOptimalReachedRefCount(dpCommon.dpFlat, dpCommon.stride, dpCommon.m, dpCommon.n);
  assert.ok(commonCutoff <= 11, `Common trailing word must not latch deep into unreached passage (got ${commonCutoff})`);

  const typingJs = read('src/features/typingAndEvaluation.js');
  assert.ok(typingJs.includes('findOptimalReachedRefCount'), 'typingAndEvaluation.js must use findOptimalReachedRefCount');
  assert.ok(typingJs.includes('reachedRefSlice = fullRefTokens.slice(0, compEffectiveReached)'), 'Evaluation must trim Master Passage words/strokes strictly to last reached in stop_at_last scope');
  assert.ok(typingJs.includes('Master passage cut off here') && !typingJs.includes('unreachedSnippetHtml'), 'Evaluation must omit trailing unreached text snippet after the cutoff badge');
});

test('UserFix 2: Highest Mistake Words includes ONLY words where a lower mistake was skipped', () => {
  const onlySingleErrors = computeTopMistakeAndAccuracySummary({
    matchingWords: 85,
    totalWordsMaterial: 100,
    spellingWordsCount: 3,
    wrongWordsCount: 1,
    sectionWiseMistakeDetails: {
      spellingErrors: [
        { refWord: 'parliament', userWord: 'parlament' },
        { refWord: 'parliament', userWord: 'parliamant' },
      ],
      capitalErrors: [{ refWord: 'government', userWord: 'Government' }],
      multiMistakeWords: [],
    },
  });
  assert.equal(onlySingleErrors.highestMistakeWordsCount, 0, 'Repeated word across different positions without skipped lower mistake must NOT be counted');

  const withSkipped = computeTopMistakeAndAccuracySummary({
    matchingWords: 85,
    totalWordsMaterial: 100,
    spellingWordsCount: 2,
    sectionWiseMistakeDetails: {
      multiMistakeWords: [
        { refWord: 'Parliament,', userWord: 'parlament', countedLabel: 'Spelling (-1)', skippedLabels: ['Cap (-0.5)', 'Punct (-0.5)'] },
        { refWord: 'Minister', userWord: 'minister', countedLabel: 'Cap (-0.5)', skippedLabels: [] },
      ],
    },
  });
  assert.equal(withSkipped.highestMistakeWordsCount, 1, 'Only multiMistakeWords entries with non-empty skippedLabels count');
  assert.equal(withSkipped.repeatedMistakeWordsList[0].word, 'parliament');
  assert.equal(withSkipped.repeatedMistakeWordsList[0].count, 3);

  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');
  assert.ok(typingJs.includes('Highest Mistake Words (Lower Mistake Skipped)'));
  assert.ok(codeGs.includes('Highest Mistake Words (Lower Skipped)'));
});

test('UserFix 3: Multiple submit & locked reattempt prevention across Typing, CBT, Learning & Backend', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const cbtJs = read('src/features/cbtArena.js');
  const videoJs = read('src/features/videoAndTutor.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(typingJs.includes('export function assignFreshAttemptToken('), 'Typing/Audio/Pitman must generate unique per-attempt tokens');
  assert.ok(typingJs.includes('_submittedAttemptTokens.has(activeAttemptToken)'), 'Typing/Audio/Pitman must block duplicate submissions for the same attempt token');
  assert.ok(typingJs.includes('reattemptLocked:'), 'saveTestHistory payload must declare reattemptLocked flag for server check');

  assert.ok(cbtJs.includes('assignFreshAttemptToken') && cbtJs.includes('_cbtSubmittedAttemptTokens'), 'CBT must track & deduplicate per-attempt submissions');
  const draftIdx = cbtJs.indexOf('Resume Saved CBT Progress');
  const lockIdx = cbtJs.indexOf('This CBT exam has already been submitted');
  assert.ok(lockIdx !== -1 && (draftIdx === -1 || lockIdx < draftIdx), 'CBT reattempt lock check must run before saved-draft resume prompt');

  assert.ok(videoJs.includes('assignFreshAttemptToken'), 'Learning ephemeral launch must assign a fresh attempt token');
  assert.ok(codeGs.includes('HIST_ATTEMPT_') && codeGs.includes('duplicateBlocked: true'), 'Apps Script handleSaveTestHistory must block duplicate/reattempt-locked submissions server-side');
});

test('UserFix 5: Audio speed & track stability across dormant stage, visibility change, close/reopen, and replay', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('rp_active_audio_session_v1'), 'Must persist active audio session speed & track index in localStorage');
  assert.ok(mediaJs.includes('visibilitychange') && mediaJs.includes('_reapplyAuthoritativeDictationSpeed'), 'Must re-enforce locked playback speed after tab/app dormancy');
  assert.ok(mediaJs.includes("addEventListener('ratechange'"), 'HTML5 audio element must guard against OS/browser silent rate resets');
  assert.ok(mediaJs.includes('restartYouTubeAudio') && mediaJs.includes("sendYouTubeAudioCommand('setPlaybackRate'"), 'YouTube replay must re-apply locked playback rate smoothly after seek/play');
});

test('UserFix 6: Tab loading performance fixes avoid redundant sync & unhydrated-item cooldown bypass', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const apiJs = read('src/features/apiAndCore.js');
  const adminJs = read('src/features/adminPanel.js');
  const bookJs = read('src/features/bookStore.js');
  const authJs = read('src/features/authAndNavigation.js');

  assert.ok(!dashJs.includes('if (!forceRefresh && !hasUnhydratedItems'), 'loadMaterials must not disable cooldown simply because deferred metadata items have empty passages');
  assert.ok(dashJs.includes('120000'), 'loadMaterials cooldown must reduce redundant background re-fetches');
  assert.ok(apiJs.includes('90000'), 'syncPortalDataInBackground non-forced cooldown must throttle rapid tab switches');
  assert.ok(adminJs.includes('90000') || (adminJs.includes('adminCooldownMs') && adminJs.includes('180000')), 'loadAdminData silent cooldown must avoid redundant admin table rebuilds');
  assert.ok(bookJs.includes('_inFlightBookStoreFetch') && bookJs.includes('_lastBookStoreFetchedAt'), 'BookStore load must coalesce in-flight requests and respect cache cooldown');
  assert.ok(authJs.includes('renderMountedAdminNow(true)'), 'Admin route mount must pass skipLoad=true when post-mount hook already triggered loadAdminData');
});

test('UserFix 7: Audio Hide-Words -> Weak Vault routes strictly to Audio (never Pitman)', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(
    mediaJs.includes("inspectPitmanWordInVault('${safeJs}', false, 'audio')"),
    'Audio Hard Words chips must explicitly pass "audio" source to inspectPitmanWordInVault / Weak Vault'
  );

  // Even when a user has only submitted Pitman/Typing tests so far (0 submitted Audio tests),
  // an explicit Audio Hard Words lookup MUST remain classified as 'audio'.
  const res = classifyWeakOutlineCanonicalSource(
    {
      word: 'Parliamentary',
      sourceType: 'audio',
      examName: 'Audio Hard Words (SSC 80 WPM)',
    },
    {
      historyStreams: {
        hasAudio: false,
        hasPitman: true,
        hasTyping: true,
        totalNonCbt: 5,
      },
    }
  );
  assert.equal(res, 'audio', 'Explicit Audio Hard Words lookup must remain under audio source');
});

test('UserFix 8: Transcribe Now blocked while audio passage is not loaded or still hydrating', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('_rpDictationWordsHydrating'), 'Must track active material passage hydration state');
  assert.ok(mediaJs.includes('isDictationPassageReadyForTranscription'), 'Must validate passage readiness before opening transcription');
  assert.ok(mediaJs.includes('syncTranscribeNowButtonState'), 'Must disable #dictation-transcribe-now-btn while passage words are still loading');
});

test('UserFix 9: Active and tracked student counts exclude non-students/blocked/duplicates and respect server 0', () => {
  const zeroActive = resolveAuthoritativeFooterStats({
    serverStats: { totalUsers: 42, activeUsers: 0, totalVisits: 510 },
    cachedStats: { totalUsers: 50, activeUsers: 12, totalVisits: 400 },
    hasAuthoritativeServerStats: true,
  });
  assert.equal(zeroActive.activeUsers, 0, 'Authoritative server 0 activeUsers must not be replaced by cached/synthetic 1');
  assert.equal(zeroActive.totalUsers, 42);

  const commJs = read('src/features/communityAndAnalytics.js');
  const codeGs = read('backend/Code.gs');
  assert.ok(commJs.includes('eligibleStudents') && commJs.includes('totalActiveStudents') && commJs.includes('allStudentStats.slice('), 'Attendance Matrix must filter to deduplicated eligible students and compute KPIs over all students');
  assert.ok(codeGs.includes('function _isEligibleTrackedStudentRow_(') && codeGs.includes('function computePortalActiveAndTotalUsersSummary_('), 'Code.gs must share unified eligible-student filter across stats, admin, Telegram, and Email');
  assert.ok(!codeGs.includes('function countEligibleTrackedStudents_('), 'Dead unused countEligibleTrackedStudents_ helper must remain removed');
  assert.ok(codeGs.includes('eligibleReportStudents'), 'Daily category Telegram & Email batch digests must use deduplicated eligible student list');
});

test('UserFix 10: Weak Vault fixes V8 yearless date parsing, memo invalidation, and per-source practice', () => {
  const weakJs = read('src/features/weakVaultAndPlanner.js');
  assert.ok(weakJs.includes('export function parseWeakVaultFlexibleTimestampMs('), 'Weak Vault must export yearless short-date parser');
  assert.ok(weakJs.includes('nowYear = new Date().getFullYear()'), 'Yearless short dates like "03 Apr" must resolve to current/previous year instead of V8 default 2001');
  assert.ok(weakJs.includes('invalidateWeakVaultMemoCache()'), 'Weak Vault sync writes must invalidate memo cache immediately');
  assert.ok(weakJs.includes('__currentInspectedPitmanSource') && weakJs.includes("preferredSourceType = ''"), 'Weak Vault inspector & mastery must stay isolated per source (audio/pitman/typing)');
});

test('UserFix 11: Separate Spelling vs Wrong (Extra Rule) columns and route Wrong words into Extra Words showing', () => {
  assert.equal(isSpellingMistake('government', 'goverment'), true, 'Orthographic typo must classify as Spelling mistake');
  assert.equal(isSpellingMistake('parliament', 'parlament'), true, 'Missing letter must classify as Spelling mistake');
  assert.equal(isSpellingMistake('the', 'hte'), true, 'Adjacent transposition must classify as Spelling mistake');
  assert.equal(isSpellingMistake('government', 'elephant'), false, 'Completely unrelated word must classify as Wrong (Extra Rule)');
  assert.equal(isSpellingMistake('minister', 'building'), false, 'Unrelated substitution must classify as Wrong (Extra Rule)');

  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');
  assert.ok(typingJs.includes('sectionWiseMistakeDetails.spellingErrors'), 'Section-wise details must expose spellingErrors list separately');
  assert.ok(typingJs.includes("entryKind: 'wrong_word'") && typingJs.includes('isWrongFollowsExtra: true'), 'Wrong unrelated words must be routed into extraWords showing with Wrong -> Extra Rule marker');
  assert.ok(typingJs.includes('Wrong (Extra Rule)') && typingJs.includes('deductExtraWord'), 'Wrong words must display in separate column and follow deductExtraWord rule');
  assert.ok(codeGs.includes('spellingError') && codeGs.includes('wrongWordDeduction'), 'Apps Script history & scorecard PDF must persist and show separate Spelling vs Wrong (Extra Rule) metrics');
});
