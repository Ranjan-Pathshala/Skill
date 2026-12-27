import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_RESUME_STORAGE_KEY,
  PDF_RESUME_STORAGE_KEY,
  VIDEO_PROGRESS_STORAGE_KEY,
  BOOK_RESTOCK_WATCH_KEY,
  formatTimestampMmSs,
  saveMediaResumeTime,
  readMediaResumeTime,
  clearMediaResumeTime,
  savePdfResumePage,
  readPdfResumePage,
  saveVideoWatchProgress,
  readVideoWatchProgress,
  computeWeakKeyHeatmap,
  buildEvalRuleComparisonRows,
  computeCbtTimeBudget,
  matchesCbtPaletteFilter,
  getBookRestockWatchIds,
  toggleBookRestockWatchId,
  findRestockedWatchedBooks,
  extractAppAssetSignature,
  evaluateLiveTestReadiness,
} from './featurePack2026.ts';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  (globalThis as unknown as { localStorage: typeof mock }).localStorage = mock;
  return mock;
}

test('formatTimestampMmSs formats seconds accurately', () => {
  assert.equal(formatTimestampMmSs(0), '0:00');
  assert.equal(formatTimestampMmSs(65), '1:05');
  assert.equal(formatTimestampMmSs(600), '10:00');
  assert.equal(formatTimestampMmSs(-12), '0:00');
});

test('#2 audio resume saves, reads, clears near end, and ignores <5s', () => {
  installMemoryLocalStorage();
  saveMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1', 3, 120);
  assert.equal(readMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1'), null);

  saveMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1', 74, 300);
  assert.deepEqual(readMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1'), { t: 74, d: 300 });

  saveMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1', 298, 300);
  assert.equal(readMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-1'), null);

  saveMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-2', 40, 120);
  clearMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-2');
  assert.equal(readMediaResumeTime(AUDIO_RESUME_STORAGE_KEY, 'AUD-2'), null);
});

test('#13 PDF resume stores page >= 2 and ignores page 1', () => {
  installMemoryLocalStorage();
  savePdfResumePage('PDF-1', 1, 20);
  assert.equal(readPdfResumePage('PDF-1'), null);
  savePdfResumePage('PDF-1', 12, 48);
  assert.deepEqual(readPdfResumePage('PDF-1'), { p: 12, tp: 48 });
  assert.ok(localStorage.getItem(PDF_RESUME_STORAGE_KEY));
});

test('#15 video watch progress marks >=90% watched permanently', () => {
  installMemoryLocalStorage();
  const mid = saveVideoWatchProgress('VID-1', 60, 200);
  assert.equal(mid?.done, false);
  const end = saveVideoWatchProgress('VID-1', 185, 200);
  assert.equal(end?.done, true);
  const replay = saveVideoWatchProgress('VID-1', 10, 200);
  assert.equal(replay?.done, true);
  assert.equal(readVideoWatchProgress('VID-1')?.done, true);
  assert.ok(localStorage.getItem(VIDEO_PROGRESS_STORAGE_KEY));
});

test('#5 computeWeakKeyHeatmap identifies weak keys and finger shares', () => {
  const hm = computeWeakKeyHeatmap('quick brown fox jumps', 'quock brpwn fpx jumos');
  assert.ok(hm.totalMisses >= 4);
  assert.ok(hm.keys.some((k) => k.key === 'I' || k.key === 'O'));
  assert.ok(hm.fingers.length >= 1);
  assert.ok(hm.topKeys.length >= 1);

  const empty = computeWeakKeyHeatmap('hello world', 'hello world');
  assert.equal(empty.totalMisses, 0);
});

test('#7 buildEvalRuleComparisonRows is strictly read-only and skips internal keys', () => {
  const rules: Record<string, Record<string, unknown>> = {
    default: { tabType: 'typingtest', examDisplayName: 'Default' },
    ephemeral_learning_once: { tabType: 'typingtest', examDisplayName: 'Temp' },
    typingtest_ssc_cgl: {
      tabType: 'typingtest',
      examDisplayName: 'SSC CGL DEST',
      timeLimit: 15,
      backspaceMode: 'on',
      ignoreErrorPct: 5,
      wordCountRule: '5stroke',
      passingAccuracy: 95,
      punctRuleMode: 'strict',
    },
    audio_ssc_steno: { tabType: 'audio', examDisplayName: 'Steno Audio' },
  };
  const snapshot = JSON.stringify(rules);
  const rows = buildEvalRuleComparisonRows(rules);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'SSC CGL DEST');
  assert.equal(rows[0].wordFormula, '5 Strokes = 1 Word');
  assert.equal(rows[0].punctuation, 'Strict');
  assert.equal(JSON.stringify(rules), snapshot, 'Must never mutate configured rules');
});

test('#10 computeCbtTimeBudget classifies pace accurately', () => {
  const ahead = computeCbtTimeBudget(20, 10, 900, 1200);
  assert.equal(ahead.status, 'ahead');
  assert.equal(ahead.avgSecPerAnswered, 30);
  assert.equal(ahead.targetSecPerRemaining, 90);

  const tight = computeCbtTimeBudget(20, 5, 200, 1200);
  assert.equal(tight.status, 'tight');
});

test('#12 matchesCbtPaletteFilter filters all CBT statuses correctly', () => {
  assert.equal(matchesCbtPaletteFilter('not_visited', 'unanswered'), true);
  assert.equal(matchesCbtPaletteFilter('not_answered', 'unanswered'), true);
  assert.equal(matchesCbtPaletteFilter('answered', 'unanswered'), false);
  assert.equal(matchesCbtPaletteFilter('review', 'review'), true);
  assert.equal(matchesCbtPaletteFilter('answered_review', 'review'), true);
  assert.equal(matchesCbtPaletteFilter('answered_review', 'answered_review'), true);
  assert.equal(matchesCbtPaletteFilter('review', 'answered_review'), false);
});

test('#19 Book restock watch list toggles and detects restocked items', () => {
  installMemoryLocalStorage();
  const a = toggleBookRestockWatchId('BK-10');
  assert.equal(a.watching, true);
  assert.deepEqual(getBookRestockWatchIds(), ['BK-10']);
  assert.ok(localStorage.getItem(BOOK_RESTOCK_WATCH_KEY));

  const restocked = findRestockedWatchedBooks(
    [
      { bookId: 'BK-10', title: 'Pitman Shorthand Master', stockQty: 8 },
      { bookId: 'BK-11', title: 'Typing Drills', stockQty: 0 },
    ],
    getBookRestockWatchIds(),
  );
  assert.equal(restocked.length, 1);
  assert.equal(restocked[0].bookId, 'BK-10');

  const b = toggleBookRestockWatchId('BK-10');
  assert.equal(b.watching, false);
  assert.deepEqual(getBookRestockWatchIds(), []);
});

test('#21 extractAppAssetSignature detects deployed asset hash changes without sw.js', () => {
  const htmlA = `<script type="module" src="./assets/index-abc123.js"></script><link rel="stylesheet" href="./assets/style-111.css">`;
  const htmlB = `<script type="module" src="./assets/index-def456.js"></script><link rel="stylesheet" href="./assets/style-111.css">`;
  assert.notEqual(extractAppAssetSignature(htmlA), extractAppAssetSignature(htmlB));
  assert.equal(extractAppAssetSignature(htmlA), 'assets/index-abc123.js|assets/style-111.css');
  assert.equal(fs.existsSync(path.resolve('public/sw.js')), false, 'public/sw.js must remain removed');
});

test('#23 evaluateLiveTestReadiness flags missing title/audio and warns on low quota', () => {
  const bad = evaluateLiveTestReadiness({
    title: 'A',
    materialId: 'M1',
    materialFound: true,
    hasEvalRule: false,
    isAudio: true,
    audioUrlValid: false,
    mailRemainingQuota: 20,
  });
  assert.equal(bad.ready, false);
  assert.equal(bad.checks.filter((c) => c.severity === 'fail').length, 2);
  assert.equal(bad.checks.filter((c) => c.severity === 'warn').length, 2);

  const good = evaluateLiveTestReadiness({
    title: 'SSC Steno Grand Live Mock #5',
    materialId: 'M1',
    materialFound: true,
    hasEvalRule: true,
    isAudio: true,
    audioUrlValid: true,
    mailRemainingQuota: 95,
  });
  assert.equal(good.ready, true);
  assert.equal(good.checks.every((c) => c.severity === 'ok'), true);
});
