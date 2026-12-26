/**
 * SSC Stenographer (Grade C & D) / SSC DEST / High Court Skill Test
 * Full Mistake vs Half Mistake Classifier & Scorecard Aggregator.
 */

export interface SscMistakeCountsInput {
  omission?: number;
  extra?: number;
  spelling?: number;
  wrong?: number;
  para?: number;
  punct?: number;
  capital?: number;
  singularPlural?: number;
  verbForm?: number;
  spacing?: number;
  fullPenalty?: number;
  halfPenalty?: number;
}

export interface SscMistakeRow {
  key: string;
  label: string;
  category: 'full' | 'half';
  rawCount: number;
  penaltyWeight: number;
}

export interface SscMistakeBreakdownResult {
  fullMistakes: number;
  halfMistakes: number;
  halfMistakesAsFull: number;
  weightedMistakes: number;
  totalMasterWords: number;
  sscErrorPercent: number;
  rows: SscMistakeRow[];
}

function nNonNeg(val: unknown): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

export function computeSscMistakeBreakdown(
  counts: SscMistakeCountsInput | null | undefined,
  totalMasterWords: number,
): SscMistakeBreakdownResult {
  const c = counts || {};
  const omission = nNonNeg(c.omission);
  const extra = nNonNeg(c.extra);
  const wrongAndSpelling = nNonNeg(c.spelling) + nNonNeg(c.wrong);
  const para = nNonNeg(c.para);

  const punct = nNonNeg(c.punct);
  const capital = nNonNeg(c.capital);
  const singularPlural = nNonNeg(c.singularPlural);
  const verbForm = nNonNeg(c.verbForm);
  const spacing = nNonNeg(c.spacing);

  const rawFullFromCategories = omission + extra + wrongAndSpelling + para;
  const rawHalfFromCategories = punct + capital + singularPlural + verbForm + spacing;

  const fullMistakes = rawFullFromCategories > 0 ? rawFullFromCategories : nNonNeg(c.fullPenalty);
  const halfMistakes = rawHalfFromCategories > 0 ? rawHalfFromCategories : nNonNeg(c.halfPenalty) * 2;

  const halfMistakesAsFull = Number((halfMistakes * 0.5).toFixed(2));
  const weightedMistakes = Number((fullMistakes + halfMistakes * 0.5).toFixed(2));
  const masterWords = Math.max(0, Math.round(Number(totalMasterWords || 0)));
  const sscErrorPercent =
    masterWords > 0 ? Number(((weightedMistakes / masterWords) * 100).toFixed(2)) : 0;

  const rows: SscMistakeRow[] = [
    { key: 'omission', label: 'Omissions (Skipped Words)', category: 'full', rawCount: omission, penaltyWeight: omission },
    { key: 'extra', label: 'Extra / Added Words', category: 'full', rawCount: extra, penaltyWeight: extra },
    { key: 'wrongSpelling', label: 'Substitutions / Wrong Spelling', category: 'full', rawCount: wrongAndSpelling, penaltyWeight: wrongAndSpelling },
    { key: 'para', label: 'Paragraph Break Errors', category: 'full', rawCount: para, penaltyWeight: para },
    { key: 'punct', label: 'Punctuation Errors', category: 'half', rawCount: punct, penaltyWeight: Number((punct * 0.5).toFixed(2)) },
    { key: 'capital', label: 'Capitalization Errors', category: 'half', rawCount: capital, penaltyWeight: Number((capital * 0.5).toFixed(2)) },
    { key: 'singularPlural', label: 'Singular / Plural Errors', category: 'half', rawCount: singularPlural, penaltyWeight: Number((singularPlural * 0.5).toFixed(2)) },
    { key: 'verbForm', label: 'Verb / Minor Grammar Errors', category: 'half', rawCount: verbForm, penaltyWeight: Number((verbForm * 0.5).toFixed(2)) },
    { key: 'spacing', label: 'Spacing Errors', category: 'half', rawCount: spacing, penaltyWeight: Number((spacing * 0.5).toFixed(2)) },
  ];

  return {
    fullMistakes: Number(fullMistakes.toFixed(2)),
    halfMistakes: Number(halfMistakes.toFixed(2)),
    halfMistakesAsFull,
    weightedMistakes,
    totalMasterWords: masterWords,
    sscErrorPercent,
    rows,
  };
}
