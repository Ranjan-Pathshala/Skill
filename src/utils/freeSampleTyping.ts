/**
 * Pure client-side engine for the pre-login "Try a Free 60s Typing Sample" experience.
 * Zero network calls, zero login required — works 100% statically on GitHub Pages.
 */
import {
  evaluateExamQualification,
  type ExamQualificationResult,
} from './scorecardQualification.ts';

export type SampleTypingLanguage = 'english' | 'hindi';

export interface SampleTypingPassage {
  id: string;
  language: SampleTypingLanguage;
  title: string;
  examStandard: string;
  minWpm: number;
  text: string;
}

export const FREE_SAMPLE_DURATION_SECONDS = 60;

export const FREE_SAMPLE_PASSAGES: Record<SampleTypingLanguage, SampleTypingPassage> = {
  english: {
    id: 'sample-en-1',
    language: 'english',
    title: 'Parliamentary & Administrative Practice',
    examStandard: 'SSC CHSL / CGL Standard (35 WPM)',
    minWpm: 35,
    text: 'Discipline and steady daily practice remain the strongest foundation for every competitive examination. Candidates who focus on accuracy before pushing their speed consistently clear skill tests with calm confidence. Build a habit of typing without looking at the keyboard, keep your posture upright, and maintain a smooth rhythm from the opening line until the final bell rings.',
  },
  hindi: {
    id: 'sample-hi-1',
    language: 'hindi',
    title: 'कार्यालय एवं न्यायालय अभ्यास गद्यांश',
    examStandard: 'Hindi Typing Standard (30 WPM · Unicode)',
    minWpm: 30,
    text: 'नियमित अभ्यास और एकाग्रता किसी भी कौशल परीक्षा में सफलता की सबसे मजबूत कुंजी है। जो अभ्यर्थी गति बढ़ाने से पहले शुद्धता पर ध्यान देते हैं, वे अंतिम परीक्षा में सहजता से उत्तीर्ण होते हैं। बिना कीबोर्ड देखे शांत मन से टाइप करने की आदत बनाएं और प्रत्येक शब्द को स्पष्टता एवं संतुलित लय के साथ पूरा करें।',
  },
};

export interface SampleTypingMetrics {
  language: SampleTypingLanguage;
  typedWordsCount: number;
  correctWordsCount: number;
  errorWordsCount: number;
  typedCharsCount: number;
  grossWpm: number;
  netWpm: number;
  accuracyPct: number;
  errorPct: number;
  elapsedSeconds: number;
  qualification: ExamQualificationResult;
}

function normalizeWords(raw: string): string[] {
  return String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Computes accurate typing speed, accuracy, word errors, and exam qualification
 * using a standard 5-keystroke word gross WPM model plus word-by-word comparison.
 */
export function evaluateSampleTypingAttempt(input: {
  passageText: string;
  typedText: string;
  elapsedSeconds: number;
  language: SampleTypingLanguage;
}): SampleTypingMetrics {
  const language: SampleTypingLanguage = input.language === 'hindi' ? 'hindi' : 'english';
  const passage = FREE_SAMPLE_PASSAGES[language];
  const refWords = normalizeWords(input.passageText || passage.text);
  const typedWords = normalizeWords(input.typedText || '');
  const rawChars = String(input.typedText || '').length;
  const elapsedSeconds = Math.max(1, Math.min(FREE_SAMPLE_DURATION_SECONDS, Math.round(Number(input.elapsedSeconds) || 0)));
  const minutes = elapsedSeconds / 60;

  let correctWordsCount = 0;
  let errorWordsCount = 0;
  for (let i = 0; i < typedWords.length; i++) {
    const refWord = refWords[i];
    if (refWord !== undefined && typedWords[i] === refWord) {
      correctWordsCount += 1;
    } else {
      errorWordsCount += 1;
    }
  }

  const typedWordsCount = typedWords.length;
  const grossWpm = minutes > 0 ? Math.round(((rawChars / 5) / minutes) * 10) / 10 : 0;
  const netWpm = Math.max(0, Math.round((grossWpm - errorWordsCount / minutes) * 10) / 10);
  const accuracyPct = typedWordsCount > 0
    ? Math.round((correctWordsCount / typedWordsCount) * 1000) / 10
    : 0;
  const errorPct = typedWordsCount > 0
    ? Math.round((errorWordsCount / typedWordsCount) * 1000) / 10
    : 100;

  const qualification = evaluateExamQualification({
    examName: language === 'hindi' ? 'Hindi Typing Sample (30 WPM)' : 'English Typing Sample (35 WPM)',
    examCategory: 'typing',
    netWpm,
    grossWpm,
    accuracyPct,
    errorPct,
    minWpmTarget: passage.minWpm,
    passingCutoffPct: 95,
  });

  return {
    language,
    typedWordsCount,
    correctWordsCount,
    errorWordsCount,
    typedCharsCount: rawChars,
    grossWpm,
    netWpm,
    accuracyPct,
    errorPct,
    elapsedSeconds,
    qualification,
  };
}
