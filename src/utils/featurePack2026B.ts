/**
 * Pure, testable helpers for RP Skill Portal feature upgrades (Batch B):
 * #1 Pitman Plate Brightness/Contrast/Invert filters
 * #4 Words Request duplicate-word similarity hint
 * #6 Typing Test Personal Best (PB) banner on passage select
 * #7 Typing 30-Second Warm-Up Sprint stats
 * #10 CBT Header Font-Size quick stepper persistence
 * #11 CBT Scorecard Section-Wise Time vs Accuracy chart rows
 * #14 Video Courses Auto-Play Next Lecture resolver
 * #15 Book Store Quick Price & Format comparison calculator
 */

// ---------------------------------------------------------------------------
// #1 Pitman Plate Brightness, Contrast & Invert Filter
// ---------------------------------------------------------------------------
export interface ImageFilterState {
  brightness: number; // 50..180 (%)
  contrast: number;   // 60..220 (%)
  invert: boolean;
}

export const IMAGE_FILTER_DEFAULTS: ImageFilterState = {
  brightness: 100,
  contrast: 100,
  invert: false,
};

export function clampImageFilterValue(kind: 'brightness' | 'contrast', raw: number): number {
  const n = Number.isFinite(Number(raw)) ? Number(raw) : 100;
  if (kind === 'brightness') return Math.max(50, Math.min(180, Math.round(n)));
  return Math.max(60, Math.min(220, Math.round(n)));
}

export function buildImageFilterCss(state: Partial<ImageFilterState> | null | undefined): string {
  const b = clampImageFilterValue('brightness', state?.brightness ?? 100);
  const c = clampImageFilterValue('contrast', state?.contrast ?? 100);
  const inv = Boolean(state?.invert);
  if (b === 100 && c === 100 && !inv) return 'none';
  const parts = [`brightness(${b}%)`, `contrast(${c}%)`];
  if (inv) parts.push('invert(1)');
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// #4 Words Request Duplicate Warning
// ---------------------------------------------------------------------------
export interface DictionaryWordMatch {
  id: string;
  title: string;
  exact: boolean;
}

export function findSimilarDictionaryWords(
  query: string,
  catalog: Array<{ ID?: string; id?: string; Title?: string; Word?: string }>,
  limit = 5,
): DictionaryWordMatch[] {
  const clean = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (clean.length < 2 || !Array.isArray(catalog)) return [];
  const exact: DictionaryWordMatch[] = [];
  const partial: DictionaryWordMatch[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < catalog.length; i++) {
    const item = catalog[i];
    if (!item) continue;
    const rawTitle = String(item.Title || item.Word || '').trim();
    if (!rawTitle) continue;
    const low = rawTitle.toLowerCase();
    if (seen.has(low)) continue;

    if (low === clean) {
      seen.add(low);
      exact.push({ id: String(item.ID || item.id || ''), title: rawTitle, exact: true });
    } else if (low.startsWith(clean) || low.includes(clean) || (clean.length >= 4 && clean.includes(low) && low.length >= 4)) {
      seen.add(low);
      partial.push({ id: String(item.ID || item.id || ''), title: rawTitle, exact: false });
    }
    if (exact.length + partial.length >= limit * 2) break;
  }

  return [...exact, ...partial].slice(0, limit);
}

// ---------------------------------------------------------------------------
// #6 Typing Test Personal Best (PB) Banner
// ---------------------------------------------------------------------------
export interface PassagePersonalBest {
  attempts: number;
  bestWpm: number;
  bestAccuracy: number;
  minMistakes: number;
  lastDate: string;
}

export function computePassagePersonalBest(
  passageId: string,
  passageTitle: string,
  history: Array<Record<string, unknown>>,
): PassagePersonalBest | null {
  const pid = String(passageId || '').trim().toLowerCase();
  const ptitle = String(passageTitle || '').replace(/^Master\s+Passage:\s*/i, '').trim().toLowerCase();
  if ((!pid && !ptitle) || !Array.isArray(history) || history.length === 0) return null;

  let attempts = 0;
  let bestWpm = 0;
  let bestAccuracy = 0;
  let minMistakes = Number.POSITIVE_INFINITY;
  let lastDate = '';

  for (const h of history) {
    if (!h) continue;
    const hMatId = String(h.materialId || h.MaterialID || '').trim().toLowerCase();
    const hTitle = String(h.PassageTitle || h.passageTitle || '').replace(/^Master\s+Passage:\s*/i, '').trim().toLowerCase();
    const isMatch = (pid && hMatId && hMatId === pid) || (ptitle && hTitle && hTitle === ptitle);
    if (!isMatch) continue;
    attempts += 1;
    const wpm = parseFloat(String(h.NetSpeed ?? h.netSpeed ?? h.GrossSpeed ?? h.grossSpeed ?? 0)) || 0;
    const acc = parseFloat(String(h.AccuracyPercentage ?? h.accuracyPercentage ?? 0)) || 0;
    const mistakes = Number(h.WrongTyped ?? h.wrongTyped ?? h.TotalMistakes ?? 0);
    if (wpm > bestWpm) bestWpm = wpm;
    if (acc > bestAccuracy) bestAccuracy = acc;
    if (Number.isFinite(mistakes) && mistakes >= 0 && mistakes < minMistakes) minMistakes = mistakes;
    const d = String(h.Date || h.date || h.typingDate || '').trim();
    if (d && (!lastDate || d > lastDate)) lastDate = d;
  }

  if (attempts === 0) return null;
  return {
    attempts,
    bestWpm: Number(bestWpm.toFixed(1)),
    bestAccuracy: Number(bestAccuracy.toFixed(1)),
    minMistakes: Number.isFinite(minMistakes) ? minMistakes : 0,
    lastDate,
  };
}

// ---------------------------------------------------------------------------
// #7 Typing Warm-Up 30-Second Quick Sprint
// ---------------------------------------------------------------------------
export const WARMUP_SPRINT_TEXTS: string[] = [
  'The quick brown fox jumps over the lazy dog while steady hands build clean speed and sharp accuracy every single morning.',
  'Good posture and relaxed wrists help every typist maintain a smooth rhythm through long passages without losing focus.',
  'Parliamentary shorthand requires calm concentration, accurate outlines, and crisp typing skills during timed examinations.',
];

export function computeWarmupSprintStats(
  targetText: string,
  typedText: string,
  elapsedSeconds: number,
): { wpm: number; accuracy: number; correctChars: number; totalTyped: number } {
  const target = String(targetText || '');
  const typed = String(typedText || '');
  const len = Math.min(target.length, typed.length);
  let correctChars = 0;
  for (let i = 0; i < len; i++) {
    if (typed[i] === target[i]) correctChars += 1;
  }
  const totalTyped = typed.length;
  const mins = Math.max(elapsedSeconds / 60, 1 / 60);
  const wpm = totalTyped > 0 ? Math.round((correctChars / 5) / mins) : 0;
  const accuracy = totalTyped > 0 ? Math.round((correctChars / totalTyped) * 100) : 100;
  return { wpm, accuracy, correctChars, totalTyped };
}

// ---------------------------------------------------------------------------
// #10 CBT Question Font-Size Quick Stepper
// ---------------------------------------------------------------------------
export const CBT_FONT_SIZE_KEY = 'rp_cbt_font_size_px_v1';

export function clampCbtFontSize(px: number): number {
  const n = Number.isFinite(Number(px)) ? Number(px) : 16;
  return Math.max(13, Math.min(24, Math.round(n)));
}

export function readSavedCbtFontSize(): number {
  try {
    if (typeof localStorage === 'undefined') return 16;
    const raw = Number(localStorage.getItem(CBT_FONT_SIZE_KEY) || '16');
    return Number.isFinite(raw) && raw >= 13 ? clampCbtFontSize(raw) : 16;
  } catch {
    return 16;
  }
}

export function saveCbtFontSize(px: number): number {
  const clamped = clampCbtFontSize(px);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CBT_FONT_SIZE_KEY, String(clamped));
    }
  } catch {
    // ignore storage errors
  }
  return clamped;
}

// ---------------------------------------------------------------------------
// #11 CBT Scorecard Section-Wise Time vs Accuracy Chart
// ---------------------------------------------------------------------------
export interface CbtSectionChartRow {
  section: string;
  accuracyPct: number;
  avgSecPerQuestion: number;
  speedBarPct: number;
}

export function buildCbtSectionChartRows(
  breakdown: Array<{ section?: string; accuracyPct?: number; avgSecPerQuestion?: number }>,
): CbtSectionChartRow[] {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return [];
  const maxSec = Math.max(1, ...breakdown.map((b) => Math.max(0, Number(b?.avgSecPerQuestion || 0))));
  return breakdown.map((b) => {
    const acc = Math.max(0, Math.min(100, Math.round(Number(b?.accuracyPct || 0))));
    const avgSec = Math.max(0, Math.round(Number(b?.avgSecPerQuestion || 0)));
    return {
      section: String(b?.section || 'General').trim() || 'General',
      accuracyPct: acc,
      avgSecPerQuestion: avgSec,
      speedBarPct: avgSec > 0 ? Math.max(8, Math.round((avgSec / maxSec) * 100)) : 0,
    };
  });
}

// ---------------------------------------------------------------------------
// #14 Video Courses Auto-Play Next Lecture
// ---------------------------------------------------------------------------
export const VIDEO_AUTOPLAY_NEXT_KEY = 'rp_video_autoplay_next_v1';

export function findNextVideoLecture<T extends { ID?: string; id?: string; ContentOrUrl?: string; Subtab?: string; subtab?: string }>(
  allVideos: T[],
  currentMatIdOrUrl: string,
): T | null {
  if (!Array.isArray(allVideos) || allVideos.length < 2) return null;
  const key = String(currentMatIdOrUrl || '').trim();
  if (!key) return null;
  const idx = allVideos.findIndex((v) => {
    const vid = String(v?.ID || v?.id || '').trim();
    const vurl = String(v?.ContentOrUrl || '').trim();
    return (vid && vid === key) || (vurl && vurl === key);
  });
  if (idx < 0) return null;
  const curSub = String(allVideos[idx]?.Subtab || allVideos[idx]?.subtab || '').trim().toLowerCase();
  // Prefer next lecture in the same chapter/subtab first
  for (let i = idx + 1; i < allVideos.length; i++) {
    const s = String(allVideos[i]?.Subtab || allVideos[i]?.subtab || '').trim().toLowerCase();
    if (!curSub || s === curSub) return allVideos[i];
  }
  return null;
}

// ---------------------------------------------------------------------------
// #15 Book Store Quick Price & Format Comparison
// ---------------------------------------------------------------------------
export interface BookFormatComparisonOption {
  format: 'physical' | 'virtual' | 'combo';
  label: string;
  price: number;
  savings: number;
  available: boolean;
  note: string;
}

export function buildBookFormatComparison(book: {
  formatType?: string;
  physicalPrice?: number;
  virtualPrice?: number;
  stockQty?: number;
  virtualAvailable?: boolean;
  virtualDownloadable?: boolean;
}): BookFormatComparisonOption[] {
  const fmt = String(book?.formatType || '').toLowerCase();
  const hasPhysical = fmt === 'physical' || fmt === 'both';
  const hasVirtual = fmt === 'virtual' || fmt === 'both';
  const pPrice = Math.max(0, Number(book?.physicalPrice || 0));
  const vPrice = Math.max(0, Number(book?.virtualPrice || 0));
  const pAvail = hasPhysical && Number(book?.stockQty || 0) > 0;
  const vAvail = hasVirtual && book?.virtualAvailable !== false;
  const options: BookFormatComparisonOption[] = [];

  if (hasPhysical) {
    options.push({
      format: 'physical',
      label: 'Physical Print Book',
      price: pPrice,
      savings: 0,
      available: pAvail,
      note: pAvail ? `In stock (${Number(book?.stockQty || 0)} left)` : 'Currently out of stock',
    });
  }
  if (hasVirtual) {
    options.push({
      format: 'virtual',
      label: 'Virtual eBook',
      price: vPrice,
      savings: 0,
      available: vAvail,
      note: book?.virtualDownloadable ? 'Instant reader + watermarked PDF' : 'Instant website reader access',
    });
  }
  if (hasPhysical && hasVirtual && pPrice > 0 && vPrice > 0) {
    const rawSum = pPrice + vPrice;
    const comboSavings = Math.round(rawSum * 0.15);
    options.push({
      format: 'combo',
      label: 'Combo Bundle (Print + eBook)',
      price: Math.max(0, rawSum - comboSavings),
      savings: comboSavings,
      available: pAvail && vAvail,
      note: 'Includes 15% bundle discount',
    });
  }
  return options;
}
