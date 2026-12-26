import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeNextSmoothProgressPct,
  createSmoothSubmissionProgressController,
  normalizeProgressPct,
} from './submissionProgress.ts';
import {
  arrayBufferToBase64,
  readFileAsDataUrlSafe,
  readFileAsTextSafe,
} from './fileReadHelpers.ts';

test('submissionProgress steps strictly 1% by 1% from 1 to 100 without skipping numbers', async () => {
  assert.equal(normalizeProgressPct(0), 1);
  assert.equal(normalizeProgressPct(140), 100);
  assert.equal(computeNextSmoothProgressPct(1, 50), 2);
  assert.equal(computeNextSmoothProgressPct(49, 50), 50);
  assert.equal(computeNextSmoothProgressPct(100, 100), 100);

  const visited: number[] = [];
  const ctrl = createSmoothSubmissionProgressController(
    ({ pct }) => {
      if (visited.length === 0 || visited[visited.length - 1] !== pct) {
        visited.push(pct);
      }
    },
    { stepMs: 4, fastFinishMs: 3, maxFinishWaitMs: 1800 }
  );

  ctrl.update('Starting...', 1, 'Locking script...');
  ctrl.update('Evaluating...', 42, 'Word alignment...');
  ctrl.update('Finalizing...', 88, 'Generating scorecard...');
  await ctrl.completeAndWait('Scorecard Ready!', 'Done', 15);

  assert.equal(visited[0], 1, 'Progress must start at 1%');
  assert.equal(visited[visited.length - 1], 100, 'Progress must reach 100%');
  assert.equal(visited.length, 100, `Expected every integer 1..100 without skips, got ${visited.length} steps`);
  for (let i = 0; i < 100; i++) {
    assert.equal(visited[i], i + 1, `Step index ${i} should equal ${i + 1}%`);
  }
});

test('Dashboard hides live test preview cards while preserving dedicated Live Tests tab', () => {
  const mediaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const dashHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/dashboard.html'), 'utf8');

  assert.ok(dashHtml.includes('id="dashboard-live-tests-strip"'), 'Dashboard template must contain hidden strip placeholder');
  assert.ok(dashHtml.includes('aria-hidden="true"'), 'Dashboard live tests placeholder must be aria-hidden');
  assert.ok(mediaSrc.includes("dashStripEl.style.display = 'none';"), 'renderLiveTestsEverywhere must keep #dashboard-live-tests-strip hidden');
  assert.ok(mediaSrc.includes("dashStripEl.innerHTML = '';"), 'renderLiveTestsEverywhere must not inject live test cards onto Dashboard');
  assert.ok(mediaSrc.includes('renderDedicatedLiveTestsTab()'), 'Dedicated livetests tab must still render live contests');
});

test('Post-login anti-freeze, Cloud Sync optimization, and 400 MB PDF fast-path contracts hold', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const weakVault = fs.readFileSync(path.resolve(process.cwd(), 'src/features/weakVaultAndPlanner.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const themeCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/theme-polish.css'), 'utf8');

  // 1. GAS & Server cache/timeout upgrades
  assert.ok(codeGs.includes('dashJson.length <= 670000'), 'GAS dashboard cache must cover up to 670 KB payloads');
  assert.ok(codeGs.includes('GAS_RANGE_CHUNK_BYTES = 10 * 1024 * 1024'), 'GAS Range chunk relay must use 10 MB chunks');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse as valid JavaScript');
  assert.ok(
    serverTs.includes("cacheInfo.action === 'getDashboardData'") && serverTs.includes("cacheInfo.action === 'getMaterials'"),
    'server.ts must allow 36s upstream timeout for getDashboardData and getMaterials'
  );

  // 2. Non-blocking post-login rendering & smart Cloud Sync retry
  assert.ok(apiCore.includes('_rpNormalizedDone'), 'normalizeMaterialRecord must memoize already normalized records');
  assert.ok(apiCore.includes('_isQuietRecoveryPass'), 'syncPortalDataInBackground must perform quiet recovery before showing retry banner');
  assert.ok(weakVault.includes('_weakVaultMemoCache'), 'getWeakOutlinesVault must memoize normalized entries in O(1)');
  const trendStart = weakVault.indexOf('function renderDashboardWeeklyErrorTrendSummary');
  const trendEnd = weakVault.indexOf('const filterByStream =', trendStart);
  const trendSection = weakVault.slice(trendStart, trendEnd);
  assert.ok(
    trendSection.includes('setTimeout(stepOwn, 40)') && trendSection.includes('setTimeout(stepFallback, 60)'),
    'Weekly error trend fallback diffing must run asynchronously across yielding slices'
  );

  // 3. Large PDF up to 400 MB browser-only watermarking & smooth submission wiring
  assert.ok(typingJs.includes('MAX_IN_PAGE_WATERMARK_PDF_BYTES = 400 * 1024 * 1024'), 'Browser-only PDF watermarking must support up to 400 MB');
  assert.ok(typingJs.includes('finishTestSubmissionProgressOverlay'), 'Steno/Typing submission must await strict 1..100 completion');
  assert.ok(cbtJs.includes('finishTestSubmissionProgressOverlay'), 'CBT exam submission must await strict 1..100 completion');
  assert.ok(themeCss.includes('@keyframes rpViewEnter') && themeCss.includes('prefers-reduced-motion'), 'theme-polish.css must include GPU animations and reduced-motion rules');
});

test('Resilient file reader helpers handle Blob/arrayBuffer/text fallback and reject empty files', async () => {
  const bytes = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
  assert.equal(arrayBufferToBase64(bytes.buffer), 'SGVsbG8=');

  const sampleBlob = new Blob(['CSV,Col2\nval1,val2'], { type: 'text/csv' });
  const textOut = await readFileAsTextSafe(sampleBlob);
  assert.equal(textOut, 'CSV,Col2\nval1,val2');

  const dataUrlOut = await readFileAsDataUrlSafe(new Blob([bytes], { type: 'text/plain' }));
  assert.equal(dataUrlOut, 'data:text/plain;base64,SGVsbG8=');

  const emptyBlob = new Blob([], { type: 'text/plain' });
  await assert.rejects(
    () => readFileAsTextSafe(emptyBlob),
    /empty \(0 bytes\)/i
  );
  await assert.rejects(
    () => readFileAsDataUrlSafe(null as unknown as Blob),
    /No file selected/i
  );
});

test('Live Test result matching, submission durability, Google Sheets parity, and UI contrast fixes hold', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const weakJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/weakVaultAndPlanner.js'), 'utf8');
  const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const themeCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/theme-polish.css'), 'utf8');

  // Point 11: Resilient file reading wired into all uploaders (not bare throwing FileReader)
  assert.ok(adminJs.includes('readFileAsTextSafe') && adminJs.includes('readFileAsDataUrlSafe'));
  assert.ok(cbtJs.includes('readFileAsTextSafe'));
  assert.ok(mediaJs.includes('readFileAsDataUrlSafe'));

  // Point 12: Live Test result reliability + CBT PassageTitle / __STAGE_ / TZ-safe rank matching
  assert.ok(apiCore.includes("action === 'saveTestHistory'") && apiCore.includes('retries = 2') && apiCore.includes('sendBeacon'));
  assert.ok(cbtJs.includes('_keepAliveOnNav: true') && typingJs.includes('_keepAliveOnNav: true'));
  assert.ok(serverTs.includes("cacheInfo.action === 'getAdminLiveTestRanks'"));
  assert.ok(codeGs.includes('function parseScheduledTimeMsServer_'));
  assert.ok(codeGs.includes('materialTitle: (matIdStr && materialsTitleById[matIdStr])'));
  assert.ok(codeGs.includes("rowLtIdLow.indexOf(liveTestIdLow + '__stage_') === 0") && codeGs.includes('passageTitleLow.indexOf(targetTitle) !== -1'));

  // Point 13 & 14: Google Sheets persistence parity + static-host guard + active sidebar contrast
  assert.ok(codeGs.includes("upsertSettingsScalarMap({ 'RP_LIVE_TEST_REMINDERS_V1':"));
  assert.ok(codeGs.includes("function _upsertUserPrefRowInSheet_") && codeGs.includes("'WEEKLY_ERROR_TREND'"));
  assert.ok(!weakJs.includes('/api/weekly-error-trend'));
  assert.ok(themeCss.includes('#menu-authenticated-tabs-list .nav-tab-btn.active') && !themeCss.includes('background: rgba(37, 99, 235, 0.14);'));
});

