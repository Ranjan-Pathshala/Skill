/**
 * Pure Pitman Shorthand Outline SVG Generator & Hard-Word Extractor.
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'were', 'been',
  'they', 'their', 'there', 'which', 'would', 'could', 'should', 'about', 'after',
  'before', 'being', 'between', 'under', 'where', 'while', 'shall', 'other',
]);

const HINDI_STOP_WORDS = new Set([
  'और', 'तथा', 'लेकिन', 'परंतु', 'क्योंकि', 'इसलिए', 'इसके', 'उनके', 'हमारे', 'आपके',
  'द्वारा', 'लिए', 'साथ', 'अथवा', 'यदि', 'अतः', 'एवं', 'किंतु', 'जबकि', 'जिससे',
]);

function tokenizePassageUnicode(text: string): string[] {
  const matches = String(text || '').match(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu);
  if (!matches) return [];
  return matches
    .map((w) => w.replace(/^['’-]+|['’-]+$/g, '').trim())
    .filter(Boolean);
}

export function extractHardWordsFromPassage(passage: string, limit: number = 50): string[] {
  const safeLimit = Math.max(1, limit);
  const allTokens = tokenizePassageUnicode(passage).filter((w) => {
    const low = w.toLowerCase();
    return w.length >= 4 && !STOP_WORDS.has(low) && !HINDI_STOP_WORDS.has(low);
  });

  const uniqueLong = new Map<string, string>();
  const uniqueMed = new Map<string, string>();
  const uniqueShort = new Map<string, string>();
  for (const w of allTokens) {
    const key = w.toLowerCase();
    if (w.length >= 6) {
      if (!uniqueLong.has(key)) uniqueLong.set(key, w);
    } else if (w.length === 5) {
      if (!uniqueLong.has(key) && !uniqueMed.has(key)) uniqueMed.set(key, w);
    } else if (!uniqueLong.has(key) && !uniqueMed.has(key) && !uniqueShort.has(key)) {
      uniqueShort.set(key, w);
    }
  }

  const longSorted = Array.from(uniqueLong.values()).sort(
    (a, b) => b.length - a.length || a.localeCompare(b),
  );
  if (longSorted.length >= safeLimit) {
    return longSorted.slice(0, safeLimit);
  }

  const medSorted = Array.from(uniqueMed.values()).sort(
    (a, b) => b.length - a.length || a.localeCompare(b),
  );
  if (longSorted.length + medSorted.length >= safeLimit) {
    return [...longSorted, ...medSorted].slice(0, safeLimit);
  }

  const shortSorted = Array.from(uniqueShort.values()).sort(
    (a, b) => b.length - a.length || a.localeCompare(b),
  );
  return [...longSorted, ...medSorted, ...shortSorted].slice(0, safeLimit);
}

const NON_DIR_COMMON_WORDS = new Set([
  ...STOP_WORDS,
  ...HINDI_STOP_WORDS,
  'are', 'was', 'has', 'had', 'his', 'her', 'not', 'but', 'you', 'can', 'all',
  'who', 'may', 'its', 'out', 'one', 'two', 'new', 'old', 'our', 'way', 'any',
  'how', 'did', 'set', 'say', 'she', 'him', 'own', 'see', 'now', 'use', 'also',
  'into', 'over', 'such', 'than', 'then', 'them', 'some', 'very', 'just', 'make',
  'made', 'more', 'most', 'only', 'when', 'what', 'will', 'with', 'your', 'each',
  'here', 'from', 'they', 'this', 'that', 'have', 'been', 'were', 'said', 'upon',
]);

/**
 * Extracts up to `limit` unique words from a dictation passage that are NOT
 * already present in the portal's Words & Outlines directory (`directoryWords`)
 * or in `excludeWords` (e.g., already displayed in Top 50 Hard Words).
 */
export function extractNonDirectoryWordsFromPassage(
  passage: string,
  directoryWords: string[] = [],
  limit: number = 50,
  excludeWords: string[] = [],
): string[] {
  const safeLimit = Math.max(1, limit);
  const directorySet = new Set<string>();

  for (const entry of Array.isArray(directoryWords) ? directoryWords : []) {
    const raw = String(entry || '').trim();
    if (!raw) continue;
    const normFull = raw.toLowerCase().replace(/[^\p{L}\p{M}'’-]/gu, '');
    if (normFull) directorySet.add(normFull);
    for (const part of tokenizePassageUnicode(raw)) {
      const p = part.toLowerCase();
      if (p) directorySet.add(p);
    }
  }

  const excludeSet = new Set<string>();
  for (const w of Array.isArray(excludeWords) ? excludeWords : []) {
    const clean = String(w || '').replace(/^['’-]+|['’-]+$/g, '').toLowerCase().trim();
    if (clean) excludeSet.add(clean);
  }

  const tokens = tokenizePassageUnicode(passage).filter((w) => {
    if (w.length < 3) return false;
    const low = w.toLowerCase();
    if (!/\p{L}/u.test(low)) return false;
    if (NON_DIR_COMMON_WORDS.has(low)) return false;
    if (directorySet.has(low) || excludeSet.has(low)) return false;
    return true;
  });

  const primarySeen = new Map<string, string>();
  const shortSeen = new Map<string, string>();

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (tok.length >= 4) {
      if (!primarySeen.has(low)) primarySeen.set(low, tok);
    } else if (!primarySeen.has(low) && !shortSeen.has(low)) {
      shortSeen.set(low, tok);
    }
  }

  const primaryList = Array.from(primarySeen.values());
  if (primaryList.length >= safeLimit) {
    return primaryList.slice(0, safeLimit);
  }
  const shortList = Array.from(shortSeen.values());
  return [...primaryList, ...shortList].slice(0, safeLimit);
}

/**
 * Generates a deterministic Pitman-style phonetic stroke preview SVG for a word.
 */
export function buildPitmanStrokeSvg(word: string): string {
  const clean = String(word || '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!clean) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 56"></svg>';
  }

  const strokes: string[] = [];
  let x = 14;
  let y = 28;

  for (let i = 0; i < Math.min(clean.length, 8); i++) {
    const ch = clean[i];
    const heavy = 'bdgjvz'.includes(ch);
    const sw = heavy ? 3.2 : 1.8;
    let dx = 12;
    let dy = 0;
    let curved = false;

    if ('pb'.includes(ch)) { dx = 8; dy = 14; }
    else if ('td'.includes(ch)) { dx = 0; dy = 15; }
    else if ('cj'.includes(ch)) { dx = -7; dy = 14; }
    else if ('kg'.includes(ch)) { dx = 15; dy = 0; }
    else if ('fvszmnlr'.includes(ch)) { dx = 12; dy = ch === 'l' || ch === 'r' ? -10 : 8; curved = true; }
    else { continue; }

    const nx = Math.max(8, Math.min(112, x + dx));
    const ny = Math.max(8, Math.min(48, y + dy));
    if (curved) {
      const cx = (x + nx) / 2 + 4;
      const cy = (y + ny) / 2 - 4;
      strokes.push(`<path d="M${x},${y} Q${cx},${cy} ${nx},${ny}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>`);
    } else {
      strokes.push(`<line x1="${x}" y1="${y}" x2="${nx}" y2="${ny}" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round"/>`);
    }
    x = nx;
    y = ny;
  }

  if (strokes.length === 0) {
    strokes.push('<line x1="20" y1="28" x2="100" y2="28" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 56" role="img" aria-label="Pitman outline for ${clean}">${strokes.join('')}</svg>`;
}
