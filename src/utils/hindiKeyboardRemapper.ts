/**
 * In-browser Hindi Keyboard Layout Remapper (SSC Steno / High Court Skill Test / DEST)
 * Supports:
 *  - 'system'        : Passthrough (OS Hindi IME such as Google Input Tools / Windows InScript)
 *  - 'remington_gail': SSC/CPCT/MP/UP Remington GAIL phonetic-positional Mangal Unicode layout
 *  - 'krutidev_010'  : Legacy Kruti Dev 010 key positions mapped directly to clean Devanagari Unicode
 *  - 'inscript'      : Standard Government of India Enhanced InScript Unicode keymap
 */

export type HindiKeyboardLayout = 'system' | 'remington_gail' | 'krutidev_010' | 'inscript';

export interface HindiRemapResult {
  text: string;
  layout: HindiKeyboardLayout;
}

const VALID_LAYOUTS: ReadonlySet<HindiKeyboardLayout> = new Set([
  'system',
  'remington_gail',
  'krutidev_010',
  'inscript',
]);

export function normalizeHindiKeyboardLayout(raw: unknown): HindiKeyboardLayout {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'remington' || s === 'remington_gail' || s === 'gail' || s === 'mangal_remington') {
    return 'remington_gail';
  }
  if (s === 'krutidev' || s === 'krutidev_010' || s === 'kruti' || s === 'kd010') {
    return 'krutidev_010';
  }
  if (s === 'inscript' || s === 'mangal_inscript') {
    return 'inscript';
  }
  return VALID_LAYOUTS.has(s as HindiKeyboardLayout) ? (s as HindiKeyboardLayout) : 'system';
}

export function getHindiLayoutSummary(layout: HindiKeyboardLayout): {
  id: HindiKeyboardLayout;
  label: string;
  shortTag: string;
  hint: string;
  cheatSheet: Array<{ key: string; out: string }>;
} {
  switch (layout) {
    case 'remington_gail':
      return {
        id: 'remington_gail',
        label: 'Remington GAIL (Mangal)',
        shortTag: 'Remington GAIL',
        hint: 'Built-in SSC/Court Remington GAIL Unicode layout — type directly without changing Windows keyboard.',
        cheatSheet: [
          { key: 'd / k / s', out: 'क / ा / े' },
          { key: 'f / h / g', out: 'ि / ी / ह' },
          { key: 'j / l / y', out: 'र / स / य' },
          { key: 'A / D / K', out: '। / क् / ज्ञ' },
        ],
      };
    case 'krutidev_010':
      return {
        id: 'krutidev_010',
        label: 'Kruti Dev 010 (Unicode)',
        shortTag: 'Kruti Dev 010',
        hint: 'Kruti Dev 010 physical key positions outputting Unicode Devanagari so text evaluates cleanly in portal.',
        cheatSheet: [
          { key: 'd / g / r', out: 'क / ह / त' },
          { key: 'k / f / h', out: 'ा / ि / ी' },
          { key: 'e / j / y', out: 'म / र / ल' },
          { key: 'v / b / A', out: 'अ / इ / ।' },
        ],
      };
    case 'inscript':
      return {
        id: 'inscript',
        label: 'InScript (Standard Govt)',
        shortTag: 'InScript',
        hint: 'Standard GoI InScript Devanagari layout — left hand vowels/matras, right hand consonants.',
        cheatSheet: [
          { key: 'k / h / j', out: 'क / प / र' },
          { key: 'e / f / r', out: 'ा / ि / ी' },
          { key: 'd / g / s', out: '् / ु / े' },
          { key: 'l / ; / /', out: 'त / च / य' },
        ],
      };
    case 'system':
    default:
      return {
        id: 'system',
        label: 'System / OS Keyboard',
        shortTag: 'System IME',
        hint: 'Uses your device/OS keyboard directly (English or Windows Mangal/Google Hindi IME).',
        cheatSheet: [],
      };
  }
}

// Enhanced InScript (Devanagari) exact character map
const INSCRIPT_MAP: Readonly<Record<string, string>> = {
  // Number row
  '`': '़', '~': 'ओ',
  '1': '१', '!': 'ऍ',
  '2': '२', '@': 'ॅ',
  '3': '३', '#': '्र',
  '4': '४', '$': 'र्',
  '5': '५', '%': 'ज्ञ',
  '6': '६', '^': 'त्र',
  '7': '७', '&': 'क्ष',
  '8': '८', '*': 'श्र',
  '9': '९', '(': '(',
  '0': '०', ')': ')',
  '-': '-', '_': 'ः',
  '=': 'ृ', '+': 'ऋ',

  // Top QWERTY row
  q: 'ौ', Q: 'औ',
  w: 'ै', W: 'ऐ',
  e: 'ा', E: 'आ',
  r: 'ी', R: 'ई',
  t: 'ू', T: 'ऊ',
  y: 'ब', Y: 'भ',
  u: 'ह', U: 'ङ',
  i: 'ग', I: 'घ',
  o: 'द', O: 'ध',
  p: 'ज', P: 'झ',
  '[': 'ड', '{': 'ढ',
  ']': '़', '}': 'ञ',

  // Home ASDF row
  a: 'ो', A: 'ओ',
  s: 'े', S: 'ए',
  d: '्', D: 'अ',
  f: 'ि', F: 'इ',
  g: 'ु', G: 'उ',
  h: 'प', H: 'फ',
  j: 'र', J: 'ऱ',
  k: 'क', K: 'ख',
  l: 'त', L: 'थ',
  ';': 'च', ':': 'छ',
  "'": 'ट', '"': 'ठ',

  // Bottom ZXCV row
  z: 'ॉ', Z: 'ऑ',
  x: 'ं', X: 'ँ',
  c: 'म', C: 'ण',
  v: 'न', V: 'ऩ',
  b: 'व', B: 'भ',
  n: 'ल', N: 'ळ',
  m: 'स', M: 'श',
  ',': ',', '<': 'ष',
  '.': '.', '>': '।',
  '/': 'य', '?': '?',
  '\\': 'ॉ', '|': 'ऑ',
};

// Remington GAIL (Mangal Unicode) key positions used across SSC / CPCT / State Courts
const REMINGTON_GAIL_MAP: Readonly<Record<string, string>> = {
  // Number row
  '`': '़', '~': 'द्य',
  '1': '१', '!': '!',
  '2': '२', '@': '/',
  '3': '३', '#': 'रु',
  '4': '४', '$': '?',
  '5': '५', '%': ':',
  '6': '६', '^': '‘',
  '7': '७', '&': '-',
  '8': '८', '*': '’',
  '9': '९', '(': ';',
  '0': '०', ')': 'द्घ',
  '-': 'त्र', '_': 'ऋ',
  '=': '़', '+': '़',

  // Top QWERTY row
  q: 'ु', Q: 'फ',
  w: 'ू', W: 'ॅ',
  e: 'म', E: 'म्',
  r: 'त', R: 'त्',
  t: 'ज', T: 'ज्',
  y: 'ल', Y: 'ल्',
  u: 'न', U: 'न्',
  i: 'प', I: 'प्',
  o: 'व', O: 'व्',
  p: 'च', P: 'च्',
  '[': 'ख्', '{': 'क्ष्',
  ']': ',', '}': 'द्व',

  // Home ASDF row
  a: 'ं', A: '।',
  s: 'े', S: 'ै',
  d: 'क', D: 'क्',
  f: 'ि', F: 'थ्',
  g: 'ह', G: 'ळ',
  h: 'ी', H: 'भ्',
  j: 'र', J: 'श्र',
  k: 'ा', K: 'ज्ञ',
  l: 'स', L: 'स्',
  ';': 'य', ':': 'रू',
  "'": 'श्', '"': 'ष्',

  // Bottom ZXCV row
  z: '्र', Z: 'र्',
  x: 'ग', X: 'ग्',
  c: 'ब', C: 'ब्',
  v: 'अ', V: 'ट',
  b: 'इ', B: 'ठ',
  n: 'द', N: 'छ',
  m: 'उ', M: 'ड',
  ',': 'ए', '<': 'ढ',
  '.': 'ण्', '>': 'झ',
  '/': 'ध्', '?': 'घ्',
  '\\': '?', '|': 'ः',
};

// Kruti Dev 010 key layout mapped directly to Devanagari Unicode characters
const KRUTIDEV_010_MAP: Readonly<Record<string, string>> = {
  // Top row shares largely identical consonant placement with Remington
  q: 'ु', Q: 'फ',
  w: 'ू', W: 'ॅ',
  e: 'म', E: 'म्',
  r: 'त', R: 'त्',
  t: 'ज', T: 'ज्',
  y: 'ल', Y: 'ल्',
  u: 'न', U: 'न्',
  i: 'प', I: 'प्',
  o: 'व', O: 'व्',
  p: 'च', P: 'च्',
  '[': 'ख्', '{': 'क्ष्',
  ']': ',', '}': 'द्व',

  // Home row
  a: 'ं', A: '।',
  s: 'े', S: 'ै',
  d: 'क', D: 'क्',
  f: 'ि', F: 'थ्',
  g: 'ह', G: 'ळ',
  h: 'ी', H: 'भ्',
  j: 'र', J: 'श्र',
  k: 'ा', K: 'ज्ञ',
  l: 'स', L: 'स्',
  ';': 'य', ':': 'रू',
  "'": 'श्', '"': 'ष्',

  // Bottom row
  z: '्र', Z: 'र्',
  x: 'ग', X: 'ग्',
  c: 'ब', C: 'ब्',
  v: 'अ', V: 'ट',
  b: 'इ', B: 'ठ',
  n: 'द', N: 'छ',
  m: 'उ', M: 'ड',
  ',': 'ए', '<': 'ढ',
  '.': 'ण्', '>': 'झ',
  '/': 'ध्', '?': 'घ्',
  '`': '़', '~': 'द्य',
  '-': 'त्र', '_': 'ऋ',
  '=': 'ृ', '+': 'ः',
  '1': '१', '!': '!',
  '2': '२', '@': '/',
  '3': '३', '#': ':',
  '4': '४', '$': 'रु',
  '5': '५', '%': '-',
  '6': '६', '^': '‘',
  '7': '७', '&': '’',
  '8': '८', '*': 'द्व',
  '9': '९', '(': ';',
  '0': '०', ')': 'द्घ',
};

/**
 * Remaps a single printable key press into Devanagari Unicode according to the active Hindi layout.
 * Returns null when the key should pass through unhandled (modifiers, Enter, Backspace, 'system' IME, etc.).
 */
export function remapHindiKey(
  key: string,
  _code: string,
  _shiftKey: boolean,
  layout: HindiKeyboardLayout | string,
  ctrlOrMeta = false,
): HindiRemapResult | null {
  if (ctrlOrMeta) return null;
  const active = normalizeHindiKeyboardLayout(layout);
  if (active === 'system') return null;

  const rawKey = String(key || '');
  // Ignore non-printable / navigation keys (Enter, Backspace, Tab, ArrowLeft, Space, etc.)
  if (rawKey.length !== 1 || rawKey === ' ') return null;

  const table =
    active === 'inscript'
      ? INSCRIPT_MAP
      : active === 'krutidev_010'
        ? KRUTIDEV_010_MAP
        : REMINGTON_GAIL_MAP;

  const mapped = table[rawKey];
  if (!mapped) return null;
  return { text: mapped, layout: active };
}
