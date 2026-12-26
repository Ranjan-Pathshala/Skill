import test from 'node:test';
import assert from 'node:assert/strict';

import {
  escapeHtml,
  rpSanitizeUrl,
  formatLocalDate,
  getLocalDateString,
  parseMediaClipTimeSec,
  normalizeMediaClipTimeValue,
  formatMediaClipSec,
  formatLiveTestCountdown,
  countPassageWords,
  countPassageStrokes,
  formatAlertTitleCase,
} from './formatting.ts';
import {
  normalizePortalRole,
  canUserPerformAction,
  canUserAccessOwnedRecord,
  canUserAccessRouteTab,
  isFreeTrailOpenMaterial,
} from './rbac.ts';
import {
  areHomophones,
  computeWordDiff,
  detectHomophoneErrors,
  calculateTypingMetrics,
  stripTokenEdgePunctuation,
  stripAllTokenPunctuation,
  extractTokenPunctuation,
  normalizePunctRuleMode,
  getPunctRuleModeLabel,
  buildEvaluationTokens,
  areStenoEquivalentExpressions,
  hasExplicitTypingWordLimit,
  computeTypingLookaheadBound,
  isStrictAudioDictationReport,
} from './evaluationEngine.ts';
import {
  normalizeBatchList,
  evaluateMemberBatchAccess,
  evaluateMaintenanceWindow,
  parseBooleanFlag,
  resolveAllowedStudentPortalTabs,
  shouldTriggerAntiScreenshotCurtain,
  parseAdminPermissionConfig,
  encodeAdminPermissionConfig,
  canAdminUploadMaterialScope,
  canAdminViewMaterialScope,
  matchesMultiBatchTarget,
  SPECIAL_COURSE_MODULES,
  isMaterialModuleAllowedForUser,
  buildStudentTabsWithSpecialCourses,
  isMemberAllowedForMaterialBatch,
  mergeSpecialCoursePermissions,
  isBatchEnrollmentClosedFromMeta,
  resolveAttachedPdfDownloadPermission,
  parseMaterialDownloadRolesSpec,
  resolveMaterialRoleDownloadPermission,
  resolvePlanAllowedModules,
  evaluateTestReattemptPermission,
  normalizeDateYmdLocal,
  computeEffectiveTabsForUserFromFeeConfig,
} from './permissions.ts';
import {
  computeDiscountedFee,
  computeInstallmentSchedule,
  buildUpiPaymentUri,
  daysUntilExpiry,
  filterEligibleCouponsForPlan,
  computeBookCouponDiscount,
  filterEligibleBookCoupons,
  normalizeBookCouponFormatScope,
  isBookCouponEligibleForFormat,
  normalizePlanIncludedBooks,
  computeDirectVirtualBookValidUntilYmd,
  evaluateVirtualBookOrderValidity,
} from './feeMath.ts';
import {
  extractHardWordsFromPassage,
  extractNonDirectoryWordsFromPassage,
  buildPitmanStrokeSvg,
} from './pitman.ts';
import { portalHooks } from '../core/hooks.ts';
import { scheduleFrameTasks, cancelFrameTasks } from '../core/domReady.ts';
import { parseCbtQuestionsPayload } from './cbtParser.ts';
import {
  isGoogleDriveOrDocsUrl,
  extractGoogleDriveFileId,
  buildProtectedMediaProxyUrl,
  unwrapProxyAndNormalizeDownloadUrl,
} from './mediaProxy.ts';

test('formatting utilities escape HTML, sanitize URLs, format dates & clip timestamps', () => {
  assert.equal(escapeHtml(`<script>"a"&'b'</script>`), '&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;');
  assert.equal(escapeHtml(null), '');

  assert.equal(rpSanitizeUrl('https://ranjanpathshala.in/file.pdf'), 'https://ranjanpathshala.in/file.pdf');
  assert.equal(rpSanitizeUrl('upi://pay?pa=test@upi'), 'upi://pay?pa=test@upi');
  assert.equal(rpSanitizeUrl('javascript:alert(1)'), '');
  assert.equal(rpSanitizeUrl('java\tscript:alert(1)'), '');
  assert.equal(rpSanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(rpSanitizeUrl('data:image/svg+xml,<svg onload=alert(1)>'), '');
  assert.equal(rpSanitizeUrl('//evil.example/phish'), '');
  assert.equal(rpSanitizeUrl('/api/media-proxy?driveId=abc12345678'), '/api/media-proxy?driveId=abc12345678');
  assert.equal(rpSanitizeUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(isGoogleDriveOrDocsUrl('https://drive.google.com.evil.example/file/d/12345678901/view'), false);
  assert.equal(isGoogleDriveOrDocsUrl('https://drive.google.com/file/d/12345678901/view'), true);

  assert.equal(formatLocalDate('2026-05-14T10:22:00.000Z'), '2026-05-14');
  assert.equal(formatLocalDate('2026-05-14 08:30:00'), '2026-05-14');
  assert.equal(formatLocalDate('2026-05-14'), '2026-05-14');
  assert.equal(getLocalDateString(new Date(2026, 0, 5)), '2026-01-05');

  assert.equal(parseMediaClipTimeSec('02:35'), 155);
  assert.equal(parseMediaClipTimeSec('1:02:05'), 3725);
  assert.equal(parseMediaClipTimeSec('90'), 90);
  assert.equal(parseMediaClipTimeSec('invalid'), null);
  assert.equal(formatMediaClipSec(155), '02:35');
  assert.equal(formatMediaClipSec(3725), '01:02:05');

  assert.equal(formatLiveTestCountdown(0), '0m 00s');
  assert.equal(formatLiveTestCountdown(-15), '0m 00s');
  assert.equal(formatLiveTestCountdown(45), '0m 45s');
  assert.equal(formatLiveTestCountdown(125), '2m 05s');
  assert.equal(formatLiveTestCountdown(3665), '1h 01m 05s');
  assert.equal(formatLiveTestCountdown(90061), '1d 01h 01m 01s');
  assert.equal(formatLiveTestCountdown(2 * 86400 + 5), '2d 00h 00m 05s');

  assert.equal(normalizeMediaClipTimeValue('02:35'), '02:35');
  assert.equal(normalizeMediaClipTimeValue('1:5'), '01:05');
  assert.equal(normalizeMediaClipTimeValue('90'), '01:30');
  assert.equal(normalizeMediaClipTimeValue('-'), '');
  assert.equal(normalizeMediaClipTimeValue('Sat Dec 30 1899 00:02:35 GMT+0000'), '02:35');
  assert.equal(normalizeMediaClipTimeValue('Sat Dec 30 1899 01:15:00 GMT+0000'), '01:15');
  assert.equal(normalizeMediaClipTimeValue('Sat Dec 30 1899 01:15:20 GMT+0000'), '01:15:20');
  assert.equal(parseMediaClipTimeSec('Sat Dec 30 1899 00:02:35 GMT+0000'), 155);

  assert.equal(countPassageWords('  The quick   brown fox  '), 4);
  assert.equal(countPassageStrokes('hello\r\nworld'), 11);
});

test('evaluationEngine computes LCS diff, homophones, and 5-stroke vs 1-space typing metrics', () => {
  assert.equal(areHomophones('their', 'there'), true);
  assert.equal(areHomophones('Council', 'counsel.'), true);
  assert.equal(areHomophones('court', 'bench'), false);

  const diffs = computeWordDiff(
    'The principal addressed their council yesterday',
    'The principle addressed there counsel',
  );
  const homophones = detectHomophoneErrors(diffs);
  assert.equal(homophones.length, 3);
  assert.deepEqual(homophones[0], { expected: 'principal', typed: 'principle' });
  assert.deepEqual(homophones[1], { expected: 'their', typed: 'there' });
  assert.deepEqual(homophones[2], { expected: 'council', typed: 'counsel' });

  const omissions = diffs.filter((d) => d.type === 'omission');
  assert.equal(omissions.length, 1);
  assert.equal(omissions[0].expected, 'yesterday');

  const fiveStroke = calculateTypingMetrics({
    referenceWords: 400,
    typedWords: 380,
    typedKeystrokes: 2000,
    durationMinutes: 10,
    fullMistakes: 8,
    halfMistakes: 4,
    wordCountMode: '5-stroke',
  });
  assert.equal(fiveStroke.effectiveWords, 400);
  assert.equal(fiveStroke.totalErrors, 10);
  assert.equal(fiveStroke.grossWpm, 40);
  assert.equal(fiveStroke.netWpm, 39);
  assert.equal(fiveStroke.errorPercent, 2.5);
  assert.equal(fiveStroke.accuracyPercent, 97.5);

  const oneSpace = calculateTypingMetrics({
    referenceWords: 400,
    typedWords: 380,
    typedKeystrokes: 2000,
    durationMinutes: 10,
    fullMistakes: 5,
    halfMistakes: 2,
    wordCountMode: '1-space',
  });
  assert.equal(oneSpace.effectiveWords, 380);
  assert.equal(oneSpace.totalErrors, 6);
  assert.equal(oneSpace.grossWpm, 38);
});

test('permissions normalize batch lists, enforce batch scoping, and evaluate maintenance windows', () => {
  assert.deepEqual(normalizeBatchList('RP-Trail, SSC-2026; rp-trail | Court'), [
    'RP-Trail',
    'SSC-2026',
    'Court',
  ]);

  assert.equal(
    evaluateMemberBatchAccess({ userRole: 'admin', materialBatch: 'VIP-Only' }),
    false,
  );
  assert.equal(
    evaluateMemberBatchAccess({ userRole: 'admin', userBatches: 'VIP-Only', materialBatch: 'VIP-Only' }),
    true,
  );
  assert.equal(
    evaluateMemberBatchAccess({ userRole: 'superadmin', materialBatch: 'VIP-Only' }),
    true,
  );
  assert.equal(
    evaluateMemberBatchAccess({ userRole: 'student', userBatches: 'RP-Trail', materialBatch: 'ALL' }),
    true,
  );
  assert.equal(
    evaluateMemberBatchAccess({
      userRole: 'student',
      userBatches: 'RP-Trail, SSC-Steno',
      materialBatch: 'SSC-Steno',
    }),
    true,
  );
  assert.equal(
    evaluateMemberBatchAccess({
      userRole: 'student',
      userBatches: 'RP-Trail',
      materialBatch: 'High-Court-Pro',
    }),
    false,
  );

  const now = Date.parse('2026-05-14T12:00:00Z');
  assert.equal(
    evaluateMaintenanceWindow(
      {
        enabled: true,
        siteWide: false,
        lockedTabs: ['cbttest'],
        startIso: '2026-05-14T11:00:00Z',
        endIso: '2026-05-14T13:00:00Z',
        message: 'CBT maintenance',
      },
      'cbttest',
      'student',
      now,
    ).blocked,
    true,
  );
  assert.equal(
    evaluateMaintenanceWindow(
      { enabled: true, siteWide: true },
      'dashboard',
      'superadmin',
      now,
    ).blocked,
    false,
  );

  // parseBooleanFlag safely handles stringified booleans from sheets/storage
  assert.equal(parseBooleanFlag(true), true);
  assert.equal(parseBooleanFlag('true'), true);
  assert.equal(parseBooleanFlag('TRUE'), true);
  assert.equal(parseBooleanFlag('false'), false);
  assert.equal(parseBooleanFlag('FALSE'), false);
  assert.equal(parseBooleanFlag('0'), false);
  assert.equal(parseBooleanFlag(''), false);

  // resolveAllowedStudentPortalTabs treats 'ALL' / '*' / empty as full access for regular users
  const sampleTabs = [
    'dashboard', 'profile', 'buy-plans', 'audio', 'typingtest', 'cbttest',
    'words', 'weak-vault', 'attendance-matrix', 'cbt-revision', 'batch-leaderboard', 'batchhub',
  ];
  assert.deepEqual(
    resolveAllowedStudentPortalTabs({ role: 'user', studentTabPermissions: 'ALL' }, sampleTabs),
    sampleTabs,
  );
  assert.deepEqual(
    resolveAllowedStudentPortalTabs({ role: 'user', StudentTabPermissions: 'all' }, sampleTabs),
    sampleTabs,
  );
  assert.deepEqual(
    resolveAllowedStudentPortalTabs({ role: 'admin', studentTabPermissions: ['ALL'] }, sampleTabs),
    sampleTabs,
  );
  assert.deepEqual(
    resolveAllowedStudentPortalTabs({ role: 'user', studentTabPermissions: '*' }, sampleTabs),
    sampleTabs,
  );
  assert.deepEqual(
    resolveAllowedStudentPortalTabs({ role: 'user', studentTabPermissions: '' }, sampleTabs),
    sampleTabs,
  );
  const subset = resolveAllowedStudentPortalTabs(
    { role: 'user', studentTabPermissions: 'audio, words' },
    sampleTabs,
  );
  assert.ok(subset.includes('dashboard'));
  assert.ok(subset.includes('profile'));
  assert.ok(subset.includes('buy-plans'));
  assert.ok(subset.includes('audio'));
  assert.ok(subset.includes('words'));
  assert.ok(subset.includes('weak-vault'));
  assert.equal(subset.includes('typingtest'), false);
});

test('feeMath computes coupon discounts, installments, UPI URI, and expiry countdowns', () => {
  const pct = computeDiscountedFee(1000, {
    code: 'STENO20',
    type: 'percent',
    value: 20,
    maxDiscount: 150,
  });
  assert.equal(pct.discountAmount, 150);
  assert.equal(pct.finalAmount, 850);
  assert.equal(pct.appliedCode, 'STENO20');

  const expired = computeDiscountedFee(
    1000,
    { code: 'OLD', type: 'flat', value: 100, expiresAt: '2025-01-01T00:00:00Z' },
    Date.parse('2026-01-01T00:00:00Z'),
  );
  assert.equal(expired.discountAmount, 0);
  assert.ok(expired.error);

  assert.deepEqual(computeInstallmentSchedule(1000, 3), [334, 333, 333]);
  assert.ok(
    buildUpiPaymentUri({ upiId: 'rp@upi', payeeName: 'Ranjan Pathshala', amount: 499 }).includes(
      'am=499.00',
    ),
  );
  assert.equal(
    daysUntilExpiry('2026-05-20T00:00:00Z', Date.parse('2026-05-15T00:00:00Z')),
    5,
  );

  const sampleCoupons = [
    { code: 'ALL10', discountType: 'PERCENT', value: 10, appliesTo: 'ALL', active: true },
    { code: 'BATCH50', discountType: 'FLAT', value: 50, appliesTo: 'BATCH', minAmount: 400, active: true },
    { code: 'MEM100', discountType: 'FLAT', value: 100, appliesTo: 'MEMBER', active: true },
    { code: 'EXPIRED', discountType: 'FLAT', value: 100, appliesTo: 'ALL', validUntil: '2025-01-01', active: true },
    { code: 'MAXED', discountType: 'FLAT', value: 100, appliesTo: 'ALL', maxUses: 5, usedCount: 5, active: true },
    { code: 'HIGHMIN', discountType: 'FLAT', value: 200, appliesTo: 'BATCH', minAmount: 1000, active: true },
    { code: 'INACTIVE', discountType: 'FLAT', value: 50, appliesTo: 'ALL', active: false },
  ];
  const batchEligible = filterEligibleCouponsForPlan(
    sampleCoupons,
    'Batch Fee',
    500,
    Date.parse('2026-05-15T12:00:00Z'),
  );
  assert.deepEqual(
    batchEligible.map((c) => c.code),
    ['ALL10', 'BATCH50', 'HIGHMIN'],
  );
  assert.equal(batchEligible[0].estimatedDiscount, 50);
  assert.equal(batchEligible[1].eligibleNow, true);
  assert.equal(batchEligible[2].eligibleNow, false);

  const memberEligible = filterEligibleCouponsForPlan(
    sampleCoupons,
    'Member Fee',
    500,
    Date.parse('2026-05-15T12:00:00Z'),
  );
  assert.deepEqual(
    memberEligible.map((c) => c.code),
    ['ALL10', 'MEM100'],
  );
});

test('pitman extracts hard words, non-directory passage words, and deterministic SVG outlines', () => {
  const words = extractHardWordsFromPassage(
    'Parliamentary stenographers transcribe constitutional deliberations accurately.',
    4,
  );
  assert.equal(words.length, 4);
  assert.equal(words[0], 'constitutional');

  const uniqueTokens = Array.from({ length: 65 }, (_, i) => {
    const a = String.fromCharCode(65 + Math.floor(i / 26));
    const b = String.fromCharCode(97 + (i % 26));
    return `lexicon${a}${b}word`;
  });
  const passage = [
    'The stenographer and committee reviewed',
    'parliamentary constitutional jurisdiction',
    ...uniqueTokens,
  ].join(' ');
  const nonDir = extractNonDirectoryWordsFromPassage(
    passage,
    ['stenographer', 'committee', 'lexiconAaword'],
    50,
    ['parliamentary'],
  );
  assert.equal(nonDir.length, 50);
  assert.ok(!nonDir.some((w) => ['stenographer', 'committee', 'lexiconaaword', 'parliamentary', 'the', 'and'].includes(w.toLowerCase())));
  assert.ok(nonDir.includes('constitutional'));

  const svg = buildPitmanStrokeSvg('parliament');
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('</svg>'));
});

test('portalHooks executes listeners in order, supports unsubscribe/once, and isolates listener errors', () => {
  portalHooks.clear();
  const seen: string[] = [];

  const off = portalHooks.on('afterNavigate', (tab) => {
    seen.push(`first:${tab}`);
  });
  portalHooks.on('afterNavigate', () => {
    throw new Error('non-fatal listener error');
  });
  portalHooks.once('afterNavigate', (tab) => {
    seen.push(`once:${tab}`);
  });

  portalHooks.emit('afterNavigate', 'dashboard');
  portalHooks.emit('afterNavigate', 'audio');
  off();
  portalHooks.emit('afterNavigate', 'profile');

  assert.deepEqual(seen, ['first:dashboard', 'once:dashboard', 'first:audio']);
  portalHooks.clear();
});

test('scheduleFrameTasks executes tasks in order, isolates errors, and cancels stale tokens', async () => {
  const ran: string[] = [];
  scheduleFrameTasks('test-cancel', [
    () => ran.push('stale-1'),
    () => ran.push('stale-2'),
  ]);
  cancelFrameTasks('test-cancel');

  await new Promise<void>((resolve) => {
    scheduleFrameTasks(
      'test-order',
      [
        () => ran.push('a'),
        () => {
          throw new Error('non-fatal render error');
        },
        () => ran.push('b'),
        () => resolve(),
      ],
      0,
    );
  });

  assert.deepEqual(ran, ['a', 'b']);
});

test('parseCbtQuestionsPayload parses bare arrays, wrapped objects, sections, double-encoded JSON, and remote URLs', () => {
  const bare = parseCbtQuestionsPayload(JSON.stringify([{ qEn: 'Q1', optionsEn: ['A', 'B'], correctIndex: 0 }]));
  assert.equal(bare.questions.length, 1);
  assert.equal(bare.remoteUrl, null);

  const wrapped = parseCbtQuestionsPayload(JSON.stringify({ questions: [{ qEn: 'Q2' }, { qEn: 'Q3' }] }));
  assert.equal(wrapped.questions.length, 2);

  const sectioned = parseCbtQuestionsPayload(
    JSON.stringify({
      sections: [
        { name: 'English', questions: [{ qEn: 'E1' }] },
        { title: 'GK', mcqs: [{ qEn: 'G1' }] },
      ],
    }),
  );
  assert.equal(sectioned.questions.length, 2);
  assert.equal(sectioned.questions[0].section, 'English');
  assert.equal(sectioned.questions[1].section, 'GK');

  const doubleEncoded = parseCbtQuestionsPayload(JSON.stringify(JSON.stringify([{ qEn: 'Q4' }])));
  assert.equal(doubleEncoded.questions.length, 1);

  const fenced = parseCbtQuestionsPayload('```json\n[{"qEn":"Q5"}]\n```');
  assert.equal(fenced.questions.length, 1);

  const remote = parseCbtQuestionsPayload('https://raw.githubusercontent.com/org/repo/main/mock.json');
  assert.equal(remote.questions.length, 0);
  assert.equal(remote.remoteUrl, 'https://raw.githubusercontent.com/org/repo/main/mock.json');

  const htmlEscaped = parseCbtQuestionsPayload('[{&quot;question&quot;:&quot;Capital?&quot;,&quot;optionA&quot;:&quot;Delhi&quot;,&quot;optionB&quot;:&quot;Mumbai&quot;,&quot;answer&quot;:&quot;A&quot;}]');
  assert.equal(htmlEscaped.questions.length, 1);
  assert.deepEqual(htmlEscaped.questions[0].options, ['Delhi', 'Mumbai']);
  assert.equal(htmlEscaped.questions[0].correctIndex, 0);

  const plainText = parseCbtQuestionsPayload('1. Who invented shorthand?\nA) Pitman\nB) Newton\nC) Edison\nD) Tesla\nAns: A');
  assert.equal(plainText.questions.length, 1);
  assert.equal(plainText.questions[0].correctIndex, 0);

  const splitPlain = parseCbtQuestionsPayload('1. Fill blank (1)\nPassage: Reading comprehension paragraph.\nLayout: split\nA) one\nB) two\nC) three\nD) four\nAns: B');
  assert.equal(splitPlain.questions.length, 1);
  assert.equal(splitPlain.questions[0].splitLayout, true);
  assert.equal(splitPlain.questions[0].layout, 'split');
  assert.equal(splitPlain.questions[0].passage, 'Reading comprehension paragraph.');
  assert.equal(splitPlain.questions[0].correctIndex, 1);

  const splitJson = parseCbtQuestionsPayload(JSON.stringify([{ qEn: 'Cloze Q1', optionsEn: ['A', 'B'], correctIndex: 0, splitLayout: true }]));
  assert.equal(splitJson.questions[0].splitLayout, true);
  assert.equal(splitJson.questions[0].layout, 'split');

  // Verify default hard words extractor returns up to 50 unique hard words
  const bigPassage = Array.from({ length: 65 }, (_, i) => {
    const a = String.fromCharCode(65 + Math.floor(i / 26));
    const b = String.fromCharCode(97 + (i % 26));
    return `parliamentary${a}${b}term`;
  }).join(' ');
  const defaultHardWords = extractHardWordsFromPassage(bigPassage);
  assert.equal(defaultHardWords.length, 50);
});

test('mediaProxy converts Google Drive, Docs, and Googleusercontent URLs to same-origin zero-footprint proxy URLs', () => {
  assert.equal(
    isGoogleDriveOrDocsUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
    true,
  );
  assert.equal(
    isGoogleDriveOrDocsUrl('https://lh3.googleusercontent.com/d/1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_=s1600'),
    true,
  );
  assert.equal(isGoogleDriveOrDocsUrl('https://example.com/file.pdf'), false);

  assert.equal(
    extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing'),
    '1AbCdEfGhIjKlMnOp',
  );
  assert.equal(
    extractGoogleDriveFileId('https://drive.google.com/uc?export=download&id=1ZyXwVuTsRqPoNmLk'),
    '1ZyXwVuTsRqPoNmLk',
  );
  assert.equal(
    extractGoogleDriveFileId('https://lh3.googleusercontent.com/d/1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_=s1600'),
    '1NuRUWqMk9uP8FsUCYGsf5Qq9ersIigv_',
  );

  assert.equal(
    buildProtectedMediaProxyUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview', 'pdf'),
    '/api/media-proxy?driveId=1AbCdEfGhIjKlMnOp&kind=pdf',
  );
  assert.equal(
    buildProtectedMediaProxyUrl('https://docs.google.com/document/d/1DocId1234567890/edit', 'pdf'),
    '/api/media-proxy?driveId=1DocId1234567890&kind=doc',
  );
  assert.equal(
    buildProtectedMediaProxyUrl('https://cdn.example.com/audio.mp3', 'audio'),
    '/api/media-proxy?url=https%3A%2F%2Fcdn.example.com%2Faudio.mp3&kind=audio',
  );
  assert.equal(
    buildProtectedMediaProxyUrl('/api/media-proxy?driveId=1AbCdEfGhIjKlMnOp&kind=image', 'image'),
    '/api/media-proxy?driveId=1AbCdEfGhIjKlMnOp&kind=image',
  );
});

test('shouldTriggerAntiScreenshotCurtain avoids blinding admins or inputs while protecting student study views', () => {
  // Admin pressing Ctrl+S or PrintScreen in admin panel should never trigger blur curtain
  assert.deepEqual(
    shouldTriggerAntiScreenshotCurtain({
      key: 's',
      ctrlKey: true,
      userRole: 'admin',
      activeView: 'admin',
    }),
    { block: false, triggerCurtain: false, reason: '' },
  );

  // Student pressing Ctrl+S on Dashboard (non-protected view) suppresses Save dialog without blurring
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 's',
      ctrlKey: true,
      userRole: 'user',
      activeView: 'dashboard',
    }).triggerCurtain,
    false,
  );

  // Student typing in an input inside a protected modal pressing Ctrl+S does not blind typing
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 's',
      ctrlKey: true,
      userRole: 'user',
      activeView: 'typingtest',
      inProtectedModal: true,
      isEditableTarget: true,
    }).triggerCurtain,
    false,
  );

  // Student pressing Ctrl+P or PrintScreen on protected PDF/CBT view triggers DRM curtain
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 'p',
      ctrlKey: true,
      userRole: 'user',
      activeView: 'pdf',
      inProtectedModal: true,
      isEditableTarget: false,
    }).triggerCurtain,
    true,
  );
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 'PrintScreen',
      keyCode: 44,
      userRole: 'user',
      activeView: 'cbttest',
    }).triggerCurtain,
    true,
  );
});

test('admin upload permissions encode/parse cleanly and enforce material type and batch upload scopes', () => {
  const encoded = encodeAdminPermissionConfig(
    ['content', 'livetests'],
    ['pdf', 'audio'],
    ['SSC 80 WPM', 'High Court 100 WPM'],
  );
  assert.equal(encoded, 'content,livetests;TYPES=pdf,audio;BATCHES=SSC 80 WPM,High Court 100 WPM');

  const parsed = parseAdminPermissionConfig(encoded);
  assert.deepEqual(parsed.subtabs, ['content', 'livetests']);
  assert.deepEqual(parsed.uploadTypes, ['pdf', 'audio']);
  assert.deepEqual(parsed.uploadBatches, ['SSC 80 WPM', 'High Court 100 WPM']);

  // Allowed upload within permitted type & permitted multi-batch
  assert.equal(
    canAdminUploadMaterialScope(encoded, 'pdf', 'SSC 80 WPM, High Court 100 WPM', 'admin').allowed,
    true,
  );
  // Blocked upload for disallowed material type
  assert.equal(
    canAdminUploadMaterialScope(encoded, 'cbttest', 'SSC 80 WPM', 'admin').allowed,
    false,
  );
  // Blocked upload for ALL batches when restricted to specific batches
  assert.equal(
    canAdminUploadMaterialScope(encoded, 'audio', 'ALL', 'admin').allowed,
    false,
  );
  // Blocked upload when one batch in a multi-batch target is outside scope
  assert.equal(
    canAdminUploadMaterialScope(encoded, 'audio', 'SSC 80 WPM, Unauthorized Batch', 'admin').allowed,
    false,
  );
  // Superadmin always bypasses upload restrictions
  assert.equal(
    canAdminUploadMaterialScope(encoded, 'cbttest', 'ALL', 'superadmin').allowed,
    true,
  );

  // Multi-batch material target matching
  assert.equal(matchesMultiBatchTarget('SSC 80 WPM', 'High Court 100 WPM, SSC 80 WPM'), true);
  assert.equal(matchesMultiBatchTarget('RP-Trail', 'High Court 100 WPM, SSC 80 WPM'), false);
  assert.equal(matchesMultiBatchTarget('RP-Trail', 'ALL'), true);
});

test('feeMath enforces batch-wise coupon restrictions and coupon usage limits strictly', () => {
  const coupons = [
    {
      code: 'SSC100',
      type: 'flat' as const,
      discountType: 'FLAT',
      value: 100,
      appliesTo: 'BATCH',
      targetBatches: ['SSC 80 WPM', 'SSC 100 WPM'],
      maxUses: 2,
      usedCount: 1,
      active: true,
    },
    {
      code: 'SSC_FULL',
      type: 'flat' as const,
      discountType: 'FLAT',
      value: 150,
      appliesTo: 'BATCH',
      targetBatches: ['SSC 80 WPM'],
      maxUses: 2,
      usedCount: 2,
      active: true,
    },
    {
      code: 'GLOBAL10',
      type: 'percent' as const,
      discountType: 'PERCENT',
      value: 10,
      appliesTo: 'ALL',
      targetBatches: [],
      maxUses: 0,
      usedCount: 10,
      active: true,
    },
  ];

  // Eligible for SSC 80 WPM (SSC_FULL excluded due to maxUses reached)
  const sscEligible = filterEligibleCouponsForPlan(
    coupons,
    'Batch Fee',
    1000,
    Date.parse('2026-05-15T12:00:00Z'),
    'SSC 80 WPM',
  );
  assert.deepEqual(
    sscEligible.map((c) => c.code),
    ['SSC100', 'GLOBAL10'],
  );

  // Different batch only gets GLOBAL10
  const courtEligible = filterEligibleCouponsForPlan(
    coupons,
    'Batch Fee',
    1000,
    Date.parse('2026-05-15T12:00:00Z'),
    'High Court',
  );
  assert.deepEqual(
    courtEligible.map((c) => c.code),
    ['GLOBAL10'],
  );

  // Direct computeDiscountedFee rejects wrong batch and exhausted usage limit
  const wrongBatchRes = computeDiscountedFee(1000, coupons[0], Date.parse('2026-05-15T12:00:00Z'), 'High Court');
  assert.equal(wrongBatchRes.discountAmount, 0);
  assert.ok(wrongBatchRes.error);

  const limitReachedRes = computeDiscountedFee(1000, coupons[1], Date.parse('2026-05-15T12:00:00Z'), 'SSC 80 WPM');
  assert.equal(limitReachedRes.discountAmount, 0);
  assert.ok(limitReachedRes.error);

  const validRes = computeDiscountedFee(1000, coupons[0], Date.parse('2026-05-15T12:00:00Z'), 'SSC 80 WPM');
  assert.equal(validRes.discountAmount, 100);
  assert.equal(validRes.finalAmount, 900);
});

test('evaluationEngine handles ALL English punctuation signs across every rule mode', () => {
  assert.equal(stripTokenEdgePunctuation('("Hello—world!"),'), 'Hello—world');
  assert.equal(stripTokenEdgePunctuation('“constitutional”…'), 'constitutional');
  assert.equal(stripTokenEdgePunctuation('[Rs.500/-]'), 'Rs.500');

  assert.equal(extractTokenPunctuation('("Hello"),', 'all'), '(""),');
  assert.equal(extractTokenPunctuation('section-4/5:done;', 'all'), '-/:;');
  assert.equal(extractTokenPunctuation('cost@100%+$50#1&2*3?', 'all'), '@%+$#&*?');
  assert.equal(extractTokenPunctuation('well—known…', 'all_punct'), '—…');
  assert.equal(extractTokenPunctuation('₹500/€40±5°=ok!', 'all'), '₹/€±°=!');
  assert.equal(stripAllTokenPunctuation('co-operate'), 'cooperate');
  assert.equal(stripAllTokenPunctuation('10,000.50'), '1000050');
  assert.equal(stripAllTokenPunctuation('₹500/-'), '500');
  assert.equal(stripAllTokenPunctuation('&'), '');

  assert.equal(normalizePunctRuleMode('all', true), 'all');
  assert.equal(normalizePunctRuleMode('all_punct', true), 'all');
  assert.equal(normalizePunctRuleMode('ignore_all', true), 'ignore');
  assert.equal(normalizePunctRuleMode('fullstop_only', false), 'fullstop_only');
  assert.equal(getPunctRuleModeLabel('all', true), 'All Punctuation Marks & Symbols');
  assert.equal(getPunctRuleModeLabel('all_punct', true), 'All Punctuation Marks & Symbols');
  assert.equal(getPunctRuleModeLabel('ignore', false), 'Ignored (0 Deduction)');
  assert.equal(getPunctRuleModeLabel('fullstop_only', false), 'Full Stop (.) Only');

  assert.equal(extractTokenPunctuation('Hello, world! Really?', 'fullstop_only'), '');
  assert.equal(extractTokenPunctuation('End.', 'fullstop_only'), '.');
  assert.equal(extractTokenPunctuation('Really, yes?!', 'fullstop_question'), '?!');
  assert.equal(extractTokenPunctuation('("Everything!?")', 'ignore_all'), '');
});

test('mediaProxy normalizes GitHub blob/raw URLs and government PDF links cleanly', () => {
  const ghBlob = buildProtectedMediaProxyUrl('https://github.com/user/repo/blob/main/docs/syllabus.pdf', 'pdf');
  assert.equal(
    ghBlob,
    '/api/media-proxy?url=https%3A%2F%2Fraw.githubusercontent.com%2Fuser%2Frepo%2Fmain%2Fdocs%2Fsyllabus.pdf&kind=pdf',
  );
  const ghRaw = buildProtectedMediaProxyUrl('https://github.com/user/repo/raw/main/img/outline.png', 'image');
  assert.equal(
    ghRaw,
    '/api/media-proxy?url=https%3A%2F%2Fraw.githubusercontent.com%2Fuser%2Frepo%2Fmain%2Fimg%2Foutline.png&kind=image',
  );
  const govPdf = buildProtectedMediaProxyUrl('https://ssc.gov.in/api/attachment/uploads/notice.pdf', 'pdf');
  assert.equal(
    govPdf,
    '/api/media-proxy?url=https%3A%2F%2Fssc.gov.in%2Fapi%2Fattachment%2Fuploads%2Fnotice.pdf&kind=pdf',
  );

  // Unwrapping proxy URLs with driveId= (Words/Outlines images & Google Docs) or url=
  assert.equal(
    unwrapProxyAndNormalizeDownloadUrl('/api/media-proxy?driveId=1AbCdEfGhIjKlMnOp&kind=image'),
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view',
  );
  assert.equal(
    unwrapProxyAndNormalizeDownloadUrl('/api/media-proxy?driveId=1DocId1234567890&kind=doc'),
    'https://docs.google.com/document/d/1DocId1234567890/edit',
  );
  assert.equal(
    unwrapProxyAndNormalizeDownloadUrl('/api/media-proxy?url=https%3A%2F%2Fgithub.com%2Fu%2Fr%2Fblob%2Fmain%2Fa.png&kind=image'),
    'https://raw.githubusercontent.com/u/r/main/a.png',
  );

  // formatLocalDate preserves pure YYYY-MM-DD and converts Date objects using local calendar day
  const localMidnight = new Date(2026, 11, 5, 0, 0, 0);
  assert.equal(formatLocalDate(localMidnight), '2026-12-05');
  assert.equal(formatLocalDate(localMidnight.toISOString()), '2026-12-05');
  assert.equal(formatLocalDate('2026-12-05'), '2026-12-05');
  assert.equal(formatLocalDate('2026-12-05 00:00:00'), '2026-12-05');
});

test('evaluationEngine matches abbreviations, number words vs digits, and per cent vs % ONLY in Audio & Pitman steno mode', () => {
  // Abbreviations / short vs long forms (Audio & Pitman mode)
  assert.equal(areStenoEquivalentExpressions('Govt.', 'Government'), true);
  assert.equal(areStenoEquivalentExpressions('PM', 'Prime Minister'), true);
  assert.equal(areStenoEquivalentExpressions('Dr.', 'Doctor'), true);
  assert.equal(areStenoEquivalentExpressions('Mr.', 'Mister'), true);
  assert.equal(areStenoEquivalentExpressions('Rs.', 'Rupees'), true);
  assert.equal(areStenoEquivalentExpressions('Dept.', 'Department'), true);

  // Number words <-> digits (Audio & Pitman mode)
  assert.equal(areStenoEquivalentExpressions('100', 'hundred'), true);
  assert.equal(areStenoEquivalentExpressions('100', 'one hundred'), true);
  assert.equal(areStenoEquivalentExpressions('250', 'two hundred and fifty'), true);
  assert.equal(areStenoEquivalentExpressions('21st', 'twenty-first'), true);
  assert.equal(areStenoEquivalentExpressions('5.5', 'five point five'), true);
  assert.equal(areStenoEquivalentExpressions('100', 'two hundred'), false);

  // Per cent / percent <-> % (Audio & Pitman mode)
  assert.equal(areStenoEquivalentExpressions('50%', '50 per cent'), true);
  assert.equal(areStenoEquivalentExpressions('50%', 'fifty percent'), true);
  assert.equal(areStenoEquivalentExpressions('fifty per cent', '50%'), true);
  assert.equal(areStenoEquivalentExpressions('%', 'per cent'), true);
  assert.equal(areStenoEquivalentExpressions('%', 'percent'), true);

  // Full sentence parity in Audio & Pitman steno mode
  const stenoRef = buildEvaluationTokens('The Govt. gave 100 per cent support to the PM.', 'all', true);
  const stenoTyped = buildEvaluationTokens('The Government gave hundred % support to the Prime Minister.', 'all', true);
  assert.equal(stenoRef.length, stenoTyped.length);
  assert.deepEqual(
    stenoRef.map((t) => t.word),
    stenoTyped.map((t) => t.word),
  );

  // Strict Typing Test mode (enableStenoEquivalence = false) MUST keep them distinct
  const typingRef = buildEvaluationTokens('Govt. gave 100%', 'all', false);
  const typingTyped = buildEvaluationTokens('Government gave hundred per cent', 'all', false);
  assert.notEqual(typingRef.length, typingTyped.length);
  assert.notEqual(typingRef[0].word, typingTyped[0].word);
});

test('formatAlertTitleCase capitalizes every word while preserving URLs, emails, acronyms, emojis, and units', () => {
  assert.equal(
    formatAlertTitleCase('✅ test saved successfully in offline cache!'),
    '✅ Test Saved Successfully In Offline Cache!',
  );
  assert.equal(
    formatAlertTitleCase('visit https://ranjanpathshala.in or email support@rp.in within 10s'),
    'Visit https://ranjanpathshala.in Or Email support@rp.in Within 10s',
  );
  assert.equal(
    formatAlertTitleCase('wpm target set to 80 wpm (1st attempt) — auto-saved'),
    'Wpm Target Set To 80 Wpm (1st Attempt) — Auto-Saved',
  );
  assert.equal(
    formatAlertTitleCase('CBT exam PDF & CSV ready at 100%'),
    'CBT Exam PDF & CSV Ready At 100%',
  );
});

test('Special Courses (7 modules) and Multi-Course / Multi-Batch access work for Students and Members', () => {
  assert.equal(SPECIAL_COURSE_MODULES.length, 7);

  // Student allowed 2 specific Special Courses (audio + videocourse)
  const twoCourseTabs = buildStudentTabsWithSpecialCourses(['audio', 'videocourse']);
  const studentTwo = { role: 'user', studentTabPermissions: twoCourseTabs };
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'audio'), true);
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'videocourse'), true);
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'video'), true);
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'pitman'), false);
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'cbttest'), false);
  assert.equal(isMaterialModuleAllowedForUser(studentTwo, 'pdf'), false);

  // Member allowed 3 Special Courses (words + typingtest + pdf) & 2 Custom Selected Batches
  const memberThreeTabs = buildStudentTabsWithSpecialCourses(['words', 'typingtest', 'pdf']);
  const memberMulti = {
    role: 'member',
    batch: 'RP-Trail',
    memberAccessScope: 'CUSTOM_SELECTED',
    memberIncludedBatches: 'SSC-Steno-2026, Court-Skill-Batch',
    memberIncludeUpcoming: false,
    studentTabPermissions: memberThreeTabs,
  };
  assert.equal(isMaterialModuleAllowedForUser(memberMulti, 'word'), true);
  assert.equal(isMaterialModuleAllowedForUser(memberMulti, 'typingtest'), true);
  assert.equal(isMaterialModuleAllowedForUser(memberMulti, 'pdf'), true);
  assert.equal(isMaterialModuleAllowedForUser(memberMulti, 'audio'), false);
  assert.equal(isMaterialModuleAllowedForUser(memberMulti, 'cbttest'), false);

  assert.equal(isMemberAllowedForMaterialBatch(memberMulti, 'SSC-Steno-2026'), true);
  assert.equal(isMemberAllowedForMaterialBatch(memberMulti, 'Court-Skill-Batch'), true);
  assert.equal(isMemberAllowedForMaterialBatch(memberMulti, 'VIP-Other-Batch'), false);

  // All 7 courses resolves cleanly to ALL when no prior restrictions existed
  assert.equal(
    buildStudentTabsWithSpecialCourses(['audio', 'pitman', 'words', 'typingtest', 'cbttest', 'videocourse', 'pdf']),
    'ALL',
  );

  // Staff (admin) follows studentTabPermissions like normal users; Superadmin always has module access
  assert.equal(isMaterialModuleAllowedForUser({ role: 'admin', studentTabPermissions: 'audio' }, 'pdf'), false);
  assert.equal(isMaterialModuleAllowedForUser({ role: 'superadmin', studentTabPermissions: 'audio' }, 'cbttest'), true);
});

test('mergeSpecialCoursePermissions unions 2+ Special Courses and isBatchEnrollmentClosedFromMeta detects Closed batches', () => {
  // Fresh free-tier student (ALL default before paying) buying a 2-course Batch Plan scopes strictly to those 2
  const afterBatch1 = mergeSpecialCoursePermissions('ALL', ['audio', 'pitman'], false);
  const student1 = { role: 'user', studentTabPermissions: afterBatch1 };
  assert.equal(isMaterialModuleAllowedForUser(student1, 'audio'), true);
  assert.equal(isMaterialModuleAllowedForUser(student1, 'pitman'), true);
  assert.equal(isMaterialModuleAllowedForUser(student1, 'videocourse'), false);
  assert.equal(isMaterialModuleAllowedForUser(student1, 'pdf'), false);

  // Student now buys a second Special Course batch (videocourse + pdf) -> unions cleanly!
  const afterBatch2 = mergeSpecialCoursePermissions(afterBatch1, ['videocourse', 'pdf'], true);
  const student2 = { role: 'user', studentTabPermissions: afterBatch2 };
  assert.equal(isMaterialModuleAllowedForUser(student2, 'audio'), true);
  assert.equal(isMaterialModuleAllowedForUser(student2, 'pitman'), true);
  assert.equal(isMaterialModuleAllowedForUser(student2, 'videocourse'), true);
  assert.equal(isMaterialModuleAllowedForUser(student2, 'pdf'), true);
  assert.equal(isMaterialModuleAllowedForUser(student2, 'cbttest'), false);

  // Completing all 7 courses upgrades cleanly to ALL
  const afterAll7 = mergeSpecialCoursePermissions(afterBatch2, ['words', 'typingtest', 'cbttest'], true);
  assert.equal(afterAll7, 'ALL');

  // Existing unrestricted paid batch student buying another specialized course retains ALL
  assert.equal(mergeSpecialCoursePermissions('ALL', ['audio'], true), 'ALL');

  // Closed batch enrollment check (manual + scheduled close date)
  const batchMetaMap = {
    'SSC Steno 2026': { status: 'Closed', enrollmentStatus: 'Closed' },
    'Court Skill Batch': { status: 'Open', enrollmentStatus: 'Open', admissionCloseDate: '2026-12-20' },
    'Expired Admission Batch': { status: 'Open', enrollmentStatus: 'Open', admissionCloseDate: '2026-12-08' },
    'Closing Today Batch': { status: 'Open', enrollmentStatus: 'Open', admissionCloseDate: '2026-12-09' },
    'Manual Over Date Batch': { status: 'Closed', admissionCloseDate: '2026-12-25' },
    'Legacy Active Batch': { Status: 'Active' },
    'RP-Trail': { status: 'Closed', enrollmentStatus: 'Closed', admissionCloseDate: '2020-01-01' },
  };
  assert.equal(isBatchEnrollmentClosedFromMeta('SSC Steno 2026', batchMetaMap, '2026-12-09'), true);
  assert.equal(isBatchEnrollmentClosedFromMeta('ssc steno 2026', batchMetaMap, '2026-12-09'), true);
  assert.equal(isBatchEnrollmentClosedFromMeta('Court Skill Batch', batchMetaMap, '2026-12-09'), false);
  assert.equal(isBatchEnrollmentClosedFromMeta('Closing Today Batch', batchMetaMap, '2026-12-09'), false);
  assert.equal(isBatchEnrollmentClosedFromMeta('Closing Today Batch', batchMetaMap, '2026-12-10'), true);
  assert.equal(isBatchEnrollmentClosedFromMeta('Expired Admission Batch', batchMetaMap, '2026-12-09'), true);
  assert.equal(isBatchEnrollmentClosedFromMeta('Manual Over Date Batch', batchMetaMap, '2026-12-09'), true);
  assert.equal(isBatchEnrollmentClosedFromMeta('Legacy Active Batch', batchMetaMap, '2026-12-09'), false);
  assert.equal(isBatchEnrollmentClosedFromMeta('RP-Trail', batchMetaMap, '2026-12-09'), false);
  assert.equal(isBatchEnrollmentClosedFromMeta('Unknown Batch', batchMetaMap, '2026-12-09'), false);
});

test('resolveAttachedPdfDownloadPermission enforces view-only locks and explicit admin Yes/No overrides', () => {
  // Locked / disallowed users can never download attached video PDFs, even if PdfDownloadable is Yes
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: false,
      isSuperadmin: false,
      pdfDownloadable: 'Yes',
      fallbackCanDownload: true,
    }),
    false,
  );
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: false,
      isSuperadmin: true,
      pdfDownloadable: 'Yes',
      fallbackCanDownload: true,
    }),
    false,
  );

  // Superadmin with view permission retains download capability
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: true,
      pdfDownloadable: 'No',
      fallbackCanDownload: false,
    }),
    true,
  );

  // Regular/Batch students honor explicit Admin PdfDownloadable setting first
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: false,
      pdfDownloadable: 'No',
      fallbackCanDownload: true,
    }),
    false,
  );
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: false,
      pdfDownloadable: 'Yes',
      fallbackCanDownload: false,
    }),
    true,
  );
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: false,
      pdfDownloadable: true,
      fallbackCanDownload: false,
    }),
    true,
  );

  // Unset flag falls back cleanly to fallbackCanDownload
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: false,
      pdfDownloadable: '',
      fallbackCanDownload: true,
    }),
    true,
  );
  assert.equal(
    resolveAttachedPdfDownloadPermission({
      canView: true,
      isSuperadmin: false,
      pdfDownloadable: undefined,
      fallbackCanDownload: false,
    }),
    false,
  );
});

test('resolvePlanAllowedModules distinguishes explicit NONE, subset, and ALL/legacy empty', () => {
  assert.deepEqual(resolvePlanAllowedModules(['none']), []);
  assert.deepEqual(resolvePlanAllowedModules('NONE'), []);
  assert.deepEqual(resolvePlanAllowedModules(['audio', 'cbttest']), ['audio', 'cbttest']);
  assert.deepEqual(resolvePlanAllowedModules('pitman, typingtest'), ['pitman', 'typingtest']);
  assert.equal(resolvePlanAllowedModules([]).length, SPECIAL_COURSE_MODULES.length);
  assert.equal(resolvePlanAllowedModules('ALL').length, SPECIAL_COURSE_MODULES.length);
  assert.deepEqual(
    mergeSpecialCoursePermissions('ALL', ['none'], false),
    'dashboard,profile,buy-plans,livetests,test,batch-leaderboard,batchhub,attendance-matrix,planner-goals,weak-vault,cbt-revision,learningtyping,feedback',
  );
  const restrictedZeroCourseStudent = {
    role: 'user',
    batch: 'RP-Trail',
    studentTabPermissions: mergeSpecialCoursePermissions('ALL', ['none'], false),
  };
  assert.equal(isMaterialModuleAllowedForUser(restrictedZeroCourseStudent, 'learningtyping'), true);
  assert.equal(isMaterialModuleAllowedForUser(restrictedZeroCourseStudent, 'weak-vault'), true);
  assert.equal(isMaterialModuleAllowedForUser(restrictedZeroCourseStudent, 'cbt-revision'), true);
  const resolvedZeroTabs = resolveAllowedStudentPortalTabs(restrictedZeroCourseStudent, ['dashboard', 'weak-vault', 'cbt-revision', 'learningtyping', 'cbttest', 'audio']);
  assert.equal(resolvedZeroTabs.includes('weak-vault'), true);
  assert.equal(resolvedZeroTabs.includes('cbt-revision'), true);
  assert.equal(resolvedZeroTabs.includes('learningtyping'), true);
});

test('evaluateTestReattemptPermission enforces 1-attempt rule on Free/ALL tests and unlocks batch-contained reattempts', () => {
  const freeStudent = { userId: 'STU-1', role: 'user', batch: 'RP-Trail' };
  const paidBatchStudent = { userId: 'STU-2', role: 'user', batch: 'RP-Trail, SSC Steno 2026' };
  const activeMember = {
    userId: 'MEM-1',
    role: 'member',
    batch: 'RP-Trail',
    memberAccessScope: 'CUSTOM_SELECTED',
    memberIncludedBatches: 'SSC Steno 2026',
    membershipValidUntil: '2099-12-31',
  };
  const adminUser = { userId: 'ADM-1', role: 'admin', batch: 'RP-Trail' };

  // First attempt is always allowed across all 4 test categories
  for (const mod of ['cbttest', 'typingtest', 'pitman', 'audio']) {
    assert.equal(
      evaluateTestReattemptPermission({
        userObj: freeStudent,
        userAssignedBatches: ['RP-Trail'],
        material: { TargetBatch: 'ALL' },
        moduleType: mod,
        hasAttempted: false,
      }).allowed,
      true,
    );
  }

  // Free user cannot reattempt any ALL / RP-Trail material in CBT, Typing Test, Pitman, or Audio
  for (const mod of ['cbttest', 'typingtest', 'pitman', 'audio']) {
    const res = evaluateTestReattemptPermission({
      userObj: freeStudent,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'ALL' },
      moduleType: mod,
      hasAttempted: true,
    });
    assert.equal(res.allowed, false, `Expected reattempt blocked for free user on ${mod}`);
  }

  // Paid batch user CAN reattempt Free Batch (RP-Trail) and ALL tests in their unlocked sections
  for (const mod of ['cbttest', 'typingtest', 'pitman', 'audio']) {
    for (const target of ['ALL', 'RP-Trail']) {
      assert.equal(
        evaluateTestReattemptPermission({
          userObj: paidBatchStudent,
          userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
          material: { TargetBatch: target },
          moduleType: mod,
          hasAttempted: true,
        }).allowed,
        true,
        `Expected reattempt unlocked for paid batch user on ${target} in opened section ${mod}`,
      );
    }
  }

  // Paid batch user CAN reattempt when specific material is contained in their bought batch
  for (const mod of ['cbttest', 'typingtest', 'pitman', 'audio']) {
    assert.equal(
      evaluateTestReattemptPermission({
        userObj: paidBatchStudent,
        userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
        material: { TargetBatch: 'SSC Steno 2026, Court Batch' },
        moduleType: mod,
        hasAttempted: true,
      }).allowed,
      true,
      `Expected reattempt unlocked for bought batch user on ${mod}`,
    );
  }

  // Paid batch user cannot reattempt material belonging exclusively to an unbought batch
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: paidBatchStudent,
      userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
      material: { TargetBatch: 'RRB VIP Batch' },
      moduleType: 'audio',
      hasAttempted: true,
    }).allowed,
    false,
  );

  // Active member pass unlocks reattempt on covered batch tests, blocks uncovered batch tests
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: activeMember,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'SSC Steno 2026' },
      moduleType: 'typingtest',
      hasAttempted: true,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: activeMember,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'Other Uncovered Batch' },
      moduleType: 'typingtest',
      hasAttempted: true,
    }).allowed,
    false,
  );

  // Touch-typing practice drills and Admin bypass remain repeatable
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: freeStudent,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'ALL' },
      moduleType: 'learningtyping',
      hasAttempted: true,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: adminUser,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'ALL' },
      moduleType: 'cbttest',
      hasAttempted: true,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: { userId: 'SUP-1', role: 'superadmin', batch: 'RP-Trail' },
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'ALL' },
      moduleType: 'cbttest',
      hasAttempted: true,
    }).allowed,
    true,
  );

  // Section-scoped reattempts: Paid batch / Member user can ONLY reattempt opened test sections (across bought batch, RP-Trail, and ALL), NOT locked sections
  const typingOnlyTabs = buildStudentTabsWithSpecialCourses(['typingtest', 'pdf']);
  const partialBatchStudent = {
    userId: 'STU-PARTIAL',
    role: 'user',
    batch: 'RP-Trail, SSC Steno 2026',
    studentTabPermissions: typingOnlyTabs,
  };
  for (const target of ['SSC Steno 2026', 'RP-Trail', 'ALL']) {
    assert.equal(
      evaluateTestReattemptPermission({
        userObj: partialBatchStudent,
        userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
        material: { TargetBatch: target },
        moduleType: 'typingtest',
        hasAttempted: true,
      }).allowed,
      true,
    );
    assert.equal(
      evaluateTestReattemptPermission({
        userObj: partialBatchStudent,
        userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
        material: { TargetBatch: target },
        moduleType: 'cbttest',
        hasAttempted: true,
      }).allowed,
      false,
    );
    assert.equal(
      evaluateTestReattemptPermission({
        userObj: partialBatchStudent,
        userAssignedBatches: ['RP-Trail', 'SSC Steno 2026'],
        material: { TargetBatch: target },
        moduleType: 'audio',
        hasAttempted: true,
      }).allowed,
      false,
    );
  }

  // Custom-selected Member retains RP-Trail access, and expired Member loses paid batch access
  assert.equal(isMemberAllowedForMaterialBatch(activeMember, 'RP-Trail'), true);
  const expiredMember = {
    ...activeMember,
    membershipValidUntil: '2025-01-01',
  };
  assert.equal(
    isMemberAllowedForMaterialBatch(expiredMember, 'SSC Steno 2026', null, Date.parse('2026-12-09T12:00:00')),
    false,
  );
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: expiredMember,
      userAssignedBatches: ['RP-Trail'],
      material: { TargetBatch: 'SSC Steno 2026' },
      moduleType: 'typingtest',
      hasAttempted: true,
      nowMs: Date.parse('2026-12-09T12:00:00'),
    }).allowed,
    false,
  );
});

test('normalizeDateYmdLocal prevents UTC ISO date drift and computeEffectiveTabsForUserFromFeeConfig locks PDF for CBT-only batches', () => {
  // Plain YYYY-MM-DD stays unchanged
  assert.equal(normalizeDateYmdLocal('2026-12-31'), '2026-12-31');
  assert.equal(normalizeDateYmdLocal('2026-12-31 00:00:00'), '2026-12-31');

  // Local midnight Date serialized to ISO string resolves back to the exact local calendar date
  const localDec31 = new Date(2026, 11, 31, 0, 0, 0);
  assert.equal(normalizeDateYmdLocal(localDec31.toISOString()), '2026-12-31');

  // If a student is enrolled in a CBT-only batch where only 'cbttest' is ticked in feeConfig,
  // computeEffectiveTabsForUserFromFeeConfig must restrict StudentTabPermissions even if it was 'ALL'
  const feeConfig = {
    batchFees: {
      'CBT Special Batch': {
        allowedModules: ['cbttest'],
      },
      'Audio + PDF Batch': {
        allowedModules: ['audio', 'pdf'],
      },
    },
  };

  const cbtOnlyStudent = {
    role: 'user',
    batch: 'RP-Trail, CBT Special Batch',
    studentTabPermissions: 'ALL',
  };
  const effectiveCbtTabs = computeEffectiveTabsForUserFromFeeConfig(cbtOnlyStudent, feeConfig);
  const cbtStudentEffective = { ...cbtOnlyStudent, studentTabPermissions: effectiveCbtTabs };

  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'cbttest'), true);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'pdf'), false);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'words'), false);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'videocourse'), false);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'audio'), false);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'pitman'), false);
  assert.equal(isMaterialModuleAllowedForUser(cbtStudentEffective, 'typingtest'), false);

  // If the student also enrolls in 'Audio + PDF Batch', 'pdf' unlocks via union
  const multiBatchStudent = {
    role: 'user',
    batch: 'RP-Trail, CBT Special Batch, Audio + PDF Batch',
    studentTabPermissions: 'ALL',
  };
  const effectiveMultiTabs = computeEffectiveTabsForUserFromFeeConfig(multiBatchStudent, feeConfig);
  const multiStudentEffective = { ...multiBatchStudent, studentTabPermissions: effectiveMultiTabs };
  assert.equal(isMaterialModuleAllowedForUser(multiStudentEffective, 'cbttest'), true);
  assert.equal(isMaterialModuleAllowedForUser(multiStudentEffective, 'audio'), true);
  assert.equal(isMaterialModuleAllowedForUser(multiStudentEffective, 'pdf'), true);
  assert.equal(isMaterialModuleAllowedForUser(multiStudentEffective, 'words'), false);
});

test('centralized RBAC cleanly separates superadmin, admin, member, user, and guest permissions & ownership', () => {
  assert.equal(normalizePortalRole('superadmin'), 'superadmin');
  assert.equal(normalizePortalRole('ADMIN'), 'admin');
  assert.equal(normalizePortalRole('Member'), 'member');
  assert.equal(normalizePortalRole('student'), 'user');
  assert.equal(normalizePortalRole(''), 'guest');

  const superadmin = { userId: 'sa@rp.in', role: 'superadmin' };
  const admin = { userId: 'adm@rp.in', role: 'admin' };
  const member = { userId: 'mem@rp.in', role: 'member' };
  const user = { userId: 'stu@rp.in', role: 'user' };
  const guest = null;

  // Superadmin-only actions strictly guarded
  assert.equal(canUserPerformAction(superadmin, 'updateUserRoleStatus'), true);
  assert.equal(canUserPerformAction(admin, 'updateUserRoleStatus'), false);
  assert.equal(canUserPerformAction(superadmin, 'updateStudentTabPermissions'), true);
  assert.equal(canUserPerformAction(admin, 'updateStudentTabPermissions'), false);

  // Admin & above actions (including Books & Moderation)
  assert.equal(canUserPerformAction(superadmin, 'saveBook'), true);
  assert.equal(canUserPerformAction(admin, 'saveBook'), true);
  assert.equal(canUserPerformAction(member, 'saveBook'), false);
  assert.equal(canUserPerformAction(user, 'saveBook'), false);
  assert.equal(canUserPerformAction(guest, 'saveBook'), false);

  // Route-level guards across all 4 roles + guest + books + virtual views
  assert.equal(canUserAccessRouteTab(guest, 'auth').allowed, true);
  assert.equal(canUserAccessRouteTab(guest, 'books').allowed, false);
  assert.equal(canUserAccessRouteTab(guest, 'books').redirectTo, 'auth');
  assert.equal(canUserAccessRouteTab(user, 'books').allowed, true);
  assert.equal(canUserAccessRouteTab(user, 'batchhub').allowed, true);
  assert.equal(canUserAccessRouteTab(user, 'weak-vault').allowed, true);
  assert.equal(canUserAccessRouteTab(user, 'cbt-revision').allowed, true);
  assert.equal(canUserAccessRouteTab(user, 'admin').allowed, false);
  assert.equal(canUserAccessRouteTab(user, 'admin').redirectTo, 'dashboard');
  assert.equal(canUserAccessRouteTab(member, 'admin').allowed, false);
  assert.equal(canUserAccessRouteTab(admin, 'admin').allowed, true);
  assert.equal(canUserAccessRouteTab(superadmin, 'admin').allowed, true);

  // Strict ownership isolation for users & members
  assert.equal(canUserAccessOwnedRecord(user, 'stu@rp.in'), true);
  assert.equal(canUserAccessOwnedRecord(user, 'other@rp.in'), false);
  assert.equal(canUserAccessOwnedRecord(member, 'mem@rp.in'), true);
  assert.equal(canUserAccessOwnedRecord(member, 'stu@rp.in'), false);
  assert.equal(canUserAccessOwnedRecord(admin, 'stu@rp.in'), true);
  assert.equal(canUserAccessOwnedRecord(superadmin, 'stu@rp.in'), true);

  // Free / RP-Trail open material detection for partial paid-batch 1-attempt access
  assert.equal(isFreeTrailOpenMaterial({ AccessLevel: 'public', TargetBatch: 'RP-Trail' }), true);
  assert.equal(isFreeTrailOpenMaterial({ AccessLevel: 'user', TargetBatch: 'ALL' }), true);
  assert.equal(isFreeTrailOpenMaterial({ AccessLevel: 'public', TargetBatch: 'SSC-Paid-Batch' }), false);
  assert.equal(isFreeTrailOpenMaterial({ AccessLevel: 'paid', TargetBatch: 'RP-Trail' }), false);
  assert.equal(isFreeTrailOpenMaterial({ AccessLevel: 'admin', TargetBatch: 'ALL' }), false);
});

test('formatAlertTitleCase capitalizes every word while preserving acronyms, emails, URLs, and emojis', () => {
  assert.equal(
    formatAlertTitleCase('failed to save live test settings.'),
    'Failed To Save Live Test Settings.',
  );
  assert.equal(
    formatAlertTitleCase('✅ live test result PDF sent to telegram (CBT, WPM, SSC)!'),
    '✅ Live Test Result PDF Sent To Telegram (CBT, WPM, SSC)!',
  );
  assert.equal(
    formatAlertTitleCase('contact admin@rp-skill.in or visit https://ranjanpathshala.in/live now'),
    'Contact admin@rp-skill.in Or Visit https://ranjanpathshala.in/live Now',
  );
  assert.equal(
    formatAlertTitleCase('15-min auto-reminder dispatched for batch-a'),
    '15-Min Auto-Reminder Dispatched For Batch-A',
  );
  assert.equal(formatAlertTitleCase(''), '');
});

test('Book Store coupons validate ALL vs SPECIFIC book targets, ₹0 discounts, limits, and plan bundled books normalize cleanly', () => {
  const bookCoupons = [
    {
      code: 'BOOKALL20',
      discountType: 'PERCENT',
      value: 20,
      appliesTo: 'ALL',
      targetBookIds: [],
      minAmount: 100,
      maxUses: 10,
      usedCount: 2,
      active: true,
    },
    {
      code: 'PITMANFREE',
      discountType: 'PERCENT',
      value: 100,
      appliesTo: 'SPECIFIC',
      targetBookIds: ['BK-PITMAN-01'],
      minAmount: 0,
      maxUses: 5,
      usedCount: 1,
      active: true,
    },
    {
      code: 'EXPIREDBOOK',
      discountType: 'FLAT',
      value: 50,
      appliesTo: 'ALL',
      validUntil: '2025-01-01',
      active: true,
    },
  ];
  const nowMs = Date.parse('2026-06-15T12:00:00Z');

  // Specific coupon unlocks 100% off (₹0 net) ONLY for BK-PITMAN-01
  const freeBookRes = computeBookCouponDiscount(299, bookCoupons[1], 'BK-PITMAN-01', nowMs);
  assert.equal(freeBookRes.valid, true);
  assert.equal(freeBookRes.discountAmount, 299);
  assert.equal(freeBookRes.netAmount, 0);

  const wrongBookRes = computeBookCouponDiscount(299, bookCoupons[1], 'BK-DICT-02', nowMs);
  assert.equal(wrongBookRes.valid, false);
  assert.equal(wrongBookRes.discountAmount, 0);

  const eligibleForPitman = filterEligibleBookCoupons(bookCoupons, 'BK-PITMAN-01', 299, nowMs);
  assert.deepEqual(eligibleForPitman.map((c) => c.code), ['BOOKALL20', 'PITMANFREE']);

  const eligibleForOther = filterEligibleBookCoupons(bookCoupons, 'BK-DICT-02', 299, nowMs);
  assert.deepEqual(eligibleForOther.map((c) => c.code), ['BOOKALL20']);

  // Plan included books normalization supports JSON strings, arrays, and colon notation while deduplicating per format
  assert.deepEqual(
    normalizePlanIncludedBooks(
      JSON.stringify([
        { bookId: 'BK-1', title: 'Pitman Key', formatType: 'virtual' },
        { bookId: 'BK-1', title: 'Pitman Key', formatType: 'virtual' },
        { bookId: 'BK-1', title: 'Pitman Key', formatType: 'physical' },
      ]),
    ),
    [
      { bookId: 'BK-1', title: 'Pitman Key', formatType: 'virtual' },
      { bookId: 'BK-1', title: 'Pitman Key', formatType: 'physical' },
    ],
  );
  assert.deepEqual(normalizePlanIncludedBooks('BK-10:physical, BK-11:virtual'), [
    { bookId: 'BK-10', title: 'BK-10', formatType: 'physical' },
    { bookId: 'BK-11', title: 'BK-11', formatType: 'virtual' },
  ]);

  // applicableBatches alias works identically to targetBatches for batch fee coupons
  const legacyCoupons = [
    {
      code: 'COURTONLY',
      discountType: 'FLAT',
      value: 200,
      appliesTo: 'BATCH',
      applicableBatches: ['High Court Batch'],
      active: true,
    },
  ];
  assert.deepEqual(
    filterEligibleCouponsForPlan(legacyCoupons, 'Batch Fee', 999, nowMs, 'High Court Batch').map((c) => c.code),
    ['COURTONLY'],
  );
  assert.deepEqual(
    filterEligibleCouponsForPlan(legacyCoupons, 'Batch Fee', 999, nowMs, 'SSC 80 WPM').map((c) => c.code),
    [],
  );
  assert.deepEqual(
    filterEligibleCouponsForPlan(legacyCoupons, 'Member Fee', 999, nowMs, 'High Court Batch').map((c) => c.code),
    [],
  );

  // Book coupon formatScope (PHYSICAL, VIRTUAL, BOTH)
  assert.equal(normalizeBookCouponFormatScope('physical'), 'PHYSICAL');
  assert.equal(normalizeBookCouponFormatScope('virtual'), 'VIRTUAL');
  assert.equal(normalizeBookCouponFormatScope('ebook'), 'VIRTUAL');
  assert.equal(normalizeBookCouponFormatScope('both'), 'BOTH');

  const formatCoupons = [
    { code: 'PHYS50', discountType: 'FLAT', value: 50, appliesTo: 'ALL', formatScope: 'PHYSICAL', active: true },
    { code: 'EBOOK30', discountType: 'FLAT', value: 30, appliesTo: 'ALL', formatScope: 'VIRTUAL', active: true },
    { code: 'BOTH40', discountType: 'FLAT', value: 40, appliesTo: 'ALL', formatScope: 'BOTH', active: true },
  ];
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[0], 'physical'), true);
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[0], 'virtual'), false);
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[1], 'virtual'), true);
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[1], 'physical'), false);
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[2], 'physical'), true);
  assert.equal(isBookCouponEligibleForFormat(formatCoupons[2], 'virtual'), true);

  assert.equal(computeBookCouponDiscount(300, formatCoupons[0], 'BK-1', nowMs, 'physical').valid, true);
  assert.equal(computeBookCouponDiscount(300, formatCoupons[0], 'BK-1', nowMs, 'virtual').valid, false);
  assert.equal(computeBookCouponDiscount(300, formatCoupons[1], 'BK-1', nowMs, 'virtual').valid, true);
  assert.equal(computeBookCouponDiscount(300, formatCoupons[1], 'BK-1', nowMs, 'physical').valid, false);

  assert.deepEqual(
    filterEligibleBookCoupons(formatCoupons, 'BK-1', 300, nowMs, 'physical').map((c) => c.code),
    ['PHYS50', 'BOTH40'],
  );
  assert.deepEqual(
    filterEligibleBookCoupons(formatCoupons, 'BK-1', 300, nowMs, 'virtual').map((c) => c.code),
    ['EBOOK30', 'BOTH40'],
  );

  // Plan included books supports 'both' (Virtual + Physical)
  assert.deepEqual(
    normalizePlanIncludedBooks([
      { bookId: 'BK-BOTH', title: 'Complete Steno Kit', formatType: 'both' },
      { bookId: 'BK-VIRT', title: 'Dictation eBook', formatType: 'virtual' },
    ]),
    [
      { bookId: 'BK-BOTH', title: 'Complete Steno Kit', formatType: 'both' },
      { bookId: 'BK-VIRT', title: 'Dictation eBook', formatType: 'virtual' },
    ],
  );
  assert.deepEqual(normalizePlanIncludedBooks('BK-10:both, BK-11:physical'), [
    { bookId: 'BK-10', title: 'BK-10', formatType: 'both' },
    { bookId: 'BK-11', title: 'BK-11', formatType: 'physical' },
  ]);
});

test('Admin Material Viewing Scope Controls: allow/block specific batches, free materials, and member materials', () => {
  // 1. Default ALL admin can view everything
  assert.equal(
    canAdminViewMaterialScope('ALL', { role: 'admin', accessLevel: 'user', targetBatch: 'SSC 80 WPM' }).allowed,
    true,
  );
  assert.equal(
    canAdminViewMaterialScope('ALL', { role: 'admin', accessLevel: 'member', targetBatch: 'ALL' }).allowed,
    true,
  );

  // 2. Admin restricted to specific batch ("SSC 80 WPM") + Free materials, blocked from Member materials
  const encodedSpecificAndFree = encodeAdminPermissionConfig(
    ['dashboard', 'materials'],
    'ALL',
    'ALL',
    {
      matAllowFree: true,
      matAllowMember: false,
      matBatches: ['SSC 80 WPM'],
      matBlockedBatches: [],
    },
  );
  const parsed1 = parseAdminPermissionConfig(encodedSpecificAndFree);
  assert.equal(parsed1.matAllowFree, true);
  assert.equal(parsed1.matAllowMember, false);
  assert.deepEqual(parsed1.matBatches, ['SSC 80 WPM']);

  // Can view SSC 80 WPM batch material
  assert.equal(
    canAdminViewMaterialScope(encodedSpecificAndFree, {
      role: 'admin',
      accessLevel: 'user',
      targetBatch: 'SSC 80 WPM',
    }).allowed,
    true,
  );
  // Blocked from High Court Batch material
  assert.equal(
    canAdminViewMaterialScope(encodedSpecificAndFree, {
      role: 'admin',
      accessLevel: 'user',
      targetBatch: 'High Court Batch',
    }).allowed,
    false,
  );
  // Can view Free / RP-Trail material
  assert.equal(
    canAdminViewMaterialScope(encodedSpecificAndFree, {
      role: 'admin',
      accessLevel: 'public',
      targetBatch: 'RP-Trail',
    }).allowed,
    true,
  );
  // Blocked from Member material
  assert.equal(
    canAdminViewMaterialScope(encodedSpecificAndFree, {
      role: 'admin',
      accessLevel: 'member',
      targetBatch: 'ALL',
    }).allowed,
    false,
  );
  // Superadmin always bypasses restrictions
  assert.equal(
    canAdminViewMaterialScope(encodedSpecificAndFree, {
      role: 'superadmin',
      accessLevel: 'member',
      targetBatch: 'High Court Batch',
    }).allowed,
    true,
  );

  // 3. Admin with specific blocked batch ("Secret Court Batch") and Free materials blocked
  const encodedBlockedBatch = encodeAdminPermissionConfig(
    ['dashboard'],
    'ALL',
    'ALL',
    {
      matAllowFree: false,
      matAllowMember: true,
      matBatches: 'ALL',
      matBlockedBatches: ['Secret Court Batch'],
    },
  );
  assert.equal(
    canAdminViewMaterialScope(encodedBlockedBatch, {
      role: 'admin',
      accessLevel: 'user',
      targetBatch: 'Secret Court Batch',
    }).allowed,
    false,
  );
  assert.equal(
    canAdminViewMaterialScope(encodedBlockedBatch, {
      role: 'admin',
      accessLevel: 'user',
      targetBatch: 'SSC 100 WPM',
    }).allowed,
    true,
  );
  assert.equal(
    canAdminViewMaterialScope(encodedBlockedBatch, {
      role: 'admin',
      accessLevel: 'public',
      targetBatch: 'RP-Trail',
    }).allowed,
    false,
  );
});

test('evaluateVirtualBookOrderValidity enforces batch/membership plan validity on plan-bundled virtual books while keeping direct purchases active', () => {
  const nowMs = Date.parse('2026-12-10T10:00:00Z');

  // 1. Direct RP Book Store purchase stays valid regardless of student's batch/plan expiry
  const directOrder = {
    orderId: 'BKORD-1001',
    bookId: 'BK-PITMAN-01',
    formatType: 'virtual',
    paymentRef: 'UTR1234567890',
    status: 'APPROVED',
  };
  const expiredFreeTierUser = {
    userId: 'U-1',
    role: 'user',
    batch: 'RP-Trail',
    enrollmentValidUntil: '2026-11-01',
  };
  const directValidity = evaluateVirtualBookOrderValidity(directOrder, expiredFreeTierUser, nowMs);
  assert.equal(directValidity.isBundled, false);
  assert.equal(directValidity.isValid, true);

  // 2. Plan-bundled virtual book (FEE: receipt) is valid while student's batch/plan is active
  const bundledOrderActive = {
    orderId: 'BKBND-2001',
    bookId: 'BK-PITMAN-01',
    formatType: 'virtual',
    paymentRef: 'FEE:RCPT-900',
    adminNote: 'Bundled with SSC 80 WPM (Instant Virtual eBook)',
    validUntil: '2027-03-31',
    status: 'APPROVED',
  };
  const activeBatchUser = {
    userId: 'U-2',
    role: 'user',
    batch: 'RP-Trail, SSC 80 WPM',
    enrollmentValidUntil: '2027-03-31',
  };
  const activeBundleValidity = evaluateVirtualBookOrderValidity(bundledOrderActive, activeBatchUser, nowMs);
  assert.equal(activeBundleValidity.isBundled, true);
  assert.equal(activeBundleValidity.isValid, true);
  assert.equal(activeBundleValidity.validUntilYmd, '2027-03-31');

  // 3. Plan-bundled virtual book expires once order.validUntil or user batch/membership validity passes
  const bundledOrderExpired = {
    orderId: 'BKBND-2002',
    bookId: 'BK-PITMAN-01',
    formatType: 'virtual',
    paymentRef: 'FEE:RCPT-800',
    adminNote: 'Bundled with SSC 80 WPM (Instant Virtual eBook)',
    validUntil: '2026-11-30',
    status: 'APPROVED',
  };
  const expiredBundleValidity = evaluateVirtualBookOrderValidity(bundledOrderExpired, activeBatchUser, nowMs);
  assert.equal(expiredBundleValidity.isBundled, true);
  assert.equal(expiredBundleValidity.isValid, false);

  // 4. Plan-bundled virtual book without explicit order.validUntil also expires if user's batch/plan expired
  const legacyBundledOrderNoDate = {
    orderId: 'BKBND-2003',
    bookId: 'BK-PITMAN-01',
    formatType: 'virtual',
    paymentRef: 'FEE:RCPT-700',
    status: 'APPROVED',
  };
  const legacyExpiredValidity = evaluateVirtualBookOrderValidity(legacyBundledOrderNoDate, expiredFreeTierUser, nowMs);
  assert.equal(legacyExpiredValidity.isBundled, true);
  assert.equal(legacyExpiredValidity.isValid, false);
});

test('computeEffectiveTabsForUserFromFeeConfig and resolveAllowedStudentPortalTabs always include weak-vault, learningtyping, and cbt-revision even for legacy explicit tab strings', () => {
  const legacyUserWithOldSavedTabs = {
    role: 'user',
    batch: 'RP-Trail, SSC 80 WPM',
    studentTabPermissions: 'dashboard,audio,pitman,test',
  };
  const effectiveStr = String(computeEffectiveTabsForUserFromFeeConfig(legacyUserWithOldSavedTabs));
  const tabs = effectiveStr.split(',').map((s) => s.trim());
  assert.equal(tabs.includes('weak-vault'), true);
  assert.equal(tabs.includes('learningtyping'), true);
  assert.equal(tabs.includes('cbt-revision'), true);
  assert.equal(tabs.includes('audio'), true);
  assert.equal(tabs.includes('pitman'), true);
});

test('direct virtual book purchase validity supports LIFETIME, DAYS after purchase, and specific DATE', () => {
  const nowMs = new Date('2026-12-10T10:00:00Z').getTime();
  const buyer = { email: 'student@rp.com', validUntil: '2026-01-01' };

  // 1. LIFETIME mode
  const lifetimeBook = { virtualValidityMode: 'LIFETIME', virtualValidityDays: 0, virtualValidityDate: '' };
  assert.equal(computeDirectVirtualBookValidUntilYmd(lifetimeBook, '2026-12-01', nowMs), '');
  const lifetimeValidity = evaluateVirtualBookOrderValidity(
    { orderId: 'BK-01', formatType: 'virtual', paymentRef: 'UTR111', createdAt: '2026-12-01', status: 'APPROVED' },
    buyer,
    nowMs,
    lifetimeBook,
  );
  assert.equal(lifetimeValidity.isValid, true);
  assert.equal(lifetimeValidity.validUntilYmd, '');

  // 2. DAYS mode (30 days after purchase on 2026-12-01 => 2026-12-31)
  const daysBook = { virtualValidityMode: 'DAYS', virtualValidityDays: 30, virtualValidityDate: '' };
  const computedDaysYmd = computeDirectVirtualBookValidUntilYmd(daysBook, '2026-12-01T00:00:00Z', nowMs);
  assert.equal(computedDaysYmd, '2026-12-31');
  const activeDaysValidity = evaluateVirtualBookOrderValidity(
    { orderId: 'BK-02', formatType: 'virtual', paymentRef: 'UTR222', createdAt: '2026-12-01T00:00:00Z', status: 'APPROVED' },
    buyer,
    nowMs,
    daysBook,
  );
  assert.equal(activeDaysValidity.isValid, true);
  assert.equal(activeDaysValidity.validUntilYmd, '2026-12-31');

  // Expired DAYS purchase (purchased 2026-10-01 + 30 days => 2026-10-31 < 2026-12-10)
  const expiredDaysValidity = evaluateVirtualBookOrderValidity(
    { orderId: 'BK-03', formatType: 'virtual', paymentRef: 'UTR333', createdAt: '2026-10-01T00:00:00Z', status: 'APPROVED' },
    buyer,
    nowMs,
    daysBook,
  );
  assert.equal(expiredDaysValidity.isValid, false);
  assert.equal(expiredDaysValidity.validUntilYmd, '2026-10-31');

  // 3. DATE mode (specific fixed date)
  const futureDateBook = { virtualValidityMode: 'DATE', virtualValidityDays: 0, virtualValidityDate: '2027-06-30' };
  assert.equal(computeDirectVirtualBookValidUntilYmd(futureDateBook, '2026-12-01', nowMs), '2027-06-30');
  const activeDateValidity = evaluateVirtualBookOrderValidity(
    { orderId: 'BK-04', formatType: 'virtual', paymentRef: 'UTR444', createdAt: '2026-12-01', status: 'APPROVED' },
    buyer,
    nowMs,
    futureDateBook,
  );
  assert.equal(activeDateValidity.isValid, true);
  assert.equal(activeDateValidity.validUntilYmd, '2027-06-30');

  const pastDateBook = { virtualValidityMode: 'DATE', virtualValidityDays: 0, virtualValidityDate: '2026-11-15' };
  const expiredDateValidity = evaluateVirtualBookOrderValidity(
    { orderId: 'BK-05', formatType: 'virtual', paymentRef: 'UTR555', createdAt: '2026-10-01', status: 'APPROVED' },
    buyer,
    nowMs,
    pastDateBook,
  );
  assert.equal(expiredDateValidity.isValid, false);
  assert.equal(expiredDateValidity.validUntilYmd, '2026-11-15');

  // 4. Catalog DATE mode overrides stale LIFETIME / older date on direct combo or virtual order
  const updatedCatalogDateBook = { virtualValidityMode: 'DATE', virtualValidityDays: 0, virtualValidityDate: '2026-11-20' };
  const staleOrderWithLifetime = {
    orderId: 'BK-06',
    formatType: 'combo',
    paymentRef: 'UTR666',
    validUntil: 'LIFETIME',
    createdAt: '2026-10-01',
    status: 'APPROVED',
  };
  const liveComboValidity = evaluateVirtualBookOrderValidity(staleOrderWithLifetime, buyer, nowMs, updatedCatalogDateBook);
  assert.equal(liveComboValidity.isValid, false);
  assert.equal(liveComboValidity.validUntilYmd, '2026-11-20');
});

test('canAdminViewMaterialScope supports 7-section blocking for Member-level materials via MAT_MEMBER_SECS', () => {
  const encodedPerms = encodeAdminPermissionConfig(
    ['upload', 'materials'],
    ['audio', 'pitman', 'cbttest'],
    'ALL',
    {
      matAllowFree: true,
      matAllowMember: true,
      matMemberSections: ['audio', 'pitman'],
      matBatches: 'ALL',
    },
  );
  const parsed = parseAdminPermissionConfig(encodedPerms);
  assert.deepEqual(parsed.matMemberSections, ['audio', 'pitman']);

  // Admin can view member-level material in allowed sections (audio, pitman)
  assert.equal(
    canAdminViewMaterialScope(encodedPerms, {
      role: 'admin',
      accessLevel: 'member',
      materialType: 'audio',
    }).allowed,
    true,
  );
  assert.equal(
    canAdminViewMaterialScope(encodedPerms, {
      role: 'admin',
      accessLevel: 'member',
      materialType: 'pitman',
    }).allowed,
    true,
  );

  // Admin is blocked from viewing member-level material in unchecked sections (cbttest, typingtest, words, videocourse, pdf)
  for (const blockedSec of ['cbttest', 'typingtest', 'words', 'videocourse', 'pdf']) {
    assert.equal(
      canAdminViewMaterialScope(encodedPerms, {
        role: 'admin',
        accessLevel: 'member',
        materialType: blockedSec,
      }).allowed,
      false,
    );
  }

  // Superadmin always has access across all 7 sections
  assert.equal(
    canAdminViewMaterialScope(encodedPerms, {
      role: 'superadmin',
      accessLevel: 'member',
      materialType: 'cbttest',
    }).allowed,
    true,
  );
});

test('resolveMaterialRoleDownloadPermission enforces per-material download permission for user, member, and admin (default No, Superadmin always allowed)', () => {
  // 1. Default 'No' blocks user, member, and admin from downloading, while superadmin is always allowed
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'user',
      canView: true,
      pdfDownloadable: 'No',
    }),
    false,
  );
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'member',
      canView: true,
      pdfDownloadable: 'No',
    }),
    false,
  );
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'admin',
      canView: true,
      pdfDownloadable: 'No',
    }),
    false,
  );
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'superadmin',
      canView: true,
      pdfDownloadable: 'No',
    }),
    true,
  );

  // 2. 'Yes' enables download for user, member, and admin when they can view the material
  for (const r of ['user', 'member', 'admin']) {
    assert.equal(
      resolveMaterialRoleDownloadPermission({
        role: r,
        canView: true,
        pdfDownloadable: 'Yes',
      }),
      true,
    );
  }

  // 3. Custom role specification 'ROLES:member,admin' allows member and admin, but blocks user
  const parsedSpec = parseMaterialDownloadRolesSpec('ROLES:member,admin');
  assert.equal(parsedSpec.mode, 'ROLES');
  assert.deepEqual(parsedSpec.roles, ['member', 'admin']);

  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'user',
      canView: true,
      pdfDownloadable: 'ROLES:member,admin',
    }),
    false,
  );
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'member',
      canView: true,
      pdfDownloadable: 'ROLES:member,admin',
    }),
    true,
  );
  assert.equal(
    resolveMaterialRoleDownloadPermission({
      role: 'admin',
      canView: true,
      pdfDownloadable: 'ROLES:member,admin',
    }),
    true,
  );
});

test('mediaProxy resolves direct CDN/preview/download URLs for all media kinds on static hosts', () => {
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prevWindow = (globalThis as unknown as Record<string, unknown>).window;
  try {
    (globalThis as unknown as Record<string, unknown>).window = { __RP_MEDIA_PROXY_AVAILABLE__: false };
    assert.equal(
      buildProtectedMediaProxyUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', 'image'),
      'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOp=s1600',
    );
    assert.equal(
      buildProtectedMediaProxyUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', 'audio'),
      'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t',
    );
    assert.equal(
      buildProtectedMediaProxyUrl('https://docs.google.com/document/d/1DocId1234567890/edit', 'doc'),
      'https://docs.google.com/document/d/1DocId1234567890/preview',
    );
    assert.equal(
      buildProtectedMediaProxyUrl('https://github.com/user/repo/blob/main/docs/syllabus.pdf', 'pdf'),
      'https://raw.githubusercontent.com/user/repo/main/docs/syllabus.pdf',
    );
    assert.equal(
      buildProtectedMediaProxyUrl('/api/media-proxy?driveId=1AbCdEfGhIjKlMnOp&kind=pdf', 'pdf'),
      'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t',
    );
  } finally {
    if (hadWindow) {
      (globalThis as unknown as Record<string, unknown>).window = prevWindow;
    } else {
      delete (globalThis as unknown as Record<string, unknown>).window;
    }
  }
});

test('hasExplicitTypingWordLimit, computeTypingLookaheadBound, and isStrictAudioDictationReport behave strictly as specified', () => {
  assert.equal(hasExplicitTypingWordLimit({}), false);
  assert.equal(hasExplicitTypingWordLimit({ initialWords: 0, initialWordsMode: 'all' }), false);
  assert.equal(hasExplicitTypingWordLimit({ initialWords: 350, initialWordsMode: 'custom' }), true);
  assert.equal(hasExplicitTypingWordLimit({ initialWords: 400 }), true);
  assert.equal(hasExplicitTypingWordLimit({ _manualUserLimitApplied: 250 }), true);
  assert.equal(hasExplicitTypingWordLimit({}, { hasExplicitWordLimit: true }), true);
  assert.equal(hasExplicitTypingWordLimit({}, { hasExplicitWordLimit: false }), false);
  assert.equal(hasExplicitTypingWordLimit({}, { wordFrom: 1, wordTo: 300 }), true);

  assert.equal(computeTypingLookaheadBound(1000, 0, true), 1000);
  assert.equal(computeTypingLookaheadBound(1000, 200, false), 1000);
  assert.equal(computeTypingLookaheadBound(1000, 200, true), Math.min(1000, 200 + Math.max(25, Math.ceil(200 * 0.25))));
  assert.equal(computeTypingLookaheadBound(50, 48, true), 50);

  // Strict Audio Dictation report detection (Steno Pad only on Audio, NEVER on Typing/Skill Typing/Pitman/CBT)
  assert.equal(isStrictAudioDictationReport({ tabType: 'audio', examName: '80 WPM Audio Dictation' }), true);
  assert.equal(isStrictAudioDictationReport({ tabType: 'typingtest', examName: 'SSC Skill Typing Test' }), false);
  assert.equal(isStrictAudioDictationReport({ tabType: 'pitman', examName: 'Pitman Exercise 42' }), false);
  assert.equal(isStrictAudioDictationReport({ tabType: 'learningtyping', examName: 'Touch Typing Drill' }), false);
  assert.equal(isStrictAudioDictationReport({ tabType: 'cbttest', examName: 'SSC CBT Mock 1', isCbtExam: true }), false);
  assert.equal(isStrictAudioDictationReport({ examName: 'Live Skill Typing Exam' }), false);
  assert.equal(isStrictAudioDictationReport({ examName: 'Live Pitman Shorthand Test' }), false);
  assert.equal(isStrictAudioDictationReport({ examName: 'Live Audio Dictation Test' }), true);
});



