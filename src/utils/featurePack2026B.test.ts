import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildBookFormatComparison,
  buildCbtSectionChartRows,
  buildImageFilterCss,
  clampCbtFontSize,
  clampImageFilterValue,
  computePassagePersonalBest,
  computeWarmupSprintStats,
  findNextVideoLecture,
  findSimilarDictionaryWords,
  WARMUP_SPRINT_TEXTS,
} from './featurePack2026B.ts';

test('#1 Pitman plate image filters clamp and build CSS correctly', () => {
  assert.equal(clampImageFilterValue('brightness', 10), 50);
  assert.equal(clampImageFilterValue('brightness', 999), 180);
  assert.equal(clampImageFilterValue('contrast', 20), 60);
  assert.equal(clampImageFilterValue('contrast', 400), 220);
  assert.equal(buildImageFilterCss({ brightness: 100, contrast: 100, invert: false }), 'none');
  assert.equal(
    buildImageFilterCss({ brightness: 120, contrast: 150, invert: true }),
    'brightness(120%) contrast(150%) invert(1)',
  );
});

test('#4 Duplicate word similarity detector prioritizes exact matches', () => {
  const catalog = [
    { ID: 'w1', Title: 'Parliamentary' },
    { ID: 'w2', Title: 'Parliament' },
    { ID: 'w3', Title: 'Administration' },
    { ID: 'w4', Title: 'Parliamentarian' },
  ];
  const res = findSimilarDictionaryWords('parliament', catalog, 3);
  assert.equal(res.length, 3);
  assert.equal(res[0].title, 'Parliament');
  assert.equal(res[0].exact, true);
  assert.equal(res[1].exact, false);
  assert.deepEqual(findSimilarDictionaryWords('a', catalog), []);
});

test('#6 Typing passage personal best computes best WPM, accuracy, and lowest mistakes', () => {
  const history = [
    { MaterialID: 'p-1', PassageTitle: 'Master Passage: Court Order', NetSpeed: 38.4, AccuracyPercentage: 92.5, WrongTyped: 7, Date: '2026-11-01' },
    { MaterialID: 'p-1', PassageTitle: 'Court Order', NetSpeed: 44.2, AccuracyPercentage: 96.8, WrongTyped: 2, Date: '2026-12-10' },
    { MaterialID: 'p-2', PassageTitle: 'Other Passage', NetSpeed: 70, AccuracyPercentage: 99, WrongTyped: 0, Date: '2026-12-12' },
  ];
  const pb = computePassagePersonalBest('p-1', 'Court Order', history);
  assert.ok(pb);
  assert.equal(pb.attempts, 2);
  assert.equal(pb.bestWpm, 44.2);
  assert.equal(pb.bestAccuracy, 96.8);
  assert.equal(pb.minMistakes, 2);
  assert.equal(pb.lastDate, '2026-12-10');
  assert.equal(computePassagePersonalBest('missing', 'Nope', history), null);
});

test('#7 Warm-up 30s sprint calculates WPM and accuracy cleanly', () => {
  assert.ok(WARMUP_SPRINT_TEXTS.length >= 3);
  const stats = computeWarmupSprintStats('hello world', 'hello warld', 30);
  assert.equal(stats.totalTyped, 11);
  assert.equal(stats.correctChars, 10);
  assert.equal(stats.accuracy, 91);
  assert.equal(stats.wpm, 4);
  const empty = computeWarmupSprintStats('hello', '', 10);
  assert.equal(empty.wpm, 0);
  assert.equal(empty.accuracy, 100);
});

test('#10 CBT font-size stepper clamps safely between 13px and 24px', () => {
  assert.equal(clampCbtFontSize(8), 13);
  assert.equal(clampCbtFontSize(40), 24);
  assert.equal(clampCbtFontSize(18.4), 18);
  assert.equal(clampCbtFontSize(Number.NaN), 16);
});

test('#11 CBT scorecard section chart rows normalize accuracy and speed bars', () => {
  const rows = buildCbtSectionChartRows([
    { section: 'Reasoning', accuracyPct: 84.6, avgSecPerQuestion: 30 },
    { section: 'English', accuracyPct: 120, avgSecPerQuestion: 60 },
    { section: 'GK', accuracyPct: -5, avgSecPerQuestion: 0 },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].accuracyPct, 85);
  assert.equal(rows[0].speedBarPct, 50);
  assert.equal(rows[1].accuracyPct, 100);
  assert.equal(rows[1].speedBarPct, 100);
  assert.equal(rows[2].accuracyPct, 0);
  assert.equal(rows[2].speedBarPct, 0);
});

test('#14 Video auto-play resolver prefers next lecture in same chapter', () => {
  const vids = [
    { ID: 'v1', Subtab: 'Chapter 1', ContentOrUrl: 'a.mp4' },
    { ID: 'v2', Subtab: 'Chapter 1', ContentOrUrl: 'b.mp4' },
    { ID: 'v3', Subtab: 'Chapter 2', ContentOrUrl: 'c.mp4' },
  ];
  assert.equal(findNextVideoLecture(vids, 'v1')?.ID, 'v2');
  assert.equal(findNextVideoLecture(vids, 'v2'), null);
  assert.equal(findNextVideoLecture(vids, 'c.mp4'), null);
});

test('#15 Book format comparison includes 15% combo savings for dual-format books', () => {
  const opts = buildBookFormatComparison({
    formatType: 'both',
    physicalPrice: 400,
    virtualPrice: 200,
    stockQty: 5,
    virtualAvailable: true,
    virtualDownloadable: true,
  });
  assert.equal(opts.length, 3);
  assert.equal(opts[2].format, 'combo');
  assert.equal(opts[2].savings, 90);
  assert.equal(opts[2].price, 510);
  assert.equal(opts[2].available, true);

  const outOfStock = buildBookFormatComparison({
    formatType: 'both',
    physicalPrice: 300,
    virtualPrice: 150,
    stockQty: 0,
    virtualAvailable: true,
  });
  assert.equal(outOfStock[0].available, false);
  assert.equal(outOfStock[1].available, true);
  assert.equal(outOfStock[2].available, false);
});

test('public/sw.js remains absent per deployment requirement', () => {
  assert.equal(fs.existsSync(path.join(process.cwd(), 'public', 'sw.js')), false);
});

test('Pre-launch audit: no duplicate CBT font stepper, single autosave/beforeunload guard, published-only auto-next, and scoped blind mode', () => {
  const root = process.cwd();
  const cbtHtml = fs.readFileSync(path.join(root, 'src/templates/views/cbttest.html'), 'utf8');
  assert.equal(cbtHtml.includes('cbt-header-font-stepper'), true);
  assert.equal(cbtHtml.includes('cbt-tools-text-zoom-group'), false);

  const cbtJs = fs.readFileSync(path.join(root, 'src/features/cbtArena.js'), 'utf8');
  const selStart = cbtJs.indexOf('export function selectCbtOption(');
  assert.ok(selStart > -1);
  const selBody = cbtJs.slice(selStart, selStart + 1200);
  assert.equal(selBody.includes("localStorage.setItem('rp_active_cbt_autosave_v1'"), false);
  assert.equal(selBody.includes('captureActiveExamAutosave(false)'), true);
  assert.equal(cbtJs.includes('_rpCbtBeforeUnloadBound'), false);

  const mediaJs = fs.readFileSync(path.join(root, 'src/features/mediaAndDictation.js'), 'utf8');
  const closeIdx = mediaJs.indexOf('export function closeReferenceVideoModal()');
  assert.ok(closeIdx > -1);
  assert.equal(mediaJs.slice(closeIdx, closeIdx + 900).includes("rp-video-autonext-overlay"), true);
  const autoNextIdx = mediaJs.indexOf('// #14 Auto-Play Next Lecture countdown overlay');
  assert.ok(autoNextIdx > -1);
  assert.equal(mediaJs.slice(autoNextIdx, autoNextIdx + 600).includes('isMaterialPublishedAndVisible'), true);

  const authJs = fs.readFileSync(path.join(root, 'src/features/authAndNavigation.js'), 'utf8');
  assert.equal(authJs.includes("getElementById('words-outline-dup-hint')"), true);

  const typingJs = fs.readFileSync(path.join(root, 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.equal(typingJs.includes('_rpBlindTypingArmedFromWizard'), true);
});

