export type WeakOutlineSource = 'audio' | 'pitman' | 'typing';

export interface UserHistoryStreams {
  hasAudio: boolean;
  hasPitman: boolean;
  hasTyping: boolean;
  totalNonCbt: number;
}

export interface WeakVaultClassifierOptions {
  matchMaterialTypeFn?: (title: string) => WeakOutlineSource | '';
  classifyLeaderboardFn?: (input: unknown) => string;
  historyStreams?: UserHistoryStreams | null;
}

const isCbtHistoryRecord = (rec: Record<string, unknown>): boolean => {
  const rawCbt = rec.isCbtExam ?? rec.IsCbtExam;
  const isCbtBool =
    rawCbt === true ||
    ['true', 'yes', '1'].includes(String(rawCbt || '').trim().toLowerCase());
  const examLow = String(rec.examName || rec.ExamName || rec.Title || '').toLowerCase();
  const rawType = String(
    rec.sourceType || rec.TabType || rec.TestType || rec.ExamCategory || rec.examCategory || rec.Type || ''
  ).toLowerCase();
  return isCbtBool || examLow.includes('cbt') || rawType === 'cbttest' || rawType === 'cbt';
};

/**
 * Classifies a single test history record into 'audio' | 'pitman' | 'typing' without
 * falsely treating bare WPM numbers (e.g. "35 WPM Typing" or "80 WPM Pitman") as audio.
 */
export function classifyHistoryRecordStream(
  rec: Record<string, unknown>,
  matchMaterialTypeFn?: (title: string) => WeakOutlineSource | '',
  classifyLeaderboardFn?: (input: unknown) => string
): WeakOutlineSource | '' {
  if (!rec || typeof rec !== 'object' || isCbtHistoryRecord(rec)) return '';
  const examName = String(rec.examName || rec.ExamName || rec.Title || '').trim();
  const examLow = examName.toLowerCase();
  const explicitSrc = String(rec.sourceType || '').toLowerCase().trim();
  const rawType = String(
    (rec.evaluationRules && typeof rec.evaluationRules === 'object'
      ? (rec.evaluationRules as Record<string, unknown>).tabType
      : '') ||
      rec.TabType ||
      rec.tabType ||
      rec.TestType ||
      rec.ExamCategory ||
      rec.examCategory ||
      rec.Type ||
      rec.type ||
      ''
  )
    .toLowerCase()
    .trim();

  // 1. Authoritative material lookup by title/ID
  const matType = typeof matchMaterialTypeFn === 'function' ? matchMaterialTypeFn(examName) : '';
  if (matType === 'pitman' || matType === 'audio' || matType === 'typing') {
    return matType;
  }

  // 2. Explicit Pitman markers
  if (explicitSrc === 'pitman' || rawType.includes('pitman') || examLow.includes('pitman')) {
    return 'pitman';
  }

  // 3. Explicit Audio / Dictation markers (NOT bare WPM numbers!)
  const hasExplicitAudioMarker =
    explicitSrc === 'audio' ||
    rawType === 'audio' ||
    rawType.includes('audio') ||
    rawType.includes('dictation') ||
    examLow.includes('audio') ||
    examLow.includes('dictation');
  if (hasExplicitAudioMarker) {
    return 'audio';
  }

  // 4. Explicit Typing / Learning markers
  if (
    explicitSrc === 'typing' ||
    rawType === 'typing' ||
    rawType === 'typingtest' ||
    rawType === 'learningtyping' ||
    rawType.includes('typing') ||
    rawType.includes('learning') ||
    examLow.includes('typing') ||
    examLow.includes('touch-typing') ||
    examLow.includes('learning exercise')
  ) {
    return 'typing';
  }

  // 5. Fallback leaderboard classifier (ignoring CBT)
  if (typeof classifyLeaderboardFn === 'function') {
    const cls = String(classifyLeaderboardFn(rec) || '').toLowerCase();
    if (cls === 'pitman') return 'pitman';
    if (cls === 'audio') return 'audio';
    if (cls === 'typing' || cls === 'learning') return 'typing';
  }

  // Default unknown non-CBT test to typing (never blindly fabricate an Audio test)
  return 'typing';
}

/**
 * Summarizes which non-CBT streams the user has ACTUALLY attempted in test history.
 */
export function detectConfirmedUserHistoryStreams(
  historyRecords: Array<Record<string, unknown>>,
  matchMaterialTypeFn?: (title: string) => WeakOutlineSource | '',
  classifyLeaderboardFn?: (input: unknown) => string
): UserHistoryStreams {
  const streams: UserHistoryStreams = {
    hasAudio: false,
    hasPitman: false,
    hasTyping: false,
    totalNonCbt: 0
  };
  if (!Array.isArray(historyRecords) || historyRecords.length === 0) return streams;
  for (let i = 0; i < historyRecords.length; i++) {
    const rec = historyRecords[i];
    if (!rec || typeof rec !== 'object' || isCbtHistoryRecord(rec)) continue;
    const s = classifyHistoryRecordStream(rec, matchMaterialTypeFn, classifyLeaderboardFn);
    if (!s) continue;
    streams.totalNonCbt++;
    if (s === 'audio') streams.hasAudio = true;
    else if (s === 'pitman') streams.hasPitman = true;
    else if (s === 'typing') streams.hasTyping = true;
  }
  return streams;
}

/**
 * Reconciles a candidate source against the user's actual test history so a user who
 * has NEVER taken an Audio test can never have weak outlines misattributed to Audio.
 */
export function reconcileSourceWithUserHistory(
  candidate: WeakOutlineSource,
  historyStreams?: UserHistoryStreams | null,
  matchedMatType?: WeakOutlineSource | ''
): WeakOutlineSource {
  if (!historyStreams || historyStreams.totalNonCbt <= 0) {
    return candidate;
  }
  // Never attribute words to Audio when the user has confirmed non-CBT history with ZERO Audio tests
  if (candidate === 'audio' && !historyStreams.hasAudio) {
    if (matchedMatType === 'pitman' || matchedMatType === 'typing') return matchedMatType;
    if (historyStreams.hasPitman && !historyStreams.hasTyping) return 'pitman';
    if (historyStreams.hasTyping) return 'typing';
    return 'pitman';
  }
  // Auto-heal Audio-only student evaluated with a Typing rule (hasAudio && !hasTyping && !hasPitman)
  if (candidate === 'typing' && historyStreams.hasAudio && !historyStreams.hasTyping && !historyStreams.hasPitman) {
    return 'audio';
  }
  // Auto-heal Pitman-only student evaluated with a Typing rule (hasPitman && !hasTyping && !hasAudio)
  if (candidate === 'typing' && historyStreams.hasPitman && !historyStreams.hasTyping && !historyStreams.hasAudio) {
    return 'pitman';
  }
  return candidate;
}

/**
 * Derives a single canonical weak-outline source ('audio' | 'pitman' | 'typing')
 * with strict zero-mismatch rules.
 */
export function classifyWeakOutlineCanonicalSource(
  item: Record<string, unknown> | null | undefined,
  options: WeakVaultClassifierOptions = {}
): WeakOutlineSource {
  const { matchMaterialTypeFn, classifyLeaderboardFn, historyStreams } = options;
  const pickSafeFallback = (): WeakOutlineSource => {
    if (historyStreams && historyStreams.totalNonCbt > 0) {
      if (historyStreams.hasTyping && !historyStreams.hasPitman && !historyStreams.hasAudio) return 'typing';
      if (historyStreams.hasPitman && !historyStreams.hasTyping && !historyStreams.hasAudio) return 'pitman';
      if (historyStreams.hasAudio && !historyStreams.hasTyping && !historyStreams.hasPitman) return 'audio';
      if (historyStreams.hasTyping) return 'typing';
      if (historyStreams.hasPitman) return 'pitman';
      if (historyStreams.hasAudio) return 'audio';
    }
    return 'typing';
  };

  if (!item || typeof item !== 'object') {
    return pickSafeFallback();
  }

  const catLow = String(item.category || '').toLowerCase().trim();
  const matchedMatType: WeakOutlineSource | '' =
    typeof matchMaterialTypeFn === 'function' ? matchMaterialTypeFn(catLow) : '';

  // 1. Authoritative Pitman markers
  if (
    catLow.startsWith('pitman test') ||
    catLow.startsWith('pitman lookup') ||
    catLow.startsWith('pitman shorthand') ||
    catLow.includes('pitman')
  ) {
    return 'pitman';
  }

  // 1b. Explicit Audio Hard Words / Dictation Lookup (must remain 'audio' even before the first audio test submission)
  const examNameLow = String(item.examName || item.ExamName || '').toLowerCase().trim();
  const explicitTypedLow = String(item.typed || '').toLowerCase().trim();
  const explicitSrcLow = String(item.sourceType || '').toLowerCase().trim();
  const lookupHintLow = `${catLow} ${examNameLow}`.trim();
  if (
    catLow === 'audio hard words' ||
    catLow.startsWith('audio hard word') ||
    catLow.startsWith('audio lookup') ||
    examNameLow.startsWith('audio hard word') ||
    examNameLow.startsWith('audio lookup') ||
    (explicitSrcLow === 'audio' && (explicitTypedLow === 'hard word lookup' || lookupHintLow.includes('hard word')))
  ) {
    return 'audio';
  }

  // 2. Cross-reference actual Material Type in portal library first (heals Audio/Pitman evaluated with a Typing rule)
  if (matchedMatType === 'audio' || matchedMatType === 'pitman' || matchedMatType === 'typing') {
    return reconcileSourceWithUserHistory(matchedMatType, historyStreams, matchedMatType);
  }

  // 3. Explicit Typing / Learning prefixes (check BEFORE generic transcription/WPM!)
  if (
    catLow.startsWith('typing test') ||
    catLow.startsWith('skill typing') ||
    catLow.startsWith('learning exercise') ||
    catLow.includes('touch-typing')
  ) {
    return reconcileSourceWithUserHistory('typing', historyStreams, matchedMatType);
  }

  // 4. Explicit Audio / Dictation markers (NO bare WPM regex!)
  if (
    catLow.startsWith('audio test') ||
    catLow.startsWith('audio dictation') ||
    catLow.includes('dictation') ||
    catLow.includes('audio')
  ) {
    return reconcileSourceWithUserHistory('audio', historyStreams, matchedMatType);
  }

  // 5. Explicit sourceType saved at submission
  const explicit = String(item.sourceType || '').toLowerCase().trim();
  if (explicit === 'pitman' || explicit === 'typing' || explicit === 'audio') {
    return reconcileSourceWithUserHistory(explicit, historyStreams, matchedMatType);
  }
  if (Array.isArray(item.sourceTypes) && item.sourceTypes.length === 1) {
    const single = String(item.sourceTypes[0] || '').toLowerCase().trim();
    if (single === 'pitman' || single === 'typing' || single === 'audio') {
      return reconcileSourceWithUserHistory(single, historyStreams, matchedMatType);
    }
  }

  // 6. Fallback keyword & leaderboard classifier
  if (catLow.includes('typing') || catLow.includes('learning')) {
    return reconcileSourceWithUserHistory('typing', historyStreams, matchedMatType);
  }
  if (typeof classifyLeaderboardFn === 'function' && catLow) {
    const cls = String(classifyLeaderboardFn(catLow) || '').toLowerCase();
    if (cls === 'pitman') return 'pitman';
    if (cls === 'audio') return reconcileSourceWithUserHistory('audio', historyStreams, matchedMatType);
    if (cls === 'typing' || cls === 'learning') {
      return reconcileSourceWithUserHistory('typing', historyStreams, matchedMatType);
    }
  }

  return pickSafeFallback();
}
