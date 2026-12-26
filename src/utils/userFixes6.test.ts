import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyHistoryRecordStream,
  classifyWeakOutlineCanonicalSource,
  detectConfirmedUserHistoryStreams,
  reconcileSourceWithUserHistory
} from './weakVaultClassifier.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Fix 1: Pitman shorthand plate image persists in history, hydrates in result screen, and embeds in PDF + inline Email', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(typingJs.includes('rpHandlePitmanPlateImgError'), 'Result screen must include fallback error handler for Pitman image on GitHub Pages');
  assert.ok(typingJs.includes('srvPitmanImg'), 'openTestComparison async detail hydration must restore Pitman plate image');
  assert.ok(typingJs.includes("apiCall('getDriveFileBase64'"), '_loadImageDataUrlForPdf must include GAS cloud-relay fallback for CORS-restricted images on GitHub Pages');
  assert.ok(codeGs.includes('pitmanImageUrl: (function()'), 'handleSaveTestHistory must persist pitmanImageUrl in ExtraMetaJson');
  assert.ok(codeGs.includes('if (parsedMeta.pitmanImageUrl)'), 'projectLightweightHistoryRow must expose pitmanImageUrl');
  assert.ok(codeGs.includes('function fetchPitmanImageBlobForEmail_('), 'handleSendScorecardPdf must fetch Pitman plate blob for inline email & PDF embedding');
  assert.ok(codeGs.includes('mailPayload.inlineImages = { pitmanPlate: pitmanInlineBlob }'), 'Email must embed Pitman image via CID inline attachment');
});

test('Fix 2: Large PDF viewer wires GAS HTTP Range transport into PDF.js for native two-finger pinch zoom & top Next/Prev switching', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(mediaJs.includes('function _createGasRangePdfTransport('), 'Must define GAS HTTP Range transport extending PDFDataRangeTransport');
  assert.ok(mediaJs.includes('tryMountGasRangePdf'), 'openPdfModal must mount GAS range transport on tooLargeForRelay / large PDFs');
  assert.ok(mediaJs.includes("mode: 'gas'"), 'No-worker retry must reconstruct GAS range transport cleanly');
  assert.ok(mediaJs.includes('nextDriveUrl = `${driveBase}#page=${targetPage}`'), 'Drive fallback iframe navigation must reload with target page fragment');
});

test('Fix 3: Scorecard PDF & email avoid clipping/overwriting Your Transcription and Master Passage headings', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');

  assert.ok(typingJs.includes('const findSafeCanvasCutHeight = (startY, idealH)'), 'HTML-to-PDF slicer must scan for clean whitespace rows before cutting pages');
  assert.ok(typingJs.includes('const headerBottomY = y + 5.6 + Math.max(0, titleLines.length - 1) * 4.2 + 2.2;') && typingJs.includes('y = headerBottomY + 4.8;'), 'drawAnnotatedPassage must compute explicit clearance below section heading before drawing first word pill');
});

test('Fix 4: CBT PDF download & email always include all questions, all options, choices, answers, and explanations', () => {
  const cbtJs = read('src/features/cbtArena.js');
  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(cbtJs.includes('explanation: q.explanation || q.shortcutTrick'), 'CBT submission must preserve question explanations and bilingual fields');
  assert.ok(typingJs.includes('compactCbtReviewForEmail'), 'dispatchActiveScorecardPdf must forward complete CBT question review rows to backend');
  assert.ok(codeGs.includes('Complete Question-by-Question Answer Key &amp; Explanations'), 'Backend fallback PDF builder must render complete CBT questions, options, and explanations');
  assert.ok(codeGs.includes('html.length > 500000'), 'Backend HTML sanitizer must allow complete multi-page CBT review HTML');
});

test('Fix 5 (Pure Logic): Weak Outlines never misclassify words into Audio when user has zero Audio tests', () => {
  // User A: Typing tests only (including "35 WPM" & "40 WPM" titles that previously falsely matched audio!)
  const typingOnlyHistory = [
    { ExamName: '35 WPM SSC Typing Passage 1', TabType: 'typingtest' },
    { ExamName: '40 WPM High Court Speed Test', ExamCategory: 'Typing Test' }
  ];
  const streamsA = detectConfirmedUserHistoryStreams(typingOnlyHistory);
  assert.equal(streamsA.hasAudio, false, 'Typing-only user with WPM titles must have hasAudio=false');
  assert.equal(streamsA.hasTyping, true, 'Typing-only user must have hasTyping=true');
  assert.equal(streamsA.hasPitman, false);

  // Even a legacy polluted "audio" entry in local/cloud storage must auto-heal to 'typing'
  assert.equal(
    classifyWeakOutlineCanonicalSource({ word: 'parliament', sourceType: 'audio', category: 'Audio Test · 35 WPM SSC Typing' }, { historyStreams: streamsA }),
    'typing',
    'Ghost audio entry for Typing-only user must heal to typing'
  );
  assert.equal(
    classifyWeakOutlineCanonicalSource({ word: 'committee', category: 'Unknown Exercise' }, { historyStreams: streamsA }),
    'typing',
    'Unknown entry for Typing-only user must classify as typing, never audio'
  );

  // User B: Pitman tests only (0 Audio, 0 Typing)
  const pitmanOnlyHistory = [
    { ExamName: '80 WPM Pitman Shorthand Drill 4', TabType: 'pitman' }
  ];
  const streamsB = detectConfirmedUserHistoryStreams(pitmanOnlyHistory);
  assert.equal(streamsB.hasAudio, false, 'Pitman-only user must have hasAudio=false');
  assert.equal(streamsB.hasPitman, true);
  assert.equal(streamsB.hasTyping, false);
  assert.equal(
    classifyWeakOutlineCanonicalSource({ word: 'necessary', sourceType: 'audio', category: '80 WPM Drill' }, { historyStreams: streamsB }),
    'pitman',
    'Ghost audio entry for Pitman-only user must heal to pitman'
  );

  // User C: Pitman + Typing (0 Audio)
  const pitmanAndTypingHistory = [
    { ExamName: 'Pitman Exercise 12', TabType: 'pitman' },
    { ExamName: '35 WPM English Typing', TabType: 'typingtest' }
  ];
  const streamsC = detectConfirmedUserHistoryStreams(pitmanAndTypingHistory);
  assert.equal(streamsC.hasAudio, false);
  assert.equal(streamsC.hasPitman, true);
  assert.equal(streamsC.hasTyping, true);
  assert.notEqual(
    reconcileSourceWithUserHistory('audio', streamsC, ''),
    'audio',
    'User with 0 Audio tests must never receive audio classification'
  );

  // User D: Audio-only student evaluated with a Typing Rule (must STILL heal typing -> audio!)
  const audioOnlyHistory = [
    { ExamName: 'Kailash Chandra Vol 1 Dictation', sourceType: 'audio' }
  ];
  const streamsD = detectConfirmedUserHistoryStreams(audioOnlyHistory);
  assert.equal(streamsD.hasAudio, true);
  assert.equal(streamsD.hasTyping, false);
  assert.equal(streamsD.hasPitman, false);
  assert.equal(
    classifyWeakOutlineCanonicalSource({ word: 'government', sourceType: 'typing', category: 'Typing Test · Kailash Chandra' }, { historyStreams: streamsD }),
    'audio',
    'Audio-only student evaluated with Typing rule must stay in audio'
  );

  // User E: Bare WPM history record without audio keywords classifies cleanly as typing
  assert.equal(classifyHistoryRecordStream({ ExamName: '35 WPM Practice Drill' }), 'typing');
  assert.equal(classifyHistoryRecordStream({ ExamName: '80 WPM Audio Dictation 5' }), 'audio');
  assert.equal(classifyHistoryRecordStream({ ExamName: 'Pitman Shorthand 100 WPM' }), 'pitman');
});

test('Fix 6: All Email, Telegram, WhatsApp, and Alert settings are consolidated under ONE unified tab with zero duplicates', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const commJs = read('src/features/communityAndAnalytics.js');
  const dashJs = read('src/features/dashboardAndProfile.js');

  assert.ok(adminHtml.includes('Alerts, Email &amp; Telegram'), 'Unified Alerts tab must be clearly labeled Alerts, Email & Telegram');

  const saStart = adminHtml.indexOf('id="admin-sub-scheduled-alerts"');
  const saEnd = adminHtml.indexOf('id="admin-sub-fees"', saStart);
  const saSlice = adminHtml.slice(saStart, saEnd);

  const unifiedChannelIds = [
    'admin-enterprise-webhook-panel',
    'suite-telegram-channel-link',
    'suite-telegram-bot-token',
    'suite-telegram-batch-select',
    'suite-whatsapp-common-link',
    'admin-mandatory-mobile-verify-chk',
    'suite-email-auto-send-toggle',
    'suite-telegram-auto-send-toggle'
  ];
  for (const id of unifiedChannelIds) {
    assert.ok(saSlice.includes(`id="${id}"`), `#${id} must reside inside unified #admin-sub-scheduled-alerts`);
    const totalMatches = adminHtml.match(new RegExp(`id="${id}"`, 'g')) || [];
    assert.equal(totalMatches.length, 1, `#${id} must exist exactly once in admin.html (found ${totalMatches.length})`);
  }

  // Enterprise Ops must no longer contain Telegram/WhatsApp subtab or duplicate panel
  const entStart = adminHtml.indexOf('id="admin-sub-enterprise-ops"');
  const entEnd = adminHtml.indexOf('<!-- DEDICATED ADMIN SUBTAB: RP BOOK STORE', entStart);
  const entRendered = adminHtml.slice(entStart, entEnd).replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!entRendered.includes('admin-enterprise-webhook-panel'), 'Enterprise Ops must not duplicate Telegram/WhatsApp panel');
  assert.ok(!entRendered.includes('data-sub="community"'), 'Enterprise Ops must not have duplicate Telegram & WhatsApp Invites subtab');

  // Users tab must not duplicate Bulk Verification Reminders button
  const usersStart = adminHtml.indexOf('id="admin-sub-users"');
  const usersEnd = adminHtml.indexOf('id="admin-sub-evaluation"', usersStart);
  assert.ok(!adminHtml.slice(usersStart, usersEnd).includes('sendBulkVerificationRemindersNow'), 'Users tab must not duplicate Bulk Verification Reminders button');

  // Stale reminder copy removed from Banner Card 4
  assert.ok(!adminHtml.includes('Live Reminder Center'), 'Banner Card 4 must not retain stale Live Reminder Center heading');

  // JS callers route to scheduled-alerts
  assert.ok(!commJs.includes("switchAdminInnerSubtab('enterprise', 'community')"), 'communityAndAnalytics must route Telegram/WhatsApp edits to unified scheduled-alerts tab');
  assert.ok(dashJs.includes("window.switchAdminTab('scheduled-alerts')"), 'dashboardAndProfile must redirect legacy enterprise/community calls to scheduled-alerts');
});

test('Fix 7 & 10: Website & material loading use persistent SWR cache, idle prefetching, and fast cached Apps Script queries', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const codeGs = read('backend/Code.gs');
  const css = read('src/styles/components.css');

  assert.ok(dashJs.includes("MAT_SWR_KEY_PREFIX = 'rp_portal_mat_swr_v1_'"), 'Must implement persistent per-type SWR cache in loadMaterials');
  assert.ok(dashJs.includes('export function prefetchCoreMaterialTabsIdle()'), 'Must prefetch core material tabs during browser idle time');
  assert.ok(codeGs.includes('var needsCbtQuestions = isTypeMatch(\'cbttest\', type)'), 'Backend handleGetMaterials must skip CBT_QUESTIONS sheet when loading non-CBT tabs');
  assert.ok(codeGs.includes('RP_MAT_RESP_V2_'), 'Backend handleGetMaterials must serve versioned CacheService snapshots');
  assert.ok(codeGs.includes('RP_MAT_CACHE_VER_'), 'Backend invalidateSheetCache must bump material cache version on writes');
  assert.ok(css.includes('content-visibility: auto;'), 'Material grids must use content-visibility: auto for smooth rendering');
});

test('Fix 8: Security hardening & backend Apps Script syntax validation', () => {
  const codeGs = read('backend/Code.gs');

  // Must parse cleanly as classic JS for Google Apps Script
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse with zero syntax errors');

  // External WhatsApp OTP webhook & dead stubs completely removed for free hosting; Pitman image fetch retains SSRF guard
  assert.ok(!codeGs.includes('getWhatsAppGatewayWebhookUrl'), 'Removed external WhatsApp OTP webhook helper must not remain');
  assert.ok(!codeGs.includes('sendFreeWhatsAppOtpMessage'), 'Dead sendFreeWhatsAppOtpMessage stub must be removed');
  assert.ok(!codeGs.includes('isStrictWhatsAppOtpRequiredOnSignup'), 'Dead isStrictWhatsAppOtpRequiredOnSignup helper must be removed');
  assert.ok(!codeGs.includes('waWebhookEnabled'), 'Dead waWebhookEnabled branches must be removed');
  assert.ok(codeGs.includes('if (normUrl && isSafeExternalFetchUrl(normUrl))'), 'Pitman image fetch for email/PDF must enforce SSRF URL validation');

  // Non-admin callers cannot supply arbitrary target email fallback in sendScorecardPdf
  assert.ok(
    codeGs.includes("if (!targetEmail && (resolvedUserRole === 'admin' || resolvedUserRole === 'superadmin'))"),
    'handleSendScorecardPdf must restrict client-supplied email fallback to admin/superadmin roles'
  );
});
