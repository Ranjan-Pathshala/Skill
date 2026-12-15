import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Item 1: Pitman test image is saved, displayed in result view, and embedded in PDF & Email scorecards', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(typingJs.includes('portalState.currentPitmanImageUrl = photoTarget'), 'startPitmanTest must store active Pitman plate URL');
  assert.ok(typingJs.includes('payload.pitmanImageUrl = rawPitmanUrl'), 'submitTest must persist pitmanImageUrl on Pitman submissions');
  assert.ok(typingJs.includes('id="pitman-result-plate-card"') && typingJs.includes('id="pitman-result-plate-img"'), 'openTestComparison must render Pitman Shorthand Plate card in result view');
  assert.ok(typingJs.includes('_loadImageDataUrlForPdf'), 'PDF scorecard generator must load Pitman plate image for vector/HTML/PDFLib export');
  assert.ok(typingJs.includes("pitmanImageUrl: d.pitmanImageUrl || ''"), 'dispatchActiveScorecardPdf must forward pitmanImageUrl to backend email sender');
  assert.ok(codeGs.includes('safePitImg') && codeGs.includes('d.pitmanImageUrl'), 'backend/Code.gs must render Pitman plate image in email cover & fallback PDF');
});

test('Item 2: Large PDF viewer supports two-finger/trackpad pinch zoom and top Next/Prev page switching in fallback mode', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(mediaJs.includes('export let customPdfFallbackUnbounded = false;'), 'Must track unbounded fallback mode for large PDFs');
  assert.ok(mediaJs.includes('function _navigateFallbackPdfIframe(pageNum)'), 'Must cleanly navigate fallback PDF iframes across pages');
  assert.ok(mediaJs.includes("container.style.touchAction = 'pan-x pan-y';"), 'PDF scroll container must set touch-action so two-finger pinch is not hijacked');
  assert.ok(mediaJs.includes('getActiveZoomTarget'), 'Pinch gesture handler must scale both canvas wrapper and large-PDF fallback frame');
  assert.ok(mediaJs.includes("container.addEventListener('gesturestart'"), 'Must support iOS Safari two-finger gesture events');
  assert.ok(mediaJs.includes("container.addEventListener('wheel'"), 'Must support trackpad Ctrl+wheel two-finger pinch zoom');
  assert.ok(mediaJs.includes('isUnboundedFallback'), 'updateCustomPdfIndicatorOnly / jumpToCustomPdfPage / changeCustomPdfPage must keep Next/Prev active for large fallback PDFs');
});

test('Item 3: Reference video jump toolbar is hidden by default until user clicks Jump', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(
    mediaJs.includes('<div id="ref-video-jump-toolbar" style="display: none;'),
    '#ref-video-jump-toolbar must start hidden (display: none)'
  );
  assert.ok(
    mediaJs.includes("btn.setAttribute('aria-expanded', isHidden ? 'true' : 'false')"),
    'toggleRefVideoJumpToolbar must toggle toolbar visibility, button text, and aria-expanded'
  );
});

test('Item 4: Scorecard email cover and PDF layout avoid cutoff, overlap, and repeated speed/rule sections', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  // Email cover uses responsive 2x2 table-layout:fixed KPI grid without negative horizontal margins
  assert.ok(!codeGs.includes('margin:0 -6px 14px;'), 'Email cover must not use negative horizontal margins that clip on mobile/desktop');
  assert.ok(codeGs.includes('table-layout:fixed;') && codeGs.includes('kpiGridHtml'), 'Email cover must use table-layout:fixed responsive KPI layout');

  // PDF scorecard removes duplicated Executive Summary & overflowing ribbon
  assert.ok(!typingJs.includes('Official Evaluated Answer Sheet &amp; Executive Summary'), 'HTML scorecard must not repeat Executive Summary header');
  assert.ok(!typingJs.includes('Evaluated &amp; Verified by RP Skill Engine'), 'PDF must not render clipped top-right ribbon');
});

test('Item 5: In-website PDF viewer shows only website overlay watermark while download watermarking remains active', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  const bookJs = read('src/features/bookStore.js');

  assert.ok(!mediaJs.includes('ctx.rotate(-0.55)'), 'renderCustomPdfPage must not bake rotated diagonal watermark onto canvas');
  assert.ok(!mediaJs.includes('ctx.fillText(wmLabel, viewport.width / 2, 18)'), 'renderCustomPdfPage must not bake red header watermark onto canvas');
  assert.ok(mediaJs.includes('applyWatermarkToPdfBytes'), 'Download pipeline must keep per-page PDF watermarking intact');
  assert.ok(bookJs.includes('stampTopWatermarkOnPdfBytes'), 'Book/material downloads remain watermarked');
});

test('Item 6: CBT PDF download & email export include all questions, all options, student/correct answers, and explanations', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');

  assert.ok(typingJs.includes('function _normalizeCbtReviewRowsForPdf(d)'), 'Must normalize both reviewItems and cbtReviewRows for CBT PDF export');
  assert.ok(typingJs.includes('if (d.isCbt || d.isCbtExam)'), 'Vector jsPDF exporter must detect both isCbt and isCbtExam flags');
  assert.ok(!typingJs.includes('cbtRows.slice(0, 60)'), 'Vector CBT PDF must not truncate at 60 questions');
  assert.ok(typingJs.includes('Explanation:'), 'CBT PDF export must include full question explanations');
  assert.ok(typingJs.includes('Your Choice:') && typingJs.includes('Correct Answer:'), 'CBT PDF must clearly show student choice and correct answer alongside options');
});

test('Item 7: Audio tests evaluated with a Typing rule stay in Audio Weak Outlines and auto-heal misclassified Typing entries', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const weakJs = read('src/features/weakVaultAndPlanner.js');

  assert.ok(typingJs.includes('isOriginAudio') && typingJs.includes('pendingAudioDictationItem'), 'submitTest must prioritize audio origin over typing rule tabType');
  assert.ok(weakJs.includes('function _matchMaterialTypeForWeakTitle('), 'Weak vault must cross-reference material type when classifying entries');
  assert.ok(weakJs.includes('function _userHasOnlyNonTypingHistory('), 'Weak vault must auto-heal legacy misclassified typing entries for audio-only students');
});

test('Item 8: Extra Hide button in Step 1 Show Words panel is removed along with unused forceState parameter', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(!mediaJs.includes('toggleExerciseHardWordsPanel(false)'), 'Extra Hide button calling toggleExerciseHardWordsPanel(false) must be removed');
  assert.ok(mediaJs.includes('export function toggleExerciseHardWordsPanel()'), 'toggleExerciseHardWordsPanel must no longer keep unused forceState dead code');
});

test('Items 9 & 10: Admin Scheduled Alerts subtab consolidates all alert schedulers with zero duplicate IDs or Enterprise Ops Email Auto-Alert clutter', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const adminJs = read('src/features/adminPanel.js');
  const commJs = read('src/features/communityAndAnalytics.js');
  const modalsHtml = read('src/templates/modals/core-modals.html');

  // New subtab button & container exist
  assert.ok(adminHtml.includes('data-admin-subtab="scheduled-alerts"'), 'Admin subtab bar must include Scheduled Alerts button');
  assert.ok(adminHtml.includes('id="admin-sub-scheduled-alerts"'), 'Admin view must contain #admin-sub-scheduled-alerts panel');
  assert.ok(adminJs.includes("'scheduled-alerts'"), 'adminPanel.js must wire scheduled-alerts into RBAC & tab switcher');
  assert.ok(modalsHtml.includes('value="scheduled-alerts"'), 'Superadmin permissions modal must include scheduled-alerts checkbox');

  // Verify every consolidated alert control ID appears EXACTLY ONCE in admin.html
  const singleIds = [
    'suite-email-auto-send-toggle',
    'suite-telegram-auto-send-toggle',
    'admin-daily-report-tg-chk',
    'admin-daily-report-email-chk',
    'admin-auto-weekly-report-all-chk',
    'admin-auto-weekly-report-tg-chk',
    'admin-live-rank-tg-chk',
    'admin-live-rank-email-chk',
    'auto-status-liveTestReminders',
    'admin-livetest-student-email-toggle'
  ];
  for (const id of singleIds) {
    const matches = adminHtml.match(new RegExp(`id="${id}"`, 'g')) || [];
    assert.equal(matches.length, 1, `DOM ID #${id} must exist exactly once (found ${matches.length})`);
  }

  // Enterprise Ops panel must NOT contain suite-email-auto-send-toggle
  const entStart = adminHtml.indexOf('id="admin-sub-enterprise-ops"');
  const entEnd = adminHtml.indexOf('<!-- DEDICATED ADMIN SUBTAB: RP BOOK STORE', entStart);
  assert.ok(entStart > -1 && entEnd > entStart, 'Must locate Enterprise Ops panel cleanly');
  const entSlice = adminHtml.slice(entStart, entEnd);
  const entRendered = entSlice.replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!entRendered.includes('suite-email-auto-send-toggle'), 'Enterprise Ops must not repeat Email Auto-Alert toggles');
  assert.ok(!entRendered.includes('Email Auto-Alert'), 'Enterprise Ops must not display repeated Email Auto-Alert copy');

  // Scheduled Alerts panel contains all consolidated schedulers
  const saStart = adminHtml.indexOf('id="admin-sub-scheduled-alerts"');
  const saEnd = adminHtml.indexOf('id="admin-sub-fees"', saStart);
  assert.ok(saStart > -1 && saEnd > saStart, 'Must locate Scheduled Alerts panel cleanly');
  const saSlice = adminHtml.slice(saStart, saEnd);
  for (const id of singleIds) {
    assert.ok(saSlice.includes(`id="${id}"`), `#admin-sub-scheduled-alerts must contain #${id}`);
  }

  // communityAndAnalytics preserves emailAutoSendEnabled on server summary merge
  assert.ok(commJs.includes('emailAutoSendEnabled: srv.emailAutoSendEnabled !== undefined'), 'renderSavedTelegramConfigSummary must preserve emailAutoSendEnabled');
});
