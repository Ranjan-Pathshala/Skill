/**
 * CBT Arena Bilingual (EN / हिंदी / BOTH) Display & Section Negative Marks Analytics Helpers.
 */

export type CbtLanguageMode = 'EN' | 'HI' | 'BOTH';

export interface CbtQuestionDisplayResult {
  mode: CbtLanguageMode;
  hasHindiVariant: boolean;
  stemPrimary: string;
  stemSecondary: string;
  passagePrimary: string;
  passageSecondary: string;
  options: Array<{
    index: number;
    primary: string;
    secondary: string;
  }>;
}

export interface CbtSectionNegativeMarksRow {
  sectionName: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracyPct: number;
  negativeMarksLost: number;
  timeSec: number;
  avgSecPerQ: number;
}

export function normalizeCbtLanguageMode(raw: unknown): CbtLanguageMode {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'HI' || s === 'HINDI') return 'HI';
  if (s === 'BOTH' || s === 'BILINGUAL') return 'BOTH';
  return 'EN';
}

export function nextCbtLanguageMode(current: unknown): CbtLanguageMode {
  const cur = normalizeCbtLanguageMode(current);
  if (cur === 'EN') return 'HI';
  if (cur === 'HI') return 'BOTH';
  return 'EN';
}

export function getCbtLanguageButtonLabel(mode: CbtLanguageMode): string {
  if (mode === 'HI') return 'हिंदी · Click for Both';
  if (mode === 'BOTH') return 'EN + हिंदी · Click for EN';
  return 'EN · Click for हिंदी';
}

export function formatCbtQuestionDisplay(
  q: Record<string, any> | null | undefined,
  rawMode: unknown,
): CbtQuestionDisplayResult {
  const mode = normalizeCbtLanguageMode(rawMode);
  const item = q || {};
  const qEn = String(item.q || item.question || '').trim();
  const qHi = String(item.qHi || item.questionHi || '').trim();
  const pEn = String(item.passage || item.para || item.direction || '').trim();
  const pHi = String(item.passageHi || item.paraHi || item.directionHi || '').trim();

  const optsEn: string[] = Array.isArray(item.options) ? item.options.map((v) => String(v ?? '')) : [];
  const optsHi: string[] = Array.isArray(item.optionsHi) ? item.optionsHi.map((v) => String(v ?? '')) : [];

  const hasHindiVariant = Boolean(qHi || pHi || optsHi.some((v) => v.trim().length > 0));

  let stemPrimary = qEn;
  let stemSecondary = '';
  let passagePrimary = pEn;
  let passageSecondary = '';

  if (mode === 'HI') {
    stemPrimary = qHi || qEn;
    passagePrimary = pHi || pEn;
  } else if (mode === 'BOTH') {
    stemPrimary = qEn || qHi;
    stemSecondary = qHi && qHi !== stemPrimary ? qHi : '';
    passagePrimary = pEn || pHi;
    passageSecondary = pHi && pHi !== passagePrimary ? pHi : '';
  }

  const maxOpts = Math.max(optsEn.length, optsHi.length);
  const options: Array<{ index: number; primary: string; secondary: string }> = [];
  for (let i = 0; i < maxOpts; i++) {
    const oEn = String(optsEn[i] ?? '').trim();
    const oHi = String(optsHi[i] ?? '').trim();
    if (mode === 'HI') {
      options.push({ index: i, primary: oHi || oEn, secondary: '' });
    } else if (mode === 'BOTH') {
      options.push({ index: i, primary: oEn || oHi, secondary: oHi && oHi !== oEn ? oHi : '' });
    } else {
      options.push({ index: i, primary: oEn || oHi, secondary: '' });
    }
  }

  return {
    mode,
    hasHindiVariant,
    stemPrimary,
    stemSecondary,
    passagePrimary,
    passageSecondary,
    options,
  };
}

export function enrichCbtSectionBreakdownWithNegativeMarks(
  sections: Array<{
    name?: string;
    startIdx?: number;
    endIdx?: number;
  }>,
  questions: Array<Record<string, any>>,
  answerMap: Record<number, number | undefined> | Array<number | undefined>,
  negMarksPerWrong: number,
  secTimeMap: Record<string, number> = {},
): CbtSectionNegativeMarksRow[] {
  const safeNeg = Math.max(0, Number(negMarksPerWrong || 0) || 0);
  const qList = Array.isArray(questions) ? questions : [];
  const secList =
    Array.isArray(sections) && sections.length > 0
      ? sections
      : [{ name: 'Full Test', startIdx: 0, endIdx: Math.max(0, qList.length - 1) }];

  return secList.map((sec) => {
    const secName = String(sec.name || 'Section').trim() || 'Section';
    const startIdx = Math.max(0, Number(sec.startIdx ?? 0));
    const endIdx = Math.min(qList.length - 1, Number(sec.endIdx ?? qList.length - 1));

    let totalQuestions = 0;
    let attempted = 0;
    let correct = 0;
    let wrong = 0;

    for (let i = startIdx; i <= endIdx && i < qList.length; i++) {
      totalQuestions++;
      const chosen = (answerMap as any)?.[i];
      if (chosen !== undefined && chosen !== null && chosen !== -1) {
        attempted++;
        const ansIdx = Number(qList[i]?.ans ?? qList[i]?.correctIdx ?? -1);
        if (Number(chosen) === ansIdx) {
          correct++;
        } else {
          wrong++;
        }
      }
    }

    const unattempted = Math.max(0, totalQuestions - attempted);
    const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const negativeMarksLost = Number((wrong * safeNeg).toFixed(2));
    const timeSec = Math.max(0, Number(secTimeMap[secName] || 0));
    const avgSecPerQ = totalQuestions > 0 ? Math.round(timeSec / totalQuestions) : 0;

    return {
      sectionName: secName,
      totalQuestions,
      attempted,
      correct,
      wrong,
      unattempted,
      accuracyPct,
      negativeMarksLost,
      timeSec,
      avgSecPerQ,
    };
  });
}
