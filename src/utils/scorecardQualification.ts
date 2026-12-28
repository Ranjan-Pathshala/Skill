/**
 * Pure Exam Pass / Fail Qualification Evaluator for Typing, Stenography, Pitman & CBT Scorecards.
 * Computes clear benchmark qualification status against SSC / Court / Typing standards and rule cutoffs.
 */

export interface ExamQualificationInput {
  examName?: unknown;
  examCategory?: unknown;
  status?: unknown;
  netWpm?: unknown;
  grossWpm?: unknown;
  accuracyPct?: unknown;
  errorPct?: unknown;
  passingCutoffPct?: unknown;
  marksObtained?: unknown;
  totalMarks?: unknown;
  isCbt?: unknown;
  minWpmTarget?: unknown;
}

export interface ExamQualificationResult {
  qualified: boolean;
  label: 'Qualified' | 'Needs Practice';
  badgeTitle: string;
  benchmarkLabel: string;
  detailText: string;
  requiredMinWpm: number | null;
  maxAllowedErrorPct: number;
  actualWpm: number;
  actualErrorPct: number;
}

function toSafeNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

export function inferSpeedAndErrorBenchmark(input: ExamQualificationInput): {
  benchmarkLabel: string;
  minWpm: number | null;
  maxErrorPct: number;
} {
  const examStr = String(input.examName || '').toLowerCase();
  const catStr = String(input.examCategory || '').toLowerCase();
  const explicitCutoffPct = toSafeNum(input.passingCutoffPct, NaN);
  const cutoffAcc = Number.isFinite(explicitCutoffPct) && explicitCutoffPct > 0 && explicitCutoffPct <= 100
    ? explicitCutoffPct
    : (examStr.includes('grade d') || examStr.includes('80 wpm') ? 90 : 95);
  const defaultMaxError = Math.round(Math.max(0.5, 100 - cutoffAcc) * 100) / 100;

  const explicitMinWpm = toSafeNum(input.minWpmTarget, NaN);
  if (Number.isFinite(explicitMinWpm) && explicitMinWpm > 0) {
    return {
      benchmarkLabel: `Target ${explicitMinWpm} WPM · Max ${defaultMaxError}% Error`,
      minWpm: explicitMinWpm,
      maxErrorPct: defaultMaxError,
    };
  }

  if (input.isCbt || catStr === 'cbt' || examStr.includes('cbt')) {
    const cbtCutoff = Number.isFinite(explicitCutoffPct) && explicitCutoffPct > 0 ? explicitCutoffPct : 40;
    return {
      benchmarkLabel: `CBT Cutoff (${cbtCutoff}% Marks)`,
      minWpm: null,
      maxErrorPct: Math.round(Math.max(0, 100 - cbtCutoff) * 100) / 100,
    };
  }

  if (/\b120\b|parliament|reporter/i.test(examStr)) {
    return {
      benchmarkLabel: `120 WPM Stenography Standard · Max ${defaultMaxError}% Error`,
      minWpm: 120,
      maxErrorPct: defaultMaxError,
    };
  }

  if (/\b100\b|grade\s*c\b/i.test(examStr)) {
    return {
      benchmarkLabel: `SSC Grade C Standard (100 WPM · Max ${defaultMaxError}% Error)`,
      minWpm: 100,
      maxErrorPct: defaultMaxError,
    };
  }

  if (/\b80\b|grade\s*d\b|ssc\s*steno/i.test(examStr)) {
    return {
      benchmarkLabel: `SSC Grade D Standard (80 WPM · Max ${defaultMaxError}% Error)`,
      minWpm: 80,
      maxErrorPct: defaultMaxError,
    };
  }

  if (/\bhindi\b|kruti|mangal|remington|inscript/i.test(examStr)) {
    return {
      benchmarkLabel: `Hindi Typing Standard (30 WPM · Max ${defaultMaxError}% Error)`,
      minWpm: 30,
      maxErrorPct: defaultMaxError,
    };
  }

  if (catStr === 'audio' || examStr.includes('audio') || examStr.includes('dictation') || examStr.includes('steno')) {
    return {
      benchmarkLabel: `Stenography Accuracy Cutoff (${cutoffAcc}% Accuracy / Max ${defaultMaxError}% Error)`,
      minWpm: null,
      maxErrorPct: defaultMaxError,
    };
  }

  if (catStr === 'pitman' || examStr.includes('pitman') || catStr === 'learning' || examStr.includes('learning')) {
    return {
      benchmarkLabel: `Practice Accuracy Cutoff (${cutoffAcc}% Accuracy)`,
      minWpm: null,
      maxErrorPct: defaultMaxError,
    };
  }

  // Standard English Typing Test (SSC CHSL / CGL / Court 35 WPM)
  return {
    benchmarkLabel: `English Typing Standard (35 WPM · Max ${defaultMaxError}% Error)`,
    minWpm: 35,
    maxErrorPct: defaultMaxError,
  };
}

export function evaluateExamQualification(input: ExamQualificationInput): ExamQualificationResult {
  const statusUpper = String(input.status || '').trim().toUpperCase();
  const isCbt = Boolean(input.isCbt || String(input.examCategory || '').toLowerCase() === 'cbt');
  const actualWpm = Math.max(0, Math.round(toSafeNum(input.netWpm, toSafeNum(input.grossWpm, 0)) * 100) / 100);

  let actualErrorPct = toSafeNum(input.errorPct, NaN);
  const accPct = toSafeNum(input.accuracyPct, NaN);
  if (!Number.isFinite(actualErrorPct) || actualErrorPct < 0) {
    actualErrorPct = Number.isFinite(accPct) ? Math.max(0, Math.round((100 - accPct) * 100) / 100) : 100;
  } else {
    actualErrorPct = Math.round(actualErrorPct * 100) / 100;
  }

  const benchmark = inferSpeedAndErrorBenchmark(input);

  if (isCbt) {
    const marksObt = toSafeNum(input.marksObtained, 0);
    const totalMarks = Math.max(0, toSafeNum(input.totalMarks, 0));
    const scorePct = totalMarks > 0 ? Math.round((marksObt / totalMarks) * 10000) / 100 : (Number.isFinite(accPct) ? accPct : 0);
    const cutoff = toSafeNum(input.passingCutoffPct, 40) || 40;
    const rulePassed = statusUpper === 'PASSED' || (statusUpper !== 'FAILED' && scorePct >= cutoff);
    return {
      qualified: rulePassed,
      label: rulePassed ? 'Qualified' : 'Needs Practice',
      badgeTitle: rulePassed ? 'Exam Qualified' : 'Needs Practice',
      benchmarkLabel: benchmark.benchmarkLabel,
      detailText: `${scorePct.toFixed(1)}% score vs ${cutoff}% qualifying cutoff`,
      requiredMinWpm: null,
      maxAllowedErrorPct: benchmark.maxErrorPct,
      actualWpm: 0,
      actualErrorPct: Math.max(0, Math.round((100 - scorePct) * 100) / 100),
    };
  }

  const rulePassed = statusUpper === 'PASSED' || (statusUpper !== 'FAILED' && actualErrorPct <= benchmark.maxErrorPct);
  const speedPassed = benchmark.minWpm === null ? true : actualWpm >= benchmark.minWpm;
  const errorPassed = actualErrorPct <= benchmark.maxErrorPct;
  const qualified = Boolean(rulePassed && speedPassed && errorPassed);

  const reasons: string[] = [];
  if (!errorPassed || !rulePassed) {
    reasons.push(`Error ${actualErrorPct.toFixed(2)}% (limit ≤ ${benchmark.maxErrorPct}%)`);
  }
  if (!speedPassed && benchmark.minWpm !== null) {
    reasons.push(`Speed ${actualWpm} WPM (target ≥ ${benchmark.minWpm} WPM)`);
  }

  const detailText = qualified
    ? (benchmark.minWpm !== null
        ? `Meets ≥ ${benchmark.minWpm} WPM & ≤ ${benchmark.maxErrorPct}% error (${actualWpm} WPM · ${actualErrorPct.toFixed(2)}% error)`
        : `Meets ≤ ${benchmark.maxErrorPct}% error limit (${actualErrorPct.toFixed(2)}% error)`)
    : reasons.join(' · ');

  return {
    qualified,
    label: qualified ? 'Qualified' : 'Needs Practice',
    badgeTitle: qualified ? 'Exam Qualified' : 'Needs Practice',
    benchmarkLabel: benchmark.benchmarkLabel,
    detailText,
    requiredMinWpm: benchmark.minWpm,
    maxAllowedErrorPct: benchmark.maxErrorPct,
    actualWpm,
    actualErrorPct,
  };
}
