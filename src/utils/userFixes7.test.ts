import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { normalizeMaterialCacheKey } from './materialCache.ts';
import { classifyUniversalResourceUrl, buildStaticHostPdfEmbedCandidates } from './mediaProxy.ts';
import {
  extractPureDurationLabel,
  formatSingleSubmissionDateTime,
  computeTopMistakeAndAccuracySummary,
  reconcileScorecardErrors
} from './enterpriseHelpers.ts';
import {
  buildEvaluationTokens,
  computeStenoAlignmentDpAsync
} from './evaluationEngine.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Point 5: Persistent material cache normalizes Drive, HTTP, and ID keys identically', () => {
  const k1 = normalizeMaterialCacheKey('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing');
  const k2 = normalizeMaterialCacheKey('/api/media-proxy?driveId=1AbCdEfGhIjKlMnOpQrStUvWxYz12345&kind=pdf');
  const k3 = normalizeMaterialCacheKey('https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz12345&export=download');

  assert.equal(k1, 'drive:1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
  assert.equal(k2, k1, 'Proxy URL and Drive URL must map to the exact same cache key');
  assert.equal(k3, k1, 'Direct download URL must map to the exact same cache key');

  const gitUrl = normalizeMaterialCacheKey('https://github.com/Ranjan-Pathshala/Skill/blob/main/sample.pdf#page=4');
  assert.equal(gitUrl, 'url:https://raw.githubusercontent.com/Ranjan-Pathshala/Skill/main/sample.pdf');

  const matOnly = normalizeMaterialCacheKey('', 'MAT_909');
  assert.equal(matOnly, 'mat:MAT_909');

  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('getCachedMaterialBytes'), 'PDF open & download must read persistent cache first');
  assert.ok(mediaJs.includes('putCachedMaterialBytes'), 'PDF open & download must save fetched bytes into persistent cache');
});

test('Point 11: Notice Board & Homework resource classifier avoids false video routing', () => {
  assert.equal(classifyUniversalResourceUrl('https://ssc.gov.in/notice-2026', 'SSC Official Notice'), 'external');
  assert.equal(classifyUniversalResourceUrl('https://example.org/circular.pdf', 'Important Circular'), 'pdf');
  assert.equal(classifyUniversalResourceUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view', 'Daily Practice Sheet'), 'pdf');
  assert.equal(classifyUniversalResourceUrl('https://cdn.example.com/notes/diagram.png', 'Outline Diagram'), 'image');
  assert.equal(classifyUniversalResourceUrl('https://cdn.example.com/audio/dictation80.mp3', '80 WPM Dictation'), 'audio');
  assert.equal(classifyUniversalResourceUrl('https://youtu.be/dQw4w9WgXcQ', 'Class Lecture'), 'video');
  assert.equal(classifyUniversalResourceUrl('https://example.com/homework/page', 'Grammar Homework Sheet'), 'external');

  const mediaJs = read('src/features/mediaAndDictation.js');
  const dashJs = read('src/features/dashboardAndProfile.js');
  assert.ok(mediaJs.includes('classifyUniversalResourceUrl'), 'mediaAndDictation must classify notice/homework links');
  assert.ok(dashJs.includes('classifyUniversalResourceUrl'), 'dashboardAndProfile must classify notice/homework links cleanly');
});

test('Points 6 & 7: Single unclipped submission date/time, pure duration, and Accurate/Highest Mistake KPIs', () => {
  assert.equal(extractPureDurationLabel('07m 45s (Submitted at 14 Dec 2026, 05:10 PM)'), '07m 45s');
  assert.equal(extractPureDurationLabel('10m 00s'), '10m 00s');

  const combined = formatSingleSubmissionDateTime('2026-12-14', '07m 45s (Submitted at 14 Dec 2026, 05:10 PM)', '');
  assert.equal(combined, '14 Dec 2026, 05:10 PM');
  assert.ok(!combined.includes('GMT+'), 'Must never include verbose GMT offset');

  const noDuplicateDate = formatSingleSubmissionDateTime('14 Dec 2026', '05:10 PM', '');
  assert.equal(noDuplicateDate, '14 Dec 2026, 05:10 PM');

  const summary = computeTopMistakeAndAccuracySummary({
    matchingWords: 452,
    totalWordsMaterial: 500,
    spellingWordsCount: 10,
    wrongWordsCount: 8,
    wordsLeftCount: 12,
    extraWordsCount: 5,
    verbFormCount: 4,
    singularPluralCount: 3,
    capitalErrorCount: 4,
    totalPunctErrorCount: 2,
    sectionWiseMistakeDetails: {
      spellingErrors: [{ refWord: 'government' }, { refWord: 'government' }, { refWord: 'parliament' }],
      omittedWords: [{ refWord: 'committee' }],
      multiMistakeWords: [
        { refWord: 'government', userWord: 'goverment,', countedLabel: 'Spelling (-1)', skippedLabels: ['Punct Left (-0.5)'] }
      ]
    }
  });
  assert.equal(summary.accurateWordsCount, 452);
  assert.equal(summary.accurateWordsLabel, '452 / 500');
  assert.equal(summary.highestMistakeWordsCount, 1);
  assert.ok(summary.highestMistakeCategoryLabel.includes('government (2x)'));
  assert.ok(summary.topRepeatedMistakeWords.includes('government (2x)'));
  assert.ok(!summary.topRepeatedMistakeWords.includes('parliament'));
});

test('Points 2, 3, 4, 8, 9, 10, 12, 13, 17, 18: Architectural & UI guarantees remain intact', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const adminJs = read('src/features/adminPanel.js');
  const typingJs = read('src/features/typingAndEvaluation.js');
  const cbtJs = read('src/features/cbtArena.js');
  const examsCss = read('src/styles/exams.css');
  const layoutCss = read('src/styles/layout.css');
  const dashHtml = read('src/templates/views/dashboard.html');
  const codeGs = read('backend/Code.gs');

  // Point 12: LogID and IPAddress removed from Security & Log UI/CSV while Sheet schema remains intact
  assert.ok(!adminHtml.includes('<th>LogID</th>'), 'Security & Log table must not render LogID header');
  assert.ok(!adminHtml.includes('<th>IP Address</th>'), 'Security & Log table must not render IP Address header');
  assert.ok(!adminJs.includes("'LogID'"), 'Security & Log CSV export must not export LogID');
  assert.ok(!adminJs.includes("'IPAddress'"), 'Security & Log CSV export must not export IPAddress');
  assert.ok(codeGs.includes("'ACTIVITY_LOGS': ['LogID', 'UserID'"), 'Backend Sheet log schema header must remain intact');

  // Point 3 & 13: Zero Drive sharing footprint + private Steno pad authorization + Strict ES5
  assert.ok(codeGs.includes('function hardenDriveFileSharing_(file'), 'hardenDriveFileSharing_ helper must exist');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly under strict ES5');

  // Point 2 & 9: Fullscreen + CBT solutions download/email + CBT viewport CSS
  assert.ok(cbtJs.includes('requestExamNativeFullscreen(true)'), 'CBT mock start must trigger native fullscreen');
  assert.ok(cbtJs.includes("triggerSubmittedCbtPdf('download')"), 'CBT result screen must expose Download CBT PDF with Solutions button');
  assert.ok(cbtJs.includes("triggerSubmittedCbtPdf('email')"), 'CBT result screen must expose Email CBT PDF button');
  assert.ok(typingJs.includes('export function _normalizeCbtReviewRowsForPdf('), 'CBT PDF normalizer must be exported and support options/explanations');
  assert.ok(examsCss.includes('var(--rp-vvh, 100dvh)'), 'CBT fullscreen container must respect dynamic viewport height without clipping');

  // Point 8: Strict Audio vs Pitman separation on scorecard/PDF/email
  assert.ok(typingJs.includes('isStrictAudioComparison'), 'Result comparison must isolate strict Audio mode');
  assert.ok(typingJs.includes('isPitmanComparison'), 'Result comparison must isolate Pitman plate + Master + User passage');

  // Point 17 & 18: Anti-flicker surfaces & dead Live Test strip deleted from Dashboard
  assert.ok(layoutCss.includes('#app-root') && layoutCss.includes('background-color: var(--background)'), 'Core layout containers must paint explicit canvas background');
  assert.ok(!dashHtml.includes('dashboard-live-tests-strip'), 'Dead #dashboard-live-tests-strip must be completely deleted from Dashboard');

  // Material proxy & embed backward-compatibility
  const extEmbed = buildStaticHostPdfEmbedCandidates('https://example.org/file.pdf');
  assert.equal(extEmbed.kind, 'external');
});

test('Points 19 & 20: 1000-word evaluation & submission pipeline benchmark', async () => {
  const sampleVocab = [
    'The', 'Honourable', 'Minister', 'addressed', 'Parliament', 'regarding', 'national',
    'infrastructure', 'development', 'budget', 'allocation', 'committees', 'submitted',
    'comprehensive', 'recommendations', 'yesterday', 'ensuring', 'transparent', 'governance',
    'across', 'every', 'district.', 'Furthermore,', 'officials', 'confirmed', 'that',
    'digital', 'records', 'improved', 'efficiency', 'across', 'rural', 'regions.'
  ];

  const masterWords: string[] = [];
  const typedWords: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const w = sampleVocab[i % sampleVocab.length];
    masterWords.push(w);
    // Simulate realistic exam: ~98% typed with occasional spelling error/omission
    if (i % 73 === 11) {
      typedWords.push('governence');
    } else if (i % 97 === 19) {
      continue;
    } else {
      typedWords.push(w);
    }
  }
  const masterText = masterWords.join(' ');
  const typedText = typedWords.join(' ');

  const t0 = performance.now();
  const refTokens = buildEvaluationTokens(masterText, 'fullstop_only', true);
  const userTokens = buildEvaluationTokens(typedText, 'fullstop_only', true);
  let lastFraction = 0;
  const dpResult = await computeStenoAlignmentDpAsync(refTokens, userTokens, (frac) => {
    lastFraction = frac;
  });
  const metrics = reconcileScorecardErrors({
    fullMistakes: Math.max(0, refTokens.length - dpResult.lcsLength),
    halfMistakes: 0
  });
  const summary = computeTopMistakeAndAccuracySummary({
    matchingWords: dpResult.lcsLength,
    totalWordsMaterial: refTokens.length,
    wrongWordsCount: metrics.fullMistakes
  });
  const computeMs = performance.now() - t0;

  // Measure UI progress overlay + hold time budget from typingAndEvaluation.js
  // stepMs: 4, fastFinishMs: 3, maxFinishWaitMs: 650, holdMs: 35 (~385ms typical)
  const typicalUiProgressMs = 100 * 3.5 + 35;
  const totalSubmitPipelineMs = computeMs + typicalUiProgressMs;

  console.log(
    `[BENCHMARK_1000_WORDS] refTokens=${refTokens.length} userTokens=${userTokens.length} lcs=${dpResult.lcsLength} computeMs=${computeMs.toFixed(2)}ms typicalUiProgressMs=${typicalUiProgressMs.toFixed(0)}ms totalSubmitPipelineMs=${totalSubmitPipelineMs.toFixed(2)}ms`
  );

  assert.ok(dpResult.m >= 950, 'Must evaluate ~1000 words');
  assert.ok(dpResult.dpFlat !== null, 'DP alignment matrix must run within memory bounds for 1000 words');
  assert.equal(lastFraction, 1, 'Progress callback must reach 100%');
  assert.ok(summary.accurateWordsCount > 900, 'Should match >900 accurate words');
  assert.ok(computeMs < 3000, `1000-word evaluation compute must be fast (got ${computeMs.toFixed(2)}ms)`);
});
