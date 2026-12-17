import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeTopMistakeAndAccuracySummary } from './enterpriseHelpers.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Points 1 & 10: PDF and Canvas watermarks stay translucent without opaque boxes covering written text', () => {
  const wmTs = read('src/utils/pdfWatermark.ts');
  const typingJs = read('src/features/typingAndEvaluation.js');

  const drawFnIdx = wmTs.indexOf('export function drawCanvasTopWatermark(');
  assert.ok(drawFnIdx !== -1, 'drawCanvasTopWatermark must exist');
  const drawFnSlice = wmTs.slice(drawFnIdx, drawFnIdx + 1400);

  assert.ok(!drawFnSlice.includes('ctx.fillRect('), 'Canvas watermark must not draw an opaque fillRect over written text');
  assert.ok(!wmTs.includes('page.drawRectangle('), 'PDF-lib watermark must not draw an opaque white rectangle over page text');
  assert.ok(wmTs.includes('rgba(185, 28, 28, 0.32)'), 'Canvas top watermark must stay translucent (0.32)');
  assert.ok(wmTs.includes('opacity: 0.32'), 'PDF-lib top watermark must stay translucent (0.32)');
  assert.ok(wmTs.includes('0.14)') && wmTs.includes('opacity: 0.13'), 'Diagonal PDF watermark must remain subtle behind content');
  assert.ok(typingJs.includes('rgb(0.75, 0.12, 0.12)') && typingJs.includes('opacity: 0.32'), 'Plain-text fallback PDF watermark must use translucent red text');
});

test('Point 2: View Material & Typed (openTestComparison) shows immediate loader and yields a paint frame', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const idx = typingJs.indexOf('export function openTestComparison(');
  assert.ok(idx !== -1, 'openTestComparison must exist');
  const slice = typingJs.slice(idx, idx + 5000);

  assert.ok(slice.includes('showInstantPortalActionLoader'), 'openTestComparison must show instant loader immediately on click');
  assert.ok(slice.includes('_afterPaintYield'), 'openTestComparison must guard against infinite yield recursion');
  assert.ok(slice.includes('requestAnimationFrame'), 'openTestComparison must yield a frame so loading overlay paints before DP/DOM build');
  assert.ok(slice.includes('hideInstantPortalActionLoader'), 'openTestComparison must hide loader cleanly once modal renders');
});

test('Point 3: Highest mistake words counts strictly words where a lower mistake was skipped and avoids outside-PDF normal category fallback in email', () => {
  const singleMistakesOnly = computeTopMistakeAndAccuracySummary({
    matchingWords: 90,
    totalWordsMaterial: 100,
    wrongWordsCount: 6,
    wordsLeftCount: 2,
    extraWordsCount: 2,
    sectionWiseMistakeDetails: {
      wrongWords: [{ refWord: 'alpha' }, { refWord: 'beta' }, { refWord: 'alpha' }],
      omittedWords: [{ refWord: 'gamma' }],
      extraWords: [{ refWord: '(', userWord: 'delta' }]
    }
  });
  assert.equal(singleMistakesOnly.highestMistakeWordsCount, 0, 'Separate occurrences without skipped lower mistakes must yield 0 highest mistake words');
  assert.ok(singleMistakesOnly.highestMistakeCategoryLabel.includes('0 Words'), 'Label must show 0 Words when no word had a skipped lower mistake');
  assert.equal(singleMistakesOnly.topRepeatedMistakeWords, 'None');
  assert.ok(!singleMistakesOnly.highestMistakeCategoryLabel.includes('Spelling / Wrong'), 'Must never fall back to normal category label');

  const skippedLowerMistakes = computeTopMistakeAndAccuracySummary({
    matchingWords: 88,
    totalWordsMaterial: 100,
    sectionWiseMistakeDetails: {
      spellingErrors: [{ refWord: 'parliament' }, { refWord: 'unique' }],
      multiMistakeWords: [
        { refWord: 'constitution,', userWord: 'constituton', countedLabel: 'Spelling (-1)', skippedLabels: ['Cap (-0.5)', 'Punct (-0.5)'] },
        { refWord: 'parliament', userWord: 'parlament', countedLabel: 'Spelling (-1)', skippedLabels: ['Cap (-0.5)'] },
        { refWord: 'however', userWord: 'howver', countedLabel: 'Spelling (-1)', skippedLabels: ['Punct (-0.5)'] }
      ]
    }
  });
  assert.equal(skippedLowerMistakes.highestMistakeWordsCount, 3, 'Should count all distinct words in multiMistakeWords where a lower mistake was skipped');
  assert.ok(skippedLowerMistakes.highestMistakeCategoryLabel.includes('constitution (3x)'));
  assert.ok(skippedLowerMistakes.topRepeatedMistakeWords.includes('constitution (3x)'));
  assert.ok(skippedLowerMistakes.topRepeatedMistakeWords.includes('parliament (2x)'));
  assert.ok(skippedLowerMistakes.topRepeatedMistakeWords.includes('however (2x)'));
  assert.ok(!skippedLowerMistakes.topRepeatedMistakeWords.includes('unique'));

  const codeGs = read('backend/Code.gs');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly under strict ES5');
  assert.ok(codeGs.includes('Highest Mistake Words (Lower Skipped)'), 'Email/PDF scorecard must label the lower-skipped highest mistake metric cleanly');
  assert.ok(codeGs.includes('isNormalCatFallbackEmail'), 'Email body must strip legacy normal category strings outside PDF');
});

test('Points 4 & 9: CBT Exam Portal fixes 4-side clipping and guarantees fullscreen & responsive modes', () => {
  const polishCss = read('src/styles/theme-polish.css');
  const examsCss = read('src/styles/exams.css');
  const cbtHtml = read('src/templates/views/cbttest.html');
  const cbtJs = read('src/features/cbtArena.js');
  const commJs = read('src/features/communityAndAnalytics.js');

  assert.ok(
    polishCss.includes('body.cbt-exam-fullscreen-lock .app-view') &&
    polishCss.includes('animation: none !important') &&
    polishCss.includes('transform: none !important'),
    'Active CBT view must strip post-animation 3D transforms so fixed full-bleed stage is never clipped'
  );
  assert.ok(!cbtHtml.includes('id="cbt-active-interface" style="display: none; position: relative;"'), 'CBT active stage must not use inline position: relative that clips or overrides fixed inset');
  assert.ok(examsCss.includes('box-sizing: border-box') && examsCss.includes('rp-cbt-theme-ssc') && examsCss.includes('rp-cbt-theme-tcs'), 'CBT CSS must safely wrap and unclip both SSC and TCS themes');
  assert.ok(examsCss.includes('flex-wrap: wrap !important'), 'Mobile CBT action bars must wrap instead of clipping off edges');
  assert.ok(cbtJs.includes('_rpUserExitedCbtFullscreen = false') && cbtJs.includes("document.body.classList.add('cbt-exam-fullscreen-lock')"), 'CBT start must lock fullscreen immediately and reset user-exit guard');
  assert.ok(commJs.includes('_rpUserExitedCbtFullscreen'), 'Exiting fullscreen explicitly must update the CBT exit tracker cleanly');
  assert.ok(cbtJs.includes('getCbtOrderedSections(found)'), 'Sectional timers must align cleanly with trimmed section names');
  assert.ok(cbtJs.includes('launchCustomCbtMistakeMiniQuiz') && cbtJs.includes('requestExamNativeFullscreen(true)'), 'Reattempt mini-quiz must also engage native fullscreen');
});

test('Point 5: Daily Homework and Official Notice Board remove the extra Details button', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const fnStart = dashJs.indexOf('export function formatTextWithUrlButtons');
  assert.ok(fnStart !== -1, 'formatTextWithUrlButtons must exist');
  const fnSlice = dashJs.slice(fnStart, fnStart + 2500);
  assert.ok(fnSlice.includes('Open Official Link'), 'External links must preserve Open Official Link CTA');
  assert.ok(!fnSlice.includes('> Details') && !fnSlice.includes('fa-circle-info"></i> Details'), 'Extra Details button must not be rendered in Homework or Notice Board');
});

test('Point 6: Dashboard displays Total Number of Live Tests & Upcoming Live Tests while keeping contest strip hidden', () => {
  const dashHtml = read('src/templates/views/dashboard.html');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(dashHtml.includes('id="stat-total-live-tests"'), 'Dashboard must show Total Live Tests counter card');
  assert.ok(dashHtml.includes('id="stat-upcoming-live-tests"'), 'Dashboard must show Upcoming Live Tests counter card');
  assert.ok(/id="dashboard-live-tests-strip"[^>]*display:\s*none/i.test(dashHtml), 'Dashboard live test cards strip must remain hidden');
  assert.ok(dashJs.includes('stat-total-live-tests') && dashJs.includes('stat-upcoming-live-tests'), 'renderDashboardUI must sync Total & Upcoming Live Tests counts');
  assert.ok(mediaJs.includes('stat-total-live-tests') && mediaJs.includes('stat-upcoming-live-tests'), 'renderLiveTestsEverywhere must keep Total & Upcoming Live Tests counts synced');
});

test('Points 7 & 8: Admin Panel & Portal search debouncing, single-pass rendering, and cached metadata are wired', () => {
  const apiJs = read('src/features/apiAndCore.js');
  const adminJs = read('src/features/adminPanel.js');
  const adminHtml = read('src/templates/views/admin.html');
  const testHtml = read('src/templates/views/test.html');

  assert.ok(apiJs.includes('export function debouncePortalAction') && apiJs.includes('window.debounceAdminAction = debouncePortalAction'), 'Global debounce helpers must exist');
  assert.ok(adminHtml.includes("debounceAdminAction('materialsSearch'"), 'Admin materials search must be debounced');
  assert.ok(adminHtml.includes("debounceAdminAction('usersSearch'"), 'Admin users search must be debounced');
  assert.ok(adminHtml.includes("debounceAdminAction('logsSearch'"), 'Admin logs search must be debounced');
  assert.ok(testHtml.includes("debouncePortalAction('historySearch'"), 'Test history search must be debounced');

  assert.ok(adminJs.includes('function getParsedMaterialExtraMeta'), 'Admin material metadata parser must cache ExtraMetaJson');
  assert.ok(adminJs.includes('histStatsByUserId') && adminJs.includes('dayBucketMap'), 'Analytics dashboard must use O(1) indexed maps');
  assert.ok(adminJs.includes('userBatchesCache') && adminJs.includes('kpiSig'), 'User manager must compute KPIs in a single pass');
  assert.ok(adminJs.includes('dataset.rpDdSig'), 'Batch select dropdown builder must memoize option rebuilds');
});

test('Follow-up Part 1: Dedicated Highest Mistake Words (Lower Mistake Skipped) section appears in View Material & Typed, Downloaded PDFs, and Email', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const codeGs = read('backend/Code.gs');

  const summary = computeTopMistakeAndAccuracySummary({
    matchingWords: 80,
    totalWordsMaterial: 100,
    sectionWiseMistakeDetails: {
      spellingErrors: [{ refWord: 'parliament' }, { refWord: 'unique' }],
      capitalErrors: [{ refWord: 'singleCap' }],
      multiMistakeWords: [
        { refWord: 'parliament', userWord: 'parlament', countedLabel: 'Spelling (-1)', skippedLabels: ['Cap (-0.5)'] },
        { refWord: 'statute,', userWord: 'statut', countedLabel: 'Spelling (-1)', skippedLabels: ['Punct (-0.5)'] }
      ]
    }
  });
  assert.equal(summary.highestMistakeWordsCount, 2, 'Should count words from multiMistakeWords with non-empty skippedLabels');
  assert.deepEqual(
    summary.repeatedMistakeWordsList.map((e) => ({ word: e.word, count: e.count })),
    [
      { word: 'parliament', count: 2 },
      { word: 'statute', count: 2 },
    ]
  );
  assert.ok(summary.repeatedMistakeWordsList[0].categories.includes('Spelling (-1)'));
  assert.ok(summary.repeatedMistakeWordsList[0].categories.includes('Skipped: Cap (-0.5)'));

  assert.ok(typingJs.includes('id="highest-mistake-words-section-card"'), 'View Material & Typed must render dedicated Highest Mistake Words section');
  assert.ok(typingJs.includes('3. Highest Mistake Words (Lower Mistake Skipped)'), 'HTML & Vector PDF scorecards must include dedicated section 3 for Highest Mistake Words');
  assert.ok(typingJs.includes('Highest Mistake Words (Lower Mistake Skipped)'), 'PDF scorecards must include dedicated Highest Mistake Words section');
  assert.ok(typingJs.includes('repeatedMistakeWordsList: emailTopStats.repeatedMistakeWordsList'), 'Email scorecard dispatch must pass repeatedMistakeWordsList');
  assert.ok(!typingJs.includes('Detected Mistake Types'), 'Scorecard UI/HTML PDF must show count only without listing individual mistake words');
  assert.ok(!typingJs.includes('repeatedMistakeWordsList.map('), 'View Material & Typed and HTML PDF must not render a word list grid/table');

  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly under strict ES5');
  assert.ok(codeGs.includes('Highest Mistake Words (Lower Skipped)'), 'Email HTML/plain text must render dedicated Highest Mistake Words section');
  assert.ok(codeGs.includes('highestMistakeSectionPdfHtml'), 'Server-side PDF builder must render dedicated Highest Mistake Words section');
  assert.ok(!codeGs.includes('Detected Mistake Types') && !codeGs.includes('emailRepRows'), 'Server PDF and Email must show count only without listing individual repeated words');
});

test('Follow-up Part 2: Dedicated Dashboard Live Tests section displays Total & Upcoming counts without duplicate IDs', () => {
  const dashHtml = read('src/templates/views/dashboard.html');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(dashHtml.includes('id="dashboard-live-tests-overview-section"'), 'Dashboard must include dedicated Live Tests overview section');
  assert.ok(/id="dashboard-live-tests-overview-section"[^>]*display:\s*flex/i.test(dashHtml), 'Dashboard Live Tests overview section must use compact horizontal bar layout');
  const totalMatches = dashHtml.match(/id="stat-total-live-tests"/g) || [];
  const upcomingMatches = dashHtml.match(/id="stat-upcoming-live-tests"/g) || [];
  const liveNowMatches = dashHtml.match(/id="stat-live-now-tests"/g) || [];
  assert.equal(totalMatches.length, 1, 'stat-total-live-tests must appear exactly once in dashboard.html');
  assert.equal(upcomingMatches.length, 1, 'stat-upcoming-live-tests must appear exactly once in dashboard.html');
  assert.equal(liveNowMatches.length, 1, 'stat-live-now-tests must appear exactly once in dashboard.html');
  assert.ok(/id="dashboard-live-tests-strip"[^>]*display:\s*none/i.test(dashHtml), 'Dashboard live test contest strip must remain hidden');
  assert.ok(dashJs.includes('stat-live-now-tests') && mediaJs.includes('stat-live-now-tests'), 'Dashboard and Live Tests ticker must keep stat-live-now-tests synced');
});

test('Follow-up Part 3: Deep bug fixes preserve live AudioUrl, normalize CBT review aliases, guard NaN, and block batch-locked reminder leaks', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const codeGs = read('backend/Code.gs');

  const submitFnStart = typingJs.indexOf('export async function submitStenoTest(');
  const submitAudioIdx = typingJs.indexOf('rawAudioSrcForPayload', submitFnStart);
  const clearPendingIdx = typingJs.indexOf('portalState.pendingAudioDictationItem = null', submitFnStart);
  assert.ok(submitFnStart !== -1 && submitAudioIdx !== -1 && clearPendingIdx !== -1 && submitAudioIdx < clearPendingIdx, 'submitStenoTest must capture AudioUrl before clearing pendingAudioDictationItem');
  assert.ok(typingJs.includes('historyItem.AudioUrl || historyItem.audioUrl'), 'openTestComparison must fall back to saved AudioUrl on historyItem');
  assert.ok(typingJs.includes('const getCbtUserChoice = (q)') && typingJs.includes('const getCbtCorrectAns = (q)'), 'CBT scorecard review must normalize userAns/userChoice and correctIdx/correctIndex/correctAnswer');
  assert.ok(codeGs.includes('!isNaN(Number(r.UserChoice))'), 'Code.gs readCbtReviewLogForHistoryId_ must guard against NaN UserChoice cells');
  assert.ok(mediaJs.includes("const sourcePool = Array.isArray(preFilteredList) ? preFilteredList : getScheduledLiveTestsList();") && mediaJs.includes("return targets.some(t => t === 'all' || myBatchSet.has(t));"), 'checkAndRenderLiveTestAutoReminders must filter batch-locked and comma-separated multi-batch tests even with preFilteredList');
});

test('Follow-up Part 4: Single-word multiMistakeWords counting & GitHub Pages + Google Apps Script deployment readiness', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const viteCfg = read('vite.config.ts');
  const deployYml = read('.github/workflows/deploy-pages.yml');
  const manifest = read('public/manifest.json');
  const configTs = read('src/core/config.ts');

  const multiInOneWord = computeTopMistakeAndAccuracySummary({
    matchingWords: 90,
    totalWordsMaterial: 100,
    sectionWiseMistakeDetails: {
      wrongWords: [{ refWord: 'Government,' }],
      multiMistakeWords: [{ refWord: 'Government,', userWord: 'goverment', skippedLabels: ['Punct Left (-0.5)'] }]
    }
  });
  assert.equal(multiInOneWord.highestMistakeWordsCount, 1, 'One word with 2+ mistakes in multiMistakeWords must count as 1 highest mistake word');

  assert.ok(!typingJs.includes('https://drive.google.com/thumbnail?id='), 'Pitman image error handler must not call drive.google.com/thumbnail');
  assert.ok(viteCfg.includes("base: './'"), 'Vite config must use relative ./ base for GitHub Pages project subpaths');
  assert.ok(deployYml.includes('actions/deploy-pages@v4') && deployYml.includes('VITE_APPS_SCRIPT_URL'), 'GitHub Pages workflow must build with VITE_APPS_SCRIPT_URL and deploy dist');
  assert.ok(manifest.includes('"start_url": "./"') && manifest.includes('"scope": "./"'), 'PWA manifest must use relative paths for GitHub Pages');
  assert.ok(configTs.includes("host.endsWith('.github.io')") && configTs.includes('DEFAULT_APPS_SCRIPT_URL'), 'Runtime config must detect .github.io and route directly to Apps Script');
});

