/**
 * Pure, unit-testable enterprise helpers for RP Skill | Ranjan Pathshala.
 * Covers scorecard error reconciliation, clean date formatting, universal PDF/Video
 * source normalization (Google Drive, GitHub, Govt portals, YouTube), Telegram HTML
 * sanitization, combo bundle discounts, GST invoice math, percentile ranking,
 * CBT section-wise time analytics, coupon analytics, and low-stock alerts.
 */

export interface ScorecardErrorInput {
  fullMistakes?: number | string | null;
  halfMistakes?: number | string | null;
  totalErrors?: number | string | null;
  totalWeightedMistakes?: number | string | null;
}

export interface ReconciledScorecardErrors {
  fullMistakes: number;
  halfMistakes: number;
  totalWeightedMistakes: number;
  displayLabel: string;
}

/**
 * Reconciles full, half, and total weighted mistakes so PDF scorecards never display
 * contradictory numbers like `127 (F:129/H:38)`.
 */
export function reconcileScorecardErrors(input: ScorecardErrorInput): ReconciledScorecardErrors {
  const fullRaw = Number(input.fullMistakes ?? 0);
  const halfRaw = Number(input.halfMistakes ?? 0);
  const full = Number.isFinite(fullRaw) && fullRaw >= 0 ? Math.round(fullRaw * 100) / 100 : 0;
  const half = Number.isFinite(halfRaw) && halfRaw >= 0 ? Math.round(halfRaw * 100) / 100 : 0;
  const hasBreakdown = full > 0 || half > 0;

  let total = 0;
  if (hasBreakdown) {
    total = Math.round((full + half * 0.5) * 100) / 100;
  } else {
    const weightedRaw = Number(input.totalWeightedMistakes ?? input.totalErrors ?? 0);
    total = Number.isFinite(weightedRaw) && weightedRaw >= 0 ? Math.round(weightedRaw * 100) / 100 : 0;
  }

  const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
  return {
    fullMistakes: full,
    halfMistakes: half,
    totalWeightedMistakes: total,
    displayLabel: `${fmtNum(total)} (F:${fmtNum(full)} / H:${fmtNum(half)})`,
  };
}

/**
 * Formats any timestamp (ISO string, Date, or raw Sheets Date.toString() containing
 * `GMT+0530 (India Standard Time)`) into a clean human-readable format like
 * `10 Dec 2026, 02:22 PM`.
 */
export function formatCleanSubmissionTimestamp(raw: unknown): string {
  if (raw === null || raw === undefined) return '-';
  const s = String(raw).trim();
  if (!s || s === '-') return '-';

  // Strip embedded verbose timezone suffix if already human-formatted
  const cleaned = s.replace(/\s*GMT[+-]\d{4}\s*\([^)]*\)/gi, '').trim();
  const hasExplicitTz = /GMT[+-]\d{4}|Z$|[+-]\d{2}:?\d{2}$/i.test(s);
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(cleaned)
    ? cleaned.replace(' ', 'T')
    : s;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) {
    return cleaned || '-';
  }

  if (hasExplicitTz) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).formatToParts(dt);
      const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
      const dayPeriod = get('dayPeriod').toUpperCase();
      return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} ${dayPeriod}`;
    } catch (_) {
      // Fallback to local date parts below
    }
  }

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mmm = months[dt.getMonth()];
  const yyyy = dt.getFullYear();
  let hours = dt.getHours();
  const mins = String(dt.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy}, ${hh}:${mins} ${ampm}`;
}

export function extractPureDurationLabel(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s === '-' || /^undefined$/i.test(s) || /^null$/i.test(s) || /^auto$/i.test(s) || /^nan\b/i.test(s)) return '-';
  let cleaned = s.replace(/\s*\(Submitted\s+at[^)]*\)/gi, '').trim();
  const autoMatch = cleaned.match(/^Auto\s*\(([^)]+?)\)$/i);
  if (autoMatch && autoMatch[1]) {
    cleaned = autoMatch[1].replace(/\s*User\s+Time\b/gi, '').trim();
  }
  if (!cleaned || /^auto$/i.test(cleaned) || /^nan\b/i.test(cleaned)) return '-';
  cleaned = cleaned.replace(/^(\d+(?:\.\d+)?)\s*mins?\b/i, '$1 Mins');
  return cleaned || '-';
}

export function formatSingleSubmissionDateTime(
  rawDate?: unknown,
  rawSubTime?: unknown,
  rawFallbackTs?: unknown
): string {
  const cleanField = (v: unknown): string => {
    const s = String(v ?? '').trim();
    if (!s || s === '-' || s === 'undefined' || s === 'null') return '';
    return s.replace(/\s*GMT[+-]\d{4}\s*\([^)]*\)/gi, '').trim();
  };

  let subStr = cleanField(rawSubTime);
  const subInsideMatch = subStr.match(/\(Submitted\s+at\s+([^)]+)\)/i);
  if (subInsideMatch && subInsideMatch[1]) {
    subStr = subInsideMatch[1].trim();
  } else if (/^\d+(?:\.\d+)?\s*(?:m|min|mins|s|sec|secs)\b/i.test(subStr) && !/\b(?:am|pm)\b/i.test(subStr)) {
    subStr = '';
  }

  const fbStr = cleanField(rawFallbackTs);
  if (fbStr && (/\d{4}-\d{2}-\d{2}/.test(fbStr) || /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(fbStr)) && /\d{1,2}:\d{2}/.test(fbStr)) {
    const formattedFb = formatCleanSubmissionTimestamp(fbStr);
    if (formattedFb && formattedFb !== '-') return formattedFb;
  }

  const dateStr = cleanField(rawDate);
  const hasFullDateInSub = Boolean(
    subStr && (/\d{4}/.test(subStr) || /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(subStr) || /\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(subStr))
  );
  if (hasFullDateInSub) {
    const formattedSub = formatCleanSubmissionTimestamp(subStr);
    return formattedSub !== '-' ? formattedSub : subStr;
  }

  let datePart = dateStr;
  if (datePart && (/^\d{4}-\d{2}-\d{2}/.test(datePart) || datePart.includes('T'))) {
    const parsedD = new Date(/^\d{4}-\d{2}-\d{2}$/.test(datePart) ? `${datePart}T12:00:00` : datePart);
    if (!Number.isNaN(parsedD.getTime())) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      datePart = `${String(parsedD.getDate()).padStart(2, '0')} ${months[parsedD.getMonth()]} ${parsedD.getFullYear()}`;
    }
  }

  if (datePart && subStr) {
    return `${datePart}, ${subStr}`;
  }
  return datePart || subStr || '-';
}

export interface RepeatedMistakeWordEntry {
  word: string;
  count: number;
  categories: string[];
}

export interface TopMistakeSummaryInput {
  matchingWords?: number | string;
  totalWordsMaterial?: number | string;
  spellingWordsCount?: number | string;
  wrongWordsCount?: number | string;
  wordsLeftCount?: number | string;
  extraWordsCount?: number | string;
  verbFormCount?: number | string;
  singularPluralCount?: number | string;
  capitalErrorCount?: number | string;
  totalPunctErrorCount?: number | string;
  multiMistakeWords?: Array<{ word?: string; count?: number }> | Record<string, number> | null;
  repeatedMistakeWordsList?: Array<{ word?: string; count?: number; categories?: string[] }> | null;
  sectionWiseMistakeDetails?: {
    spellingErrors?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    wrongWords?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    omittedWords?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    extraWords?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean; entryKind?: string }>;
    verbErrors?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    singularPlural?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    capitalErrors?: Array<{ refWord?: string; userWord?: string; isSecondaryOnly?: boolean }>;
    punctErrors?: Array<{ refWord?: string; userWord?: string; subType?: string; isSecondaryOnly?: boolean }>;
    multiMistakeWords?: Array<{ refWord?: string; userWord?: string; countedLabel?: string; skippedLabels?: string[] }>;
  } | null;
}

export function computeTopMistakeAndAccuracySummary(input: TopMistakeSummaryInput = {}) {
  const num = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  const accurateWordsCount = num(input.matchingWords);
  const totalMasterWords = Math.max(accurateWordsCount, num(input.totalWordsMaterial));
  const accurateWordsPct = totalMasterWords > 0
    ? `${Math.min(100, Math.round((accurateWordsCount / totalMasterWords) * 1000) / 10)}%`
    : '0%';

  const categories = [
    { label: 'Spelling', count: num(input.spellingWordsCount) },
    { label: 'Wrong (Extra Rule)', count: num(input.wrongWordsCount) },
    { label: 'Words Omitted', count: num(input.wordsLeftCount) },
    { label: 'Extra Words', count: num(input.extraWordsCount) },
    { label: 'Verb Form', count: num(input.verbFormCount) },
    { label: 'Singular / Plural', count: num(input.singularPluralCount) },
    { label: 'Capitalization', count: num(input.capitalErrorCount) },
    { label: 'Punctuation', count: num(input.totalPunctErrorCount) },
  ];
  const totalMistakeWordsCount = categories.reduce((acc, c) => acc + c.count, 0);

  // "Highest mistake words" strictly contains ONLY words in which a lower mistake was skipped
  // (i.e. 2+ simultaneous mistakes on that SAME single word occurrence inside multiMistakeWords).
  // Separate occurrences of the same word across different positions are NOT merged into this count.
  const wordFreq = new Map<string, number>();
  const wordCategories = new Map<string, Set<string>>();
  const cleanWordKey = (raw: unknown) => String(raw || '')
    .replace(/^[^a-zA-Z0-9\u0900-\u097F]+|[^a-zA-Z0-9\u0900-\u097F]+$/g, '')
    .trim()
    .toLowerCase();
  const addWordCategory = (key: string, cat: string) => {
    if (!key || !cat) return;
    let set = wordCategories.get(key);
    if (!set) {
      set = new Set<string>();
      wordCategories.set(key, set);
    }
    set.add(cat);
  };

  const details = input.sectionWiseMistakeDetails;
  if (details && typeof details === 'object') {
    const mmList = details.multiMistakeWords;
    if (Array.isArray(mmList)) {
      for (const mm of mmList) {
        const refCandidate = String(mm?.refWord || '').trim();
        const userCandidate = String(mm?.userWord || '').trim();
        const chosen = (refCandidate && !refCandidate.startsWith('(')) ? refCandidate : userCandidate;
        if (!chosen || chosen.startsWith('(')) continue;
        const key = cleanWordKey(chosen);
        if (!key) continue;
        const skippedArr = Array.isArray(mm?.skippedLabels) ? mm.skippedLabels.filter(Boolean) : [];
        if (skippedArr.length === 0) continue;
        const totalOnWord = 1 + skippedArr.length;
        wordFreq.set(key, Math.max(wordFreq.get(key) || 0, totalOnWord));
        if (mm?.countedLabel) addWordCategory(key, String(mm.countedLabel).trim());
        skippedArr.forEach((lbl) => addWordCategory(key, `Skipped: ${String(lbl).trim()}`));
      }
    }
  } else if (Array.isArray(input.repeatedMistakeWordsList) && input.repeatedMistakeWordsList.length > 0) {
    for (const entry of input.repeatedMistakeWordsList) {
      const key = cleanWordKey(entry?.word);
      const cnt = num(entry?.count);
      if (key && cnt >= 2) {
        wordFreq.set(key, Math.max(wordFreq.get(key) || 0, cnt));
        if (Array.isArray(entry?.categories)) {
          entry.categories.forEach((cat) => addWordCategory(key, String(cat || '').trim()));
        }
      }
    }
  } else if (input.multiMistakeWords) {
    if (Array.isArray(input.multiMistakeWords)) {
      for (const entry of input.multiMistakeWords) {
        const key = cleanWordKey(entry?.word);
        const cnt = num(entry?.count);
        if (key && cnt >= 2) wordFreq.set(key, Math.max(wordFreq.get(key) || 0, cnt));
      }
    } else if (typeof input.multiMistakeWords === 'object') {
      for (const [rawKey, rawCnt] of Object.entries(input.multiMistakeWords)) {
        const key = cleanWordKey(rawKey);
        const cnt = num(rawCnt);
        if (key && cnt >= 2) wordFreq.set(key, Math.max(wordFreq.get(key) || 0, cnt));
      }
    }
  }

  const repeatedEntries = Array.from(wordFreq.entries())
    .filter(([, cnt]) => cnt >= 2)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));

  const repeatedMistakeWordsList: RepeatedMistakeWordEntry[] = repeatedEntries.map(([word, count]) => ({
    word,
    count,
    categories: Array.from(wordCategories.get(word) || []),
  }));

  const highestMistakeWordsCount = repeatedEntries.length;
  const topWordsList = repeatedEntries.slice(0, 3).map(([w, cnt]) => `${w} (${cnt}x)`);
  const remainingRepeated = Math.max(0, highestMistakeWordsCount - topWordsList.length);
  const highestMistakeCategoryLabel = highestMistakeWordsCount > 0
    ? `${topWordsList.join(', ')}${remainingRepeated > 0 ? ` +${remainingRepeated} more` : ''}`
    : '0 Words (No lower mistake skipped)';
  const topRepeatedMistakeWords = repeatedEntries.length > 0
    ? repeatedEntries.slice(0, 5).map(([w, cnt]) => `${w} (${cnt}x)`).join(', ')
    : 'None';

  return {
    accurateWordsCount,
    totalMasterWords,
    accurateWordsPct,
    accurateWordsLabel: `${accurateWordsCount} / ${totalMasterWords}`,
    totalMistakeWordsCount,
    highestMistakeWordsCount,
    highestMistakeCategoryLabel,
    topRepeatedMistakeWords,
    repeatedMistakeWordsList,
  };
}

/**
 * Normalizes PDF and Video links from Google Drive, GitHub, YouTube, and Government
 * websites so PDFs stream cleanly via proxy (zero Drive "Shared with me" footprint)
 * and Videos play smoothly from any supported provider.
 */
export function normalizeUniversalSourceUrl(
  rawUrl: string,
  kind: 'pdf' | 'video' = 'pdf'
): { provider: 'drive' | 'github' | 'youtube' | 'facebook' | 'vimeo' | 'govt' | 'direct'; normalizedUrl: string; driveFileId?: string; youtubeId?: string; vimeoId?: string } {
  const s = String(rawUrl || '').trim();
  if (!s) return { provider: 'direct', normalizedUrl: '' };

  // YouTube
  const ytMatch = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
  if (ytMatch && ytMatch[1]) {
    return {
      provider: 'youtube',
      youtubeId: ytMatch[1],
      normalizedUrl: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0&modestbranding=1`,
    };
  }

  // Vimeo
  const vimeoMatch = s.match(/(?:vimeo\.com\/(?:video\/)?|player\.vimeo\.com\/video\/)(\d{6,15})/i);
  if (vimeoMatch && vimeoMatch[1]) {
    return {
      provider: 'vimeo',
      vimeoId: vimeoMatch[1],
      normalizedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
    };
  }

  // Facebook Videos / Watch / Reels / fb.watch
  if (
    /^(?:https?:\/\/)?(?:www\.|m\.|web\.)?facebook\.com\/(?:.+\/videos\/|watch\/?|reel\/|video\.php|plugins\/video\.php)/i.test(s) ||
    /^(?:https?:\/\/)?fb\.watch\//i.test(s)
  ) {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    const alreadyEmbed = /facebook\.com\/plugins\/video\.php/i.test(withProto);
    return {
      provider: 'facebook',
      normalizedUrl: alreadyEmbed
        ? withProto
        : `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(withProto)}&show_text=0&width=560`,
    };
  }

  // Dropbox share link -> direct raw stream (?raw=1)
  if (/^https?:\/\/(?:www\.)?dropbox\.com\//i.test(s)) {
    const normalizedDbx = s.includes('raw=1')
      ? s
      : (/[?&]dl=0\b/i.test(s)
          ? s.replace(/([?&])dl=0\b/i, '$1raw=1')
          : `${s}${s.includes('?') ? '&' : '?'}raw=1`);
    return { provider: 'direct', normalizedUrl: normalizedDbx };
  }

  // Google Drive
  if (/drive\.google\.com|docs\.google\.com/i.test(s)) {
    const idMatch =
      s.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
      s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) ||
      s.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
    if (idMatch && idMatch[1]) {
      return {
        provider: 'drive',
        driveFileId: idMatch[1],
        normalizedUrl: `https://drive.usercontent.google.com/download?id=${idMatch[1]}&export=download&confirm=t`,
      };
    }
  }

  // GitHub blob -> raw.githubusercontent.com
  const ghBlob = s.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
  if (ghBlob) {
    return {
      provider: 'github',
      normalizedUrl: `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}/${ghBlob[3]}`,
    };
  }
  if (/raw\.githubusercontent\.com|github\.io/i.test(s)) {
    return { provider: 'github', normalizedUrl: s };
  }

  // Government websites (.gov.in, .nic.in, .gov, .edu.in)
  if (/\.(?:gov\.in|nic\.in|gov|ac\.in|edu\.in)(?:\/|$|\?)/i.test(s)) {
    return { provider: 'govt', normalizedUrl: s };
  }

  return { provider: kind === 'video' ? 'direct' : 'direct', normalizedUrl: s };
}

/**
 * Strips `&nbsp;` and unsupported HTML entities from Telegram HTML captions/messages
 * so Telegram never displays literal `&nbsp;|&nbsp;`.
 */
export function sanitizeTelegramHtmlMessage(text: string): string {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * Computes automatic Combo Bundle Discount when buying Physical + Virtual books
 * (15% off) or Physical + Virtual + Batch Enrollment together (20% off).
 */
export interface ComboBundleInput {
  physicalPrice: number;
  virtualPrice: number;
  batchPlanPrice?: number;
  includePhysical: boolean;
  includeVirtual: boolean;
  includeBatch?: boolean;
}

export interface ComboBundleResult {
  tier: 'none' | 'book_duo' | 'mega_combo';
  label: string;
  discountPercent: number;
  subtotal: number;
  discountAmount: number;
  finalAmount: number;
}

export function computeComboBundleDiscount(input: ComboBundleInput): ComboBundleResult {
  const phys = input.includePhysical ? Math.max(0, Number(input.physicalPrice) || 0) : 0;
  const virt = input.includeVirtual ? Math.max(0, Number(input.virtualPrice) || 0) : 0;
  const batch = input.includeBatch ? Math.max(0, Number(input.batchPlanPrice) || 0) : 0;
  const subtotal = Math.round((phys + virt + batch) * 100) / 100;

  if (input.includePhysical && input.includeVirtual && input.includeBatch && batch > 0) {
    const discountAmount = Math.round(subtotal * 0.2 * 100) / 100;
    return {
      tier: 'mega_combo',
      label: 'Mega Combo Bundle (Physical + eBook + Batch — 20% OFF)',
      discountPercent: 20,
      subtotal,
      discountAmount,
      finalAmount: Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100),
    };
  }
  if (input.includePhysical && input.includeVirtual && phys > 0 && virt > 0) {
    const discountAmount = Math.round(subtotal * 0.15 * 100) / 100;
    return {
      tier: 'book_duo',
      label: 'Book Combo Bundle (Physical + Virtual eBook — 15% OFF)',
      discountPercent: 15,
      subtotal,
      discountAmount,
      finalAmount: Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100),
    };
  }
  return {
    tier: 'none',
    label: '',
    discountPercent: 0,
    subtotal,
    discountAmount: 0,
    finalAmount: subtotal,
  };
}

/**
 * Computes Indian GST-compliant tax breakdown (Printed books HSN 4901 = 0% Exempt;
 * Virtual eBooks & Coaching Fees SAC 999293 = 18% inclusive -> 9% CGST + 9% SGST).
 */
export interface GstInvoiceBreakdown {
  hsnSac: string;
  gstRatePercent: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  totalTax: number;
  grandTotal: number;
}

export function computeGstInvoiceBreakdown(
  grandTotalRaw: number,
  category: 'physical_book' | 'virtual_book' | 'combo_bundle' | 'fee_receipt'
): GstInvoiceBreakdown {
  const grandTotal = Math.max(0, Math.round((Number(grandTotalRaw) || 0) * 100) / 100);
  if (category === 'physical_book') {
    return {
      hsnSac: '4901',
      gstRatePercent: 0,
      taxableValue: grandTotal,
      cgstAmount: 0,
      sgstAmount: 0,
      totalTax: 0,
      grandTotal,
    };
  }
  const gstRatePercent = 18;
  const taxableValue = Math.round((grandTotal / 1.18) * 100) / 100;
  const totalTax = Math.round((grandTotal - taxableValue) * 100) / 100;
  const cgstAmount = Math.round((totalTax / 2) * 100) / 100;
  const sgstAmount = Math.round((totalTax - cgstAmount) * 100) / 100;
  return {
    hsnSac: category === 'fee_receipt' ? '999293' : '490199',
    gstRatePercent,
    taxableValue,
    cgstAmount,
    sgstAmount,
    totalTax,
    grandTotal,
  };
}

/**
 * Computes Batch Rank/Percentile AND All-India Portal Rank/Percentile for a student score.
 */
export interface PercentileRankEntry {
  userId: string;
  batch?: string;
  score: number;
}

export interface BatchAndAllIndiaPercentile {
  allIndiaRank: number;
  allIndiaTotal: number;
  allIndiaPercentile: number;
  batchRank: number;
  batchTotal: number;
  batchPercentile: number;
}

export function computeBatchAndAllIndiaPercentile(
  entries: PercentileRankEntry[],
  targetUserId: string,
  targetBatch: string
): BatchAndAllIndiaPercentile {
  const uid = String(targetUserId || '').trim();
  const batchLow = String(targetBatch || '').trim().toLowerCase();

  // Deduplicate best score per user
  const bestMap = new Map<string, PercentileRankEntry>();
  for (const e of entries || []) {
    const id = String(e.userId || '').trim();
    if (!id) continue;
    const sc = Number(e.score) || 0;
    const prev = bestMap.get(id);
    if (!prev || sc > prev.score) {
      bestMap.set(id, { userId: id, batch: e.batch || '', score: sc });
    }
  }

  const allSorted = Array.from(bestMap.values()).sort((a, b) => b.score - a.score);
  const allTotal = allSorted.length;
  const allIdx = allSorted.findIndex((e) => e.userId === uid);
  const allRank = allIdx >= 0 ? allIdx + 1 : allTotal || 1;
  const allPct = allTotal <= 1 ? 100 : Math.round(((allTotal - allRank) / (allTotal - 1)) * 10000) / 100;

  const batchList = allSorted.filter((e) => {
    if (!batchLow || batchLow === 'all') return true;
    return String(e.batch || '')
      .toLowerCase()
      .split(/[,;|]+/)
      .some((b) => b.trim() === batchLow);
  });
  const batchTotal = batchList.length;
  const batchIdx = batchList.findIndex((e) => e.userId === uid);
  const batchRank = batchIdx >= 0 ? batchIdx + 1 : batchTotal || 1;
  const batchPct = batchTotal <= 1 ? 100 : Math.round(((batchTotal - batchRank) / (batchTotal - 1)) * 10000) / 100;

  return {
    allIndiaRank: allRank,
    allIndiaTotal: allTotal,
    allIndiaPercentile: allPct,
    batchRank,
    batchTotal,
    batchPercentile: batchPct,
  };
}

/**
 * Computes CBT Section-Wise Time Management Analytics (minutes/seconds spent,
 * avg seconds per question, attempted & accuracy per subject section).
 */
export interface CbtSectionTimeRow {
  section: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  accuracyPct: number;
  timeSeconds: number;
  timeMinutes: number;
  avgSecPerQuestion: number;
}

export function computeCbtSectionTimeAnalytics(
  questions: Array<{ section?: string; subject?: string; answer?: string; correctAnswer?: string | number; correctIndex?: number }>,
  userAnswers: Record<number, string | number | null | undefined> = {},
  sectionSecondsMap: Record<string, number> = {}
): CbtSectionTimeRow[] {
  const safeAnswers = userAnswers && typeof userAnswers === 'object' ? userAnswers : {};
  const safeSecMap = sectionSecondsMap && typeof sectionSecondsMap === 'object' ? sectionSecondsMap : {};
  const map = new Map<string, { total: number; attempted: number; correct: number; wrong: number }>();
  (questions || []).forEach((q, idx) => {
    const sec = String(q?.section || q?.subject || 'General').trim() || 'General';
    if (!map.has(sec)) map.set(sec, { total: 0, attempted: 0, correct: 0, wrong: 0 });
    const rec = map.get(sec)!;
    rec.total += 1;
    const ua = safeAnswers[idx];
    if (ua !== undefined && ua !== null && String(ua).trim() !== '') {
      rec.attempted += 1;
      const expected = q.correctAnswer ?? q.answer ?? q.correctIndex;
      if (expected !== undefined && String(ua).trim().toUpperCase() === String(expected).trim().toUpperCase()) {
        rec.correct += 1;
      } else {
        rec.wrong += 1;
      }
    }
  });

  return Array.from(map.entries()).map(([section, stats]) => {
    const timeSeconds = Math.max(0, Math.round(Number(safeSecMap[section] || 0)));
    const timeMinutes = Math.round((timeSeconds / 60) * 100) / 100;
    const avgSecPerQuestion = stats.attempted > 0 ? Math.round((timeSeconds / stats.attempted) * 10) / 10 : 0;
    const accuracyPct = stats.attempted > 0 ? Math.round((stats.correct / stats.attempted) * 1000) / 10 : 0;
    return {
      section,
      totalQuestions: stats.total,
      attempted: stats.attempted,
      correct: stats.correct,
      wrong: stats.wrong,
      accuracyPct,
      timeSeconds,
      timeMinutes,
      avgSecPerQuestion,
    };
  });
}

/**
 * Computes real-time Coupon Usage Analytics (redemptions, revenue, discount given) per code.
 */
export interface CouponUsageMetric {
  code: string;
  redemptions: number;
  revenueGenerated: number;
  totalDiscountGiven: number;
}

export function computeCouponUsageAnalytics(
  orders: Array<{ couponCode?: string; CouponCode?: string; amountPaid?: number; AmountPaid?: number; finalAmount?: number; discountAmount?: number; DiscountAmount?: number; status?: string; Status?: string }>
): Record<string, CouponUsageMetric> {
  const metrics: Record<string, CouponUsageMetric> = {};
  for (const ord of orders || []) {
    const st = String(ord.status ?? ord.Status ?? '').toLowerCase();
    if (st === 'cancelled' || st === 'rejected' || st === 'refunded') continue;
    const code = String(ord.couponCode ?? ord.CouponCode ?? '').trim().toUpperCase();
    if (!code || code === '-') continue;
    const rev = Math.max(0, Number(ord.amountPaid ?? ord.AmountPaid ?? ord.finalAmount ?? 0) || 0);
    const disc = Math.max(0, Number(ord.discountAmount ?? ord.DiscountAmount ?? 0) || 0);
    if (!metrics[code]) {
      metrics[code] = { code, redemptions: 0, revenueGenerated: 0, totalDiscountGiven: 0 };
    }
    metrics[code].redemptions += 1;
    metrics[code].revenueGenerated = Math.round((metrics[code].revenueGenerated + rev) * 100) / 100;
    metrics[code].totalDiscountGiven = Math.round((metrics[code].totalDiscountGiven + disc) * 100) / 100;
  }
  return metrics;
}

/**
 * Returns physical books whose stock has dropped below threshold (default < 10 copies).
 */
export function findLowStockBooks<T extends { formatType?: string; stockQty?: number; isActive?: boolean }>(
  books: T[],
  threshold = 10
): T[] {
  return (books || []).filter((b) => {
    if (b.isActive === false) return false;
    const fmt = String(b.formatType || 'both').toLowerCase();
    if (fmt === 'virtual') return false;
    const qty = Number(b.stockQty ?? 0);
    return Number.isFinite(qty) && qty < threshold;
  });
}

/**
 * Clean Skill Typing passage option label (removes "Master Passage:" prefix per user request).
 */
export function formatTypingPassageOptionLabel(
  title: string,
  wordsCount: number,
  strokesCount: number,
  difficulty: string,
  lockPrefix = '',
  batchSuffix = ''
): string {
  const cleanTitle = String(title || 'Untitled Passage').replace(/^Master\s+Passage:\s*/i, '').trim();
  const cleanDiff = String(difficulty || 'Medium').trim();
  return `${lockPrefix}${cleanTitle} (${wordsCount} Words • ${strokesCount} Chars (Strokes) • ${cleanDiff}${batchSuffix})`;
}

/**
 * Parses flexible duration strings ("07m 45s", "08:30", "10 min", "510s", 10) into seconds.
 */
export function parseDurationToSeconds(raw: unknown, defaultUnit: 'min' | 'sec' = 'min'): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.round(defaultUnit === 'min' ? raw * 60 : raw);
  }
  const s = String(raw).trim();
  if (!s || s === '-') return 0;

  // Format: "1h 05m 30s" or "07m 45s" or "45s" or "10m"
  const hmsMatch = s.match(/(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?)?$/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hrs = parseFloat(hmsMatch[1] || '0') || 0;
    const mins = parseFloat(hmsMatch[2] || '0') || 0;
    const secs = parseFloat(hmsMatch[3] || '0') || 0;
    const total = hrs * 3600 + mins * 60 + secs;
    if (total > 0) return Math.round(total);
  }

  // Format: "HH:MM:SS" or "MM:SS"
  const colonMatch = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      return (Number(colonMatch[1]) * 3600) + (Number(colonMatch[2]) * 60) + Number(colonMatch[3]);
    }
    return (Number(colonMatch[1]) * 60) + Number(colonMatch[2]);
  }

  // Plain numeric string
  const num = parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (/sec|s$/i.test(s) && !/min/i.test(s)) return Math.round(num);
  if (/min|m$/i.test(s)) return Math.round(num * 60);
  return Math.round(defaultUnit === 'min' ? num * 60 : num);
}

/**
 * Formats seconds into a clean compact duration label like "07m 45s" or "10m".
 */
export function formatDurationClock(secondsRaw: number): string {
  const secs = Math.max(0, Math.round(Number(secondsRaw) || 0));
  if (secs <= 0) return '—';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export interface LeaderboardDualSpeedResult {
  exerciseName: string;
  ruleName: string;
  allottedSpeed: number;
  submittedSpeed: number;
  timeUsedSeconds: number;
  timeAllottedSeconds: number;
  timeUsedLabel: string;
  timeAllottedLabel: string;
}

/**
 * Computes BOTH Allotted-Time WPM and User-Submitted-Time WPM plus clean Exercise & Rule names
 * for any test history record so Leaderboards transparently display both speeds.
 */
export function computeLeaderboardDualSpeeds(record: Record<string, unknown> | null | undefined): LeaderboardDualSpeedResult {
  const r = record || {};
  const parseNum = (v: unknown): number => {
    if (v === undefined || v === null || v === '') return NaN;
    const n = parseFloat(String(v).replace(/[%a-zA-Z,\s]+/g, ''));
    return Number.isFinite(n) ? n : NaN;
  };

  const rawExam = String(r.ExamName ?? r.examName ?? '').trim();
  const explicitExercise = String(
    r.PassageTitle ?? r.passageTitle ?? r.ExerciseName ?? r.exerciseName ?? r.MaterialTitle ?? r.materialTitle ?? r.Title ?? r.title ?? ''
  ).replace(/^Master\s+Passage:\s*/i, '').trim();
  let explicitRule = String(
    r.RuleName ?? r.ruleName ?? r.ExamRule ?? r.examRule ?? r.EvaluationRule ?? r.evaluationRule ?? r.EvalRuleName ?? r.Subtab ?? r.subtab ?? ''
  ).trim();

  let exerciseName = explicitExercise && explicitExercise !== '-' ? explicitExercise : '';
  if (!exerciseName && rawExam && rawExam !== '-') {
    if (rawExam.includes('|')) {
      const parts = rawExam.split('|').map((p) => p.trim()).filter(Boolean);
      if (!explicitRule && parts.length > 1) explicitRule = parts[0];
      exerciseName = parts.length > 1 ? parts.slice(1).join(' | ') : parts[0];
    } else if (rawExam.includes(':')) {
      const parts = rawExam.split(':').map((p) => p.trim()).filter(Boolean);
      if (!explicitRule && parts.length > 1) explicitRule = parts[0];
      exerciseName = parts.length > 1 ? parts.slice(1).join(': ') : parts[0];
    } else {
      exerciseName = rawExam;
    }
  }
  exerciseName = exerciseName || 'Practice Exercise';
  const ruleName = (explicitRule && explicitRule !== '-') ? explicitRule : 'Standard Rule';

  const allottedRaw = parseNum(r.allottedWpm ?? r.AllottedWPM ?? r.NetSpeed ?? r.netSpeed ?? r.NetWPM ?? r.netWpm ?? r.WPM ?? r.wpm ?? r.GrossSpeed ?? r.grossSpeed);
  const allottedSpeed = Number.isFinite(allottedRaw) ? Math.max(0, Math.min(250, Math.round(allottedRaw * 10) / 10)) : 0;

  const timeAllottedSeconds = parseDurationToSeconds(
    r.TimeDuration ?? r.timeDuration ?? r.AllottedTime ?? r.allottedTime ?? r.timeAllotted ?? r.Duration ?? r.duration,
    'min'
  );
  const timeUsedSeconds = parseDurationToSeconds(
    r.TimeUsed ?? r.timeUsed ?? r.SubmittedTime ?? r.submittedTime ?? r.TimeTaken ?? r.timeTaken ?? r.ElapsedSeconds,
    'sec'
  );

  const explicitSubmittedRaw = parseNum(
    r.UserTimeNetSpeed ?? r.userTimeNetSpeed ?? r.submittedWpm ?? r.SubmittedWPM ?? r.userTimeWpm ?? r.UserTimeWPM ?? r.ActualSpeed
  );

  let submittedSpeed = allottedSpeed;
  if (Number.isFinite(explicitSubmittedRaw) && explicitSubmittedRaw > 0) {
    submittedSpeed = Math.max(0, Math.min(250, Math.round(explicitSubmittedRaw * 10) / 10));
  } else if (allottedSpeed > 0 && timeUsedSeconds > 0 && timeAllottedSeconds > 0) {
    const scaled = allottedSpeed * (timeAllottedSeconds / timeUsedSeconds);
    submittedSpeed = Math.max(0, Math.min(250, Math.round(scaled * 10) / 10));
  } else if (timeUsedSeconds > 0) {
    const typedWords = parseNum(r.CorrectWords ?? r.correctWords ?? r.TotalTypedWords ?? r.totalTypedWords);
    const penalty = parseNum(r.PenaltyWord ?? r.penaltyWord);
    if (Number.isFinite(typedWords) && typedWords > 0) {
      const netW = Math.max(0, typedWords - (Number.isFinite(penalty) ? penalty : 0));
      submittedSpeed = Math.max(0, Math.min(250, Math.round((netW / (timeUsedSeconds / 60)) * 10) / 10));
    }
  }

  return {
    exerciseName,
    ruleName,
    allottedSpeed,
    submittedSpeed,
    timeUsedSeconds,
    timeAllottedSeconds,
    timeUsedLabel: formatDurationClock(timeUsedSeconds),
    timeAllottedLabel: formatDurationClock(timeAllottedSeconds),
  };
}

/**
 * Formats an ISO/YYYY-MM-DD typing exam date into clean human style (e.g., "17 Dec 2026").
 */
export function formatTypingWizardDateLabel(rawDate: unknown): string {
  const s = String(rawDate ?? '').trim();
  if (!s || s === '-') return '-';
  const match = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (match) {
    const year = parseInt(match[1], 10);
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      return `${day} ${months[monthIdx]} ${year}`;
    }
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
  }
  return s.substring(0, 10);
}

/**
 * Computes Minimum Gross Strokes Required accurately without wrongly substituting 80% when 0% is saved.
 * Uses rule minGrossStrokePct when > 0, or targetWpm * durationMinutes * 5 when configured, else 0 (None).
 */
export function computeSkillTypingMinGrossStrokes(
  passageCharCount: number,
  rules: Record<string, unknown> | null | undefined,
  durationMinutes = 10
): { requiredStrokes: number; label: string; isActive: boolean } {
  const r = rules || {};
  const chars = Math.max(0, Number(passageCharCount) || 0);
  const dur = Math.max(0, Number(durationMinutes || r.timeLimit || 0) || 0);
  const rawPct = r.minGrossStrokePct;
  const hasExplicitPct = rawPct !== undefined && rawPct !== null && String(rawPct).trim() !== '';
  const pct = hasExplicitPct ? Math.max(0, Number(rawPct) || 0) : 0;
  const targetWpm = Math.max(0, Number(r.targetWpm ?? r.speedTargetWpm ?? 0) || 0);

  if (pct > 0) {
    const required = Math.round((chars * pct) / 100);
    return {
      requiredStrokes: required,
      label: `${required} (${pct}%)`,
      isActive: true,
    };
  }
  if (targetWpm > 0 && dur > 0) {
    const required = Math.round(targetWpm * dur * 5);
    return {
      requiredStrokes: required,
      label: `${required} (${targetWpm} WPM × ${dur}m × 5)`,
      isActive: true,
    };
  }
  return {
    requiredStrokes: 0,
    label: 'None (0%)',
    isActive: false,
  };
}

/**
 * Generates evenly distributed milestone quick-jump numbers across large dictionaries
 * (e.g. for 8904 entries: [1, 1000, 2500, 5000, 7500, 8904]).
 */
export function computeWordsQuickJumpIntervals(totalWordsCount: number): number[] {
  const total = Math.max(0, Math.floor(Number(totalWordsCount) || 0));
  if (total <= 25) return [];

  const result: number[] = [1];
  if (total >= 4000) {
    const cleanMilestones = [1000, 2500, 5000, 7500, 10000, 12500, 15000, 20000, 25000];
    const eligible = cleanMilestones.filter((m) => m > 1 && m < total * 0.94);
    if (eligible.length <= 4) {
      result.push(...eligible);
    } else {
      for (let slot = 0; slot < 4; slot++) {
        const pickIdx = Math.min(eligible.length - 1, Math.round((slot / 3) * (eligible.length - 1)));
        const val = eligible[pickIdx];
        if (!result.includes(val)) result.push(val);
      }
    }
  } else {
    const stepUnit = total >= 1000 ? 100 : (total >= 200 ? 50 : 25);
    for (const frac of [0.25, 0.5, 0.75]) {
      const snapped = Math.round((total * frac) / stepUnit) * stepUnit;
      if (snapped > 1 && snapped < total && !result.includes(snapped)) {
        result.push(snapped);
      }
    }
  }

  if (!result.includes(total)) result.push(total);
  return result.sort((a, b) => a - b);
}

export const WEAK_VAULT_STOPWORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'both', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'done', 'during', 'each', 'either', 'for',
  'from', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'him', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'like', 'many', 'may',
  'me', 'might', 'more', 'most', 'must', 'my', 'neither', 'no', 'nor', 'not', 'now',
  'of', 'off', 'on', 'one', 'only', 'or', 'other', 'our', 'ours', 'out', 'over',
  'part', 'same', 'say', 'shall', 'she', 'should', 'since', 'so', 'some', 'such',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'then', 'there', 'these', 'they',
  'this', 'those', 'though', 'through', 'to', 'too', 'two', 'under', 'until', 'up',
  'upon', 'us', 'use', 'very', 'was', 'way', 'we', 'well', 'were', 'what', 'when',
  'where', 'which', 'while', 'who', 'whom', 'whose', 'why', 'will', 'with', 'within',
  'without', 'would', 'you', 'your', 'yours',
]);

export function isCommonWeakVaultWord(rawWord: unknown): boolean {
  const cleaned = String(rawWord ?? '')
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .trim();
  if (!cleaned) return true;
  if (cleaned.length <= 1) return true;
  return WEAK_VAULT_STOPWORDS.has(cleaned);
}

/**
 * Removes duplicate category prefixes like "Audio Test · Audio Dictation: X" -> "Audio Dictation: X"
 * or "Pitman Test · Pitman Book: Y" -> "Pitman Book: Y".
 */
export function stripRedundantWeakSourcePrefix(rawCategory: unknown, sourceType = ''): string {
  let s = String(rawCategory ?? '').replace(/\s+/g, ' ').trim();
  const srcFallback = sourceType === 'pitman'
    ? 'Pitman Shorthand'
    : (sourceType === 'typing' ? 'Typing Test' : 'Audio Dictation');
  if (!s) return srcFallback;

  const outerPrefixMatch = s.match(/^(?:audio|pitman|typing|learning)\s+(?:test|dictation|shorthand)\s*[·:\-–]\s*(.+)$/i);
  if (outerPrefixMatch && outerPrefixMatch[1]) {
    const inner = outerPrefixMatch[1].trim();
    if (/^(?:audio|dictation|pitman|typing|skill\s+typing|learning|shorthand|steno|mastery)/i.test(inner)) {
      s = inner;
    }
  }

  // Also collapse identical repeated prefix before colon ("Pitman Book: Pitman Book: ..." -> single)
  s = s.replace(/^(Pitman Book|Audio Dictation|Skill Typing|Typing Test)\s*:\s*\1\s*:\s*/i, '$1: ');
  return s || srcFallback;
}

export function buildMasteryDrillPassage(
  rawWords: string[],
  options: { excludeCommonWords?: boolean; minSentences?: number } = {}
): { focusWords: string[]; skippedCommonWords: number; passage: string } {
  const excludeCommon = options.excludeCommonWords !== false;
  const minSentences = Math.max(4, Math.min(12, Number(options.minSentences) || 8));

  const seen = new Set<string>();
  const allUnique: string[] = [];
  for (const rw of rawWords || []) {
    const w = String(rw || '').trim();
    if (!w || w.length < 2) continue;
    const k = w.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    allUnique.push(w);
  }

  if (allUnique.length === 0) {
    return { focusWords: [], skippedCommonWords: 0, passage: '' };
  }

  const nonCommon = excludeCommon ? allUnique.filter((w) => !isCommonWeakVaultWord(w)) : allUnique;
  const focusWords = nonCommon.length > 0 ? nonCommon : allUnique;
  const skippedCommonWords = excludeCommon ? Math.max(0, allUnique.length - nonCommon.length) : 0;

  const pick = (idx: number) => focusWords[idx % focusWords.length];
  const lineCount = Math.max(minSentences, Math.min(10, focusWords.length * 2));
  const templates = [
    (a: string, b: string, c: string) => `Ensure accurate strokes for "${a}", "${b}", and "${c}" while maintaining a steady pace.`,
    (a: string, b: string, c: string) => `The parliamentary note referenced ${a} alongside ${b} before finalizing ${c}.`,
    (a: string, b: string, c: string) => `Practice distinct consonant outlines: ${a} / ${b} / ${c} / ${a} / ${b}.`,
    (a: string, b: string, c: string) => `In administrative drafting, clear distinction between ${a} and ${b} prevents confusion over ${c}.`,
    (a: string, b: string, c: string) => `Dictation drill sequence: ${a}, ${b}, ${c} — check vowel placement carefully.`,
    (a: string, b: string, c: string) => `Members reviewed matters concerning ${a}, ${b}, and ${c} during the committee briefing.`,
    (a: string, b: string, c: string) => `Transcribe ${a} without hesitation, followed smoothly by ${b} and ${c}.`,
    (a: string, b: string, c: string) => `Final outline verification: ${a}, ${b}, ${c}, with clean spacing and punctuation.`,
  ];

  const sentences: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    const w1 = pick(i);
    const w2 = pick(i + 1);
    const w3 = pick(i + 2);
    const fn = templates[i % templates.length];
    sentences.push(fn(w1, w2, w3));
  }

  return {
    focusWords,
    skippedCommonWords,
    passage: sentences.join(' '),
  };
}

