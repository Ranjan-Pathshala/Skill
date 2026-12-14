import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeStenoAlignmentDpAsync,
  computeStenoAlignmentDpFlat,
  computeTokenCountForLimit,
  doEvaluationTokensAlign,
  resolveMasterPassageEvaluationPolicy,
  buildEvaluationTokens,
} from './evaluationEngine.ts';

test('Master passage evaluation policy: Skill Typing & Uploaded Learning Passage rules', () => {
  const sampleText = Array.from({ length: 100 }, (_, i) => `word${i + 1}`).join(' ');
  const sampleTokens = buildEvaluationTokens(sampleText, 'all', false);

  // Case 1: Admin set "Show Full Passage" (initialWords = 0) -> evaluate ONLY up to last word user typed
  const fullShowTyping = resolveMasterPassageEvaluationPolicy({
    isStenoExam: false,
    rules: { initialWordsMode: 'all', initialWords: 0, _adminMinInitialWords: 0, _userModifiedLimit: false },
    fullRefTokens: sampleTokens,
    userTokensLength: 35,
    showingCompletePassageOverride: false,
    is5StrokeRule: false,
  });
  assert.equal(fullShowTyping.mode, 'last_typed_only');
  assert.equal(fullShowTyping.shouldExcludeUnreachedTrailing, true);
  assert.equal(fullShowTyping.minMasterTokens, 0);

  // Case 2: Admin set a word/stroke limit A (e.g. 40 words) and user did NOT modify it -> strict full limit A
  const adminLimitUntouched = resolveMasterPassageEvaluationPolicy({
    isStenoExam: false,
    rules: { initialWordsMode: 'custom', initialWords: 40, _adminMinInitialWords: 40, _userModifiedLimit: false },
    fullRefTokens: sampleTokens.slice(0, 40),
    userTokensLength: 25,
    showingCompletePassageOverride: false,
    is5StrokeRule: false,
  });
  assert.equal(adminLimitUntouched.mode, 'full_strict');
  assert.equal(adminLimitUntouched.shouldExcludeUnreachedTrailing, false);
  assert.equal(adminLimitUntouched.minMasterTokens, 40);

  // Case 3: Admin set limit A (40 words), user modified limit upward (75 words) ->
  // evaluate up to user's last typed word, with strict minimum floor of admin limit A (40 tokens)
  const userModifiedUp = resolveMasterPassageEvaluationPolicy({
    isStenoExam: false,
    rules: {
      initialWordsMode: 'custom',
      initialWords: 75,
      _adminMinInitialWords: 40,
      _userModifiedLimit: true,
      _manualUserLimitApplied: 75,
    },
    fullRefTokens: sampleTokens.slice(0, 75),
    userTokensLength: 28,
    showingCompletePassageOverride: false,
    is5StrokeRule: false,
  });
  assert.equal(userModifiedUp.mode, 'last_typed_with_min_floor');
  assert.equal(userModifiedUp.shouldExcludeUnreachedTrailing, true);
  assert.equal(userModifiedUp.minMasterTokens, 40);

  // Case 4: Admin set limit A (30 words), user clicked "Show Complete Passage" -> floor stays 30 tokens
  const userClickedComplete = resolveMasterPassageEvaluationPolicy({
    isStenoExam: false,
    rules: { initialWordsMode: 'custom', initialWords: 30, _adminMinInitialWords: 30 },
    fullRefTokens: sampleTokens,
    userTokensLength: 55,
    showingCompletePassageOverride: true,
    is5StrokeRule: false,
  });
  assert.equal(userClickedComplete.mode, 'last_typed_with_min_floor');
  assert.equal(userClickedComplete.shouldExcludeUnreachedTrailing, true);
  assert.equal(userClickedComplete.minMasterTokens, 30);

  // Case 5: 5-stroke rule floor calculation: 60 keystrokes minimum floor
  const strokeText = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango';
  const strokeTokens = buildEvaluationTokens(strokeText, 'all', false);
  const minTokensFor60Strokes = computeTokenCountForLimit(strokeTokens, 60, true);
  assert.ok(minTokensFor60Strokes >= 1 && minTokensFor60Strokes < strokeTokens.length);
  const strokeFloorPolicy = resolveMasterPassageEvaluationPolicy({
    isStenoExam: false,
    rules: {
      wordCountRule: '5stroke',
      initialWordsMode: 'custom',
      initialWords: 120,
      _adminMinInitialWords: 60,
      _userModifiedLimit: true,
    },
    fullRefTokens: strokeTokens,
    userTokensLength: 5,
    showingCompletePassageOverride: false,
    is5StrokeRule: true,
  });
  assert.equal(strokeFloorPolicy.mode, 'last_typed_with_min_floor');
  assert.equal(strokeFloorPolicy.minMasterTokens, minTokensFor60Strokes);
});

test('Master passage evaluation policy: Audio Dictation & Pitman always evaluate full passage or exact selected range', () => {
  const sampleText = Array.from({ length: 80 }, (_, i) => `steno${i + 1}`).join(' ');
  const tokens = buildEvaluationTokens(sampleText, 'all', false);
  const policy = resolveMasterPassageEvaluationPolicy({
    isStenoExam: true,
    rules: { initialWordsMode: 'all', initialWords: 0, _userModifiedLimit: true },
    fullRefTokens: tokens,
    userTokensLength: 30,
    showingCompletePassageOverride: true,
    is5StrokeRule: false,
  });
  assert.equal(policy.mode, 'full_strict', 'Audio & Pitman must always use full_strict');
  assert.equal(policy.shouldExcludeUnreachedTrailing, false, 'Audio & Pitman must never drop unreached trailing words');
  assert.equal(policy.minMasterTokens, tokens.length);
});

test('Fast flat Int32Array DP matches async chunked DP, handles singular/plural & runs in <250ms for 500 words', async () => {
  const refWords: string[] = [];
  const typedWords: string[] = [];
  for (let i = 0; i < 500; i++) {
    const w = i % 10 === 0 ? 'child' : (i % 7 === 0 ? 'committee' : `token${i}`);
    refWords.push(w);
    if (i % 25 === 0) {
      typedWords.push(w === 'child' ? 'children' : `${w}s`);
    } else if (i % 40 !== 0) {
      typedWords.push(w);
    }
  }
  const refTokens = buildEvaluationTokens(refWords.join(' '), 'all', false);
  const typedTokens = buildEvaluationTokens(typedWords.join(' '), 'all', false);

  const [childTok] = buildEvaluationTokens('child', 'all', false);
  const [childrenTok] = buildEvaluationTokens('children', 'all', false);
  const [bookTok] = buildEvaluationTokens('book', 'all', false);
  const [booksTok] = buildEvaluationTokens('books', 'all', false);
  const [appleTok] = buildEvaluationTokens('apple', 'all', false);

  assert.equal(doEvaluationTokensAlign(childTok, childrenTok), true);
  assert.equal(doEvaluationTokensAlign(bookTok, booksTok), true);
  assert.equal(doEvaluationTokensAlign(bookTok, appleTok), false);

  const t0 = Date.now();
  const syncRes = computeStenoAlignmentDpFlat(refTokens, typedTokens);
  const syncMs = Date.now() - t0;
  assert.ok(syncMs < 250, `Sync flat DP on 500 words took ${syncMs}ms, expected < 250ms`);

  const progressValues: number[] = [];
  const asyncRes = await computeStenoAlignmentDpAsync(refTokens, typedTokens, (ratio) => {
    progressValues.push(ratio);
  });

  assert.equal(asyncRes.stride, syncRes.stride);
  assert.equal(asyncRes.lcsLength, syncRes.lcsLength, 'Async and sync DP LCS scores must match identically');
  assert.ok(progressValues.length >= 1, 'Async DP must emit progress updates');
  assert.equal(progressValues[progressValues.length - 1], 1, 'Async DP final progress must reach 1.0');
  for (let i = 1; i < progressValues.length; i++) {
    assert.ok(progressValues[i] >= progressValues[i - 1], 'Async DP progress must be monotonically non-decreasing');
  }
});

test('Pre-launch static invariants: Incognito PDFs, 6 F11 Fullscreen modes, 1-100% progress, & GAS compatibility', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const videoJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/videoAndTutor.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');

  // 1. Incognito PDF backend & frontend fixes (Book Store + Video section)
  assert.ok(codeGs.includes("var isOptionalAuthFileRead = (action === 'getDriveFileBase64');"), 'Code.gs must allow guest/Incognito optional-auth entry for getDriveFileBase64');
  assert.ok(codeGs.includes('var isSampleReq = Boolean(payload && payload.isBookSample === true);'), 'Code.gs must authorize RP Store Free 3-Page Book Samples');
  assert.ok(codeGs.includes('tokenMatch(safeM.ExtraMetaJson)'), 'Code.gs must check ExtraMetaJson for Video section attached PDFs');
  assert.ok(codeGs.includes('normalizeUrlForAuthCompare'), 'Code.gs must normalize GitHub/Drive URLs during getDriveFileBase64 authorization');
  assert.ok(mediaJs.includes('Incognito-Safe Cloud Viewer'), 'PDF viewer must offer Incognito-Safe Cloud Viewer switcher for Drive embeds');
  assert.ok(mediaJs.includes('preferAttachedPdf: true'), 'Video section attached PDF launcher must pass preferAttachedPdf: true');
  assert.ok(mediaJs.includes('isBookSample: Boolean(maxPreviewPages > 0 || normalizedOpts?.isBookSample)'), 'openPdfModal must pass isBookSample flag to getDriveFileBase64');
  assert.ok(bookJs.includes('isBookSample: true'), 'openBookFreeSamplePreview must pass isBookSample: true');

  // 2. Native F11 Fullscreen across all 6 test/practice modes
  assert.ok(mediaJs.includes('startAudioDictationTestById') && mediaJs.includes('window.requestExamNativeFullscreen(true)'), 'Audio Dictation & Touch Studio must request native fullscreen');
  assert.ok(typingJs.includes('startConfiguredTypingExam') && typingJs.includes('window.requestExamNativeFullscreen(true)'), 'Skill Typing & Pitman tests must request native fullscreen');
  assert.ok(videoJs.includes('launchLearningEphemeralExercise') && videoJs.includes('window.requestExamNativeFullscreen(true)'), 'Uploaded Learning Passage must request native fullscreen');
  assert.ok(cbtJs.includes('startCbtMockTest') && cbtJs.includes('window.requestExamNativeFullscreen(true)'), 'CBT Mock Exam must request native fullscreen');

  // 3. Fast 1-100% progress overlay without hanging
  assert.ok(typingJs.includes('computeStenoAlignmentDpAsync'), 'Steno/Typing test submit must use non-blocking async flat DP');
  assert.ok(typingJs.includes("showTestSubmissionProgressOverlay('Submitting Your Test...', 1,"), 'Steno/Typing submit must start progress at 1%');
  assert.ok(typingJs.includes("showTestSubmissionProgressOverlay('Scorecard Ready!', 100,"), 'Steno/Typing submit must reach 100%');
  assert.ok(cbtJs.includes("showTestSubmissionProgressOverlay('Submitting CBT Exam...', 1,"), 'CBT exam submit must start progress at 1%');
  assert.ok(cbtJs.includes("showTestSubmissionProgressOverlay('CBT Scorecard Ready!', 100,"), 'CBT exam submit must reach 100%');
  assert.ok(!mediaJs.includes('if (portalState.currentReferenceText && !hasExplicitWordRangeSelected) {\n        portalState.currentReferenceText = preparePassageForInitialWordsRule'), 'Audio Full Passage must NOT truncate master passage with initialWords');
});
