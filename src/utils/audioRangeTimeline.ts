export interface TrackSegmentInput {
  startSec?: number | null;
  endSec?: number | null;
}

export interface NormalizedTrackSegment {
  trackIndex: number;
  rawStartSec: number;
  rawEndSec: number | null;
  clipDurationSec: number;
  unifiedStartSec: number;
  unifiedEndSec: number;
  hasKnownDuration: boolean;
}

export interface NormalizedTimelineSummary {
  segments: NormalizedTrackSegment[];
  totalUnifiedSec: number;
  allDurationsKnown: boolean;
}

export interface UnifiedTrackTarget {
  trackIndex: number;
  offsetWithinTrack: number;
  absSec: number;
  unifiedSec: number;
}

export interface WordRangeTimelineParams {
  tracks: TrackSegmentInput[];
  knownRawDurations?: Array<number | null | undefined>;
  estimatedTotalSec?: number;
  fromWord: number;
  toWord: number;
  totalWords: number;
  cumWeights?: ArrayLike<number> | null;
  sourceWpm?: number;
}

export interface WordRangeTimelineResult {
  segments: NormalizedTrackSegment[];
  totalUnifiedSec: number;
  allDurationsKnown: boolean;
  isPartialRange: boolean;
  safeFrom: number;
  safeTo: number;
  unifiedStartSec: number;
  unifiedStopSec: number;
  rangeDurationSec: number;
  startTrackIdx: number;
  startRelSec: number;
  startAbsSec: number;
  stopTrackIdx: number;
  stopRelSec: number;
  stopAbsSec: number;
}

export function normalizeTrackSegments(
  tracks: TrackSegmentInput[],
  knownRawDurations?: Array<number | null | undefined>,
  estimatedTotalSec = 60
): NormalizedTimelineSummary {
  const safeTracks: TrackSegmentInput[] =
    Array.isArray(tracks) && tracks.length > 0 ? tracks : [{ startSec: 0, endSec: null }];

  const prelim = safeTracks.map((tr, idx) => {
    const rawStartNum =
      tr && tr.startSec !== null && tr.startSec !== undefined ? Number(tr.startSec) : 0;
    const rawStartSec = Number.isFinite(rawStartNum) && rawStartNum > 0 ? rawStartNum : 0;

    const rawDurCand =
      knownRawDurations && idx < knownRawDurations.length ? knownRawDurations[idx] : null;
    const rawDurNum =
      rawDurCand !== null && rawDurCand !== undefined ? Number(rawDurCand) : NaN;
    const rawDur = Number.isFinite(rawDurNum) && rawDurNum > 0 ? rawDurNum : null;

    const expEndCand =
      tr && tr.endSec !== null && tr.endSec !== undefined ? Number(tr.endSec) : NaN;
    const explicitEnd =
      Number.isFinite(expEndCand) && expEndCand > rawStartSec ? expEndCand : null;

    let rawEndSec: number | null = null;
    if (explicitEnd !== null) {
      rawEndSec = rawDur !== null ? Math.min(explicitEnd, rawDur) : explicitEnd;
      if (rawEndSec <= rawStartSec) {
        rawEndSec = explicitEnd;
      }
    } else if (rawDur !== null && rawDur > rawStartSec) {
      rawEndSec = rawDur;
    }

    const clipDur =
      rawEndSec !== null && rawEndSec > rawStartSec
        ? Math.max(0.5, rawEndSec - rawStartSec)
        : null;

    return {
      trackIndex: idx,
      rawStartSec,
      rawEndSec,
      knownClipDur: clipDur,
      hasKnownDuration: clipDur !== null,
    };
  });

  const knownSum = prelim.reduce((acc, item) => acc + (item.knownClipDur || 0), 0);
  const unknownCount = prelim.filter((item) => item.knownClipDur === null).length;
  const estSafe = Math.max(unknownCount * 8, Number(estimatedTotalSec) || 0, 5);
  const fallbackClipDur =
    unknownCount > 0 ? Math.max(5, (estSafe - knownSum) / unknownCount) : 0;

  let cursor = 0;
  const segments: NormalizedTrackSegment[] = prelim.map((item) => {
    const clipDurationSec =
      item.knownClipDur !== null ? item.knownClipDur : fallbackClipDur;
    const unifiedStartSec = cursor;
    const unifiedEndSec = cursor + clipDurationSec;
    cursor = unifiedEndSec;
    return {
      trackIndex: item.trackIndex,
      rawStartSec: item.rawStartSec,
      rawEndSec: item.rawEndSec,
      clipDurationSec,
      unifiedStartSec,
      unifiedEndSec,
      hasKnownDuration: item.hasKnownDuration,
    };
  });

  return {
    segments,
    totalUnifiedSec: Math.max(0.5, cursor),
    allDurationsKnown: unknownCount === 0,
  };
}

export function mapUnifiedOffsetToTrackTarget(
  segments: NormalizedTrackSegment[],
  targetUnifiedSec: number,
  bias: 'start' | 'end' = 'start'
): UnifiedTrackTarget {
  if (!Array.isArray(segments) || segments.length === 0) {
    const s = Math.max(0, Number(targetUnifiedSec) || 0);
    return { trackIndex: 0, offsetWithinTrack: s, absSec: s, unifiedSec: s };
  }
  const total = segments[segments.length - 1].unifiedEndSec;
  const clamped = Math.max(0, Math.min(total, Number(targetUnifiedSec) || 0));
  let chosen = segments[segments.length - 1];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (bias === 'end') {
      if (clamped <= seg.unifiedEndSec + 1e-4 || i === segments.length - 1) {
        chosen = seg;
        break;
      }
    } else {
      if (clamped < seg.unifiedEndSec - 1e-4 || i === segments.length - 1) {
        chosen = seg;
        break;
      }
    }
  }
  const offsetWithinTrack = Math.max(
    0,
    Math.min(chosen.clipDurationSec, clamped - chosen.unifiedStartSec)
  );
  return {
    trackIndex: chosen.trackIndex,
    offsetWithinTrack,
    absSec: chosen.rawStartSec + offsetWithinTrack,
    unifiedSec: clamped,
  };
}

export function computeNormalizedWordRangeTimeline(
  params: WordRangeTimelineParams
): WordRangeTimelineResult {
  const totalWords = Math.max(0, Math.floor(Number(params.totalWords) || 0));
  const sourceWpm = Math.max(40, Math.min(240, Number(params.sourceWpm) || 80));
  const estFallback =
    params.estimatedTotalSec && Number.isFinite(params.estimatedTotalSec) && params.estimatedTotalSec > 0
      ? Number(params.estimatedTotalSec)
      : Math.max(5, totalWords > 0 ? (totalWords / sourceWpm) * 60 : 60);

  const summary = normalizeTrackSegments(
    params.tracks,
    params.knownRawDurations,
    estFallback
  );
  const { segments, totalUnifiedSec, allDurationsKnown } = summary;

  if (totalWords <= 0) {
    const first = segments[0];
    const last = segments[segments.length - 1];
    return {
      segments,
      totalUnifiedSec,
      allDurationsKnown,
      isPartialRange: false,
      safeFrom: 1,
      safeTo: 0,
      unifiedStartSec: 0,
      unifiedStopSec: totalUnifiedSec,
      rangeDurationSec: totalUnifiedSec,
      startTrackIdx: 0,
      startRelSec: 0,
      startAbsSec: first.rawStartSec,
      stopTrackIdx: last.trackIndex,
      stopRelSec: last.clipDurationSec,
      stopAbsSec: last.rawStartSec + last.clipDurationSec,
    };
  }

  const safeFrom = Math.max(1, Math.min(totalWords, Math.floor(Number(params.fromWord) || 1)));
  const safeTo = Math.max(safeFrom, Math.min(totalWords, Math.floor(Number(params.toWord) || totalWords)));
  const isPartialRange = safeFrom > 1 || safeTo < totalWords;

  let startFrac = (safeFrom - 1) / totalWords;
  let endFrac = safeTo / totalWords;
  const cw = params.cumWeights;
  if (cw && cw.length > totalWords && totalWords > 1) {
    const totalWeight = Number(cw[totalWords]) || 1;
    startFrac = Math.max(0, Math.min(1, Number(cw[safeFrom - 1]) / totalWeight));
    endFrac = Math.max(startFrac, Math.min(1, Number(cw[safeTo]) / totalWeight));
  }

  let introPad = Math.min(0.45, totalUnifiedSec * 0.005);
  let outroPad = Math.min(0.45, totalUnifiedSec * 0.005);
  if (allDurationsKnown) {
    const expectedSpokenDur = (totalWords / sourceWpm) * 60;
    const excessDur = Math.max(0, totalUnifiedSec - expectedSpokenDur);
    if (excessDur > 1.2 && excessDur < totalUnifiedSec * 0.25) {
      introPad = Math.min(Math.min(8.5, totalUnifiedSec * 0.09), Math.max(0.45, excessDur * 0.62));
      outroPad = Math.min(Math.min(5.0, totalUnifiedSec * 0.05), Math.max(0.35, excessDur * 0.38));
    }
  } else {
    introPad = 0;
    outroPad = 0;
  }

  const usableDur = Math.max(0.5, totalUnifiedSec - introPad - outroPad);
  const rawUnifiedStart = introPad + startFrac * usableDur;
  const rawUnifiedStop = introPad + endFrac * usableDur;

  const unifiedStartSec = safeFrom <= 1 ? 0 : Math.max(0, rawUnifiedStart - 0.30);
  const unifiedStopSec =
    safeTo >= totalWords
      ? totalUnifiedSec
      : Math.min(totalUnifiedSec, Math.max(unifiedStartSec + 0.5, rawUnifiedStop + 0.50));

  const startTarget = mapUnifiedOffsetToTrackTarget(segments, unifiedStartSec, 'start');
  const stopTarget = mapUnifiedOffsetToTrackTarget(segments, unifiedStopSec, 'end');

  return {
    segments,
    totalUnifiedSec,
    allDurationsKnown,
    isPartialRange,
    safeFrom,
    safeTo,
    unifiedStartSec,
    unifiedStopSec,
    rangeDurationSec: Math.max(0.5, unifiedStopSec - unifiedStartSec),
    startTrackIdx: startTarget.trackIndex,
    startRelSec: startTarget.offsetWithinTrack,
    startAbsSec: startTarget.absSec,
    stopTrackIdx: stopTarget.trackIndex,
    stopRelSec: stopTarget.offsetWithinTrack,
    stopAbsSec: stopTarget.absSec,
  };
}
