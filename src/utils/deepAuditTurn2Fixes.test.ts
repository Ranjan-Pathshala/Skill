import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Narrow-phone feedback attachment text wraps and fullscreen modals remain edge-to-edge', () => {
  const feedbackHtml = read('src/templates/views/feedback.html');
  assert.ok(
    feedbackHtml.includes('id="fb-attachment-status-text"') &&
      feedbackHtml.includes('min-width: 0; white-space: normal; overflow-wrap: anywhere;'),
    'fb-attachment-status-text must wrap cleanly on narrow screens instead of clipping',
  );

  const dashHtml = read('src/templates/views/dashboard.html');
  assert.ok(
    dashHtml.includes('id="dash-exam-goal-select"') &&
      dashHtml.includes('min-width: 220px; max-width: 100%;'),
    'dash-exam-goal-select must clamp width to container max-width',
  );

  const adminHtml = read('src/templates/views/admin.html');
  assert.ok(
    adminHtml.includes('<div style="min-width: 220px; max-width: 100%;">'),
    'admin attendance header wrapper must clamp width to container max-width',
  );

  const polishCss = read('src/styles/theme-polish.css');
  for (const modalId of [
    '#active-test-modal',
    '#reader-modal',
    '#embedded-image-modal',
    '#reference-video-modal',
    '#transcribe-exam-select-modal',
    '#today-full-leaderboard-modal',
  ]) {
    assert.ok(
      polishCss.includes(`:not(${modalId})`),
      `theme-polish.css mobile width-clamp selectors must exclude ${modalId}`,
    );
  }
  const lateClampMatches = polishCss.match(/\.modal-backdrop:not\(#active-test-modal\):not\(#reader-modal\):not\(#embedded-image-modal\):not\(#reference-video-modal\):not\(#transcribe-exam-select-modal\):not\(#today-full-leaderboard-modal\) > \.modal-content/g) || [];
  assert.ok(lateClampMatches.length >= 4, `expected all 4 mobile modal clamp rules to exclude fullscreen modals, found ${lateClampMatches.length}`);
  assert.ok(
    !read('src/templates/views/auth.html').includes('placeholder="Enter Email ID or 10-Digit Mobile"'),
    'login-identifier placeholder should stay compact for 360px phones',
  );
});

test('NaN guards protect pace chart, exam duration, pyramid speed ladder, and audio playbackRate', () => {
  const hooksJs = read('src/features/registerHooks.js');
  assert.ok(
    hooksJs.includes('parseFloat(item.WPM || item.wpm || item.NetSpeed || item.netSpeed) || 40'),
    'registerHooks baseWpm must guard parseFloat with fallback outside the call',
  );

  const typingJs = read('src/features/typingAndEvaluation.js');
  assert.ok(
    typingJs.includes('parseFloat(portalState.testDurationMinutes || rules.timeLimit) || 5'),
    'adminDurationMins must guard parseFloat with fallback outside the call',
  );

  const weakJs = read('src/features/weakVaultAndPlanner.js');
  assert.ok(
    weakJs.includes('Number(st.stepIncrementWpm) || 10') &&
      weakJs.includes('Number(st.stepIntervalSec) || 60'),
    'pyramid speed ladder must guard numeric conversions outside Number()',
  );

  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(
    mediaJs.includes('endSec > startSec && audioSpeedWpm > 0'),
    'clip duration fallback must guard division by audioSpeedWpm',
  );
  assert.ok(
    mediaJs.includes('const _rawSyncBase = Number(window.detectedSourceAudioBaseWpm || 80);'),
    'setAudioSpeed must validate detectedSourceAudioBaseWpm before dividing',
  );
});

test('Base64 Drive decoders normalize URL-safe strings and chunked audio decode is guarded', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(
    mediaJs.includes(".replace(/\\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')"),
    '_decodeBase64ToUint8Array must normalize whitespace and URL-safe base64',
  );
  assert.ok(
    mediaJs.includes('u8 = _decodeBase64ToUint8Array(chunkRes.base64);') &&
      mediaJs.includes('catch (_b64Err)'),
    'chunked Drive audio decode must catch malformed base64 chunks cleanly',
  );

  const adminJs = read('src/features/adminPanel.js');
  const normCount = (adminJs.match(/\.replace\(\/\\s\+\/g, ''\)\.replace\(\/-/g) || []).length;
  assert.ok(normCount >= 2, 'adminPanel Drive JSON base64 decoders must normalize base64');
});

test('Frontend handlers verify server success before reporting success for outline requests, Telegram deletes, and maintenance updates', () => {
  const communityJs = read('src/features/communityAndAnalytics.js');
  assert.ok(
    communityJs.includes('if (!res || !res.success)') &&
      communityJs.includes("sentToServer: false, error: errMsg"),
    'submitOutlineRequest must show error state when server rejects or fails',
  );
  assert.ok(
    communityJs.includes('const prevChannels = Array.isArray(cur.batchChannels) ? cur.batchChannels.slice() : [];') &&
      communityJs.includes('cur.batchChannels = prevChannels;'),
    'deleteAdminBatchTelegramChannel must roll back local state when server delete fails',
  );

  const adminJs = read('src/features/adminPanel.js');
  assert.ok(
    adminJs.includes("Could not save maintenance settings to the server.") &&
      adminJs.includes("Could not reset maintenance settings on the server."),
    'maintenance save/reset handlers must surface server errors instead of showing false success',
  );
});

test('Deep audit round 3: Code.gs cache parse, server.ts Drive URL guard, poll/pad ID sync, NaN guards, and narrow inputs', () => {
  const codeGs = read('backend/Code.gs');
  assert.ok(
    codeGs.includes('try { parsedDashCached = JSON.parse(cachedDashRaw); } catch (_dcParseErr) { parsedDashCached = null; }'),
    'handleGetDashboardData must guard cached JSON.parse against corrupted cache chunks',
  );

  const serverTs = read('server.ts');
  assert.ok(
    serverTs.includes("try {\n    u = new URL(base);\n  } catch {\n    u = new URL('https://drive.usercontent.google.com/download');\n  }"),
    'server.ts Drive confirm form URL parsing must fall back safely on malformed action URLs',
  );

  const communityJs = read('src/features/communityAndAnalytics.js');
  assert.ok(
    communityJs.includes('if (!serverRes || serverRes.success === false)') &&
      communityJs.includes('const canonicalPollId = (serverRes.newMessage && serverRes.newMessage.id)'),
    'batch poll creation must reject server failures and use newMessage.id returned by Code.gs',
  );

  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(
    mediaJs.includes('(res.pad && (res.pad.PadID || res.pad.padId)) || res.padId || res.id'),
    'shorthand pad upload must adopt canonical server pad.PadID',
  );

  const suiteJs = read('src/utils/adminSuite2026.js');
  assert.ok(
    suiteJs.includes('minmax(min(100%, 240px), 1fr)') &&
      suiteJs.includes('(Number(t.netSpeed ?? t.NetSpeed ?? t.wpm ?? 0) || 0)'),
    'adminSuite2026 must clamp canned-reply grid tracks and guard Student 360 averages from NaN',
  );

  const feeJs = read('src/features/feesAndBilling.js');
  assert.ok(
    feeJs.includes('minmax(min(100%, 240px), 1fr)') &&
      feeJs.includes('minmax(min(100%, 260px), 1fr)'),
    'feesAndBilling grids must clamp minmax track widths to container width',
  );

  const learnHtml = read('src/templates/views/learningtyping.html');
  assert.ok(
    learnHtml.includes('flex: 1 1 180px; min-width: 0; max-width: 100%;') &&
      learnHtml.includes('width: 78px; min-width: 72px;'),
    'learning backspace select and custom limit input must wrap cleanly on narrow phones',
  );

  const adminHtml = read('src/templates/views/admin.html');
  assert.ok(
    adminHtml.includes('id="periodic-email-reserve-input"') &&
      adminHtml.includes('width: 76px; min-width: 72px;'),
    'periodic-email-reserve-input must be wide enough for 3-digit values and spinner controls',
  );
});
