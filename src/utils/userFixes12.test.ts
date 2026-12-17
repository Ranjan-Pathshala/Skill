import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Help Desk labels use consistent Font Awesome vector icons while native select options restore helpful emojis', () => {
  const feedbackHtml = read('src/templates/views/feedback.html');
  assert.ok(
    feedbackHtml.includes('<label for="fb-category"') && feedbackHtml.includes('fa-layer-group'),
    'Category label must include consistent Font Awesome vector icon'
  );
  assert.ok(
    feedbackHtml.includes('<label for="fb-priority"') && feedbackHtml.includes('fa-flag'),
    'Priority label must include consistent Font Awesome vector icon'
  );
});

test('Bug fixes: Chart.js retry targets user-analytics-chart, PNG compression guards ctx & fills white, Admin drawer shows attachments', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const adminJs = read('src/features/adminPanel.js');

  assert.ok(
    dashJs.includes("ensureChartJs().then((ok) => {\n          if (ok && document.getElementById('user-analytics-chart'))") &&
    !dashJs.includes('user-performance-chart'),
    'renderUserPerformanceChart retry must check user-analytics-chart instead of nonexistent user-performance-chart'
  );
  assert.ok(
    dashJs.includes("ctx.fillStyle = '#ffffff';") && dashJs.includes('ctx.fillRect(0, 0, w, h);') && dashJs.includes('if (!ctx)'),
    '_compressFeedbackAttachmentImage must guard 2D context and paint white background before JPEG export'
  );
  assert.ok(
    adminJs.includes('rawAttach') && adminJs.includes('safeAttach') && adminJs.includes('rpSanitizeUrl'),
    'promptAdminReply must render sanitized ticket attachment links in the admin reply drawer'
  );
});

test('Leak & performance fixes: DOM observer disconnects cleanly, logout clears timers/caches/audio, and idle live-test loop bails fast', () => {
  const commJs = read('src/features/communityAndAnalytics.js');
  const apiJs = read('src/features/apiAndCore.js');
  const authJs = read('src/features/authAndNavigation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const adminJs = read('src/features/adminPanel.js');

  assert.ok(
    commJs.includes("const EXAM_INPUT_IDS = ['test-user-input', 'learning-user-input'];"),
    'EXAM_INPUT_IDS must only wait for real inputs so document.body MutationObserver disconnects cleanly'
  );
  assert.ok(
    apiJs.includes('window.stopAllPortalAudioAndMediaPlayback()') &&
    apiJs.includes('window.stopAdminProctoringAutoPoll()') &&
    apiJs.includes('window.clearHelpFeedbackClientCaches()'),
    'Logout cleanup must stop portal audio/media, proctoring auto-poll, and help/feedback caches'
  );
  assert.ok(
    authJs.includes("previousTab === 'admin' && nextTab !== 'admin' && typeof window.stopAdminProctoringAutoPoll === 'function'"),
    'Navigating away from Admin tab must stop proctoring auto-poll'
  );
  assert.ok(
    adminJs.includes('export function stopAdminProctoringAutoPoll()'),
    'adminPanel.js must export stopAdminProctoringAutoPoll'
  );
  assert.ok(
    mediaJs.includes("if (rawList.length === 0 && !window._rpLiveTestSecondTicker && portalState.activeTab !== 'livetests')"),
    'renderLiveTestsEverywhere must bail fast when no live tests exist'
  );
  assert.ok(
    mediaJs.includes('portalState.examHallAudioCtx.suspend()'),
    'stopExamHallSynth must suspend WebAudio context to free background audio thread'
  );
});
