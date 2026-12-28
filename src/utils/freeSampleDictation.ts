/**
 * Lightweight, zero-media-download 30-second audio dictation preview engine.
 * Designed to be dynamically imported on user click so initial page load stays 0 KB heavier.
 */

export type DictationPreviewLanguage = 'english' | 'hindi';
export type DictationPreviewSpeed = 60 | 80 | 100;

export const DICTATION_PREVIEW_SECONDS = 30;

export interface DictationPreviewPassage {
  id: string;
  language: DictationPreviewLanguage;
  label: string;
  examStandard: string;
  text: string;
}

export const DICTATION_PREVIEW_PASSAGES: Record<DictationPreviewLanguage, DictationPreviewPassage> = {
  english: {
    id: 'preview-en-dictation',
    language: 'english',
    label: 'English Shorthand Dictation',
    examStandard: 'SSC Steno / High Court Preview · 30 Seconds',
    text:
      'Sir, I am grateful for this opportunity to place before the House a brief report on public skill development. Consistent daily practice, clear shorthand outlines, and calm accuracy during transcription remain the strongest foundation for every aspiring candidate.',
  },
  hindi: {
    id: 'preview-hi-dictation',
    language: 'hindi',
    label: 'Hindi Shorthand Dictation',
    examStandard: 'हिंदी आशुलिपि अभ्यास पूर्वावलोकन · 30 सेकंड',
    text:
      'महोदय, आज इस महत्वपूर्ण विषय पर विचार करते हुए यह स्पष्ट है कि नियमित अभ्यास, शुद्ध वर्तनी और समय प्रबंधन के बिना किसी भी कौशल परीक्षा में उत्कृष्ट सफलता प्राप्त करना संभव नहीं होता।',
  },
};

export function splitDictationPreviewWords(text: string): string[] {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function getDictationWordIntervalMs(wpm: DictationPreviewSpeed): number {
  const safeWpm = wpm === 60 || wpm === 100 ? wpm : 80;
  return Math.max(420, Math.round(60000 / safeWpm));
}

export function getSpeechRateForDictationWpm(wpm: DictationPreviewSpeed): number {
  if (wpm === 60) return 0.78;
  if (wpm === 100) return 1.12;
  return 0.94;
}

export function pickDictationVoice(
  voices: SpeechSynthesisVoice[],
  language: DictationPreviewLanguage,
): SpeechSynthesisVoice | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  if (language === 'hindi') {
    return (
      voices.find((v) => /^hi(-|_)/i.test(v.lang)) ||
      voices.find((v) => /hindi/i.test(v.name)) ||
      null
    );
  }
  return (
    voices.find((v) => /^en-IN/i.test(v.lang)) ||
    voices.find((v) => /^en-(GB|US)/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}
