/**
 * Pure diagnostics helpers for SSC Steno, SSC DEST Typing, High Court Skill Tests,
 * Hindi font/IME readiness checks, and strict exam rule overrides.
 */

export interface KdphDestResult {
  keyDepressions: number;
  elapsedMinutes: number;
  kdph: number;
  kdp5: number;
  targetStrokes: number;
  remainingStrokes: number;
  progressPct: number;
  passesTarget: boolean;
}

/**
 * Computes Key Depressions Per Hour (KDPH) and SSC DEST 2000-stroke target readiness.
 */
export function computeKdphAndDestTarget(
  totalKeyDepressions: number,
  elapsedMinutes: number,
  targetStrokes = 2000,
): KdphDestResult {
  const strokes = Math.max(0, Math.round(Number(totalKeyDepressions) || 0));
  const safeMins = Math.max(1 / 60, Number(elapsedMinutes) || 0);
  const safeTarget = Math.max(1, Math.round(Number(targetStrokes) || 2000));
  const kdph = Math.round((strokes / safeMins) * 60);
  const kdp5 = Math.round(strokes / Math.max(1, safeMins / 5));
  const progressPct = Math.min(100, Math.round((strokes / safeTarget) * 1000) / 10);
  const remainingStrokes = Math.max(0, safeTarget - strokes);

  return {
    keyDepressions: strokes,
    elapsedMinutes: Number(safeMins.toFixed(2)),
    kdph,
    kdp5,
    targetStrokes: safeTarget,
    remainingStrokes,
    progressPct,
    passesTarget: strokes >= safeTarget,
  };
}

export type HindiLayoutCheckMode = 'mangal' | 'remington' | 'krutidev';

export interface HindiFontReadinessResult {
  layout: HindiLayoutCheckMode;
  ready: boolean;
  detectedChars: number;
  expectedMinChars: number;
  statusLabel: string;
  hint: string;
}

export const HINDI_SELFCHECK_SAMPLES: Record<
  HindiLayoutCheckMode,
  { label: string; sample: string; altHint: string }
> = {
  mangal: {
    label: 'Mangal InScript (Unicode)',
    sample: 'भारत का संविधान',
    altHint: 'Switch keyboard to Hindi InScript (Win + Space or Alt + Shift) and type Devanagari letters.',
  },
  remington: {
    label: 'Remington Gail (Unicode / Mangal)',
    sample: 'कार्यालय आदेश',
    altHint: 'Turn ON Remington Gail IME (e.g. Hindi Indic Input 3) so keys output Unicode Devanagari.',
  },
  krutidev: {
    label: 'KrutiDev 010 (Legacy Court / SSC)',
    sample: 'Hkkjr dk lafo/kku',
    altHint: 'Keep English keyboard ON and type KrutiDev ASCII keys (e.g. Hkkjr).',
  },
};

export function normalizeHindiLayoutCheckMode(raw: unknown): HindiLayoutCheckMode {
  const low = String(raw ?? '').trim().toLowerCase();
  if (low === 'krutidev') return 'krutidev';
  if (low === 'remington') return 'remington';
  return 'mangal';
}

/**
 * Verifies whether typed input contains valid Devanagari characters (for Mangal InScript
 * or Remington Gail Unicode) or expected KrutiDev ASCII stroke patterns before starting a Hindi exam.
 */
export function checkHindiFontGlyphReadiness(
  typedText: string,
  layout: HindiLayoutCheckMode = 'mangal',
): HindiFontReadinessResult {
  const clean = String(typedText ?? '').trim();
  const mode: HindiLayoutCheckMode = normalizeHindiLayoutCheckMode(layout);

  if (mode === 'mangal' || mode === 'remington') {
    const devanagariMatches = clean.match(/[\u0900-\u097F]/g) || [];
    const latinMatches = clean.match(/[A-Za-z]/g) || [];
    const detectedChars = devanagariMatches.length;
    const isRemington = mode === 'remington';
    const layoutName = isRemington ? 'Remington Gail' : 'Mangal InScript';
    const switchHint = isRemington
      ? 'Switch to Remington Gail Unicode IME (Hindi Indic Input / Mangal Gail) before starting.'
      : 'Press Win + Space or Alt + Shift to switch to Hindi Inscript (Mangal).';

    if (detectedChars >= 4) {
      return {
        layout: mode,
        ready: true,
        detectedChars,
        expectedMinChars: 4,
        statusLabel: `${layoutName} Active & Ready`,
        hint: `${detectedChars} Devanagari glyphs detected cleanly.`,
      };
    }
    if (latinMatches.length >= 2 && detectedChars === 0) {
      return {
        layout: mode,
        ready: false,
        detectedChars: 0,
        expectedMinChars: 4,
        statusLabel: `English Keyboard Detected — Switch to ${layoutName}`,
        hint: switchHint,
      };
    }
    return {
      layout: mode,
      ready: false,
      detectedChars,
      expectedMinChars: 4,
      statusLabel: 'Type Sample Words Above to Verify',
      hint: isRemington
        ? 'Enter at least 4 Devanagari characters using Remington Gail (e.g. कार्यालय).'
        : 'Enter at least 4 Devanagari characters using InScript (e.g. भारत).',
    };
  }

  // KrutiDev mode expects pure ASCII keystrokes (Devanagari IME must be OFF)
  const devanagariMatches = clean.match(/[\u0900-\u097F]/g) || [];
  const asciiMatches = clean.match(/[A-Za-z0-9/;.,'\[\]\-\\=`~!@#$%^&*()_+{}|:"<>?]/g) || [];
  if (devanagariMatches.length > 0) {
    return {
      layout: mode,
      ready: false,
      detectedChars: 0,
      expectedMinChars: 4,
      statusLabel: 'Turn OFF Unicode IME for KrutiDev',
      hint: 'KrutiDev uses English QWERTY keystrokes; switch back to ENG keyboard.',
    };
  }
  if (asciiMatches.length >= 4) {
    return {
      layout: mode,
      ready: true,
      detectedChars: asciiMatches.length,
      expectedMinChars: 4,
      statusLabel: 'KrutiDev ASCII Input Ready',
      hint: `${asciiMatches.length} KrutiDev keystrokes captured cleanly.`,
    };
  }
  return {
    layout: mode,
    ready: false,
    detectedChars: asciiMatches.length,
    expectedMinChars: 4,
    statusLabel: 'Type KrutiDev Sample Keys Above',
    hint: 'Enter at least 4 KrutiDev keystrokes (e.g. Hkkjr).',
  };
}

export interface StrictExamOverrideOptions {
  strictExamLock?: boolean;
  strictPunctuation?: boolean;
}

/**
 * Applies optional student-selected exam discipline overrides on top of a cloned evaluation rule
 * without mutating the admin-defined rule template.
 */
export function applyTypingExamDisciplineOverrides<T extends Record<string, unknown>>(
  baseRule: T,
  opts: StrictExamOverrideOptions = {},
): T & {
  strictExamLockApplied: boolean;
  strictPunctuationApplied: boolean;
} {
  const cloned = { ...baseRule } as Record<string, unknown>;
  const strictLock = Boolean(opts.strictExamLock);
  const strictPunct = Boolean(opts.strictPunctuation);

  if (strictLock) {
    cloned.highlightMode = 'off';
    cloned.showLiveWpm = false;
    cloned.hideLiveWpm = true;
    cloned.liveWpmMode = 'off';
    cloned.copyPasteMode = 'no';
    cloned.copyPasteRestricted = true;
    cloned.funcKeysMode = 'no';
  }
  if (strictPunct) {
    cloned.punctRuleMode = 'all';
  }

  return {
    ...(cloned as T),
    strictExamLockApplied: strictLock,
    strictPunctuationApplied: strictPunct,
  };
}
