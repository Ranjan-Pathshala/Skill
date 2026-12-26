import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScorecardPreviousDelta, formatSignedDelta } from './scorecardDelta.ts';

test('returns null when there is no prior attempt in history', () => {
  const delta = computeScorecardPreviousDelta(
    { id: 'h-1', title: 'SSC Passage 1', examCategory: 'typing', wpm: 38, accuracy: 96, mistakes: 4 },
    []
  );
  assert.equal(delta, null);
});

test('excludes the current attempt itself and returns null if it is the only record', () => {
  const delta = computeScorecardPreviousDelta(
    { id: 'h-1', title: 'SSC Passage 1', examCategory: 'typing', wpm: 38, accuracy: 96, mistakes: 4 },
    [{ HistoryID: 'h-1', PassageTitle: 'SSC Passage 1', examCategory: 'typing', NetSpeed: 38, Accuracy: 96, TotalMistakes: 4 }]
  );
  assert.equal(delta, null);
});

test('prioritizes same-test match over a newer same-category attempt', () => {
  const delta = computeScorecardPreviousDelta(
    {
      id: 'h-3',
      materialId: 'MAT-101',
      title: 'SSC CGL Tier II Mock 1',
      examCategory: 'typing',
      date: '2026-12-26T10:00:00Z',
      wpm: 42.2,
      accuracy: 97.5,
      mistakes: 3,
    },
    [
      {
        HistoryID: 'h-3',
        materialId: 'MAT-101',
        title: 'SSC CGL Tier II Mock 1',
        examCategory: 'typing',
        date: '2026-12-26T10:00:00Z',
        netSpeed: 42.2,
        accuracy: 97.5,
        totalMistakes: 3,
      },
      {
        HistoryID: 'h-2',
        materialId: 'MAT-999',
        title: 'Other Typing Passage',
        examCategory: 'typing',
        date: '2026-12-25T10:00:00Z',
        netSpeed: 50,
        accuracy: 99,
        totalMistakes: 1,
      },
      {
        HistoryID: 'h-1',
        materialId: 'MAT-101',
        title: 'SSC CGL Tier II Mock 1',
        examCategory: 'typing',
        date: '2026-12-20T10:00:00Z',
        netSpeed: 38,
        accuracy: 95.4,
        totalMistakes: 6,
      },
    ]
  );

  assert.ok(delta);
  assert.equal(delta.matchType, 'same-test');
  assert.equal(delta.wpmDelta, 4.2);
  assert.equal(delta.accuracyDelta, 2.1);
  assert.equal(delta.mistakesDelta, -3);
  assert.equal(delta.isWpmImproved, true);
  assert.equal(delta.isAccuracyImproved, true);
  assert.equal(delta.isMistakesImproved, true);
});

test('falls back to same-category when no same-test history exists', () => {
  const delta = computeScorecardPreviousDelta(
    {
      id: 'h-2',
      title: 'Kailash Chandra Vol 12',
      examCategory: 'audio',
      date: '2026-12-26T10:00:00Z',
      wpm: 76,
      accuracy: 92,
      mistakes: 9,
    },
    [
      {
        HistoryID: 'h-1',
        title: 'Progressive Dec 2026',
        tabType: 'audio',
        date: '2026-12-24T10:00:00Z',
        NetSpeed: 80,
        Accuracy: 94.5,
        FullMistakes: 5,
        HalfMistakes: 2,
      },
      {
        HistoryID: 'h-0',
        title: 'Typing Drill A',
        tabType: 'typing',
        date: '2026-12-25T10:00:00Z',
        NetSpeed: 40,
        Accuracy: 98,
        TotalMistakes: 1,
      },
    ]
  );

  assert.ok(delta);
  assert.equal(delta.matchType, 'same-category');
  assert.equal(delta.previousMistakes, 6);
  assert.equal(delta.wpmDelta, -4);
  assert.equal(delta.accuracyDelta, -2.5);
  assert.equal(delta.mistakesDelta, 3);
  assert.equal(delta.isWpmImproved, false);
  assert.equal(delta.isAccuracyImproved, false);
  assert.equal(delta.isMistakesImproved, false);
});

test('formatSignedDelta formats positive, negative and zero cleanly', () => {
  assert.equal(formatSignedDelta(4.2, ' WPM'), '+4.2 WPM');
  assert.equal(formatSignedDelta(-3, ' mistakes'), '-3 mistakes');
  assert.equal(formatSignedDelta(-0, '%'), '0%');
});
