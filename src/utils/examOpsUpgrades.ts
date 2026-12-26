/**
 * SSC / High Court Exam Diagnostics, Mistake Pattern Analytics,
 * and Shorthand Pad Review Quick Remark Templates.
 */

export type MistakePatternKey =
  | 'omission'
  | 'extra_word'
  | 'capitalization'
  | 'punctuation'
  | 'hindi_matra'
  | 'spelling';

export interface MistakeTokenPair {
  expected?: string;
  typed?: string;
  type?: string;
}

export interface MistakePatternSummary {
  totalMistakes: number;
  counts: Record<MistakePatternKey, number>;
  topPattern: MistakePatternKey | 'none';
  topAdvice: string;
}

const PATTERN_ADVICE: Record<MistakePatternKey | 'none', string> = {
  omission: 'Focus on reading back lines steadily before typing to reduce skipped words.',
  extra_word: 'Avoid repeating or inserting filler words; double-check short phrases.',
  capitalization: 'Practice Shift-key discipline for proper nouns and sentence starts.',
  punctuation: 'Review comma, full-stop, and hyphen spacing rules for SSC/High Court exams.',
  hindi_matra: 'Drill chhoti/badi matra, half-letters, and chandrabindu in Remington/KrutiDev.',
  spelling: 'Send recurring misspelled words to your Weak Vault for 5x mastery drills.',
  none: 'Great consistency! Keep maintaining your daily speed & accuracy target.',
};

function hasDevanagari(str: string): boolean {
  return /[\u0900-\u097F]/.test(str);
}

function stripPunctuation(str: string): string {
  return str.replace(/[.,;:!?'"“”‘’()[\]{}\-–—/\\]/g, '');
}

export function classifyMistakePattern(pair: MistakeTokenPair): MistakePatternKey {
  const exp = String(pair.expected || '').trim();
  const typ = String(pair.typed || '').trim();
  const kind = String(pair.type || '').toLowerCase();

  if (kind.includes('omit') || (exp && !typ)) return 'omission';
  if (kind.includes('extra') || kind.includes('add') || (!exp && typ)) return 'extra_word';

  if (exp && typ && exp.toLowerCase() === typ.toLowerCase() && exp !== typ) {
    return 'capitalization';
  }

  if (exp && typ) {
    const expNoP = stripPunctuation(exp).toLowerCase();
    const typNoP = stripPunctuation(typ).toLowerCase();
    if (expNoP && expNoP === typNoP) {
      return 'punctuation';
    }
    if (hasDevanagari(exp) || hasDevanagari(typ)) {
      const expBase = exp.replace(/[\u0901-\u0903\u093C-\u094D\u0951-\u0954]/g, '');
      const typBase = typ.replace(/[\u0901-\u0903\u093C-\u094D\u0951-\u0954]/g, '');
      if (expBase === typBase) return 'hindi_matra';
    }
  }

  return 'spelling';
}

export function summarizeMistakePatterns(pairs: MistakeTokenPair[]): MistakePatternSummary {
  const counts: Record<MistakePatternKey, number> = {
    omission: 0,
    extra_word: 0,
    capitalization: 0,
    punctuation: 0,
    hindi_matra: 0,
    spelling: 0,
  };

  for (const p of pairs || []) {
    const k = classifyMistakePattern(p);
    counts[k] += 1;
  }

  const totalMistakes = Object.values(counts).reduce((a, b) => a + b, 0);
  let topPattern: MistakePatternKey | 'none' = 'none';
  let topCount = 0;
  for (const [k, v] of Object.entries(counts) as [MistakePatternKey, number][]) {
    if (v > topCount) {
      topCount = v;
      topPattern = k;
    }
  }

  return {
    totalMistakes,
    counts,
    topPattern,
    topAdvice: PATTERN_ADVICE[topPattern],
  };
}

export interface KeyboardReadinessReport {
  ok: boolean;
  warnings: string[];
  checks: Array<{ label: string; ok: boolean; detail: string }>;
}

export function evaluateKeyboardReadiness(input: {
  layout: string;
  capsLockOn?: boolean;
  browserZoomPct?: number;
  hindiFontAvailable?: boolean;
}): KeyboardReadinessReport {
  const layout = String(input.layout || 'english').toLowerCase();
  const warnings: string[] = [];
  const checks: KeyboardReadinessReport['checks'] = [];

  const capsOk = !input.capsLockOn;
  checks.push({
    label: 'Caps Lock',
    ok: capsOk,
    detail: capsOk ? 'Off (Ready)' : 'ON — turn off Caps Lock before typing',
  });
  if (!capsOk) warnings.push('Caps Lock is ON.');

  const zoom = Number(input.browserZoomPct || 100);
  const zoomOk = zoom >= 90 && zoom <= 115;
  checks.push({
    label: 'Browser Zoom',
    ok: zoomOk,
    detail: zoomOk ? `${zoom}% (Optimal)` : `${zoom}% — reset zoom to 100% (Ctrl+0)`,
  });
  if (!zoomOk) warnings.push(`Browser zoom is ${zoom}%. Reset to 100% for exam alignment.`);

  const isHindi = layout.includes('kruti') || layout.includes('remington') || layout.includes('inscript') || layout.includes('hindi');
  if (isHindi) {
    const fontOk = input.hindiFontAvailable !== false;
    checks.push({
      label: 'Hindi Font / Layout',
      ok: fontOk,
      detail: fontOk ? 'Ready for Hindi exam layout' : 'Hindi font missing — switch to built-in keymap or install KrutiDev/Mangal',
    });
    if (!fontOk) warnings.push('Hindi font not detected on this device.');
  }

  return {
    ok: warnings.length === 0,
    warnings,
    checks,
  };
}

export const SHORTHAND_QUICK_REMARKS: string[] = [
  'Clear strokes and neat spacing. Good work — keep practicing speed!',
  'Revise vowel placement and curved stroke angles on highlighted words.',
  'Several outlines are too large/loose; practice compact 5x drills.',
  'Please re-upload a clearer, well-lit straight photo of your notebook page.',
  'Focus on phrasing joining consistency for 80–100 WPM passages.',
];
