export type ScorecardDeltaMatchType = 'same-test' | 'same-category';

export interface ScorecardCurrentAttempt {
  id?: string;
  attemptToken?: string;
  materialId?: string;
  title?: string;
  examName?: string;
  examCategory?: string;
  date?: string;
  submittedTime?: string;
  wpm: number;
  accuracy: number;
  mistakes: number;
}

export interface ScorecardPreviousDelta {
  matchType: ScorecardDeltaMatchType;
  previousTitle: string;
  previousDate: string;
  previousWpm: number;
  previousAccuracy: number;
  previousMistakes: number;
  wpmDelta: number;
  accuracyDelta: number;
  mistakesDelta: number;
  isWpmImproved: boolean;
  isAccuracyImproved: boolean;
  isMistakesImproved: boolean;
}

function normText(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parseFiniteNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const cleaned = String(v).replace(/[%a-zA-Z,/ ]+/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function round1(v: number): number {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 0 : r;
}

function parseRecordTimestamp(rec: Record<string, unknown>): number {
  const candidates = [
    rec.timestamp,
    rec.Timestamp,
    rec.submittedAt,
    rec.SubmittedAt,
    rec.submissionTime,
    rec.SubmissionTime,
    rec.date,
    rec.Date,
    rec.typingDate,
    rec.TypingDate,
  ];
  for (const c of candidates) {
    const s = String(c ?? '').trim();
    if (!s || s === '-') continue;
    const ms = Date.parse(s);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
}

function extractId(rec: Record<string, unknown>): string {
  const raw = rec.HistoryID ?? rec.historyId ?? rec.TestID ?? rec.testId ?? rec.id ?? rec.ID ?? '';
  const s = String(raw).trim();
  return s && s !== '-' ? s : '';
}

function extractAttemptToken(rec: Record<string, unknown>): string {
  const raw = rec.attemptToken ?? rec.AttemptToken ?? '';
  return String(raw).trim();
}

function extractMaterialId(rec: Record<string, unknown>): string {
  const raw = rec.materialId ?? rec.MaterialID ?? rec.passageId ?? rec.PassageID ?? '';
  const s = String(raw).trim();
  return s && s !== '-' ? s : '';
}

function extractTitle(rec: Record<string, unknown>): string {
  const raw = rec.passageTitle ?? rec.PassageTitle ?? rec.title ?? rec.Title ?? '';
  const s = String(raw).trim();
  return s && s !== '-' ? s : '';
}

function extractExamName(rec: Record<string, unknown>): string {
  const raw = rec.ExamName ?? rec.examName ?? rec.ruleName ?? rec.RuleName ?? '';
  const s = String(raw).trim();
  return s && s !== '-' ? s : '';
}

function extractCategory(rec: Record<string, unknown>): string {
  const raw = rec.examCategory ?? rec.ExamCategory ?? rec.tabType ?? rec.TabType ?? rec.sourceType ?? rec.testType ?? rec.materialType ?? '';
  const low = normText(raw);
  if (!low) return '';
  if (low.includes('audio') || low.includes('dictation') || low.includes('steno')) return 'audio';
  if (low.includes('pitman') || low.includes('shorthand')) return 'pitman';
  if (low.includes('learning')) return 'learning';
  if (low.includes('typing')) return 'typing';
  return low;
}

function extractWpm(rec: Record<string, unknown>): number {
  const net =
    parseFiniteNum(rec.netAdmin) ??
    parseFiniteNum(rec.NetSpeedAdmin) ??
    parseFiniteNum(rec.netSpeed) ??
    parseFiniteNum(rec.NetSpeed) ??
    parseFiniteNum(rec.wpm) ??
    parseFiniteNum(rec.WPM) ??
    parseFiniteNum(rec.netUserTime) ??
    parseFiniteNum(rec.NetSpeedUser);
  return net ?? 0;
}

function extractAccuracy(rec: Record<string, unknown>): number {
  const acc =
    parseFiniteNum(rec.accuracy) ??
    parseFiniteNum(rec.Accuracy) ??
    parseFiniteNum(rec.ruleAccuracy) ??
    parseFiniteNum(rec.RuleAccuracy);
  return acc ?? 0;
}

function extractMistakes(rec: Record<string, unknown>): number {
  const total =
    parseFiniteNum(rec.totalWeightedMistakes) ??
    parseFiniteNum(rec.TotalWeightedMistakes) ??
    parseFiniteNum(rec.totalMistakes) ??
    parseFiniteNum(rec.TotalMistakes) ??
    parseFiniteNum(rec.mistakes) ??
    parseFiniteNum(rec.Mistakes);
  if (total !== null) return total;
  const full = parseFiniteNum(rec.fullMistakes ?? rec.FullMistakes) ?? 0;
  const half = parseFiniteNum(rec.halfMistakes ?? rec.HalfMistakes) ?? 0;
  return round1(full + half * 0.5);
}

function isSameAttempt(current: ScorecardCurrentAttempt, rec: Record<string, unknown>): boolean {
  const curId = normText(current.id);
  const recId = normText(extractId(rec));
  if (curId && recId && curId === recId) return true;

  const curTok = normText(current.attemptToken);
  const recTok = normText(extractAttemptToken(rec));
  if (curTok && recTok && curTok === recTok) return true;

  const curTitle = normText(current.title || current.examName);
  const recTitle = normText(extractTitle(rec) || extractExamName(rec));
  const curSub = normText(current.submittedTime || current.date);
  const recSub = normText(rec.submissionTime ?? rec.SubmissionTime ?? rec.submittedAt ?? rec.SubmittedAt ?? rec.date ?? rec.Date);

  if (curTitle && recTitle && curTitle === recTitle && curSub && recSub && curSub === recSub) {
    const wpmDiff = Math.abs(extractWpm(rec) - current.wpm);
    const accDiff = Math.abs(extractAccuracy(rec) - current.accuracy);
    if (wpmDiff < 0.05 && accDiff < 0.05) return true;
  }

  return false;
}

export function formatSignedDelta(value: number, suffix = ''): string {
  const rounded = round1(value);
  const absStr = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  if (rounded > 0) return `+${absStr}${suffix}`;
  if (rounded < 0) return `-${absStr}${suffix}`;
  return `0${suffix}`;
}

export function computeScorecardPreviousDelta(
  current: ScorecardCurrentAttempt,
  historyList: unknown[] | null | undefined
): ScorecardPreviousDelta | null {
  if (!current || !Array.isArray(historyList) || historyList.length === 0) return null;

  const curMatId = normText(current.materialId);
  const curTitle = normText(current.title);
  const curExam = normText(current.examName);
  const curCat = extractCategory({ examCategory: current.examCategory || '' });
  const curTs = parseRecordTimestamp({
    submittedAt: current.submittedTime,
    date: current.date,
  });

  const candidates = historyList.filter((item): item is Record<string, unknown> => {
    if (!item || typeof item !== 'object') return false;
    const rec = item as Record<string, unknown>;
    if (isSameAttempt(current, rec)) return false;
    const recTs = parseRecordTimestamp(rec);
    // If both timestamps are valid and the candidate is strictly newer than current, skip it
    if (curTs > 0 && recTs > 0 && recTs > curTs + 1000) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  const sameTestMatches: Array<{ rec: Record<string, unknown>; idx: number; ts: number }> = [];
  const sameCategoryMatches: Array<{ rec: Record<string, unknown>; idx: number; ts: number }> = [];

  candidates.forEach((rec, idx) => {
    const recMatId = normText(extractMaterialId(rec));
    const recTitle = normText(extractTitle(rec));
    const recExam = normText(extractExamName(rec));
    const recCat = extractCategory(rec);
    const ts = parseRecordTimestamp(rec);

    const matchedSameTest =
      (Boolean(curMatId) && Boolean(recMatId) && curMatId === recMatId) ||
      (Boolean(curTitle) && Boolean(recTitle) && curTitle === recTitle) ||
      (!curTitle && Boolean(curExam) && Boolean(recExam) && curExam === recExam);

    if (matchedSameTest) {
      sameTestMatches.push({ rec, idx, ts });
    } else if (Boolean(curCat) && Boolean(recCat) && curCat === recCat) {
      sameCategoryMatches.push({ rec, idx, ts });
    }
  });

  const pool = sameTestMatches.length > 0 ? sameTestMatches : sameCategoryMatches;
  if (pool.length === 0) return null;

  const matchType: ScorecardDeltaMatchType = sameTestMatches.length > 0 ? 'same-test' : 'same-category';

  pool.sort((a, b) => {
    if (a.ts > 0 && b.ts > 0 && a.ts !== b.ts) return b.ts - a.ts;
    return a.idx - b.idx;
  });

  const prev = pool[0].rec;
  const previousWpm = round1(extractWpm(prev));
  const previousAccuracy = round1(extractAccuracy(prev));
  const previousMistakes = round1(extractMistakes(prev));

  const wpmDelta = round1((Number.isFinite(current.wpm) ? current.wpm : 0) - previousWpm);
  const accuracyDelta = round1((Number.isFinite(current.accuracy) ? current.accuracy : 0) - previousAccuracy);
  const mistakesDelta = round1((Number.isFinite(current.mistakes) ? current.mistakes : 0) - previousMistakes);

  const prevDateRaw = String(prev.date ?? prev.Date ?? prev.submissionTime ?? prev.SubmissionTime ?? '').trim();

  return {
    matchType,
    previousTitle: extractTitle(prev) || extractExamName(prev) || 'Previous Attempt',
    previousDate: prevDateRaw && prevDateRaw !== '-' ? prevDateRaw : '',
    previousWpm,
    previousAccuracy,
    previousMistakes,
    wpmDelta,
    accuracyDelta,
    mistakesDelta,
    isWpmImproved: wpmDelta > 0,
    isAccuracyImproved: accuracyDelta > 0,
    isMistakesImproved: mistakesDelta < 0,
  };
}
