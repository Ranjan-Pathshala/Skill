import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTrackSegments,
  mapUnifiedOffsetToTrackTarget,
  computeNormalizedWordRangeTimeline,
} from './audioRangeTimeline.ts';

test('single cropped track [120..360] normalizes to [0..240] and maps partial word ranges cleanly', () => {
  const fullRes = computeNormalizedWordRangeTimeline({
    tracks: [{ startSec: 120, endSec: 360 }],
    knownRawDurations: [600],
    fromWord: 1,
    toWord: 400,
    totalWords: 400,
    sourceWpm: 100,
  });

  assert.equal(fullRes.totalUnifiedSec, 240);
  assert.equal(fullRes.allDurationsKnown, true);
  assert.equal(fullRes.isPartialRange, false);
  assert.equal(fullRes.startTrackIdx, 0);
  assert.equal(fullRes.startAbsSec, 120);
  assert.equal(fullRes.stopTrackIdx, 0);
  assert.equal(fullRes.stopAbsSec, 360);

  const midRes = computeNormalizedWordRangeTimeline({
    tracks: [{ startSec: 120, endSec: 360 }],
    knownRawDurations: [600],
    fromWord: 101,
    toWord: 200,
    totalWords: 400,
    sourceWpm: 100,
  });

  assert.equal(midRes.isPartialRange, true);
  assert.equal(midRes.safeFrom, 101);
  assert.equal(midRes.safeTo, 200);
  assert.ok(midRes.startAbsSec >= 120 && midRes.startAbsSec < 240);
  assert.ok(midRes.stopAbsSec > midRes.startAbsSec && midRes.stopAbsSec <= 360);

  const tailRes = computeNormalizedWordRangeTimeline({
    tracks: [{ startSec: 120, endSec: 360 }],
    knownRawDurations: [600],
    fromWord: 301,
    toWord: 400,
    totalWords: 400,
    sourceWpm: 100,
  });

  assert.equal(tailRes.unifiedStopSec, 240);
  assert.equal(tailRes.stopAbsSec, 360);
  assert.ok(tailRes.startAbsSec > 280);
});

test('multi-track merged cropped queue treats merged clips as one continuous [0..totalUnifiedSec] timeline', () => {
  const tracks = [
    { startSec: 60, endSec: 180 }, // 120s clip
    { startSec: 30, endSec: 150 }, // 120s clip
  ];
  const summary = normalizeTrackSegments(tracks, [300, 300], 240);
  assert.equal(summary.allDurationsKnown, true);
  assert.equal(summary.totalUnifiedSec, 240);
  assert.equal(summary.segments[0].unifiedStartSec, 0);
  assert.equal(summary.segments[0].unifiedEndSec, 120);
  assert.equal(summary.segments[1].unifiedStartSec, 120);
  assert.equal(summary.segments[1].unifiedEndSec, 240);

  // Exact seam boundary respects start vs end bias
  const seamStart = mapUnifiedOffsetToTrackTarget(summary.segments, 120, 'start');
  assert.equal(seamStart.trackIndex, 1);
  assert.equal(seamStart.absSec, 30);

  const seamEnd = mapUnifiedOffsetToTrackTarget(summary.segments, 120, 'end');
  assert.equal(seamEnd.trackIndex, 0);
  assert.equal(seamEnd.absSec, 180);

  // Word range spanning Track 0 -> Track 1
  const crossTrack = computeNormalizedWordRangeTimeline({
    tracks,
    knownRawDurations: [300, 300],
    fromWord: 101,
    toWord: 300,
    totalWords: 400,
    sourceWpm: 100,
  });
  assert.equal(crossTrack.startTrackIdx, 0);
  assert.equal(crossTrack.stopTrackIdx, 1);
  assert.ok(crossTrack.startAbsSec >= 60 && crossTrack.startAbsSec <= 180);
  assert.ok(crossTrack.stopAbsSec >= 30 && crossTrack.stopAbsSec <= 150);

  // Word range starting inside Track 1
  const trackTwoOnly = computeNormalizedWordRangeTimeline({
    tracks,
    knownRawDurations: [300, 300],
    fromWord: 251,
    toWord: 400,
    totalWords: 400,
    sourceWpm: 100,
  });
  assert.equal(trackTwoOnly.startTrackIdx, 1);
  assert.equal(trackTwoOnly.stopTrackIdx, 1);
  assert.ok(trackTwoOnly.startAbsSec > 30);
  assert.equal(trackTwoOnly.stopAbsSec, 150);
});

test('fallback estimation works cleanly when track raw durations have not finished loading', () => {
  const res = computeNormalizedWordRangeTimeline({
    tracks: [{ startSec: 0, endSec: null }, { startSec: 15, endSec: null }],
    knownRawDurations: [],
    estimatedTotalSec: 300,
    fromWord: 1,
    toWord: 400,
    totalWords: 400,
    sourceWpm: 80,
  });

  assert.equal(res.allDurationsKnown, false);
  assert.equal(res.totalUnifiedSec, 300);
  assert.equal(res.segments.length, 2);
  assert.equal(res.segments[0].clipDurationSec, 150);
  assert.equal(res.segments[1].rawStartSec, 15);
  assert.equal(res.startTrackIdx, 0);
  assert.equal(res.stopTrackIdx, 1);
});
