/**
 * Student Exam-Ready Tracker (SSC Steno C/D, SSC DEST, High Court Steno/Typing).
 * Pure TypeScript computation — persisted locally and rendered in Dashboard.
 */

export type TargetExamKey =
  | 'ssc_steno_d'
  | 'ssc_steno_c'
  | 'ssc_dest_typing'
  | 'high_court_steno'
  | 'high_court_typing'
  | 'custom';

export interface TargetExamSpec {
  key: TargetExamKey;
  label: string;
  shortLabel: string;
  maxErrorPct: number;
  minWpm: number;
}

export const TARGET_EXAM_SPECS: Record<TargetExamKey, TargetExamSpec> = {
  ssc_steno_d: {
    key: 'ssc_steno_d',
    label: 'SSC Stenographer Grade D (80 WPM · <=5% Error)',
    shortLabel: 'SSC Steno Gr. D',
    maxErrorPct: 5,
    minWpm: 80,
  },
  ssc_steno_c: {
    key: 'ssc_steno_c',
    label: 'SSC Stenographer Grade C (100 WPM · <=5% Error)',
    shortLabel: 'SSC Steno Gr. C',
    maxErrorPct: 5,
    minWpm: 100,
  },
  ssc_dest_typing: {
    key: 'ssc_dest_typing',
    label: 'SSC CGL / CHSL Typing & DEST (2000 Strokes · <=5% Error)',
    shortLabel: 'SSC Typing / DEST',
    maxErrorPct: 5,
    minWpm: 27,
  },
  high_court_steno: {
    key: 'high_court_steno',
    label: 'High Court Steno / PA Skill (100 WPM · <=2% Error)',
    shortLabel: 'High Court Steno',
    maxErrorPct: 2,
    minWpm: 100,
  },
  high_court_typing: {
    key: 'high_court_typing',
    label: 'High Court Typing / Clerk Test (40 WPM · <=3% Error)',
    shortLabel: 'High Court Typing',
    maxErrorPct: 3,
    minWpm: 40,
  },
  custom: {
    key: 'custom',
    label: 'Custom Target Exam',
    shortLabel: 'Custom Target',
    maxErrorPct: 5,
    minWpm: 35,
  },
};

export interface ExamReadinessInput {
  targetExamKey?: string;
  targetExamName?: string;
  examDateIso?: string;
  customErrorCutoffPct?: number;
  customMinWpm?: number;
  historyRows?: Array<Record<string, unknown>>;
  todayIso?: string;
}

export interface ExamReadinessSummary {
  targetExamKey: TargetExamKey;
  targetExamLabel: string;
  daysRemaining: number | null;
  hasExamDate: boolean;
  isPastDate: boolean;
  targetCutoffPct: number;
  minWpm: number;
  consecutivePassStreak: number;
  bestAccuracyPct: number;
  latestNetWpm: number;
  recentQualifiedCount: number;
  totalEvaluatedCount: number;
  examReadyState: 'ready' | 'improving' | 'needs_data';
}

function parsePctOrNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/[%a-zA-Z,\s]+/g, '');
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function isSkillHistoryRow(row: Record<string, unknown>): boolean {
  const typeRaw = String(row.TestType ?? row.testType ?? row.Category ?? row.ExamName ?? '').toLowerCase();
  if (typeRaw.includes('cbt') || typeRaw.includes('mcq')) return false;
  const hasSpeed =
    parsePctOrNum(row.NetSpeed ?? row.netSpeed ?? row.AllottedWPM ?? row.WPM ?? row.GrossSpeed ?? row.grossSpeed) !== null;
  const hasAcc =
    parsePctOrNum(row.AccuracyPercentage ?? row.accuracyPercentage ?? row.Accuracy ?? row.accuracy) !== null;
  return hasSpeed || hasAcc;
}

function parseRecordTimestamp(row: Record<string, unknown>, fallbackIdx: number): number {
  const rawTs = row.Timestamp ?? row.timestamp ?? row.SubmittedAt ?? row.Date ?? row.date;
  if (rawTs) {
    const dt = new Date(String(rawTs));
    if (!Number.isNaN(dt.getTime())) return dt.getTime();
  }
  return fallbackIdx;
}

export function computeExamReadinessSummary(input: ExamReadinessInput): ExamReadinessSummary {
  const rawKey = String(input.targetExamKey || 'ssc_steno_d').trim() as TargetExamKey;
  const spec = Object.prototype.hasOwnProperty.call(TARGET_EXAM_SPECS, rawKey)
    ? TARGET_EXAM_SPECS[rawKey]
    : TARGET_EXAM_SPECS.ssc_steno_d;

  const targetCutoffPct =
    spec.key === 'custom' && Number.isFinite(Number(input.customErrorCutoffPct))
      ? Math.max(0.5, Math.min(25, Number(input.customErrorCutoffPct)))
      : spec.maxErrorPct;

  const minWpm =
    spec.key === 'custom' && Number.isFinite(Number(input.customMinWpm))
      ? Math.max(10, Math.min(180, Number(input.customMinWpm)))
      : spec.minWpm;

  const dateStr = String(input.examDateIso || '').trim();
  let daysRemaining: number | null = null;
  let hasExamDate = false;
  let isPastDate = false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const localNow = new Date();
    const fallbackLocalIso = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(localNow.getDate()).padStart(2, '0')}`;
    const todayBase = input.todayIso && /^\d{4}-\d{2}-\d{2}$/.test(input.todayIso)
      ? input.todayIso
      : fallbackLocalIso;
    const tMs = Date.parse(`${todayBase}T00:00:00Z`);
    const eMs = Date.parse(`${dateStr}T00:00:00Z`);
    if (Number.isFinite(tMs) && Number.isFinite(eMs)) {
      hasExamDate = true;
      const diffDays = Math.round((eMs - tMs) / 86400000);
      if (diffDays < 0) {
        isPastDate = true;
        daysRemaining = 0;
      } else {
        daysRemaining = diffDays;
      }
    }
  }

  const rows = Array.isArray(input.historyRows) ? input.historyRows.filter((r) => r && isSkillHistoryRow(r)) : [];
  // Sort newest first while preserving original order if timestamps tie
  const sorted = rows
    .map((r, i) => ({ r, ts: parseRecordTimestamp(r, rows.length - i) }))
    .sort((a, b) => b.ts - a.ts)
    .map((entry) => entry.r);

  let consecutivePassStreak = 0;
  let streakBroken = false;
  let bestAccuracyPct = 0;
  let latestNetWpm = 0;
  let recentQualifiedCount = 0;

  sorted.forEach((row, idx) => {
    const accVal = parsePctOrNum(row.AccuracyPercentage ?? row.accuracyPercentage ?? row.Accuracy ?? row.accuracy);
    const errValRaw = parsePctOrNum(row.ErrorPercentage ?? row.errorPercentage);
    const acc = accVal !== null ? Math.max(0, Math.min(100, Math.round(accVal * 100) / 100)) : (errValRaw !== null ? Math.max(0, 100 - errValRaw) : 0);
    const err = errValRaw !== null ? Math.max(0, errValRaw) : Math.max(0, Math.round((100 - acc) * 100) / 100);
    const wpmRaw = parsePctOrNum(row.NetSpeed ?? row.netSpeed ?? row.AllottedWPM ?? row.WPM ?? row.GrossSpeed ?? row.grossSpeed);
    const wpm = wpmRaw !== null ? Math.max(0, Math.round(wpmRaw * 10) / 10) : 0;

    if (idx === 0) latestNetWpm = wpm;
    if (acc > bestAccuracyPct) bestAccuracyPct = acc;

    const passesGoal = err <= targetCutoffPct && wpm >= minWpm;
    if (passesGoal) {
      recentQualifiedCount += 1;
      if (!streakBroken) consecutivePassStreak += 1;
    } else {
      streakBroken = true;
    }
  });

  const examReadyState: ExamReadinessSummary['examReadyState'] =
    sorted.length === 0 ? 'needs_data' : consecutivePassStreak >= 2 ? 'ready' : 'improving';

  const targetExamLabel =
    spec.key === 'custom' && input.targetExamName && input.targetExamName.trim()
      ? input.targetExamName.trim()
      : spec.shortLabel;

  return {
    targetExamKey: spec.key,
    targetExamLabel,
    daysRemaining,
    hasExamDate,
    isPastDate,
    targetCutoffPct,
    minWpm,
    consecutivePassStreak,
    bestAccuracyPct: Math.round(bestAccuracyPct * 10) / 10,
    latestNetWpm,
    recentQualifiedCount,
    totalEvaluatedCount: sorted.length,
    examReadyState,
  };
}
