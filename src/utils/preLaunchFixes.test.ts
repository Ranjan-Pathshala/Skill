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
  assert.ok(!mediaJs.includes('Incognito-Safe Cloud Viewer'), 'PDF viewer must NOT render the broken download-triggering Incognito-Safe Cloud Viewer bar');
  assert.ok(mediaJs.includes('sandbox="allow-scripts allow-same-origin"'), 'PDF fallback iframe must be sandboxed without allow-downloads/allow-popups');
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

test('Launch audit: RP Book Store sort dropdown never resets blank and encrypted PDFs stay safe', () => {
  const booksHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/books.html'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');

  const sortBlockMatch = booksHtml.match(/<select[^>]*id="books-sort-select"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(sortBlockMatch, 'books.html must define #books-sort-select');
  const optionValues = Array.from(sortBlockMatch[1].matchAll(/<option\s+value="([^"]+)"/g)).map((m) => m[1]);
  assert.ok(optionValues.includes('recommended'), '#books-sort-select must include recommended option');
  assert.ok(!bookJs.includes("sortSel.value = 'newest'"), 'resetBookStoreFilters must not set nonexistent value newest');
  assert.ok(bookJs.includes("sortSel.value = 'recommended'"), 'resetBookStoreFilters must reset sort dropdown to recommended');
  assert.ok(!bookJs.includes('ignoreEncryption: true'), 'downloadWatermarkedVirtualBook must not save encrypted PDFs with ignoreEncryption: true');
});

test('Launch audit: F11 fullscreen skips redundant alerts, 400MB zero-footprint streaming & GAS speed caches', () => {
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');

  // 1. F11 fullscreen guard skips re-calling requestFullscreen when already in F11 or display-mode fullscreen
  assert.ok(commJs.includes('isPortalAlreadyInF11OrDisplayFullscreen'), 'communityAndAnalytics.js must detect existing F11/display-mode fullscreen');
  assert.ok(commJs.includes("navigationUI: 'hide'"), 'requestExamNativeFullscreen should pass navigationUI: hide');

  // 2. 400 MB fast-bypass in Apps Script + zero Drive footprint headers across PDF & downloads
  assert.ok(codeGs.includes('file.getSize()'), 'Code.gs must check Drive file.getSize() before calling getBlob()');
  assert.ok(codeGs.includes("method: 'head'"), 'Code.gs must probe HEAD Content-Length before UrlFetchApp downloading up to 400 MB external files');
  assert.ok(codeGs.includes('tooLargeForRelay: true'), 'Code.gs must signal tooLargeForRelay for >15 MB files');
  assert.ok(mediaJs.includes('proxyRes.tooLargeForRelay'), 'openPdfModal must handle tooLargeForRelay cleanly without error banner');
  assert.ok(typingJs.includes("link.referrerPolicy = 'no-referrer'"), 'Native streaming downloads must set referrerPolicy = no-referrer');
  assert.ok(typingJs.includes('proxyRes.tooLargeForRelay'), 'downloadItem must fast-handoff tooLargeForRelay files to browser streaming');

  // 3. Apps Script Book Store catalog cache + automatic invalidation
  assert.ok(codeGs.includes('RP_BOOKS_CATALOG_V1_'), 'Code.gs must cache public active Book Store catalog for GitHub Pages speed');
  assert.ok(codeGs.includes("sheetName === 'BOOKS' || sheetName === 'BOOK_COUPONS'"), 'invalidateSheetCache must clear Books catalog cache on writes');
});

test('Launch audit: zero unexpected Drive viewer downloads, full watermark coverage, real DRM modal IDs & clean frontend', () => {
  const mediaProxyTs = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/mediaProxy.ts'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const modalsHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/modals/core-modals.html'), 'utf8');
  const cbtHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/cbttest.html'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const authJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const compCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');

  // 1. No Drive Viewer / Incognito-Safe Cloud Viewer bar and no gview download wrapper around Drive URLs
  assert.ok(!mediaProxyTs.includes('drive.usercontent.google.com/download?id=${encId}&export=download&confirm=t`)}'), 'Drive embed altUrl must not wrap drive.usercontent download URL inside gview');
  assert.ok(!mediaJs.includes('If blank in Incognito, tap Cloud Viewer'), 'Must not render confusing Drive/Cloud Viewer switcher bar');
  assert.ok(mediaJs.includes('id="custom-pdf-embed-iframe" credentialless referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"'), 'PDF embed iframe must strip Drive cookies and block downloads/popouts');
  assert.ok(mediaJs.includes('id="ref-drive-video-iframe" credentialless referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation"'), 'Drive video iframe must strip cookies and block downloads/popouts');

  // 2. Watermark coverage across PDF reader (DOM + diagonal canvas), Video modal, Universal Media modal, Active Exam modal, and CBT Exam interface
  assert.ok(compCss.includes('.watermark-item') && compCss.includes('color: inherit;'), '.watermark-item must inherit contrast color from light/dark modal watermark layers');
  assert.ok(modalsHtml.includes('id="reader-modal"') && modalsHtml.includes('color: #0f172a;'), '#reader-modal must use explicit dark ink watermark for light PDF background in dark mode');
  assert.ok(!modalsHtml.includes('rp-video-watermark-layer'), '#reference-video-modal must not add a duplicate video watermark overlay over the global site watermark');
  assert.ok(cbtHtml.includes('id="cbt-active-interface"') && cbtHtml.includes('global-watermark-layer'), '#cbt-active-interface must include watermark layer');
  assert.ok(!mediaJs.includes('ctx.rotate(-0.55)') && !mediaJs.includes('rp-pdf-page-watermark'), 'In-website PDF viewer must rely solely on the global site watermark rather than stacking extra overlays');
  assert.ok(mediaJs.includes('applyWatermarkToPdfBytes'), 'Downloaded PDFs must still receive per-page PDF watermarks');
  assert.ok(cbtJs.includes('renderGlobalWatermark()'), 'startCbtMockTest must populate CBT watermark layer');

  // 3. Anti-screenshot DRM guard references real modal IDs
  assert.ok(commJs.includes("'reader-modal', 'embedded-image-modal', 'reference-video-modal', 'universal-media-modal', 'active-test-modal', 'cbt-active-interface'"), 'DRM keydown guard must check real modal DOM IDs');
  assert.ok(!commJs.includes("'pdf-viewer-modal'"), 'DRM guard must not check nonexistent pdf-viewer-modal ID');

  // 4. Backend authorizes ANNOUNCEMENTS links and frontend contains no hardcoded personal Gmail
  assert.ok(codeGs.includes("getSheetData('ANNOUNCEMENTS')"), 'handleGetDriveFileBase64 must authorize PDF links posted in ANNOUNCEMENTS');
  assert.ok(!authJs.includes('ranjanpathshala@gmail.com'), 'Frontend auth validation hint must not embed personal Gmail address');
});

test('Regression: openTestComparison declares compHasExplicitWordLimit before rendering Evaluation Scope', () => {
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const fnStart = typingJs.indexOf('function openTestComparison(');
  assert.ok(fnStart > -1, 'openTestComparison must exist');
  const fnEnd = typingJs.indexOf('\nfunction ', fnStart + 20);
  const fnBody = typingJs.slice(fnStart, fnEnd > fnStart ? fnEnd : undefined);

  const declIdx = fnBody.indexOf('const compHasExplicitWordLimit =');
  const useIdx = fnBody.indexOf('compHasExplicitWordLimit ?');
  assert.ok(declIdx > -1, 'openTestComparison must declare const compHasExplicitWordLimit');
  assert.ok(useIdx > declIdx, 'compHasExplicitWordLimit must be declared before its template usage in Evaluation Scope');
});

test('Live-launch speed & stability: lock-free signup/OTP, batch CacheService preload, warm login cache, non-invalidating client telemetry & clearStuckLiveTestState export', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const apiJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const authJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');

  // 1. Signup & forgot-password step 1 OTP send do not block behind ScriptLock
  const writeActionsMatch = codeGs.match(/var\s+WRITE_ACTIONS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(writeActionsMatch, 'WRITE_ACTIONS must exist');
  assert.ok(!/['"]signup['"]\s*:\s*true/.test(writeActionsMatch[1]), 'signup must not hold global ScriptLock because it only stages in CacheService');
  assert.ok(codeGs.includes("if (action === 'forgetPassword' && !String((payload && (payload.otpCode || payload.code)) || '').trim())"), 'forgetPassword sendOtp step must bypass ScriptLock');

  // 2. Batch CacheService preloading is defined and invoked on dashboard, materials, and public stats
  assert.ok(codeGs.includes('function preloadCachedSheetsBatch_(sheetNames)'), 'preloadCachedSheetsBatch_ must exist in backend/Code.gs');
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_([\n    'ANNOUNCEMENTS'"), 'handleGetDashboardData must batch-prefetch sheets');
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_(['MATERIALS', 'SUBTABS', 'USERS', 'SETTINGS', 'CBT_QUESTIONS', 'INSTITUTE_BATCHES'])"), 'handleGetMaterials must batch-prefetch sheets including INSTITUTE_BATCHES');
  assert.ok(codeGs.includes("cache.getAll([baseKey + '_CNT', baseKey + '_0'])"), 'cacheGetChunked must fetch count and first chunk in a single RPC');

  // 3. Frontend telemetry writes must not wipe short read cache; post-login sync fires immediately
  assert.ok(apiJs.includes('NON_CATALOG_INVALIDATING_WRITES') && apiJs.includes('logActivity: true'), 'logActivity and background writes must not wipe _shortReadCache');
  assert.ok(authJs.includes('queueMicrotask(() => {') && authJs.includes('syncPortalDataInBackground(true)'), 'completePortalLoginSuccess must launch dashboard sync immediately via queueMicrotask');

  // 4. clearStuckLiveTestState is exported at module scope & exposed on window for Live Typing/Pitman/Audio recovery
  assert.ok(mediaJs.includes('export function clearStuckLiveTestState()'), 'mediaAndDictation.js must export clearStuckLiveTestState at module scope');
  assert.ok(mediaJs.includes('window.clearStuckLiveTestState = clearStuckLiveTestState;'), 'mediaAndDictation.js must attach clearStuckLiveTestState to window');
  assert.ok(typingJs.includes('typeof window.clearStuckLiveTestState === \'function\''), 'typingAndEvaluation.js must call window.clearStuckLiveTestState on aborted live launches');
});

test('Live-launch security: empty session rejection, uniform failed-login response, OTP cooldown & PII masking, HTML email escaping & stream record uid enforcement', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');

  // 1. Runtime execution test of handleVerifySessionToken rejecting missing userId or token
  const verifyStart = codeGs.indexOf('function handleVerifySessionToken(payload)');
  assert.ok(verifyStart > -1, 'handleVerifySessionToken must exist');
  const verifySnippet = codeGs.slice(verifyStart, verifyStart + 600);
  const runVerify = new Function(`
    var DbConnectionManager = { getCache: function() { return null; } };
    function getSheetData() { return []; }
    ${verifySnippet.slice(0, verifySnippet.indexOf('var cache ='))}
    return { success: true, valid: true };
  }
  return handleVerifySessionToken;
  `)();

  const emptyBoth = runVerify({});
  assert.equal(emptyBoth.valid, false, 'Empty userId and token must be rejected');
  assert.equal(emptyBoth.sessionInvalid, true, 'Empty session must mark sessionInvalid: true');

  const emptyToken = runVerify({ userId: 'USR_123' });
  assert.equal(emptyToken.valid, false, 'Missing sessionToken must be rejected');

  const emptyUser = runVerify({ sessionToken: 'TOK_123' });
  assert.equal(emptyUser.valid, false, 'Missing userId must be rejected');

  // 2. Failed login never exposes alertEmail or victim email in response message and throttles alert emails
  assert.ok(!codeGs.includes('alertEmail: targetAlertEmail'), 'Failed login response must never leak alertEmail');
  assert.ok(codeGs.includes("var failAlertThrottleKey = 'FAIL_ALERT_SENT_'"), 'Failed login alert emails must be throttled per user');

  // 3. OTP dispatch cooldown & masked PII in sendMfaOtp and forgetPassword
  assert.ok(codeGs.includes("var forgetCooldownKey = 'OTP_COOLDOWN_FORGET_'"), 'handleForgetPassword must enforce OTP resend cooldown');
  assert.ok(codeGs.includes("var mfaCooldownKey = 'OTP_COOLDOWN_MFA_'"), 'handleSendMfaOtp must enforce OTP resend cooldown');
  assert.ok(codeGs.includes('maskEmailForDisplay_(u.Email)'), 'handleSendMfaOtp must mask email addresses in responses');
  assert.ok(codeGs.includes('maskMobileForDisplay_(targetMobile)'), 'handleSendMobileVerificationOtp must mask mobile numbers in responses');
  assert.ok(!codeGs.includes('if (waWebhookEnabled)'), 'Dead waWebhookEnabled branch must be removed from backend/Code.gs');

  // 4. HTML email templates escape user-controlled fields
  assert.ok(codeGs.includes("'<div><strong>Full Name:</strong> ' + escapeTelegramHtml(name)"), 'Signup/profile HTML emails must escape name');
  assert.ok(codeGs.includes("Hello <strong>' + escapeTelegramHtml(userName) + '</strong>"), 'Forgot-password HTML emails must escape userName');

  // 5. handleGetStreamRecord never trusts unverified payload.userId
  const streamStart = codeGs.indexOf('function handleGetStreamRecord(payload)');
  assert.ok(streamStart > -1, 'handleGetStreamRecord must exist');
  const streamHead = codeGs.slice(streamStart, streamStart + 1200);
  assert.ok(streamHead.includes("var uid = String(payload._verifiedUserId || '').trim();"), 'handleGetStreamRecord must only trust _verifiedUserId');
  assert.ok(streamHead.includes("if (collection !== 'materials' && !uid && !isAdmin)"), 'handleGetStreamRecord must reject unauthenticated non-material queries');
});

test('Deep bug fixes & performance pass: safe Sheet string coercion, safe JSON.parse, batch Sheet setValues, promoted SESS_META eviction, multi-handler CacheService preloads & scoped proxy cache invalidation', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

  // 1. Non-string Sheet values cannot throw TypeError in adminPanel / mediaAndDictation
  assert.ok(adminJs.includes('String(stb.Type).toLowerCase() === lowerType'), 'Admin subtabs filter must coerce stb.Type to string');
  assert.ok(adminJs.includes("String(item.Type).toLowerCase().replace(/[-_\\s]/g, '').trim()"), 'Admin edit material form must coerce item.Type to string');
  assert.ok(mediaJs.includes("const rawContent = item.ContentOrUrl !== undefined && item.ContentOrUrl !== null ? String(item.ContentOrUrl) : '';"), 'Audio WPM estimator must coerce item.ContentOrUrl to string');

  // 2. Corrupted localStorage Telegram config cannot crash auto community join invites
  assert.ok(commJs.includes('catch (_tgParseErr)'), 'dispatchAutoCommunityJoinInvites must guard JSON.parse on rp_telegram_channel_config_v1');

  // 3. Corrupt SESS_META cache entry cannot throw out of handleVerifySessionToken fast path
  assert.ok(codeGs.includes('catch (_metaParseErr)') && codeGs.includes("cache.remove('SESS_META_' + userId)"), 'handleVerifySessionToken must catch corrupt SESS_META JSON and evict the bad key');

  // 4. Bulk sheet mutations use batched column setValues() and markDirty() + SESS_META eviction
  const promoteStart = codeGs.indexOf('function handleBulkPromoteBatchUsers(payload)');
  const promoteBody = codeGs.slice(promoteStart, promoteStart + 5000);
  assert.ok(promoteBody.includes('userSheet.getRange(2, batchCol, batchColVals.length, 1).setValues(batchColVals)'), 'handleBulkPromoteBatchUsers must write Batch column in a single batched setValues() call');
  assert.ok(promoteBody.includes("DbConnectionManager.markDirty('USERS')"), 'handleBulkPromoteBatchUsers must mark USERS dirty');
  assert.ok(promoteBody.includes("promoCache.removeAll(promotedUserIds.map(function(id) { return 'SESS_META_' + id; }))"), 'handleBulkPromoteBatchUsers must evict SESS_META cache for promoted users');

  const propStart = codeGs.indexOf('function propagateUserIdentityAcrossSheets_(');
  assert.ok(propStart > -1, 'propagateUserIdentityAcrossSheets_ must exist');
  const propBody = codeGs.slice(propStart, propStart + 3200);
  assert.ok(propBody.includes('cached.sh.getRange(2, nameIdx + 1, nameColVals.length, 1).setValues(nameColVals)'), 'propagateUserIdentityAcrossSheets_ must batch column writes with setValues()');
  assert.ok(propBody.includes('DbConnectionManager.markDirty(dName)'), 'propagateUserIdentityAcrossSheets_ must call markDirty before invalidating cache');

  // 5. All major read handlers batch-preload CacheService sheets
  assert.ok(codeGs.includes("'DASHBOARD_BANNERS', 'DATE_BANNERS', 'SCHEDULED_LIVE_TESTS'"), 'handleGetDashboardData must preload banner/live-test/batch/cloud-state sheets');
  const adminStart = codeGs.indexOf('function handleGetAdminData(payload)');
  const adminHead = codeGs.slice(adminStart, adminStart + 2800);
  assert.ok(adminHead.includes('preloadCachedSheetsBatch_(['), 'handleGetAdminData must batch-preload Admin Control Center sheets');
  const driveStart = codeGs.indexOf('function handleGetDriveFileBase64(payload)');
  const driveHead = codeGs.slice(driveStart, driveStart + 2600);
  assert.ok(driveHead.includes('preloadCachedSheetsBatch_(['), 'handleGetDriveFileBase64 must batch-preload authorization sheets for non-staff callers');
  const lbStart = codeGs.indexOf('function handleGetBatchLeaderboard(payload)');
  assert.ok(codeGs.slice(lbStart, lbStart + 900).includes('preloadCachedSheetsBatch_(['), 'handleGetBatchLeaderboard must batch-preload sheets');
  const booksStart = codeGs.indexOf('function handleGetBooks(payload)');
  assert.ok(codeGs.slice(booksStart, booksStart + 1400).includes("preloadCachedSheetsBatch_(['BOOKS', 'BOOK_COUPONS'"), 'handleGetBooks must batch-preload BOOKS and BOOK_COUPONS');

  // 6. Express GAS proxy does not flush getPublicStats on every logActivity and scopes student book/wishlist/OTP mutations
  assert.ok(!serverTs.includes("action === 'logActivity' || action === 'verifyMfaOtp'"), 'logActivity must not evict getPublicStats cache on every page view');
  assert.ok(serverTs.includes("'forgetPassword'") && serverTs.includes("'saveStudentWishlist'"), 'server.ts must scope forgetPassword and wishlist saves as user_private mutations');
  assert.ok(serverTs.includes("'submitBookOrder'") && serverTs.includes("'saveBookReview'"), 'server.ts must scope student book orders and reviews as user_shared mutations');
});





