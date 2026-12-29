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

  // Guard against OOM crashes when comparing abnormally huge pasted passages
  const cols = n + 1;
  if ((m + 1) * cols > 25_000_000) {
    const ops: DiffPair[] = [];
    const minLen = Math.min(m, n);
    for (let k = 0; k < minLen; k++) {
      if (refWords[k] === typedWords[k]) {
        ops.push({ type: 'match', expected: refWords[k], typed: typedWords[k] });
      } else {
        ops.push({
          type: 'substitution',
          expected: refWords[k],
          typed: typedWords[k],
          isHomophone: areHomophones(refWords[k], typedWords[k]),
        });
      }
    }
    for (let k = minLen; k < m; k++) ops.push({ type: 'omission', expected: refWords[k] });
    for (let k = minLen; k < n; k++) ops.push({ type: 'addition', typed: typedWords[k] });
    return ops;
  }

  // Build DP table using flat Int32Array for memory efficiency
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

export interface VerbFormsEntry {
  v1: string;
  v2: string;
  v3: string;
  v4: string;
  v5: string;
  aliases?: string[];
}

/**
 * Comprehensive V1–V5 English verb forms table (base, past, past participle,
 * present participle/-ing, and third-person singular/-s/-es), including
 * invariant verbs such as cut/cut/cut/cutting/cuts and irregulars like
 * go/went/gone/going/goes.
 */
export const IRREGULAR_VERB_FORMS_TABLE: VerbFormsEntry[] = [
  { v1: 'be', v2: 'was', v3: 'been', v4: 'being', v5: 'is', aliases: ['am', 'are', 'were'] },
  { v1: 'have', v2: 'had', v3: 'had', v4: 'having', v5: 'has' },
  { v1: 'do', v2: 'did', v3: 'done', v4: 'doing', v5: 'does' },
  { v1: 'go', v2: 'went', v3: 'gone', v4: 'going', v5: 'goes' },
  { v1: 'come', v2: 'came', v3: 'come', v4: 'coming', v5: 'comes' },
  { v1: 'see', v2: 'saw', v3: 'seen', v4: 'seeing', v5: 'sees' },
  { v1: 'take', v2: 'took', v3: 'taken', v4: 'taking', v5: 'takes' },
  { v1: 'make', v2: 'made', v3: 'made', v4: 'making', v5: 'makes' },
  { v1: 'know', v2: 'knew', v3: 'known', v4: 'knowing', v5: 'knows' },
  { v1: 'give', v2: 'gave', v3: 'given', v4: 'giving', v5: 'gives' },
  { v1: 'find', v2: 'found', v3: 'found', v4: 'finding', v5: 'finds' },
  { v1: 'think', v2: 'thought', v3: 'thought', v4: 'thinking', v5: 'thinks' },
  { v1: 'tell', v2: 'told', v3: 'told', v4: 'telling', v5: 'tells' },
  { v1: 'become', v2: 'became', v3: 'become', v4: 'becoming', v5: 'becomes' },
  { v1: 'show', v2: 'showed', v3: 'shown', v4: 'showing', v5: 'shows' },
  { v1: 'leave', v2: 'left', v3: 'left', v4: 'leaving', v5: 'leaves' },
  { v1: 'feel', v2: 'felt', v3: 'felt', v4: 'feeling', v5: 'feels' },
  { v1: 'bring', v2: 'brought', v3: 'brought', v4: 'bringing', v5: 'brings' },
  { v1: 'begin', v2: 'began', v3: 'begun', v4: 'beginning', v5: 'begins' },
  { v1: 'keep', v2: 'kept', v3: 'kept', v4: 'keeping', v5: 'keeps' },
  { v1: 'hold', v2: 'held', v3: 'held', v4: 'holding', v5: 'holds' },
  { v1: 'write', v2: 'wrote', v3: 'written', v4: 'writing', v5: 'writes' },
  { v1: 'stand', v2: 'stood', v3: 'stood', v4: 'standing', v5: 'stands' },
  { v1: 'hear', v2: 'heard', v3: 'heard', v4: 'hearing', v5: 'hears' },
  { v1: 'mean', v2: 'meant', v3: 'meant', v4: 'meaning', v5: 'means' },
  { v1: 'meet', v2: 'met', v3: 'met', v4: 'meeting', v5: 'meets' },
  { v1: 'pay', v2: 'paid', v3: 'paid', v4: 'paying', v5: 'pays' },
  { v1: 'sit', v2: 'sat', v3: 'sat', v4: 'sitting', v5: 'sits' },
  { v1: 'speak', v2: 'spoke', v3: 'spoken', v4: 'speaking', v5: 'speaks' },
  { v1: 'lead', v2: 'led', v3: 'led', v4: 'leading', v5: 'leads' },
  { v1: 'grow', v2: 'grew', v3: 'grown', v4: 'growing', v5: 'grows' },
  { v1: 'lose', v2: 'lost', v3: 'lost', v4: 'losing', v5: 'loses' },
  { v1: 'fall', v2: 'fell', v3: 'fallen', v4: 'falling', v5: 'falls' },
  { v1: 'send', v2: 'sent', v3: 'sent', v4: 'sending', v5: 'sends' },
  { v1: 'build', v2: 'built', v3: 'built', v4: 'building', v5: 'builds' },
  { v1: 'understand', v2: 'understood', v3: 'understood', v4: 'understanding', v5: 'understands' },
  { v1: 'draw', v2: 'drew', v3: 'drawn', v4: 'drawing', v5: 'draws' },
  { v1: 'break', v2: 'broke', v3: 'broken', v4: 'breaking', v5: 'breaks' },
  { v1: 'spend', v2: 'spent', v3: 'spent', v4: 'spending', v5: 'spends' },
  { v1: 'buy', v2: 'bought', v3: 'bought', v4: 'buying', v5: 'buys' },
  { v1: 'rise', v2: 'rose', v3: 'risen', v4: 'rising', v5: 'rises' },
  { v1: 'drive', v2: 'drove', v3: 'driven', v4: 'driving', v5: 'drives' },
  { v1: 'choose', v2: 'chose', v3: 'chosen', v4: 'choosing', v5: 'chooses' },
  // Invariant (V1 = V2 = V3) & high-frequency verbs
  { v1: 'cut', v2: 'cut', v3: 'cut', v4: 'cutting', v5: 'cuts' },
  { v1: 'put', v2: 'put', v3: 'put', v4: 'putting', v5: 'puts' },
  { v1: 'hit', v2: 'hit', v3: 'hit', v4: 'hitting', v5: 'hits' },
  { v1: 'set', v2: 'set', v3: 'set', v4: 'setting', v5: 'sets' },
  { v1: 'let', v2: 'let', v3: 'let', v4: 'letting', v5: 'lets' },
  { v1: 'shut', v2: 'shut', v3: 'shut', v4: 'shutting', v5: 'shuts' },
  { v1: 'cost', v2: 'cost', v3: 'cost', v4: 'costing', v5: 'costs' },
  { v1: 'hurt', v2: 'hurt', v3: 'hurt', v4: 'hurting', v5: 'hurts' },
  { v1: 'read', v2: 'read', v3: 'read', v4: 'reading', v5: 'reads' },
  { v1: 'spread', v2: 'spread', v3: 'spread', v4: 'spreading', v5: 'spreads' },
  { v1: 'split', v2: 'split', v3: 'split', v4: 'splitting', v5: 'splits' },
  { v1: 'quit', v2: 'quit', v3: 'quit', v4: 'quitting', v5: 'quits', aliases: ['quitted'] },
  { v1: 'burst', v2: 'burst', v3: 'burst', v4: 'bursting', v5: 'bursts' },
  { v1: 'cast', v2: 'cast', v3: 'cast', v4: 'casting', v5: 'casts' },
  { v1: 'broadcast', v2: 'broadcast', v3: 'broadcast', v4: 'broadcasting', v5: 'broadcasts', aliases: ['broadcasted'] },
  { v1: 'forecast', v2: 'forecast', v3: 'forecast', v4: 'forecasting', v5: 'forecasts', aliases: ['forecasted'] },
  { v1: 'bet', v2: 'bet', v3: 'bet', v4: 'betting', v5: 'bets', aliases: ['betted'] },
  { v1: 'bid', v2: 'bid', v3: 'bid', v4: 'bidding', v5: 'bids', aliases: ['bade', 'bidden'] },
  { v1: 'rid', v2: 'rid', v3: 'rid', v4: 'ridding', v5: 'rids' },
  { v1: 'shed', v2: 'shed', v3: 'shed', v4: 'shedding', v5: 'sheds' },
  { v1: 'slit', v2: 'slit', v3: 'slit', v4: 'slitting', v5: 'slits' },
  { v1: 'thrust', v2: 'thrust', v3: 'thrust', v4: 'thrusting', v5: 'thrusts' },
  { v1: 'upset', v2: 'upset', v3: 'upset', v4: 'upsetting', v5: 'upsets' },
  // Additional core irregular verbs (V1–V5)
  { v1: 'run', v2: 'ran', v3: 'run', v4: 'running', v5: 'runs' },
  { v1: 'eat', v2: 'ate', v3: 'eaten', v4: 'eating', v5: 'eats' },
  { v1: 'drink', v2: 'drank', v3: 'drunk', v4: 'drinking', v5: 'drinks' },
  { v1: 'say', v2: 'said', v3: 'said', v4: 'saying', v5: 'says' },
  { v1: 'get', v2: 'got', v3: 'gotten', v4: 'getting', v5: 'gets' },
  { v1: 'forget', v2: 'forgot', v3: 'forgotten', v4: 'forgetting', v5: ' forgets'.trim() },
  { v1: 'forgive', v2: 'forgave', v3: 'forgiven', v4: 'forgiving', v5: 'forgives' },
  { v1: 'forbid', v2: 'forbade', v3: 'forbidden', v4: 'forbidding', v5: 'forbids' },
  { v1: 'teach', v2: 'taught', v3: 'taught', v4: 'teaching', v5: 'teaches' },
  { v1: 'catch', v2: 'caught', v3: 'caught', v4: 'catching', v5: 'catches' },
  { v1: 'fight', v2: 'fought', v3: 'fought', v4: 'fighting', v5: 'fights' },
  { v1: 'seek', v2: 'sought', v3: 'sought', v4: 'seeking', v5: 'seeks' },
  { v1: 'sell', v2: 'sold', v3: 'sold', v4: 'selling', v5: 'sells' },
  { v1: 'win', v2: 'won', v3: 'won', v4: 'winning', v5: 'wins' },
  { v1: 'sing', v2: 'sang', v3: 'sung', v4: 'singing', v5: 'sings' },
  { v1: 'ring', v2: 'rang', v3: 'rung', v4: 'ringing', v5: 'rings' },
  { v1: 'swim', v2: 'swam', v3: 'swum', v4: 'swimming', v5: 'swims' },
  { v1: 'fly', v2: 'flew', v3: 'flown', v4: 'flying', v5: 'flies' },
  { v1: 'throw', v2: 'threw', v3: 'thrown', v4: 'throwing', v5: 'throws' },
  { v1: 'blow', v2: 'blew', v3: 'blown', v4: 'blowing', v5: 'blows' },
  { v1: 'wear', v2: 'wore', v3: 'worn', v4: 'wearing', v5: 'wears' },
  { v1: 'tear', v2: 'tore', v3: 'torn', v4: 'tearing', v5: 'tears' },
  { v1: 'swear', v2: 'swore', v3: 'sworn', v4: 'swearing', v5: 'swears' },
  { v1: 'bear', v2: 'bore', v3: 'borne', v4: 'bearing', v5: 'bears', aliases: ['born'] },
  { v1: 'beat', v2: 'beat', v3: 'beaten', v4: 'beating', v5: 'beats' },
  { v1: 'bend', v2: 'bent', v3: 'bent', v4: 'bending', v5: 'bends' },
  { v1: 'bind', v2: 'bound', v3: 'bound', v4: 'binding', v5: 'binds' },
  { v1: 'bite', v2: 'bit', v3: 'bitten', v4: 'biting', v5: 'bites' },
  { v1: 'bleed', v2: 'bled', v3: 'bled', v4: 'bleeding', v5: 'bleeds' },
  { v1: 'breed', v2: 'bred', v3: 'bred', v4: 'breeding', v5: 'breeds' },
  { v1: 'burn', v2: 'burnt', v3: 'burnt', v4: 'burning', v5: 'burns', aliases: ['burned'] },
  { v1: 'cling', v2: 'clung', v3: 'clung', v4: 'clinging', v5: 'clings' },
  { v1: 'creep', v2: 'crept', v3: 'crept', v4: 'creeping', v5: 'creeps' },
  { v1: 'deal', v2: 'dealt', v3: 'dealt', v4: 'dealing', v5: 'deals' },
  { v1: 'dig', v2: 'dug', v3: 'dug', v4: 'digging', v5: 'digs' },
  { v1: 'dream', v2: 'dreamt', v3: 'dreamt', v4: 'dreaming', v5: 'dreams', aliases: ['dreamed'] },
  { v1: 'feed', v2: 'fed', v3: 'fed', v4: 'feeding', v5: 'feeds' },
  { v1: 'flee', v2: 'fled', v3: 'fled', v4: 'fleeing', v5: 'flees' },
  { v1: 'freeze', v2: 'froze', v3: 'frozen', v4: 'freezing', v5: 'freezes' },
  { v1: 'hang', v2: 'hung', v3: 'hung', v4: 'hanging', v5: 'hangs', aliases: ['hanged'] },
  { v1: 'hide', v2: 'hid', v3: 'hidden', v4: 'hiding', v5: 'hides' },
  { v1: 'kneel', v2: 'knelt', v3: 'knelt', v4: 'kneeling', v5: 'kneels', aliases: ['kneeled'] },
  { v1: 'lay', v2: 'laid', v3: 'laid', v4: 'laying', v5: 'lays' },
  { v1: 'lean', v2: 'leant', v3: 'leant', v4: 'leaning', v5: 'leans', aliases: ['leaned'] },
  { v1: 'leap', v2: 'leapt', v3: 'leapt', v4: 'leaping', v5: 'leaps', aliases: ['leaped'] },
  { v1: 'learn', v2: 'learnt', v3: 'learnt', v4: 'learning', v5: 'learns', aliases: ['learned'] },
  { v1: 'lend', v2: 'lent', v3: 'lent', v4: 'lending', v5: 'lends' },
  { v1: 'lie', v2: 'lay', v3: 'lain', v4: 'lying', v5: 'lies' },
  { v1: 'light', v2: 'lit', v3: 'lit', v4: 'lighting', v5: 'lights', aliases: ['lighted'] },
  { v1: 'overcome', v2: 'overcame', v3: 'overcome', v4: 'overcoming', v5: 'overcomes' },
  { v1: 'overtake', v2: 'overtook', v3: 'overtaken', v4: 'overtaking', v5: 'overtakes' },
  { v1: 'prove', v2: 'proved', v3: 'proven', v4: 'proving', v5: 'proves' },
  { v1: 'ride', v2: 'rode', v3: 'ridden', v4: 'riding', v5: 'rides' },
  { v1: 'shake', v2: 'shook', v3: 'shaken', v4: 'shaking', v5: 'shakes' },
  { v1: 'shine', v2: 'shone', v3: 'shone', v4: 'shining', v5: 'shines', aliases: ['shined'] },
  { v1: 'shoot', v2: 'shot', v3: 'shot', v4: 'shooting', v5: 'shoots' },
  { v1: 'shrink', v2: 'shrank', v3: 'shrunk', v4: 'shrinking', v5: 'shrinks', aliases: ['shrunken'] },
  { v1: 'sink', v2: 'sank', v3: 'sunk', v4: 'sinking', v5: 'sinks', aliases: ['sunken'] },
  { v1: 'sleep', v2: 'slept', v3: 'slept', v4: 'sleeping', v5: 'sleeps' },
  { v1: 'slide', v2: 'slid', v3: 'slid', v4: 'sliding', v5: 'slides' },
  { v1: 'smell', v2: 'smelt', v3: 'smelt', v4: 'smelling', v5: 'smells', aliases: ['smelled'] },
  { v1: 'sow', v2: 'sowed', v3: 'sown', v4: 'sowing', v5: 'sows' },
  { v1: 'spell', v2: 'spelt', v3: 'spelt', v4: 'spelling', v5: 'spells', aliases: ['spelled'] },
  { v1: 'spill', v2: 'spilt', v3: 'spilt', v4: 'spilling', v5: 'spills', aliases: ['spilled'] },
  { v1: 'spin', v2: 'spun', v3: 'spun', v4: 'spinning', v5: 'spins' },
  { v1: 'spit', v2: 'spat', v3: 'spat', v4: 'spitting', v5: 'spits' },
  { v1: 'spring', v2: 'sprang', v3: 'sprung', v4: 'springing', v5: 'springs' },
  { v1: 'steal', v2: 'stole', v3: 'stolen', v4: 'stealing', v5: 'steals' },
  { v1: 'stick', v2: 'stuck', v3: 'stuck', v4: 'sticking', v5: 'sticks' },
  { v1: 'sting', v2: 'stung', v3: 'stung', v4: 'stinging', v5: 'stings' },
  { v1: 'stink', v2: 'stank', v3: 'stunk', v4: 'stinking', v5: 'stinks' },
  { v1: 'stride', v2: 'strode', v3: 'stridden', v4: 'striding', v5: 'strides' },
  { v1: 'strike', v2: 'struck', v3: 'struck', v4: 'striking', v5: 'strikes', aliases: ['stricken'] },
  { v1: 'string', v2: 'strung', v3: 'strung', v4: 'stringing', v5: 'strings' },
  { v1: 'strive', v2: 'strove', v3: 'striven', v4: 'striving', v5: 'strives', aliases: ['strived'] },
  { v1: 'sweep', v2: 'swept', v3: 'swept', v4: 'sweeping', v5: 'sweeps' },
  { v1: 'swing', v2: 'swung', v3: 'swung', v4: 'swinging', v5: 'swings' },
  { v1: 'undertake', v2: 'undertook', v3: 'undertaken', v4: 'undertaking', v5: 'undertakes' },
  { v1: 'undergo', v2: 'underwent', v3: 'undergone', v4: 'undergoing', v5: 'undergoes' },
  { v1: 'uphold', v2: 'upheld', v3: 'upheld', v4: 'upholding', v5: 'upholds' },
  { v1: 'wake', v2: 'woke', v3: 'woken', v4: 'waking', v5: 'wakes', aliases: ['waked'] },
  { v1: 'awake', v2: 'awoke', v3: 'awoken', v4: 'awaking', v5: 'awakes', aliases: ['awaked'] },
  { v1: 'arise', v2: 'arose', v3: 'arisen', v4: 'arising', v5: 'arises' },
  { v1: 'weave', v2: 'wove', v3: 'woven', v4: 'weaving', v5: 'weaves' },
  { v1: 'weep', v2: 'wept', v3: 'wept', v4: 'weeping', v5: 'weeps' },
  { v1: 'wind', v2: 'wound', v3: 'wound', v4: 'winding', v5: 'winds' },
  { v1: 'withdraw', v2: 'withdrew', v3: 'withdrawn', v4: 'withdrawing', v5: 'withdraws' },
  { v1: 'withhold', v2: 'withheld', v3: 'withheld', v4: 'withholding', v5: 'withholds' },
  { v1: 'withstand', v2: 'withstood', v3: 'withstood', v4: 'withstanding', v5: 'withstands' },
  { v1: 'wring', v2: 'wrung', v3: 'wrung', v4: 'wringing', v5: 'wrings' },
  { v1: 'abide', v2: 'abode', v3: 'abode', v4: 'abiding', v5: 'abides', aliases: ['abided'] },
  { v1: 'dive', v2: 'dove', v3: 'dived', v4: 'diving', v5: 'dives', aliases: ['dived'] },
  { v1: 'knead', v2: 'kneaded', v3: 'kneaded', v4: 'kneading', v5: 'kneads' },
  { v1: 'sew', v2: 'sewed', v3: 'sewn', v4: 'sewing', v5: 'sews', aliases: ['sewed'] },
  { v1: 'shear', v2: 'sheared', v3: 'shorn', v4: 'shearing', v5: 'shears' },
  { v1: 'slay', v2: 'slew', v3: 'slain', v4: 'slaying', v5: 'slays' },
  { v1: 'sling', v2: 'slung', v3: 'slung', v4: 'slinging', v5: 'slings' },
  { v1: 'slink', v2: 'slunk', v3: 'slunk', v4: 'slinking', v5: 'slinks' },
  { v1: 'sneak', v2: 'snuck', v3: 'snuck', v4: 'sneaking', v5: 'sneaks', aliases: ['sneaked'] },
  { v1: 'tread', v2: 'trod', v3: 'trodden', v4: 'treading', v5: 'treads' },
  { v1: 'understand', v2: 'understood', v3: 'understood', v4: 'understanding', v5: 'understands' },
  { v1: 'mislead', v2: 'misled', v3: 'misled', v4: 'misleading', v5: 'misleads' },
  { v1: 'rewrite', v2: 'rewrote', v3: 'rewritten', v4: 'rewriting', v5: 'rewrites' },
  { v1: 'rebuild', v2: 'rebuilt', v3: 'rebuilt', v4: 'rebuilding', v5: 'rebuilds' },
  { v1: 'repay', v2: 'repaid', v3: 'repaid', v4: 'repaying', v5: 'repays' },
  { v1: 'outdo', v2: 'outdid', v3: 'outdone', v4: 'outdoing', v5: 'outdoes' },
  { v1: 'oversee', v2: 'oversaw', v3: 'overseen', v4: 'overseeing', v5: 'oversees' },
  { v1: 'input', v2: 'input', v3: 'input', v4: 'inputting', v5: 'inputs', aliases: ['inputted'] },
  { v1: 'output', v2: 'output', v3: 'output', v4: 'outputting', v5: 'outputs', aliases: ['outputted'] },
];

export const IRREGULAR_VERB_MAP: Record<string, string> = {};
const _VERB_FORMS_BY_ROOT = new Map<string, VerbFormsEntry>();

for (const entry of IRREGULAR_VERB_FORMS_TABLE) {
  const root = entry.v1.toLowerCase();
  if (!_VERB_FORMS_BY_ROOT.has(root)) {
    _VERB_FORMS_BY_ROOT.set(root, entry);
  }
  const allForms = [entry.v1, entry.v2, entry.v3, entry.v4, entry.v5, ...(entry.aliases || [])];
  for (const f of allForms) {
    const clean = f.toLowerCase().trim();
    if (clean && !IRREGULAR_VERB_MAP[clean]) {
      IRREGULAR_VERB_MAP[clean] = root;
    }
  }
}

/**
 * Resolves any English verb form (V1, V2, V3, V4 -ing, V5 -s/-es) to its base V1 root.
 */
export function getVerbRoot(rawWord: string): string {
  const w = String(rawWord || '').toLowerCase().trim();
  if (!w) return '';
  if (IRREGULAR_VERB_MAP[w]) return IRREGULAR_VERB_MAP[w];
  if (w.endsWith('ied') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ying') && w.length > 5) return w.slice(0, -4) + 'ie';
  if (w.endsWith('ing') && w.length > 4) {
    let base = w.slice(0, -3);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2] && !/[aeiou]/.test(base[base.length - 1])) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (w.endsWith('ed') && w.length > 3) {
    let base = w.slice(0, -2);
    if (base.endsWith('e')) return base;
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2] && !/[aeiou]/.test(base[base.length - 1])) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('es') && w.length > 3) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

/**
 * Returns the complete V1–V5 forms (Base, Past, Past Participle, -ing, -s/-es)
 * for any verb in the irregular/invariant table, or derives regular V1–V5 forms.
 */
export function getVerbFormsV1ToV5(rawWord: string): VerbFormsEntry | null {
  const clean = String(rawWord || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!clean || clean.length < 2) return null;
  const root = getVerbRoot(clean);
  const direct = _VERB_FORMS_BY_ROOT.get(root) || _VERB_FORMS_BY_ROOT.get(clean);
  if (direct) return direct;
  // Derive regular V1–V5 forms for regular verbs
  const v1 = root;
  let v2: string;
  let v4: string;
  let v5: string;
  if (v1.endsWith('e')) {
    v2 = `${v1}d`;
    v4 = v1.endsWith('ie') ? `${v1.slice(0, -2)}ying` : `${v1.slice(0, -1)}ing`;
    v5 = `${v1}s`;
  } else if (v1.endsWith('y') && v1.length > 2 && !/[aeiou]/.test(v1[v1.length - 2])) {
    v2 = `${v1.slice(0, -1)}ied`;
    v4 = `${v1}ing`;
    v5 = `${v1.slice(0, -1)}ies`;
  } else {
    v2 = `${v1}ed`;
    v4 = `${v1}ing`;
    v5 = /(s|sh|ch|x|z|o)$/.test(v1) ? `${v1}es` : `${v1}s`;
  }
  return { v1, v2, v3: v2, v4, v5 };
}

/**
 * Formats a concise V1–V5 verb form reference label (e.g. "cut / cut / cut / cutting / cuts").
 */
export function formatVerbFormsV1ToV5Label(rawWord: string): string {
  const forms = getVerbFormsV1ToV5(rawWord);
  if (!forms) return '';
  return `${forms.v1} / ${forms.v2} / ${forms.v3} / ${forms.v4} / ${forms.v5}`;
}

/**
 * Returns true if two different words are forms (V1–V5) of a known irregular/invariant verb
 * (e.g., go/goes, do/does, cut/cuts, write/wrote, run/running), or share a verb inflection
 * (e.g., -ed / -ing / -en) rather than being a simple noun singular/plural pair.
 */
export function isVerbFormPair(w1: string, w2: string, rv?: string, uv?: string): boolean {
  const a = String(w1 || '').toLowerCase().trim();
  const b = String(w2 || '').toLowerCase().trim();
  if (!a || !b || a === b) return false;
  const rA = IRREGULAR_VERB_MAP[a];
  const rB = IRREGULAR_VERB_MAP[b];
  if (rA && rB && rA === rB) return true;
  if (rv && uv) {
    const rootsMatch = rv === uv || (rv.length + 1 === uv.length && uv === `${rv}e`) || (uv.length + 1 === rv.length && rv === `${uv}e`);
    if (rootsMatch) {
      if (/(ed|ing)$/.test(a) || /(ed|ing)$/.test(b)) return true;
      if ((rA && rA === uv) || (rB && rB === rv)) return true;
    }
  }
  return false;
}





