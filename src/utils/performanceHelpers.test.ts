import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeTypingHighlightSegments,
  shouldRecordProctoringViolation,
  diffHeaderViewportMetrics,
  computeTotalActiveStudySeconds,
  normalizeProxyCachePayload,
  diagnoseGasNonJsonResponse,
  resolveInitialPortalTab,
  shouldFetchHistoryDetail,
  hasUnsupportedPdfScript,
  cleanPdfAsciiText,
  shouldTryDirectCorsBeforeGasRelay,
} from './performanceHelpers.ts';

const ROOT = process.cwd();

test('computeTypingHighlightSegments splits reference text into at most 3 segments accurately', () => {
  assert.deepEqual(computeTypingHighlightSegments('', 0), {
    beforeText: '',
    activeChar: '',
    activeIsCompleted: false,
    afterText: '',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello World', 0), {
    beforeText: '',
    activeChar: 'H',
    activeIsCompleted: false,
    afterText: 'ello World',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello World', 5), {
    beforeText: 'Hello',
    activeChar: ' ',
    activeIsCompleted: false,
    afterText: 'World',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello', 5), {
    beforeText: 'Hell',
    activeChar: 'o',
    activeIsCompleted: true,
    afterText: '',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello', 99), {
    beforeText: 'Hell',
    activeChar: 'o',
    activeIsCompleted: true,
    afterText: '',
  });
});

test('shouldRecordProctoringViolation deduplicates simultaneous blur + visibilitychange focus events', () => {
  assert.equal(shouldRecordProctoringViolation('focus', 10000, 0, 1500), true);
  // Simultaneous visibilitychange 12ms after blur must be suppressed
  assert.equal(shouldRecordProctoringViolation('focus', 10012, 10000, 1500), false);
  // After cooldown expires, a genuinely new tab switch is counted
  assert.equal(shouldRecordProctoringViolation('focus', 12000, 10000, 1500), true);
  // Non-focus violations (fullscreen exit) are not suppressed by focus timestamp
  assert.equal(shouldRecordProctoringViolation('fullscreen', 10050, 10000, 1500), true);
});

test('diffHeaderViewportMetrics avoids redundant root CSS var writes when metrics are unchanged', () => {
  const first = { vvh: 900, vvTop: 0, headerBottom: 68, isShortVkb: false, isScrolled: false };
  const initialDiff = diffHeaderViewportMetrics(null, first);
  assert.equal(initialDiff.anyChanged, true);
  assert.equal(initialDiff.changedVvh, true);
  assert.equal(initialDiff.changedHeaderBottom, true);

  // Identical frame on scroll within same threshold -> zero DOM mutations
  const sameDiff = diffHeaderViewportMetrics(first, { ...first });
  assert.equal(sameDiff.anyChanged, false);
  assert.equal(sameDiff.changedVvh, false);
  assert.equal(sameDiff.changedHeaderBottom, false);
  assert.equal(sameDiff.changedScrolled, false);

  // Only scroll state toggled -> only header class should update
  const scrollDiff = diffHeaderViewportMetrics(first, { ...first, isScrolled: true });
  assert.equal(scrollDiff.anyChanged, true);
  assert.equal(scrollDiff.changedScrolled, true);
  assert.equal(scrollDiff.changedVvh, false);
  assert.equal(scrollDiff.changedHeaderBottom, false);
});

test('computeTotalActiveStudySeconds does not double-count persisted seconds', () => {
  assert.equal(computeTotalActiveStudySeconds(120, 0), 120);
  assert.equal(computeTotalActiveStudySeconds(120, 7), 127);
  assert.equal(computeTotalActiveStudySeconds(-5, -10), 0);
});

test('normalizeProxyCachePayload strips transport metadata so /api/gas-warm matches real browser requests', () => {
  const browserPublicPayload = {
    deviceName: 'Chrome on Windows',
    authDeviceName: 'Chrome on Windows',
    deviceId: 'DEV-123',
    authDeviceId: 'DEV-123',
    sessionToken: 'SESS-abc',
    authSessionToken: 'SESS-abc',
    authUserId: 'U-1',
    requesterId: 'U-1',
    requesterName: 'Alice',
  };
  const warmPayload = {};
  assert.deepEqual(
    normalizeProxyCachePayload(browserPublicPayload, true),
    normalizeProxyCachePayload(warmPayload, true),
  );

  // For user-scoped actions, preserve semantic parameters while stripping device/session transport keys
  const userPayload = {
    userId: 'U-1',
    type: 'audio',
    deviceName: 'Safari on iOS',
    deviceId: 'DEV-999',
    sessionToken: 'SESS-xyz',
  };
  assert.deepEqual(normalizeProxyCachePayload(userPayload, false), {
    type: 'audio',
    userId: 'U-1',
  });
});

test('startup & backend performance invariants hold across index.html and backend/Code.gs', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('pdf-lib.min.js'), 'index.html must lazy-load pdf-lib instead of blocking startup');
  assert.ok(!html.includes('pdf.min.js'), 'index.html must lazy-load pdf.js instead of blocking startup');
  assert.ok(!html.includes('d3.v7.min.js'), 'index.html must lazy-load d3 instead of blocking startup');
  assert.ok(!html.includes('npm/chart.js'), 'index.html must lazy-load Chart.js instead of blocking startup');

  const gasCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(gasCode.includes('function getLastSheetRowsFast_('), 'backend/Code.gs must define getLastSheetRowsFast_');
  assert.ok(
    gasCode.includes("getLastSheetRowsFast_('ACTIVITY_LOGS', 120)"),
    'handleGetPublicStats must use tail-only ACTIVITY_LOGS read',
  );

  const apiCode = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(
    apiCode.includes("'getMandatoryMobileVerificationSetting': true"),
    'getMandatoryMobileVerificationSetting must be in READ_ONLY_ACTIONS so it never wipes _shortReadCache',
  );
  assert.ok(
    apiCode.includes('_publicFooterStatsInFlight'),
    'fetchPublicFooterStats must deduplicate concurrent boot requests',
  );
  assert.ok(
    gasCode.includes('initSheets();') && gasCode.includes('SPREADSHEET_ID'),
    'authorizeAllPortalPermissions must initialize all sheets and support SPREADSHEET_ID fallback',
  );
});

test('diagnoseGasNonJsonResponse classifies doPost missing, access gate, 404, and unbound store errors without exposing hosting details', () => {
  const jaDoPost = diagnoseGasNonJsonResponse('<title>エラー</title>スクリプト関数が見つかりません: doPost', 200);
  assert.match(jaDoPost, /missing its active API entry handler/i);

  const enDoPost = diagnoseGasNonJsonResponse('Script function not found: doPost', 200);
  assert.match(enDoPost, /missing its active API entry handler/i);

  const authGate = diagnoseGasNonJsonResponse('<html><a href="https://accounts.google.com/ServiceLogin">Sign in</a></html>', 200);
  assert.match(authGate, /public access permissions/i);

  const notFound = diagnoseGasNonJsonResponse('Sorry, unable to open the file at this time.', 404);
  assert.match(notFound, /404/);

  const unbound = diagnoseGasNonJsonResponse('TypeError: Cannot read properties of null (reading getSheetByName)', 500);
  assert.match(unbound, /not linked to its active data store/i);

  for (const msg of [jaDoPost, enDoPost, authGate, notFound, unbound]) {
    assert.doesNotMatch(msg, /apps script|google sheet|code\.gs|github|google drive/i);
  }
});

test('resolveInitialPortalTab maps legacy browser history hashes and guards admin routes for students', () => {
  const tabs = ['dashboard', 'test', 'typingtest', 'learningtyping', 'feedback', 'profile', 'admin'];
  assert.deepEqual(resolveInitialPortalTab('#history', '', tabs, false), { tab: 'test' });
  assert.deepEqual(resolveInitialPortalTab('#typing', '', tabs, false), { tab: 'typingtest' });
  assert.deepEqual(resolveInitialPortalTab('#learning', '', tabs, false), { tab: 'learningtyping' });
  assert.deepEqual(resolveInitialPortalTab('#help', '', tabs, false), { tab: 'feedback' });
  assert.deepEqual(resolveInitialPortalTab('#buy-plans', '', tabs, false), { tab: 'profile', profileSubtab: 'buy-plans' });
  assert.deepEqual(resolveInitialPortalTab('#admin', '', tabs, false), { tab: 'dashboard' });
  assert.deepEqual(resolveInitialPortalTab('#admin', '', tabs, true), { tab: 'admin' });
});

test('shouldFetchHistoryDetail avoids redundant shorthand-pad network calls for Typing tests with loaded transcripts', () => {
  // Typing test already has refText + userText -> NO extra network call needed even without padUrl
  assert.equal(shouldFetchHistoryDetail({
    hasRefText: true,
    hasUserText: true,
    hasPadUrl: false,
    isStenoExam: false,
    isCbtExam: false,
    cbtReviewCount: 0,
    isAsyncHydrated: false,
  }), false);

  // Steno test missing shorthand pad URL -> fetch detail
  assert.equal(shouldFetchHistoryDetail({
    hasRefText: true,
    hasUserText: true,
    hasPadUrl: false,
    isStenoExam: true,
    isCbtExam: false,
    cbtReviewCount: 0,
    isAsyncHydrated: false,
  }), true);

  // CBT test with 0 review items loaded -> fetch detail once, then stop after hydration
  assert.equal(shouldFetchHistoryDetail({
    hasRefText: true,
    hasUserText: true,
    hasPadUrl: true,
    isStenoExam: false,
    isCbtExam: true,
    cbtReviewCount: 0,
    isAsyncHydrated: false,
  }), true);
  assert.equal(shouldFetchHistoryDetail({
    hasRefText: true,
    hasUserText: true,
    hasPadUrl: true,
    isStenoExam: false,
    isCbtExam: true,
    cbtReviewCount: 0,
    isAsyncHydrated: true,
  }), false);
});

test('hasUnsupportedPdfScript keeps English scorecards with emojis/symbols on fast vector jsPDF path while detecting Hindi/non-Latin scripts', () => {
  // Dual-mistake badges, checkmarks, rupee sign, em-dashes, ellipses MUST NOT trigger slow html2canvas
  assert.equal(
    hasUnsupportedPdfScript('Hon. Court Judgment — ✅ COUNTED (Wrong: -1) 🚫 NOT COUNTED (0) ₹500 ✓ ✗ … ★'),
    false,
  );
  assert.equal(
    hasUnsupportedPdfScript('<span>word [✅Wrong] [🚫Case 0]</span>'),
    false,
  );
  // Real Devanagari / Hindi / Arabic / CJK scripts MUST trigger Unicode iframe rasterizer
  assert.equal(hasUnsupportedPdfScript('माननीय न्यायालय का आदेश'), true);
  assert.equal(hasUnsupportedPdfScript('English mixed with हिंदी passage'), true);
  assert.equal(hasUnsupportedPdfScript('مرحبا'), true);
  assert.equal(hasUnsupportedPdfScript('日本語テスト'), true);
});

test('cleanPdfAsciiText preserves semantic annotations when normalizing emojis and punctuation for vector PDF', () => {
  assert.equal(
    cleanPdfAsciiText('✅ Wrong  🚫 Case • ₹499 — “Hon’ble” … ✓ ✗'),
    '[Counted] Wrong [Not Counted] Case | Rs.499 - "Hon\'ble" ... [OK] [X]',
  );
});

test('shouldTryDirectCorsBeforeGasRelay prioritizes direct browser fetch for non-Drive links on static GitHub Pages', () => {
  // Static host (proxy unavailable) + GitHub raw / public HTTPS -> direct CORS first
  assert.equal(
    shouldTryDirectCorsBeforeGasRelay('https://raw.githubusercontent.com/user/repo/main/file.pdf', false, false),
    true,
  );
  assert.equal(
    shouldTryDirectCorsBeforeGasRelay('https://ssc.gov.in/notice.pdf', false, false),
    true,
  );
  // Google Drive links block browser CORS -> keep GAS relay primary on static hosts
  assert.equal(
    shouldTryDirectCorsBeforeGasRelay('https://drive.google.com/file/d/123456789012/view', true, false),
    false,
  );
  // When local/Express media proxy is available, proxy runs first
  assert.equal(
    shouldTryDirectCorsBeforeGasRelay('https://raw.githubusercontent.com/user/repo/main/file.pdf', false, true),
    false,
  );
  // Non-HTTP URLs return false
  assert.equal(shouldTryDirectCorsBeforeGasRelay('data:application/pdf;base64,AAA', false, false), false);
});

test('Security, PDF chunk split, and dead-code hygiene invariants hold across backend/Code.gs, vite.config.ts, server.ts, and frontend modules', () => {
  const gasCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(
    !gasCode.includes('tokenMatch(fbs[fi].Message)'),
    'handleGetDriveFileBase64 must never authorize Drive files from user-submitted Feedback Message text',
  );
  assert.ok(
    gasCode.includes("getSheetData('BOOK_ORDERS')") && gasCode.includes('tokenMatch(bk.VirtualPdfUrl)'),
    'handleGetDriveFileBase64 must authorize approved non-expired Virtual eBooks for GitHub Pages downloads',
  );
  assert.ok(
    gasCode.includes('function sanitizeScorecardPdfHtml_(') &&
    gasCode.includes('decoded[0] === 37 && decoded[1] === 80 && decoded[2] === 68 && decoded[3] === 70 && decoded[4] === 45'),
    'buildScorecardPdfBlob_ must sanitize HTML overrides and verify %PDF- header bytes',
  );
  assert.ok(
    gasCode.includes("rp_rl_scpdf_") && gasCode.includes("rp_rl_digest_"),
    'Email sending endpoints must enforce per-user rate limits to protect daily MailApp quota',
  );
  assert.ok(
    !gasCode.includes("'Server Exception: ' + error.toString()"),
    'doPost must not leak raw internal exception strings to callers',
  );

  const viteConfig = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(
    viteConfig.includes("return 'vendor-jspdf';") && viteConfig.includes("return 'vendor-html2canvas';"),
    'vite.config.ts must split vendor-jspdf from vendor-html2canvas so fast vector PDFs never download html2canvas',
  );

  const typingJs = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.ok(
    typingJs.includes('_prewarmJsPdfModule()') && typingJs.includes('{ includeBase64: false }'),
    'typingAndEvaluation.js must idle-prewarm jsPDF on scorecard open and skip base64 encoding during local downloads',
  );
  assert.ok(
    !typingJs.includes('export const HOMOPHONE_GROUPS = ['),
    'typingAndEvaluation.js must not duplicate HOMOPHONE_GROUPS from evaluationEngine.ts',
  );

  const serverTs = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  assert.ok(
    serverTs.includes("object-src 'none'; base-uri 'self';"),
    'server.ts CSP must restrict object-src and base-uri',
  );
});

test('Total Mistakes never blanks in PDF, Email PDF skips global write lock & caches staff BCC, no duplicate buttons, and Dark Mode visibility holds', () => {
  const typingJs = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.ok(
    typingJs.includes('reconcileScorecardErrors({\n      fullMistakes: rawFullMistakes,'),
    'buildFastVectorScorecardPdfDoc must pass an object argument to reconcileScorecardErrors',
  );
  assert.ok(
    !typingJs.includes('reconciledErrors.display,') && !typingJs.includes('reconciledErrors.total;'),
    'buildFastVectorScorecardPdfDoc must read totalWeightedMistakes/fullMistakes/halfMistakes instead of undefined .display/.total',
  );

  const gasCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  const writeActionsMatch = gasCode.match(/var WRITE_ACTIONS\s*=\s*\{[\s\S]*?\};/);
  assert.ok(writeActionsMatch, 'WRITE_ACTIONS block must exist in backend/Code.gs');
  assert.ok(
    !writeActionsMatch[0].includes("'sendScorecardPdf'"),
    'sendScorecardPdf must NOT be in WRITE_ACTIONS so emailing a PDF never blocks behind the global script lock',
  );
  assert.ok(
    gasCode.includes("var SELF_SCOPED_USER_ACTIONS = {") && gasCode.includes("'sendScorecardPdf': true,"),
    'sendScorecardPdf must remain protected in SELF_SCOPED_USER_ACTIONS',
  );
  assert.ok(
    gasCode.includes("var cacheKey = 'rp_staff_emails_v1_'"),
    'getStaffAndBatchMonitorEmails_ must cache staff/monitor BCC lists in CacheService',
  );

  const coreModals = fs.readFileSync(path.join(ROOT, 'src/templates/modals/core-modals.html'), 'utf8');
  assert.ok(
    !coreModals.includes('embedded-image-floating-prev') && !coreModals.includes('embedded-image-floating-next'),
    'Outline Viewer must not duplicate prev/next buttons as floating arrows alongside top-bar navigation',
  );
  assert.ok(
    coreModals.includes('id="embedded-image-top-bar"') && !coreModals.includes('id="embedded-image-top-bar" class="modal-header rp-compact-viewer-bar rp-outline-viewer-bar" style="display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; min-height: 44px; border-bottom: 1px solid var(--border); z-index: 25; background: #ffffff;'),
    'Outline Viewer top bar must use var(--surface) instead of hardcoded #ffffff so Dark Mode title is never invisible',
  );

  const cbtArena = fs.readFileSync(path.join(ROOT, 'src/features/cbtArena.js'), 'utf8');
  assert.ok(
    cbtArena.includes('(showSecSubmit && !paletteCollapsed)') && cbtArena.includes('(!isMobileViewport && showSecSubmit && paletteCollapsed)'),
    'CBT Submit Section buttons must be strictly mutually exclusive between palette and bottom bar',
  );
  assert.ok(
    cbtArena.includes("!paletteCollapsed ? 'inline-flex' : 'none'") && cbtArena.includes("(!isMobileViewport && (isSscDesktopTheme || paletteCollapsed)) ? 'inline-flex' : 'none'"),
    'CBT Submit Test bottom button shows on desktop SSC format or when the palette is collapsed',
  );

  const cbtHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/cbttest.html'), 'utf8');
  assert.ok(
    !cbtHtml.includes('id="cbt-subview-btn-notebook"'),
    'CBT Catalog must not duplicate the Saved MCQs Notebook button beneath the Smart CBT Revision toolbar',
  );
});

