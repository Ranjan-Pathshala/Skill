/**
 * Bilingual CBT CSV Parser, Template Generator & Pre-Exam Section Blueprints
 * Used strictly inside CBT Upload / Bulk MCQ Importer (NOT Evaluation Rules Studio).
 */

export interface BilingualCbtQuestion {
  section: string;
  qEn: string;
  qHi: string;
  optionsEn: string[];
  optionsHi: string[];
  correctIndex: number;
  explanation: string;
  passageEn?: string;
  passageHi?: string;
  splitLayout: boolean;
  layout: 'split' | 'standard';
}

export interface CbtPreExamSectionSpec {
  name: string;
  questionCount: number;
}

export interface CbtPreExamBlueprint {
  key: 'ssc_steno_pre' | 'ssc_cgl_chsl_t1' | 'high_court_pre';
  label: string;
  defaultTitle: string;
  durationMinutes: number;
  totalQuestions: number;
  negativeMarksNote: string;
  sections: CbtPreExamSectionSpec[];
}

export const CBT_PRE_EXAM_BLUEPRINTS: Record<CbtPreExamBlueprint['key'], CbtPreExamBlueprint> = {
  ssc_steno_pre: {
    key: 'ssc_steno_pre',
    label: 'SSC Stenographer Pre (200 Qs • 120 Mins)',
    defaultTitle: 'SSC Stenographer Grade C & D Mock CBT',
    durationMinutes: 120,
    totalQuestions: 200,
    negativeMarksNote: '+1.0 / -0.25',
    sections: [
      { name: 'General Intelligence & Reasoning', questionCount: 50 },
      { name: 'General Awareness', questionCount: 50 },
      { name: 'English Language & Comprehension', questionCount: 100 },
    ],
  },
  ssc_cgl_chsl_t1: {
    key: 'ssc_cgl_chsl_t1',
    label: 'SSC CGL / CHSL Tier-I CBT (100 Qs • 60 Mins)',
    defaultTitle: 'SSC CGL / CHSL Tier-I Full Mock CBT',
    durationMinutes: 60,
    totalQuestions: 100,
    negativeMarksNote: '+2.0 / -0.50',
    sections: [
      { name: 'General Intelligence & Reasoning', questionCount: 25 },
      { name: 'General Awareness', questionCount: 25 },
      { name: 'Quantitative Aptitude', questionCount: 25 },
      { name: 'English Comprehension', questionCount: 25 },
    ],
  },
  high_court_pre: {
    key: 'high_court_pre',
    label: 'High Court Steno / Clerk Pre (120 Qs • 90 Mins)',
    defaultTitle: 'High Court Steno & Clerk Written Pre-Exam CBT',
    durationMinutes: 90,
    totalQuestions: 120,
    negativeMarksNote: '+1.0 / 0 Negative',
    sections: [
      { name: 'General Awareness & Current Affairs', questionCount: 40 },
      { name: 'English Language & Grammar', questionCount: 40 },
      { name: 'Hindi & Computer Knowledge', questionCount: 40 },
    ],
  },
};

export function getCbtPreExamBlueprint(key: string): CbtPreExamBlueprint | null {
  const k = String(key || '').trim() as CbtPreExamBlueprint['key'];
  return Object.prototype.hasOwnProperty.call(CBT_PRE_EXAM_BLUEPRINTS, k)
    ? CBT_PRE_EXAM_BLUEPRINTS[k]
    : null;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, quoted commas, escaped quotes (""),
 * and embedded newlines inside quoted cells.
 */
export function parseCsvRows(csvText: string): string[][] {
  const input = String(csvText || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => String(c || '').trim() !== ''));
}

function normCsvHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function looksLikeBilingualCbtCsv(rawText: string): boolean {
  const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed || trimmed.startsWith('[') || trimmed.startsWith('{')) return false;
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) return false;
  const headers = rows[0].map(normCsvHeader);
  const hasQuestionCol = headers.some((h) =>
    ['question', 'question_en', 'q_en', 'q', 'prompt', 'stem'].includes(h),
  );
  const hasOptionOrAnswerCol = headers.some((h) =>
    [
      'opta', 'opta_en', 'opt_a', 'opt_a_en', 'option_a', 'optiona', 'a', 'option_1', 'opt1',
      'answer', 'ans', 'correct', 'correct_answer', 'correct_option', 'correctindex',
    ].includes(h),
  );
  return hasQuestionCol && hasOptionOrAnswerCol;
}

function resolveCorrectAnswerIndex(rawAnswer: string, optionsEn: string[], optionsHi: string[]): number {
  const ans = String(rawAnswer || '').trim();
  if (!ans) return 0;
  const cleanLetter = ans.replace(/[().]/g, '').trim().toUpperCase();
  const letterIdx = ['A', 'B', 'C', 'D'].indexOf(cleanLetter);
  if (letterIdx >= 0) return letterIdx;

  const optLetterMatch = cleanLetter.match(/^(?:OPT(?:ION)?\s*)([A-D])$/);
  if (optLetterMatch) {
    return ['A', 'B', 'C', 'D'].indexOf(optLetterMatch[1]);
  }

  if (/^[0-3]$/.test(cleanLetter)) {
    // Disambiguate 1-4 vs 0-3: '0' is zero-based A; '1'..'4' are 1-based unless options matched
    return cleanLetter === '0' ? 0 : parseInt(cleanLetter, 10) - 1;
  }
  if (/^[1-4]$/.test(cleanLetter)) {
    return parseInt(cleanLetter, 10) - 1;
  }

  const lowAns = ans.toLowerCase();
  for (let i = 0; i < 4; i++) {
    if ((optionsEn[i] && optionsEn[i].trim().toLowerCase() === lowAns) ||
        (optionsHi[i] && optionsHi[i].trim().toLowerCase() === lowAns)) {
      return i;
    }
  }
  return 0;
}

export function parseBilingualCbtCsv(
  csvText: string,
  defaultSection = 'General',
  defaultSplit = false,
): BilingualCbtQuestion[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headerNorms = rows[0].map(normCsvHeader);
  const colIndex = (aliases: string[]): number => {
    for (const a of aliases) {
      const idx = headerNorms.indexOf(a);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const idxSection = colIndex(['section', 'subject', 'part', 'topic']);
  const idxQEn = colIndex(['question_en', 'q_en', 'question', 'q', 'prompt', 'stem', 'question_english']);
  const idxQHi = colIndex(['question_hi', 'q_hi', 'hindi_question', 'question_hindi']);
  const idxOptAEn = colIndex(['opta_en', 'opt_a_en', 'opta', 'opt_a', 'option_a', 'optiona', 'a', 'opt1', 'option_1', 'option1']);
  const idxOptAHi = colIndex(['opta_hi', 'opt_a_hi', 'option_a_hi', 'a_hi', 'opt1_hi']);
  const idxOptBEn = colIndex(['optb_en', 'opt_b_en', 'optb', 'opt_b', 'option_b', 'optionb', 'b', 'opt2', 'option_2', 'option2']);
  const idxOptBHi = colIndex(['optb_hi', 'opt_b_hi', 'option_b_hi', 'b_hi', 'opt2_hi']);
  const idxOptCEn = colIndex(['optc_en', 'opt_c_en', 'optc', 'opt_c', 'option_c', 'optionc', 'c', 'opt3', 'option_3', 'option3']);
  const idxOptCHi = colIndex(['optc_hi', 'opt_c_hi', 'option_c_hi', 'c_hi', 'opt3_hi']);
  const idxOptDEn = colIndex(['optd_en', 'opt_d_en', 'optd', 'opt_d', 'option_d', 'optiond', 'd', 'opt4', 'option_4', 'option4']);
  const idxOptDHi = colIndex(['optd_hi', 'opt_d_hi', 'option_d_hi', 'd_hi', 'opt4_hi']);
  const idxAns = colIndex(['answer', 'ans', 'correct', 'correct_answer', 'correct_option', 'correctindex', 'correct_index']);
  const idxExp = colIndex(['explanation', 'solution', 'exp', 'remark', 'hint']);
  const idxPasEn = colIndex(['passage_en', 'passage', 'context', 'cloze', 'direction', 'directions']);
  const idxPasHi = colIndex(['passage_hi', 'context_hi', 'direction_hi']);
  const idxLayout = colIndex(['layout', 'split', 'splitlayout', 'split_layout', 'view']);

  if (idxQEn < 0 && idxQHi < 0) return [];

  const getCell = (row: string[], idx: number): string =>
    idx >= 0 && idx < row.length ? String(row[idx] || '').trim() : '';

  const fallbackSection = String(defaultSection || '').trim() || 'General';
  const out: BilingualCbtQuestion[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const qEnRaw = getCell(row, idxQEn);
    const qHiRaw = getCell(row, idxQHi);
    const qEn = qEnRaw || qHiRaw;
    const qHi = qHiRaw || qEn;
    if (!qEn) continue;

    const rawEnOpts = [
      getCell(row, idxOptAEn),
      getCell(row, idxOptBEn),
      getCell(row, idxOptCEn),
      getCell(row, idxOptDEn),
    ];
    const rawHiOpts = [
      getCell(row, idxOptAHi),
      getCell(row, idxOptBHi),
      getCell(row, idxOptCHi),
      getCell(row, idxOptDHi),
    ];

    const optionsEn = rawEnOpts.map((val, idx) => val || rawHiOpts[idx] || `Option ${String.fromCharCode(65 + idx)}`);
    const optionsHi = rawHiOpts.map((val, idx) => val || optionsEn[idx]);

    const section = getCell(row, idxSection) || fallbackSection;
    const ansRaw = getCell(row, idxAns);
    const correctIndex = resolveCorrectAnswerIndex(ansRaw, optionsEn, optionsHi);
    const explanation = getCell(row, idxExp);
    const passageEn = getCell(row, idxPasEn);
    const passageHi = getCell(row, idxPasHi) || passageEn;
    const layoutRaw = getCell(row, idxLayout).toLowerCase();
    const splitLayout = layoutRaw
      ? ['split', 'split_lr', 'lr', 'left_right', 'yes', 'true', '1'].includes(layoutRaw)
      : Boolean(defaultSplit);

    const rec: BilingualCbtQuestion = {
      section,
      qEn,
      qHi,
      optionsEn,
      optionsHi,
      correctIndex,
      explanation,
      splitLayout,
      layout: splitLayout ? 'split' : 'standard',
    };
    if (passageEn) rec.passageEn = passageEn;
    if (passageHi) rec.passageHi = passageHi;
    out.push(rec);
  }

  return out;
}

function escapeCsvCell(val: string): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateBilingualCbtCsvTemplate(presetKey = 'sample'): string {
  const headers = [
    'Section',
    'Question_EN',
    'Question_HI',
    'OptA_EN',
    'OptA_HI',
    'OptB_EN',
    'OptB_HI',
    'OptC_EN',
    'OptC_HI',
    'OptD_EN',
    'OptD_HI',
    'Answer',
    'Explanation',
    'Passage_EN',
    'Passage_HI',
    'Layout',
  ];

  const bp = getCbtPreExamBlueprint(presetKey);
  const sampleRows: string[][] = bp
    ? bp.sections.map((sec, idx) => [
        sec.name,
        `Sample ${sec.name} question ${idx + 1} (${sec.questionCount} Qs target in full exam).`,
        `${sec.name} का नमूना प्रश्न ${idx + 1}।`,
        'Option One',
        'विकल्प एक',
        'Option Two',
        'विकल्प दो',
        'Option Three',
        'विकल्प तीन',
        'Option Four',
        'विकल्प चार',
        'A',
        `Official ${bp.label} sample row — duplicate or replace with real questions.`,
        '',
        '',
        'standard',
      ])
    : [
        [
          'General Awareness',
          'Which Constitutional Amendment introduced Fundamental Duties in India?',
          'भारत में मौलिक कर्तव्यों को किस संविधान संशोधन द्वारा जोड़ा गया?',
          '42nd Amendment',
          '42वां संशोधन',
          '44th Amendment',
          '44वां संशोधन',
          '73rd Amendment',
          '73वां संशोधन',
          '86th Amendment',
          '86वां संशोधन',
          'A',
          'Article 51A was added by the 42nd Constitutional Amendment Act, 1976.',
          '',
          '',
          'standard',
        ],
        [
          'English Language & Comprehension',
          'Choose the most appropriate word to fill blank (1) in the passage.',
          'गद्यांश में रिक्त स्थान (1) के लिए सबसे उपयुक्त शब्द चुनें।',
          'diligent',
          'परिश्रमी',
          'careless',
          'लापरवाह',
          'hesitant',
          'संकोची',
          'reluctant',
          'अनिच्छुक',
          'A',
          'A stenographer must remain diligent during transcription.',
          'Consistent shorthand practice requires (1) _______ attention to phonetic outlines and punctuation.',
          'नियमित आशुलिपि अभ्यास में ध्वनि संकेतों और विराम चिह्नों पर (1) _______ ध्यान आवश्यक है।',
          'split',
        ],
      ];

  return [headers, ...sampleRows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}
