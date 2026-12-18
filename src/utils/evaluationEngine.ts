/**
 * Pure Stenography & Typing Evaluation Engine.
 *
 * Implements commission-standard (SSC / Court / DSSSB) evaluation math:
 * - LCS word alignment & diff token generation
 * - Homophone confusion detection for shorthand transcription review
 * - 5-stroke (5 key depressions = 1 word) vs 1-space word-count speed formulas
 * - Commission full/half mistake weighting, error %, accuracy %, and net WPM
 */

export const HOMOPHONE_GROUPS: readonly (readonly string[])[] = [
  ['their', 'there', "they're"],
  ['to', 'too', 'two'],
  ['your', "you're"],
  ['its', "it's"],
  ['hear', 'here'],
  ['right', 'write', 'rite'],
  ['council', 'counsel'],
  ['principal', 'principle'],
  ['stationary', 'stationery'],
  ['affect', 'effect'],
  ['accept', 'except'],
  ['adopt', 'adapt'],
  ['peace', 'piece'],
  ['bare', 'bear'],
  ['break', 'brake'],
  ['coarse', 'course'],
  ['complement', 'compliment'],
  ['desert', 'dessert'],
  ['dual', 'duel'],
  ['ensure', 'insure', 'assure'],
  ['fair', 'fare'],
  ['hear', 'here'],
  ['loose', 'lose'],
  ['passed', 'past'],
  ['plain', 'plane'],
  ['precede', 'proceed'],
  ['quiet', 'quite'],
  ['sight', 'site', 'cite'],
  ['weather', 'whether'],
  ['whose', "who's"],
];

const HOMOPHONE_LOOKUP = new Map<string, Set<string>>();
for (const group of HOMOPHONE_GROUPS) {
  const set = new Set(group);
  for (const w of group) {
    const existing = HOMOPHONE_LOOKUP.get(w);
    if (existing) {
      for (const x of group) existing.add(x);
    } else {
      HOMOPHONE_LOOKUP.set(w, new Set(set));
    }
  }
}

/**
 * Complete English & Unicode punctuation + symbol matcher:
 * Matches every punctuation mark (\p{P}) and symbol (\p{S}) including:
 * . , ; : ! ? ' " ’ ‘ “ ” - – — ( ) [ ] { } / \ & @ # $ % ^ * + = _ ~ | < > … ` । ॥ ₹ £ € ¥ ° ± × ÷ § ¶ © ® ™ • · « » ¿ ¡
 */
export const ENGLISH_ALL_PUNCTUATION_CLASS = `[\\p{P}\\p{S}]`;
export const ENGLISH_ALL_PUNCTUATION_REGEX = /[\p{P}\p{S}]/gu;
export const ENGLISH_EDGE_PUNCTUATION_REGEX = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;

export type NormalizedPunctRuleMode = 'all' | 'fullstop_only' | 'fullstop_question' | 'ignore';

export function normalizePunctRuleMode(
  punctMode?: string | null,
  isStenoExam = false,
): NormalizedPunctRuleMode {
  const raw = String(punctMode ?? '').trim().toLowerCase();
  if (!raw) {
    return isStenoExam ? 'fullstop_only' : 'all';
  }
  if (raw === 'ignore' || raw === 'ignore_all' || raw === 'none' || raw === 'off') {
    return 'ignore';
  }
  if (raw === 'fullstop_only' || raw === 'fullstop') {
    return 'fullstop_only';
  }
  if (raw === 'fullstop_question' || raw === 'fullstop_and_question') {
    return 'fullstop_question';
  }
  if (raw === 'all' || raw === 'all_punct' || raw === 'all_punctuation' || raw === 'error' || raw === 'strict') {
    return 'all';
  }
  return isStenoExam ? 'fullstop_only' : 'all';
}

export function getPunctRuleModeLabel(punctMode?: string | null, isStenoExam = false): string {
  const mode = normalizePunctRuleMode(punctMode, isStenoExam);
  if (mode === 'ignore') return 'Ignored (0 Deduction)';
  if (mode === 'fullstop_only') return 'Full Stop (.) Only';
  if (mode === 'fullstop_question') return 'Full Stop (.) & Question Mark (?)';
  return 'All Punctuation Marks & Symbols';
}

export function stripTokenEdgePunctuation(token: string): string {
  return String(token || '').replace(ENGLISH_EDGE_PUNCTUATION_REGEX, '');
}

export function stripAllTokenPunctuation(token: string): string {
  return String(token || '').replace(ENGLISH_ALL_PUNCTUATION_REGEX, '');
}

export function extractTokenPunctuation(token: string, punctMode = 'all'): string {
  const raw = String(token || '');
  const mode = normalizePunctRuleMode(punctMode, false);
  if (mode === 'ignore') {
    return '';
  }
  if (mode === 'fullstop_only') {
    return (raw.match(/[.।]/g) || []).join('');
  }
  if (mode === 'fullstop_question') {
    return (raw.match(/[.?!।]/g) || []).join('');
  }
  return (raw.match(ENGLISH_ALL_PUNCTUATION_REGEX) || []).join('');
}

export function normalizeWordToken(word: string): string {
  return String(word || '')
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
}

export function areHomophones(expectedWord: string, typedWord: string): boolean {
  const a = normalizeWordToken(expectedWord);
  const b = normalizeWordToken(typedWord);
  if (!a || !b || a === b) return false;
  const set = HOMOPHONE_LOOKUP.get(a);
  return Boolean(set && set.has(b));
}

export interface DiffPair {
  type: 'match' | 'substitution' | 'omission' | 'addition';
  expected?: string;
  typed?: string;
  isHomophone?: boolean;
}

/**
 * Computes word-level LCS diff between reference passage and typed passage.
 */
export function computeWordDiff(referenceText: string, typedText: string): DiffPair[] {
  const refWords = String(referenceText || '').trim().split(/\s+/).filter(Boolean);
  const typedWords = String(typedText || '').trim().split(/\s+/).filter(Boolean);
  const m = refWords.length;
  const n = typedWords.length;

  // Build DP table using flat Int32Array for memory efficiency
  const cols = n + 1;
  const dp = new Int32Array((m + 1) * cols);

  for (let i = m - 1; i >= 0; i--) {
    const rw = refWords[i];
    for (let j = n - 1; j >= 0; j--) {
      if (rw === typedWords[j]) {
        dp[i * cols + j] = 1 + dp[(i + 1) * cols + (j + 1)];
      } else {
        const down = dp[(i + 1) * cols + j];
        const right = dp[i * cols + (j + 1)];
        dp[i * cols + j] = down >= right ? down : right;
      }
    }
  }

  const ops: DiffPair[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (refWords[i] === typedWords[j]) {
      ops.push({ type: 'match', expected: refWords[i], typed: typedWords[j] });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] > dp[i * cols + (j + 1)]) {
      ops.push({ type: 'omission', expected: refWords[i] });
      i++;
    } else if (dp[i * cols + (j + 1)] > dp[(i + 1) * cols + j]) {
      ops.push({ type: 'addition', typed: typedWords[j] });
      j++;
    } else {
      // Equal LCS continuation — treat as substitution pair
      ops.push({
        type: 'substitution',
        expected: refWords[i],
        typed: typedWords[j],
        isHomophone: areHomophones(refWords[i], typedWords[j]),
      });
      i++;
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: 'omission', expected: refWords[i++] });
  }
  while (j < n) {
    ops.push({ type: 'addition', typed: typedWords[j++] });
  }

  return ops;
}

export interface HomophoneMatch {
  expected: string;
  typed: string;
}

export function detectHomophoneErrors(diffs: readonly DiffPair[]): HomophoneMatch[] {
  return diffs
    .filter((d) => d.type === 'substitution' && d.isHomophone && d.expected && d.typed)
    .map((d) => ({ expected: d.expected as string, typed: d.typed as string }));
}

export interface TypingMetricsInput {
  referenceWords: number;
  typedWords: number;
  typedKeystrokes: number;
  durationMinutes: number;
  fullMistakes: number;
  halfMistakes: number;
  wordCountMode?: '5-stroke' | '1-space';
  penaltyPerErrorWord?: number;
}

export interface TypingMetricsResult {
  effectiveWords: number;
  totalErrors: number;
  grossWpm: number;
  netWpm: number;
  errorPercent: number;
  accuracyPercent: number;
}

export function calculateTypingMetrics(input: TypingMetricsInput): TypingMetricsResult {
  const mins = Math.max(input.durationMinutes, 1 / 60);
  const mode = input.wordCountMode ?? '5-stroke';
  const effectiveWords =
    mode === '5-stroke'
      ? Number((Math.max(0, input.typedKeystrokes) / 5).toFixed(2))
      : Math.max(0, input.typedWords);

  const totalErrors = Number(
    (Math.max(0, input.fullMistakes) + Math.max(0, input.halfMistakes) * 0.5).toFixed(2),
  );
  const penalty = input.penaltyPerErrorWord ?? 1;
  const grossWpm = Number((effectiveWords / mins).toFixed(2));
  const netWords = Math.max(0, effectiveWords - totalErrors * penalty);
  const netWpm = Number((netWords / mins).toFixed(2));

  const denom = Math.max(1, input.referenceWords || effectiveWords);
  const errorPercent = Number(((totalErrors / denom) * 100).toFixed(2));
  const accuracyPercent = Number(Math.max(0, Math.min(100, 100 - errorPercent)).toFixed(2));

  return {
    effectiveWords,
    totalErrors,
    grossWpm,
    netWpm,
    errorPercent,
    accuracyPercent,
  };
}

/**
 * ============================================================================
 * AUDIO & PITMAN STENOGRAPHY EQUIVALENCE ENGINE
 * (Applies strictly to Audio Dictation & Pitman tabs — NEVER Typing Test):
 *  1. Abbreviations / Short Forms <-> Long Forms (single-word & multi-word)
 *  2. Number Digits <-> Number Words (cardinal & ordinal, Indian & International)
 *  3. "%" <-> "percent" <-> "per cent" (standalone and attached to numbers)
 * ============================================================================
 */

const STENO_ABBREVIATION_PHRASE_GROUPS: readonly (readonly string[])[] = [
  ['mr', 'mister'],
  ['mrs', 'mistress', 'misses'],
  ['ms', 'miss'],
  ['dr', 'doctor'],
  ['prof', 'professor'],
  ['govt', 'gov', 'gvt', 'government'],
  ['dept', 'deptt', 'department'],
  ['hon', 'honble', 'hounrable', 'honurable', 'honourable', 'honorable'],
  ['rt hon', 'rt honble', 'right hon', 'right honble', 'right honourable', 'right honorable'],
  ['sh', 'shri', 'shree'],
  ['smt', 'shrimati', 'srimati'],
  ['madam', 'madame'],
  ['pm', 'prime minister'],
  ['cm', 'chief minister'],
  ['mp', 'member of parliament'],
  ['mla', 'member of legislative assembly'],
  ['mlc', 'member of legislative council'],
  ['mos', 'minister of state'],
  ['cji', 'chief justice of india'],
  ['cag', 'comptroller and auditor general'],
  ['ag', 'attorney general'],
  ['cbi', 'central bureau of investigation'],
  ['dm', 'district magistrate'],
  ['sdm', 'sub divisional magistrate'],
  ['dgp', 'director general of police'],
  ['igp', 'inspector general of police'],
  ['dsp', 'deputy superintendent of police'],
  ['no', 'num', 'number'],
  ['nos', 'numbers'],
  ['etc', 'et cetera'],
  ['eg', 'for example'],
  ['ie', 'that is'],
  ['vs', 'v', 'versus'],
  ['ltd', 'limited'],
  ['pvt', 'private'],
  ['co', 'company'],
  ['corp', 'corporation'],
  ['inc', 'incorporated'],
  ['st', 'saint', 'street'],
  ['rd', 'road'],
  ['approx', 'approximately'],
  ['min', 'minimum', 'minute', 'minutes'],
  ['max', 'maximum'],
  ['avg', 'average'],
  ['jan', 'january'],
  ['feb', 'february'],
  ['mar', 'march'],
  ['apr', 'april'],
  ['jun', 'june'],
  ['jul', 'july'],
  ['aug', 'august'],
  ['sep', 'sept', 'september'],
  ['oct', 'october'],
  ['nov', 'november'],
  ['dec', 'december'],
  ['mon', 'monday'],
  ['tue', 'tues', 'tuesday'],
  ['wed', 'wednesday'],
  ['thu', 'thur', 'thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
  ['sun', 'sunday'],
  ['yr', 'year'],
  ['yrs', 'years'],
  ['km', 'kms', 'kilometer', 'kilometre', 'kilometers', 'kilometres'],
  ['kg', 'kgs', 'kilogram', 'kilograms'],
  ['gm', 'gms', 'gram', 'grams', 'gramme', 'grammes'],
  ['cm', 'cms', 'centimeter', 'centimetre', 'centimeters', 'centimetres'],
  ['mm', 'millimeter', 'millimetre', 'millimeters', 'millimetres'],
  ['sec', 'secs', 'second', 'seconds'],
  ['hr', 'hrs', 'hour', 'hours'],
  ['tel', 'telephone'],
  ['info', 'information'],
  ['fig', 'figs', 'figure', 'figures'],
  ['ref', 'reference'],
  ['para', 'paragraph'],
  ['paras', 'paragraphs'],
  ['dist', 'distt', 'district'],
  ['gen', 'genl', 'general'],
  ['col', 'colonel'],
  ['capt', 'captain'],
  ['maj', 'major'],
  ['lt', 'lieutenant'],
  ['supt', 'supdt', 'superintendent'],
  ['asst', 'assistant'],
  ['dy', 'dep', 'deputy'],
  ['jt', 'joint'],
  ['addl', 'additional'],
  ['secy', 'secretary'],
  ['commr', 'commissioner'],
  ['dir', 'director'],
  ['mgr', 'manager'],
  ['eng', 'engg', 'engineering'],
  ['univ', 'university'],
  ['assoc', 'association'],
  ['inst', 'institute', 'institution'],
  ['natl', 'national'],
  ['intl', 'international'],
  ['admin', 'administration', 'administrative'],
  ['estd', 'established'],
  ['wef', 'with effect from'],
  ['viz', 'namely'],
  ['ok', 'okay'],
  ['us', 'usa', 'united states', 'united states of america'],
  ['uk', 'united kingdom'],
  ['un', 'uno', 'united nations'],
  ['rbi', 'reserve bank of india'],
  ['it', 'information technology'],
  ['gst', 'goods and services tax'],
  ['gdp', 'gross domestic product'],
  ['sc', 'supreme court'],
  ['hc', 'high court'],
  ['adv', 'advocate'],
  ['advt', 'advertisement'],
  ['art', 'article'],
  ['cl', 'clause'],
  ['ch', 'chap', 'chapter'],
  ['vol', 'volume'],
  ['sub', 'subject'],
  ['reg', 'regarding'],
  ['recd', 'received'],
  ['attn', 'attention'],
  ['temp', 'temporary'],
  ['perm', 'permanent'],
  ['std', 'standard'],
  ['est', 'estimated'],
  ['asap', 'as soon as possible'],
  ['aka', 'also known as'],
  ['dob', 'date of birth'],
  ['id', 'identification'],
  ['misc', 'miscellaneous'],
  ['contd', 'continued'],
  ['ed', 'edition', 'editor'],
  ['ex', 'example'],
  ['hq', 'headquarters'],
  ['mg', 'milligram', 'milligrams'],
  ['ml', 'milliliter', 'millilitre', 'milliliters', 'millilitres'],
  ['ft', 'foot', 'feet'],
  ['sq', 'square'],
  ['sr', 'senior'],
  ['jr', 'junior'],
  ['rev', 'reverend'],
  ['steno', 'stenographer', 'stenography'],
  ['parl', 'parliament', 'parliamentary'],
  ['const', 'constitution', 'constitutional'],
  ['amend', 'amendment'],
  ['amends', 'amendments'],
  ['notif', 'notification'],
  ['circ', 'circular'],
  ['memo', 'memorandum'],
  ['res', 'resolution'],
  ['corresp', 'correspondence'],
  ['comm', 'committee'],
  ['conf', 'conference'],
  ['legis', 'legislative', 'legislature'],
  ['jud', 'judicial', 'judiciary'],
  ['exec', 'executive'],
  ['hony', 'honorary'],
  ['gaz', 'gazette'],
  ['sch', 'sched', 'schedule'],
  ['appx', 'appendix'],
  ['encl', 'enclosed', 'enclosure'],
  ['vid', 'vide'],
  ['bona fide', 'bonafide'],
  ['suo motu', 'suo moto'],
  ['ex officio', 'exofficio'],
  ['vice versa', 'viceversa'],
  ['cent per cent', 'hundred percent', 'hundred per cent'],
  // UK / US & common steno transcription spelling variants (Audio & Pitman only)
  ['favour', 'favor'],
  ['favours', 'favors'],
  ['favoured', 'favored'],
  ['favourable', 'favorable'],
  ['favourite', 'favorite'],
  ['colour', 'color'],
  ['colours', 'colors'],
  ['coloured', 'colored'],
  ['labour', 'labor'],
  ['labours', 'labors'],
  ['laboured', 'labored'],
  ['behaviour', 'behavior'],
  ['neighbour', 'neighbor'],
  ['neighbours', 'neighbors'],
  ['honour', 'honor'],
  ['honours', 'honors'],
  ['honoured', 'honored'],
  ['endeavour', 'endeavor'],
  ['endeavours', 'endeavors'],
  ['endeavoured', 'endeavored'],
  ['vigour', 'vigor'],
  ['humour', 'humor'],
  ['rumour', 'rumor'],
  ['centre', 'center'],
  ['centres', 'centers'],
  ['centred', 'centered'],
  ['theatre', 'theater'],
  ['metre', 'meter'],
  ['metres', 'meters'],
  ['litre', 'liter'],
  ['litres', 'liters'],
  ['programme', 'program'],
  ['programmes', 'programs'],
  ['organisation', 'organization'],
  ['organisations', 'organizations'],
  ['organise', 'organize'],
  ['organised', 'organized'],
  ['organising', 'organizing'],
  ['realise', 'realize'],
  ['realised', 'realized'],
  ['realisation', 'realization'],
  ['recognise', 'recognize'],
  ['recognised', 'recognized'],
  ['recognisation', 'recognition'],
  ['emphasise', 'emphasize'],
  ['emphasised', 'emphasized'],
  ['analyse', 'analyze'],
  ['analysed', 'analyzed'],
  ['utilise', 'utilize'],
  ['utilised', 'utilized'],
  ['utilisation', 'utilization'],
  ['modernise', 'modernize'],
  ['modernisation', 'modernization'],
  ['globalisation', 'globalization'],
  ['privatisation', 'privatization'],
  ['industrialisation', 'industrialization'],
  ['specialise', 'specialize'],
  ['specialised', 'specialized'],
  ['finalise', 'finalize'],
  ['finalised', 'finalized'],
  ['prioritise', 'prioritize'],
  ['prioritised', 'prioritized'],
  ['authorise', 'authorize'],
  ['authorised', 'authorized'],
  ['criticise', 'criticize'],
  ['criticised', 'criticized'],
  ['summarise', 'summarize'],
  ['summarised', 'summarized'],
  ['defence', 'defense'],
  ['offence', 'offense'],
  ['offences', 'offenses'],
  ['licence', 'license'],
  ['judgement', 'judgment'],
  ['acknowledgement', 'acknowledgment'],
  ['fulfil', 'fulfill'],
  ['fulfilment', 'fulfillment'],
  ['enrol', 'enroll'],
  ['enrolment', 'enrollment'],
  ['instalment', 'installment'],
  ['instalments', 'installments'],
  ['skilful', 'skillful'],
  ['counsellor', 'counselor'],
  ['travelling', 'traveling'],
  ['travelled', 'traveled'],
  ['cancelled', 'canceled'],
  ['enquiry', 'inquiry'],
  ['enquiries', 'inquiries'],
  ['despatch', 'dispatch'],
  ['despatched', 'dispatched'],
  ['alright', 'all right'],
  ['cooperate', 'co operate'],
  ['cooperation', 'co operation'],
  ['coordinate', 'co ordinate'],
  ['coordination', 'co ordination'],
  ['subcommittee', 'sub committee'],
  ['cannot', 'can not'],
  ['grey', 'gray'],
  ['practise', 'practice'],
  ['adviser', 'advisor'],
  ['medieval', 'mediaeval'],
  ['encyclopaedia', 'encyclopedia'],
  ['ageing', 'aging'],
  ['sceptical', 'skeptical'],
  ['focused', 'focussed'],
  ['benefited', 'benefitted'],
  ['worshipped', 'worshiped'],
];

const STENO_SINGLE_ABBR_CANONICAL = new Map<string, string>();
const STENO_MULTI_ABBR_PHRASES: Array<{ words: string[]; canonical: string }> = [];

for (const group of STENO_ABBREVIATION_PHRASE_GROUPS) {
  const canonicalId = `__ABBR__${group[group.length - 1].replace(/[^a-z0-9]+/g, '_')}`;
  for (const variant of group) {
    const cleaned = variant.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const parts = cleaned.split(' ');
    if (parts.length > 1) {
      STENO_MULTI_ABBR_PHRASES.push({ words: parts, canonical: canonicalId });
    } else if (!STENO_SINGLE_ABBR_CANONICAL.has(parts[0])) {
      STENO_SINGLE_ABBR_CANONICAL.set(parts[0], canonicalId);
    }
  }
}
// Match longest multi-word phrases first
STENO_MULTI_ABBR_PHRASES.sort((a, b) => b.words.length - a.words.length);

const NUMBER_UNITS: Record<string, number> = {
  zero: 0, nil: 0, oh: 0, nought: 0, naught: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const NUMBER_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const NUMBER_SCALES: Record<string, number> = {
  hundred: 100,
  hundreds: 100,
  thousand: 1000,
  thousands: 1000,
  lakh: 100000,
  lakhs: 100000,
  lac: 100000,
  lacs: 100000,
  million: 1000000,
  millions: 1000000,
  crore: 10000000,
  crores: 10000000,
  billion: 1000000000,
  billions: 1000000000,
};
const ORDINAL_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9,
  tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
  twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50, sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90,
  hundredth: 100, thousandth: 1000,
};

const STENO_CURRENCY_SYMBOL_PREFIX_REGEX = /^(US\$|CA\$|AU\$|Rs\.?|INR|USD|GBP|EUR|JPY|Re\.?|[₹$£€¥])(?=\d)/i;

const STENO_STANDALONE_CURRENCY_MAP: Record<string, string> = {
  '₹': 'INR',
  rs: 'INR',
  inr: 'INR',
  rupee: 'INR',
  rupees: 'INR',
  $: 'USD',
  us$: 'USD',
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  '£': 'GBP',
  gbp: 'GBP',
  pound: 'GBP',
  pounds: 'GBP',
  '€': 'EUR',
  eur: 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  '¥': 'JPY',
  jpy: 'JPY',
  yen: 'JPY',
};

function normalizeCurrencyCodeFromToken(raw: string, allowStandaloneRe = false): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const unwrapped = s.replace(/^[(\[{"'“‘]+|[)\].,;:!?"'”’/-]+$/g, '').trim();
  if (!unwrapped) return null;
  const directSym = unwrapped.toLowerCase();
  if (STENO_STANDALONE_CURRENCY_MAP[unwrapped]) return STENO_STANDALONE_CURRENCY_MAP[unwrapped];
  if (STENO_STANDALONE_CURRENCY_MAP[directSym]) return STENO_STANDALONE_CURRENCY_MAP[directSym];
  if (allowStandaloneRe && /^re\.?$/i.test(unwrapped)) return 'INR';
  const cleanWord = cleanStenoLookupWord(unwrapped);
  if (cleanWord && STENO_STANDALONE_CURRENCY_MAP[cleanWord]) {
    return STENO_STANDALONE_CURRENCY_MAP[cleanWord];
  }
  if (allowStandaloneRe && cleanWord === 're') return 'INR';
  return null;
}

function normalizeCurrencyPrefixCode(prefix: string): string {
  const p = String(prefix || '').replace(/\./g, '').toUpperCase().trim();
  if (p === '₹' || p === 'RS' || p === 'RE' || p === 'INR') return 'INR';
  if (p === '$' || p === 'US$' || p === 'USD') return 'USD';
  if (p === '£' || p === 'GBP') return 'GBP';
  if (p === '€' || p === 'EUR') return 'EUR';
  if (p === '¥' || p === 'JPY') return 'JPY';
  return p || 'INR';
}

function cleanStenoLookupWord(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, '')
    .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')
    .replace(/\./g, '')
    .trim();
}

function parseNumericDigitsToken(
  raw: string,
): { value: string; isOrdinal: boolean; hasPercent: boolean; hasDegree: boolean; hasRupeeSlash: boolean } | null {
  const trimmed = String(raw || '').trim();
  const unwrapped = trimmed.replace(/^[(\[{"'“‘]+|[)\].,;:!?"'”’]+$/g, '');
  const hasRupeeSlash = /\/-+$/.test(unwrapped);
  // Strip optional trailing /- currency-slash notation ("500/-")
  const core = unwrapped.replace(/\/-+$/, '');
  if (!core) return null;
  // e.g. "50%", "12.5%", "1,000%"
  const pctMatch = core.match(/^(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(\d+))?%$/);
  if (pctMatch) {
    const intPart = pctMatch[1].replace(/,/g, '');
    const decPart = pctMatch[2] ? `.${pctMatch[2].replace(/0+$/, '')}` : '';
    const normNum = String(Number(intPart)) + (decPart === '.' ? '' : decPart);
    return { value: normNum, isOrdinal: false, hasPercent: true, hasDegree: false, hasRupeeSlash: false };
  }
  // e.g. "45°", "98.6°"
  const degMatch = core.match(/^(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(\d+))?°$/);
  if (degMatch) {
    const intPart = degMatch[1].replace(/,/g, '');
    const decPart = degMatch[2] ? `.${degMatch[2].replace(/0+$/, '')}` : '';
    const normNum = String(Number(intPart)) + (decPart === '.' ? '' : decPart);
    return { value: normNum, isOrdinal: false, hasPercent: false, hasDegree: true, hasRupeeSlash: false };
  }
  // e.g. "1st", "2nd", "3rd", "21st"
  const ordMatch = core.match(/^(\d+)(?:st|nd|rd|th)$/i);
  if (ordMatch) {
    return { value: String(Number(ordMatch[1])), isOrdinal: true, hasPercent: false, hasDegree: false, hasRupeeSlash: false };
  }
  // e.g. "100", "1,00,000", "12.50"
  const numMatch = core.match(/^(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(\d+))?$/);
  if (numMatch) {
    const intPart = numMatch[1].replace(/,/g, '');
    const decPart = numMatch[2] ? `.${numMatch[2].replace(/0+$/, '')}` : '';
    const normNum = String(Number(intPart)) + (decPart === '.' ? '' : decPart);
    return { value: normNum, isOrdinal: false, hasPercent: false, hasDegree: false, hasRupeeSlash };
  }
  return null;
}

function isPureNumberWordPart(w: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(NUMBER_UNITS, w) ||
    Object.prototype.hasOwnProperty.call(NUMBER_TENS, w) ||
    Object.prototype.hasOwnProperty.call(NUMBER_SCALES, w) ||
    Object.prototype.hasOwnProperty.call(ORDINAL_WORDS, w)
  );
}

/**
 * Parses a sequence of English number words starting at `startIdx` inside `rawTokens`.
 * Supports:
 * - "hundred" / "one hundred" -> 100
 * - "twenty-five" / "twenty five" -> 25
 * - "two thousand twenty four" / "two thousand and twenty-four" -> 2024
 * - "five point five" -> 5.5
 * - "first" / "twenty-first" -> ordinal 1 / 21
 * - "25 lakh" / "2.5 crore" / "5 hundred" (mixed digit + scale word) -> 2500000 / 25000000 / 500
 */
function consumeNumberSequence(
  rawTokens: string[],
  startIdx: number,
): { consumed: number; value: string; isOrdinal: boolean; hasPercent: boolean; hasDegree: boolean; hasRupeeSlash: boolean } | null {
  // Expand hyphenated words inside each token when evaluating number words
  const firstRaw = rawTokens[startIdx] || '';
  const firstDigit = parseNumericDigitsToken(firstRaw);
  if (firstDigit) {
    // Check if followed by a scale word like "5 hundred", "2.5 lakh", "10 crore"
    if (!firstDigit.isOrdinal && !firstDigit.hasPercent && !firstDigit.hasDegree && startIdx + 1 < rawTokens.length) {
      const nextWord = cleanStenoLookupWord(rawTokens[startIdx + 1]);
      const scaleVal = NUMBER_SCALES[nextWord];
      if (scaleVal) {
        const scaled = Number(firstDigit.value) * scaleVal;
        const combinedStr = Number.isInteger(scaled) ? String(scaled) : String(Number(scaled.toFixed(6)));
        return { consumed: 2, value: combinedStr, isOrdinal: false, hasPercent: false, hasDegree: false, hasRupeeSlash: firstDigit.hasRupeeSlash };
      }
    }
    return { consumed: 1, ...firstDigit };
  }

  // Try parsing English number words starting at startIdx
  let idx = startIdx;
  let total = 0;
  let current = 0;
  let consumed = 0;
  let sawNumber = false;
  let isOrdinal = false;
  let decimalPart = '';

  while (idx < rawTokens.length) {
    const rawTok = rawTokens[idx];
    const cleaned = cleanStenoLookupWord(rawTok);
    if (!cleaned) break;

    // Allow "a" immediately before a scale word ("a hundred", "a thousand", "a lakh", "a crore")
    if (cleaned === 'a' && !sawNumber && idx + 1 < rawTokens.length) {
      const nextScaleKey = cleanStenoLookupWord(rawTokens[idx + 1]);
      if (Object.prototype.hasOwnProperty.call(NUMBER_SCALES, nextScaleKey)) {
        current = 1;
        sawNumber = true;
        idx++;
        consumed = idx - startIdx;
        continue;
      }
      break;
    }

    // Allow "and" only in the middle of a number phrase (e.g. "one hundred and five")
    if (cleaned === 'and' && sawNumber && idx + 1 < rawTokens.length) {
      const peekParts = cleanStenoLookupWord(rawTokens[idx + 1]).split('-').filter(Boolean);
      if (peekParts.length > 0 && peekParts.every(isPureNumberWordPart)) {
        idx++;
        continue;
      }
      break;
    }

    // Handle "point" for decimals (e.g. "five point two five")
    if (cleaned === 'point' && sawNumber && !decimalPart && idx + 1 < rawTokens.length) {
      let decIdx = idx + 1;
      let decDigits = '';
      while (decIdx < rawTokens.length) {
        const dw = cleanStenoLookupWord(rawTokens[decIdx]);
        if (Object.prototype.hasOwnProperty.call(NUMBER_UNITS, dw) && NUMBER_UNITS[dw] < 10) {
          decDigits += String(NUMBER_UNITS[dw]);
          decIdx++;
        } else if (/^\d+$/.test(dw)) {
          decDigits += dw;
          decIdx++;
        } else {
          break;
        }
      }
      if (decDigits) {
        decimalPart = '.' + decDigits.replace(/0+$/, '');
        if (decimalPart === '.') decimalPart = '';
        consumed = decIdx - startIdx;
        idx = decIdx;
        if (idx < rawTokens.length && !/[.,;:!?)]$/.test(String(rawTokens[idx - 1] || '').trim())) {
          const postDecWord = cleanStenoLookupWord(rawTokens[idx]);
          const postDecScale = NUMBER_SCALES[postDecWord];
          if (postDecScale) {
            const combined = Number(String(total + current) + decimalPart) * postDecScale;
            total = Number.isInteger(combined) ? combined : Number(combined.toFixed(6));
            current = 0;
            decimalPart = '';
            idx++;
            consumed = idx - startIdx;
          }
        }
        break;
      }
      break;
    }

    const subParts = cleaned.split('-').filter(Boolean);
    if (subParts.length === 0 || !subParts.every(isPureNumberWordPart)) {
      break;
    }

    // Avoid merging two independent adjacent unit numbers like "one two" unless part of a compound
    // (e.g., after a scale or tens is fine, e.g., "twenty five", "two hundred five", "two thousand twenty four",
    // or spoken years like "nineteen ninety five" -> 1995, "twenty twenty four" -> 2024)
    let localAccepted = false;
    for (const part of subParts) {
      if (Object.prototype.hasOwnProperty.call(ORDINAL_WORDS, part)) {
        const ordVal = ORDINAL_WORDS[part];
        if (ordVal === 100 || ordVal === 1000) {
          current = (current || 1) * ordVal;
        } else {
          current += ordVal;
        }
        isOrdinal = true;
        sawNumber = true;
        localAccepted = true;
      } else if (Object.prototype.hasOwnProperty.call(NUMBER_UNITS, part)) {
        const unitVal = NUMBER_UNITS[part];
        // Spoken year pattern: "twenty fourteen" -> 2014, "nineteen oh five" -> 1905
        if (sawNumber && total === 0 && current >= 11 && current <= 20 && (unitVal >= 10 || part === 'oh')) {
          current = current * 100 + unitVal;
          localAccepted = true;
          continue;
        }
        // Don't swallow separate adjacent small numbers like "five six"
        if (sawNumber && current > 0 && current < 20) {
          return { consumed, value: String(total + current) + decimalPart, isOrdinal, hasPercent: false, hasDegree: false, hasRupeeSlash: false };
        }
        current += unitVal;
        sawNumber = true;
        localAccepted = true;
      } else if (Object.prototype.hasOwnProperty.call(NUMBER_TENS, part)) {
        const tensVal = NUMBER_TENS[part];
        // Spoken year pattern: "nineteen ninety five" -> 1995, "twenty twenty four" -> 2024
        if (
          sawNumber &&
          total === 0 &&
          ((current >= 11 && current <= 19) || (current === 20 && tensVal >= 20 && tensVal <= 90))
        ) {
          current = current * 100 + tensVal;
          localAccepted = true;
          continue;
        }
        if (sawNumber && current > 0 && current < 100) {
          return { consumed, value: String(total + current) + decimalPart, isOrdinal, hasPercent: false, hasDegree: false, hasRupeeSlash: false };
        }
        current += tensVal;
        sawNumber = true;
        localAccepted = true;
      } else if (Object.prototype.hasOwnProperty.call(NUMBER_SCALES, part)) {
        const scale = NUMBER_SCALES[part];
        if (scale === 100) {
          current = (current || 1) * 100;
        } else {
          total += (current || 1) * scale;
          current = 0;
        }
        sawNumber = true;
        localAccepted = true;
      }
    }

    if (!localAccepted) break;
    idx++;
    consumed = idx - startIdx;
    // Stop immediately after an ordinal word ("twenty-first") or terminal punctuation on this token
    if (isOrdinal || /[.,;:!?)]$/.test(rawTok.trim())) break;
  }

  if (!sawNumber || consumed === 0) return null;
  return {
    consumed,
    value: String(total + current) + decimalPart,
    isOrdinal,
    hasPercent: false,
    hasDegree: false,
    hasRupeeSlash: false,
  };
}

function isPercentSequenceAt(rawTokens: string[], idx: number): number {
  if (idx >= rawTokens.length) return 0;
  const t1Raw = String(rawTokens[idx] || '').trim();
  const t1Clean = cleanStenoLookupWord(t1Raw);
  if (t1Raw === '%' || /^[(\[{"']*%(?:[)\].,;:!?"'”’]*)$/.test(t1Raw)) return 1;
  if (t1Clean === 'percent' || t1Clean === 'per-cent') return 1;
  if (t1Clean === 'per' && idx + 1 < rawTokens.length) {
    const t2Clean = cleanStenoLookupWord(rawTokens[idx + 1]);
    if (t2Clean === 'cent') return 2;
  }
  return 0;
}

function isDegreeSequenceAt(rawTokens: string[], idx: number): boolean {
  if (idx >= rawTokens.length) return false;
  const raw = String(rawTokens[idx] || '').trim();
  const unwrapped = raw.replace(/^[(\[{"'“‘]+|[)\].,;:!?"'”’]+$/g, '');
  if (unwrapped === '°') return true;
  const clean = cleanStenoLookupWord(raw);
  return clean === 'degree' || clean === 'degrees';
}

function resolveStenoSymbolCanonicalAt(
  rawTokens: string[],
  idx: number,
): { consumed: number; canonical: string; stripCharsRegex?: RegExp } | null {
  if (idx >= rawTokens.length) return null;
  const raw = String(rawTokens[idx] || '').trim();
  const unwrapped = raw.replace(/^[(\[{"'“‘]+|[)\].,;:!?"'”’]+$/g, '');
  const clean = cleanStenoLookupWord(raw);

  if (unwrapped === '&' || clean === 'and') {
    return { consumed: 1, canonical: '__SYM__and', stripCharsRegex: /&/g };
  }
  if (unwrapped === '@' || clean === 'at') {
    return { consumed: 1, canonical: '__SYM__at', stripCharsRegex: /@/g };
  }
  if (unwrapped === '+' || clean === 'plus') {
    return { consumed: 1, canonical: '__SYM__plus', stripCharsRegex: /\+/g };
  }
  if (unwrapped === '=' || clean === 'equals') {
    return { consumed: 1, canonical: '__SYM__equals', stripCharsRegex: /=/g };
  }
  if (clean === 'equal' && idx + 1 < rawTokens.length && cleanStenoLookupWord(rawTokens[idx + 1]) === 'to' && !/[.,;:!?)]$/.test(raw)) {
    return { consumed: 2, canonical: '__SYM__equals', stripCharsRegex: /=/g };
  }
  if (unwrapped === '°' || clean === 'degree' || clean === 'degrees') {
    return { consumed: 1, canonical: '__SYM__degree', stripCharsRegex: /°/g };
  }
  if (unwrapped === '§' || clean === 'section') {
    return { consumed: 1, canonical: '__SYM__section', stripCharsRegex: /§/g };
  }
  return null;
}

export interface StenoNormalizedToken {
  raw: string;
  cleanRaw: string;
  word: string;
  stem: string;
  verbRoot: string;
  punct: string;
  isStandalonePunct: boolean;
  isStenoEquivNormalized?: boolean;
}

/**
 * Converts a raw whitespace-separated token array into evaluation tokens.
 * When `enableStenoEquivalence` is TRUE (Audio & Pitman tabs ONLY):
 *  - Collapses "per cent" / "percent" / "%" (standalone or attached to numbers like "50%" vs "fifty per cent")
 *  - Normalizes numbers written as words <-> digits ("100" <-> "hundred" / "one hundred", "1st" <-> "first")
 *  - Normalizes abbreviations/short forms <-> long forms ("Govt." <-> "Government", "PM" <-> "Prime Minister", "Dr." <-> "Doctor")
 * When `enableStenoEquivalence` is FALSE (Typing Test), behaves identically to standard strict token parsing.
 */
function expandStenoInlineSymbolTokens(tokens: string[]): string[] {
  const expanded: string[] = [];
  for (const rawTok of tokens) {
    const tok = String(rawTok || '').trim();
    if (!tok) continue;
    // Preserve email addresses and URLs untouched
    if (
      /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:[.,;:!?)"'”’]*)$/i.test(tok) ||
      /^https?:\/\//i.test(tok) ||
      /^www\./i.test(tok)
    ) {
      expanded.push(tok);
      continue;
    }

    // Separate trailing attached currency symbols on numbers (e.g. "500$", "500₹,", "20€.") -> ["500", "$,"]
    const trailingCurMatch = /^([(\[{"'“‘]*)(\d[\d,]*(?:\.\d+)?)(US\$|CA\$|AU\$|Rs\.?|INR|USD|GBP|EUR|JPY|[₹$£€¥])([)\].,;:!?"'”’]*)$/i.exec(tok);
    if (trailingCurMatch) {
      expanded.push(`${trailingCurMatch[1]}${trailingCurMatch[2]}`);
      expanded.push(`${trailingCurMatch[3]}${trailingCurMatch[4]}`);
      continue;
    }

    // Separate inline symbols (&, +, =, non-email @, §) when glued to adjacent words/numbers ("you&me" -> "you", "&", "me")
    const splitStr = tok
      .replace(/([A-Za-z0-9₹$£€¥%°§])([&+=@])/g, '$1 $2')
      .replace(/([&+=@])([A-Za-z0-9₹$£€¥%°§])/g, '$1 $2')
      .replace(/(§)([A-Za-z0-9])/g, '$1 $2');
    const parts = splitStr.split(/\s+/).filter(Boolean);
    for (const part of parts) {
      expanded.push(part);
    }
  }
  return expanded;
}

export function buildEvaluationTokens(
  text: string,
  punctMode: string,
  enableStenoEquivalence: boolean,
  getVerbRootFn?: (w: string) => string,
): StenoNormalizedToken[] {
  const whitespaceTokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  const rawTokens = enableStenoEquivalence ? expandStenoInlineSymbolTokens(whitespaceTokens) : whitespaceTokens;
  const out: StenoNormalizedToken[] = [];

  const makeStem = (lower: string): string => {
    if (lower.endsWith('ies') && lower.length > 3) return lower.slice(0, -3) + 'y';
    if (lower.endsWith('es') && lower.length > 3) return lower.slice(0, -2);
    if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 2) return lower.slice(0, -1);
    return lower;
  };

  const extractNonPercentPunct = (rawStr: string, stripPct: boolean): string => {
    const p = extractTokenPunctuation(rawStr, punctMode);
    return stripPct ? p.replace(/%/g, '') : p;
  };

  const extractAbbrClausePunct = (rawStr: string): string => {
    const trailingOnly = String(rawStr || '').replace(/^[(\[{"'“‘]+/, '').replace(/[)\]”’"']+$/, '');
    const hasInternalOrAbbrDot =
      /^[A-Za-z][A-Za-z'’]{0,8}\.$/.test(trailingOnly) ||
      /^(?:[A-Za-z]{1,4}\.){2,}$/.test(trailingOnly);
    const abbrClauseMatch = /^(?:[A-Za-z][A-Za-z'’]{0,8}\.|(?:[A-Za-z]{1,4}\.){2,})([,;?!:])$/.exec(trailingOnly);
    const rawForPunct = hasInternalOrAbbrDot
      ? ''
      : (abbrClauseMatch ? abbrClauseMatch[1] : rawStr);
    return extractTokenPunctuation(rawForPunct, punctMode);
  };

  let idx = 0;
  while (idx < rawTokens.length) {
    if (enableStenoEquivalence) {
      // 1. Check multi-word abbreviation phrases first (e.g. "prime minister", "Rt. Hon.", "Goods & Services Tax" -> "__ABBR__...")
      let matchedMultiAbbr: { len: number; canonical: string } | null = null;
      for (const phrase of STENO_MULTI_ABBR_PHRASES) {
        if (idx + phrase.words.length > rawTokens.length) continue;
        let allMatch = true;
        for (let k = 0; k < phrase.words.length; k++) {
          const tokTrimmed = rawTokens[idx + k].trim();
          const tokClean = cleanStenoLookupWord(tokTrimmed);
          const tokIsAmpersand = tokTrimmed.replace(/^[(\[{"'“‘]+|[)\].,;:!?"'”’]+$/g, '') === '&';
          const wordMatches = tokClean === phrase.words[k] || (phrase.words[k] === 'and' && tokIsAmpersand);
          if (!wordMatches) {
            allMatch = false;
            break;
          }
          // Don't merge across sentence-ending punctuation before the final word of phrase,
          // unless the trailing period belongs to a short abbreviation (e.g. "Rt. Hon.", "Pvt. Ltd.", "U.S.A.")
          if (k < phrase.words.length - 1) {
            if (/[?!;]$/.test(tokTrimmed)) {
              allMatch = false;
              break;
            }
            if (tokTrimmed.endsWith('.') && phrase.words[k].length > 5 && !/^(?:[A-Za-z]{1,4}\.){2,}$/.test(tokTrimmed)) {
              allMatch = false;
              break;
            }
          }
        }
        if (allMatch) {
          matchedMultiAbbr = { len: phrase.words.length, canonical: phrase.canonical };
          break;
        }
      }
      if (matchedMultiAbbr) {
        const slice = rawTokens.slice(idx, idx + matchedMultiAbbr.len);
        const joinedRaw = slice.join(' ');
        const lastRaw = slice[slice.length - 1];
        const isLastShortAbbrev = cleanStenoLookupWord(lastRaw) !== 'honorable' &&
          cleanStenoLookupWord(lastRaw) !== 'honourable' &&
          /^(?:[A-Za-z][A-Za-z'’]{0,8}\.|(?:[A-Za-z]{1,4}\.){2,})[,;?!:]?$/.test(
            lastRaw.replace(/^[(\[{"'“‘]+/, '').replace(/[)\]”’"']+$/, ''),
          );
        const punct = isLastShortAbbrev
          ? extractAbbrClausePunct(lastRaw)
          : extractTokenPunctuation(lastRaw, punctMode);
        out.push({
          raw: joinedRaw,
          cleanRaw: joinedRaw,
          word: matchedMultiAbbr.canonical,
          stem: matchedMultiAbbr.canonical,
          verbRoot: '',
          punct,
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += matchedMultiAbbr.len;
        continue;
      }

      // 2. Check attached or prefix currency + number ("₹500", "Rs.500/-", "Rs. 500", "INR 500", "rupees five hundred", "$100", "US$50")
      const curTokRaw = rawTokens[idx];
      const leadOpenMatch = /^([(\[{"'“‘]*)(.*)$/.exec(curTokRaw);
      const leadOpenPunct = leadOpenMatch ? leadOpenMatch[1] : '';
      const tokAfterOpen = leadOpenMatch ? leadOpenMatch[2] : curTokRaw;
      const attachedCurMatch = STENO_CURRENCY_SYMBOL_PREFIX_REGEX.exec(tokAfterOpen);
      if (attachedCurMatch) {
        const curCode = normalizeCurrencyPrefixCode(attachedCurMatch[1]);
        const remainderNumTok = tokAfterOpen.slice(attachedCurMatch[1].length);
        const synthSlice = [remainderNumTok, ...rawTokens.slice(idx + 1)];
        const curNumSeq = consumeNumberSequence(synthSlice, 0);
        if (curNumSeq && !curNumSeq.hasPercent && !curNumSeq.hasDegree && !curNumSeq.isOrdinal) {
          const totalConsumed = curNumSeq.consumed;
          const slice = rawTokens.slice(idx, idx + totalConsumed);
          const joinedRaw = slice.join(' ');
          const lastNumRaw = totalConsumed === 1 ? remainderNumTok : slice[slice.length - 1];
          const boundaryPunctSource = leadOpenPunct + lastNumRaw
            .replace(/\/-+([)\].,;:!?"'”’]*)$/, '$1')
            .replace(/[A-Za-z0-9]+(?:[-,.'’][A-Za-z0-9]+)*/g, '');
          const canonical = `__MONEY__${curCode}__${curNumSeq.value}`;
          out.push({
            raw: joinedRaw,
            cleanRaw: joinedRaw,
            word: canonical,
            stem: canonical,
            verbRoot: '',
            punct: extractTokenPunctuation(boundaryPunctSource, punctMode),
            isStandalonePunct: false,
            isStenoEquivNormalized: true,
          });
          idx += totalConsumed;
          continue;
        }
      }

      const prefixCurCode = !/[.,;:!?)]$/.test(curTokRaw.replace(/^Rs\.$/i, 'Rs').replace(/^Re\.$/i, 'Re'))
        ? normalizeCurrencyCodeFromToken(curTokRaw, true)
        : null;
      if (prefixCurCode && idx + 1 < rawTokens.length) {
        const nextNumSeq = consumeNumberSequence(rawTokens, idx + 1);
        const isValidRePrefix = !/^re\.?$/i.test(cleanStenoLookupWord(curTokRaw)) || nextNumSeq?.value === '1';
        if (nextNumSeq && isValidRePrefix && !nextNumSeq.hasPercent && !nextNumSeq.hasDegree && !nextNumSeq.isOrdinal) {
          const totalConsumed = 1 + nextNumSeq.consumed;
          const slice = rawTokens.slice(idx, idx + totalConsumed);
          const joinedRaw = slice.join(' ');
          const lastRaw = slice[slice.length - 1];
          const boundaryPunctSource = leadOpenPunct + lastRaw
            .replace(/\/-+([)\].,;:!?"'”’]*)$/, '$1')
            .replace(/[A-Za-z0-9]+(?:[-,.'’][A-Za-z0-9]+)*/g, '');
          const canonical = `__MONEY__${prefixCurCode}__${nextNumSeq.value}`;
          out.push({
            raw: joinedRaw,
            cleanRaw: joinedRaw,
            word: canonical,
            stem: canonical,
            verbRoot: '',
            punct: extractTokenPunctuation(boundaryPunctSource, punctMode),
            isStandalonePunct: false,
            isStenoEquivNormalized: true,
          });
          idx += totalConsumed;
          continue;
        }
      }

      // 3. Check number sequence (digits or words) + optional trailing "%"/"percent"/"per cent", "°"/"degree(s)", or postfix currency ("500 rupees", "five hundred dollars")
      const numSeq = consumeNumberSequence(rawTokens, idx);
      if (numSeq) {
        let totalConsumed = numSeq.consumed;
        let hasPct = numSeq.hasPercent;
        let hasDeg = numSeq.hasDegree;
        let postfixCurCode: string | null = null;
        if (!hasPct && !hasDeg) {
          const pctConsumed = isPercentSequenceAt(rawTokens, idx + totalConsumed);
          if (pctConsumed > 0) {
            hasPct = true;
            totalConsumed += pctConsumed;
          } else if (isDegreeSequenceAt(rawTokens, idx + totalConsumed)) {
            hasDeg = true;
            totalConsumed += 1;
          } else if (!numSeq.isOrdinal && idx + totalConsumed < rawTokens.length) {
            const lastNumBeforeCur = String(rawTokens[idx + totalConsumed - 1] || '').replace(/\/-+$/, '');
            if (!/[.,;:!?)]$/.test(lastNumBeforeCur.trim())) {
              const candCur = normalizeCurrencyCodeFromToken(rawTokens[idx + totalConsumed], numSeq.value === '1');
              if (candCur) {
                postfixCurCode = candCur;
                totalConsumed += 1;
              }
            }
          }
        }
        const slice = rawTokens.slice(idx, idx + totalConsumed);
        const joinedRaw = slice.join(' ');
        const lastRaw = slice[slice.length - 1];
        const boundaryPunctSource = postfixCurCode
          ? (/[.,;:!?)]$/.test(lastRaw.replace(/^rs\.?$/i, 'rs')) ? lastRaw.slice(-1) : '')
          : lastRaw
            .replace(/\/-+([)\].,;:!?"'”’]*)$/, '$1')
            .replace(/[₹$£€¥°]+/g, '')
            .replace(/[A-Za-z0-9]+(?:[-,.'’][A-Za-z0-9]+)*/g, '');
        const punct = extractNonPercentPunct(boundaryPunctSource, hasPct);
        const canonical = hasPct
          ? `__NUMPCT__${numSeq.value}`
          : (hasDeg
            ? `__NUMDEG__${numSeq.value}`
            : (postfixCurCode
              ? `__MONEY__${postfixCurCode}__${numSeq.value}`
              : (numSeq.hasRupeeSlash
                ? `__MONEY__INR__${numSeq.value}`
                : (numSeq.isOrdinal ? `__ORD__${numSeq.value}` : `__NUM__${numSeq.value}`))));
        out.push({
          raw: joinedRaw,
          cleanRaw: joinedRaw,
          word: canonical,
          stem: canonical,
          verbRoot: '',
          punct,
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += totalConsumed;
        continue;
      }

      // 4. Check standalone "%" / "percent" / "per cent"
      const standalonePct = isPercentSequenceAt(rawTokens, idx);
      if (standalonePct > 0) {
        const slice = rawTokens.slice(idx, idx + standalonePct);
        const joinedRaw = slice.join(' ');
        const lastRaw = slice[slice.length - 1];
        const punct = extractNonPercentPunct(lastRaw, true);
        out.push({
          raw: joinedRaw,
          cleanRaw: joinedRaw,
          word: '__PERCENT__',
          stem: '__PERCENT__',
          verbRoot: '',
          punct,
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += standalonePct;
        continue;
      }

      // 5. Check standalone currency symbol/word ("₹" <-> "Rs." <-> "INR" <-> "rupee"/"rupees", "$" <-> "USD" <-> "dollar(s)", etc.)
      const standaloneCurCode = normalizeCurrencyCodeFromToken(rawTokens[idx], false);
      if (standaloneCurCode && !(standaloneCurCode === 'GBP' && cleanStenoLookupWord(rawTokens[idx]) === 'pound')) {
        const singleTokCur = rawTokens[idx];
        const cleanCurSource = singleTokCur.replace(/[₹$£€¥]/g, '').replace(/^rs\.?$/i, '');
        const curCanon = `__CUR__${standaloneCurCode}`;
        out.push({
          raw: singleTokCur,
          cleanRaw: stripAllTokenPunctuation(singleTokCur) || singleTokCur,
          word: curCanon,
          stem: curCanon,
          verbRoot: '',
          punct: extractTokenPunctuation(cleanCurSource, punctMode),
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += 1;
        continue;
      }

      // 6. Check "@<number>" or "@<currency>" without touching email addresses (e.g. "@500" -> "__SYM__at" + "__NUM__500", "@₹500" -> "__SYM__at" + "__MONEY__INR__500")
      const atNumMatch = /^([(\[{"'“‘]*)@([₹$£€¥\d].*)$/.exec(rawTokens[idx]);
      if (atNumMatch) {
        const symRaw = `${atNumMatch[1]}@`;
        out.push({
          raw: symRaw,
          cleanRaw: '@',
          word: '__SYM__at',
          stem: '__SYM__at',
          verbRoot: '',
          punct: extractTokenPunctuation(atNumMatch[1], punctMode),
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        rawTokens[idx] = atNumMatch[2];
        continue;
      }

      // 7. Check sign/symbol equivalences (& <-> and, @ <-> at, + <-> plus, = <-> equals/equal to, ° <-> degree/degrees, § <-> section)
      const symMatch = resolveStenoSymbolCanonicalAt(rawTokens, idx);
      if (symMatch) {
        const slice = rawTokens.slice(idx, idx + symMatch.consumed);
        const joinedRaw = slice.join(' ');
        const lastRaw = slice[slice.length - 1];
        const punctSrc = symMatch.stripCharsRegex ? lastRaw.replace(symMatch.stripCharsRegex, '') : lastRaw;
        out.push({
          raw: joinedRaw,
          cleanRaw: stripAllTokenPunctuation(joinedRaw) || joinedRaw,
          word: symMatch.canonical,
          stem: symMatch.canonical,
          verbRoot: '',
          punct: extractTokenPunctuation(punctSrc, punctMode),
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += symMatch.consumed;
        continue;
      }

      // 8. Check dotted clock suffixes (a.m. / p.m.) without hijacking English verb "am" or "PM" (Prime Minister)
      const singleTok = rawTokens[idx];
      const trailingOnly = singleTok.replace(/^[(\[{"'“‘]+/, '').replace(/[)\]”’"']+$/, '');
      const bareTimeToken = trailingOnly.replace(/[,;?!:]+$/, '').toLowerCase();
      if (bareTimeToken === 'a.m.' || bareTimeToken === 'a.m' || bareTimeToken === 'p.m.' || bareTimeToken === 'p.m') {
        const timeCanon = bareTimeToken.startsWith('a') ? '__ABBR__time_am' : '__ABBR__time_pm';
        const clauseMatch = /^(?:a\.m\.?|p\.m\.?)([,;?!:])$/i.exec(trailingOnly);
        const punct = extractTokenPunctuation(clauseMatch ? clauseMatch[1] : '', punctMode);
        out.push({
          raw: singleTok,
          cleanRaw: stripAllTokenPunctuation(singleTok) || singleTok,
          word: timeCanon,
          stem: timeCanon,
          verbRoot: '',
          punct,
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += 1;
        continue;
      }

      // 9. Check single-word abbreviation / long-form canonicalization (e.g. "govt." <-> "government", "hon." <-> "honourable", "i.e." <-> "that is")
      const cleanedSingle = cleanStenoLookupWord(singleTok);
      const singleAbbrCanon = cleanedSingle ? STENO_SINGLE_ABBR_CANONICAL.get(cleanedSingle) : undefined;
      if (singleAbbrCanon) {
        // Ignore abbreviation period (e.g. "Mr.", "Dr.", "Govt.", "Hon.", "Hon'ble.", "e.g.", "i.e.", "M.P.") while preserving real clause punctuation (e.g. "Hon.,", "e.g.,")
        const punct = extractAbbrClausePunct(singleTok);
        out.push({
          raw: singleTok,
          cleanRaw: stripAllTokenPunctuation(singleTok) || singleTok,
          word: singleAbbrCanon,
          stem: singleAbbrCanon,
          verbRoot: '',
          punct,
          isStandalonePunct: false,
          isStenoEquivNormalized: true,
        });
        idx += 1;
        continue;
      }
    }

    // Standard strict token parsing (Typing Test or non-special tokens)
    const token = rawTokens[idx];
    idx += 1;
    const cleanRaw = stripAllTokenPunctuation(token);
    const punct = extractTokenPunctuation(token, punctMode);
    const isStandalonePunct = !cleanRaw;
    if (isStandalonePunct && !punct) continue;

    const lower = isStandalonePunct ? `__PUNCT__${punct}` : cleanRaw.toLowerCase();
    const stem = isStandalonePunct ? lower : makeStem(lower);
    const verbRoot = isStandalonePunct ? '' : (getVerbRootFn ? getVerbRootFn(lower) : lower);

    out.push({
      raw: token,
      cleanRaw: isStandalonePunct ? punct : cleanRaw,
      word: lower,
      stem,
      verbRoot,
      punct,
      isStandalonePunct,
    });
  }

  return out;
}

/**
 * Checks whether two short snippets/words are considered equivalent under Audio & Pitman steno rules
 * (abbreviations/short-long forms, number words vs digits, per cent vs %).
 */
export function areStenoEquivalentExpressions(expectedExpr: string, typedExpr: string): boolean {
  const a = buildEvaluationTokens(expectedExpr, 'ignore', true);
  const b = buildEvaluationTokens(typedExpr, 'ignore', true);
  if (a.length === 0 || a.length !== b.length) return false;
  return a.every((tok, idx) => tok.word === b[idx].word);
}

/**
 * Hoisted irregular singular/plural lookup map (zero per-cell allocations during O(m*n) DP).
 */
export const IRREGULAR_PLURALS_MAP: Record<string, string> = {
  child: 'children', children: 'child',
  man: 'men', men: 'man',
  woman: 'women', women: 'woman',
  person: 'people', people: 'person',
  foot: 'feet', feet: 'foot',
  tooth: 'teeth', teeth: 'tooth',
  mouse: 'mice', mice: 'mouse',
  datum: 'data', data: 'datum',
  criterion: 'criteria', criteria: 'criterion',
  phenomenon: 'phenomena', phenomena: 'phenomenon',
  analysis: 'analyses', analyses: 'analysis',
  basis: 'bases', bases: 'basis',
  crisis: 'crises', crises: 'crisis',
  index: 'indices', indices: 'index',
  leaf: 'leaves', leaves: 'leaf',
  life: 'lives', lives: 'life',
  wife: 'wives', wives: 'wife',
  wolf: 'wolves', wolves: 'wolf',
};

/**
 * Allocation-free singular/plural pair detector used inside evaluation DP and backtracking.
 */
export function isSingularPluralPairFast(
  w1: string,
  w2: string,
  s1?: string,
  s2?: string,
): boolean {
  if (!w1 || !w2 || w1 === w2) return false;
  if (s1 && s2 && s1 === s2) return true;
  if (IRREGULAR_PLURALS_MAP[w1] === w2) return true;
  const lenDiff = w1.length - w2.length;
  if (lenDiff === -1 && w2.charCodeAt(w2.length - 1) === 115 && w2.startsWith(w1)) return true;
  if (lenDiff === 1 && w1.charCodeAt(w1.length - 1) === 115 && w1.startsWith(w2)) return true;
  if (lenDiff === -2 && w2.endsWith('es') && w2.startsWith(w1)) return true;
  if (lenDiff === 2 && w1.endsWith('es') && w1.startsWith(w2)) return true;
  if (lenDiff === -2 && w1.endsWith('y') && w2.endsWith('ies') && w2.startsWith(w1.slice(0, -1))) return true;
  if (lenDiff === 2 && w2.endsWith('y') && w1.endsWith('ies') && w1.startsWith(w2.slice(0, -1))) return true;
  return false;
}

/**
 * Checks if two evaluation tokens align (exact word, stem, singular/plural, or verb root).
 */
export function doEvaluationTokensAlign(rTok: StenoNormalizedToken, uTok: StenoNormalizedToken): boolean {
  const rw = rTok.word;
  const uw = uTok.word;
  if (rw === uw) return true;
  if (rTok.isStandalonePunct || uTok.isStandalonePunct) return false;
  if (rTok.stem && rTok.stem === uTok.stem) return true;
  if (isSingularPluralPairFast(rw, uw, rTok.stem, uTok.stem)) return true;
  const rv = rTok.verbRoot;
  const uv = uTok.verbRoot;
  if (rv && uv) {
    if (rv === uv) return true;
    const d = rv.length - uv.length;
    if (d === -1 && uv.charCodeAt(uv.length - 1) === 101 && uv.startsWith(rv)) return true;
    if (d === 1 && rv.charCodeAt(rv.length - 1) === 101 && rv.startsWith(uv)) return true;
  }
  return false;
}

export interface FlatDpAlignmentResult {
  dpFlat: Int32Array | null;
  stride: number;
  m: number;
  n: number;
  lcsLength: number;
}

/**
 * Synchronous flat Int32Array LCS DP (zero 2D array allocations, fast exact-match short-circuit).
 */
export function computeStenoAlignmentDpFlat(
  refTokens: StenoNormalizedToken[],
  userTokens: StenoNormalizedToken[],
): FlatDpAlignmentResult {
  const m = refTokens.length;
  const n = userTokens.length;
  const stride = n + 1;
  if (m === 0 || n === 0 || (m * n) > 4000000) {
    return { dpFlat: null, stride, m, n, lcsLength: 0 };
  }
  const dpFlat = new Int32Array((m + 1) * stride);
  for (let ri = 1; ri <= m; ri++) {
    const rTok = refTokens[ri - 1];
    const rowOff = ri * stride;
    const prevOff = (ri - 1) * stride;
    for (let cj = 1; cj <= n; cj++) {
      if (doEvaluationTokensAlign(rTok, userTokens[cj - 1])) {
        dpFlat[rowOff + cj] = dpFlat[prevOff + (cj - 1)] + 1;
      } else {
        const upVal = dpFlat[prevOff + cj];
        const leftVal = dpFlat[rowOff + (cj - 1)];
        dpFlat[rowOff + cj] = upVal >= leftVal ? upVal : leftVal;
      }
    }
  }
  return { dpFlat, stride, m, n, lcsLength: dpFlat[m * stride + n] };
}

/**
 * Chunked async flat Int32Array LCS DP that yields only when a slice exceeds 14ms so the UI
 * stays responsive and renders smooth 1% -> 100% progress even on huge passages.
 */
export async function computeStenoAlignmentDpAsync(
  refTokens: StenoNormalizedToken[],
  userTokens: StenoNormalizedToken[],
  onProgress?: (fraction: number) => void,
): Promise<FlatDpAlignmentResult> {
  const m = refTokens.length;
  const n = userTokens.length;
  const stride = n + 1;
  if (m === 0 || n === 0 || (m * n) > 4000000) {
    if (onProgress) onProgress(1);
    return { dpFlat: null, stride, m, n, lcsLength: 0 };
  }
  const dpFlat = new Int32Array((m + 1) * stride);
  const chunkRows = Math.max(24, Math.min(160, Math.ceil(m / 12)));
  const nowFn = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  let lastYieldMs = nowFn();

  for (let ri = 1; ri <= m; ri++) {
    const rTok = refTokens[ri - 1];
    const rowOff = ri * stride;
    const prevOff = (ri - 1) * stride;
    for (let cj = 1; cj <= n; cj++) {
      if (doEvaluationTokensAlign(rTok, userTokens[cj - 1])) {
        dpFlat[rowOff + cj] = dpFlat[prevOff + (cj - 1)] + 1;
      } else {
        const upVal = dpFlat[prevOff + cj];
        const leftVal = dpFlat[rowOff + (cj - 1)];
        dpFlat[rowOff + cj] = upVal >= leftVal ? upVal : leftVal;
      }
    }
    if (ri % chunkRows === 0 || ri === m) {
      if (onProgress) onProgress(ri / m);
      if (ri < m && (nowFn() - lastYieldMs) >= 14) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYieldMs = nowFn();
      }
    }
  }
  return { dpFlat, stride, m, n, lcsLength: dpFlat[m * stride + n] };
}

/**
 * Computes the number of reference tokens covered by a word or 5-stroke character limit.
 */
export function computeTokenCountForLimit(
  tokens: StenoNormalizedToken[],
  limitVal: number,
  is5StrokeRule: boolean,
): number {
  const safeLimit = Math.max(0, Math.floor(Number(limitVal) || 0));
  if (safeLimit <= 0 || !Array.isArray(tokens) || tokens.length === 0) return 0;
  if (!is5StrokeRule) {
    return Math.min(tokens.length, safeLimit);
  }
  let accChars = 0;
  for (let idx = 0; idx < tokens.length; idx++) {
    const rawLen = String(tokens[idx]?.raw || '').length;
    accChars += (idx > 0 ? 1 : 0) + rawLen;
    if (accChars >= safeLimit) {
      return idx + 1;
    }
  }
  return tokens.length;
}

/**
 * Determines whether a Typing / Skill Typing test has an explicit word or stroke target limit
 * (either set in Admin Evaluation Rules, selected manually by the user, or sliced via Live Test range).
 */
export function hasExplicitTypingWordLimit(
  rules?: Record<string, any> | null,
  historyItem?: Record<string, any> | null,
): boolean {
  const r = rules && typeof rules === 'object' ? rules : {};
  const h = historyItem && typeof historyItem === 'object' ? historyItem : {};
  if (h.hasExplicitWordLimit === true || h.HasExplicitWordLimit === true) return true;
  if (h.hasExplicitWordLimit === false || h.HasExplicitWordLimit === false) return false;
  if (Number(r._manualUserLimitApplied) > 0 || Number(h.manualUserLimitApplied) > 0) return true;
  const initVal = parseInt(String(r.initialWords ?? r.minInitialWords ?? 0), 10);
  const initMode = String(r.initialWordsMode || '').trim().toLowerCase();
  if (Number.isFinite(initVal) && initVal > 0 && (initMode === 'custom' || !initMode)) return true;
  const ov = (h.customOverrides && typeof h.customOverrides === 'object') ? h.customOverrides : null;
  if (ov && (Number(ov.wordFrom) > 0 || Number(ov.wordTo) > 0)) return true;
  if (Number(h.wordFrom || h.WordFrom) > 0 || Number(h.wordTo || h.WordTo) > 0) return true;
  return false;
}

/**
 * For Typing / Skill Typing tests WITHOUT an explicit word limit, bounds the reference
 * token window to prevent naive full-passage LCS from latching onto distant repeated words
 * and returns the bounded lookahead length. Trailing omissions after the user's last typed
 * word are excluded during backtracking.
 */
export function computeTypingLookaheadBound(
  refLength: number,
  userLength: number,
  shouldExcludeUnreached: boolean,
): number {
  if (!shouldExcludeUnreached || userLength <= 0 || refLength <= userLength) {
    return refLength;
  }
  const slack = Math.max(25, Math.ceil(userLength * 0.25));
  return Math.min(refLength, userLength + slack);
}

export interface MasterPassagePolicyInput {
  isStenoExam: boolean;
  rules?: Record<string, any> | null;
  historyItem?: Record<string, any> | null;
  fullRefTokens: StenoNormalizedToken[];
  userTokensLength: number;
  showingCompletePassageOverride?: boolean;
  is5StrokeRule?: boolean;
}

export interface MasterPassagePolicyResult {
  mode: 'full_strict' | 'last_typed_only' | 'last_typed_with_min_floor';
  shouldExcludeUnreachedTrailing: boolean;
  minMasterTokens: number;
  adminMinLimit: number;
  userModifiedLimit: boolean;
  lookaheadBound: number;
}

/**
 * Authoritative master passage evaluation policy across all test modes:
 * - Audio & Pitman (isStenoExam === true): ALWAYS evaluate the complete full passage (or selected range slice) strictly.
 * - Skill Typing & Uploaded Learning Passage (isStenoExam === false):
 *   1) Admin set "Show Full Passage" (adminMinLimit === 0) and user did NOT set a custom limit:
 *      -> Master passage = only till the last word user typed (trailing untyped words excluded).
 *   2) Admin set word/stroke limit A > 0 and user did NOT modify it:
 *      -> Master passage = exact set limit A (evaluated strictly).
 *   3) User modified the limit (entered U >= A, or clicked "Show Complete Passage"):
 *      -> Master passage = user's last typed word, WITH A HARD FLOOR of the set minimum limit A
 *         (if user typed less than A, master passage = A; neither limit nor master passage can drop below A).
 */
export function resolveMasterPassageEvaluationPolicy(
  input: MasterPassagePolicyInput,
): MasterPassagePolicyResult {
  const fullLen = Array.isArray(input.fullRefTokens) ? input.fullRefTokens.length : 0;
  const userLen = Math.max(0, Math.floor(Number(input.userTokensLength) || 0));
  const r = input.rules && typeof input.rules === 'object' ? input.rules : {};
  const h = input.historyItem && typeof input.historyItem === 'object' ? input.historyItem : {};
  const is5Stroke = Boolean(
    input.is5StrokeRule !== undefined
      ? input.is5StrokeRule
      : ((h.wordCountRule || r.wordCountRule) === '5stroke'),
  );

  // Audio & Pitman (including Live Audio / Live Pitman reopened from history):
  // full passage -> full; selected range -> exact range (never truncated to last typed word)
  const liveCatHint = String(
    h.liveTestCategory || h.LiveTestCategory || h.tabType || h.TabType || h.sourceType || h.SourceType || h.ExamCategory || h.examCategory || h.materialType || '',
  ).trim().toLowerCase();
  const isLiveHint = Boolean(
    h.isLiveTest === true || h.IsLiveTest === true ||
    String(h.isLiveTest || h.IsLiveTest || '').toLowerCase() === 'true' ||
    (h.liveTestId && String(h.liveTestId).trim() !== '-') ||
    (h.LiveTestID && String(h.LiveTestID).trim() !== '-') ||
    (h.LiveTestId && String(h.LiveTestId).trim() !== '-'),
  );
  const isLiveAudioOrPitman = isLiveHint && (
    liveCatHint.includes('audio') ||
    liveCatHint.includes('pitman') ||
    liveCatHint.includes('dictation')
  );
  if (input.isStenoExam || h.isStenoExam === true || isLiveAudioOrPitman) {
    return {
      mode: 'full_strict',
      shouldExcludeUnreachedTrailing: false,
      minMasterTokens: fullLen,
      adminMinLimit: 0,
      userModifiedLimit: false,
      lookaheadBound: fullLen,
    };
  }

  const parsePosInt = (v: unknown) => {
    const n = parseInt(String(v ?? 0), 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const explicitUserModified = Boolean(
    input.showingCompletePassageOverride ||
    r._userModifiedLimit === true ||
    h.userModifiedLimit === true ||
    h.UserModifiedLimit === true ||
    h.showingCompletePassageOverride === true ||
    parsePosInt(r._manualUserLimitApplied) > 0 ||
    parsePosInt(h.manualUserLimitApplied) > 0,
  );

  const initMode = String(r.initialWordsMode || '').trim().toLowerCase();
  const ruleInitialVal = (initMode === 'all') ? 0 : parsePosInt(r.initialWords ?? r.minInitialWords ?? r.minInitialWordsShown);
  const storedAdminFloor = parsePosInt(
    h.adminMinInitialWords ?? h.AdminMinInitialWords ?? r._adminMinInitialWords,
  );
  // If user modified the limit, adminMinLimit comes from storedAdminFloor (0 if admin had Show Full Passage)
  const adminMinLimit = explicitUserModified
    ? storedAdminFloor
    : (storedAdminFloor > 0 ? storedAdminFloor : ruleInitialVal);

  const explicitManualLimit = parsePosInt(r._manualUserLimitApplied ?? h.manualUserLimitApplied);
  const storedMinTokens = parsePosInt(h.minMasterTokens ?? h.MinMasterTokens);

  const ov = (h.customOverrides && typeof h.customOverrides === 'object') ? h.customOverrides : null;
  const hasLiveWordRange = Boolean(
    (ov && (parsePosInt(ov.wordFrom) > 0 || parsePosInt(ov.wordTo) > 0)) ||
    parsePosInt(h.wordFrom ?? h.WordFrom) > 0 ||
    parsePosInt(h.wordTo ?? h.WordTo) > 0,
  );

  // Case A: User modified the limit (increased above admin limit OR toggled "Show Complete Passage")
  if (explicitUserModified) {
    const floorLimitUnits = adminMinLimit > 0 ? adminMinLimit : 0;
    const minTokens = storedMinTokens > 0
      ? Math.min(fullLen, storedMinTokens)
      : (floorLimitUnits > 0
          ? computeTokenCountForLimit(input.fullRefTokens, floorLimitUnits, is5Stroke)
          : 0);
    const canExclude = userLen > 0 && fullLen > Math.max(userLen, minTokens);
    const lookahead = canExclude
      ? Math.min(fullLen, Math.max(minTokens, computeTypingLookaheadBound(fullLen, userLen, true)))
      : fullLen;
    return {
      mode: minTokens > 0 ? 'last_typed_with_min_floor' : 'last_typed_only',
      shouldExcludeUnreachedTrailing: canExclude,
      minMasterTokens: minTokens,
      adminMinLimit: floorLimitUnits,
      userModifiedLimit: true,
      lookaheadBound: lookahead,
    };
  }

  // Case B: Explicit untouched limit (Admin set initialWords OR Live Test range OR explicit history flag)
  const hasUntouchedExplicitLimit =
    adminMinLimit > 0 ||
    explicitManualLimit > 0 ||
    hasLiveWordRange ||
    h.hasExplicitWordLimit === true ||
    h.HasExplicitWordLimit === true;

  if (hasUntouchedExplicitLimit && h.hasExplicitWordLimit !== false && h.HasExplicitWordLimit !== false) {
    return {
      mode: 'full_strict',
      shouldExcludeUnreachedTrailing: false,
      minMasterTokens: fullLen,
      adminMinLimit,
      userModifiedLimit: false,
      lookaheadBound: fullLen,
    };
  }

  // Case C: Admin set "Show Full Passage" (no word/stroke limit) and user did not modify it
  const shouldExclude = userLen > 0 && fullLen > userLen;
  return {
    mode: 'last_typed_only',
    shouldExcludeUnreachedTrailing: shouldExclude,
    minMasterTokens: 0,
    adminMinLimit: 0,
    userModifiedLimit: false,
    lookaheadBound: computeTypingLookaheadBound(fullLen, userLen, shouldExclude),
  };
}

/**
 * Strictly identifies whether a comparison report belongs to an Audio Dictation test.
 * Returns FALSE for Typing, Skill Typing, Touch Typing, Pitman Shorthand, and CBT exams
 * so Steno Pad images and audio-sync review widgets only appear on Audio Dictation reports.
 */
export function isStrictAudioDictationReport(
  historyItem?: Record<string, any> | null,
  rules?: Record<string, any> | null,
  examNameVal = '',
  matchedMaterial?: Record<string, any> | null,
): boolean {
  const h = historyItem && typeof historyItem === 'object' ? historyItem : {};
  const r = rules && typeof rules === 'object' ? rules : {};
  const rawCbtFlag = h.isCbtExam ?? h.IsCbtExam;
  const isCbt = rawCbtFlag === true || rawCbtFlag === 1 || ['true', 'yes', '1'].includes(String(rawCbtFlag ?? '').trim().toLowerCase());
  if (isCbt) return false;

  const tabStr = String(h.tabType || h.TabType || r.tabType || h.evaluationRules?.tabType || '').trim().toLowerCase();
  const liveCatStr = String(h.liveTestCategory || h.LiveTestCategory || r.liveTestCategory || h.evaluationRules?.liveTestCategory || '').trim().toLowerCase();
  const matType = String(matchedMaterial?.Type || matchedMaterial?.type || '').trim().toLowerCase();
  const subtabKey = String(h.activeTestSubtabKey || h.subtabKey || '').trim().toLowerCase();

  if (
    tabStr === 'cbttest' || liveCatStr === 'cbttest' ||
    tabStr === 'pitman' || liveCatStr === 'pitman' || matType === 'pitman' || subtabKey.startsWith('pitman') ||
    tabStr === 'typingtest' || tabStr === 'learningtyping' || liveCatStr === 'typingtest' || matType === 'typingtest' || subtabKey.startsWith('typing') || subtabKey.startsWith('learning')
  ) {
    return false;
  }

  if (
    tabStr === 'audio' ||
    liveCatStr === 'audio' ||
    (liveCatStr.includes('audio') && !liveCatStr.includes('typing') && !liveCatStr.includes('cbt')) ||
    matType === 'audio' ||
    subtabKey.startsWith('audio')
  ) {
    return true;
  }

  const labelLow = String(examNameVal || h.ExamName || h.examName || h.TestTitle || h.Category || h.Type || '').toLowerCase();
  if (labelLow.includes('pitman') || labelLow.includes('typing') || labelLow.includes('touch-typing') || labelLow.includes('learning') || labelLow.includes('cbt') || labelLow.includes('mcq')) {
    if (!labelLow.includes('audio') && !labelLow.includes('dictation')) {
      return false;
    }
  }
  return labelLow.includes('audio') || labelLow.includes('dictation');
}

export interface StenoEquivalenceContext {
  examName?: string;
  tabType?: string;
  subtabKey?: string;
  ruleTabType?: string;
  activeTab?: string;
  originTab?: string;
  liveTestCategory?: string;
  materialType?: string;
  hasAudioId?: boolean;
  hasPitmanDom?: boolean;
  hasAudioDom?: boolean;
}

/**
 * Strictly scopes Numbers (digits <-> words), Percent (% <-> per cent),
 * Abbreviations (Govt. <-> Government), Honorifics (Hon. <-> Honourable), and
 * Steno spelling variants ONLY to Audio & Dictation and Pitman Shorthand.
 * Always returns FALSE for Typing Test, Skill Typing, Touch-Typing, and CBT exams.
 */
export function isAudioOrPitmanEquivalenceEnabled(ctx: StenoEquivalenceContext): boolean {
  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const tabType = norm(ctx.tabType);
  const ruleTabType = norm(ctx.ruleTabType);
  const liveCat = norm(ctx.liveTestCategory);
  const matType = norm(ctx.materialType);
  const activeTab = norm(ctx.activeTab);
  const originTab = norm(ctx.originTab);
  const subtabKey = norm(ctx.subtabKey);
  const examName = norm(ctx.examName);

  const nonStenoModules = new Set([
    'typingtest', 'typing', 'learningtyping', 'learning',
    'cbttest', 'cbt', 'word', 'words', 'pdf', 'video', 'videocourse', 'books',
  ]);

  const liveCatIsAudioOrPitman =
    liveCat === 'audio' ||
    liveCat === 'pitman' ||
    ((liveCat.includes('audio') || liveCat.includes('pitman') || liveCat.includes('dictation')) &&
      !liveCat.includes('typing') &&
      !liveCat.includes('cbt'));

  // Explicit Audio / Pitman live category or origin ALWAYS takes precedence over stale ruleTabType / subtabKey
  if (
    tabType === 'audio' || tabType === 'pitman' ||
    liveCatIsAudioOrPitman ||
    originTab === 'audio' || originTab === 'pitman' ||
    matType === 'audio' || matType === 'pitman'
  ) {
    return true;
  }

  if (
    nonStenoModules.has(tabType) ||
    nonStenoModules.has(ruleTabType) ||
    nonStenoModules.has(liveCat) ||
    nonStenoModules.has(matType) ||
    nonStenoModules.has(activeTab) ||
    nonStenoModules.has(originTab)
  ) {
    return false;
  }
  if (
    subtabKey.startsWith('typing') ||
    subtabKey.startsWith('learning') ||
    subtabKey.startsWith('cbt')
  ) {
    return false;
  }

  if (
    ruleTabType === 'audio' || ruleTabType === 'pitman' ||
    activeTab === 'audio' || activeTab === 'pitman' ||
    subtabKey.startsWith('audio') || subtabKey.startsWith('pitman') ||
    Boolean(ctx.hasAudioId) ||
    Boolean(ctx.hasPitmanDom) ||
    Boolean(ctx.hasAudioDom)
  ) {
    return true;
  }

  const hasAudioOrPitmanLabel =
    examName.includes('audio') ||
    examName.includes('dictation') ||
    examName.includes('pitman');
  const hasTypingLabel =
    examName.includes('typing') ||
    examName.includes('touch-typing') ||
    examName.includes('learning') ||
    examName.includes('cbt');

  if (hasTypingLabel && !hasAudioOrPitmanLabel) {
    return false;
  }
  return hasAudioOrPitmanLabel;
}

/**
 * Finds the exact end token count in the reference passage that corresponds to the
 * user's last actually reached word when "Up to Last Reached" evaluation scope is active.
 * Scores prefix lengths `k` by `3 * dp(k, n) - k`, breaking ties in favor of the
 * SMALLEST `k` so trailing common words (like "the", "of", "is") cannot falsely pull
 * the cutoff deep into unreached text.
 */
export function findOptimalReachedRefCount(
  dpFlat: Int32Array | null,
  stride: number,
  m: number,
  n: number,
  minFloor = 0,
): number {
  const safeM = Math.max(0, Math.floor(Number(m) || 0));
  const safeN = Math.max(0, Math.floor(Number(n) || 0));
  const floorVal = Math.max(0, Math.min(safeM, Math.floor(Number(minFloor) || 0)));
  if (safeM === 0) return 0;
  if (safeN === 0) return Math.max(floorVal, 1);

  if (!dpFlat || stride <= 0) {
    return Math.max(floorVal, Math.min(safeM, safeN));
  }

  let bestK = Math.max(1, floorVal);
  let bestScore = -Infinity;
  const startK = Math.max(1, floorVal);
  for (let k = startK; k <= safeM; k++) {
    const matched = dpFlat[k * stride + safeN] || 0;
    const score = 3 * matched - k;
    if (score > bestScore) {
      bestScore = score;
      bestK = k;
    }
  }

  const matchedAtAnchor = dpFlat[bestK * stride + safeN] || 0;
  if (matchedAtAnchor <= 0) {
    return Math.max(floorVal, Math.min(safeM, Math.max(1, safeN)));
  }
  let lastMatchedJ = safeN;
  while (lastMatchedJ > 0 && (dpFlat[bestK * stride + (lastMatchedJ - 1)] || 0) === matchedAtAnchor) {
    lastMatchedJ--;
  }
  const trailingAfterLastMatch = Math.max(0, safeN - lastMatchedJ);
  const optimalEnd = Math.min(safeM, bestK + trailingAfterLastMatch);
  return Math.max(floorVal, Math.max(1, optimalEnd));
}

/**
 * Distinguishes orthographic Spelling mistakes (typos, missing/extra letter, single
 * adjacent transposition like hte/the, close phonetic typos like goverment/government)
 * from completely Wrong words (like banana vs government), using Optimal String
 * Alignment (restricted Damerau-Levenshtein) edit distance.
 */
export function isSpellingMistake(expectedRaw: string, typedRaw: string): boolean {
  const a = String(expectedRaw || '')
    .toLowerCase()
    .replace(/^[^a-z0-9\u0900-\u097f]+|[^a-z0-9\u0900-\u097f]+$/gi, '')
    .trim();
  const b = String(typedRaw || '')
    .toLowerCase()
    .replace(/^[^a-z0-9\u0900-\u097f]+|[^a-z0-9\u0900-\u097f]+$/gi, '')
    .trim();
  if (!a || !b || a === b) return false;

  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  // Single-character words cannot be orthographic spelling variations of another word
  if (maxLen < 2 || minLen < 1) return false;

  // Compute Damerau-Levenshtein distance
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > Math.max(3, Math.ceil(maxLen * 0.45))) return false;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }

  const dist = dp[la][lb];
  if (maxLen <= 4) return dist <= 1;
  if (maxLen <= 8) return dist <= 2;
  return dist <= Math.max(3, Math.floor(maxLen * 0.34));
}




