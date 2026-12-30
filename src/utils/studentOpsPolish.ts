/**
 * RP Skill | Ranjan Pathshala — Pure Student & Owner Ops Polish Helpers
 * (CBT Wrong-Answer A4 Sheet, Local JSON Backup Dry-Run Diff, Per-Tab Filter Memory, Accessible Modal Focus Trap)
 */
import { escapeHtmlAttr as esc } from './htmlSafe.ts';

export interface CbtReviewPrintItem {
  question?: string;
  questionText?: string;
  section?: string;
  yourAnswer?: string;
  selectedOption?: string;
  correctAnswer?: string;
  explanation?: string;
  isCorrect?: boolean;
  status?: string;
}

export interface CbtWrongSheetMeta {
  title?: string;
  studentName?: string;
  scoreLabel?: string;
}

export function buildCbtWrongAnswersPrintSheetHtml(
  items: ReadonlyArray<CbtReviewPrintItem> = [],
  meta: CbtWrongSheetMeta = {},
): string {
  const wrongOnly = (items || []).filter((q) => {
    if (!q) return false;
    if (q.isCorrect === true) return false;
    const st = String(q.status || '').toUpperCase().trim();
    if (st === 'CORRECT') return false;
    return Boolean(String(q.question || q.questionText || '').trim());
  }).slice(0, 60);

  if (wrongOnly.length === 0) {
    return '<p class="rp-re-modal-note">Great work — no wrong or skipped questions found in this CBT attempt.</p>';
  }

  const title = String(meta.title || 'CBT Mock Test').trim();
  const studentName = String(meta.studentName || 'Student').trim();
  const scoreLabel = String(meta.scoreLabel || '').trim();
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const cards = wrongOnly.map((q, idx) => {
    const qText = String(q.question || q.questionText || '').trim();
    const sec = String(q.section || '').trim();
    const yours = String(q.yourAnswer || q.selectedOption || '').trim() || 'Skipped';
    const corr = String(q.correctAnswer || '').trim() || '—';
    const exp = String(q.explanation || '').trim();
    return `
      <div class="rp-cbt-print-row">
        <div class="rp-cbt-print-q">
          <span class="mono-num"><strong>Q${idx + 1}.</strong></span>
          ${sec ? `<span class="rp-cbt-print-sec">${esc(sec)}</span>` : ''}
          <span>${esc(qText)}</span>
        </div>
        <div class="rp-cbt-print-ans">
          <span class="is-wrong">Your Answer: <strong>${esc(yours)}</strong></span>
          <span class="is-right">Correct: <strong>${esc(corr)}</strong></span>
        </div>
        ${exp ? `<div class="rp-cbt-print-exp"><strong>Note:</strong> ${esc(exp)}</div>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="rp-ww-print-sheet rp-cbt-print-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">CBT WRONG &amp; SKIPPED REVISION SHEET (A4)</div>
          <h4>${esc(title)} — ${esc(studentName)} (${wrongOnly.length} to revise)</h4>
          ${scoreLabel ? `<div style="font-size:11.5px; color:#334155; margin-top:2px;">${esc(scoreLabel)}</div>` : ''}
        </div>
        <div class="mono-num">${esc(today)}</div>
      </div>
      <div class="rp-cbt-print-list">${cards}</div>
      <div class="rp-ww-print-foot">RP Skill | Ranjan Pathshala · Review mistakes before your next mock attempt.</div>
    </div>
  `;
}

export interface BackupSheetDiffRow {
  sheetName: string;
  backupRows: number;
  liveRows: number | null;
  delta: number | null;
}

export interface BackupDryRunDiffResult {
  ok: boolean;
  error?: string;
  exportedAt: string;
  sheets: BackupSheetDiffRow[];
  totalBackupRows: number;
  warnings: string[];
}

export function diffBackupJsonAgainstLive(
  rawJson: unknown,
  liveCounts: Record<string, number> = {},
): BackupDryRunDiffResult {
  let parsed: Record<string, unknown>;
  try {
    parsed = typeof rawJson === 'string'
      ? (JSON.parse(rawJson) as Record<string, unknown>)
      : (rawJson as Record<string, unknown>);
  } catch {
    return {
      ok: false,
      error: 'Invalid JSON file. Choose a sanitized RP Skill Drive backup (.json).',
      exportedAt: '',
      sheets: [],
      totalBackupRows: 0,
      warnings: [],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Backup root must be a JSON object.',
      exportedAt: '',
      sheets: [],
      totalBackupRows: 0,
      warnings: [],
    };
  }

  const rawSheets = (parsed.sheets && typeof parsed.sheets === 'object' && !Array.isArray(parsed.sheets))
    ? (parsed.sheets as Record<string, unknown>)
    : (parsed.tables && typeof parsed.tables === 'object' && !Array.isArray(parsed.tables))
      ? (parsed.tables as Record<string, unknown>)
      : null;

  if (!rawSheets) {
    return {
      ok: false,
      error: 'Missing "sheets" or "tables" map inside backup JSON.',
      exportedAt: '',
      sheets: [],
      totalBackupRows: 0,
      warnings: [],
    };
  }

  const exportedAt = String(parsed.exportedAt || parsed.createdAt || parsed.timestamp || 'Unknown date');
  const sheets: BackupSheetDiffRow[] = [];
  const warnings: string[] = [];
  let totalBackupRows = 0;

  for (const [name, rows] of Object.entries(rawSheets)) {
    const count = Array.isArray(rows) ? rows.length : (typeof rows === 'number' && Number.isFinite(rows) ? Math.max(0, Math.floor(rows)) : 0);
    totalBackupRows += count;
    const hasLive = Object.prototype.hasOwnProperty.call(liveCounts, name);
    const liveRows = hasLive ? Math.max(0, Math.floor(Number(liveCounts[name] || 0))) : null;
    const delta = liveRows !== null ? liveRows - count : null;
    if (liveRows !== null && count > 0 && liveRows < count * 0.8) {
      warnings.push(`${name}: live (${liveRows}) is >20% lower than backup (${count}).`);
    }
    sheets.push({ sheetName: name, backupRows: count, liveRows, delta });
  }

  sheets.sort((a, b) => a.sheetName.localeCompare(b.sheetName));
  return { ok: true, exportedAt, sheets, totalBackupRows, warnings };
}

const FILTER_PREF_PREFIX = 'rp_tab_filter_v1_';

export function saveTabFilterPref(tabKey: string, filterKey: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const cleanTab = String(tabKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanKey = String(filterKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanTab || !cleanKey) return;
    window.localStorage.setItem(`${FILTER_PREF_PREFIX}${cleanTab}_${cleanKey}`, String(value ?? '').slice(0, 80));
  } catch {
    // ignore storage quota errors
  }
}

export function loadTabFilterPref(tabKey: string, filterKey: string, fallback = ''): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const cleanTab = String(tabKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanKey = String(filterKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanTab || !cleanKey) return fallback;
    const v = window.localStorage.getItem(`${FILTER_PREF_PREFIX}${cleanTab}_${cleanKey}`);
    return v !== null ? v : fallback;
  } catch {
    return fallback;
  }
}

export interface WeeklyStudyPlannerInput {
  studentName?: string;
  examName?: string;
  countdownLabel?: string;
  dailyWpmGoal?: number;
  weakWords?: ReadonlyArray<string>;
}

export function buildWeeklyStudyPlannerPrintSheetHtml(input: WeeklyStudyPlannerInput = {}): string {
  const name = String(input.studentName || 'Student').trim();
  const exam = String(input.examName || 'SSC Steno / High Court').trim();
  const countdown = String(input.countdownLabel || 'Set target date').trim();
  const wpmGoal = Math.max(0, Math.min(200, Math.floor(Number(input.dailyWpmGoal || 100) || 100)));
  const words = Array.from(new Set((input.weakWords || []).map((w) => String(w || '').trim()).filter(Boolean))).slice(0, 12);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const dayRows = days.map((d) => `
    <tr>
      <td><strong>${esc(d)}</strong></td>
      <td>☐ 15m Drill</td>
      <td>☐ Dictation @ ${esc(wpmGoal)} WPM</td>
      <td>☐ Typing Test</td>
      <td>☐ Weak Outlines</td>
      <td class="rp-plan-notes"></td>
    </tr>`).join('');

  return `
    <div class="rp-ww-print-sheet rp-cbt-print-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">OFFLINE WEEKLY STUDY &amp; REVISION PLANNER (A4)</div>
          <h4>${esc(name)} — ${esc(exam)} (${esc(countdown)})</h4>
        </div>
        <div class="mono-num">${esc(today)}</div>
      </div>
      <div style="overflow-x:auto;">
        <table class="rp-diag-table rp-planner-print-table">
          <thead>
            <tr>
              <th>Day</th>
              <th>Warm-up</th>
              <th>Shorthand</th>
              <th>Typing</th>
              <th>Revision</th>
              <th>Notes / WPM</th>
            </tr>
          </thead>
          <tbody>${dayRows}</tbody>
        </table>
      </div>
      ${words.length > 0 ? `<div style="margin-top:10px; font-size:11.5px;"><strong>Focus Weak Words This Week:</strong> ${words.map((w) => `<span class="rp-cbt-print-sec">${esc(w)}</span>`).join(' ')}</div>` : ''}
      <div class="rp-ww-print-foot">RP Skill | Ranjan Pathshala · Daily consistency beats marathon cramming.</div>
    </div>
  `;
}

export interface LowStockBookLike {
  title?: string;
  Title?: string;
  formatType?: string;
  FormatType?: string;
  stockQty?: number;
  StockQty?: number;
  isActive?: boolean;
  active?: boolean;
}

export function countLowStockPhysicalBooks(
  books: ReadonlyArray<LowStockBookLike> = [],
  threshold = 10,
): { count: number; titles: string[]; threshold: number } {
  const safeThreshold = Math.max(1, Math.floor(Number(threshold) || 10));
  const titles: string[] = [];
  for (const b of books || []) {
    if (!b || b.isActive === false || b.active === false) continue;
    const fmt = String(b.formatType || b.FormatType || 'both').toLowerCase().trim();
    if (fmt === 'virtual') continue;
    const qty = Number(b.stockQty ?? b.StockQty ?? 0);
    if (Number.isFinite(qty) && qty < safeThreshold) {
      titles.push(String(b.title || b.Title || 'Printed Book').trim());
    }
  }
  return { count: titles.length, titles, threshold: safeThreshold };
}

export interface CartCouponItemLike {
  bookId?: string;
  formatType?: string;
  unitPriceInr?: number;
  qty?: number;
}

export interface CartCouponRuleLike {
  appliesTo?: string;
  targetBookIds?: ReadonlyArray<string>;
  formatScope?: string;
}

export function computeEligibleCartCouponSubtotal(
  items: ReadonlyArray<CartCouponItemLike> = [],
  coupon: CartCouponRuleLike = {},
): { eligibleSubtotal: number; matchedCount: number; matchedBookId: string } {
  const targets = Array.isArray(coupon.targetBookIds)
    ? coupon.targetBookIds.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const mustMatchBook = String(coupon.appliesTo || 'ALL').toUpperCase().trim() === 'SPECIFIC' || targets.length > 0;
  const scopeRaw = String(coupon.formatScope || 'BOTH').toUpperCase().trim();
  const scope = (scopeRaw === 'PHYSICAL' || scopeRaw === 'VIRTUAL') ? scopeRaw : 'BOTH';

  let eligibleSubtotal = 0;
  let matchedCount = 0;
  let matchedBookId = '';

  for (const it of items || []) {
    const bid = String(it.bookId || '').trim();
    const bidLow = bid.toLowerCase();
    if (mustMatchBook && (!bidLow || !targets.includes(bidLow))) continue;
    const fmt = String(it.formatType || 'physical').toLowerCase().trim();
    if (scope === 'PHYSICAL' && fmt !== 'physical' && fmt !== 'combo' && fmt !== 'hardcopy') continue;
    if (scope === 'VIRTUAL' && fmt !== 'virtual' && fmt !== 'combo') continue;
    const price = Math.max(0, Number(it.unitPriceInr || 0) || 0);
    const qty = Math.max(1, Math.min(10, Math.floor(Number(it.qty || 1) || 1)));
    eligibleSubtotal += price * qty;
    matchedCount++;
    if (!matchedBookId && bid) matchedBookId = bid;
  }

  return {
    eligibleSubtotal: Math.round(eligibleSubtotal * 100) / 100,
    matchedCount,
    matchedBookId,
  };
}

export interface BatchBookLike {
  recommendedBatch?: string;
  RecommendedBatch?: string;
  category?: string;
  title?: string;
  description?: string;
}

const BATCH_DOMAIN_KEYWORDS = [
  'ssc', 'steno', 'shorthand', 'pitman', 'hindi', 'english',
  'typing', 'krutidev', 'remington', 'court', 'cbt', 'railway',
  'rrb', 'asi', 'crpf', 'bpssc', 'bssc',
];

export function isBookRecommendedForBatch(book: BatchBookLike | null | undefined, userBatch: string | null | undefined): boolean {
  if (!book) return false;
  const rawBatch = String(userBatch || '').trim();
  if (!rawBatch) return false;
  const batchLow = rawBatch.toLowerCase();
  if (batchLow === 'all' || batchLow === 'rp-trial' || batchLow === 'rp-trail' || batchLow === '-') return false;

  const explicit = String(book.recommendedBatch || book.RecommendedBatch || '').trim();
  if (explicit && explicit !== '-' && explicit.toLowerCase() !== 'all') {
    const tokens = explicit.split(/[,;|]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    return tokens.some((t) => batchLow === t || batchLow.includes(t) || t.includes(batchLow));
  }

  const hay = `${book.category || ''} ${book.title || ''} ${book.description || ''}`.toLowerCase();
  return BATCH_DOMAIN_KEYWORDS.some((kw) => batchLow.includes(kw) && hay.includes(kw));
}

